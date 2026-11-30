# Cycle Coach

**A mobile-first, local-first strength-training companion built with React.**

Cycle Coach helps users follow a structured training system without turning each workout into manual planning, scattered notes, or guesswork. It brings prescribed training, contextual guidance, set-by-set logging, and continuity across cycles into one guided workflow.

Unlike a free-form workout tracker, it starts with two predefined plans — **Bulk Pro** and **Cut Pro** — and preserves their training order while allowing users to adapt the calendar to real life.

> Clarity during the workout. Continuity across the cycle.

[Open the live app](https://training-app-mvp.web.app/) · [v0.6.0 release](https://github.com/aleksandar-todorovic-dev/training-app/releases/tag/v0.6.0) · [Active development branch](https://github.com/aleksandar-todorovic-dev/training-app/tree/feat/structured-advanced-method-logging)

## Project status

_Development snapshot: November 30, 2026._

| Track | Status |
| --- | --- |
| **Live app** | Free **v0.6.0 — Limited Public Preview**, including the November 1 workout-progress clarity update. |
| **Default branch (`main`)** | Released MVP source plus subsequent maintenance; V1 workout storage. |
| **Active development** | English / Serbian Latin localization, V2 persistence and recovery, and ten structured advanced-method protocols implemented on the [feature branch](https://github.com/aleksandar-todorovic-dev/training-app/tree/feat/structured-advanced-method-logging). |
| **Next release** | In quality and stabilization review. No new version, merge or production deployment announced. |

The new capabilities described under [Active development](#active-development) are **not yet part of the live preview or the default branch**. Implementation completion is distinct from release readiness.

## Overview

The product addresses two connected problems: knowing how to execute the current workout and knowing how to continue the program after it.

- **Bulk Pro** focuses on productive strength-training progression through repeatable workload and cycle-to-cycle continuity.
- **Cut Pro** organizes training around maintaining productive work while managing fatigue during a cut.

Both plans share one application architecture, but differ in exercise selection, day emphasis, workload distribution, and progression guidance.

The program uses six ordered training sessions in a nine-day rhythm:

```text
D1 → D2 → Rest
D3 → D4 → Rest
D5 → D6 → Rest
```

The rest days describe the intended training rhythm, not an enforced calendar. When a workout is moved or interrupted, users continue from the next planned training day. They do not need to rebuild the week or pretend that unfinished work was performed.

> The calendar can move. The training order stays clear.

## Screenshots

Real production screens from the v0.6.0 Limited Public Preview, captured in October 2026 using isolated demonstration progress. The gallery shows the **Cold Performance / Structured Coaching** visual direction, not the unreleased advanced-method interface. Each full image is 780 × 1688 pixels (390 × 844 CSS viewport, DPR 2). Select a thumbnail to view the original.

<p align="center">
   <a href="docs/screenshots/home.png"><img src="docs/screenshots/thumbs/home.png" alt="Cycle Coach home with four training benefits and plan selection" width="230" /></a>
   <a href="docs/screenshots/plan-overview.png"><img src="docs/screenshots/thumbs/plan-overview.png" alt="Bulk Pro overview with Cycle 2 progress and the plan contract" width="230" /></a>
   <a href="docs/screenshots/cycle-dashboard.png"><img src="docs/screenshots/thumbs/cycle-dashboard.png" alt="Bulk Pro Cycle 2 dashboard with 3 of 6 days closed and D4 current" width="230" /></a>
</p>

<p align="center">
   <a href="docs/screenshots/day-screen.png"><img src="docs/screenshots/thumbs/day-screen.png" alt="D4 Shoulders and Arms Light with the next exercise and workout sequence" width="230" /></a>
   <a href="docs/screenshots/exercise-logging.png"><img src="docs/screenshots/thumbs/exercise-logging.png" alt="Standing Overhead Press logging with two performed sets and previous values" width="230" /></a>
   <a href="docs/screenshots/core-workflow.png"><img src="docs/screenshots/thumbs/core-workflow.png" alt="D4 Core B support work with Hanging Knee Raise instructions and logged sets" width="230" /></a>
</p>

<p align="center">
   <a href="docs/screenshots/guide.png"><img src="docs/screenshots/thumbs/guide.png" alt="Bulk Pro Guide explaining progression and practical training rules" width="230" /></a>
   <a href="docs/screenshots/end-cycle.png"><img src="docs/screenshots/thumbs/end-cycle.png" alt="Completed Cycle 2 recap with 52 logged exercises, two partial days, and three Core blocks" width="230" /></a>
</p>

## Contents

- [Core features](#core-features)
- [Active development](#active-development)
- [Application flow](#application-flow)
- [Technical architecture](#technical-architecture)
- [Persistence and data integrity](#persistence-and-data-integrity)
- [UI and UX](#ui-and-ux)
- [Technology and project structure](#technology-and-project-structure)
- [Running locally](#running-locally)
- [Testing and delivery](#testing-and-delivery)
- [Privacy, safety and limitations](#privacy-safety-and-limitations)
- [Roadmap](#roadmap)
- [Engineering highlights](#engineering-highlights)
- [License](#license)

## Core features

These are the capabilities of the released training system, before the feature-branch additions described in the next section.

### Guided workout execution

- Plan selection, independent progress per plan, cycle dashboard and ordered training days.
- Exercise prescriptions, set and repetition targets, RIR (reps in reserve), tempo, rest, progression guidance and contextual cues.
- Day-specific warm-up guidance, exercise help and a deeper plan guide, available without leaving the training system.
- A clear current action and next meaningful step, with a cycle recap derived from recorded progress.

### Main exercise and Core logging

Main exercises use prescribed set rows with weight, reps, RIR and an explicit performed-set checkbox. Separate Core blocks support reps-based or timed work, optional load tracking and their own completion records.

Core work is tracked separately from main exercise completion. Users can also return to assigned Core work after intentionally finishing its day, within the current cycle.

### Honest partial completion

Entering numbers is not the same as performing a set. Closing an exercise is not the same as completing every prescribed set. Finishing a day is an intentional decision to continue the cycle, not a claim that all work was completed.

Full, partial and even empty training days can be closed intentionally. Main sets performed, fully completed exercises and Core work are presented separately, including in the improved November 1 progress summaries.

### Previous-value continuity

Previously performed sets provide useful values for subsequent cycles. The released implementation carries values forward field by field from eligible performed sets; unchecked edits are retained in history but are not carry-over candidates. Completion flags and closure dates are not carried forward.

The next release will review this reference model for consistent source provenance across ordinary, Core and advanced-method records. A final replacement behavior has not yet been chosen.

### Education in context

Training information follows a progressive-disclosure hierarchy: essential targets remain visible, short cues appear where relevant, and deeper explanations are available on demand. The content includes training-system logic, RIR, tempo, rest, progression, fatigue management, warm-up and advanced-technique explanations.

This is general training guidance, not individualized coaching or medical advice.

## Active development

The branch [`feat/structured-advanced-method-logging`](https://github.com/aleksandar-todorovic-dev/training-app/tree/feat/structured-advanced-method-logging) extends the existing training system in three areas. The application remains local-first, uses the same plans and cycle model, and has no new backend or runtime dependency requirements for these additions.

### English and Serbian Latin localization

The feature branch adds English (`en`, default) and Serbian Latin (`sr-Latn`) localization across the training workflow, guides, contextual help and public information.

- A shared language selector updates the current screen without recreating workout state.
- Translation catalogs, named interpolation and locale-aware plural forms are kept separate from the training data model.
- HTML language and route-specific document metadata follow the selected locale.
- Language preference is stored independently of workout progress and the safety acknowledgement.
- Route identifiers, exercise IDs, action names and persisted data remain language-independent.

The implementation uses React context and `Intl.PluralRules`, without a new localization dependency. See the [localization coverage and QA document on the development branch](https://github.com/aleksandar-todorovic-dev/training-app/blob/74e8ba394a99ca70e8901af407c291016cb6c0cc/docs/audits/localization-coverage-and-qa.md).

### Structured advanced-method logging

The released app explains advanced training techniques through educational content. The development branch adds structured logging for selected protocols rather than treating their additional work as free-text notes or ordinary extra sets.

Ten exercise-specific protocols across six method types are implemented for newly started **Bulk Pro** cycles:

| Method type | Exercise / training day |
| --- | --- |
| Rest-pause | Incline Dumbbell Press (D1); Face-away Cable Curl (D4) |
| Iso-stretch | Cable Stretch Fly (D1) |
| Cluster | Assisted Pull-up (D5), both prescribed main sets |
| Dropset | Overhead Rope Extension (D1); Leg Extension (D3); Machine Lateral Raise (D4); Leg Press Calf Raise (D6) |
| Mechanical set | Preacher Curl (D6) |
| Mechanical dropset | Standard-to-knee Push-up continuation (D5) |

This results in **10 cycle bindings and 11 applicable main-set positions**. Cut Pro currently has no active structured-method bindings. Previously started cycles keep their own binding snapshots; a legacy cycle is not automatically upgraded to a newly introduced protocol.

The implementation distinguishes the prescribed base set from the optional method attempt:

- Actual recorded reps, load, rest or duration use fields appropriate to the method rather than one generic form.
- Cluster records can distinguish an unrecorded assistance value from explicitly confirmed or separately entered machine assistance.
- Dropsets support an intentional finish after one, two or three recorded drops. A completed attempt does not have to use every planned drop.
- Mechanical methods record the continuation with its own movement or grip semantics, including reps-only bodyweight work where appropriate.
- Skip / resume preserves committed method evidence; blank and explicit zero remain distinct. Unsaved drafts are not guaranteed to survive a reload.
- Method execution status is independent of the base set's `isDone`, target attainment, ordinary set counts and Core progress.
- Previous method attempts are selected as one compatible, confirmed historical record, with source-cycle context. Method values are not automatically prefilled.

The UI uses three specialized panel components for different protocol families, integrated into applicable exercise rows. Existing training targets, Core accounting and cycle progression remain separate from method metrics.

### Versioned protocol identity and compatibility

Each method definition has a stable identity and revision. An explicit activation map determines which protocols a new cycle receives. At cycle start, the application captures a binding containing the definition identity, revision, day and prescribed set count for each eligible exercise.

The resolver distinguishes a known binding from an unbound, unknown or invalid one. It checks ownership and applicable rows before enabling structured logging. The method reducer also checks the intended cycle identity, including its start timestamp, and validates the requested change instead of accepting an arbitrary replacement log.

This protects the meaning of earlier attempts as the catalog evolves. It is **not** a complete immutable snapshot of every exercise or training-plan field. Unsupported revisions are retained without granting method-editing access.

Relevant implementation: [definitions](https://github.com/aleksandar-todorovic-dev/training-app/blob/74e8ba394a99ca70e8901af407c291016cb6c0cc/src/data/advancedMethods/definitions.js), [binding resolution](https://github.com/aleksandar-todorovic-dev/training-app/blob/74e8ba394a99ca70e8901af407c291016cb6c0cc/src/utils/runtime/advancedMethodContextHelpers.js), and [runtime reducer](https://github.com/aleksandar-todorovic-dev/training-app/blob/74e8ba394a99ca70e8901af407c291016cb6c0cc/src/state/appReducer.js).

### V2 persistence and recovery

The feature branch also introduces a new persistence boundary designed to preserve historical records during schema evolution, unsupported data and interrupted storage operations. See [Persistence and data integrity](#persistence-and-data-integrity) for the V1/V2 distinction and recovery behavior.

These three feature areas are implemented and under integrated review. They are not a claim of a fully stabilized or release-approved product.

## Application flow

```text
Home → Plan Overview → Cycle Dashboard → Day
                                          ├─ Warm-up / Help
                                          ├─ Exercise logging
                                          ├─ Core logging
                                          └─ Finish Day
                                                ↓
                                         Next training day
                                                ↓
                                         End Cycle recap
                                                ↓
                                         Start next cycle
```

The router supports:

| Route | Purpose |
| --- | --- |
| `/` | Product entry and plan selection |
| `/plan/:planId` | Plan context; start, continue or review a cycle |
| `/plan/:planId/cycle` | Cycle dashboard |
| `/plan/:planId/day/:dayId` | Day overview and workout sequence |
| `/plan/:planId/day/:dayId/exercise/:exerciseId` | Main exercise logging and guidance |
| `/plan/:planId/day/:dayId/core/:coreId` | Assigned Core workflow |
| `/plan/:planId/guide` | Training-system guide |
| `/plan/:planId/end-cycle` | Completed-cycle recap and next-cycle entry |
| `/privacy`, `/preview-terms`, `/fitness-safety`, `/contact` | Public information |
| `*` | Not-found fallback |

Warm-up, contextual help, first-start safety acknowledgement and Finish Day are in-context sheets, rather than separate training routes.

## Technical architecture

Cycle Coach uses React, route-level screens, Context + reducer state management, pure runtime helpers and a separate browser persistence layer.

```text
Static training catalog ──→ Runtime helpers ──→ Guided UI
                                  ↑                 │
                                  │            User actions
                                  │                 ↓
                            App state ←──── Context + reducer
                                  │
                                  ↓
                          Persistence boundary
                                  │
                             localStorage
```

Static content defines what the training program prescribes; runtime state records what the user actually selects, enters, performs or intentionally closes. The reducer owns state transitions; storage I/O is outside the reducer.

### Runtime model

The root state is intentionally small:

```js
{
  selectedPlanId: null,
  progressByPlan: {}
}
```

Each plan has independent cycle progress. Within a plan, numbered cycles contain the current day, day logs, main exercise logs and separate Core block logs. A set holds its actual inputs and performed status. Intentional closure is represented through timestamps at the appropriate level.

On the development branch, a cycle may additionally hold `methodBindings`, and an applicable main set may contain an optional `methodLog`. Neither replaces the ordinary exercise or Core records.

### Domain rules and design contracts

| Concept | Intended meaning |
| --- | --- |
| `prescription` | Human-readable training guidance; never parsed to create set rows |
| `setCount` | Explicit metadata for scaffold creation |
| `isDone` | A performed set, independent of whether fields are filled |
| `closedAt` | Intentional exercise or Core workflow closure |
| `finishedAt` | Intentional closure of a training day, including partial days |
| `completedAt` | Completion of the ordered cycle after its six training days have been closed |
| `logType`, `tracksLoad` | Core-specific recording semantics |
| `methodBindings`, `methodLog` | Development-branch protocol identity and optional attempt data, independent of ordinary completion |

Upcoming days are intended to be read-only previews; rejected routes should not create logs. Legitimately finished days within the current cycle can be edited under the existing product rules. Earlier archived cycles are historical references rather than new editing targets.

These are **product and engineering contracts**, not a claim that every existing mutation path enforces them perfectly. Current stabilization work is aligning UI decisions, reducer validation and lifecycle transitions with those contracts.

## Persistence and data integrity

Workout state remains in browser `localStorage` on both branches. Storage versioning is distinct from the application release version.

### Released V1 model

The live preview and default branch use `training-app:v1:app-state`, a versioned wrapper containing `savedAt` and runtime `state`. The released storage implementation validates the stored shape, hydrates supported data and isolates invalid plan progress. Failed writes surface a persistence notice rather than silently claiming a successful save.

The earlier V1 fallback behavior is not the same as the explicit recovery policy introduced on the development branch.

### Development V2 model

The new persistence session adds `training-app:v2:app-state` and separates structural inspection, migration, write verification, conflict detection and explicit recovery.

| Mechanism | Purpose |
| --- | --- |
| V1 → V2 migration | Preserve the validated legacy content in a V2 wrapper, without retroactively enabling methods or deleting the V1 source during migration |
| Structural inspection | Validate persisted JSON and required record structure while preserving structurally valid unknown extensions |
| Verified writes | Check persisted state before writing and compare the stored bytes after a write |
| Raw-token and storage-event checks | Detect conflicting or stale browser sessions on a best-effort basis |
| Recovery and export | Keep unsafe or unsupported source data available for inspection/export; offer explicit legacy recovery when eligible, with a verified backup of the replaced V2 source |
| Reset marker | Track an interrupted reset and support completion of the operation rather than silently starting a new session |

The storage gate is deliberately separate from domain authorization: a structurally valid record is not necessarily a usable or editable training context. Storage-level conflict checks are **not** an atomic cross-tab transaction or a multi-device synchronization guarantee.

V2 continues to use full-state serialization in localStorage. Long-term history size, storage quota, synchronous write cost and possible persistence alternatives are still being evaluated. No IndexedDB migration or cloud database has been selected.

Relevant implementation: [V2 migration](https://github.com/aleksandar-todorovic-dev/training-app/blob/74e8ba394a99ca70e8901af407c291016cb6c0cc/src/storage/appStateMigration.js) and [persistence session](https://github.com/aleksandar-todorovic-dev/training-app/blob/74e8ba394a99ca70e8901af407c291016cb6c0cc/src/storage/appStateStorage.js).

### Separate local preferences

| Concern | Key | Availability |
| --- | --- | --- |
| Safety acknowledgement | `training-app:v1:safety-acknowledged` | Released |
| Language preference | `training-app:v1:locale` | Development branch |

These settings are independent of workout history. Resetting workout progress does not remove the separate acknowledgement or, where available, language preference. Clearing all site storage removes them along with workout progress.

## UI and UX

The **Cold Performance / Structured Coaching** interface prioritizes calm, focused training execution over feature density.

- Centered mobile-first shell, with a consistent dark visual system and reusable primitives.
- Clear distinctions between active, partial, complete, intentionally closed and upcoming states.
- Compact logging rows, contextual cues and bottom sheets for additional guidance.
- Progressive disclosure: action first, guidance in context, deeper education when requested.
- Targeted keyboard, focus, reduced-motion and accessibility improvements.
- On the development branch, method-specific logging panels and bilingual layouts extend the same workbench rather than creating a separate training flow.

The desktop layout intentionally retains the centered mobile-first shell. Keyboard visibility, scroll behavior, narrow-screen layouts and further interaction refinements remain part of ongoing mobile QA. Current accessibility work is not an exhaustive assistive-technology assessment or formal WCAG certification.

## Technology and project structure

| Area | Technology |
| --- | --- |
| UI and application | React 19, JavaScript / JSX, React Router 7 |
| Styling and interaction | Tailwind CSS 4, Motion, Lucide React |
| State | React Context, reducer, pure JavaScript domain helpers |
| Persistence | Browser localStorage; V1 released, V2 under development |
| Build and quality tooling | Vite 8, ESLint, npm, Node.js native test runner |
| Browser regression testing | Targeted Chrome integration scenarios on the development branch |
| Delivery | GitHub Actions, Firebase Hosting |

The application is a client-side web app. Firebase provides static Hosting; it is not used as a workout database or authentication backend.

```text
src/
  app/                 Router and app-level layout helpers
  components/          Shared UI and feature-specific workflows
  data/                Plans, days, exercises, Core, guides and training help
  pages/               Route-level screens
  state/               Context, actions and reducer
  storage/             Persistence boundaries
  styles/              Visual tokens and motion presets
  utils/runtime/       Domain and runtime helper logic
  i18n/                Locale state, translations and metadata (development)

tests/                 Automated regression tests
docs/screenshots/      Public-preview screenshot assets
.github/workflows/     CI configuration
```

The development branch also contains `src/data/advancedMethods/`, method-specific components and runtime helpers, storage migration/recovery modules, and expanded regression suites.

## Running locally

Use Node.js 22 (matching CI) and npm. The committed lockfile provides the reproducible dependency baseline.

```bash
npm ci
npm run dev
```

The default branch represents the released V1-based application with subsequent maintenance. To inspect the unreleased implementation, check out the linked development branch in a separate checkout or before installing dependencies. Use a separate browser profile or development origin for testing; do not experiment with real training records.

Other commands:

```bash
npm run lint
npm run build
npm run preview
```

Run the automated test suite directly with Node.js (there is no `npm test` script):

```bash
node --test --test-concurrency=1 tests/*.test.js
```

For the development branch's browser suites, an available supported Chrome executable and permission to start a local test server are required. Confirm that the browser scenarios actually ran; missing prerequisites can result in skipped tests. A passing lint/build alone is not equivalent to full regression verification.

## Testing and delivery

### Release and development checkpoints

| Date | Checkpoint | Scope |
| --- | --- | --- |
| 2026-10-02 | [`v0.6.0`](https://github.com/aleksandar-todorovic-dev/training-app/releases/tag/v0.6.0), [`a2af280`](https://github.com/aleksandar-todorovic-dev/training-app/commit/a2af280392be3ef091dd492cc2a595da1a8337c2) | Initial Limited Public Preview; release audit, CI, lint/build, dependency checks, production asset/header verification and browser smoke passed at that checkpoint. |
| 2026-10-28 | [`db9e553`](https://github.com/aleksandar-todorovic-dev/training-app/commit/db9e5530aaeb6e5ba4ab884b844d407b4a21de0a) | Public README and refreshed production screenshot gallery. |
| 2026-11-01 | [PR #27](https://github.com/aleksandar-todorovic-dev/training-app/pull/27), [`406f423`](https://github.com/aleksandar-todorovic-dev/training-app/commit/406f423621626c5079ed9968bdc3d4534cb06685) | Progress presentation improved after external feedback; merged, deployed and targeted production smoke passed. No new tag. |
| 2026-11-01 | [PR #28](https://github.com/aleksandar-todorovic-dev/training-app/pull/28), [`abdc687`](https://github.com/aleksandar-todorovic-dev/training-app/commit/abdc68737833444a7785eaca9341c2c52ae118ef) | Compatible dependency lockfile remediation on main; CI and local verification. No additional production deployment at this checkpoint. |
| 2026-11-27 | [`a0eff5d`](https://github.com/aleksandar-todorovic-dev/training-app/commit/a0eff5dc3939269f0241db76f34c218fa7cef2fd) | All ten structured-method protocols implemented and integrated on the feature branch. |
| 2026-11-27–29 | Technical integration and runtime review | Full suite evidence followed by targeted runtime and browser investigations; findings remain open for correction. |

### Automated verification and engineering review

The November 27 integration audit on `a0eff5d` recorded **386 passing tests, zero failures or skips, including 53 Chrome scenarios** (35 UI, 8 runtime/provider, 10 persistence). Lint and production build passed. Earlier development checkpoints also included targeted physical Android checks. These are recorded results at a specific baseline, not a guarantee covering all devices or future changes.

The November 29 engineering-instructions commit [`74e8ba3`](https://github.com/aleksandar-todorovic-dev/training-app/commit/74e8ba394a99ca70e8901af407c291016cb6c0cc) changes documentation only, not the tested application code. Subsequent read-only runtime investigation recorded 84 domain comparisons and eight targeted desktop Chrome scenarios. Those probes include reproductions of incorrect behavior; they are **not** 92 additional passing regression tests.

The review supports retaining the existing React/reducer architecture while correcting inconsistent mutation authority, lifecycle transitions, runtime-readiness checks and history presentation. Reproduced findings are being prioritized before a broader release. Storage capacity/performance, carry-over provenance, broader regression coverage and mobile UX remain under review.

The GitHub Actions workflow currently installs dependencies and runs lint/build on main pushes and pull requests targeting main. The complete test suite is run separately; adding a reliable CI regression gate is planned.

### Security and build notes

The release checkpoint included Firebase Hosting security headers (CSP, content-type protection, frame restrictions, referrer policy and restricted geolocation/camera/microphone permissions). It also included dependency audits. A subsequent November 1 lockfile maintenance check reported zero production-dependency findings and six remaining moderate development-tool findings. These are dated audit results, **not a current security certification or a claim that all later advisories are resolved**. A fresh security and dependency review is required before the next release.

Vite reports a known chunk-size warning in recorded builds. Bundle size and storage/write performance remain candidates for evidence-based improvements.

## Privacy, safety and limitations

The free limited preview is intended for adults (18+) and for evaluating the usefulness of the structured training workflow. It includes [Privacy](https://training-app-mvp.web.app/privacy), [Preview Terms](https://training-app-mvp.web.app/preview-terms), [Fitness & Safety](https://training-app-mvp.web.app/fitness-safety) and [Contact](https://training-app-mvp.web.app/contact) surfaces, plus a separate first-start safety acknowledgement.

- Workout progress is stored in the local browser. Normal Firebase Hosting requests still occur to load the website and static assets.
- There are no accounts, cloud workout database, cloud or multi-device sync, payment flows, ads, application analytics SDKs, marketing pixels or AI coaching.
- Clearing browser/site storage can remove saved progress. The preview does not provide cloud backup. The new recovery/export features are still on the development branch.
- The training plans are predefined. They do not provide adaptive programming, custom exercise selection, individualized recovery assessment or an arbitrary calendar scheduler.
- The product provides general fitness guidance, not medical diagnosis, rehabilitation, treatment or personalized professional coaching.
- PWA installation, a dedicated desktop dashboard and comprehensive cross-browser/device verification are outside the current released MVP.

Contact: `cyclecoach.app@gmail.com`.

The preview is a real product available for limited validation, not a claim of demonstrated product-market fit, long-term retention, clinical effectiveness or readiness for a paid launch.

## Roadmap

| Stage | Status / direction |
| --- | --- |
| Core local-first MVP | Released as v0.6.0 Limited Public Preview; post-release progress clarity update deployed. |
| Localization, V2 persistence, structured methods | Implemented on the development branch; not released. |
| Technical stabilization | Correct confirmed lifecycle and editing inconsistencies, investigate persistence and reference integrity, and strengthen regression gates. |
| Product and training review | Review program coherence, educational content and previous-value continuity decisions. |
| UX and mobile review | Refine workbench interactions, history presentation, narrow layouts and device behavior. |
| Final QA and next release | Integrated regression, migration/recovery, security, accessibility and release-readiness review before a separate release decision. |
| Targeted user validation | Use real feedback and repeated-use evidence to inform future product direction. |

Possible longer-term directions include PWA installation, accounts and sync, controlled exercise substitutions, custom plan building, rest tools, deeper training history, and improved desktop presentation. These are exploration areas, not committed delivery promises. Changes involving personal data, payments, analytics or new training claims require a fresh product and privacy/safety review.

## Engineering highlights

Cycle Coach demonstrates the development of a real, deployable product rather than a collection of isolated UI components.

- **Product modeling:** translating a prescribed training system into a guided stateful workflow, with explicit distinctions between training intent, actual execution and progression.
- **Frontend architecture:** separating static training data, reusable interfaces, pure domain helpers, state transitions and persistence; retaining a small, understandable React architecture as features grow.
- **Domain-specific data modeling:** revisioned method definitions, explicit cycle-level bindings, independent attempt records and compatible historical references rather than encoding complex training semantics in free text.
- **Compatibility and recovery:** designing a V1 → V2 persistence transition, validating input structure, preserving unknown data, and treating recovery and stale-session behavior as first-class concerns.
- **Interaction design:** mobile-first logging, contextual education, bilingual content, partial-work support and protocol-appropriate controls.
- **Evidence-driven engineering:** incremental feature integration, targeted reproduction of defects, automated domain and browser regressions, physical-device checks, review of trade-offs and explicit release boundaries.
- **Delivery:** Git-based feature development, CI, lockfile maintenance, Firebase Hosting, production smoke verification and versioned releases.

The project is independently developed with AI-assisted implementation, investigation and review. Product scope, architectural decisions, acceptance criteria and release decisions remain owner-controlled. Automated review and test results are treated as evidence to examine, not a substitute for engineering judgment or real-user validation.

## License

No open-source license has been selected for Cycle Coach.

This repository is shared for review and portfolio purposes. No open-source license is granted by this repository; third-party dependencies remain governed by their respective licenses.
