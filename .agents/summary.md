# Broad Modelcard Prototype Summary

## Executive Summary

Broad Modelcard is a Vite and React prototype for exploring healthcare AI model behavior across an ICD-11 disease atlas. The prototype reframes a model card from a static document into an interactive map: users select a model, use case, demographic lens, and metric view, then inspect where model performance, evidence strength, and intended-use fit are strong, weak, missing, or out of scope.

The current system is a fully client-side application backed by generated JSON tables in `public/data/tables`. It has no backend, database, authentication, audit logging, or real clinical evidence ingestion. The runtime data are synthetic and should be treated as demonstration data only.

The prototype is coherent enough to demonstrate the core product idea, user interaction model, data contract, synthetic generation workflow, and technical architecture for an ontology-grounded model card. It is not production-ready for clinical governance or deployment decisions.

## Current Prototype State

The implementation currently provides:

- Interactive ICD-11 atlas with chapter and condition-level navigation.
- Model selection across registered model versions.
- Use-case selection per model, including multiple use-case variants for a model.
- Demographic lenses for age, sex, and ethnicity.
- Four map views: `Overall`, `Performance`, `Evidence`, and `Intended use`.
- Two atlas view modes: `Chapter modelcard` and `Disease modelcard`.
- One chapter view mode: `Modelcard`.
- Search by ICD-11 code, concept id, or partial concept name.
- Details panel that behaves as a compact condition-specific model card.
- Patient and expert explanation modes in the details panel.
- Warning catalog and recommended safeguards derived from the selected metric row.
- Per-condition export as JSON and PDF.
- Full assembled dataset export as JSON.
- Focused and Detailed UI modes, with Focused centered on the core atlas, metric, current level, model/use-case, legend, and detail card, and Detailed exposing view mode, labels, demographics, search, export, and icon/number switching.
- A third Multimorbidity UI mode for exploring stored disease-combination performance across the disease atlas, with arbitrary-depth disease-set selection, deselect-by-click, Back/Reset controls, and candidate-only atlas coloring.
- Admin page for generating and downloading model registry and metrics JSON.
- Build and maintenance scripts for runtime data tables, prevalence data, validation, and layout tuning.

The application entry points are:

- Main app: `index.html`, implemented through `src/main.jsx` and `src/App.jsx`.
- Admin app: `admin.html`, implemented through `src/admin/main.jsx` and `src/admin/AdminApp.jsx`.

## Prototype Inventory

The generated runtime dataset currently contains:

- `21` ICD-11 chapters.
- `225` ICD-11 blocks.
- `13,442` level-2 category concepts.
- `2,400` top-level condition categories used as primary metric anchors.
- `11,042` deeper level-2 ICD categories represented in the hierarchy.
- `13,688` total concepts in the atlas graph.
- `7` registered model entries.
- `10` generated model/use-case metrics files.
- `4` generated multimorbidity model/use-case metrics files for the first seeded general-purpose model/use-case combinations.
- `5` observed runtime use-case labels:
  - `Clinician Facing CDSS`
  - `Discharge letter generation`
  - `CDSS`
  - `Radiology image analysis`
  - `Skin lesion CDSS`

The base metric axes currently include:

- Context: `Clinical`
- Age: `All ages`, `Age 0-17`, `Age 18-39`, `Age 40-64`, `Age 65+`
- Sex: `All sexes`, `Sex Female`, `Sex Male`
- Ethnicity: `All ethnicities`, `Ethnicity White`, `Ethnicity Black`, `Ethnicity Hispanic`, `Ethnicity Asian`, `Ethnicity Other`

## Problem Statement

Traditional model cards are usually linear documents. They are useful for disclosure, but weak at showing local variation across a large clinical domain. In healthcare AI, a model may be strong for one diagnosis, weak for another, validated in one cohort, missing evidence in another, and entirely out of scope for a third.

This prototype addresses that problem by making the clinical ontology the primary navigation surface. The disease space becomes the frame for inspecting:

- local performance variation,
- evidence strength and validation depth,
- intended-use alignment,
- missing or uncertain metric regions,
- safeguards needed before deployment,
- model and use-case differences across the same ontology.

The core design claim is that clinical model cards should behave more like risk and coverage maps than static compliance documents.

## Core Concept

The system is built around a spatial model card:

- `Ontology`: ICD-11 provides the map of clinical concepts.
- `Metrics`: each evaluable condition can carry performance, uncertainty, evidence, intended-use, and warning signals.
- `Rollups`: chapter and block views summarize child metric rows.
- `Interaction`: users move between overview, chapter drill-down, search, and condition detail.
- `Audience modes`: patient and expert views use the same data but different explanation language.

The visible model card in the details panel is derived at runtime. It is not stored as a separate document. The canonical runtime inputs are concept metadata, model registry metadata, prevalence data, and compact metric rows.

## User Experience

The main workflow is:

1. Select a model.
2. Select an available use case for that model.
3. Select demographic lenses.
4. Select a metric view and layout mode.
5. Inspect the colored ICD-11 map.
6. Drill from the overview into a chapter-level matrix.
7. Click or search for a concept.
8. Review the condition-specific model card, warnings, and safeguards.
9. Export the condition card or full assembled dataset when needed.

The interface supports two usage modes:

- Overview-first: scan the atlas for weak regions, missing data, or out-of-scope areas.
- Condition-first: search for a specific ICD-11 code or diagnosis and inspect the local model card.

## Application Architecture

The prototype is a static browser application.

```text
index.html
admin.html
src/
  App.jsx                         Main atlas application shell
  main.jsx                        Main React entry
  admin/
    AdminApp.jsx                  Admin generation workflow
    main.jsx                      Admin React entry
    admin.css                     Admin styles
  components/
    Controls.jsx                  Header controls, search, breadcrumbs, export
    AtlasRadial.jsx               Circular atlas and circular chapter renderer
    DetailsPanel.jsx              Condition-level model card and exports
  data/
    tableDataset.js               Runtime table loading, normalization, rollups
    useTableDataset.js            React data-selection hook
    generateSynth.js              Synthetic source dataset generator
    config/                       Source registry, prevalence, validation config
  layout/
    atlasLayout.js                Level-1 layout primitives and algorithms
    level2Layout.js               Chapter drill-down layout builder
  workers/
    level2LayoutWorker.js         Web worker for level-2 layout computation
  utils/
    grading.js                    Performance/evidence/overall grading utilities
    overallTier.js                Overall score availability and grade logic
public/data/tables/
  atlas-base.json                 Runtime concept hierarchy and axes
  prevalence_by_code.json         ICD-code prevalence/commonness map
  model-registry.json             Registered models and use-case variants
  models/*.metrics.json           Compact metric payloads per model/use case
scripts/
  *.mjs                           Data generation, validation, tuning, migration
```

## Runtime Data Flow

The main app uses `useTableDataset` to load and compose runtime data:

1. `loadTableConfig()` loads:
   - `data/tables/atlas-base.json`
   - `data/tables/prevalence_by_code.json`
   - `data/tables/model-registry.json`
2. The model registry is normalized so each model version has a list of use-case variants.
3. The selected model and use case determine which metrics file is loaded from `data/tables/models`.
4. When the selected model/use case declares `multimorbidity_metrics_file`, the optional multimorbidity metrics file is loaded beside the single-disease metrics file.
5. `buildTableDataset()` combines base data, prevalence, registry metadata, selected model metrics, and optional multimorbidity metrics into one runtime dataset object.
6. The app calls `dataset.getMetricRow(conceptId, filters)` to retrieve condition-level rows or generated rollups.
7. In Multimorbidity mode, the app calls `dataset.getMultimorbidityDisplayRow(conceptId, selectedConditionIds, filters, viewMode)` for atlas coloring and `dataset.getMultimorbidityRow(selectedConditionIds, filters)` for exact selected-combination details.

Exact stored demographic combinations are decoded directly. Aggregate fallback is used only when an exact combination is absent from a metrics payload.

Metric filters include:

- `model_version`
- `task_mode`
- `context`
- `age_lens`
- `sex_lens`
- `ethnicity_lens`

The app currently uses the first available context, which is `Clinical`.

## Data Contract

### Atlas Base

`public/data/tables/atlas-base.json` stores the canonical atlas structure used by the client:

- concept hierarchy,
- ICD-11 identifiers and display labels,
- concept levels,
- parent-child relationships,
- chapter and block metadata,
- metric axes,
- source combo definitions used by the generated tables.

Concept display levels are:

- `0`: chapter
- `1`: block
- `2`: category or condition

Top-level condition categories are the primary metric anchors. Deeper level-2 concepts are included in the hierarchy and can resolve through inherited or stemmed metric anchors where applicable.

### Prevalence Data

`public/data/tables/prevalence_by_code.json` stores a canonical `ICD code -> commonness tier` map. Supported tier values are `very_rare`, `rare`, `uncommon`, `common`, and `very_common`. Numeric values are rejected by runtime normalization and data validation. The atlas uses prevalence/commonness for:

- prevalence-based layout ordering,
- rarity labels in tile tooltips,
- synthetic metric generation,
- rollup weighting.

The tier values are relative commonness categories, not literal epidemiological prevalence rates.

### Model Registry

`public/data/tables/model-registry.json` stores the list of visible models. Each model can declare:

- `model_version`
- `model_name`
- `display_name`
- `model_release`
- `status`
- `effects`
- `capabilities`
- `default_use_case`
- `use_case_variants`

Each use-case variant can optionally declare:

- `multimorbidity_metrics_file`

Variants without a multimorbidity metrics file continue to work in Focused and Detailed single-disease modes and show no available multimorbidity data in Multimorbidity mode.

### Multimorbidity Metrics

Optional files under `public/data/tables/models/*.multimorbidity.metrics.json` store actual synthetic prototype performance rows for disease combinations. They reuse the single-disease compact tuple format and combo definitions, but are keyed by canonical unordered sets of top-level condition concept ids.

Current multimorbidity runtime behavior:

- Disease sets are unordered for lookup, so selecting the same conditions in different orders resolves to the same row.
- Selection order is still preserved for the user-facing disease path.
- Selecting an already-selected disease removes it from the path.
- At depth 0, the atlas colors diseases that can start a stored multimorbidity path.
- At depth 1 or greater, the atlas colors only diseases that can extend the current selected set by one stored combination level.
- At depth 2 or greater, the details panel shows the stored multimorbidity row for the selected disease set.
- Chapter and block rollups in Multimorbidity mode use the weakest available child candidate row for the active metric view.
- Missing combination data is not inferred from single-disease metrics.
- The first seed stores all-population rows and runtime lookup falls back to those rows for specific demographic lenses until richer subgroup data is supplied.

Each use-case variant points to one metrics file. This lets one model version expose separate metric payloads for different workflows without changing core UI code.

### Metrics Files

`public/data/tables/models/*.metrics.json` stores compact metric rows for one model/use-case payload.

Each encoded row contains:

- `perf`
- `ci_low`
- `ci_high`
- `evidence_grade`
- `n_samples`
- `n_sites`
- `n_studies`
- `peer_reviewed_studies`
- `validation_type`
- `in_intended_use`
- `intended_use_coverage`
- `intended_use_level`
- `warnings`

Rows are keyed by top-level condition id and indexed by demographic/context combinations.

## Metrics and Grading

The atlas has four user-facing views.

### Overall

`Overall` is a composite availability-aware grade. A concept receives no overall score when:

- the selected row is out of scope,
- evidence data are missing,
- performance data are missing,
- no metric row is available.

When all required inputs exist, `overallGradeFromRow()` combines performance, evidence, and intended-use fit into an A-F grade.

### Performance

`Performance` maps the numeric `perf` value to A-F grades. Missing performance is shown as no performance data.

Current performance thresholds are:

- `A`: `>= 0.90`
- `B`: `0.80-0.899`
- `C`: `0.70-0.799`
- `D`: `0.60-0.699`
- `E`: `0.50-0.599`
- `F`: `< 0.50`

### Evidence

`Evidence` maps validation metadata to A-F grades. Evidence derivation uses validation type, study count, site count, peer-reviewed study count, sample size, prevalence context, use case, and chapter-specific adjustments.

Recognized validation types include:

- `clinical_study_multisite`
- `clinical_study_single_site`
- `benchmark`
- `vignette_study`
- `simulation_study`
- `internal_test`

Missing validation metadata is explicitly represented.

### Intended Use

`Intended use` shows whether the selected model/use-case/population row is:

- `in_scope`
- `partially_in_scope`
- `out_of_scope`

Out-of-scope rows suppress overall scoring and trigger safeguards in the details panel.

## Rollups

The app stores primary metrics at condition level, then derives higher-level rows on demand.

Rollups are used for chapter and block-level display. They aggregate child rows with prevalence-aware weighting where available. Conservative aggregation is applied for CDSS-like use cases, and the warning set is aggregated from child rows when warnings are common enough to matter at the parent level.

This is important for interpretation: parent tiles are summaries, not direct measurements.

## Layout Model

The atlas has two main visual levels:

- Level 1 screen: overview across chapters and blocks.
- Level 2 screen: chapter drill-down showing condition/category tiles within the selected chapter.

The current UI labels these screens as `Atlas view` and `Chapter view`.

### Modelcard Layouts

`Chapter modelcard` renders one packed bubble per ICD block inside 21 equal chapter sectors. Each top-level disease code contributes a five-band rarity weight from `1` (very rare) to `5` (very common). Subchapter bubble area uses a normalized disease-mix score composed of `82%` average rarity weight and `18%` logarithmic disease count. `Disease modelcard` keeps the same circular chapter frame but renders one bubble for each top-level disease code. Both layouts place common or larger bubbles toward the center and rare or smaller bubbles toward the edge. Atlas sectors use continuous collision packing, allowing smaller bubbles to fill available gaps between rarity levels instead of enforcing separate radial rows.

Both atlas layout families drill into the same full-circle chapter `Modelcard` layout. It uses continuous collision packing within area-weighted subchapter sectors while retaining the outer radius, center cutout, metric colors, selection behavior, and tooltips.

### Worker-Backed Level-2 Layout

Level-2 chapter layout can be expensive for dense chapters. The app computes these layouts through `src/workers/level2LayoutWorker.js` when browser workers are available. If workers are unavailable, it falls back to an asynchronous main-thread computation.

Computed level-2 layouts are cached by:

- chapter id,
- layout mode,
- dataset token.

The cache is cleared when ontology or prevalence layout inputs change. Changing only the selected model or use case does not invalidate chapter geometry.

## UI Components

### Controls

`src/components/Controls.jsx` owns the visible top controls:

- project title and help popover,
- model selector,
- use-case selector,
- age, sex, and ethnicity selectors,
- metric view selector,
- layout mode selector,
- labels/borders toggle,
- search input,
- breadcrumbs,
- back button,
- full dataset JSON export.

### Atlas Renderer

`src/components/AtlasRadial.jsx` renders the atlas and chapter views. It handles:

- responsive tile sizing with `ResizeObserver`,
- metric-to-color mapping,
- legends for each metric view,
- group borders and labels,
- hover tooltips,
- tile selection,
- focus and flash behavior after search navigation.

### Details Panel

`src/components/DetailsPanel.jsx` renders the selected concept model card. It includes:

- identity metadata,
- context summary,
- patient/expert audience toggle,
- overall, performance, evidence, and intended-use sections,
- warning list,
- recommended safeguards,
- search result selection,
- per-condition JSON export,
- per-condition PDF export through `jspdf`.

The details panel derives warnings and safeguards from the selected metric row. It does not store an independent model-card document.

## Admin Workflow

The admin app at `admin.html` is a browser-based generator for new synthetic model/use-case payloads. It loads the current registry, atlas base, and prevalence data, lets the user define a model/use-case profile, then downloads:

- updated `model-registry.json`,
- one generated `<model>.<use-case>.metrics.json` file.

The downloaded files must be moved into:

- `public/data/tables/model-registry.json`
- `public/data/tables/models/`

The admin workflow is useful for prototyping but is not a production governance workflow. It has no persistence, permissions, approval state, or server-side validation.

## Build and Maintenance Commands

Install and run:

```bash
npm install
npm run dev
```

Default local routes:

- Main app: `http://localhost:5173/`
- Admin app: `http://localhost:5173/admin.html`

Available package scripts:

```bash
npm run dev
npm run build
npm test
npm run preview
npm run build-data-tables
npm run generate-prevalence-by-code
npm run validate-data-config
```

Important scripts:

- `scripts/build-data-tables.mjs`: rebuilds runtime atlas, registry, prevalence, and metrics tables from source config and synthetic generation.
- `scripts/validate-data-config.mjs`: validates source data config before generation.
- `scripts/generate-prevalence-by-code.mjs`: regenerates prevalence mapping.
- `scripts/regenerate-model-archetypes.mjs`: regenerates synthetic model archetypes.
- `scripts/migrate-evidence-grading.mjs`: migrates evidence-related metric fields.
- `scripts/retune-performance-metrics.mjs`: adjusts synthetic performance distributions.

## Technical Dependencies

Runtime dependencies:

- React 18
- React DOM 18
- jsPDF

Development dependencies:

- Vite 5
- `@vitejs/plugin-react`

The app is plain JavaScript and CSS. Focused data-layer regression tests use the Node.js built-in test runner; there is no TypeScript, server framework, state-management library, API client, router, or browser test framework configured.

## Strengths of the Current Prototype

- Demonstrates the spatial model-card concept clearly.
- Uses a recognized clinical ontology as the organizing structure.
- Separates atlas base data, prevalence data, model registry, and model metrics.
- Supports multiple model versions and use-case variants without UI code changes.
- Makes missing data and out-of-scope use visible instead of hiding them in prose.
- Provides patient and expert explanation modes from the same underlying row.
- Uses worker-backed layout computation for dense chapter drill-downs.
- Keeps runtime deployment simple because the app can be served as static assets.

## Known Limitations

- All metric and prevalence data are synthetic.
- ICD-11 hierarchy handling is generated and simplified for this prototype.
- The app has no backend, persistence, authentication, authorization, audit trail, or approval workflow.
- Admin generation is file-download based and manual.
- There is no real evidence ingestion from literature, registries, validation reports, or monitoring systems.
- Automated coverage is currently limited to focused data-layer regression tests.
- There is no formal accessibility, clinical usability, or human-factors validation.
- Rollup logic is heuristic and should be reviewed before any real governance use.
- Overall scoring is prototype logic, not a validated clinical risk score.
- The app currently assumes a single active context value, `Clinical`.

## Productionization Gaps

Before this concept could support real governance, the system would need:

- source-of-truth backend for models, evidence, approvals, and metric history,
- validated import pipeline for clinical evidence and performance reports,
- versioned data schemas and migrations,
- authenticated users and role-based access,
- audit logging for model-card changes and exports,
- governance workflow for review, approval, exceptions, and retirement,
- automated tests for data normalization, rollups, grading, and UI behavior,
- real ICD-11 synchronization strategy,
- model monitoring and drift ingestion,
- clinical review of grading thresholds, warnings, and safeguards,
- accessibility and usability validation with target users.

## Recommended Next Technical Priorities

1. Add automated tests around `buildTableDataset()`, metric row lookup, rollups, and grading.
2. Define and document JSON schemas for `atlas-base.json`, `model-registry.json`, and metrics files.
3. Add a deterministic fixture dataset for development and regression testing.
4. Replace file-download admin generation with a real persistence path if the prototype needs multi-user workflows.
5. Separate synthetic-data generation assumptions from runtime normalization logic more explicitly.
6. Add provenance metadata to each generated metrics file, including generator version and source config hash.
7. Add validation that registry variants always point to existing metrics files and compatible metric axes.
8. Review the overall score formula and rollup policy with domain experts before using it beyond demo scenarios.

## Current Assessment

The prototype is in a strong demo/MVP state. It successfully shows the core idea: an ICD-11-based spatial model card that can reveal model quality, evidence, intended-use fit, and safeguards at both overview and condition level.

Technically, the project is simple and maintainable: static React app, generated JSON runtime tables, small component set, explicit data-loading layer, and focused utility modules. The main risks are not architectural complexity, but data validity and governance maturity. The next phase should focus less on adding UI surface area and more on hardening the data contract, tests, provenance, and validation workflow.

## Visual Redesign Plan: Model-Card Shaped Spatial Atlas

### Objective

Improve the prototype's visual alignment with the concept of model cards by replacing the current rectangular tile-map appearance with recognisable card-like radial visualizations while preserving the existing model-card logic, ontology bindings, filters, metric views, search, drill-down, details panel, and export behavior.

The desired end state is:

- Atlas level: one fixed circular model-card overview divided into equal-area chapter sectors.
- Each chapter sector: filled with smaller bubbles representing the chapter's child concepts.
- Chapter identity: visible icon overlay and concise chapter label for fast recognition.
- Level 2 chapter view: one full-circle annular layout filled with rarity-sized bubbles for codes/conditions.
- Existing semantics: colors still represent `Overall`, `Performance`, `Evidence`, or `Intended use`.
- Existing interactions: hover tooltips, click selection, search focus, breadcrumb navigation, and details-panel behavior remain intact.

### Architectural Constraint

This redesign should not change the source-of-truth data model. The runtime contract should remain:

- `public/data/tables/atlas-base.json` provides concept hierarchy and concept metadata.
- `public/data/tables/prevalence_by_code.json` provides prevalence-like commonness tiers.
- `public/data/tables/model-registry.json` provides model/use-case variants.
- `public/data/tables/models/*.metrics.json` provides compact metric rows.
- `buildTableDataset()` continues to expose `dataset.getMetricRow(conceptId, filters)`.
- `DetailsPanel` continues to assemble condition-specific model-card content from selected concept and metric row.

The visual redesign should be implemented as a layout and rendering change around the existing view-model boundary, not as a new data pipeline or governance system.

### Current Implementation Boundary

The current atlas flow is:

1. `App.jsx` derives chapter, block, and condition groupings from the loaded dataset.
2. `buildLevelOneModel()` in `src/layout/atlasLayout.js` produces level-1 tile placements.
3. `createLevel2LayoutPayload()` and `buildLevel2ModelFromPayload()` in `src/layout/level2Layout.js` produce chapter drill-down placements.
4. `level2LayoutWorker.js` computes level-2 layouts off the main thread when possible.
5. `AtlasGrid.jsx` renders the placement model as a CSS grid of square tiles.
6. `AtlasGrid.jsx` asks `metricGetter(concept_id, filters)` for each visible concept and maps the selected metric view to color.
7. Tile selection updates `selectedConceptId`, which drives `DetailsPanel`.

The redesign should keep steps 1, 6, and 7 intact. Steps 2 through 5 are the main areas to change.

### Proposed Data Shape for New Layout Models

Introduce a shape-aware layout model that can coexist with the current grid model during development.

Recommended model fields:

```js
{
  kind: 'radial-atlas' | 'circle-chapter' | 'grid',
  width: number,
  height: number,
  regions: [
    {
      id: string,
      concept_id: string,
      label: string,
      icon: string,
      path: string,
      startAngle: number,
      endAngle: number,
      innerRadius: number,
      outerRadius: number
    }
  ],
  nodes: [
    {
      id: string,
      concept_id: string,
      parent_concept_id: string,
      x: number,
      y: number,
      r: number,
      level: number,
      frame_group_id: string,
      label: string
    }
  ]
}
```

The important rule is that every rendered bubble still carries a stable `concept_id`. This keeps metrics, search, selection, details, and export behavior compatible with the existing application state model.

### Atlas-Level Design

At the atlas level, render a fixed circular visualization:

- Divide the circle into 21 equal-angle or equal-area chapter sectors.
- Prefer equal-area chapter sectors because the user goal is that every chapter has the same area size.
- Use chapter order from ICD-11 metadata rather than prevalence order for the first implementation, unless a new explicit ordering decision is made.
- Place each chapter's child bubbles inside its sector.
- Use blocks as the first atlas-level bubble unit for the `Grouped` layout because the current level-1 grouped view is block-based.
- Optionally use top-level conditions as atlas-level bubble units for a prevalence-oriented mode, matching the current `Prevalence` behavior.
- Color each bubble using the existing metric view logic.
- Draw sector boundaries as subtle card-like dividers.
- Place a chapter icon near the radial midpoint of each sector.
- Keep labels short and rely on tooltips for full names.

The sector itself should primarily communicate chapter membership. The bubble color should communicate metric state.

### Chapter Icon Strategy

Add a small chapter-icon mapping in source code rather than changing generated data in the first iteration.

Recommended approach:

- Create a deterministic `chapterIconByConceptId` or `chapterIconByChapterNo` mapping.
- Use existing text/Unicode-safe labels only if no icon library is added.
- If adding an icon dependency is acceptable later, use a focused icon library and map each chapter to a medical/body-system icon.
- Keep the mapping non-authoritative: icons are UI hints, not clinical ontology data.

Do not store icon selections in generated runtime tables unless icons become part of the authored product contract.

### Bubble Packing Strategy

For chapter sectors, exact geometric circle packing inside arbitrary sectors can become complex. A pragmatic implementation path is:

1. Generate candidate points inside each sector using radial rings.
2. Sort candidate points from center outward or by a stable sector-local order.
3. Assign child concepts to candidates.
4. Derive bubble radii from available local spacing.
5. Resolve overlaps with a bounded relaxation pass.
6. Clip or reject bubbles that fall outside the sector boundary.

For the first implementation:

- Keep all bubbles in a chapter sector the same or near-same size.
- Vary bubble size only if it remains legible and does not weaken metric color readability.
- If varying bubble sizes are used, map size to a visual variable already in the prototype, such as prevalence score.
- Do not encode model performance in size, because color already carries metric meaning.

This avoids creating a second metric channel that users may misread.

### Level-2 Circle Design

At level 2, render the selected chapter as a circular annulus:

- One full circle fills the available atlas area, matching the atlas-level visual language.
- Each visible code/condition is represented by one rarity-sized bubble.
- Bubbles are placed in curved rows from the center outward within subchapter sectors.
- Blocks are represented through radial separators and curved perimeter labels.
- The center opening contains the rarity-size key.
- The selected condition should retain a clear selected state.
- Search focus should scroll/focus or flash the matching bubble.

The current level-2 worker remains responsible for computing the circular placement as pure data from the chapter payload.

### Rendering Strategy

Replace or extend `AtlasGrid.jsx` with a shape-aware atlas renderer.

Recommended path:

1. Keep `AtlasGrid.jsx` temporarily for the current rectangular layout.
2. Add a new renderer component, for example `AtlasRadial.jsx`.
3. In `App.jsx`, select renderer based on `viewModel.kind`.
4. Move shared metric-to-color, tooltip, selection, and legend utilities into reusable helpers if duplication grows.
5. Render radial sectors and bubbles with SVG because SVG naturally supports:
   - arcs and sector paths,
   - circular hit targets,
   - clipping paths,
   - scalable viewBox sizing,
   - accessible labels,
   - crisp boundaries.

CSS grid should not be forced to represent the radial design. It is the current renderer's main constraint.

### Interaction Preservation

The following behavior must remain unchanged from the user's perspective:

- Changing model, use case, demographic filters, or metric view recolors the visualization.
- Clicking an atlas-level bubble drills into the corresponding chapter-level view.
- Clicking a level-2 bubble selects a condition and updates the details panel.
- Clicking the selected level-2 bubble again returns selection to the chapter context where applicable.
- Search can navigate to chapters, blocks, and level-2 concepts.
- Tooltips show concept name, code/concept id, rarity, and active metric summary.
- Breadcrumbs and back button work as they do now.
- Full dataset export and per-condition export are unaffected.

Implementation should preserve current `tile.id` conventions or provide a compatibility helper so search focus and selection do not regress.

### Layout Mode Decision

There are two reasonable product paths:

1. Replace `Grouped` and `Prevalence` with the new visual system.
2. Add a new layout mode, such as `Modelcard`, while keeping `Grouped` and `Prevalence`.

Recommended path: add `Modelcard` as a new layout mode first.

Reasons:

- It preserves the current working prototype during the redesign.
- It gives a direct comparison between rectangular and model-card-shaped layouts.
- It reduces risk if radial packing needs iteration.
- It avoids changing existing user expectations before the new design is verified.

Once the new layout is validated, the old modes can be hidden or removed in a later cleanup.

### Implementation Phases

#### Phase 1: Shape-Aware View Model

- Add a radial layout model for atlas level without changing `DetailsPanel` or data loading.
- Add a circular annular layout model for level 2 using the existing chapter payload.
- Preserve concept ids, group ids, labels, and selection ids.
- Keep all metric lookup logic in the renderer or shared helper, not in the layout algorithm.

Verification:

- `npm run validate-data-config`
- `npm run build`
- Manual check that existing default rectangular mode still works if retained.

#### Phase 2: SVG Radial Renderer

- Build `AtlasRadial` for SVG sector and bubble rendering.
- Implement responsive sizing through `viewBox` and container measurement.
- Add hover tooltip behavior equivalent to `AtlasGrid`.
- Add selected and focused bubble states.
- Add keyboard focus for interactive bubbles.
- Reuse or move the existing color legend.

Verification:

- Build succeeds.
- Browser check at desktop and mobile widths.
- Confirm no blank SVG, clipped content, or overlapping controls.
- Confirm metric colors match current legend.

#### Phase 3: Atlas-Level Circle

- Divide the atlas circle into chapter sectors.
- Fill each sector with block or condition bubbles.
- Add chapter icons and labels.
- Add sector boundaries.
- Tune bubble size, padding, and label/icon placement.

Verification:

- All 21 chapters are represented.
- Every rendered bubble maps to an existing concept.
- Clicking bubbles drills into the expected chapter.
- Tooltips and color mapping match the current grid behavior.

#### Phase 4: Level-2 Circle

- Generate rarity-sized bubble positions around the full circle for the active chapter.
- Preserve block grouping with subtle separators or group labels.
- Keep expensive computation in `level2LayoutWorker.js` if needed.
- Ensure dense chapters remain responsive.

Verification:

- Dense chapters render without severe overlap.
- Search focus works for level-2 concepts.
- Selecting and deselecting a condition preserves current details-panel behavior.
- Level-2 loading and error states still work.

#### Phase 5: Polish and Accessibility

- Add accessible names for sectors and bubbles.
- Ensure focus rings are visible on SVG elements.
- Review contrast for all metric colors on bubble fills.
- Tune icons so they identify chapters without covering metric colors.
- Confirm labels do not overlap key content at common viewport sizes.
- Verify details panel remains readable alongside the new visualization.

Verification:

- Keyboard tab/enter interaction works for representative bubbles.
- Tooltip content is reachable by mouse and does not leave viewport.
- Manual visual check at small laptop, desktop, and mobile widths.

#### Phase 6: Cleanup and Default Selection

- Decide whether `Modelcard` becomes the default layout mode.
- Remove obsolete layout code only after the radial renderer is stable.
- Update documentation to describe the new visual model and any changed mode names.
- Add focused tests around layout-model generation if a test framework is introduced.

Verification:

- `npm run validate-data-config`
- `npm run build`
- Manual regression pass for model/use-case/filter/view/search/drill-down/export workflows.

### Files Likely to Change

Expected implementation files:

- `src/App.jsx`: route the selected layout mode to the appropriate view model and renderer.
- `src/components/AtlasGrid.jsx`: either keep as legacy renderer or extract shared behavior.
- `src/components/AtlasRadial.jsx`: SVG renderer for atlas and chapter circular layouts.
- `src/layout/atlasLayout.js`: add atlas-level radial layout builder.
- `src/layout/level2Layout.js`: build the full-circle chapter layout.
- `src/workers/level2LayoutWorker.js`: compute circle chapter layout payloads off the main thread.
- `src/styles.css`: add radial renderer styling, SVG focus states, responsive layout polish.
- `src/components/Controls.jsx`: add or rename layout mode option if introducing `Modelcard`.

Files that should not need source-of-truth changes for the first implementation:

- `public/data/tables/atlas-base.json`
- `public/data/tables/prevalence_by_code.json`
- `public/data/tables/model-registry.json`
- `public/data/tables/models/*.metrics.json`
- `src/data/tableDataset.js`
- `src/components/DetailsPanel.jsx`

If any of these source-of-truth files appear necessary to change, the design decision should be reviewed first.

### Risks and Mitigations

- Risk: radial packing creates visual overlap in dense chapters.
  - Mitigation: start with deterministic equal-size bubbles, cap labels, and rely on tooltips.

- Risk: chapter icons obscure metric colors.
  - Mitigation: keep icons small, low-contrast, and outside the densest bubble area where possible.

- Risk: users misinterpret bubble size as model quality.
  - Mitigation: avoid performance-based sizing; if size varies, document it as prevalence or remove size variation.

- Risk: circular layouts become unreadable for chapters with many conditions.
  - Mitigation: equal-size bubbles, scalable SVG, optional zoom/pan later if required.

- Risk: replacing `AtlasGrid` breaks search focus and selection.
  - Mitigation: preserve stable node ids and implement compatibility helpers for `LV1-*` and `LV2-*` ids.

- Risk: implementation grows into a new visualization system.
  - Mitigation: keep the data contract unchanged and make the renderer consume the same concept ids and filters.

### Open Design Decisions

- Should atlas-level bubbles represent blocks, top-level conditions, or switch by layout mode?
- Should chapter sectors be ordered strictly by ICD-11 chapter number or by a model-card-specific grouping?
- Should bubble size vary by prevalence, remain equal, or only vary in atlas-level sectors?
- Which icon vocabulary should be used for ICD-11 chapters?
- Should `Modelcard` be a new layout mode first, or should it replace the current default immediately?
- How much chapter text should remain visible once icons are introduced?

Recommended initial answers:

- Use blocks for atlas-level grouped layout.
- Use ICD-11 chapter order.
- Keep level-2 bubbles equal size.
- Keep atlas-level bubble size equal in the first pass, then evaluate prevalence sizing.
- Add `Modelcard` as a new layout mode first.
- Use short labels plus tooltips rather than long visible chapter names.

### Acceptance Criteria

The redesign should be considered successful when:

- The atlas first impression clearly reads as a model-card-shaped circular overview rather than a rectangular map.
- Every chapter has an equal-area sector at atlas level.
- Every chapter sector has a visible icon and concise identity marker.
- Level 2 uses a full-circle annular bubble layout consistent with the atlas view.
- Metric color semantics remain unchanged.
- Existing filters, metric views, search, drill-down, selection, details panel, and exports continue to work.
- The implementation does not alter generated runtime data contracts.
- The app builds successfully.
- Manual visual checks confirm that the layout is not blank, clipped, or incoherently overlapping on common viewport sizes.
