'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vitaDeck', {
  getState: () => ipcRenderer.invoke('app:state'),
  saveConfig: (config) => ipcRenderer.invoke('config:save', config),
  patchConfig: (partial) => ipcRenderer.invoke('config:patch', partial),
  exportConfig: () => ipcRenderer.invoke('config:export'),
  exportItem: (payload) => ipcRenderer.invoke('item:export', payload),
  importItem: (kind) => ipcRenderer.invoke('item:import', kind),
  importConfig: () => ipcRenderer.invoke('config:import'),
  exportConfigSecure: (payload) => ipcRenderer.invoke('config:exportSecure', payload),
  importConfigSecure: (payload) => ipcRenderer.invoke('config:importSecure', payload),
  exportAudit: (payload) => ipcRenderer.invoke('audit:export', payload),
  verifyAudit: () => ipcRenderer.invoke('audit:verify'),

  bridgeStatus: () => ipcRenderer.invoke('bridge:status'),
  obsStatus: () => ipcRenderer.invoke('obs:status'),
  obsConnect: () => ipcRenderer.invoke('obs:connect'),
  obsDisconnect: () => ipcRenderer.invoke('obs:disconnect'),
  obsTestScene: (payload) => ipcRenderer.invoke('obs:testScene', payload),
  obs: {
    status: () => ipcRenderer.invoke('obs:status'),
    connect: () => ipcRenderer.invoke('obs:connect'),
    disconnect: () => ipcRenderer.invoke('obs:disconnect'),
    testScene: (payload) => ipcRenderer.invoke('obs:testScene', payload)
  },
  onObsStatus: (callback) => {
    const handler = (event, status) => callback(status);
    ipcRenderer.on('obs:status', handler);
    return () => ipcRenderer.removeListener('obs:status', handler);
  },
  bridgeStart: () => ipcRenderer.invoke('bridge:start'),
  bridgeStop: () => ipcRenderer.invoke('bridge:stop'),
  rotatePin: () => ipcRenderer.invoke('bridge:rotatePin'),
  cancelAction: () => ipcRenderer.invoke('bridge:cancelAction'),
  snoozeAutomation: (id, minutes) => ipcRenderer.invoke('automation:snooze', id, minutes),
  testAutomation: (id) => ipcRenderer.invoke('automation:test', id),
  retryLastAction: () => ipcRenderer.invoke('bridge:retryLast'),
  guestLink: () => ipcRenderer.invoke('bridge:guest'),
  setCharacter: (value) => ipcRenderer.invoke('character:set', value),
  openMini: () => ipcRenderer.invoke('mini:open'),
  loadLanguagePack: () => ipcRenderer.invoke('lang:load'),
  storageStats: () => ipcRenderer.invoke('storage:stats'),
  revokeSession: (id) => ipcRenderer.invoke('session:revoke', id),
  preflightLoadout: (id) => ipcRenderer.invoke('loadout:preflight', id),
  runSchedule: (id) => ipcRenderer.invoke('schedule:run', id),
  scheduleNext: () => ipcRenderer.invoke('schedule:next'),
  startVitaStream: (payload) => ipcRenderer.invoke('vita:startStream', payload),
  stopVitaStream: () => ipcRenderer.invoke('vita:stopStream'),
  removeDevice: (id) => ipcRenderer.invoke('bridge:removeDevice', id),
  renameDevice: (payload) => ipcRenderer.invoke('bridge:renameDevice', payload),
  resetDeviceToken: (id) => ipcRenderer.invoke('bridge:resetDeviceToken', id),
  updateDeviceRights: (payload) => ipcRenderer.invoke('bridge:updateDeviceRights', payload),
  updateDeviceExpiry: (payload) => ipcRenderer.invoke('bridge:updateDeviceExpiry', payload),
  issuePairToken: () => ipcRenderer.invoke('bridge:pairToken'),
  removeAllDevices: () => ipcRenderer.invoke('bridge:removeAllDevices'),
  doctor: () => ipcRenderer.invoke('doctor:run'),
  testAction: (button) => ipcRenderer.invoke('bridge:testAction', button),
  refreshStatus: () => ipcRenderer.invoke('bridge:refresh'),
  statusData: (force) => ipcRenderer.invoke('bridge:statusData', force),

  requestVitaScreenshot: () => ipcRenderer.invoke('vita:requestScreenshot'),
  clearVitaScreenshots: () => ipcRenderer.invoke('vita:clearScreenshots'),
  requestVitaLogs: () => ipcRenderer.invoke('vita:requestLogs'),
  remoteVita: (payload) => ipcRenderer.invoke('vita:remote', payload),
  remoteDevices: (payload) => ipcRenderer.invoke('devices:remote', payload),
  pageDevices: (payload) => ipcRenderer.invoke('devices:page', payload),
  sendRemoteTo: (payload) => ipcRenderer.invoke('devices:remote', payload),
  // UI nutzt 1-basierte Seiten; die Bridge-API erwartet 0-7.
  sendPageTo: (payload) => {
    const body = payload && typeof payload === 'object' ? payload : {};
    const page = Math.round(Number(body.page));
    const zeroBased = Number.isFinite(page) ? (page > 0 ? page - 1 : 0) : 0;
    return ipcRenderer.invoke('devices:page', { ...body, page: Math.max(0, Math.min(7, zeroBased)) });
  },
  saveDeviceGroup: (payload) => ipcRenderer.invoke('groups:save', payload),
  deleteDeviceGroup: (payload) => ipcRenderer.invoke('groups:delete', payload),
  listDeviceGroups: () => ipcRenderer.invoke('groups:list'),
  retryWebhook: (id) => ipcRenderer.invoke('webhooks:retry', id),
  retryWebhooks: () => ipcRenderer.invoke('webhooks:retryAll'),
  clearWebhookDead: () => ipcRenderer.invoke('webhooks:clearDead'),
  respondPair: (payload) => ipcRenderer.invoke('pair:respond', payload),
  detectVita: (payload) => ipcRenderer.invoke('vita:detect', payload),
  discoverVita: () => ipcRenderer.invoke('vita:discover'),
  setupVita: (payload) => ipcRenderer.invoke('vita:setup', payload),
  exportProfiles: () => ipcRenderer.invoke('profiles:export'),
  importProfiles: () => ipcRenderer.invoke('profiles:import'),
  onVitaSetupProgress: (callback) => {
    const handler = (event, entry) => callback(entry);
    ipcRenderer.on('vita:setup-progress', handler);
    return () => ipcRenderer.removeListener('vita:setup-progress', handler);
  },
  vitaScreenshot: () => ipcRenderer.invoke('vita:screenshot'),
  vitaScreenshots: () => ipcRenderer.invoke('vita:screenshots'),
  exportVitaScreenshots: () => ipcRenderer.invoke('vita:exportScreenshots'),
  vitaScreenshotAt: (at) => ipcRenderer.invoke('vita:screenshotAt', at),
  exportSupport: () => ipcRenderer.invoke('support:export'),
  firewallStatus: () => ipcRenderer.invoke('firewall:status'),
  firewallAdd: () => ipcRenderer.invoke('firewall:add'),
  chooseD2Path: () => ipcRenderer.invoke('d2:choosePath'),
  uploadIcon: () => ipcRenderer.invoke('icon:upload'),
  listIcons: () => ipcRenderer.invoke('icon:list'),
  deleteIcon: (id) => ipcRenderer.invoke('icon:delete', id),
  startD2: () => ipcRenderer.invoke('d2:start'),

  testD2: (payload) => ipcRenderer.invoke('d2:test', payload),
  diagnoseD2: (payload) => ipcRenderer.invoke('d2:diagnose', payload),
  enableD2Api: () => ipcRenderer.invoke('d2:enableApi'),
  requestD2: (payload) => ipcRenderer.invoke('d2:request', payload),
  discoverD2: () => ipcRenderer.invoke('d2:discover'),
  loadouts: () => ipcRenderer.invoke('d2:loadouts'),
  preset: (name) => ipcRenderer.invoke('deck:preset', name),
  importStreamDeck: () => ipcRenderer.invoke('deck:importStreamDeck'),
  backupDeck: (deck) => ipcRenderer.invoke('deck:backup', deck),
  mergePreview: (payload) => ipcRenderer.invoke('deck:mergePreview', payload),
  mergeApply: (payload) => ipcRenderer.invoke('deck:mergeApply', payload),
  galleryList: () => ipcRenderer.invoke('deck:galleryList'),
  gallerySave: (deck) => ipcRenderer.invoke('deck:gallerySave', deck),
  galleryOpen: (name) => ipcRenderer.invoke('deck:galleryOpen', name),
  listBackups: () => ipcRenderer.invoke('backup:list'),
  backupsList: () => ipcRenderer.invoke('backups:list'),
  restoreDeckBackup: (name) => ipcRenderer.invoke('backup:restoreDeck', name),
  restoreConfigBackup: (name) => ipcRenderer.invoke('backup:restoreConfig', name),
  restoreConfigSnapshot: (name) => ipcRenderer.invoke('backups:restore', name),
  createConfigBackup: () => ipcRenderer.invoke('backup:createConfig'),
  readBackup: (payload) => ipcRenderer.invoke('backup:read', payload),
  previewBackup: (payload) => ipcRenderer.invoke('backups:preview', payload),
  exportDeck: (deck) => ipcRenderer.invoke('deck:shareExport', deck),
  importDeck: () => ipcRenderer.invoke('deck:shareImport'),
  importDeckData: (text) => ipcRenderer.invoke('deck:shareImportData', { text }),
  exportDeckBundle: (payload) => ipcRenderer.invoke('deck:exportBundle', payload),
  importDeckBundle: (payload) => ipcRenderer.invoke('deck:importBundle', payload),

  openDataDir: () => ipcRenderer.invoke('app:openDataDir'),
  openVpk: () => ipcRenderer.invoke('app:openVpk'),
  openLog: () => ipcRenderer.invoke('app:openLog'),
  setAutostart: (enabled) => ipcRenderer.invoke('app:setAutostart', enabled),
  checkUpdate: () => ipcRenderer.invoke('app:checkUpdate'),
  openDashboard: () => ipcRenderer.invoke('app:openDashboard'),
  openGallery: () => ipcRenderer.invoke('app:openGallery'),
  exportStreamDeckPlugin: () => ipcRenderer.invoke('app:exportStreamDeckPlugin'),
  plugins: {
    list: () => ipcRenderer.invoke('plugins:list'),
    reload: (id) => ipcRenderer.invoke('plugins:reload', id),
    setEnabled: (id, enabled) => ipcRenderer.invoke('plugins:setEnabled', id, enabled),
    setConsent: (id, permissions) => ipcRenderer.invoke('plugins:setConsent', id, permissions),
    logs: (id) => ipcRenderer.invoke('plugins:logs', id),
    openDir: () => ipcRenderer.invoke('plugins:openDir'),
    trust: (publisher, publicKey) => ipcRenderer.invoke('plugins:trust', publisher, publicKey),
    untrust: (publisher) => ipcRenderer.invoke('plugins:untrust', publisher),
    catalog: () => ipcRenderer.invoke('plugins:catalog'),
    install: (id, version) => ipcRenderer.invoke('plugins:install', id, version),
    uninstall: (id) => ipcRenderer.invoke('plugins:uninstall', id),
    update: (id) => ipcRenderer.invoke('plugins:update', id)
  },
  icon: (iconPath) => ipcRenderer.invoke('icons:get', iconPath),
  iconByHash: (hash) => ipcRenderer.invoke('icons:hash', hash),
  clearIcons: () => ipcRenderer.invoke('icons:clear'),
  downloadUpdate: () => ipcRenderer.invoke('app:downloadUpdate'),
  downloadPortable: () => ipcRenderer.invoke('app:downloadPortable'),
  downloadPortableUpdate: () => ipcRenderer.invoke('update:downloadPortable'),
  installPortableUpdate: () => ipcRenderer.invoke('update:installPortable'),
  rollbackPortableUpdate: () => ipcRenderer.invoke('update:rollback'),
  portableUpdateStatus: () => ipcRenderer.invoke('update:portableStatus'),
  installUpdate: () => ipcRenderer.invoke('app:installUpdate'),
  installRollback: () => ipcRenderer.invoke('app:installRollback'),
  onUpdateStatus: (callback) => {
    const handler = (event, status) => callback(status);
    ipcRenderer.on('update:status', handler);
    return () => ipcRenderer.removeListener('update:status', handler);
  },
  clearLog: () => ipcRenderer.invoke('log:clear'),
  getLogs: () => ipcRenderer.invoke('log:list'),
  queryLogs: (filter) => ipcRenderer.invoke('log:query', filter),
  exportLog: (format) => ipcRenderer.invoke('log:export', format),
  minimize: () => ipcRenderer.invoke('window:minimize'),

  onLog: (callback) => {
    const handler = (event, entry) => callback(entry);
    ipcRenderer.on('log:entry', handler);
    return () => ipcRenderer.removeListener('log:entry', handler);
  },
  onPairRequest: (callback) => {
    const handler = (event, request) => callback(request);
    ipcRenderer.on('pair:request', handler);
    return () => ipcRenderer.removeListener('pair:request', handler);
  },
  onDevicesChanged: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('devices:changed', handler);
    return () => ipcRenderer.removeListener('devices:changed', handler);
  },
  onNavigate: (callback) => {
    const handler = (event, view) => callback(view);
    ipcRenderer.on('app:navigate', handler);
    return () => ipcRenderer.removeListener('app:navigate', handler);
  }
});
