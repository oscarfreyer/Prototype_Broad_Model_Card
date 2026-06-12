import {
  prevalenceLabelForScore,
  prevalenceWeightForScore
} from '../data/prevalenceTiers.js';

const MODELCARD_STAGE_SIZE = 1000;
const MODELCARD_CENTER = MODELCARD_STAGE_SIZE / 2;
const MODELCARD_INNER_RADIUS = 108;
const MODELCARD_OUTER_RADIUS = 390;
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

export function rarityWeightForPrevalence(prevalence) {
  return prevalenceWeightForScore(prevalence);
}

export function rarityBandForPrevalence(prevalence) {
  return prevalenceLabelForScore(prevalence);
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

function polarPoint(radius, angle, centerX = MODELCARD_CENTER, centerY = MODELCARD_CENTER) {
  return {
    x: centerX + Math.sin(angle) * radius,
    y: centerY - Math.cos(angle) * radius
  };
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

function packCompactRadialRows(
  startAngle,
  endAngle,
  items,
  radiusForItem,
  idForItem,
  gap,
  reverseOrder = false
) {
  if (!items.length) {
    return [];
  }

  const entries = items
    .map((item) => ({ item, r: radiusForItem(item) }))
    .sort((a, b) => (reverseOrder ? b.r - a.r : a.r - b.r)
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
    [...sizeGroups.keys()].sort((a, b) => (reverseOrder ? b - a : a - b)).forEach((radius) => {
      const group = sizeGroups.get(radius);
      const offset = group.length ? Math.floor((attempt * group.length) / attemptCount) : 0;
      orderedEntries.push(...group.slice(offset), ...group.slice(0, offset));
    });
    const grid = new Map();
    const gridKey = (x, y) => `${x}:${y}`;
    const placed = [];
    let failed = false;
    let currentRadius = orderedEntries[0]?.r ?? null;
    let currentBandFloor = MODELCARD_INNER_RADIUS;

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
      if (reverseOrder && entry.r !== currentRadius) {
        currentRadius = entry.r;
        currentBandFloor = Math.max(currentBandFloor, ...placed.map((item) => item.radius));
      }
      const innerRadius = Math.max(
        MODELCARD_INNER_RADIUS + entry.r + gap / 2,
        reverseOrder ? currentBandFloor : MODELCARD_INNER_RADIUS
      );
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

function compactRadialSeats(startAngle, endAngle, seats, gap) {
  if (!seats?.length) {
    return seats || [];
  }

  const maximumBubbleRadius = Math.max(...seats.map((seat) => seat.r));
  const compacted = seats.map((seat) => ({ ...seat, sourceRadius: seat.radius }));
  const indicesByBubbleRadius = new Map();
  compacted.forEach((seat, index) => {
    const indices = indicesByBubbleRadius.get(seat.r) || [];
    indices.push(index);
    indicesByBubbleRadius.set(seat.r, indices);
  });
  const orderedGroups = [...indicesByBubbleRadius.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, indices]) => indices.sort((a, b) => compacted[a].radius - compacted[b].radius));

  const collides = (candidate, bubbleRadius, ignoredIndex) => compacted.some((neighbor, index) => (
    index !== ignoredIndex
    && Math.hypot(candidate.x - neighbor.x, candidate.y - neighbor.y) < bubbleRadius + neighbor.r + gap
  ));

  for (let pass = 0; pass < 2; pass += 1) {
    let previousGroupMeanRadius = MODELCARD_INNER_RADIUS;
    orderedGroups.forEach((groupIndices) => {
      groupIndices.forEach((seatIndex) => {
        const seat = compacted[seatIndex];
        const clearance = seat.r + gap / 2;
        const minimumRadius = Math.max(
          MODELCARD_INNER_RADIUS + clearance,
          previousGroupMeanRadius,
          seat.sourceRadius - (maximumBubbleRadius + seat.r + gap) * 1.65
        );
        const radialStep = Math.max(0.8, Math.min(1.5, seat.r * 0.35));
        const arcStep = radialStep;
        const itemId = seat.item?.concept_id || seat.item?.condition?.concept_id || seatIndex;
        const jitterUnit = (stableConceptHash(itemId) % 2001) / 1000 - 1;
        let selected = null;

        for (let radius = minimumRadius; radius < seat.radius - 0.1 && !selected; radius += radialStep) {
          const angularMargin = Math.asin(Math.min(0.96, clearance / radius));
          const minimumAngle = startAngle + angularMargin;
          const maximumAngle = endAngle - angularMargin;
          const angleStep = arcStep / radius;
          const maximumAngleOffset = Math.min(
            Math.ceil(((maximumBubbleRadius + seat.r + gap) * 2.2) / arcStep),
            Math.ceil((maximumAngle - minimumAngle) / (2 * angleStep))
          );
          const preferredAngle = Math.max(
            minimumAngle,
            Math.min(
              maximumAngle,
              seat.angle + jitterUnit * maximumAngleOffset * angleStep * 0.72
            )
          );

          for (let offset = 0; offset <= maximumAngleOffset && !selected; offset += 1) {
            const angles = offset === 0
              ? [preferredAngle]
              : [preferredAngle - offset * angleStep, preferredAngle + offset * angleStep];
            for (let angleIndex = 0; angleIndex < angles.length; angleIndex += 1) {
              const angle = angles[angleIndex];
              if (angle < minimumAngle || angle > maximumAngle) {
                continue;
              }
              const point = polarPoint(radius, angle);
              if (!collides(point, seat.r, seatIndex)) {
                selected = { ...point, angle, radius };
                break;
              }
            }
          }
        }

        if (selected) {
          Object.assign(seat, selected);
        }
      });
      previousGroupMeanRadius = groupIndices.reduce(
        (sum, seatIndex) => sum + compacted[seatIndex].radius,
        0
      ) / groupIndices.length;
    });
  }

  return compacted.map(({ sourceRadius, ...seat }) => seat);
}

function buildChapterToChapterAtlasModel(
  chapterConcepts,
  blocksByChapterId,
  conditionsByBlockId,
  conceptPrevalenceById,
  reverseOrder = false
) {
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

    const initialPacking = packCompactRadialRows(
      startAngle,
      endAngle,
      blocks.map((entry) => entry.blockConcept),
      (blockConcept) => radiusById.get(blockConcept.concept_id),
      (blockConcept) => blockConcept.concept_id,
      PACKED_MODELCARD_BUBBLE_GAP,
      reverseOrder
    );
    const packed = reverseOrder
      ? compactRadialSeats(startAngle, endAngle, initialPacking, PACKED_MODELCARD_BUBBLE_GAP)
      : initialPacking;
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

function packDiseaseRaritySector(
  startAngle,
  endAngle,
  items,
  reverseOrder = false,
  bubbleScale = 1
) {
  if (!items.length) {
    return [];
  }

  const sectorAngle = endAngle - startAngle;
  const remaining = items.map((item) => ({
    item,
    r: DISEASE_RARITY_RADII[item.rarityWeight] * bubbleScale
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
      if (reverseOrder && row.length && candidate.item.rarityWeight !== row[0].item.rarityWeight) {
        index += 1;
        continue;
      }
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

function optimizeDiseaseBubbleScale(chapterLayouts, sectorAngle, reverseOrder) {
  const fits = (scale) => chapterLayouts.every(({ conditions }, chapterIndex) => Boolean(
    packDiseaseRaritySector(
      chapterIndex * sectorAngle,
      (chapterIndex + 1) * sectorAngle,
      conditions,
      reverseOrder,
      scale
    )
  ));

  let lower = 1;
  let upper = 1.25;
  while (upper < 4 && fits(upper)) {
    lower = upper;
    upper *= 1.25;
  }
  upper = Math.min(4, upper);
  if (fits(upper)) {
    return upper;
  }

  for (let iteration = 0; iteration < 14; iteration += 1) {
    const midpoint = (lower + upper) / 2;
    if (fits(midpoint)) {
      lower = midpoint;
    } else {
      upper = midpoint;
    }
  }

  return lower * 0.998;
}

function diseaseRowExpansion(packedChapterLayouts) {
  const expansionLimits = packedChapterLayouts.flatMap(({ packed }) => packed.map((seat) => {
    const baselineRadius = MODELCARD_INNER_RADIUS + seat.r;
    const radialOffset = seat.radius - baselineRadius;
    if (radialOffset <= 0.001) {
      return Number.POSITIVE_INFINITY;
    }
    return (MODELCARD_OUTER_RADIUS - baselineRadius - seat.r) / radialOffset;
  })).filter(Number.isFinite);
  return expansionLimits.length > 0
    ? Math.max(1, Math.min(...expansionLimits))
    : 1;
}

function expandDiseaseSeat(seat, expansion) {
  const baselineRadius = MODELCARD_INNER_RADIUS + seat.r;
  const radius = baselineRadius + (seat.radius - baselineRadius) * expansion;
  return {
    ...seat,
    ...polarPoint(radius, seat.angle),
    radius
  };
}

function buildDiseaseModelcardAtlasModel(
  chapterConcepts,
  blocksByChapterId,
  conditionsByBlockId,
  conceptsById,
  conceptPrevalenceById,
  reverseOrder = false
) {
  const chapterCount = Math.max(1, chapterConcepts.length);
  const sectorAngle = (Math.PI * 2) / chapterCount;
  const regions = [];
  const tiles = [];
  const chapterLayouts = chapterConcepts.map((chapterConcept) => ({
    chapterConcept,
    conditions: (blocksByChapterId[chapterConcept.concept_id] || [])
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
      .sort((a, b) => (reverseOrder ? b.rarityWeight - a.rarityWeight : a.rarityWeight - b.rarityWeight)
        || stableConceptHash(a.condition.concept_id) - stableConceptHash(b.condition.concept_id)
        || sortConcepts(a.condition, b.condition))
  }));
  const bubbleScale = optimizeDiseaseBubbleScale(chapterLayouts, sectorAngle, reverseOrder);
  const packedChapterLayouts = chapterLayouts.map((layout, chapterIndex) => {
    const packed = packDiseaseRaritySector(
      chapterIndex * sectorAngle,
      (chapterIndex + 1) * sectorAngle,
      layout.conditions,
      reverseOrder,
      bubbleScale
    );
    if (!packed) {
      throw new Error(`Unable to pack disease modelcard chapter ${layout.chapterConcept.concept_id}`);
    }
    return { ...layout, packed };
  });
  const radialExpansion = diseaseRowExpansion(packedChapterLayouts);

  packedChapterLayouts.forEach(({ chapterConcept, conditions, packed }, chapterIndex) => {
    const startAngle = chapterIndex * sectorAngle;
    const endAngle = startAngle + sectorAngle;
    const midAngle = startAngle + sectorAngle / 2;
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

    conditions.forEach((rarity, conditionIndex) => {
      const condition = rarity.condition;
      const seat = expandDiseaseSeat(packed[conditionIndex], radialExpansion);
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
    bubbleScale,
    radialExpansion,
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

export function buildLevelOneModel(
  chapterConcepts,
  blocksByChapterId,
  conditionsByBlockId,
  conceptsById,
  layoutMode,
  conceptPrevalenceById
) {
  if (layoutMode === 'Chapter modelcard') {
    return buildChapterToChapterAtlasModel(
      chapterConcepts,
      blocksByChapterId,
      conditionsByBlockId,
      conceptPrevalenceById,
      true
    );
  }

  if (layoutMode === 'Disease modelcard') {
    return buildDiseaseModelcardAtlasModel(
      chapterConcepts,
      blocksByChapterId,
      conditionsByBlockId,
      conceptsById,
      conceptPrevalenceById,
      true
    );
  }
  throw new Error(`Unsupported atlas view mode: ${layoutMode}`);
}
