# Development Log

Append completed work below using the format documented in `readme.md`. Newest entries go at the top, below this introduction.

## 2026-06-14 - Comprehensive code review assessment

- Scope: Reviewed the current web app architecture, frontend/data separation, static-table data contract, database-readiness, admin generation workflow, scripts, and tests; exported the assessment as a root-level Markdown file.
- Files: `Spec.md`, `CODE_REVIEW_ASSESSMENT.md`, and `.agents/log.md`.
- Decisions: Treated the work as documentation-only and preserved the existing dirty worktree; identified runtime/source model-registry drift as an assessment finding rather than changing data generation.
- Verification: `npm test` passed, `npm run validate-data-config` passed, and `git diff --check` passed.
- Follow-up: Consider implementing runtime-table schema validation, source-of-truth consolidation, and a repository/API boundary before adding a database.

## 2026-06-12 - Add atlas graphic header and enlarge legend type

- Scope: Added the same centered in-graphic header treatment to atlas level that chapter level already used, and increased legend title and item typography for readability.
- Files: `Spec.md`, `.agents/log.md`, `src/components/AtlasRadial.jsx`, and `src/styles.css`.
- Decisions: Used `ICD-11 Atlas` as the atlas-level graphic header and reused the existing `atlas-radial-chapter-label` style so atlas and chapter headers share placement and visual treatment.
- Verification: `npm test` passed, `npm run build` passed, `git diff --check` passed, and manual browser checks at 1280x720 confirmed atlas and chapter both render centered `18px` graphic headers, legend title/item fonts render at `13.44px`, level 1 and level 2 legend/circle Y positions still have zero delta, no horizontal overflow, and no console errors.
- Follow-up: None.

## 2026-06-12 - Align Simple atlas and chapter vertical geometry

- Scope: Fixed the remaining Simple-mode level mismatch where chapter drill-down added a navigation row above the graphic, shifting the legend and circle down relative to atlas level.
- Files: `Spec.md`, `.agents/log.md`, `src/components/Controls.jsx`, and `src/styles.css`.
- Decisions: Kept Simple navigation available by moving the Back action into the existing primary control row and making breadcrumb navigation Expert-only, so Simple mode has the same header height at both levels.
- Verification: `npm test` passed, `npm run build` passed, `git diff --check` passed, and manual browser checks at 1280x720 confirmed zero delta between level 1 and level 2 for header height, legend Y position, circle host Y position, SVG Y position, and circle host height. Browser console errors were empty.
- Follow-up: None.

## 2026-06-12 - Tighten modelcard spacing and radial polish

- Scope: Addressed follow-up visual feedback by removing Simple-mode hidden header rows, reducing Simple legend height, changing legend swatches to bubbles, matching atlas/chapter circular label font size and radius, and scaling/centering atlas icon glyphs within their circular badges.
- Files: `Spec.md`, `.agents/log.md`, `src/components/Controls.jsx`, `src/components/AtlasRadial.jsx`, `src/layout/level2Layout.js`, and `src/styles.css`.
- Decisions: Kept Expert mode's advanced control row and detailed legend intact; optimized Simple mode separately because it has no advanced controls or legend details. Kept circular labels at a shared `outerRadius + 28` band and `15px` font size for both atlas and chapter levels.
- Verification: `npm test` passed, `npm run build` passed, `git diff --check` passed, and manual browser checks at 1280x720 confirmed the Simple header is compact, Simple legend height is reduced, legend markers are circular, atlas/chapter label radii are both `418`, atlas/chapter circular font size is `15px`, icon glyphs are centered within about 1px of badge center, no horizontal overflow, and no console errors.
- Follow-up: None.

## 2026-06-12 - Reduce workspace approval friction

- Scope: Assessed why routine work required repeated user approvals and updated the project permission profile and agent workflow to allow more autonomous workspace-local edits and verification.
- Files: `.codex/config.toml`, `AGENTS.md`, `.agents/readme.md`, `Spec.md`, and `.agents/log.md`.
- Decisions: Changed the project approval policy to `on-failure`, switched the default profile to a workspace-autonomous profile, removed narrow read-only overrides for routine repo files, and clarified that clear routine user requests do not require a separate interactive spec confirmation. Kept approval gates for destructive operations, dependency changes, publishing/deployment, external transmission, sensitive data, out-of-workspace work, and substantial architecture/data/security/governance changes.
- Verification: `git diff --check` passed, and `codex -C /Users/oscarfreyer/Projects/Codex/Project_Spatial_Modelcard --strict-config --version` passed. Both commands emitted only sandbox-related macOS cache/path warnings.
- Follow-up: The current Codex thread may keep its existing read-only sandbox until a new thread/session reloads `.codex/config.toml`; future threads in this workspace should pick up the new autonomy profile.

## 2026-06-12 - Polish Broad Modelcard visual design

- Scope: Implemented the confirmed visual polish specification for the Broad Modelcard UI, including active filter caption, state consolidation, clearer Simple/Expert segmented control, simplified legend labels, refined palette and typography, repositioned atlas icon badges, aligned label styling, circular selection feedback, and improved details empty state.
- Files: `Spec.md`, `.agents/summary.md`, `.agents/log.md`, `src/components/Controls.jsx`, `src/components/AtlasRadial.jsx`, `src/components/DetailsPanel.jsx`, `src/styles.css`, `src/utils/grading.js`, and `src/utils/overallTier.js`.
- Decisions: Kept the existing data contract, metric calculations, exports, search, Simple/Expert behavior, and fixed desktop geometry unchanged; resolved the stale documentation naming conflict by recording Broad Modelcard as the current UI name.
- Verification: `npm test` passed, `npm run build` passed after approved escalation for Vite build artifacts, `git diff --check` passed, and manual in-app browser checks at 1280x720 covered caption/state consolidation, stable legend and atlas geometry across metric and level changes, atlas icon rendering, expert controls, circular selected halo, no horizontal overflow, and console errors (none).
- Follow-up: The visual quality of the local icon paths is improved through consistent placement and badge styling, but a future dedicated icon-design pass could still replace the path set with a more polished bespoke family.

## 2026-06-12 - Allow routine spec and log maintenance

- Scope: Updated agent guidance and project permissions so maintaining `Spec.md` and appending to `.agents/log.md` do not require user approval merely for the file edits.
- Files: `AGENTS.md`, `.codex/config.toml`, and `.agents/log.md`.
- Decisions: Kept approval requirements for substantial underlying changes; retained read-only protection for `AGENTS.md`, `.git`, `.codex`, and the rest of `.agents` while granting narrow write access to `Spec.md` and `.agents/log.md`.
- Verification: `codex -C /Users/oscarfreyer/Projects/Codex/Project_Spatial_Modelcard --strict-config --version` passed, `git diff --check` passed, and file modes were inspected. A nested sandbox write probe could not run inside the active sandbox, and its one-time escalation was not completed.
- Follow-up: New Codex threads must load the project-local permission profile for the settings change to take effect; confirm the write carve-outs in a fresh thread.

## 2026-06-12 - Add Simple and Expert modelcard modes

- Scope: Simplified the main desktop UI around the atlas graphic, added global Simple/Expert modes, hid advanced controls in Simple mode, retained full technical controls in Expert mode, and stabilized legend/atlas dimensions across metric changes.
- Files: `Spec.md`, `src/App.jsx`, `src/components/Controls.jsx`, `src/components/AtlasRadial.jsx`, `src/components/DetailsPanel.jsx`, and `src/styles.css`.
- Decisions: Simple mode defaults to chapter modelcard layout, labels, icons, non-numeric legend labels, and plain-language details; Expert preferences remain stored and return when Expert mode is restored.
- Verification: `npm test` (5 passed), `npm run build` (passed), `git diff --check` (passed), and manual in-app browser checks at 1280x720 for mode visibility, stable dimensions across all metrics, no horizontal overflow, search, drill-down, navigation, demographics, model/use-case changes, label and icon/number switching, preserved Expert preferences, and console errors (none).
- Follow-up: Export buttons and existing export code were retained and visible in Expert mode, but generated downloads were not opened because the in-app browser does not support download events.

## 2026-06-12 - Address latest PR review

- Scope: Addressed all six comments from the latest PR review by making test discovery cross-platform, clarifying commonness-tier terminology, correcting the prior log entry, restoring readable registry formatting, preserving that formatting in the data-table generator, and documenting the PR's full scope.
- Files: `package.json`, `README.md`, `.agents/log.md`, `scripts/build-data-tables.mjs`, and `public/data/tables/model-registry.json`; also updated PR #1's description.
- Decisions: Kept the `Visual improvement` PR title because the full diff contains the radial redesign; added a description to disclose the ancillary workflow, data, and test changes.
- Verification: `npm test` (5 passed), `npm run validate-data-config` (passed), `npm run build` (passed), `node --check scripts/build-data-tables.mjs` (passed), parsed `model-registry.json` successfully, and `git diff --check` (passed). Large data tables were not regenerated.
- Follow-up: Review threads were not replied to or resolved on GitHub.

## 2026-06-12 - Establish agent workflow documentation

- Scope: Added repository-wide agent instructions and persistent project context, workflow, and development log files.
- Files: `AGENTS.md`, `.agents/readme.md`, `.agents/summary.md`, `.agents/log.md`, and `README.md`.
- Decisions: `.agents/summary.md` is the durable architecture context; `.agents/log.md` is the chronological work record; substantial changes require user approval.
- Verification: Confirmed all required files and references, migrated and expanded the previous summary into `.agents/summary.md`, and ran `git diff --check`; no application behavior changed.
- Follow-up: None.
