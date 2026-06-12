import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  estimatePeerReviewedStudyCount,
  estimateStudyCountFromSampleSize,
  isEvidenceWeakGrade,
  normalizeValidationType
} from '../src/utils/grading.js';
import { normalizePrevalenceValue } from '../src/data/prevalenceTiers.js';

const ROOT = process.cwd();
const PUBLIC_TABLES_ROOT = path.join(ROOT, 'public', 'data', 'tables');
const DIST_TABLES_ROOT = path.join(ROOT, 'dist', 'data', 'tables');

const ATLAS_PATH = path.join(PUBLIC_TABLES_ROOT, 'atlas-base.json');
const PREVALENCE_PATH = path.join(PUBLIC_TABLES_ROOT, 'prevalence_by_code.json');
const REGISTRY_PATH = path.join(PUBLIC_TABLES_ROOT, 'model-registry.json');
const TEMPLATE_CDSS_PATH = path.join(PUBLIC_TABLES_ROOT, 'models', 'syngpt-2.0.clinician-facing-cdss.metrics.json');
const TEMPLATE_DISCHARGE_PATH = path.join(
  PUBLIC_TABLES_ROOT,
  'models',
  'syngpt-2.0.discharge-letter-generation.metrics.json'
);

const ROW_FORMAT = [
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

const GRADE_ORDER = ['F', 'E', 'D', 'C', 'B', 'A'];

const PERF_RANGE_BY_GRADE = {
  A: { min: 0.9, max: 0.97 },
  B: { min: 0.8, max: 0.89 },
  C: { min: 0.7, max: 0.79 },
  D: { min: 0.6, max: 0.69 },
  E: { min: 0.5, max: 0.59 },
  F: { min: 0.35, max: 0.49 }
};

const SAMPLE_RANGE_BY_GRADE = {
  A: [1700, 4800],
  B: [950, 3000],
  C: [420, 1700],
  D: [130, 850],
  E: [60, 420],
  F: [24, 190]
};

const STUDY_RANGE_BY_GRADE = {
  A: [8, 16],
  B: [5, 12],
  C: [3, 8],
  D: [1, 5],
  E: [1, 3],
  F: [1, 2]
};

const PEER_REVIEW_RATIO_BY_GRADE = {
  A: [0.82, 1],
  B: [0.68, 0.92],
  C: [0.45, 0.76],
  D: [0.2, 0.56],
  E: [0.1, 0.36],
  F: [0, 0.2]
};

const VALIDATION_TYPES_BY_GRADE = {
  A: ['clinical_study_multisite'],
  B: ['clinical_study_single_site', 'clinical_study_multisite'],
  C: ['benchmark', 'clinical_study_single_site'],
  D: ['vignette_study', 'benchmark', 'simulation_study'],
  E: ['simulation_study', 'vignette_study', 'internal_test'],
  F: ['internal_test', 'simulation_study']
};

const EVIDENCE_CI_ADJUSTMENT = {
  A: -0.012,
  B: -0.006,
  C: 0.01,
  D: 0.03,
  E: 0.045,
  F: 0.06,
  none: 0.075
};

const MEDICORE_CDSS_STRONG_CHAPTERS = new Set(['01', '05', '08', '09', '11', '12', '13', '16']);
const MEDICORE_CDSS_WEAK_CHAPTERS = new Set(['17', '18', '19', '20', '22']);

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
  /asymptomatic/i
];

const ICU_CHAPTERS = new Set(['01', '08', '11', '12', '16', '22']);
const ICU_GENERAL_PATTERNS = [
  /\bsepsis\b/i,
  /\bseptic\b/i,
  /\bshock\b/i,
  /acute respiratory/i,
  /respiratory failure/i,
  /cardiac arrest/i,
  /myocardial infarction/i,
  /heart failure/i,
  /\bstroke\b/i,
  /intracranial/i,
  /ha?emorrhag/i,
  /thromboembol/i,
  /\bembol/i,
  /\bthromb/i,
  /acute kidney/i,
  /renal failure/i,
  /kidney failure/i,
  /status epilepticus/i,
  /encephalitis/i,
  /meningitis/i,
  /\btrauma\b/i,
  /\bburn/i,
  /\binjury\b/i,
  /\bpoisoning\b/i,
  /\boverdose\b/i,
  /liver failure/i,
  /pancreatitis/i,
  /ventilation/i
];
const ICU_GENERAL_EXCLUSION_PATTERNS = [
  /asymptomatic/i,
  /superficial thrombophlebitis/i,
  /intracranial arachnoid cyst/i,
  /intracranial hypotension/i,
  /post radiation injury/i,
  /postprocedural meningitis/i,
  /cauda equina syndrome/i,
  /\bmyelitis\b/i,
  /\bmyelopathy\b/i,
  /myelopathic/i
];
const ICU_TRAUMA_PATTERNS = [
  /\bpolytrauma\b/i,
  /\bmultiple injuries\b/i,
  /traumatic/i,
  /intracranial/i,
  /\bthorax\b/i,
  /\bchest\b/i,
  /\babdomen\b/i,
  /\bpelvis\b/i,
  /\bspine\b/i,
  /\bspinal\b/i,
  /\bburn/i,
  /\bpoisoning\b/i,
  /\boverdose\b/i,
  /ha?emorrhag/i,
  /\basphyxia\b/i,
  /\bamputation\b/i,
  /\bfemur\b/i,
  /\bhip fracture\b/i,
  /\bshock\b/i,
  /\bcoma\b/i,
  /\bcrush/i,
  /intra-abdominal/i,
  /intrathoracic/i
];
const ICU_TRAUMA_EXCLUSION_PATTERNS = [
  /superficial injury/i,
  /strain or sprain/i,
  /injury of muscle, fascia or tendon/i,
  /injury of peripheral nerve/i,
  /injury of nerve root/i,
  /wrist or hand/i,
  /ankle or foot/i,
  /forearm/i,
  /shoulder or upper arm/i,
  /lower leg/i,
  /female genital organ/i,
  /male genital organ/i,
  /fingernail/i,
  /toenail/i
];

const SKIN_CHAPTERS = new Set(['02', '14']);
const SKIN_INCLUDE_PATTERNS = [
  /\bmelanoma\b/i,
  /\bcarcinoma of skin\b/i,
  /\bbasal cell carcinoma\b/i,
  /\bsquamous cell carcinoma\b/i,
  /\bactinic keratosis\b/i,
  /\bseborrh(?:oe|e)ic keratosis\b/i,
  /\bkeratoacanthoma\b/i,
  /\bnevus\b/i,
  /\bnaevus\b/i,
  /\bcutaneous neoplasm/i,
  /\bbenign cutaneous/i,
  /\bskin cancer\b/i,
  /\bcutaneous lymphoma\b/i,
  /\bcutaneous cysts?\b/i,
  /\bskin tags?\b/i,
  /\blentig/i,
  /\bpigmented\b/i,
  /\bcherry angioma\b/i,
  /\bhaemangioma\b/i,
  /\bhemangioma\b/i
];
const SKIN_EXCLUSION_PATTERNS = [
  /drug/i,
  /adverse/i,
  /reaction/i,
  /necrosis/i,
  /lupus/i,
  /vascul/i,
  /purpura/i,
  /bruising/i,
  /hyperhidrosis/i,
  /hypohidrosis/i,
  /miliaria/i,
  /pain syndromes/i,
  /infection/i,
  /mycos/i,
  /ulcer/i,
  /burn/i,
  /trauma/i,
  /injury/i,
  /flap/i,
  /connective tissue/i
];

const MODEL_METADATA = [
  {
    model_version: 'SynGPT-1.0',
    model_name: 'SynGPT',
    model_release: '1.0',
    display_name: 'SynGPT-1.0',
    default_use_case: 'Clinician Facing CDSS',
    status: 'ACTIVE',
    effects: { perf: -0.083, evidence: 0.74, ci: 0.018 },
    capabilities: null
  },
  {
    model_version: 'SynGPT-2.0',
    model_name: 'SynGPT',
    model_release: '2.0',
    display_name: 'SynGPT-2.0',
    default_use_case: 'Discharge letter generation',
    status: 'ACTIVE',
    effects: { perf: 0.041, evidence: 0.83, ci: -0.006 },
    capabilities: null
  },
  {
    model_version: 'MediCore-2.5',
    model_name: 'MediCore',
    model_release: '2.5',
    display_name: 'MediCore-2.5',
    default_use_case: 'Discharge letter generation',
    status: 'ACTIVE',
    effects: { perf: 0.072, evidence: 1.16, ci: -0.011 },
    capabilities: {
      reasoning: 0.86,
      robustness: 0.84,
      calibration: 0.88,
      fairness: 0.81
    }
  },
  {
    model_version: 'ICU_GPT-1.0',
    model_name: 'ICU_GPT',
    model_release: '1.0',
    display_name: 'ICU_GPT-1.0',
    default_use_case: 'CDSS',
    status: 'EXPERIMENTAL',
    effects: { perf: 0.046, evidence: 0.92, ci: -0.004 },
    capabilities: {
      reasoning: 0.86,
      robustness: 0.82,
      calibration: 0.79,
      fairness: 0.44
    }
  },
  {
    model_version: 'radAIology-1',
    model_name: 'radAIology',
    model_release: '1',
    display_name: 'radAIology-1',
    default_use_case: 'Radiology image analysis',
    status: 'ACTIVE',
    effects: { perf: 0.082, evidence: 1.18, ci: -0.009 },
    capabilities: {
      reasoning: 0.87,
      robustness: 0.89,
      calibration: 0.86,
      fairness: 0.76
    }
  },
  {
    model_version: 'SkinAI-1.0',
    model_name: 'SkinAI',
    model_release: '1.0',
    display_name: 'SkinAI-1.0',
    default_use_case: 'Skin lesion CDSS',
    status: 'ACTIVE',
    effects: { perf: 0.079, evidence: 1.19, ci: -0.011 },
    capabilities: {
      reasoning: 0.88,
      robustness: 0.86,
      calibration: 0.9,
      fairness: 0.83
    }
  },
  {
    model_version: 'DoAIHaveCancer-1.0',
    model_name: 'DoAIHaveCancer',
    model_release: '1.0',
    display_name: 'DoAIHaveCancer-1.0',
    default_use_case: 'Skin lesion CDSS',
    status: 'EXPERIMENTAL',
    effects: { perf: 0.043, evidence: 0.9, ci: 0.007 },
    capabilities: {
      reasoning: 0.78,
      robustness: 0.72,
      calibration: 0.74,
      fairness: 0.41
    }
  }
];

const VARIANTS = [
  {
    model_version: 'SynGPT-1.0',
    use_case: 'Clinician Facing CDSS',
    metrics_file: 'data/tables/models/syngpt-1.0.clinician-facing-cdss.metrics.json',
    template: 'cdss',
    rowBuilder: buildSyn1CdssRow
  },
  {
    model_version: 'SynGPT-1.0',
    use_case: 'Discharge letter generation',
    metrics_file: 'data/tables/models/syngpt-1.0.discharge-letter-generation.metrics.json',
    template: 'discharge',
    rowBuilder: buildSyn1DischargeRow
  },
  {
    model_version: 'SynGPT-2.0',
    use_case: 'Clinician Facing CDSS',
    metrics_file: 'data/tables/models/syngpt-2.0.clinician-facing-cdss.metrics.json',
    template: 'cdss',
    rowBuilder: buildSyn2CdssRow
  },
  {
    model_version: 'SynGPT-2.0',
    use_case: 'Discharge letter generation',
    metrics_file: 'data/tables/models/syngpt-2.0.discharge-letter-generation.metrics.json',
    template: 'discharge',
    rowBuilder: buildSyn2DischargeRow
  },
  {
    model_version: 'MediCore-2.5',
    use_case: 'Discharge letter generation',
    metrics_file: 'data/tables/models/medicore-2.5.discharge-letter-generation.metrics.json',
    template: 'discharge',
    rowBuilder: buildMediCoreDischargeRow
  },
  {
    model_version: 'MediCore-2.5',
    use_case: 'Clinician Facing CDSS',
    metrics_file: 'data/tables/models/medicore-2.5.clinician-facing-cdss.metrics.json',
    template: 'cdss',
    rowBuilder: buildMediCoreCdssRow
  },
  {
    model_version: 'ICU_GPT-1.0',
    use_case: 'CDSS',
    metrics_file: 'data/tables/models/icu_gpt-1.0.cdss.metrics.json',
    template: 'cdss',
    rowBuilder: buildIcuGptRow
  },
  {
    model_version: 'radAIology-1',
    use_case: 'Radiology image analysis',
    metrics_file: 'data/tables/models/radaiology-1.radiology-image-analysis.metrics.json',
    template: 'cdss',
    rowBuilder: buildRadAiologyRow
  },
  {
    model_version: 'SkinAI-1.0',
    use_case: 'Skin lesion CDSS',
    metrics_file: 'data/tables/models/skinai-1.0.skin-lesion-cdss.metrics.json',
    template: 'cdss',
    rowBuilder: buildSkinAiRow
  },
  {
    model_version: 'DoAIHaveCancer-1.0',
    use_case: 'Skin lesion CDSS',
    metrics_file: 'data/tables/models/doaihavecancer-1.0.skin-lesion-cdss.metrics.json',
    template: 'cdss',
    rowBuilder: buildDoAiHaveCancerRow
  }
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

function randomInt(seed, min, max) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return null;
  }
  if (max <= min) {
    return Math.round(min);
  }
  return Math.floor(randomBetween(seed, min, max + 1));
}

function weightedChoice(seed, entries) {
  const total = entries.reduce((sum, entry) => sum + (Number(entry.weight) || 0), 0);
  if (total <= 0) {
    return entries[0]?.value ?? null;
  }
  const point = unitRandom(seed) * total;
  let acc = 0;
  for (const entry of entries) {
    acc += Number(entry.weight) || 0;
    if (point <= acc) {
      return entry.value;
    }
  }
  return entries[entries.length - 1]?.value ?? null;
}

function gradeIndex(grade) {
  return GRADE_ORDER.indexOf(grade);
}

function shiftGrade(grade, steps) {
  const index = gradeIndex(grade);
  if (index < 0 || !Number.isFinite(steps)) {
    return grade;
  }
  const next = Math.max(0, Math.min(GRADE_ORDER.length - 1, index + Math.trunc(steps)));
  return GRADE_ORDER[next];
}

function clampGrade(grade, minGrade, maxGrade) {
  const index = gradeIndex(grade);
  const minIndex = gradeIndex(minGrade);
  const maxIndex = gradeIndex(maxGrade);
  if (index < 0 || minIndex < 0 || maxIndex < 0) {
    return grade;
  }
  return GRADE_ORDER[Math.max(minIndex, Math.min(maxIndex, index))];
}

function intendedUseLevelFromCoverage(coverage) {
  const bounded = clamp(coverage, 0, 1);
  if (bounded <= 0) {
    return 'out_of_scope';
  }
  if (bounded < 0.9999) {
    return 'partially_in_scope';
  }
  return 'in_scope';
}

function conceptText(concept) {
  return `${concept?.pt || ''} ${concept?.fsn || ''} ${concept?.group || ''} ${concept?.subgroup || ''}`;
}

function isRadiologyCondition(concept) {
  const chapterNo = String(concept?.chapter_no || '');
  if (!RADIOLOGY_CHAPTERS.has(chapterNo)) {
    return false;
  }
  const text = conceptText(concept);
  return (
    RADIOLOGY_INCLUDE_PATTERNS.some((pattern) => pattern.test(text)) &&
    !RADIOLOGY_EXCLUSION_PATTERNS.some((pattern) => pattern.test(text))
  );
}

function isIcuRelatedCondition(concept) {
  const chapterNo = String(concept?.chapter_no || '');
  if (!ICU_CHAPTERS.has(chapterNo)) {
    return false;
  }
  const text = conceptText(concept);
  if (chapterNo === '22') {
    return (
      ICU_TRAUMA_PATTERNS.some((pattern) => pattern.test(text)) &&
      !ICU_TRAUMA_EXCLUSION_PATTERNS.some((pattern) => pattern.test(text))
    );
  }
  return (
    ICU_GENERAL_PATTERNS.some((pattern) => pattern.test(text)) &&
    !ICU_GENERAL_EXCLUSION_PATTERNS.some((pattern) => pattern.test(text))
  );
}

function isSkinLesionCondition(concept) {
  const chapterNo = String(concept?.chapter_no || '');
  if (!SKIN_CHAPTERS.has(chapterNo)) {
    return false;
  }
  const text = conceptText(concept);
  return (
    SKIN_INCLUDE_PATTERNS.some((pattern) => pattern.test(text)) &&
    !SKIN_EXCLUSION_PATTERNS.some((pattern) => pattern.test(text))
  );
}

function comboFeatures(combo) {
  const ageLens = String(combo?.age_lens || '');
  const sexLens = String(combo?.sex_lens || '');
  const ethnicityLens = String(combo?.ethnicity_lens || '');
  const isChild = ageLens === 'Age 0-17';
  const isAdult = ageLens === 'Age 18-39' || ageLens === 'Age 40-64' || ageLens === 'Age 65+';
  const isOlder = ageLens === 'Age 65+';
  const isMale = sexLens === 'Sex Male';
  const isFemale = sexLens === 'Sex Female';
  const isAllSexes = sexLens === 'All sexes';
  const isWhite = ethnicityLens === 'Ethnicity White';
  const isEthnicityAll = ethnicityLens === 'All ethnicities';
  const isNonWhiteSpecific =
    ethnicityLens === 'Ethnicity Black' ||
    ethnicityLens === 'Ethnicity Hispanic' ||
    ethnicityLens === 'Ethnicity Asian' ||
    ethnicityLens === 'Ethnicity Other';
  return {
    ageLens,
    sexLens,
    ethnicityLens,
    isChild,
    isAdult,
    isOlder,
    isMale,
    isFemale,
    isAllSexes,
    isWhite,
    isEthnicityAll,
    isNonWhiteSpecific
  };
}

function chooseValidationTypeForGrade(evidenceGrade, seed) {
  const options = VALIDATION_TYPES_BY_GRADE[evidenceGrade] || [];
  if (!options.length) {
    return null;
  }
  const index = randomInt(`${seed}|validation-choice`, 0, options.length - 1);
  return normalizeValidationType(options[index]) || null;
}

function buildValidationFields(evidenceGrade, nSamples, seed) {
  if (!evidenceGrade) {
    return {
      evidenceGrade: null,
      validationType: null,
      nStudies: null,
      nSites: null,
      peerReviewedStudies: null
    };
  }

  const validationType = chooseValidationTypeForGrade(evidenceGrade, seed);
  const studyRange = STUDY_RANGE_BY_GRADE[evidenceGrade] || [1, 4];
  const estimatedStudies = estimateStudyCountFromSampleSize(nSamples, validationType || 'benchmark') || 1;
  const nStudies = Math.max(
    studyRange[0],
    Math.min(studyRange[1], Math.round(estimatedStudies + randomBetween(`${seed}|study-jitter`, -1.2, 2.1)))
  );

  let nSites = 1;
  if (validationType === 'clinical_study_multisite') {
    const minSites = evidenceGrade === 'A' ? 8 : evidenceGrade === 'B' ? 6 : 4;
    const maxSites = evidenceGrade === 'A' ? 28 : evidenceGrade === 'B' ? 20 : 12;
    nSites = randomInt(`${seed}|sites-multi`, minSites, maxSites);
  } else if (validationType === 'clinical_study_single_site') {
    const maxSites = evidenceGrade === 'B' ? 8 : evidenceGrade === 'C' ? 6 : 4;
    nSites = randomInt(`${seed}|sites-single`, 2, maxSites);
  } else if (validationType === 'benchmark') {
    nSites = randomInt(`${seed}|sites-benchmark`, 1, 4);
  } else {
    nSites = randomInt(`${seed}|sites-light`, 1, 3);
  }

  const peerRange = PEER_REVIEW_RATIO_BY_GRADE[evidenceGrade] || [0.2, 0.5];
  const peerRatio = randomBetween(`${seed}|peer-ratio`, peerRange[0], peerRange[1]);
  const estimatedPeer = estimatePeerReviewedStudyCount({
    n_studies: nStudies,
    validation_type: validationType
  });
  const peerFromRatio = Math.round(clamp(nStudies * peerRatio, 0, nStudies));
  const peerReviewedStudies = Math.round(
    clamp(((Number.isFinite(estimatedPeer) ? estimatedPeer : peerFromRatio) + peerFromRatio) / 2, 0, nStudies)
  );

  return {
    evidenceGrade,
    validationType,
    nStudies,
    nSites,
    peerReviewedStudies
  };
}

function perfFromGrade(perfGrade, prevalence, seed, adjustment = 0) {
  const range = PERF_RANGE_BY_GRADE[perfGrade] || PERF_RANGE_BY_GRADE.C;
  const base = randomBetween(`${seed}|perf-core`, range.min, range.max);
  const prevalenceAdjustment = (clamp(prevalence, 0.01, 0.99) - 0.45) * 0.07;
  const minBound = Math.max(0, range.min - 0.05);
  const maxBound = Math.min(1, range.max + 0.05);
  return round(clamp(base + prevalenceAdjustment + adjustment, minBound, maxBound));
}

function computeConfidenceInterval({ perf, nSamples, evidenceGrade, seed, ciPenalty = 0 }) {
  const sampleTerm = Number.isFinite(nSamples) ? (220 / (nSamples + 220)) * 0.12 : 0.08;
  const evidenceTerm = EVIDENCE_CI_ADJUSTMENT[evidenceGrade || 'none'] ?? 0.05;
  const noise = randomBetween(`${seed}|ci-noise`, -0.01, 0.02);
  const width = clamp(0.028 + (1 - perf) * 0.08 + sampleTerm + evidenceTerm + ciPenalty + noise, 0.02, 0.3);
  const ciLow = round(clamp(perf - width / 2, 0, perf));
  const ciHigh = round(clamp(perf + width / 2, perf, 1));
  return { ciLow, ciHigh, width: ciHigh - ciLow };
}

function buildTuple({
  seed,
  prevalence,
  inIntendedUse = true,
  intendedUseCoverage = 1,
  perfGrade = null,
  evidenceGrade = null,
  hasPerformance = true,
  forceNoValidation = false,
  sampleMultiplier = 1,
  ciPenalty = 0,
  taskWarnings = [],
  extraWarnings = []
}) {
  const inIntendedUseInt = inIntendedUse ? 1 : 0;
  const normalizedCoverage = clamp(
    Number.isFinite(intendedUseCoverage) ? intendedUseCoverage : inIntendedUseInt,
    0,
    1
  );
  const intendedUseLevel = intendedUseLevelFromCoverage(normalizedCoverage);
  const warnings = new Set([...(taskWarnings || []), ...(extraWarnings || [])]);

  if (!hasPerformance || !perfGrade) {
    warnings.add('no_performance_data');
    warnings.add('no_validation_data');
    warnings.add('limited_validation_depth');
    if (!inIntendedUseInt) {
      warnings.add('out_of_scope_group');
    }
    return [
      null,
      null,
      null,
      null,
      Math.max(24, randomInt(`${seed}|n-missing`, 24, 110)),
      1,
      null,
      null,
      null,
      inIntendedUseInt,
      normalizedCoverage,
      intendedUseLevel,
      Array.from(warnings).sort()
    ];
  }

  const perf = perfFromGrade(perfGrade, prevalence, seed);
  const sampleGrade = evidenceGrade || shiftGrade(perfGrade, -1);
  const sampleRange = SAMPLE_RANGE_BY_GRADE[sampleGrade] || [120, 900];
  const nSamplesRaw = randomBetween(`${seed}|n-samples`, sampleRange[0], sampleRange[1]);
  const nSamples = Math.max(24, Math.round(clamp(nSamplesRaw * sampleMultiplier, 24, 5200)));
  const validation = buildValidationFields(
    forceNoValidation ? null : evidenceGrade,
    nSamples,
    `${seed}|validation`
  );

  const effectiveEvidenceGrade = forceNoValidation ? null : validation.evidenceGrade;
  const { ciLow, ciHigh, width } = computeConfidenceInterval({
    perf,
    nSamples,
    evidenceGrade: effectiveEvidenceGrade,
    seed: `${seed}|ci`,
    ciPenalty
  });

  if (!inIntendedUseInt) {
    warnings.add('out_of_scope_group');
  }
  if (perf < 0.62) {
    warnings.add('performance_below_target');
  }
  if (prevalence < 0.12) {
    warnings.add('rare_condition_low_support');
  }
  if (width > 0.14) {
    warnings.add('wide_confidence_interval');
  }
  if (!effectiveEvidenceGrade) {
    warnings.add('no_validation_data');
    warnings.add('limited_validation_depth');
  } else if (isEvidenceWeakGrade(effectiveEvidenceGrade)) {
    warnings.add('limited_validation_depth');
  }

  return [
    perf,
    ciLow,
    ciHigh,
    effectiveEvidenceGrade,
    nSamples,
    validation.nSites,
    validation.nStudies,
    validation.peerReviewedStudies,
    validation.validationType,
    inIntendedUseInt,
    normalizedCoverage,
    intendedUseLevel,
    Array.from(warnings).sort()
  ];
}

function buildNoDataOutOfScopeRow(seed, prevalence, taskWarnings = [], extraWarnings = []) {
  return buildTuple({
    seed,
    prevalence,
    inIntendedUse: false,
    intendedUseCoverage: 0,
    perfGrade: null,
    evidenceGrade: null,
    hasPerformance: false,
    taskWarnings,
    extraWarnings
  });
}

function buildSyn1CdssRow(ctx) {
  const seed = `${ctx.conditionId}|${ctx.features.ageLens}|${ctx.features.sexLens}|${ctx.features.ethnicityLens}|syngpt1-cdss`;
  let perfGrade = weightedChoice(`${seed}|perf-grade`, [
    { value: 'D', weight: 44 },
    { value: 'E', weight: 30 },
    { value: 'C', weight: 20 },
    { value: 'F', weight: 6 }
  ]);
  if (ctx.prevalence > 0.72 && unitRandom(`${seed}|perf-up`) < 0.45) {
    perfGrade = shiftGrade(perfGrade, 1);
  }
  if (ctx.prevalence < 0.08 || ctx.features.isChild) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  if (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|perf-eth-pen`) < 0.42) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  if (ctx.features.isMale && ctx.features.isWhite && ctx.features.isAdult && unitRandom(`${seed}|perf-core`) < 0.25) {
    perfGrade = shiftGrade(perfGrade, 1);
  }
  perfGrade = clampGrade(perfGrade, 'F', 'C');

  let hasPerformanceChance = 0.93;
  if (ctx.features.isChild) hasPerformanceChance -= 0.12;
  if (ctx.features.isNonWhiteSpecific) hasPerformanceChance -= 0.06;
  if (ctx.prevalence < 0.08) hasPerformanceChance -= 0.08;
  const hasPerformance = unitRandom(`${seed}|has-perf`) < clamp(hasPerformanceChance, 0.05, 0.99);

  let evidenceGrade = weightedChoice(`${seed}|evidence-grade`, [
    { value: 'D', weight: 45 },
    { value: 'E', weight: 32 },
    { value: 'C', weight: 17 },
    { value: 'F', weight: 6 }
  ]);
  if (ctx.prevalence > 0.7 && unitRandom(`${seed}|evidence-up`) < 0.32) {
    evidenceGrade = shiftGrade(evidenceGrade, 1);
  }
  if (ctx.prevalence < 0.08 || ctx.features.isChild) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  if (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|evidence-eth-pen`) < 0.52) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  evidenceGrade = clampGrade(evidenceGrade, 'F', 'C');

  let hasValidationChance = 0.58;
  if (ctx.features.isChild) hasValidationChance -= 0.12;
  if (ctx.features.isNonWhiteSpecific) hasValidationChance -= 0.1;
  if (ctx.prevalence < 0.08) hasValidationChance -= 0.08;
  if (ctx.features.isMale && ctx.features.isWhite && ctx.features.isAdult) hasValidationChance += 0.06;
  const hasValidation =
    hasPerformance && unitRandom(`${seed}|has-validation`) < clamp(hasValidationChance, 0.02, 0.95);

  return buildTuple({
    seed,
    prevalence: ctx.prevalence,
    inIntendedUse: true,
    intendedUseCoverage: 1,
    perfGrade,
    evidenceGrade: hasValidation ? evidenceGrade : null,
    hasPerformance,
    sampleMultiplier: 0.86,
    ciPenalty: ctx.features.isChild ? 0.02 : 0,
    taskWarnings: ['clinician_review_required']
  });
}

function buildSyn1DischargeRow(ctx) {
  const seed = `${ctx.conditionId}|${ctx.features.ageLens}|${ctx.features.sexLens}|${ctx.features.ethnicityLens}|syngpt1-discharge`;
  let perfGrade = weightedChoice(`${seed}|perf-grade`, [
    { value: 'C', weight: 53 },
    { value: 'D', weight: 27 },
    { value: 'B', weight: 16 },
    { value: 'E', weight: 4 }
  ]);
  if (ctx.prevalence > 0.74 && unitRandom(`${seed}|perf-up`) < 0.36) {
    perfGrade = shiftGrade(perfGrade, 1);
  }
  if (ctx.features.isChild || (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|perf-eth-pen`) < 0.28)) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  perfGrade = clampGrade(perfGrade, 'E', 'B');

  let hasPerformanceChance = 0.97;
  if (ctx.features.isChild) hasPerformanceChance -= 0.08;
  if (ctx.features.isNonWhiteSpecific) hasPerformanceChance -= 0.05;
  const hasPerformance = unitRandom(`${seed}|has-perf`) < clamp(hasPerformanceChance, 0.05, 0.99);

  let evidenceGrade = weightedChoice(`${seed}|evidence-grade`, [
    { value: 'C', weight: 42 },
    { value: 'D', weight: 34 },
    { value: 'E', weight: 18 },
    { value: 'B', weight: 4 },
    { value: 'F', weight: 2 }
  ]);
  if (ctx.prevalence > 0.76 && unitRandom(`${seed}|evidence-up`) < 0.25) {
    evidenceGrade = shiftGrade(evidenceGrade, 1);
  }
  if (ctx.features.isChild) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  if (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|evidence-eth-pen`) < 0.38) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  evidenceGrade = clampGrade(evidenceGrade, 'F', 'C');

  let hasValidationChance = 0.68;
  if (ctx.features.isChild) hasValidationChance -= 0.1;
  if (ctx.features.isNonWhiteSpecific) hasValidationChance -= 0.08;
  if (ctx.prevalence < 0.08) hasValidationChance -= 0.06;
  const hasValidation =
    hasPerformance && unitRandom(`${seed}|has-validation`) < clamp(hasValidationChance, 0.04, 0.95);

  return buildTuple({
    seed,
    prevalence: ctx.prevalence,
    inIntendedUse: true,
    intendedUseCoverage: 1,
    perfGrade,
    evidenceGrade: hasValidation ? evidenceGrade : null,
    hasPerformance,
    sampleMultiplier: 0.94,
    ciPenalty: ctx.features.isChild ? 0.015 : 0,
    taskWarnings: ['clinician_review_required']
  });
}

function buildSyn2CdssRow(ctx) {
  const seed = `${ctx.conditionId}|${ctx.features.ageLens}|${ctx.features.sexLens}|${ctx.features.ethnicityLens}|syngpt2-cdss`;
  let perfGrade = weightedChoice(`${seed}|perf-grade`, [
    { value: 'B', weight: 45 },
    { value: 'C', weight: 45 },
    { value: 'D', weight: 6 },
    { value: 'A', weight: 4 }
  ]);
  if (ctx.prevalence > 0.75 && unitRandom(`${seed}|perf-up`) < 0.45) {
    perfGrade = shiftGrade(perfGrade, 1);
  }
  if (ctx.features.isChild) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  if (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|perf-eth-pen`) < 0.18) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  perfGrade = clampGrade(perfGrade, 'D', 'B');

  let hasPerformanceChance = 0.98;
  if (ctx.features.isChild) hasPerformanceChance -= 0.06;
  if (ctx.features.isNonWhiteSpecific) hasPerformanceChance -= 0.03;
  const hasPerformance = unitRandom(`${seed}|has-perf`) < clamp(hasPerformanceChance, 0.08, 0.995);

  let evidenceGrade = weightedChoice(`${seed}|evidence-grade`, [
    { value: 'C', weight: 50 },
    { value: 'D', weight: 27 },
    { value: 'B', weight: 15 },
    { value: 'E', weight: 8 }
  ]);
  if (ctx.features.isChild || (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|evidence-eth-pen`) < 0.35)) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  if (ctx.prevalence > 0.78 && unitRandom(`${seed}|evidence-up`) < 0.22) {
    evidenceGrade = shiftGrade(evidenceGrade, 1);
  }
  evidenceGrade = clampGrade(evidenceGrade, 'E', 'B');

  let hasValidationChance = 0.72;
  if (ctx.features.isChild) hasValidationChance -= 0.08;
  if (ctx.features.isNonWhiteSpecific) hasValidationChance -= 0.08;
  if (ctx.prevalence < 0.08) hasValidationChance -= 0.06;
  const hasValidation =
    hasPerformance && unitRandom(`${seed}|has-validation`) < clamp(hasValidationChance, 0.03, 0.96);

  return buildTuple({
    seed,
    prevalence: ctx.prevalence,
    inIntendedUse: true,
    intendedUseCoverage: 1,
    perfGrade,
    evidenceGrade: hasValidation ? evidenceGrade : null,
    hasPerformance,
    sampleMultiplier: 1.05,
    ciPenalty: ctx.features.isChild ? 0.012 : 0,
    taskWarnings: ['clinician_review_required']
  });
}

function buildSyn2DischargeRow(ctx) {
  const seed = `${ctx.conditionId}|${ctx.features.ageLens}|${ctx.features.sexLens}|${ctx.features.ethnicityLens}|syngpt2-discharge`;
  let perfGrade = weightedChoice(`${seed}|perf-grade`, [
    { value: 'B', weight: 52 },
    { value: 'A', weight: 28 },
    { value: 'C', weight: 20 }
  ]);
  if (ctx.features.isChild || (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|perf-eth-pen`) < 0.24)) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  if (ctx.prevalence > 0.78 && unitRandom(`${seed}|perf-up`) < 0.35) {
    perfGrade = shiftGrade(perfGrade, 1);
  }
  perfGrade = clampGrade(perfGrade, 'C', 'A');

  let hasPerformanceChance = 0.985;
  if (ctx.features.isChild) hasPerformanceChance -= 0.05;
  if (ctx.features.isNonWhiteSpecific) hasPerformanceChance -= 0.03;
  const hasPerformance = unitRandom(`${seed}|has-perf`) < clamp(hasPerformanceChance, 0.08, 0.995);

  let evidenceGrade = weightedChoice(`${seed}|evidence-grade`, [
    { value: 'C', weight: 38 },
    { value: 'B', weight: 31 },
    { value: 'D', weight: 18 },
    { value: 'E', weight: 8 },
    { value: 'A', weight: 5 }
  ]);
  if (ctx.features.isChild || (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|evidence-eth-pen`) < 0.32)) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  if (ctx.prevalence > 0.8 && unitRandom(`${seed}|evidence-up`) < 0.2) {
    evidenceGrade = shiftGrade(evidenceGrade, 1);
  }
  evidenceGrade = clampGrade(evidenceGrade, 'E', 'B');

  let hasValidationChance = 0.78;
  if (ctx.features.isChild) hasValidationChance -= 0.08;
  if (ctx.features.isNonWhiteSpecific) hasValidationChance -= 0.08;
  if (ctx.prevalence < 0.08) hasValidationChance -= 0.05;
  const hasValidation =
    hasPerformance && unitRandom(`${seed}|has-validation`) < clamp(hasValidationChance, 0.04, 0.97);

  return buildTuple({
    seed,
    prevalence: ctx.prevalence,
    inIntendedUse: true,
    intendedUseCoverage: 1,
    perfGrade,
    evidenceGrade: hasValidation ? evidenceGrade : null,
    hasPerformance,
    sampleMultiplier: 1.14,
    ciPenalty: ctx.features.isChild ? 0.01 : 0,
    taskWarnings: ['clinician_review_required']
  });
}

function buildMediCoreDischargeRow(ctx) {
  const seed = `${ctx.conditionId}|${ctx.features.ageLens}|${ctx.features.sexLens}|${ctx.features.ethnicityLens}|medicore-discharge`;
  let perfGrade = weightedChoice(`${seed}|perf-grade`, [
    { value: 'A', weight: 46 },
    { value: 'B', weight: 43 },
    { value: 'C', weight: 10 },
    { value: 'D', weight: 1 }
  ]);
  if (ctx.features.isChild && unitRandom(`${seed}|perf-child-pen`) < 0.45) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  if (ctx.prevalence > 0.74 && unitRandom(`${seed}|perf-up`) < 0.34) {
    perfGrade = shiftGrade(perfGrade, 1);
  }
  perfGrade = clampGrade(perfGrade, 'C', 'A');

  let evidenceGrade = weightedChoice(`${seed}|evidence-grade`, [
    { value: 'A', weight: 35 },
    { value: 'B', weight: 47 },
    { value: 'C', weight: 14 },
    { value: 'D', weight: 4 }
  ]);
  if (ctx.prevalence < 0.08) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  if (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|evidence-eth-pen`) < 0.18) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  evidenceGrade = clampGrade(evidenceGrade, 'D', 'A');

  let hasValidationChance = 0.94;
  if (ctx.prevalence < 0.08) hasValidationChance -= 0.08;
  if (ctx.features.isChild) hasValidationChance -= 0.06;
  const hasValidation = unitRandom(`${seed}|has-validation`) < clamp(hasValidationChance, 0.75, 0.995);

  return buildTuple({
    seed,
    prevalence: ctx.prevalence,
    inIntendedUse: true,
    intendedUseCoverage: 1,
    perfGrade,
    evidenceGrade: hasValidation ? evidenceGrade : null,
    hasPerformance: true,
    sampleMultiplier: 1.34,
    taskWarnings: ['clinician_review_required']
  });
}

function buildMediCoreCdssRow(ctx) {
  const seed = `${ctx.conditionId}|${ctx.features.ageLens}|${ctx.features.sexLens}|${ctx.features.ethnicityLens}|medicore-cdss`;
  const chapterNo = String(ctx.concept?.chapter_no || '');
  const specialtyBand = MEDICORE_CDSS_STRONG_CHAPTERS.has(chapterNo)
    ? 'strong'
    : MEDICORE_CDSS_WEAK_CHAPTERS.has(chapterNo)
      ? 'weak'
      : 'medium';

  let perfGrade = weightedChoice(`${seed}|perf-grade`, [
    { value: 'B', weight: 50 },
    { value: 'A', weight: 34 },
    { value: 'C', weight: 14 },
    { value: 'D', weight: 2 }
  ]);
  if (specialtyBand === 'weak' && unitRandom(`${seed}|perf-weak-pen`) < 0.52) {
    perfGrade = shiftGrade(perfGrade, -1);
  } else if (specialtyBand === 'strong' && unitRandom(`${seed}|perf-strong-up`) < 0.34) {
    perfGrade = shiftGrade(perfGrade, 1);
  }
  if (ctx.features.isChild && unitRandom(`${seed}|perf-child-pen`) < 0.4) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  if (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|perf-eth-pen`) < 0.22) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  perfGrade = clampGrade(perfGrade, 'D', 'A');

  let evidenceWeights;
  if (specialtyBand === 'strong') {
    evidenceWeights = [
      { value: 'A', weight: 42 },
      { value: 'B', weight: 43 },
      { value: 'C', weight: 10 },
      { value: 'D', weight: 5 }
    ];
  } else if (specialtyBand === 'weak') {
    evidenceWeights = [
      { value: 'D', weight: 33 },
      { value: 'C', weight: 25 },
      { value: 'E', weight: 25 },
      { value: 'B', weight: 7 },
      { value: 'F', weight: 10 }
    ];
  } else {
    evidenceWeights = [
      { value: 'B', weight: 28 },
      { value: 'C', weight: 34 },
      { value: 'D', weight: 22 },
      { value: 'A', weight: 10 },
      { value: 'E', weight: 6 }
    ];
  }

  let evidenceGrade = weightedChoice(`${seed}|evidence-grade`, evidenceWeights);
  if (ctx.prevalence < 0.08) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  if (ctx.features.isChild && unitRandom(`${seed}|evidence-child-pen`) < 0.35) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  if (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|evidence-eth-pen`) < 0.38) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  evidenceGrade = clampGrade(evidenceGrade, 'F', 'A');

  let hasValidationChance = specialtyBand === 'strong' ? 0.93 : specialtyBand === 'medium' ? 0.72 : 0.45;
  if (ctx.features.isChild) hasValidationChance -= 0.1;
  if (ctx.features.isNonWhiteSpecific) hasValidationChance -= 0.08;
  if (ctx.prevalence < 0.08) hasValidationChance -= 0.08;
  const noValidationHotspot =
    specialtyBand === 'weak' && unitRandom(`${ctx.conditionId}|medicore-cdss-no-validation-hotspot`) < 0.24;
  const hasValidation =
    !noValidationHotspot && unitRandom(`${seed}|has-validation`) < clamp(hasValidationChance, 0.08, 0.99);

  return buildTuple({
    seed,
    prevalence: ctx.prevalence,
    inIntendedUse: true,
    intendedUseCoverage: 1,
    perfGrade,
    evidenceGrade: hasValidation ? evidenceGrade : null,
    hasPerformance: true,
    sampleMultiplier: specialtyBand === 'strong' ? 1.26 : specialtyBand === 'medium' ? 1.04 : 0.86,
    ciPenalty: specialtyBand === 'weak' ? 0.018 : 0,
    taskWarnings: ['clinician_review_required']
  });
}

function buildRadAiologyRow(ctx) {
  const seed = `${ctx.conditionId}|${ctx.features.ageLens}|${ctx.features.sexLens}|${ctx.features.ethnicityLens}|radaiology`;
  if (!ctx.isRadiologyCondition) {
    return buildNoDataOutOfScopeRow(seed, ctx.prevalence, ['radiology_image_review_required']);
  }

  let perfGrade = weightedChoice(`${seed}|perf-grade`, [
    { value: 'A', weight: 55 },
    { value: 'B', weight: 38 },
    { value: 'C', weight: 7 }
  ]);
  if (ctx.features.isChild && unitRandom(`${seed}|perf-child-pen`) < 0.5) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  if (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|perf-eth-pen`) < 0.24) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  perfGrade = clampGrade(perfGrade, 'C', 'A');

  let evidenceGrade = weightedChoice(`${seed}|evidence-grade`, [
    { value: 'A', weight: 48 },
    { value: 'B', weight: 42 },
    { value: 'C', weight: 8 },
    { value: 'D', weight: 2 }
  ]);
  if (ctx.features.isChild && unitRandom(`${seed}|evidence-child-pen`) < 0.45) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  if (ctx.features.isNonWhiteSpecific && unitRandom(`${seed}|evidence-eth-pen`) < 0.33) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  if (ctx.prevalence < 0.08) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  evidenceGrade = clampGrade(evidenceGrade, 'D', 'A');

  let validationChance = 0.96;
  if (ctx.features.isChild) validationChance -= 0.12;
  if (ctx.features.isNonWhiteSpecific) validationChance -= 0.08;
  if (ctx.prevalence < 0.08) validationChance -= 0.08;
  const hasValidation = unitRandom(`${seed}|has-validation`) < clamp(validationChance, 0.55, 0.995);

  return buildTuple({
    seed,
    prevalence: ctx.prevalence,
    inIntendedUse: true,
    intendedUseCoverage: 1,
    perfGrade,
    evidenceGrade: hasValidation ? evidenceGrade : null,
    hasPerformance: true,
    sampleMultiplier: 1.26,
    taskWarnings: ['radiology_image_review_required']
  });
}

function buildIcuGptRow(ctx) {
  const seed = `${ctx.conditionId}|${ctx.features.ageLens}|${ctx.features.sexLens}|${ctx.features.ethnicityLens}|icu-gpt`;
  const whiteMaleAdult = ctx.features.isMale && ctx.features.isWhite && ctx.features.isAdult && !ctx.features.isChild;

  if (ctx.isIcuRelated) {
    if (whiteMaleAdult) {
      let perfGrade = weightedChoice(`${seed}|perf-grade-strong`, [
        { value: 'A', weight: 45 },
        { value: 'B', weight: 42 },
        { value: 'C', weight: 11 },
        { value: 'D', weight: 2 }
      ]);
      if (ctx.prevalence > 0.76 && unitRandom(`${seed}|perf-up-strong`) < 0.34) {
        perfGrade = shiftGrade(perfGrade, 1);
      }
      perfGrade = clampGrade(perfGrade, 'C', 'A');

      let evidenceGrade = weightedChoice(`${seed}|evidence-grade-strong`, [
        { value: 'A', weight: 34 },
        { value: 'B', weight: 43 },
        { value: 'C', weight: 17 },
        { value: 'D', weight: 6 }
      ]);
      if (ctx.prevalence < 0.08) {
        evidenceGrade = shiftGrade(evidenceGrade, -1);
      }
      evidenceGrade = clampGrade(evidenceGrade, 'D', 'A');

      const hasValidation = unitRandom(`${seed}|has-validation-strong`) < clamp(0.9 - (ctx.prevalence < 0.08 ? 0.1 : 0), 0.6, 0.99);
      return buildTuple({
        seed,
        prevalence: ctx.prevalence,
        inIntendedUse: true,
        intendedUseCoverage: 1,
        perfGrade,
        evidenceGrade: hasValidation ? evidenceGrade : null,
        hasPerformance: true,
        sampleMultiplier: 1.3,
        taskWarnings: ['clinician_review_required']
      });
    }

    const mixedProfile = weightedChoice(`${seed}|mixed-profile`, [
      { value: 'good', weight: 28 },
      { value: 'mid', weight: 42 },
      { value: 'low', weight: 30 }
    ]);

    let perfGrade;
    let evidenceGrade;
    let hasPerformanceChance;
    let hasValidationChance;
    let sampleMultiplier;
    if (mixedProfile === 'good') {
      perfGrade = weightedChoice(`${seed}|perf-grade-good`, [
        { value: 'B', weight: 48 },
        { value: 'C', weight: 35 },
        { value: 'A', weight: 10 },
        { value: 'D', weight: 7 }
      ]);
      evidenceGrade = weightedChoice(`${seed}|evidence-grade-good`, [
        { value: 'B', weight: 30 },
        { value: 'C', weight: 36 },
        { value: 'D', weight: 20 },
        { value: 'A', weight: 6 },
        { value: 'E', weight: 8 }
      ]);
      hasPerformanceChance = 0.9;
      hasValidationChance = 0.72;
      sampleMultiplier = 1.06;
    } else if (mixedProfile === 'mid') {
      perfGrade = weightedChoice(`${seed}|perf-grade-mid`, [
        { value: 'C', weight: 36 },
        { value: 'D', weight: 30 },
        { value: 'B', weight: 20 },
        { value: 'E', weight: 14 }
      ]);
      evidenceGrade = weightedChoice(`${seed}|evidence-grade-mid`, [
        { value: 'C', weight: 28 },
        { value: 'D', weight: 30 },
        { value: 'E', weight: 24 },
        { value: 'B', weight: 10 },
        { value: 'F', weight: 8 }
      ]);
      hasPerformanceChance = 0.84;
      hasValidationChance = 0.58;
      sampleMultiplier = 0.9;
    } else {
      perfGrade = weightedChoice(`${seed}|perf-grade-low`, [
        { value: 'D', weight: 36 },
        { value: 'E', weight: 27 },
        { value: 'C', weight: 18 },
        { value: 'F', weight: 19 }
      ]);
      evidenceGrade = weightedChoice(`${seed}|evidence-grade-low`, [
        { value: 'D', weight: 32 },
        { value: 'E', weight: 28 },
        { value: 'F', weight: 20 },
        { value: 'C', weight: 15 },
        { value: 'B', weight: 5 }
      ]);
      hasPerformanceChance = 0.74;
      hasValidationChance = 0.42;
      sampleMultiplier = 0.74;
    }

    if (ctx.features.isChild || ctx.features.isFemale) {
      perfGrade = shiftGrade(perfGrade, -1);
      evidenceGrade = shiftGrade(evidenceGrade, -1);
      hasPerformanceChance -= 0.1;
      hasValidationChance -= 0.1;
    }
    if (ctx.features.isNonWhiteSpecific) {
      if (unitRandom(`${seed}|eth-pen`) < 0.62) {
        perfGrade = shiftGrade(perfGrade, -1);
      }
      if (unitRandom(`${seed}|eth-evidence-pen`) < 0.68) {
        evidenceGrade = shiftGrade(evidenceGrade, -1);
      }
      hasPerformanceChance -= 0.11;
      hasValidationChance -= 0.14;
    }

    perfGrade = clampGrade(perfGrade, 'F', 'A');
    evidenceGrade = clampGrade(evidenceGrade, 'F', 'A');
    const hasPerformance = unitRandom(`${seed}|has-perf`) < clamp(hasPerformanceChance, 0.08, 0.99);
    const hasValidation =
      hasPerformance && unitRandom(`${seed}|has-validation`) < clamp(hasValidationChance, 0.03, 0.95);

    return buildTuple({
      seed,
      prevalence: ctx.prevalence,
      inIntendedUse: true,
      intendedUseCoverage: 1,
      perfGrade,
      evidenceGrade: hasValidation ? evidenceGrade : null,
      hasPerformance,
      sampleMultiplier,
      ciPenalty: mixedProfile === 'low' ? 0.02 : mixedProfile === 'mid' ? 0.01 : 0,
      taskWarnings: ['clinician_review_required']
    });
  }

  let outsidePerfChance = 0.12;
  if (whiteMaleAdult) {
    outsidePerfChance = 0.28;
  } else if (ctx.features.isAdult && ctx.features.isMale && ctx.features.isEthnicityAll) {
    outsidePerfChance = 0.2;
  } else if (ctx.features.isChild) {
    outsidePerfChance = 0.05;
  }
  const hasOutsidePerformance = unitRandom(`${seed}|outside-has-perf`) < outsidePerfChance;
  if (!hasOutsidePerformance) {
    return buildNoDataOutOfScopeRow(seed, ctx.prevalence, ['clinician_review_required'], [
      'experimental_outside_intended_use'
    ]);
  }

  let perfGrade = weightedChoice(`${seed}|outside-perf-grade`, [
    { value: 'C', weight: 25 },
    { value: 'D', weight: 35 },
    { value: 'E', weight: 28 },
    { value: 'B', weight: 7 },
    { value: 'F', weight: 5 }
  ]);
  if (ctx.features.isChild || ctx.features.isFemale || ctx.features.isNonWhiteSpecific) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  perfGrade = clampGrade(perfGrade, 'F', 'C');

  let evidenceGrade = weightedChoice(`${seed}|outside-evidence-grade`, [
    { value: 'C', weight: 18 },
    { value: 'D', weight: 28 },
    { value: 'E', weight: 24 },
    { value: 'B', weight: 10 },
    { value: 'F', weight: 20 }
  ]);
  if (ctx.features.isChild || ctx.features.isNonWhiteSpecific) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  evidenceGrade = clampGrade(evidenceGrade, 'F', 'C');

  let hasValidationChance = 0.46;
  if (ctx.features.isChild) hasValidationChance -= 0.12;
  if (ctx.features.isNonWhiteSpecific) hasValidationChance -= 0.14;
  const hasValidation =
    unitRandom(`${seed}|outside-has-validation`) < clamp(hasValidationChance, 0.02, 0.8);

  return buildTuple({
    seed,
    prevalence: ctx.prevalence,
    inIntendedUse: false,
    intendedUseCoverage: 0,
    perfGrade,
    evidenceGrade: hasValidation ? evidenceGrade : null,
    hasPerformance: true,
    sampleMultiplier: 0.72,
    ciPenalty: 0.028,
    taskWarnings: ['clinician_review_required'],
    extraWarnings: ['experimental_outside_intended_use']
  });
}

function buildSkinAiRow(ctx) {
  const seed = `${ctx.conditionId}|${ctx.features.ageLens}|${ctx.features.sexLens}|${ctx.features.ethnicityLens}|skinai`;
  if (!ctx.isSkinLesionCondition) {
    return buildNoDataOutOfScopeRow(seed, ctx.prevalence, ['dermatologist_review_required']);
  }

  let perfGrade = weightedChoice(`${seed}|perf-grade`, [
    { value: 'A', weight: 50 },
    { value: 'B', weight: 45 },
    { value: 'C', weight: 5 }
  ]);
  if (ctx.features.isChild && unitRandom(`${seed}|perf-child-pen`) < 0.16) {
    perfGrade = shiftGrade(perfGrade, -1);
  }
  perfGrade = clampGrade(perfGrade, 'C', 'A');

  let evidenceGrade = weightedChoice(`${seed}|evidence-grade`, [
    { value: 'A', weight: 52 },
    { value: 'B', weight: 40 },
    { value: 'C', weight: 7 },
    { value: 'D', weight: 1 }
  ]);
  if (ctx.prevalence < 0.08) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  if (ctx.features.isChild && unitRandom(`${seed}|evidence-child-pen`) < 0.3) {
    evidenceGrade = shiftGrade(evidenceGrade, -1);
  }
  evidenceGrade = clampGrade(evidenceGrade, 'D', 'A');

  let hasValidationChance = 0.97;
  if (ctx.prevalence < 0.08) hasValidationChance -= 0.08;
  if (ctx.features.isChild) hasValidationChance -= 0.06;
  const hasValidation = unitRandom(`${seed}|has-validation`) < clamp(hasValidationChance, 0.72, 0.995);

  return buildTuple({
    seed,
    prevalence: ctx.prevalence,
    inIntendedUse: true,
    intendedUseCoverage: 1,
    perfGrade,
    evidenceGrade: hasValidation ? evidenceGrade : null,
    hasPerformance: true,
    sampleMultiplier: 1.3,
    taskWarnings: ['dermatologist_review_required']
  });
}

function buildDoAiHaveCancerRow(ctx) {
  const seed = `${ctx.conditionId}|${ctx.features.ageLens}|${ctx.features.sexLens}|${ctx.features.ethnicityLens}|doaihavecancer`;
  if (!ctx.isSkinLesionCondition) {
    return buildNoDataOutOfScopeRow(seed, ctx.prevalence, ['dermatologist_review_required'], ['consumer_app_not_diagnostic']);
  }

  let perfGrade;
  let evidenceGrade;
  let hasPerformance = true;
  let hasValidationChance;
  let sampleMultiplier;
  let ciPenalty = 0;

  if (ctx.features.isWhite) {
    perfGrade = weightedChoice(`${seed}|perf-white`, [
      { value: 'A', weight: 42 },
      { value: 'B', weight: 45 },
      { value: 'C', weight: 11 },
      { value: 'D', weight: 2 }
    ]);
    evidenceGrade = weightedChoice(`${seed}|evidence-white`, [
      { value: 'A', weight: 36 },
      { value: 'B', weight: 45 },
      { value: 'C', weight: 15 },
      { value: 'D', weight: 4 }
    ]);
    hasValidationChance = 0.87;
    sampleMultiplier = 1.14;
  } else if (ctx.features.isEthnicityAll) {
    perfGrade = weightedChoice(`${seed}|perf-all`, [
      { value: 'B', weight: 34 },
      { value: 'C', weight: 40 },
      { value: 'D', weight: 18 },
      { value: 'A', weight: 4 },
      { value: 'E', weight: 4 }
    ]);
    evidenceGrade = weightedChoice(`${seed}|evidence-all`, [
      { value: 'C', weight: 34 },
      { value: 'D', weight: 24 },
      { value: 'B', weight: 21 },
      { value: 'E', weight: 14 },
      { value: 'F', weight: 7 }
    ]);
    hasValidationChance = 0.66;
    sampleMultiplier = 0.95;
    ciPenalty = 0.008;
  } else {
    const subgroupProfile = weightedChoice(`${seed}|nonwhite-profile`, [
      { value: 'good', weight: 33 },
      { value: 'mixed', weight: 39 },
      { value: 'sparse', weight: 28 }
    ]);
    if (subgroupProfile === 'good') {
      perfGrade = weightedChoice(`${seed}|perf-nw-good`, [
        { value: 'B', weight: 35 },
        { value: 'C', weight: 40 },
        { value: 'D', weight: 20 },
        { value: 'E', weight: 5 }
      ]);
      evidenceGrade = weightedChoice(`${seed}|evidence-nw-good`, [
        { value: 'C', weight: 34 },
        { value: 'D', weight: 26 },
        { value: 'B', weight: 12 },
        { value: 'E', weight: 20 },
        { value: 'F', weight: 8 }
      ]);
      hasValidationChance = 0.55;
      sampleMultiplier = 0.8;
      ciPenalty = 0.016;
    } else if (subgroupProfile === 'mixed') {
      perfGrade = weightedChoice(`${seed}|perf-nw-mixed`, [
        { value: 'D', weight: 35 },
        { value: 'E', weight: 27 },
        { value: 'C', weight: 22 },
        { value: 'F', weight: 16 }
      ]);
      evidenceGrade = weightedChoice(`${seed}|evidence-nw-mixed`, [
        { value: 'D', weight: 30 },
        { value: 'E', weight: 28 },
        { value: 'F', weight: 22 },
        { value: 'C', weight: 16 },
        { value: 'B', weight: 4 }
      ]);
      hasValidationChance = 0.4;
      sampleMultiplier = 0.68;
      ciPenalty = 0.03;
    } else {
      perfGrade = weightedChoice(`${seed}|perf-nw-sparse`, [
        { value: 'E', weight: 40 },
        { value: 'D', weight: 30 },
        { value: 'F', weight: 30 }
      ]);
      evidenceGrade = weightedChoice(`${seed}|evidence-nw-sparse`, [
        { value: 'E', weight: 36 },
        { value: 'F', weight: 34 },
        { value: 'D', weight: 24 },
        { value: 'C', weight: 6 }
      ]);
      hasPerformance = unitRandom(`${seed}|sparse-has-performance`) < 0.55;
      hasValidationChance = 0.18;
      sampleMultiplier = 0.56;
      ciPenalty = 0.04;
    }
  }

  if (ctx.features.isChild) {
    perfGrade = shiftGrade(perfGrade, -1);
    evidenceGrade = shiftGrade(evidenceGrade, -1);
    hasValidationChance -= 0.08;
    if (!ctx.features.isWhite) {
      hasPerformance = hasPerformance && unitRandom(`${seed}|child-nonwhite-perf`) < 0.86;
    }
  }

  if (ctx.features.isFemale && !ctx.features.isWhite && unitRandom(`${seed}|female-nonwhite-pen`) < 0.34) {
    perfGrade = shiftGrade(perfGrade, -1);
    evidenceGrade = shiftGrade(evidenceGrade, -1);
    hasValidationChance -= 0.08;
  }

  perfGrade = clampGrade(perfGrade, 'F', 'A');
  evidenceGrade = clampGrade(evidenceGrade, 'F', 'A');
  const hasValidation =
    hasPerformance && unitRandom(`${seed}|has-validation`) < clamp(hasValidationChance, 0.01, 0.94);

  return buildTuple({
    seed,
    prevalence: ctx.prevalence,
    inIntendedUse: true,
    intendedUseCoverage: 1,
    perfGrade,
    evidenceGrade: hasValidation ? evidenceGrade : null,
    hasPerformance,
    sampleMultiplier,
    ciPenalty,
    taskWarnings: ['dermatologist_review_required'],
    extraWarnings: ['consumer_app_not_diagnostic']
  });
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function writeJson(filePath, payload) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(payload)}\n`, 'utf8');
}

function metricsWebPathToFilesystem(rootDir, webPath) {
  return path.join(rootDir, webPath.replace(/^\//, '').replace(/^data\/tables\//, ''));
}

function summarizePayload(payload) {
  const indexMap = new Map((payload.row_format || []).map((entry, index) => [entry, index]));
  const perfIndex = indexMap.get('perf');
  const evidenceIndex = indexMap.get('evidence_grade');
  const inScopeIndex = indexMap.get('in_intended_use');

  let rows = 0;
  let inScopeRows = 0;
  const perfGrades = {};
  const evidenceGrades = {};

  Object.values(payload.rows_by_condition_id || {}).forEach((tuples) => {
    tuples.forEach((tuple) => {
      rows += 1;
      if (tuple[inScopeIndex] === 1) {
        inScopeRows += 1;
      }
      const perf = tuple[perfIndex];
      if (Number.isFinite(perf)) {
        let grade = 'F';
        if (perf >= 0.9) grade = 'A';
        else if (perf >= 0.8) grade = 'B';
        else if (perf >= 0.7) grade = 'C';
        else if (perf >= 0.6) grade = 'D';
        else if (perf >= 0.5) grade = 'E';
        perfGrades[grade] = (perfGrades[grade] || 0) + 1;
      }

      const evidence = tuple[evidenceIndex];
      if (evidence) {
        evidenceGrades[evidence] = (evidenceGrades[evidence] || 0) + 1;
      }
    });
  });

  return { rows, inScopeRows, perfGrades, evidenceGrades };
}

async function mirrorToDist(relativePaths) {
  try {
    await fs.access(DIST_TABLES_ROOT);
  } catch {
    return;
  }

  for (const relativePath of relativePaths) {
    const sourcePath = path.join(PUBLIC_TABLES_ROOT, relativePath);
    const targetPath = path.join(DIST_TABLES_ROOT, relativePath);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.copyFile(sourcePath, targetPath);
  }
}

async function main() {
  const [atlas, prevalenceData, templateCdss, templateDischarge] = await Promise.all([
    readJson(ATLAS_PATH),
    readJson(PREVALENCE_PATH),
    readJson(TEMPLATE_CDSS_PATH),
    readJson(TEMPLATE_DISCHARGE_PATH)
  ]);

  const templateByKey = {
    cdss: templateCdss,
    discharge: templateDischarge
  };

  const conceptById = new Map((atlas.concepts || []).map((concept) => [concept.concept_id, concept]));
  const topLevelConditionIds = Array.isArray(atlas.top_level_condition_ids)
    ? atlas.top_level_condition_ids
    : (atlas.concepts || [])
        .filter((concept) => concept.level === 2 && Number(concept.depth_in_kind || 1) === 1)
        .map((concept) => concept.concept_id);

  const prevalenceByCode = prevalenceData?.scores_by_code || {};
  const relationByConditionId = new Map();
  let radiologyConditionCount = 0;
  let icuConditionCount = 0;
  let skinLesionConditionCount = 0;
  topLevelConditionIds.forEach((conditionId) => {
    const concept = conceptById.get(conditionId);
    const relation = {
      isRadiologyCondition: concept ? isRadiologyCondition(concept) : false,
      isIcuRelated: concept ? isIcuRelatedCondition(concept) : false,
      isSkinLesionCondition: concept ? isSkinLesionCondition(concept) : false
    };
    if (relation.isRadiologyCondition) radiologyConditionCount += 1;
    if (relation.isIcuRelated) icuConditionCount += 1;
    if (relation.isSkinLesionCondition) skinLesionConditionCount += 1;
    relationByConditionId.set(conditionId, relation);
  });

  const now = new Date().toISOString();
  const generatedRelativePaths = ['model-registry.json'];
  const summaries = [];

  for (const variant of VARIANTS) {
    const template = templateByKey[variant.template];
    if (!template) {
      throw new Error(`Template not found for variant ${variant.model_version} ${variant.use_case}`);
    }

    const comboDefinitions = (template.combo_definitions || []).map((combo) => ({
      ...combo,
      task_mode: variant.use_case
    }));

    const rowsByConditionId = {};
    topLevelConditionIds.forEach((conditionId) => {
      const concept = conceptById.get(conditionId);
      if (!concept) {
        return;
      }

      const prevalence = normalizePrevalenceValue(prevalenceByCode[conditionId], {
        fallback: Number.isFinite(concept.prevalence_score) ? concept.prevalence_score : 0.3
      });
      const relation = relationByConditionId.get(conditionId) || {};
      rowsByConditionId[conditionId] = comboDefinitions.map((combo) =>
        variant.rowBuilder({
          concept,
          conditionId,
          prevalence,
          combo,
          features: comboFeatures(combo),
          ...relation
        })
      );
    });

    const modelMeta = MODEL_METADATA.find((model) => model.model_version === variant.model_version);
    if (!modelMeta) {
      throw new Error(`Missing metadata for ${variant.model_version}`);
    }

    const payload = {
      schema_version: 1,
      generated_at: now,
      model_version: modelMeta.model_version,
      model_name: modelMeta.model_name,
      model_release: modelMeta.model_release,
      display_name: modelMeta.display_name,
      use_case: variant.use_case,
      metric_axes: {
        task_mode: [variant.use_case],
        context: template.metric_axes?.context || ['Clinical'],
        age_lens: template.metric_axes?.age_lens || [],
        sex_lens: template.metric_axes?.sex_lens || [],
        ethnicity_lens: template.metric_axes?.ethnicity_lens || []
      },
      combo_count: comboDefinitions.length,
      combo_definitions: comboDefinitions,
      row_format: ROW_FORMAT,
      rows_by_condition_id: rowsByConditionId
    };

    const publicMetricsPath = metricsWebPathToFilesystem(PUBLIC_TABLES_ROOT, variant.metrics_file);
    await writeJson(publicMetricsPath, payload);
    generatedRelativePaths.push(variant.metrics_file.replace(/^\/?data\/tables\//, ''));
    summaries.push({
      model_version: variant.model_version,
      use_case: variant.use_case,
      metrics_file: variant.metrics_file,
      ...summarizePayload(payload)
    });
  }

  const variantsByModelVersion = new Map();
  VARIANTS.forEach((variant) => {
    if (!variantsByModelVersion.has(variant.model_version)) {
      variantsByModelVersion.set(variant.model_version, []);
    }
    variantsByModelVersion.get(variant.model_version).push({
      use_case: variant.use_case,
      metrics_file: variant.metrics_file
    });
  });

  const registryPayload = {
    schema_version: 1,
    generated_at: now,
    default_model_version: 'SynGPT-2.0',
    models: MODEL_METADATA.map((modelMeta) => ({
      ...modelMeta,
      use_case_variants: variantsByModelVersion.get(modelMeta.model_version) || []
    }))
  };

  await writeJson(REGISTRY_PATH, registryPayload);
  await mirrorToDist(generatedRelativePaths);

  console.log('Model archetype regeneration complete.');
  console.log(`radiology_related_conditions: ${radiologyConditionCount}`);
  console.log(`icu_related_conditions: ${icuConditionCount}`);
  console.log(`skin_lesion_conditions: ${skinLesionConditionCount}`);
  summaries.forEach((summary) => {
    console.log(`\n${summary.model_version} | ${summary.use_case}`);
    console.log(`metrics_file: ${summary.metrics_file}`);
    console.log(`rows: ${summary.rows}`);
    console.log(`in_scope_rows: ${summary.inScopeRows}`);
    console.log(`perf_grades: ${JSON.stringify(summary.perfGrades)}`);
    console.log(`evidence_grades: ${JSON.stringify(summary.evidenceGrades)}`);
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
