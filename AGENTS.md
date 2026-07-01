# Agent Instructions

These instructions apply to the entire repository.

## Required Orientation

Before planning, editing, or running broad commands:

1. Read `.agents/summary.md` for the product intent, architecture, data contract, and known limitations.
2. Read `.agents/log.md` for recent work, verification history, and unresolved follow-ups.
3. Read `.agents/readme.md` for the repository workflow.
4. Read `Spec.md` when it exists and follow the task-specification workflow below.
5. Inspect the relevant source files and current `git status` before making changes.

If the documentation conflicts with the implementation, do not silently choose one. Identify the conflict, investigate the relevant source of truth, and record the resolution in `.agents/log.md`.

## Task Specification Workflow

Before planning or implementing the current task, maintain a repository-root `Spec.md` as the active AI task specification.

1. If `Spec.md` exists, read it by default and compare it with the current user request, repository state, and relevant implementation.
2. If it describes a completed task or no longer matches the current task or directory state, replace it for the current task when the task is substantial or benefits from written acceptance criteria. Do not carry stale requirements or evaluation criteria into new work.
3. For routine or narrowly scoped tasks, the user's current request can be treated as the active specification. You may update `Spec.md` after implementation to record the completed task, but do not block on a separate specification interview.
4. If no current `Spec.md` exists and the task is substantial, create one interactively with the user before implementation:
   - Interview the user to identify the task goal, intended outcome, constraints, and boundaries.
   - Bias toward smaller, compartmentalized specifications that can be implemented and verified independently.
   - Record the key decisions and require the user to verify them explicitly so important assumptions are not missed.
5. Include a verification layer in every substantial-task `Spec.md`:
   - Define precise, observable evaluation criteria for a high-quality final product, including relevant functional behavior, failure cases, tests, and manual checks.
   - Ask the user to verify the key evaluation criteria explicitly and confirm that they match the user's desired quality metrics.
6. Do not begin implementation for substantial tasks until the user has explicitly confirmed the goal, key decisions, and key evaluation criteria recorded in `Spec.md`. For routine scoped tasks, the user's direct request is sufficient confirmation.

Keep `Spec.md` scoped to the active task. It is not a chronological log or a substitute for durable architecture documentation in `.agents/summary.md`.

Creating, updating, replacing, or removing `Spec.md` is routine task-specification maintenance and does not require user approval by itself. The required user confirmation applies to the goal, key decisions, and evaluation criteria for substantial tasks, not to permission to edit the file.

## General Working Rules

- Stay within the documented architecture and existing boundaries.
- Do not invent new systems or change source-of-truth design decisions unless the task explicitly asks for it.
- Preserve unrelated local changes. Never discard, overwrite, or reformat work outside the requested scope.
- Follow established project patterns, best practices, naming, and directory structure.
- Prefer the smallest coherent change set that fully solves the task.
- Read before editing. Trace callers, consumers, tests, and data-generation paths relevant to the change.
- Treat `public/data/tables` as the runtime data contract. When changing generated data, identify and update the appropriate source configuration or generator rather than relying on an unexplained output-only edit.
- Keep generated artifacts, schemas, loaders, and validation logic consistent with one another.
- Do not add dependencies, frameworks, services, build systems, or persistent infrastructure without explicit approval.
- Do not expose secrets, credentials, private data, or real patient data in source, fixtures, logs, exports, or documentation.
- Keep the prototype's synthetic-data and non-production limitations accurate in user-facing text and documentation.
- Add or update tests when behavior changes or a regression risk is introduced.
- Run the smallest relevant verification for the touched area first, then broaden verification when the change affects shared behavior or contracts.
- Be explicit in the final report and `.agents/log.md` about what was verified, what was not run, and what still requires manual checking.

## Approval Boundary

Ask the user only before making a potentially critical change. State the intended scope, reason, affected areas, and main tradeoffs before proceeding.

For routine or uncritical work inside this repository, act autonomously after the user gives the task. Uncritical work includes source edits, tests, builds, local dev servers, browser checks, documentation updates, and focused refactors that stay within the existing architecture and data contract.

Potentially critical changes include:

- architecture or source-of-truth changes;
- new dependencies, frameworks, external services, or build tooling;
- data-contract, schema, migration, or broad generated-data changes;
- large refactors, directory-wide moves, or deletion of significant code/data;
- major UX redesigns or changes to established product behavior;
- security, privacy, deployment, or clinical-governance decisions.

A user's explicit approval of the specific potentially critical change counts as approval; do not ask twice. Routine, narrowly scoped implementation work within an already approved task does not require another confirmation.

Edits to `Spec.md`, `.agents/*`, `AGENTS.md`, README files, source files, tests, generated build output, and local configuration under `.codex/` are routine workspace maintenance when they directly support the user's current request. Do not ask for approval merely to edit those files. This exception does not waive approval for any potentially critical underlying product, architecture, data, security, privacy, deployment, or governance change documented in them.

Still ask before destructive operations (`rm`, `git reset`, `git checkout --`, force pushes), dependency installation or upgrades, networked publishing/deployment, external transmission, sensitive data handling, changes outside the workspace, or potentially critical architecture/data/security/governance changes.

## Change Workflow

1. Establish the current state from the required orientation files, relevant code, tests, and `git status`.
2. Restate assumptions when requirements are ambiguous. Ask only when a reasonable assumption could cause a destructive or substantial change.
3. Make focused edits that preserve existing interfaces unless the task requires an interface change.
4. Verify the narrow behavior first. Use broader tests or a build when shared modules, runtime data, or application entry points are affected.
5. Review the diff for accidental churn, unrelated edits, stale generated output, and documentation drift.
6. Append a concise entry to `.agents/log.md` for repository changes, following its template.
7. Report changed files, verification results, and remaining manual checks or risks.

## Project Verification

Use the smallest command that covers the touched area:

- Tests: `npm test`
- Production build: `npm run build`
- Runtime data validation: `npm run validate-data-config`
- Local app: `npm run dev`

Do not regenerate large data files merely to test an unrelated change. When regeneration is required, inspect the resulting diff and validate the data contract.

## Documentation Responsibilities

- Keep `.agents/summary.md` focused on durable current-state architecture and product decisions, not a chronological work diary.
- Keep `.agents/log.md` chronological and append-only. Do not rewrite prior entries except to correct a factual error, and note the correction.
- Update `.agents/readme.md` or this file when the working process itself changes.
- Update the root `README.md` when setup, commands, structure, or user-facing developer guidance changes.
