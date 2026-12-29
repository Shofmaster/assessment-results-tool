# Chrome Web Store listing: AeroGap side window

Text to paste into the Chrome Web Store dashboard, and what is still needed. Build the zip with `npm run package:extension`. If the extension changes what it reads or sends, update this page, `extension/README.md` and section 5 of the privacy policy (`src/legal/legalContent.ts`) together.

## Before submitting

- [ ] Someone with authority approves section 5 of the privacy policy, and it is live at https://www.aerogaptechnologies.com/privacy.
- [ ] The extension has been tried on a real maintenance system, with the vendor's agreement.
- [ ] Developer account created and its contact email verified.
- [ ] At least one screenshot, 1280x800, square corners. Use made-up aircraft and records, and a page that is not a vendor's own screen unless they agree.
- [ ] Optional but recommended: small promotional image, 440x280.
- [ ] A test account for the reviewer, because AeroGap needs a sign-in. Enter it only in the dashboard's test instructions, never in this repository.

## Store listing

**Name:** AeroGap side window

**Summary:** comes from `description` in `extension/manifest.json`.

**Category:** Workflow & Planning

**Language:** English

**Description:**

> Open AeroGap beside your aircraft maintenance software.
>
> AeroGap side window is for repair shops and maintenance teams that use AeroGap. Click its button on a work order, squawk or due list, and AeroGap opens in its own window beside the page.
>
> You can:
> • Ask about the record, or the lists on the page, and check your own manuals in the same window
> • Look up a task without losing your place
> • Bring AeroGap's due items and aircraft times up to date from the page
> • Draft a write-up, review it, and put the approved text into the open form
>
> It never saves, submits or signs a record. You review every value first, and you save it yourself. It does not offer to fill password, signature, certificate or approval fields, and it will not fill a page labelled with a different aircraft.
>
> It can read a page only after you click its button on that tab, and until that tab moves to another site.
>
> You need an AeroGap account. When you click the button, ask a question or draft entries, what it reads is sent to AeroGap's AI provider to produce the result. Check the approved manual before doing the work. AeroGap does not make airworthiness decisions.
>
> AeroGap is not affiliated with or endorsed by any maintenance software vendor. Check that your vendor's terms allow it.

## Privacy practices

**Single purpose:**

> Opens AeroGap beside the user's aircraft maintenance software, so they can ask about the record on screen, keep AeroGap's copy of it current, and fill in entries they have approved.

**Permission justifications:**

| Permission | Why |
| --- | --- |
| `activeTab` | Gives access to the maintenance page only when the user clicks the extension's button on it. The extension asks for no standing access to other sites. |
| `scripting` | Runs the extension's own packaged code in that tab to read the form and lists, to look up a task the user asked about, and to type values the user approved. |
| `storage` | Remembers where the user put the side window and, for the browser session, which tabs belong to it. |
| `idle` | Checks whether someone is using the computer, so AeroGap does not sign them out while they work in the maintenance software. Only a yes or no is passed to AeroGap. |
| Site access: `www.aerogaptechnologies.com` | A content script on AeroGap's own site tells it that the extension is installed, its ID and its version. |

**Remote code:** No. All code is in the package.

**Data collected** (a recommendation, to be confirmed by whoever signs the certification):

- **Website content:** yes. Form fields, highlighted text and list rows from the page the user clicked on.
- **Personally identifiable information:** yes. Highlighted or typed text can include names.
- **Web history:** the title and address of the page being read are passed to AeroGap, but no list of visited pages is kept. Check the dashboard's definition before answering.
- **User activity:** no clicks, keystrokes or mouse movement. The `idle` check gives only a yes or no. Check the dashboard's definition before answering.
- **Health, financial, authentication, personal communications, location:** not collected on purpose. Password fields are never read.

**Certifications:** the data is not sold, is not used for anything unrelated to the single purpose, and is not used for creditworthiness or lending.

**Privacy policy:** https://www.aerogaptechnologies.com/privacy

## Notes for the reviewer

> 1. Sign in at https://www.aerogaptechnologies.com with the test account and choose the sample project.
> 2. Open any page with a form or table in another tab and click the extension's button. AeroGap opens beside it and reads the page.
> 3. In the side window, ask a question about the page. To see filling, choose Fill in, review the draft and approve it. Nothing is saved until you save it on the page yourself.
