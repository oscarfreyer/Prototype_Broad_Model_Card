import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { getOverallTier } from '../utils/overallTier.js';
import {
  EVIDENCE_GRADE_SCORES,
  GRADE_COLORS,
  VALIDATION_TYPE_LABELS,
  normalizeValidationType,
  performanceLabelWithValue,
  performanceGradeFromPerf
} from '../utils/grading.js';

const TOOLTIP_MAX_WIDTH_PX = 300;
const TOOLTIP_ESTIMATED_HEIGHT_PX = 130;
const TOOLTIP_OFFSET_PX = 12;
const TOOLTIP_EDGE_PAD_PX = 12;
const GRADE_LEGEND_ORDER = ['A', 'B', 'C', 'D', 'E', 'F'];

const INTENDED_USE_COLORS = {
  out_of_scope: '#d8dde4',
  partially_in_scope: '#a9cfba',
  in_scope: '#2f7b51'
};

function intendedUseLevel(metricRow) {
  const level = metricRow?.intended_use_level;
  if (level && Object.prototype.hasOwnProperty.call(INTENDED_USE_COLORS, level)) {
    return level;
  }
  return metricRow?.in_intended_use ? 'in_scope' : 'out_of_scope';
}

function intendedUseLabel(metricRow) {
  const level = intendedUseLevel(metricRow);
  if (level === 'in_scope') {
    return 'In scope';
  }
  if (level === 'partially_in_scope') {
    return 'Partially in scope';
  }
  return 'Out of scope';
}

function intendedUseColor(metricRow) {
  return INTENDED_USE_COLORS[intendedUseLevel(metricRow)] || INTENDED_USE_COLORS.out_of_scope;
}

function tileBackground({ tile, metricRow, viewMode }) {
  if (tile.placeholder) {
    return '#ffffff';
  }

  if (tile.isEmpty || !tile.concept_id) {
    return '#edf2f6';
  }

  if (viewMode === 'Overall') {
    return getOverallTier(metricRow).color;
  }

  if (viewMode === 'Performance') {
    const perfGrade = performanceGradeFromPerf(metricRow?.perf);
    if (!perfGrade) {
      return '#d8dde4';
    }
    return GRADE_COLORS[perfGrade] || '#d8dde4';
  }

  if (viewMode === 'Evidence') {
    return metricRow?.evidence_grade ? GRADE_COLORS[metricRow.evidence_grade] || '#d8dde4' : '#d8dde4';
  }

  if (viewMode === 'Intended use') {
    return intendedUseColor(metricRow);
  }

  return metricRow?.in_intended_use ? '#7fa5be' : '#d8dde4';
}

function colorGuideText(viewMode) {
  if (viewMode === 'Overall') {
    return 'Composite quality score using performance, evidence strength, and intended-use alignment.';
  }
  if (viewMode === 'Performance') {
    return 'Performance quality grade derived from measured score (0-1).';
  }
  if (viewMode === 'Evidence') {
    return 'Evidence quality grade derived from validation rigor and study support.';
  }
  if (viewMode === 'Intended use') {
    return 'Scope fit indicating whether this model is intended for the selected condition.';
  }
  return 'Color mapping for the selected view.';
}

function legendItems(viewMode) {
  if (viewMode === 'Overall') {
    const ranges = {
      A: '>= 0.88',
      B: '0.76-0.879',
      C: '0.64-0.759',
      D: '0.52-0.639',
      E: '0.40-0.519',
      F: '< 0.40'
    };
    return [
      ...GRADE_LEGEND_ORDER.map((grade) => ({
        id: `overall-grade-${grade}`,
        color: GRADE_COLORS[grade] || '#d8dde4',
        label: `Grade ${grade}`,
        detail: `Overall score ${ranges[grade]}`
      })),
      {
        id: 'overall-no-score',
        color: '#d8dde4',
        label: 'No overall score',
        detail: 'Out of scope or missing performance/evidence inputs'
      }
    ];
  }

  if (viewMode === 'Performance') {
    const ranges = {
      A: '>= 0.90',
      B: '0.80-0.899',
      C: '0.70-0.799',
      D: '0.60-0.699',
      E: '0.50-0.599',
      F: '< 0.50'
    };
    return [
      ...GRADE_LEGEND_ORDER.map((grade) => ({
        id: `performance-grade-${grade}`,
        color: GRADE_COLORS[grade] || '#d8dde4',
        label: `Grade ${grade}`,
        detail: `Performance score ${ranges[grade]}`
      })),
      {
        id: 'performance-no-score',
        color: '#d8dde4',
        label: 'No performance data',
        detail: 'Performance metric is unavailable'
      }
    ];
  }

  if (viewMode === 'Evidence') {
    const ranges = {
      A: '>= 0.90',
      B: '0.80-0.899',
      C: '0.68-0.799',
      D: '0.56-0.679',
      E: '0.44-0.559',
      F: '< 0.44'
    };
    return [
      ...GRADE_LEGEND_ORDER.map((grade) => ({
        id: `evidence-grade-${grade}`,
        color: GRADE_COLORS[grade] || '#d8dde4',
        label: `Grade ${grade}`,
        detail: `Evidence signal ${ranges[grade]}`
      })),
      {
        id: 'evidence-no-score',
        color: '#d8dde4',
        label: 'No evidence data',
        detail: 'Evidence grade is unavailable'
      }
    ];
  }

  if (viewMode === 'Intended use') {
    return [
      {
        id: 'in-scope',
        color: INTENDED_USE_COLORS.in_scope,
        label: 'In scope',
        detail: 'Model is intended for this condition/context'
      },
      {
        id: 'partially-in-scope',
        color: INTENDED_USE_COLORS.partially_in_scope,
        label: 'Partially in scope',
        detail: 'Only some populations or settings are intended'
      },
      {
        id: 'out-of-scope',
        color: INTENDED_USE_COLORS.out_of_scope,
        label: 'Out of scope',
        detail: 'Model is not intended for this condition/context'
      }
    ];
  }

  return [{ id: 'default-no-score', color: '#d8dde4', label: 'No data', detail: 'Metric unavailable' }];
}

function overallNoScoreReasonLabel(reason) {
  if (reason === 'out_of_scope') {
    return 'out of scope';
  }
  if (reason === 'no_evidence_data') {
    return 'no evidence data';
  }
  if (reason === 'no_performance_data') {
    return 'no performance data';
  }
  return 'missing data';
}

function rarityBand(prevalence) {
  if (!Number.isFinite(prevalence)) {
    return 'Unknown';
  }
  if (prevalence >= 0.6) {
    return 'Very common';
  }
  if (prevalence >= 0.35) {
    return 'Common';
  }
  if (prevalence >= 0.18) {
    return 'Uncommon';
  }
  if (prevalence >= 0.08) {
    return 'Rare';
  }
  return 'Very rare';
}

function rarityLabel(prevalence) {
  if (!Number.isFinite(prevalence)) {
    return 'Unknown';
  }
  return rarityBand(prevalence);
}

function metricSummary(viewMode, metricRow) {
  if (viewMode === 'Overall') {
    const tier = getOverallTier(metricRow);
    if (!Number.isFinite(tier.score)) {
      return {
        label: 'Overall score',
        value: `No score (${overallNoScoreReasonLabel(tier.reason)})`
      };
    }
    return {
      label: 'Overall score',
      value: `${tier.grade} (${tier.score.toFixed(3)})`
    };
  }

  if (viewMode === 'Performance') {
    return {
      label: 'Performance score',
      value: performanceLabelWithValue(metricRow?.perf)
    };
  }

  if (viewMode === 'Evidence') {
    if (!metricRow?.evidence_grade) {
      return {
        label: 'Evidence',
        value: 'No evidence data'
      };
    }
    const validationType = normalizeValidationType(metricRow.validation_type);
    const validationLabel = validationType
      ? VALIDATION_TYPE_LABELS[validationType] || validationType
      : 'Validation type not specified';
    const evidenceSignal = EVIDENCE_GRADE_SCORES[metricRow.evidence_grade];
    const evidenceSuffix = Number.isFinite(evidenceSignal) ? ` (${evidenceSignal.toFixed(2)})` : '';
    return {
      label: 'Evidence',
      value: `${metricRow.evidence_grade}${evidenceSuffix} - ${validationLabel}`
    };
  }

  if (viewMode === 'Intended use') {
    return {
      label: 'Intended use',
      value: intendedUseLabel(metricRow)
    };
  }

  return {
    label: viewMode,
    value: 'No data'
  };
}

function clampTooltipPosition(rect) {
  let x = rect.right + TOOLTIP_OFFSET_PX;
  let y = rect.top + TOOLTIP_OFFSET_PX;

  if (x + TOOLTIP_MAX_WIDTH_PX > window.innerWidth - TOOLTIP_EDGE_PAD_PX) {
    x = rect.left - TOOLTIP_MAX_WIDTH_PX - TOOLTIP_OFFSET_PX;
  }

  const maxX = Math.max(TOOLTIP_EDGE_PAD_PX, window.innerWidth - TOOLTIP_MAX_WIDTH_PX - TOOLTIP_EDGE_PAD_PX);
  const maxY = Math.max(TOOLTIP_EDGE_PAD_PX, window.innerHeight - TOOLTIP_ESTIMATED_HEIGHT_PX - TOOLTIP_EDGE_PAD_PX);

  x = Math.min(maxX, Math.max(TOOLTIP_EDGE_PAD_PX, x));
  y = Math.min(maxY, Math.max(TOOLTIP_EDGE_PAD_PX, y));

  return { x, y };
}

function polarPoint(radius, angle, centerX, centerY) {
  return {
    x: centerX + Math.sin(angle) * radius,
    y: centerY - Math.cos(angle) * radius
  };
}

function sectorPath(region, width, height) {
  const centerX = width / 2;
  const centerY = height / 2;
  const outerStart = polarPoint(region.outerRadius, region.startAngle, centerX, centerY);
  const outerEnd = polarPoint(region.outerRadius, region.endAngle, centerX, centerY);
  const largeArc = region.endAngle - region.startAngle > Math.PI ? 1 : 0;
  if (region.innerRadius > 0) {
    const innerEnd = polarPoint(region.innerRadius, region.endAngle, centerX, centerY);
    const innerStart = polarPoint(region.innerRadius, region.startAngle, centerX, centerY);
    return `M ${outerStart.x} ${outerStart.y} A ${region.outerRadius} ${region.outerRadius} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y} L ${innerEnd.x} ${innerEnd.y} A ${region.innerRadius} ${region.innerRadius} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y} Z`;
  }
  return `M ${centerX} ${centerY} L ${outerStart.x} ${outerStart.y} A ${region.outerRadius} ${region.outerRadius} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y} Z`;
}

function labelArcPath(region, width, height) {
  const centerX = width / 2;
  const centerY = height / 2;
  const startAngle = region.startAngle + 0.02;
  const endAngle = region.endAngle - 0.02;
  const midAngle = startAngle + (endAngle - startAngle) / 2;
  const shouldReverse = midAngle > Math.PI / 2 && midAngle < Math.PI * 1.5;
  const start = polarPoint(region.textRadius, shouldReverse ? endAngle : startAngle, centerX, centerY);
  const end = polarPoint(region.textRadius, shouldReverse ? startAngle : endAngle, centerX, centerY);
  return `M ${start.x} ${start.y} A ${region.textRadius} ${region.textRadius} 0 0 ${shouldReverse ? 0 : 1} ${end.x} ${end.y}`;
}

function semicircleBandPath(region) {
  const leftOuter = {
    x: region.centerX - region.outerRadius,
    y: region.baseY
  };
  const rightOuter = {
    x: region.centerX + region.outerRadius,
    y: region.baseY
  };
  const rightInner = {
    x: region.centerX + region.innerRadius,
    y: region.baseY
  };
  const leftInner = {
    x: region.centerX - region.innerRadius,
    y: region.baseY
  };
  return `M ${leftOuter.x} ${leftOuter.y} A ${region.outerRadius} ${region.outerRadius} 0 0 1 ${rightOuter.x} ${rightOuter.y} L ${rightInner.x} ${rightInner.y} A ${region.innerRadius} ${region.innerRadius} 0 0 0 ${leftInner.x} ${leftInner.y} Z`;
}

function radialLinePoints(region, angle) {
  return {
    start: polarPoint(region.innerRadius, angle, region.centerX, region.baseY),
    end: polarPoint(region.outerRadius, angle, region.centerX, region.baseY)
  };
}

function semicircleLabelArcPath(group, region) {
  const anglePadding = Math.min(0.018, Math.max(0.004, (group.endAngle - group.startAngle) * 0.08));
  const start = polarPoint(
    group.textRadius,
    group.startAngle + anglePadding,
    region.centerX,
    region.baseY
  );
  const end = polarPoint(
    group.textRadius,
    group.endAngle - anglePadding,
    region.centerX,
    region.baseY
  );
  return `M ${start.x} ${start.y} A ${group.textRadius} ${group.textRadius} 0 0 1 ${end.x} ${end.y}`;
}

function ChapterIcon({ icon }) {
  if (icon === 'eye') {
    return (
      <>
        <path d="M3.5 12c2.4-4 5.2-6 8.5-6s6.1 2 8.5 6c-2.4 4-5.2 6-8.5 6s-6.1-2-8.5-6Z" />
        <circle cx="12" cy="12" r="2.7" />
      </>
    );
  }
  if (icon === 'heart') {
    return <path d="M12 19.4 5.7 13.1C1.9 9.3 7.1 3.6 12 8.3c4.9-4.7 10.1 1 6.3 4.8L12 19.4Z" />;
  }
  if (icon === 'lungs') {
    return <path d="M11 5v14c-3.9-.5-6.5-2.8-6.5-6.5C4.5 9.2 7 7.1 9.4 6M13 5v14c3.9-.5 6.5-2.8 6.5-6.5 0-3.3-2.5-5.4-4.9-6" />;
  }
  if (icon === 'drop') {
    return <path d="M12 3.4c3.8 4.5 5.7 7.8 5.7 10.1a5.7 5.7 0 0 1-11.4 0C6.3 11.2 8.2 7.9 12 3.4Z" />;
  }
  if (icon === 'shield') {
    return <path d="M12 3.7 19 6v5.2c0 4.3-2.5 7.5-7 9.2-4.5-1.7-7-4.9-7-9.2V6l7-2.3Z" />;
  }
  if (icon === 'brain') {
    return <path d="M8.2 18.5c-2.2 0-4-1.8-4-4 0-1.6.9-3 2.3-3.6-.3-2.7 1.9-5.1 4.7-5.1 1.5 0 2.8.7 3.7 1.8 2.8-.2 5 2 5 4.7 0 2-1.2 3.7-3 4.4-.5 1.4-1.8 2.3-3.4 2.3H8.2Z" />;
  }
  if (icon === 'moon') {
    return <path d="M17.6 17.8A7.9 7.9 0 0 1 8.2 6.1 7.4 7.4 0 1 0 17.6 17.8Z" />;
  }
  if (icon === 'network') {
    return (
      <>
        <circle cx="6" cy="12" r="2" />
        <circle cx="18" cy="7" r="2" />
        <circle cx="18" cy="17" r="2" />
        <path d="m7.8 11.2 8.4-3.4M7.8 12.8l8.4 3.4" />
      </>
    );
  }
  if (icon === 'ear') {
    return <path d="M8 10.2a4.2 4.2 0 1 1 8.4 0c0 4.3-4.2 4.5-4.2 8.2M9.9 10.3a2.3 2.3 0 0 1 4.6 0c0 2.6-2.7 2.8-2.7 5" />;
  }
  if (icon === 'digestive') {
    return <path d="M13.5 4.5c2.3 1.1 3.4 2.9 3.1 5.1-.2 1.6-1.2 2.5-2.8 2.7 2.2.4 3.6 1.7 3.6 3.8 0 2.3-1.8 4-4.5 4H9.2c-1.7 0-2.9-1-2.9-2.5 0-1.7 1.4-2.4 3.4-2.8 2.1-.4 3.2-1.3 3.1-3.2L12.4 5" />;
  }
  if (icon === 'skin') {
    return <path d="M4 8c3-2.4 5.7-2.4 8 0s5 2.4 8 0M4 12c3-2.4 5.7-2.4 8 0s5 2.4 8 0M4 16c3-2.4 5.7-2.4 8 0s5 2.4 8 0" />;
  }
  if (icon === 'bone') {
    return <path d="M7 9.5a3 3 0 1 1 4.2-4.2l7.5 7.5a3 3 0 1 1-4.2 4.2L7 9.5Z" />;
  }
  if (icon === 'kidney') {
    return <path d="M9.8 4.5c2.5 0 4.2 2.4 3.2 5.3-.7 2.1-.2 3.6 1.5 5 1.7 1.4.7 4.7-2.2 4.7-3.7 0-6.1-3.4-6.1-7.5s1.5-7.5 3.6-7.5Z" />;
  }
  if (icon === 'microbe') {
    return (
      <>
        <circle cx="12" cy="12" r="5" />
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
      </>
    );
  }
  if (icon === 'target') {
    return (
      <>
        <circle cx="12" cy="12" r="7" />
        <circle cx="12" cy="12" r="3.2" />
        <path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3" />
      </>
    );
  }
  if (icon === 'injury') {
    return <path d="M8 4h8v6h5v8h-5v5H8v-5H3v-8h5V4Z" />;
  }
  if (icon === 'link') {
    return <path d="M9.5 8.4 8 7a4 4 0 0 0-5.6 5.6l2 2a4 4 0 0 0 5.6 0M14.5 15.6 16 17a4 4 0 0 0 5.6-5.6l-2-2a4 4 0 0 0-5.6 0M8.5 15.5l7-7" />;
  }
  if (icon === 'pregnancy') {
    return (
      <>
        <circle cx="12" cy="5.3" r="2.1" />
        <path d="M10.5 8.2c-1.7 1.4-2.5 3.2-2.5 5.3 0 3.4 2.5 6.2 5.9 6.2 2 0 3.7-1 4.7-2.6-2.1-.1-3.8-1.2-4.8-3.3-.8-1.6-1.4-3.5-3.3-5.6Z" />
      </>
    );
  }
  if (icon === 'perinatal') {
    return <path d="M12 5c4.2 0 7 2.8 7 7s-2.8 7-7 7-7-2.8-7-7 2.8-7 7-7Zm-2.5 6h.1M14.4 11h.1M9.5 14.8c1.6 1.1 3.4 1.1 5 0" />;
  }
  if (icon === 'anomaly') {
    return <path d="M12 4v16M5 8c2.5 0 4.2 1.2 5 3.6M19 8c-2.5 0-4.2 1.2-5 3.6M5 16c2.5 0 4.2-1.2 5-3.6M19 16c-2.5 0-4.2-1.2-5-3.6" />;
  }
  if (icon === 'metabolic') {
    return <path d="M7 4h10l4 8-4 8H7l-4-8 4-8Zm1.5 8h7M12 8.5v7" />;
  }
  return <path d="M5 5h14v14H5V5Zm4 4h6M9 12h6M9 15h4" />;
}

function AtlasRadial({
  viewModel,
  conceptsById,
  conceptPrevalenceById,
  metricGetter,
  metricFilters,
  viewMode,
  selectedTileId,
  showGroupBorders = true,
  focusTileId,
  focusToken,
  onTileSelect,
  onBackgroundClick
}) {
  const [tooltip, setTooltip] = useState(null);
  const [flashingTileId, setFlashingTileId] = useState(null);
  const [chapterMarkerMode, setChapterMarkerMode] = useState('icons');
  const tileRefs = useRef(new Map());

  const width = viewModel.width || 1000;
  const height = viewModel.height || 1000;
  const regions = viewModel.regions || [];
  const groups = viewModel.groups || [];
  const separators = viewModel.separators || [];
  const orderedTiles = useMemo(() => [...(viewModel.tiles || [])], [viewModel.tiles]);
  const viewLegendItems = useMemo(() => legendItems(viewMode), [viewMode]);

  const tileRenderData = useMemo(() => {
    return orderedTiles.map((tile) => {
      const concept = tile.concept_id ? conceptsById[tile.concept_id] : null;
      const metricRow = concept ? metricGetter?.(concept.concept_id, metricFilters) || null : null;
      const prevalence = Number.isFinite(tile.prevalence)
        ? tile.prevalence
        : concept
          ? conceptPrevalenceById[concept.concept_id]
          : null;

      return {
        tile,
        concept,
        metricRow,
        prevalence,
        backgroundColor: tileBackground({ tile, metricRow, viewMode })
      };
    });
  }, [conceptPrevalenceById, conceptsById, metricFilters, metricGetter, orderedTiles, viewMode]);

  useEffect(() => {
    if (!focusTileId) {
      return;
    }

    const targetNode = tileRefs.current.get(focusTileId);
    if (!targetNode) {
      return;
    }

    targetNode.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    setFlashingTileId(focusTileId);

    const timeoutId = window.setTimeout(() => {
      setFlashingTileId((current) => (current === focusTileId ? null : current));
    }, 900);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [focusTileId, focusToken, orderedTiles]);

  const hideTooltip = () => {
    setTooltip(null);
  };

  const showTooltip = (event, tile, concept, metricRow, prevalence) => {
    if (!concept || tile.isEmpty) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const position = clampTooltipPosition(rect);
    const summary = metricSummary(viewMode, metricRow);
    const hasRarityCoverage = Number.isFinite(tile.rarity_coverage_score);
    const rarityCounts = tile.rarity_counts || null;
    setTooltip({
      x: position.x,
      y: position.y,
      pt: concept.pt,
      conceptId: concept.concept_id,
      rarityLabel: hasRarityCoverage ? 'Typical rarity' : 'Rarity',
      rarity: rarityLabel(prevalence),
      rarityCoverage: hasRarityCoverage && rarityCounts
        ? `${rarityCounts.common} common, ${rarityCounts.uncommon} uncommon, ${rarityCounts.rare} rare`
        : null,
      diseaseMixScore: Number.isFinite(tile.disease_mix_score)
        ? tile.disease_mix_score.toFixed(2)
        : null,
      diseaseMixBand: Number.isFinite(tile.disease_mix_band)
        ? tile.disease_mix_band
        : null,
      diseaseCount: hasRarityCoverage ? tile.disease_count || 1 : null,
      metricLabel: summary.label,
      metricValue: summary.value
    });
  };

  const handleBackgroundClick = () => {
    hideTooltip();
    onBackgroundClick?.();
  };

  if (!orderedTiles.length) {
    return <div className="atlas-empty">No radial nodes generated.</div>;
  }

  const isAtlas = viewModel.kind === 'radial-atlas';
  const isSemicircle = viewModel.kind === 'semicircle-chapter';
  const markerLabel = chapterMarkerMode === 'icons' ? 'Icons' : 'Numbers';

  return (
    <div className="atlas-grid-wrapper atlas-radial-wrapper">
      <section className="atlas-color-guide" aria-label={`${viewMode} map color guide`}>
        <div className="atlas-color-guide-header">
          <div className="atlas-color-guide-title-wrap">
            <h2 className="atlas-color-guide-title">Map Color Guide</h2>
            <p className="atlas-color-guide-description">{colorGuideText(viewMode)}</p>
          </div>
          <div className="atlas-radial-guide-actions">
            {isAtlas ? (
              <button
                type="button"
                className="toggle-btn compact atlas-marker-toggle"
                onClick={() => setChapterMarkerMode((current) => (current === 'icons' ? 'numbers' : 'icons'))}
                title="Switch chapter markers between icons and chapter numbers"
              >
                {markerLabel}
              </button>
            ) : null}
            <div className="atlas-color-guide-mode">View: {viewMode}</div>
          </div>
        </div>
        <ul className="atlas-color-guide-list">
          {viewLegendItems.map((item) => (
            <li key={item.id} className="atlas-color-guide-item">
              <span className="atlas-color-guide-swatch" style={{ backgroundColor: item.color }} aria-hidden="true" />
              <div className="atlas-color-guide-item-copy">
                <div className="atlas-color-guide-item-label">{item.label}</div>
                <div className="atlas-color-guide-item-detail">{item.detail}</div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="atlas-radial-host" onClick={handleBackgroundClick}>
        <svg
          className={`atlas-radial-svg ${isAtlas ? 'atlas-radial-svg-atlas' : 'atlas-radial-svg-semicircle'}`}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={isAtlas ? 'Circular ICD-11 modelcard atlas' : 'Semicircular ICD-11 chapter modelcard'}
        >
          {isAtlas || (isSemicircle && regions[0]) ? (
            <defs>
              {isAtlas
                ? regions.map((region) => (
                    <path key={`${region.id}-text-path`} id={`${region.id}-text-path`} d={labelArcPath(region, width, height)} />
                  ))
                : groups.map((group, index) => (
                    <path
                      key={`${group.id}-text-path`}
                      id={`chapter-group-label-${index}`}
                      d={semicircleLabelArcPath(group, regions[0])}
                    />
                  ))}
            </defs>
          ) : null}

          {isAtlas
            ? regions.map((region, index) => (
                <path
                  key={region.id}
                  className={`atlas-radial-sector${showGroupBorders ? ' show-border' : ''}`}
                  d={sectorPath(region, width, height)}
                  fill={index % 2 === 0 ? '#f8fbfd' : '#eef5f9'}
                />
              ))
            : null}

          {isSemicircle && regions[0] ? (
            <path
              className={`atlas-radial-semicircle-frame${showGroupBorders ? ' show-border' : ''}`}
              d={semicircleBandPath(regions[0])}
            />
          ) : null}

          {showGroupBorders && isSemicircle && regions[0]
            ? (
                <>
                  {separators.map((separator) => {
                    const points = radialLinePoints(regions[0], separator.angle);
                    return (
                      <line
                        key={separator.id}
                        className="atlas-radial-subchapter-separator"
                        x1={points.start.x}
                        y1={points.start.y}
                        x2={points.end.x}
                        y2={points.end.y}
                      />
                    );
                  })}
                  {groups.map((group, index) => (
                    <text key={`${group.id}-label`} className="atlas-radial-subchapter-label">
                      <textPath href={`#chapter-group-label-${index}`} startOffset="50%" textAnchor="middle">
                        {group.label}
                      </textPath>
                      <title>{group.label_full}</title>
                    </text>
                  ))}
                </>
              )
            : null}

          {showGroupBorders && isAtlas
            ? regions.map((region) => (
                <g key={`${region.id}-label`} className="atlas-radial-region-label">
                  <text className="atlas-radial-curved-label">
                    <textPath href={`#${region.id}-text-path`} startOffset="50%" textAnchor="middle">
                      {region.short_label}
                    </textPath>
                  </text>
                  {chapterMarkerMode === 'icons' ? (
                    <svg
                      x={region.markerX - 22}
                      y={region.markerY - 22}
                      width="44"
                      height="44"
                      viewBox="0 0 24 24"
                      className="atlas-radial-region-icon"
                      aria-hidden="true"
                    >
                      <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                        <ChapterIcon icon={region.icon} />
                      </g>
                    </svg>
                  ) : (
                    <text className="atlas-radial-region-number" x={region.markerX} y={region.markerY} textAnchor="middle">
                      {region.chapter_no}
                    </text>
                  )}
                  <title>{region.label_full}</title>
                </g>
              ))
            : null}

          {showGroupBorders && isSemicircle && regions[0] ? (
            <g className="atlas-radial-chapter-label" aria-hidden="true">
              <text x={width / 2} y="42" textAnchor="middle">
                {regions[0].label}
              </text>
            </g>
          ) : null}

          <g className="atlas-radial-node-layer">
            {tileRenderData.map(({ tile, concept, metricRow, prevalence, backgroundColor }) => {
              const isInteractive = !tile.isEmpty && Boolean(tile.concept_id);
              const isSelected = Boolean(tile.concept_id) && tile.id === selectedTileId;
              const isFlashing = tile.id === flashingTileId;
              const radius = Math.max(0.75, Number(tile.r) || 5);

              return (
                <circle
                  key={tile.id}
                  ref={(node) => {
                    if (node) {
                      tileRefs.current.set(tile.id, node);
                    } else {
                      tileRefs.current.delete(tile.id);
                    }
                  }}
                  className={`atlas-radial-node${isInteractive ? ' interactive' : ' empty'}${isSelected ? ' selected' : ''}${isFlashing ? ' flash' : ''}`}
                  cx={tile.x}
                  cy={tile.y}
                  r={radius}
                  fill={backgroundColor}
                  role={isInteractive ? 'button' : undefined}
                  tabIndex={isInteractive ? 0 : -1}
                  aria-label={`${concept?.pt ?? 'Empty node'} in ${isAtlas ? 'atlas' : 'chapter'} modelcard view`}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (isInteractive) {
                      onTileSelect(tile);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (!isInteractive) {
                      return;
                    }
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onTileSelect(tile);
                    }
                  }}
                  onMouseEnter={(event) => showTooltip(event, tile, concept, metricRow, prevalence)}
                  onMouseLeave={hideTooltip}
                />
              );
            })}
          </g>

          {isSemicircle && regions[0] ? (
            <g className="atlas-radial-prevalence-scale" aria-label="Prevalence scale">
              <line
                x1={regions[0].centerX - regions[0].outerRadius}
                y1={regions[0].scaleY}
                x2={regions[0].centerX - regions[0].innerRadius}
                y2={regions[0].scaleY}
              />
              <line
                x1={regions[0].centerX + regions[0].innerRadius}
                y1={regions[0].scaleY}
                x2={regions[0].centerX + regions[0].outerRadius}
                y2={regions[0].scaleY}
              />
              {[
                regions[0].centerX - regions[0].outerRadius,
                regions[0].centerX - regions[0].innerRadius,
                regions[0].centerX + regions[0].innerRadius,
                regions[0].centerX + regions[0].outerRadius
              ].map((x) => (
                <line
                  key={`scale-tick-${x}`}
                  className="atlas-radial-prevalence-scale-tick"
                  x1={x}
                  y1={regions[0].scaleY - 8}
                  x2={x}
                  y2={regions[0].scaleY + 8}
                />
              ))}
              <text
                x={regions[0].centerX - regions[0].outerRadius}
                y={regions[0].scaleY + 30}
                textAnchor="start"
              >
                Rarer
              </text>
              <text x={regions[0].centerX} y={regions[0].scaleY + 30} textAnchor="middle">
                More common
              </text>
              <text
                x={regions[0].centerX + regions[0].outerRadius}
                y={regions[0].scaleY + 30}
                textAnchor="end"
              >
                Rarer
              </text>
            </g>
          ) : null}
        </svg>
      </div>

      {tooltip ? (
        <div className="atlas-tooltip" style={{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }}>
          <div className="atlas-tooltip-title">{tooltip.pt}</div>
          <div className="atlas-tooltip-line">Code: {tooltip.conceptId}</div>
          {tooltip.rarityCoverage ? (
            <div className="atlas-tooltip-line">
              Disease mix ({tooltip.diseaseCount}): {tooltip.rarityCoverage}
            </div>
          ) : null}
          {tooltip.diseaseMixScore ? (
            <div className="atlas-tooltip-line">
              Disease mix score: {tooltip.diseaseMixScore} (size {tooltip.diseaseMixBand}/5)
            </div>
          ) : null}
          <div className="atlas-tooltip-line">{tooltip.rarityLabel}: {tooltip.rarity}</div>
          <div className="atlas-tooltip-line">{tooltip.metricLabel}: {tooltip.metricValue}</div>
        </div>
      ) : null}
    </div>
  );
}

const MemoizedAtlasRadial = memo(AtlasRadial);
MemoizedAtlasRadial.displayName = 'AtlasRadial';

export default MemoizedAtlasRadial;
