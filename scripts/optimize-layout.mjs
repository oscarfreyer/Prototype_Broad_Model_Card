import fs from 'fs';
import path from 'path';
import generateSynthDataset from '../src/data/generateSynth.js';
import { DEFAULT_LAYOUT_TUNING } from '../src/layout/layoutTuning.default.js';
import { GENERATED_LAYOUT_TUNING } from '../src/layout/layoutTuning.generated.js';

function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 5) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function parseArg(name, fallback) {
  const flag = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  if (!flag) {
    return fallback;
  }
  const value = Number(flag.split('=').slice(1).join('='));
  return Number.isFinite(value) ? value : fallback;
}

function conceptOrder(concept) {
  if (!concept) {
    return Number.MAX_SAFE_INTEGER;
  }
  if (Number.isFinite(concept.sort_order)) {
    return concept.sort_order;
  }
  return Number.MAX_SAFE_INTEGER;
}

function sortConcepts(a, b) {
  const orderDelta = conceptOrder(a) - conceptOrder(b);
  if (orderDelta !== 0) {
    return orderDelta;
  }
  return String(a?.concept_id || '').localeCompare(String(b?.concept_id || ''));
}

function sortConditionsByName(a, b) {
  const nameDelta = String(a?.pt || '').localeCompare(String(b?.pt || ''));
  if (nameDelta !== 0) {
    return nameDelta;
  }
  return sortConcepts(a, b);
}

function sortChapterConcepts(a, b) {
  const aa = Number.parseInt(String(a?.chapter_no || a?.icd11_code || ''), 10);
  const bb = Number.parseInt(String(b?.chapter_no || b?.icd11_code || ''), 10);
  const aNo = Number.isFinite(aa) ? aa : Number.MAX_SAFE_INTEGER;
  const bNo = Number.isFinite(bb) ? bb : Number.MAX_SAFE_INTEGER;
  if (aNo !== bNo) {
    return aNo - bNo;
  }
  return sortConcepts(a, b);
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

function runWidthCandidates(itemCount, cols, tuning) {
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
    const aspectPenalty = Math.abs(Math.log((width / height) / tuning.runWidthAspectTarget));
    const tallRatio = height / width;
    const wideRatio = width / height;
    const stretchPenalty =
      (tallRatio > tuning.runWidthTallThreshold ? (tallRatio - tuning.runWidthTallThreshold) * tuning.runWidthTallWeight : 0) +
      (wideRatio > tuning.runWidthWideThreshold ? (wideRatio - tuning.runWidthWideThreshold) * tuning.runWidthWideWeight : 0);
    const score = empty * tuning.runWidthEmptyWeight + aspectPenalty * tuning.runWidthAspectWeight + stretchPenalty;
    scored.push({ width, score, area });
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
    if (best.length >= tuning.runWidthTopN || seen.has(entry.width)) {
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

function layoutTieBreaker(a, b, targetAspect) {
  if (!b) {
    return true;
  }
  const aArea = a.cols * a.rows;
  const bArea = b.cols * b.rows;
  if (aArea !== bArea) {
    return aArea < bArea;
  }
  const aAspect = Math.abs(Math.log((a.cols / a.rows) / targetAspect));
  const bAspect = Math.abs(Math.log((b.cols / b.rows) / targetAspect));
  if (aAspect !== bAspect) {
    return aAspect < bAspect;
  }
  return (a.cols >= a.rows ? 1 : 0) > (b.cols >= b.rows ? 1 : 0);
}

function scoreLayoutByGroups(layout, itemCount, tuning) {
  const placements = layout.placements || [];
  if (!placements.length || itemCount <= 0) {
    return Number.POSITIVE_INFINITY;
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const runStats = new Map();

  placements.forEach((placement) => {
    const { run, x, y } = placement;
    const runKey = run.groupId || `run-${run._order}`;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    if (!runStats.has(runKey)) {
      runStats.set(runKey, { count: 0, minX: x, maxX: x, minY: y, maxY: y });
    }
    const stat = runStats.get(runKey);
    stat.count += 1;
    stat.minX = Math.min(stat.minX, x);
    stat.maxX = Math.max(stat.maxX, x);
    stat.minY = Math.min(stat.minY, y);
    stat.maxY = Math.max(stat.maxY, y);
  });

  const width = Math.max(1, maxX - minX + 1);
  const height = Math.max(1, maxY - minY + 1);
  const area = width * height;
  const ratio = width / height;
  const emptyRatio = Math.max(0, (area - itemCount) / area);
  const matrixAspectPenalty = Math.abs(Math.log(ratio / tuning.targetLayoutAspect));
  const horizontalPenalty =
    ratio < tuning.targetLayoutAspect * tuning.matrixHorizontalThresholdScale
      ? (tuning.targetLayoutAspect * tuning.matrixHorizontalThresholdScale / ratio - 1) * tuning.matrixHorizontalWeight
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
    const runHorizontalPenalty = runWidth < runHeight ? runHeight / runWidth - 1 : 0;
    const weight = Math.sqrt(stat.count);
    groupPenalty +=
      (aspectPenalty * tuning.groupAspectWeight +
        sparsePenalty * tuning.groupSparseWeight +
        runHorizontalPenalty * tuning.groupTallWeight) *
      weight;
    weightSum += weight;
  });

  const normalizedGroupPenalty = groupPenalty / Math.max(1, weightSum);
  return (
    matrixAspectPenalty * tuning.matrixAspectWeight +
    emptyRatio * tuning.matrixEmptyWeight +
    normalizedGroupPenalty * tuning.matrixGroupWeight +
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

function optimizeRunOrder({ baseRuns, buildLayout, scoreSeed, totalItems, tuning }) {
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
    if (cache.has(key)) {
      return cache.get(key);
    }
    const layout = buildLayout(order, false);
    const result = {
      order,
      score: scoreLayoutByGroups(layout, totalItems, tuning),
      cols: layout.cols,
      rows: layout.rows
    };
    cache.set(key, result);
    return result;
  };

  let best = null;
  candidateOrders.forEach((order) => {
    const candidate = evaluate(order);
    if (!best || candidate.score < best.score || layoutTieBreaker(candidate, best, tuning.targetLayoutAspect)) {
      best = candidate;
    }
  });

  let current = best;
  const iterations = Math.min(240, Math.max(70, count * 9));
  const rng = seededRng(scoreSeed);
  for (let i = 0; i < iterations; i += 1) {
    const proposalOrder = mutateOrder(current.order, rng);
    const proposal = evaluate(proposalOrder);
    const progress = i / Math.max(1, iterations - 1);
    const temperature = 0.02 + (1 - progress) * 0.21;
    const improvement = current.score - proposal.score;
    const accept =
      improvement > 0 || rng() < Math.exp(Math.max(-30, Math.min(30, improvement / Math.max(temperature, 0.001))));
    if (accept) {
      current = proposal;
    }
    if (
      proposal.score < best.score - 1e-9 ||
      (Math.abs(proposal.score - best.score) <= 1e-9 && layoutTieBreaker(proposal, best, tuning.targetLayoutAspect))
    ) {
      best = proposal;
      current = proposal;
    }
  }

  return best;
}

function findSkylinePlacement(skyline, runWidth, runHeight, cols, maxUsedCol, maxUsedRow, tuning, constraints = {}) {
  const minY = Number.isFinite(constraints.minY) ? constraints.minY : 0;
  const minXAtMinY = Number.isFinite(constraints.minXAtMinY) ? constraints.minXAtMinY : 0;
  const maxStart = Math.max(0, cols - runWidth);
  let best = null;

  for (let startX = 0; startX <= maxStart; startX += 1) {
    let baseY = 0;
    for (let col = startX; col < startX + runWidth; col += 1) {
      baseY = Math.max(baseY, skyline[col]);
    }
    if (baseY < minY || (baseY === minY && startX < minXAtMinY)) {
      continue;
    }

    let cavity = 0;
    let supportDrift = 0;
    for (let col = startX; col < startX + runWidth; col += 1) {
      const delta = baseY - skyline[col];
      cavity += delta;
      supportDrift += delta * delta;
    }

    const projectedCols = Math.max(maxUsedCol, startX + runWidth);
    const projectedRows = Math.max(maxUsedRow, baseY + runHeight);
    const projectedArea = projectedCols * projectedRows;
    const aspectPenalty = Math.abs(Math.log((projectedCols / projectedRows) / tuning.targetLayoutAspect));
    const score =
      projectedArea * tuning.skylineAreaWeight +
      projectedRows * tuning.skylineRowsWeight +
      cavity * tuning.skylineCavityWeight +
      supportDrift * tuning.skylineDriftWeight +
      aspectPenalty * tuning.skylineAspectWeight +
      startX * tuning.skylineStartWeight;

    if (
      !best ||
      score < best.score - 1e-9 ||
      (Math.abs(score - best.score) <= 1e-9 && baseY < best.y) ||
      (Math.abs(score - best.score) <= 1e-9 && baseY === best.y && startX < best.x)
    ) {
      best = { x: startX, y: baseY, score };
    }
  }
  return best || { x: 0, y: minY, score: Number.MAX_SAFE_INTEGER };
}

function buildBalancedLayout(orderedRuns, cols, tuning, includeItems = true, options = {}) {
  const enforceReadingOrder = Boolean(options.enforceReadingOrder);
  const prepared = orderedRuns.map((run, index) => ({ ...run, _order: index, _cursor: 0 }));
  const placements = [];
  const skyline = Array.from({ length: Math.max(1, cols) }, () => 0);
  let maxUsedCol = 0;
  let maxUsedRow = 0;
  let flowY = 0;
  let flowX = 0;

  prepared.forEach((run) => {
    const widthOptions =
      run._widthOptions && run._widthOptions.length
        ? run._widthOptions
        : [Math.max(1, Math.min(cols, run._width || clusterDimensions(run.items.length).width))];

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

      let placement = findSkylinePlacement(skyline, runWidth, runHeight, cols, maxUsedCol, maxUsedRow, tuning, {
        minY,
        minXAtMinY
      });
      if (enforceReadingOrder && placement.score === Number.MAX_SAFE_INTEGER) {
        placement = findSkylinePlacement(skyline, runWidth, runHeight, cols, maxUsedCol, maxUsedRow, tuning, {
          minY: flowY,
          minXAtMinY: 0
        });
      }
      if (enforceReadingOrder && placement.score === Number.MAX_SAFE_INTEGER) {
        placement = findSkylinePlacement(skyline, runWidth, runHeight, cols, maxUsedCol, maxUsedRow, tuning, {
          minY: 0,
          minXAtMinY: 0
        });
      }

      const shapePenalty = Math.abs(Math.log((runWidth / runHeight) / tuning.balancedRunAspectTarget));
      const score =
        placement.score +
        internalEmpty * tuning.balancedRunEmptyWeight +
        shapePenalty * tuning.balancedRunShapeWeight;

      if (
        !selected ||
        score < selected.score - 1e-9 ||
        (Math.abs(score - selected.score) <= 1e-9 && runWidth > selected.runWidth)
      ) {
        selected = { runWidth, runHeight, position: placement, score };
      }
    });

    const runWidth = selected?.runWidth || 1;
    const runHeight = selected?.runHeight || 1;
    const originX = selected?.position?.x || 0;
    const originY = selected?.position?.y || 0;
    let placed = 0;

    for (let y = 0; y < runHeight && placed < run.items.length; y += 1) {
      const rowCount = Math.min(runWidth, run.items.length - placed);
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

    run._cursor += placed;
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

  return {
    placements,
    cols: Math.max(1, Math.min(cols, maxUsedCol)),
    rows: Math.max(1, maxUsedRow)
  };
}

function layoutRunsBalanced(runs, tuning, options = {}) {
  const preserveOrder = Boolean(options.preserveOrder);
  const enforceReadingOrder = Boolean(options.enforceReadingOrder);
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
      _widthOptions: runWidthCandidates(totalItems, Math.max(dims.width, dims.height + 1), tuning)
    };
    return buildBalancedLayout([run], Math.max(dims.width, dims.height), tuning, true, { enforceReadingOrder });
  }

  const protoRuns = nonEmptyRuns.map((run) => {
    const dims = clusterDimensions(run.items.length);
    return { ...run, _baseWidth: dims.width, _baseHeight: dims.height };
  });
  const maxRunWidth = Math.max(2, ...protoRuns.map((run) => run._baseWidth));
  const baseCols = Math.max(maxRunWidth, Math.round(Math.sqrt(totalItems * tuning.targetLayoutAspect * tuning.balancedBaseScale)));
  const columnCandidates = candidateColumnsAround(baseCols, maxRunWidth, tuning.balancedColumnSpan);
  const seedBase = hashLayoutSeed(nonEmptyRuns.map((run) => `${run.groupId || ''}:${run.items.length}`).join('|'));

  let bestLayout = null;
  let bestScore = Number.POSITIVE_INFINITY;

  columnCandidates.forEach((cols) => {
    const baseRuns = protoRuns.map((run) => {
      const candidates = runWidthCandidates(run.items.length, cols, tuning);
      const width = Math.max(1, Math.min(cols, run._baseWidth));
      const height = Math.max(1, Math.ceil(run.items.length / width));
      return { ...run, _width: width, _height: height, _widthOptions: candidates };
    });

    if (preserveOrder) {
      const fixedOrder = Array.from({ length: baseRuns.length }, (_, index) => index);
      const scoredLayout = buildBalancedLayout(fixedOrder.map((index) => baseRuns[index]), cols, tuning, false, {
        enforceReadingOrder
      });
      const score = scoreLayoutByGroups(scoredLayout, totalItems, tuning);
      const candidateLayout = buildBalancedLayout(fixedOrder.map((index) => baseRuns[index]), cols, tuning, true, {
        enforceReadingOrder
      });
      if (
        score < bestScore - 1e-9 ||
        (Math.abs(score - bestScore) <= 1e-9 && layoutTieBreaker(candidateLayout, bestLayout, tuning.targetLayoutAspect))
      ) {
        bestScore = score;
        bestLayout = candidateLayout;
      }
      return;
    }

    const optimized = optimizeRunOrder({
      baseRuns,
      totalItems,
      scoreSeed: seedBase ^ Math.imul(cols + 31, 2654435761),
      tuning,
      buildLayout: (order, includeItems) =>
        buildBalancedLayout(order.map((index) => baseRuns[index]), cols, tuning, includeItems, {
          enforceReadingOrder: false
        })
    });

    const candidateLayout = buildBalancedLayout(optimized.order.map((index) => baseRuns[index]), cols, tuning, true, {
      enforceReadingOrder: false
    });
    if (
      optimized.score < bestScore - 1e-9 ||
      (Math.abs(optimized.score - bestScore) <= 1e-9 && layoutTieBreaker(candidateLayout, bestLayout, tuning.targetLayoutAspect))
    ) {
      bestScore = optimized.score;
      bestLayout = candidateLayout;
    }
  });

  return bestLayout || { placements: [], cols: 1, rows: 1 };
}

function sortCellsByCenter(cells) {
  if (!cells.length) {
    return [];
  }
  const centerX = cells.reduce((sum, cell) => sum + cell.x, 0) / cells.length;
  const centerY = cells.reduce((sum, cell) => sum + cell.y, 0) / cells.length;
  return [...cells].sort((a, b) => {
    const da = (a.x - centerX) ** 2 + (a.y - centerY) ** 2;
    const db = (b.x - centerX) ** 2 + (b.y - centerY) ** 2;
    if (da !== db) {
      return da - db;
    }
    if (a.y !== b.y) {
      return a.y - b.y;
    }
    return a.x - b.x;
  });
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
    const run = { ...baseRun, _order: index };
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
      runCells.push({ x: originX + (i % run._width), y: originY + Math.floor(i / run._width) });
    }

    const orderedCells = sortCellsByCenter(runCells);
    const orderedItems = includeItems ? [...run.items].sort(itemComparator) : null;
    orderedCells.forEach((cell, cellIndex) => {
      const item = includeItems ? orderedItems[cellIndex] || null : null;
      placements.push({ run, item, x: cell.x, y: cell.y, isPlaceholder: includeItems ? item == null : false });
    });

    cursorX += run._width + gapValue;
    rowWidthUsed = Math.max(rowWidthUsed, cursorX - gapValue);
    activeRowHeight = Math.max(activeRowHeight, run._height);
    maxUsedCol = Math.max(maxUsedCol, rowWidthUsed);
  });

  centerRow();
  return { placements, cols: Math.max(1, maxUsedCol), rows: Math.max(1, cursorY + activeRowHeight) };
}

function layoutRunsRectangular(runs, tuning, options = {}) {
  const gap = Number.isFinite(options.gap) ? options.gap : 1;
  const itemComparator = options.itemComparator || sortConcepts;
  const preserveOrder = Boolean(options.preserveOrder);

  const prepared = runs
    .map((run) => {
      if (!run.items.length) {
        return null;
      }
      const { width, height } = nearSquareDimensions(run.items.length);
      return { ...run, _width: width, _height: height, _area: width * height };
    })
    .filter(Boolean);

  if (!prepared.length) {
    return { placements: [], cols: 1, rows: 1 };
  }

  const totalItems = prepared.reduce((sum, run) => sum + run.items.length, 0);
  const totalArea = prepared.reduce((sum, run) => sum + run._area, 0);
  const maxRunWidth = Math.max(...prepared.map((run) => run._width));
  const baseCols = Math.max(maxRunWidth, Math.round(Math.sqrt(totalArea * tuning.targetLayoutAspect * tuning.rectBaseScale)));
  const columnCandidates = candidateColumnsAround(baseCols, maxRunWidth, tuning.rectColumnSpan);
  const seedBase = hashLayoutSeed(prepared.map((run) => `${run.groupId || ''}:${run.items.length}`).join('|'));

  let bestLayout = null;
  let bestScore = Number.POSITIVE_INFINITY;

  columnCandidates.forEach((targetCols) => {
    if (preserveOrder) {
      const fixedOrder = Array.from({ length: prepared.length }, (_, index) => index);
      const scoredLayout = buildRectangularLayout(fixedOrder.map((index) => prepared[index]), targetCols, gap, itemComparator, false);
      const score = scoreLayoutByGroups(scoredLayout, totalItems, tuning);
      const candidateLayout = buildRectangularLayout(fixedOrder.map((index) => prepared[index]), targetCols, gap, itemComparator, true);
      if (
        score < bestScore - 1e-9 ||
        (Math.abs(score - bestScore) <= 1e-9 && layoutTieBreaker(candidateLayout, bestLayout, tuning.targetLayoutAspect))
      ) {
        bestScore = score;
        bestLayout = candidateLayout;
      }
      return;
    }

    const optimized = optimizeRunOrder({
      baseRuns: prepared,
      totalItems,
      tuning,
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
      (Math.abs(optimized.score - bestScore) <= 1e-9 && layoutTieBreaker(candidateLayout, bestLayout, tuning.targetLayoutAspect))
    ) {
      bestScore = optimized.score;
      bestLayout = candidateLayout;
    }
  });

  return bestLayout || { placements: [], cols: 1, rows: 1 };
}

function countItems(runs) {
  return runs.reduce((sum, run) => sum + run.items.length, 0);
}

function missingRatio(layout, itemCount) {
  const area = Math.max(1, layout.cols * layout.rows);
  return Math.max(0, (area - itemCount) / area);
}

function runAnchors(layout) {
  const map = new Map();
  (layout.placements || []).forEach((placement) => {
    const key = placement.run.groupId || `run-${placement.run._order}`;
    const current = map.get(key);
    if (!current || placement.y < current.y || (placement.y === current.y && placement.x < current.x)) {
      map.set(key, { key, x: placement.x, y: placement.y });
    }
  });
  return [...map.values()];
}

function readingOrderPenalty(layout, expectedRuns) {
  const expected = new Map(expectedRuns.map((run, index) => [run.groupId || `run-${index}`, index]));
  const ordered = runAnchors(layout).sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
  if (!ordered.length) {
    return 0;
  }
  let total = 0;
  ordered.forEach((anchor, index) => {
    const exp = expected.get(anchor.key);
    if (Number.isFinite(exp)) {
      total += Math.abs(exp - index);
    }
  });
  return total / Math.max(1, ordered.length);
}

function rectangularRegularityPenalty(layout) {
  if (!layout.placements?.length) {
    return 0;
  }
  const byRow = new Map();
  layout.placements.forEach((placement) => {
    if (!byRow.has(placement.y)) {
      byRow.set(placement.y, 0);
    }
    byRow.set(placement.y, byRow.get(placement.y) + 1);
  });
  const rowCounts = [...byRow.values()];
  const mean = rowCounts.reduce((sum, v) => sum + v, 0) / rowCounts.length;
  const variance = rowCounts.reduce((sum, v) => sum + (v - mean) ** 2, 0) / rowCounts.length;
  const normalizedVar = Math.sqrt(variance) / Math.max(1, layout.cols);
  const lowFill = rowCounts.reduce((sum, v) => sum + Math.max(0, 0.82 - v / Math.max(1, layout.cols)), 0) / rowCounts.length;
  return normalizedVar + lowFill;
}

function buildScenarioData(seed = '20260302') {
  const dataset = generateSynthDataset(seed);
  const concepts = dataset.concepts;
  const chapterConcepts = concepts.filter((concept) => concept.level === 0).sort(sortChapterConcepts);

  const blocksByChapterId = {};
  concepts
    .filter((concept) => concept.level === 1)
    .forEach((block) => {
      if (!blocksByChapterId[block.parent_id]) {
        blocksByChapterId[block.parent_id] = [];
      }
      blocksByChapterId[block.parent_id].push(block);
    });
  Object.keys(blocksByChapterId).forEach((chapterId) => {
    blocksByChapterId[chapterId].sort(sortConcepts);
  });

  const conditionsByBlockId = {};
  concepts
    .filter((concept) => concept.level === 2)
    .forEach((condition) => {
      if (!conditionsByBlockId[condition.parent_id]) {
        conditionsByBlockId[condition.parent_id] = [];
      }
      conditionsByBlockId[condition.parent_id].push(condition);
    });
  Object.keys(conditionsByBlockId).forEach((blockId) => {
    conditionsByBlockId[blockId].sort(sortConditionsByName);
  });

  const level1Runs = chapterConcepts.map((chapterConcept) => ({
    groupId: chapterConcept.concept_id,
    frameKind: 'chapter',
    chapter: chapterConcept.chapter ?? chapterConcept.specialty,
    specialty: chapterConcept.specialty,
    items: blocksByChapterId[chapterConcept.concept_id] || []
  }));

  const level2RunSets = chapterConcepts.map((chapterConcept) => {
    const blocks = blocksByChapterId[chapterConcept.concept_id] || [];
    const runs = blocks.map((blockConcept) => ({
      groupId: blockConcept.concept_id,
      frameKind: 'group',
      chapter: chapterConcept.chapter ?? chapterConcept.specialty,
      specialty: chapterConcept.specialty,
      items: [...(conditionsByBlockId[blockConcept.concept_id] || [])]
    }));
    return runs.filter((run) => run.items.length > 0);
  });

  const level3Runs = concepts
    .filter((concept) => concept.level === 1)
    .slice(0, 56)
    .map((blockConcept) => ({
      groupId: blockConcept.concept_id,
      frameKind: 'group',
      chapter: blockConcept.chapter ?? blockConcept.specialty,
      specialty: blockConcept.specialty,
      items: [...(conditionsByBlockId[blockConcept.concept_id] || [])]
    }))
    .filter((run) => run.items.length > 0)
    .map((run) => [run]);

  return {
    level1Runs: level1Runs.filter((run) => run.items.length > 0),
    level2RunSets: level2RunSets.filter((runs) => runs.length > 0),
    level3RunSets: level3Runs
  };
}

function evaluateTuning(tuning, scenario) {
  const level1Continuous = layoutRunsBalanced(scenario.level1Runs, tuning, {
    preserveOrder: true,
    enforceReadingOrder: true
  });
  const level1Rect = layoutRunsRectangular(scenario.level1Runs, tuning, {
    gap: 0,
    itemComparator: sortConcepts,
    preserveOrder: true
  });

  const level1Items = countItems(scenario.level1Runs);
  let score = 0;
  const diagnostics = {
    level1ContinuousMissing: missingRatio(level1Continuous, level1Items),
    level1RectMissing: missingRatio(level1Rect, level1Items),
    level1ContinuousOrderPenalty: readingOrderPenalty(level1Continuous, scenario.level1Runs),
    level1RectOrderPenalty: readingOrderPenalty(level1Rect, scenario.level1Runs),
    level2ContinuousMissing: 0,
    level2RectRegularity: 0,
    level2RectMissing: 0,
    level3ContinuousMissing: 0
  };

  score += diagnostics.level1ContinuousMissing * 920;
  score += scoreLayoutByGroups(level1Continuous, level1Items, tuning) * 180;
  score += diagnostics.level1ContinuousOrderPenalty * 520;
  score += diagnostics.level1RectMissing * 160;
  score += rectangularRegularityPenalty(level1Rect) * 240;
  score += diagnostics.level1RectOrderPenalty * 140;

  scenario.level2RunSets.forEach((runs) => {
    const items = countItems(runs);
    const contLayout = layoutRunsBalanced(runs, tuning);
    const rectLayout = layoutRunsRectangular(runs, tuning, {
      gap: 0,
      itemComparator: sortConditionsByName
    });
    const contMissing = missingRatio(contLayout, items);
    const rectMissing = missingRatio(rectLayout, items);
    const rectRegularity = rectangularRegularityPenalty(rectLayout);
    diagnostics.level2ContinuousMissing += contMissing;
    diagnostics.level2RectRegularity += rectRegularity;
    diagnostics.level2RectMissing += rectMissing;
    score += contMissing * 180 + scoreLayoutByGroups(contLayout, items, tuning) * 45;
    score += rectRegularity * 95 + rectMissing * 35;
  });

  if (scenario.level2RunSets.length) {
    diagnostics.level2ContinuousMissing /= scenario.level2RunSets.length;
    diagnostics.level2RectRegularity /= scenario.level2RunSets.length;
    diagnostics.level2RectMissing /= scenario.level2RunSets.length;
  }

  scenario.level3RunSets.forEach((runs) => {
    const items = countItems(runs);
    const contLayout = layoutRunsBalanced(runs, tuning);
    const contMissing = missingRatio(contLayout, items);
    diagnostics.level3ContinuousMissing += contMissing;
    score += contMissing * 42;
  });
  if (scenario.level3RunSets.length) {
    diagnostics.level3ContinuousMissing /= scenario.level3RunSets.length;
  }

  return { score, diagnostics };
}

const INT_KEYS = new Set(['runWidthTopN', 'balancedColumnSpan', 'rectColumnSpan']);
const PARAM_BOUNDS = {
  targetLayoutAspect: [1.45, 1.9],
  runWidthAspectTarget: [0.92, 1.34],
  runWidthTallThreshold: [1.55, 2.5],
  runWidthTallWeight: [1.2, 10.5],
  runWidthWideThreshold: [2.2, 4.2],
  runWidthWideWeight: [0.8, 7.5],
  runWidthEmptyWeight: [1.1, 6.5],
  runWidthAspectWeight: [1.5, 10.5],
  runWidthTopN: [3, 9],
  matrixAspectWeight: [1.2, 6.0],
  matrixEmptyWeight: [2.0, 8.8],
  matrixGroupWeight: [1.1, 5.5],
  matrixHorizontalThresholdScale: [0.64, 0.92],
  matrixHorizontalWeight: [1.0, 5.0],
  groupAspectWeight: [0.8, 2.8],
  groupSparseWeight: [0.8, 2.6],
  groupTallWeight: [0.5, 2.1],
  skylineAreaWeight: [45, 220],
  skylineRowsWeight: [8, 70],
  skylineCavityWeight: [6, 52],
  skylineDriftWeight: [0.8, 9.6],
  skylineAspectWeight: [6, 66],
  skylineStartWeight: [0, 0.2],
  balancedRunAspectTarget: [0.95, 1.35],
  balancedRunEmptyWeight: [25, 220],
  balancedRunShapeWeight: [5, 55],
  balancedBaseScale: [0.68, 1.18],
  balancedColumnSpan: [4, 11],
  rectBaseScale: [0.72, 1.2],
  rectColumnSpan: [4, 11]
};

function normalizeTuning(candidate) {
  const next = {};
  Object.entries(PARAM_BOUNDS).forEach(([key, [min, max]]) => {
    const raw = Number.isFinite(candidate[key]) ? candidate[key] : DEFAULT_LAYOUT_TUNING[key];
    const clamped = clamp(raw, min, max);
    next[key] = INT_KEYS.has(key) ? Math.round(clamped) : round(clamped, 6);
  });
  return next;
}

function randomCandidate(rng, anchor, intensity = 1) {
  const next = {};
  Object.entries(PARAM_BOUNDS).forEach(([key, [min, max]]) => {
    const span = max - min;
    const pivot = Number.isFinite(anchor?.[key]) ? anchor[key] : DEFAULT_LAYOUT_TUNING[key];
    const delta = (rng() * 2 - 1) * span * (0.35 * intensity);
    const jitter = (rng() * 2 - 1) * span * 0.05;
    next[key] = pivot + delta + jitter;
  });
  return normalizeTuning(next);
}

function writeGeneratedConfig(tuning, metadata) {
  const outputPath = path.resolve('src/layout/layoutTuning.generated.js');
  const text = [
    `// Auto-generated by scripts/optimize-layout.mjs on ${new Date().toISOString()}`,
    `// score=${round(metadata.score, 4)} iterations=${metadata.iterations} seed=${metadata.seed}`,
    'export const GENERATED_LAYOUT_TUNING = ',
    `${JSON.stringify(tuning, null, 2)};`,
    ''
  ].join('\n');
  fs.writeFileSync(outputPath, text, 'utf8');
}

function main() {
  const iterations = Math.max(40, Math.round(parseArg('iterations', 360)));
  const randomSeed = Math.round(parseArg('seed', 20260303));
  const rng = mulberry32(randomSeed);
  const scenario = buildScenarioData('20260302');

  const base = normalizeTuning({
    ...DEFAULT_LAYOUT_TUNING,
    ...GENERATED_LAYOUT_TUNING
  });
  let best = base;
  let bestEval = evaluateTuning(best, scenario);
  const history = [{ step: 0, score: bestEval.score }];

  for (let i = 1; i <= iterations; i += 1) {
    const phase = i / iterations;
    const intensity = phase < 0.3 ? 1.25 : phase < 0.75 ? 0.7 : 0.35;
    const anchor = phase < 0.25 ? base : best;
    const candidate = randomCandidate(rng, anchor, intensity);
    const evaluated = evaluateTuning(candidate, scenario);
    if (
      evaluated.score < bestEval.score - 1e-9 ||
      (Math.abs(evaluated.score - bestEval.score) <= 1e-9 && candidate.balancedBaseScale > best.balancedBaseScale)
    ) {
      best = candidate;
      bestEval = evaluated;
      history.push({ step: i, score: evaluated.score });
    }
  }

  writeGeneratedConfig(best, { score: bestEval.score, iterations, seed: randomSeed });

  console.log('Optimization complete.');
  console.log(`Iterations: ${iterations}`);
  console.log(`Best score: ${round(bestEval.score, 4)}`);
  console.log('Diagnostics:', JSON.stringify(bestEval.diagnostics, null, 2));
  console.log('Updated: src/layout/layoutTuning.generated.js');
}

main();
