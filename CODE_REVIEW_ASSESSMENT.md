# Broad Modelcard Code Review Assessment

Date: 2026-06-14

Scope: Review of the current Vite/React prototype with emphasis on web-app practices, frontend/backend separation, database-readiness, and project-structure improvements. This assessment is documentation only; no source behavior was changed.

## Findings

### P1 - Runtime data has multiple competing sources of truth

The project currently has at least three model-data authoring paths:

- `src/data/config/modelRegistry.js:1` defines two configured model versions.
- `public/data/tables/model-registry.json:5` contains seven runtime model entries and ten model/use-case metrics files.
- `scripts/regenerate-model-archetypes.mjs:280` and `scripts/regenerate-model-archetypes.mjs:370` define a broader model catalog and variant set that matches the current runtime shape more closely.
- `scripts/build-data-tables.mjs:172` deletes all existing metrics files before rebuilding from the smaller config registry, then writes a two-model registry at `scripts/build-data-tables.mjs:312`.
- The admin flow generates downloads and tells the user to manually copy/replace runtime files at `src/admin/AdminApp.jsx:687`.

This is manageable for a prototype, but it is the largest blocker to robust database migration. If the team cannot say which authoring path owns model metadata and metric payloads, a database will preserve the ambiguity instead of fixing it.

Recommendation: choose one canonical authoring source before introducing a database. A practical sequence is:

1. Make `scripts/regenerate-model-archetypes.mjs` or a new `src/data/config/modelCatalog.js` the canonical synthetic-model authoring source.
2. Make `scripts/build-data-tables.mjs` call that source instead of maintaining a separate two-model registry.
3. Validate the generated runtime registry and every metrics payload, not only source config.
4. Add a generated manifest with `generator`, `generator_version`, `source_config_hash`, `schema_version`, and file checksums.

### P1 - There is no backend boundary yet, only a static data boundary

The frontend is not tightly coupled to raw JSON everywhere, which is good. `useTableDataset` centralizes loading and selection state (`src/data/useTableDataset.js:21`, `src/data/useTableDataset.js:103`), and `buildTableDataset` returns a domain-oriented dataset object (`src/data/tableDataset.js:879`).

However, `src/data/tableDataset.js` currently mixes:

- static public-path construction (`src/data/tableDataset.js:23`);
- browser fetch transport (`src/data/tableDataset.js:485`);
- payload validation (`src/data/tableDataset.js:504`);
- normalization and evidence derivation;
- rollup calculation (`src/data/tableDataset.js:1081`, `src/data/tableDataset.js:1103`);
- export materialization (`src/data/tableDataset.js:1246`).

That means there is no stable backend/repository contract to swap from files to API/database. A future backend can be added, but it will require a deliberate repository layer rather than a path replacement.

Recommendation: introduce a data-access interface before adding any real database:

```js
listModels()
listUseCases(modelVersion)
getAtlasBase()
getPrevalenceMap()
getMetricPayload({ modelVersion, useCase })
getMetricRows({ modelVersion, useCase, filters, conceptIds })
getConceptCard({ conceptId, modelVersion, useCase, filters })
```

Implement it first with the existing static tables, then add an API-backed implementation. React should depend on the repository interface, not on fetch paths or static file shape.

### P1 - The compact metrics format is not suitable for detailed mutable database updates

The current runtime format is efficient for static delivery: each condition stores arrays keyed by combo order, and `row_format` determines tuple meaning (`src/data/tableDataset.js:973`, `src/data/tableDataset.js:1038`). This is a good static-asset optimization, but it is weak for granular database updates because:

- individual metric observations have no stable row ID;
- demographic dimensions are positional, not normalized;
- updating one cell requires understanding combo indexes and tuple indexes;
- validation and provenance live outside each row;
- history, review status, author, and change reason are absent;
- rollups are derived on the client and not stored or versioned (`src/data/tableDataset.js:309`, `src/data/tableDataset.js:1081`).

Recommendation: keep compact JSON as an export/cache format, but model database data as normalized records:

```text
concepts(id, parent_id, level, code, name, chapter_no, sort_order, metric_anchor_id)
model_versions(id, model_name, release, display_name, status)
use_cases(id, name, description)
model_use_cases(id, model_version_id, use_case_id, metrics_version, status)
metric_observations(id, concept_id, model_use_case_id, context, age_lens, sex_lens, ethnicity_lens,
  perf, ci_low, ci_high, evidence_grade, validation_type, n_samples, n_sites, n_studies,
  peer_reviewed_studies, intended_use_level, intended_use_coverage, created_at, updated_at)
metric_warnings(metric_observation_id, warning_code)
prevalence_tiers(concept_id, tier, source_id)
metric_versions(id, model_use_case_id, source_hash, valid_from, valid_to, created_by, change_reason)
audit_events(id, actor_id, entity_type, entity_id, action, before_json, after_json, created_at)
```

The API can still return the current compact payload for the atlas view, but writes should target normalized tables.

### P2 - Application state and UI responsibilities are concentrated in large components

The main app shell is doing a lot: dataset selection, demographic filters, search, navigation, breadcrumb state, worker setup, cache invalidation, level-2 layout requests, export, and view composition (`src/App.jsx:38`, `src/App.jsx:53`, `src/App.jsx:334`, `src/App.jsx:544`, `src/App.jsx:681`).

`AtlasRadial.jsx` combines legend definitions, color calculation, tooltip positioning, SVG path generation, chapter icon drawing, interaction handling, and rendering (`src/components/AtlasRadial.jsx:47`, `src/components/AtlasRadial.jsx:95`, `src/components/AtlasRadial.jsx:290`, `src/components/AtlasRadial.jsx:500`).

`DetailsPanel.jsx` combines warning policy, safeguard policy, formatting, export payload construction, PDF generation, and rendering (`src/components/DetailsPanel.jsx:20`, `src/components/DetailsPanel.jsx:209`, `src/components/DetailsPanel.jsx:533`, `src/components/DetailsPanel.jsx:595`).

This does not make the prototype broken, but it makes targeted changes harder. For example, changing warning text, export shape, or future API fields currently touches presentation components.

Recommendation:

- Extract `useMetricFilters`, `useAtlasNavigation`, `useConceptSearch`, and `useLevel2Layout`.
- Move warnings and safeguards to `src/domain/modelcard/warnings.js` and `src/domain/modelcard/safeguards.js`.
- Move export building to `src/services/export/modelCardExport.js`.
- Split atlas rendering into `AtlasLegend`, `AtlasSvg`, `AtlasTooltip`, and `ChapterIcon`.
- Keep React components focused on rendering and event wiring.

### P2 - The admin app is a prototype generator, not a backend/admin surface

The admin page loads the same public static tables (`src/admin/AdminApp.jsx:347`), generates synthetic metrics in the browser, uses unseeded randomness (`src/admin/AdminApp.jsx:42`, `src/admin/AdminApp.jsx:66`), and produces download files (`src/admin/AdminApp.jsx:316`). It has no authentication, authorization, persistence, conflict handling, review workflow, or audit logging.

That is acceptable for synthetic demo data. It is not a backend, and it should not become the production data-editing pattern.

Recommendation: for production-like data updates, replace browser downloads with a secured API workflow:

- draft model/use-case version;
- validate metrics before save;
- review and approve;
- publish a versioned metric snapshot;
- audit every create/update/delete;
- make atlas clients read only published snapshots.

### P2 - Tests are useful but too narrow for the current risk profile

Current tests cover registry normalization, metric lookup caching, exact demographic row precedence, and one layout scaling condition (`tests/tableDataset.test.js:108`, `tests/modelRegistry.test.js:8`, `tests/diseaseAtlasLayout.test.js:5`). `npm test` currently passes all five tests.

Missing coverage that matters before database or API migration:

- runtime JSON schema validation for `atlas-base.json`, `model-registry.json`, and every metrics file;
- registry-to-file referential integrity checks;
- invalid payload and missing-file behavior in `useTableDataset`;
- rollup behavior for missing/partial child rows;
- export JSON shape and PDF smoke tests;
- admin generation determinism and validation;
- keyboard navigation and accessibility checks for the SVG atlas;
- end-to-end browser checks for model/use-case switching, search, drill-down, and exports.

Recommendation: add contract tests first. They will protect the current static files and later protect API responses.

### P3 - General web-app practices are reasonable for a prototype, but incomplete for production

Strengths:

- Simple Vite/React stack with low dependency count (`package.json:1`).
- Separate main and admin entry points (`vite.config.js:8`).
- Runtime data loading is centralized in a hook (`src/data/useTableDataset.js:12`).
- Heavy level-2 layout work uses a Web Worker with a fallback (`src/App.jsx:334`, `src/workers/level2LayoutWorker.js:1`).
- No dangerous HTML injection patterns were found.
- Basic loading and error banners are present (`src/App.jsx:743`).

Gaps:

- No lint, format, type-check, or CI script in `package.json`.
- Plain JavaScript leaves a large implicit data contract untyped.
- No error boundary around the app or detail/export flows.
- CSS is a single large global stylesheet (`src/styles.css`, 1533 lines), which raises regression risk.
- Some shared helpers are duplicated between main data loading and admin (`resolvePublicPath`, `fetchJson`, row formats).
- Accessibility is partly handled, but SVG circles with `role="button"` need real keyboard and screen-reader testing (`src/components/AtlasRadial.jsx:826`).

Recommendation: add lint/format/type or schema validation incrementally. If avoiding TypeScript for now, start with stronger runtime schemas and focused contract tests.

## Direct Answers

### Does the project follow best practices for a web app?

Partially. It follows good prototype practices: simple stack, small dependency footprint, centralized data loading, explicit tests for key data behavior, and no unnecessary infrastructure. It does not yet meet production web-app practices around typed contracts, linting, CI, error boundaries, modular CSS, accessibility verification, security, or backend/API separation.

### Are frontend and backend separated?

There is no backend today. The frontend is separated from static data files through `useTableDataset` and `buildTableDataset`, which is a good starting point. But the boundary is not strong enough to freely replace the data layer. Fetching, normalization, rollups, validation, exports, and domain rules are mixed in client modules. A repository/API interface should be introduced before building a backend.

### Is the implementation robust enough to swap `.js` or static data files for actual databases?

Not yet. The runtime data contract is coherent enough to build from, but the current compact JSON shape is optimized for static read performance, not detailed mutable updates. The project needs canonical source-of-truth ownership, normalized metric records, schema validation, provenance, versioning, API endpoints, and auditability before a real database can be safely introduced.

## Recommended Project Structure

A conservative structure that preserves the current app while preparing for API/database migration:

```text
src/
  app/
    App.jsx
    useAtlasNavigation.js
    useMetricFilters.js
    useConceptSearch.js
    useLevel2Layout.js
  components/
    controls/
    atlas/
      AtlasRadial.jsx
      AtlasLegend.jsx
      AtlasSvg.jsx
      AtlasTooltip.jsx
      ChapterIcon.jsx
    modelcard/
      DetailsPanel.jsx
      ModelCardMetrics.jsx
      WarningList.jsx
      SafeguardList.jsx
  domain/
    modelcard/
      grading.js
      overallTier.js
      rollups.js
      warnings.js
      safeguards.js
    atlas/
      hierarchy.js
      prevalence.js
  data/
    contracts/
      tableSchemas.js
      rowFormat.js
    repositories/
      modelcardRepository.js
      staticTableRepository.js
      apiModelcardRepository.js
    tableDataset.js
  services/
    export/
      modelCardJson.js
      modelCardPdf.js
  workers/
  admin/
scripts/
  validate-runtime-tables.mjs
  build-data-tables.mjs
  regenerate-model-archetypes.mjs
public/data/tables/
```

For a real backend, add a separate top-level service instead of hiding server code inside React:

```text
server/
  api/
    atlasRoutes.js
    modelRoutes.js
    metricsRoutes.js
  db/
    migrations/
    repositories/
  domain/
    rollups.js
    validation.js
```

If this stays a static app, still introduce the repository interface and contract tests. That keeps the static path simple while avoiding a large rewrite later.

## Database Migration Path

1. Stabilize the runtime contract.
   - Document schemas for atlas base, model registry, metrics payloads, warnings, and exports.
   - Add a runtime validation script that checks every file under `public/data/tables`.
   - Add registry-to-file integrity checks.

2. Consolidate data generation.
   - Pick one canonical model catalog.
   - Make all generation scripts call the same catalog and row-format constants.
   - Remove or clearly label one-off scripts that can overwrite runtime data.

3. Introduce a repository interface in the frontend.
   - Start with `staticTableRepository`.
   - Keep the React app consuming repository methods only.
   - Add tests against the repository contract.

4. Normalize data for writes.
   - Store metrics as one observation per concept/model/use-case/demographic/context combination.
   - Store warnings as rows, not embedded arrays.
   - Store generated compact payloads as read snapshots or cache artifacts only.

5. Add an API that can serve atlas-friendly batches.
   - `GET /api/models`
   - `GET /api/models/:modelVersion/use-cases`
   - `GET /api/atlas`
   - `GET /api/metrics?modelVersion=...&useCase=...&context=...`
   - `GET /api/concepts/:conceptId/model-card?...`
   - `POST /api/admin/model-use-cases/:id/metrics` for authenticated drafts only.

6. Move rollups deliberately.
   - For small data, client rollups are acceptable.
   - For database-backed updates, prefer server-side or materialized rollups so rollup semantics are versioned and testable.

7. Add governance before real clinical data.
   - Authentication and authorization.
   - Audit logs.
   - Dataset versioning and publish status.
   - Provenance and review metadata.
   - Explicit non-production/synthetic labeling until real validation exists.

## Suggested Implementation Order

1. Add `scripts/validate-runtime-tables.mjs` and tests for all existing runtime JSON files.
2. Extract `row_format` constants and metric tuple encode/decode helpers into one module used by app, admin, tests, and scripts.
3. Consolidate model registry generation so runtime registry and source config cannot diverge silently.
4. Introduce `staticTableRepository` and update `useTableDataset` to call it.
5. Extract warning/safeguard/export logic out of `DetailsPanel.jsx`.
6. Extract navigation/search/layout hooks from `App.jsx`.
7. Add an API-backed repository implementation once the static repository contract is stable.
8. Add normalized database tables and use the current compact JSON only as an export or cache format.

## Verification Performed

- Read repository orientation files: `.agents/summary.md`, `.agents/log.md`, `.agents/readme.md`, `AGENTS.md`, and the stale prior `Spec.md`.
- Inspected main app, admin app, data loading, data generation scripts, validation code, tests, and runtime table summaries.
- Checked current runtime table inventory: 13,688 concepts, 2,400 top-level conditions, 13,442 prevalence-code entries, 7 runtime model entries, and 10 metrics files.
- Ran `npm test`: passed, 5 tests.
- Ran `npm run validate-data-config`: passed.

`npm run build` was not run because this was a documentation-only review and a production build writes artifacts.

## Overall Assessment

The project is a strong static prototype. The core idea is implemented coherently, the runtime data contract is understandable, and the current app can continue to support exploration work.

The project is not yet structured for detailed database-backed updates. The next investment should not be a database first. It should be contract hardening, source-of-truth consolidation, repository/API boundaries, and extraction of domain policy out of presentation components. After those steps, swapping static tables for a database becomes a controlled migration instead of a broad rewrite.
