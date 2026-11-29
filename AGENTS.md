# Cycle Coach — Project Instructions

## Product Identity

- Cycle Coach is a mobile-first, local-first strength-training companion built around predefined Bulk Pro and Cut Pro training systems. It makes structured training easy to follow through a clear workout flow, contextual education, fast logging, and continuity across cycles.
- The product combines a stable training order with real-life schedule flexibility. Users can move sessions, rest, or honestly finish partial workouts without rebuilding their training week or losing direction. Prioritize clarity, ease of use, and meaningful progress over feature density.

The calendar can move. The training order stays clear.

## Project Context & Sources of Truth

- Consult relevant sections of the available private Masters for approved contracts and current decisions: `docs/feature-plans/structured-advanced-method-logging.md` and `docs/feature-plans/cycle-coach-quality-and-release-master.md`.
- Use source code, tests, and Git history as evidence of actual implementation, not necessarily correctness. Request additional context when its absence materially affects the reliability of a decision.

## Technical & Product Integrity

- Give particular attention to user data integrity, historical cycles, training-context identity, compatibility, persistence, and data recovery.
- Understand the relationships between prescribed training, actual execution, historical references, and progression, including Main, Core, and advanced-method logging and the boundaries between editable and read-only contexts.
- When working on the UI, consider the mobile-first approach, visual system, accessibility, EN/SR localization, and real workout conditions.
- Treat existing contracts, architecture, and design decisions as a starting point, not immutable solutions. Challenge them when justified; explain the benefits, impact, and risks of material changes and implement them only within the approved scope.

## Development & Verification

- Select project commands and tests according to task scope and risk. Core verification commands are `npm run lint`, `npm run build`, and `node --test --test-concurrency=1 tests/*.test.js`.
- When browser verification is required, confirm that relevant scenarios actually ran. Distinguish desktop browser testing, mobile emulation, and physical-device testing.

## Project Workflow

- Communicate in Serbian; use English for code, file names, technical identifiers, comments, and commit messages. Run commands or edit files only as needed for work the user explicitly authorizes. Carry out those steps independently and avoid unrelated changes. Read-only work does not authorize implementation; scope expansion and dependency changes require approval.
- The owner maintains the private Masters. Do not edit them without approval or include them in Git staging or public output.
- Follow the applicable working protocol in the Quality Master (§3), including its required baseline checks, when available. For substantial audits and acceptance checkpoints, also verify the agreed protected files. Preserve durable evidence outside the repository at the agreed location, normally `~/cycle-coach-audits/`.
- An authorized implementation includes proportionate in-scope verification unless the user limits it. The owner decides acceptance. State-changing Git operations, deployments, and releases require separate authorization.
