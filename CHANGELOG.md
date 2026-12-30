# Changelog — Aviation Assessment Analyzer

All notable changes to this project are documented here.
Each entry includes the **git commit hash** so you can roll back with:

```bash
# Preview what a rollback would change
git diff <commit-hash> HEAD

# Roll back to a specific commit (keeps changes as uncommitted)
git reset --soft <commit-hash>

# Roll back to a specific commit (discards changes entirely)
git reset --hard <commit-hash>
```

---

## 2026-12-30 — Six fixes from the function tests

### Summary

- **One aircraft, one row.** A tail number already in the project is refused, however it is typed.
  Fleet can now remove an aircraft. One with records is hidden and can be restored; an empty one is
  deleted. Two copies of the same aircraft can be combined, and every record moves across.
- **A due item kept in two sources counts once.** When the sources disagree, the later list wins if
  both number the task; otherwise both show. A plain spreadsheet is no longer taken for CAMP.
- **The write-up stays usable while AI works or fails.** A missing key is reported at once instead of
  after about 32 seconds, the boxes stay open, and Stop ends the wait.
- **A deferral needs an expiry date or a tick for "No expiry date".** The finished squawk shows both
  that and the MEL item.
- **Home sets up a new shop:** name the company, name the project, turn on aircraft and squawks, add
  the first aircraft. Each person sees only what they may do, or who to ask.
- **Form 337 drafts save at any point.** Review, download and print still need the generated text.

## 2026-12-30 — Long lists keep the newest rows, and every open CAR

### Summary

- **Long lists kept the oldest rows.** Once a project passed a list's limit, the newest work quietly
  disappeared: CARs past 200, saved analyses and paperwork reviews past 50, audit simulations past
  100, and roster assignments past 500. Lists now keep the newest rows.
- **Every open CAR shows**, however old, in the CAR list and on the quality dashboard. The
  dashboard's overdue and due-soon CARs were worked out from the oldest 200 only.
- The roster and the dashboard's training counts hold up to 5,000 rows.
- The quality dashboard uses the person's own day, so a CAR due today is not called overdue in
  the evening.

**Deploy:** Convex and the web app can go in either order; nothing in the schema changes.

---

## 2026-12-30 — Guided squawk searches the parts catalogue on its own

### Summary

- The **guided squawk** now searches parts catalogues separately from the other manuals, as Ask
  does, so the maintenance manual cannot crowd them out of the passages it works from.
- The last two **moderate dependency advisories** are cleared. They came from one build-time
  package; the built stylesheet is byte-for-byte the same.
- A **lookup that finds rows already showing** now takes about 2.5 seconds, down from about 9. It
  counts as answered when the list is drawn again or its other rows are taken away. A page that
  shows no sign of answering is still given the full wait.
- Long-list reading was timed again: 5,000 rows read in under 0.2 seconds in every layout tried.
  Tests now hold the split-heading and table-less layouts to the same speed as the others.

## 2026-12-29 — Side window: the right manual pages for the open discrepancy

### Summary

- A question searches the manuals for the **record open now**, not the one read earlier.
- When manual passages are found, the AI is told to **work from them and cite them**. It was still
  told it had not seen the manual.
- **Parts catalogues are searched on their own**, so the maintenance manual cannot crowd them out.
  In a full answer, a part number in the parts list that the manual pages do not show is left out.
- **GV, G-V and Gulfstream V** count as one model, and GV-SP (G550) as a different one.
- The guided squawk no longer searches manuals linked to no aircraft, unless their model or part
  number matches.

---

## 2026-12-29 — The browser extension, ready for the Chrome Web Store

### Summary

- **Side window 0.8.0** has an icon and tells AeroGap its version.
- The side window reads **long lists much faster**: about 0.1 seconds for 2,000 rows, down from up to
  1.8 seconds on made-up test pages.
- Home and the side window say when the extension is **out of date** and how to update it. Before,
  the general warning only caught versions older than 0.3.0.
- Home gives **install steps** once the extension is in the store.
- `npm run package:extension` builds the store version, without localhost access.
- The **privacy policy** covers the extension, and the side window is left out of click tracking and
  session recording.

**Deploy:** web app only. Reload the extension. After the store approves it, set
`EXTENSION_STORE_URL` in `src/services/cmp/extensionRelease.ts`.

---

## 2026-12-17 — Error messages people can read, and edits that can empty a field

### Summary

- **Error messages:** when the server turned something down, the live site showed only a code and
  "Server Error". It now says why, such as "Name is required". Replies from other companies'
  services and setup details stay hidden.
- **Emptying a field on an edit form now sticks.** Before, the old value came back: a CAR's owner
  and due date, a person's title, a training requirement's numbers, an aircraft's year and baseline
  times, the aircraft on a Form 337, review notes, manual groups and Avianis settings.
- Emptying the due date of a training assignment works it out again from the requirement.
- A CAR that is reopened loses its old closing date, so the next closing gets its own.
- **Needs attention on Home** names people whose training or authorization has lapsed or is due in
  the next 30 days.
- Employee count and facility size take numbers only.

**Deploy:** push Convex before the web app. Edits that empty a field fail on the old Convex. Adds one
index, on roster assignments by due date.

---

## 2026-12-17 — The logbook due list works from scanned pages, and waiting on parts

### Summary

- **Logbook due list fixed.** Reading a logbook page worked out inspections, recurring ADs, next
  due dates and parts, and then lost all of them on saving. They are now kept, and annuals and
  transponder, altimeter and ELT checks also reach Coming due on Home and the calendar feed.
  Inspections and checks already in the logbook count too; recurring ADs and parts from pages
  saved before this need those pages read again.
- Only the latest time a job was done counts, so an old annual is not shown as overdue. An annual
  also counts as a 100-hour inspection.
- **Waiting on a part or an answer**: a squawk says what it waits for and when that is expected.
  Home lists it apart from work in hand, and asks about it on the day.
- A squawk shows **who last worked it**, and what **fixed the same thing on other aircraft of the
  same model** in the project.
- The squawk list sorts into open, waiting, deferred and finished, and searches by tail number.
- A logbook entry found in Search opens that entry on the right aircraft.
- **Company profile:** the quality standards, trade compliance and ICAO / IS-BAO cards save; before,
  the server refused them. Emptying a field now sticks, and saving one card no longer wipes what is
  typed in the others.
- **Audit simulations** with the public-use auditor, or with a region chosen, can be saved. Project
  exports carry a simulation's discrepancies, summary and settings.
- Dates no longer show a day early, and something due today is no longer called overdue. File
  names and reports use the local day.

**Deploy:** push Convex before the web app. Saving scanned pages fails on the old Convex.

---

## 2026-12-17 — Shift handover, and search that opens the thing itself

### Summary

- **Hand over shift**, from Home. It lists the squawks still in work (with how far each got),
  new and finished in the last 8 hours to 3 days. Untick what does not matter, add a note, and
  everyone else in the shop sees it on Home until they mark it read. The writer sees who has.
- **Search** finds aircraft by tail or serial number, however it is typed, and finds pages. A
  squawk opens that squawk and a document opens that document, not the Fleet or Library page.
  The arrow keys follow the order on screen.
- Dark mode: the Ask button on Ask an Expert is easier to read.

**Deploy:** push Convex before the web app (a new table and one new index).

---

## 2026-12-17 — What needs attention, on the home screen

### Summary

- **Needs attention** on Home, shown only when something is wrong: aircraft hours that do not
  match, an Avianis sync that failed or stopped, due lists not checked for over a week, and
  squawks finished in AeroGap that Avianis still lists as open at its next sync.
- Logbook files with day-first dates are read correctly, in Records and in the Logbook's CSV
  import. Before, 25/12/2026 was left undated and 03/04/2026 was saved as March 4.
- A guided squawk asks how it ended before wording the write-up, not after.
- Dark mode: main buttons and faint text are easier to read.
- The side window tests (`npm run test:extension`) run on every pull request.

**Deploy:** push Convex before the web app (one more field from an existing query).

---

## 2026-12-17 — Automatic Avianis sync, more trackers, readable light mode

### Summary

- **Avianis can keep itself up to date.** A switch in Settings, off until someone turns it on,
  syncs one project every 6 hours. It turns itself off if that person loses the project.
- **Coming due shows deferrals** by the day they run out. The shared calendar feed leaves them
  out, because anyone with its link can read it.
- **Coming due warns when aircraft hours do not match** between a tracker's due list and
  AeroGap or Avianis, since every "due in" figure depends on them.
- **Records** takes due lists from Traxxall and CORRIDOR as well as CAMP and Veryon, remembers
  the columns chosen for a file, and asks which way round the dates are when the file does not say.
- **Side window 0.7.0** finds more search boxes, fills formatted text boxes, and reads tick boxes.
- **Light mode is readable.** Pale text written for the dark theme turns dark by itself
  (`src/config/inkColors.js`), and boxes to type in are white.

**Deploy:** push Convex before the web app (new functions, one optional field, one index), and
reload the extension.

---

## 2026-12-17 — Fixes from a full test pass

### Summary

- The manuals server dialog opened inside its card, where other cards covered its buttons.
- Due-list import accepts hours and landings with a unit, reads dates
  that carry a time, and refuses dates that do not exist (a day-first date became month 25).
- **Avianis sync** no longer closes open discrepancies when Avianis stops part way, or has more
  pages than one sync reads, and says so. Missing times no longer erase the saved ones.
- **Side window** reads split-header tables and grids with no table tags, no longer sends
  names from split-header lists, offers no mechanic, employee or completion fields, and puts back
  the old value when the page refuses a new one.
- New projects without an organization profile no longer get errors in DCT and Entry Review.

**Deploy:** push Convex before the web app, and reload the extension.

---

## 2026-12-17 — Live records

### Summary

- **Records** (`/records`): for each aircraft, its times, due lists and logbook,
  where they came from and how old they are, with links to where the originals
  are kept (Bluetail, CAMP and so on). The shop's own systems stay official.
- **One place for exports.** Drop several files at once, CSV or Excel. AeroGap
  works out what each is and shows what is new, changed or gone before saving.
  This replaces the import window on the Coming due card.
- **Update from the open page.** The side window reads the due list and times in
  the shop's software and updates AeroGap's copy in one click, without AI.
- **Ask** now includes due items from the shop's tracking system, and the day
  they were last seen there.

### Fixed

- Importing a due list for one aircraft deleted that system's items for every
  other aircraft in the project.
- Importing the same logbook file twice added every entry twice.
- Coming due silently dropped tracker items it could not put a date to. They are
  now listed with what is left, and items past their hours or cycles show as overdue even when
  the aircraft's daily use is not known.

**Deploy:** push Convex before the web app (new functions, optional fields).
The extension is now 0.6.0 and must be reloaded to update from the open page.

---

## 2026-12-17 — Guided squawks, from first check to write-up

### Summary

- **Work a squawk** (`/squawk/new`, `/squawk/:id`, and a **Squawk** tab in the
  side window) in three saved steps: what to check, what was found and done,
  the write-up. Progress is kept on the squawk (`aircraftDiscrepancies.flow`).
- Suggested checks cite the manuals linked to the aircraft or say they are
  general practice. A suggestion with an unsupported figure is dropped.
- The write-up is drafted only from what the mechanic recorded. Figures, part
  numbers and claims of work that are not in their notes are pointed out.
- In the side window, AI chooses the field and AeroGap enters the exact
  write-up. Saving and signing stay with the mechanic.
- Home lists squawks to carry on with; Fleet can add and work squawks.

**Deploy:** push Convex before the web app (new functions, one optional field).

---

## 2026-12-16 — Desktop and self-host 0.6.12: shop home screen, printing, Electron 45

**Branch:** `release/0.6.12`

The security fixes in 0.6.11 are included, so an older install can go straight
to this version.

### Summary

- **Shop home screen** (PR #39), described in the next entry. The desktop app
  opens a shop's software in the computer's own browser.
- **Printing works** (PR #41). Print on the roster, org chart, Form 337 and
  publication chapters opened a blank tab and reported "Popup blocked". It now
  prints from inside the page, in browsers and in the desktop app.
- **Electron 45.7.0** (Chromium 156) replaces Electron 33 in the desktop window.
  Electron 33 no longer gets security fixes. Electron 45 is due to stop getting
  them around 27 April 2027.
- **electron-builder 26.18** replaces 25.1, with `tar` and `semver` held at fixed
  versions through `overrides`. `npm audit` in `selfhost/desktop` reports no high
  or critical advisory. The moderate ones left are all under electron-builder, a
  build tool that is not installed on customer machines.
- **Link manuals folder** opens at the folder already linked. Electron now starts
  every dialog in Downloads unless told otherwise.
- **About > Copy details** handles the clipboard call, which is now asynchronous.
- **Permission checks** that arrive without a window are decided by the requesting
  origin, so only AeroGap's own pages are allowed.
- **Desktop installer** removes `libEGL.dll` and `libGLESv2.dll` left by an older
  shell. Electron no longer ships them.
- **Side window** (PRs #38, #40, #43 and #45): ask about the open work order or
  squawk, read the lists on the page, work through a pasted squawk list, and look
  things up in the maintenance software to answer a question. It says when Chrome
  is still running an older extension.

### Notes

- Existing installs keep their sign-in, linked folder and data.
- The installed desktop program is about 90 MB larger on disk.
- The backend gains the `shopApps` table and the `shopApps` and `shopHome`
  functions. Setup installs them on upgrade. No data migration is needed.
- Build tooling: `vite` 8.3.8, for an advisory about exposed dev servers.

### Known limits

- The side window browser extension connects only to the hosted site, so on a
  self-hosted address the shop's software opens without the side window. The
  address has to be added to its `manifest.json` and `config.js`
  first (see `extension/README.md`).
- Ask with Camera has not been tried with a real phone camera or live AI
  answers.

---

## 2026-12-16 — Shop home screen

### Summary

- **Home** (`/splash`) is now the shop's day: its software, aircraft with open
  squawks, what is coming due, open issues and a question box. Ask an Expert
  moved to `/ask`.
- **Your software** (`shopApps` table) is a list per company of the systems it
  uses, managed by admins and managers. Addresses only, never sign-ins.
- **Extension 0.4.0** opens that software with the side window beside it, and
  keeps AeroGap signed in while someone is working in it. Adds the `idle`
  permission and a script on AeroGap's own pages.
- The menu leads with daily work; Audit starts collapsed.
- **Fixed:** a question sent to Ask from another page was overwritten by the
  saved draft. Shared dialogs were unreadable in light mode.

**Deploy:** push Convex before the web app (new table and functions).

---

## 2026-12-16 — Desktop and self-host 0.6.11: security fixes, Ask with Camera

**Branch:** `release/0.6.11`

**Update every self-hosted server and desktop install.** It matters most for a
server shared by more than one company. The hosted app already has these fixes.

### Summary

- **Company separation** (PR #35). The backend now checks that every record id
  in a request (aircraft, manual revisions, documents, stored files, profiles)
  belongs to the same project or company as the request. Adds six storage
  indexes. No data migration is needed.
- **Manual Writer** suggests previously approved sections from the same company
  only.
- **Bug fixes from the 0.6.10 sweep**, listed in the next entry, ship in this
  version.
- **Ask with Camera** (`/scan`, PR #36). Point a camera at a screen or document:
  it reads the tail or serial, confirms the aircraft, and answers from that
  aircraft's manuals. A photo can be uploaded instead. Needs an AI key.
- **Self-host packages**: `convex` 1.51.2, plus `undici`, `ws`, `proxy-addr`,
  `body-parser`, `qs` and `source-map-js` within their ranges. `npm audit` in
  `selfhost/` reports no advisories.
- **Node 22** (22.24.0) replaces Node 20 in the Windows installer and the Docker
  image. Node 20 no longer gets updates, and the new Convex CLI, which setup
  runs on every install and upgrade, refuses to start on it.
- **App packages**: `convex` 1.51.2, `react-router` 8.5.4, `dompurify` 3.5.1.

### Known limits

- The side window browser extension from PR #36 connects only to the hosted
  site. A self-hosted address has to be added to its `manifest.json` and
  `config.js` first (see `extension/README.md`).
- Ask with Camera has not been tried with a real phone camera or live AI
  answers.
- The desktop window still runs Electron 33, which has open advisories. That
  upgrade is separate work.

---

## 2026-11-09 — Fixes from the 0.6.10 clean-install sweep

### Summary

- **Manually entered CARs survive project bundle import** — the import skipped
  CARs whose source was `manual` or `logbook_compliance` although the export
  carried them, so moving a project between installs (and the hosted → desktop
  mirror) silently dropped them.
- **Report "Organization" is the company** — with no analysis yet, Report
  Builder printed the project name as the organization on the preview, PDF
  and Word cover. It now uses the project's company.
- **Settings > About shows the desktop release** — the desktop build stamped the
  hosted app's version (1.0.0). It now stamps selfhost/package.json, or
  `-AppVersion` when build-staging.ps1 is given one.
- **"New Project" in the company/project dropdown works** — it closed the
  dropdown instead of showing the name field (outside-click check saw a
  detached element).

---

## 2026-11-09 — Desktop 0.6.10: users synced between desktop and hosted

**Branch:** `claude/local-cloud-user-sync-67809c` (PR #32)

### Summary

- **Desktop 0.6.10**: packages the user sync below, on top of 0.6.9 and the
  zod 4 / openai 7 upgrade (PR #33).
- **People, hosted → desktop.** The hosted-account mirror now also copies each
  mirrored company's members to the desktop (`users` rows flagged
  `mirroredFrom`, memberships marked `mirror: { origin, subject }`, removed
  when the member leaves the hosted company). Platform roles are not copied.
- **Same person, two identities.** An approved local account and a hosted
  account with the same email share company memberships, at sign-in, on
  approval and on every sync.
- **People, desktop → hosted.** Desktop-only members of a mirrored company are
  added to the hosted company (existing account) or invited by email (new
  `companyInvites` table, `notifications.sendCompanyInviteEmail`). This only
  happens where the signed-in account is a hosted company admin. An invite is
  accepted when someone signs in with that address and the Clerk token marks it
  verified (`email` + `email_verified` claims).
- Settings → Workspace shows people counts; `selfhost/docs/AUTH.md` has a new
  "Users in both places" section. Core logic: `convex/userSync.ts`.
- Hosted env for invite emails: `RESEND_API_KEY`, `SIGNUP_EMAIL_FROM`, and
  optionally `APP_PUBLIC_URL`.

---

## 2026-11-08 — Desktop 0.6.9 and dependency security updates

**Branch:** `claude/2026-11-02-mobile-pwa`

### Summary

- **Desktop 0.6.9** — packages the phone/PWA branch below for Windows,
  including the Analytics crash fix and the local-account write-loop fix
  (which mainly affected the desktop app).
- **Dependency audit** — new high/critical advisories failed CI's audit gate.
  `npm audit fix` updated `brace-expansion`, `dompurify`, `source-map-js`,
  `undici` and `vite` within their ranges. `zod` moved from 3.25 to 4.6
  (every 3.x is affected by GHSA-mrhx-c7xc-m3w5); its only use,
  `src/services/form337Validation.ts`, needed no changes. `openai@4` declares
  an optional zod 3 peer that `npm ci` enforces, so `package.json` overrides
  it to the app's zod. That peer is used only by `openai/helpers/zod`, which
  this app doesn't import.

---

## 2026-11-02 — Phones: installable app (PWA), mobile layout fixes, five bug fixes

**Branch:** `claude/2026-11-02-mobile-pwa`

### Summary

- **Install to home screen** — `public/manifest.webmanifest`, PNG icons
  (`public/icons/`, `apple-touch-icon.png`) and a small service worker
  (`public/sw.js`): network-first app shell with an offline fallback,
  cache-first for fingerprinted `/assets/*`, never caches `/api`, Convex, Clerk
  or `/config.js`. Registered only on hosted production builds
  (`src/services/pwa.ts`); self-hosted and desktop installs skip it.
  `vercel.json` serves `/sw.js` with `Cache-Control: no-cache`.
- **Mobile layout** — grids without a column template no longer size to their
  widest child (the Quality Command Center ran past the screen edge);
  hover-revealed row actions show on touch screens; inputs are 16px on touch
  so iOS no longer zooms in on focus; safe-area padding for the notch and home
  indicator when installed; Help Center tables scroll; dialogs cap their height
  and scroll when the keyboard is open; Roster's "Add person" scrolls to the
  form it opens.
- **Fix: saved project lost on phones** — the auto-select that restores the
  saved company/project lived in the sidebar switcher, which on phones mounts
  only while the menu is open. Moved to `useActiveProjectAutoSelect`, mounted
  once in the app shell. It also no longer treats "projects still loading" as
  "no projects" (which saved `null` over the selection on every page load).
- **Fix: direct links to /fleet bounced home** — the logbook redirect now waits
  for the entitlement to load (`useLogbookAccess().ready`).
- **Fix: "Something went wrong" followed you to every page** — the route
  `ErrorBoundary` instance is shared across routes; it now clears when the path
  changes.
- **Fix: desktop/local-account write loop** — local `useUser()` returned a new
  object every render, so AuthGate re-ran `users.upsertFromClerk` on every
  render; each write re-rendered. Besides constant writes, other mutations that
  read `users` failed with OCC conflicts. Clerk (hosted) mode was unaffected.
- **Fix: Analytics page crashed (React error #284)** — the "Top Regulation
  References" chart data had a field named `ref`. Recharts copies data fields
  that are valid SVG props onto each bar, `ref` included, so React 19 got a
  string ref and threw. The field is renamed before charting
  (`src/utils/regRefChartData.ts`).

---

## 2026-09-28 — Desktop 0.6.8: today's fixes on top of the 0.6.7 shell

**Branch:** `desktop/integrate-2026-09-28`

### Summary

- **Live Claude model list** — models are loaded from Anthropic's Models API
  (with a bundled fallback); defaults to Claude Opus 5.5 and hides Mythos/Fable
  models. Per-model thinking, effort and temperature rules now come from the
  catalog instead of hardcoded lists.
- **AI proxy fixes and approval-gate hardening** from the entry below.
- **CI / tooling** — nightly E2E job unblocked; read-only Convex CLI commands
  allowed for Claude Code.
- **Desktop 0.6.8** — combines the unreleased 0.6.7 shell fixes with the above.
  (The 0.6.6 bump below was superseded; 0.6.6 and 0.6.7 were already used.)
- **Installer rollback** — `windows/build-desktop.ps1` copies each
  `AeroGapSetup-Desktop-<version>.exe` into `windows/installer-archive/` and
  does not overwrite or delete prior copies on the next build. Reinstall by
  running the older exe. The update feed is unsigned today and refuses
  downgrades when it is signed. See `selfhost/docs/DESKTOP-ROLLBACK.md`.

---

## 2026-09-28 — AI proxy: per-model request fixes and approval-gate hardening (desktop 0.6.6)

**Commit:** `b80bb11`

### Summary

- **Adaptive thinking works again** — the `/api/claude` and `/api/chat` proxies
  dropped `thinking: { type: 'adaptive' }` and `output_config.effort`, so the
  Audit Simulation "adaptive thinking" setting silently ran with no thinking.
  Both are now forwarded on models that support them (Opus 4.6/4.7, Sonnet 4.6).
- **Claude Opus 4.7 no longer fails most features** — Opus 4.7 rejects manual
  thinking budgets and custom `temperature` with a 400. The proxy now rewrites
  budget thinking to adaptive and strips `temperature` for that model.
- **Security: approval gate fails closed on a missing user row** — a signed-in
  identity with no Convex user record was treated as approved, letting a fresh
  sign-up that skipped the app spend the install/platform AI key. It is now a
  403 (not cached).
- **Desktop 0.6.6** — version bump so the next Windows build carries the proxy
  fixes (the self-hosted server bundles `api/`).

---

## 2026-07-22 — Post-review hardening: races, caches, a11y, perf, dead code

**Commit:** `483b959`

### Summary

Four-phase cleanup pass over the recently shipped features:

- **Security** — Drive search caches (extracted doc text, in-memory vector index,
  per-project IO closures) are now cleared on sign-out and when the Drive service
  is swapped, so no user-scoped data survives into the next session.
- **Race fixes** — Ask chat drops stale stream tokens and rolls back the orphaned
  user turn on error; DCT traceability can no longer double-start a paid run;
  GlobalSearch ignores out-of-date content-search responses; Form 337 import marks
  duplicates before saving.
- **Convex** — `aircraftModifications.addBatch` dedupes edges and reports skips;
  cascade deletes use new `by_fromModId` / `by_toModId` / `by_supersededByModId`
  indexes instead of full-table scans.
- **Performance** — Modifications tab subscribes to lightweight document metadata
  (no full extracted text); chat persistence is debounced off the token stream;
  Sidebar no longer double-mounts the project switcher; company-wide search caps
  concurrency and LRU-bounds the session doc-text cache.
- **Accessibility** — GlassModal traps and restores focus; type-to-delete confirm
  dialogs submit on Enter.
- **Consolidation** — PaperworkReview discard and the admin multi-folder upload
  loops use the shared confirm dialog; AdminLibraryTab uploads route through
  `useDocumentUpload` (new `onSaved` hook for publication metadata); folder
  pickers unified in `src/utils/folderPicker.ts` / `pickLocalFiles`.
- **Dead code** — SplashPage `target`/persist/context leftovers removed; unused
  `productIntent` and `chatModel` exports removed; JSON-LD organization name
  aligned to `AeroGap Technologies` (landing + prerender script).

Requires `convex deploy` (schema indexes + `aircraftModifications` changes).
Verified: `tsc` clean, production build passes, 676 unit tests pass.

---

## 2026-07-21 — Ask an Expert: light mode, accessibility, and auto-submit

**Commit:** `1ff4f09` (builds on `69a8843`)

### Summary

Polished the splash "Ask an Expert" surface and the landing entry so the whole
first-run experience reads consistently in both themes and for keyboard/screen-reader
users:

- **Rebrand "Search" → "Ask an Expert"** across the splash page (labels, button,
  toasts, placeholders).
- **Full light-mode theming** for the advanced routing/retrieval panel, chat bubbles,
  and history controls (previously dark-only).
- **Accessibility** — `aria-live` "thinking…/responding…" status on the splash thread
  and `AskPanel`, labeled inputs, `role="alert"` on errors, and a mobile-menu focus
  trap + Escape + scroll-lock on the landing page.
- **Auto-submit** — asking from the global (Ctrl+K) palette now fires the question on
  splash instead of only pre-filling it; the input is disabled while a reply streams.
- **Routing** — landing CTAs and legacy `/login` now go to the canonical `/sign-in`.

Frontend-only — no `convex deploy` required. Verified: `tsc` clean, 676 unit tests +
12 no-auth e2e tests pass.

---

## 2026-07-21 — Sidebar flatten + dialog/upload consolidation + splash/library decomposition

**Commit:** `c50b72d` (tests in `8957cb8`)

### Summary

Structural cleanup landed ahead of the Ask work:

- **Sidebar flattened** into one grouped nav (retired the section dropdown).
- **`ConfirmDialogProvider`** replaced native `confirm()` calls; **`useDocumentUpload`**
  consolidated the Library + Guided Audit upload pipeline.
- **SplashPage decomposed** into `splash/` modules (chat thread, history panel) and
  CompanyLibrary's Drive-scan extracted, cutting file size substantially.
- Test coverage added for splash chat persistence and confirm-dialog behavior.

Frontend-only — no `convex deploy` required.

---

## 2026-07-20 — Library: Drive folder sorting no longer stalls on large folders

**Commit:** `2808808`

### Summary

The "Sorting N files…" pass after linking a Google Drive folder downloaded the
entire file, sequentially, for every file whose name couldn't be classified —
a 10,000-file folder could grind for hours. Now:

- **Skips unpeekable types** — images, zips, and Google-native docs are no
  longer downloaded at all (`resolvePeekKind` in `documentExtractor.ts`).
- **Ranged text peeks** — TXT/CSV/XML fetch only the first 256 KB via an HTTP
  Range request (new `maxBytes` option on `downloadFile`, with full-download
  fallback). PDF/DOCX still need complete bytes (their structure lives at the
  end of the file), so those are gated instead by a 15 MB per-file cap and a
  512 MB per-batch budget, filled smallest-file-first.
- **6-way parallel downloads** (reusing `parallelMap`) with live
  "content check x/N" progress on the toast.
- Files skipped by the caps stay low-confidence and appear in the review modal
  marked "Too large to content-check — needs review".

Frontend-only — no `convex deploy` required.

---

## 2026-07-08 — Audit Prep: one sidebar dropdown + splash readiness card

**Commit:** `d98d665`

### Summary

Made audit prep a single, discoverable flow instead of tools scattered across
five sidebar headings:

- **Sidebar "Audit Prep" dropdown** (Compliance section) — one collapsible,
  workflow-ordered group: Guided Audit (tagged "Start here"), Checklists,
  Paperwork Review, Audit Simulation, CARs & Issues, Report Builder. Each item
  has a one-line hint; the numbered hints read as steps. Open/closed state is
  remembered (localStorage `aerogap_audit_prep_open`), the group auto-expands
  when navigating to any audit route, and the collapsed header still surfaces
  the overdue/due-soon attention dot from its children. Remaining groups
  simplified: Evidence = Entry Review / Library / Revisions, Planning =
  Recurring Schedule, Assessment = Analysis (employee-only); the Reporting
  heading is gone.
- **Splash-page `AuditPrepCard`** — below the search/chat area: "Start Guided
  Audit" CTA plus the five step tools as numbered rows with per-step status
  pills (Overdue items / Due soon / Started / Not started) computed from the
  existing command-center readiness summary (no new backend queries). Hidden
  while the getting-started onboarding card shows; hides pills when no project
  is active; respects per-user feature flags in both themes.

Frontend-only — no `convex deploy` required.

---

## 2026-07-08 — FAA Form 337: official PDF fill, item renumbering, logbook entry, review workflow

**Commit:** `f6c7b34`

### Summary

Full overhaul of the Form 337 page:

- **Official PDF export** — fills the real FAA Form 337 (10/06) fillable PDF
  (shipped at `public/forms/faa-form-337.pdf`) instead of only the drawn
  worksheet: Items 1–8, type/unit X-cells, kind-of-agency + approver-kind keyword
  mapping to the form's checkboxes, printed signature name/date lines, Item 8
  overflow onto continuation sheets with the additional-sheets box checked.
  Verified by unit tests that fill and re-read the shipped template.
- **Official item numbering (1–8)** everywhere — UI labels, generation prompt
  output keys, printable HTML, worksheet PDF (previously used invented blocks 1–10).
- **Missing inputs added** — Item 6 signer name; Item 7 approver kind,
  certificate/designation, approval date (these printed blank before); Item 5
  unit make/model/serial for powerplant/propeller/appliance work.
- **Companion logbook entry** — generation now also drafts the matching 14 CFR
  43.9 maintenance-record entry (persisted on the record; copy buttons).
- **Fill from fleet** — aircraft picker autofills Item 1 from project aircraft assets.
- **Ready-for-review workflow** — status toggle on drafts, badge + quick toggle in
  the saved list.
- **Fixes** — non-blocking W&B / unit-ID warnings, field-mapped JSON edits no
  longer lost while invalid, stray duplicate checkboxes removed from worksheet PDF.

**Deploy note:** requires prod `convex deploy` (new `logbookEntryOutput` field
on `form337Records`).

---

## 2026-07-07 — Manual Writer UX overhaul: editable drafts, upsert saves, approve/export flow

**Commit:** `448cc57`

### Summary

Ease-of-use pass over the Manual Writer page (from a full UI/UX review):

- **Editable output** — generated text renders in a textarea (sans font, word count,
  saved/unsaved indicator) so drafts can be touched up before saving; rewrite mode
  adds a side-by-side **Compare** view (source vs rewritten, rewritten still editable).
- **Stale-output footgun closed** — switching section, manual type, standards, or
  mode clears the output (with a confirm prompt if unsaved), so old text can no
  longer be saved under a different section's title. Clicking a drafted section
  auto-loads its saved content into the editor.
- **Save Draft is an upsert** — patches the existing `manualSections` row instead of
  inserting a duplicate on every save (duplicates used to double sections in the
  DOCX export). Saving over an approved section reverts it to draft.
- **`cfrRefs` finally populated** — `extractCfrRefs()` pulls `§145.211` / "14 CFR
  Part 43" citations from generated text on save; the reg-update checker matches
  section-level refs by part prefix, and the export appendix gets real data.
- **Approve in the toolbar** + **Export DOCX always visible** (disabled with a
  tooltip until a section is approved).
- **Interview modal** — static questions appear instantly while tailored ones load,
  Skip/Generate usable during loading, per-section Q&A memory (Regenerate reopens
  prior answers with no API call), X labeled as cancel.
- **Reg-change context is one-shot** — auto-cleared after the generation that
  addresses it and on manual-type change; banner moved to the center panel so it
  can't stay armed invisibly.
- **Progress bar accuracy** (search no longer skews it; custom sections counted) and
  **keyboard accessibility** (section rows are focusable buttons with Enter/Space
  activation and focus rings; larger touch targets on row actions).
- Tests: unit coverage for `extractCfrRefs`; `manual-writer.spec.ts` now asserts
  real UI state instead of always-pass checks.

No backend/schema changes — client + services only; ships with the normal Vercel
deploy on push.

---

## 2026-07-07 — DCT page cost refactor: lazy manual text, normalized matrix payload, UI cleanups

**Commit:** `2eae984` (code, branch `dct-page-improvements`)

### Summary

Cost + UX pass over the DCT Compliance page and the Quality & Compliance hub:

- **Lazy manual-text loading** — the page no longer subscribes to six document queries
  that shipped every manual's full `extractedText` on load. A metadata-only query
  (`dctCompliance.listCorpusDocMeta`) drives the UI; traceability sends doc ids only
  (server loads text), the document check fetches text per-doc at run start
  (`documents.getExtractedTextById`), and the applicability manual corpus is a
  server-truncated query subscribed only while the Settings toggle is on.
- **Normalized `listComparisonsEnriched`** — comparisons + each question/DCT document
  shipped once (previously each DCT file's document row was duplicated onto every
  comparison row), plus a `truncated` flag surfaced as a page banner and a
  "showing first 50 of N" note in the PDF.
- `classifyRow` runs a single pass per row; all derived pools reuse it.
- `getCommandCenterSummary` checklist-run reads capped per status (newest first).
- UI: Findings badge counts open findings only, one cancel-run control, matrix bulk
  actions share a code path and clear the selection after success, PDF handlers toast
  errors, hub prep steps renumber when modules are disabled, scroll-spy nav highlight,
  friendlier empty-state copy, light-theme remaps for `text-white/45`, `/35`, `to-sky-200`.

### ⚠️ Deploy coupling

`listComparisonsEnriched` changed shape (array → normalized object). **The prod
`convex deploy` must ship together with this frontend** — old client ↔ new backend
(or vice versa) breaks the DCT page. The dev deployment (`optimistic-shrimp-96`)
already has the new backend.

---

## 2026-07-06 — DCT applicability now follows the FAA SAS scoping model (fixes "100% applicable")

**Commit:** `6cfce36` (code) — this changelog hash update: see the commit that follows it on `main`.

### Summary

The DCT Compliance applicability heuristic marked essentially every requirement in a
Part 145 DCT corpus **applicable** because a bare part-number match (entity "145" token vs
"145F …" peer-group label) was treated as sufficient. Per the FAA's own SAS model
(8900.1 Vol 10; SAS Acronyms & Definitions: *"peer groups and configuration data …
results in scoped DCTs"*), peer group is only the first gate — which elements apply is
driven by the certificate holder's operating profile (OpSpecs, ratings, functions
performed).

`classifyDctApplicability` (both `src/utils/dctApplicability.ts` and the Convex mirror
`convex/lib/dctApplicability.ts`) now runs four gates:

1. **Peer group** — wrong peer group (121/135/141/142/147 vs 145, or 145G/H
   "outside the U.S." for a domestic-only shop) → `not_applicable`. A match falls through.
2. **Function-level evidence** — active OpSpec paragraph ids (A025, D107, …) or
   authorization phrases matching the DCT text → `applicable`.
3. **Conditional elements** — SMS, line maintenance (D107), contract maintenance,
   hazmat, drug & alcohol, capability list, BASA/EASA, work-away: evidence in the
   profile/opspecs → `applicable`; provably absent (SMS declined, domestic-only vs
   BASA) → `not_applicable`; otherwise → `unsure` (triage pool).
4. **Universal core elements** (housing/facilities, personnel, training, manuals,
   quality control, records…) → `applicable` for every certificate holder in the peer group.
5. Peer-group match with no evidence either way → `unsure` (previously `applicable` —
   the root cause of the symptom).

Also: `buildDctHaystack` now includes each question's FAA `scopingAttribute` (the field
the FAA itself scopes questions with), and the over-broad SMS text match
(`safety risk|safety assurance`, which hit nearly every DCT purpose) is gone.

### Behavior change / action needed

- Stored `applicabilityState` values stamped by the old heuristic (`applicabilitySource:
  "auto"`) are re-stamped the next time applicability re-evaluates: any **Save
  applicability filters** action, or **Matrix tab → Refresh applicability**. Rows the
  user set (`user`) or a traceability run set (`traceability`) are untouched.
- Expect the Applicable count to drop and the Unsure pool to grow — that pool is the
  designed triage surface; traceability runs still include unsure rows by default.
- Requires a `convex deploy` for the server-side mirror (summary metrics + re-stamp
  mutation) to match the client.

### Tests

- Rewrote `src/__tests__/utils/dctApplicability.test.ts` diagnostic suite: the old test
  asserting "a pure 145F corpus shows 100% applicable — this is correct" is replaced by a
  regression test asserting the opposite, plus coverage for peer-group gating, D107 line
  maintenance, SMS present/absent/declined, hazmat, BASA/EASA for domestic shops, and
  universal core elements. Full suite: 65 files / 624 tests green.

---

## 2026-07-01 — Company Library page UI redesign (glass theme, de-AI'd, light IA)

**Commit:** `fc3ed05` (code) — this changelog entry: see the commit that follows it on `main`.

### Summary

Frontend-only visual overhaul + light information-architecture cleanup of the **Company
Library** page. The page kept the navy/sky glass-morphism theme and reuses the existing
`src/components/ui/*` primitives — the goal was to remove the "auto-generated" tells (gradient
clip-text headline, explanatory prose under every heading, six wrapping pill-tabs, a stack of
equal-weight glass cards, giant faded empty-state icons) and give the page real hierarchy.

**No behavior, data-flow, Convex, or feature-flag changes.** All six capabilities (maintenance
manuals, parts catalogs, logbook scans, entity documents, compliance standards, library search)
are preserved. This is a **pure frontend deploy (Vercel)** — no `convex deploy` required.

### Changed

- **Header → toolbar:** solid title + sky icon tile instead of the gradient clip-text headline;
  the three descriptive paragraphs are now `Target:` / `Scope:` chips + a quiet "Manage aircraft
  types" link. Verbose upload/reference/TOC help moved into a "How it works" `GlassModal`.
- **Tabs:** six wrapping pill-tabs replaced by an underline tab strip (new
  `src/components/library/LibraryTabs.tsx`).
- **Upload controls:** the large make/model + upload `GlassCard` collapsed into a slim action
  bar; make/model tags now sit behind a "Tags (optional)" disclosure.
- **Search index tooling** (`RefreshSearchIndexButton` + `SearchCoveragePanel`) relocated from a
  standalone always-open card into the **Search** tab, where indexing belongs.
- **Publication rows:** prominent title, single `·`-separated metadata line, right-aligned index
  status badge, and row actions revealed on hover (always visible on mobile; keyboard-reachable
  via `focus-within`). Denser padding, calmer selection styling.
- **Left rail:** `AircraftScopeTree` + `LibraryFolderTree` get uppercase tracked section labels,
  one shared calm active-row treatment, and hover-revealed folder actions.
- **Accessibility:** bumped `/40`–`/50` body text to `/55`+ per the WCAG note in `src/index.css`.

### Added

- `src/components/library/LibraryTabs.tsx` — stateless underline tab strip.
- `src/components/library/LibraryEmptyState.tsx` — compact empty state (framed icon + one line +
  optional action), replacing the giant faded-glyph pattern.

### Files touched

`src/components/CompanyLibrary.tsx` (M), `src/components/library/AircraftScopeTree.tsx` (M),
`src/components/library/LibraryFolderTree.tsx` (M), plus the two new files above.

### Verification

`npx tsc --noEmit` → exit 0 (zero errors). `npx vite build` → exit 0 (only the pre-existing
>1200 kB chunk-size warning). Live in-browser screenshots were not captured in CI (the sandbox
can't reach the authenticated Library route: Convex unlinked + no Clerk creds).

### Rollback

Frontend-only — reverting restores the previous Library UI with no backend/state implications:

```bash
git revert fc3ed05          # safe: creates an inverse commit, redeploys prior UI via Vercel
# or, to reset main to the state just before this change:
git reset --hard aa96bfb    # parent commit (destructive; force-push required)
```

---

## 2026-06-11 — Ask an Expert (citations + record tools + embedded panels), due-list forecasting with CAMP/Veryon import + iCal, lifecycle timeline, AD/SB watch, reg-change draft loop

**Commits:** `6cc6a6e` (deps fix) → `4c8565b` (reg-change draft loop), 9 commits merged via PR #18.

### Summary

The June 2026 competitive roadmap (vs. Bluetail "Ask Bluetail", CAMP due lists, Web Manuals
compliance libraries), shipped as five features plus a dependency patch. Every feature is behind
a per-user feature flag, and **all Convex schema changes are additive** (three new tables, optional
fields only) — rolling back the frontend alone fully reverts user-visible behavior.

1. **Ask an Expert — verifiable citations (`b95b077`)** — retrieved passages enter the prompt as
   tagged sources `[S1]…[Sn]`; the model cites inline; tags it invents are stripped before render.
   Chips open a source modal with the cited span highlighted via the new `documents.getTextSlice`
   action. Uncited grounded answers get a "treat as general guidance" notice. UI renamed from
   "Ask Agents". Flag: `ask-citations`.
2. **Due-list forecasting (`175d6d6`, `19b3607`)** — CAMP-style overdue/30/60/90 buckets across
   schedule items, recurring logbook entries, and life-limited components, using per-aircraft
   utilization rates (Avianis-derived; manual `estDaily*` overrides). Coming Due card on the
   Quality Command Center; CAMP/Veryon due-list CSV import with reconciliation (±3 days/±5 hr)
   against the native forecast; revocable iCal calendar feed (`api/due-ical.ts`); FleetView
   next-due chips + CSV export. Flag: `due-forecast`.
3. **Ask an Expert — record tools + embedded panels (`ea284aa`, `47b7aeb`)** — five tools
   (aircraft status, logbook search, components, discrepancies, coming-due) answer fleet questions
   from structured data in a bounded 6-call tool-use loop; cited rows deep-link to the owning view.
   Reusable `AskPanel` embedded in Company Library and per-tail in FleetView.
   Flags: `ask-record-tools` (requires `ask-citations`).
4. **Lifecycle timeline (`e3436b1`)** — per-tail reverse-chronological history (logbook entries,
   component installs/removals, discrepancies, Form 337s) grouped by year, lazy-loaded inside
   expanded FleetView aircraft cards.
5. **AD/SB watch (`aa5dc10`)** — web-search discovery of recent FAA ADs per aircraft make/model,
   cross-referenced against logbook AD references ("in logbook" / "no logbook record"), advisory
   review workflow (recorded/dismiss) on the Quality Command Center. Flag: `ad-watch`.
6. **Reg change → draft update (`4c8565b`)** — the Manual Writer reg-update check returns
   structured changes with "Draft update: *section*" buttons that load the change as drafting
   context for generation.
7. **Deps (`6cc6a6e`)** — patches all 16 npm audit vulnerabilities.

### Added

- **Convex tables:** `externalDueItems` (imported tracker due lists), `calendarFeedTokens`
  (revocable iCal capability tokens), `adWatchFindings` (AD watch review queue).
- **Convex fields:** `aircraftAssets.estDailyHours/Cycles/Landings` (optional).
- **Convex functions:** `documents.getTextSlice`, `dueForecast.*`, `externalDueItems.*`,
  `calendarFeed.*`, `askTools.*`, `lifecycle.eventsForAircraft`, `adWatch.*`; shared helpers in
  `convex/_textUtils.ts` (`normalizeText`, `normalizeAdNumber`).
- **API endpoint:** `api/due-ical.ts` (token-authorized calendar feed; fails closed).
- **UI:** `src/components/ask/` (AskPanel, AskMarkdown, AskSourceModal),
  `src/components/dashboard/` (ComingDueCard, DueListImportModal, AdWatchCard),
  `src/components/fleet/LifecycleTimeline.tsx`.
- **Engines/services (unit-tested):** `utils/dueForecast.ts`, `utils/dueListReconcile.ts`,
  `utils/icalFeed.ts`, `utils/dueListCsv.ts`, `utils/lifecycleTimeline.ts`,
  `services/dueListImporter.ts`, `services/askRecordTools.ts`, `services/adWatchService.ts`,
  `services/askContext.ts`, `types/askSources.ts`.
- **Feature flags:** `ask-citations`, `ask-record-tools`, `due-forecast`, `ad-watch`
  (default-on under allowlist semantics; admins can withhold per user — this is the no-deploy
  kill switch).

### Changed

- `SplashPage.tsx` — tagged retrieval context, tool-use loop, citation chips; shared renderer
  extracted to `ask/AskMarkdown.tsx`. Old saved chats load unchanged.
- `FleetView.tsx` — utilization-rates editor, next-due chips, lifecycle timeline section,
  per-tail Ask panel. `CompanyLibrary.tsx` — collapsible Ask panel.
- `ComplianceDashboard.tsx` — Coming Due + AD/SB watch cards.
- `ManualWriter.tsx` / `manualRegUpdateChecker.ts` — structured `RegChange[]` + draft-update flow.
- `documentChunks.search` — returns `chunkId`/`startChar`/`endChar` (additive).
- `claudeProxy.ts` — assistant messages may carry `tool_use` blocks for loop replay.

### Operations (deploy order matters)

1. **Backend first:** `npx convex deploy --yes` → production deployment
   `warmhearted-hamster-274`. Watch for the spend-limit warning (see 2026-06-10 gotcha).
2. **Frontend:** merge PR #18 into `main` → Vercel auto-deploys production.
3. Verification before release: 462 unit tests, `tsc` clean, eslint clean, production build clean;
   dev preview deployed against dev Convex for QA.

### How to verify

1. Splash page → ask a grounded question → citation chips render and open the highlighted span.
2. Quality Command Center → Coming Due card shows buckets; CSV download works; Calendar feed
   button copies a working iCal URL.
3. FleetView → expand an aircraft: utilization rates, next-due chip, Lifecycle timeline,
   "Ask about this aircraft".
4. Quality Command Center → AD/SB watch → Run check → findings appear with logbook cross-ref.
5. Manual Writer → Check for regulation updates → "Draft update" buttons load change context.

### Rollback (undo this release)

- **Instant, no rebuild:** Vercel dashboard → previous production deployment → *Promote to
  Production* (or `npx vercel rollback`). Backend stays — all schema changes are additive and the
  old frontend never calls the new functions, so this alone fully reverts user behavior.
- **Soft kill, no deploy:** Admin → Feature Toggles → disable `ask-citations`,
  `ask-record-tools`, `due-forecast`, `ad-watch` per user.
- **Git:** `git revert -m 1 release-20260611` (the PR #18 merge commit) and push — clean forward
  revert, no force-push. Pre-release anchors: tag `pre-release-20260611` /
  branch `backup/main-pre-release-20260611` (= `d284167`, the prior production HEAD).
- **Convex:** no action needed; new tables (`externalDueItems`, `calendarFeedTokens`,
  `adWatchFindings`) are inert without the new frontend.

---

## 2026-04-16 — Company library + liskov refactor: technical publications, inspection schedule, compliance report; Logbook/Admin/AuditSimulation tab split

**Commits:** `caeccd3` (feature baseline) → `a27a8cf` (liskov refactor reconciled)

### Summary

Two related changes shipped together.

1. **Feature baseline (`caeccd3`)** — introduces the company-library / technical-publications workflow, a recurring inspection schedule, schedule-to-logbook cross-referencing, and a compliance-report PDF. Adds a book-volume field to logbook entries and a semantic "company library" search panel inside the Logbook → Search tab.
2. **Liskov refactor (`a27a8cf`)** — merges the `claude/inspiring-liskov` worktree refactor. `LogbookManagement`, `AdminPanel`, and `AuditSimulation` are split into per-tab components; `types/logbook.ts` becomes a barrel over `aircraftAsset` / `logbookEntry` / `compliance`; new shared utilities (`logbookUtils`, `jsonParsing`) and data modules (`auditAgentDefinitions`, `adminAgentTypes`) are extracted.

The liskov WIP was based on commit `96a7c47`, which was 12 commits behind `main`. Three reconciliations were performed so none of those 12 shipped commits are reverted:

- **`AdminLibraryTab`** keeps the *reindex company documents* action + button from commit `8691e19` (document chunk storage).
- **`auditAgents.ts`** keeps `claude-opus-4-7` in `ADAPTIVE_THINKING_MODELS` from commit `d7d70fa` (SEO/landing release).
- **`LogbookSearchTab`** gets the `bookVolume` filter, the *last 100 hour* NL quick-handle, and the semantic library search panel that originally lived inside `LogbookManagement.tsx`'s search tab.

Intentionally **skipped** from the liskov WIP (would have reverted recent commits):

- `useConvexData.ts` split into domain sub-hook files (5 post-96a7c47 commits added new hooks — op specs, limited ratings, DCT ingest, technical publications — that the refactor did not know about). Main's consolidated `useConvexData.ts` is retained.
- `PaperworkReview.tsx` extraction (would have conflicted with the +1030/-448 rewrite in `d7d70fa`).

### Added

- **Convex:** `convex/technicalPublications.ts`, `convex/publicationSections.ts`, expanded `convex/inspectionSchedule.ts`, `convex/logbookEntries.ts`, `convex/logbookDraftEntries.ts`, `convex/documents.ts`, `convex/documentChunks.ts`, `convex/schema.ts` (+58 lines for new tables / fields).
- **UI routes / pages:** `src/components/CompanyLibrary.tsx` (`/library`), `src/components/TechnicalPublicationViewer.tsx` (`/library/publication/:publicationId`), `src/components/ComplianceReport.tsx` (`/compliance-report`).
- **Services / utilities:** `src/services/manualIngestion.ts`, `src/services/scheduleLogbookCrossRef.ts`, `src/services/complianceReportPdf.ts`, and tests under `src/__tests__/services/`.
- **Types:** `src/types/technicalPublication.ts`; `bookVolume?: string` field on `LogbookEntry`.
- **Hooks:** `useDocument`, `useDocumentFileUrl`, `useTechnicalPublications*`, `usePublicationSections`, `useDocumentChunksSearch`, `useScheduleLogbookCrossRef`.
- **Refactored tab components:** `LogbookDueListTab`, `LogbookEntryReviewTab`, `LogbookFindingsTab`, `LogbookSearchTab`, `LogbookTimelineTab`, `LogbookConfigurationTab`, `LogbooksLibraryTab`, `AdminUsersTab`, `AdminKbTab`, `AdminLibraryTab`, `AdminRefDocsTab`, `AdminTogglesTab`, `AdminAuditorDocsTab`, `SimulationAgentSelector`, `SimulationTranscript`, `DiscardConfirmModal`.

### Changed

- `src/App.tsx` — new routes for `/library`, `/library/publication/:publicationId`, `/compliance-report`; `LibraryManager` lazy-load replaced by `CompanyLibrary`.
- `src/hooks/useFocusViewHeading.ts` — now accepts an `enabled` flag for optional activation.
- `src/components/LibraryManager.tsx`, `src/components/InspectionSchedule.tsx`, `src/services/recurringInspectionExtractor.ts` — small additions supporting the new workflows.
- `convex/_helpers.ts`, `convex/manuals.ts`, `src/services/kbCurrencyChecker.ts`, `src/services/revisionChecker.ts` — liskov cleanups (unchanged in main since `96a7c47`, safe to apply wholesale).

### Operations

- **Before deploy:** back up the prior HEAD — done automatically by this release:
  - Git tag: `pre-liskov-merge-20260416-195554`
  - Backup branch: `backup/main-pre-liskov-20260416-195554`
  - Patch archive: `.backups/main-uncommitted-20260416-195554.patch`, `.backups/liskov-wip-20260416-195554.patch`
- **Convex:** `npm run deploy:convex` (or `npx convex deploy --yes`) — applies new `technicalPublications`, `publicationSections`, `inspectionSchedule` tables/fields.
- **Vercel:** `npx vercel --prod` (or push + auto-deploy) once Convex is live.

### How to verify

1. Open `/library`, upload a maintenance manual PDF → confirm publication appears with `Processing` → `Ready` and section TOC populates.
2. Open `/library/publication/:id` → run *Extract recurring inspections* and confirm schedule items are created.
3. Open `/` (Logbook Management) → Search tab: filter by **All log volumes → engine_1**, type "last 100 hour" and submit, and run a semantic **Search library** query.
4. Open `/compliance-report` with an aircraft selected → download PDF and confirm schedule/logbook cross-refs render.
5. Open `/admin` → Library tab → click **Reindex company documents** (should queue N docs).

### Rollback (undo this release — restores pre-liskov, pre-feature main HEAD)

```bash
git reset --hard pre-liskov-merge-20260416-195554
# Or equivalently:
git reset --hard 58609b7
```

To re-land main's feature baseline but undo only the liskov refactor:

```bash
git reset --hard caeccd3
```

### Files changed

62 files total (30 in feature baseline, 32 in refactor merge). See `git show --stat caeccd3` and `git show --stat a27a8cf`.

---

## 2026-04-16 — DCT Compliance: resilient SAS XML parsing, faster library sync, Convex ingest throughput

**Commit:** `6c3560d`

### Summary

This release tightens **DCT / DRSS SAS XML** parsing for real exports that nest `Question` content deeper than a shallow first-match, speeds **shared reference library → project** sync (fewer Convex round-trips + bounded parallel downloads), and batches Convex reads/writes during DCT ingest. If behavior looks different from the prior build, compare **question counts** and spot-check **Purpose / Objective** text before assuming a regression.

### Fixed / improved

- **`src/services/dctXmlParser.ts`** — Single pass to locate `DCTData`, `DCTSummaryInformation`, and `DCTQuestions`; prefers **direct children** for common blocks (versioning, MLF, assessment/specialty/peer, purpose/objective) with safe fallbacks. **Question** parsing walks the subtree so `Text`, references (`QuestionReferences` / `Reference`), and responses (`QuestionResponses` / `Response`) are gathered even when not where the old “first descendant only” logic expected.
- **`src/components/DctCompliance.tsx`** — **`getSharedReferenceDocumentFileUrlsBatch`** via `fetchSharedReferenceDocumentFileUrlsBatch` (one Convex query for many documents) instead of one URL query per file; **`parallelMap`** for bounded-concurrency fetch/parse. Auto-sync prepares only **changed** references when a baseline signature set exists, and can **finalize metadata only** when nothing needs downloading.
- **Traceability prep** — Resolves extracted text for the document slice with bounded parallelism instead of strictly serial work.
- **`convex/dctCompliance.ts`** — Cascade delete and question/comparison inserts use **`Promise.all`** patterns to reduce sequential awaits (same stored fields; `questionDelta` still reflects `d.questions.length`).
- **`convex/fileActions.ts`** — New **`getSharedReferenceDocumentFileUrlsBatch`** query: same access rules as `getSharedReferenceDocumentFileUrl`, returns `{ documentId, url | null }[]` for deduplicated IDs.
- **`src/hooks/useConvexData.ts`**, **`convex/_generated/api.ts`** — Wiring / generated API for the batch query.

### How to verify (recommended)

1. **Parse smoke test:** Sync or upload a DCT XML you trust; confirm **non-zero questions** and that **Purpose / Objective** (summary) look right in the UI or ingest result.
2. **Regression vs prior build:** Re-sync the same catalog as before this commit. **Higher question counts** can mean the parser is now picking up questions that were previously skipped (correctness fix), not necessarily a bug—spot-check a few rows.
3. **Many shared references:** Run **Sync from reference library** with several XMLs; confirm progress completes and Convex logs show one batch URL query rather than per-file URL spam.
4. **Production Convex:** After `npx convex deploy`, confirm **`fileActions.getSharedReferenceDocumentFileUrlsBatch`** is listed in the deployment.

### Operations

- **`npm run deploy:convex`** (or `npx convex deploy --yes`) so the new query and `dctCompliance` changes are live.

### Rollback (undo only this DCT release)

```bash
git reset --hard d7d70fa
```

### Files changed

~6 files, ~+322 / −155 lines (see `git show --stat 6c3560d`).

---

## 2026-04-16 — Public SEO: sitemap, prerendered pages, landing, Claude model wiring

**Commit:** `d7d70fa`

### Summary

Ships the **static SEO** pipeline (sitemap generation + prerendered HTML for public routes), public **landing / SEO** pages, **Paperwork Review** and **audit agent** updates, and centralized **Claude** model configuration. Already on `main` before the DCT commit above.

### Added

- **`scripts/prerender-seo-pages.mjs`** — Run from `npm run build` after `vite build`; writes prerendered HTML for configured public SEO routes.
- **`scripts/generate-sitemap.mjs`** updates and regenerated **`public/sitemap.xml`**.

### Changed

- **`index.html`**, **`src/components/landing/LandingPage.tsx`**, **`src/components/public/PublicSeoPage.tsx`**, **`src/seo/seoContent.ts`**, **`src/components/PaperworkReview.tsx`**, **`src/services/auditAgents.ts`**
- **`api/claude-models.ts`**, **`src/constants/claude.ts`**, **`package.json`**, **`README.md`**

### How to verify

1. **`npm run build`** — Should print `Prerendered … SEO pages` and exit 0.
2. On the deployed host, open **`/sitemap.xml`** and a few listed public URLs; view source and confirm `<title>` / meta description match `src/seo/seoContent.ts` expectations.

### Rollback (undo SEO + related UI only)

```bash
git reset --hard e8ef532
```

### Files changed

13 files in that commit (`git show --stat d7d70fa`).

---

## 2026-04-02 — Quality Command Center, QM Core presets, CAR webhooks, tenant-scoped shared docs

**Commit:** `ffa67ae`

### Summary

This release targets **Chief Inspector / Quality Manager** workflows: a single readiness hub, clearer **feature packaging** for tenants, optional **outbound CAR lifecycle webhooks**, and **company-scoped shared library documents** so multi-tenant data stays isolated while platform-wide KB remains available.

### Added

- **Quality Command Center** (`src/components/QualityCommandCenter.tsx`, route `/quality-command-center`) — dashboard for the active project: CAR/issue status breakdown, overdue open items, upcoming inspection schedule items (calendar intervals), and roster-oriented snapshot, backed by `convex/qualityDashboard.ts` (`getCommandCenterSummary`).
- **Feature key** `quality-command-center` (`src/config/featureKeys.ts`) with sidebar and nav wiring (`src/components/Sidebar.tsx`, `src/App.tsx`).
- **Company feature presets** — **QM Core** vs **Full platform** (`src/config/featureBundles.ts`): QM Core enables the quality hub, library, paperwork review, analysis, guided audit, CARs/issues, checklists, revisions, report builder, and schedule; it turns off logbook-heavy add-ons (Form 337, manual tools) and audit simulation/analytics unless enabled separately.
- **CAR lifecycle webhooks** — optional per-tenant HTTPS URL and shared secret on `companyFeaturePolicies` (`convex/schema.ts`): `carLifecycleWebhookUrl`, `carLifecycleWebhookSecret`; outbound delivery in `convex/integrations.ts` (`deliverCarWebhook` internal action) with headers `X-AeroGap-Event` and optional `X-AeroGap-Webhook-Secret`.
- **Tenant vs platform shared documents** — optional `companyId` on `sharedAgentDocuments` and `sharedReferenceDocuments` plus `by_companyId` indexes; visibility helper `convex/sharedDocVisibility.ts` (platform docs omit `companyId`; tenant docs require a matching viewer company).
- **`getFeaturePolicyInternal`** (`convex/companies.ts`) for internal webhook and policy reads.

### Changed

- **Admin / company admin** — extended feature policy editing (webhook fields, presets) in `src/components/AdminPanel.tsx` and `src/components/CompanyAdminPanel.tsx`.
- **Library & reviews** — `LibraryManager`, `convex/sharedAgentDocuments.ts`, `convex/sharedReferenceDocuments.ts`, and related queries respect company visibility; `documents.ts`, `fileActions.ts`, `projects.ts`, `auditChecklists.ts`, `entityIssues.ts`, `users.ts` updated for multi-tenant and integration flows.
- **Splash** — `SplashPage.tsx` simplified substantially (fewer lines, leaner authenticated landing).
- **Hooks** — `useConvexData.ts` expanded for new queries and policy/summary needs.
- **Minor nav/copy** — `AuditSimulation`, `Checklists`, `CompanyBrowser`, `EntityIssues`, `GuidedAudit`, `ManualWriter`, `PaperworkReview` touched for consistency with feature gating or routing.

### Operations

- After deploy, run **`npx convex deploy`** (or your usual Convex production deploy) so schema changes and new modules (`qualityDashboard`, `integrations`, policy fields) are applied to the Convex deployment linked to this app.
- Webhooks only fire when a URL is set on the tenant policy; failures are logged server-side (`deliverCarWebhook`).

### Files changed

32 files, +1,084 / −651 lines (excluding this changelog line count adjustment)

---

## 2026-03-25 — Authenticated Splash Page + Unified Search

**Commit:** `7744d45`

### Added
- New authenticated splash route at `/splash` with restored spinning AeroGap logo (`src/components/SplashPage.tsx`)
- Unified splash search entry that supports:
  - Internal app navigation
  - Audit agent discovery
  - Claude API query
  - Web search handoff

### Changed
- Post-login routing now always lands authenticated users on `/splash` (`src/components/AuthGate.tsx`)
- App root and fallback routes now default to splash (`src/App.tsx`)
- Agent cards on splash deep-link into Audit Simulation with preselected agent query params (`/audit?agent=<id>`)
- Audit Simulation now reads URL agent params (`agent` and `agents`) and preselects matching participants (`src/components/AuditSimulation.tsx`)

### Files changed
5 files, +298 / −5 lines

---

## 2026-03-25 — Aerospace Quality Copilot (Landing, Readiness, Trust, KPIs)

**Commit:** `987e878`

### Added
- Public Claude-style entry experience at `/` for unauthenticated visitors (see `src/components/AuthGate.tsx` + `src/components/landing/LandingPage.tsx`)
- In-app readiness checklist + missing-evidence guidance inside `GuidedAudit` before analysis/simulation/review (`src/components/GuidedAudit.tsx`)
- Evidence-segmented findings display in Audit Simulation (“Requirement / Evidence / Gap / Corrective action”) (`src/components/AuditSimulation.tsx`)
- Per-finding human review states and reviewer attribution in Paperwork Review (`Draft`, `Accepted`, `Needs work`) (`src/components/PaperworkReview.tsx`)
- Lightweight KPI/event logging via Convex `productEvents` (`convex/productEvents.ts`) with events:
  - `landing_cta_click`
  - `first_run_complete` (de-duped per actor)
  - `finding_accepted`

### Files changed
10 files, +916 / −7 lines

### Rollback all Mar 25 Copilot changes
```bash
git reset --hard 987e878
```

---

## 2026-03-10 — Audit / Manual Writer Sidebar Switcher

**Commit:** `48f4218`

### Added
- **Section switcher** in Sidebar (`src/components/Sidebar.tsx`) — toggle between Audit and Manual Writer modes directly from the nav

### Files changed
1 file, +79 / −2 lines

---

## 2026-03-10 — Deploy manualSections Schema to Convex

**Commit:** `0ced86f`

### Added
- Convex generated bindings synced for `manualSections` schema (`convex/_generated/api.ts`, `convex/_generated/dataModel.ts`)
- `useConvexData` hook updated with manual sections queries
- `Badge` UI component minor fix (`src/components/ui/Badge.tsx`)

### Files changed
4 files, +202 / −8 lines

---

## 2026-03-10 — Analytics Dashboard, Manual Writer & Report Builder

**Commit:** `195ec3a`

### Added
- **Analytics Dashboard** (`src/components/AnalyticsDashboard.tsx`) — visual metrics across audits
- **Manual Writer** (`src/components/ManualWriter.tsx`, `src/services/manualWriterService.ts`) — AI-assisted manual/procedure drafting
- **Report Builder** (`src/components/ReportBuilder.tsx`, `src/services/masterReportGenerator.ts`) — consolidated audit report generation
- Convex backend functions for analytics (`convex/analytics.ts`) and manual sections (`convex/manualSections.ts`)
- New `useConvexData` hooks for analytics and manual sections

### Enhanced
- **Entity Issues** (`src/components/EntityIssues.tsx`) — major expansion with enhanced issue tracking (541 lines changed)
- Sidebar navigation updated with new menu items
- Schema expanded for analytics and manual section tables

### Files changed
18 files, +3,749 / −56 lines

---

## 2026-03-06 — Live eCFR Lookup for FAA Inspector

**Commit:** `e216399`

### Added
- **eCFR API endpoint** (`api/ecfr.ts`) — live lookup of electronic Code of Federal Regulations
- FAA Inspector agent can now fetch real-time regulatory text via Claude tool-use

### Files changed
3 files, +238 / −5 lines

---

## 2026-03-02 — Audit Intelligence Analyst Agent

**Commit:** `09d6379`

### Added
- **Audit Intelligence Analyst** agent with cross-audit pattern recognition (`src/services/auditAgents.ts`)
- Convex backend actions for audit intelligence (`convex/auditIntelligenceActions.ts`)
- Cron job for periodic pattern analysis (`convex/crons.ts`)
- Cursor skill file for the analyst persona (`.cursor/skills/audit-intelligence-analyst/SKILL.md`)
- Admin Panel controls for the intelligence analyst

### Files changed
9 files, +442 / −5 lines

---

## 2026-02-26 — Recurring Inspection Schedule

**Commits:** `c3fa895` → `5ad7a4e` (4 commits)

### Added
- **Inspection Schedule** component (`src/components/InspectionSchedule.tsx`) — full schedule management UI
- **Recurring Inspection Extractor** service (`src/services/recurringInspectionExtractor.ts`) — AI-driven extraction of inspection intervals from documents
- Convex backend for inspection records (`convex/inspectionSchedule.ts`, schema updates)
- **Export utility** (`src/utils/exportInspectionSchedule.ts`) — CSV/PDF export of schedules
- Cursor skills: Guided Audit (`.cursor/skills/guided-audit/SKILL.md`), Recurring Inspection Scheduler (`.cursor/skills/recurring-inspection-scheduler/SKILL.md`)
- Type definitions (`src/types/inspectionSchedule.ts`)

### Enhanced
- Sortable columns and completion-date second pass in schedule view
- Guided Audit component expanded significantly
- PaperworkReview component refinements

### Rollback all inspection schedule work
```bash
git reset --hard 4fac412
```

### Files changed (across 4 commits)
~20 files, +2,900 lines net

---

## 2026-02-25 — PaperworkReview & Convex Integration Polish

**Commits:** `c5447d3` → `4fac412` (5 commits)

### Added
- Full-app Playwright tests (`tests/app-full.spec.ts`, `tests/utils/app-helpers.ts`)
- Paperwork review agent tests (`tests/paperwork-review-agent.spec.ts`)
- Convex user settings and schema additions

### Enhanced
- **PaperworkReview** component iteratively refined across 5 commits
- `useConvexData` hook expanded with new query helpers
- Audit agents updated with paperwork review capabilities
- Claude API service refactored for better model handling
- UI component styling updates (`index.css`)

### Rollback all Feb 25 changes
```bash
git reset --hard 6e3e648
```

---

## 2026-02-23 — Entity Issues, Skills & Guided Audit

**Commits:** `858c14f` → `6e3e648` (6 commits)

### Added
- **Entity Issues** tracker (`src/components/EntityIssues.tsx`, `convex/entityIssues.ts`)
- **Convex Deploy Walkthrough** (`CONVEX_DEPLOY_WALKTHROUGH.md`)
- Shared Agent Documents Convex functions (`convex/sharedAgentDocuments.ts`)
- **13 Cursor skill files** for all auditor/entity personas:
  AS9100, EASA, FAA, IS-BAO, Safety, SMS Consultant (auditor-side);
  Chief Inspector, DOM, Safety Manager, General Manager, Shop Owner (entity-side)
- Audit simulation button tests (`tests/audit-sim-buttons.spec.ts`)

### Enhanced
- **Audit Simulation** component substantially reworked
- Guided Audit component updates
- `useConvexData` hook expanded for entity issues

### Rollback all Feb 23 changes
```bash
git reset --hard d56b1d3
```

---

## 2026-02-20 — Admin Panel & Audit Simulation Refinements

**Commit:** `d56b1d3`

### Enhanced
- Admin Panel, Audit Simulation, and Page Model Selector consistency fixes
- New Playwright test for audit simulation buttons

---

## 2026-02-19 — Model Selector, Sidebar & Core Refactoring

**Commits:** `06bcf53` → `5cb2ce3` (10 commits)

### Added
- **Page Model Selector** (`src/components/PageModelSelector.tsx`) — choose Claude model per page
- **Claude Models API** (`api/` updates) — backend endpoint for available models
- **Comparison View** updates (`src/components/ComparisonView.tsx`)
- DOCX/PDF report generators updated
- FAA Inspector types expanded (`src/services/faaInspectorTypes.ts`)
- Design audit docs (`docs/DESIGN-AUDIT.md`)
- Playwright test for menu organization (`tests/menu-organization.spec.ts`)

### Fixed
- **New Project button** in audit dropdown (`1ead025`)
- **Reverted document bandwidth changes** — restored full list with extractedText (`06bcf53`)

### Enhanced
- Selected model now used in all Claude call paths (`7c609dd`)
- Sidebar updated with Claude model API integration
- Analysis View, Audit Simulation, Guided Audit, Paperwork Review all updated
- Claude API and proxy service refactored

### Rollback all Feb 19 changes
```bash
git reset --hard c44a441
```

---

## 2026-02-18 — Major Feature Drop: GuidedAudit, PaperworkReview, Document Reviews

**Commits:** `32dc8d6` → `4481701` (3 commits)

### Added
- **Guided Audit** component (`src/components/GuidedAudit.tsx`)
- **Paperwork Review** component (`src/components/PaperworkReview.tsx`)
- Document review system with Convex backend
- Convex schema, backend services, and new features

### Fixed
- Restored `api/chat` dispatch for AI paperwork review — fixed 405 error (`4481701`)
- Reverted broken build from `10e879b` via `32dc8d6`

### Rollback all Feb 18 changes
```bash
git reset --hard 59e196c
```

---

## 2026-02-12 — Quiz Feature (Added & Reverted)

**Commits:** `a936d83` (added) → `59e196c` (reverted)

### Notes
- Quiz feature was added and then immediately reverted in the same session
- No quiz code remains in the codebase

---

## 2026-02-11 — Convex Integration & Admin Panel

**Commit:** `6553e49`

### Enhanced
- Convex integration improvements
- Admin Panel and Sidebar component updates

---

## 2026-02-10 — Startup Fix & Google Drive Integration

**Commits:** `ad11e93`, `3a42b5e`

### Fixed
- **Blank screen on startup** — synced Convex integration (`ad11e93`)

### Added
- Shared Google Drive repository for team collaboration (`3a42b5e`)

---

## 2026-02-09 — Initial Commit

**Commit:** `925acc6`

### Added
- Full Aviation Assessment Analyzer application
- React + TypeScript + Vite frontend
- Convex backend integration
- Claude AI integration for audit analysis
- Core components: Dashboard, Analysis View, Admin Panel, Sidebar, Settings
- Document upload and management
- Audit simulation framework

### Rollback to initial state
```bash
git reset --hard 925acc6
```

---

## Quick Reference — Rollback Targets

| Want to undo...                         | Run this                          |
|-----------------------------------------|-----------------------------------|
| DCT XML / library sync (2026-04-16)     | `git reset --hard d7d70fa`        |
| SEO prerender + landing (2026-04-16)   | `git reset --hard e8ef532`        |
| Quality Command Center / webhooks / QM Core presets | `git reset --hard ffa67ae` |
| Sidebar Audit/Manual Writer switcher    | `git reset --hard 0ced86f`        |
| manualSections Convex schema deploy     | `git reset --hard 195ec3a`        |
| Analytics/Manual Writer/Report Builder  | `git reset --hard e216399`        |
| eCFR Lookup                             | `git reset --hard 09d6379`        |
| Audit Intelligence Analyst              | `git reset --hard 5ad7a4e`        |
| Inspection Schedule (all)               | `git reset --hard 4fac412`        |
| Feb 25 Paperwork/Convex polish          | `git reset --hard 6e3e648`        |
| Feb 23 Entity Issues & Skills           | `git reset --hard d56b1d3`        |
| Feb 19 Model Selector & refactoring     | `git reset --hard c44a441`        |
| Feb 18 GuidedAudit/PaperworkReview      | `git reset --hard 59e196c`        |
| Everything after initial commit         | `git reset --hard 925acc6`        |

> **Tip:** Use `git reset --soft` instead of `--hard` to keep changes staged so you can review before discarding. Use `git stash` before a reset if you have uncommitted work.
