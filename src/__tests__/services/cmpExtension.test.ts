import { beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JavaScript shipped to the browser as is
import { fillFields, readPage, tailsOnPage } from '../../../extension/page.js';

type Field = { ref: string; label: string; value: string };
const read = (id = 's1') => readPage(id) as { text: string; fields: Field[] };
const labels = () => read().fields.map((f) => f.label);

beforeEach(() => {
  document.body.innerHTML = `
    <p>Aircraft N650GA</p><script>secret()</script>
    <form id="f">
      <label for="d">Discrepancy</label><textarea id="d"></textarea>
      <table><tr><td>ATA</td><td><input name="x1"></td></tr></table>
      <label>Password <input type="password" value="hunter2"></label>
      <label>Inspector <input></label>
      <label>Work order status <select><option>Open</option><option>Closed</option></select></label>
      <input name="certificateNumber"><input name="techSignature"><input type="checkbox" name="agree">
      <label>Part on hand <input readonly value="1"></label>
      <button>Save</button>
    </form>`;
});

describe('reading the maintenance page', () => {
  it('offers ordinary fields and never signing, closing, password or locked ones', () => {
    expect(labels()).toEqual(['Discrepancy', 'ATA']);
  });

  it('leaves scripts and passwords out of the text', () => {
    expect(JSON.stringify(read())).not.toMatch(/secret|hunter2/);
    expect(read().text).toContain('N650GA');
  });

  it.each(['Performed By', 'Sign-off', 'RTS', 'Return to service', 'A&P Cert No.', 'RII Inspected By', 'Initials', 'approvedBy'])(
    'treats "%s" as off limits',
    (label) => {
      document.body.innerHTML = `<label>${label.replace('&', '&amp;')} <input></label>`;
      expect(labels()).toEqual([]);
    }
  );

  it.each(['Assigned shop', 'Design data', 'Corrective action', 'Part number', 'Position'])('still offers "%s"', (label) => {
    document.body.innerHTML = `<label>${label} <input></label>`;
    expect(labels()).toEqual([label]);
  });
});

describe('finding the aircraft on the page', () => {
  it('matches whole registrations, with or without hyphens', () => {
    document.body.innerHTML = '<p>C-FABC and N650GAX</p><input value="n120cj">';
    expect(tailsOnPage(['CFABC', 'N650GA', 'N120CJ'])).toEqual(['CFABC', 'N120CJ']);
  });

  it('counts only the chosen aircraft in a fleet dropdown', () => {
    document.body.innerHTML = '<select><option>N1AA</option><option selected>N2BB</option></select>';
    expect(tailsOnPage(['N1AA', 'N2BB'])).toEqual(['N2BB']);
  });
});

describe('filling in', () => {
  it('fills, tells the page, and never submits or clicks', () => {
    const [d] = read().fields;
    const events: string[] = [];
    for (const type of ['input', 'change', 'click', 'submit', 'keydown'])
      document.addEventListener(type, (e) => events.push(e.type));
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit');
    expect(fillFields('s1', [{ ref: d.ref, value: 'Hyd leak', expect: '' }])).toEqual([{ ref: d.ref, ok: true }]);
    expect((document.getElementById('d') as HTMLTextAreaElement).value).toBe('Hyd leak');
    expect(events).toEqual(['input', 'change']);
    expect(submit).not.toHaveBeenCalled();
  });

  it('refuses when the field was edited, the page moved on, or the read is old', () => {
    const [d] = read().fields;
    const el = document.getElementById('d') as HTMLTextAreaElement;
    const item = [{ ref: d.ref, value: 'new', expect: '' }];
    el.value = 'typed by a person';
    expect(fillFields('s1', item)[0].ok).toBe(false);
    expect(el.value).toBe('typed by a person');
    el.value = '';
    expect(fillFields('older', item)[0].ok).toBe(false);
    window.history.pushState({}, '', '/next-record');
    expect(fillFields('s1', item)[0].ok).toBe(false);
    read('s2');
    el.remove();
    expect(fillFields('s2', item)[0].ok).toBe(false);
    expect(el.value).toBe('');
  });
});
