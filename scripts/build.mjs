import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const browsers = ['firefox', 'chrome'];
const sharedEntries = ['content.js', 'translations.json', 'popup', 'shared', 'LICENSE'];

const manifests = {};
for (const browser of browsers) {
  const manifestPath = path.join(root, 'browsers', browser, 'manifest.json');
  manifests[browser] = JSON.parse(readFileSync(manifestPath, 'utf8'));
}

const versions = new Set(Object.values(manifests).map((manifest) => manifest.version));
if (versions.size !== 1) {
  throw new Error(`Manifest versions do not match: ${[...versions].join(', ')}`);
}
const version = manifests.firefox.version;

for (const entry of sharedEntries) {
  if (!existsSync(path.join(root, entry))) {
    throw new Error(`Missing shared build input: ${entry}`);
  }
}

rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

for (const browser of browsers) {
  const stagingDir = path.join(distDir, browser);
  mkdirSync(stagingDir, { recursive: true });
  cpSync(path.join(root, 'browsers', browser, 'manifest.json'), path.join(stagingDir, 'manifest.json'));
  for (const entry of sharedEntries) {
    cpSync(path.join(root, entry), path.join(stagingDir, entry), { recursive: true });
  }
  const zipName = `hunyuan-3d-ui-translator-${browser}-${version}.zip`;
  execFileSync('zip', ['-qr', path.join(distDir, zipName), ...sharedEntries, 'manifest.json'], {
    cwd: stagingDir
  });
  console.log(`Built ${zipName}`);
}
