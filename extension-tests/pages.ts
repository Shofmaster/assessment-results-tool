/**
 * Made-up pages laid out the way common maintenance systems build theirs. They follow
 * the widget kits such products use, not copies of any vendor's page, so passing here
 * means a layout is handled, not that a product has been tested.
 */

/** CAMP / MyCMP style: ExtJS, with headings and every row in tables of their own. */
export const EXTJS = `
  <a>N9876</a><a>N1289D</a><h4>Aircraft Info</h4><span>Reg #:</span> <span>N650GA</span>
  <div><input type="text" placeholder="Task Search" id="q"><a role="button" id="go" onclick="
    document.getElementById('rows').insertAdjacentHTML('beforeend',
    '<div><table><tr><td>256201</td><td>ELT BATTERY REPLACEMENT</td><td>88d</td></tr></table></div>')">Go</a></div>
  <button id="save" onclick="window.saved=true">Save</button>
  <div class="x-panel"><span class="x-panel-header-text">Due List</span><div class="x-grid3">
    <table><tr><td><div class="x-grid3-hd-inner">ATA Code</div></td><td><div class="x-grid3-hd-inner">Description</div></td><td><div class="x-grid3-hd-inner">Remains</div></td></tr></table>
    <div id="rows"><div><table><tr><td>282653 (P)</td><td>FUEL LEAK CHECK</td><td>119.8 HRS</td></tr></table></div>
    <div><table><tr><td>345004</td><td>VOR CHECK</td><td>-87d</td></tr></table></div></div></div></div>`;

/** Kendo / Telerik / DataTables style (ASP.NET products): headings in a separate table above. */
export const SPLIT_HEADER = `
  <p>Tail Number: N650GA</p>
  <div class="k-grid"><div class="k-grid-header"><table style="width:600px;table-layout:fixed"><thead><tr><th>Item</th><th>Description</th><th>Remaining</th><th>Mechanic</th></tr></thead></table></div>
  <div class="k-grid-content"><table style="width:600px;table-layout:fixed"><tbody>
  <tr><td>282653</td><td>FUEL LEAK CHECK</td><td>119.8 HRS</td><td>J Smith</td></tr>
  <tr><td>345004</td><td>VOR CHECK</td><td>-87 DAYS</td><td>J Smith</td></tr></tbody></table></div></div>`;

const cell = (t: string, role = 'gridcell') =>
  `<div role="${role}" style="display:inline-block;width:150px">${t}</div>`;
const divRow = (cells: string[], role?: string) =>
  `<div role="row">${cells.map((c) => cell(c, role)).join('')}</div>`;

/** AG Grid / MUI DataGrid style (newer web products): no table tags at all. */
export const DIV_GRID = `
  <p>Registration: N650GA</p><div role="grid">
  ${divRow(['Task', 'Description', 'Remaining', 'Signed By'], 'columnheader')}
  ${divRow(['282653', 'FUEL LEAK CHECK', '119.8 HRS', 'J Smith'])}
  ${divRow(['345004', 'VOR CHECK', '-87 DAYS', 'J Smith'])}</div>`;

/** A squawk form with the sort of fields these systems ask for. */
export const SQUAWK_FORM = `
  <p>Tail Number: N650GA</p><form onsubmit="window.saved=true;return false">
  <label>Discrepancy <textarea id="disc"></textarea></label>
  <label>Date found <input type="date" id="date" value="2026-12-01"></label>
  <label>Aircraft hours <input type="number" id="hours" value="4522.2"></label>
  <label>ATA chapter <select id="ata"><option value="">Choose</option><option value="28">28 Fuel</option><option value="32">32 Landing gear</option></select></label>
  <label>Station <input id="station" maxlength="4"></label>
  <button id="save" onclick="window.saved=true">Save</button></form>`;

export const FRAMED = `<p>Tail Number: N650GA</p><iframe src="/frame" width="700" height="300"></iframe>`;
