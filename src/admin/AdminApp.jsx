import { useEffect, useMemo, useState } from 'react';
import {
  deriveEvidenceGrade,
  estimatePeerReviewedStudyCount,
  estimateStudyCountFromSampleSize,
  isEvidenceWeakGrade,
  normalizeValidationType
} from '../utils/grading.js';

const CUSTOM_USE_CASE_VALUE = '__custom_use_case__';
const TABLES_ROOT = 'data/tables';
const MODEL_REGISTRY_PATH = `${TABLES_ROOT}/model-registry.json`;
const ATLAS_BASE_PATH = `${TABLES_ROOT}/atlas-base.json`;
const PREVALENCE_BY_CODE_PATH = `${TABLES_ROOT}/prevalence-by-code.json`;

function resolvePublicPath(path) {
  const rawPath = String(path || '').trim();
  if (!rawPath) {
    return rawPath;
  }
  if (/^(?:[a-z]+:)?\/\//i.test(rawPath) || rawPath.startsWith('data:') || rawPath.startsWith('blob:')) {
    return rawPath;
  }
  return rawPath.replace(/^\.?\//, '');
}

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 3) {
  return Number(value.toFixed(digits));
}

function safeNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function sanitizeFileStem(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function variantsForRegistryEntry(entry) {
  const explicit = Array.isArray(entry?.use_case_variants)
    ? entry.use_case_variants
        .map((variant) => ({
          use_case: String(variant?.use_case || '').trim(),
          metrics_file: String(variant?.metrics_file || '').trim()
        }))
        .filter((variant) => variant.use_case.length > 0 && variant.metrics_file.length > 0)
    : [];
  if (explicit.length > 0) {
    return explicit;
  }
  const legacyUseCase = String(entry?.use_case || '').trim();
  const legacyMetrics = String(entry?.metrics_file || '').trim();
  if (legacyUseCase && legacyMetrics) {
    return [{ use_case: legacyUseCase, metrics_file: legacyMetrics }];
  }
  return [];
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

function deriveValidationType({ inIntendedUse, taskMode, chapterNo, prevalence }) {
  const roll = Math.random();
  if (!inIntendedUse) {
    if (roll < 0.45) {
      return 'benchmark';
    }
    if (roll < 0.72) {
      return 'vignette_study';
    }
    return 'simulation_study';
  }

  if (taskMode === 'Clinician Facing CDSS') {
    if (chapterNo === '06' || prevalence < 0.15) {
      return roll < 0.45 ? 'clinical_study_single_site' : 'benchmark';
    }
    if (roll < 0.52) {
      return 'clinical_study_multisite';
    }
    if (roll < 0.75) {
      return 'clinical_study_single_site';
    }
    return 'benchmark';
  }

  if (roll < 0.3) {
    return 'benchmark';
  }
  if (roll < 0.64) {
    return 'vignette_study';
  }
  if (roll < 0.84) {
    return 'clinical_study_single_site';
  }
  return 'simulation_study';
}

function buildWarnings({ inIntendedUse, taskMode, chapterNo, prevalence, evidenceGrade, ciWidth, perf }) {
  const warnings = [];
  if (!inIntendedUse) {
    warnings.push('out_of_scope_group');
  }
  if (taskMode === 'Clinician Facing CDSS') {
    warnings.push('clinician_review_required');
  }
  if (chapterNo === '06' && taskMode === 'Clinician Facing CDSS') {
    warnings.push('mental_disorders_high_variance');
  }
  if (prevalence < 0.15) {
    warnings.push('rare_condition_low_support');
  }
  if (isEvidenceWeakGrade(evidenceGrade)) {
    warnings.push('limited_validation_depth');
  }
  if (ciWidth > 0.14) {
    warnings.push('wide_confidence_interval');
  }
  if (perf < 0.62) {
    warnings.push('performance_below_target');
  }
  return warnings;
}

function deriveChapterAdjustment(chapterNo) {
  if (chapterNo === '11') {
    return 0.06;
  }
  if (chapterNo === '12') {
    return 0.03;
  }
  if (chapterNo === '06') {
    return -0.035;
  }
  if (chapterNo === '08') {
    return 0.02;
  }
  return 0;
}

function buildComboDefinitionsForUseCase(atlasBase, useCase) {
  const axes = atlasBase?.metric_axes || {};
  const contexts = Array.isArray(axes.context) && axes.context.length > 0 ? axes.context : ['Clinical'];
  const ageLens = Array.isArray(axes.age_lens) && axes.age_lens.length > 0 ? axes.age_lens : ['All ages'];
  const sexLens = Array.isArray(axes.sex_lens) && axes.sex_lens.length > 0 ? axes.sex_lens : ['All sexes'];
  const ethnicityLens =
    Array.isArray(axes.ethnicity_lens) && axes.ethnicity_lens.length > 0 ? axes.ethnicity_lens : ['All ethnicities'];

  const combos = [];
  contexts.forEach((context) => {
    ageLens.forEach((age_lens) => {
      sexLens.forEach((sex_lens) => {
        ethnicityLens.forEach((ethnicity_lens) => {
          combos.push({
            task_mode: useCase,
            context,
            age_lens,
            sex_lens,
            ethnicity_lens
          });
        });
      });
    });
  });
  return combos;
}

function generateConditionTuple({ concept, combo, prevalence }) {
  const chapterNo = String(concept?.chapter_no || '');
  const chapterAdjustment = deriveChapterAdjustment(chapterNo);
  const useCasePenalty = combo.task_mode === 'Clinician Facing CDSS' ? -0.03 : 0.02;
  const agePenalty = combo.age_lens === 'Age 65+' ? -0.015 : 0;
  const lensNoise = randomBetween(-0.03, 0.03);

  let perf = round(clamp(0.45 + prevalence * 0.4 + chapterAdjustment + useCasePenalty + agePenalty + lensNoise, 0.2, 0.98));

  let intendedUseCoverage = clamp(0.2 + prevalence * 0.78 + randomBetween(-0.22, 0.18), 0, 1);
  if (combo.task_mode === 'Clinician Facing CDSS') {
    intendedUseCoverage = clamp(intendedUseCoverage - 0.03, 0, 1);
  }
  const inIntendedUse = intendedUseCoverage >= 0.32;
  intendedUseCoverage = inIntendedUse ? 1 : 0;

  const intendedUseLevel = intendedUseLevelFromCoverage(intendedUseCoverage);

  const hasPerformance = Math.random() >= (inIntendedUse ? 0.03 : 0.35);
  let n_samples = null;
  let n_sites = null;
  let n_studies = null;
  let peer_reviewed_studies = null;
  let evidenceGrade = null;
  let ci_low = null;
  let ci_high = null;
  let validationType = null;

  if (hasPerformance) {
    const nSamplesBase = 180 + 880 * Math.pow(prevalence, 1.2);
    n_samples = Math.max(24, Math.round(nSamplesBase * randomBetween(0.72, 1.38)));
    n_sites = Math.max(1, Math.round(1 + n_samples / 230 + randomBetween(0, 2.4)));
    validationType = normalizeValidationType(
      deriveValidationType({
        inIntendedUse,
        taskMode: combo.task_mode,
        chapterNo,
        prevalence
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
      (1 - prevalence) * 0.075 +
      (combo.task_mode === 'Clinician Facing CDSS' ? 0.012 : 0) +
      randomBetween(-0.008, 0.045);
    ciWidth = clamp(ciWidth, 0.015, 0.22);
    ci_low = round(clamp(perf - ciWidth / 2, 0, perf));
    ci_high = round(clamp(perf + ciWidth / 2, perf, 1));

    const hasValidation = Math.random() >= (inIntendedUse ? 0.08 : 0.22);
    if (hasValidation) {
      validationType = validationType || 'benchmark';
    } else {
      evidenceGrade = null;
      validationType = null;
      n_studies = null;
      peer_reviewed_studies = null;
    }
  } else {
    perf = null;
  }

  const warnings = buildWarnings({
    inIntendedUse,
    taskMode: combo.task_mode,
    chapterNo,
    prevalence,
    evidenceGrade: evidenceGrade || 'E',
    ciWidth: Number.isFinite(ci_low) && Number.isFinite(ci_high) ? ci_high - ci_low : 0,
    perf: Number.isFinite(perf) ? perf : 0
  });
  if (!hasPerformance) {
    warnings.push('no_performance_data');
  } else if (!validationType) {
    warnings.push('no_validation_data');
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
    round(intendedUseCoverage, 4),
    intendedUseLevel,
    warnings
  ];
}

function randomEffects() {
  return {
    perf: round(randomBetween(-0.08, 0.08), 4),
    evidence: round(randomBetween(0.8, 1.25), 4),
    ci: round(randomBetween(-0.02, 0.02), 4)
  };
}

function randomCapabilities() {
  return {
    reasoning: round(randomBetween(0.45, 0.95), 3),
    robustness: round(randomBetween(0.45, 0.95), 3),
    calibration: round(randomBetween(0.45, 0.95), 3),
    fairness: round(randomBetween(0.45, 0.95), 3)
  };
}

async function fetchJson(path) {
  const resolvedPath = resolvePublicPath(path);
  const response = await fetch(resolvedPath, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Failed to load ${resolvedPath} (${response.status})`);
  }
  return response.json();
}

function downloadJson(payload, filename) {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([`${json}\n`], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

export default function AdminApp() {
  const [registry, setRegistry] = useState(null);
  const [atlasBase, setAtlasBase] = useState(null);
  const [prevalenceTable, setPrevalenceTable] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const [modelName, setModelName] = useState('');
  const [modelRelease, setModelRelease] = useState('');
  const [useCaseSelection, setUseCaseSelection] = useState('');
  const [customUseCase, setCustomUseCase] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generated, setGenerated] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    Promise.all([
      fetchJson(MODEL_REGISTRY_PATH),
      fetchJson(ATLAS_BASE_PATH),
      fetchJson(PREVALENCE_BY_CODE_PATH)
    ])
      .then(([registryPayload, atlasPayload, prevalencePayload]) => {
        if (cancelled) {
          return;
        }
        setRegistry(registryPayload);
        setAtlasBase(atlasPayload);
        setPrevalenceTable(prevalencePayload);
      })
      .catch((loadError) => {
        if (cancelled) {
          return;
        }
        setError(loadError);
      })
      .finally(() => {
        if (cancelled) {
          return;
        }
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const modelOptions = useMemo(() => registry?.models || [], [registry]);
  const knownUseCases = useMemo(() => {
    const fromAtlas = (atlasBase?.metric_axes?.task_mode || [])
      .map((value) => String(value || '').trim())
      .filter((value) => value.length > 0);
    const fromRegistry = modelOptions
      .flatMap((entry) => variantsForRegistryEntry(entry).map((variant) => variant.use_case))
      .map((value) => String(value || '').trim())
      .filter((value) => value.length > 0);
    return Array.from(new Set([...fromAtlas, ...fromRegistry]));
  }, [atlasBase, modelOptions]);

  useEffect(() => {
    if (!knownUseCases.length) {
      if (!useCaseSelection) {
        setUseCaseSelection(CUSTOM_USE_CASE_VALUE);
      }
      return;
    }

    if (
      !useCaseSelection ||
      (useCaseSelection !== CUSTOM_USE_CASE_VALUE && !knownUseCases.includes(useCaseSelection))
    ) {
      setUseCaseSelection(knownUseCases[0]);
    }
  }, [knownUseCases, useCaseSelection]);

  const selectedUseCase = useMemo(() => {
    if (useCaseSelection === CUSTOM_USE_CASE_VALUE) {
      return String(customUseCase).trim();
    }
    return String(useCaseSelection).trim();
  }, [useCaseSelection, customUseCase]);

  const generatedFiles = useMemo(() => {
    if (!generated) {
      return [];
    }
    return [
      {
        label: 'Download model-registry.json',
        filename: 'model-registry.json',
        payload: generated.registry
      },
      {
        label: `Download ${generated.metricsFilename}`,
        filename: generated.metricsFilename,
        payload: generated.metrics
      }
    ];
  }, [generated]);

  const canGenerate =
    !isLoading &&
    !isGenerating &&
    !!registry &&
    !!atlasBase &&
    !!prevalenceTable &&
    String(modelName).trim().length > 0 &&
    String(modelRelease).trim().length > 0 &&
    selectedUseCase.length > 0;

  const handleGenerate = async () => {
    if (!canGenerate || !registry || !atlasBase || !prevalenceTable) {
      return;
    }

    const normalizedName = String(modelName).trim();
    const normalizedRelease = String(modelRelease).trim();
    const normalizedUseCase = selectedUseCase;
    const modelVersion = `${normalizedName}-${normalizedRelease}`;

    if (!/^[A-Za-z0-9 ._-]+$/.test(normalizedName) || !/^[A-Za-z0-9._-]+$/.test(normalizedRelease)) {
      setError(new Error('Use only letters, numbers, spaces, ".", "_" and "-" for name/release.'));
      return;
    }

    const existingModel = modelOptions.find((entry) => entry.model_version === modelVersion) || null;
    const existingVariants = existingModel ? variantsForRegistryEntry(existingModel) : [];
    if (existingVariants.some((variant) => variant.use_case === normalizedUseCase)) {
      setError(new Error(`Model "${modelVersion}" already has a dataset for use case "${normalizedUseCase}".`));
      return;
    }

    setIsGenerating(true);
    setError(null);
    setGenerated(null);

    try {
      const combos = buildComboDefinitionsForUseCase(atlasBase, normalizedUseCase);
      if (!combos.length) {
        throw new Error(`No metric combinations could be generated for use case "${normalizedUseCase}".`);
      }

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

      const prevalenceByCode = prevalenceTable?.scores_by_code || {};
      const conceptById = Object.fromEntries((atlasBase.concepts || []).map((concept) => [concept.concept_id, concept]));
      const topLevelConditionIds = Array.isArray(atlasBase.top_level_condition_ids)
        ? atlasBase.top_level_condition_ids
        : (atlasBase.concepts || [])
            .filter((concept) => concept.level === 2 && Number(concept.depth_in_kind || 1) === 1)
            .map((concept) => concept.concept_id);

      const rowsByConditionId = {};
      topLevelConditionIds.forEach((conditionId) => {
        const concept = conceptById[conditionId];
        if (!concept) {
          return;
        }
        const prevalence = clamp(safeNumber(prevalenceByCode[conditionId], safeNumber(concept.prevalence_score, 0.35)), 0.01, 0.99);
        rowsByConditionId[conditionId] = combos.map((combo) =>
          generateConditionTuple({
            concept,
            combo,
            prevalence
          })
        );
      });

      const now = new Date().toISOString();
      const effects = randomEffects();
      const capabilities = randomCapabilities();
      const modelFileStem = `${sanitizeFileStem(modelVersion)}.${sanitizeFileStem(normalizedUseCase)}`;
      const metricsFile = `data/tables/models/${modelFileStem}.metrics.json`;

      const metricsPayload = {
        schema_version: 1,
        generated_at: now,
        model_version: modelVersion,
        model_name: normalizedName,
        model_release: normalizedRelease,
        display_name: modelVersion,
        use_case: normalizedUseCase,
        metric_axes: {
          task_mode: [normalizedUseCase],
          context: atlasBase.metric_axes?.context || [],
          age_lens: atlasBase.metric_axes?.age_lens || [],
          sex_lens: atlasBase.metric_axes?.sex_lens || [],
          ethnicity_lens: atlasBase.metric_axes?.ethnicity_lens || []
        },
        combo_count: combos.length,
        combo_definitions: combos,
        row_format: rowFormat,
        rows_by_condition_id: rowsByConditionId
      };

      const registryPayload = {
        ...registry,
        generated_at: now,
        models: existingModel
          ? modelOptions.map((entry) => {
              if (entry.model_version !== modelVersion) {
                return entry;
              }
              return {
                ...entry,
                model_name: entry.model_name || normalizedName,
                model_release: entry.model_release || normalizedRelease,
                display_name: entry.display_name || modelVersion,
                default_use_case: entry.default_use_case || normalizedUseCase,
                status: entry.status || String(status).trim() || 'ACTIVE',
                effects: entry.effects || effects,
                capabilities: entry.capabilities || capabilities,
                use_case_variants: [...existingVariants, { use_case: normalizedUseCase, metrics_file: metricsFile }]
              };
            })
          : [
              ...modelOptions,
              {
                model_version: modelVersion,
                model_name: normalizedName,
                model_release: normalizedRelease,
                display_name: modelVersion,
                default_use_case: normalizedUseCase,
                status: String(status).trim() || 'ACTIVE',
                effects,
                capabilities,
                use_case_variants: [{ use_case: normalizedUseCase, metrics_file: metricsFile }]
              }
            ]
      };

      setGenerated({
        registry: registryPayload,
        metrics: metricsPayload,
        metricsFilename: `${modelFileStem}.metrics.json`,
        summary: {
          modelVersion,
          useCase: normalizedUseCase,
          mode: existingModel ? 'add-use-case' : 'new-model',
          conditionCount: Object.keys(rowsByConditionId).length,
          comboCount: combos.length,
          capabilities
        }
      });
    } catch (buildError) {
      setError(buildError);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <main className="admin-shell">
      <header className="admin-header">
        <h1>Spatial Modelcard Admin</h1>
        <p>Create a full model dataset from scratch for one intended use case.</p>
      </header>

      {error ? <div className="admin-alert admin-alert-error">{error.message}</div> : null}
      {isLoading ? <div className="admin-alert">Loading model tables...</div> : null}

      <section className="admin-grid">
        <article className="admin-panel">
          <h2>Create Model</h2>

          <label>
            Model name
            <input value={modelName} onChange={(event) => setModelName(event.target.value)} placeholder="MediCore" />
          </label>

          <label>
            Model version
            <input value={modelRelease} onChange={(event) => setModelRelease(event.target.value)} placeholder="1.0" />
          </label>

          <label>
            Intended purpose (use case)
            <select value={useCaseSelection} onChange={(event) => setUseCaseSelection(event.target.value)}>
              {knownUseCases.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
              <option value={CUSTOM_USE_CASE_VALUE}>Custom use case...</option>
            </select>
          </label>
          {useCaseSelection === CUSTOM_USE_CASE_VALUE ? (
            <label>
              Custom use case name
              <input
                value={customUseCase}
                onChange={(event) => setCustomUseCase(event.target.value)}
                placeholder="e.g. Clinical triage copilot"
              />
            </label>
          ) : null}

          <label>
            Status
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="ACTIVE">ACTIVE</option>
              <option value="EXPERIMENTAL">EXPERIMENTAL</option>
              <option value="DRAFT">DRAFT</option>
            </select>
          </label>

          <button type="button" disabled={!canGenerate} onClick={handleGenerate}>
            {isGenerating ? 'Generating...' : 'Generate Model Files'}
          </button>
        </article>

        <article className="admin-panel">
          <h2>Export & Apply</h2>
          {generated ? (
            <>
              <p>
                Generated <strong>{generated.summary.modelVersion}</strong> for use case{' '}
                <strong>{generated.summary.useCase}</strong>.
              </p>
              <p>
                Mode:{' '}
                <strong>{generated.summary.mode === 'add-use-case' ? 'Added use case to existing model' : 'Created new model'}</strong>
              </p>
              <p>
                Condition rows: <strong>{generated.summary.conditionCount}</strong> | combos per condition:{' '}
                <strong>{generated.summary.comboCount}</strong>
              </p>
              <p>
                Random capabilities: reasoning <strong>{generated.summary.capabilities.reasoning}</strong>, robustness{' '}
                <strong>{generated.summary.capabilities.robustness}</strong>, calibration{' '}
                <strong>{generated.summary.capabilities.calibration}</strong>, fairness{' '}
                <strong>{generated.summary.capabilities.fairness}</strong>.
              </p>
              <div className="admin-actions">
                {generatedFiles.map((file) => (
                  <button key={file.filename} type="button" onClick={() => downloadJson(file.payload, file.filename)}>
                    {file.label}
                  </button>
                ))}
              </div>
              <ol>
                <li>Copy the downloaded metrics file to <code>public/data/tables/models/</code>.</li>
                <li>Replace <code>public/data/tables/model-registry.json</code> with the downloaded file.</li>
                <li>Restart <code>npm run dev</code> if the app is running.</li>
              </ol>
            </>
          ) : (
            <p>Generate model files to download and add to the app directory.</p>
          )}

          <h3>Direct manual edit</h3>
          <p>
            To switch defaults manually, edit <code>public/data/tables/model-registry.json</code> and change{' '}
            <code>models[].default_use_case</code>. To change available use cases, edit{' '}
            <code>models[].use_case_variants</code>.
          </p>
        </article>
      </section>
    </main>
  );
}
