import { memo, useCallback, useEffect, useState } from 'react';
import { getOverallTier } from '../utils/overallTier.js';
import {
  GRADE_COLORS,
  VALIDATION_TYPE_LABELS,
  isEvidenceWeakGrade,
  normalizeValidationType,
  performanceGradeFromPerf
} from '../utils/grading.js';

const AUDIENCE_PATIENT = 'patient';
const AUDIENCE_EXPERT = 'expert';

const WARNING_RELEVANCE_ORDER = {
  High: 0,
  Medium: 1,
  Low: 2
};

const WARNING_CATALOG = {
  out_of_scope_group: {
    title: 'Outside intended use',
    relevance: 'High',
    patientSummary: 'This model is being used in a setting it was not designed for.',
    expertSummary: 'Intended-use coverage indicates the selected cohort is partially or fully out of scope.',
    detail:
      'Limit use to approved indications and run a dedicated local validation before applying outputs to care decisions.'
  },
  clinician_review_required: {
    title: 'Clinician review required',
    relevance: 'High',
    patientSummary: 'A clinician must confirm results before any action is taken.',
    expertSummary: 'Workflow policy requires physician sign-off for this use case.',
    detail:
      'Ensure results are advisory-only in the interface and require documented clinician acknowledgement before downstream action.'
  },
  performance_below_target: {
    title: 'Performance below target',
    relevance: 'High',
    patientSummary: 'The model accuracy is below the preferred threshold.',
    expertSummary: 'Observed performance is below the deployment threshold for this context.',
    detail:
      'Use conservative thresholds, enforce human review, and monitor false negatives/positives until performance improves.'
  },
  no_performance_data: {
    title: 'Performance data unavailable',
    relevance: 'High',
    patientSummary: 'There is no measured performance data for this setting.',
    expertSummary: 'No validated performance estimate is available for this configuration.',
    detail:
      'Do not treat outputs as decision support until a representative performance evaluation has been completed.'
  },
  no_validation_data: {
    title: 'Validation evidence unavailable',
    relevance: 'High',
    patientSummary: 'No validation evidence is available for this model setup.',
    expertSummary: 'Validation metadata is missing for this model-context combination.',
    detail:
      'Collect validation documentation (study design, sample size, sites) before allowing production deployment.'
  },
  wide_confidence_interval: {
    title: 'High uncertainty',
    relevance: 'Medium',
    patientSummary: 'The result range is wide, so certainty is lower than desired.',
    expertSummary: 'Confidence interval width indicates unstable performance estimates.',
    detail:
      'Increase evaluation sample size and monitor drift by subgroup to reduce uncertainty before broad rollout.'
  },
  limited_validation_depth: {
    title: 'Limited validation depth',
    relevance: 'Medium',
    patientSummary: 'The supporting evidence is still limited.',
    expertSummary: 'Evidence grade is weak, indicating limited breadth/quality of validation studies.',
    detail:
      'Prioritize prospective or multisite validation and document limitations prominently in the clinical workflow.'
  },
  rare_condition_low_support: {
    title: 'Limited support for rare conditions',
    relevance: 'Medium',
    patientSummary: 'There is limited data for rare conditions in this area.',
    expertSummary: 'Low prevalence context reduces statistical support for stable estimates.',
    detail:
      'Use as a triage aid only, add secondary checks, and track outcomes for rare-condition cohorts separately.'
  },
  mental_disorders_high_variance: {
    title: 'Higher variance in this chapter',
    relevance: 'Medium',
    patientSummary: 'Results vary more in this chapter than average.',
    expertSummary: 'Chapter-specific variance suggests less stable behavior across subgroups.',
    detail:
      'Apply stricter review thresholds, add subgroup QA checks, and reassess calibration regularly for this chapter.'
  },
  conservative_rollup_p20: {
    title: 'Conservative aggregate estimate',
    relevance: 'Low',
    patientSummary: 'The shown summary is intentionally conservative for safety.',
    expertSummary: 'Rollup uses conservative aggregation to avoid overstating performance.',
    detail:
      'Interpret this as a lower-bound summary; inspect condition-level cards when planning deployment decisions.'
  },
  multimorbidity_synthetic_demo: {
    title: 'Synthetic multimorbidity data',
    relevance: 'Medium',
    patientSummary: 'This combination is backed by synthetic prototype data.',
    expertSummary: 'The multimorbidity row is synthetic demonstration data, not clinical validation evidence.',
    detail:
      'Use this only to evaluate the prototype workflow and data contract; replace with real cohort evidence before clinical use.'
  },
  limited_multimorbidity_evidence: {
    title: 'Limited multimorbidity evidence',
    relevance: 'Medium',
    patientSummary: 'Evidence for this combination is limited.',
    expertSummary: 'Validation depth for this multimorbidity cohort is below the preferred level.',
    detail:
      'Prioritize representative multimorbid validation cohorts before relying on model behavior for this combination.'
  },
  multimorbidity_validation_gap: {
    title: 'Higher-order combination gap',
    relevance: 'Medium',
    patientSummary: 'This larger disease combination needs extra validation.',
    expertSummary: 'Higher-order multimorbidity combinations require dedicated evidence beyond pair-level validation.',
    detail:
      'Track performance separately by combination depth and require clinician review for higher-order multimorbidity use.'
  }
};

function conceptLevelLabel(level) {
  if (level === 0) {
    return 'chapter';
  }
  if (level === 1) {
    return 'block';
  }
  if (level === 2) {
    return 'category';
  }
  return `level ${level}`;
}

function intendedUseLevelLabel(level) {
  if (level === 'in_scope') {
    return 'In scope';
  }
  if (level === 'partially_in_scope') {
    return 'Partially in scope';
  }
  return 'Out of scope';
}

function intendedUseColor(level) {
  if (level === 'in_scope') {
    return '#1f7a4b';
  }
  if (level === 'partially_in_scope') {
    return '#c8a238';
  }
  return '#b55454';
}

function formatMaybeNumber(value, digits = 3) {
  if (!Number.isFinite(value)) {
    return 'Not available';
  }
  return Number(value).toFixed(digits);
}

function formatMaybeInt(value) {
  if (!Number.isFinite(value)) {
    return 'Not available';
  }
  return String(Math.round(value));
}

function formatMaybePercent(value, digits = 1) {
  if (!Number.isFinite(value)) {
    return 'Not available';
  }
  return `${(value * 100).toFixed(digits)}%`;
}

function toGradeLetter(value) {
  if (typeof value !== 'string') {
    return 'N';
  }
  const normalized = value.trim().toUpperCase();
  if (/^[A-F]$/.test(normalized)) {
    return normalized;
  }
  return 'N';
}

function gradeColor(grade) {
  return GRADE_COLORS[grade] || '#8c9cab';
}

function warningMeta(code) {
  const catalog = WARNING_CATALOG[code];
  if (catalog) {
    return {
      code,
      ...catalog
    };
  }

  const friendlyTitle = String(code || 'Warning')
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());

  return {
    code,
    title: friendlyTitle || 'Warning',
    relevance: 'Medium',
    patientSummary: 'Additional caution is advised for this condition.',
    expertSummary: 'Additional review is recommended for this warning condition.',
    detail: 'Inspect configuration and subgroup behavior before broad deployment.'
  };
}

function rankWarnings(warnings) {
  return (warnings || [])
    .map((warning) => warningMeta(warning))
    .sort((a, b) => {
      const relevanceRankA = WARNING_RELEVANCE_ORDER[a.relevance] ?? 99;
      const relevanceRankB = WARNING_RELEVANCE_ORDER[b.relevance] ?? 99;
      if (relevanceRankA !== relevanceRankB) {
        return relevanceRankA - relevanceRankB;
      }
      return a.title.localeCompare(b.title);
    });
}

function buildSafeguards(metricRow, currentFilters) {
  const safeguards = [];
  const ciWidth =
    Number.isFinite(metricRow.ci_low) && Number.isFinite(metricRow.ci_high)
      ? Math.max(0, metricRow.ci_high - metricRow.ci_low)
      : null;
  const isCdssMode =
    currentFilters.task_mode === 'Clinician Facing CDSS' || currentFilters.task_mode === 'CDSS';

  if (metricRow.intended_use_level === 'out_of_scope') {
    safeguards.push({
      id: 'scope-stop',
      priority: 'Critical',
      title: 'Block unsupported use',
      patientSummary: 'Do not use this model for this scenario.',
      expertSummary:
        'Disable inference in this cohort and require formal approval before any exception pathway.',
      actions: [
        'Add hard eligibility checks in UI and API.',
        'Route out-of-scope requests to manual clinical review.',
        'Document exceptions in governance logs.'
      ]
    });
  } else if (metricRow.intended_use_level === 'partially_in_scope') {
    safeguards.push({
      id: 'scope-partial',
      priority: 'Important',
      title: 'Use with eligibility checks',
      patientSummary: "Only some patients match the model's intended use.",
      expertSummary:
        'Enforce inclusion criteria before displaying output and flag partial-fit patients for additional review.',
      actions: [
        'Apply rule-based checks before output display.',
        'Require clinician attestation for borderline cases.',
        'Track partial-fit usage monthly.'
      ]
    });
  }

  if (!Number.isFinite(metricRow.perf)) {
    safeguards.push({
      id: 'perf-missing',
      priority: 'Critical',
      title: 'Collect local performance evidence',
      patientSummary: 'Performance has not been measured in this setting yet.',
      expertSummary:
        'Treat outputs as experimental until representative local performance and uncertainty are established.',
      actions: [
        'Run a shadow-mode validation cohort.',
        'Compute sensitivity/specificity and confidence intervals.',
        'Approve deployment only after target thresholds are met.'
      ]
    });
  } else if (metricRow.perf < 0.7) {
    safeguards.push({
      id: 'perf-low',
      priority: 'Important',
      title: 'Require human confirmation before action',
      patientSummary: 'A clinician should double-check this output every time.',
      expertSummary:
        'Set workflow to advisory-only and require explicit human confirmation before downstream actions.',
      actions: [
        'Use conservative alert thresholds.',
        'Require structured clinician sign-off.',
        'Audit disagreement cases weekly.'
      ]
    });
  }

  if (ciWidth != null && ciWidth > 0.14) {
    safeguards.push({
      id: 'ci-wide',
      priority: 'Important',
      title: 'Tighten uncertainty monitoring',
      patientSummary: 'Result certainty is broad, so extra checks are needed.',
      expertSummary:
        'Wide confidence intervals indicate instability; increase sample coverage before scaling use.',
      actions: [
        'Expand evaluation sample size.',
        'Monitor per-subgroup calibration drift.',
        'Escalate outlier cases to specialist review.'
      ]
    });
  }

  if (isEvidenceWeakGrade(metricRow.evidence_grade)) {
    safeguards.push({
      id: 'evidence-weak',
      priority: 'Important',
      title: 'Strengthen validation depth',
      patientSummary: 'Evidence is limited and should be improved.',
      expertSummary:
        'Prioritize external or prospective validation before broadening clinical reliance on this model.',
      actions: [
        'Plan multisite or prospective validation.',
        'Publish validation protocol and endpoints.',
        'Update risk controls after each evidence milestone.'
      ]
    });
  }

  if (isCdssMode) {
    safeguards.push({
      id: 'cdss-governance',
      priority: 'Important',
      title: 'Maintain clinician-in-the-loop governance',
      patientSummary: 'Decisions should always be made by clinicians, not the model alone.',
      expertSummary:
        'Keep all outputs as decision support and enforce clinician accountability with clear override logging.',
      actions: [
        'Show model output as recommendation only.',
        'Capture reasons for acceptance/rejection.',
        'Review governance logs in safety meetings.'
      ]
    });
  }

  if (safeguards.length === 0) {
    safeguards.push({
      id: 'standard-monitoring',
      priority: 'Routine',
      title: 'Continue standard monitoring',
      patientSummary: 'Current profile is stable; continue routine quality checks.',
      expertSummary: 'Maintain drift, performance, and safety surveillance on the standard review cadence.',
      actions: [
        'Track monthly performance trends.',
        'Monitor subgroup disparities.',
        'Revalidate after major model or workflow changes.'
      ]
    });
  }

  return safeguards;
}

function slugify(value) {
  const slug = String(value || 'model-card')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'model-card';
}

function triggerDownload(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function SearchResults({ searchQuery, searchMatches, onSearchSelect }) {
  if (searchMatches.length <= 1) {
    return null;
  }

  return (
    <div className="panel-section">
      <h3>Search Matches</h3>
      <p className="text-note">
        {searchMatches.length} matches for "{searchQuery}". Select one to navigate.
      </p>
      <div className="search-results-list">
        {searchMatches.map((match) => (
          <button
            key={match.concept_id}
            type="button"
            className="search-result-item"
            onClick={() => onSearchSelect(match.concept_id)}
          >
            <span className="search-result-title">{match.pt}</span>
            <span className="search-result-meta">
              {match.concept_id} | {conceptLevelLabel(match.level)}
            </span>
            <span className="search-result-path">{match.pathLabel}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function MultimorbidityDetailsPanel({
  currentFilters,
  viewMode,
  searchQuery,
  searchMatches,
  onSearchSelect,
  multimorbiditySelection,
  multimorbidityMetricRow,
  multimorbidityCandidateCount,
  hasMultimorbidityData,
  onMultimorbidityRemove
}) {
  const selectedConcepts = Array.isArray(multimorbiditySelection) ? multimorbiditySelection : [];
  const selectedLabels = selectedConcepts.map((concept) => concept.pt);
  const combinationLabel = selectedLabels.length ? selectedLabels.join(' + ') : 'No diseases selected';
  const rankedWarnings = rankWarnings(multimorbidityMetricRow?.warnings || []);
  const safeguards = multimorbidityMetricRow ? buildSafeguards(multimorbidityMetricRow, currentFilters) : [];
  const modelLabel = currentFilters.model_version || 'Not available';
  const useCaseLabel = currentFilters.task_mode || 'Not available';
  const populationLabel = [
    currentFilters.age_lens,
    currentFilters.sex_lens,
    currentFilters.ethnicity_lens
  ].filter(Boolean).join(' | ') || 'Not available';

  const overallTier = getOverallTier(multimorbidityMetricRow);
  const overallGrade = toGradeLetter(overallTier.grade);
  const performanceGrade = toGradeLetter(performanceGradeFromPerf(multimorbidityMetricRow?.perf));
  const evidenceGrade = toGradeLetter(multimorbidityMetricRow?.evidence_grade);
  const intendedUseLabel = intendedUseLevelLabel(multimorbidityMetricRow?.intended_use_level);
  const validationType = normalizeValidationType(multimorbidityMetricRow?.validation_type);
  const evidenceTypeLabel = validationType ? VALIDATION_TYPE_LABELS[validationType] || validationType : 'Not available';
  const perfNumericLabel = formatMaybeNumber(multimorbidityMetricRow?.perf);
  const ciRangeLabel =
    Number.isFinite(multimorbidityMetricRow?.ci_low) && Number.isFinite(multimorbidityMetricRow?.ci_high)
      ? `${formatMaybeNumber(multimorbidityMetricRow.ci_low)} to ${formatMaybeNumber(multimorbidityMetricRow.ci_high)}`
      : 'Not available';

  const modelCardItems = multimorbidityMetricRow
    ? [
        {
          id: 'overall',
          label: 'Overall',
          value: overallGrade,
          color: overallTier.color || gradeColor(overallGrade),
          plain: `Combined readiness is ${overallGrade === 'N' ? 'not available yet' : overallGrade}.`,
          expert: `Composite score: ${formatMaybeNumber(overallTier.score)} for the selected disease set.`
        },
        {
          id: 'performance',
          label: 'Performance',
          value: performanceGrade,
          color: gradeColor(performanceGrade),
          plain: `Estimated performance is ${formatMaybePercent(multimorbidityMetricRow.perf)}.`,
          expert: `Performance value: ${perfNumericLabel}; confidence interval: ${ciRangeLabel}.`
        },
        {
          id: 'evidence',
          label: 'Evidence',
          value: evidenceGrade,
          color: gradeColor(evidenceGrade),
          plain: `Evidence grade is ${evidenceGrade}.`,
          expert: `Validation type: ${evidenceTypeLabel}; studies: ${formatMaybeInt(multimorbidityMetricRow.n_studies)}; samples/sites: ${formatMaybeInt(multimorbidityMetricRow.n_samples)} / ${formatMaybeInt(multimorbidityMetricRow.n_sites)}.`
        },
        {
          id: 'intended-use',
          label: 'Intended use',
          value: intendedUseLabel,
          color: intendedUseColor(multimorbidityMetricRow.intended_use_level),
          plain: `${intendedUseLabel} for the selected disease combination.`,
          expert: `Coverage estimate: ${formatMaybePercent(multimorbidityMetricRow.intended_use_coverage)}.`
        }
      ]
    : [];

  let emptyMessage = 'Select a disease to begin building a multimorbidity combination.';
  if (!hasMultimorbidityData) {
    emptyMessage = 'No multimorbidity data is available for this model and use case.';
  } else if (selectedConcepts.length === 1) {
    emptyMessage = 'Select a second colored disease to inspect pair-level multimorbidity performance.';
  } else if (selectedConcepts.length >= 2 && !multimorbidityMetricRow) {
    emptyMessage = 'No stored multimorbidity metric row is available for this exact disease set.';
  }

  return (
    <div className="details-panel details-multimorbidity-panel" data-ui-mode="multimorbidity">
      <div className="details-heading-row">
        <h2>Multimorbidity</h2>
      </div>

      <SearchResults searchQuery={searchQuery} searchMatches={searchMatches} onSearchSelect={onSearchSelect} />

      <div className="panel-section panel-card details-intro-card">
        <div className="identity-item full-width">
          <span className="identity-label">Selected combination</span>
          <span className="concept-name">{combinationLabel}</span>
        </div>
        {selectedConcepts.length ? (
          <div className="multimorbidity-chip-list" aria-label="Selected diseases">
            {selectedConcepts.map((concept) => (
              <button
                key={concept.concept_id}
                type="button"
                className="multimorbidity-chip"
                onClick={() => onMultimorbidityRemove?.(concept.concept_id)}
                title={`Remove ${concept.pt}`}
              >
                {concept.pt}
              </button>
            ))}
          </div>
        ) : null}
        <p className="text-note">
          {hasMultimorbidityData
            ? `${multimorbidityCandidateCount} available next disease${multimorbidityCandidateCount === 1 ? '' : 's'} for the current selection.`
            : 'Switch to a supported general-purpose model/use case to inspect seeded multimorbidity combinations.'}
        </p>
      </div>

      <div className="panel-section panel-card details-context-card">
        <div className="details-context-stack">
          <div className="details-context-row">
            <span className="identity-label">Model</span>
            <span className="identity-value">{modelLabel}</span>
          </div>
          <div className="details-context-row">
            <span className="identity-label">Use case</span>
            <span className="identity-value">{useCaseLabel}</span>
          </div>
          <div className="details-context-row">
            <span className="identity-label">Population</span>
            <span className="identity-value">{populationLabel}</span>
          </div>
          <div className="details-context-row">
            <span className="identity-label">Metric map</span>
            <span className="identity-value">{viewMode}</span>
          </div>
        </div>
      </div>

      {!multimorbidityMetricRow ? (
        <div className="panel-section">
          <h3>Combination Metrics</h3>
          <p className="empty-state">{emptyMessage}</p>
        </div>
      ) : (
        <>
          <div className="panel-section">
            <h3>Combination Metrics</h3>
            <p className="text-note">Values use stored multimorbidity rows for this disease set.</p>
            <div className="model-card-grid">
              {modelCardItems.map((item) => (
                <article key={item.id} className="model-metric-card" style={{ '--metric-color': item.color }}>
                  <div className="model-metric-trigger static">
                    <span className="model-metric-label">{item.label}</span>
                    <span className="model-metric-value-wrap">
                      <span className="metric-color-dot" aria-hidden="true" />
                      <span className="model-metric-value">{item.value}</span>
                    </span>
                  </div>
                  <div className="model-metric-details">
                    <ul>
                      <li>{item.plain}</li>
                      <li>{item.expert}</li>
                    </ul>
                  </div>
                </article>
              ))}
            </div>
          </div>

          <div className="panel-section">
            <h3>Warnings</h3>
            {rankedWarnings.length ? (
              <ul className="warning-list">
                {rankedWarnings.map((warning) => (
                  <li key={warning.code} className="warning-card" data-relevance={warning.relevance}>
                    <div className="warning-trigger static">
                      <span className="warning-topline">
                        <span className="warning-title">{warning.title}</span>
                        <span className="warning-relevance">{warning.relevance}</span>
                      </span>
                      <span className="warning-summary">{warning.patientSummary}</span>
                      <span className="warning-summary">{warning.expertSummary}</span>
                    </div>
                    <p className="warning-detail">{warning.detail}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-note">No active warnings.</p>
            )}
          </div>

          <div className="panel-section">
            <h3>Recommended Safeguards</h3>
            <ul className="safeguard-list">
              {safeguards.map((safeguard) => (
                <li key={safeguard.id} className="safeguard-card">
                  <div className="safeguard-head">
                    <span className="safeguard-title">{safeguard.title}</span>
                    <span className="safeguard-priority">{safeguard.priority}</span>
                  </div>
                  <p className="safeguard-summary">{safeguard.patientSummary}</p>
                  <p className="safeguard-summary">{safeguard.expertSummary}</p>
                  <ul>
                    {safeguard.actions.map((action) => (
                      <li key={action}>{action}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

function DetailsPanel({
  isExpertMode = false,
  isMultimorbidityMode = false,
  concept,
  conceptPath,
  metricRow,
  currentFilters,
  viewMode,
  multimorbiditySelection = [],
  multimorbidityMetricRow = null,
  multimorbidityCandidateCount = 0,
  hasMultimorbidityData = false,
  onMultimorbidityRemove,
  searchQuery,
  searchMatches,
  onSearchSelect
}) {
  const audienceMode = isExpertMode ? AUDIENCE_EXPERT : AUDIENCE_PATIENT;
  const [expandedMetricId, setExpandedMetricId] = useState(null);
  const [expandedWarningMap, setExpandedWarningMap] = useState({});
  const showSearchMatches = isExpertMode && searchMatches.length > 1;

  useEffect(() => {
    setExpandedMetricId(null);
    setExpandedWarningMap({});
  }, [concept?.concept_id]);

  const handleMetricToggle = useCallback((metricId) => {
    setExpandedMetricId((current) => (current === metricId ? null : metricId));
  }, []);

  const handleWarningToggle = useCallback((warningCode) => {
    setExpandedWarningMap((current) => ({
      ...current,
      [warningCode]: !current[warningCode]
    }));
  }, []);

  if (isMultimorbidityMode) {
    return (
      <MultimorbidityDetailsPanel
        currentFilters={currentFilters}
        viewMode={viewMode}
        searchQuery={searchQuery}
        searchMatches={searchMatches}
        onSearchSelect={onSearchSelect}
        multimorbiditySelection={multimorbiditySelection}
        multimorbidityMetricRow={multimorbidityMetricRow}
        multimorbidityCandidateCount={multimorbidityCandidateCount}
        hasMultimorbidityData={hasMultimorbidityData}
        onMultimorbidityRemove={onMultimorbidityRemove}
      />
    );
  }

  if (!concept || !metricRow) {
    return (
      <div className="details-panel details-empty-panel">
        <h2>Select a condition</h2>
        {isExpertMode ? (
          <SearchResults searchQuery={searchQuery} searchMatches={searchMatches} onSearchSelect={onSearchSelect} />
        ) : null}
        {!showSearchMatches ? (
          <p className="empty-state">Model quality, evidence, intended-use fit, and safeguards appear here.</p>
        ) : null}
      </div>
    );
  }

  const codeLabel = concept.icd11_code || concept.concept_id || 'Not available';
  const blockLabel = concept.block_id || (concept.level === 1 ? concept.concept_id : 'Not assigned');
  const chapterHierarchy = Array.isArray(conceptPath) && conceptPath.length ? conceptPath : [concept.pt];
  const modelLabel = currentFilters.model_version || 'Not available';
  const useCaseLabel = currentFilters.task_mode || 'Not available';
  const populationLabel = [
    currentFilters.age_lens,
    currentFilters.sex_lens,
    currentFilters.ethnicity_lens
  ]
    .filter(Boolean)
    .join(' | ') || 'Not available';

  const overallTier = getOverallTier(metricRow);
  const overallGrade = toGradeLetter(overallTier.grade);
  const performanceGrade = toGradeLetter(performanceGradeFromPerf(metricRow.perf));
  const evidenceGrade = toGradeLetter(metricRow.evidence_grade);
  const intendedUseLabel = intendedUseLevelLabel(metricRow.intended_use_level);

  const validationType = normalizeValidationType(metricRow.validation_type);
  const evidenceTypeLabel = validationType ? VALIDATION_TYPE_LABELS[validationType] || validationType : 'Not available';
  const studiesLabel = formatMaybeInt(metricRow.n_studies);
  const peerReviewedLabel = formatMaybeInt(metricRow.peer_reviewed_studies);
  const samplesLabel = formatMaybeInt(metricRow.n_samples);
  const sitesLabel = formatMaybeInt(metricRow.n_sites);
  const perfNumericLabel = formatMaybeNumber(metricRow.perf);
  const ciRangeLabel =
    Number.isFinite(metricRow.ci_low) && Number.isFinite(metricRow.ci_high)
      ? `${formatMaybeNumber(metricRow.ci_low)} to ${formatMaybeNumber(metricRow.ci_high)}`
      : 'Not available';

  const modelCardItems = [
    {
      id: 'overall',
      label: 'Overall',
      value: overallGrade,
      color: overallTier.color || gradeColor(overallGrade),
      patientDetails: [
        `Overall trust level is ${overallGrade === 'N' ? 'not available yet' : overallGrade}.`,
        'This combines accuracy, evidence quality, and whether the use matches intended scope.'
      ],
      expertDetails: [
        `Composite score: ${formatMaybeNumber(overallTier.score)}.`,
        'Calculated from performance strength, evidence quality, and intended-use fit.'
      ]
    },
    {
      id: 'performance',
      label: 'Performance',
      value: performanceGrade,
      color: gradeColor(performanceGrade),
      patientDetails: [
        `Performance grade: ${performanceGrade}.`,
        `Estimated performance value: ${formatMaybePercent(metricRow.perf)}.`
      ],
      expertDetails: [
        `Performance value: ${perfNumericLabel}.`,
        `Confidence interval: ${ciRangeLabel}.`
      ]
    },
    {
      id: 'evidence',
      label: 'Evidence',
      value: evidenceGrade,
      color: gradeColor(evidenceGrade),
      patientDetails: [
        `Evidence grade: ${evidenceGrade}.`,
        `Validation evidence type: ${evidenceTypeLabel}.`
      ],
      expertDetails: [
        `Validation type: ${evidenceTypeLabel}.`,
        `Studies: ${studiesLabel} (${peerReviewedLabel} peer reviewed).`,
        `Samples / sites: ${samplesLabel} / ${sitesLabel}.`
      ]
    },
    {
      id: 'intended-use',
      label: 'Intended use',
      value: intendedUseLabel,
      color: intendedUseColor(metricRow.intended_use_level),
      patientDetails: [
        `${intendedUseLabel} for the selected setting.`,
        'Only use the model where intended use matches your clinical scenario.'
      ],
      expertDetails: [
        `Intended-use level: ${intendedUseLabel}.`,
        `Coverage estimate: ${formatMaybePercent(metricRow.intended_use_coverage)}.`
      ]
    }
  ];

  const rankedWarnings = rankWarnings(metricRow.warnings);
  const safeguards = buildSafeguards(metricRow, currentFilters);

  const exportPayload = {
    exported_at: new Date().toISOString(),
    audience_view: audienceMode,
    concept: {
      code: codeLabel,
      block: blockLabel,
      name: concept.pt,
      hierarchy: chapterHierarchy
    },
    context: {
      model: modelLabel,
      use_case: useCaseLabel,
      population: populationLabel
    },
    model_card: {
      overall: overallGrade,
      performance: performanceGrade,
      evidence: evidenceGrade,
      intended_use: intendedUseLabel,
      details: {
        performance_value: Number.isFinite(metricRow.perf) ? metricRow.perf : null,
        confidence_interval:
          Number.isFinite(metricRow.ci_low) && Number.isFinite(metricRow.ci_high)
            ? {
                low: metricRow.ci_low,
                high: metricRow.ci_high
              }
            : null,
        validation_type: evidenceTypeLabel,
        studies: Number.isFinite(metricRow.n_studies) ? metricRow.n_studies : null,
        peer_reviewed_studies: Number.isFinite(metricRow.peer_reviewed_studies)
          ? metricRow.peer_reviewed_studies
          : null,
        samples: Number.isFinite(metricRow.n_samples) ? metricRow.n_samples : null,
        sites: Number.isFinite(metricRow.n_sites) ? metricRow.n_sites : null,
        intended_use_coverage: Number.isFinite(metricRow.intended_use_coverage)
          ? metricRow.intended_use_coverage
          : null
      }
    },
    warnings: rankedWarnings.map((warning) => ({
      relevance: warning.relevance,
      title: warning.title,
      summary: warning.patientSummary,
      technical_summary: warning.expertSummary,
      details: warning.detail
    })),
    recommended_safeguards: safeguards.map((safeguard) => ({
      priority: safeguard.priority,
      title: safeguard.title,
      summary: safeguard.patientSummary,
      technical_summary: safeguard.expertSummary,
      actions: safeguard.actions
    }))
  };

  const handleExportJson = () => {
    const fileName = `${slugify(codeLabel)}-model-card.json`;
    const content = `${JSON.stringify(exportPayload, null, 2)}\n`;
    triggerDownload(fileName, new Blob([content], { type: 'application/json;charset=utf-8' }));
  };

  const handleExportPdf = async () => {
    try {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({
        unit: 'pt',
        format: 'a4'
      });

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 46;
      const contentWidth = pageWidth - margin * 2;
      let y = margin;

      const ensureSpace = (heightNeeded = 16) => {
        if (y + heightNeeded <= pageHeight - margin) {
          return;
        }
        doc.addPage();
        y = margin;
      };

      const writeParagraph = (text, options = {}) => {
        const fontSize = options.fontSize ?? 11;
        const fontStyle = options.fontStyle ?? 'normal';
        const spacing = options.spacing ?? 5;
        doc.setFont('helvetica', fontStyle);
        doc.setFontSize(fontSize);
        const lines = doc.splitTextToSize(String(text || ''), contentWidth);
        const lineHeight = fontSize * 1.34;
        ensureSpace(lines.length * lineHeight + spacing);
        doc.text(lines, margin, y);
        y += lines.length * lineHeight + spacing;
      };

      const writeSectionTitle = (text) => {
        y += 4;
        writeParagraph(text, { fontSize: 14, fontStyle: 'bold', spacing: 7 });
        doc.setDrawColor(210, 222, 233);
        doc.line(margin, y - 2, pageWidth - margin, y - 2);
        y += 6;
      };

      const writeBullet = (text, indent = 0) => {
        writeParagraph(`- ${text}`, { fontSize: 10.5, spacing: 4 });
        if (indent > 0) {
          y += indent;
        }
      };

      writeParagraph(`Model Card - ${concept.pt}`, { fontSize: 18, fontStyle: 'bold', spacing: 10 });
      writeParagraph(`Code: ${codeLabel}`, { fontSize: 11, fontStyle: 'bold', spacing: 3 });
      writeParagraph(`Block: ${blockLabel}`, { fontSize: 11, fontStyle: 'bold', spacing: 3 });
      if (audienceMode === AUDIENCE_EXPERT) {
        writeParagraph(`Chapter hierarchy: ${chapterHierarchy.join(' > ')}`, { fontSize: 10.5, spacing: 3 });
      }
      writeParagraph(`Model: ${modelLabel}`, { fontSize: 10.5, spacing: 2 });
      writeParagraph(`Use case: ${useCaseLabel}`, { fontSize: 10.5, spacing: 2 });
      writeParagraph(`Population: ${populationLabel}`, { fontSize: 10.5, spacing: 8 });

      writeSectionTitle('Model Card');
      writeParagraph(`Overall: ${overallGrade}`, { fontSize: 11, spacing: 2 });
      writeParagraph(`Performance: ${performanceGrade}`, { fontSize: 11, spacing: 2 });
      writeParagraph(`Evidence: ${evidenceGrade}`, { fontSize: 11, spacing: 2 });
      writeParagraph(`Intended use: ${intendedUseLabel}`, { fontSize: 11, spacing: 7 });

      writeParagraph(`Performance detail: ${perfNumericLabel} (CI ${ciRangeLabel})`, { fontSize: 10.5, spacing: 2 });
      writeParagraph(`Validation type: ${evidenceTypeLabel}`, { fontSize: 10.5, spacing: 2 });
      writeParagraph(`Studies: ${studiesLabel} (${peerReviewedLabel} peer reviewed)`, { fontSize: 10.5, spacing: 2 });
      writeParagraph(`Samples / sites: ${samplesLabel} / ${sitesLabel}`, { fontSize: 10.5, spacing: 8 });

      writeSectionTitle('Warnings');
      if (!rankedWarnings.length) {
        writeParagraph('No active warnings.', { fontSize: 10.5, spacing: 6 });
      } else {
        rankedWarnings.forEach((warning) => {
          writeParagraph(`${warning.relevance} - ${warning.title}`, {
            fontSize: 11,
            fontStyle: 'bold',
            spacing: 3
          });
          writeBullet(warning.expertSummary);
          writeBullet(warning.detail, 2);
        });
        y += 3;
      }

      writeSectionTitle('Recommended Safeguards');
      safeguards.forEach((safeguard) => {
        writeParagraph(`${safeguard.priority} - ${safeguard.title}`, {
          fontSize: 11,
          fontStyle: 'bold',
          spacing: 3
        });
        writeBullet(safeguard.expertSummary);
        safeguard.actions.forEach((action) => writeBullet(action));
        y += 3;
      });

      doc.save(`${slugify(codeLabel)}-model-card.pdf`);
    } catch (error) {
      console.error('Failed to export PDF', error);
    }
  };

  return (
    <div className="details-panel" data-ui-mode={isExpertMode ? 'expert' : 'simple'}>
      <div className="details-heading-row">
        <h2>Model card</h2>
      </div>

      {isExpertMode ? (
        <SearchResults searchQuery={searchQuery} searchMatches={searchMatches} onSearchSelect={onSearchSelect} />
      ) : null}

      <div className="panel-section panel-card details-intro-card">
        <div className="identity-grid">
          <div className="identity-item">
            <span className="identity-label">Code</span>
            <span className="identity-value">{codeLabel}</span>
          </div>
          {isExpertMode ? (
            <div className="identity-item">
              <span className="identity-label">Block</span>
              <span className="identity-value">{blockLabel}</span>
            </div>
          ) : null}
        </div>

        <div className="identity-item full-width">
          <span className="identity-label">Name</span>
          <span className="concept-name">{concept.pt}</span>
        </div>

        {audienceMode === AUDIENCE_EXPERT ? (
          <div className="identity-item full-width">
            <span className="identity-label">Chapter hierarchy</span>
            <ol className="hierarchy-list">
              {chapterHierarchy.map((segment, index) => (
                <li key={`${segment}-${index}`}>{segment}</li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>

      {isExpertMode ? <div className="panel-section panel-card details-context-card">
        <div className="details-context-stack">
          <div className="details-context-row">
            <span className="identity-label">Model</span>
            <span className="identity-value">{modelLabel}</span>
          </div>
          <div className="details-context-row">
            <span className="identity-label">Use case</span>
            <span className="identity-value">{useCaseLabel}</span>
          </div>
          <div className="details-context-row">
            <span className="identity-label">Population</span>
            <span className="identity-value">{populationLabel}</span>
          </div>
        </div>
      </div> : null}

      <div className="panel-section">
        <h3>Model Card</h3>
        <p className="text-note">
          {audienceMode === AUDIENCE_PATIENT
            ? 'Tap any value to see a short explanation.'
            : 'Click a metric value to reveal technical details.'}
        </p>

        <div className="model-card-grid">
          {modelCardItems.map((item) => {
            const isExpanded = expandedMetricId === item.id;
            const details = audienceMode === AUDIENCE_PATIENT ? item.patientDetails : item.expertDetails;
            return (
              <article key={item.id} className="model-metric-card" style={{ '--metric-color': item.color }}>
                <button
                  type="button"
                  className="model-metric-trigger"
                  onClick={() => handleMetricToggle(item.id)}
                  aria-expanded={isExpanded}
                >
                  <span className="model-metric-label">{item.label}</span>
                  <span className="model-metric-value-wrap">
                    <span className="metric-color-dot" aria-hidden="true" />
                    <span className="model-metric-value">{item.value}</span>
                  </span>
                </button>
                {isExpanded ? (
                  <div className="model-metric-details">
                    <ul>
                      {details.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>

      <div className="panel-section">
        <h3>Warnings</h3>
        {rankedWarnings.length ? (
          <ul className="warning-list">
            {rankedWarnings.map((warning) => {
              const isExpanded = Boolean(expandedWarningMap[warning.code]);
              return (
                <li key={warning.code} className="warning-card" data-relevance={warning.relevance}>
                  <button
                    type="button"
                    className="warning-trigger"
                    onClick={() => handleWarningToggle(warning.code)}
                    aria-expanded={isExpanded}
                  >
                    <span className="warning-topline">
                      <span className="warning-title">{warning.title}</span>
                      <span className="warning-relevance">{warning.relevance}</span>
                    </span>
                    <span className="warning-summary">
                      {audienceMode === AUDIENCE_PATIENT ? warning.patientSummary : warning.expertSummary}
                    </span>
                  </button>
                  {isExpanded ? <p className="warning-detail">{warning.detail}</p> : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-note">No active warnings.</p>
        )}
      </div>

      <div className="panel-section">
        <h3>Recommended Safeguards</h3>
        <ul className="safeguard-list">
          {safeguards.map((safeguard) => (
            <li key={safeguard.id} className="safeguard-card">
              <div className="safeguard-head">
                <span className="safeguard-title">{safeguard.title}</span>
                <span className="safeguard-priority">{safeguard.priority}</span>
              </div>
              <p className="safeguard-summary">
                {audienceMode === AUDIENCE_PATIENT ? safeguard.patientSummary : safeguard.expertSummary}
              </p>
              <ul>
                {safeguard.actions.map((action) => (
                  <li key={action}>{action}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>

      {isExpertMode ? <div className="panel-section export-section">
        <h3>Export</h3>
        <p className="text-note">Export this detailed model card as a JSON file or PDF file.</p>
        <div className="export-actions">
          <button type="button" className="control-btn secondary" onClick={handleExportJson}>
            Export JSON
          </button>
          <button type="button" className="control-btn" onClick={handleExportPdf}>
            Export PDF
          </button>
        </div>
      </div> : null}
    </div>
  );
}

const MemoizedDetailsPanel = memo(DetailsPanel);
MemoizedDetailsPanel.displayName = 'DetailsPanel';

export default MemoizedDetailsPanel;
