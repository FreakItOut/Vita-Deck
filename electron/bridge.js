'use strict';

const http = require('node:http');
const dgram = require('node:dgram');
const dns = require('node:dns');
const net = require('node:net');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { APP_VERSION, PROTOCOL_VERSION, MIN_CLIENT_VERSION, DISCOVERY_PORT, MIN_PIN_LENGTH, THEME_PRESETS } = require('./defaults');
const { ipAllowed } = require('./ip-utils');
const {
  stripIpv6Brackets,
  ipv4Blocked,
  ipv6Blocked,
  addressBlocked,
  hostnameBlocked,
  resolveTarget,
  pinnedRequest
} = require('./net-policy');
const { D2_ALL_PATHS, normalizePath } = require('./d2-paths');

const MAX_BODY_BYTES = 16 * 1024;
const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;
const DASHBOARD_PIN = '__VITADECK_PIN__';

// --- Webhook-Zielprüfung (SSRF) -------------------------------------------
// Öffentliche Ziele sind erlaubt; Loopback, private und reservierte Netze
// nur mit ui.webhookAllowPrivate. Link-Local (z. B. Cloud-Metadaten),
// Multicast und unspecified bleiben immer gesperrt.
// Die Adressprüfung, DNS-Auflösung und das IP-Pinning liegen in net-policy.js,
// damit Prüfung und Verbindungsaufbau dieselbe Adresse verwenden.

function webhookUrlIssue(target, allowPrivate = false) {
  let parsed = null;
  try {
    parsed = new URL(String(target || ''));
  } catch (error) {
    return 'Webhook-URL ist ungültig.';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'Nur http:// oder https:// ist erlaubt.';
  if (parsed.username || parsed.password) return 'Webhook-URL darf keine Zugangsdaten enthalten.';
  const host = stripIpv6Brackets(parsed.hostname);
  if (!host) return 'Webhook-URL ohne Host.';
  if (net.isIP(host)) {
    if (addressBlocked(host, allowPrivate)) return 'Webhook-Ziel ist eine gesperrte Adresse (Loopback/privat/link-local).';
    return '';
  }
  if (!/^[a-z0-9.-]+$/i.test(host) || host.startsWith('.') || host.endsWith('.')) return 'Webhook-Host ist ungültig.';
  if (!allowPrivate && hostnameBlocked(host)) return 'Webhook-Ziel ist ein lokaler Hostname (Loopback/privat).';
  return '';
}


function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

const RULE_ACTION_TYPES = new Set(['page', 'toast', 'webhook', 'profile']);
// Ops, die ein Stream-Deck-Multi-Action-Schritt über /api/action/custom
// auslösen darf. Alles andere wird als freie Tool-Anfrage behandelt.
const CUSTOM_ACTION_OPS = new Set(['toast', 'view', 'page', 'loadout', 'checklist-toggle']);

function clockMinutes(value) {
  const match = String(value == null ? '' : value).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

// Zeitfenster in lokaler Zeit. Leere Grenzen bedeuten "immer".
function inTimeWindow(start, end, date = new Date()) {
  const from = clockMinutes(start);
  const to = clockMinutes(end);
  if (from == null && to == null) return true;
  const current = date.getHours() * 60 + date.getMinutes();
  if (from != null && to != null) {
    if (from === to) return current === from;
    if (from < to) return current >= from && current <= to;
    return current >= from || current <= to;
  }
  if (from != null) return current >= from;
  return current <= to;
}

// Normalisiert actions und fällt auf die alten Felder page/webhook zurück.
function ruleActions(rule) {
  const source = rule && Array.isArray(rule.actions) ? rule.actions : [];
  const actions = [];
  for (const entry of source.slice(0, 8)) {
    const item = entry && typeof entry === 'object' ? entry : {};
    const type = String(item.type || '').toLowerCase();
    const value = safeString(item.value, 200);
    if (!RULE_ACTION_TYPES.has(type)) continue;
    if (type === 'page') {
      if (!value) continue;
      const page = Math.round(Number(value));
      if (Number.isFinite(page) && page >= 0 && page <= 7) actions.push({ type, value: page });
      continue;
    }
    if (type === 'webhook' && !/^https?:\/\//i.test(value)) continue;
    if (type === 'profile' && !value) continue;
    actions.push({ type, value });
  }
  if (!actions.length) {
    const page = Number(rule && rule.page);
    if (rule && rule.page !== '' && rule.page != null && Number.isFinite(page) && page >= 0 && page <= 7) {
      actions.push({ type: 'page', value: page });
    }
    const webhook = String((rule && rule.webhook) || '');
    if (/^https?:\/\//i.test(webhook)) actions.push({ type: 'webhook', value: webhook });
  }
  return actions;
}

function overlayHtml(pin) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vita Deck Overlay</title>
<style>
html,body{margin:0;background:transparent;color:#f2f3f5;font-family:'Segoe UI',sans-serif}
body.dark{background:#08080a}
.wrap{padding:16px;max-width:560px}
.badge{display:inline-block;padding:4px 10px;border-radius:999px;background:#14241d;color:#67e0a3;font-size:12px;margin-bottom:10px}
.badge.off{background:#2a161b;color:#ff6363}
.cards{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.card{background:rgba(19,19,22,.92);border:1px solid #2a2228;border-radius:10px;padding:8px 12px;min-width:96px}
.card span{display:block;color:#9a9aa2;font-size:10px;text-transform:uppercase;letter-spacing:.08em}
.card strong{display:block;margin-top:2px;font-size:18px}
.section{background:rgba(19,19,22,.92);border:1px solid #2a2228;border-radius:10px;padding:10px 12px;margin-bottom:8px}
.section h2{margin:0 0 6px;font-size:11px;color:#e11b22;text-transform:uppercase;letter-spacing:.08em}
.row{display:flex;justify-content:space-between;gap:12px;font-size:12px;padding:2px 0;border-bottom:1px solid #1c1c20}
.row span{color:#9a9aa2}.row strong{font-weight:500}
.hidden{display:none}
</style></head><body>
<div class="wrap"><span class="badge" id="online">verbinde …</span>
<div class="cards" id="cards"></div>
<div class="section" id="footer-section"><h2>Status</h2><div id="footer"></div></div>
<div class="section" id="checklist-section"><h2>Checkliste</h2><div id="checklist"></div></div>
<div class="section" id="loadouts-section"><h2>Loadouts</h2><div id="loadouts"></div></div>
</div>
<script>
const pin=${JSON.stringify(String(pin || ''))};
const dark=new URLSearchParams(location.search).get('theme')==='dark';
if(dark)document.body.classList.add('dark');
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function rows(target,list){document.querySelector(target).innerHTML=(list||[]).map(([k,v])=>'<div class="row"><span>'+esc(k)+'</span><strong>'+esc(v)+'</strong></div>').join('')||'<div class="row"><span>Keine Daten</span><strong>—</strong></div>';}
async function tick(){
  try{
    const r=await fetch('/api/status?pin='+encodeURIComponent(pin)+'&wait=1',{headers:{'X-Vita-Deck':'1'}});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const s=await r.json();
    const badge=document.querySelector('#online');
    badge.textContent=s.stale?'CACHE OFFLINE':(s.online?'ONLINE':'TOOL OFFLINE');
    badge.className='badge '+((s.stale||!s.online)?'off':'');
    const c=s.cards||{};
    document.querySelector('#cards').innerHTML=[['Poststelle',c.postmaster],['Tresor',c.vault],['Godrolls',c.godrolls],['Checkliste',c.checklistOpen]].map(([k,v])=>'<div class="card"><span>'+k+'</span><strong>'+(v??'—')+'</strong></div>').join('');
    rows('#footer',(s.footer||[]).map((chip)=>[chip.label,chip.value]));
    const checklist=(s.views||[]).find((view)=>view.key==='checklist');
    rows('#checklist',(checklist&&checklist.rows?checklist.rows:[]).slice(0,6).map((row)=>[row.label,row.value]));
    const loadouts=(s.loadouts||[]).slice(0,4).map((item)=>[item.name,item.items+' Teile']);
    rows('#loadouts',loadouts);
  }catch(e){document.querySelector('#online').textContent='PC OFFLINE';document.querySelector('#online').className='badge off';}
}
tick();setInterval(tick,3000);
</script></body></html>`;
}

function dashboardHtml(pin) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vita Deck Dashboard</title>
<meta name="theme-color" content="#e11b22">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="/manifest.webmanifest?pin=${encodeURIComponent(pin)}">
<link rel="apple-touch-icon" href="/pwa-icon.png"><style>
body{margin:0;background:#08080a;color:#f2f3f5;font-family:Segoe UI,sans-serif}
main{max-width:980px;margin:0 auto;padding:24px}
header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:18px}
h1{font-size:22px;margin:0;color:#f2f3f5;letter-spacing:.08em}
.badge{padding:4px 10px;border-radius:999px;background:#14241d;color:#67e0a3;font-size:12px}
.badge.off{background:#2a161b;color:#ff6363}
.share{background:#131316;border:1px solid #2a2228;border-left:3px solid #e11b22;border-radius:12px;padding:12px;margin-bottom:14px}
.share h2{font-size:13px;margin:0 0 8px;color:#e11b22}
.share p{margin:8px 0;color:#f2f3f5;font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}
.share button{border:1px solid #2a2228;border-radius:8px;background:#08080a;color:#f2f3f5;font-size:12px;padding:6px 12px;cursor:pointer;margin-right:8px}
.share button:hover{border-color:#e11b22;color:#e11b22}
.share small{color:#9a9aa2;font-size:11px}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:18px}
.card{background:#131316;border:1px solid #2a2228;border-radius:12px;padding:12px}
.card span{display:block;color:#9a9aa2;font-size:11px}.card strong{display:block;margin-top:4px;font-size:18px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.view{background:#131316;border:1px solid #2a2228;border-radius:12px;padding:12px;margin-bottom:10px}
.view h2{font-size:13px;margin:0 0 8px;color:#e11b22}
.row{display:flex;justify-content:space-between;gap:10px;padding:3px 0;border-bottom:1px solid #1c1c20;font-size:12px}
.row span{color:#9a9aa2}.row strong{font-weight:500}
img{width:100%;border-radius:10px;border:1px solid #2a2228}
.deck-pages{display:grid;grid-template-columns:1fr 1fr;gap:10px}.deck-page{border:1px solid #2a2228;border-radius:10px;padding:8px}.deck-page h3{font-size:11px;margin:0 0 6px;color:#9a9aa2}.deck-buttons{display:grid;grid-template-columns:1fr 1fr;gap:4px}.deck-btn{border:1px solid #2a2228;border-radius:6px;background:#08080a;color:#f2f3f5;font-size:10px;padding:6px;text-align:left;cursor:pointer}.deck-btn:hover{border-color:#c9ced8;color:#c9ced8}
.remote{display:grid;grid-template-columns:repeat(3,72px);justify-content:center;gap:8px;margin:6px auto 12px}
.remote button{border:1px solid #2a2228;border-radius:10px;background:#131316;color:#f2f3f5;font-size:16px;padding:14px 6px;cursor:pointer}
.remote button:hover,.remote button:active{border-color:#e11b22;color:#e11b22}
.remote .wide{grid-column:span 3;font-size:12px;padding:10px}
.remote .small{font-size:11px;padding:10px}
.quick{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:4px 0 12px}
.quick button{border:1px solid #2a2228;border-radius:10px;background:#131316;color:#f2f3f5;font-size:11px;padding:10px 6px;cursor:pointer}
.quick button:hover,.quick button:active{border-color:#e11b22;color:#e11b22}
@media(max-width:700px){.grid{grid-template-columns:1fr 1fr}.cols{grid-template-columns:1fr}.deck-pages{grid-template-columns:1fr}.remote{grid-template-columns:repeat(3,64px)}.quick{grid-template-columns:1fr 1fr}}
</style></head><body><main>
<header><h1>VITA DECK</h1><span class="badge" id="online">verbinde …</span><span id="who"></span><span class="badge" id="act"></span><span class="badge off" id="pending" hidden></span><button class="badge" id="scan" hidden>QR scannen</button><button class="badge" id="install" hidden>Installieren</button></header>
<div class="share" id="share" hidden><h2>Geteilt</h2><div class="row"><span>Geteilt:</span><strong id="share-title">…</strong></div><p id="share-content"></p><button id="share-copy">Kopieren</button><small id="share-copied" hidden>Kopiert.</small><small>Nur Anzeige – keine Aktion wurde ausgeführt.</small></div>
<div class="grid" id="cards"></div>
<div class="view" id="deck"><h2>Deck</h2><div class="deck-pages" id="deck-pages">Lade Deck …</div></div>
<div class="view" id="remote"><h2>Fernsteuerung</h2>
<div class="remote">
<button data-mask="4096" title="Dreieck">△</button><button data-mask="16" title="Hoch">↑</button><button data-mask="32768" title="Quadrat">□</button>
<button data-mask="128" title="Links">←</button><button data-mask="16384" title="Kreuz">✕</button><button data-mask="32" title="Rechts">→</button>
<button data-mask="8192" title="Kreis">○</button><button data-mask="64" title="Runter">↓</button><button data-mask="1" title="Select">SELECT</button>
<button class="small" data-mask="8" title="Start">START</button><button class="small" data-mask="1024" title="L1">L1</button><button class="small" data-mask="2048" title="R1">R1</button>
<button class="wide" data-mask="0" id="remote-refresh">Status aktualisieren</button>
</div>
<p style="color:#9a9aa2;font-size:11px;text-align:center;margin:0">Tasten wirken wie auf der Vita. Schreibaktionen folgen den Geräterechten.</p></div>
<div class="view" id="quick"><h2>Schnellaktionen</h2>
<div class="quick">
<button id="quick-collect">Poststelle sammeln</button>
<button id="quick-checklist">Checkliste</button>
<button id="quick-next">Seite weiter</button>
<button id="quick-prev">Seite zurück</button>
</div>
<p style="color:#9a9aa2;font-size:11px;text-align:center;margin:0">Führt die passende Deck-Taste aus – jeweils mit Bestätigung.</p></div>
<div class="cols"><div id="views"></div><div><img id="shot" alt="Vita Screenshot" hidden><div class="view" id="hint"><h2>Hinweis</h2><p style="color:#9a9aa2;font-size:12px">Dashboard alle 5 s. Aktionen werden direkt an die Vita-Brücke gesendet.</p></div></div></div>
<script>
let pin=${JSON.stringify(String(pin || ''))};
const initialGuest=(new URLSearchParams(location.search).get('guest')||'');
function authQuery(){return initialGuest?('guest='+encodeURIComponent(initialGuest)):('pin='+encodeURIComponent(pin));}
async function ensureSession(){
  if(initialGuest||!pin) return;
  try{
    const r=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin})});
    if(!r.ok) return;
    pin='';
    const url=new URL(location.href);url.searchParams.delete('pin');history.replaceState({},'',url.toString());
  }catch(e){}
}
function renderStatus(s, cached){
    document.querySelector('#online').textContent=(cached||s.stale)?'CACHE OFFLINE':(s.online?'ONLINE':'TOOL OFFLINE');
    document.querySelector('#online').className='badge '+((cached||s.stale||!s.online)?'off':'');
    document.querySelector('#who').textContent=s.player||'';
    document.querySelector('#act').textContent=s.activity&&s.activity.key?((s.activity.mode||'')+' · '+(s.activity.name||'')):'Keine Aktivität';
    const c=s.cards||{};
    document.querySelector('#cards').innerHTML=[['Poststelle',c.postmaster],['Tresor',c.vault],['Godrolls',c.godrolls],['Checkliste',c.checklistOpen]].map(([k,v])=>'<div class="card"><span>'+k+'</span><strong>'+(v??'—')+'</strong></div>').join('');
    const views=(s.views||[]).filter(v=>!v.key.startsWith('loadout:')).slice(0,5);
    document.querySelector('#views').innerHTML=views.map(v=>'<div class="view"><h2>'+esc(v.title)+'</h2>'+((v.rows||[]).slice(0,8).map(row=>'<div class="row"><span>'+esc(row.label)+'</span><strong>'+esc(row.value)+'</strong></div>').join(''))+'</div>').join('');
    if(s.vita&&s.vita.battery!=null){document.querySelector('#hint').innerHTML='<h2>Vita</h2><div class="row"><span>Akku</span><strong>'+s.vita.battery+'%</strong></div><div class="row"><span>RAM</span><strong>'+(s.vita.freeRamMb||'—')+' MB</strong></div>';}
    notifyLocal(s);
}
let lastNoticeKey=null;
function notifyLocal(s){
  const notices=Array.isArray(s&&s.notices)?s.notices:[];
  const first=notices[0]||{};
  const key=notices.length?(String(first.at||'')+'|'+String(first.title||'')+'|'+String(first.body||'')):'';
  if(lastNoticeKey===null){lastNoticeKey=key;return;}
  if(key===lastNoticeKey) return;
  lastNoticeKey=key;
  if(!key) return;
  if(typeof Notification==='undefined'||Notification.permission!=='granted') return;
  try{new Notification(first.title||'Vita Deck',{body:first.body||'',tag:'vita-deck'});}catch(e){}
}
async function tick(){
  try{
    const r=await fetch('/api/status?'+authQuery()+'&wait=1',{headers:{'X-Vita-Deck':'1'}});
    if(!r.ok) throw new Error('HTTP '+r.status);
    const s=await r.json();
    renderStatus(s,false);
    try{localStorage.setItem('vd-last-status',JSON.stringify(s));}catch(err){}
    const img=document.querySelector('#shot');
    if(!img.dataset.loaded){img.src='/api/vita/screenshot?'+authQuery()+'&t='+Date.now();img.hidden=false;img.dataset.loaded='1';}
    updatePending();flushPending();
  }catch(e){
    let cached=null;
    try{cached=JSON.parse(localStorage.getItem('vd-last-status')||'null');}catch(err){}
    if(cached){renderStatus(cached,true);}
    else{document.querySelector('#online').textContent='PC OFFLINE';document.querySelector('#online').className='badge off';}
  }
}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function loadConfig(){
  try{
    const r=await fetch('/api/config?'+authQuery(),{headers:{'X-Vita-Deck':'1'}});
    if(!r.ok) throw new Error('HTTP '+r.status);
    const c=await r.json();
    document.querySelector('#deck-pages').innerHTML=(c.pages||[]).map((p,pi)=>'<div class="deck-page"><h3>'+esc(p.name)+'</h3><div class="deck-buttons">'+(p.buttons||[]).filter(b=>b.op!=='none').map(b=>'<button class="deck-btn" data-id="'+esc(b.id)+'" data-op="'+esc(b.op)+'">'+esc(b.label||b.op)+'</button>').join('')+'</div></div>').join('');
    document.querySelectorAll('.deck-btn').forEach(btn=>btn.addEventListener('click',()=>act(btn.dataset.id)));
  }catch(e){document.querySelector('#deck-pages').textContent='Deck nicht ladbar.';}
}
function pendingActions(){
  try{const list=JSON.parse(localStorage.getItem('vd-pending-actions')||'[]');return Array.isArray(list)?list:[];}catch(e){return[];}
}
function updatePending(){
  const list=pendingActions();
  const node=document.querySelector('#pending');
  if(!node)return;
  node.hidden=list.length===0;
  node.textContent=list.length+' wartend';
  node.className='badge off';
}
function queueAction(id){
  const list=pendingActions();
  if(!list.some(entry=>entry.id===id)) list.push({id,at:Date.now()});
  while(list.length>20) list.shift();
  try{localStorage.setItem('vd-pending-actions',JSON.stringify(list));}catch(e){}
  updatePending();
  const hint=document.querySelector('#hint');
  if(hint)hint.innerHTML='<h2>Offline</h2><div class="row"><span>'+esc(id)+'</span><strong>vorgemerkt</strong></div>';
}
async function flushPending(){
  const list=pendingActions();
  if(!list.length||!navigator.onLine) return;
  const next=list[0];
  try{
    const r=await fetch('/api/action?pin='+encodeURIComponent(pin),{method:'POST',headers:{'X-Vita-Deck':'1','Content-Type':'application/json'},body:JSON.stringify({id:next.id,pin})});
    if(!r.ok) return;
    const rest=pendingActions().filter(entry=>entry.id!==next.id);
    try{localStorage.setItem('vd-pending-actions',JSON.stringify(rest));}catch(e){}
    updatePending();
    const hint=document.querySelector('#hint');
    if(hint)hint.innerHTML='<h2>Nachgesendet</h2><div class="row"><span>'+esc(next.id)+'</span><strong>OK</strong></div>';
  }catch(e){}
}
async function act(id,auto){
  if (!auto && !confirm('Aktion „'+id+'“ jetzt ausführen?')) return;
  if (!navigator.onLine) { queueAction(id); return; }
  try{
    const r=await fetch('/api/action?'+authQuery(),{method:'POST',headers:{'X-Vita-Deck':'1','Content-Type':'application/json'},body:JSON.stringify({id,pin})});
    const j=await r.json();
    const hint=document.querySelector('#hint');
    if(hint)hint.innerHTML='<h2>Aktion</h2><div class="row"><span>'+esc(id)+'</span><strong>'+esc(j.ok?'OK':(j.error||j.message||'Fehler'))+'</strong></div>';
    if(!j.ok&&j.retryable!==false&&/offline|nicht erreichbar|erreichbar|fetch/i.test(String(j.error||j.message||''))) queueAction(id);
    if(!auto) tick();
  }catch(e){queueAction(id);}
}
async function remote(mask, label){
  const hint=document.querySelector('#hint');
  if(!mask){tick();return;}
  if(!navigator.onLine){hint.textContent='Offline – keine Eingabe gesendet.';return;}
  try{
    const r=await fetch('/api/remote?'+authQuery(),{method:'POST',headers:{'X-Vita-Deck':'1','Content-Type':'application/json'},body:JSON.stringify({buttons:mask})});
    const j=await r.json();
    hint.innerHTML='<h2>Fernsteuerung</h2><div class="row"><span>'+esc(label||'Taste')+'</span><strong>'+esc(j.ok?'gesendet':(j.error||'Fehler'))+'</strong></div>';
  }catch(e){hint.textContent='Eingabe fehlgeschlagen.';}
}
document.querySelectorAll('#remote [data-mask]').forEach(btn=>btn.addEventListener('click',()=>remote(Number(btn.dataset.mask),btn.textContent.trim())));
function firstDeckButton(op){
  const node=document.querySelector('.deck-btn[data-op="'+op+'"]');
  return node?node.dataset.id:'';
}
function quickDeckAction(op,label){
  const id=firstDeckButton(op);
  const hint=document.querySelector('#hint');
  if(!id){if(hint)hint.innerHTML='<h2>Schnellaktion</h2><div class="row"><span>'+esc(label)+'</span><strong>keine Taste im Deck</strong></div>';return;}
  if(!confirm(label+' jetzt ausführen?')) return;
  act(id,true);
}
function quickRemote(mask,label){
  if(!confirm(label+' senden?')) return;
  remote(mask,label);
}
const quickCollect=document.querySelector('#quick-collect');
if(quickCollect)quickCollect.addEventListener('click',()=>quickDeckAction('collect-postmaster','Poststelle sammeln'));
const quickChecklist=document.querySelector('#quick-checklist');
if(quickChecklist)quickChecklist.addEventListener('click',()=>quickDeckAction('checklist','Checkliste öffnen'));
const quickNext=document.querySelector('#quick-next');
if(quickNext)quickNext.addEventListener('click',()=>quickRemote(1024,'Seite weiter'));
const quickPrev=document.querySelector('#quick-prev');
if(quickPrev)quickPrev.addEventListener('click',()=>quickRemote(2048,'Seite zurück'));
const scanButton=document.querySelector('#scan');
if(scanButton){if('BarcodeDetector' in window)scanButton.hidden=false;scanButton.addEventListener('click',async()=>{try{const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});const video=document.createElement('video');video.srcObject=stream;await video.play();const detector=new BarcodeDetector({formats:['qr_code']});const loop=async()=>{const codes=await detector.detect(video);if(codes.length){stream.getTracks().forEach(t=>t.stop());const raw=(codes[0]&&codes[0].rawValue)||'';let value=null;try{value=new URL(raw).searchParams.get('pin');}catch(e){}if(!value){const m=raw.match(/pin=([^&]+)/);if(m)value=decodeURIComponent(m[1]);}if(value){location.href='/dashboard?pin='+encodeURIComponent(value);return;}alert('Kein Vita-Deck-QR-Code erkannt.');return;}requestAnimationFrame(loop);};loop();}catch(e){alert('Kamera nicht verfügbar: '+e.message);}});}
const shareParams=new URLSearchParams(location.search);
const sharedParts=[shareParams.get('title'),shareParams.get('text'),shareParams.get('url')].map(v=>String(v||'').trim()).filter(Boolean);
const sharedText=sharedParts.join('\n').slice(0,4000);
if(sharedText){
  const shareBox=document.querySelector('#share');
  if(shareBox){
    shareBox.hidden=false;
    document.querySelector('#share-title').textContent=shareParams.get('title')||(shareParams.get('url')?'Link':'Text');
    document.querySelector('#share-content').textContent=sharedText;
    document.querySelector('#share-copy').addEventListener('click',async()=>{
      let copied=false;
      try{if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(sharedText);copied=true;}}catch(e){}
      if(!copied){
        try{
          const area=document.createElement('textarea');area.value=sharedText;area.setAttribute('readonly','');
          area.style.position='fixed';area.style.opacity='0';document.body.appendChild(area);area.select();
          copied=document.execCommand('copy');document.body.removeChild(area);
        }catch(e){}
      }
      const note=document.querySelector('#share-copied');
      if(note){note.hidden=false;note.textContent=copied?'Kopiert.':'Kopieren nicht möglich.';}
    });
  }
}
ensureSession().then(()=>{loadConfig();tick();setInterval(tick,5000);updatePending();});
let installPrompt=null;
window.addEventListener('beforeinstallprompt',(e)=>{e.preventDefault();installPrompt=e;const b=document.querySelector('#install');if(b)b.hidden=false;});
const installButton=document.querySelector('#install');
if(installButton){installButton.addEventListener('click',async()=>{if(!installPrompt)return;installPrompt.prompt();try{await installPrompt.userChoice;}catch(e){}installPrompt=null;installButton.hidden=true;});}
if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js').catch(()=>{});}
</script></main></body></html>`;
}
const API_ENDPOINTS = [
  { method: 'GET', path: '/api/ping', auth: 'öffentlich', summary: 'Version, Protokoll und Pairing-Status der Brücke.' },
  { method: 'GET', path: '/api/hello', auth: 'öffentlich', summary: 'Begrüßung mit Server-Fingerprint und Client-IP.' },
  { method: 'GET', path: '/openapi.json', auth: 'öffentlich', summary: 'OpenAPI-3.0-Beschreibung der wichtigsten Routen.' },
  { method: 'GET', path: '/docs', auth: 'öffentlich', summary: 'Diese selbstständige API-Dokumentation.' },
  { method: 'GET', path: '/api/status', auth: 'PIN oder Gerät', summary: 'Live-Status, Karten, Ansichten, Badges und Benachrichtigungen.' },
  { method: 'GET', path: '/api/config', auth: 'PIN oder Gerät', summary: 'Vita-Konfiguration, Seiten und Tasten des Decks.' },
  { method: 'GET', path: '/api/loadouts', auth: 'PIN oder Gerät', summary: 'Loadouts und Ansichten aus dem Destiny-2-Tool.' },
  { method: 'GET', path: '/api/metrics', auth: 'PIN oder Gerät', summary: 'Metriken, Regel-Historie und Nutzungs-Heatmap.' },
  { method: 'GET', path: '/api/diagnostics', auth: 'PIN oder Gerät', summary: 'Diagnose zu Clients, Queue, Speicher und Tool.' },
  { method: 'GET', path: '/api/icon', auth: 'PIN oder Gerät', summary: 'Item-Icon zu einem Bungie-Hash.' },
  { method: 'POST', path: '/api/session', auth: 'PIN im Body', summary: 'Web-Session-Cookie für das Dashboard anlegen.' },
  { method: 'GET', path: '/api/pair/challenge', auth: 'öffentlich', summary: 'Nonce für die Geräte-Kopplung anfordern.' },
  { method: 'POST', path: '/api/pair', auth: 'Challenge + PIN', summary: 'Vita mit HMAC-Proof koppeln.' },
  { method: 'POST', path: '/api/guest', auth: 'PIN oder Gerät', summary: 'Lesenden Gastlink für das Dashboard erzeugen.' },
  { method: 'POST', path: '/api/action', auth: 'PIN oder Gerät', summary: 'Deck-Taste per id ausführen.' },
  { method: 'POST', path: '/api/action/row', auth: 'PIN oder Gerät', summary: 'Zeilenaktion (Checkliste, Erinnerung) ausführen.' },
  { method: 'POST', path: '/api/action/custom', auth: 'PIN oder Gerät', summary: 'Freie Tool-Anfrage als Aktion ausführen.' },
  { method: 'POST', path: '/api/action/cancel', auth: 'PIN oder Gerät', summary: 'Laufende Aktion abbrechen.' },
  { method: 'POST', path: '/api/remote', auth: 'PIN oder Gerät', summary: 'Vita-Tasteneingabe (Bitmaske/Touch) an das eigene oder ein Zielgerät senden; Tasten-Allowlist gilt.' },
  { method: 'POST', path: '/api/devices/remote', auth: 'PIN oder Gerät', summary: 'Remote-Eingabe an alle, eine Gruppe oder ein Gerät senden.' },
  { method: 'POST', path: '/api/devices/page', auth: 'PIN oder Gerät', summary: 'Seitenwechsel per L1/R1 an ein Ziel senden.' },
  { method: 'GET', path: '/api/groups', auth: 'PIN oder Gerät', summary: 'Gerätegruppen auflisten.' },
  { method: 'POST', path: '/api/groups/save', auth: 'PIN oder Gerät (manageDevices)', summary: 'Gerätegruppe speichern.' },
  { method: 'POST', path: '/api/groups/delete', auth: 'PIN oder Gerät (manageDevices)', summary: 'Gerätegruppe löschen.' },
  { method: 'POST', path: '/api/webhooks/retry', auth: 'PIN oder Gerät', summary: 'Webhook aus der Dead-Letter-Liste erneut versuchen.' },
  { method: 'POST', path: '/api/webhooks/clear', auth: 'PIN oder Gerät', summary: 'Dead-Letter-Liste leeren.' },
  { method: 'POST', path: '/api/deck/page', auth: 'PIN oder Gerät', summary: 'Deck-Seite anlegen, umbenennen, duplizieren oder löschen.' },
  { method: 'POST', path: '/api/deck/move', auth: 'PIN oder Gerät', summary: 'Tasten innerhalb einer Seite tauschen.' },
  { method: 'POST', path: '/api/devices/remove', auth: 'PIN oder Gerät', summary: 'Gekoppeltes Gerät entfernen.' },
  { method: 'POST', path: '/api/vita/screenshot/request', auth: 'PIN oder Gerät', summary: 'Screenshot auf der Vita anfordern.' },
  { method: 'POST', path: '/api/vita/log', auth: 'PIN oder Gerät', summary: 'Vita-Log hochladen.' }
];

function openApiDocument() {
  const paths = {};
  for (const entry of API_ENDPOINTS) {
    if (!entry.path.startsWith('/api/')) continue;
    const operation = {
      summary: entry.summary,
      responses: {
        200: { description: 'Erfolgreich' },
        401: { description: 'PIN, Gerät oder Session fehlt/ungültig' }
      }
    };
    operation.security = entry.auth === 'öffentlich' ? [] : [{ pinQuery: [] }, { pinHeader: [] }, { session: [] }];
    if (!paths[entry.path]) paths[entry.path] = {};
    paths[entry.path][entry.method.toLowerCase()] = operation;
  }
  return {
    openapi: '3.0.3',
    info: {
      title: 'Vita Deck Brücke',
      version: APP_VERSION,
      description: 'Lokale HTTP-API der Vita-Deck-Brücke. PIN als ?pin= oder X-VitaDeck-Pin, alternativ Geräte-Signatur oder Session-Cookie.'
    },
    tags: [{ name: 'status' }, { name: 'actions' }, { name: 'automation' }],
    components: {
      securitySchemes: {
        pinQuery: { type: 'apiKey', in: 'query', name: 'pin' },
        pinHeader: { type: 'apiKey', in: 'header', name: 'X-VitaDeck-Pin' },
        session: { type: 'apiKey', in: 'cookie', name: 'vd_session' }
      }
    },
    paths
  };
}

function docsHtml() {
  const rows = API_ENDPOINTS.map((entry) => `<tr><td><span class="method ${entry.method === 'GET' ? 'get' : 'post'}">${entry.method}</span></td><td><code>${escapeHtml(entry.path)}</code></td><td>${escapeHtml(entry.auth)}</td><td>${escapeHtml(entry.summary)}</td></tr>`).join('');
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vita Deck API</title><style>
body{margin:0;background:#08080a;color:#f2f3f5;font-family:'Segoe UI',sans-serif}
main{max-width:980px;margin:0 auto;padding:28px}
h1{margin:0 0 6px;font-size:24px;letter-spacing:.06em;color:#c9ced8}
p{color:#9a9aa2;line-height:1.55;margin:0 0 18px;font-size:13px}
table{width:100%;border-collapse:collapse;font-size:12px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #1c1c20;vertical-align:top}
th{color:#9a9aa2;text-transform:uppercase;letter-spacing:.08em;font-size:10px}
code{background:#131316;border:1px solid #2a2228;border-radius:6px;padding:2px 6px;color:#e8b7bb}
.method{display:inline-block;min-width:42px;text-align:center;border-radius:6px;padding:2px 6px;font-size:10px;font-weight:700}
.method.get{background:#14241d;color:#67e0a3}.method.post{background:#24161b;color:#ff8b8b}
.note{background:#131316;border:1px solid #2a2228;border-radius:10px;padding:12px;margin-top:18px;color:#9a9aa2;font-size:12px;line-height:1.6}
a{color:#67e0a3}
</style></head><body><main><h1>Vita Deck · Brücken-API</h1>
<p>Alle Datenrouten brauchen eine PIN (<code>?pin=</code> oder <code>X-VitaDeck-Pin</code>), eine gekoppelte Vita oder ein Session-Cookie. <code>/docs</code> und <code>/openapi.json</code> sind ohne PIN lesbar.</p>
<table><thead><tr><th>Methode</th><th>Pfad</th><th>Zugang</th><th>Beschreibung</th></tr></thead><tbody>${rows}</tbody></table>
<div class="note">OpenAPI: <a href="/openapi.json">/openapi.json</a> · Health: <a href="/api/ping">/api/ping</a> · Dashboard: <code>/dashboard?pin=…</code><br>Antworten sind JSON. Fehler haben die Form <code>{ ok: false, error: "…" }</code>. Schreibaktionen folgen den Rechten des gekoppelten Geräts.</div>
</main></body></html>`;
}

const MAX_LOG_BYTES = 512 * 1024;
const PAIR_TTL_MS = 60 * 1000;
const PAIR_APPROVAL_TTL_MS = 45 * 1000;
const DEVICE_SKEW_MS = 10 * 60 * 1000;
const SCREENSHOT_TTL_MS = 30 * 1000;
const REMOTE_TTL_MS = 20 * 1000;
const REMOTE_QUEUE_MAX = 8;
const WEBHOOK_QUEUE_MAX = 100;
const WEBHOOK_DEAD_MAX = 100;
const WEBHOOK_MAX_ATTEMPTS = 3;
const WEBHOOK_BACKOFF_MS = [1000, 5000, 15000];
const WEBHOOK_TIMEOUT_MS = 5000;
const READ_CACHE_MS = 3500;
const CLASS_NAMES = ['Titan', 'Jäger', 'Warlock'];
const CLASS_SHORT = ['TI', 'JÄ', 'WA'];
const BUCKET_NAMES = {
  1498876634: 'Kinetik',
  2465295065: 'Energie',
  953998645: 'Schwere',
  3448274439: 'Helm',
  3551918588: 'Arme',
  14239492: 'Brust',
  20886954: 'Beine',
  1585787867: 'Klassen-Item'
};
const LOCATION_NAMES = {
  vault: 'Tresor',
  backpack: 'Rucksack',
  equipped: 'Angelegt',
  postmaster: 'Postfach'
};
const BUCKET_GROUPS = {
  1498876634: 'WAFFEN',
  2465295065: 'WAFFEN',
  953998645: 'WAFFEN',
  3448274439: 'RÜSTUNG',
  3551918588: 'RÜSTUNG',
  14239492: 'RÜSTUNG',
  20886954: 'RÜSTUNG',
  1585787867: 'RÜSTUNG'
};
const READ_LIMIT_PER_MINUTE = 240;
const ACTION_LIMIT_PER_MINUTE = 120;
const AUTH_FAILURES_PER_MINUTE = 8;
const BUTTON_HEALTH_MAX = 200;
const D2_EXPECTED_PATHS = new Set(D2_ALL_PATHS.map(normalizePath));

function safeString(value, max = 160) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

// Pfad einer Tasten-Aktion, soweit er fest im Code der Brücke steht.
// Liefert eine Liste, weil Makros mehrere Schritte ausführen.
function stripToolPath(value) {
  const text = String(value == null ? '' : value).trim().split(/[?#]/)[0];
  return text.startsWith('/') && !text.startsWith('//') ? text : '';
}

function buttonToolPaths(button) {
  const op = String(button && button.op || '').toLowerCase();
  const target = String(button && button.target || '').trim();
  switch (op) {
    case 'view': return ['/action/view'];
    case 'view-next': return ['/action/view/next'];
    case 'view-prev': return ['/action/view/prev'];
    case 'focus': return ['/action/focus'];
    case 'toast': return ['/action/toast'];
    case 'vendor': return ['/action/vendor'];
    case 'collection': return ['/action/collection'];
    case 'week': return ['/action/week'];
    case 'vendors': return ['/action/vendors'];
    case 'picker': return ['/action/picker'];
    case 'character': return target === '-1' ? [] : ['/action/picker'];
    case 'postmaster-counter': return ['/action/postmaster/counter'];
    case 'xur-remind': return ['/action/xur/remind'];
    case 'webhook-test': return ['/action/webhook/test'];
    case 'batch': return ['/action/batch'];
    case 'workflow': return ['/action/workflow'];
    case 'loadout': return ['/action/loadout'];
    case 'loadout-missing': return ['/action/loadout/missing'];
    case 'loadout-next': return ['/action/loadout/next'];
    case 'loadout-prev': return ['/action/loadout/prev'];
    case 'checklist': return ['/action/checklist'];
    case 'checklist-toggle': return ['/action/checklist/toggle'];
    case 'checklist-add': return ['/action/checklist/add'];
    case 'checklist-reset': return ['/action/checklist/reset'];
    case 'checklist-delete': return ['/checklist/{id}'];
    case 'reminder-add': return ['/reminders'];
    case 'reminder-delete': return ['/reminders/{id}'];
    case 'overlay': {
      const mode = ['show', 'hide', 'enter', 'leave'].includes(target) ? `/${target}` : '';
      return [`/action/overlay${mode}`];
    }
    case 'click-through': return ['/action/click-through'];
    case 'inventory': return ['/action/inventory'];
    case 'postmaster': return ['/action/postmaster'];
    case 'dashboard': return ['/action/dashboard'];
    case 'settings': return ['/action/settings'];
    case 'notes': return ['/action/notes'];
    case 'mini': return ['/action/mini'];
    case 'xur-window': return ['/action/xur'];
    case 'refresh-inventory': return ['/action/refresh-inventory'];
    case 'refresh-wishlist': return ['/action/refresh-wishlist'];
    case 'digest': return ['/action/digest'];
    case 'collect-postmaster': return ['/action/collect-postmaster'];
    case 'refresh': return ['/action/refresh'];
    case 'game-launch': return ['/action/game/launch'];
    case 'job-cancel': return ['/jobs/{id}/cancel'];
    case 'custom': {
      const path = stripToolPath(target);
      return path ? [path] : [];
    }
    case 'macro': {
      const steps = String(button && button.target || '')
        .split(/[;\n]+/)
        .map((entry) => entry.trim().replace(/^(GET|POST)\s+/i, ''))
        .map(stripToolPath)
        .filter(Boolean)
        .slice(0, 8);
      return steps;
    }
    default:
      return [];
  }
}

function formatCount(value) {
  const number = Number(value) || 0;
  if (number >= 10000) return `${(number / 1000).toFixed(0)}k`;
  return String(number);
}

function formatDate(ms) {
  const value = Number(ms) || 0;
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('de-DE', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(value));
  } catch (error) {
    return '—';
  }
}

function formatClock(ms) {
  const value = Number(ms) || 0;
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('de-DE', {
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(value));
  } catch (error) {
    return '—';
  }
}

function relativeTime(ms) {
  const value = Number(ms) || 0;
  if (!value) return '—';
  const diff = value - Date.now();
  if (diff <= 0) return 'jetzt';
  const minutes = Math.floor(diff / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days} T ${hours} h`;
  if (hours > 0) return `${hours} h ${mins} min`;
  return `${Math.max(1, mins)} min`;
}

function compareVersions(left, right) {
  const a = String(left || '').split('.').map((part) => Number(part) || 0);
  const b = String(right || '').split('.').map((part) => Number(part) || 0);
  for (let index = 0; index < 3; index += 1) {
    if ((a[index] || 0) > (b[index] || 0)) return 1;
    if ((a[index] || 0) < (b[index] || 0)) return -1;
  }
  return 0;
}

function timezoneOffsetMinutes() {
  try {
    return -new Date().getTimezoneOffset();
  } catch (error) {
    return 0;
  }
}

function row(label, value, tone = 'normal', action = '', target = '') {
  return {
    label: safeString(label, 48),
    value: safeString(value, 32),
    tone,
    action: safeString(action, 16),
    target: safeString(target, 80)
  };
}

function view(key, title, subtitle, rows) {
  return {
    key,
    title: safeString(title, 40),
    sub: safeString(subtitle, 64),
    rows: (Array.isArray(rows) ? rows : []).slice(0, 20)
  };
}

function pinEquals(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  if (!a.length || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch (error) {
    return false;
  }
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer || Buffer.alloc(0)).digest('hex');
}

function hmacHex(key, data) {
  return crypto.createHmac('sha256', String(key || '')).update(String(data || '')).digest('hex');
}

function timingSafeHex(left, right) {
  const a = Buffer.from(String(left || '').toLowerCase());
  const b = Buffer.from(String(right || '').toLowerCase());
  if (!a.length || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch (error) {
    return false;
  }
}

function isPng(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length > 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
}

function rarityTone(item) {
  if (!item || typeof item !== 'object') return 'normal';
  if (item.owned === false || item.missing === true || item.available === false) return 'missing';
  const rarity = String(item.rarity || item.tier || '').toLowerCase();
  if (rarity === 'exotic') return 'exotic';
  if (rarity === 'legendary' || rarity === 'superior') return 'legendary';
  if (rarity === 'rare') return 'rare';
  if (rarity === 'uncommon') return 'uncommon';
  if (rarity === 'common' || rarity === 'basic') return 'common';
  const tier = Number(item.tierType || item.tier_type || (typeof item.rarity === 'number' ? item.rarity : 0));
  if (tier >= 6) return 'exotic';
  if (tier === 5) return 'legendary';
  if (tier === 4) return 'rare';
  if (tier === 3) return 'uncommon';
  if (tier >= 1) return 'common';
  return 'normal';
}

function missingCount(items) {
  return (Array.isArray(items) ? items : []).filter((item) => item && (item.owned === false || item.missing === true || item.available === false)).length;
}

function activitySummary(activities) {
  const entries = activities && activities.ok !== false && activities.activities && typeof activities.activities === 'object'
    ? Object.values(activities.activities).filter(Boolean)
    : [];
  if (!entries.length) return { key: '', name: '', mode: '' };
  const entry = entries.find((item) => /raid|nightfall|grandmaster|dungeon|crucible|pvp|gambit|prüfung|trial/i.test(`${item.modeName || ''} ${item.name || ''}`)) || entries[0];
  const text = `${entry.modeName || ''} ${entry.name || ''}`.toLowerCase();
  let key = '';
  if (/raid/.test(text)) key = 'raid';
  else if (/nightfall|grandmaster|\bgm\b/.test(text)) key = 'nightfall';
  else if (/crucible|\bpvp\b|gambit|prüfung|trial/.test(text)) key = 'pvp';
  else if (/dungeon|verlies/.test(text)) key = 'dungeon';
  return { key, name: safeString(entry.name || '', 48), mode: safeString(entry.modeName || '', 32) };
}

function primaryMacAddress() {
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (!entry.mac || entry.mac === '00:00:00:00:00:00') continue;
      if (/^169\.254\./.test(entry.address)) continue;
      return entry.mac.replace(/-/g, ':').toLowerCase();
    }
  }
  return '';
}

function lanAddresses() {
  const result = [];
  const interfaces = os.networkInterfaces();
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (/^169\.254\./.test(entry.address)) continue; // Link-Local/Virtual-Adapter
      if (/^0\./.test(entry.address)) continue;
      result.push({ name, address: entry.address });
    }
  }
  const rank = (address) => {
    if (/^192\.168\./.test(address)) return 0;
    if (/^10\./.test(address)) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return 2;
    return 3;
  };
  result.sort((a, b) => rank(a.address) - rank(b.address) || a.address.localeCompare(b.address));
  return result;
}

class DeckBridge {
  constructor(options) {
    this.getConfig = options.getConfig;
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.server = null;
    this.udp = null;
    this.running = false;
    this.port = 0;
    this.discoveryPort = Math.max(1024, Math.min(65535, Number(options.discoveryPort) || DISCOVERY_PORT));
    this.error = '';
    this.udpError = '';
    this.startedAt = 0;
    this.requests = 0;
    this.actionCount = 0;
    this.clients = new Map();
    this.rates = new Map();
    this.authFailures = new Map();
    this.cache = { key: '', at: 0, data: null, promise: null };
    this.extended = { at: 0, data: {}, staticAt: 0, staticData: {}, errors: [] };
    this.details = { key: '', at: 0, entries: [], errors: [] };
    this.vendorDetails = { key: '', at: 0, entries: [], errors: [] };
    this.itemDetails = { key: '', at: 0, entries: [], errors: [] };
    this.searchResults = { key: '', at: 0, entries: [], errors: [] };
    this.lastLoadouts = [];
    this.onLoadouts = typeof options.onLoadouts === 'function' ? options.onLoadouts : null;
    this.onPair = typeof options.onPair === 'function' ? options.onPair : null;
    this.onPairApprove = typeof options.onPairApprove === 'function' ? options.onPairApprove : null;
    this.onVitaLog = typeof options.onVitaLog === 'function' ? options.onVitaLog : null;
    this.onDeviceSeen = typeof options.onDeviceSeen === 'function' ? options.onDeviceSeen : null;
    this.onNotice = typeof options.onNotice === 'function' ? options.onNotice : null;
    this.onPairAudit = typeof options.onPairAudit === 'function' ? options.onPairAudit : null;
    this.galleryDir = typeof options.galleryDir === 'string' ? options.galleryDir : '';
    this.plugins = options.plugins && typeof options.plugins.run === 'function' ? options.plugins : null;
    this.icons = options.icons && typeof options.icons.get === 'function' ? options.icons : null;
    this.onDeviceRemove = typeof options.onDeviceRemove === 'function' ? options.onDeviceRemove : null;
    this.onDeckChange = typeof options.onDeckChange === 'function' ? options.onDeckChange : null;
    this.onDeviceAction = typeof options.onDeviceAction === 'function' ? options.onDeviceAction : null;
    this.onProfileAction = typeof options.onProfileAction === 'function' ? options.onProfileAction : null;
    this.itemIcons = new Map();
    this.lastAction = null;
    this.buttonCooldowns = new Map();
    this.discovered = false;
    this.bindAddress = '0.0.0.0';
    this.pairChallenges = new Map();
    this.pairRate = new Map();
    this.usedNonces = new Map();
    this.pairToken = null;
    this.lastScreenshot = null;
    this.screenshots = [];
    this.screenshotRequest = 0;
    this.screenshotClearRequest = 0;
    this.remoteRequest = null;
    this.remoteQueue = [];
    this.remoteQueues = new Map();
    this.remoteRequests = new Map();
    this.webhookQueue = [];
    this.webhookDead = [];
    this.webhookSeq = 0;
    this.webhookTimers = new Set();
    this.webhookBackoffMs = [...WEBHOOK_BACKOFF_MS];
    this.webhookTimeoutMs = WEBHOOK_TIMEOUT_MS;
    this.webhookMaxAttempts = WEBHOOK_MAX_ATTEMPTS;
    this.dnsLookup = typeof options.dnsLookup === 'function' ? options.dnsLookup : dns.promises.lookup;
    this.webhookSent = 0;
    this.webhookFailed = 0;
    this.onWebhookQueueChange = typeof options.onWebhookQueueChange === 'function' ? options.onWebhookQueueChange : null;
    this.onGroupSave = typeof options.onGroupSave === 'function' ? options.onGroupSave : null;
    this.onGroupDelete = typeof options.onGroupDelete === 'function' ? options.onGroupDelete : null;
    this.onActivity = typeof options.onActivity === 'function' ? options.onActivity : null;
    this.onActionState = typeof options.onActionState === 'function' ? options.onActionState : null;
    this.obs = options.obs && typeof options.obs.status === 'function' ? options.obs : null;
    this.webSessions = new Map();
    this.remoteSequence = 0;
    this.vitaState = null;
    this.logRequest = 0;
    this.lastVitaLogAt = 0;
    this.waiters = new Set();
    this.actionState = null;
    this.actionRunning = false;
    this.cancelRequested = false;
    this.readOnly = false;
    this.d2InFlight = new Map();
    this.d2EtagCache = new Map();
    this.d2RateLimitedUntil = 0;
    this.d2LastStatus = 0;
    this.d2Requests = 0;
    this.d2Errors = 0;
    this.d2ConsecutiveFailures = 0;
    this.d2CircuitOpenUntil = 0;
    this.d2LastLatencyMs = 0;
    this.d2LatencyHistory = [];
    this.d2EndpointStats = new Map();
    this.lastGoodStatus = null;
    this.d2Events = { abort: null, timer: null, connected: false, lastEventAt: 0, retryMs: 10000 };
    this.actionHistory = [];
    this.actionCounts = new Map();
    this.actionLabels = new Map();
    this.buttonHealthStats = new Map();
    this.notices = [];
    this.ruleHistory = [];
    this.automationSnooze = new Map();
    this.lastCards = null;
    this.lastActivitySummary = { key: '', name: '', mode: '' };
    this.lastActivityKey = '';
    this.activeActivityKey = '';
    this.lastAutoLoadoutAt = 0;
    this.lastActionButton = null;
    this.streamUntil = 0;
    this.streamFps = 1;
    this.noticeState = {};
    this.restorePersistedWebhooks();
  }

  start() {
    this.stop();
    const config = this.getConfig();
    const server = config.server || {};
    const port = Math.max(1024, Math.min(65535, Number(server.port) || 7374));
    const bindAddress = String(server.bindAddress || '0.0.0.0');
    this.port = port;
    this.bindAddress = bindAddress;

    const handler = (req, res) => {
      this.handleHttp(req, res).catch((error) => {
        this.log('error', `Brücke: ${error && error.message ? error.message : error}`);
        try {
          this.sendJson(res, 500, { ok: false, error: 'Interner Fehler in der Brücke.' });
        } catch (sendError) {
          // Antwort kann bereits gesendet worden sein.
        }
      });
    };

    try {
      this.server = http.createServer(handler);
      this.server.on('clientError', (error, socket) => {
        try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch (socketError) { /* egal */ }
      });
      this.server.on('error', (error) => {
        this.running = false;
        this.error = error && error.message ? error.message : String(error);
        this.log('error', `Brücke konnte Port ${port} nicht öffnen: ${this.error}`);
      });
      this.server.listen(port, bindAddress, () => {
        this.running = true;
        this.error = '';
        this.startedAt = Date.now();
        this.log('info', `Brücke läuft auf ${bindAddress}:${port} (LAN).`);
        if (server.discovery !== false) this.startDiscovery();
        this.startD2Events();
      });
    } catch (error) {
      this.running = false;
      this.error = error && error.message ? error.message : String(error);
      this.log('error', `Brücke konnte nicht gestartet werden: ${this.error}`);
    }

    this.resumeWebhooks();
    return this.status();
  }

  stop() {
    if (this.server) {
      try { this.server.close(); } catch (error) { /* egal */ }
      this.server = null;
    }
    if (this.udp) {
      try { this.udp.close(); } catch (error) { /* egal */ }
      this.udp = null;
    }
    this.stopD2Events();
    this.clearWebhookTimers();
    this.running = false;
    this.startedAt = 0;
    this.udpError = '';
    this.signalWaiters();
    return this.status();
  }

  signalWaiters() {
    for (const resolve of this.waiters) {
      try { resolve(); } catch (error) { /* egal */ }
    }
    this.waiters.clear();
  }

  waitForChange(timeoutMs) {
    const delay = Math.max(0, Math.min(20000, Number(timeoutMs) || 0));
    if (!delay) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.waiters.delete(finish);
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, delay);
      this.waiters.add(finish);
    });
  }

  stopD2Events() {
    if (this.d2Events.timer) {
      clearTimeout(this.d2Events.timer);
      this.d2Events.timer = null;
    }
    if (this.d2Events.abort) {
      try { this.d2Events.abort.abort(); } catch (error) { /* egal */ }
      this.d2Events.abort = null;
    }
    this.d2Events.connected = false;
  }

  startD2Events() {
    this.stopD2Events();
    const d2 = this.getConfig().d2 || {};
    const baseUrl = String(d2.baseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) return;
    const connect = async () => {
      if (!this.running) return;
      const controller = new AbortController();
      this.d2Events.abort = controller;
      try {
        const response = await fetch(`${baseUrl}/events`, {
          headers: {
            Accept: 'text/event-stream',
            ...(d2.token ? { 'X-D2-Token': d2.token } : {})
          },
          redirect: 'manual',
          signal: controller.signal
        });
        if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
        this.d2Events.connected = true;
        this.d2Events.retryMs = 10000;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (this.running) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            const text = line.trim();
            if (!text || text.startsWith(':')) continue;
            if (text.startsWith('event:') || text.startsWith('data:')) {
              this.d2Events.lastEventAt = Date.now();
              this.cache.at = 0;
              this.signalWaiters();
            }
          }
        }
      } catch (error) {
        if (error && error.name !== 'AbortError') {
          this.d2Events.retryMs = Math.min(60000, this.d2Events.retryMs * 1.5);
        }
      } finally {
        this.d2Events.connected = false;
        if (this.running) {
          this.d2Events.timer = setTimeout(() => { connect().catch(() => {}); }, this.d2Events.retryMs);
        }
      }
    };
    this.d2Events.timer = setTimeout(() => { connect().catch(() => {}); }, 6000);
  }

  startDiscovery() {
    if (this.udp) return;
    try {
      const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      socket.on('error', (error) => {
        this.udpError = error && error.message ? error.message : String(error);
        this.log('warn', `Server-Suche (UDP ${this.discoveryPort}) nicht verfügbar: ${this.udpError}`);
        try { socket.close(); } catch (closeError) { /* egal */ }
        if (this.udp === socket) this.udp = null;
      });
      socket.on('message', (message, remote) => {
        const text = message.toString('utf8').trim();
        if (!text.startsWith('VITADECK_DISCOVER_V1')) return;
        const hostname = safeString(os.hostname(), 40).replace(/\|/g, '-') || 'PC';
        const reply = `VITADECK_SERVER_V1|${this.port || 7374}|${hostname}|${PROTOCOL_VERSION}`;
        try {
          socket.send(Buffer.from(reply, 'utf8'), remote.port, remote.address);
          this.discovered = true;
          this.log('info', `Server-Suche beantwortet an ${remote.address}.`);
        } catch (error) {
          // Suche ist optional.
        }
      });
      socket.bind(this.discoveryPort, '0.0.0.0', () => {
        try { socket.setBroadcast(true); } catch (error) { /* egal */ }
        this.log('info', `Server-Suche aktiv (UDP ${this.discoveryPort}).`);
      });
      this.udp = socket;
    } catch (error) {
      this.udpError = error && error.message ? error.message : String(error);
    }
  }

  pruneClients() {
    const now = Date.now();
    const list = [...this.clients.entries()].sort((a, b) => b[1].lastSeen - a[1].lastSeen);
    for (let index = 0; index < list.length; index += 1) {
      if (index >= 20 || now - list[index][1].lastSeen > 1000 * 60 * 60 * 6) {
        this.clients.delete(list[index][0]);
      }
    }
  }

  touchClient(req, action, deviceId) {
    const ip = String((req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '') || 'unbekannt';
    const client = this.clients.get(ip) || {
      ip,
      name: 'PS Vita',
      version: '',
      deviceId: '',
      firstSeen: Date.now(),
      lastSeen: 0,
      requests: 0,
      actions: 0,
      clockSkew: 0,
      battery: null,
      charging: false,
      freeRamMb: null,
      uptimeSeconds: null,
      wifi: null
    };
    const headerName = safeString(req.headers['x-vita-deck-client'], 32);
    if (headerName) client.name = headerName;
    const headerVersion = safeString(req.headers['x-vita-deck-version'], 24);
    if (headerVersion) client.version = headerVersion;
    const headerTime = Number(req.headers['x-vita-time']) || 0;
    if (headerTime > 0) client.clockSkew = Date.now() - headerTime;
    const telemetry = (name) => {
      const value = Number(req.headers[name]);
      return Number.isFinite(value) ? value : null;
    };
    const battery = telemetry('x-vita-battery');
    if (battery !== null) client.battery = battery;
    const charging = telemetry('x-vita-charging');
    if (charging !== null) client.charging = charging === 1;
    const freeRam = telemetry('x-vita-freeram');
    if (freeRam !== null) client.freeRamMb = freeRam;
    const uptime = telemetry('x-vita-uptime');
    if (uptime !== null) client.uptimeSeconds = uptime;
    const wifi = telemetry('x-vita-wifi');
    if (wifi !== null) client.wifi = wifi === 1;
    if (deviceId) client.deviceId = safeString(deviceId, 32);
    client.lastSeen = Date.now();
    client.requests += 1;
    if (action) client.actions += 1;
    this.clients.set(ip, client);
    this.pruneClients();
    return client;
  }

  checkRate(ip, limit) {
    const bucket = this.rates.get(ip) || { count: 0, reset: Date.now() + 60000 };
    if (Date.now() > bucket.reset) {
      bucket.count = 0;
      bucket.reset = Date.now() + 60000;
    }
    bucket.count += 1;
    this.rates.set(ip, bucket);
    return bucket.count <= limit;
  }

  authBlocked(ip) {
    const bucket = this.authFailures.get(ip) || { count: 0, reset: Date.now() + 60000 };
    if (Date.now() > bucket.reset) {
      bucket.count = 0;
      bucket.reset = Date.now() + 60000;
    }
    if (bucket.count >= AUTH_FAILURES_PER_MINUTE) return true;
    return false;
  }

  registerAuthFailure(ip) {
    const bucket = this.authFailures.get(ip) || { count: 0, reset: Date.now() + 60000 };
    if (Date.now() > bucket.reset) {
      bucket.count = 0;
      bucket.reset = Date.now() + 60000;
    }
    bucket.count += 1;
    this.authFailures.set(ip, bucket);
  }

  latestClient() {
    const list = [...this.clients.values()].sort((a, b) => b.lastSeen - a.lastSeen);
    return list[0] || null;
  }

  status() {
    const config = this.getConfig();
    const port = this.port || (config.server && config.server.port) || 7374;
    const addresses = lanAddresses();
    const urls = addresses.map((entry) => `http://${entry.address}:${port}`);
    const clientList = [...this.clients.values()];
    const buttonHealth = this.buttonHealth();
    const devices = ((config.server && config.server.devices) || []).map((device) => {
      const client = clientList
        .filter((entry) => entry && entry.deviceId && entry.deviceId === device.id)
        .sort((a, b) => b.lastSeen - a.lastSeen)[0] || null;
      const state = device.state && typeof device.state === 'object' ? device.state : {};
      const lastSeen = Math.max(Number(device.lastSeen) || 0, client ? Number(client.lastSeen) || 0 : 0);
      const battery = client ? Number(client.battery) : NaN;
      return {
        id: device.id,
        name: device.name,
        createdAt: device.createdAt,
        lastSeen: device.lastSeen,
        lastPairAt: device.lastPairAt || 0,
        pairCount: device.pairCount || 0,
        lastIp: device.lastIp || '',
        lastVersion: device.lastVersion || '',
        profile: device.profile || '',
        consoleBound: device.consoleBound === true,
        rights: device.rights || {},
        expiresAt: device.expiresAt || 0,
        history: (Array.isArray(device.history) ? device.history.slice(-6) : []),
        state: device.state || null,
        page: Number(state.page) || 0,
        pages: Number(state.pages) || 0,
        mode: state.mode || '',
        overlay: state.overlay || '',
        battery: Number.isFinite(battery) ? battery : null,
        charging: client ? client.charging === true : false,
        online: Date.now() - lastSeen < 90000
      };
    });
    return {
      running: this.running,
      port,
      bindAddress: this.bindAddress || (config.server && config.server.bindAddress) || '0.0.0.0',
      error: this.error,
      udpError: this.udpError,
      protocol: PROTOCOL_VERSION,
      minClientVersion: MIN_CLIENT_VERSION,
      appVersion: APP_VERSION,
      fingerprint: this.serverFingerprint(),
      startedAt: this.startedAt,
      requests: this.requests,
      actions: this.actionCount,
      lastAction: this.lastAction,
      lastScreenshotAt: this.lastScreenshot ? this.lastScreenshot.at : 0,
      lastVitaLogAt: this.lastVitaLogAt,
      readOnly: this.readOnly === true,
      colorblind: config.ui && config.ui.colorblind === true,
      uiScale: Number(config.ui && config.ui.uiScale) || 1,
      action: this.actionState,
      stream: Date.now() < this.streamUntil,
      streamFps: this.streamFps,
      metrics: {
        actions: this.actionHistory.slice(-12),
        d2: this.d2Metrics(),
        usage: this.usageHeatmap(),
        ruleHistory: this.ruleHistory.slice(-20),
        buttonHealth
      },
      usage: [...this.actionCounts.entries()]
        .map(([id, count]) => ({ id, count, label: this.actionLabels.get(id) || id }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 24),
      usageMap: this.usageHeatmap(),
      heatmap: this.usageHeatmap(),
      notifications: this.automationRules(),
      ruleHistory: this.ruleHistory.slice(-20),
      localUrl: `http://127.0.0.1:${port}`,
      obs: this.obsStatus(),
      urls,
      interfaces: addresses,
      discovery: Boolean(this.udp),
      timeZoneOffset: timezoneOffsetMinutes(),
      localTime: Date.now(),
      legacyCompat: config.server.legacyCompat === true,
      pairApproval: config.server.pairApproval !== false,
      requireConsole: config.server.requireConsole === true,
      pinLength: MIN_PIN_LENGTH,
      devices,
      deviceGroups: this.deviceGroupList(),
      webhookQueue: this.webhookQueue.length,
      webhookDead: this.webhookDead.length,
      webhookQueueItems: this.publicWebhookQueue(),
      webhookDeadItems: this.publicWebhookDead(),
      webhookStats: this.webhookStats(),
      authFailures: [...this.authFailures.entries()]
        .filter(([, bucket]) => bucket && bucket.reset > Date.now())
        .map(([ip, bucket]) => ({ ip, count: bucket.count, resetAt: bucket.reset })),
      buttonHealth,
      lastGoodAt: this.lastGoodStatus ? this.lastGoodStatus.at : 0,
      sse: { connected: this.d2Events.connected === true, lastEventAt: this.d2Events.lastEventAt || 0 },
      vita: this.latestClient(),
      clients: [...this.clients.values()]
        .sort((a, b) => b.lastSeen - a.lastSeen)
        .map((client) => ({
          ...client,
          outdated: Boolean(client.version && compareVersions(client.version, MIN_CLIENT_VERSION) < 0),
          online: Date.now() - client.lastSeen < 90000
        })),
      pairing: (() => {
        if (config.server.oneTimePairing === false) return { oneTime: false, code: '', expires: 0 };
        const token = this.ensurePairToken();
        return { oneTime: true, code: token.code, expires: token.expires };
      })(),
      webSessions: [...this.webSessions.entries()].map(([, session]) => ({
        id: session.id,
        guest: session.guest === true,
        createdAt: session.at,
        expires: session.expires
      })).sort((a, b) => b.createdAt - a.createdAt).slice(0, 20),
      actions: this.actionHistory.slice(-20),
      d2: this.d2Summary()
    };
  }

  // OBS-Status für IPC, Dashboard und Diagnose. Enthält nie das Passwort.
  obsStatus() {
    if (this.obs && typeof this.obs.status === 'function') {
      try {
        return this.obs.status();
      } catch (error) {
        // Fallback unten: lieber ein leerer Status als eine kaputte Abfrage.
      }
    }
    const config = this.getConfig() || {};
    const obs = config.obs && typeof config.obs === 'object' ? config.obs : {};
    const map = obs.sceneMap && typeof obs.sceneMap === 'object' ? obs.sceneMap : {};
    return {
      enabled: obs.enabled === true,
      configured: Boolean(obs.url),
      url: String(obs.url || ''),
      connected: false,
      identified: false,
      connecting: false,
      connectedAt: 0,
      lastError: '',
      lastEventAt: 0,
      reconnectAttempts: 0,
      reconnectDueAt: 0,
      currentScene: '',
      lastSceneSent: '',
      lastActivity: '',
      knownActivity: '',
      sceneMap: {
        nightfall: String(map.nightfall || ''),
        pvp: String(map.pvp || ''),
        raid: String(map.raid || ''),
        other: String(map.other || '')
      },
      passwordSet: Boolean(obs.password),
      logs: []
    };
  }

  usageHeatmap() {
    const map = {};
    for (const entry of this.actionHistory) {
      const id = entry && entry.id ? String(entry.id) : '';
      if (!id) continue;
      map[id] = (map[id] || 0) + 1;
    }
    return map;
  }

  // Laufzeit-Gesundheit je Taste aus erfolgreichen und fehlgeschlagenen
  // Aktionen. Höchstens BUTTON_HEALTH_MAX ids, älteste fliegen zuerst raus.
  recordButtonHealth(button, ok, error, tookMs, at) {
    const id = safeString(button && button.id, 48);
    if (!id) return;
    let entry = this.buttonHealthStats.get(id);
    if (entry) this.buttonHealthStats.delete(id);
    if (!entry) entry = { ok: 0, fail: 0, samples: 0, totalMs: 0, lastError: '', lastAt: 0, toolPaths: [] };
    if (ok) {
      entry.ok += 1;
    } else {
      entry.fail += 1;
      entry.lastError = safeString(error, 120);
    }
    entry.samples += 1;
    entry.totalMs += Math.max(0, Math.round(Number(tookMs) || 0));
    entry.lastAt = Number(at) || Date.now();
    const paths = buttonToolPaths(button);
    if (paths.length) entry.toolPaths = paths;
    this.buttonHealthStats.set(id, entry);
    while (this.buttonHealthStats.size > BUTTON_HEALTH_MAX) {
      const oldest = this.buttonHealthStats.keys().next().value;
      this.buttonHealthStats.delete(oldest);
    }
  }

  buttonHealth() {
    const deck = this.getConfig().deck;
    const deckButtons = new Map();
    for (const page of (deck && Array.isArray(deck.pages) ? deck.pages : [])) {
      for (const button of (page && Array.isArray(page.buttons) ? page.buttons : [])) {
        const id = safeString(button && button.id, 48);
        if (id && !deckButtons.has(id)) deckButtons.set(id, button);
      }
    }
    const health = {};
    for (const [id, entry] of this.buttonHealthStats) {
      const button = deckButtons.get(id);
      const paths = button ? buttonToolPaths(button) : (entry.toolPaths || []);
      const item = {
        ok: entry.ok,
        fail: entry.fail,
        lastError: entry.lastError,
        lastAt: entry.lastAt,
        avgMs: entry.samples ? Math.round(entry.totalMs / entry.samples) : 0
      };
      if (paths.length) {
        item.paths = paths.slice(0, 4);
        item.openapiMissing = paths.some((path) => !D2_EXPECTED_PATHS.has(normalizePath(path)));
      }
      health[id] = item;
    }
    return health;
  }

  snoozeUntilFor(id) {
    const key = String(id || '');
    if (!key) return 0;
    const until = Number(this.automationSnooze.get(key)) || 0;
    if (until && until <= Date.now()) {
      this.automationSnooze.delete(key);
      return 0;
    }
    return until;
  }

  automationRules(options = {}) {
    const redact = options && options.redact === true;
    const rules = Array.isArray(this.getConfig().notifications) ? this.getConfig().notifications : [];
    if (redact) {
      return rules.map((rule) => ({
        id: safeString(rule && rule.id, 40),
        title: safeString(rule && rule.title, 48),
        metric: safeString(rule && rule.metric, 24),
        operator: safeString(rule && rule.operator, 8),
        value: Number(rule && rule.value) || 0,
        enabled: rule && rule.enabled !== false,
        snoozeUntil: this.snoozeUntilFor(rule && rule.id)
      }));
    }
    return rules.map((rule) => {
      const copy = {
        ...rule,
        webhookSecretSet: Boolean(rule && rule.webhookSecret),
        actions: ruleActions(rule),
        snoozeUntil: this.snoozeUntilFor(rule && rule.id)
      };
      delete copy.webhookSecret;
      delete copy.webhookSecretEnc;
      return copy;
    });
  }

  // Gast-Antworten und /api/metrics enthalten keine Webhook-URLs oder
  // Profil-Ziele aus Automationsregeln und der Regel-Historie.
  redactRuleHistory(entries) {
    return (Array.isArray(entries) ? entries : []).map((entry) => {
      const item = entry && typeof entry === 'object' ? entry : {};
      const actions = (Array.isArray(item.actions) ? item.actions : []).map((action) => {
        const type = safeString(action && action.type, 12);
        if (type === 'webhook' || type === 'profile') return { type, value: 'redacted' };
        return { type, value: safeString(action && action.value, 200) };
      });
      return {
        at: Number(item.at) || 0,
        ruleId: safeString(item.ruleId, 40),
        title: safeString(item.title, 48),
        value: Number(item.value) || 0,
        actions
      };
    });
  }

  redactGuestPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
    const copy = { ...payload };
    if (Array.isArray(copy.notifications)) {
      copy.notifications = this.automationRules({ redact: true });
    }
    if (Array.isArray(copy.ruleHistory)) {
      copy.ruleHistory = this.redactRuleHistory(copy.ruleHistory);
    }
    if (copy.buttonHealth && typeof copy.buttonHealth === 'object') {
      const health = {};
      for (const [id, entry] of Object.entries(copy.buttonHealth)) {
        if (!entry || typeof entry !== 'object') continue;
        health[id] = { ...entry, lastError: entry.lastError ? 'redacted' : '' };
      }
      copy.buttonHealth = health;
    }
    return copy;
  }

  findAutomationRule(id) {
    const key = String(id || '');
    if (!key) return null;
    const rules = Array.isArray(this.getConfig().notifications) ? this.getConfig().notifications : [];
    return rules.find((rule) => rule && String(rule.id) === key) || null;
  }

  evaluateAutomationRule(rule, cards, activity) {
    const source = cards && typeof cards === 'object' ? cards : {};
    const current = activity && typeof activity === 'object' ? activity : this.lastActivitySummary;
    const raw = rule.metric === 'xurActive' ? (source.xurActive === true ? 1 : 0) : Number(source[rule.metric]) || 0;
    const threshold = Number(rule.value) || 0;
    const valueMatched = rule.operator === 'lte' ? raw <= threshold
      : rule.operator === 'eq' ? raw === threshold
        : raw >= threshold;
    const windowOk = inTimeWindow(rule.windowStart, rule.windowEnd);
    const wantedActivity = String(rule.activity || '').trim().toLowerCase();
    const activityParts = [current.key, current.name, current.mode];
    if (!current.key) activityParts.push(this.activeActivityKey);
    const activityText = activityParts.filter(Boolean).join(' ').toLowerCase();
    const activityOk = !wantedActivity || activityText.includes(wantedActivity);
    const snoozeUntil = this.snoozeUntilFor(rule.id);
    const snoozed = snoozeUntil > Date.now();
    return {
      value: raw,
      threshold,
      valueMatched,
      windowOk,
      activityOk,
      activityText,
      snoozeUntil,
      snoozed,
      matched: Boolean(valueMatched && windowOk && activityOk && !snoozed)
    };
  }

  snoozeAutomation(id, minutes) {
    const rule = this.findAutomationRule(id);
    if (!rule) return { ok: false, error: 'Benachrichtigungsregel nicht gefunden.' };
    const requested = minutes == null || minutes === '' ? 30 : Number(minutes);
    if (!Number.isFinite(requested)) return { ok: false, error: 'Minuten sind ungültig.' };
    const value = Math.max(0, Math.min(10080, Math.round(requested)));
    const key = String(rule.id);
    if (!value) {
      this.automationSnooze.delete(key);
      return { ok: true, id: key, minutes: 0, snoozeUntil: 0 };
    }
    const snoozeUntil = Date.now() + value * 60000;
    this.automationSnooze.set(key, snoozeUntil);
    return { ok: true, id: key, minutes: value, snoozeUntil };
  }

  testAutomation(id) {
    const rule = this.findAutomationRule(id);
    if (!rule) return { ok: false, error: 'Benachrichtigungsregel nicht gefunden.' };
    const cards = this.lastCards || (this.d2 && this.d2.data && this.d2.data.cards) || {};
    const result = this.evaluateAutomationRule(rule, cards, this.lastActivitySummary);
    const reasons = [];
    if (!result.windowOk) reasons.push('außerhalb des Zeitfensters');
    if (!result.activityOk) reasons.push('Aktivität passt nicht');
    if (!result.valueMatched) reasons.push('Schwelle nicht erreicht');
    if (result.snoozed) reasons.push('Regel ist stummgeschaltet');
    return {
      ok: true,
      id: String(rule.id),
      title: rule.title || '',
      metric: rule.metric,
      operator: rule.operator,
      value: result.value,
      threshold: result.threshold,
      windowOk: result.windowOk,
      activityOk: result.activityOk,
      valueMatched: result.valueMatched,
      snoozed: result.snoozed,
      snoozeUntil: result.snoozeUntil,
      matched: result.matched,
      reason: reasons.length ? reasons.join(', ') : 'Bedingung erfüllt.'
    };
  }

  auditSnapshot() {
    const config = this.getConfig();
    const server = (config && config.server) || {};
    const devices = (Array.isArray(server.devices) ? server.devices : []).map((device) => ({
      id: String(device.id || ''),
      name: String(device.name || ''),
      createdAt: Number(device.createdAt) || 0,
      lastSeen: Number(device.lastSeen) || 0,
      lastPairAt: Number(device.lastPairAt) || 0,
      pairCount: Number(device.pairCount) || 0,
      lastIp: String(device.lastIp || ''),
      lastVersion: String(device.lastVersion || ''),
      profile: String(device.profile || ''),
      consoleBound: device.consoleBound === true,
      expiresAt: Number(device.expiresAt) || 0,
      state: device.state || null,
      history: Array.isArray(device.history) ? device.history.map((entry) => ({
        at: Number(entry && entry.at) || 0,
        id: String((entry && entry.id) || ''),
        label: String((entry && entry.label) || ''),
        op: String((entry && entry.op) || ''),
        ok: !entry || entry.ok !== false
      })) : []
    }));
    return {
      ok: true,
      exportedAt: Date.now(),
      appVersion: APP_VERSION,
      actions: this.actionHistory.map((entry) => ({ ...entry })),
      pairAudit: (Array.isArray(server.pairAudit) ? server.pairAudit : []).map((entry) => ({ ...entry })),
      devices
    };
  }

  d2Summary() {
    const config = this.getConfig();
    const data = this.d2 && this.d2.data;
    return {
      baseUrl: config.d2.baseUrl,
      hasToken: Boolean(config.d2.token),
      online: Boolean(this.d2 && this.d2.online),
      error: (this.d2 && this.d2.error) || '',
      checkedAt: (this.d2 && this.d2.checkedAt) || 0,
      rateLimitedUntil: this.d2RateLimitedUntil || 0,
      player: (data && data.summary && data.summary.player) || '',
      cards: data ? data.cards : null
    };
  }

  recordD2Latency(ms) {
    this.d2LastLatencyMs = Math.max(0, Math.round(Number(ms) || 0));
    this.d2LatencyHistory.push({ at: Date.now(), ms: this.d2LastLatencyMs });
    if (this.d2LatencyHistory.length > 60) this.d2LatencyHistory.shift();
  }

  recordD2Endpoint(pathname, ms) {
    const path = String(pathname || '').split('?')[0].slice(0, 80) || '/';
    const value = Math.max(0, Math.round(Number(ms) || 0));
    const entry = this.d2EndpointStats.get(path) || { path, count: 0, total: 0, max: 0, last: 0 };
    entry.count += 1;
    entry.total += value;
    entry.max = Math.max(entry.max, value);
    entry.last = value;
    this.d2EndpointStats.set(path, entry);
    while (this.d2EndpointStats.size > 80) {
      this.d2EndpointStats.delete(this.d2EndpointStats.keys().next().value);
    }
  }

  compareOpenApi(text) {
    const paths = new Set();
    let inPaths = false;
    for (const line of String(text || '').split(/\r?\n/)) {
      if (/^paths:\s*$/.test(line)) { inPaths = true; continue; }
      if (!inPaths) continue;
      if (/^\S/.test(line)) break;
      const match = line.match(/^ {2}(\/[^:]+):\s*$/);
      if (match) paths.add(normalizePath(match[1]));
    }
    const expected = new Set(D2_ALL_PATHS.map(normalizePath));
    const added = [...paths].filter((entry) => !expected.has(entry)).sort();
    const removed = [...expected].filter((entry) => !paths.has(entry)).sort();
    return { ok: removed.length === 0, count: paths.size, added, removed };
  }

  async preflightLoadout(id) {
    const target = String(id || '').trim();
    if (!target) return { ok: false, error: 'Kein Loadout ausgewählt.' };
    try {
      const data = await this.d2Fetch(`/loadout?id=${encodeURIComponent(target)}`, { timeout: 8000 });
      const items = Array.isArray(data.items) ? data.items : (Array.isArray(data.loadout && data.loadout.items) ? data.loadout.items : []);
      const missing = items.filter((item) => item && (item.missing === true || item.owned === false)).map((item) => safeString(item.name || item.label || item.itemHash, 48));
      const used = items.filter((item) => item && Number(item.quantity) > 0).length;
      return { ok: true, id: target, total: items.length, used, missing, checkedAt: Date.now() };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  async d2OpenApiDiff(baseUrl, token, hmac) {
    const configured = this.getConfig().d2 || {};
    const target = String(baseUrl == null ? configured.baseUrl || '' : baseUrl).trim().replace(/\/+$/, '');
    if (!target) return { ok: false, error: 'Keine Destiny-2-Tool-Adresse eingestellt.' };
    const secret = String(token == null ? configured.token || '' : token).trim();
    const signHmac = hmac == null ? configured.hmac === true : hmac === true;
    const url = new URL('/openapi.yaml', `${target}/`);
    const headers = {
      Accept: 'text/yaml, text/plain',
      'User-Agent': `VitaDeck/${APP_VERSION}`
    };
    if (secret) headers['X-D2-Token'] = secret;
    if (signHmac && secret) {
      const timestamp = Math.floor(Date.now() / 1000);
      headers['X-D2-Timestamp'] = String(timestamp);
      headers['X-D2-Signature'] = this.d2HmacSignature('GET', url, timestamp, '', secret);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(url, { headers, signal: controller.signal });
      if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
      return this.compareOpenApi(await response.text());
    } catch (error) {
      return { ok: false, error: error && error.message ? error.message : 'OpenAPI nicht lesbar.' };
    } finally {
      clearTimeout(timer);
    }
  }

  d2Metrics() {
    return {
      requests: this.d2Requests,
      errors: this.d2Errors,
      consecutiveFailures: this.d2ConsecutiveFailures,
      circuitOpenUntil: this.d2CircuitOpenUntil,
      lastLatencyMs: this.d2LastLatencyMs,
      latencyHistory: this.d2LatencyHistory.slice(-30),
      endpoints: [...this.d2EndpointStats.values()]
        .map((entry) => ({
          path: entry.path,
          count: entry.count,
          avg: entry.count ? Math.round(entry.total / entry.count) : 0,
          max: entry.max,
          last: entry.last
        }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      lastStatus: this.d2LastStatus,
      rateLimitedUntil: this.d2RateLimitedUntil
    };
  }

  startStream(seconds = 60, fps = 1) {
    const duration = Math.max(5, Math.min(300, Number(seconds) || 60));
    this.streamFps = Math.max(1, Math.min(4, Number(fps) || 1));
    this.streamUntil = Date.now() + duration * 1000;
    this.signalWaiters();
    return { ok: true, until: this.streamUntil, fps: this.streamFps };
  }

  stopStream() {
    this.streamUntil = 0;
    this.signalWaiters();
    return { ok: true };
  }

  async handleHttp(req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const ip = String((req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '') || 'unbekannt';
    const pathname = url.pathname;
    this.requests += 1;

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Vita-Deck', String(PROTOCOL_VERSION));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === '/api/ping' || pathname === '/api/health') {
      const config = this.getConfig();
      this.sendJson(res, 200, {
        ok: true,
        app: 'Vita Deck',
        version: APP_VERSION,
        protocol: PROTOCOL_VERSION,
        name: safeString(os.hostname(), 40),
        running: this.running,
        serverTime: Date.now(),
        timeZoneOffset: timezoneOffsetMinutes(),
        pairing: true,
        minClientVersion: MIN_CLIENT_VERSION,
        legacyCompat: config.server.legacyCompat === true,
        pairApproval: config.server.pairApproval !== false,
        requireDevice: config.server.requireDevice === true,
        requireHeader: config.server.requireHeader !== false
      });
      return;
    }

    if (pathname === '/') {
      this.sendHtml(res, 200, `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vita Deck Brücke</title><style>
        body{margin:0;background:#08080a;color:#f2f3f5;font-family:Segoe UI,sans-serif;display:grid;place-items:center;min-height:100vh}
        main{max-width:640px;padding:32px;border:1px solid #2a2228;border-radius:18px;background:#131316}
        h1{margin:0 0 6px;font-size:26px}p{color:#9a9aa2;line-height:1.55}code{background:#08080a;border:1px solid #33262c;padding:2px 6px;border-radius:6px;color:#ff7a7a}
        .ok{display:inline-block;margin-bottom:14px;padding:4px 10px;border-radius:999px;background:#14241d;color:#67e0a3;font-size:12px;font-weight:600}
      </style></head><body><main><span class="ok">BRÜCKE AKTIV</span><h1>Vita Deck</h1>
      <p>Diese Brücke verbindet deine PlayStation Vita mit dem Destiny 2 Tool. Öffne die Vita-App <strong>Vita Deck</strong> und gib die IP dieses PCs sowie die PIN aus der PC-App ein.</p>
      <p>Status: <code>/api/ping</code> · Deck: <code>/api/config</code> · Live-Daten: <code>/api/status</code> · Aktionen: <code>/api/action</code></p>
      <p>Alle Daten-Endpunkte benötigen die PIN oder ein gekoppeltes Gerät.</p></main></body></html>`);
      return;
    }

    if (pathname === '/api/hello') {
      const client = this.touchClient(req, false);
      this.sendJson(res, 200, {
        ok: true,
        app: 'Vita Deck',
        version: APP_VERSION,
        protocol: PROTOCOL_VERSION,
        client: client.ip,
        name: safeString(os.hostname(), 40),
        fingerprint: this.serverFingerprint()
      });
      return;
    }

    const runtimeConfig = this.getConfig();
    if (!ipAllowed(ip, runtimeConfig.server.allowlist)) {
      this.log('warn', `Zugriff von nicht erlaubter IP ${ip} abgelehnt.`);
      this.sendJson(res, 403, { ok: false, error: 'Diese IP ist nicht erlaubt.' });
      return;
    }

    if (pathname === '/openapi.json' && req.method === 'GET') {
      this.sendJson(res, 200, openApiDocument());
      return;
    }
    if (pathname === '/docs' && req.method === 'GET') {
      this.sendHtml(res, 200, docsHtml());
      return;
    }

    if (pathname === '/manifest.webmanifest' && req.method === 'GET') {
      const supplied = safeString(url.searchParams.get('pin') || '', 12);
      if (!pinEquals(supplied, runtimeConfig.server.pin)) {
        this.sendJson(res, 401, { ok: false, error: 'PIN fehlt.' });
        return;
      }
      this.sendJson(res, 200, {
        name: 'Vita Deck Dashboard',
        short_name: 'Vita Deck',
        description: 'Deck-Steuerung und Destiny-2-Status der Vita.',
        start_url: `/dashboard?pin=${encodeURIComponent(supplied)}`,
        scope: '/',
        display: 'standalone',
        background_color: '#08080a',
        theme_color: '#e11b22',
        icons: [
          { src: '/pwa-icon.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-icon.png', sizes: '512x512', type: 'image/png' }
        ],
        shortcuts: [
          { name: 'Dashboard', url: `/dashboard?pin=${encodeURIComponent(supplied)}` },
          { name: 'Overlay', url: `/overlay?pin=${encodeURIComponent(supplied)}` },
          { name: 'Screenshots', url: `/gallery?pin=${encodeURIComponent(supplied)}` }
        ],
        share_target: {
          action: '/dashboard',
          method: 'GET',
          enctype: 'application/x-www-form-urlencoded',
          params: { title: 'title', text: 'text', url: 'url' }
        }
      });
      return;
    }
    if (pathname === '/pwa-icon.png' && req.method === 'GET') {
      try {
        const icon = fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.png'));
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': icon.length, 'Cache-Control': 'public, max-age=86400' });
        res.end(icon);
      } catch (error) {
        res.writeHead(404);
        res.end();
      }
      return;
    }
    if (pathname === '/sw.js' && req.method === 'GET') {
      const sw = `const CACHE='vitadeck-pwa-v2';
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['/pwa-icon.png'])));self.skipWaiting();});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==location.origin)return;
  if(url.pathname.startsWith('/api/'))return;
  e.respondWith(fetch(req).then(res=>{
    if(res&&res.ok&&(req.mode==='navigate'||url.pathname==='/pwa-icon.png')){
      const copy=res.clone();
      caches.open(CACHE).then(c=>c.put(req,copy)).catch(()=>{});
    }
    return res;
  }).catch(()=>caches.match(req).then(hit=>hit||caches.match('/pwa-icon.png'))));
});`;
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Content-Length': Buffer.byteLength(sw), 'Cache-Control': 'no-cache' });
      res.end(sw);
      return;
    }

    if (pathname === '/overlay' && req.method === 'GET') {
      const supplied = safeString(url.searchParams.get('pin') || '', 12);
      if (!pinEquals(supplied, runtimeConfig.server.pin)) {
        this.sendHtml(res, 401, '<!doctype html><meta charset="utf-8"><body style="background:transparent;color:#f2f3f5;font-family:Segoe UI,sans-serif;padding:24px"><h1>PIN fehlt</h1><p>Overlay mit ?pin=… öffnen.</p></body>');
        return;
      }
      this.sendHtml(res, 200, overlayHtml(supplied));
      return;
    }

    if (pathname === '/dashboard' && req.method === 'GET') {
      const supplied = safeString(url.searchParams.get('pin') || '', 12);
      const pinOk = pinEquals(supplied, runtimeConfig.server.pin);
      // Das installierte PWA öffnet /dashboard beim Teilen ohne PIN-Parameter.
      // Eine bestehende Web-Session (Cookie) darf das Dashboard daher ebenfalls laden.
      const session = pinOk ? null : this.webSessionFromRequest(req);
      if (!pinOk && !session) {
        this.sendHtml(res, 401, '<!doctype html><meta charset="utf-8"><body style="background:#08080a;color:#f2f3f5;font-family:Segoe UI,sans-serif;padding:32px"><h1>PIN fehlt</h1><p>Dashboard mit ?pin=… öffnen.</p></body>');
        return;
      }
      this.sendHtml(res, 200, dashboardHtml(pinOk ? supplied : ''));
      return;
    }

    if (pathname === '/gallery' && req.method === 'GET') {
      const supplied = safeString(url.searchParams.get('pin') || '', 12);
      if (!pinEquals(supplied, runtimeConfig.server.pin)) {
        this.sendHtml(res, 401, '<!doctype html><meta charset="utf-8"><body style="background:#08080a;color:#f2f3f5;font-family:Segoe UI,sans-serif;padding:32px"><h1>PIN fehlt</h1></body>');
        return;
      }
      const entries = [];
      try {
        if (this.galleryDir && fs.existsSync(this.galleryDir)) {
          for (const entry of fs.readdirSync(this.galleryDir, { withFileTypes: true })) {
            if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.vddeck')) continue;
            const file = path.join(this.galleryDir, entry.name);
            let title = entry.name;
            try { title = JSON.parse(fs.readFileSync(file, 'utf8')).name || title; } catch (error) { /* egal */ }
            entries.push({ name: entry.name, title, size: fs.statSync(file).size, at: fs.statSync(file).mtimeMs });
          }
        }
      } catch (error) { /* leere Galerie */ }
      entries.sort((a, b) => b.at - a.at);
      const rows = entries.length
        ? entries.map((entry) => `<div class="row"><div><strong>${escapeHtml(entry.title)}</strong><br><span>${Math.round(entry.size / 1024)} KB</span></div><a href="/gallery/${encodeURIComponent(entry.name)}?pin=${encodeURIComponent(supplied)}">Laden</a></div>`).join('')
        : '<p>Noch keine Decks in der Galerie.</p>';
      this.sendHtml(res, 200, `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vita Deck Galerie</title><style>body{margin:0;background:#08080a;color:#f2f3f5;font-family:Segoe UI,sans-serif}main{max-width:720px;margin:0 auto;padding:24px}h1{color:#c9ced8}.row{display:flex;justify-content:space-between;align-items:center;gap:12px;background:#131316;border:1px solid #2a2228;border-radius:10px;padding:12px;margin:8px 0}a{color:#67e0a3}span{color:#9a9aa2;font-size:11px}</style></head><body><main><h1>Vita Deck Galerie</h1><p>Decks aus der PC-Galerie. Download als <code>.vddeck</code>.</p>${rows}</main></body></html>`);
      return;
    }
    if (pathname.startsWith('/gallery/') && req.method === 'GET') {
      const supplied = safeString(url.searchParams.get('pin') || '', 12);
      if (!pinEquals(supplied, runtimeConfig.server.pin)) {
        this.sendJson(res, 401, { ok: false, error: 'PIN fehlt.' });
        return;
      }
      const name = path.basename(decodeURIComponent(pathname.slice('/gallery/'.length)));
      if (!name.toLowerCase().endsWith('.vddeck') || !this.galleryDir) {
        this.sendJson(res, 404, { ok: false, error: 'Deck nicht gefunden.' });
        return;
      }
      const file = path.join(this.galleryDir, name);
      if (!fs.existsSync(file)) {
        this.sendJson(res, 404, { ok: false, error: 'Deck nicht gefunden.' });
        return;
      }
      const data = fs.readFileSync(file);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': data.length,
        'Content-Disposition': `attachment; filename="${name.replace(/"/g, '')}"`,
        'Cache-Control': 'no-store'
      });
      res.end(data);
      return;
    }

    if (pathname === '/api/pair/challenge' && req.method === 'GET') {
      if (!this.checkPairRate(ip)) {
        this.sendJson(res, 429, { ok: false, error: 'Zu viele Kopplungsversuche. Bitte kurz warten.' });
        return;
      }
      const nonce = crypto.randomBytes(24).toString('hex');
      this.pairChallenges.set(nonce, { ip, expires: Date.now() + PAIR_TTL_MS });
      this.prunePairChallenges();
      this.sendJson(res, 200, {
        ok: true,
        nonce,
        expires: Date.now() + PAIR_TTL_MS,
        serverTime: Date.now(),
        serverName: safeString(os.hostname(), 40),
        version: APP_VERSION,
        protocol: PROTOCOL_VERSION
      });
      return;
    }

    let rawBody = Buffer.alloc(0);
    let body = {};
    if (req.method === 'POST') {
      const maxBytes = pathname === '/api/vita/screenshot'
        ? MAX_SCREENSHOT_BYTES
        : pathname === '/api/vita/log'
          ? MAX_LOG_BYTES
          : MAX_BODY_BYTES;
      const read = await this.readBody(req, maxBytes);
      if (read === null) {
        this.sendJson(res, 413, { ok: false, error: 'Anfrage zu groß.' });
        return;
      }
      rawBody = read.raw;
      body = read.json;
    }

    if (pathname === '/api/session' && req.method === 'POST') {
      const session = this.createWebSession(body && body.pin);
      if (!session.ok) {
        this.registerAuthFailure(ip);
        this.sendJson(res, 401, session);
        return;
      }
      res.setHeader('Set-Cookie', `vd_session=${session.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`);
      this.sendJson(res, 200, { ok: true, expires: session.expires });
      return;
    }

    if (pathname === '/api/pair' && req.method === 'POST') {
      if (!this.checkPairRate(ip)) {
        this.sendJson(res, 429, { ok: false, error: 'Zu viele Kopplungsversuche. Bitte kurz warten.' });
        return;
      }
      await this.handlePair(res, ip, body);
      return;
    }

    const isActionPath = pathname === '/api/action' || pathname.startsWith('/api/action/');
    const limit = isActionPath ? ACTION_LIMIT_PER_MINUTE : READ_LIMIT_PER_MINUTE;
    if (!this.checkRate(ip, limit)) {
      this.sendJson(res, 429, { ok: false, error: 'Zu viele Anfragen. Bitte kurz warten.' });
      return;
    }

    if (this.authBlocked(ip)) {
      this.sendJson(res, 429, { ok: false, error: 'Zu viele falsche Anmeldeversuche. In einer Minute erneut versuchen.' });
      return;
    }

    const auth = this.authenticate(req, url, rawBody, ip);
    if (!auth.ok) {
      this.sendJson(res, auth.status || 401, auth.body || { ok: false, error: 'Nicht autorisiert.' });
      return;
    }
    if (auth.guest) res.vdGuest = true;
    if (auth.guest && req.method !== 'GET') {
      this.sendJson(res, 403, { ok: false, error: 'Gastzugang ist nur lesend.' });
      return;
    }
    if (pathname === '/api/guest' && req.method === 'POST') {
      const guest = this.createWebSession(this.getConfig().server.pin, { guest: true, minutes: 60 });
      if (!guest.ok) {
        this.sendJson(res, 403, guest);
        return;
      }
      const host = String(req.headers.host || `127.0.0.1:${this.port || 7374}`);
      const link = `${req.socket && req.socket.encrypted ? 'https' : 'http'}://${host}/dashboard?guest=${guest.token}`;
      this.sendJson(res, 200, { ok: true, expires: guest.expires, url: link });
      return;
    }

    this.touchClient(req, isActionPath, auth.device ? auth.device.id : '');
    const deviceRights = auth.device && auth.device.rights ? auth.device.rights : null;
    const deviceMay = (name) => !deviceRights || deviceRights[name] !== false;
    const buttonAllowlist = deviceRights && Array.isArray(deviceRights.buttons)
      ? deviceRights.buttons.filter((entry) => typeof entry === 'string' && entry)
      : [];
    const buttonMay = (id) => !buttonAllowlist.length || buttonAllowlist.includes(id);
    if (isActionPath && !deviceMay('actions')) {
      this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Aktionen ausführen.' });
      return;
    }
    const deviceDeck = auth.device ? this.deckForDevice(auth.device) : this.getConfig().deck;

    if (req.method === 'POST' && pathname === '/api/deck/page') {
      if (!deviceMay('deckEdit')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf das Deck nicht ändern.' });
        return;
      }
      const op = safeString(body.op, 16);
      const index = Math.round(Number(body.index) || 0);
      const config = this.getConfig();
      const deck = config && config.deck;
      if (!deck || !Array.isArray(deck.pages) || !deck.pages.length) {
        this.sendJson(res, 400, { ok: false, error: 'Deck fehlt.' });
        return;
      }
      if (index < 0 || index >= deck.pages.length) {
        this.sendJson(res, 400, { ok: false, error: 'Seite ungültig.' });
        return;
      }
      if (!['add', 'duplicate', 'delete', 'rename', 'move'].includes(op)) {
        this.sendJson(res, 400, { ok: false, error: 'Unbekannter Vorgang.' });
        return;
      }
      if (op === 'delete' && deck.pages.length <= 1) {
        this.sendJson(res, 400, { ok: false, error: 'Die letzte Seite kann nicht gelöscht werden.' });
        return;
      }
      if ((op === 'add' || op === 'duplicate') && deck.pages.length >= 8) {
        this.sendJson(res, 400, { ok: false, error: 'Maximal 8 Seiten.' });
        return;
      }
      const next = JSON.parse(JSON.stringify(deck));
      if (op === 'delete') {
        next.pages.splice(index, 1);
      } else if (op === 'rename') {
        const name = safeString(body.name, 20);
        if (!name) {
          this.sendJson(res, 400, { ok: false, error: 'Name fehlt.' });
          return;
        }
        next.pages[index].name = name;
      } else if (op === 'move') {
        const to = Math.round(Number(body.to));
        if (!Number.isFinite(to) || to < 0 || to >= next.pages.length) {
          this.sendJson(res, 400, { ok: false, error: 'Zielseite ungültig.' });
          return;
        }
        if (to !== index) {
          const [page] = next.pages.splice(index, 1);
          next.pages.splice(to, 0, page);
        }
      } else {
        const source = next.pages[index];
        const page = op === 'duplicate'
          ? JSON.parse(JSON.stringify(source))
          : {
            id: `page_${Date.now().toString(36)}`,
            name: 'Neue Seite',
            cols: source.cols || 4,
            rows: source.rows || 2,
            buttons: []
          };
        page.name = safeString(page.name, 20) || 'Neue Seite';
        next.pages.splice(index + 1, 0, page);
      }
      if (this.onDeckChange) this.onDeckChange(next);
      this.log('info', `Deck-Seite ${op}: Index ${index + 1}, jetzt ${next.pages.length} Seiten.`);
      this.sendJson(res, 200, {
        ok: true,
        op,
        index,
        pages: next.pages.length,
        name: next.pages[index] ? next.pages[index].name : ''
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/deck/move') {
      if (!deviceMay('deckEdit')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf das Deck nicht ändern.' });
        return;
      }
      const page = Math.round(Number(body.page) || 0);
      const from = Math.round(Number(body.from) || 0);
      const to = Math.round(Number(body.to) || 0);
      const config = this.getConfig();
      const deck = config && config.deck;
      if (!deck || !Array.isArray(deck.pages) || page < 0 || page >= deck.pages.length) {
        this.sendJson(res, 400, { ok: false, error: 'Seite ungültig.' });
        return;
      }
      const buttons = deck.pages[page].buttons || [];
      if (from < 0 || from >= buttons.length || to < 0 || to >= buttons.length) {
        this.sendJson(res, 400, { ok: false, error: 'Taste ungültig.' });
        return;
      }
      const next = JSON.parse(JSON.stringify(deck));
      const swap = next.pages[page].buttons[from];
      next.pages[page].buttons[from] = next.pages[page].buttons[to];
      next.pages[page].buttons[to] = swap;
      if (this.onDeckChange) this.onDeckChange(next);
      this.sendJson(res, 200, { ok: true, page, from, to });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/devices/remove') {
      if (!deviceMay('manageDevices')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Geräte verwalten.' });
        return;
      }
      const id = safeString(body.id, 32);
      if (!id) {
        this.sendJson(res, 400, { ok: false, error: 'Geräte-ID fehlt.' });
        return;
      }
      if (auth.device && auth.device.id === id) {
        this.sendJson(res, 400, { ok: false, error: 'Das eigene Gerät kann nicht entfernt werden.' });
        return;
      }
      const removed = this.onDeviceRemove ? this.onDeviceRemove(id) : false;
      this.sendJson(res, removed ? 200 : 404, { ok: Boolean(removed), removed: Boolean(removed) });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/icon') {
      const hash = safeString(url.searchParams.get('hash'), 32);
      const iconPath = this.itemIcons.get(hash);
      if (!iconPath || !this.icons) {
        this.sendJson(res, 404, { ok: false, error: 'Kein Icon für diesen Hash.' });
        return;
      }
      const buffer = path.isAbsolute(iconPath) && fs.existsSync(iconPath)
        ? fs.readFileSync(iconPath)
        : await this.icons.get(iconPath);
      if (!buffer) {
        this.sendJson(res, 502, { ok: false, error: 'Icon konnte nicht geladen werden.' });
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': buffer.length,
        'Cache-Control': 'private, max-age=604800'
      });
      res.end(buffer);
      return;
    }

    if (req.method === 'GET' && (pathname === '/api/config' || pathname === '/api/deck')) {
      this.sendJson(res, 200, this.vitaConfig(auth.device));
      return;
    }

    if (req.method === 'GET' && pathname === '/api/diagnostics') {
      const memory = process.memoryUsage();
      this.sendJson(res, 200, {
        ok: true,
        at: Date.now(),
        uptimeSeconds: Math.round(process.uptime()),
        toolOnline: Boolean(this.d2 && this.d2.online),
        toolCheckedAt: this.d2 ? this.d2.checkedAt : 0,
        clients: this.clients.size,
        onlineClients: [...this.clients.values()].filter((client) => Date.now() - client.lastSeen < 90000).length,
        remoteQueue: this.remoteQueue.length,
        webhookQueue: this.webhookQueue.length,
        webhookDead: this.webhookDead.length,
        actionRunning: Boolean(this.actionRunning),
        circuitOpenUntil: this.d2CircuitOpenUntil,
        obs: this.obsStatus(),
        memoryMb: { rss: Math.round(memory.rss / 1048576), heapUsed: Math.round(memory.heapUsed / 1048576) }
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/metrics') {
      const metrics = this.d2Metrics();
      this.sendJson(res, 200, {
        ok: true,
        at: Date.now(),
        uptimeSeconds: Math.round(process.uptime()),
        clients: this.clients.size,
        actionCount: this.actionCount,
        actionRunning: this.actionRunning,
        lastAction: this.lastAction,
        actions: this.actionHistory.slice(-10),
        buttonHealth: this.buttonHealth(),
        usage: this.usageHeatmap(),
        heatmap: this.usageHeatmap(),
        ruleHistory: this.redactRuleHistory(this.ruleHistory.slice(-20)),
        notifications: this.automationRules({ redact: true }),
        remoteQueue: this.remoteQueue.length,
        webhookQueue: this.webhookQueue.length,
        webhookDead: this.webhookDead.length,
        webhookQueueItems: this.publicWebhookQueue(),
        webhookDeadItems: this.publicWebhookDead(),
        webhookStats: this.webhookStats(),
        notices: this.notices.length,
        screenshots: this.screenshots.length,
        d2: metrics,
        memoryMb: {
          rss: Math.round(process.memoryUsage().rss / 1048576),
          heapUsed: Math.round(process.memoryUsage().heapUsed / 1048576)
        }
      });
      return;
    }

    if (req.method === 'GET' && (pathname === '/api/status' || pathname === '/api/summary')) {
      const statePage = Number(url.searchParams.get('page'));
      if (Number.isFinite(statePage) && statePage > 0) {
        this.vitaState = {
          started: Number(url.searchParams.get('started')) || 0,
          page: Math.max(1, Math.round(statePage)),
          pages: Math.max(0, Math.round(Number(url.searchParams.get('pages')) || 0)),
          mode: safeString(url.searchParams.get('mode') || '', 16),
          overlay: safeString(url.searchParams.get('overlay') || 'none', 16),
          paletteCount: Math.max(0, Math.round(Number(url.searchParams.get('palette')) || 0)),
          shot: Math.max(0, Math.round(Number(url.searchParams.get('shot')) || 0)),
          shotPage: Math.max(0, Math.round(Number(url.searchParams.get('shot_page')) || 0)),
          at: Date.now()
        };
        if (auth.device && this.onDeviceSeen) {
          try {
            this.onDeviceSeen(auth.device.id, {
              ip,
              version: safeString(req.headers['x-vitadeck-version'], 24),
              state: {
                page: this.vitaState.page,
                pages: this.vitaState.pages,
                mode: this.vitaState.mode,
                overlay: this.vitaState.overlay,
                at: this.vitaState.at
              }
            });
          } catch (error) { /* Statusanzeige ist optional. */ }
        }
      }
      const isVitaClient = Number.isFinite(statePage) && statePage > 0;
      const pendingRemote = isVitaClient ? this.takeRemoteForVita(auth.device && auth.device.id) : null;
      const waitSeconds = Math.max(0, Math.min(20, Number(url.searchParams.get('wait')) || 0));
      if (waitSeconds > 0 && !pendingRemote) {
        await this.waitForChange(waitSeconds * 1000);
        if (isVitaClient) this.takeRemoteForVita(auth.device && auth.device.id);
      }
      const result = await this.buildStatus(false, auth.device);
      const payload = url.searchParams.get('compact') === '1' ? this.compactStatus(result) : result;
      const etagSource = JSON.stringify({
        h: result.configHash,
        v: result.views,
        c: result.cards,
        b: result.badges,
        f: result.footer,
        a: result.action && result.action.running ? result.action : null
      });
      const etag = `"${sha256Hex(etagSource).slice(0, 32)}"`;
      if (String(req.headers['if-none-match'] || '') === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.setHeader('ETag', etag);
      this.sendJson(res, 200, payload);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/loadouts') {
      const result = await this.buildStatus(false, auth.device);
      this.sendJson(res, 200, { ok: result.ok, loadouts: result.loadouts || [], views: result.views || [] });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/remote') {
      if (!deviceMay('actions')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Aktionen ausführen.' });
        return;
      }
      const mask = Math.round(Number(body.buttons) || 0);
      const touch = body.touch && typeof body.touch === 'object'
        ? { x: Number(body.touch.x), y: Number(body.touch.y) }
        : null;
      const callerId = auth.device ? auth.device.id : '';
      const requestedId = safeString(body.deviceId, 32);
      // Ohne deviceId steuert ein gekoppeltes Gerät sich selbst. PIN-Aufrufer
      // ohne Geräte-Auth bleiben bei der globalen Queue (Dashboard,
      // Hardware-Test), damit bestehende Clients unverändert funktionieren.
      const resolved = requestedId
        ? { ok: true, target: 'device', deviceIds: [requestedId] }
        : callerId
          ? { ok: true, target: 'device', deviceIds: [callerId] }
          : { ok: true, target: 'all', deviceIds: [] };
      const targetAllowed = this.remoteTargetAllowed(resolved, deviceRights, callerId);
      if (!targetAllowed.ok) {
        this.sendJson(res, 403, { ok: false, error: targetAllowed.error, status: 403 });
        return;
      }
      if ((mask || touch) && !this.remoteMaskAllowed(mask, touch, deviceRights)) {
        this.sendJson(res, 403, { ok: false, error: 'Die Tastenfreigabe erlaubt diese Remote-Eingabe nicht.', status: 403 });
        return;
      }
      const maskAllowed = (mask || touch) ? this.targetMaskAllowed(resolved, mask, touch) : { ok: true };
      if (!maskAllowed.ok) {
        this.sendJson(res, 403, maskAllowed);
        return;
      }
      const result = this.remoteControl(mask, touch, requestedId || callerId);
      this.sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/devices/remote') {
      if (!deviceMay('actions')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Aktionen ausführen.' });
        return;
      }
      const result = this.remoteToTarget(body, deviceRights, auth.device ? auth.device.id : '');
      this.sendJson(res, result.ok ? 200 : (result.status || 400), result);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/devices/page') {
      if (!deviceMay('actions')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Aktionen ausführen.' });
        return;
      }
      const result = this.pageToTarget(body, deviceRights, auth.device ? auth.device.id : '');
      this.sendJson(res, result.ok ? 200 : (result.status || 400), result);
      return;
    }

    if ((req.method === 'GET' || req.method === 'POST') && (pathname === '/api/groups' || pathname === '/api/groups/list')) {
      this.sendJson(res, 200, this.listDeviceGroups());
      return;
    }

    if (req.method === 'POST' && pathname === '/api/groups/save') {
      if (!deviceMay('manageDevices')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Gruppen verwalten.' });
        return;
      }
      const result = this.saveDeviceGroup(body);
      this.sendJson(res, result.ok ? 200 : (result.status || 400), result);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/groups/delete') {
      if (!deviceMay('manageDevices')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Gruppen verwalten.' });
        return;
      }
      const result = this.deleteDeviceGroup(body.id);
      this.sendJson(res, result.ok ? 200 : (result.status || 400), result);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/webhooks/retry') {
      if (!deviceMay('manageDevices')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Webhooks verwalten.' });
        return;
      }
      const result = this.retryWebhook(body.id);
      this.sendJson(res, result.ok ? 200 : (result.status || 400), result);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/webhooks/clear') {
      if (!deviceMay('manageDevices')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Webhooks verwalten.' });
        return;
      }
      this.sendJson(res, 200, this.clearWebhookDead());
      return;
    }

    if (req.method === 'POST' && pathname === '/api/action/row') {
      const op = safeString(body.op, 24);
      const target = safeString(body.target, 160);
      const label = safeString(body.label, 40);
      const allowed = ['checklist-toggle', 'checklist-delete', 'checklist-add', 'reminder-delete', 'reminder-add'];
      if (!allowed.includes(op) || !target) {
        this.sendJson(res, 400, { ok: false, error: 'Zeilenaktion ungültig.' });
        return;
      }
      if (this.readOnly && this.isWriteOperation(op)) {
        this.sendJson(res, 403, { ok: false, error: 'Das Destiny 2 Tool ist im Lesemodus.' });
        return;
      }
      if (deviceRights && deviceRights.writeActions === false && this.isWriteOperation(op)) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Schreibaktionen ausführen.' });
        return;
      }
      const result = await this.runButton({
        id: 'row_action',
        label: label || 'Zeilenaktion',
        op,
        target,
        paramType: op === 'checklist-toggle' ? 'id' : 'auto',
        confirm: false
      }, ip);
      if (auth.device && this.onDeviceAction) {
        try {
          this.onDeviceAction(auth.device.id, {
            at: Date.now(), id: 'row_action', label: label || target, op, ok: result.ok !== false
          });
        } catch (error) { /* Audit ist optional. */ }
      }
      this.sendJson(res, 200, result);
      return;
    }

    if ((req.method === 'GET' || req.method === 'POST') && (pathname === '/api/action' || pathname === '/api/action/run')) {
      const id = safeString(req.method === 'GET' ? url.searchParams.get('id') : body.id, 80);
      if (!id) {
        this.sendJson(res, 400, { ok: false, error: 'Parameter id fehlt.' });
        return;
      }
      const button = this.findButton(id, deviceDeck);
      if (!button) {
        this.sendJson(res, 404, { ok: false, error: 'Taste nicht gefunden.' });
        return;
      }
      const cooldownMs = Math.max(0, Math.min(60, Number(button.cooldown) || 0)) * 1000;
      if (cooldownMs > 0) {
        const last = this.buttonCooldowns.get(button.id) || 0;
        const remaining = cooldownMs - (Date.now() - last);
        if (remaining > 0) {
          this.sendJson(res, 429, {
            ok: false,
            error: `Taste gesperrt: noch ${Math.ceil(remaining / 1000)} s warten.`,
            waitMs: remaining
          });
          return;
        }
        this.buttonCooldowns.set(button.id, Date.now());
        while (this.buttonCooldowns.size > 500) {
          this.buttonCooldowns.delete(this.buttonCooldowns.keys().next().value);
        }
      }
      if (this.readOnly && this.isWriteOperation(button.op)) {
        this.sendJson(res, 403, { ok: false, error: 'Das Destiny 2 Tool ist im Lesemodus.' });
        return;
      }
      if (!buttonMay(button.id)) {
        this.sendJson(res, 403, { ok: false, error: 'Diese Taste ist für das Gerät nicht freigegeben.' });
        return;
      }
      if (deviceRights && deviceRights.writeActions === false && this.isWriteOperation(button.op)) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Schreibaktionen ausführen.' });
        return;
      }
      const asyncMode = url.searchParams.get('async') === '1' || body.async === true;
      if (asyncMode) {
        const started = this.startAction(button, ip);
        if (auth.device && this.onDeviceAction) {
          try {
            this.onDeviceAction(auth.device.id, {
              at: Date.now(), id: button.id, label: button.label, op: button.op, ok: started.ok !== false
            });
          } catch (error) { /* Audit ist optional. */ }
        }
        this.sendJson(res, started.ok ? 200 : 409, started);
        return;
      }
      const result = await this.runButton(button, ip);
      if (auth.device && this.onDeviceAction) {
        try {
          this.onDeviceAction(auth.device.id, {
            at: Date.now(), id: button.id, label: button.label, op: button.op, ok: result.ok !== false
          });
        } catch (error) { /* Audit ist optional. */ }
      }
      this.sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/action/custom') {
      const button = body.button && typeof body.button === 'object' ? body.button : null;
      if (!button) {
        this.sendJson(res, 400, { ok: false, error: 'button fehlt.' });
        return;
      }
      // Stream-Deck-Multi-Actions senden echte Deck-Ops mit. Nur diese
      // explizit sicheren Ops bleiben erhalten; alles andere fällt auf eine
      // freie Tool-Anfrage (`custom`) zurück.
      const requestedOp = String(button.op == null ? '' : button.op).trim().toLowerCase();
      const op = CUSTOM_ACTION_OPS.has(requestedOp) ? requestedOp : 'custom';
      const action = {
        ...button,
        id: safeString(button.id, 48) || 'custom_action',
        label: safeString(button.label, 40),
        op,
        target: safeString(button.target, 500),
        method: typeof button.method === 'string' ? button.method : 'GET',
        paramType: typeof button.paramType === 'string' ? button.paramType : 'auto',
        dryRun: button.dryRun === true,
        confirm: button.confirm === true
      };
      if (this.readOnly && this.isWriteOperation(op)) {
        this.sendJson(res, 403, { ok: false, error: 'Das Destiny 2 Tool ist im Lesemodus.' });
        return;
      }
      if (deviceRights && deviceRights.writeActions === false && this.isWriteOperation(op)) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Schreibaktionen ausführen.' });
        return;
      }
      const result = await this.runButton(action, ip);
      this.sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/action/cancel') {
      this.sendJson(res, 200, { ok: this.cancelAction() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/vita/screenshot/request') {
      this.requestScreenshot();
      this.sendJson(res, 200, { ok: true, requestedAt: this.screenshotRequest });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/vita/screenshot/clear') {
      const requestedAt = this.requestScreenshotClear();
      this.sendJson(res, 200, { ok: true, requestedAt });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/vita/log') {
      if (!deviceMay('logs')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Logs hochladen.' });
        return;
      }
      const name = safeString(url.searchParams.get('name') || 'boot.log', 60).replace(/[^a-zA-Z0-9._-]/g, '-');
      if (!rawBody.length) {
        this.sendJson(res, 400, { ok: false, error: 'Leerer Log-Upload.' });
        return;
      }
      this.lastVitaLogAt = Date.now();
      if (this.onVitaLog) {
        try {
          const saved = this.onVitaLog({ name, body: Buffer.from(rawBody), ip, at: this.lastVitaLogAt });
          this.log('info', `Vita-Log empfangen: ${saved || name} (${rawBody.length} Bytes).`);
        } catch (error) {
          this.log('warn', `Vita-Log konnte nicht gespeichert werden: ${error.message}`);
        }
      }
      this.sendJson(res, 200, { ok: true, bytes: rawBody.length, at: this.lastVitaLogAt });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/vita/screenshot') {
      if (!this.lastScreenshot || Date.now() - this.lastScreenshot.at > 10 * 60 * 1000) {
        this.sendJson(res, 404, { ok: false, error: 'Noch kein Screenshot vorhanden.' });
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': this.lastScreenshot.buffer.length,
        'Cache-Control': 'no-store'
      });
      res.end(this.lastScreenshot.buffer);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/vita/screenshot') {
      if (!deviceMay('screenshots')) {
        this.sendJson(res, 403, { ok: false, error: 'Dieses Gerät darf keine Screenshots senden.' });
        return;
      }
      if (!isPng(rawBody)) {
        this.sendJson(res, 415, { ok: false, error: 'Nur PNG-Screenshots werden akzeptiert.' });
        return;
      }
      this.lastScreenshot = { at: Date.now(), buffer: Buffer.from(rawBody) };
      this.screenshots.unshift({ at: this.lastScreenshot.at, buffer: Buffer.from(rawBody) });
      while (this.screenshots.length > 20) this.screenshots.pop();
      this.screenshotRequest = 0;
      this.log('info', `Vita-Screenshot empfangen (${rawBody.length} Bytes).`);
      this.signalWaiters();
      this.sendJson(res, 200, { ok: true, bytes: rawBody.length, at: this.lastScreenshot.at });
      return;
    }

    this.sendJson(res, 404, { ok: false, error: 'Unbekannter Pfad.' });
  }

  isWriteOperation(op) {
    return ['collect-postmaster', 'digest', 'checklist-toggle', 'checklist-add', 'checklist-reset',
      'refresh-inventory', 'refresh-wishlist', 'refresh', 'game-launch', 'loadout', 'loadout-missing',
      'loadout-next', 'loadout-prev', 'postmaster-counter', 'xur-remind', 'batch', 'workflow',
      'webhook-test', 'job-cancel', 'macro', 'custom'].includes(String(op || ''));
  }

  authenticate(req, url, rawBody, ip) {
    const config = this.getConfig();
    const origin = String(req.headers.origin || '');
    if (origin) {
      let allowed = false;
      try {
        const parsed = new URL(origin);
        allowed = parsed.host === String(req.headers.host || '');
      } catch (error) {
        allowed = false;
      }
      if (!allowed) {
        return { ok: false, status: 403, body: { ok: false, error: 'Origin ist nicht erlaubt.' } };
      }
    }
    const cookies = String(req.headers.cookie || '');
    const sessionMatch = cookies.match(/(?:^|;\s*)vd_session=([0-9a-f]{32,128})/);
    if (sessionMatch && this.webSessions && this.webSessions.has(sessionMatch[1])) {
      const session = this.webSessions.get(sessionMatch[1]);
      if (session.expires > Date.now()) {
        return { ok: true, device: null, session: true, guest: session.guest === true };
      }
      this.webSessions.delete(sessionMatch[1]);
    }
    const guestToken = safeString(url.searchParams.get('guest'), 128);
    if (guestToken && this.webSessions && this.webSessions.has(guestToken)) {
      const guest = this.webSessions.get(guestToken);
      if (guest.guest === true && guest.expires > Date.now()) {
        return { ok: true, device: null, session: true, guest: true };
      }
    }

    const deviceId = safeString(req.headers['x-vita-device'], 32);
    const consoleId = safeString(req.headers['x-vita-console'], 40).toLowerCase();
    if (deviceId) {
      const device = ((config.server && config.server.devices) || []).find((entry) => entry.id === deviceId);
      if (!device || !device.token) {
        this.registerAuthFailure(ip);
        return { ok: false, status: 401, body: { ok: false, error: 'Gerät nicht gekoppelt.', pairRequired: true } };
      }
      if (device.expiresAt && Date.now() > Number(device.expiresAt)) {
        this.log('warn', `Gerätezugang abgelaufen: ${deviceId} (${ip}).`);
        return { ok: false, status: 401, body: { ok: false, error: 'Gerätezugang abgelaufen. Bitte neu koppeln.', pairRequired: true } };
      }
      if (device.consoleId && consoleId && device.consoleId !== consoleId) {
        this.registerAuthFailure(ip);
        this.log('warn', `Console-ID passt nicht zu Gerät ${deviceId} (${ip}).`);
        return { ok: false, status: 401, body: { ok: false, error: 'Gerät stammt von einer anderen Konsole.', pairRequired: true } };
      }
      if (!device.consoleId && consoleId && /^[0-9a-f]{32}$/.test(consoleId)) {
        device.consoleId = consoleId;
        device.consoleBound = true;
        if (this.onDeviceSeen) {
          try {
            this.onDeviceSeen(device.id, {
              ip,
              version: safeString(req.headers['x-vitadeck-version'], 24)
            });
          } catch (error) { /* optional */ }
        }
      } else if (config.server.requireConsole === true && !device.consoleId) {
        this.registerAuthFailure(ip);
        return { ok: false, status: 401, body: { ok: false, error: 'Konsole nicht gebunden. Bitte neu koppeln.', pairRequired: true } };
      }
      const nonce = safeString(req.headers['x-vita-nonce'], 64);
      const time = Number(req.headers['x-vita-time']) || 0;
      const signature = safeString(req.headers['x-vita-signature'], 128);
      if (!nonce || !signature || Math.abs(Date.now() - time) > DEVICE_SKEW_MS) {
        this.registerAuthFailure(ip);
        return { ok: false, status: 401, body: { ok: false, error: 'Signatur abgelaufen.', pairRequired: true } };
      }
      const nonceKey = `${deviceId}:${nonce}`;
      if (this.usedNonces.has(nonceKey)) {
        this.registerAuthFailure(ip);
        return { ok: false, status: 401, body: { ok: false, error: 'Nonce bereits verwendet.', pairRequired: true } };
      }
      const bodyHash = sha256Hex(rawBody);
      const payload = `${req.method}\n${url.pathname}${url.search}\n${nonce}\n${time}\n${bodyHash}`;
      const expected = hmacHex(device.token, payload);
      if (!timingSafeHex(expected, signature)) {
        this.registerAuthFailure(ip);
        this.log('warn', `Signatur-Fehler von ${ip} (Gerät ${deviceId}).`);
        return { ok: false, status: 401, body: { ok: false, error: 'Signatur ungültig.', pairRequired: true } };
      }
      this.usedNonces.set(nonceKey, Date.now() + DEVICE_SKEW_MS);
      this.pruneNonces();
      if (this.onDeviceSeen) {
        try {
          this.onDeviceSeen(device.id, {
            ip,
            version: safeString(req.headers['x-vitadeck-version'], 24)
          });
        } catch (error) { /* Statusanzeige ist optional. */ }
      }
      const clientVersion = safeString(req.headers['x-vitadeck-version'], 24);
      return {
        ok: true,
        device,
        clientVersion,
        outdated: Boolean(clientVersion && compareVersions(clientVersion, MIN_CLIENT_VERSION) < 0)
      };
    }

    const clientVersion = safeString(req.headers['x-vitadeck-version'], 24);
    const outdated = Boolean(clientVersion && compareVersions(clientVersion, MIN_CLIENT_VERSION) < 0);
    if (config.server.requireHeader !== false && !req.headers['x-vita-deck'] && config.server.legacyCompat !== true) {
      return {
        ok: false,
        status: 426,
        body: {
          ok: false,
          error: `Vita-App zu alt. Bitte Vita Deck ${MIN_CLIENT_VERSION} oder neuer installieren.`,
          upgradeRequired: true,
          minClientVersion: MIN_CLIENT_VERSION,
          legacyCompat: false
        }
      };
    }

    if (config.server.requireDevice === true) {
      return { ok: false, status: 401, body: { ok: false, error: 'Nur gekoppelte Geräte sind erlaubt.', pairRequired: true } };
    }

    const providedPin = String(
      req.headers['x-vitadeck-pin'] || url.searchParams.get('pin') || ''
    );
    if (!pinEquals(providedPin, config.server.pin)) {
      this.registerAuthFailure(ip);
      this.log('warn', `PIN-Fehler von ${ip}.`);
      return { ok: false, status: 401, body: { ok: false, error: 'PIN ungültig.' } };
    }
    return { ok: true, legacy: true, clientVersion, outdated };
  }

  checkPairRate(ip) {
    const bucket = this.pairRate.get(ip) || { count: 0, reset: Date.now() + 60000 };
    if (Date.now() > bucket.reset) {
      bucket.count = 0;
      bucket.reset = Date.now() + 60000;
    }
    bucket.count += 1;
    this.pairRate.set(ip, bucket);
    return bucket.count <= 12;
  }

  prunePairChallenges() {
    const now = Date.now();
    for (const [nonce, entry] of this.pairChallenges) {
      if (!entry || entry.expires < now) this.pairChallenges.delete(nonce);
    }
  }

  pruneNonces() {
    if (this.usedNonces.size < 200) return;
    const now = Date.now();
    for (const [key, expires] of this.usedNonces) {
      if (expires < now) this.usedNonces.delete(key);
    }
  }

  recordPairAudit(entry) {
    if (!this.onPairAudit) return;
    try { this.onPairAudit({ at: Date.now(), ...entry }); } catch (error) { /* Audit ist optional. */ }
  }

  ensurePairToken() {
    const expires = this.pairToken && Number(this.pairToken.expires) || 0;
    if (this.pairToken && expires > Date.now()) return this.pairToken;
    const code = String(crypto.randomInt(100000, 1000000));
    this.pairToken = { code, expires: Date.now() + 5 * 60 * 1000 };
    return this.pairToken;
  }

  issuePairToken() {
    this.pairToken = null;
    return this.ensurePairToken();
  }

  async handlePair(res, ip, body) {
    const nonce = safeString(body.nonce, 64);
    const proof = safeString(body.proof, 128);
    const challenge = this.pairChallenges.get(nonce);
    if (!challenge || challenge.expires < Date.now() || challenge.ip !== ip) {
      this.recordPairAudit({ ip, name: safeString(body.name, 32), consoleId: safeString(body.consoleId, 40), result: 'expired' });
      this.sendJson(res, 401, { ok: false, error: 'Kopplungs-Anfrage abgelaufen.' });
      return;
    }
    this.pairChallenges.delete(nonce);
    const config = this.getConfig();
    const oneTime = config.server.oneTimePairing !== false;
    let secret = config.server.pin;
    if (oneTime) {
      const token = this.pairToken;
      if (!token || Number(token.expires) <= Date.now()) {
        this.recordPairAudit({ ip, name: safeString(body.name, 32), consoleId: safeString(body.consoleId, 40), result: 'expired' });
        this.sendJson(res, 401, { ok: false, error: 'Kopplungscode abgelaufen. Im PC einen neuen Code erzeugen.' });
        return;
      }
      secret = token.code;
    }
    const expected = hmacHex(secret, nonce);
    if (!timingSafeHex(expected, proof)) {
      this.registerAuthFailure(ip);
      this.recordPairAudit({ ip, name: safeString(body.name, 32), consoleId: safeString(body.consoleId, 40), result: 'invalid' });
      this.log('warn', `Kopplungs-Proof von ${ip} ungültig.`);
      this.sendJson(res, 401, { ok: false, error: oneTime ? 'Kopplungscode ungültig oder abgelaufen.' : 'PIN ungültig.' });
      return;
    }
    const name = safeString(body.name, 32) || 'PS Vita';
    const consoleId = safeString(body.consoleId, 40).toLowerCase();
    if (config.server.requireConsole === true && !/^[0-9a-f]{32}$/.test(consoleId)) {
      this.recordPairAudit({ ip, name, consoleId, result: 'invalid' });
      this.sendJson(res, 403, {
        ok: false,
        error: 'Diese Vita-App sendet keine Konsolen-ID. Bitte Vita Deck aktualisieren.',
        upgradeRequired: true,
        minClientVersion: MIN_CLIENT_VERSION
      });
      return;
    }
    if (config.server.pairApproval !== false && this.onPairApprove) {
      let approved = false;
      let timer = null;
      try {
        const timeout = new Promise((resolve) => {
          timer = setTimeout(() => resolve(false), PAIR_APPROVAL_TTL_MS);
        });
        approved = await Promise.race([
          Promise.resolve(this.onPairApprove({ ip, name, consoleId })),
          timeout
        ]);
      } catch (error) {
        approved = false;
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (!approved) {
        this.recordPairAudit({ ip, name, consoleId, result: 'denied' });
        this.log('warn', `Kopplung von ${ip} (${name}) nicht bestätigt.`);
        this.sendJson(res, 403, { ok: false, error: 'Kopplung am PC nicht bestätigt.' });
        return;
      }
    }
    const device = {
      id: crypto.randomBytes(6).toString('hex'),
      token: crypto.randomBytes(32).toString('hex'),
      name,
      consoleId: /^[0-9a-f]{32}$/.test(consoleId) ? consoleId : '',
      consoleBound: /^[0-9a-f]{32}$/.test(consoleId),
      createdAt: Date.now()
    };
    let saved = null;
    if (this.onPair) {
      try { saved = this.onPair(device); } catch (error) { saved = null; }
    }
    if (!saved) {
      this.sendJson(res, 500, { ok: false, error: 'Gerät konnte nicht gespeichert werden.' });
      return;
    }
    if (oneTime) this.pairToken = null;
    this.log('success', `Vita gekoppelt: ${device.name} (${saved.id})${device.consoleBound ? ' · Konsole gebunden' : ''}.`);
    this.recordPairAudit({ ip, name, consoleId, result: 'success' });
    this.sendJson(res, 200, {
      ok: true,
      deviceId: saved.id || device.id,
      deviceToken: device.token,
      consoleBound: device.consoleBound,
      pairCount: saved.pairCount || 1,
      serverName: safeString(os.hostname(), 40),
      serverTime: Date.now(),
      timeZoneOffset: timezoneOffsetMinutes(),
      version: APP_VERSION,
      protocol: PROTOCOL_VERSION,
      minClientVersion: MIN_CLIENT_VERSION
    });
  }

  requestScreenshot() {
    this.screenshotRequest = Date.now();
    this.signalWaiters();
    return this.screenshotRequest;
  }

  requestScreenshotClear() {
    this.screenshotClearRequest = Date.now();
    this.lastScreenshot = null;
    this.screenshots = [];
    this.screenshotRequest = 0;
    this.signalWaiters();
    return this.screenshotClearRequest;
  }

  requestVitaLogs() {
    this.logRequest = Date.now();
    this.signalWaiters();
    return this.logRequest;
  }

  webSessionFromRequest(req) {
    const cookies = String((req && req.headers && req.headers.cookie) || '');
    const match = cookies.match(/(?:^|;\s*)vd_session=([0-9a-f]{32,128})/);
    if (!match || !this.webSessions) return null;
    const session = this.webSessions.get(match[1]);
    if (!session) return null;
    if (!(session.expires > Date.now())) {
      this.webSessions.delete(match[1]);
      return null;
    }
    return session;
  }

  createWebSession(pin, options = {}) {
    const config = this.getConfig();
    if (!pinEquals(String(pin || ''), config.server.pin)) {
      return { ok: false, error: 'PIN ungültig.' };
    }
    const token = crypto.randomBytes(24).toString('hex');
    const minutes = Math.max(1, Math.min(1440, Number(options.minutes) || 720));
    const expires = Date.now() + minutes * 60000;
    this.webSessions.set(token, { id: sha256Hex(token).slice(0, 12), expires, guest: options.guest === true, at: Date.now() });
    while (this.webSessions.size > 32) this.webSessions.delete(this.webSessions.keys().next().value);
    return { ok: true, token, expires, guest: options.guest === true };
  }

  revokeWebSession(id) {
    const target = String(id || '');
    for (const [token, session] of this.webSessions.entries()) {
      if (session.id === target) {
        this.webSessions.delete(token);
        return { ok: true };
      }
    }
    return { ok: false, error: 'Sitzung nicht gefunden.' };
  }

  deviceList() {
    const config = this.getConfig();
    return config && config.server && Array.isArray(config.server.devices) ? config.server.devices : [];
  }

  deviceById(id) {
    const key = safeString(id, 32);
    if (!key) return null;
    return this.deviceList().find((device) => device && device.id === key) || null;
  }

  deviceGroupList() {
    const config = this.getConfig();
    const known = new Set(this.deviceList().map((device) => device.id));
    return (Array.isArray(config.deviceGroups) ? config.deviceGroups : []).map((group) => ({
      id: safeString(group && group.id, 32),
      name: safeString(group && group.name, 32),
      deviceIds: (Array.isArray(group && group.deviceIds) ? group.deviceIds : [])
        .map((id) => safeString(id, 32))
        .filter((id) => id && known.has(id))
        .slice(0, 64)
    })).filter((group) => group.id);
  }

  // Löst ein Multi-Vita-Ziel auf: 'all', 'group'/'group:<id>'/'group/<id>'
  // oder eine konkrete Geräte-ID. Unbekannte Ziele ergeben Status 400.
  resolveDeviceTarget(target, group) {
    const list = this.deviceList();
    const raw = safeString(target, 64);
    if (!raw) return { ok: false, status: 400, error: 'Ziel fehlt.' };
    if (raw === 'all') return { ok: true, target: 'all', deviceIds: list.map((device) => device.id) };
    if (raw === 'group' || /^group[:/]/.test(raw)) {
      const reference = safeString(group || raw.replace(/^group[:/]/, ''), 48);
      const entry = this.deviceGroupList().find((item) => item.id === reference || item.name === reference);
      if (!entry) return { ok: false, status: 400, error: 'Gruppe nicht gefunden.' };
      return { ok: true, target: 'group', groupId: entry.id, groupName: entry.name, deviceIds: entry.deviceIds };
    }
    const device = list.find((entry) => entry && entry.id === raw);
    if (!device) return { ok: false, status: 400, error: 'Unbekanntes Ziel.' };
    return { ok: true, target: 'device', deviceIds: [device.id] };
  }

  remoteControl(buttons, touch, deviceId) {
    const mask = Number(buttons) || 0;
    const hasTouch = touch && Number.isFinite(Number(touch.x)) && Number.isFinite(Number(touch.y));
    if (!mask && !hasTouch) return { ok: false, error: 'Keine Remote-Eingabe.' };
    const key = safeString(deviceId, 32);
    if (key && !this.deviceById(key)) return { ok: false, error: 'Gerät unbekannt.' };
    this.remoteSequence += 1;
    const request = {
      id: this.remoteSequence,
      buttons: Math.max(0, Math.min(0xFFFF, Math.round(mask))),
      touch: hasTouch
        ? {
          x: Math.max(0, Math.min(959, Math.round(Number(touch.x)))),
          y: Math.max(0, Math.min(543, Math.round(Number(touch.y))))
        }
        : null,
      at: Date.now()
    };
    if (key) {
      const queue = this.remoteQueues.get(key) || [];
      queue.push(request);
      while (queue.length > REMOTE_QUEUE_MAX) queue.shift();
      this.remoteQueues.set(key, queue);
      this.remoteRequests.set(key, request);
    } else {
      this.remoteQueue.push(request);
      while (this.remoteQueue.length > REMOTE_QUEUE_MAX) this.remoteQueue.shift();
      this.remoteRequest = request;
    }
    this.signalWaiters();
    return { ok: true, remote: request, deviceId: key };
  }

  takeRemoteForVita(deviceId) {
    const key = safeString(deviceId, 32);
    const queue = key ? (this.remoteQueues.get(key) || []) : this.remoteQueue;
    const now = Date.now();
    while (queue.length) {
      const next = queue.shift();
      if (now - next.at > REMOTE_TTL_MS) continue;
      if (key) this.remoteRequests.set(key, next);
      else this.remoteRequest = next;
      return next;
    }
    return null;
  }

  // Remote-Eingabe passend zum anfragenden Gerät; PWA/global nutzt die globale Queue.
  // Geräteeinträge haben Vorrang, sonst erreicht die letzte globale Eingabe (bis TTL)
  // auch Geräte, damit globale/PWA-Befehle nicht verloren gehen.
  remoteFor(deviceId) {
    const key = safeString(deviceId, 32);
    const now = Date.now();
    if (key) {
      const own = this.remoteRequests.get(key);
      if (own && now - own.at < REMOTE_TTL_MS) return own;
    }
    const global = this.remoteRequest;
    return global && now - global.at < REMOTE_TTL_MS ? global : null;
  }

  // Nicht-manageDevices darf nur das eigene Gerät ansprechen. PIN-Aufrufer
  // (ohne Geräte-Rechte) bleiben uneingeschränkt.
  remoteTargetAllowed(resolved, rights, callerId) {
    if (!rights || rights.manageDevices === true) return { ok: true };
    const own = safeString(callerId, 32);
    if (!own) return { ok: false, status: 403, error: 'Geräte-Ziel erfordert manageDevices.' };
    if (!resolved || resolved.target !== 'device' || resolved.deviceIds.length !== 1 || resolved.deviceIds[0] !== own) {
      return { ok: false, status: 403, error: 'Dieses Gerät darf nur sich selbst fernsteuern.' };
    }
    return { ok: true };
  }

  // Tasten-Allowlist für Roh-Eingaben: Bitmasken lassen sich nicht auf
  // erlaubte Button-IDs abbilden. Bei gesetzter Allowlist sind deshalb nur
  // reine Seitenwechsel (L1/R1) erlaubt; Touch wird immer abgelehnt, weil
  // Koordinaten jeden Button auf dem Bildschirm treffen können.
  remoteMaskAllowed(mask, touch, rights) {
    const allowlist = rights && Array.isArray(rights.buttons)
      ? rights.buttons.filter((entry) => typeof entry === 'string' && entry)
      : [];
    if (!allowlist.length) return true;
    if (touch) return false;
    const value = Math.max(0, Math.round(Number(mask) || 0));
    const pageBits = 0x400 | 0x800;
    return value > 0 && (value & ~pageBits) === 0;
  }

  // Die Allowlist jedes Zielgeräts gilt zusätzlich (auch bei 'all' und
  // Gruppen). Ein Verstoß lehnt die gesamte Anfrage ab, damit kein Teilversand
  // entsteht und der Aufrufer nicht fälschlich annimmt, alle Geräte hätten die
  // Eingabe erhalten.
  targetMaskAllowed(resolved, mask, touch) {
    if (!resolved || !Array.isArray(resolved.deviceIds)) return { ok: true };
    for (const id of resolved.deviceIds) {
      const device = this.deviceById(id);
      const rights = device && device.rights ? device.rights : null;
      if (!this.remoteMaskAllowed(mask, touch, rights)) {
        const name = device && device.name ? `${device.name} (${id})` : String(id);
        return {
          ok: false,
          status: 403,
          error: `Die Tastenfreigabe des Zielgeräts „${name}“ erlaubt diese Remote-Eingabe nicht.`
        };
      }
    }
    return { ok: true };
  }

  // POST /api/devices/remote bzw. IPC devices:remote
  remoteToTarget(payload = {}, rights = null, callerId = '') {
    const body = payload && typeof payload === 'object' ? payload : {};
    const resolved = this.resolveDeviceTarget(body.target, body.group);
    if (!resolved.ok) return resolved;
    const allowed = this.remoteTargetAllowed(resolved, rights, callerId);
    if (!allowed.ok) return allowed;
    const mask = Math.round(Number(body.buttons) || 0);
    const touch = body.touch && typeof body.touch === 'object'
      ? { x: Number(body.touch.x), y: Number(body.touch.y) }
      : null;
    if (!mask && !touch) return { ok: false, status: 400, error: 'Keine Remote-Eingabe.' };
    if (!this.remoteMaskAllowed(mask, touch, rights)) {
      return { ok: false, status: 403, error: 'Die Tastenfreigabe erlaubt diese Remote-Eingabe nicht.' };
    }
    const targetMask = this.targetMaskAllowed(resolved, mask, touch);
    if (!targetMask.ok) return targetMask;
    const deviceIds = [];
    for (const id of resolved.deviceIds) {
      const result = this.remoteControl(mask, touch, id);
      if (result.ok) deviceIds.push(id);
    }
    return {
      ok: deviceIds.length > 0,
      target: resolved.target,
      group: resolved.groupId || '',
      queued: deviceIds.length,
      deviceIds,
      ...(deviceIds.length ? {} : { status: 400, error: 'Keine Geräte im Ziel.' })
    };
  }

  // POST /api/devices/page bzw. IPC devices:page – L1/R1-Schritte je Gerät.
  pageToTarget(payload = {}, rights = null, callerId = '') {
    const body = payload && typeof payload === 'object' ? payload : {};
    const page = Math.round(Number(body.page));
    if (!Number.isFinite(page) || page < 0 || page > 7) {
      return { ok: false, status: 400, error: 'Seite 0-7 erwartet.' };
    }
    const resolved = this.resolveDeviceTarget(body.target, body.group);
    if (!resolved.ok) return resolved;
    const allowed = this.remoteTargetAllowed(resolved, rights, callerId);
    if (!allowed.ok) return allowed;
    const steps = [];
    for (const id of resolved.deviceIds) {
      // pageToTarget sendet ausschließlich reine L1/R1-Schritte. remoteMaskAllowed
      // lässt genau diese Bits bei jeder Tasten-Allowlist zu (Touch bleibt dort
      // gesperrt), deshalb ist hier kein zusätzlicher Ziel-Check nötig.
      const device = this.deviceById(id);
      const state = device && device.state && typeof device.state === 'object' ? device.state : {};
      const current = Math.max(1, Math.min(8, Math.round(Number(state.page) || 1)));
      const targetPage = page + 1;
      const delta = targetPage - current;
      const mask = delta > 0 ? 0x800 : delta < 0 ? 0x400 : 0;
      for (let index = 0; index < Math.abs(delta); index += 1) {
        this.remoteControl(mask, null, id);
      }
      steps.push({
        id,
        from: current,
        to: targetPage,
        steps: Math.abs(delta),
        direction: delta > 0 ? 'R1' : delta < 0 ? 'L1' : ''
      });
    }
    return {
      ok: resolved.deviceIds.length > 0,
      target: resolved.target,
      group: resolved.groupId || '',
      page,
      queued: steps.reduce((sum, entry) => sum + entry.steps, 0),
      devices: steps,
      ...(resolved.deviceIds.length ? {} : { status: 400, error: 'Keine Geräte im Ziel.' })
    };
  }

  listDeviceGroups() {
    return { ok: true, groups: this.deviceGroupList() };
  }

  saveDeviceGroup(input = {}) {
    const source = input && typeof input === 'object' ? input : {};
    const name = safeString(source.name, 32);
    if (!name) return { ok: false, status: 400, error: 'Name fehlt.' };
    const known = new Set(this.deviceList().map((device) => device.id));
    const deviceIds = [...new Set((Array.isArray(source.deviceIds) ? source.deviceIds : [])
      .map((id) => safeString(id, 32))
      .filter((id) => id && known.has(id)))].slice(0, 64);
    const payload = {
      id: safeString(source.id, 32).replace(/[^a-zA-Z0-9_-]/g, ''),
      name,
      deviceIds
    };
    if (this.onGroupSave) {
      const result = this.onGroupSave(payload);
      if (result && result.ok === false) {
        return { ok: false, status: 400, error: safeString(result.error, 80) || 'Gruppe konnte nicht gespeichert werden.' };
      }
      return {
        ok: true,
        group: (result && (result.group || payload)) || payload,
        groups: this.deviceGroupList()
      };
    }
    const config = this.getConfig();
    const existing = Array.isArray(config.deviceGroups) ? config.deviceGroups : [];
    if (!payload.id) {
      if (existing.length >= 20) return { ok: false, status: 400, error: 'Maximal 20 Gruppen.' };
      payload.id = `group_${Date.now().toString(36)}`;
    }
    if (!existing.some((group) => group && group.id === payload.id) && existing.length >= 20) {
      return { ok: false, status: 400, error: 'Maximal 20 Gruppen.' };
    }
    config.deviceGroups = existing.filter((group) => group && group.id !== payload.id).concat([payload]).slice(0, 20);
    return { ok: true, group: payload, groups: this.deviceGroupList() };
  }

  deleteDeviceGroup(id) {
    const key = safeString(id, 32);
    if (!key) return { ok: false, status: 400, error: 'Gruppen-ID fehlt.' };
    if (this.onGroupDelete) {
      const result = this.onGroupDelete(key);
      if (result && result.ok === false) {
        return { ok: false, status: 404, error: safeString(result.error, 80) || 'Gruppe nicht gefunden.' };
      }
      return { ok: true, removed: true, groups: this.deviceGroupList() };
    }
    const config = this.getConfig();
    const existing = Array.isArray(config.deviceGroups) ? config.deviceGroups : [];
    const groups = existing.filter((group) => group && group.id !== key);
    if (groups.length === existing.length) return { ok: false, status: 404, error: 'Gruppe nicht gefunden.' };
    config.deviceGroups = groups;
    return { ok: true, removed: true, groups: this.deviceGroupList() };
  }

  webhookInfo(entry) {
    const item = entry && typeof entry === 'object' ? entry : {};
    const payload = item.payload && typeof item.payload === 'object' ? item.payload : {};
    return {
      id: safeString(item.id, 40),
      ruleId: safeString(payload.ruleId, 40),
      type: safeString(payload.type, 24),
      title: safeString(payload.title, 48),
      attempts: Math.max(0, Math.round(Number(item.attempts) || 0)),
      maxAttempts: this.webhookMaxAttempts,
      nextAt: Number(item.nextAt) || 0,
      createdAt: Number(item.createdAt) || 0,
      lastError: safeString(item.lastError, 120)
    };
  }

  // Öffentliche Sicht ohne Webhook-URLs und Secrets.
  publicWebhookQueue() {
    return this.webhookQueue.map((entry) => this.webhookInfo(entry));
  }

  publicWebhookDead() {
    return this.webhookDead.map((entry) => ({
      ...this.webhookInfo(entry),
      dead: true,
      failedAt: Number(entry.failedAt) || 0
    }));
  }

  webhookStats() {
    return {
      pending: this.webhookQueue.length,
      dead: this.webhookDead.length,
      sent: this.webhookSent,
      failed: this.webhookFailed,
      maxAttempts: this.webhookMaxAttempts,
      queueMax: WEBHOOK_QUEUE_MAX,
      deadMax: WEBHOOK_DEAD_MAX
    };
  }

  webhookPayload(rule, condition, context = {}) {
    const at = Number(context.at) || Date.now();
    const variables = {
      value: String(condition && condition.value != null ? condition.value : 0),
      title: String(context.title || ''),
      type: String((rule && rule.metric) || ''),
      at: new Date(at).toISOString()
    };
    const template = String(context.body || '');
    const body = template.replace(/\{(value|title|type|at)\}/g, (match, key) => variables[key] || '');
    return {
      type: variables.type,
      ruleId: safeString(rule && rule.id, 40),
      title: variables.title,
      body,
      value: Number(condition && condition.value) || 0,
      at,
      variables
    };
  }

  webhookAllowsPrivate() {
    const config = this.getConfig ? this.getConfig() : null;
    return Boolean(config && config.ui && config.ui.webhookAllowPrivate === true);
  }

  // Löst DNS genau einmal auf und liefert die geprüfte Adresse als Pin mit.
  // deliverWebhook verbindet sich anschließend ausschließlich mit dieser Adresse.
  async webhookUrlSafe(target) {
    const allowPrivate = this.webhookAllowsPrivate();
    return resolveTarget(target, { allowPrivate, lookup: this.dnsLookup });
  }

  // Persistiert nur Metadaten und Nutzdaten – niemals URL oder Secret.
  persistedWebhook(entry) {
    const item = entry && typeof entry === 'object' ? entry : {};
    return {
      id: safeString(item.id, 40),
      ruleId: safeString(item.payload && item.payload.ruleId, 40),
      payload: item.payload && typeof item.payload === 'object' ? { ...item.payload } : {},
      attempts: Math.max(0, Math.round(Number(item.attempts) || 0)),
      createdAt: Number(item.createdAt) || 0,
      nextAt: Number(item.nextAt) || 0,
      lastError: safeString(item.lastError, 120),
      status: 'queued'
    };
  }

  persistWebhookQueue() {
    if (!this.onWebhookQueueChange) return;
    const config = this.getConfig ? this.getConfig() : null;
    if (!config || !config.ui || config.ui.webhookQueuePersist !== true) return;
    const queue = this.webhookQueue.slice(0, WEBHOOK_QUEUE_MAX).map((entry) => this.persistedWebhook(entry));
    try { this.onWebhookQueueChange(queue); } catch (error) { /* Persistenz ist optional. */ }
  }

  restorePersistedWebhooks() {
    const config = this.getConfig ? this.getConfig() : null;
    const ui = config && config.ui && typeof config.ui === 'object' ? config.ui : {};
    if (ui.webhookQueuePersist !== true || !Array.isArray(ui.webhookQueue)) return;
    const rules = Array.isArray(config.notifications) ? config.notifications : [];
    const used = new Set(this.webhookQueue.map((entry) => entry.id));
    for (const entry of ui.webhookQueue.slice(0, WEBHOOK_QUEUE_MAX)) {
      if (!entry || typeof entry !== 'object') continue;
      const id = safeString(entry.id, 40);
      if (!id || used.has(id)) continue;
      const rule = rules.find((item) => item && String(item.id) === String(entry.ruleId || '')) || null;
      const action = ruleActions(rule).find((item) => item.type === 'webhook') || null;
      const url = action ? String(action.value || '') : '';
      if (!url || webhookUrlIssue(url, ui.webhookAllowPrivate === true)) continue;
      used.add(id);
      const numeric = Number(String(id).replace(/^wh_/, ''));
      if (Number.isFinite(numeric)) this.webhookSeq = Math.max(this.webhookSeq, numeric);
      this.webhookQueue.push({
        id,
        url,
        secret: safeString(rule && rule.webhookSecret, 200),
        payload: entry.payload && typeof entry.payload === 'object' ? { ...entry.payload } : {},
        attempts: Math.max(0, Math.round(Number(entry.attempts) || 0)),
        createdAt: Number(entry.createdAt) || Date.now(),
        nextAt: Math.max(Number(entry.nextAt) || 0, Date.now()),
        lastAttemptAt: 0,
        lastError: safeString(entry.lastError, 120),
        status: 'queued',
        timer: null
      });
    }
  }

  queueWebhook(url, payload, options = {}) {
    const target = String(url || '');
    if (!/^https?:\/\//i.test(target)) return null;
    const issue = webhookUrlIssue(target, this.webhookAllowsPrivate());
    if (issue) {
      this.log('warn', `Webhook blockiert: ${issue}`);
      return null;
    }
    if (this.webhookQueue.length >= WEBHOOK_QUEUE_MAX) {
      this.log('warn', `Webhook-Warteschlange voll (${WEBHOOK_QUEUE_MAX}); Eintrag verworfen.`);
      return null;
    }
    this.webhookSeq += 1;
    const now = Date.now();
    const item = {
      id: `wh_${this.webhookSeq}`,
      url: target,
      secret: safeString(options && options.secret, 200),
      payload: payload && typeof payload === 'object' ? { ...payload } : {},
      attempts: 0,
      createdAt: now,
      nextAt: now,
      lastAttemptAt: 0,
      lastError: '',
      status: 'queued',
      timer: null
    };
    this.webhookQueue.push(item);
    this.persistWebhookQueue();
    this.scheduleWebhook(item);
    return item.id;
  }

  scheduleWebhook(item) {
    if (!item) return;
    if (item.timer) {
      clearTimeout(item.timer);
      this.webhookTimers.delete(item.timer);
      item.timer = null;
    }
    const delay = Math.max(0, (Number(item.nextAt) || Date.now()) - Date.now());
    const timer = setTimeout(() => {
      this.webhookTimers.delete(timer);
      item.timer = null;
      this.attemptWebhook(item.id).catch((error) => {
        this.log('warn', `Webhook ${item.id}: ${error && error.message ? error.message : error}`);
      });
    }, delay);
    if (typeof timer.unref === 'function') timer.unref();
    item.timer = timer;
    this.webhookTimers.add(timer);
  }

  removeWebhook(id) {
    const key = String(id || '');
    this.webhookQueue = this.webhookQueue.filter((entry) => entry.id !== key);
    this.persistWebhookQueue();
  }

  deadLetterWebhook(item) {
    this.removeWebhook(item.id);
    this.webhookDead.unshift({
      id: item.id,
      url: item.url,
      secret: item.secret,
      payload: item.payload,
      attempts: item.attempts,
      createdAt: item.createdAt,
      failedAt: Date.now(),
      lastError: item.lastError
    });
    while (this.webhookDead.length > WEBHOOK_DEAD_MAX) this.webhookDead.pop();
    this.persistWebhookQueue();
    this.signalWaiters();
  }

  async attemptWebhook(id) {
    const item = this.webhookQueue.find((entry) => entry.id === id);
    if (!item) return { ok: false, status: 404, error: 'Webhook nicht gefunden.' };
    const result = await this.deliverWebhook(item);
    this.signalWaiters();
    return result;
  }

  async deliverWebhook(item) {
    if (!item || item.status !== 'queued') return { ok: false, error: 'Webhook nicht aktiv.' };
    let target = item.url;
    let resolved = await this.webhookUrlSafe(target);
    if (!resolved.ok) {
      item.lastError = safeString(resolved.error, 120) || 'Webhook-Ziel blockiert.';
      item.status = 'dead';
      this.webhookFailed += 1;
      this.deadLetterWebhook(item);
      return { ok: false, id: item.id, attempts: item.attempts, dead: true, error: item.lastError };
    }
    item.attempts += 1;
    item.lastAttemptAt = Date.now();
    const timestamp = Math.floor(Date.now() / 1000);
    const payload = item.secret ? { ...(item.payload || {}), timestamp } : (item.payload || {});
    const body = JSON.stringify(payload);
    const headers = {
      'Content-Type': 'application/json',
      'User-Agent': `VitaDeck/${APP_VERSION}`
    };
    if (item.secret) {
      headers['X-Vita-Signature'] = `sha256=${hmacHex(item.secret, body)}`;
      headers['X-Vita-Timestamp'] = String(timestamp);
    }
    try {
      let response = null;
      for (let hop = 0; hop <= 3; hop += 1) {
        response = await pinnedRequest({
          target,
          pinned: resolved,
          method: 'POST',
          headers,
          body,
          timeoutMs: this.webhookTimeoutMs
        });
        const statusCode = Number(response && response.status) || 0;
        const location = response && response.headers ? response.headers.location : '';
        if (![301, 302, 303, 307, 308].includes(statusCode) || !location) break;
        if (hop === 3) throw new Error('Zu viele Weiterleitungen.');
        let next = '';
        try { next = new URL(location, target).toString(); } catch (error) { throw new Error('Redirect-Ziel ist ungültig.'); }
        const targetCheck = await this.webhookUrlSafe(next);
        if (!targetCheck.ok) throw new Error(`Redirect blockiert: ${targetCheck.error}`);
        target = next;
        resolved = targetCheck;
      }
      const ok = Boolean(response && response.status >= 200 && response.status < 300);
      const statusCode = response ? response.status : 0;
      if (!ok) throw new Error(`HTTP ${statusCode}`);
      item.status = 'sent';
      item.lastError = '';
      this.webhookSent += 1;
      this.removeWebhook(item.id);
      return { ok: true, id: item.id, attempts: item.attempts };
    } catch (error) {
      const message = error && error.name === 'AbortError'
        ? 'Zeitüberschreitung'
        : (safeString(error && error.message ? error.message : error, 120) || 'Netzwerkfehler');
      item.lastError = message;
      this.webhookFailed += 1;
      if (item.attempts >= this.webhookMaxAttempts || /blockiert|ungültig|Weiterleitungen/i.test(message)) {
        item.status = 'dead';
        this.deadLetterWebhook(item);
        return { ok: false, id: item.id, attempts: item.attempts, dead: true, error: message };
      }
      const index = Math.min(this.webhookBackoffMs.length - 1, Math.max(0, item.attempts - 1));
      item.nextAt = Date.now() + Math.max(0, Number(this.webhookBackoffMs[index]) || 0);
      item.status = 'queued';
      this.persistWebhookQueue();
      this.scheduleWebhook(item);
      return { ok: false, id: item.id, attempts: item.attempts, retryAt: item.nextAt, error: message };
    }
  }

  retryWebhook(id) {
    const key = safeString(id, 40);
    if (!key) return { ok: false, status: 400, error: 'Webhook-ID fehlt.' };
    const queued = this.webhookQueue.find((entry) => entry.id === key);
    if (queued) {
      queued.nextAt = Date.now();
      this.persistWebhookQueue();
      this.scheduleWebhook(queued);
      return { ok: true, id: key, queued: true, attempts: queued.attempts, nextAt: queued.nextAt };
    }
    const deadIndex = this.webhookDead.findIndex((entry) => entry.id === key);
    if (deadIndex < 0) return { ok: false, status: 404, error: 'Webhook nicht gefunden.' };
    if (this.webhookQueue.length >= WEBHOOK_QUEUE_MAX) {
      return { ok: false, status: 429, error: 'Webhook-Warteschlange voll.' };
    }
    const source = this.webhookDead.splice(deadIndex, 1)[0];
    const item = {
      id: source.id,
      url: source.url,
      secret: source.secret || '',
      payload: source.payload && typeof source.payload === 'object' ? source.payload : {},
      attempts: 0,
      createdAt: source.createdAt || Date.now(),
      nextAt: Date.now(),
      lastAttemptAt: 0,
      lastError: '',
      status: 'queued',
      timer: null
    };
    this.webhookQueue.push(item);
    this.persistWebhookQueue();
    this.scheduleWebhook(item);
    this.signalWaiters();
    return { ok: true, id: key, queued: true, attempts: 0, nextAt: item.nextAt };
  }

  clearWebhookDead() {
    const removed = this.webhookDead.length;
    this.webhookDead = [];
    this.persistWebhookQueue();
    this.signalWaiters();
    return { ok: true, removed };
  }

  // Reiht alle Dead-Letter-Webhooks erneut ein (IPC webhooks:retryAll / UI).
  retryAllWebhooks() {
    const ids = this.webhookDead.map((entry) => entry.id);
    let retried = 0;
    for (const id of ids) {
      if (this.retryWebhook(id).ok) retried += 1;
    }
    return { ok: true, retried, ids };
  }

  clearWebhookTimers() {
    for (const timer of this.webhookTimers) {
      try { clearTimeout(timer); } catch (error) { /* egal */ }
    }
    this.webhookTimers.clear();
    for (const entry of this.webhookQueue) entry.timer = null;
  }

  // Plant nach einem Brücken-Neustart offene Webhooks erneut ein.
  resumeWebhooks() {
    for (const entry of this.webhookQueue) {
      if (!entry || entry.status !== 'queued') continue;
      entry.nextAt = Math.max(Number(entry.nextAt) || 0, Date.now());
      this.scheduleWebhook(entry);
    }
  }

  async readBody(req, maxBytes) {
    const raw = await new Promise((resolve) => {
      let size = 0;
      let tooLarge = false;
      const chunks = [];
      req.on('data', (chunk) => {
        if (tooLarge) return;
        size += chunk.length;
        if (size > maxBytes) {
          // Rest verwerfen und sauber mit 413 antworten, statt die
          // Verbindung vor der Antwort zu zerstören.
          tooLarge = true;
          chunks.length = 0;
          resolve(null);
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', () => resolve(Buffer.alloc(0)));
    });
    if (raw === null) return null;
    let json = {};
    if (raw.length) {
      try {
        const parsed = JSON.parse(raw.toString('utf8'));
        if (parsed && typeof parsed === 'object') json = parsed;
      } catch (error) {
        json = {};
      }
    }
    return { raw, json };
  }

  readJsonBody(req) {
    return new Promise((resolve) => {
      let size = 0;
      const chunks = [];
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          resolve(null);
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          resolve(parsed && typeof parsed === 'object' ? parsed : {});
        } catch (error) {
          resolve({});
        }
      });
      req.on('error', () => resolve({}));
    });
  }

  sendJson(res, status, body) {
    const safeBody = res && res.vdGuest ? this.redactGuestPayload(body) : body;
    const payload = Buffer.from(JSON.stringify(safeBody), 'utf8');
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': payload.length,
      'Cache-Control': 'no-store'
    });
    res.end(payload);
  }

  sendHtml(res, status, html) {
    const payload = Buffer.from(html, 'utf8');
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': payload.length,
      'Cache-Control': 'no-store'
    });
    res.end(payload);
  }

  collectItemIcons(...sources) {
    const add = (item) => {
      if (!item || typeof item !== 'object') return;
      const hash = Math.round(Number(item.hash || item.itemHash) || 0);
      const icon = String(item.icon || item.iconUrl || '');
      if (hash > 0 && icon.includes('/common/destiny2_content/icons/')) {
        this.itemIcons.set(String(hash), icon);
        if (this.itemIcons.size > 600) {
          const oldest = this.itemIcons.keys().next().value;
          this.itemIcons.delete(oldest);
        }
      }
    };
    const walkList = (list) => {
      if (!Array.isArray(list)) return;
      for (const item of list) add(item);
    };
    for (const source of sources) {
      if (!source || typeof source !== 'object') continue;
      walkList(source.items);
      walkList(source.craftables);
      walkList(source.vault);
      walkList(source.postmaster);
      if (source.backpack && typeof source.backpack === 'object') {
        for (const list of Object.values(source.backpack)) walkList(list);
      }
      if (source.equipped && typeof source.equipped === 'object') {
        for (const list of Object.values(source.equipped)) walkList(list);
      }
      if (Array.isArray(source.groups)) {
        for (const group of source.groups) {
          for (const vendor of (group && Array.isArray(group.vendors) ? group.vendors : [])) {
            walkList(vendor && vendor.items);
          }
        }
      }
    }
  }

  configHash(deck) {    try {
      const target = deck || this.getConfig().deck;
      const themed = target && target.activityProfiles &&
        Object.values(target.activityProfiles).some((profile) => profile && profile.theme);
      const source = titled => JSON.stringify(titled);
      return crypto.createHash('sha1')
        .update(source(target) + '|layout2' + (themed ? `|${this.activeActivityKey || ''}` : ''))
        .digest('hex')
        .slice(0, 16);
    } catch (error) {
      return '';
    }
  }

  deckForDevice(device) {
    const config = this.getConfig();
    if (!device || !device.profile) return config.deck;
    const profile = (config.profiles || []).find((entry) => entry.id === device.profile);
    return profile && profile.deck ? profile.deck : config.deck;
  }

  registerItemIcon(id, iconPath) {
    const key = String(id);
    if (!/^\d{1,20}$/.test(key) || !iconPath) return false;
    this.itemIcons.set(key, iconPath);
    return true;
  }

  unregisterItemIcon(id) {
    return this.itemIcons.delete(String(id));
  }

  findButton(id, deck) {
    const pages = ((deck || this.getConfig().deck) && (deck || this.getConfig().deck).pages) || [];
    for (const page of pages) {
      for (const button of page.buttons || []) {
        if (button.id === id) return button;
      }
    }
    return null;
  }

  findButtonWithPage(id, deck) {
    const pages = ((deck || this.getConfig().deck) && (deck || this.getConfig().deck).pages) || [];
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
      for (const button of pages[pageIndex].buttons || []) {
        if (button.id === id) return { button, page: pages[pageIndex], pageIndex };
      }
    }
    return null;
  }

  buttonAvailability(button) {
    const cards = (this.d2 && this.d2.data && this.d2.data.cards) || {};
    const condition = String(button.condition || 'always');
    if (condition === 'checklist') {
      return { enabled: Number(cards.checklistOpen || 0) > 0, reason: 'Keine offenen Checklisten-Punkte.' };
    }
    if (condition === 'xur') {
      return { enabled: cards.xurActive === true, reason: 'Xûr ist nicht vor Ort.' };
    }
    if (condition === 'readonly') {
      return { enabled: this.readOnly !== true, reason: 'Tool ist im Lesemodus.' };
    }
    if (condition === 'character') {
      const active = this.activeCharacterClass();
      const wanted = Number(button.character);
      return {
        enabled: active < 0 || !Number.isInteger(wanted) || wanted < 0 || wanted === active,
        reason: 'Anderer Charakter aktiv.'
      };
    }
    return { enabled: true, reason: '' };
  }

  vitaConfig(device) {
    const config = this.getConfig();
    const deck = this.deckForDevice(device);
    const profile = deck.activityProfiles && this.activeActivityKey
      ? deck.activityProfiles[this.activeActivityKey]
      : null;
    const preset = profile && profile.theme ? THEME_PRESETS[profile.theme] : null;
    const theme = preset ? { ...deck.theme, accent: preset.accent, accent2: preset.accent2 } : deck.theme;
    return {
      ok: true,
      protocol: PROTOCOL_VERSION,
      appVersion: APP_VERSION,
      serverName: safeString(os.hostname(), 40),
      serverMac: primaryMacAddress(),
      serverTime: Date.now(),
      timeZoneOffset: timezoneOffsetMinutes(),
      readOnly: this.readOnly === true,
      colorblind: config.ui && config.ui.colorblind === true,
      uiScale: Number(config.ui && config.ui.uiScale) || 1,
      screenshotRetention: Math.max(1, Math.min(100, Number((config.server && config.server.screenshotRetention) || 30))),
      title: deck.title,
      refreshSeconds: deck.refreshSeconds,
      lowPower: deck.lowPower === true,
      autoPage: deck.autoPage === true,
      activityProfiles: deck.activityProfiles || {},
      theme,
      configHash: this.configHash(deck),
      pages: deck.pages.map((page) => ({
        name: page.name,
        cols: [4, 5].includes(Number(page.cols)) ? Number(page.cols) : 4,
        rows: [2, 3].includes(Number(page.rows)) ? Number(page.rows) : 2,
        buttons: page.buttons.map((button) => ({
          id: button.id,
          label: button.label,
          sub: button.sub,
          icon: button.icon,
          color: button.color,
          op: button.op,
          target: button.target,
          confirm: button.confirm,
          wide: button.wide === true,
          span: button.span || (button.wide ? 2 : 1),
          rows: button.rows || 1,
          enabled: this.buttonAvailability(button).enabled,
          disabledReason: this.buttonAvailability(button).reason,
          badgeMode: button.badgeMode,
          badgeText: button.badgeText
        }))
      })),
      generatedAt: Date.now()
    };
  }

  async d2Fetch(path, options = {}) {
    const d2 = options.d2 || (this.getConfig().d2 || {});
    const baseUrl = String(d2.baseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) throw new Error('Keine Destiny-2-Tool-Adresse eingestellt.');
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
      throw new Error('Ungültiger API-Pfad.');
    }
    const base = new URL(`${baseUrl}/`);
    const url = new URL(path, base);
    if (url.origin !== base.origin) throw new Error('Ziel liegt außerhalb der Tool-API.');
    const token = String(d2.token || '');
    const requestedMethod = String(options.method || 'GET').toUpperCase();
    const method = ['GET', 'POST', 'PATCH', 'DELETE'].includes(requestedMethod) ? requestedMethod : 'GET';
    const body = method === 'GET' || options.body == null
      ? null
      : (typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
    const timeout = Math.max(1500, Number(options.timeout) || 5000);
    if (this.d2CircuitOpenUntil > Date.now()) {
      throw new Error('Destiny-2-API ist nach mehreren Fehlern kurz pausiert. Bitte in einigen Sekunden erneut versuchen.');
    }
    const key = `${method}|${url.href}|${token ? 'auth' : 'anon'}|${body ? sha256Hex(body) : ''}`;
    if (this.d2InFlight.has(key)) return this.d2InFlight.get(key);
    const cached = method === 'GET' ? this.d2EtagCache.get(key) : null;
    const promise = this.performD2Fetch(url, method, token, timeout, 0, body, cached ? cached.etag : '', d2.hmac === true)
      .then((data) => {
        if (data && data.__notModified) return cached ? cached.data : null;
        if (method === 'GET' && data && data.__etag) {
          this.d2EtagCache.set(key, { etag: data.__etag, data: data.__json });
          while (this.d2EtagCache.size > 200) {
            const first = this.d2EtagCache.keys().next().value;
            this.d2EtagCache.delete(first);
          }
          return data.__json;
        }
        return data;
      })
      .finally(() => {
        if (this.d2InFlight.get(key) === promise) this.d2InFlight.delete(key);
      });
    this.d2InFlight.set(key, promise);
    return promise;
  }

  d2HmacSignature(method, url, timestamp, body, token) {
    const params = [];
    for (const [key, value] of url.searchParams || []) {
      if (['token', 'sig', 'exp'].includes(key)) continue;
      params.push([key, value]);
    }
    params.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    const query = params.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
    const payload = `${String(method || 'GET').toUpperCase()}\n${url.pathname}\n${query}\n${Number(timestamp) || 0}${body ? `\n${body}` : ''}`;
    return crypto.createHmac('sha256', String(token || '')).update(payload).digest('hex');
  }

  async performD2Fetch(url, method, token, timeout, attempt, body, etag = '', hmac = false) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    const started = Date.now();
    this.d2Requests += 1;
    try {
      const headers = {
        Accept: 'application/json',
        'User-Agent': `VitaDeck/${APP_VERSION}`
      };
      if (token && url.pathname !== '/health') headers['X-D2-Token'] = token;
      if (hmac && token && url.pathname !== '/health') {
        const timestamp = Math.floor(Date.now() / 1000);
        headers['X-D2-Timestamp'] = String(timestamp);
        headers['X-D2-Signature'] = this.d2HmacSignature(method, url, timestamp, body || '', token);
      }
      if (body != null) headers['Content-Type'] = 'application/json';
      if (etag) headers['If-None-Match'] = etag;
      const response = await fetch(url, {
        method,
        headers,
        body: body == null ? undefined : body,
        redirect: 'manual',
        signal: controller.signal
      });
      this.d2LastStatus = response.status;
      const text = await response.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch (error) { json = null; }
      if (response.status === 304) {
        this.d2RateLimitedUntil = 0;
        this.recordD2Latency(Date.now() - started);
        this.recordD2Endpoint(url.pathname, Date.now() - started);
        return { __notModified: true };
      }
      if (response.status === 429 && attempt < 2) {
        const retryAfter = Number(response.headers.get('retry-after')) || 0;
        const waitMs = Math.max(450, Math.min(2500, retryAfter > 0 ? retryAfter * 1000 : 650 + attempt * 650));
        this.d2RateLimitedUntil = Date.now() + waitMs;
        this.log('warn', `Destiny-2-API limitiert (429). Neuer Versuch in ${waitMs} ms.`);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        return this.performD2Fetch(url, method, token, timeout, attempt + 1, body, etag, hmac);
      }
      if (!response.ok) {
        if (response.status === 429) {
          this.d2RateLimitedUntil = Date.now() + 30000;
          throw new Error('Destiny-2-API limitiert (429). Bitte kurz warten.');
        }
        const message = json && json.error ? json.error : `HTTP ${response.status}`;
        throw new Error(message);
      }
      if (json === null) throw new Error('Antwort ist kein JSON.');
      this.d2RateLimitedUntil = 0;
      this.recordD2Latency(Date.now() - started);
      this.recordD2Endpoint(url.pathname, Date.now() - started);
      this.d2ConsecutiveFailures = 0;
      this.d2CircuitOpenUntil = 0;
      const etagValue = response.headers.get('etag') || '';
      return etagValue ? { __etag: etagValue, __json: json } : json;
    } catch (error) {
      this.d2Errors += 1;
      this.recordD2Latency(Date.now() - started);
      if (method === 'GET' && attempt < 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        return this.performD2Fetch(url, method, token, timeout, attempt + 1, body, etag, hmac);
      }
      if (error && error.name === 'AbortError') {
        this.d2ConsecutiveFailures += 1;
        if (this.d2ConsecutiveFailures >= 3) this.d2CircuitOpenUntil = Date.now() + 30000;
        throw new Error('Zeitüberschreitung – Destiny 2 Tool antwortet nicht.');
      }
      if (!/429/.test(String(error && error.message))) {
        this.d2ConsecutiveFailures += 1;
        if (this.d2ConsecutiveFailures >= 3) this.d2CircuitOpenUntil = Date.now() + 30000;
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async probe(baseUrl, token, timeout = 2500) {
    const base = String(baseUrl || '').replace(/\/+$/, '');
    if (!base) return { ok: false, error: 'Keine Adresse.' };
    const url = new URL('/health', `${base}/`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
      const json = await response.json().catch(() => null);
      return { ok: response.ok, http: response.status, health: json };
    } catch (error) {
      return { ok: false, error: error && error.name === 'AbortError' ? 'Zeitüberschreitung' : String(error && error.message ? error.message : error) };
    } finally {
      clearTimeout(timer);
    }
  }

  async d2Diagnose(baseUrl, token, hmac) {
    const configured = this.getConfig().d2 || {};
    const target = String(baseUrl == null ? configured.baseUrl || '' : baseUrl).trim();
    const secret = String(token == null ? configured.token || '' : token).trim();
    const signHmac = hmac == null ? configured.hmac === true : hmac === true;
    if (!target) {
      return {
        ok: false,
        reachable: false,
        tokenSet: Boolean(secret),
        error: 'Keine Destiny-2-Tool-Adresse eingestellt.',
        steps: ['Destiny 2 Tool starten.', 'Im Tool die Stream-Deck-API aktivieren.', 'Adresse http://127.0.0.1:7331 eintragen.']
      };
    }
    const health = await this.probe(target, secret, 4000);
    const result = {
      ok: false,
      reachable: health.ok,
      baseUrl: target,
      tokenSet: Boolean(secret),
      tokenValid: false,
      http: health.http || 0,
      health: health.health || null,
      apiVersion: 0,
      appVersion: '',
      readOnly: false,
      commands: 0,
      player: ''
    };
    if (!health.ok) {
      result.error = health.error || `Tool nicht erreichbar (HTTP ${health.http || '—'}).`;
      result.steps = [
        'Prüfen, ob das Destiny 2 Tool läuft.',
        'Im Tool: Einstellungen → Sicherheit → Stream-Deck-API aktivieren.',
        'Port 7331 prüfen; danach erneut testen.'
      ];
      return result;
    }
    const d2 = { baseUrl: target, token: secret, hmac: signHmac };
    try {
      const version = await this.d2Fetch('/version', { d2, timeout: 4000 });
      result.version = version;
      result.apiVersion = Number(version.apiVersion) || 0;
      result.appVersion = String(version.version || '');
      result.readOnly = version.readOnly === true;
      result.tokenValid = true;
    } catch (error) {
      result.error = `API erreichbar, aber der Token wurde abgelehnt: ${error.message}`;
      result.steps = [
        'Im Tool einen Token erzeugen oder den Haupt-Token kopieren.',
        'Token in Vita Deck einfügen und erneut testen.',
        'Bei Lesemodus: Token mit Aktionsrechten verwenden.'
      ];
      return result;
    }
    const optional = async (path, timeout = 4000) => {
      try { return await this.d2Fetch(path, { d2, timeout }); } catch (error) { return null; }
    };
    const [commands, summary, auth, queue] = await Promise.all([
      optional('/commands', 5000),
      optional('/summary', 4000),
      optional('/auth/status', 4000),
      optional('/queue', 4000)
    ]);
    if (commands) result.commands = Array.isArray(commands.actions) ? commands.actions.length : 0;
    if (summary) {
      result.summary = summary;
      result.player = summary.player || '';
      result.readOnly = result.readOnly || summary.readOnly === true;
    }
    if (auth) result.auth = auth;
    if (queue) result.queue = queue;
    result.ok = true;
    return result;
  }

  async testConnection(baseUrl, token, hmac) {
    const diagnosis = await this.d2Diagnose(baseUrl, token, hmac);
    return {
      ...diagnosis,
      ok: diagnosis.ok === true,
      error: diagnosis.ok ? '' : diagnosis.error,
      health: diagnosis.health,
      summary: diagnosis.summary || null,
      player: diagnosis.player || ''
    };
  }

  async d2Request(path, method, body) {
    const requested = String(method || 'GET').toUpperCase();
    const allowed = ['GET', 'POST', 'PATCH', 'DELETE'];
    if (!allowed.includes(requested)) throw new Error('Methode muss GET, POST, PATCH oder DELETE sein.');
    if (this.readOnly && requested !== 'GET') throw new Error('Das Destiny 2 Tool ist im Lesemodus.');
    let payload = null;
    if (requested !== 'GET' && body != null && body !== '') {
      payload = typeof body === 'string' ? body : JSON.stringify(body);
      try { JSON.parse(payload); } catch (error) { throw new Error('Body ist kein gültiges JSON.'); }
    }
    const data = await this.d2Fetch(path, { method: requested, body: payload, timeout: 15000 });
    if (requested === 'GET') this.collectToolIcons(String(path), data);
    return data;
  }

  collectToolIcons(path, data) {
    if (!data || typeof data !== 'object') return;
    if (path.startsWith('/items') && Array.isArray(data.items)) {
      this.collectItemIcons({ items: data.items });
    }
    if (path.startsWith('/vendors') && Array.isArray(data.groups)) {
      for (const group of data.groups) {
        for (const vendor of group.vendors || []) {
          this.collectItemIcons({ items: vendor.items || [] });
        }
      }
    }
  }

  async discoverD2() {
    const ports = [];
    for (let port = 7300; port <= 7400; port += 1) ports.push(port);
    const found = [];
    const workers = Array.from({ length: 20 }, async () => {
      while (ports.length) {
        const port = ports.shift();
        if (!port) return;
        const result = await this.probe(`http://127.0.0.1:${port}`, '', 220);
        if (result.ok) found.push({ port, baseUrl: `http://127.0.0.1:${port}`, health: result.health });
      }
    });
    await Promise.all(workers);
    found.sort((a, b) => a.port - b.port);
    return { ok: true, ports: found };
  }

  serverFingerprint() {
    const mac = primaryMacAddress();
    const digest = crypto.createHash('sha256').update(`vitadeck|${mac}`).digest('hex').slice(0, 12).toUpperCase();
    return digest.match(/.{1,4}/g).join('-');
  }

  decorateStatus(data, device) {
    const stateSource = device && device.state && typeof device.state === 'object' && Number(device.state.page) > 0
      ? device.state
      : this.vitaState;
    const vitaState = stateSource ? { ...stateSource } : null;
    if (vitaState) {
      const config = this.getConfig();
      const pages = config && config.deck && Array.isArray(config.deck.pages) ? config.deck.pages : [];
      const page = pages[vitaState.page - 1];
      vitaState.pageName = page ? page.name : '';
    }
    return {
      ...data,
      serverTime: Date.now(),
      serverFingerprint: this.serverFingerprint(),
      vitaState,
      timeZoneOffset: timezoneOffsetMinutes(),
      vita: this.latestClient(),
      readOnly: this.readOnly === true,
      action: this.actionState,
      notices: this.notices.slice(0, 10),
      screenshotRequest: this.screenshotRequest && Date.now() - this.screenshotRequest < SCREENSHOT_TTL_MS
        ? this.screenshotRequest
        : 0,
      stream: Date.now() < this.streamUntil,
      streamFps: this.streamFps,
      screenshotClear: this.screenshotClearRequest && Date.now() - this.screenshotClearRequest < SCREENSHOT_TTL_MS
        ? this.screenshotClearRequest
        : 0,
      logRequest: this.logRequest && Date.now() - this.logRequest < 60000
        ? this.logRequest
        : 0,
      remote: this.remoteFor(device && device.id),
      features: ['remote', 'pwa', 'openapi', 'offlineQueue', 'notifications', 'endpoints', 'metrics', 'automation', 'heatmap', 'audit', 'docs', 'multiVita', 'deviceGroups', 'webhookQueue'],
      pageTarget: this.pageRequest && Date.now() - this.pageRequest.at < 10000 ? this.pageRequest.page : -1,
      pageAt: this.pageRequest ? this.pageRequest.at : 0,
      minClientVersion: MIN_CLIENT_VERSION
    };
  }

  compactStatus(result) {
    const views = (result.views || []).map((view) => ({
      k: view.key,
      t: view.title,
      s: view.sub || '',
      a: view.actions || 0,
      r: (view.rows || []).map((row) => ({
        l: row.label,
        v: row.value,
        o: row.tone || '',
        x: row.action || '',
        g: row.target || ''
      }))
    }));
    return {
      ok: result.ok,
      o: result.online,
      p: result.player || '',
      t: result.serverTime,
      c: result.cards || {},
      b: result.badges || {},
      f: result.footer || [],
      v: views,
      n: result.notices || [],
      a: result.action || null,
      r: result.remote || null,
      e: result.features || []
    };
  }

  async buildStatus(force, device) {
    const config = this.getConfig();
    const deck = this.deckForDevice(device);
    const key = `${config.d2.baseUrl}|${config.d2.token}|${deck.refreshSeconds}|${this.configHash(deck)}`;
    const now = Date.now();
    if (!force && this.cache.data && this.cache.key === key && now - this.cache.at < READ_CACHE_MS) {
      return this.decorateStatus(this.cache.data, device);
    }
    if (!force && this.cache.promise && this.cache.key === key) {
      return this.cache.promise;
    }
    this.cache.key = key;
    if (force) this.details.at = 0;
    this.cache.promise = this.collectStatus(config, deck)
      .then((data) => {
        this.cache.data = data;
        this.cache.at = Date.now();
        this.cache.promise = null;
        return this.decorateStatus(data, device);
      })
      .catch((error) => {
        this.cache.promise = null;
        throw error;
      });
    return this.cache.promise;
  }

  pushNotice(notice) {
    if (!notice) return;
    const item = {
      at: Date.now(),
      type: safeString(notice.type || 'info', 12),
      title: safeString(notice.title || 'Vita Deck', 48),
      body: safeString(notice.body || '', 96)
    };
    this.notices.unshift(item);
    while (this.notices.length > 20) this.notices.pop();
    if (this.onNotice) {
      try { this.onNotice(item); } catch (error) { /* Benachrichtigung ist optional. */ }
    }
  }

  maybeNotify(cards) {
    const previous = this.noticeState && typeof this.noticeState === 'object' ? this.noticeState : {};
    const client = this.latestClient() || {};
    const battery = Number(client.battery);
    const charging = client.charging === true;
    const current = {
      postmaster: Number(cards.postmaster) || 0,
      xurActive: cards.xurActive === true,
      weeklyResetAt: Number(cards.weeklyResetAt) || 0,
      battery: Number.isFinite(battery) ? battery : null,
      batteryLow: Number.isFinite(battery) && !charging && battery <= 15
    };
    this.lastCards = cards;
    if (!this.ruleState) this.ruleState = new Map();
    const now = Date.now();
    const rules = Array.isArray(this.getConfig().notifications) ? this.getConfig().notifications : [];
    for (const rule of rules) {
      if (!rule || rule.enabled === false) continue;
      const condition = this.evaluateAutomationRule(rule, cards, this.lastActivitySummary);
      const state = this.ruleState.get(rule.id) || { matched: null, at: 0 };
      const crossed = state.matched === false && condition.matched;
      const cooldownMs = Math.max(0, Number(rule.cooldownMinutes) || 0) * 60000;
      const cooldownOk = !state.at || now - state.at >= cooldownMs;
      if (crossed && cooldownOk && !condition.snoozed) {
        const body = String(rule.body || '').replace(/\{value\}/g, String(condition.value))
          || `${condition.value} · Schwelle ${rule.value} erreicht.`;
        const title = rule.title || rule.metric;
        this.pushNotice({ type: rule.metric, title, body });
        const actions = ruleActions(rule);
        for (const action of actions) {
          if (action.type === 'page') {
            this.pageRequest = { page: Number(action.value), at: now };
            this.signalWaiters();
          } else if (action.type === 'toast') {
            this.pushNotice({ type: 'automation', title, body: action.value || body });
          } else if (action.type === 'webhook') {
            this.queueWebhook(
              action.value,
              this.webhookPayload(rule, condition, { title, body, at: now }),
              { secret: rule.webhookSecret }
            );
          } else if (action.type === 'profile') {
            if (this.onProfileAction) {
              try {
                const applied = this.onProfileAction(String(action.value));
                if (applied && typeof applied.catch === 'function') applied.catch(() => {});
              } catch (error) {
                this.log('warn', `Profil-Automation fehlgeschlagen: ${error.message}`);
              }
            } else {
              this.log('warn', `Profil-Automation ohne Callback: ${action.value}`);
            }
          }
        }
        this.ruleHistory.push({
          at: now,
          ruleId: rule.id,
          title,
          value: condition.value,
          actions
        });
        while (this.ruleHistory.length > 20) this.ruleHistory.shift();
        state.at = now;
      }
      state.matched = condition.matched;
      this.ruleState.set(rule.id, state);
    }
    if (previous.weeklyResetAt && current.weeklyResetAt && previous.weeklyResetAt !== current.weeklyResetAt &&
        current.weeklyResetAt > Date.now() - 10 * 60 * 1000) {
      this.pushNotice({ type: 'reset', title: 'Weekly-Reset', body: 'Der wöchentliche Reset wurde erkannt.' });
    }
    if (current.batteryLow === true && previous.batteryLow !== true) {
      this.pushNotice({ type: 'battery', title: 'Vita-Akku schwach', body: `Nur noch ${current.battery}% – bitte laden.` });
    }
    this.noticeState = current;
  }

  async collectStatus(config, deck) {
    deck = deck || config.deck;
    const baseUrl = String(config.d2.baseUrl || '').trim();
    const token = String(config.d2.token || '').trim();
    const generatedAt = Date.now();
    if (!baseUrl) {
      const offline = this.offlineStatus('Keine Destiny-2-Tool-Adresse eingestellt.', generatedAt, deck);
      this.d2 = { online: false, error: offline.error, checkedAt: generatedAt, data: offline };
      return offline;
    }

    const cacheKey = `${baseUrl}|${token}`;
    if (this.extended.key !== cacheKey) {
      this.extended = { key: cacheKey, at: 0, data: {}, staticAt: 0, staticData: {}, errors: [] };
    }

    const fetchPaths = async (paths) => Promise.all(paths.map(async (path) => {
      try {
        return { path, data: await this.d2Fetch(path, { timeout: 4500 }) };
      } catch (error) {
        return { path, error: error.message || String(error) };
      }
    }));

    const basePaths = ['/summary', '/status', '/inventory', '/weekly', '/xur', '/priorities', '/loadouts', '/actions'];
    const results = await fetchPaths(basePaths);
    const nowMs = Date.now();
    let extendedResults = [];
    if (nowMs - this.extended.at > 15000 || !this.extended.data.checklist) {
      extendedResults = await fetchPaths([
        '/checklist', '/materials', '/postmaster', '/notes', '/reminders', '/queue', '/digest/preview'
      ]);
      this.extended.at = nowMs;
      this.extended.data = {};
      this.extended.errors = [];
      for (const entry of extendedResults) {
        const name = entry.path.split('?')[0].replace(/^\//, '').replace(/\//g, '_');
        if (entry.error) this.extended.errors.push(`${name}: ${entry.error}`);
        else this.extended.data[name] = entry.data;
      }
    }
    let staticResults = [];
    if (nowMs - this.extended.staticAt > 60000 || !this.extended.staticData.version) {
      staticResults = await fetchPaths([
        '/version', '/reset', '/commands', '/activities', '/nightfall', '/season', '/crafting',
        '/vendors?wishlist=1&limit=8', '/items?filter=godroll&limit=12'
      ]);
      this.extended.staticAt = nowMs;
      this.extended.staticData = {};
      for (const entry of staticResults) {
        if (!entry.error) this.extended.staticData[entry.path.split('?')[0].replace('/', '')] = entry.data;
      }
    }

    const detailTargets = [];
    for (const page of (deck && deck.pages) || []) {
      for (const button of page.buttons || []) {
        const wantsDetail = button.op === 'loadout' || button.op === 'loadout-detail';
        if (wantsDetail && button.target && !detailTargets.includes(String(button.target))) {
          detailTargets.push(String(button.target));
        }
      }
    }
    const detailKey = `${cacheKey}|${detailTargets.slice(0, 10).join(',')}`;
    if (!detailTargets.length) {
      this.details = { key: detailKey, at: nowMs, entries: [], errors: [] };
    } else if (this.details.key !== detailKey || nowMs - this.details.at > 20000) {
      const entries = await Promise.all(detailTargets.slice(0, 10).map(async (id) => {
        try {
          const data = await this.d2Fetch(`/loadout?id=${encodeURIComponent(id)}`, { timeout: 4500 });
          if (data && data.ok === false) throw new Error(data.error || 'Loadout nicht gefunden.');
          return { id, data };
        } catch (error) {
          return { id, error: error.message || String(error) };
        }
      }));
      this.details = {
        key: detailKey,
        at: nowMs,
        entries,
        errors: entries.filter((entry) => entry.error).map((entry) => `loadout ${entry.id}: ${entry.error}`)
      };
    }

    const vendorTargets = [];
    for (const page of (deck && deck.pages) || []) {
      for (const button of page.buttons || []) {
        if (button.op !== 'vendor' || !button.target) continue;
        const hash = String(button.target).split('|')[0].replace(/[^0-9]/g, '').slice(0, 20);
        if (hash && !vendorTargets.includes(hash)) vendorTargets.push(hash);
      }
    }
    const vendorKey = `${cacheKey}|${vendorTargets.slice(0, 6).join(',')}`;
    if (!vendorTargets.length) {
      this.vendorDetails = { key: vendorKey, at: nowMs, entries: [], errors: [] };
    } else if (this.vendorDetails.key !== vendorKey || nowMs - this.vendorDetails.at > 45000) {
      const entries = await Promise.all(vendorTargets.slice(0, 6).map(async (hash) => {
        try {
          const data = await this.d2Fetch(`/vendor/${encodeURIComponent(hash)}`, { timeout: 6000 });
          if (data && data.ok === false) throw new Error(data.error || 'Händler nicht gefunden.');
          return { id: hash, data };
        } catch (error) {
          return { id: hash, error: error.message || String(error) };
        }
      }));
      this.vendorDetails = {
        key: vendorKey,
        at: nowMs,
        entries,
        errors: entries.filter((entry) => entry.error).map((entry) => `vendor ${entry.id}: ${entry.error}`)
      };
    }

    const itemTargets = [];
    for (const page of (deck && deck.pages) || []) {
      for (const button of page.buttons || []) {
        if (button.op !== 'item' || !button.target) continue;
        const id = String(button.target).trim().slice(0, 80);
        if (id && !itemTargets.includes(id)) itemTargets.push(id);
      }
    }
    const itemKey = `${cacheKey}|${itemTargets.slice(0, 10).join(',')}`;
    if (!itemTargets.length) {
      this.itemDetails = { key: itemKey, at: nowMs, entries: [], errors: [] };
    } else if (this.itemDetails.key !== itemKey || nowMs - this.itemDetails.at > 30000) {
      const entries = await Promise.all(itemTargets.slice(0, 10).map(async (id) => {
        try {
          const data = await this.d2Fetch(`/item/${encodeURIComponent(id)}`, { timeout: 5000 });
          if (data && data.ok === false) throw new Error(data.error || 'Item nicht gefunden.');
          return { id, data };
        } catch (error) {
          return { id, error: error.message || String(error) };
        }
      }));
      this.itemDetails = {
        key: itemKey,
        at: nowMs,
        entries,
        errors: entries.filter((entry) => entry.error).map((entry) => `item ${entry.id}: ${entry.error}`)
      };
    }

    const searchQueries = [];
    for (const page of (deck && deck.pages) || []) {
      for (const button of page.buttons || []) {
        if (button.op !== 'search' || !button.target) continue;
        const query = String(button.target).trim().slice(0, 60);
        if (query && !searchQueries.includes(query)) searchQueries.push(query);
      }
    }
    const searchKey = `${cacheKey}|${searchQueries.slice(0, 5).join('|')}`;
    if (!searchQueries.length) {
      this.searchResults = { key: searchKey, at: nowMs, entries: [], errors: [] };
    } else if (this.searchResults.key !== searchKey || nowMs - this.searchResults.at > 30000) {
      const entries = await Promise.all(searchQueries.slice(0, 5).map(async (query) => {
        try {
          const data = await this.d2Fetch(`/search?q=${encodeURIComponent(query)}`, { timeout: 6000 });
          if (data && data.ok === false) throw new Error(data.error || 'Suche fehlgeschlagen.');
          return { query, data };
        } catch (error) {
          return { query, error: error.message || String(error) };
        }
      }));
      this.searchResults = {
        key: searchKey,
        at: nowMs,
        entries,
        errors: entries.filter((entry) => entry.error).map((entry) => `search ${entry.query}: ${entry.error}`)
      };
    }

    const raw = {};
    const errors = [];
    for (const entry of results) {
      const name = entry.path.split('?')[0].replace('/', '');
      if (entry.error) {
        errors.push(`${name}: ${entry.error}`);
        raw[name] = null;
      } else {
        raw[name] = entry.data;
      }
    }
    Object.assign(raw, this.extended.data);
    Object.assign(raw, this.extended.staticData);
    errors.push(...this.extended.errors);
    errors.push(...this.details.errors);
    errors.push(...this.vendorDetails.errors);
    errors.push(...this.itemDetails.errors);

    const summary = raw.summary || {};
    const status = raw.status || {};
    const inventory = raw.inventory || {};
    const weekly = raw.weekly || {};
    const xur = raw.xur || {};
    const priorities = raw.priorities || {};
    const loadouts = raw.loadouts || {};
    const actions = raw.actions || {};
    const checklist = raw.checklist || {};
    const materials = raw.materials || {};
    const postmaster = raw.postmaster || {};
    const version = raw.version || {};
    const reset = raw.reset || {};
    const commands = raw.commands || {};
    const activities = raw.activities || {};
    const nightfall = raw.nightfall || {};
    const season = raw.season || {};
    const crafting = raw.crafting || {};
    const vendors = raw.vendors || {};
    const items = raw.items || {};
    this.collectItemIcons(
      items, vendors, xur, materials, season, crafting, inventory,
      ...this.details.entries.map((entry) => entry.data && entry.data.loadout).filter(Boolean),
      ...this.itemDetails.entries.map((entry) => entry.data && entry.data.item).filter(Boolean)
    );
    const hasAny = results.some((entry) => !entry.error);
    const online = hasAny && summary.ok !== false;
    const error = online ? '' : (errors[0] || 'Destiny 2 Tool nicht erreichbar.');
    if (!online) {
      const offline = this.offlineStatus(error, generatedAt, deck);
      this.d2 = { online: false, error: offline.error, checkedAt: generatedAt, data: offline };
      return offline;
    }
    const activityMembers = activities && activities.ok !== false && activities.activities && typeof activities.activities === 'object'
      ? Object.values(activities.activities).filter(Boolean)
      : [];
    const activity = activitySummary(activities);
    if (activity.key && activity.key !== this.lastActivityKey) {
      const previousKey = this.lastActivityKey;
      const profile = (deck && deck.activityProfiles && deck.activityProfiles[activity.key]) || null;
      this.activeActivityKey = activity.key;
      if (profile && (profile.page || profile.loadout)) {
        this.pushNotice({
          type: 'activity',
          title: `Aktivität: ${activity.mode || activity.name || activity.key}`,
          body: [profile.page ? `Seite ${profile.page}` : '', profile.loadout ? `Loadout ${profile.loadout}` : ''].filter(Boolean).join(' · '),
          action: profile.page ? 'page' : '',
          target: profile.page || ''
        });
      }
      if (previousKey && profile && profile.autoLoadout && profile.loadout) {
        if (Date.now() - this.lastAutoLoadoutAt > 5 * 60 * 1000) {
          this.lastAutoLoadoutAt = Date.now();
          setTimeout(() => {
            this.runButton({
              id: `auto_activity_${Date.now().toString(36)}`,
              label: `Aktivität: ${activity.mode || activity.key}`,
              op: 'loadout',
              target: profile.loadout
            }, 'Aktivität').catch(() => {});
          }, 800);
        } else {
          this.pushNotice({
            type: 'activity',
            title: 'Auto-Loadout übersprungen',
            body: 'Schutz vor wiederholten Wechseln (5 Minuten).'
          });
        }
      }
      this.lastActivityKey = activity.key;
      if (this.onActivity) {
        try {
          this.onActivity({
            key: activity.key,
            name: activity.name,
            mode: activity.mode,
            previous: previousKey
          });
        } catch (error) {
          this.log('warn', `Aktivitätswechsel konnte nicht gemeldet werden: ${error.message}`);
        }
      }
    } else if (!activity.key) {
      this.activeActivityKey = '';
    }
    const seasonItems = season && season.ok !== false && Array.isArray(season.items) ? season.items : [];
    const craftableItems = crafting && crafting.ok !== false && Array.isArray(crafting.craftables) ? crafting.craftables : [];
    const cards = {
      postmaster: Number(summary.postmaster) || 0,
      vault: Number(summary.vault) || 0,
      godrolls: Number(summary.godrolls) || 0,
      checklistOpen: Number(summary.checklistOpen) || 0,
      xurActive: summary.xurActive === true || weekly.xurActive === true || xur.active === true,
      xurItems: Number(weekly.xurItems) || (Array.isArray(xur.items) ? xur.items.length : 0),
      tasks: Array.isArray(priorities.tasks) ? priorities.tasks.length : 0,
      loadouts: Array.isArray(loadouts.loadouts) ? loadouts.loadouts.length : 0,
      characters: Array.isArray(status.characters) ? status.characters.length : 0,
      maxLight: Array.isArray(status.characters) && status.characters.length
        ? Math.max(...status.characters.map((character) => Number(character.light) || 0))
        : 0,
      resetAt: Number(summary.resetAt) || Number(reset.dailyResetAt) || 0,
      weeklyResetAt: Number(summary.weeklyResetAt) || Number(weekly.resetAt) || Number(reset.weeklyResetAt) || 0,
      fetchedAt: Number(summary.fetchedAt) || Number(inventory.fetchedAt) || 0,
      checklistOpen: Number(checklist.open) || Number(summary.checklistOpen) || 0,
      checklistTotal: Number(checklist.total) || 0,
      materials: Array.isArray(materials.items) ? materials.items.length : 0,
      postmasterTotal: Number(postmaster.total) || Number(summary.postmaster) || 0,
      commands: Array.isArray(commands.actions) ? commands.actions.length : 0,
      apiVersion: Number(version.apiVersion) || 0,
      appVersion: safeString(version.version || '', 24),
      readOnly: version.readOnly === true,
      activities: activityMembers.length,
      nightfall: nightfall && nightfall.ok !== false ? safeString(nightfall.activity || '', 40) : '',
      nightfallMods: nightfall && nightfall.ok !== false && Array.isArray(nightfall.items) && nightfall.items[0] && Array.isArray(nightfall.items[0].modifiers)
        ? nightfall.items[0].modifiers.length
        : 0,
      season: season && season.ok !== false
        ? `${Number(season.completed) || seasonItems.filter((item) => item && item.complete === true).length}/${seasonItems.length}`
        : '',
      seasonCompleted: seasonItems.filter((item) => item && item.complete === true).length,
      seasonTotal: seasonItems.length,
      crafting: craftableItems.length,
      vendorOffers: vendors && vendors.ok !== false ? Number(vendors.total) || 0 : 0,
      wishlistOffers: vendors && vendors.ok !== false
        ? (Array.isArray(vendors.groups) ? vendors.groups.reduce((sum, group) => sum + (Array.isArray(group.vendors) ? group.vendors.reduce((count, vendor) => count + (Number(vendor.total) || 0), 0) : 0), 0) : 0)
        : 0,
      items: items && items.ok !== false && Array.isArray(items.items) ? items.items.length : 0,
      inventory: {
        vault: Number(inventory.vault) || 0,
        backpack: Number(inventory.backpack) || 0,
        equipped: Number(inventory.equipped) || 0,
        postmaster: Number(inventory.postmaster) || 0,
        godrolls: Number(inventory.godrolls) || 0
      }
    };
    if (!cards.postmaster && inventory.postmaster) cards.postmaster = Number(inventory.postmaster) || 0;
    if (cards.postmasterTotal) cards.postmaster = cards.postmasterTotal;
    if (!cards.vault && inventory.vault) cards.vault = Number(inventory.vault) || 0;
    if (!cards.godrolls && inventory.godrolls) cards.godrolls = Number(inventory.godrolls) || 0;
    cards.readOnly = cards.readOnly === true ||
      version.readOnly === true || version.read_only === true ||
      status.readOnly === true || status.read_only === true;
    this.readOnly = cards.readOnly === true;
    this.lastActivitySummary = activity;
    this.maybeNotify(cards);

    const player = safeString(summary.player || status.player || weekly.player || version.player || '', 48);
    const views = this.buildViews({
      summary, status, inventory, weekly, xur, priorities, loadouts, actions,
      checklist, materials, postmaster, version, reset, commands,
      activities, nightfall, season, crafting, vendors, items,
      loadoutDetails: this.details.entries,
      vendorDetails: this.vendorDetails.entries,
      itemDetails: this.itemDetails.entries,
      searchResults: this.searchResults.entries,
      notes: this.extended.data.notes,
      reminders: this.extended.data.reminders,
      queue: this.extended.data.queue,
      digest: this.extended.data.digest_preview,
      cards, errors, online, player
    });
    const footer = this.buildFooter(cards);
    const badges = this.buildBadges(deck, cards, loadouts, status);
    const activeCharacter = this.activeCharacterClass();
    const loadoutList = (Array.isArray(loadouts.loadouts) ? loadouts.loadouts : [])
      .filter((item) => activeCharacter < 0 || Number(item.classType) === activeCharacter)
      .slice(0, 20).map((item) => ({
      id: safeString(item.id, 80),
      name: safeString(item.name, 40),
      classType: Number(item.classType) || 0,
      items: Number(item.items) || 0
    }));
    if (online && loadoutList.length) {
      const changed = JSON.stringify(loadoutList) !== JSON.stringify(this.lastLoadouts);
      this.lastLoadouts = loadoutList;
      if (changed && this.onLoadouts) {
        try { this.onLoadouts(loadoutList); } catch (error) { /* Cache ist optional. */ }
      }
    }

    const payload = {
      ok: true,
      online,
      readOnly: this.readOnly === true,
      protocol: PROTOCOL_VERSION,
      player,
      error,
      errors: errors.slice(0, 8),
      generatedAt,
      configHash: this.configHash(deck),
      badges,
      footer,
      views,
      loadouts: loadoutList,
      activity,
      devices: ((this.getConfig().server && this.getConfig().server.devices) || []).slice(-8).map((device) => ({
        id: safeString(device.id, 24),
        name: safeString(device.name || 'PS Vita', 32),
        consoleBound: device.consoleBound === true,
        lastSeen: Number(device.lastSeen) || 0
      })),
      plugins: this.plugins
        ? this.plugins.list().plugins.slice(0, 8).map((plugin) => ({
          id: safeString(plugin.id, 24),
          name: safeString(plugin.name, 40),
          version: safeString(plugin.version, 16),
          actions: Array.isArray(plugin.actions) ? plugin.actions.length : 0,
          enabled: plugin.enabled !== false,
          permissions: Array.isArray(plugin.permissions) ? plugin.permissions.slice(0, 4).map((entry) => safeString(entry, 12)) : [],
          lastError: safeString(plugin.lastError || '', 80),
          logCount: Number(plugin.logCount) || 0
        }))
        : [],
      cards,
      activeCharacter: this.activeCharacterClass(),
      characters: (Array.isArray(status.characters) ? status.characters : []).slice(0, 3).map((character) => ({
        id: safeString(character.id || character.characterId, 40),
        classType: Number(character.classType) || 0,
        light: Number(character.light) || 0,
        race: safeString(character.race || '', 24)
      }))
    };
    this.d2 = { online, error, checkedAt: generatedAt, data: { summary, status, inventory, weekly, xur, priorities, loadouts, checklist, materials, postmaster, version, reset, commands, cards } };
    if (online) {
      this.lastGoodStatus = { key: this.configHash(deck), at: Date.now(), payload };
    }
    return payload;
  }

  offlineStatus(error, generatedAt, deck) {
    this.readOnly = false;
    const key = this.configHash(deck);
    const cached = this.lastGoodStatus && this.lastGoodStatus.key === key &&
      Date.now() - this.lastGoodStatus.at < 24 * 60 * 60 * 1000
      ? this.lastGoodStatus.payload
      : null;
    if (cached) {
      const at = this.lastGoodStatus.at;
      const staleView = view('connection', 'Verbindung', 'Offline – letzter Stand', [
        row('Status', 'OFFLINE', 'warn'),
        row('Letzte Daten', `${formatDate(at)} · ${relativeTime(at)}`, 'muted'),
        row('Hinweis', 'Destiny 2 Tool nicht erreichbar', 'normal'),
        row('Fehler', error, 'muted')
      ]);
      return {
        ...cached,
        online: false,
        stale: true,
        staleAt: at,
        error,
        errors: [error],
        generatedAt: generatedAt || Date.now(),
        configHash: key,
        views: [staleView, ...(Array.isArray(cached.views) ? cached.views.filter((entry) => entry.key !== 'connection') : [])],
        cards: { ...(cached.cards || {}), readOnly: false }
      };
    }
    const cards = {
      postmaster: 0,
      vault: 0,
      godrolls: 0,
      checklistOpen: 0,
      xurActive: false,
      xurItems: 0,
      tasks: 0,
      loadouts: 0,
      characters: 0,
      maxLight: 0,
      checklistTotal: 0,
      materials: 0,
      postmasterTotal: 0,
      commands: 0,
      apiVersion: 0,
      appVersion: '',
      readOnly: false,
      resetAt: 0,
      weeklyResetAt: 0,
      fetchedAt: 0,
      inventory: { vault: 0, backpack: 0, equipped: 0, postmaster: 0, godrolls: 0 }
    };
    return {
      ok: true,
      online: false,
      stale: false,
      readOnly: false,
      protocol: PROTOCOL_VERSION,
      player: '',
      error,
      errors: [error],
      generatedAt: generatedAt || Date.now(),
      configHash: key,
      badges: {},
      footer: this.buildFooter(cards),
      views: [
        view('connection', 'Verbindung', 'Destiny 2 Tool nicht erreichbar', [
          row('Status', 'OFFLINE', 'bad'),
          row('Hinweis', 'PC-App öffnen', 'normal'),
          row('Prüfen', 'Tool läuft?', 'normal'),
          row('Prüfen', 'API + Token', 'normal'),
          row('Fehler', error, 'muted')
        ])
      ],
      loadouts: [],
      cards
    };
  }

  xurCountdown(active, resetAt) {
    const now = Date.now();
    let reset = Number(resetAt) > now ? Number(resetAt) : 0;
    if (!reset) {
      const date = new Date(now);
      date.setUTCHours(17, 0, 0, 0);
      const day = date.getUTCDay();
      let add = (2 - day + 7) % 7;
      if (add === 0 && date.getTime() <= now) add = 7;
      date.setUTCDate(date.getUTCDate() + add);
      reset = date.getTime();
    }
    const arrival = reset - 4 * 24 * 60 * 60 * 1000;
    const target = active ? reset : (arrival > now ? arrival : arrival + 7 * 24 * 60 * 60 * 1000);
    const diff = Math.max(0, target - now);
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    return `${active ? 'noch ' : 'in '}${days > 0 ? `${days}T ` : ''}${hours}h`;
  }

  buildFooter(cards) {
    return [
      { label: 'Poststelle', value: String(cards.postmaster), tone: cards.postmaster > 0 ? 'warn' : 'good' },
      { label: 'Tresor', value: formatCount(cards.vault), tone: cards.vault >= 1105 ? 'bad' : 'normal' },
      { label: 'Xûr', value: this.xurCountdown(cards.xurActive === true, cards.weeklyResetAt), tone: cards.xurActive ? 'accent' : 'muted' },
      { label: 'Reset', value: relativeTime(cards.weeklyResetAt), tone: 'normal' }
    ].slice(0, 4);
  }

  buildBadges(deck, cards, loadouts, status) {
    const result = {};
    const pages = (deck && deck.pages) || [];
    const explicit = (key) => {
      switch (key) {
        case 'postmaster': return String(cards.postmaster || 0);
        case 'vault': return formatCount(cards.vault);
        case 'godrolls': return String(cards.godrolls || 0);
        case 'checklist': return String(cards.checklistOpen || 0);
        case 'xur': return cards.xurActive ? 'AKTIV' : 'WEG';
        case 'tasks': return String(cards.tasks || 0);
        case 'loadouts': return String(cards.loadouts || 0);
        case 'light': return cards.maxLight ? `LL ${cards.maxLight}` : '';
        case 'reset': return relativeTime(cards.weeklyResetAt);
        case 'materials': return String(cards.materials || 0);
        case 'commands': return String(cards.commands || 0);
        case 'version': return cards.apiVersion ? `v${cards.apiVersion}` : '';
        case 'activities': return String(cards.activities || 0);
        case 'nightfall': return cards.nightfall || '—';
        case 'season': return cards.season || '—';
        case 'crafting': return String(cards.crafting || 0);
        case 'vendors': return String(cards.vendorOffers || 0);
        case 'items': return String(cards.items || 0);
        default: return '';
      }
    };
    for (const page of pages) {
      for (const button of page.buttons || []) {
        let value = '';
        if (button.badgeMode === 'text') {
          value = button.badgeText || '';
        } else if (button.badgeMode !== 'none') {
          if (button.badgeKey && button.badgeKey !== 'auto') {
            value = explicit(button.badgeKey);
          } else {
            switch (button.op) {
              case 'stat':
                if (button.target === 'summary') value = cards.postmaster > 0 ? String(cards.postmaster) : 'OK';
                else if (button.target === 'inventory') value = formatCount(cards.vault);
                else if (button.target === 'weekly') value = relativeTime(cards.weeklyResetAt);
                else if (button.target === 'xur') value = cards.xurActive ? 'AKTIV' : 'WEG';
                else if (button.target === 'priorities') value = cards.tasks > 0 ? String(cards.tasks) : 'OK';
                else if (button.target === 'loadouts') value = String(cards.loadouts);
                else if (button.target === 'status') value = cards.maxLight ? `LL ${cards.maxLight}` : '';
                else if (button.target === 'checklist') value = String(cards.checklistOpen || 0);
                else if (button.target === 'materials') value = String(cards.materials || 0);
                else if (button.target === 'postmaster') value = String(cards.postmaster || 0);
                else if (button.target === 'reset') value = relativeTime(cards.weeklyResetAt);
                else if (button.target === 'version') value = cards.apiVersion ? `v${cards.apiVersion}` : '';
                else if (button.target === 'commands') value = String(cards.commands || 0);
                else if (button.target === 'activities') value = String(cards.activities || 0);
                else if (button.target === 'nightfall') value = cards.nightfall ? 'NF' : '—';
                else if (button.target === 'season') value = cards.season || '—';
                else if (button.target === 'crafting') value = String(cards.crafting || 0);
                else if (button.target === 'vendors') value = String(cards.vendorOffers || 0);
                else if (button.target === 'items') value = String(cards.items || 0);
                break;
              case 'collect-postmaster':
                value = cards.postmaster > 0 ? String(cards.postmaster) : '0';
                break;
              case 'digest':
                value = cards.checklistOpen > 0 ? String(cards.checklistOpen) : 'OK';
                break;
              case 'checklist-toggle':
                value = String(cards.checklistOpen || 0);
                break;
              case 'loadout':
              case 'loadout-missing':
              case 'loadout-detail': {
                const found = (Array.isArray(loadouts.loadouts) ? loadouts.loadouts : []).find((item) => String(item.id) === String(button.target));
                if (found) value = CLASS_SHORT[Number(found.classType)] || '';
                break;
              }
              case 'view':
                value = 'D2';
                break;
              case 'page':
                value = '';
                break;
              default:
                value = '';
            }
          }
        }
        if (value) result[button.id] = safeString(value, 10);
      }
    }
    return result;
  }

  activeCharacterClass() {
    if (Number.isInteger(this.characterOverride)) {
      return this.characterOverride >= 0 && this.characterOverride <= 2 ? this.characterOverride : -1;
    }
    const value = Number(this.getConfig().ui && this.getConfig().ui.character);
    return Number.isInteger(value) && value >= 0 && value <= 2 ? value : -1;
  }

  setCharacter(classType) {
    const value = Number(classType);
    if (!Number.isInteger(value) || value < -1 || value > 2) {
      return { ok: false, error: 'Ungültige Klasse.' };
    }
    this.characterOverride = value;
    if (this.onCharacter) {
      try { this.onCharacter(value); } catch (error) { /* optional */ }
    }
    return { ok: true, character: value };
  }

  buildViews(context) {
    const { summary, status, inventory, weekly, xur, priorities, loadouts, actions, checklist, materials, postmaster, version, reset, commands, activities, nightfall, season, crafting, vendors, items, loadoutDetails, vendorDetails, itemDetails, searchResults, notes, reminders, queue, digest, cards, errors, online, player } = context;
    const views = [];

    views.push(view('summary', 'Zusammenfassung', 'Das Wichtigste auf einen Blick', [
      row('Spieler', player || '—'),
      row('Poststelle', String(cards.postmaster), cards.postmaster >= 18 ? 'bad' : cards.postmaster > 0 ? 'warn' : 'good'),
      row('Tresor', formatCount(cards.vault), cards.vault >= 1105 ? 'bad' : 'normal'),
      row('Godrolls', String(cards.godrolls), cards.godrolls > 0 ? 'accent' : 'muted'),
      row('Offene Checkliste', String(cards.checklistOpen), cards.checklistOpen > 0 ? 'warn' : 'good'),
      row('Xûr', cards.xurActive ? `AKTIV · ${cards.xurItems} Angebote` : 'NICHT VOR ORT', cards.xurActive ? 'accent' : 'muted'),
      row('Tagesreset', formatDate(cards.resetAt)),
      row('Weekly-Reset', `${formatDate(cards.weeklyResetAt)} · ${relativeTime(cards.weeklyResetAt)}`),
      row('Datenstand', formatClock(cards.fetchedAt))
    ]));

    const characterRows = [];
    if (Array.isArray(status.characters) && status.characters.length) {
      for (const character of status.characters.slice(0, 3)) {
        const classType = Number(character.classType);
        const active = this.activeCharacterClass() === classType;
        characterRows.push(row(CLASS_NAMES[classType] || `Klasse ${classType}`,
          `Licht ${Number(character.light) || 0}${active ? ' · AKTIV' : ''}`, active ? 'accent' : 'normal'));
      }
    } else {
      characterRows.push(row('Charaktere', 'Keine Daten', 'muted'));
    }
    if (status.offline) characterRows.push(row('Hinweis', 'Snapshot offline', 'warn'));
    if (player) characterRows.push(row('Spieler', player));
    views.push(view('status', 'Charaktere', 'Lichtstand deiner Hüter', characterRows));

    views.push(view('inventory', 'Inventar', 'Zähler aus dem letzten Snapshot', [
      row('Tresor', formatCount(cards.vault), cards.vault >= 1105 ? 'bad' : 'normal'),
      row('Rucksack', formatCount(inventory.backpack || 0)),
      row('Angelegt', formatCount(inventory.equipped || 0)),
      row('Poststelle', String(cards.postmaster), cards.postmaster > 0 ? 'warn' : 'good'),
      row('Godrolls', String(cards.godrolls), cards.godrolls > 0 ? 'accent' : 'muted'),
      row('Stand', formatClock(cards.fetchedAt), 'muted')
    ]));

    views.push(view('weekly', 'Weekly', 'Reset und Xûr', [
      row('Weekly-Reset', formatDate(cards.weeklyResetAt), 'accent'),
      row('Verbleibend', relativeTime(cards.weeklyResetAt)),
      row('Xûr', cards.xurActive ? 'AKTIV' : 'NICHT VOR ORT', cards.xurActive ? 'accent' : 'muted'),
      row('Angebote', String(cards.xurItems), cards.xurItems > 0 ? 'normal' : 'muted'),
      row('Spieler', player || '—')
    ]));

    const xurRows = [];
    xurRows.push(row('Status', xur.active === true || cards.xurActive ? 'AKTIV' : 'NICHT VOR ORT', xur.active === true ? 'accent' : 'muted'));
    if (Array.isArray(xur.items) && xur.items.length) {
      for (const item of xur.items.slice(0, 12)) {
        const owned = item.owned === true;
        xurRows.push(row(item.name || 'Angebot', owned ? 'BESITZT' : 'NEU', owned ? 'muted' : 'good'));
      }
    } else {
      xurRows.push(row('Angebote', 'Keine Xûr-Daten geladen', 'muted'));
    }
    views.push(view('xur', 'Xûr', 'Angebote und Besitzstand', xurRows));

    const priorityRows = [];
    if (Array.isArray(priorities.tasks) && priorities.tasks.length) {
      const severity = { high: 'HOCH', medium: 'MITTEL', low: 'NIEDRIG' };
      const tones = { high: 'bad', medium: 'warn', low: 'normal' };
      for (const task of priorities.tasks.slice(0, 12)) {
        priorityRows.push(row(task.title || task.kind || 'Aufgabe', severity[task.severity] || 'OFFEN', tones[task.severity] || 'normal'));
      }
    } else {
      priorityRows.push(row('Alles erledigt', 'Keine offenen Aufgaben', 'good'));
    }
    if (cards.checklistOpen > 0) priorityRows.push(row('Checkliste', `${cards.checklistOpen} offen`, 'warn'));
    views.push(view('priorities', 'Prioritäten', 'Was als Nächstes zählt', priorityRows));

    const activeCharacter = this.activeCharacterClass();
    const loadoutRows = [];
    const detailById = new Map((Array.isArray(loadoutDetails) ? loadoutDetails : []).map((entry) => [String(entry.id), entry]));
    if (Array.isArray(loadouts.loadouts) && loadouts.loadouts.length) {
      for (const loadout of loadouts.loadouts.slice(0, 12)) {
        const classType = Number(loadout.classType);
        if (activeCharacter >= 0 && classType !== activeCharacter) continue;
        const detail = detailById.get(String(loadout.id));
        const detailItems = detail && detail.data && detail.data.loadout && Array.isArray(detail.data.loadout.items)
          ? detail.data.loadout.items
          : [];
        const missing = missingCount(detailItems);
        const sub = `${CLASS_NAMES[classType] || '—'} · ${Number(loadout.items) || detailItems.length || 0} Teile${missing ? ` · ${missing} fehlen` : ''}`;
        loadoutRows.push(row(loadout.name || 'Loadout', sub, missing ? 'missing' : 'accent'));
      }
    } else {
      loadoutRows.push(row('Keine Loadouts', 'Im Destiny 2 Tool speichern', 'muted'));
    }
    views.push(view('loadouts', 'Loadouts', 'Gespeicherte Builds', loadoutRows));

    const loadoutNames = new Map();
    for (const loadout of (Array.isArray(loadouts.loadouts) ? loadouts.loadouts : [])) {
      loadoutNames.set(String(loadout.id), safeString(loadout.name || 'Loadout', 40));
    }
    for (const entry of (Array.isArray(loadoutDetails) ? loadoutDetails : [])) {
      const key = safeString(`loadout:${entry.id}`, 95);
      const fallbackName = loadoutNames.get(String(entry.id)) || 'Loadout';
      const loaded = entry.data && entry.data.loadout ? entry.data.loadout : null;
      if (!loaded) {
        views.push(view(key, fallbackName, 'Detailansicht nicht verfügbar', [
          row('Status', 'NICHT GEFUNDEN', 'bad'),
          row('Details', entry.error || 'Tool liefert keine Daten', 'muted')
        ]));
        continue;
      }
      const detailRows = [];
      detailRows.push(row('Klasse', CLASS_NAMES[Number(loaded.classType)] || '—', 'accent'));
      if (loaded.folder) detailRows.push(row('Ordner', loaded.folder));
      if (Array.isArray(loaded.tags) && loaded.tags.length) {
        detailRows.push(row('Tags', loaded.tags.slice(0, 4).join(', ')));
      }
      const items = Array.isArray(loaded.items) ? loaded.items : [];
      const missing = missingCount(items);
      if (missing) detailRows.push(row('Fehlende Teile', `${missing} von ${items.length}`, 'missing'));
      let lastGroup = '';
      for (const item of items.slice(0, 8)) {
        const bucket = Number(item.bucket);
        const group = BUCKET_GROUPS[bucket] || 'AUSRÜSTUNG';
        if (group !== lastGroup) {
          detailRows.push(row(group, '—', 'accent'));
          lastGroup = group;
        }
        const itemMissing = item && (item.owned === false || item.missing === true || item.available === false);
        const value = `${BUCKET_NAMES[bucket] || 'ITEM'}${itemMissing ? ' · FEHLT' : ''}`;
        detailRows.push(row(item.name || 'Gegenstand', value, rarityTone(item)));
      }
      const mods = Array.isArray(loaded.mods) ? loaded.mods : [];
      const perks = Array.isArray(loaded.artifactPerks) ? loaded.artifactPerks : [];
      if (!items.length) {
        for (const mod of mods.slice(0, 6)) detailRows.push(row(mod.name || 'Mod', 'MOD', 'normal'));
        for (const perk of perks.slice(0, 6)) detailRows.push(row(perk.name || 'Perk', 'PERK', 'accent'));
      } else {
        if (mods.length) detailRows.push(row('Mods', `${mods.length}`, 'accent'));
        for (const mod of mods.slice(0, 4)) detailRows.push(row(mod.name || 'Mod', 'MOD', 'normal'));
        if (perks.length) detailRows.push(row('Artifact-Perks', `${perks.length}`, 'accent'));
        for (const perk of perks.slice(0, 4)) detailRows.push(row(perk.name || 'Perk', 'PERK', 'normal'));
      }
      if (detailRows.length > 20) detailRows.length = 20;
      const iconList = items.slice(0, 4).map((item) => {
        const hash = Math.round(Number(item && (item.hash || item.itemHash)) || 0);
        if (hash > 0) return `item:${hash}`;
        const icon = String((item && item.icon) || '');
        return icon && !/^(https?:|\/)/.test(icon) ? icon : '';
      }).filter(Boolean);
      const detailView = view(
        key,
        loaded.name || fallbackName,
        `${CLASS_NAMES[Number(loaded.classType)] || 'Loadout'} · ${items.length} Teile${missing ? ` · ${missing} fehlen` : ''}`,
        detailRows
      );
      detailView.icons = iconList;
      detailView.iconNames = items.slice(0, 4).map((item) => safeString((item && item.name) || '', 40));
      detailView.iconMissing = items.slice(0, 4).reduce((mask, item, index) => {
        const missing = item && (item.owned === false || item.missing === true || item.available === false);
        return missing ? (mask | (1 << index)) : mask;
      }, 0);
      views.push(detailView);
    }

    for (const entry of (Array.isArray(itemDetails) ? itemDetails : [])) {
      const key = safeString(`item:${entry.id}`, 95);
      const loaded = entry.data && entry.data.item ? entry.data.item : null;
      if (!loaded) {
        views.push(view(key, 'Item', 'Detailansicht nicht verfügbar', [
          row('Status', 'NICHT GEFUNDEN', 'bad'),
          row('Details', entry.error || 'Tool liefert keine Daten', 'muted')
        ]));
        continue;
      }
      const detailRows = [];
      const typeName = loaded.typeName || BUCKET_NAMES[Number(loaded.bucket)] || 'Item';
      const rarityName = loaded.tierTypeName || '';
      if (rarityName) detailRows.push(row('Seltenheit', String(rarityName).toUpperCase(), rarityTone(loaded)));
      if (Number(loaded.power) > 0) detailRows.push(row('Power', String(Number(loaded.power)), 'accent'));
      const location = LOCATION_NAMES[String(entry.data.location || '')];
      if (location) detailRows.push(row('Ort', location));
      const wish = loaded.godRoll === true ? 'GODROLL'
        : loaded.nearGodRoll === true ? 'FAST'
        : loaded.wishlisted === true ? 'WUNSCH' : '—';
      detailRows.push(row('Wunschliste', wish, loaded.godRoll ? 'good' : loaded.nearGodRoll ? 'warn' : 'muted'));
      if (loaded.godNotes) detailRows.push(row('Treffer', loaded.godNotes, 'accent'));
      if (loaded.godSource) detailRows.push(row('Quelle', loaded.godSource, 'muted'));
      const perkList = Array.isArray(loaded.perks) ? loaded.perks : [];
      if (perkList.length) {
        const godHashes = new Set((Array.isArray(loaded.godPerks) ? loaded.godPerks : []).map((value) => Number(value)));
        const godNames = new Set((Array.isArray(loaded.godOptions) ? loaded.godOptions : []).map((value) => String(value)));
        detailRows.push(row('Perks', String(perkList.length), 'accent'));
        for (const perk of perkList.slice(0, 4)) {
          const perkName = perk.n || perk.name || 'Perk';
          const isGod = perk.god === true || godHashes.has(Number(perk.hash)) || godNames.has(String(perkName));
          detailRows.push(row(perkName, isGod ? 'WUNSCH' : 'PERK', isGod ? 'good' : 'normal'));
        }
      }
      const statList = Array.isArray(loaded.stats) ? loaded.stats : [];
      if (statList.length) {
        detailRows.push(row('Werte', String(statList.length), 'accent'));
        for (const stat of statList.slice(0, 6)) {
          detailRows.push(row(stat.label || 'Wert', String(stat.value != null ? stat.value : '—'), 'normal'));
        }
      }
      if (!perkList.length && !statList.length) {
        detailRows.push(row('Details', 'Keine Perks oder Werte im Snapshot', 'muted'));
      }
      if (detailRows.length > 20) detailRows.length = 20;
      views.push(view(key, loaded.name || 'Item',
        `${typeName}${rarityName ? ` · ${rarityName}` : ''}`, detailRows));
    }

    const actionList = Array.isArray(actions.actions) ? actions.actions : (Array.isArray(actions) ? actions : []);
    const actionRows = [];
    if (actionList.length) {
      for (const entry of actionList.slice(-12).reverse()) {
        if (typeof entry === 'string') {
          actionRows.push(row(entry, '—', 'muted'));
          continue;
        }
        const label = entry.title || entry.action || entry.kind || 'Aktion';
        const at = Number(entry.at) || 0;
        const value = entry.severity ? String(entry.severity).toUpperCase() : formatClock(at);
        const tone = entry.severity === 'high' ? 'bad' : entry.severity === 'medium' ? 'warn' : 'normal';
        actionRows.push(row(label, value, tone));
      }
    } else {
      actionRows.push(row('Noch keine Aktionen', 'Im Tool protokolliert', 'muted'));
    }
    views.push(view('actions', 'Aktionen', 'Zuletzt im Destiny 2 Tool ausgeführt', actionRows));

    const checklistRows = [];
    checklistRows.push(row('Woche', checklist.week || '—', 'accent'));
    checklistRows.push(row('Offen', `${Number(checklist.open) || 0} / ${Number(checklist.total) || 0}`,
      Number(checklist.open) > 0 ? 'warn' : 'good'));
    if (Array.isArray(checklist.items) && checklist.items.length) {
      for (const item of checklist.items.slice(0, 12)) {
        const id = String(item.id || '').trim();
        checklistRows.push(row(item.text || 'Punkt', item.done ? 'ERLEDIGT' : 'OFFEN',
          item.done ? 'good' : 'normal', id ? 'checklist-toggle' : '', id));
      }
    } else {
      checklistRows.push(row('Checkliste', 'Keine Einträge', 'muted'));
    }
    views.push(view('checklist', 'Checkliste', 'Wochenfortschritt im Tool', checklistRows));

    const materialItems = Array.isArray(materials.items) ? materials.items : [];
    const materialRows = [];
    materialRows.push(row('Einträge', String(materialItems.length), 'accent'));
    for (const item of materialItems.slice(0, 12)) {
      materialRows.push(row(item.name || 'Material', formatCount(item.quantity), 'normal'));
    }
    if (!materialItems.length) materialRows.push(row('Materialien', 'Keine Daten geladen', 'muted'));
    views.push(view('materials', 'Materialien', 'Währungen und Ressourcen', materialRows));

    const postmasterRows = [];
    postmasterRows.push(row('Gesamt', String(Number(postmaster.total) || cards.postmaster || 0),
      (Number(postmaster.total) || cards.postmaster) > 0 ? 'warn' : 'good'));
    if (Array.isArray(postmaster.characters) && postmaster.characters.length) {
      for (let i = 0; i < postmaster.characters.length && i < 3; i += 1) {
        const group = postmaster.characters[i];
        postmasterRows.push(row(`Charakter ${i + 1}`, `${Number(group.count) || 0} Teile`, 'normal'));
        if (Array.isArray(group.items)) {
          for (const item of group.items.slice(0, 2)) {
            postmasterRows.push(row(item.name || 'Gegenstand', 'IM POSTFACH', 'muted'));
          }
        }
      }
    } else {
      postmasterRows.push(row('Postfach', 'Keine Daten geladen', 'muted'));
    }
    views.push(view('postmaster', 'Postfach', 'Inhalt je Charakter', postmasterRows));

    const noteRows = [];
    if (notes && notes.ok === false) {
      noteRows.push(row('Status', 'NICHT VERFÜGBAR', 'muted'));
      noteRows.push(row('Hinweis', notes.error || 'Notizen nicht lesbar.', 'muted'));
    } else {
      const active = safeString((notes && (notes.active || notes.notes)) || '', 120);
      const noteList = notes && Array.isArray(notes.notesList) ? notes.notesList : [];
      noteRows.push(row('Aktive Notiz', active || 'Keine aktive Notiz', active ? 'accent' : 'muted'));
      noteRows.push(row('Notizblätter', String(noteList.length), noteList.length ? 'normal' : 'muted'));
      for (const entry of noteList.slice(0, 10)) {
        noteRows.push(row(entry.name || entry.id || 'Notiz', safeString(entry.text || '', 80) || '—', 'normal'));
      }
    }
    views.push(view('notes', 'Notizen', 'Notizen und Notizblätter im Tool', noteRows));

    const reminderRows = [];
    const reminderList = reminders && Array.isArray(reminders.reminders) ? reminders.reminders : [];
    reminderRows.push(row('Erinnerungen', String(reminderList.length), reminderList.length ? 'accent' : 'muted'));
    for (const entry of reminderList.slice(0, 12)) {
      const repeat = entry.repeat === 'daily' ? 'täglich' : entry.repeat === 'weekly' ? 'wöchentlich'
        : entry.repeat === 'onstart' ? 'beim Start' : 'einmalig';
      const id = String(entry.id || '').trim();
      reminderRows.push(row(entry.text || 'Erinnerung', `${entry.time || '—'} · ${repeat}`, 'normal',
        id ? 'reminder-delete' : '', id));
    }
    if (!reminderList.length) reminderRows.push(row('Hinweis', 'Keine Erinnerungen angelegt', 'muted'));
    views.push(view('reminders', 'Erinnerungen', 'Persönliche Erinnerungen im Tool', reminderRows));

    const bungieQueue = (queue && queue.bungie) || {};
    const apiQueue = (queue && queue.api) || {};
    views.push(view('queue', 'Queue & API', 'Bungie-Queue und Tool-Kennzahlen', [
      row('Wartend', String(Number(bungieQueue.waiting) || 0), Number(bungieQueue.waiting) > 0 ? 'warn' : 'good'),
      row('Bungie-Anfragen', formatCount(bungieQueue.requests || 0)),
      row('Rate-Limits', formatCount(bungieQueue.rateLimits || 0), Number(bungieQueue.rateLimits) > 0 ? 'warn' : 'normal'),
      row('Letzter Status', bungieQueue.lastStatus != null ? String(bungieQueue.lastStatus) : '—'),
      row('Letzter 429', bungieQueue.last429At ? formatClock(bungieQueue.last429At) : '—', bungieQueue.last429At ? 'warn' : 'muted'),
      row('API-Anfragen', formatCount(apiQueue.requests || 0)),
      row('API-Fehler', formatCount(apiQueue.errors || 0), Number(apiQueue.errors) > 0 ? 'warn' : 'good'),
      row('API-Aktionen', formatCount(apiQueue.actions || 0))
    ]));

    const preview = (digest && digest.preview) || digest || {};
    views.push(view('digest', 'Digest-Vorschau', 'Was der Weekly-Digest enthält', [
      row('Poststelle', String(Number(preview.postmaster) || cards.postmaster || 0), 'warn'),
      row('Checkliste offen', String(Number(preview.checklistOpen) || 0), 'normal'),
      row('Pflicht offen', String(Number(preview.checklistMust) || 0), Number(preview.checklistMust) > 0 ? 'warn' : 'good'),
      row('Xûr', preview.xurActive ? `AKTIV · ${Number(preview.xurItems) || 0} Angebote` : 'NICHT VOR ORT',
        preview.xurActive ? 'accent' : 'muted'),
      row('Tagesreset', formatDate(preview.dailyResetAt || cards.resetAt)),
      row('Weekly-Reset', formatDate(preview.weeklyResetAt || cards.weeklyResetAt), 'accent')
    ]));

    for (const entry of (Array.isArray(searchResults) ? searchResults : [])) {
      const key = safeString(`search:${entry.query}`, 90);
      const searchRows = [];
      if (entry.error) {
        searchRows.push(row('Status', 'SUCHE FEHLGESCHLAGEN', 'bad'));
        searchRows.push(row('Fehler', entry.error, 'muted'));
      } else {
        const data = entry.data || {};
        const foundItems = Array.isArray(data.items) ? data.items : [];
        const foundLoadouts = Array.isArray(data.loadouts) ? data.loadouts : [];
        const foundChecklist = Array.isArray(data.checklist) ? data.checklist : [];
        searchRows.push(row('Suchbegriff', entry.query, 'accent'));
        searchRows.push(row('Items', String(foundItems.length), foundItems.length ? 'normal' : 'muted'));
        for (const item of foundItems.slice(0, 8)) {
          const target = String(item.hash || item.id || item.instanceId || '').trim();
          searchRows.push(row(item.name || 'Item', item.typeName || 'ITEM', 'normal',
            target ? 'item' : '', target));
        }
        searchRows.push(row('Loadouts', String(foundLoadouts.length), foundLoadouts.length ? 'normal' : 'muted'));
        for (const loadout of foundLoadouts.slice(0, 6)) {
          const target = String(loadout.id || '').trim();
          searchRows.push(row(loadout.name || 'Loadout', `${Number(loadout.items) || 0} Items`, 'normal',
            target ? 'loadout-detail' : '', target));
        }
        searchRows.push(row('Checkliste', String(foundChecklist.length), foundChecklist.length ? 'normal' : 'muted'));
        for (const item of foundChecklist.slice(0, 6)) {
          const target = String(item.id || '').trim();
          searchRows.push(row(item.text || 'Punkt', item.done ? 'ERLEDIGT' : 'OFFEN', item.done ? 'muted' : 'warn',
            target ? 'checklist-toggle' : '', target));
        }
      }
      views.push(view(key, `Suche: ${safeString(entry.query, 48)}`, 'Tool-Suche über Items, Loadouts und Checkliste', searchRows));
    }

    views.push(view('reset', 'Reset-Zeiten', 'Daily, Weekly und Xûr', [
      row('Jetzt', formatClock(Date.now()), 'muted'),
      row('Tagesreset', `${formatDate(cards.resetAt)} · ${relativeTime(cards.resetAt)}`, 'normal'),
      row('Weekly-Reset', `${formatDate(cards.weeklyResetAt)} · ${relativeTime(cards.weeklyResetAt)}`, 'accent'),
      row('Xûr', cards.xurActive ? 'AKTIV' : 'NICHT VOR ORT', cards.xurActive ? 'accent' : 'muted')
    ]));

    const characterLabels = new Map();
    for (const character of (Array.isArray(status.characters) ? status.characters : [])) {
      const key = String(character.id || character.characterId || '');
      if (key) characterLabels.set(key, CLASS_NAMES[Number(character.classType)] || 'Charakter');
    }
    const activityRows = [];
    if (activities && activities.ok === false) {
      activityRows.push(row('Status', 'NICHT VERFÜGBAR', 'muted'));
      activityRows.push(row('Hinweis', activities.error || 'Tool liefert keine Aktivitäten.', 'muted'));
    } else {
      const entries = activities && activities.activities && typeof activities.activities === 'object'
        ? Object.entries(activities.activities)
        : [];
      for (const [characterId, entry] of entries.slice(0, 6)) {
        if (!entry) continue;
        const mode = entry.modeName ? ` · ${entry.modeName}` : '';
        activityRows.push(row(characterLabels.get(String(characterId)) || 'Charakter', `${entry.name || 'Aktivität'}${mode}`, 'accent'));
      }
      if (!entries.length) activityRows.push(row('Aktivitäten', 'Keine laufende Aktivität', 'muted'));
    }
    views.push(view('activities', 'Aktivitäten', 'Was die Hüter gerade spielen', activityRows));

    const nightfallRows = [];
    if (nightfall && nightfall.ok === false) {
      nightfallRows.push(row('Status', 'NICHT VERFÜGBAR', 'muted'));
      nightfallRows.push(row('Hinweis', nightfall.error || 'Nightfall-Daten fehlen.', 'muted'));
    } else {
      nightfallRows.push(row('Nightfall', nightfall.activity || '—', nightfall.activity ? 'accent' : 'muted'));
      const strikes = Array.isArray(nightfall.items) ? nightfall.items : [];
      for (const strike of strikes.slice(0, 3)) {
        nightfallRows.push(row(strike.name || 'Strike', strike.milestone || 'Nightfall', 'normal'));
        for (const modifier of (Array.isArray(strike.modifiers) ? strike.modifiers : []).slice(0, 4)) {
          nightfallRows.push(row(modifier.name || 'Modifikator', 'MODIFIKATOR', 'muted'));
        }
      }
      if (!strikes.length) nightfallRows.push(row('Modifikatoren', 'Keine Daten geladen', 'muted'));
    }
    views.push(view('nightfall', 'Nightfall', 'Strikes und Modifikatoren', nightfallRows));

    const seasonRows = [];
    if (season && season.ok === false) {
      seasonRows.push(row('Status', 'NICHT VERFÜGBAR', 'muted'));
      seasonRows.push(row('Hinweis', season.error || 'Saison-Daten fehlen.', 'muted'));
    } else {
      seasonRows.push(row('Saison', season.seasonName || 'Aktuelle Saison', 'accent'));
      seasonRows.push(row('Fortschritt', `${Number(season.completed) || cards.seasonCompleted} / ${Array.isArray(season.items) ? season.items.length : cards.seasonTotal}`,
        cards.seasonCompleted >= cards.seasonTotal && cards.seasonTotal > 0 ? 'good' : 'normal'));
      for (const item of (Array.isArray(season.items) ? season.items : []).slice(0, 10)) {
        const progress = `${Number(item.progress) || 0}/${Number(item.completion) || 0}`;
        seasonRows.push(row(item.name || 'Saison-Ziel', item.complete ? 'ERLEDIGT' : progress, item.complete ? 'good' : 'normal'));
      }
      if (!Array.isArray(season.items) || !season.items.length) seasonRows.push(row('Ziele', 'Keine Daten geladen', 'muted'));
    }
    views.push(view('season', 'Saison', 'Ziele und Fortschritt', seasonRows));

    const craftingRows = [];
    if (crafting && crafting.ok === false) {
      craftingRows.push(row('Status', 'NICHT VERFÜGBAR', 'muted'));
      craftingRows.push(row('Hinweis', crafting.error || 'Crafting-Daten fehlen.', 'muted'));
    } else {
      const craftables = Array.isArray(crafting.craftables) ? crafting.craftables : [];
      craftingRows.push(row('Baupläne', String(craftables.length), craftables.length ? 'accent' : 'muted'));
      for (const entry of craftables.slice(0, 12)) {
        craftingRows.push(row(entry.name || 'Waffe', entry.typeName || entry.source || 'BAUPLAN', 'normal'));
      }
      const recipes = Array.isArray(crafting.recipes) ? crafting.recipes : [];
      for (const recipe of recipes.slice(0, 4)) {
        const materials = (Array.isArray(recipe.materials) ? recipe.materials : [])
          .map((material) => `${material.name || 'Material'} ${Number(material.count) || 0}`)
          .join(', ');
        craftingRows.push(row(recipe.name || 'Rezept', materials || 'Materialien —', 'muted'));
      }
      if (!craftables.length && !recipes.length) craftingRows.push(row('Baupläne', 'Keine Daten geladen', 'muted'));
    }
    views.push(view('crafting', 'Crafting', 'Baupläne und Materialkosten', craftingRows));

    const vendorRows = [];
    if (vendors && vendors.ok === false) {
      vendorRows.push(row('Status', 'NICHT VERFÜGBAR', 'muted'));
      vendorRows.push(row('Hinweis', vendors.error || 'Händler-Daten fehlen.', 'muted'));
    } else {
      const groups = vendors && Array.isArray(vendors.groups) ? vendors.groups : [];
      vendorRows.push(row('Angebote', String(Number(vendors.total) || 0), 'accent'));
      for (const group of groups.slice(0, 3)) {
        for (const vendor of (Array.isArray(group.vendors) ? group.vendors : []).slice(0, 3)) {
          vendorRows.push(row(vendor.name || 'Händler', `${Number(vendor.total) || 0} Angebote`, 'normal'));
          for (const item of (Array.isArray(vendor.items) ? vendor.items : []).slice(0, 2)) {
            const flags = [item.owned ? 'BESITZT' : '', item.wishlisted ? 'WUNSCH' : ''].filter(Boolean).join(' · ') || item.typeName || 'ANGEBOT';
            vendorRows.push(row(item.name || 'Angebot', flags, item.wishlisted ? 'accent' : item.owned ? 'muted' : 'normal'));
          }
        }
      }
      if (!groups.length) vendorRows.push(row('Händler', 'Keine Wunschrollen gefunden', 'muted'));
    }
    views.push(view('vendors', 'Händler', 'Wunschrollen und Angebote', vendorRows));

    const itemRows = [];
    if (items && items.ok === false) {
      itemRows.push(row('Status', 'NICHT VERFÜGBAR', 'muted'));
      itemRows.push(row('Hinweis', items.error || 'Inventar-Snapshot fehlt.', 'muted'));
    } else {
      const list = items && Array.isArray(items.items) ? items.items : [];
      itemRows.push(row('Godrolls', String(Number(items.total) || list.length), 'accent'));
      for (const item of list.slice(0, 12)) {
        const flags = [item.godRoll ? 'GODROLL' : '', item.nearGodRoll ? 'FAST' : '', item.location || ''].filter(Boolean).join(' · ');
        itemRows.push(row(item.name || 'Item', flags || item.typeName || '—', item.godRoll ? 'accent' : item.nearGodRoll ? 'good' : 'normal'));
      }
      if (!list.length) itemRows.push(row('Items', 'Keine Godrolls gefunden', 'muted'));
    }
    views.push(view('items', 'Godrolls', 'Items aus dem Inventar-Snapshot', itemRows));

    for (const entry of (Array.isArray(vendorDetails) ? vendorDetails : [])) {
      const key = safeString(`vendor:${entry.id}`, 48);
      const loaded = entry.data || {};
      const vendorName = safeString(loaded.vendorName || `Händler ${entry.id}`, 40);
      const detailRows = [];
      if (entry.error) {
        detailRows.push(row('Status', 'NICHT GEFUNDEN', 'bad'));
        detailRows.push(row('Fehler', entry.error, 'muted'));
      } else {
        const offers = Array.isArray(loaded.items) ? loaded.items : [];
        detailRows.push(row('Angebote', String(offers.length), 'accent'));
        for (const item of offers.slice(0, 14)) {
          const flags = [item.owned ? 'BESITZT' : '', item.wishlisted ? 'WUNSCH' : '', item.godRoll ? 'GODROLL' : ''].filter(Boolean).join(' · ');
          detailRows.push(row(item.name || 'Angebot', flags || item.typeName || 'ANGEBOT', item.wishlisted ? 'accent' : item.owned ? 'muted' : 'normal'));
        }
        if (!offers.length) detailRows.push(row('Angebote', 'Keine Daten geladen', 'muted'));
      }
      views.push(view(key, vendorName, `Händler ${entry.id}`, detailRows));
    }

    const versionRows = [
      row('Tool', version.app || 'Destiny 2 Tool', 'accent'),
      row('Version', version.version || cards.appVersion || '—'),
      row('API-Version', version.apiVersion ? String(version.apiVersion) : '—'),
      row('Port', version.port ? String(version.port) : '—'),
      row('Modus', version.readOnly ? 'NUR LESEN' : 'VOLLZUGRIFF', version.readOnly ? 'warn' : 'good'),
      row('Plattform', version.platform || '—', 'muted'),
      row('Aktionen', String(cards.commands || 0))
    ];
    views.push(view('version', 'API-Status', 'Version und Zugriffsmodus', versionRows));

    const commandList = Array.isArray(commands.actions) ? commands.actions : [];
    const commandRows = [];
    commandRows.push(row('Befehle', String(commandList.length), 'accent'));
    for (const command of commandList.slice(0, 13)) {
      const commandPath = command.path || '—';
      const method = command.method || 'GET';
      commandRows.push(row(commandPath, method, method === 'POST' ? 'warn' : 'normal'));
    }
    if (!commandList.length) commandRows.push(row('Keine Befehle', 'Tool-API nicht erreichbar', 'muted'));
    views.push(view('commands', 'API-Befehle', 'Vom Destiny 2 Tool gemeldet', commandRows));

    if (!online) {
      views.unshift(view('connection', 'Verbindung', 'Destiny 2 Tool nicht erreichbar', [
        row('Status', 'OFFLINE', 'bad'),
        row('PC-App', 'Vita Deck geöffnet?', 'normal'),
        row('Tool', 'Destiny 2 Tool gestartet?', 'normal'),
        row('API', 'Streamdeck-API aktiv?', 'normal'),
        row('Details', errors && errors[0] ? errors[0] : 'Unbekannter Fehler', 'muted')
      ]));
    }

    return views;
  }

  emitActionState() {
    if (!this.onActionState) return;
    const state = this.actionState || {};
    try {
      this.onActionState({
        running: state.running === true,
        current: Number(state.current) || 0,
        total: Number(state.total) || 0,
        id: state.id || '',
        label: state.label || ''
      });
    } catch (error) {
      // Taskbar-Fortschritt ist optional.
    }
  }

  startAction(button, sourceIp) {
    if (this.actionRunning) return { ok: false, error: 'Es läuft bereits eine Aktion.' };
    const state = {
      id: button.id,
      label: safeString(button.label, 40),
      op: button.op,
      current: 0,
      total: 1,
      startedAt: Date.now(),
      finishedAt: 0,
      running: true,
      ok: null,
      error: '',
      message: 'Aktion wird vorbereitet …'
    };
    this.actionState = state;
    this.actionRunning = true;
    this.cancelRequested = false;
    this.signalWaiters();
    this.emitActionState();
    this.runButton(button, sourceIp, state)
      .catch(() => {})
      .finally(() => {
        this.actionRunning = false;
        this.cancelRequested = false;
        if (this.actionState) this.actionState.running = false;
        this.signalWaiters();
        this.emitActionState();
      });
    return { ok: true, accepted: true, action: state };
  }

  cancelAction() {
    if (!this.actionRunning) return false;
    this.cancelRequested = true;
    return true;
  }

  async retryLastAction(sourceIp) {
    if (!this.lastActionButton) return { ok: false, error: 'Keine letzte Aktion zum Wiederholen.' };
    return this.runButton({ ...this.lastActionButton }, sourceIp || 'PC (Wiederholen)');
  }

  resolveWorkflowVariables(value) {
    const data = (this.d2 && this.d2.data) || {};
    const cards = data.cards || {};
    const summary = data.summary || {};
    const vars = {
      player: safeString(summary.player || '', 48),
      postmaster: String(Number(cards.postmaster) || 0),
      vault: String(Number(cards.vault) || 0),
      godrolls: String(Number(cards.godrolls) || 0),
      checklistOpen: String(Number(cards.checklistOpen) || 0),
      xurActive: cards.xurActive === true ? '1' : '0',
      date: formatDate(Date.now()),
      time: formatClock(Date.now())
    };
    if (Array.isArray(value)) return value.map((entry) => this.resolveWorkflowVariables(entry));
    if (value && typeof value === 'object') {
      const result = {};
      for (const [key, entry] of Object.entries(value)) result[key] = this.resolveWorkflowVariables(entry);
      return result;
    }
    if (typeof value !== 'string') return value;
    return value.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key) => (
      Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
    ));
  }

  explainActionError(error, op) {
    const text = String(error || '').toLowerCase();
    const rules = [
      [/token/, 'Tool-Token prüfen: Im Destiny 2 Tool die Stream-Deck-API neu aktivieren und die Verbindung testen.'],
      [/lesemodus|read.?only|schreib/, 'Das Tool ist im Lesemodus. In den Tool-Einstellungen den Schreibzugriff erlauben.'],
      [/429|limit/, 'Die Tool-API ist kurz limitiert. In einigen Sekunden erneut versuchen.'],
      [/abgelaufen|expired|koppl/, 'Kopplung erneuern: Verbindung testen oder auf der Vita neu koppeln.'],
      [/abgebrochen/, 'Die Aktion wurde abgebrochen; ein erneuter Versuch ist möglich.'],
      [/timeout|zeitüberschreitung|zeitueberschreitung/, 'Das Tool antwortet zu langsam. Prüfen, ob es beschäftigt ist, und erneut versuchen.'],
      [/econnrefused|fetch failed|nicht erreichbar|erreichbar/, 'Destiny 2 Tool starten und die API-Adresse unter Verbindung prüfen.'],
      [/keine aktion|unbekannt/, 'Die Aktion ist in dieser Tool-Version unbekannt; Tool aktualisieren.'],
      [/checklist|erinnerung|notiz/, 'Prüfe Ziel-ID und ob das Tool die Funktion unterstützt.']
    ];
    for (const [pattern, hint] of rules) {
      if (pattern.test(text)) {
        return { hint, retryable: !/abgebrochen|unbekannt/.test(text) };
      }
    }
    return { hint: 'Log und Doctor prüfen; danach erneut versuchen.', retryable: true };
  }

  async runButton(button, sourceIp, state) {
    const started = Date.now();
    const ref = `a_${started.toString(36)}_${(this.actionSeq = (this.actionSeq || 0) + 1)}`;
    const action = state || {
      id: button.id,
      ref,
      label: safeString(button.label, 40),
      op: button.op,
      current: 0,
      total: 1,
      startedAt: started,
      finishedAt: 0,
      running: true,
      ok: null,
      error: '',
      message: ''
    };
    action.startedAt = started;
    action.running = true;
    action.ok = null;
    action.error = '';
    if (!state) {
      this.actionState = action;
      this.actionRunning = true;
      this.cancelRequested = false;
    }
    const macroSteps = button.op === 'macro'
      ? String(button.target || '').split(/[;\n]+/).map((entry) => entry.trim()).filter(Boolean).slice(0, 8)
      : [];
    action.total = Math.max(1, button.op === 'macro' ? macroSteps.length : 1);
    action.ref = action.ref || ref;
    this.emitActionState();
    const progress = (current, message) => {
      action.current = Math.min(action.total, Math.max(action.current, current));
      if (message) action.message = message;
      this.signalWaiters();
      this.emitActionState();
    };
    const result = {
      ok: false,
      ref,
      message: '',
      buttonId: button.id,
      label: button.label,
      op: button.op
    };
    try {
      const target = String(button.target || '');
      const ensureOk = (data, fallback) => {
        if (data && data.ok === false) throw new Error(data.error || fallback);
        return data;
      };
      const call = async (path, timeout = 6000, method = 'GET') => {
        if (this.cancelRequested) throw new Error('Aktion abgebrochen.');
        const data = await this.d2Fetch(path, { method, timeout });
        const checked = ensureOk(data, 'Aktion abgelehnt.');
        progress(action.current + 1, 'Aktion läuft …');
        return checked;
      };
      switch (button.op) {
        case 'live':
          result.ok = true;
          result.message = 'Live-Kachel aktualisiert.';
          break;
        case 'stat':
        case 'loadout-detail':
        case 'page':
        case 'none':
          result.ok = true;
          result.message = button.op === 'stat'
            ? 'Anzeige aktualisiert.'
            : button.op === 'loadout-detail'
              ? 'Detailansicht steht auf der Vita bereit.'
              : 'Keine Serveraktion nötig.';
          break;
        case 'view': {
          const viewTarget = ['overview', 'builds', 'week', 'collection', 'vendor'].includes(target) ? target : 'overview';
          await call(`/action/view?view=${encodeURIComponent(viewTarget)}`);
          result.ok = true;
          result.message = `Ansicht „${viewTarget}“ geöffnet.`;
          break;
        }
        case 'loadout':
        case 'loadout-missing': {
          if (!target) throw new Error('Kein Loadout ausgewählt.');
          const param = button.paramType === 'name' ? 'name' : 'id';
          const path = button.op === 'loadout-missing' ? '/action/loadout/missing' : '/action/loadout';
          const dry = button.dryRun ? '&dryRun=1' : '';
          await call(`${path}?${param}=${encodeURIComponent(target)}${dry}`, 8000);
          result.ok = true;
          result.message = button.dryRun
            ? 'Trockenlauf geprüft, Loadout nicht verändert.'
            : button.op === 'loadout-missing'
              ? `Fehlende Teile für „${button.label || target}“ werden angelegt.`
              : `Loadout „${button.label || target}“ wird angewendet.`;
          break;
        }
        case 'loadout-next':
        case 'loadout-prev': {
          const path = button.op === 'loadout-prev' ? '/action/loadout/prev' : '/action/loadout/next';
          const data = await this.d2Fetch(path, { timeout: 8000 });
          ensureOk(data, 'Loadout-Wechsel abgelehnt.');
          result.ok = true;
          result.message = data && data.name
            ? `Loadout „${safeString(data.name, 40)}“ wird angewendet.`
            : (button.op === 'loadout-prev' ? 'Vorheriges Loadout wird angewendet.' : 'Nächstes Loadout wird angewendet.');
          break;
        }
        case 'view-next':
        case 'view-prev': {
          const path = button.op === 'view-prev' ? '/action/view/prev' : '/action/view/next';
          const data = await this.d2Fetch(path, { timeout: 6000 });
          ensureOk(data, 'Ansichtswechsel abgelehnt.');
          result.ok = true;
          result.message = data && data.view
            ? `Ansicht „${safeString(data.view, 20)}“ geöffnet.`
            : 'Tool-Ansicht gewechselt.';
          break;
        }
        case 'focus':
          await call('/action/focus', 6000);
          result.ok = true;
          result.message = 'Tool und Overlay fokussiert.';
          break;
        case 'toast': {
          if (!target) throw new Error('Kein Text für die Meldung angegeben.');
          await call(`/action/toast?message=${encodeURIComponent(target.slice(0, 200))}`, 6000);
          result.ok = true;
          result.message = 'Meldung im Tool angezeigt.';
          break;
        }
        case 'vendor': {
          const [hashPart, itemPart] = target.split('|');
          const vendorHash = Math.round(Number(hashPart) || 0);
          if (!vendorHash) throw new Error('Kein Händler-Hash angegeben.');
          const query = new URLSearchParams({ hash: String(vendorHash) });
          const itemHash = Math.round(Number(itemPart) || 0);
          if (itemHash) query.set('item', String(itemHash));
          await call(`/action/vendor?${query.toString()}`, 8000);
          result.ok = true;
          result.message = 'Händler im Tool geöffnet.';
          break;
        }
        case 'collection': {
          const tab = ['overview', 'crafting', 'cleanup', 'sources'].includes(target) ? target : 'overview';
          await call(`/action/collection?tab=${encodeURIComponent(tab)}`, 6000);
          result.ok = true;
          result.message = `Sammlung „${tab}“ geöffnet.`;
          break;
        }
        case 'week': {
          const filter = ['all', 'must', 'rec', 'opt', 'own'].includes(target) ? target : 'all';
          await call(`/action/week?filter=${encodeURIComponent(filter)}`, 6000);
          result.ok = true;
          result.message = `Wochenplan (${filter}) geöffnet.`;
          break;
        }
        case 'vendors': {
          const wishlist = target === 'wishlist' || target === 'on' || target === '1';
          await call(`/action/vendors?wishlist=${wishlist ? 1 : 0}`, 8000);
          result.ok = true;
          result.message = wishlist ? 'Händler mit Wunschrollen geöffnet.' : 'Händler geöffnet.';
          break;
        }
        case 'picker': {
          const classType = ['0', '1', '2'].includes(target) ? target : '0';
          await call(`/action/picker?class=${classType}`, 8000);
          result.ok = true;
          result.message = `Rüstungs-Picker (${CLASS_NAMES[Number(classType)] || 'Klasse'}) geöffnet.`;
          break;
        }
        case 'character': {
          const classType = ['0', '1', '2'].includes(target) ? Number(target) : -1;
          if (classType >= 0) await call(`/action/picker?class=${classType}`, 8000);
          this.setCharacter(classType);
          result.ok = true;
          result.message = classType >= 0
            ? `Charakter: ${CLASS_NAMES[classType] || 'Klasse'}.`
            : 'Charakterfilter aus.';
          break;
        }
        case 'postmaster-counter': {
          const on = target === 'off' || target === '0' ? 0 : 1;
          await call(`/action/postmaster/counter?on=${on}`, 6000);
          result.ok = true;
          result.message = on ? 'Postfach-Zähler eingeschaltet.' : 'Postfach-Zähler ausgeschaltet.';
          break;
        }
        case 'xur-remind': {
          const on = target === 'off' || target === '0' ? 0 : 1;
          await call(`/action/xur/remind?on=${on}`, 6000);
          result.ok = true;
          result.message = on ? 'Xûr-Erinnerung eingeschaltet.' : 'Xûr-Erinnerung ausgeschaltet.';
          break;
        }
        case 'webhook-test': {
          const data = await this.d2Fetch('/action/webhook/test', { timeout: 15000 });
          ensureOk(data, 'Webhook-Test abgelehnt.');
          result.ok = true;
          result.message = 'Webhook-Test ausgelöst.';
          break;
        }
        case 'batch': {
          if (!target) throw new Error('Keine Batch-Aktionen angegeben.');
          const dry = button.dryRun ? '&dryRun=1' : '';
          const batchTarget = target.replace(/\s*\n+\s*/g, ',').slice(0, 500);
          const data = await this.d2Fetch(`/action/batch?do=${encodeURIComponent(batchTarget)}${dry}`, { timeout: 30000 });
          ensureOk(data, 'Batch abgelehnt.');
          result.ok = true;
          result.message = button.dryRun
            ? 'Batch-Trockenlauf erfolgreich.'
            : `Batch ausgeführt (${Array.isArray(data && data.results) ? data.results.length : 'mehrere'} Schritte).`;
          result.data = data;
          break;
        }
        case 'workflow': {
          const raw = button.body == null ? '' : String(button.body).trim();
          if (!raw) throw new Error('Kein Workflow-JSON angegeben.');
          let spec = null;
          try { spec = JSON.parse(raw); } catch (error) { throw new Error('Workflow ist kein gültiges JSON.'); }
          if (!spec || !Array.isArray(spec.steps) || !spec.steps.length) {
            throw new Error('Workflow braucht mindestens einen Schritt in „steps“.');
          }
          spec = this.resolveWorkflowVariables(spec);
          if (button.dryRun) spec.dryRun = true;
          const data = await this.d2Fetch('/action/workflow', { method: 'POST', body: spec, timeout: 45000 });
          ensureOk(data, 'Workflow abgelehnt.');
          result.ok = true;
          result.message = button.dryRun
            ? 'Workflow-Trockenlauf erfolgreich.'
            : `Workflow ausgeführt (${Array.isArray(data && data.results) ? data.results.length : spec.steps.length} Schritte).`;
          result.data = data;
          break;
        }
        case 'job-cancel': {
          if (!target) throw new Error('Keine Job-ID angegeben.');
          const data = await this.d2Fetch(`/jobs/${encodeURIComponent(target)}/cancel`, { method: 'POST', timeout: 8000 });
          ensureOk(data, 'Job-Abbruch abgelehnt.');
          result.ok = true;
          result.message = `Job ${target} abgebrochen.`;
          break;
        }
        case 'overlay': {
          const mode = ['show', 'hide', 'enter', 'leave'].includes(target) ? `/${target}` : '';
          await call(`/action/overlay${mode}`);
          result.ok = true;
          result.message = target === 'show' ? 'Overlay eingeblendet.'
            : target === 'hide' ? 'Overlay ausgeblendet.'
              : target === 'enter' ? 'Overlay-Modus betreten.'
                : target === 'leave' ? 'Overlay-Modus verlassen.'
                  : 'Overlay umgeschaltet.';
          break;
        }
        case 'click-through':
          await call('/action/click-through');
          result.ok = true;
          result.message = 'Maus-Durchlassen umgeschaltet.';
          break;
        case 'inventory':
          await call('/action/inventory');
          result.ok = true;
          result.message = 'Inventar im Tool geöffnet.';
          break;
        case 'postmaster':
          await call('/action/postmaster');
          result.ok = true;
          result.message = 'Postfach im Tool geöffnet.';
          break;
        case 'dashboard':
          await call('/action/dashboard');
          result.ok = true;
          result.message = 'Dashboard im Tool geöffnet.';
          break;
        case 'settings': {
          const tab = /^[a-z]{3,12}$/.test(target) ? target : 'overlay';
          await call(`/action/settings?tab=${encodeURIComponent(tab)}`);
          result.ok = true;
          result.message = `Tool-Einstellungen (${tab}) geöffnet.`;
          break;
        }
        case 'notes':
          await call('/action/notes');
          result.ok = true;
          result.message = 'Notizen im Tool geöffnet.';
          break;
        case 'checklist':
          await call('/action/checklist');
          result.ok = true;
          result.message = 'Checkliste im Tool geöffnet.';
          break;
        case 'checklist-toggle': {
          if (!target) throw new Error('Kein Checklisten-Punkt ausgewählt.');
          const param = button.paramType === 'id' ? 'id' : 'text';
          await call(`/action/checklist/toggle?${param}=${encodeURIComponent(target)}`, 8000);
          result.ok = true;
          result.message = `Checklisten-Punkt „${button.label || target}“ umgeschaltet.`;
          break;
        }
        case 'checklist-delete': {
          if (!target) throw new Error('Kein Checklisten-Punkt ausgewählt.');
          await call(`/checklist/${encodeURIComponent(target)}`, 8000, 'DELETE');
          result.ok = true;
          result.message = `Checklisten-Punkt „${button.label || target}“ gelöscht.`;
          break;
        }
        case 'reminder-delete': {
          if (!target) throw new Error('Keine Erinnerung ausgewählt.');
          await call(`/reminders/${encodeURIComponent(target)}`, 8000, 'DELETE');
          result.ok = true;
          result.message = `Erinnerung „${button.label || target}“ gelöscht.`;
          break;
        }
        case 'reminder-add': {
          if (!target) throw new Error('Kein Text für die Erinnerung angegeben.');
          const data = await this.d2Fetch('/reminders', {
            method: 'POST',
            body: { text: target, repeat: 'onstart' },
            timeout: 8000
          });
          ensureOk(data, 'Erinnerung abgelehnt.');
          result.ok = true;
          result.message = `Erinnerung „${target}“ angelegt.`;
          break;
        }
        case 'checklist-add': {
          if (!target) throw new Error('Kein Text für den neuen Punkt angegeben.');
          await call(`/action/checklist/add?text=${encodeURIComponent(target)}`, 8000);
          result.ok = true;
          result.message = 'Checklisten-Punkt hinzugefügt.';
          break;
        }
        case 'checklist-reset':
          await call('/action/checklist/reset', 8000);
          result.ok = true;
          result.message = 'Checkliste zurückgesetzt.';
          break;
        case 'mini': {
          const query = target === 'on' ? '?on=1' : target === 'off' ? '?on=0' : '';
          await call(`/action/mini${query}`);
          result.ok = true;
          result.message = target === 'on' ? 'Minimodus aktiviert.'
            : target === 'off' ? 'Minimodus beendet.' : 'Minimodus umgeschaltet.';
          break;
        }
        case 'xur-window':
          await call('/action/xur');
          result.ok = true;
          result.message = 'Xûr-Fenster geöffnet.';
          break;
        case 'refresh-inventory':
          await call('/action/refresh-inventory', 15000);
          result.ok = true;
          result.message = 'Inventar wird neu geladen.';
          break;
        case 'refresh-wishlist':
          await call('/action/refresh-wishlist', 15000);
          result.ok = true;
          result.message = 'Wunschliste wird neu geladen.';
          break;
        case 'digest': {
          const dry = button.dryRun ? '?dryRun=1' : '';
          const data = await this.d2Fetch(`/action/digest${dry}`, { method: 'POST', timeout: 20000 });
          ensureOk(data, 'Versand abgelehnt.');
          result.ok = true;
          result.message = button.dryRun ? 'Digest-Trockenlauf erfolgreich.' : 'Weekly-Digest gesendet.';
          break;
        }
        case 'collect-postmaster': {
          const dry = button.dryRun ? '?dryRun=1' : '';
          const data = await this.d2Fetch(`/action/collect-postmaster${dry}`, { method: 'POST', timeout: 30000 });
          ensureOk(data, 'Einsammeln abgelehnt.');
          result.ok = true;
          result.message = button.dryRun ? 'Poststellen-Trockenlauf erfolgreich.' : 'Poststelle wird eingesammelt.';
          break;
        }
        case 'refresh': {
          const data = await this.d2Fetch('/action/refresh', { method: 'POST', timeout: 15000 });
          ensureOk(data, 'Aktion abgelehnt.');
          result.ok = true;
          result.message = 'Wunschlisten-Caches geleert.';
          break;
        }
        case 'game-launch':
          await call('/action/game/launch', 10000);
          result.ok = true;
          result.message = 'Destiny 2 wird gestartet.';
          break;
        case 'macro': {
          const steps = macroSteps.length ? macroSteps : String(button.target || '')
            .split(/[;\n]+/)
            .map((entry) => entry.trim())
            .filter(Boolean)
            .slice(0, 8);
          if (!steps.length) throw new Error('Makro enthält keine Pfade.');
          let executed = 0;
          for (const step of steps) {
            if (this.cancelRequested) throw new Error('Aktion abgebrochen.');
            action.current = executed;
            action.message = `Schritt ${executed + 1}/${steps.length}`;
            let method = 'GET';
            let path = step;
            if (/^POST\s+/i.test(path)) {
              method = 'POST';
              path = path.replace(/^POST\s+/i, '');
            } else if (/^GET\s+/i.test(path)) {
              path = path.replace(/^GET\s+/i, '');
            }
            if (!path.startsWith('/') || path.startsWith('//')) {
              throw new Error(`Ungültiger Makro-Pfad: ${path}`);
            }
            const data = await this.d2Fetch(path, { method, timeout: 12000 });
            ensureOk(data, `Makro-Schritt abgelehnt: ${path}`);
            executed += 1;
            action.current = executed;
          }
          result.ok = true;
          result.message = `Makro ausgeführt (${executed} Schritte).`;
          break;
        }
        case 'custom': {
          let path = String(button.target || '').trim();
          if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Eigene Aktion braucht einen Pfad mit /.');
          const requestedMethod = String(button.method || 'GET').toUpperCase();
          const method = ['GET', 'POST', 'PATCH', 'DELETE'].includes(requestedMethod) ? requestedMethod : 'GET';
          const raw = button.body == null ? '' : String(button.body).trim();
          let body = null;
          if (raw) {
            try { body = JSON.parse(raw); } catch (error) { throw new Error('Eigener Body ist kein gültiges JSON.'); }
          }
          const data = await this.d2Fetch(path, { method, body, timeout: 12000 });
          ensureOk(data, 'Aktion abgelehnt.');
          result.ok = true;
          result.message = `Eigene Aktion ausgeführt (${method} ${path}).`;
          break;
        }
        case 'plugin': {
          if (!this.plugins) throw new Error('Plugin-System ist nicht geladen.');
          const pluginResult = await this.plugins.run(target, {
            sourceIp,
            button,
            request: (requestPath, requestOptions) => this.d2Fetch(requestPath, requestOptions),
            notify: (title, body) => this.pushNotice({
              type: 'plugin',
              title: safeString(title, 40) || 'Plugin',
              body: safeString(body, 120)
            })
          });
          result.ok = true;
          result.message = pluginResult.message;
          break;
        }
        default:
          throw new Error('Unbekannte Aktion.');
      }
    } catch (error) {
      result.ok = false;
      result.error = error && error.message ? error.message : String(error);
      const explained = this.explainActionError(result.error, button.op);
      result.hint = explained.hint;
      result.retryable = explained.retryable;
      result.message = `Fehler: ${result.error}`;
      action.ok = false;
      action.error = result.error;
      action.message = result.message;
    }
    if (result.ok) {
      action.ok = true;
      action.message = result.message;
      action.current = action.total;
    }
    action.finishedAt = Date.now();
    action.running = false;
    this.signalWaiters();
    this.emitActionState();
    result.tookMs = Date.now() - started;
    result.at = Date.now();
    result.source = sourceIp || 'PC';
    if (button.op !== 'stat' && button.op !== 'loadout-detail' && button.op !== 'page' && button.op !== 'none') {
      this.actionCount += 1;
      this.lastAction = { ...result, label: safeString(button.label, 40), steps: action.total };
      this.lastActionButton = { ...button };
      this.actionHistory.push({
        at: result.at,
        ref,
        id: button.id,
        label: safeString(button.label, 40),
        op: button.op,
        ok: result.ok,
        tookMs: result.tookMs,
        error: result.ok ? '' : (result.error || result.message || '')
      });
      this.recordButtonHealth(button, result.ok, result.ok ? '' : (result.error || result.message || ''), result.tookMs, result.at);
      while (this.actionHistory.length > 30) this.actionHistory.shift();
      this.actionCounts.set(button.id, (this.actionCounts.get(button.id) || 0) + 1);
      this.actionLabels.set(button.id, safeString(button.label || button.op, 40));
      this.log(result.ok ? 'success' : 'error', `Aktion „${button.label || button.op}“ von ${sourceIp || 'PC'}: ${result.message}`);
      if (!result.ok) {
        this.pushNotice({ type: 'action', title: 'Aktion fehlgeschlagen', body: `${button.label || button.op}: ${result.error || result.message}` });
      }
      // Nach einer Aktion die Live-Daten neu laden, damit Badges stimmen.
      this.cache.at = 0;
    }
    if (!state) this.actionRunning = false;
    return result;
  }
}

module.exports = {
  DeckBridge,
  lanAddresses,
  formatCount,
  formatDate,
  relativeTime,
  pinEquals,
  stripIpv6Brackets,
  ipv4Blocked,
  ipv6Blocked,
  addressBlocked,
  hostnameBlocked,
  resolveTarget,
  pinnedRequest
};
