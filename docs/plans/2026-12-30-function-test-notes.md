# Function test notes, 2026-12-30

Commit `f2b2a93`, extension 0.8.0.

## How it was tested

- **App:** a throwaway local copy with a new test account, so no live data was touched. First-run setup was done by hand in Chrome; the rest was scripted in Chromium.
- **Extension:** the real code beside a made-up maintenance page, with the real local app. AI replies were faked.
- **Existing checks:** 1,579 unit tests and 29 extension tests pass. Type-check is clean. Lint has 0 errors and 2,296 warnings.
- **Screens:** 40 in-app addresses opened at 1280, 800 and 375 px wide. None crashed or logged an error.

## Fix first (all six fixed 2026-12-30)

1. **The same tail number can be added twice, and cannot be removed.**
   - Adding N650TT twice gave two identical aircraft. Squawks went to one and the imported due list to the other.
   - The side window then asks "Is this the aircraft?" with two identical choices.
   - Fleet has no delete button. The backend function exists, but no screen uses it.
   - *Change:* refuse a duplicate tail in the project (ignore case and dashes), and add Remove aircraft with a confirmation.
   - `convex/aircraftAssets.ts:73`, `src/hooks/useConvexData.ts:1499`

2. **One due item from two sources is counted twice.**
   - Read from the page as "Other tracker", then imported as "CAMP", the same strut inspection showed as two overdue items on N650TT.
   - It is easy to trigger: a plain spreadsheet with ordinary headings (Tail Number, ATA, Description, Due Date) was guessed to be CAMP.
   - *Change:* match on aircraft, task number and title across sources, and choose "Other" unless the file really identifies CAMP.
   - `src/services/recordFiles.ts:225`, `src/services/dueListImporter.ts:174`

3. **When AI is not available, the mechanic is locked out for about 32 seconds.**
   - "Word it from my notes" disables the corrective action box while it retries five times. The cause here was "no API key", which retrying cannot fix. Ask waits about as long.
   - *Change:* do not retry setup errors, and keep the box usable while AI works.
   - `src/services/claudeProxy.ts:255`, `src/components/squawk/WriteUpStep.tsx`

4. **A squawk can be deferred with no expiry date.**
   - An MEL item is required but the expiry is not, and nothing warns. Home then has no expiry to show. The finished write-up does not show the MEL item either.
   - *Change:* ask for the expiry, or a tick for "no expiry", and show both on the finished squawk.
   - `convex/squawkFlow.ts:176`

5. **A new shop cannot find its way in.**
   - Home says choose a project from the menu. The menu says "Use the project menu", and New Project is disabled because there is no company.
   - Companies says "No companies match your search" and has no create button. The only place to create one is Admin > Companies.
   - Fleet, squawks and records are then off until Company Admin > Logbook enabled is saved. Home does not mention it. New squawk says "Add an aircraft in Fleet first", but Fleet sends you back to Home.
   - *Change:* one first-run card on Home: name the company, name the project, turn on aircraft and squawks, add an aircraft.

6. **Form 337 cannot be saved until AI has generated it.**
   - Save Draft stays disabled, with no reason given, so typed details have nowhere to go if AI is down or the person stops halfway.
   - *Change:* let a draft save at any point.
   - `src/components/Form337.tsx:196`

## Fix next

7. **Admin > Companies breaks in a narrow window (about 800 px).** The name box and Create button overlap the next card, and the page slides sideways. This width matters because the side window shrinks the main one. Logbook tabs are also cut off, and the Settings theme menu sticks out of its card.
8. **Ask says "Google Drive manuals were not searched" to people who never connected Drive.** Show it only when Drive was connected. `src/services/driveSearchIntegration.ts:817`
9. **A saved logbook draft is hard to find.** It appears as "Staged Candidate Entries (1)", collapsed, in Logbooks Library, and the word "draft" is nowhere. Link to it from the finished squawk.
10. **Search misses due items.** "strut" found the squawk, not the overdue strut inspection. From the code, CARs and roster are not searched either. `convex/globalSearch.ts`
11. **A blue box appears around most page titles when a page loads.** It is the keyboard focus outline; hide it on titles. `src/components/ui/PageHeader.tsx`
12. **Ask's "Getting started" is still about compliance audits,** not the shop-floor day.

## Small things

- The button says "Could not duplicate"; the error says "no fault found".
- New Project has no create button, only Enter.
- Side menu names are cut off when narrow: "Recurring Sc...", "Compliance R...".
- "Coming due" says "Nothing due in the next 90 days" even when no records were ever loaded.
- After leaving a handover the form is still filled in, so it could be sent twice.
- Fill in offers the page's own search box ("Task Search") to AI as a field to fill.
- Several boxes have no label for screen readers: Audit Simulation, Checklists, Company Admin, Manual Writer.
- The public home page menu wraps onto two lines at about 800 px.

## Extension results

| Check | Result |
|---|---|
| Home tile opens the software with the side window beside it | Works |
| Reads the aircraft, hours and due list | Works |
| Update AeroGap's records | Works |
| Ask about the page | Works (AI reply faked) |
| Squawk and List tabs open | Works |
| Drafts, fills two fields, then undoes them | Works |
| Never offers Signature or Status, never presses Save | Confirmed |
| Page changed to another aircraft | Refused, nothing filled |
| Maintenance tab closed | Clear message |

**The AeroGap extension in your Chrome is an old copy.** It does not report a version, which 0.8.0 does. Reload it from the `extension` folder at `chrome://extensions`.

## Not tested

- The live site signed in: Chrome was signed out.
- Real AI answers: there is no AI key in the local copy.
- Real MyCMP or CAMP pages, the camera, Google Drive, billing, and uploading manuals.
- A second person: roles, permissions, and reading someone else's handover.
