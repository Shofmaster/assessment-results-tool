# AeroGap side window

A Chrome or Edge extension that opens AeroGap in a movable window, about a quarter of the screen wide, beside the shop's maintenance software.

## What it can do

- Read the form on the page, the aircraft it is labelled with, and any text you highlight. It does this when you click its button, and again when you ask a question or tap **Read page** or **Draft entries**.
- Answer questions about the open work order or squawk. Short values it may not change, such as status, record number, pick lists and tick boxes, are read for this too, and so are the rows of lists on the page (due lists, work orders, squawks) that bear on your question. Long text in a list, and columns naming who signed or inspected, are left out.
- Look things up to answer a question: type in the software's own search box and press its Go or Search button (or Enter, when it has neither and nothing else is in that form), or click a task number to view it, then return to the tab you were on. Up to three per question, and none while an entry form is open.
- Bring AeroGap's due items and aircraft times up to date from the page, when you click **Update AeroGap's records**. This does not use AI, and only AeroGap's own copy changes.
- Type values you have reviewed into ordinary fields and text boxes with formatting buttons.
- Open software from AeroGap's home screen with the side window beside it. A second click goes back to the same tab.
- Tell AeroGap you are still working while the maintenance page is in front and the computer is in use, so you are not signed out after two hours.

It cannot save, submit or sign. Its only clicks are in `look.js`: a search box's Go or Search button (or Enter), a link whose whole text is the task number asked for, and a tab that was already open. It never offers password, signature, certificate, approval, status or return-to-service fields. It refuses to fill a page labelled with a different aircraft.

It has no standing access to any site except AeroGap's own pages, where it only announces that it is installed. Clicking the button grants that one tab, until it moves to another site. Opening software from the home screen grants nothing: click the button on the record you want read.

## Try it

1. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
2. Choose **Load unpacked** and pick this folder.
3. For a local AeroGap, open the extension's **Options** and choose `localhost:5173`.
4. Open your maintenance software and click the AeroGap button.

## Release it

1. Raise `version` in `manifest.json`, then run `npm run package:extension`. It writes the zip for the Chrome Web Store to `dist-extension/`, without the localhost access and options page that only development needs.
2. Upload the zip. The listing and privacy answers are in `docs/extension-store-listing.md`.
3. After the store approves it, raise `LATEST_EXTENSION` in `src/services/cmp/extensionRelease.ts`, so AeroGap asks people with older copies to update. For the first release, also set `EXTENSION_STORE_URL` there, which turns on the install steps on Home.

Use one copy at a time: remove a copy loaded from this folder before adding the one from the store.

## Test it

`npx playwright test -c playwright.extension.config.ts` loads this extension in Chromium beside made-up pages laid out like common maintenance systems. They are not copies of any vendor's pages, so a real system still has to be tried by hand.

## Limits

- Staying signed in needs the side window open. With it closed, AeroGap signs out after two hours without use.
- After each read, up to 1,000 list rows and the aircraft's times go to the AeroGap window on your computer, to see whether anything changed. They are saved to your AeroGap account only when you click the button.
- The form's contents, highlighted text and, when you ask a question, up to 60 list rows per question are sent to the AI provider. Nothing else on the page is sent to AI.
- A list must be loaded on the page to be read. Rows on its next page are not.
- Do not highlight manual, service bulletin or parts catalogue text. CAMP's terms (Article II, item 10, read December 2026) do not allow excerpts shown in CAMP to be passed to a third party. Use the manuals linked in AeroGap instead.
- Get your maintenance vendor's agreement before using it on live records.
- In MyCMP (CAMP), open a record with **Action > Edit Discrepancy** first. ATA, category and other pick lists stay with you.
- Tick boxes are read but never ticked. Frames from another site are neither read nor filled, and neither are parts of a page built as closed web components.
- Replacing text in a box with formatting buttons drops its bold, lists and so on.
- Self-hosted AeroGap addresses must be added to `externally_connectable` in `manifest.json` and to `config.js`.
