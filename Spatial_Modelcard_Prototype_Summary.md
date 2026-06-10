# Spatial Modelcard Prototype Summary

## Executive Summary

This prototype explores a different kind of model card for healthcare AI: not a single static document, but an interactive, ontology-grounded atlas that maps model quality across the ICD-11 disease space. Instead of asking a reader to interpret one aggregate performance number for an entire model, the system exposes how quality, evidence, and intended-use fit vary by condition, task, and population slice.

The current implementation is a client-side React application backed by generated JSON tables. It combines:

- an ICD-11 hierarchy represented as a spatial atlas,
- synthetic prevalence and model-quality signals,
- multiple model versions and use-case variants,
- demographic lenses for age, sex, and ethnicity,
- a detailed side-panel that turns a selected condition into a compact, audience-specific model card.

The prototype is already coherent enough to demonstrate the concept, the user interaction model, the data contract, and a plausible evaluation framework. It is not yet a full system. The data are synthetic, model governance is manual, and there is no backend, audit layer, or real evidence ingestion pipeline.

## What Problem the Prototype Tries to Solve

Conventional model cards are usually linear documents. They are useful for reporting, but they are weak at showing how model quality varies across a large clinical domain. In healthcare, a model may be strong for some diagnoses, weak for others, in scope for some populations, and out of scope for others. A single page or a small set of tables makes it hard to see:

- where the model is strong versus weak across the disease landscape,
- how intended use changes by condition and cohort,
- whether evidence quality keeps pace with claimed capability,
- how different model versions compare across the same ontology,
- where safeguards should be applied before deployment.

The prototype addresses this by making the model card spatial. It treats the ICD-11 hierarchy as navigable structure, then overlays model metrics on top of that structure. The result is closer to a risk-and-coverage map than a static disclosure document.

## Core Idea

The central idea is a "spatial model card":

- `Space`: the ICD-11 ontology provides a clinically meaningful map of conditions.
- `Metrics`: each condition can carry performance, evidence, and intended-use signals.
- `Aggregation`: higher ontology levels summarize children, so chapters and blocks also become reportable units.
- `Interaction`: users move between overview and detail, rather than reading a fixed narrative from top to bottom.
- `Audience adaptation`: the same underlying record can be shown in a patient-friendly or expert-facing form.

In other words, the prototype reframes a model card from a static artifact into an exploratory interface for capability, evidence, and safety communication.

## Prototype Scope

The current prototype covers a meaningful but deliberately limited slice of the full vision.

### In Scope

- Interactive atlas of the ICD-11 hierarchy.
- Model selection across multiple versions.
- Use-case selection across multiple model/use-case variants.
- Demographic filters for age, sex, and ethnicity.
- Four primary views: `Overall`, `Performance`, `Evidence`, `Intended use`.
- Drill-down from high-level disease areas to condition-level detail.
- Search by ICD-11 code or partial condition name.
- Detailed condition card with warnings and safeguards.
- Export of per-condition detail as JSON and PDF.
- Admin workflow for generating a new model/use-case dataset.
- Build scripts for generating and validating synthetic runtime tables.

### Out of Scope

- Real clinical outcome data ingestion.
- Real regulatory or institutional governance workflows.
- Authentication, authorization, audit logging, or approval chains.
- Longitudinal monitoring and post-deployment drift analysis.
- External evidence retrieval from literature or registries.
- Real deployment integration into EHR or clinical workflow systems.
- Human factors validation or clinical usability studies.

## Prototype Inventory

At the time of this summary, the generated runtime dataset contains:

- `21` ICD-11 chapters.
- `225` blocks.
- `2,400` top-level condition categories used as the main evaluable units.
- `11,042` additional high-depth ICD categories represented in the hierarchy.
- `13,688` total concepts in the atlas graph.
- `7` model entries in the runtime registry.
- `10` generated model/use-case metric files.
- `5` observed use-case labels in the runtime registry: `Clinician Facing CDSS`, `Discharge letter generation`, `CDSS`, `Radiology image analysis`, and `Skin lesion CDSS`.

The ontology metadata reports ICD-11 MMS as the reference classification, with the generated atlas based on the `Version:2026 Jan 17 - 05:30 UTC` release metadata stored in the runtime tables.

## Rationale for the Approach

The approach is motivated by several design claims.

### 1. A model card should expose local variation, not only global averages

Clinical AI systems rarely behave uniformly across all diseases and populations. A spatial atlas makes non-uniformity visible.

### 2. Intended use is as important as performance

A model can perform well numerically and still be inappropriate for a condition, workflow, or population. The prototype therefore treats intended-use alignment as a first-class signal rather than as prose buried in a disclaimer section.

### 3. Evidence quality should be inspectable, not implicit

Performance numbers without study context can be misleading. The prototype includes validation type, study count, sites, sample size, and peer-reviewed study count, then derives an evidence grade from those components.

### 4. Safety communication should be actionable

Instead of only showing metrics, the interface surfaces warnings and recommended safeguards. This makes the model card more operational and closer to deployment decision support.

### 5. One representation should support different audiences

Patients and experts do not need the same language. The prototype keeps one underlying record but provides two explanation modes.

## Requirements the Prototype Appears to Satisfy

### Functional Requirements

- Represent the clinical domain using a recognized hierarchy rather than a flat label list.
- Allow users to compare multiple models and model versions.
- Allow a model to have multiple intended use cases.
- Support subgroup analysis using demographic lenses.
- Show condition-level quality indicators and higher-level rollups.
- Make intended-use fit visible at the same level as performance and evidence.
- Provide drill-down and search across a large ontology.
- Provide a detailed explanation panel for the selected concept.
- Provide an exportable artifact per condition.
- Support addition of new models without editing core UI code.

### Information Requirements

- Store a canonical concept hierarchy.
- Store prevalence-like weights for disease concepts.
- Store model registry metadata separately from metric payloads.
- Store condition-level metric rows in a compact, serializable format.
- Preserve enough metadata to reconstruct higher-level rollups on demand.

### System Requirements

- Run as a static client-side application.
- Load runtime data from JSON files.
- Keep interaction responsive even when computing dense layouts.
- Support deterministic build-time generation of synthetic artifacts.
- Validate configuration inputs before data generation.

### Communication Requirements

- Make uncertainty and missing evidence explicit.
- Translate raw signals into grades and warnings.
- Present the same concept in both lay and expert language.
- Offer downloadable outputs for documentation and sharing.

## Conceptual Model

The prototype models the world through four linked entities.

### 1. Concept

A concept is a node in the ICD-11 hierarchy. Concepts have:

- an identifier,
- a parent-child relationship,
- a level in the hierarchy,
- a display label,
- ICD code information,
- a prevalence score when relevant.

The hierarchy is simplified into three primary display levels:

- `Level 0`: chapter,
- `Level 1`: block,
- `Level 2`: category/condition.

Higher-depth ICD categories also exist. These are included in the data model, but the primary evaluable units are the top-level condition categories. Deeper categories can inherit metric anchors from their top-level counterparts.

### 2. Context

A context is the combination of:

- model version,
- use case,
- clinical context,
- age lens,
- sex lens,
- ethnicity lens.

This turns the model card into a multidimensional object rather than a single record.

### 3. Metric Row

For a given condition and context, the system stores a metric row with fields such as:

- performance score,
- confidence interval,
- evidence grade,
- validation type,
- study count,
- peer-reviewed study count,
- sample size,
- site count,
- intended-use coverage,
- intended-use level,
- warning codes.

### 4. Derived Card

The visible "model card" in the side panel is derived from the metric row plus context metadata. It is not stored as a separate canonical object. This is important: the model card is a view assembled from normalized data.

## User Experience Model

The main user journey is:

1. Select a model and use case.
2. Select a metric view and a population lens.
3. See the disease space recolored according to the chosen metric.
4. Drill from the atlas overview into a chapter-level matrix.
5. Select a condition.
6. Review the condition-specific model card, warnings, and safeguards.
7. Export the result if needed.

The interface supports two complementary ways of reading the data:

- `Overview-first`: identify hotspots and broad regions of concern.
- `Condition-first`: search for a condition and inspect its local card.

## UI Modules

The prototype is organized around a small number of visible modules.

### 1. Controls Header

The controls header provides:

- model selection,
- use-case selection,
- demographic lens filters,
- metric view selection,
- layout mode selection,
- label toggle,
- search,
- breadcrumb navigation,
- export of the current assembled dataset.

This module acts as the global state entry point for the atlas.

### 2. Atlas Grid

The atlas grid is the main visualization surface. It renders tiles for the active ontology level and colors them based on the selected view:

- `Overall`: composite quality score,
- `Performance`: measured performance grade,
- `Evidence`: evidence strength grade,
- `Intended use`: in-scope vs partially in-scope vs out-of-scope.

It also shows tooltips, legends, labels, and selection state.

### 3. Details Panel

The details panel turns the selected concept into a condition-specific model card. It includes:

- concept identity and hierarchy,
- model and population context,
- four summary cards,
- warnings,
- recommended safeguards,
- JSON and PDF export.

It also supports `Patient view` and `Expert view`, which rephrase explanations without changing the underlying facts.

### 4. Search Results Module

Search supports ICD code fragments and free-text name matching. When multiple hits exist, the results are shown in the details panel so users can navigate directly to the correct concept.

### 5. Admin Application

The admin application is a separate entry point. It allows an operator to:

- load the current runtime tables,
- define a new model name and release,
- select or type a use case,
- generate a synthetic metric file for that model/use-case pair,
- generate an updated model registry payload,
- download both files for manual placement into the runtime data directory.

This is a prototype authoring workflow, not yet a production administration system.

## Data Artifacts

The runtime architecture is table-based. Four artifact types matter.

| Artifact | Purpose |
| --- | --- |
| `atlas-base.json` | Canonical concept hierarchy, metric axes, and top-level condition ids |
| `prevalence-by-code.json` | Canonical mapping from ICD code to synthetic prevalence score |
| `model-registry.json` | Registry of models, metadata, default use cases, and links to metrics files |
| `models/*.metrics.json` | One file per model/use-case pair containing compact condition-level metric rows |

This separation is conceptually strong because it isolates:

- ontology structure,
- prevalence priors,
- model inventory,
- model-specific evidence/performance payloads.

## Data Generation Logic

The prototype depends heavily on build-time generation.

### ICD Hierarchy

The hierarchy is built from ICD-11 source data into a concept graph containing chapters, blocks, top-level categories, and higher-depth categories.

### Synthetic Prevalence

Prevalence is not real epidemiology. It is synthetically estimated from:

- chapter-level base prevalence priors,
- title-based regex rules that increase or decrease prevalence likelihood,
- deterministic seeded noise,
- optional condition overrides.

This produces a prevalence score per ICD code, which is then used both as a display cue and as a weighting factor for rollups.

### Synthetic Model Metrics

Model metrics are generated from a combination of:

- disease prevalence,
- use-case effects,
- demographic lens effects,
- chapter-specific adjustments,
- per-model effects,
- seeded stochasticity,
- rules about missing performance or missing validation data.

The system then derives:

- confidence intervals,
- intended-use coverage,
- validation type,
- study and site counts,
- peer-reviewed study counts,
- evidence grade,
- warnings.

The output is synthetic but structurally realistic enough to exercise the interface and data model.

## Metric Design

The prototype uses four main metric families.

### 1. Performance

Performance is represented as a numeric score between `0` and `1`, then mapped to a grade:

- `A`: `>= 0.90`
- `B`: `0.80-0.899`
- `C`: `0.70-0.799`
- `D`: `0.60-0.699`
- `E`: `0.50-0.599`
- `F`: `< 0.50`

Confidence intervals are also tracked.

### 2. Evidence

Evidence is derived from a composite signal based on:

- validation type,
- number of studies,
- number of sites,
- number of peer-reviewed studies,
- sample size.

The evidence signal is weighted as:

- `0.33` validation type score,
- `0.17` study count score,
- `0.12` site count score,
- `0.18` peer-review score,
- `0.20` sample-size score.

Additional penalties are applied for rare conditions and for chapter `06` in clinician-facing CDSS mode. The resulting score is then mapped to an evidence grade from `A` to `F`.

### 3. Intended Use

Intended use is modeled as an explicit scope variable with three normalized states:

- `in_scope`,
- `partially_in_scope`,
- `out_of_scope`.

This is important because the system does not let performance dominate the interpretation of whether a model should be used at all.

### 4. Overall Score

The overall score combines performance, evidence, and intended-use fit. The implementation uses:

- `0.35` performance grade score,
- `0.20` raw performance value,
- `0.30` evidence grade score,
- `0.15` intended-use score.

If the condition is out of scope, or if performance/evidence are missing, the system shows `No overall score` rather than manufacturing a misleading composite.

## Rollup and Aggregation Logic

The prototype does not store only leaf-level records. It computes meaningful rollups for blocks and chapters.

### Condition Level

Condition rows come from compact arrays stored in the per-model metrics files. A row format definition tells the runtime how to decode each tuple.

### Block and Chapter Level

Higher-level nodes are aggregated from child condition rows:

- prevalence-weighted averages are used for most rollups,
- intended-use coverage is derived from child scope states,
- warnings are aggregated when they appear often enough among children,
- clinician-facing CDSS rollups use a conservative lower-end aggregation for performance rather than a simple mean.

This makes the overview tiles interpretable while still grounded in the underlying condition rows.

## Layout Model

The "spatial" part of the model card is not arbitrary. The prototype has two layout modes.

### Grouped Layout

Grouped layout preserves the ontology grouping:

- level 1 view arranges blocks under chapters,
- level 2 view arranges conditions under blocks.

The algorithm tries to create compact, legible balanced matrices. Layout tuning parameters are partly hand-set and partly optimized offline.

### Prevalence Layout

Prevalence layout reorders conditions by prevalence and places them radially. This gives a different reading mode: instead of preserving the hierarchy visually, it emphasizes how common or rare the represented areas are.

### Worker-Based Level-2 Rendering

The more detailed level-2 layout is computed in a Web Worker and cached by chapter and layout mode. This keeps the UI responsive when moving into dense disease regions.

## Warning and Safeguard Model

The details panel contains a small but important governance layer.

Warnings include examples such as:

- outside intended use,
- clinician review required,
- performance below target,
- no performance data,
- no validation data,
- high uncertainty,
- limited validation depth,
- low support for rare conditions.

From these signals, the system derives suggested safeguards such as:

- block unsupported use,
- require human confirmation,
- collect local validation evidence,
- tighten uncertainty monitoring,
- strengthen validation depth,
- maintain clinician-in-the-loop governance.

This is one of the most promising parts of the prototype because it shifts the model card from passive documentation toward operational decision support.

## Administrative and Authoring Workflow

The current authoring flow is deliberately lightweight:

1. Load the existing registry and atlas base.
2. Enter a new model name and release.
3. Select a supported use case or define a custom one.
4. Generate a synthetic metrics payload for all top-level conditions and all demographic combinations relevant to that use case.
5. Download a new `model-registry.json` and the new metrics file.
6. Manually move those files into the runtime data directory.

This proves that the data contract is extensible, but it also reveals one of the biggest gaps between prototype and product: curation is still manual and file-based.

## Technical Architecture

The architecture is intentionally simple.

```mermaid
flowchart LR
    A["ICD-11 hierarchy source"] --> B["Build/generation scripts"]
    C["Prevalence rules and model registry config"] --> B
    B --> D["atlas-base.json"]
    B --> E["prevalence-by-code.json"]
    B --> F["model-registry.json"]
    B --> G["model metrics files"]
    D --> H["Runtime dataset loader"]
    E --> H
    F --> H
    G --> H
    H --> I["React atlas viewer"]
    I --> J["Controls"]
    I --> K["Atlas grid"]
    I --> L["Details panel"]
    D --> M["Admin app"]
    E --> M
    F --> M
```

### Architectural Characteristics

- Frontend-only runtime.
- Static JSON tables as the application data layer.
- No database and no API server.
- On-demand decoding and aggregation in the browser.
- Web Worker for expensive level-2 layout computation.
- Separate admin entry point for data generation.

This is appropriate for a prototype because it minimizes infrastructure complexity while still validating the core interaction pattern.

## Module-Level Architecture

The implementation can be understood as six subsystems.

### 1. Viewer Application

Responsible for:

- global UI state,
- active filters,
- level navigation,
- search behavior,
- export of assembled dataset,
- orchestration of layout models and selected concept state.

### 2. Dataset Loader and Normalizer

Responsible for:

- loading table config,
- loading the currently selected model metrics file,
- normalizing registry variants,
- decoding compact metric tuples,
- exposing `getMetricRow(conceptId, combo)` as the core runtime query primitive.

### 3. Metrics and Grading Engine

Responsible for:

- performance grading,
- evidence signal computation,
- intended-use scoring,
- overall score derivation,
- rollup generation,
- fallback handling for missing validation fields.

### 4. Layout Engine

Responsible for:

- grouped and prevalence-based layouts,
- heading compression for labels,
- run balancing,
- spatial compaction,
- level-1 and level-2 tile placement.

### 5. Details and Governance Layer

Responsible for:

- expert and patient phrasing,
- warning ranking,
- safeguard generation,
- exportable per-condition card construction.

### 6. Authoring and Build Tooling

Responsible for:

- synthetic dataset generation,
- prevalence generation,
- runtime table building,
- data configuration validation,
- admin-side model/use-case generation.

## Why the Prototype Is Convincing

The prototype is stronger than a mockup because it already demonstrates several non-trivial design properties.

- It has a stable data contract rather than hard-coded screens.
- It separates ontology, registry, prevalence, and metric payloads cleanly.
- It supports multiple models and multiple use-case variants.
- It treats intended use and evidence as first-class dimensions.
- It supports audience adaptation without duplicating the data model.
- It includes export, search, drill-down, aggregation, and layout strategies.
- It already exposes the difference between overview-level safety communication and condition-level inspection.

These are exactly the kinds of properties a paper can discuss as a prototype contribution.

## Current Limitations

The prototype is still clearly an MVP and should be described honestly as such.

### Data Limitations

- All metric values are synthetic.
- Prevalence is heuristic and rule-generated, not epidemiologically validated.
- Evidence metadata are simulated.
- Missingness patterns are synthetic.
- Intended-use coverage is derived from rules, not from clinical labeling or policy review.

### Product Limitations

- There is no backend or persistent data service.
- Adding models still requires manual file handling.
- There is no version history, approval workflow, or audit trail.
- There is no user management or role-based access control.
- There is no monitoring of deployed behavior over time.

### Scientific Limitations

- The current scoring scheme is plausible but not validated.
- The choice of weights and thresholds is heuristic.
- There is no user study showing that spatial model cards improve understanding or decision quality.
- There is no comparison against conventional model cards in terms of usability or governance value.

### Regulatory and Clinical Limitations

- The system does not constitute validated clinical decision support.
- It does not provide traceable evidence provenance.
- It does not yet map to a formal regulatory documentation framework.

## What This Prototype Demonstrates Conceptually

For a paper, the most important claim is not "we built a React app." The important claim is that model-card information can be reorganized into a structured, spatial, filterable representation that better matches the complexity of clinical AI deployment.

The prototype demonstrates that:

- a model card can be ontology-aware,
- a model card can be context-conditional,
- model performance and deployment scope can be shown together,
- safety communication can be embedded into the card itself,
- one system can support both exploratory overview and focused condition-level documentation.

That is the research contribution to foreground.

## Next Steps Toward a Fully Fledged System

Turning this prototype into a full system requires work across data, product, governance, and evaluation.

### 1. Replace synthetic data with real evidence pipelines

The highest-priority step is to move from generated placeholder data to traceable inputs:

- ingest real model evaluation outputs,
- ingest real evidence metadata,
- link claims to study protocols, publications, and sites,
- store provenance for every reported value.

### 2. Add a proper backend and persistent data model

The current file-based architecture is sufficient for prototyping but not for operations. A production system needs:

- a persistent database,
- APIs for model, use-case, and evidence records,
- versioned storage of metric snapshots,
- transactional updates rather than manual file replacement.

### 3. Formalize the schema

The table contract should be turned into a documented versioned schema with:

- explicit entity definitions,
- validation rules,
- migration strategy,
- compatibility guarantees across releases.

### 4. Build a real authoring workflow

The admin tool should become a governed workflow rather than a JSON generator:

- create and edit model entries in-app,
- attach evidence sources,
- approve or reject use-case claims,
- track who changed what and when,
- publish reviewed updates to the live atlas.

### 5. Add evidence provenance and explainability

Every visible claim should be traceable:

- performance values should link to evaluation runs,
- evidence grades should decompose into source studies,
- intended-use decisions should link to policy or review artifacts,
- warnings and safeguards should cite the rules that triggered them.

### 6. Support longitudinal monitoring

A full system should not only describe a model at one point in time. It should also support:

- time-based snapshots,
- drift and recalibration tracking,
- subgroup monitoring,
- changes in evidence maturity over time,
- alerts when a previously acceptable region becomes unsafe.

### 7. Improve the ontology and concept handling

The current ICD-based approach is a strong starting point, but production usage will need:

- clearer handling of multi-morbidity and cross-cutting conditions,
- support for alternate ontologies or specialty taxonomies,
- configurable aggregation rules,
- better treatment of higher-depth categories and inherited metrics.

### 8. Validate the scoring model

The scoring model should be empirically reviewed and likely revised:

- justify weights and thresholds,
- compare alternative aggregation strategies,
- calibrate evidence scoring with domain experts,
- test whether the overall score is interpretable and useful.

### 9. Evaluate user experience and decision value

A paper-worthy next phase should include user studies:

- compare spatial versus conventional model cards,
- test clinician understanding,
- test governance review efficiency,
- test whether warnings and safeguards are acted on appropriately,
- evaluate patient-facing comprehension of the lay view.

### 10. Add governance, security, and compliance features

For real-world deployment, the system needs:

- authentication and role-based access control,
- audit logs,
- approval workflows,
- retention and archival policies,
- alignment with institutional and regulatory documentation requirements.

### 11. Integrate with operational systems

The full system should eventually connect to:

- model registries,
- MLOps pipelines,
- evaluation stores,
- document repositories,
- possibly EHR-facing deployment governance tools.

### 12. Expand outputs beyond static export

The current JSON and PDF export are useful, but a full system should also support:

- persistent shareable links,
- report templates for review boards,
- comparison views between model versions,
- machine-readable policy artifacts,
- batch exports for portfolio governance.

## Recommended Positioning for a Paper

If this becomes a paper, the prototype is best positioned as:

- a design and systems prototype for spatial model cards,
- a proposal for ontology-grounded model transparency in healthcare AI,
- an interaction model for combining capability, evidence, and scope,
- a proof of concept that model cards can become navigable governance interfaces rather than static appendices.

The strongest paper narrative is likely:

1. Conventional model cards flatten clinically heterogeneous behavior.
2. Healthcare AI needs condition-aware, scope-aware transparency.
3. A spatial model card can provide that by aligning model documentation with a clinical ontology.
4. This prototype demonstrates the data model, interface logic, and governance affordances needed to make that idea concrete.

## Bottom Line

The prototype is already a credible proof of concept for a spatial, ontology-aware model card system. Its main innovation is not any one metric or visualization technique in isolation, but the combination of:

- ontology-grounded navigation,
- context-conditional model evaluation,
- explicit intended-use representation,
- audience-adaptive explanation,
- and safety-oriented warnings and safeguards.

What it still lacks is the production substrate: real evidence, provenance, governance workflows, persistent infrastructure, and empirical validation. Those gaps define the roadmap from prototype to fully fledged system.
