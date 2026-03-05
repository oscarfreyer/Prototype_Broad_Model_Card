import {
  buildHeadingLabel,
  layoutRunsBalanced,
  layoutRunsByRadialSectors,
  redistributePlacementsByCenter,
  sortConditionsByPrevalence,
  sortRunsByAveragePrevalence
} from './atlasLayout.js';

const GROUPED_LEVEL2_HIGH_FIDELITY_CHAPTERS = new Set(['01', '06', '08', '09', '13', '14']);
const GROUPED_LEVEL2_FAST_ITERATIONS = 88;
const GROUPED_LEVEL2_HIGH_FIDELITY_ITERATIONS = 120;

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
    chapterId,
    tiles,
    cols,
    rows,
    outlines: []
  };
}
