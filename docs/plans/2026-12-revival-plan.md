# AeroGap revival plan (December 2026)

Based on running the app from `main` (b9268ee) on a throwaway local install, not on reading alone.
Each item says how it was established: **[ran]** seen in the running app or a check, **[read]** from code only.
Sizes: S = one small PR, M = one solid PR, L = several PRs.

Security findings are deliberately not detailed here because this repository is public.

## Where it stands

Works [ran]:

- Type checks, lint, 1,220 unit tests, 462 self-host tests and the production builds pass.
- First-account sign-up, and all the main pages with sample data at desktop, tablet and phone widths: no crashes, no sideways scrolling.
- Report Builder produces a real PDF.

Does not work [ran]:

| Problem | Effect |
|---|---|
| `npm run check:audit` fails | CI runs this step, so the next PR should fail. Fixes exist for the affected runtime packages. |
| Moving a project between installs drops manually entered CARs | 4 before, 0 after. Data loss. |
| A new user hits a dead end | "Select a project" → Logbook → "Logbook is turned off". New Project is disabled until a company exists, and nothing says where to create one. |
| "New Project" in the sidebar switcher closes the menu | Project creation from the switcher is impossible. |
| Light mode is unreadable in places | Worst: CARs, Guided Audit, Company Admin. |
| Ask without an AI key | Retries for about 30 seconds before showing "No anthropic API key is configured". |
| Nightly E2E is green but skips every test | Its repo secrets are not set. |

Not tested: real AI output (no key was used), hosted sign-in, Stripe, Google Drive, Avianis, embeddings, the Electron shell and installers.

## Phase 0: make it safe to build on

Do this before the three plans below.

1. **Tenant isolation fixes.** (M) Fixed on this branch with a two-company test suite; not deployed. Remaining decisions are in the private local notes.
2. **Dependency advisories.** (S) convex, react-router, dompurify, ws, cross-spawn.
3. **AI model deadlines.** (S)
   - `convex/auditIntelligenceActions.ts` hardcodes `claude-opus-4-5`, which Anthropic retires on **22 January 2027**. The weekly memory job and its admin button will fail after that. [read]
   - DCT traceability sends `temperature: 0.2` straight to the API (`convex/dctTraceabilityRunner.ts:178`). The app's default model, Opus 5.5, rejects that setting, so runs on the default model should fail today. The web proxy already strips it; this server path bypasses the proxy. [read, needs one run with a key to confirm]
4. **Decide on PR 34** (`fix/sweep-findings-0-6-10`). (S) It fixes the lost CARs, the New Project menu, the report organization name and the desktop version number, and merges cleanly. It was closed on 23 November without merging and no reason is recorded.
5. **Make E2E run.** (M) Run it against a disposable local backend, as this review did, so it needs no hosted secrets. Until then, a skipped run should fail rather than show green.

## Plan A: modernization

| # | Work | Why | Size |
|---|---|---|---|
| A1 | One server-side AI client for `api/`, `convex/` and self-host that owns model choice, parameter rules, retries and refusals | Two of the Phase 0 problems exist because Convex code bypasses the rules in `api/_lib/modelCatalog.ts` | M |
| A2 | Upgrade `@anthropic-ai/sdk` from 0.52, then review the older `temperature` and thinking-budget settings | The 1.x SDK moves to an API version that rejects `temperature` on every model, so A1 comes first | M |
| A3 | Align versions between root and self-host: `openai` 7 vs 4, app version 1.0.0 vs 0.6.10 | The two builds can behave differently | S |
| A4 | Replace hardcoded dark classes with semantic colour tokens (`surface`, `text-primary`, `border`) | About 3,500 dark-style class uses are patched by per-class light overrides in `src/index.css`; this is the cause of the light-mode failures | L |
| A5 | Upgrade Electron from 33 and test the installer | The shell is the part least covered by tests | M |
| A6 | Tailwind 4, Zustand 5 | Low urgency. Do after A4, not before | M |

For A4, go page by page, starting with CARs, Guided Audit and Company Admin, with an automated contrast check per page.

## Plan B: simplification

| # | Work | Why | Size |
|---|---|---|---|
| B1 | Remove 39 tracked log files; archive stale planning docs; rewrite the README | The README describes a local-only Windows app, not the current product | S |
| B2 | Remove 7 unreferenced modules (about 860 lines), after a second check of each | Found with an import-graph script | S |
| B3 | Standard access wrappers for Convex functions (`projectQuery`, `companyMutation`), so a function cannot skip its check | About 450 public functions each do their own checks. The most valuable simplification here | L |
| B4 | Split the largest files: CompanyLibrary (3,054 lines), auditAgents (2,991), Checklists (2,680), SplashPage (2,655), PaperworkReview (2,586) | Split when a feature touches the file, not as one rewrite | L |
| B5 | Replace `any` in the Convex-facing code | PaperworkReview alone has 109 uses; lint reports 2,231 warnings. Block new ones first | L |
| B6 | One shared "no project" empty state | Ten pages carry their own copy with the same broken link | S |
| B7 | Review unbounded `.collect()` queries (332 found) | Only those on growing tables matter: logbook, documents, chunks | M |
| B8 | Decide the product shape: hosted, desktop, server | Three delivery modes multiply testing and release work. Your decision | - |

Likely stale: `fix/prod-readiness-auth-checklists` conflicts with `main`, which already has a Fleet page. Compare, keep anything missing, then retire it.

## Plan C: functionality

| # | Work | Why | Size |
|---|---|---|---|
| C1 | First-run setup: create company → create project → add a document → add an AI key or skip | Today a new user cannot get started without help | M |
| C2 | Fail fast when no AI key is set, and say so on AI features before the click | Configuration errors are treated as temporary outages | S |
| C3 | Search covers CARs, checklists and manuals | Searching "torque" misses a CAR with that word in its title | M |
| C4 | Manuals shared within a company, with roles | Only the owner or staff can open them [read]; repair stations work as teams | M |
| C5 | Usable tablet layout on Home | At 1024 px wide the Ask box text runs vertically | S |
| C6 | Labels on icon-only buttons | 7 on the phone Logbook, 1 in Manual Writer | S |
| C7 | A small evaluation set for AI findings: known documents with known gaps | Audit output quality is the product, and nothing here measures it. Needs a key and has a running cost | L |

## Order

1. Phase 0.
2. C1, C2, B1, B6: small, and every new user sees the result.
3. A1, A2, B3: the foundations that prevent repeats of Phase 0.
4. A4, page by page, with C3 and C4 alongside.
5. B4, B5, A5, A6, C7 as capacity allows.

## Decisions needed

- Why was PR 34 closed, and can its fixes go in?
- Which delivery mode matters most: hosted, desktop or server?
- Should this repository stay public?
- Can pooled findings from all customers feed the shared "Audit Intelligence" memory? The weekly job does this by design today [read]. Customers may not expect it.
