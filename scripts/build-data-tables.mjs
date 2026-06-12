import fs from 'node:fs';
import path from 'node:path';
import generateSynthDataset from '../src/data/generateSynth.js';
import { PREVALENCE_BY_CODE_DATASET } from '../src/data/config/prevalenceByCode.js';
import { DEFAULT_MODEL_VERSION, MODEL_REGISTRY } from '../src/data/config/modelRegistry.js';

const TABLES_DIR = path.resolve('public/data/tables');
const MODELS_DIR = path.join(TABLES_DIR, 'models');

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function writeJson(filePath, payload, spacing = 0) {
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, spacing)}\n`, 'utf8');
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function conceptDepthInKind(concept) {
  const depth = Number(concept?.depth_in_kind);
  return Number.isFinite(depth) && depth > 0 ? depth : 1;
}

function buildComboDefinitions(metricAxes, taskModeFilter = null) {
  const combos = [];
  metricAxes.task_mode.forEach((task_mode) => {
    if (taskModeFilter && task_mode !== taskModeFilter) {
      return;
    }
    metricAxes.context.forEach((context) => {
      metricAxes.age_lens.forEach((age_lens) => {
        metricAxes.sex_lens.forEach((sex_lens) => {
          metricAxes.ethnicity_lens.forEach((ethnicity_lens) => {
            combos.push({ task_mode, context, age_lens, sex_lens, ethnicity_lens });
          });
        });
      });
    });
  });
  return combos;
}

function sanitizeFileStem(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function useCasesForModel(modelEntry) {
  return Array.isArray(modelEntry.use_cases)
    ? modelEntry.use_cases.map((value) => String(value || '').trim()).filter(Boolean)
    : [];
}

function encodeRow(row) {
  return [
    row.perf,
    row.ci_low,
    row.ci_high,
    row.evidence_grade,
    row.n_samples,
    row.n_sites,
    row.n_studies,
    row.peer_reviewed_studies,
    row.validation_type,
    row.in_intended_use ? 1 : 0,
    row.intended_use_coverage,
    row.intended_use_level,
    Array.isArray(row.warnings) ? row.warnings : []
  ];
}

function hash32(input) {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function unitRandom(seed) {
  return hash32(seed) / 0xffffffff;
}

function intendedUseLevelFromFlag(inIntendedUse) {
  return inIntendedUse ? 'in_scope' : 'out_of_scope';
}

function applyRealismToRow(row, { modelVersion, useCase, conditionId, combo }) {
  const inIntendedUse = Boolean(row?.in_intended_use);
  const baseWarnings = Array.isArray(row?.warnings) ? [...row.warnings] : [];

  const seedBase = `${modelVersion}|${useCase}|${conditionId}|${combo.context}|${combo.age_lens}|${combo.sex_lens}|${combo.ethnicity_lens}`;
  const missingPerfProbability = inIntendedUse ? 0.02 : 0.34;
  const hasPerformance = unitRandom(`${seedBase}|missing-perf`) >= missingPerfProbability;

  let perf = hasPerformance ? row.perf : null;
  let ciLow = hasPerformance ? row.ci_low : null;
  let ciHigh = hasPerformance ? row.ci_high : null;
  let evidenceGrade = hasPerformance ? row.evidence_grade : null;
  let nSamples = hasPerformance ? row.n_samples : null;
  let nSites = hasPerformance ? row.n_sites : null;
  let nStudies = hasPerformance ? row.n_studies : null;
  let peerReviewedStudies = hasPerformance ? row.peer_reviewed_studies : null;
  let validationType = hasPerformance ? row.validation_type : null;

  if (hasPerformance) {
    const missingValidationProbability = inIntendedUse ? 0.06 : 0.24;
    const hasValidation = unitRandom(`${seedBase}|missing-validation`) >= missingValidationProbability;
    if (!hasValidation) {
      validationType = null;
      evidenceGrade = null;
      nStudies = null;
      peerReviewedStudies = null;
      baseWarnings.push('no_validation_data');
    }
  } else {
    baseWarnings.push('no_performance_data');
  }

  const warnings = Array.from(new Set(baseWarnings));
  if (!inIntendedUse && !warnings.includes('out_of_scope_group')) {
    warnings.push('out_of_scope_group');
  }

  return {
    perf,
    ci_low: ciLow,
    ci_high: ciHigh,
    evidence_grade: evidenceGrade,
    n_samples: nSamples,
    n_sites: nSites,
    n_studies: nStudies,
    peer_reviewed_studies: peerReviewedStudies,
    validation_type: validationType,
    in_intended_use: inIntendedUse,
    intended_use_coverage: inIntendedUse ? 1 : 0,
    intended_use_level: intendedUseLevelFromFlag(inIntendedUse),
    warnings
  };
}

function buildTopLevelConditionIds(concepts) {
  return concepts
    .filter((concept) => concept.level === 2 && conceptDepthInKind(concept) === 1)
    .sort((a, b) => String(a.concept_id).localeCompare(String(b.concept_id)))
    .map((concept) => concept.concept_id);
}

function modelEntryWithMetricsPath(baseEntry, metricsFile) {
  return {
    use_case: baseEntry.use_case,
    metrics_file: metricsFile
  };
}

function main() {
  ensureDir(TABLES_DIR);
  ensureDir(MODELS_DIR);
  const runtimePrevalencePath = path.join(TABLES_DIR, 'prevalence_by_code.json');
  const prevalencePayload = readJsonIfExists(runtimePrevalencePath) || PREVALENCE_BY_CODE_DATASET;
  fs.readdirSync(MODELS_DIR)
    .filter((fileName) => fileName.endsWith('.metrics.json'))
    .forEach((fileName) => {
      fs.unlinkSync(path.join(MODELS_DIR, fileName));
    });

  const dataset = generateSynthDataset();
  const now = new Date().toISOString();

  const metricAxes = dataset.metricAxes || {};
  const modelVersions = Array.isArray(metricAxes.model_version) ? metricAxes.model_version : [];
  const comboDefinitions = buildComboDefinitions(metricAxes);
  const topLevelConditionIds = buildTopLevelConditionIds(dataset.concepts);

  const rowFormat = [
    'perf',
    'ci_low',
    'ci_high',
    'evidence_grade',
    'n_samples',
    'n_sites',
    'n_studies',
    'peer_reviewed_studies',
    'validation_type',
    'in_intended_use',
    'intended_use_coverage',
    'intended_use_level',
    'warnings'
  ];

  const modelRegistryEntries = [];
  const combosPerModel = [];

  MODEL_REGISTRY.forEach((modelEntry) => {
    const modelVersion = modelEntry.model_version;
    if (!modelVersions.includes(modelVersion)) {
      throw new Error(`Model ${modelVersion} not present in generated metric axes.`);
    }
    const useCases = useCasesForModel(modelEntry);
    if (useCases.length === 0) {
      throw new Error(`Model ${modelVersion} must define at least one use case.`);
    }

    const useCaseVariants = [];

    useCases.forEach((useCase) => {
      if (!metricAxes.task_mode.includes(useCase)) {
        throw new Error(`Model ${modelVersion} declares unsupported use case "${useCase}".`);
      }

      const modelComboDefinitions = buildComboDefinitions(metricAxes, useCase);
      combosPerModel.push(modelComboDefinitions.length);

      const rowsByConditionId = {};
      topLevelConditionIds.forEach((conditionId) => {
        rowsByConditionId[conditionId] = modelComboDefinitions.map((combo) => {
          const row = dataset.getMetricRow(conditionId, {
            ...combo,
            model_version: modelVersion
          });

          if (!row) {
            throw new Error(`Missing metric row for condition ${conditionId}, model ${modelVersion}, use case ${useCase}.`);
          }

          const realisticRow = applyRealismToRow(row, {
            modelVersion,
            useCase,
            conditionId,
            combo
          });

          return encodeRow(realisticRow);
        });
      });

      const modelPayload = {
        schema_version: 1,
        generated_at: now,
        model_version: modelVersion,
        model_name: modelEntry.model_name || null,
        model_release: modelEntry.model_release || null,
        display_name: modelEntry.display_name,
        use_case: useCase,
        metric_axes: {
          task_mode: [useCase],
          context: metricAxes.context || [],
          age_lens: metricAxes.age_lens || [],
          sex_lens: metricAxes.sex_lens || [],
          ethnicity_lens: metricAxes.ethnicity_lens || []
        },
        combo_count: modelComboDefinitions.length,
        combo_definitions: modelComboDefinitions,
        row_format: rowFormat,
        rows_by_condition_id: rowsByConditionId
      };

      const modelFileStem = `${sanitizeFileStem(modelVersion)}.${sanitizeFileStem(useCase)}`;
      const modelMetricsFile = `data/tables/models/${modelFileStem}.metrics.json`;
      writeJson(path.join(MODELS_DIR, `${modelFileStem}.metrics.json`), modelPayload);
      useCaseVariants.push(modelEntryWithMetricsPath({ use_case: useCase }, modelMetricsFile));
    });

    modelRegistryEntries.push({
      model_version: modelEntry.model_version,
      model_name: modelEntry.model_name || null,
      model_release: modelEntry.model_release || null,
      display_name: modelEntry.display_name,
      default_use_case: modelEntry.default_use_case || useCases[0],
      status: modelEntry.status,
      effects: modelEntry.effects,
      capabilities: modelEntry.capabilities || null,
      use_case_variants: useCaseVariants
    });
  });

  const modelRegistryPayload = {
    schema_version: 1,
    generated_at: now,
    default_model_version: DEFAULT_MODEL_VERSION,
    models: modelRegistryEntries
  };

  const basePayload = {
    schema_version: 1,
    generated_at: now,
    meta: dataset.meta,
    concepts: dataset.concepts,
    metric_axes: {
      task_mode: metricAxes.task_mode || [],
      context: metricAxes.context || [],
      age_lens: metricAxes.age_lens || [],
      sex_lens: metricAxes.sex_lens || [],
      ethnicity_lens: metricAxes.ethnicity_lens || [],
      model_version: modelVersions
    },
    combo_definitions: comboDefinitions,
    top_level_condition_ids: topLevelConditionIds
  };

  writeJson(path.join(TABLES_DIR, 'atlas-base.json'), basePayload);
  writeJson(runtimePrevalencePath, prevalencePayload);
  writeJson(path.join(TABLES_DIR, 'model-registry.json'), modelRegistryPayload, 2);

  console.log(
    [
      'Built table data:',
      `- concepts: ${dataset.concepts.length}`,
      `- top-level conditions: ${topLevelConditionIds.length}`,
      `- combo definitions per model: ${combosPerModel.join(', ')}`,
      `- models: ${modelRegistryEntries.length}`,
      `- output: ${TABLES_DIR}`
    ].join('\n')
  );
}

main();
