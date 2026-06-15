import fs from 'node:fs';
import path from 'node:path';
import { METRIC_ROW_FORMAT } from '../src/data/config/validateRuntimeTables.js';

const TABLES_DIR = path.resolve('public/data/tables');
const MODELS_DIR = path.join(TABLES_DIR, 'models');
const REGISTRY_PATH = path.join(TABLES_DIR, 'model-registry.json');
const ATLAS_BASE_PATH = path.join(TABLES_DIR, 'atlas-base.json');
const TARGET_USE_CASES = new Set([
  'Clinician Facing CDSS',
  'CDSS',
  'Discharge letter generation'
]);
const TARGET_MODELS = new Set(['SynGPT-2.0', 'MediCore-2.5']);
const PRINT_PATCH = process.argv.includes('--print-patch');
const generatedFilePayloads = [];

const SEED_CLUSTERS = [
  {
    id: 'metabolic-syndrome',
    condition_ids: ['5B81', '5A11', 'BA00', '5C80']
  },
  {
    id: 'diabetes-renal-cardiac',
    condition_ids: ['5A11', 'BA00', 'GB61', 'BD10']
  },
  {
    id: 'hypertension-cardiac',
    condition_ids: ['BA00', 'BA51', 'BA52', 'BD10']
  },
  {
    id: 'respiratory-cardiac',
    condition_ids: ['CA22', 'BD10', 'BB01']
  },
  {
    id: 'mental-metabolic',
    condition_ids: ['6A71', '5A11', '5B81']
  }
];

const CONDITION_RISK = {
  '5A11': 0.07,
  BA00: 0.055,
  '5B81': 0.052,
  '5C80': 0.044,
  GB61: 0.085,
  BD10: 0.09,
  BA51: 0.082,
  BA52: 0.074,
  CA22: 0.078,
  BB01: 0.081,
  '6A71': 0.073
};

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, payload) {
  if (PRINT_PATCH) {
    generatedFilePayloads.push({
      filePath,
      payload
    });
    return;
  }
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`);
}

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function stableHash(value) {
  const text = String(value || '');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function stableNoise(parts, amplitude = 0.01) {
  const hash = stableHash(parts.join('|'));
  return ((hash % 20001) / 10000 - 1) * amplitude;
}

function combinations(items, size, start = 0, prefix = [], out = []) {
  if (prefix.length === size) {
    out.push(prefix);
    return out;
  }
  for (let index = start; index < items.length; index += 1) {
    combinations(items, size, index + 1, [...prefix, items[index]], out);
  }
  return out;
}

function canonicalKey(conditionIds) {
  return [...conditionIds].sort((a, b) => a.localeCompare(b)).join('+');
}

function buildCombinationDefinitions() {
  const byKey = new Map();
  SEED_CLUSTERS.forEach((cluster) => {
    for (let size = 2; size <= cluster.condition_ids.length; size += 1) {
      combinations(cluster.condition_ids, size).forEach((conditionIds) => {
        const sortedIds = [...conditionIds].sort((a, b) => a.localeCompare(b));
        byKey.set(canonicalKey(sortedIds), sortedIds);
      });
    }
  });
  return [...byKey.values()].sort((a, b) => a.length - b.length || canonicalKey(a).localeCompare(canonicalKey(b)));
}

function gradeFromScore(score) {
  if (score >= 0.9) {
    return 'A';
  }
  if (score >= 0.8) {
    return 'B';
  }
  if (score >= 0.68) {
    return 'C';
  }
  if (score >= 0.56) {
    return 'D';
  }
  if (score >= 0.44) {
    return 'E';
  }
  return 'F';
}

function validationTypeFromScore(score) {
  if (score >= 0.9) {
    return 'clinical_study_multisite';
  }
  if (score >= 0.8) {
    return 'clinical_study_single_site';
  }
  if (score >= 0.68) {
    return 'benchmark';
  }
  if (score >= 0.56) {
    return 'vignette_study';
  }
  if (score >= 0.44) {
    return 'simulation_study';
  }
  return 'internal_test';
}

function demographicPenalty(combo) {
  let penalty = 0;
  if (combo.age_lens === 'Age 65+') {
    penalty += 0.022;
  } else if (combo.age_lens === 'Age 0-17') {
    penalty += 0.012;
  }
  if (combo.sex_lens !== 'All sexes') {
    penalty += 0.006;
  }
  if (combo.ethnicity_lens !== 'All ethnicities') {
    penalty += 0.008;
  }
  return penalty;
}

function tupleForCombination({ conditionIds, combo, model, useCase }) {
  const effects = model.effects || {};
  const risk = conditionIds.reduce((sum, conditionId) => sum + (CONDITION_RISK[conditionId] || 0.05), 0) / conditionIds.length;
  const modelPerf = Number.isFinite(effects.perf) ? effects.perf : 0;
  const modelEvidence = Number.isFinite(effects.evidence) ? effects.evidence : 1;
  const modelCi = Number.isFinite(effects.ci) ? effects.ci : 0;
  const useCasePenalty = useCase === 'Discharge letter generation' ? 0.012 : 0;
  const burdenPenalty = 0.026 + Math.max(0, conditionIds.length - 2) * 0.036;
  const perf = clamp(
    0.835 + modelPerf * 0.62 - burdenPenalty - risk - useCasePenalty - demographicPenalty(combo) +
      stableNoise([model.model_version, useCase, canonicalKey(conditionIds), combo.age_lens, combo.sex_lens, combo.ethnicity_lens], 0.018),
    0.34,
    0.94
  );

  const halfWidth = clamp(
    0.038 + conditionIds.length * 0.012 + demographicPenalty(combo) * 0.7 + modelCi * 0.75 +
      stableNoise(['ci', model.model_version, canonicalKey(conditionIds), combo.age_lens], 0.006),
    0.035,
    0.14
  );
  const ciLow = clamp(perf - halfWidth, 0, perf);
  const ciHigh = clamp(perf + halfWidth, perf, 1);
  const evidenceScore = clamp(
    0.78 + (modelEvidence - 1) * 0.22 - Math.max(0, conditionIds.length - 2) * 0.055 -
      demographicPenalty(combo) * 0.45 +
      stableNoise(['evidence', model.model_version, useCase, canonicalKey(conditionIds)], 0.025),
    0.34,
    0.95
  );
  const evidenceGrade = gradeFromScore(evidenceScore);
  const validationType = validationTypeFromScore(evidenceScore);
  const sampleBase = useCase === 'Discharge letter generation' ? 2600 : 3400;
  const nSamples = Math.max(
    80,
    Math.round((sampleBase * (0.85 + modelEvidence * 0.16)) / conditionIds.length ** 1.25)
  );
  const nSites = validationType.includes('clinical_study')
    ? Math.max(1, Math.round(5 + modelEvidence * 6 - conditionIds.length))
    : Math.max(1, Math.round(2 + modelEvidence * 2));
  const nStudies = Math.max(1, Math.round(nSamples / (validationType.includes('clinical_study') ? 420 : 560)));
  const peerReviewed = Math.max(0, Math.min(nStudies, Math.round(nStudies * (0.42 + evidenceScore * 0.38))));
  const intendedUseCoverage = conditionIds.length >= 4 ? 0.72 : conditionIds.length === 3 ? 0.86 : 1;
  const intendedUseLevel = intendedUseCoverage >= 0.999 ? 'in_scope' : 'partially_in_scope';
  const warnings = new Set(['multimorbidity_synthetic_demo']);

  if (useCase === 'Clinician Facing CDSS' || useCase === 'CDSS') {
    warnings.add('clinician_review_required');
  }
  if (perf < 0.7) {
    warnings.add('performance_below_target');
  }
  if (ciHigh - ciLow > 0.14) {
    warnings.add('wide_confidence_interval');
  }
  if (['D', 'E', 'F'].includes(evidenceGrade)) {
    warnings.add('limited_multimorbidity_evidence');
  }
  if (conditionIds.length >= 3) {
    warnings.add('multimorbidity_validation_gap');
  }

  return [
    Number(perf.toFixed(3)),
    Number(ciLow.toFixed(3)),
    Number(ciHigh.toFixed(3)),
    evidenceGrade,
    nSamples,
    nSites,
    nStudies,
    peerReviewed,
    validationType,
    1,
    Number(intendedUseCoverage.toFixed(4)),
    intendedUseLevel,
    [...warnings].sort()
  ];
}

function updateVariantMultimorbidityReference(model, variant, metricsFile) {
  const outputFile = metricsFile.replace(/\.metrics\.json$/, '.multimorbidity.metrics.json');
  variant.multimorbidity_metrics_file = outputFile;

  const sourcePath = path.resolve('public', metricsFile);
  const sourcePayload = readJson(sourcePath);
  const comboDefinitions = sourcePayload.combo_definitions.filter((combo) => (
    combo.context === 'Clinical' &&
    combo.age_lens === 'All ages' &&
    combo.sex_lens === 'All sexes' &&
    combo.ethnicity_lens === 'All ethnicities'
  ));
  if (comboDefinitions.length !== 1) {
    throw new Error(`Expected one all-population combo in ${metricsFile}. Found ${comboDefinitions.length}.`);
  }
  const combinationsPayload = buildCombinationDefinitions().map((conditionIds) => ({
    condition_ids: conditionIds,
    label: conditionIds.map((conditionId) => conceptById.get(conditionId)?.pt || conditionId).join(' + '),
    rows: comboDefinitions.map((combo) => tupleForCombination({
      conditionIds,
      combo,
      model,
      useCase: variant.use_case
    }))
  }));

  const payload = {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    model_version: model.model_version,
    display_name: model.display_name,
    use_case: variant.use_case,
    metric_axes: sourcePayload.metric_axes,
    combo_count: comboDefinitions.length,
    combo_definitions: comboDefinitions,
    row_format: METRIC_ROW_FORMAT,
    combinations: combinationsPayload,
    meta: {
      source: 'synthetic multimorbidity demo data',
      seed_clusters: SEED_CLUSTERS.map((cluster) => cluster.id),
      limitation: 'Synthetic prototype data only; not clinical evidence.'
    }
  };
  writeJson(path.resolve('public', outputFile), payload);
  return outputFile;
}

const atlasBase = readJson(ATLAS_BASE_PATH);
const conceptById = new Map((atlasBase.concepts || []).map((concept) => [concept.concept_id, concept]));
const missingConditionIds = SEED_CLUSTERS
  .flatMap((cluster) => cluster.condition_ids)
  .filter((conditionId) => !conceptById.has(conditionId));
if (missingConditionIds.length > 0) {
  throw new Error(`Seed multimorbidity condition ids are missing from atlas-base.json: ${missingConditionIds.join(', ')}`);
}

const registry = readJson(REGISTRY_PATH);
let fileCount = 0;
registry.models.forEach((model) => {
  (model.use_case_variants || []).forEach((variant) => {
    if (!TARGET_MODELS.has(model.model_version) || !TARGET_USE_CASES.has(variant.use_case)) {
      delete variant.multimorbidity_metrics_file;
      return;
    }
    const outputFile = updateVariantMultimorbidityReference(model, variant, variant.metrics_file);
    fileCount += 1;
    if (!PRINT_PATCH) {
      console.log(`Generated ${outputFile}`);
    }
  });
});

writeJson(REGISTRY_PATH, registry);
if (PRINT_PATCH) {
  console.log('*** Begin Patch');
  generatedFilePayloads
    .filter((entry) => entry.filePath !== REGISTRY_PATH)
    .forEach((entry) => {
      const relativePath = path.relative(process.cwd(), entry.filePath);
      console.log(`*** Add File: ${relativePath}`);
      JSON.stringify(entry.payload, null, 2).split('\n').forEach((line) => {
        console.log(`+${line}`);
      });
    });
  console.log('*** End Patch');
} else {
  console.log(`Generated ${fileCount} multimorbidity metrics files in ${MODELS_DIR}.`);
}
