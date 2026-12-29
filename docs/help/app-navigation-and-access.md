# App Navigation and Access

Primary files:
- `src/App.tsx`
- `src/config/navConfig.ts` (single source of truth for labels, paths, groups)
- `src/components/Sidebar.tsx`
- `src/components/GlobalSearch.tsx`
- `src/components/LogbookRouteGuard.tsx`

## What this area does

This layer controls route rendering, role-gated page visibility, redirects, mobile/desktop navigation shell, and top-level error boundaries.

## Key functions and behavior

- `App()`  
  Main router shell containing headers, sidebar, route table, and lazy page loading.
- `getViewTitle(pathname)` in `navConfig.ts`  
  Maps route paths to header title text (also drives Splash destinations and Ctrl+K jump list).
- `CompanyAdminHomeRoute()`  
  Checks tenant company-management access; renders workspace when eligible and explicit access guidance when not.
- Role/employee conditional routes (`isAdmin`, `isAerogapEmployee`)  
  Protects `/admin`, `/companies`, `/aerogap-dashboard`.
- Company admin/manager route  
  `/company-admin` is available to users with `company_admin` or `company_manager` membership for at least one company.
- Canonical schedule route  
  `/schedule` renders `InspectionSchedule`. Do not deep-link Home/search to `/logbook?tab=schedule` for nav purposes.
- Feature-gated redirects  
  Sidebar redirects disabled feature routes to `/splash` with a toast (see `FEATURE_GATED_ROUTES` in `navConfig.ts`).

## Access model summary

- Public/signed-out routing is handled before this layer by `AuthGate`.
- Authenticated users get full route shell with feature-specific guards.
- `/logbook` is checked by `LogbookRouteGuard`. When the module is off, the page stays put and explains how a company admin or platform admin enables it. It is not redirected to Home. `/fleet` still redirects, with the same enable instructions in the toast. `/logbook/entry-review` stays reachable either way.
- Certain pages only render for admin/staff roles.
- Sidebar shows `Company Admin` when tenant access exists; otherwise direct route shows an access-required state.
- Nav groups default with **Operations** open for first visit; the rest stay collapsed.

## Home and your software

- Home lists the systems the shop uses. Click one to open it. The list is shared by everyone in the company.
- A company admin or manager adds, edits and removes software. Everyone else can open it.
- AeroGap stores only the name and web address. People sign in to each system with their own account.
- With the AeroGap browser extension, software marked **Open AeroGap beside it** opens with the AeroGap side window. Without it, the software opens in a new tab.
- Home and the side window say when the extension is out of date and how to update it.

## Common failure states

- Unauthorized route: user is redirected or route is hidden.
- Unknown route: wildcard sends user to `/splash`.
- Lazy-load error in page component: wrapped `ErrorBoundary` catches view failure.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+K` / `Cmd+K` | Open global search (jump to pages, records, or Ask) |
| `Escape` | Close mobile nav drawer or global search |

## Working a squawk

Start with **New squawk** on Home, **Work it** beside a squawk in Fleet, or the **Squawk** tab in the side window. Everything saves as you type, so you can stop and carry on from Home, Fleet or the side window.

1. **Check.** **Suggest what to check** uses the manuals linked to that aircraft and its own earlier fixes. Each suggestion shows the passage it came from, or says it is general practice. Suggestions with a figure your manuals do not back up are left out. Add your own checks too, and write down what you found at each.
2. **Fix.** Record what you found, what you did, the parts, the manual and revision, and whether it was fixed, could not be duplicated or was deferred.
3. **Write up.** **Word it from my notes** drafts the discrepancy and corrective action from your notes only. AeroGap points out figures, part numbers and common claims, such as a leak check, that are not in your notes. Read it through yourself as well; that check does not catch everything.

In the side window, **Fill in my open page** puts the write-up into the open form, word for word, after you review it. Elsewhere, use **Copy write-up**. AeroGap never saves or signs the record, and never writes a return-to-service statement.

**Finish this squawk** marks it finished in AeroGap only. A squawk that came from Avianis stays open until it is closed there. Tick **Also save as a logbook draft** to add it to the aircraft's staged entries in Logbook. **Reopen** undoes finishing, but leaves that draft in place.

Without an AI key you can still do every step by hand.

## Keeping records current

**Records** shows each aircraft's times, due lists and logbook, where each came from and how old it is. Your own systems keep the official records. AeroGap keeps a dated copy to search, forecast and answer from.

Two ways to update:

- **From a file.** Drop one or more exports on the page, CSV or Excel (`.xlsx`). Check what each file is, its date, and what will change, then save. If the file does not name the aircraft, choose it. When a file is only part of a due list, turn off the option to remove items that are not in it.
- **From your maintenance software.** Open the aircraft's due list, click the AeroGap button in your browser, and choose **Update AeroGap's records** in the side window. It reads only the rows loaded on the page, so nothing is removed for being absent. The button appears only when the page is for the aircraft you chose and something has changed. It needs version 0.6.0 of the extension or newer.

Good to know:

- Older details never replace newer ones.
- Amber means a date is more than 7 days old.
- Importing the same logbook file again adds only entries that are not there yet.
- A due item with only months or hours left, and no date or aircraft total to work from, is kept but has no date. **Coming due** on Home lists these separately, with what is left.
- Aircraft linked to Avianis take their times from Avianis.
- Links to originals are addresses only. Never put a password in one.
