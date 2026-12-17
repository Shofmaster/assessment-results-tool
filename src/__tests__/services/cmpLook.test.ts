import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript shipped in the browser extension
import { aircraftTimes, lookUp, pageTabs } from '../../../extension/look.js';
import { lookRequest } from '../../services/cmp/lookTools';

const page = (html: string) => {
  document.body.innerHTML = html;
  const clicked: string[] = [];
  document.body.addEventListener('click', (e) => clicked.push((e.target as Element).id));
  return clicked;
};
afterEach(() => {
  document.body.replaceWith(document.createElement('body'));
});

const LIST = `<table>
  <tr><td><button id="save">282653</button></td><td><a id="other" href="https://elsewhere.example/282653">282653</a></td>
  <td><a id="file" href="/card" download>282653</a></td><td><div id="longer" style="cursor:pointer">2826531</div></td>
  <td><div id="task" style="cursor:pointer">282653 (P)</div></td><td><div id="do" style="cursor:pointer">282653 Sign off</div></td></tr></table>`;

describe('opening a task to view it', () => {
  it('clicks only a link that is the number itself', () => {
    const clicked = page(LIST);
    expect(lookUp('open', '282653', true)).toBe('ready');
    expect(clicked).toEqual(['task']);
  });

  it('clicks nothing when only checking, or when the number is not there', () => {
    const clicked = page(LIST);
    expect(lookUp('open', '282653', false)).toBe('ready');
    expect(lookUp('open', '999999', true)).toBe('');
    expect(lookUp('open', 'Save', true)).toBe('');
    expect(clicked).toEqual([]);
  });
});

describe('searching', () => {
  const SEARCH = `<input id="help" placeholder="Search for articles..."><div><span><input id="box" placeholder="Task Search"></span>
    <button id="save">Save</button><a role="button" id="go">Go</a></div>`;

  it('types in the search box and presses its Go button, nothing else', () => {
    const clicked = page(SEARCH);
    expect(lookUp('search', 'ELT', true)).toBe('ready');
    expect((document.getElementById('box') as HTMLInputElement).value).toBe('ELT');
    expect((document.getElementById('help') as HTMLInputElement).value).toBe('');
    expect(clicked).toEqual(['go']);
  });

  it('does nothing while an entry form is open', () => {
    const clicked = page(`${SEARCH}<textarea>half written</textarea>`);
    expect(lookUp('search', 'ELT', true)).toBe('editing');
    expect(clicked).toEqual([]);
  });

  it('presses a Search button, even one that is only a picture', () => {
    const clicked = page(
      `<div><input type="search"><button id="pic" aria-label="Search"></button><button id="save">Save</button></div>`
    );
    expect(lookUp('search', 'ELT', true)).toBe('ready');
    expect(clicked).toEqual(['pic']);
  });

  it('presses Enter when there is no button, and clicks nothing', () => {
    const clicked = page('<input id="box" placeholder="Search"><button id="save">Save</button>');
    const keys: string[] = [];
    document.getElementById('box')!.addEventListener('keydown', (e) => keys.push(e.key));
    expect(lookUp('search', 'ELT', false)).toBe('ready');
    expect(keys).toEqual([]);
    expect(lookUp('search', 'ELT', true)).toBe('ready');
    expect(keys).toEqual(['Enter']);
    expect(clicked).toEqual([]);
  });

  it('will not press Enter in a form that holds anything else', () => {
    const clicked = page(
      '<form><input placeholder="Search parts"><input name="qty"><button id="save">Save</button></form>'
    );
    expect(lookUp('search', 'ELT', true)).toBe('');
    expect(clicked).toEqual([]);
  });
});

it('goes back to the tab that was in front', () => {
  const clicked = page(`<ul><li id="a" class="x-tab-strip-active"></li><li id="b"></li></ul>`);
  pageTabs(false);
  document.getElementById('a')!.className = '';
  document.getElementById('b')!.className = 'x-tab-strip-active';
  pageTabs(true);
  expect(clicked).toEqual(['a']);
});

it('reads the aircraft times, but not when two aircraft disagree', () => {
  page(
    '<table><tr><td><b>Actuals:</b></td><td>Total Time:</td><td>4522.2 HRS</td><td>Landings:</td><td>1681 AFL</td></tr></table>'
  );
  expect(aircraftTimes()).toEqual(['Total Time: 4522.2 HRS', 'Landings: 1681 AFL']);
  page(
    '<label>Total Time</label><label>4522.2</label><p></p><label>Total Time</label><label>310.0</label>'
  );
  expect(aircraftTimes()).toEqual([]);
});

it('turns a tool call into a lookup', () => {
  expect(lookRequest('view_task', { number: '282653 (P)' })).toEqual({
    kind: 'open',
    term: '282653',
  });
  expect(lookRequest('search_maintenance_software', { text: ' ELT ' })).toEqual({
    kind: 'search',
    term: 'ELT',
  });
  expect(lookRequest('list_discrepancies', {})).toBeNull();
});
