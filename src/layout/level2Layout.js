import {
  buildHeadingLabel,
  rarityBandForPrevalence,
  rarityWeightForPrevalence
} from './atlasLayout.js';

const MODELCARD_LEVEL2_WIDTH = 1000;
const MODELCARD_LEVEL2_HEIGHT = 1000;
const MODELCARD_LEVEL2_CENTER_X = MODELCARD_LEVEL2_WIDTH / 2;
const MODELCARD_LEVEL2_CENTER_Y = MODELCARD_LEVEL2_HEIGHT / 2;
const MODELCARD_LEVEL2_INNER_RADIUS = 108;
const MODELCARD_LEVEL2_OUTER_RADIUS = 390;
const MODELCARD_LEVEL2_GROUP_MIN_ITEMS = 8;
const MODELCARD_LEVEL2_GROUP_MIN_SHARE = 0.03;
const MODELCARD_LEVEL2_BUBBLE_GAP = 0.5;
const MODELCARD_LEVEL2_TARGET_FILL = 0.58;
const MODELCARD_LEVEL2_RARITY_FACTORS = Object.freeze({
  1: 0.58,
  2: 0.76,
  3: 0.96,
  4: 1.22,
  5: 1.55
});

function compactCondition(condition) {
  return {
    concept_id: condition.concept_id,
    prevalence_score: condition.prevalence_score,
    sort_order: condition.sort_order
  };
}

function sortConditionsByRarity(a, b) {
  const rarityDelta = rarityWeightForPrevalence(b?.prevalence_score)
    - rarityWeightForPrevalence(a?.prevalence_score);
  if (rarityDelta !== 0) {
    return rarityDelta;
  }
  if (a?.prevalence_score !== b?.prevalence_score) {
    return (b?.prevalence_score ?? 0) - (a?.prevalence_score ?? 0);
  }
  return String(a?.concept_id || '').localeCompare(String(b?.concept_id || ''));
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

function circlePoint(radius, angle) {
  return {
    x: MODELCARD_LEVEL2_CENTER_X + Math.sin(angle) * radius,
    y: MODELCARD_LEVEL2_CENTER_Y - Math.cos(angle) * radius
  };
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
      items: [...(block.items || [])].sort(sortConditionsByRarity),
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
      items: merged
        .flatMap((run) => run.items)
        .sort(sortConditionsByRarity),
      sourceBlockIds: merged.flatMap((run) => run.sourceBlockIds)
    }
  ];
}

function estimateBubbleBaseRadius(runs) {
  const bandArea = Math.PI
    * (MODELCARD_LEVEL2_OUTER_RADIUS ** 2 - MODELCARD_LEVEL2_INNER_RADIUS ** 2);
  const areaUnits = runs.reduce(
    (sum, run) => sum + run.items.reduce((runSum, item) => {
      const factor = MODELCARD_LEVEL2_RARITY_FACTORS[rarityWeightForPrevalence(item?.prevalence_score)];
      return runSum + factor ** 2;
    }, 0),
    0
  );
  return Math.min(
    24,
    Math.max(3, Math.sqrt((bandArea * MODELCARD_LEVEL2_TARGET_FILL) / (Math.PI * Math.max(1, areaUnits))))
  );
}

function packCircleSectorCollision(startAngle, endAngle, items, radiusForItem) {
  if (!items.length) {
    return [];
  }

  const entries = items.map((item) => ({
    item,
    r: radiusForItem(item)
  }));
  const maximumBubbleRadius = Math.max(...entries.map((entry) => entry.r));
  const cellSize = maximumBubbleRadius * 2 + MODELCARD_LEVEL2_BUBBLE_GAP;
  const midAngle = startAngle + (endAngle - startAngle) / 2;
  const grid = new Map();
  const seats = [];
  const gridKey = (x, y) => `${x}:${y}`;

  const collides = (candidate, bubbleRadius) => {
    const cellX = Math.floor(candidate.x / cellSize);
    const cellY = Math.floor(candidate.y / cellSize);
    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        const neighbors = grid.get(gridKey(cellX + offsetX, cellY + offsetY)) || [];
        for (let index = 0; index < neighbors.length; index += 1) {
          const neighbor = neighbors[index];
          if (
            Math.hypot(candidate.x - neighbor.x, candidate.y - neighbor.y)
            < bubbleRadius + neighbor.r + MODELCARD_LEVEL2_BUBBLE_GAP
          ) {
            return true;
          }
        }
      }
    }
    return false;
  };

  for (let itemIndex = 0; itemIndex < entries.length; itemIndex += 1) {
    const entry = entries[itemIndex];
    const clearance = entry.r + MODELCARD_LEVEL2_BUBBLE_GAP / 2;
    const innerRadius = MODELCARD_LEVEL2_INNER_RADIUS + clearance;
    const outerRadius = MODELCARD_LEVEL2_OUTER_RADIUS - clearance;
    const radialStep = Math.max(1.1, Math.min(2.6, entry.r * 0.5));
    const arcStep = Math.max(1.1, Math.min(2.6, entry.r * 0.5));
    let selected = null;

    for (let radius = innerRadius; radius <= outerRadius && !selected; radius += radialStep) {
      const angularMargin = Math.asin(Math.min(0.96, clearance / radius));
      const minimumAngle = startAngle + angularMargin;
      const maximumAngle = endAngle - angularMargin;
      if (maximumAngle <= minimumAngle) {
        continue;
      }
      const angleStep = arcStep / radius;
      const maximumOffset = Math.ceil((maximumAngle - minimumAngle) / (2 * angleStep));

      for (let offset = 0; offset <= maximumOffset && !selected; offset += 1) {
        const angles = offset === 0
          ? [midAngle]
          : [midAngle - offset * angleStep, midAngle + offset * angleStep];
        for (let angleIndex = 0; angleIndex < angles.length; angleIndex += 1) {
          const angle = angles[angleIndex];
          if (angle < minimumAngle || angle > maximumAngle) {
            continue;
          }
          const point = circlePoint(radius, angle);
          if (!collides(point, entry.r)) {
            selected = { ...point, angle, radius, r: entry.r };
            break;
          }
        }
      }
    }

    if (!selected) {
      return null;
    }

    seats.push(selected);
    const cellX = Math.floor(selected.x / cellSize);
    const cellY = Math.floor(selected.y / cellSize);
    const key = gridKey(cellX, cellY);
    const cell = grid.get(key) || [];
    cell.push(selected);
    grid.set(key, cell);
  }

  return seats;
}

function packCircleSector(startAngle, endAngle, items, radiusForItem) {
  return packCircleSectorCollision(startAngle, endAngle, items, radiusForItem);
}

function reverseMinimumSectorAngles(runs, radiusForItem) {
  const fullCircle = Math.PI * 2;
  const baseMinimum = fullCircle * MODELCARD_LEVEL2_GROUP_MIN_SHARE;
  const angles = runs.map((run) => {
    const centerBubbleRadius = Math.max(...run.items.map(radiusForItem));
    const centerRadius = MODELCARD_LEVEL2_INNER_RADIUS + centerBubbleRadius + MODELCARD_LEVEL2_BUBBLE_GAP / 2;
    const bubbleSpan = 2 * Math.asin(Math.min(
      0.96,
      (centerBubbleRadius + MODELCARD_LEVEL2_BUBBLE_GAP / 2) / centerRadius
    ));
    return Math.max(baseMinimum, bubbleSpan * 1.08);
  });
  const total = angles.reduce((sum, angle) => sum + angle, 0);
  if (total <= fullCircle * 0.92) {
    return angles;
  }
  const scale = (fullCircle * 0.92) / total;
  return angles.map((angle) => angle * scale);
}

function packCircleRuns(runs) {
  const fullCircle = Math.PI * 2;
  const radiusEstimate = estimateBubbleBaseRadius(runs);
  const radiusScales = [1, 0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 0.58, 0.52, 0.46, 0.4, 0.34, 0.28, 0.22, 0.18];

  for (let radiusIndex = 0; radiusIndex < radiusScales.length; radiusIndex += 1) {
    const bubbleBaseRadius = radiusEstimate * radiusScales[radiusIndex];
    const radiusForItem = (item) => bubbleBaseRadius
      * MODELCARD_LEVEL2_RARITY_FACTORS[rarityWeightForPrevalence(item?.prevalence_score)];
    const runAreaWeights = runs.map((run) => run.items.reduce(
      (sum, item) => sum + Math.PI * radiusForItem(item) ** 2,
      0
    ));
    const totalAreaWeight = runAreaWeights.reduce((sum, value) => sum + value, 0);
    const minimumAngles = reverseMinimumSectorAngles(runs, radiusForItem);
    const minimumTotal = minimumAngles.reduce((sum, angle) => sum + angle, 0);
    const remainingAngle = Math.max(0, fullCircle - minimumTotal);
    const sectorAngles = minimumAngles.map((minimumAngle, index) =>
      minimumAngle + remainingAngle * (runAreaWeights[index] / Math.max(1, totalAreaWeight))
    );
    const packedRuns = [];
    let currentAngle = 0;
    let failed = false;

    for (let runIndex = 0; runIndex < runs.length; runIndex += 1) {
      const run = runs[runIndex];
      const startAngle = currentAngle;
      currentAngle += sectorAngles[runIndex];
      const endAngle = runIndex === runs.length - 1 ? fullCircle : currentAngle;
      const seats = packCircleSector(
        startAngle,
        endAngle,
        run.items,
        radiusForItem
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
      return { packedRuns };
    }
  }

  return { packedRuns: [] };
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
      kind: 'circle-chapter',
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

  const { packedRuns } = packCircleRuns(runs);
  if (!packedRuns.length) {
    throw new Error(`Unable to pack chapter ${chapterId} into the modelcard circle`);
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
      textRadius: MODELCARD_LEVEL2_OUTER_RADIUS + 28,
      count: run.items.length,
      source_block_ids: run.sourceBlockIds
    });

    run.items.forEach((item, index) => {
      const seat = run.seats[index];
      tiles.push({
        level: 1,
        x: seat.x,
        y: seat.y,
        r: seat.r,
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
    kind: 'circle-chapter',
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
        id: `CIRCLE-${chapterId}`,
        concept_id: chapterId,
        label: chapter || specialty || chapterId,
        chapter_no: chapterNo,
        centerX: MODELCARD_LEVEL2_CENTER_X,
        centerY: MODELCARD_LEVEL2_CENTER_Y,
        innerRadius: MODELCARD_LEVEL2_INNER_RADIUS,
        outerRadius: MODELCARD_LEVEL2_OUTER_RADIUS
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
  const blocks = Array.isArray(payload?.blocks) ? payload.blocks : [];
  return buildModelcardLevel2Model({
    chapterId,
    chapterNo,
    chapter,
    specialty,
    blocks
  });
}
