# AeroGap side window

A Chrome or Edge extension that opens AeroGap in a movable window, about a quarter of the screen wide, beside the shop's maintenance software.

## What it can do

- Read the page you are on when you click its button, and again when you tap **Read page** or **Draft entries**.
- Type values you have reviewed into ordinary fields.

It cannot click, save, submit or sign; `page.js` has no code that does. It never offers password, signature, certificate, approval, status or return-to-service fields. It refuses to fill a page that does not show the aircraft you are working on.

It has no standing access to any site. Clicking the button grants that one tab, until it moves to another site.

## Try it

1. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
2. Choose **Load unpacked** and pick this folder.
3. For a local AeroGap, open the extension's **Options** and choose `localhost:5173`.
4. Open your maintenance software and click the AeroGap button.

## Limits

- Page text is sent to the AI provider to be read. Check your maintenance vendor's terms before using it on live records.
- Rich-text editors, checkboxes and frames from another site are not filled.
- Self-hosted AeroGap addresses must be added to `externally_connectable` in `manifest.json` and to `config.js`.
