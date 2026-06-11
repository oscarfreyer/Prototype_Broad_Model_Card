import {
  buildHeadingLabel,
  layoutRunsBalanced,
  layoutRunsByRadialSectors,
  rarityBandForPrevalence,
  rarityWeightForPrevalence,
  redistributePlacementsByCenter,
  sortConditionsByPrevalence,
  sortConditionsByRarityCommonFirst,
  sortRunsByAveragePrevalence
} from './atlasLayout.js';

const GROUPED_LEVEL2_HIGH_FIDELITY_CHAPTERS = new Set(['01', '06', '08', '09', '13', '14']);
const GROUPED_LEVEL2_FAST_ITERATIONS = 88;
const GROUPED_LEVEL2_HIGH_FIDELITY_ITERATIONS = 120;
const MODELCARD_LEVEL2_WIDTH = 1000;
const MODELCARD_LEVEL2_HEIGHT = 690;
const MODELCARD_LEVEL2_CENTER_X = MODELCARD_LEVEL2_WIDTH / 2;
const MODELCARD_LEVEL2_BASE_Y = 555;
const MODELCARD_LEVEL2_INNER_RADIUS = 96;
const MODELCARD_LEVEL2_OUTER_RADIUS = 445;
const MODELCARD_LEVEL2_GROUP_MIN_ITEMS = 8;
const MODELCARD_LEVEL2_GROUP_MIN_SHARE = 0.03;
const MODELCARD_LEVEL2_BUBBLE_GAP = 1.6;

function compactCondition(condition) {
  return {
    concept_id: condition.concept_id,
    prevalence_score: condition.prevalence_score,
    sort_order: condition.sort_order
  };
}

export function makeLevel2LayoutKey(chapterId, layoutMode) {
  if (!chapterId) {
    return '';
  }
  return `${layoutMode}::${chapterId}`;
}

export function createLevel2LayoutPayload({
  chapterId,
  chapterConcept,
  blocks,
  allConditionsByBlockId,
  layoutMode
}) {
  return {
    chapterId,
    chapterNo: String(chapterConcept?.chapter_no || '').padStart(2, '0'),
    chapter: chapterConcept?.chapter ?? chapterConcept?.specialty ?? null,
    specialty: chapterConcept?.specialty ?? null,
    layoutMode,
    blocks: (blocks || []).map((blockConcept) => ({
      concept_id: blockConcept.concept_id,
      pt: blockConcept.pt,
      items: (allConditionsByBlockId[blockConcept.concept_id] || []).map(compactCondition)
    }))
  };
}

function semicirclePoint(radius, angle) {
  return {
    x: MODELCARD_LEVEL2_CENTER_X + Math.sin(angle) * radius,
    y: MODELCARD_LEVEL2_BASE_Y - Math.cos(angle) * radius
  };
}

function halton(index, base) {
  let fraction = 1;
  let result = 0;
  let value = index;

  while (value > 0) {
    fraction /= base;
    result += fraction * (value % base);
    value = Math.floor(value / base);
  }

  return result;
}

function mergeSmallSubchapters(blocks, totalItems, chapterId) {
  const minimumItems = Math.max(
    MODELCARD_LEVEL2_GROUP_MIN_ITEMS,
    Math.ceil(totalItems * MODELCARD_LEVEL2_GROUP_MIN_SHARE)
  );
  const runs = blocks
    .map((block) => ({
      id: block.concept_id,
      label: buildHeadingLabel(block.pt),
      labelFull: block.pt,
      items: [...(block.items || [])].sort(sortConditionsByRarityCommonFirst),
      sourceBlockIds: [block.concept_id]
    }))
    .filter((run) => run.items.length > 0);
  const retained = runs.filter((run) => run.items.length >= minimumItems);
  const merged = runs.filter((run) => run.items.length < minimumItems);

  if (!merged.length) {
    return runs;
  }

  return [
    ...retained,
    {
      id: `OTHER-${chapterId}`,
      label: 'Other',
      labelFull: 'Other subchapters',
      items: merged.flatMap((run) => run.items).sort(sortConditionsByRarityCommonFirst),
      sourceBlockIds: merged.flatMap((run) => run.sourceBlockIds)
    }
  ];
}

function estimateBubbleRadius(itemCount) {
  if (itemCount <= 0) {
    return 5;
  }

  const bandArea = (Math.PI / 2)
    * (MODELCARD_LEVEL2_OUTER_RADIUS ** 2 - MODELCARD_LEVEL2_INNER_RADIUS ** 2);
  const targetFill = 0.4;
  return Math.min(11, Math.max(2.4, Math.sqrt((bandArea * targetFill) / (itemCount * Math.PI))));
}

function packSemicircleSector(startAngle, endAngle, itemCount, bubbleRadius, seedOffset) {
  if (itemCount <= 0) {
    return [];
  }

  const clearance = bubbleRadius + MODELCARD_LEVEL2_BUBBLE_GAP / 2;
  const innerRadius = MODELCARD_LEVEL2_INNER_RADIUS + clearance;
  const outerRadius = MODELCARD_LEVEL2_OUTER_RADIUS - clearance;
  const minimumDistance = bubbleRadius * 2 + MODELCARD_LEVEL2_BUBBLE_GAP;
  const cellSize = minimumDistance;
  const grid = new Map();
  const seats = [];
  const candidateLimit = Math.max(1200, itemCount * 72);
  const midAngle = startAngle + (endAngle - startAngle) / 2;

  const gridKey = (x, y) => `${x}:${y}`;
  const hasCollision = (x, y) => {
    const cellX = Math.floor(x / cellSize);
    const cellY = Math.floor(y / cellSize);
    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        const candidates = grid.get(gridKey(cellX + offsetX, cellY + offsetY)) || [];
        for (let index = 0; index < candidates.length; index += 1) {
          const candidate = candidates[index];
          if (Math.hypot(candidate.x - x, candidate.y - y) < minimumDistance) {
            return true;
          }
        }
      }
    }
    return false;
  };

  for (let candidateIndex = 1; candidateIndex <= candidateLimit && seats.length < itemCount; candidateIndex += 1) {
    const sequenceIndex = candidateIndex + seedOffset;
    const radius = Math.sqrt(
      innerRadius ** 2 + halton(sequenceIndex, 2) * (outerRadius ** 2 - innerRadius ** 2)
    );
    const angularMargin = Math.asin(Math.min(0.96, clearance / radius));
    const usableStart = startAngle + angularMargin;
    const usableEnd = endAngle - angularMargin;
    if (usableEnd <= usableStart) {
      continue;
    }

    const angle = usableStart + halton(sequenceIndex, 3) * (usableEnd - usableStart);
    const point = semicirclePoint(radius, angle);
    if (hasCollision(point.x, point.y)) {
      continue;
    }

    const seat = {
      ...point,
      angle,
      radius,
      centerDistance: Math.abs(angle - midAngle)
    };
    seats.push(seat);
    const cellX = Math.floor(point.x / cellSize);
    const cellY = Math.floor(point.y / cellSize);
    const key = gridKey(cellX, cellY);
    const cell = grid.get(key) || [];
    cell.push(seat);
    grid.set(key, cell);
  }

  if (seats.length < itemCount) {
    return null;
  }

  return seats.sort((a, b) => {
    if (a.radius !== b.radius) {
      return a.radius - b.radius;
    }
    if (a.centerDistance !== b.centerDistance) {
      return a.centerDistance - b.centerDistance;
    }
    return a.angle - b.angle;
  });
}

function packSemicircleRuns(runs, totalItems) {
  const radiusEstimate = estimateBubbleRadius(totalItems);
  const radiusScales = [1, 0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 0.58, 0.52, 0.46, 0.4];
  const minimumSectorWeight = Math.max(
    MODELCARD_LEVEL2_GROUP_MIN_ITEMS,
    Math.ceil(totalItems * MODELCARD_LEVEL2_GROUP_MIN_SHARE)
  );
  const totalSectorWeight = runs.reduce(
    (sum, run) => sum + Math.max(run.items.length, minimumSectorWeight),
    0
  );

  for (let radiusIndex = 0; radiusIndex < radiusScales.length; radiusIndex += 1) {
    const bubbleRadius = radiusEstimate * radiusScales[radiusIndex];
    const packedRuns = [];
    let cumulative = 0;
    let failed = false;

    for (let runIndex = 0; runIndex < runs.length; runIndex += 1) {
      const run = runs[runIndex];
      const sectorWeight = Math.max(run.items.length, minimumSectorWeight);
      const startAngle = -Math.PI / 2 + (cumulative / totalSectorWeight) * Math.PI;
      cumulative += sectorWeight;
      const endAngle = -Math.PI / 2 + (cumulative / totalSectorWeight) * Math.PI;
      const seats = packSemicircleSector(
        startAngle,
        endAngle,
        run.items.length,
        bubbleRadius,
        97 * (runIndex + 1)
      );
      if (!seats) {
        failed = true;
        break;
      }
      packedRuns.push({
        ...run,
        startAngle,
        endAngle,
        seats
      });
    }

    if (!failed) {
      return { bubbleRadius, packedRuns };
    }
  }

  return { bubbleRadius: 1.5, packedRuns: [] };
}

function buildModelcardLevel2Model({
  chapterId,
  chapterNo,
  chapter,
  specialty,
  blocks
}) {
  const totalItems = blocks.reduce((sum, block) => sum + (block.items || []).length, 0);
  const runs = mergeSmallSubchapters(blocks, totalItems, chapterId);
  const tiles = [];
  const separators = [];
  const groups = [];

  if (!totalItems) {
    return {
      kind: 'semicircle-chapter',
      chapterId,
      chapterNo,
      chapter,
      specialty,
      tiles,
      nodes: tiles,
      groups,
      separators,
      regions: [],
      width: MODELCARD_LEVEL2_WIDTH,
      height: MODELCARD_LEVEL2_HEIGHT,
      cols: 1,
      rows: 1,
      outlines: []
    };
  }

  const { bubbleRadius, packedRuns } = packSemicircleRuns(runs, totalItems);
  if (!packedRuns.length) {
    throw new Error(`Unable to pack chapter ${chapterId} into the modelcard semicircle`);
  }

  packedRuns.forEach((run, runIndex) => {
    if (runIndex > 0) {
      separators.push({
        id: `SEP-${run.id}`,
        angle: run.startAngle,
        innerRadius: MODELCARD_LEVEL2_INNER_RADIUS,
        outerRadius: MODELCARD_LEVEL2_OUTER_RADIUS
      });
    }

    groups.push({
      id: run.id,
      label: run.label,
      label_full: run.labelFull,
      startAngle: run.startAngle,
      endAngle: run.endAngle,
      textRadius: MODELCARD_LEVEL2_OUTER_RADIUS + 20,
      count: run.items.length,
      source_block_ids: run.sourceBlockIds
    });

    run.items.forEach((item, index) => {
      const seat = run.seats[index];
      tiles.push({
        level: 1,
        x: seat.x,
        y: seat.y,
        r: bubbleRadius,
        concept_id: item?.concept_id || null,
        chapter,
        specialty,
        isEmpty: !item,
        placeholder: false,
        id: item ? `LV2-${item.concept_id}` : `LV2-EMPTY-MODELCARD-${run.id}-${index}`,
        frame_group_id: run.id,
        frame_kind: 'group',
        group_label: run.label || null,
        packed_radius: seat.radius,
        packed_angle: seat.angle,
        prevalence_score: item?.prevalence_score,
        rarity_band: rarityBandForPrevalence(item?.prevalence_score),
        rarity_weight: rarityWeightForPrevalence(item?.prevalence_score)
      });
    });
  });

  return {
    kind: 'semicircle-chapter',
    chapterId,
    chapterNo,
    chapter,
    specialty,
    tiles,
    nodes: tiles,
    groups,
    separators,
    regions: [
      {
        id: `SEMICIRCLE-${chapterId}`,
        concept_id: chapterId,
        label: chapter || specialty || chapterId,
        chapter_no: chapterNo,
        centerX: MODELCARD_LEVEL2_CENTER_X,
        baseY: MODELCARD_LEVEL2_BASE_Y,
        innerRadius: MODELCARD_LEVEL2_INNER_RADIUS,
        outerRadius: MODELCARD_LEVEL2_OUTER_RADIUS,
        scaleY: MODELCARD_LEVEL2_BASE_Y + 50
      }
    ],
    width: MODELCARD_LEVEL2_WIDTH,
    height: MODELCARD_LEVEL2_HEIGHT,
    cols: 1,
    rows: 1,
    outlines: []
  };
}

export function buildLevel2ModelFromPayload(payload) {
  const chapterId = payload?.chapterId || null;
  const chapterNo = String(payload?.chapterNo || '').padStart(2, '0');
  const chapter = payload?.chapter ?? null;
  const specialty = payload?.specialty ?? null;
  const layoutMode = payload?.layoutMode || 'Grouped';
  const blocks = Array.isArray(payload?.blocks) ? payload.blocks : [];
  const isPrevalenceMatrix = layoutMode === 'Prevalence';

  let tiles = [];
  let cols = 1;
  let rows = 1;

  if (isPrevalenceMatrix) {
    const runs = blocks
      .map((block) => ({
        groupId: block.concept_id,
        frameKind: 'group',
        chapter,
        specialty,
        groupLabel: buildHeadingLabel(block.pt),
        items: [...(block.items || [])].sort(sortConditionsByPrevalence)
      }))
      .filter((run) => run.items.length > 0);
    runs.sort((a, b) => sortRunsByAveragePrevalence(a, b));

    const layout = layoutRunsByRadialSectors(runs, sortConditionsByPrevalence);
    tiles = layout.placements.map(({ run, item, x, y }, index) => ({
      level: 1,
      x,
      y,
      concept_id: item?.concept_id || null,
      chapter: run.chapter,
      specialty: run.specialty,
      isEmpty: !item,
      placeholder: false,
      id: item ? `LV2-${item.concept_id}` : `LV2-EMPTY-PREVALENCE-${index}`,
      frame_group_id: run.groupId,
      frame_kind: run.frameKind,
      group_label: run.groupLabel || null
    }));
    cols = Math.max(1, layout.cols);
    rows = Math.max(1, layout.rows);
  } else {
    if (layoutMode === 'Modelcard' || layoutMode === 'Packed modelcard' || layoutMode === 'Disease modelcard') {
      return buildModelcardLevel2Model({
        chapterId,
        chapterNo,
        chapter,
        specialty,
        blocks
      });
    }

    const optimizeIterations = GROUPED_LEVEL2_HIGH_FIDELITY_CHAPTERS.has(chapterNo)
      ? GROUPED_LEVEL2_HIGH_FIDELITY_ITERATIONS
      : GROUPED_LEVEL2_FAST_ITERATIONS;
    const runs = blocks.map((block) => ({
      groupId: block.concept_id,
      frameKind: 'group',
      chapter,
      specialty,
      groupLabel: buildHeadingLabel(block.pt),
      items: block.items || []
    }));
    const layout = layoutRunsBalanced(runs, { optimizeIterations });
    const placements = redistributePlacementsByCenter(layout.placements, sortConditionsByPrevalence);
    tiles = placements.map(({ run, item, x, y, isPlaceholder }, index) => ({
      level: 1,
      x,
      y,
      concept_id: item?.concept_id || null,
      chapter: run.chapter,
      specialty: run.specialty,
      isEmpty: !item,
      placeholder: Boolean(isPlaceholder),
      id: item ? `LV2-${item.concept_id}` : `LV2-EMPTY-${run.groupId}-${index}`,
      frame_group_id: run.groupId,
      frame_kind: run.frameKind,
      group_label: run.groupLabel || null
    }));
    cols = Math.max(1, layout.cols);
    rows = Math.max(1, layout.rows);
  }

  return {
    kind: 'grid',
    chapterId,
    tiles,
    cols,
    rows,
    outlines: []
  };
}
