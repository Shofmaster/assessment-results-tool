/**
 * Builds the Chrome Web Store zip from extension/: the same code, without the
 * localhost access and the options page that only development needs.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://www.aerogaptechnologies.com';
const SCRIPTS = ['announce.js', 'background.js', 'look.js', 'page.js'];

/** Every file in the store version, by its path in the zip. */
export function storeFiles(root = ROOT) {
  const read = (name) => readFileSync(path.join(root, 'extension', name));
  const manifest = JSON.parse(read('manifest.json').toString('utf8'));
  delete manifest.options_ui;
  manifest.content_scripts[0].matches = [`${SITE}/*`];
  manifest.externally_connectable.matches = [`${SITE}/*`];

  const files = {
    'manifest.json': Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`),
    'config.js': Buffer.from(`export async function appOrigin() {\n  return '${SITE}';\n}\n`),
  };
  for (const name of [...SCRIPTS, ...Object.values(manifest.icons)]) files[name] = read(name);
  for (const [name, content] of Object.entries(files)) {
    if (/\.(js|json)$/.test(name) && /localhost|127\.0\.0\.1/.test(content.toString('utf8')))
      throw new Error(`${name} still mentions localhost`);
  }
  return files;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = storeFiles();
  const { version } = JSON.parse(files['manifest.json'].toString('utf8'));
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  const out = path.join(ROOT, 'dist-extension', `aerogap-side-window-${version}.zip`);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  console.log(`Wrote ${path.relative(ROOT, out)}`);
}
