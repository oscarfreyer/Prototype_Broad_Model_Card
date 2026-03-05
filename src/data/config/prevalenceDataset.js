export const PREVALENCE_DATASET = {
  dataset_id: 'synth-prevalence-v1',
  chapter_base_by_no: {
    '02': 0.17,
    '06': 0.44,
    '08': 0.35,
    '11': 0.47,
    '12': 0.53
  },
  common_title_rules: [
    { pattern: 'hypertension|hypertensive', adjustment: 0.3 },
    { pattern: 'heart failure|arrhythmia|ischemi|ischaemi|coronary', adjustment: 0.13 },
    { pattern: 'depress|anxiety|stress|substance use|addictive', adjustment: 0.2 },
    { pattern: 'headache|migraine', adjustment: 0.2 },
    { pattern: 'epilep|seizure', adjustment: 0.12 },
    { pattern: 'stroke|cerebrovascular', adjustment: 0.14 },
    { pattern: 'asthma|bronchitis|upper respiratory|rhinitis|sinusitis|influenza|pneumonia', adjustment: 0.19 },
    { pattern: 'obstructive pulmonary|copd', adjustment: 0.17 },
    { pattern: 'dementia|alzheimer', adjustment: 0.1 }
  ],
  rare_title_rules: [
    { pattern: 'neoplasm|malignant|carcinoma|sarcoma|lymphoma|leukaemia', adjustment: -0.16 },
    { pattern: 'metastasis|metastatic|in situ', adjustment: -0.1 },
    { pattern: 'congenital|hereditary|genetic|chromosomal', adjustment: -0.2 },
    { pattern: 'prion|catatonia|paraphilic|factitious', adjustment: -0.08 },
    { pattern: 'unknown behaviour|uncertain behaviour', adjustment: -0.12 }
  ],
  unspecified_adjustment: -0.04,
  ungrouped_categories_adjustment: -0.06,
  noise_amplitude: 0.12,
  min_score: 0.03,
  max_score: 0.97,
  condition_overrides_by_id: {}
};
