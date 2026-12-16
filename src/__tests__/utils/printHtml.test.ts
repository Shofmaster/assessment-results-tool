import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { printHtml } from '../../utils/printHtml';
import { buildChapterPrintHtml } from '../../utils/publicationPrint';
import { printRosterList } from '../../utils/rosterExport';

const frames = () => [...document.querySelectorAll('iframe')];
let print: ReturnType<typeof vi.fn>;

/** jsdom has no print dialog, so each frame gets a stand-in before it loads. */
function finishLoading() {
  const frame = frames()[0];
  Object.defineProperty(frame, 'contentWindow', {
    configurable: true,
    value: { focus: vi.fn(), print },
  });
  frame.onload?.(new Event('load'));
}

beforeEach(() => {
  print = vi.fn();
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('printHtml', () => {
  it('prints from a frame that cannot run scripts, without opening a window', async () => {
    const open = vi.spyOn(window, 'open');
    const done = printHtml('<p>hello</p>');
    expect(frames()[0].srcdoc).toBe('<p>hello</p>');
    expect(frames()[0].getAttribute('sandbox')).not.toContain('allow-scripts');
    finishLoading();
    await done;
    expect(print).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });

  it('replaces the previous frame', () => {
    void printHtml('one');
    void printHtml('two');
    expect(frames().map((f) => f.srcdoc)).toEqual(['two']);
  });

  it('rejects and cleans up when printing fails', async () => {
    print.mockImplementation(() => {
      throw new Error('blocked');
    });
    const done = printHtml('x');
    finishLoading();
    await expect(done).rejects.toThrow('Could not open the print dialog.');
    expect(frames()).toHaveLength(0);
  });
});

it('prints the roster with names escaped', async () => {
  const done = printRosterList({
    projectName: 'Cedar Ridge',
    viewMode: 'grid',
    personnel: [{ _id: 'p1', fullName: 'Maria <b>Lopez</b>' }] as never,
    reportingLines: [],
    peopleById: new Map(),
  });
  expect(frames()[0].srcdoc).toContain('Maria &lt;b&gt;Lopez&lt;/b&gt;');
  finishLoading();
  await done;
  expect(print).toHaveBeenCalledOnce();
});

it('escapes publication and chapter titles', () => {
  const html = buildChapterPrintHtml({
    publicationTitle: '<img src=x onerror=alert(1)>',
    ata: '32.10',
    title: 'Gear & <i>brakes</i>',
    startPage: 1,
    endPage: 4,
    text: 'Torque < 40',
  });
  expect(html).not.toContain('<img');
  expect(html).toContain('Gear &amp; &lt;i&gt;brakes&lt;/i&gt;');
  expect(html).toContain('Torque &lt; 40');
});
