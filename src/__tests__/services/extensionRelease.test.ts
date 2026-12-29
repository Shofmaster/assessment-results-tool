import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error a plain JavaScript build script
import { storeFiles } from '../../../scripts/package-extension.mjs';
import manifest from '../../../extension/manifest.json';
import { isOlder, LATEST_EXTENSION } from '../../services/cmp/extensionRelease';

const files = storeFiles(path.resolve(__dirname, '../../..')) as Record<string, Buffer>;
const packed = JSON.parse(files['manifest.json'].toString('utf8')) as typeof manifest;

describe('the store version of the extension', () => {
  it('reaches only the live AeroGap site, and asks for nothing more', () => {
    const site = ['https://www.aerogaptechnologies.com/*'];
    expect(packed.content_scripts[0].matches).toEqual(site);
    expect(packed.externally_connectable.matches).toEqual(site);
    expect(packed.permissions).toEqual(['activeTab', 'idle', 'scripting', 'storage']);
    expect(packed).not.toHaveProperty('host_permissions');
    expect(packed).not.toHaveProperty('options_ui');
    const text = Object.entries(files)
      .filter(([name]) => !name.endsWith('.png'))
      .map(([, content]) => content.toString('utf8'))
      .join('\n');
    expect(text).not.toMatch(/localhost/);
  });

  it('contains every file its code uses', () => {
    const named = [
      packed.background.service_worker,
      ...packed.content_scripts[0].js,
      ...Object.values(packed.icons),
    ];
    for (const [name, content] of Object.entries(files)) {
      if (!name.endsWith('.js')) continue;
      for (const [, from] of content.toString('utf8').matchAll(/from '\.\/([^']+)'/g))
        named.push(from);
    }
    expect(Object.keys(files)).toEqual(expect.arrayContaining(named));
  });

  it('is at least the version AeroGap calls the newest', () => {
    expect(isOlder(packed.version, LATEST_EXTENSION)).toBe(false);
  });
});

describe('comparing versions', () => {
  it.each([
    [null, '0.8.0', true],
    ['0.7.0', '0.8.0', true],
    ['0.8.0', '0.8.0', false],
    ['0.8', '0.8.0', false],
    ['0.10.0', '0.9.0', false],
    ['1.0', '0.9.9', false],
  ])('%s against %s', (version, than, older) => {
    expect(isOlder(version, than)).toBe(older);
  });
});
