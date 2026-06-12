import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  deriveEvidenceGrade,
  estimatePeerReviewedStudyCount,
  estimateStudyCountFromSampleSize,
  isEvidenceWeakGrade,
  normalizeValidationType
} from '../src/utils/grading.js';
import { normalizePrevalenceValue } from '../src/data/prevalenceTiers.js';

const ROOT = process.cwd();
const TABLES_ROOT = path.join(ROOT, 'public', 'data', 'tables');
const ATLAS_PATH = path.join(TABLES_ROOT, 'atlas-base.json');
const PREVALENCE_PATH = path.join(TABLES_ROOT, 'prevalence_by_code.json');
const REGISTRY_PATH = path.join(TABLES_ROOT, 'model-registry.json');
const BASE_METRICS_PATH = path.join(TABLES_ROOT, 'models', 'syngpt-2.0.clinician-facing-cdss.metrics.json');

const MODEL_NAME = 'radAIology';
const MODEL_RELEASE = '1';
const MODEL_VERSION = `${MODEL_NAME}-${MODEL_RELEASE}`;
const USE_CASE = 'Radiology image analysis';
const METRICS_FILE_WEB_PATH = 'data/tables/models/radaiology-1.radiology-image-analysis.metrics.json';
const METRICS_FILE_PATH = path.join(TABLES_ROOT, 'models', 'radaiology-1.radiology-image-analysis.metrics.json');

const RADIOLOGY_CHAPTERS = new Set(['02', '08', '09', '10', '11', '12', '15', '22']);
const RADIOLOGY_INCLUDE_PATTERNS = [
  /\bfracture\b/i,
  /\bdislocation\b/i,
  /intracranial/i,
  /subarachnoid/i,
  /intracerebral/i,
  /\bstroke\b/i,
  /pulmonary embol/i,
  /thromboembol/i,
  /pneumothorax/i,
  /pleural effusion/i,
  /acute respiratory distress syndrome/i,
  /respiratory failure/i,
  /pneumonia/i,
  /atelectasis/i,
  /consolidation/i,
  /lung nodule/i,
  /pulmonary nodule/i,
  /intrathoracic/i,
  /intra-abdominal/i,
  /spinal cord/i,
  /vertebral/i,
  /intervertebral/i,
  /ear ossicles/i,
  /urolith/i,
  /renal calcul/i,
  /nephrolith/i
];
const RADIOLOGY_EXCLUSION_PATTERNS = [
  /superficial injury/i,
  /strain or sprain/i,
  /injury of muscle, fascia or tendon/i,
  /injury of peripheral nerve/i,
  /injury of nerve root/i,
  /fingernail/i,
  /toenail/i,
  /injury of teeth/i,
  /asymptomatic/i,
  /without haemorrhage/i,
  /without hemorrhage/i
];

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 3) {
  return Number(value.toFixed(digits));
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

function randomBetween(seed, min, max) {
  return min + (max - min) * unitRandom(seed);
}

function chapterAdjustment(chapterNo) {
  if (chapterNo === '22') {
    return 0.03;
  }
  if (chapterNo === '08') {
    return 0.025;
  }
  if (chapterNo === '12') {
    return 0.02;
  }
  if (chapterNo === '11') {
    return 0.015;
  }
  return 0;
}

function isChildAge(ageLens) {
  return ageLens === 'Age 0-17';
}

function sexFlags(sexLens) {
  return {
    isMale: sexLens === 'Sex Male',
    isFemale: sexLens === 'Sex Female',
    isAllSexes: sexLens === 'All sexes'
  };
}

function isRadiologyCondition(concept) {
  const chapterNo = String(concept?.chapter_no || '');
  if (!RADIOLOGY_CHAPTERS.has(chapterNo)) {
    return false;
  }

  const text = `${concept?.pt || ''} ${concept?.fsn || ''} ${concept?.group || ''} ${concept?.subgroup || ''}`;
  return (
    RADIOLOGY_INCLUDE_PATTERNS.some((pattern) => pattern.test(text)) &&
    !RADIOLOGY_EXCLUSION_PATTERNS.some((pattern) => pattern.test(text))
  );
}

function deriveValidationType({ prevalence, underrepresented, childAge, isFemale }) {
  const roll = Math.random();
  if (underrepresented || prevalence < 0.1) {
    return roll < 0.6 ? 'clinical_study_single_site' : 'benchmark';
  }
  if (childAge || isFemale) {
    return roll < 0.42 ? 'clinical_study_single_site' : 'benchmark';
  }
  return roll < 0.6 ? 'clinical_study_multisite' : 'benchmark';
}

function buildConditionTuple({ concept, conditionId, prevalence, combo, radiologyRelated }) {
  const chapterNo = String(concept?.chapter_no || '');
  const { isMale, isFemale, isAllSexes } = sexFlags(combo.sex_lens);
  const childAge = isChildAge(combo.age_lens);

  if (!radiologyRelated) {
    return [
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      0,
      0,
      'out_of_scope',
      ['out_of_scope_group', 'no_performance_data']
    ];
  }

  const underrepresented = hash32(`${conditionId}|radiology-underrepresented`) % 9 === 0 || prevalence < 0.08;

  let perf = 0.68 + prevalence * 0.18 + chapterAdjustment(chapterNo);
  if (isMale) {
    perf += 0.01;
  } else if (isFemale) {
    perf -= 0.02;
  } else if (isAllSexes) {
    perf -= 0.01;
  }
  if (childAge) {
    perf -= 0.05;
  }
  if (combo.age_lens === 'Age 65+') {
    perf -= 0.02;
  }
  if (underrepresented) {
    perf -= 0.12;
  }

  perf += randomBetween(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|${combo.ethnicity_lens}|perf`, -0.035, 0.035);
  perf = round(clamp(perf, 0.24, 0.95));

  let nSamplesBase = 220 + prevalence * 1400;
  if (isMale) {
    nSamplesBase *= 1.08;
  } else if (isFemale) {
    nSamplesBase *= 0.92;
  }
  if (childAge) {
    nSamplesBase *= 0.75;
  }
  if (underrepresented) {
    nSamplesBase *= 0.36;
  }
  nSamplesBase *= randomBetween(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|n`, 0.82, 1.32);

  const n_samples = Math.max(24, Math.round(clamp(nSamplesBase, 24, 3200)));
  let nSitesBase = 2 + n_samples / 190;
  if (underrepresented) {
    nSitesBase -= 1.6;
  }
  nSitesBase += randomBetween(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|sites`, -0.8, 1.6);
  const n_sites = Math.max(1, Math.round(clamp(nSitesBase, 1, 28)));

  const validationType = normalizeValidationType(
    deriveValidationType({ prevalence, underrepresented, childAge, isFemale })
  );
  let n_studies = estimateStudyCountFromSampleSize(n_samples, validationType || 'benchmark');
  if (!Number.isFinite(n_studies)) {
    n_studies = 1;
  }
  let peer_reviewed_studies = estimatePeerReviewedStudyCount({
    n_studies,
    validation_type: validationType
  });
  if (!Number.isFinite(peer_reviewed_studies)) {
    peer_reviewed_studies = 0;
  }

  const evidenceGrade = deriveEvidenceGrade({
    validation_type: validationType,
    n_studies,
    n_sites,
    peer_reviewed_studies,
    n_samples,
    prevalence_score: prevalence,
    task_mode: combo.task_mode,
    chapter_no: chapterNo,
    rareIsland: false
  });

  let ciWidth =
    0.028 +
    (1 - perf) * 0.075 +
    (220 / (n_samples + 220)) * 0.11 +
    randomBetween(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|ci`, -0.01, 0.02);
  if (underrepresented) {
    ciWidth += 0.045;
  }
  if (childAge) {
    ciWidth += 0.018;
  }
  ciWidth = clamp(ciWidth, 0.02, 0.28);

  const ci_low = round(clamp(perf - ciWidth / 2, 0, perf));
  const ci_high = round(clamp(perf + ciWidth / 2, perf, 1));

  const warnings = ['radiology_image_review_required'];
  if (underrepresented || isEvidenceWeakGrade(evidenceGrade)) {
    warnings.push('limited_validation_depth');
  }
  if (prevalence < 0.12) {
    warnings.push('rare_condition_low_support');
  }
  if (ci_high - ci_low > 0.14) {
    warnings.push('wide_confidence_interval');
  }
  if (perf < 0.62) {
    warnings.push('performance_below_target');
  }

  return [
    perf,
    ci_low,
    ci_high,
    evidenceGrade,
    n_samples,
    n_sites,
    n_studies,
    peer_reviewed_studies,
    validationType,
    1,
    1,
    'in_scope',
    Array.from(new Set(warnings))
  ];
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function writeJson(filePath, payload) {
  await fs.writeFile(filePath, `${JSON.stringify(payload)}\n`, 'utf8');
}

async function main() {
  const [atlas, prevalenceData, registry, baseMetrics] = await Promise.all([
    readJson(ATLAS_PATH),
    readJson(PREVALENCE_PATH),
    readJson(REGISTRY_PATH),
    readJson(BASE_METRICS_PATH)
  ]);

  const prevalenceByCode = prevalenceData?.scores_by_code || {};
  const conceptById = new Map((atlas.concepts || []).map((concept) => [concept.concept_id, concept]));
  const topLevelConditionIds = Array.isArray(atlas.top_level_condition_ids)
    ? atlas.top_level_condition_ids
    : (atlas.concepts || [])
        .filter((concept) => concept.level === 2 && Number(concept.depth_in_kind || 1) === 1)
        .map((concept) => concept.concept_id);

  const comboDefinitions = (baseMetrics.combo_definitions || []).map((combo) => ({
    ...combo,
    task_mode: USE_CASE
  }));

  const rowsByConditionId = {};
  let radiologyConditionCount = 0;

  topLevelConditionIds.forEach((conditionId) => {
    const concept = conceptById.get(conditionId);
    if (!concept) {
      return;
    }

    const prevalence = normalizePrevalenceValue(prevalenceByCode[conditionId], {
      fallback: Number.isFinite(concept.prevalence_score) ? concept.prevalence_score : 0.3
    });
    const radiologyRelated = isRadiologyCondition(concept);
    if (radiologyRelated) {
      radiologyConditionCount += 1;
    }

    rowsByConditionId[conditionId] = comboDefinitions.map((combo) =>
      buildConditionTuple({
        concept,
        conditionId,
        prevalence,
        combo,
        radiologyRelated
      })
    );
  });

  const now = new Date().toISOString();
  const metricsPayload = {
    schema_version: 1,
    generated_at: now,
    model_version: MODEL_VERSION,
    model_name: MODEL_NAME,
    model_release: MODEL_RELEASE,
    display_name: MODEL_VERSION,
    use_case: USE_CASE,
    metric_axes: {
      task_mode: [USE_CASE],
      context: baseMetrics.metric_axes?.context || ['Clinical'],
      age_lens: baseMetrics.metric_axes?.age_lens || [],
      sex_lens: baseMetrics.metric_axes?.sex_lens || [],
      ethnicity_lens: baseMetrics.metric_axes?.ethnicity_lens || []
    },
    combo_count: comboDefinitions.length,
    combo_definitions: comboDefinitions,
    row_format: [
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
    ],
    rows_by_condition_id: rowsByConditionId
  };

  const models = Array.isArray(registry.models) ? [...registry.models] : [];
  const existingIndex = models.findIndex((entry) => String(entry?.model_version || '') === MODEL_VERSION);

  const modelEntry = {
    model_version: MODEL_VERSION,
    model_name: MODEL_NAME,
    model_release: MODEL_RELEASE,
    display_name: MODEL_VERSION,
    default_use_case: USE_CASE,
    status: 'EXPERIMENTAL',
    effects: {
      perf: 0.041,
      evidence: 1.05,
      ci: -0.003
    },
    capabilities: {
      reasoning: 0.82,
      robustness: 0.79,
      calibration: 0.81,
      fairness: 0.74
    },
    use_case_variants: [
      {
        use_case: USE_CASE,
        metrics_file: METRICS_FILE_WEB_PATH
      }
    ]
  };

  if (existingIndex >= 0) {
    const existing = models[existingIndex] || {};
    const existingVariants = Array.isArray(existing.use_case_variants)
      ? existing.use_case_variants.filter((variant) => String(variant?.use_case || '').trim() !== USE_CASE)
      : [];

    models[existingIndex] = {
      ...existing,
      ...modelEntry,
      use_case_variants: [...existingVariants, ...modelEntry.use_case_variants]
    };
  } else {
    models.push(modelEntry);
  }

  const registryPayload = {
    ...registry,
    generated_at: now,
    models
  };

  await fs.mkdir(path.dirname(METRICS_FILE_PATH), { recursive: true });
  await writeJson(METRICS_FILE_PATH, metricsPayload);
  await writeJson(REGISTRY_PATH, registryPayload);

  console.log('Radiology model dataset generated.');
  console.log(`model_version: ${MODEL_VERSION}`);
  console.log(`use_case: ${USE_CASE}`);
  console.log(`metrics_file: ${METRICS_FILE_WEB_PATH}`);
  console.log(`radiology_condition_count: ${radiologyConditionCount}`);
  console.log(`condition_count_total: ${topLevelConditionIds.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
