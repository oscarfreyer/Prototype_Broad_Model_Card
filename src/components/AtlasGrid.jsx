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

const INTENDED_USE_COLORS = {
  out_of_scope: '#d8dde4',
  partially_in_scope: '#a9cfba',
  in_scope: '#2f7b51'
};
const GRADE_LEGEND_ORDER = ['A', 'B', 'C', 'D', 'E', 'F'];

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
    const gradeItems = GRADE_LEGEND_ORDER.map((grade) => ({
      id: `overall-grade-${grade}`,
      color: GRADE_COLORS[grade] || '#d8dde4',
      label: `Grade ${grade}`,
      detail: `Overall score ${ranges[grade]}`
    }));

    return [
      ...gradeItems,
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
    const gradeItems = GRADE_LEGEND_ORDER.map((grade) => ({
      id: `performance-grade-${grade}`,
      color: GRADE_COLORS[grade] || '#d8dde4',
      label: `Grade ${grade}`,
      detail: `Performance score ${ranges[grade]}`
    }));

    return [
      ...gradeItems,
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
    const gradeItems = GRADE_LEGEND_ORDER.map((grade) => ({
      id: `evidence-grade-${grade}`,
      color: GRADE_COLORS[grade] || '#d8dde4',
      label: `Grade ${grade}`,
      detail: `Evidence signal ${ranges[grade]}`
    }));

    return [
      ...gradeItems,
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
  return `${rarityBand(prevalence)} (${prevalence.toFixed(3)})`;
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

function AtlasGrid({
  cols,
  rows,
  tiles,
  outlines = [],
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
  const [cellSize, setCellSize] = useState(24);
  const stageHostRef = useRef(null);
  const tileRefs = useRef(new Map());
  const tileGapPx = 4;
  const gridPadPx = 2;
  const edgeBleedPx = 2;

  const orderedTiles = useMemo(() => {
    return [...tiles].sort((a, b) => {
      if (a.y !== b.y) {
        return a.y - b.y;
      }
      return a.x - b.x;
    });
  }, [tiles]);

  const frameEdgesByTileId = useMemo(() => {
    const byCoord = new Map();
    orderedTiles.forEach((tile) => {
      if (!tile.frame_group_id) {
        return;
      }
      byCoord.set(`${tile.x},${tile.y}`, tile);
    });

    const edgeMap = new Map();
    const offsets = [
      ['top', 0, -1],
      ['right', 1, 0],
      ['bottom', 0, 1],
      ['left', -1, 0]
    ];

    orderedTiles.forEach((tile) => {
      if (!tile.frame_group_id) {
        return;
      }

      const edges = { top: false, right: false, bottom: false, left: false };
      offsets.forEach(([edgeName, dx, dy]) => {
        const neighbor = byCoord.get(`${tile.x + dx},${tile.y + dy}`);
        if (!neighbor || neighbor.frame_group_id !== tile.frame_group_id) {
          edges[edgeName] = true;
        }
      });
      edgeMap.set(tile.id, edges);
    });

    return edgeMap;
  }, [orderedTiles]);

  const groupLabels = useMemo(() => {
    const byGroup = new Map();
    orderedTiles.forEach((tile) => {
      if (!tile.group_label || !tile.frame_group_id) {
        return;
      }

      const current = byGroup.get(tile.frame_group_id);
      if (!current || tile.y < current.y || (tile.y === current.y && tile.x < current.x)) {
        byGroup.set(tile.frame_group_id, {
          id: tile.frame_group_id,
          label: tile.group_label,
          x: tile.x,
          y: tile.y
        });
      }
    });
    return Array.from(byGroup.values());
  }, [orderedTiles]);

  const stageSize = useMemo(() => {
    return {
      width: cols * cellSize + Math.max(0, cols - 1) * tileGapPx + gridPadPx * 2,
      height: rows * cellSize + Math.max(0, rows - 1) * tileGapPx + gridPadPx * 2
    };
  }, [cellSize, cols, rows]);

  const tileRenderData = useMemo(() => {
    return orderedTiles.map((tile) => {
      const concept = tile.concept_id ? conceptsById[tile.concept_id] : null;
      const metricRow = concept
        ? metricGetter?.(concept.concept_id, metricFilters) || null
        : null;
      const prevalence = concept ? conceptPrevalenceById[concept.concept_id] : null;

      return {
        tile,
        concept,
        metricRow,
        prevalence,
        backgroundColor: tileBackground({ tile, metricRow, viewMode })
      };
    });
  }, [conceptPrevalenceById, conceptsById, metricFilters, metricGetter, orderedTiles, viewMode]);

  const groupBorderSegments = useMemo(() => {
    if (!showGroupBorders) {
      return [];
    }

    const segments = [];
    const halfGap = tileGapPx / 2;
    const pitch = cellSize + tileGapPx;
    const minX = gridPadPx;
    const minY = gridPadPx;
    const maxX = stageSize.width - gridPadPx;
    const maxY = stageSize.height - gridPadPx;

    orderedTiles.forEach((tile) => {
      if (!tile.frame_group_id) {
        return;
      }

      const edges = frameEdgesByTileId.get(tile.id);
      if (!edges) {
        return;
      }

      const cellLeft = gridPadPx + tile.x * pitch;
      const cellTop = gridPadPx + tile.y * pitch;
      const left = Math.max(minX, cellLeft - halfGap);
      const right = Math.min(maxX, cellLeft + cellSize + halfGap);
      const top = Math.max(minY, cellTop - halfGap);
      const bottom = Math.min(maxY, cellTop + cellSize + halfGap);
      const hasChapterFrame = tile.frame_kind === 'chapter';
      const stroke = hasChapterFrame ? '#070d15' : '#0f2234';
      const strokeWidth = hasChapterFrame ? 2.8 : 2.2;

      if (edges.top) {
        segments.push({
          id: `${tile.id}-t`,
          x1: left,
          y1: top,
          x2: right,
          y2: top,
          stroke,
          strokeWidth
        });
      }
      if (edges.right) {
        segments.push({
          id: `${tile.id}-r`,
          x1: right,
          y1: top,
          x2: right,
          y2: bottom,
          stroke,
          strokeWidth
        });
      }
      if (edges.bottom) {
        segments.push({
          id: `${tile.id}-b`,
          x1: left,
          y1: bottom,
          x2: right,
          y2: bottom,
          stroke,
          strokeWidth
        });
      }
      if (edges.left) {
        segments.push({
          id: `${tile.id}-l`,
          x1: left,
          y1: top,
          x2: left,
          y2: bottom,
          stroke,
          strokeWidth
        });
      }
    });

    return segments;
  }, [cellSize, frameEdgesByTileId, gridPadPx, orderedTiles, showGroupBorders, stageSize.height, stageSize.width, tileGapPx]);

  const viewLegendItems = useMemo(() => legendItems(viewMode), [viewMode]);

  useEffect(() => {
    if (!stageHostRef.current) {
      return;
    }

    const updateSize = () => {
      const rect = stageHostRef.current.getBoundingClientRect();
      const usableWidth = Math.max(24, rect.width - edgeBleedPx * 2);
      const usableHeight = Math.max(24, rect.height - edgeBleedPx * 2);
      const gridOverheadX = gridPadPx * 2 + Math.max(0, cols - 1) * tileGapPx;
      const gridOverheadY = gridPadPx * 2 + Math.max(0, rows - 1) * tileGapPx;
      const maxCellByWidth = (usableWidth - gridOverheadX) / cols;
      const maxCellByHeight = (usableHeight - gridOverheadY) / rows;
      const next = Math.max(1, Math.min(maxCellByWidth, maxCellByHeight));
      const rounded = Math.round(next * 100) / 100;
      setCellSize((current) => (Math.abs(current - rounded) < 0.01 ? current : rounded));
    };

    updateSize();

    const observer = new ResizeObserver(() => {
      updateSize();
    });
    observer.observe(stageHostRef.current);

    return () => {
      observer.disconnect();
    };
  }, [cols, rows]);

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

  const handleBackgroundClick = (event) => {
    if (event.target?.closest('.atlas-tile')) {
      return;
    }
    hideTooltip();
    onBackgroundClick?.();
  };

  const showTooltip = (event, tile, concept, metricRow, prevalence) => {
    if (!concept || tile.isEmpty) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const position = clampTooltipPosition(rect);
    const summary = metricSummary(viewMode, metricRow);
    setTooltip({
      x: position.x,
      y: position.y,
      pt: concept.pt,
      conceptId: concept.concept_id,
      rarity: rarityLabel(prevalence),
      metricLabel: summary.label,
      metricValue: summary.value
    });
  };

  if (!orderedTiles.length) {
    return <div className="atlas-empty">No tiles generated.</div>;
  }

  return (
    <div className="atlas-grid-wrapper">
      <section className="atlas-color-guide" aria-label={`${viewMode} map color guide`}>
        <div className="atlas-color-guide-header">
          <div className="atlas-color-guide-title-wrap">
            <h2 className="atlas-color-guide-title">Map Color Guide</h2>
            <p className="atlas-color-guide-description">{colorGuideText(viewMode)}</p>
          </div>
          <div className="atlas-color-guide-mode">View: {viewMode}</div>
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

      <div className="atlas-grid-host" ref={stageHostRef} onClick={handleBackgroundClick}>
        <div
          className="atlas-grid-stage"
          style={{ width: `${stageSize.width}px`, height: `${stageSize.height}px` }}
          onClick={handleBackgroundClick}
        >
          <div
            className="atlas-grid"
            style={{
              gridTemplateColumns: `repeat(${cols}, ${cellSize}px)`,
              gridTemplateRows: `repeat(${rows}, ${cellSize}px)`,
              gap: `${tileGapPx}px`,
              padding: `${gridPadPx}px`
            }}
          >
            {tileRenderData.map(({ tile, concept, metricRow, prevalence, backgroundColor }) => {

              const isInteractive = !tile.isEmpty && Boolean(tile.concept_id);
              const isSelected = Boolean(tile.concept_id) && tile.id === selectedTileId;
              const isFlashing = tile.id === flashingTileId;
              const baseBorderColor = tile.placeholder ? '#edf1f6' : '#cfd8e2';
              const showCellLabel = Boolean(tile.cell_label) && !tile.placeholder && cellSize >= 24;
              const borderRadius = Math.max(2, Math.min(6, Math.round(cellSize * 0.18)));

              return (
                <div
                  key={tile.id}
                  ref={(node) => {
                    if (node) {
                      tileRefs.current.set(tile.id, node);
                    } else {
                      tileRefs.current.delete(tile.id);
                    }
                  }}
                  className={`atlas-tile${isInteractive ? ' interactive' : ' empty'}${tile.placeholder ? ' placeholder' : ''}${isSelected ? ' selected' : ''}${isFlashing ? ' flash' : ''}`}
                  style={{
                    gridColumnStart: tile.x + 1,
                    gridRowStart: tile.y + 1,
                    backgroundColor,
                    borderStyle: 'solid',
                    borderWidth: '1px',
                    borderColor: baseBorderColor,
                    borderRadius: `${borderRadius}px`,
                    opacity: tile.placeholder ? 0.95 : 1
                  }}
                  role={isInteractive ? 'button' : undefined}
                  tabIndex={isInteractive ? 0 : -1}
                  onClick={() => {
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
                  aria-label={`${concept?.pt ?? 'Empty cell'} at row ${tile.y + 1}, column ${tile.x + 1}`}
                >
                  {showCellLabel ? (
                    <span className="atlas-cell-label" title={tile.cell_label_full || tile.cell_label}>
                      {tile.cell_label}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>

          {showGroupBorders && groupLabels.length ? (
            <div className="atlas-group-label-layer" aria-hidden="true">
              {groupLabels.map((group) => {
                const left = gridPadPx + group.x * (cellSize + tileGapPx) + 2;
                const top = gridPadPx + group.y * (cellSize + tileGapPx) + 2;
                return (
                  <div
                    key={group.id}
                    className="atlas-group-label"
                    style={{
                      left: `${left}px`,
                      top: `${top}px`
                    }}
                    title={group.label}
                  >
                    {group.label}
                  </div>
                );
              })}
            </div>
          ) : null}

          {showGroupBorders && groupBorderSegments.length ? (
            <div className="atlas-group-border-layer" aria-hidden="true">
              <svg
                className="atlas-group-border-svg"
                width={stageSize.width}
                height={stageSize.height}
                viewBox={`0 0 ${stageSize.width} ${stageSize.height}`}
              >
                {groupBorderSegments.map((segment) => (
                  <line
                    key={segment.id}
                    x1={segment.x1}
                    y1={segment.y1}
                    x2={segment.x2}
                    y2={segment.y2}
                    stroke={segment.stroke}
                    strokeWidth={segment.strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
              </svg>
            </div>
          ) : null}

          {outlines.length ? (
            <div className="atlas-outlines-layer" aria-hidden="true">
              {outlines.map((outline) => {
                const left = gridPadPx + outline.x * (cellSize + tileGapPx);
                const top = gridPadPx + outline.y * (cellSize + tileGapPx);
                const width = outline.width * cellSize + Math.max(0, outline.width - 1) * tileGapPx;
                const height = outline.height * cellSize + Math.max(0, outline.height - 1) * tileGapPx;
                return (
                  <div
                    key={outline.id}
                    className={`atlas-outline ${outline.kind || 'group'}`}
                    style={{
                      left: `${left}px`,
                      top: `${top}px`,
                      width: `${width}px`,
                      height: `${height}px`
                    }}
                  >
                    {outline.label ? <span className="atlas-outline-label">{outline.label}</span> : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      {tooltip ? (
        <div className="atlas-tooltip" style={{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }}>
          <div className="atlas-tooltip-title">{tooltip.pt}</div>
          <div className="atlas-tooltip-line">Code: {tooltip.conceptId}</div>
          <div className="atlas-tooltip-line">Rarity: {tooltip.rarity}</div>
          <div className="atlas-tooltip-line">{tooltip.metricLabel}: {tooltip.metricValue}</div>
        </div>
      ) : null}
    </div>
  );
}

const MemoizedAtlasGrid = memo(AtlasGrid);
MemoizedAtlasGrid.displayName = 'AtlasGrid';

export default MemoizedAtlasGrid;
