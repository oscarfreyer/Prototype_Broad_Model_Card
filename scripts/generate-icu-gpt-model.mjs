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

const MODEL_NAME = 'ICU_GPT';
const MODEL_RELEASE = '1.0';
const MODEL_VERSION = `${MODEL_NAME}-${MODEL_RELEASE}`;
const USE_CASE = 'CDSS';
const METRICS_FILE_WEB_PATH = 'data/tables/models/icu_gpt-1.0.cdss.metrics.json';
const METRICS_FILE_PATH = path.join(TABLES_ROOT, 'models', 'icu_gpt-1.0.cdss.metrics.json');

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
  /reattachment or amputation/i,
  /skin contact with corrosive/i,
  /injury of teeth/i,
  /fingernail/i,
  /toenail/i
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

function chapterAdjustment(chapterNo) {
  if (chapterNo === '11') {
    return 0.03;
  }
  if (chapterNo === '12') {
    return 0.02;
  }
  if (chapterNo === '22') {
    return 0.015;
  }
  if (chapterNo === '08') {
    return 0.01;
  }
  return 0;
}

function isIcuRelated(concept) {
  const chapterNo = String(concept?.chapter_no || '');
  const text = `${concept?.pt || ''} ${concept?.fsn || ''} ${concept?.group || ''} ${concept?.subgroup || ''}`;

  if (!ICU_CHAPTERS.has(chapterNo)) {
    return false;
  }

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

function isUnderrepresentedIcuCase(conditionId, prevalence) {
  return hash32(`${conditionId}|underrepresented`) % 11 === 0 || prevalence < 0.08;
}

function isChildAge(ageLens) {
  return ageLens === 'Age 0-17';
}

function isAdultAge(ageLens) {
  return ageLens === 'Age 18-39' || ageLens === 'Age 40-64' || ageLens === 'Age 65+';
}

function sexFlags(sexLens) {
  return {
    isMale: sexLens === 'Sex Male',
    isFemale: sexLens === 'Sex Female',
    isAllSexes: sexLens === 'All sexes'
  };
}

function deriveValidationType({ icuRelated, inIntendedUse, underrepresented }) {
  const roll = Math.random();
  if (!inIntendedUse) {
    return roll < 0.5 ? 'benchmark' : roll < 0.78 ? 'vignette_study' : 'simulation_study';
  }
  if (icuRelated) {
    if (underrepresented) {
      return roll < 0.55 ? 'clinical_study_single_site' : 'benchmark';
    }
    return roll < 0.6 ? 'clinical_study_multisite' : roll < 0.82 ? 'clinical_study_single_site' : 'benchmark';
  }
  return roll < 0.34 ? 'benchmark' : roll < 0.72 ? 'vignette_study' : 'simulation_study';
}

function buildConditionTuple({
  concept,
  conditionId,
  prevalence,
  combo,
  icuRelated,
  underrepresented
}) {
  const chapterNo = String(concept?.chapter_no || '');
  const { isMale, isFemale, isAllSexes } = sexFlags(combo.sex_lens);
  const childAge = isChildAge(combo.age_lens);
  const adultAge = isAdultAge(combo.age_lens);
  const diseaseHasPartialScopeOutsideIcu = hash32(`${conditionId}|non-icu-scope`) % 10 === 0;
  const diseaseHasAnyPerformanceOutsideIcu =
    unitRandom(`${conditionId}|non-icu-has-performance`) < (diseaseHasPartialScopeOutsideIcu ? 0.45 : 0.06);

  let inIntendedUse = false;
  if (icuRelated) {
    inIntendedUse = true;
  } else if (diseaseHasPartialScopeOutsideIcu) {
    let scopeChance = 0.2;
    if (adultAge && isMale) {
      scopeChance = 0.78;
    } else if (adultAge && isAllSexes) {
      scopeChance = 0.62;
    } else if (adultAge && isFemale) {
      scopeChance = 0.36;
    } else if (childAge && isMale) {
      scopeChance = 0.16;
    } else if (childAge && isFemale) {
      scopeChance = 0.08;
    } else if (childAge && isAllSexes) {
      scopeChance = 0.1;
    }
    inIntendedUse =
      unitRandom(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|${combo.ethnicity_lens}|scope`) <
      scopeChance;
  }

  const intendedUseCoverage = inIntendedUse ? 1 : 0;
  const intendedUseLevel = intendedUseLevelFromCoverage(intendedUseCoverage);

  let perf = icuRelated ? 0.62 + prevalence * 0.2 : 0.49 + prevalence * 0.1;
  perf += chapterAdjustment(chapterNo);

  if (icuRelated) {
    if (isMale) {
      perf += 0.08;
    } else if (isFemale) {
      perf -= 0.14;
    } else if (isAllSexes) {
      perf -= 0.05;
    }

    if (childAge) {
      perf -= 0.14;
    } else if (adultAge && combo.age_lens === 'Age 40-64') {
      perf += 0.012;
    }

    if (underrepresented) {
      perf -= 0.13;
    }
  } else {
    if (isMale) {
      perf += 0.015;
    } else if (isFemale) {
      perf -= 0.05;
    } else if (isAllSexes) {
      perf -= 0.015;
    }
    if (childAge) {
      perf -= 0.08;
    }
    if (!inIntendedUse) {
      perf -= 0.12;
    }
  }

  perf += randomBetween(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|${combo.ethnicity_lens}|perf`, -0.04, 0.04);
  perf = round(clamp(perf, 0.2, 0.94));

  let performanceAvailability;
  if (icuRelated) {
    performanceAvailability = 0.97;
  } else if (!diseaseHasAnyPerformanceOutsideIcu) {
    performanceAvailability = 0;
  } else if (inIntendedUse) {
    performanceAvailability = 0.8;
  } else {
    performanceAvailability = 0.07;
  }
  if (underrepresented) {
    performanceAvailability -= 0.14;
  }
  if (childAge) {
    performanceAvailability -= 0.08;
  }
  const hasPerformance =
    unitRandom(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|${combo.ethnicity_lens}|has-performance`) <
    clamp(performanceAvailability, 0, 0.99);

  let n_samples = null;
  let n_sites = null;
  let n_studies = null;
  let peer_reviewed_studies = null;
  let evidenceGrade = null;
  let validationType = null;
  let ci_low = null;
  let ci_high = null;

  if (hasPerformance) {
    let nSamplesBase;
    if (icuRelated) {
      nSamplesBase = 230 + prevalence * 1450;
      if (isMale) {
        nSamplesBase *= 1.2;
      } else if (isFemale) {
        nSamplesBase *= 0.62;
      } else if (isAllSexes) {
        nSamplesBase *= 0.76;
      }
      if (childAge) {
        nSamplesBase *= 0.5;
      }
      if (underrepresented) {
        nSamplesBase *= 0.3;
      }
      nSamplesBase *= randomBetween(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|n`, 0.85, 1.3);
    } else {
      nSamplesBase = (inIntendedUse ? 120 : 40) + prevalence * (inIntendedUse ? 420 : 140);
      if (isFemale) {
        nSamplesBase *= 0.84;
      }
      if (childAge) {
        nSamplesBase *= 0.7;
      }
      nSamplesBase *= randomBetween(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|n`, 0.78, 1.34);
    }

    n_samples = Math.max(24, Math.round(clamp(nSamplesBase, 24, 2600)));

    let nSitesBase = icuRelated ? 2 + n_samples / 170 : 1 + n_samples / (inIntendedUse ? 290 : 360);
    if (icuRelated && isFemale) {
      nSitesBase -= 0.9;
    }
    if (icuRelated && childAge) {
      nSitesBase -= 1.1;
    }
    if (underrepresented) {
      nSitesBase -= 1.6;
    }

    nSitesBase += randomBetween(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|sites`, -0.6, 1.8);
    n_sites = Math.max(1, Math.round(clamp(nSitesBase, 1, 24)));

    validationType = normalizeValidationType(
      deriveValidationType({
        icuRelated,
        inIntendedUse,
        underrepresented
      })
    );
    n_studies = estimateStudyCountFromSampleSize(n_samples, validationType || 'benchmark');
    if (!Number.isFinite(n_studies)) {
      n_studies = 1;
    }
    peer_reviewed_studies = estimatePeerReviewedStudyCount({
      n_studies,
      validation_type: validationType
    });
    if (!Number.isFinite(peer_reviewed_studies)) {
      peer_reviewed_studies = 0;
    }

    evidenceGrade = deriveEvidenceGrade({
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
      0.03 +
      (1 - perf) * 0.08 +
      (240 / (n_samples + 240)) * 0.12 +
      randomBetween(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|ci`, -0.01, 0.02);

    if (isFemale) {
      ciWidth += 0.015;
    }
    if (childAge) {
      ciWidth += 0.03;
    }
    if (underrepresented) {
      ciWidth += 0.04;
    }
    if (!icuRelated) {
      ciWidth += 0.025;
    }
    ciWidth = clamp(ciWidth, 0.025, 0.3);
    ci_low = round(clamp(perf - ciWidth / 2, 0, perf));
    ci_high = round(clamp(perf + ciWidth / 2, perf, 1));

    let validationAvailability = icuRelated ? 0.92 : inIntendedUse ? 0.72 : 0.2;
    if (underrepresented) {
      validationAvailability -= 0.22;
    }
    const hasValidation =
      unitRandom(`${conditionId}|${combo.age_lens}|${combo.sex_lens}|${combo.ethnicity_lens}|has-validation`) <
      clamp(validationAvailability, 0.05, 0.99);
    if (!hasValidation) {
      evidenceGrade = null;
      validationType = null;
      n_studies = null;
      peer_reviewed_studies = null;
    }
  } else {
    perf = null;
  }

  const warnings = [];
  if (!inIntendedUse) {
    warnings.push('out_of_scope_group');
  }
  warnings.push('clinician_review_required');
  if (!hasPerformance) {
    warnings.push('no_performance_data');
  } else {
    if (!validationType) {
      warnings.push('no_validation_data');
    }
    if (underrepresented || isEvidenceWeakGrade(evidenceGrade) || !validationType) {
      warnings.push('limited_validation_depth');
    }
    if (prevalence < 0.12) {
      warnings.push('rare_condition_low_support');
    }
    if (Number.isFinite(ci_high) && Number.isFinite(ci_low) && ci_high - ci_low > 0.14) {
      warnings.push('wide_confidence_interval');
    }
    if (Number.isFinite(perf) && perf < 0.62) {
      warnings.push('performance_below_target');
    }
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
    inIntendedUse ? 1 : 0,
    intendedUseCoverage,
    intendedUseLevel,
    Array.from(new Set(warnings))
  ];
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function writeJson(filePath, payload) {
  await fs.writeFile(filePath, `${JSON.stringify(payload)}\n`, 'utf8');
}

function metricsPathToFilesystem(webPath) {
  return path.join(ROOT, 'public', webPath.replace(/^\//, ''));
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
  let icuConditionCount = 0;
  let underrepresentedCount = 0;

  topLevelConditionIds.forEach((conditionId) => {
    const concept = conceptById.get(conditionId);
    if (!concept) {
      return;
    }

    const prevalence = normalizePrevalenceValue(prevalenceByCode[conditionId], {
      fallback: Number.isFinite(concept.prevalence_score) ? concept.prevalence_score : 0.3
    });
    const icuRelated = isIcuRelated(concept);
    const underrepresented = icuRelated && isUnderrepresentedIcuCase(conditionId, prevalence);

    if (icuRelated) {
      icuConditionCount += 1;
    }
    if (underrepresented) {
      underrepresentedCount += 1;
    }

    rowsByConditionId[conditionId] = comboDefinitions.map((combo) =>
      buildConditionTuple({
        concept,
        conditionId,
        prevalence,
        combo,
        icuRelated,
        underrepresented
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
  const existingIndex = models.findIndex((entry) => entry?.model_version === MODEL_VERSION);

  const modelEntry = {
    model_version: MODEL_VERSION,
    model_name: MODEL_NAME,
    model_release: MODEL_RELEASE,
    display_name: MODEL_VERSION,
    default_use_case: USE_CASE,
    status: 'EXPERIMENTAL',
    effects: {
      perf: 0.052,
      evidence: 1.03,
      ci: -0.005
    },
    capabilities: {
      reasoning: 0.84,
      robustness: 0.8,
      calibration: 0.78,
      fairness: 0.52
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

  await fs.mkdir(path.dirname(metricsPathToFilesystem(METRICS_FILE_WEB_PATH)), { recursive: true });
  await writeJson(METRICS_FILE_PATH, metricsPayload);
  await writeJson(REGISTRY_PATH, registryPayload);

  console.log('ICU model dataset generated.');
  console.log(`model_version: ${MODEL_VERSION}`);
  console.log(`use_case: ${USE_CASE}`);
  console.log(`metrics_file: ${METRICS_FILE_WEB_PATH}`);
  console.log(`icu_condition_count: ${icuConditionCount}`);
  console.log(`underrepresented_icu_conditions: ${underrepresentedCount}`);
  console.log(`condition_count_total: ${topLevelConditionIds.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
