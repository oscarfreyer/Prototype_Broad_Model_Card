# Active Task Specification: Multimorbidity Disease-Space Mode

## Status

Implemented on 2026-06-14 after the user explicitly approved the goal, key decisions, and evaluation criteria.

## Goal

Add a third application mode, `Multimorbidity`, that lets users explore actual model performance for available disease combinations across the ICD-11 atlas.

The core interaction is an arbitrary-depth disease-combination path:

1. The user enters `Multimorbidity` mode.
2. The atlas uses the existing disease modelcard visual language.
3. The user selects a first disease.
4. The atlas colors only diseases with available multimorbidity data for that selected disease; unavailable diseases are plain grey.
5. The user selects a second disease.
6. The details panel shows actual multimorbidity metrics for that disease pair using the same metric maps as the current modelcard views.
7. The atlas then colors only diseases with available next-step data for adding a third disease.
8. The same pattern continues for arbitrary depth until no deeper stored combination exists.

The feature should help users identify weak regions, compare model behavior, and find multimorbidity evidence gaps while preserving the prototype's existing look and behavior.

## Audience And Mode Model

- Add `Multimorbidity` as a third top-level mode beside `Simple` and `Expert`.
- `Simple` and `Expert` remain the existing single-disease modes.
- `Multimorbidity` is a dedicated workflow, not a nested Simple/Expert submode.
- The multimorbidity details panel should support both plain-language and expert-relevant information in one coherent panel, because the target audience includes both plain-language and expert users.

## Core UX Decisions

- Disease combinations are built by selecting diseases directly on the atlas.
- Selecting a disease already present in the current combination removes it from the combination path.
- Provide clear `Back` and `Reset` controls for combination navigation.
- Unavailable candidate diseases are plain grey, with no special warning styling.
- Selected diseases must have a distinct locked/selected visual treatment that fits the existing atlas style.
- At depth 0, the atlas should color diseases that can start at least one known multimorbidity path.
- At depth 1 or greater, the atlas should color only diseases that can extend the current selected combination.
- At depth 2 or greater, the details panel should show the actual metric row for the selected combination.
- At depth 1, the details panel should explain that the user should select another disease to inspect pair performance.
- If no deeper combination exists, the current selected combination remains visible and the rest of the atlas is grey.

## Metric Views

Multimorbidity mode uses the same metric view set as the current app:

- `Overall`
- `Performance`
- `Evidence`
- `Intended use`

The active metric view determines the color of available multimorbidity candidates and the selected combination summary, using the same grading and legend semantics as single-disease mode where possible.

## Data Contract

Multimorbidity metrics must be stored as runtime JSON data, similar to existing single-disease performance data, and loaded for the active model/use case.

Use a separate multimorbidity metrics file per model/use case, for example:

```text
public/data/tables/models/syngpt-2.0.clinician-facing-cdss.multimorbidity.metrics.json
```

The model registry should reference multimorbidity metrics when available for a model/use-case variant. Models or use cases without multimorbidity metrics should still work in existing single-disease modes.

Combination data principles:

- A disease combination is an unordered canonical set of condition concept ids.
- The user's selection order affects navigation history but not metric lookup identity.
- `Diabetes + Hypertension` and `Hypertension + Diabetes` resolve to the same stored metric row.
- Arbitrary combination depth is supported by data lookup, not hardcoded UI limits.
- Stored metric rows should reuse the existing compact tuple style and metric `row_format` wherever practical.
- Multimorbidity rows must support the same demographic combo axes as the current single-disease metrics where available.
- Missing multimorbidity data must not be silently inferred from single-disease data.

Expected high-level shape:

```json
{
  "schema_version": 1,
  "model_version": "SynGPT-2.0",
  "use_case": "Clinician Facing CDSS",
  "combo_definitions": [],
  "row_format": ["perf", "ci_low", "ci_high", "evidence_grade"],
  "combinations": [
    {
      "condition_ids": ["5A11", "BA00"],
      "label": "Type 2 diabetes mellitus + Hypertension",
      "rows": []
    }
  ]
}
```

The final field names may differ if implementation discovers a cleaner fit with existing loaders, but the durable contract must preserve canonical unordered combination keys, model/use-case scoping, combo definitions, row format, and actual stored multimorbidity metrics.

## Initial Synthetic Dataset

Synthetic multimorbidity data is acceptable for the prototype, but must be clearly treated as synthetic demo data and must not imply clinical validity.

Seed common, clinically recognizable combinations, prioritizing metabolic and cardiovascular disease clusters:

- Type 2 diabetes mellitus + Hypertension
- Type 2 diabetes mellitus + Obesity
- Type 2 diabetes mellitus + Chronic kidney disease
- Hypertension + Chronic kidney disease
- Hypertension + Ischaemic heart disease
- Obesity + Hypertension
- Obesity + Type 2 diabetes mellitus + Hypertension
- Type 2 diabetes mellitus + Hypertension + Chronic kidney disease
- COPD + Heart failure
- Depression + Type 2 diabetes mellitus
- Metabolic-syndrome-style path where atlas concepts are available, such as Obesity + Hypertension + Type 2 diabetes mellitus + Dyslipidaemia

During implementation, exact ICD-11 concept ids and labels must be selected from the existing atlas concepts rather than invented.

## Rollup And Coloring Rules

- Condition tiles with available next-step multimorbidity data are colored according to the active metric view.
- Condition tiles without available next-step data are plain grey.
- Selected condition tiles remain visually selected regardless of candidate availability.
- Chapter and block rollups in multimorbidity mode should color only when they contain at least one available candidate disease.
- Rollups should use the weakest/worst available child candidate metric rather than an average, so weak multimorbidity regions remain visible.
- Rollups with no available candidate data are grey.
- Existing single-disease rollup behavior remains unchanged outside `Multimorbidity`.

## Details Panel Requirements

The multimorbidity details panel should show:

- Current selected disease combination.
- Active model, use case, demographic lenses, and metric view.
- Actual metric values for the selected combination when depth is at least 2.
- Plain-language interpretation of performance, evidence, intended-use fit, and warnings.
- Expert-level fields consistent with existing modelcard details, including confidence interval, evidence grade, validation type, sample/study/site fields where available, intended-use level, and safeguards.
- Empty/intermediate state for depth 0 and depth 1.
- Clear synthetic-data limitation text consistent with the rest of the prototype.

## Non-Goals For First Implementation

- Do not add backend services, databases, authentication, audit logging, or external clinical data ingestion.
- Do not infer unavailable multimorbidity metrics by averaging or combining single-disease metrics.
- Do not redesign the atlas visual system.
- Do not change existing Simple or Expert single-disease behavior except where shared controls need minimal integration for the new mode.
- Do not add new dependencies without explicit approval.

## Verification Criteria

Functional checks:

- `Simple` and `Expert` modes continue to behave as before for single-disease exploration.
- `Multimorbidity` appears as a third top-level mode.
- At depth 0, only diseases that can start a known multimorbidity path are colored.
- Selecting a disease changes candidate coloring to diseases with available pair data.
- Selecting a second disease shows actual pair metrics in the details panel.
- Selecting a third or later disease continues the same data-driven path behavior.
- Selecting an already-selected disease removes it from the combination.
- Unavailable diseases are plain grey.
- The same metric map selector controls `Overall`, `Performance`, `Evidence`, and `Intended use` coloring in multimorbidity mode.
- Model/use-case switching respects whether multimorbidity data exists for the active selection.

Data validation checks:

- Runtime validation rejects malformed multimorbidity metrics files.
- Runtime validation rejects unknown condition ids, duplicate canonical combination keys, invalid row tuples, and registry references to missing multimorbidity files.
- Existing runtime table validation still passes for single-disease files.

Automated verification:

- `npm test` passes.
- `npm run validate-data-config` passes after multimorbidity validation is added.
- `npm run build` passes.
- `git diff --check` passes.

Manual/browser verification:

- Validate the main multimorbidity flow at desktop size.
- Confirm selected and candidate tile states are visually clear.
- Confirm atlas and legend styling fit the existing prototype.
- Confirm no horizontal overflow and no console errors.
- Confirm existing Simple and Expert flows still work after adding the third mode.

## Implementation Notes

- `Multimorbidity` is implemented as the third top-level mode beside `Simple` and `Expert`.
- The first runtime seed covers `SynGPT-2.0` and `MediCore-2.5` for `Clinician Facing CDSS` and `Discharge letter generation`.
- Multimorbidity metrics are stored in optional per-model/use-case `*.multimorbidity.metrics.json` files referenced by `multimorbidity_metrics_file` in the runtime model registry.
- The first seed stores all-population rows and falls back to those rows for specific demographic lenses until richer multimorbidity subgroup data is available.
- Browser verification covered mode switching, pair and triple selection, deselect-by-click, metric map switching, Simple/Expert return paths, selected/candidate counts, and horizontal overflow checks. The in-app browser screenshot command timed out, so screenshot-based visual review was not completed.
