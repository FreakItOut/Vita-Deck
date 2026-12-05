'use strict';

/* Erzeugt Winget- und Scoop-Manifeste aus den Release-Dateien. */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const setup = path.join(root, 'release', `Vita Deck Setup ${version}.exe`);
const portable = path.join(root, 'release', `Vita Deck ${version}.exe`);

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
}

if (!fs.existsSync(setup)) {
  console.error(`Setup fehlt: ${setup}`);
  process.exit(1);
}
const setupHash = sha256(setup);
const outDir = path.join(root, 'release');
fs.mkdirSync(path.join(outDir, 'winget'), { recursive: true });
fs.mkdirSync(path.join(outDir, 'scoop'), { recursive: true });

const winget = `# yaml-language-server: $schema=https://aka.ms/winget-manifest.version.1.6.0.schema.json
PackageIdentifier: FreakItOut.VitaDeck
PackageVersion: ${version}
DefaultLocale: de-DE
ManifestType: version
ManifestVersion: 1.6.0
`;
const wingetInstaller = `# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.6.0.schema.json
PackageIdentifier: FreakItOut.VitaDeck
PackageVersion: ${version}
Installers:
  - Architecture: x64
    InstallerType: nullsoft
    InstallerUrl: https://example.invalid/vita-deck/Vita-Deck-Setup-${version}.exe
    InstallerSha256: ${setupHash}
    Scope: user
    UpgradeBehavior: install
ManifestType: installer
ManifestVersion: 1.6.0
`;
fs.writeFileSync(path.join(outDir, 'winget', 'FreakItOut.VitaDeck.yaml'), winget, 'utf8');
fs.writeFileSync(path.join(outDir, 'winget', 'FreakItOut.VitaDeck.installer.yaml'), wingetInstaller, 'utf8');

const scoop = {
  version,
  description: pkg.description,
  homepage: 'https://github.com/FreakItOut/vita-deck',
  license: 'MIT',
  architecture: {
    '64bit': {
      url: `https://example.invalid/vita-deck/Vita-Deck-${version}.exe`,
      hash: sha256(portable),
      bin: `Vita Deck ${version}.exe`
    }
  },
  shortcodes: ['vitadeck'],
  notes: 'Installer/Portable werden über den signierten Update-Feed verteilt.'
};
fs.writeFileSync(path.join(outDir, 'scoop', 'vita-deck.json'), `${JSON.stringify(scoop, null, 2)}\n`, 'utf8');
console.log(`Manifeste erstellt: Winget ${version}, Scoop ${version}.`);
