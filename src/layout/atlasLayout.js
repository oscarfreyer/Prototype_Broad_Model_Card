import { LAYOUT_TUNING } from './layoutTuning.js';

const TARGET_LAYOUT_ASPECT = LAYOUT_TUNING.targetLayoutAspect;
const MODELCARD_STAGE_SIZE = 1000;
const MODELCARD_CENTER = MODELCARD_STAGE_SIZE / 2;
const MODELCARD_INNER_RADIUS = 108;
const MODELCARD_OUTER_RADIUS = 390;
const MODELCARD_BUBBLE_MIN_SCALE = 0.62;
const MODELCARD_BUBBLE_MAX_SCALE = 0.98;
const PACKED_MODELCARD_BUBBLE_GAP = 0.8;
const PACKED_MODELCARD_RADII = Object.freeze({
  1: 6,
  2: 8,
  3: 10,
  4: 12,
  5: 14
});
const DISEASE_MODELCARD_BUBBLE_GAP = 0.2;
const DISEASE_RARITY_RADII = Object.freeze({
  1: 2.7,
  2: 3.2,
  3: 3.7,
  4: 4.2,
  5: 5
});

function conceptOrder(concept) {
  if (!concept) {
    return Number.MAX_SAFE_INTEGER;
  }
  if (Number.isFinite(concept.sort_order)) {
    return concept.sort_order;
  }
  return Number.MAX_SAFE_INTEGER;
}

export function sortConcepts(a, b) {
  const orderDelta = conceptOrder(a) - conceptOrder(b);
  if (orderDelta !== 0) {
    return orderDelta;
  }
  return String(a?.concept_id || '').localeCompare(String(b?.concept_id || ''));
}

export function sortConditionsByPrevalence(a, b) {
  if (a.prevalence_score !== b.prevalence_score) {
    return b.prevalence_score - a.prevalence_score;
  }
  return sortConcepts(a, b);
}

export function rarityWeightForPrevalence(prevalence) {
  if (!Number.isFinite(prevalence)) {
    return 1;
  }
  if (prevalence >= 0.6) {
    return 5;
  }
  if (prevalence >= 0.35) {
    return 4;
  }
  if (prevalence >= 0.18) {
    return 3;
  }
  if (prevalence >= 0.08) {
    return 2;
  }
  return 1;
}

export function rarityBandForPrevalence(prevalence) {
  const labels = ['Very rare', 'Rare', 'Uncommon', 'Common', 'Very common'];
  return labels[rarityWeightForPrevalence(prevalence) - 1];
}

export function sortConditionsByRarityCommonFirst(a, b) {
  const weightDelta = rarityWeightForPrevalence(b?.prevalence_score)
    - rarityWeightForPrevalence(a?.prevalence_score);
  if (weightDelta !== 0) {
    return weightDelta;
  }
  return sortConditionsByPrevalence(a, b);
}

export function sortConditionsByName(a, b) {
  const nameDelta = String(a?.pt || '').localeCompare(String(b?.pt || ''));
  if (nameDelta !== 0) {
    return nameDelta;
  }
  return sortConcepts(a, b);
}

export function conceptDepthInKind(concept) {
  const depth = Number(concept?.depth_in_kind);
  return Number.isFinite(depth) && depth > 0 ? depth : 1;
}

function prevalenceForConcept(concept, conceptPrevalenceById) {
  if (!concept) {
    return Number.NEGATIVE_INFINITY;
  }
  const mapped = conceptPrevalenceById?.[concept.concept_id];
  if (Number.isFinite(mapped)) {
    return mapped;
  }
  if (Number.isFinite(concept.prevalence_score)) {
    return concept.prevalence_score;
  }
  return Number.NEGATIVE_INFINITY;
}

function sortConceptsByPrevalence(a, b, conceptPrevalenceById) {
  const prevalenceDelta = prevalenceForConcept(b, conceptPrevalenceById) - prevalenceForConcept(a, conceptPrevalenceById);
  if (prevalenceDelta !== 0) {
    return prevalenceDelta;
  }
  return sortConcepts(a, b);
}

function runAveragePrevalence(run, conceptPrevalenceById) {
  const items = run?.items || [];
  let sum = 0;
  let count = 0;

  items.forEach((item) => {
    const prevalence = conceptPrevalenceById
      ? prevalenceForConcept(item, conceptPrevalenceById)
      : Number.isFinite(item?.prevalence_score)
        ? item.prevalence_score
        : Number.NEGATIVE_INFINITY;
    if (!Number.isFinite(prevalence)) {
      return;
    }
    sum += prevalence;
    count += 1;
  });

  return count ? sum / count : Number.NEGATIVE_INFINITY;
}

export function sortRunsByAveragePrevalence(a, b, conceptPrevalenceById) {
  const prevalenceDelta = runAveragePrevalence(b, conceptPrevalenceById) - runAveragePrevalence(a, conceptPrevalenceById);
  if (prevalenceDelta !== 0) {
    return prevalenceDelta;
  }
  return String(a?.groupId || '').localeCompare(String(b?.groupId || ''));
}

function chapterNoValue(concept) {
  const text = String(concept?.chapter_no || concept?.icd11_code || '').trim();
  const parsed = Number.parseInt(text, 10);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

export function sortChapterConcepts(a, b) {
  const chapterDelta = chapterNoValue(a) - chapterNoValue(b);
  if (chapterDelta !== 0) {
    return chapterDelta;
  }
  return sortConcepts(a, b);
}

const HEADING_STOP_WORDS = new Set(['of', 'the', 'or', 'and', 'to', 'for', 'in', 'on', 'at', 'with', 'without', 'from', 'by']);
const HEADING_GENERIC_WORDS = new Set([
  'disease',
  'diseases',
  'disorder',
  'disorders',
  'condition',
  'conditions',
  'system',
  'systems',
  'process',
  'processes',
  'origin'
]);
const HEADING_LEADING_DROP_WORDS = new Set(['certain', 'other', 'predominantly']);

function toHeadingCase(token) {
  return token
    .split('-')
    .map((part) => (part ? `${part[0].toUpperCase()}${part.slice(1).toLowerCase()}` : part))
    .join('-');
}

function headingWords(value, stripLeadingChapterNumber = false) {
  let text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) {
    return [];
  }

  if (stripLeadingChapterNumber) {
    text = text.replace(/^\d+\s+/, '');
  }

  return text
    .split(/\s+/)
    .map((word) => word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9-]+$/g, ''))
    .filter(Boolean);
}

export function buildHeadingLabel(value, { stripLeadingChapterNumber = false } = {}) {
  const sourceWords = headingWords(value, stripLeadingChapterNumber);
  if (!sourceWords.length) {
    return '';
  }

  const compactWords = sourceWords.filter((word) => {
    const lower = word.toLowerCase();
    return !HEADING_STOP_WORDS.has(lower) && !HEADING_GENERIC_WORDS.has(lower);
  });

  const workingWords = (compactWords.length ? compactWords : sourceWords).slice();
  while (workingWords.length > 2 && HEADING_LEADING_DROP_WORDS.has(String(workingWords[0]).toLowerCase())) {
    workingWords.shift();
  }

  const pickedWords = workingWords.slice(0, 2).map(toHeadingCase);
  if (pickedWords.length) {
    return pickedWords.join(' ');
  }

  return sourceWords.slice(0, 2).map(toHeadingCase).join(' ');
}

function idealRunWidth(itemCount, cols) {
  if (itemCount <= 1) {
    return 1;
  }
  const preferred = Math.max(2, Math.round(Math.sqrt(itemCount)));
  return Math.min(cols, preferred);
}

function centerDistance(cell, centerX, centerY) {
  return (cell.x - centerX) ** 2 + (cell.y - centerY) ** 2;
}

function sortCellsByCenter(cells) {
  if (!cells.length) {
    return [];
  }

  const centerX = cells.reduce((sum, cell) => sum + cell.x, 0) / cells.length;
  const centerY = cells.reduce((sum, cell) => sum + cell.y, 0) / cells.length;

  return [...cells].sort((a, b) => {
    const distanceDelta = centerDistance(a, centerX, centerY) - centerDistance(b, centerX, centerY);
    if (distanceDelta !== 0) {
      return distanceDelta;
    }
    if (a.y !== b.y) {
      return a.y - b.y;
    }
    return a.x - b.x;
  });
}

function normalizeAngle(radians) {
  const tau = Math.PI * 2;
  return ((radians % tau) + tau) % tau;
}

function polarPoint(radius, angle, centerX = MODELCARD_CENTER, centerY = MODELCARD_CENTER) {
  return {
    x: centerX + Math.sin(angle) * radius,
    y: centerY - Math.cos(angle) * radius
  };
}

function angleFromTopClockwise(cell, centerX, centerY) {
  const dx = cell.x - centerX;
  const dy = cell.y - centerY;
  const raw = Math.atan2(dy, dx);
  return normalizeAngle(raw + Math.PI / 2);
}

function radialCellSet(cols, rows, itemCount) {
  const centerX = (cols - 1) / 2;
  const centerY = (rows - 1) / 2;
  const allCells = [];

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const dx = x - centerX;
      const dy = y - centerY;
      const distance = dx * dx + dy * dy;
      const angle = angleFromTopClockwise({ x, y }, centerX, centerY);
      allCells.push({ x, y, distance, angle });
    }
  }

  allCells.sort((a, b) => {
    if (a.distance !== b.distance) {
      return a.distance - b.distance;
    }
    if (a.angle !== b.angle) {
      return a.angle - b.angle;
    }
    if (a.y !== b.y) {
      return a.y - b.y;
    }
    return a.x - b.x;
  });

  return allCells.slice(0, Math.min(itemCount, allCells.length));
}

function sortCellsByRadiusThenAngle(cells) {
  return [...cells].sort((a, b) => {
    if (a.distance !== b.distance) {
      return a.distance - b.distance;
    }
    if (a.angle !== b.angle) {
      return a.angle - b.angle;
    }
    if (a.y !== b.y) {
      return a.y - b.y;
    }
    return a.x - b.x;
  });
}

function cellCoordKey(x, y) {
  return `${x},${y}`;
}

function angularDistance(a, b) {
  const tau = Math.PI * 2;
  const normalizedA = normalizeAngle(a);
  const normalizedB = normalizeAngle(b);
  const delta = Math.abs(normalizedA - normalizedB);
  return Math.min(delta, tau - delta);
}

function angleDistanceToRange(angle, start, end) {
  const normalizedAngle = normalizeAngle(angle);
  const normalizedStart = normalizeAngle(start);
  const normalizedEnd = normalizeAngle(end);

  if (normalizedStart <= normalizedEnd) {
    if (normalizedAngle >= normalizedStart && normalizedAngle <= normalizedEnd) {
      return 0;
    }
    return Math.min(angularDistance(normalizedAngle, normalizedStart), angularDistance(normalizedAngle, normalizedEnd));
  }

  if (normalizedAngle >= normalizedStart || normalizedAngle <= normalizedEnd) {
    return 0;
  }
  return Math.min(angularDistance(normalizedAngle, normalizedStart), angularDistance(normalizedAngle, normalizedEnd));
}

const ORTHOGONAL_NEIGHBORS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];

export function layoutRunsByRadialSectors(runs, itemComparator) {
  const prepared = runs
    .map((run, index) => ({
      ...run,
      _order: index
    }))
    .filter((run) => run.items.length > 0);

  const totalItems = prepared.reduce((sum, run) => sum + run.items.length, 0);
  if (!totalItems) {
    return { placements: [], cols: 1, rows: 1 };
  }

  const tau = Math.PI * 2;
  const angleWeight = 7.4;
  const rangeWeight = 16;
  const distanceWeight = 0.06;
  const sameGroupNeighborBonus = 1.7;

  const dims = clusterDimensions(totalItems);
  const radialCells = radialCellSet(dims.width, dims.height, totalItems);
  const unassignedByKey = new Map(
    radialCells.map((cell) => {
      const key = cellCoordKey(cell.x, cell.y);
      return [key, { ...cell, key }];
    })
  );
  const assignedGroupByKey = new Map();

  let cumulative = 0;
  const groupStates = prepared.map((run, index) => {
    const startAngle = (cumulative / totalItems) * tau;
    cumulative += run.items.length;
    const endAngle = Math.min(tau - 1e-6, (cumulative / totalItems) * tau);
    const midAngle = normalizeAngle(startAngle + (endAngle - startAngle) / 2);
    return {
      run,
      index,
      startAngle,
      endAngle,
      midAngle,
      remaining: run.items.length,
      cells: [],
      frontier: new Set()
    };
  });

  const sameGroupNeighborCount = (cell, groupIndex) => {
    let count = 0;
    ORTHOGONAL_NEIGHBORS.forEach(([dx, dy]) => {
      const key = cellCoordKey(cell.x + dx, cell.y + dy);
      if (assignedGroupByKey.get(key) === groupIndex) {
        count += 1;
      }
    });
    return count;
  };

  const candidateCost = (cell, group, sameNeighborCount = 0) => {
    const centerPenalty = cell.distance * distanceWeight;
    const anglePenalty = angularDistance(cell.angle, group.midAngle) * angleWeight;
    const rangePenalty = angleDistanceToRange(cell.angle, group.startAngle, group.endAngle) * rangeWeight;
    const connectivityBonus = sameNeighborCount * sameGroupNeighborBonus;
    return centerPenalty + anglePenalty + rangePenalty - connectivityBonus;
  };

  const chooseBestCell = (cells, group) => {
    let best = null;
    cells.forEach((cell) => {
      if (!cell) {
        return;
      }
      const neighborCount = sameGroupNeighborCount(cell, group.index);
      const score = candidateCost(cell, group, neighborCount);
      if (
        !best ||
        score < best.score - 1e-9 ||
        (Math.abs(score - best.score) <= 1e-9 && cell.distance < best.cell.distance) ||
        (Math.abs(score - best.score) <= 1e-9 && cell.distance === best.cell.distance && cell.angle < best.cell.angle)
      ) {
        best = {
          cell,
          score
        };
      }
    });
    return best?.cell || null;
  };

  const assignCellToGroup = (group, cell) => {
    if (!cell || group.remaining <= 0) {
      return false;
    }
    const key = cell.key || cellCoordKey(cell.x, cell.y);
    if (!unassignedByKey.has(key)) {
      return false;
    }

    unassignedByKey.delete(key);
    assignedGroupByKey.set(key, group.index);
    group.cells.push(cell);
    group.remaining -= 1;

    ORTHOGONAL_NEIGHBORS.forEach(([dx, dy]) => {
      const neighborKey = cellCoordKey(cell.x + dx, cell.y + dy);
      if (unassignedByKey.has(neighborKey)) {
        group.frontier.add(neighborKey);
      }
    });
    return true;
  };

  const pickFromFrontier = (group) => {
    const candidates = [];
    group.frontier.forEach((key) => {
      const cell = unassignedByKey.get(key);
      if (cell) {
        candidates.push(cell);
      }
    });
    return chooseBestCell(candidates, group);
  };

  const pickFromUnassigned = (group) => chooseBestCell(unassignedByKey.values(), group);

  groupStates.forEach((group) => {
    if (group.remaining <= 0) {
      return;
    }
    const seed = pickFromUnassigned(group);
    assignCellToGroup(group, seed);
  });

  let guard = totalItems * 4;
  while (unassignedByKey.size > 0 && guard > 0) {
    guard -= 1;
    let madeProgress = false;

    const activeGroups = groupStates
      .filter((group) => group.remaining > 0)
      .sort((a, b) => {
        if (a.remaining !== b.remaining) {
          return b.remaining - a.remaining;
        }
        return a.index - b.index;
      });

    if (!activeGroups.length) {
      break;
    }

    activeGroups.forEach((group) => {
      if (group.remaining <= 0) {
        return;
      }
      const frontierCell = pickFromFrontier(group);
      if (assignCellToGroup(group, frontierCell)) {
        madeProgress = true;
      }
    });

    if (!madeProgress) {
      const fallbackGroup = activeGroups[0];
      const fallbackCell = pickFromUnassigned(fallbackGroup);
      if (!assignCellToGroup(fallbackGroup, fallbackCell)) {
        break;
      }
    }
  }

  const placements = [];
  groupStates.forEach((group) => {
    const runCells = sortCellsByRadiusThenAngle(group.cells);
    const runItems = [...group.run.items].sort(itemComparator);
    runCells.forEach((cell, index) => {
      const item = runItems[index] || null;
      if (!item) {
        return;
      }
      placements.push({
        run: group.run,
        item,
        x: cell.x,
        y: cell.y,
        isPlaceholder: false
      });
    });
  });

  return {
    placements,
    cols: Math.max(1, dims.width),
    rows: Math.max(1, dims.height)
  };
}

export function redistributePlacementsByCenter(placements, itemComparator) {
  if (!placements.length) {
    return placements;
  }

  const grouped = new Map();
  placements.forEach((placement, index) => {
    const runKey = `${placement.run.groupId || 'run'}-${placement.run._order ?? index}`;
    if (!grouped.has(runKey)) {
      grouped.set(runKey, []);
    }
    grouped.get(runKey).push(placement);
  });

  const remapped = [];
  grouped.forEach((groupPlacements) => {
    const sortedCells = sortCellsByCenter(groupPlacements);
    const sortedItems = groupPlacements
      .map((placement) => placement.item)
      .filter(Boolean)
      .sort(itemComparator);

    sortedCells.forEach((cellPlacement, index) => {
      const item = sortedItems[index] || null;
      remapped.push({
        ...cellPlacement,
        item,
        isPlaceholder: item == null
      });
    });
  });

  return remapped;
}

function finitePrevalence(concept, conceptPrevalenceById, fallback = 0.35) {
  const mapped = conceptPrevalenceById?.[concept?.concept_id];
  if (Number.isFinite(mapped)) {
    return Math.max(0, Math.min(1, mapped));
  }
  if (Number.isFinite(concept?.prevalence_score)) {
    return Math.max(0, Math.min(1, concept.prevalence_score));
  }
  return fallback;
}

function chapterIconKey(chapterConcept) {
  const chapterNo = String(chapterConcept?.chapter_no || '').padStart(2, '0');
  const iconByChapterNo = {
    '01': 'microbe',
    '02': 'target',
    '03': 'drop',
    '04': 'shield',
    '05': 'metabolic',
    '06': 'brain',
    '07': 'moon',
    '08': 'network',
    '09': 'eye',
    '10': 'ear',
    '11': 'heart',
    '12': 'lungs',
    '13': 'digestive',
    '14': 'skin',
    '15': 'bone',
    '16': 'kidney',
    '17': 'link',
    '18': 'pregnancy',
    '19': 'perinatal',
    '20': 'anomaly',
    '22': 'injury'
  };
  return iconByChapterNo[chapterNo] || 'chapter';
}

function chapterShortLabel(chapterConcept) {
  const chapterNo = String(chapterConcept?.chapter_no || '').padStart(2, '0');
  const labelByChapterNo = {
    '01': 'Infectious',
    '02': 'Neoplasms',
    '03': 'Blood',
    '04': 'Immune',
    '05': 'Metabolic',
    '06': 'Mental',
    '07': 'Sleep',
    '08': 'Nervous',
    '09': 'Vision',
    '10': 'Ear',
    '11': 'Circulatory',
    '12': 'Respiratory',
    '13': 'Digestive',
    '14': 'Skin',
    '15': 'Musculoskeletal',
    '16': 'Genitourinary',
    '17': 'Sexual Health',
    '18': 'Pregnancy',
    '19': 'Perinatal',
    '20': 'Anomalies',
    '22': 'Injuries'
  };
  return labelByChapterNo[chapterNo] || buildHeadingLabel(chapterConcept?.pt, { stripLeadingChapterNumber: true });
}

function distributeSeatsAcrossRings(itemCount, radii) {
  if (!itemCount || !radii.length) {
    return [];
  }

  const activeRadii = radii.slice(0, Math.min(radii.length, itemCount));
  const weightSum = activeRadii.reduce((sum, radius) => sum + radius, 0);
  const counts = activeRadii.map((radius) => Math.max(1, Math.round((itemCount * radius) / weightSum)));
  let total = counts.reduce((sum, count) => sum + count, 0);

  while (total > itemCount) {
    let bestIndex = counts.length - 1;
    for (let i = counts.length - 1; i >= 0; i -= 1) {
      if (counts[i] > 1) {
        bestIndex = i;
        break;
      }
    }
    counts[bestIndex] -= 1;
    total -= 1;
  }

  while (total < itemCount) {
    counts[counts.length - 1] += 1;
    total += 1;
  }

  return counts;
}

function sectorBubbleSeats(startAngle, endAngle, itemCount) {
  if (itemCount <= 0) {
    return [];
  }

  const anglePadding = Math.min(0.05, Math.max(0.018, (endAngle - startAngle) * 0.16));
  const usableStart = startAngle + anglePadding;
  const usableEnd = endAngle - anglePadding;
  const minRadius = MODELCARD_INNER_RADIUS + 30;
  const maxRadius = MODELCARD_OUTER_RADIUS - 30;
  const ringCount = Math.max(2, Math.ceil(Math.sqrt(itemCount * 1.22)));
  const ringPitch = (maxRadius - minRadius) / ringCount;
  const radii = Array.from({ length: ringCount }, (_, ringIndex) => minRadius + ringPitch * (ringIndex + 0.5));
  const ringCounts = distributeSeatsAcrossRings(itemCount, radii);
  const seats = [];

  ringCounts.forEach((pointCount, ringIndex) => {
    const radius = radii[ringIndex];
    const radialMax = Math.max(4, ringPitch / 2 - 2);
    const angularMax = Math.max(4, ((usableEnd - usableStart) * radius) / Math.max(1, pointCount) / 2 - 2);
    const maxNodeRadius = Math.max(4, Math.min(radialMax, angularMax, 18));
    for (let pointIndex = 0; pointIndex < pointCount; pointIndex += 1) {
      const pointT = pointCount === 1 ? 0.5 : (pointIndex + 0.5) / pointCount;
      const angle = usableStart + (usableEnd - usableStart) * pointT;
      seats.push({
        ...polarPoint(radius, angle),
        radius,
        angle,
        maxNodeRadius
      });
    }
  });

  return seats.sort((a, b) => {
    if (a.radius !== b.radius) {
      return a.radius - b.radius;
    }
    return a.angle - b.angle;
  });
}

function buildModelcardAtlasModel(chapterConcepts, blocksByChapterId, conditionsByBlockId, conceptPrevalenceById) {
  const chapterCount = Math.max(1, chapterConcepts.length);
  const tau = Math.PI * 2;
  const sectorAngle = tau / chapterCount;
  const regions = [];
  const tiles = [];
  const blockDiseaseCounts = new Map();
  let maxDiseaseCount = 1;

  Object.keys(blocksByChapterId).forEach((chapterId) => {
    (blocksByChapterId[chapterId] || []).forEach((blockConcept) => {
      const count = (conditionsByBlockId?.[blockConcept.concept_id] || []).length || 1;
      blockDiseaseCounts.set(blockConcept.concept_id, count);
      maxDiseaseCount = Math.max(maxDiseaseCount, count);
    });
  });

  chapterConcepts.forEach((chapterConcept, chapterIndex) => {
    const startAngle = chapterIndex * sectorAngle;
    const endAngle = startAngle + sectorAngle;
    const midAngle = startAngle + sectorAngle / 2;
    const blocks = [...(blocksByChapterId[chapterConcept.concept_id] || [])].sort((a, b) =>
      blockDiseaseCounts.get(b.concept_id) - blockDiseaseCounts.get(a.concept_id) || sortConcepts(a, b)
    );
    const markerPoint = polarPoint(MODELCARD_OUTER_RADIUS + 20, midAngle);

    regions.push({
      id: `REGION-${chapterConcept.concept_id}`,
      concept_id: chapterConcept.concept_id,
      label: buildHeadingLabel(chapterConcept.pt, { stripLeadingChapterNumber: true }),
      short_label: chapterShortLabel(chapterConcept),
      label_full: chapterConcept.pt,
      chapter_no: String(chapterConcept.chapter_no || '').padStart(2, '0'),
      icon: chapterIconKey(chapterConcept),
      startAngle,
      endAngle,
      innerRadius: MODELCARD_INNER_RADIUS,
      outerRadius: MODELCARD_OUTER_RADIUS,
      markerX: markerPoint.x,
      markerY: markerPoint.y,
      textRadius: MODELCARD_OUTER_RADIUS + 70
    });

    const seats = sectorBubbleSeats(startAngle, endAngle, blocks.length);
    blocks.forEach((blockConcept, blockIndex) => {
      const seat = seats[blockIndex] || polarPoint(MODELCARD_INNER_RADIUS + 85 + (blockIndex % 4) * 28, midAngle);
      const prevalence = finitePrevalence(blockConcept, conceptPrevalenceById);
      const diseaseCount = blockDiseaseCounts.get(blockConcept.concept_id) || 1;
      const diseaseScale = Math.sqrt(diseaseCount) / Math.sqrt(maxDiseaseCount);
      const maxNodeRadius = Number.isFinite(seat.maxNodeRadius) ? seat.maxNodeRadius : 10;
      const bubbleRadius = maxNodeRadius * (MODELCARD_BUBBLE_MIN_SCALE + diseaseScale * (MODELCARD_BUBBLE_MAX_SCALE - MODELCARD_BUBBLE_MIN_SCALE));
      tiles.push({
        level: 0,
        x: seat.x,
        y: seat.y,
        r: Math.max(4, bubbleRadius),
        concept_id: blockConcept.concept_id,
        chapter: chapterConcept.chapter ?? chapterConcept.specialty,
        specialty: chapterConcept.specialty,
        isEmpty: false,
        placeholder: false,
        id: `LV1-${blockConcept.concept_id}`,
        zoom_chapter_id: chapterConcept.concept_id,
        frame_group_id: chapterConcept.concept_id,
        frame_kind: 'chapter',
        group_label: buildHeadingLabel(chapterConcept.pt, { stripLeadingChapterNumber: true }),
        cell_label: '',
        cell_label_full: '',
        prevalence,
        disease_count: diseaseCount
      });
    });
  });

  return {
    kind: 'radial-atlas',
    tiles,
    nodes: tiles,
    regions,
    width: MODELCARD_STAGE_SIZE,
    height: MODELCARD_STAGE_SIZE,
    cols: 1,
    rows: 1,
    outlines: []
  };
}

function median(values) {
  if (!values.length) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle];
  }
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

function blockRarityStats(blockConcept, conditionsByBlockId, conceptPrevalenceById) {
  const conditions = conditionsByBlockId?.[blockConcept.concept_id] || [];
  const prevalenceValues = conditions.reduce((values, condition) => {
    const prevalence = prevalenceForConcept(condition, conceptPrevalenceById);
    if (!Number.isFinite(prevalence)) {
      return values;
    }
    values.push(Math.max(0, prevalence));
    return values;
  }, []);
  const fallback = finitePrevalence(blockConcept, conceptPrevalenceById, 0.01);
  const typicalPrevalence = median(prevalenceValues) ?? fallback;
  const rarityCounts = prevalenceValues.reduce(
    (counts, prevalence) => {
      const weight = rarityWeightForPrevalence(prevalence);
      if (weight >= 4) {
        counts.common += 1;
      } else if (weight === 3) {
        counts.uncommon += 1;
      } else {
        counts.rare += 1;
      }
      return counts;
    },
    { common: 0, uncommon: 0, rare: 0 }
  );
  return {
    rarityWeightSum: prevalenceValues.reduce((sum, prevalence) => sum + rarityWeightForPrevalence(prevalence), 0)
      || rarityWeightForPrevalence(fallback),
    averageRarityWeight: prevalenceValues.length
      ? prevalenceValues.reduce((sum, prevalence) => sum + rarityWeightForPrevalence(prevalence), 0) / prevalenceValues.length
      : rarityWeightForPrevalence(fallback),
    count: prevalenceValues.length || 1,
    typicalPrevalence,
    typicalWeight: rarityWeightForPrevalence(typicalPrevalence),
    typicalBand: rarityBandForPrevalence(typicalPrevalence),
    rarityCounts
  };
}

function packCompactRadialRows(startAngle, endAngle, items, radiusForItem, idForItem, gap) {
  if (!items.length) {
    return [];
  }

  const entries = items
    .map((item) => ({ item, r: radiusForItem(item) }))
    .sort((a, b) => a.r - b.r
      || stableConceptHash(idForItem(a.item)) - stableConceptHash(idForItem(b.item)));
  const maximumBubbleRadius = Math.max(...entries.map((entry) => entry.r));
  const cellSize = maximumBubbleRadius * 2 + gap;
  const midAngle = startAngle + (endAngle - startAngle) / 2;
  const radialStep = 1.5;
  const arcStep = 1.5;
  const attemptCount = Math.min(12, Math.max(1, entries.length));
  let best = null;

  for (let attempt = 0; attempt < attemptCount; attempt += 1) {
    const orderedEntries = [];
    const sizeGroups = new Map();
    entries.forEach((entry) => {
      const group = sizeGroups.get(entry.r) || [];
      group.push(entry);
      sizeGroups.set(entry.r, group);
    });
    [...sizeGroups.keys()].sort((a, b) => a - b).forEach((radius) => {
      const group = sizeGroups.get(radius);
      const offset = group.length ? Math.floor((attempt * group.length) / attemptCount) : 0;
      orderedEntries.push(...group.slice(offset), ...group.slice(0, offset));
    });
    const grid = new Map();
    const gridKey = (x, y) => `${x}:${y}`;
    const placed = [];
    let failed = false;

    const collides = (candidate, bubbleRadius) => {
      const cellX = Math.floor(candidate.x / cellSize);
      const cellY = Math.floor(candidate.y / cellSize);
      for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
        for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
          const neighbors = grid.get(gridKey(cellX + offsetX, cellY + offsetY)) || [];
          for (let index = 0; index < neighbors.length; index += 1) {
            const neighbor = neighbors[index];
            if (Math.hypot(candidate.x - neighbor.x, candidate.y - neighbor.y) < bubbleRadius + neighbor.r + gap) {
              return true;
            }
          }
        }
      }
      return false;
    };

    for (let itemIndex = 0; itemIndex < orderedEntries.length; itemIndex += 1) {
      const entry = orderedEntries[itemIndex];
      const innerRadius = MODELCARD_INNER_RADIUS + entry.r + gap / 2;
      const outerRadius = MODELCARD_OUTER_RADIUS - entry.r - gap / 2;
      let selected = null;

      for (let radius = innerRadius; radius <= outerRadius && !selected; radius += radialStep) {
        const angularMargin = Math.asin(Math.min(0.96, (entry.r + gap / 2) / radius));
        const minimumAngle = startAngle + angularMargin;
        const maximumAngle = endAngle - angularMargin;
        const angleStep = arcStep / radius;
        const maximumOffset = Math.floor((maximumAngle - minimumAngle) / (2 * angleStep));

        for (let angleOffset = 0; angleOffset <= maximumOffset && !selected; angleOffset += 1) {
          const angles = angleOffset === 0
            ? [midAngle]
            : [midAngle - angleOffset * angleStep, midAngle + angleOffset * angleStep];
          for (let angleIndex = 0; angleIndex < angles.length; angleIndex += 1) {
            const angle = angles[angleIndex];
            if (angle < minimumAngle || angle > maximumAngle) {
              continue;
            }
            const point = polarPoint(radius, angle);
            if (!collides(point, entry.r)) {
              selected = { ...point, angle, radius, r: entry.r, item: entry.item };
              break;
            }
          }
        }
      }

      if (!selected) {
        failed = true;
        break;
      }

      placed.push(selected);
      const cellX = Math.floor(selected.x / cellSize);
      const cellY = Math.floor(selected.y / cellSize);
      const key = gridKey(cellX, cellY);
      const cell = grid.get(key) || [];
      cell.push(selected);
      grid.set(key, cell);
    }

    if (!failed) {
      const occupiedRadius = Math.max(...placed.map((entry) => entry.radius + entry.r));
      if (!best || occupiedRadius < best.occupiedRadius) {
        best = { occupiedRadius, placed };
      }
    }
  }

  if (!best) {
    return null;
  }

  const placedById = new Map(best.placed.map((entry) => [idForItem(entry.item), entry]));
  return items.map((item) => placedById.get(idForItem(item)));
}

function buildPackedModelcardAtlasModel(chapterConcepts, blocksByChapterId, conditionsByBlockId, conceptPrevalenceById) {
  const chapterCount = Math.max(1, chapterConcepts.length);
  const sectorAngle = (Math.PI * 2) / chapterCount;
  const regions = [];
  const tiles = [];
  const rawBlockStats = chapterConcepts.flatMap((chapterConcept) =>
    (blocksByChapterId[chapterConcept.concept_id] || []).map((blockConcept) => ({
      chapterConcept,
      blockConcept,
      ...blockRarityStats(blockConcept, conditionsByBlockId, conceptPrevalenceById)
    }))
  );
  const maximumDiseaseCount = Math.max(1, ...rawBlockStats.map((entry) => entry.count));
  const allBlockStats = rawBlockStats.map((entry) => {
    const rarityComponent = Math.max(0, Math.min(1, (entry.averageRarityWeight - 1) / 4));
    const countComponent = Math.log1p(entry.count) / Math.log1p(maximumDiseaseCount);
    return {
      ...entry,
      diseaseMixScore: rarityComponent * 0.82 + countComponent * 0.18
    };
  });
  const sortedDiseaseMixScores = allBlockStats
    .map((entry) => entry.diseaseMixScore)
    .sort((a, b) => a - b);
  const diseaseMixThresholds = [0.2, 0.4, 0.6, 0.8].map((quantile) =>
    sortedDiseaseMixScores[Math.min(
      sortedDiseaseMixScores.length - 1,
      Math.max(0, Math.ceil(sortedDiseaseMixScores.length * quantile) - 1)
    )]
  );
  const diseaseMixBand = (score) => {
    const thresholdIndex = diseaseMixThresholds.findIndex((threshold) => score <= threshold);
    return thresholdIndex === -1 ? 5 : thresholdIndex + 1;
  };
  const statsByBlockId = new Map(allBlockStats.map((entry) => [entry.blockConcept.concept_id, entry]));

  chapterConcepts.forEach((chapterConcept, chapterIndex) => {
    const startAngle = chapterIndex * sectorAngle;
    const endAngle = startAngle + sectorAngle;
    const midAngle = startAngle + sectorAngle / 2;
    const markerPoint = polarPoint(MODELCARD_OUTER_RADIUS + 20, midAngle);
    const blocks = [...(blocksByChapterId[chapterConcept.concept_id] || [])]
      .map((blockConcept) => {
        const rarityStats = statsByBlockId.get(blockConcept.concept_id);
        return {
          blockConcept,
          diseaseMixScore: rarityStats.diseaseMixScore,
          diseaseMixBand: diseaseMixBand(rarityStats.diseaseMixScore),
          diseaseCount: rarityStats.count,
          typicalPrevalence: rarityStats.typicalPrevalence,
          typicalWeight: rarityStats.typicalWeight,
          typicalBand: rarityStats.typicalBand,
          rarityCounts: rarityStats.rarityCounts
        };
      })
      .sort((a, b) => a.diseaseMixBand - b.diseaseMixBand
        || stableConceptHash(a.blockConcept.concept_id) - stableConceptHash(b.blockConcept.concept_id)
        || sortConcepts(a.blockConcept, b.blockConcept));
    const radiusById = new Map(
      blocks.map((entry) => [
        entry.blockConcept.concept_id,
        PACKED_MODELCARD_RADII[entry.diseaseMixBand]
      ])
    );

    regions.push({
      id: `REGION-${chapterConcept.concept_id}`,
      concept_id: chapterConcept.concept_id,
      label: buildHeadingLabel(chapterConcept.pt, { stripLeadingChapterNumber: true }),
      short_label: chapterShortLabel(chapterConcept),
      label_full: chapterConcept.pt,
      chapter_no: String(chapterConcept.chapter_no || '').padStart(2, '0'),
      icon: chapterIconKey(chapterConcept),
      startAngle,
      endAngle,
      innerRadius: MODELCARD_INNER_RADIUS,
      outerRadius: MODELCARD_OUTER_RADIUS,
      markerX: markerPoint.x,
      markerY: markerPoint.y,
      textRadius: MODELCARD_OUTER_RADIUS + 70
    });

    const packed = packCompactRadialRows(
      startAngle,
      endAngle,
      blocks.map((entry) => entry.blockConcept),
      (blockConcept) => radiusById.get(blockConcept.concept_id),
      (blockConcept) => blockConcept.concept_id,
      PACKED_MODELCARD_BUBBLE_GAP
    );
    if (!packed) {
      throw new Error(`Unable to pack prevalence-weighted modelcard chapter ${chapterConcept.concept_id}`);
    }

    const rarityByBlockId = new Map(blocks.map((entry) => [entry.blockConcept.concept_id, entry]));
    packed.forEach(({ item: blockConcept, x, y, r, radius, angle }) => {
      const rarityStats = rarityByBlockId.get(blockConcept.concept_id);
      tiles.push({
        level: 0,
        x,
        y,
        r,
        concept_id: blockConcept.concept_id,
        chapter: chapterConcept.chapter ?? chapterConcept.specialty,
        specialty: chapterConcept.specialty,
        isEmpty: false,
        placeholder: false,
        id: `LV1-${blockConcept.concept_id}`,
        zoom_chapter_id: chapterConcept.concept_id,
        frame_group_id: chapterConcept.concept_id,
        frame_kind: 'chapter',
        group_label: buildHeadingLabel(chapterConcept.pt, { stripLeadingChapterNumber: true }),
        cell_label: '',
        cell_label_full: '',
        prevalence: rarityStats.typicalPrevalence,
        rarity_band: rarityStats.typicalBand,
        rarity_weight: rarityStats.typicalWeight,
        rarity_coverage_score: rarityStats.diseaseMixScore,
        disease_mix_score: rarityStats.diseaseMixScore,
        disease_mix_band: rarityStats.diseaseMixBand,
        disease_count: rarityStats.diseaseCount,
        rarity_counts: rarityStats.rarityCounts,
        packed_radius: radius,
        packed_angle: angle
      });
    });
  });

  return {
    kind: 'radial-atlas',
    rarityLayout: 'packed-subchapters',
    tiles,
    nodes: tiles,
    regions,
    width: MODELCARD_STAGE_SIZE,
    height: MODELCARD_STAGE_SIZE,
    cols: 1,
    rows: 1,
    outlines: []
  };
}

function stableConceptHash(conceptId) {
  const value = String(conceptId || '');
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function packDiseaseRaritySector(startAngle, endAngle, items) {
  if (!items.length) {
    return [];
  }

  const sectorAngle = endAngle - startAngle;
  const remaining = items.map((item) => ({
    item,
    r: DISEASE_RARITY_RADII[item.rarityWeight]
  }));
  const placedById = new Map();
  let rowInnerRadius = MODELCARD_INNER_RADIUS + DISEASE_MODELCARD_BUBBLE_GAP / 2;

  const rowAngularSpan = (row, radius) => {
    if (!row.length) {
      return 0;
    }
    let span = Math.asin(Math.min(0.96, row[0].r / radius));
    for (let index = 1; index < row.length; index += 1) {
      const minimumDistance = row[index - 1].r + row[index].r + DISEASE_MODELCARD_BUBBLE_GAP;
      span += 2 * Math.asin(Math.min(0.96, minimumDistance / (2 * radius)));
    }
    span += Math.asin(Math.min(0.96, row[row.length - 1].r / radius));
    return span;
  };

  while (remaining.length) {
    const row = [];
    let rowMaxRadius = 0;

    for (let index = 0; index < remaining.length;) {
      const candidate = remaining[index];
      const candidateMaxRadius = Math.max(rowMaxRadius, candidate.r);
      const candidateRadius = rowInnerRadius + candidateMaxRadius;
      const candidateRow = [...row, candidate];
      if (
        candidateRadius + candidateMaxRadius <= MODELCARD_OUTER_RADIUS
        && rowAngularSpan(candidateRow, candidateRadius) <= sectorAngle
      ) {
        row.push(candidate);
        rowMaxRadius = candidateMaxRadius;
        remaining.splice(index, 1);
      } else {
        index += 1;
      }
    }

    if (!row.length) {
      return null;
    }

    const rowRadius = rowInnerRadius + rowMaxRadius;
    const occupiedSpan = rowAngularSpan(row, rowRadius);
    let angle = startAngle + (sectorAngle - occupiedSpan) / 2
      + Math.asin(Math.min(0.96, row[0].r / rowRadius));

    row.forEach((entry, index) => {
      if (index > 0) {
        const previous = row[index - 1];
        const minimumDistance = previous.r + entry.r + DISEASE_MODELCARD_BUBBLE_GAP;
        angle += 2 * Math.asin(Math.min(0.96, minimumDistance / (2 * rowRadius)));
      }
      placedById.set(entry.item.condition.concept_id, {
        ...polarPoint(rowRadius, angle),
        angle,
        radius: rowRadius,
        r: entry.r,
        item: entry.item
      });
    });

    rowInnerRadius = rowRadius + rowMaxRadius + DISEASE_MODELCARD_BUBBLE_GAP;
  }

  return items.map((item) => placedById.get(item.condition.concept_id));
}

function buildDiseaseModelcardAtlasModel(
  chapterConcepts,
  blocksByChapterId,
  conditionsByBlockId,
  conceptsById,
  conceptPrevalenceById
) {
  const chapterCount = Math.max(1, chapterConcepts.length);
  const sectorAngle = (Math.PI * 2) / chapterCount;
  const regions = [];
  const tiles = [];

  chapterConcepts.forEach((chapterConcept, chapterIndex) => {
    const startAngle = chapterIndex * sectorAngle;
    const endAngle = startAngle + sectorAngle;
    const midAngle = startAngle + sectorAngle / 2;
    const markerPoint = polarPoint(MODELCARD_OUTER_RADIUS + 20, midAngle);
    const conditions = (blocksByChapterId[chapterConcept.concept_id] || [])
      .flatMap((blockConcept) => conditionsByBlockId[blockConcept.concept_id] || [])
      .map((condition) => {
        const prevalence = finitePrevalence(condition, conceptPrevalenceById);
        return {
          condition,
          prevalence,
          rarityWeight: rarityWeightForPrevalence(prevalence),
          rarityBand: rarityBandForPrevalence(prevalence)
        };
      })
      .sort((a, b) => a.rarityWeight - b.rarityWeight
        || stableConceptHash(a.condition.concept_id) - stableConceptHash(b.condition.concept_id)
        || sortConcepts(a.condition, b.condition));

    regions.push({
      id: `REGION-${chapterConcept.concept_id}`,
      concept_id: chapterConcept.concept_id,
      label: buildHeadingLabel(chapterConcept.pt, { stripLeadingChapterNumber: true }),
      short_label: chapterShortLabel(chapterConcept),
      label_full: chapterConcept.pt,
      chapter_no: String(chapterConcept.chapter_no || '').padStart(2, '0'),
      icon: chapterIconKey(chapterConcept),
      startAngle,
      endAngle,
      innerRadius: MODELCARD_INNER_RADIUS,
      outerRadius: MODELCARD_OUTER_RADIUS,
      markerX: markerPoint.x,
      markerY: markerPoint.y,
      textRadius: MODELCARD_OUTER_RADIUS + 70
    });

    const packed = packDiseaseRaritySector(startAngle, endAngle, conditions);
    if (!packed) {
      throw new Error(`Unable to pack disease modelcard chapter ${chapterConcept.concept_id}`);
    }

    conditions.forEach((rarity, conditionIndex) => {
      const condition = rarity.condition;
      const seat = packed[conditionIndex];
      const blockConcept = condition.parent_id ? conceptsById[condition.parent_id] : null;
      tiles.push({
        level: 0,
        x: seat.x,
        y: seat.y,
        r: seat.r,
        concept_id: condition.concept_id,
        chapter: chapterConcept.chapter ?? chapterConcept.specialty,
        specialty: chapterConcept.specialty,
        isEmpty: false,
        placeholder: false,
        id: `LV1-${condition.concept_id}`,
        zoom_chapter_id: chapterConcept.concept_id,
        frame_group_id: chapterConcept.concept_id,
        frame_kind: 'chapter',
        group_label: buildHeadingLabel(chapterConcept.pt, { stripLeadingChapterNumber: true }),
        cell_label: '',
        cell_label_full: '',
        block_id: blockConcept?.concept_id || condition.parent_id || null,
        prevalence: rarity.prevalence,
        rarity_band: rarity.rarityBand,
        rarity_weight: rarity.rarityWeight,
        packed_radius: seat.radius,
        packed_angle: seat.angle
      });
    });
  });

  return {
    kind: 'radial-atlas',
    rarityLayout: 'disease-rarity',
    tiles,
    nodes: tiles,
    regions,
    width: MODELCARD_STAGE_SIZE,
    height: MODELCARD_STAGE_SIZE,
    cols: 1,
    rows: 1,
    outlines: []
  };
}

function nearSquareDimensions(itemCount) {
  if (itemCount <= 0) {
    return { width: 1, height: 1 };
  }
  const width = Math.max(1, Math.ceil(Math.sqrt(itemCount)));
  const height = Math.max(1, Math.ceil(itemCount / width));
  return { width, height };
}

function clusterDimensions(itemCount) {
  if (itemCount <= 0) {
    return { width: 1, height: 1 };
  }

  const root = Math.sqrt(itemCount);
  const minWidth = Math.max(1, Math.floor(root) - 2);
  const maxWidth = Math.max(minWidth, Math.ceil(root) + 3);
  let best = null;

  for (let width = minWidth; width <= maxWidth; width += 1) {
    const height = Math.max(1, Math.ceil(itemCount / width));
    const area = width * height;
    const empty = area - itemCount;
    const aspectPenalty = Math.abs(Math.log((width / height) / 1.15));
    const orientationPenalty = width < height ? 0.18 : 0;
    const score = empty * 4.4 + aspectPenalty * 2.2 + orientationPenalty;

    if (
      !best ||
      score < best.score - 1e-9 ||
      (Math.abs(score - best.score) <= 1e-9 && area < best.area) ||
      (Math.abs(score - best.score) <= 1e-9 && area === best.area && width > best.width)
    ) {
      best = { width, height, area, score };
    }
  }

  return { width: best.width, height: best.height };
}

function runWidthCandidates(itemCount, cols) {
  if (itemCount <= 1) {
    return [1];
  }

  const root = Math.sqrt(itemCount);
  const minAllowedWidth = itemCount >= 4 ? 2 : 1;
  const minWidth = Math.max(minAllowedWidth, Math.floor(root) - 3);
  const maxWidth = Math.max(minWidth, Math.min(cols, Math.ceil(root) + 4));
  const scored = [];

  for (let width = minWidth; width <= maxWidth; width += 1) {
    const height = Math.max(1, Math.ceil(itemCount / width));
    const area = width * height;
    const empty = area - itemCount;
    const aspectPenalty = Math.abs(Math.log((width / height) / LAYOUT_TUNING.runWidthAspectTarget));
    const tallRatio = height / width;
    const wideRatio = width / height;
    const stretchPenalty =
      (tallRatio > LAYOUT_TUNING.runWidthTallThreshold
        ? (tallRatio - LAYOUT_TUNING.runWidthTallThreshold) * LAYOUT_TUNING.runWidthTallWeight
        : 0) +
      (wideRatio > LAYOUT_TUNING.runWidthWideThreshold
        ? (wideRatio - LAYOUT_TUNING.runWidthWideThreshold) * LAYOUT_TUNING.runWidthWideWeight
        : 0);
    const score = empty * LAYOUT_TUNING.runWidthEmptyWeight + aspectPenalty * LAYOUT_TUNING.runWidthAspectWeight + stretchPenalty;
    scored.push({ width, score, area, empty });
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) {
      return a.score - b.score;
    }
    if (a.area !== b.area) {
      return a.area - b.area;
    }
    return b.width - a.width;
  });

  const best = [];
  const seen = new Set();
  scored.forEach((entry) => {
    if (best.length >= LAYOUT_TUNING.runWidthTopN || seen.has(entry.width)) {
      return;
    }
    seen.add(entry.width);
    best.push(entry.width);
  });

  return best.sort((a, b) => a - b);
}

function hashLayoutSeed(input) {
  let hash = 2166136261;
  const text = String(input || '');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRng(seedInput) {
  let state = (seedInput >>> 0) || 1;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function candidateColumnsAround(target, min = 2, span = 3) {
  const center = Math.max(min, target);
  const candidates = new Set([center]);
  for (let offset = -span; offset <= span; offset += 1) {
    candidates.add(Math.max(min, center + offset));
  }
  candidates.add(Math.max(min, Math.round(center * 0.85)));
  candidates.add(Math.max(min, Math.round(center * 1.15)));
  return [...candidates].sort((a, b) => a - b);
}

function layoutTieBreaker(a, b) {
  if (!b) {
    return true;
  }

  const aArea = a.cols * a.rows;
  const bArea = b.cols * b.rows;
  if (aArea !== bArea) {
    return aArea < bArea;
  }

  const aAspect = Math.abs(Math.log((a.cols / a.rows) / TARGET_LAYOUT_ASPECT));
  const bAspect = Math.abs(Math.log((b.cols / b.rows) / TARGET_LAYOUT_ASPECT));
  if (aAspect !== bAspect) {
    return aAspect < bAspect;
  }

  const aHorizontal = a.cols >= a.rows ? 1 : 0;
  const bHorizontal = b.cols >= b.rows ? 1 : 0;
  return aHorizontal > bHorizontal;
}

function scoreLayoutByGroups(layout, itemCount) {
  if (itemCount <= 0) {
    return Number.POSITIVE_INFINITY;
  }

  const fastStats = Array.isArray(layout.scoreRunStats) ? layout.scoreRunStats : null;
  const hasFastStats = Boolean(fastStats?.length);
  const placements = hasFastStats ? [] : layout.placements || [];
  if (!hasFastStats && !placements.length) {
    return Number.POSITIVE_INFINITY;
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const runStats = new Map();

  if (hasFastStats) {
    fastStats.forEach((stat, index) => {
      const runKey = stat.runKey || `run-${index}`;
      runStats.set(runKey, {
        count: stat.count,
        minX: stat.minX,
        maxX: stat.maxX,
        minY: stat.minY,
        maxY: stat.maxY
      });

      minX = Math.min(minX, stat.minX);
      maxX = Math.max(maxX, stat.maxX);
      minY = Math.min(minY, stat.minY);
      maxY = Math.max(maxY, stat.maxY);
    });
  } else {
    placements.forEach((placement) => {
      const { run, x, y } = placement;
      const runKey = run.groupId || `run-${run._order}`;

      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);

      if (!runStats.has(runKey)) {
        runStats.set(runKey, {
          count: 0,
          minX: x,
          maxX: x,
          minY: y,
          maxY: y
        });
      }

      const stat = runStats.get(runKey);
      stat.count += 1;
      stat.minX = Math.min(stat.minX, x);
      stat.maxX = Math.max(stat.maxX, x);
      stat.minY = Math.min(stat.minY, y);
      stat.maxY = Math.max(stat.maxY, y);
    });
  }

  const width = Math.max(1, maxX - minX + 1);
  const height = Math.max(1, maxY - minY + 1);
  const matrixArea = width * height;
  const matrixRatio = width / height;
  const emptyRatio = Math.max(0, (matrixArea - itemCount) / matrixArea);
  const matrixAspectPenalty = Math.abs(Math.log(matrixRatio / TARGET_LAYOUT_ASPECT));
  const horizontalPenalty =
    matrixRatio < TARGET_LAYOUT_ASPECT * LAYOUT_TUNING.matrixHorizontalThresholdScale
      ? (TARGET_LAYOUT_ASPECT * LAYOUT_TUNING.matrixHorizontalThresholdScale / matrixRatio - 1) *
        LAYOUT_TUNING.matrixHorizontalWeight
      : 0;

  let groupPenalty = 0;
  let weightSum = 0;
  runStats.forEach((stat) => {
    const runWidth = Math.max(1, stat.maxX - stat.minX + 1);
    const runHeight = Math.max(1, stat.maxY - stat.minY + 1);
    const runArea = runWidth * runHeight;
    const fillRatio = stat.count / runArea;
    const aspectPenalty = Math.abs(Math.log(runWidth / runHeight));
    const sparsePenalty = 1 - fillRatio;
    const runHorizontalPenalty = runWidth < runHeight ? (runHeight / runWidth - 1) * 0.9 : 0;
    const weight = Math.sqrt(stat.count);

    groupPenalty +=
      (aspectPenalty * LAYOUT_TUNING.groupAspectWeight +
        sparsePenalty * LAYOUT_TUNING.groupSparseWeight +
        runHorizontalPenalty * LAYOUT_TUNING.groupTallWeight) *
      weight;
    weightSum += weight;
  });

  const normalizedGroupPenalty = groupPenalty / Math.max(1, weightSum);
  return (
    matrixAspectPenalty * LAYOUT_TUNING.matrixAspectWeight +
    emptyRatio * LAYOUT_TUNING.matrixEmptyWeight +
    normalizedGroupPenalty * LAYOUT_TUNING.matrixGroupWeight +
    horizontalPenalty
  );
}

function mutateOrder(order, rng) {
  const next = [...order];
  if (next.length < 2) {
    return next;
  }

  const pick = () => Math.floor(rng() * next.length);
  const mode = rng();

  if (mode < 0.45) {
    const i = pick();
    let j = pick();
    if (i === j) {
      j = (j + 1) % next.length;
    }
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  }

  if (mode < 0.82) {
    const from = pick();
    const [moved] = next.splice(from, 1);
    const to = pick();
    next.splice(to, 0, moved);
    return next;
  }

  const start = pick();
  const end = pick();
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  next.splice(lo, hi - lo + 1, ...next.slice(lo, hi + 1).reverse());
  return next;
}

function optimizeRunOrder({ baseRuns, buildLayout, scoreSeed, totalItems, optimizeIterations = null }) {
  const count = baseRuns.length;
  if (count <= 1) {
    return { order: [0], score: Number.NEGATIVE_INFINITY };
  }

  const baseOrder = Array.from({ length: count }, (_, index) => index);
  const byItemCount = [...baseOrder].sort((a, b) => {
    const sizeDelta = baseRuns[b].items.length - baseRuns[a].items.length;
    if (sizeDelta !== 0) {
      return sizeDelta;
    }
    return a - b;
  });
  const bySpan = [...baseOrder].sort((a, b) => {
    const spanA = Math.max(baseRuns[a]._width || 1, baseRuns[a]._height || 1);
    const spanB = Math.max(baseRuns[b]._width || 1, baseRuns[b]._height || 1);
    if (spanA !== spanB) {
      return spanB - spanA;
    }
    return byItemCount.indexOf(a) - byItemCount.indexOf(b);
  });

  const candidateOrders = [];
  const seen = new Set();
  [baseOrder, byItemCount, [...byItemCount].reverse(), bySpan].forEach((order) => {
    const key = order.join(',');
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    candidateOrders.push(order);
  });

  const cache = new Map();
  const evaluate = (order) => {
    const key = order.join(',');
    const cached = cache.get(key);
    if (cached) {
      return cached;
    }

    const layout = buildLayout(order, false);
    const result = {
      order,
      score: scoreLayoutByGroups(layout, totalItems),
      cols: layout.cols,
      rows: layout.rows
    };
    cache.set(key, result);
    return result;
  };

  let best = null;
  candidateOrders.forEach((order) => {
    const candidate = evaluate(order);
    if (
      !best ||
      candidate.score < best.score - 1e-9 ||
      (Math.abs(candidate.score - best.score) <= 1e-9 && layoutTieBreaker(candidate, best))
    ) {
      best = candidate;
    }
  });

  let current = best;
  const defaultIterations = Math.min(900, Math.max(180, count * 24));
  const iterations = Number.isFinite(optimizeIterations)
    ? Math.max(0, Math.round(optimizeIterations))
    : defaultIterations;
  const rng = seededRng(scoreSeed);

  for (let i = 0; i < iterations; i += 1) {
    const proposalOrder = mutateOrder(current.order, rng);
    const proposal = evaluate(proposalOrder);

    const progress = i / Math.max(1, iterations - 1);
    const temperature = 0.02 + (1 - progress) * 0.26;
    const improvement = current.score - proposal.score;
    const accept =
      improvement > 0 || rng() < Math.exp(Math.max(-30, Math.min(30, improvement / Math.max(temperature, 0.001))));

    if (accept) {
      current = proposal;
    }

    if (
      proposal.score < best.score - 1e-9 ||
      (Math.abs(proposal.score - best.score) <= 1e-9 && layoutTieBreaker(proposal, best))
    ) {
      best = proposal;
      current = proposal;
    }

    if ((i + 1) % Math.max(24, Math.floor(iterations / 6)) === 0) {
      current = best;
    }
  }

  return best;
}

function findSkylinePlacement(
  skyline,
  runWidth,
  runHeight,
  cols,
  maxUsedCol,
  maxUsedRow,
  constraints = {}
) {
  const minY = Number.isFinite(constraints.minY) ? constraints.minY : 0;
  const minXAtMinY = Number.isFinite(constraints.minXAtMinY) ? constraints.minXAtMinY : 0;
  const maxStart = Math.max(0, cols - runWidth);
  let best = null;

  for (let startX = 0; startX <= maxStart; startX += 1) {
    let baseY = 0;
    for (let col = startX; col < startX + runWidth; col += 1) {
      baseY = Math.max(baseY, skyline[col]);
    }

    let cavity = 0;
    let supportDrift = 0;
    for (let col = startX; col < startX + runWidth; col += 1) {
      const delta = baseY - skyline[col];
      cavity += delta;
      supportDrift += delta * delta;
    }

    if (baseY < minY || (baseY === minY && startX < minXAtMinY)) {
      continue;
    }

    const projectedCols = Math.max(maxUsedCol, startX + runWidth);
    const projectedRows = Math.max(maxUsedRow, baseY + runHeight);
    const projectedArea = projectedCols * projectedRows;
    const aspectPenalty = Math.abs(Math.log((projectedCols / projectedRows) / TARGET_LAYOUT_ASPECT));
    const score =
      projectedArea * LAYOUT_TUNING.skylineAreaWeight +
      projectedRows * LAYOUT_TUNING.skylineRowsWeight +
      cavity * LAYOUT_TUNING.skylineCavityWeight +
      supportDrift * LAYOUT_TUNING.skylineDriftWeight +
      aspectPenalty * LAYOUT_TUNING.skylineAspectWeight +
      startX * LAYOUT_TUNING.skylineStartWeight;

    if (
      !best ||
      score < best.score - 1e-9 ||
      (Math.abs(score - best.score) <= 1e-9 && baseY < best.y) ||
      (Math.abs(score - best.score) <= 1e-9 && baseY === best.y && startX < best.x)
    ) {
      best = {
        x: startX,
        y: baseY,
        score,
        cavity,
        projectedArea
      };
    }
  }

  return best || { x: 0, y: minY, score: Number.MAX_SAFE_INTEGER, cavity: 0, projectedArea: Number.MAX_SAFE_INTEGER };
}

function runRectsOverlap(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function canMoveReadingOrderRun(runRects, index, nextX, nextY, cols) {
  const current = runRects[index];
  if (nextX < 0 || nextY < 0 || nextX + current.width > cols) {
    return false;
  }

  for (let prevIndex = 0; prevIndex < index; prevIndex += 1) {
    const previous = runRects[prevIndex];
    if (nextY < previous.y || (nextY === previous.y && nextX < previous.x)) {
      return false;
    }
  }

  const trial = {
    x: nextX,
    y: nextY,
    width: current.width,
    height: current.height
  };
  for (let i = 0; i < runRects.length; i += 1) {
    if (i === index) {
      continue;
    }
    if (runRectsOverlap(trial, runRects[i])) {
      return false;
    }
  }
  return true;
}

function compactReadingOrderRuns(runRects, cols) {
  if (runRects.length <= 1) {
    return runRects;
  }

  const compacted = runRects.map((rect) => ({ ...rect }));
  for (let pass = 0; pass < 12; pass += 1) {
    let movedInPass = false;

    for (let index = 0; index < compacted.length; index += 1) {
      while (canMoveReadingOrderRun(compacted, index, compacted[index].x - 1, compacted[index].y, cols)) {
        compacted[index].x -= 1;
        movedInPass = true;
      }
      while (canMoveReadingOrderRun(compacted, index, compacted[index].x, compacted[index].y - 1, cols)) {
        compacted[index].y -= 1;
        movedInPass = true;
      }
    }

    if (!movedInPass) {
      break;
    }
  }

  return compacted;
}

function buildBalancedLayout(orderedRuns, cols, includeItems = true, options = {}) {
  const enforceReadingOrder = Boolean(options.enforceReadingOrder);
  const scoreOnlyFastPath = !includeItems && !enforceReadingOrder;
  const prepared = orderedRuns.map((run, index) => ({
    ...run,
    _order: index,
    _cursor: 0
  }));

  const placements = [];
  const scoreRunStats = scoreOnlyFastPath ? [] : null;
  const runPlacementMeta = [];
  const skyline = Array.from({ length: Math.max(1, cols) }, () => 0);
  let maxUsedCol = 0;
  let maxUsedRow = 0;
  let flowY = 0;
  let flowX = 0;

  prepared.forEach((run, runIndex) => {
    const widthOptions =
      run._widthOptions && run._widthOptions.length
        ? run._widthOptions
        : [Math.max(1, Math.min(cols, run._width || clusterDimensions(run.items.length).width))];
    const nextRun = prepared[runIndex + 1] || null;
    const nextMinWidth = nextRun
      ? Math.max(
          1,
          Math.min(
            cols,
            Math.min(
              ...((nextRun._widthOptions && nextRun._widthOptions.length
                ? nextRun._widthOptions
                : [nextRun._width || clusterDimensions(nextRun.items.length).width
                ]).map((value) => Math.max(1, value)))
            )
          )
        )
      : 0;

    let selected = null;
    widthOptions.forEach((candidateWidth) => {
      const runWidth = Math.max(1, Math.min(cols, candidateWidth));
      const runHeight = Math.max(1, Math.ceil(run.items.length / runWidth));
      const internalEmpty = runWidth * runHeight - run.items.length;
      let minY = enforceReadingOrder ? flowY : 0;
      let minXAtMinY = enforceReadingOrder ? flowX : 0;

      if (enforceReadingOrder) {
        const maxStart = Math.max(0, cols - runWidth);
        if (minXAtMinY > maxStart) {
          minY = flowY + 1;
          minXAtMinY = 0;
        }
      }

      let placement = findSkylinePlacement(skyline, runWidth, runHeight, cols, maxUsedCol, maxUsedRow, {
        minY,
        minXAtMinY
      });

      if (enforceReadingOrder && placement.score === Number.MAX_SAFE_INTEGER) {
        placement = findSkylinePlacement(skyline, runWidth, runHeight, cols, maxUsedCol, maxUsedRow, {
          minY: flowY,
          minXAtMinY: 0
        });
      }
      if (enforceReadingOrder && placement.score === Number.MAX_SAFE_INTEGER) {
        placement = findSkylinePlacement(skyline, runWidth, runHeight, cols, maxUsedCol, maxUsedRow, {
          minY: 0,
          minXAtMinY: 0
        });
      }
      const shapePenalty = Math.abs(Math.log((runWidth / runHeight) / LAYOUT_TUNING.balancedRunAspectTarget));
      let orderingPenalty = 0;
      if (enforceReadingOrder) {
        if (placement.y === flowY && placement.x > flowX) {
          orderingPenalty += (placement.x - flowX) * 18;
        }
        if (placement.y > flowY) {
          const skippedTail = Math.max(0, cols - flowX);
          orderingPenalty += skippedTail * 42;
          orderingPenalty += placement.x * 26;
          orderingPenalty += (placement.y - flowY) * 32;
        }
        if (placement.y === flowY && nextMinWidth > 0) {
          const remainingWidth = cols - (placement.x + runWidth);
          if (remainingWidth > 0 && remainingWidth < nextMinWidth) {
            orderingPenalty += (nextMinWidth - remainingWidth) * 118;
          }
        }
      }
      const score =
        placement.score +
        internalEmpty * LAYOUT_TUNING.balancedRunEmptyWeight +
        shapePenalty * LAYOUT_TUNING.balancedRunShapeWeight +
        orderingPenalty;

      if (
        !selected ||
        score < selected.score - 1e-9 ||
        (Math.abs(score - selected.score) <= 1e-9 && runWidth > selected.runWidth)
      ) {
        selected = {
          runWidth,
          runHeight,
          position: placement,
          score
        };
      }
    });

    const runWidth = selected?.runWidth || 1;
    const runHeight = selected?.runHeight || 1;
    const originX = selected?.position?.x || 0;
    const originY = selected?.position?.y || 0;
    const startIndex = scoreOnlyFastPath ? 0 : placements.length;
    const itemCount = run.items.length;
    let placed = itemCount;

    if (scoreOnlyFastPath) {
      const visibleWidth = itemCount < runWidth ? itemCount : runWidth;
      scoreRunStats.push({
        runKey: run.groupId || `run-${run._order}`,
        count: itemCount,
        minX: originX,
        maxX: originX + Math.max(0, visibleWidth - 1),
        minY: originY,
        maxY: originY + Math.max(0, runHeight - 1)
      });
    } else {
      placed = 0;
      for (let y = 0; y < runHeight && placed < itemCount; y += 1) {
        const rowCount = Math.min(runWidth, itemCount - placed);
        for (let x = 0; x < rowCount; x += 1) {
          placements.push({
            run,
            item: includeItems ? run.items[run._cursor + placed + x] : null,
            x: originX + x,
            y: originY + y
          });
        }
        placed += rowCount;
      }
    }

    const endIndex = scoreOnlyFastPath ? startIndex : placements.length;
    run._cursor += placed;
    runPlacementMeta.push({
      originX,
      originY,
      runWidth,
      runHeight,
      startIndex,
      endIndex
    });

    const nextTop = originY + runHeight;
    for (let col = originX; col < originX + runWidth; col += 1) {
      skyline[col] = nextTop;
    }

    maxUsedCol = Math.max(maxUsedCol, originX + runWidth);
    maxUsedRow = Math.max(maxUsedRow, nextTop);

    if (enforceReadingOrder) {
      if (originY > flowY) {
        flowY = originY;
        flowX = originX + runWidth;
      } else {
        flowX = Math.max(flowX, originX + runWidth);
      }
    }
  });

  if (enforceReadingOrder && runPlacementMeta.length > 1) {
    const compactedRuns = compactReadingOrderRuns(
      runPlacementMeta.map((entry) => ({
        x: entry.originX,
        y: entry.originY,
        width: entry.runWidth,
        height: entry.runHeight
      })),
      cols
    );

    maxUsedCol = 0;
    maxUsedRow = 0;
    compactedRuns.forEach((rect, index) => {
      const entry = runPlacementMeta[index];
      const dx = rect.x - entry.originX;
      const dy = rect.y - entry.originY;
      if (dx !== 0 || dy !== 0) {
        for (let placementIndex = entry.startIndex; placementIndex < entry.endIndex; placementIndex += 1) {
          placements[placementIndex].x += dx;
          placements[placementIndex].y += dy;
        }
      }
      maxUsedCol = Math.max(maxUsedCol, rect.x + entry.runWidth);
      maxUsedRow = Math.max(maxUsedRow, rect.y + entry.runHeight);
    });
  }

  return {
    placements,
    scoreRunStats,
    cols: Math.max(1, Math.min(cols, maxUsedCol)),
    rows: Math.max(1, maxUsedRow)
  };
}

export function layoutRunsBalanced(runs, options = {}) {
  const preserveOrder = Boolean(options.preserveOrder);
  const enforceReadingOrder = Boolean(options.enforceReadingOrder);
  const optimizeIterations = Number.isFinite(options.optimizeIterations) ? Number(options.optimizeIterations) : null;
  const nonEmptyRuns = runs.filter((run) => run.items.length > 0);
  const totalItems = nonEmptyRuns.reduce((sum, run) => sum + run.items.length, 0);
  if (!totalItems) {
    return { placements: [], cols: 1, rows: 1 };
  }

  if (nonEmptyRuns.length === 1) {
    const single = nonEmptyRuns[0];
    const dims = clusterDimensions(totalItems);
    const run = {
      ...single,
      _width: dims.width,
      _widthOptions: runWidthCandidates(totalItems, Math.max(dims.width, dims.height + 1))
    };
    return buildBalancedLayout([run], Math.max(dims.width, dims.height), true, { enforceReadingOrder });
  }

  const protoRuns = nonEmptyRuns.map((run) => {
    const dims = clusterDimensions(run.items.length);
    return {
      ...run,
      _baseWidth: dims.width,
      _baseHeight: dims.height
    };
  });
  const maxRunWidth = Math.max(2, ...protoRuns.map((run) => run._baseWidth));
  const baseCols = Math.max(
    maxRunWidth,
    Math.round(Math.sqrt(totalItems * TARGET_LAYOUT_ASPECT * LAYOUT_TUNING.balancedBaseScale))
  );
  const columnCandidates = candidateColumnsAround(baseCols, maxRunWidth, LAYOUT_TUNING.balancedColumnSpan);
  const seedBase = hashLayoutSeed(nonEmptyRuns.map((run) => `${run.groupId || ''}:${run.items.length}`).join('|'));

  let bestLayout = null;
  let bestScore = Number.POSITIVE_INFINITY;

  columnCandidates.forEach((cols) => {
    const baseRuns = protoRuns.map((run) => {
      const candidates = runWidthCandidates(run.items.length, cols);
      const width = Math.max(1, Math.min(cols, run._baseWidth));
      const height = Math.max(1, Math.ceil(run.items.length / width));
      return {
        ...run,
        _width: width,
        _height: height,
        _widthOptions: candidates
      };
    });

    if (preserveOrder) {
      const fixedOrder = Array.from({ length: baseRuns.length }, (_, index) => index);
      const scoredLayout = buildBalancedLayout(fixedOrder.map((index) => baseRuns[index]), cols, false, {
        enforceReadingOrder
      });
      const score = scoreLayoutByGroups(scoredLayout, totalItems);
      const candidateLayout = buildBalancedLayout(fixedOrder.map((index) => baseRuns[index]), cols, true, {
        enforceReadingOrder
      });

      if (
        score < bestScore - 1e-9 ||
        (Math.abs(score - bestScore) <= 1e-9 && layoutTieBreaker(candidateLayout, bestLayout))
      ) {
        bestScore = score;
        bestLayout = candidateLayout;
      }
      return;
    }

    const optimized = optimizeRunOrder({
      baseRuns,
      totalItems,
      optimizeIterations,
      scoreSeed: seedBase ^ Math.imul(cols + 31, 2654435761),
      buildLayout: (order, includeItems) =>
        buildBalancedLayout(order.map((index) => baseRuns[index]), cols, includeItems, {
          enforceReadingOrder: false
        })
    });

    const candidateLayout = buildBalancedLayout(
      optimized.order.map((index) => baseRuns[index]),
      cols,
      true,
      {
        enforceReadingOrder: false
      }
    );

    if (
      optimized.score < bestScore - 1e-9 ||
      (Math.abs(optimized.score - bestScore) <= 1e-9 && layoutTieBreaker(candidateLayout, bestLayout))
    ) {
      bestScore = optimized.score;
      bestLayout = candidateLayout;
    }
  });

  return bestLayout || { placements: [], cols: 1, rows: 1 };
}

function buildRectangularLayout(orderedRuns, targetCols, gap, itemComparator, includeItems = true) {
  const gapValue = Math.max(0, gap);
  let cursorX = 0;
  let cursorY = 0;
  let activeRowHeight = 0;
  let rowStart = 0;
  let rowWidthUsed = 0;
  let maxUsedCol = 0;
  const placements = [];

  const centerRow = () => {
    if (!placements.length || rowStart >= placements.length) {
      return;
    }
    const slack = targetCols - rowWidthUsed;
    const shift = Math.max(0, Math.floor(slack / 2));
    if (shift <= 0) {
      return;
    }
    for (let i = rowStart; i < placements.length; i += 1) {
      placements[i].x += shift;
    }
    maxUsedCol = Math.max(maxUsedCol, rowWidthUsed + shift);
  };

  orderedRuns.forEach((baseRun, index) => {
    const run = {
      ...baseRun,
      _order: index
    };

    if (cursorX > 0 && cursorX + run._width > targetCols) {
      centerRow();
      cursorY += activeRowHeight + gapValue;
      cursorX = 0;
      activeRowHeight = 0;
      rowStart = placements.length;
      rowWidthUsed = 0;
    }

    const originX = cursorX;
    const originY = cursorY;

    const runCells = [];
    for (let i = 0; i < run._area; i += 1) {
      runCells.push({
        x: originX + (i % run._width),
        y: originY + Math.floor(i / run._width)
      });
    }

    const orderedCells = sortCellsByCenter(runCells);
    const orderedItems = includeItems ? [...run.items].sort(itemComparator) : null;

    orderedCells.forEach((cell, cellIndex) => {
      const item = includeItems ? orderedItems[cellIndex] || null : null;
      placements.push({
        run,
        item,
        x: cell.x,
        y: cell.y,
        isPlaceholder: includeItems ? item == null : false
      });
    });

    cursorX += run._width + gapValue;
    rowWidthUsed = Math.max(rowWidthUsed, cursorX - gapValue);
    activeRowHeight = Math.max(activeRowHeight, run._height);
    maxUsedCol = Math.max(maxUsedCol, rowWidthUsed);
  });

  centerRow();
  const rows = Math.max(1, cursorY + activeRowHeight);

  return {
    placements,
    cols: Math.max(1, maxUsedCol),
    rows
  };
}

function layoutRunsRectangular(runs, options = {}) {
  const gap = Number.isFinite(options.gap) ? options.gap : 1;
  const itemComparator = options.itemComparator || sortConcepts;
  const preserveOrder = Boolean(options.preserveOrder);

  const prepared = runs
    .map((run) => {
      if (!run.items.length) {
        return null;
      }
      const { width, height } = nearSquareDimensions(run.items.length);
      return {
        ...run,
        _width: width,
        _height: height,
        _area: width * height
      };
    })
    .filter(Boolean);

  if (!prepared.length) {
    return { placements: [], cols: 1, rows: 1 };
  }

  const totalItems = prepared.reduce((sum, run) => sum + run.items.length, 0);
  const totalArea = prepared.reduce((sum, run) => sum + run._area, 0);
  const maxRunWidth = Math.max(...prepared.map((run) => run._width));
  const baseCols = Math.max(
    maxRunWidth,
    Math.round(Math.sqrt(totalArea * TARGET_LAYOUT_ASPECT * LAYOUT_TUNING.rectBaseScale))
  );
  const columnCandidates = candidateColumnsAround(baseCols, maxRunWidth, LAYOUT_TUNING.rectColumnSpan);
  const seedBase = hashLayoutSeed(prepared.map((run) => `${run.groupId || ''}:${run.items.length}`).join('|'));

  let bestLayout = null;
  let bestScore = Number.POSITIVE_INFINITY;

  columnCandidates.forEach((targetCols) => {
    if (preserveOrder) {
      const fixedOrder = Array.from({ length: prepared.length }, (_, index) => index);
      const scoredLayout = buildRectangularLayout(
        fixedOrder.map((index) => prepared[index]),
        targetCols,
        gap,
        itemComparator,
        false
      );
      const score = scoreLayoutByGroups(scoredLayout, totalItems);
      const candidateLayout = buildRectangularLayout(
        fixedOrder.map((index) => prepared[index]),
        targetCols,
        gap,
        itemComparator,
        true
      );

      if (
        score < bestScore - 1e-9 ||
        (Math.abs(score - bestScore) <= 1e-9 && layoutTieBreaker(candidateLayout, bestLayout))
      ) {
        bestScore = score;
        bestLayout = candidateLayout;
      }
      return;
    }

    const optimized = optimizeRunOrder({
      baseRuns: prepared,
      totalItems,
      scoreSeed: seedBase ^ Math.imul(targetCols + 97, 2246822519),
      buildLayout: (order, includeItems) =>
        buildRectangularLayout(order.map((index) => prepared[index]), targetCols, gap, itemComparator, includeItems)
    });

    const candidateLayout = buildRectangularLayout(
      optimized.order.map((index) => prepared[index]),
      targetCols,
      gap,
      itemComparator,
      true
    );

    if (
      optimized.score < bestScore - 1e-9 ||
      (Math.abs(optimized.score - bestScore) <= 1e-9 && layoutTieBreaker(candidateLayout, bestLayout))
    ) {
      bestScore = optimized.score;
      bestLayout = candidateLayout;
    }
  });

  return bestLayout || { placements: [], cols: 1, rows: 1 };
}

export function buildLevelOneModel(
  chapterConcepts,
  blocksByChapterId,
  conditionsByBlockId,
  conceptsById,
  layoutMode,
  conceptPrevalenceById
) {
  if (layoutMode === 'Packed modelcard') {
    return buildPackedModelcardAtlasModel(
      chapterConcepts,
      blocksByChapterId,
      conditionsByBlockId,
      conceptPrevalenceById
    );
  }

  if (layoutMode === 'Disease modelcard') {
    return buildDiseaseModelcardAtlasModel(
      chapterConcepts,
      blocksByChapterId,
      conditionsByBlockId,
      conceptsById,
      conceptPrevalenceById
    );
  }

  if (layoutMode === 'Modelcard') {
    return buildModelcardAtlasModel(chapterConcepts, blocksByChapterId, conditionsByBlockId, conceptPrevalenceById);
  }

  const isPrevalenceMatrix = layoutMode === 'Prevalence';
  if (isPrevalenceMatrix) {
    const runs = chapterConcepts
      .map((chapterConcept) => {
        const items = (blocksByChapterId[chapterConcept.concept_id] || [])
          .flatMap((blockConcept) => conditionsByBlockId[blockConcept.concept_id] || [])
          .sort((a, b) => sortConceptsByPrevalence(a, b, conceptPrevalenceById));
        return {
          groupId: chapterConcept.concept_id,
          frameKind: 'chapter',
          chapter: chapterConcept.chapter ?? chapterConcept.specialty,
          specialty: chapterConcept.specialty,
          groupLabel: buildHeadingLabel(chapterConcept.pt, { stripLeadingChapterNumber: true }),
          items
        };
      })
      .filter((run) => run.items.length > 0);
    runs.sort((a, b) => sortRunsByAveragePrevalence(a, b, conceptPrevalenceById));

    const layout = layoutRunsByRadialSectors(runs, (a, b) => sortConceptsByPrevalence(a, b, conceptPrevalenceById));
    const placements = layout.placements;

    const tiles = placements.map(({ run, item, x, y }, index) => ({
      level: 0,
      x,
      y,
      concept_id: item?.concept_id || null,
      chapter: run.chapter,
      specialty: run.specialty,
      isEmpty: !item,
      placeholder: false,
      id: item ? `LV1-${item.concept_id}` : `LV1-EMPTY-PREVALENCE-${index}`,
      zoom_chapter_id: item?.parent_id ? conceptsById[item.parent_id]?.parent_id || null : null,
      frame_group_id: run.groupId,
      frame_kind: run.frameKind,
      group_label: run.groupLabel || null,
      cell_label: '',
      cell_label_full: ''
    }));

    return {
      kind: 'grid',
      tiles,
      cols: Math.max(1, layout.cols),
      rows: Math.max(1, layout.rows),
      outlines: []
    };
  }

  const runs = chapterConcepts.map((chapterConcept) => ({
    groupId: chapterConcept.concept_id,
    frameKind: 'chapter',
    chapter: chapterConcept.chapter ?? chapterConcept.specialty,
    specialty: chapterConcept.specialty,
    groupLabel: buildHeadingLabel(chapterConcept.pt, { stripLeadingChapterNumber: true }),
    items: blocksByChapterId[chapterConcept.concept_id] || []
  }));
  const layout = layoutRunsBalanced(runs, {
    preserveOrder: true,
    enforceReadingOrder: true
  });
  const placements = layout.placements;

  const tiles = placements.map(({ run, item, x, y, isPlaceholder }, index) => ({
    level: 0,
    x,
    y,
    concept_id: item?.concept_id || null,
    chapter: run.chapter,
    specialty: run.specialty,
    isEmpty: !item,
    placeholder: Boolean(isPlaceholder),
    id: item ? `LV1-${item.concept_id}` : `LV1-EMPTY-${run.groupId}-${index}`,
    zoom_chapter_id: item?.parent_id || null,
    frame_group_id: run.groupId,
    frame_kind: run.frameKind,
    group_label: run.groupLabel || null,
    cell_label: '',
    cell_label_full: ''
  }));

  return {
    kind: 'grid',
    tiles,
    cols: Math.max(1, layout.cols),
    rows: Math.max(1, layout.rows),
    outlines: []
  };
}
