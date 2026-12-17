import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { chromium, type BrowserContext, type Page, type Worker } from '@playwright/test';

const EXTENSION = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'extension');

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Reply = any;

export interface Rig {
  context: BrowserContext;
  worker: Worker;
  /** Show a maintenance page and click the AeroGap button on it. */
  open: (html: string) => Promise<{ cmp: Page; ask: (message: object) => Promise<Reply> }>;
  close: () => Promise<void>;
}

/**
 * Loads a copy of the extension. Two things differ from the shipped one: it looks for
 * AeroGap at the test server, and it may read 127.0.0.1 without the toolbar click,
 * which a test cannot make.
 */
export async function startRig(): Promise<Rig> {
  let html = '';
  const server: Server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (req.url?.startsWith('/side-window')) res.end('<title>AeroGap</title>');
    else if (req.url?.startsWith('/frame')) res.end(FRAME);
    else res.end(html);
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;

  const dir = mkdtempSync(path.join(tmpdir(), 'aerogap-ext-'));
  const copy = path.join(dir, 'extension');
  cpSync(EXTENSION, copy, { recursive: true });
  const manifest = JSON.parse(readFileSync(path.join(copy, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['http://127.0.0.1/*'];
  writeFileSync(path.join(copy, 'manifest.json'), JSON.stringify(manifest));
  writeFileSync(
    path.join(copy, 'config.js'),
    `export async function appOrigin() { return 'http://localhost:${port}'; }`
  );

  const context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));

  return {
    context,
    worker,
    open: async (body) => {
      for (const page of context.pages().slice(1)) await page.close();
      html = `<!doctype html><title>Maintenance</title>${body}`;
      const cmp = await context.newPage();
      await cmp.goto(`http://127.0.0.1:${port}/record`);
      const opened = context.waitForEvent('page', (p) => p !== cmp);
      await worker.evaluate(async () => {
        const chrome = (globalThis as any).chrome;
        await chrome.storage.session.clear();
        const tabs = await chrome.tabs.query({});
        const tab = tabs.find((t: any) => t.url?.includes('127.0.0.1'));
        chrome.action.onClicked.dispatch(tab);
      });
      const side = await opened;
      await side.waitForURL(/side-window/);
      const id = new URL(side.url()).searchParams.get('ext');
      await worker.evaluate(async () => {
        const chrome = (globalThis as any).chrome;
        for (let i = 0; i < 50; i += 1) {
          if ((await chrome.storage.session.get('side')).side?.appTabId) return;
          await new Promise((r) => setTimeout(r, 50));
        }
      });
      return {
        cmp,
        ask: (message) =>
          side.evaluate(
            ([ext, msg]) =>
              new Promise((resolve) =>
                (window as any).chrome.runtime.sendMessage(ext, msg, (r: unknown) => resolve(r))
              ),
            [id, message] as const
          ),
      };
    },
    close: async () => {
      await context.close();
      server.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

const FRAME = `<!doctype html><label>Corrective action <textarea></textarea></label>
  <table><tr><th>Task</th><th>Remains</th></tr><tr><td>244001 BATTERY CHECK</td><td>12d</td></tr></table>`;
