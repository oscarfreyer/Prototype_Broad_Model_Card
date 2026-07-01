import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AtlasRadial from './components/AtlasRadial';
import Controls from './components/Controls';
import DetailsPanel from './components/DetailsPanel';
import { downloadTableDatasetJson } from './data/tableDataset.js';
import useTableDataset from './data/useTableDataset.js';
import {
  buildLevelOneModel,
  conceptDepthInKind,
  sortChapterConcepts,
  sortConcepts,
  sortConditionsByName
} from './layout/atlasLayout.js';
import {
  buildLevel2ModelFromPayload,
  createLevel2LayoutPayload,
  makeLevel2LayoutKey
} from './layout/level2Layout.js';

const VIEW_MODES = ['Overall', 'Performance', 'Evidence', 'Intended use'];
const ATLAS_LAYOUT_MODES = [
  'Chapter modelcard',
  'Disease modelcard'
];
const CHAPTER_LAYOUT_MODES = ['Modelcard'];
const UI_MODE_SIMPLE = 'simple';
const UI_MODE_EXPERT = 'expert';
const UI_MODE_MULTIMORBIDITY = 'multimorbidity';
const MAX_SEARCH_MATCHES = 80;
const EMPTY_LEVEL2_MODEL = Object.freeze({
  kind: 'circle-chapter',
  chapterId: null,
  tiles: [],
  cols: 1,
  rows: 1,
  outlines: []
});

function App() {
  const {
    dataset,
    modelVersion,
    setModelVersion,
    useCase: taskMode,
    setUseCase: setTaskMode,
    availableModels,
    availableUseCases,
    loadedModelVersion,
    loadedUseCase,
    isLoading: isLoadingDataset,
    isSwitchingModel,
    error: datasetError
  } = useTableDataset();
  const [ageLens, setAgeLens] = useState('All ages');
  const [sexLens, setSexLens] = useState('All sexes');
  const [ethnicityLens, setEthnicityLens] = useState('All ethnicities');
  const [uiMode, setUiMode] = useState(UI_MODE_SIMPLE);
  const [viewMode, setViewMode] = useState('Overall');
  const [atlasLayoutMode, setAtlasLayoutMode] = useState(ATLAS_LAYOUT_MODES[0]);
  const [chapterLayoutMode, setChapterLayoutMode] = useState(CHAPTER_LAYOUT_MODES[0]);
  const [showGroupBorders, setShowGroupBorders] = useState(true);
  const [searchValue, setSearchValue] = useState('');
  const [searchStatus, setSearchStatus] = useState('');
  const [searchMatches, setSearchMatches] = useState([]);
  const [currentLevel, setCurrentLevel] = useState(0);
  const [breadcrumbIds, setBreadcrumbIds] = useState([]);
  const [selectedTileId, setSelectedTileId] = useState(null);
  const [selectedConceptId, setSelectedConceptId] = useState(null);
  const [multimorbidityConditionIds, setMultimorbidityConditionIds] = useState([]);
  const [focusState, setFocusState] = useState({ tileId: null, token: 0 });
  const [level2Models, setLevel2Models] = useState({});
  const [pendingLevel2Key, setPendingLevel2Key] = useState(null);
  const [level2ComputeError, setLevel2ComputeError] = useState('');

  const level2ModelCacheRef = useRef(new Map());
  const level2WorkerRef = useRef(null);
  const level2RequestIdRef = useRef(0);
  const level2RequestMetaRef = useRef(new Map());
  const level2InFlightKeysRef = useRef(new Set());
  const latestRequestedLevel2KeyRef = useRef('');
  const level2DatasetTokenRef = useRef(0);

  useEffect(() => {
    const ensureSelection = (value, setValue, options) => {
      if (!Array.isArray(options) || options.length === 0) {
        return;
      }
      if (!options.includes(value)) {
        setValue(options[0]);
      }
    };

    ensureSelection(ageLens, setAgeLens, dataset.metricAxes.age_lens);
    ensureSelection(sexLens, setSexLens, dataset.metricAxes.sex_lens);
    ensureSelection(ethnicityLens, setEthnicityLens, dataset.metricAxes.ethnicity_lens);
  }, [
    ageLens,
    sexLens,
    ethnicityLens,
    dataset.metricAxes.age_lens,
    dataset.metricAxes.sex_lens,
    dataset.metricAxes.ethnicity_lens
  ]);

  const conceptsById = useMemo(() => {
    const map = {};
    dataset.concepts.forEach((concept) => {
      map[concept.concept_id] = concept;
    });
    return map;
  }, [dataset.concepts]);

  const conceptPathById = useMemo(() => {
    const pathMap = {};

    dataset.concepts.forEach((concept) => {
      const path = [];
      let cursor = concept;
      while (cursor) {
        path.unshift(cursor.pt);
        cursor = cursor.parent_id ? conceptsById[cursor.parent_id] : null;
      }
      pathMap[concept.concept_id] = path;
    });

    return pathMap;
  }, [dataset.concepts, conceptsById]);

  const conceptPrevalenceById = useMemo(() => {
    const childByParent = {};
    dataset.concepts.forEach((concept) => {
      if (!concept.parent_id) {
        return;
      }
      if (!childByParent[concept.parent_id]) {
        childByParent[concept.parent_id] = [];
      }
      childByParent[concept.parent_id].push(concept.concept_id);
    });

    const memo = {};

    const visit = (conceptId) => {
      if (Object.prototype.hasOwnProperty.call(memo, conceptId)) {
        return memo[conceptId];
      }
      const concept = conceptsById[conceptId];
      if (!concept) {
        return null;
      }
      if (concept.level === 2) {
        memo[conceptId] = concept.prevalence_score ?? null;
        return memo[conceptId];
      }

      const childIds = childByParent[conceptId] || [];
      let sum = 0;
      let count = 0;
      childIds.forEach((id) => {
        const prevalence = visit(id);
        if (prevalence == null) {
          return;
        }
        sum += prevalence;
        count += 1;
      });
      memo[conceptId] = count ? sum / count : null;
      return memo[conceptId];
    };

    dataset.concepts.forEach((concept) => {
      visit(concept.concept_id);
    });

    return memo;
  }, [dataset.concepts, conceptsById]);

  const chapterConcepts = useMemo(
    () => dataset.concepts.filter((concept) => concept.level === 0).sort(sortChapterConcepts),
    [dataset.concepts]
  );

  const blocksByChapterId = useMemo(() => {
    const map = {};
    dataset.concepts
      .filter((concept) => concept.level === 1)
      .forEach((block) => {
        if (!map[block.parent_id]) {
          map[block.parent_id] = [];
        }
        map[block.parent_id].push(block);
      });

    Object.keys(map).forEach((chapterId) => {
      map[chapterId].sort(sortConcepts);
    });

    return map;
  }, [dataset.concepts]);

  const { topLevelConditionsByBlockId, allConditionsByBlockId } = useMemo(() => {
    const topLevelMap = {};
    const allMap = {};

    dataset.concepts
      .filter((concept) => concept.level === 2)
      .forEach((condition) => {
        if (!condition.parent_id) {
          return;
        }

        if (!allMap[condition.parent_id]) {
          allMap[condition.parent_id] = [];
        }
        allMap[condition.parent_id].push(condition);

        if (conceptDepthInKind(condition) <= 1) {
          if (!topLevelMap[condition.parent_id]) {
            topLevelMap[condition.parent_id] = [];
          }
          topLevelMap[condition.parent_id].push(condition);
        }
      });

    [topLevelMap, allMap].forEach((map) => {
      Object.keys(map).forEach((blockId) => {
        map[blockId].sort(sortConcepts);
      });
    });

    return {
      topLevelConditionsByBlockId: topLevelMap,
      allConditionsByBlockId: allMap
    };
  }, [dataset.concepts]);

  const firstConditionByBlockId = useMemo(() => {
    const map = {};
    Object.keys(topLevelConditionsByBlockId).forEach((blockId) => {
      const sorted = [...topLevelConditionsByBlockId[blockId]].sort(sortConditionsByName);
      map[blockId] = sorted[0] || null;
    });
    return map;
  }, [topLevelConditionsByBlockId]);

  const firstConditionByChapterId = useMemo(() => {
    const map = {};
    Object.keys(blocksByChapterId).forEach((chapterId) => {
      const blocks = blocksByChapterId[chapterId] || [];
      map[chapterId] = null;
      for (let i = 0; i < blocks.length; i += 1) {
        const condition = firstConditionByBlockId[blocks[i].concept_id] || null;
        if (condition) {
          map[chapterId] = condition;
          break;
        }
      }
    });
    return map;
  }, [blocksByChapterId, firstConditionByBlockId]);

  const searchableConcepts = useMemo(() => {
    return dataset.concepts.map((concept) => ({
      concept,
      conceptCode: String(concept.icd11_code || concept.concept_id).toLowerCase(),
      haystack: `${concept.pt} ${concept.fsn} ${concept.concept_id}`.toLowerCase()
    }));
  }, [dataset.concepts]);

  const isMultimorbidityMode = uiMode === UI_MODE_MULTIMORBIDITY;
  const isExpertMode = uiMode === UI_MODE_EXPERT;

  const effectiveAtlasLayoutMode = isMultimorbidityMode
    ? ATLAS_LAYOUT_MODES[1]
    : uiMode === UI_MODE_SIMPLE
      ? ATLAS_LAYOUT_MODES[0]
      : atlasLayoutMode;

  const level1Model = useMemo(
    () =>
      buildLevelOneModel(
        chapterConcepts,
        blocksByChapterId,
        topLevelConditionsByBlockId,
        conceptsById,
        effectiveAtlasLayoutMode,
        conceptPrevalenceById
      ),
    [
      chapterConcepts,
      blocksByChapterId,
      topLevelConditionsByBlockId,
      conceptsById,
      effectiveAtlasLayoutMode,
      conceptPrevalenceById
    ]
  );

  const applyLevel2ModelResult = useCallback((requestId, model) => {
    const meta = level2RequestMetaRef.current.get(requestId);
    if (!meta) {
      return;
    }

    level2RequestMetaRef.current.delete(requestId);
    level2InFlightKeysRef.current.delete(meta.key);

    if (meta.datasetToken !== level2DatasetTokenRef.current) {
      return;
    }

    level2ModelCacheRef.current.set(meta.key, model);
    setLevel2Models((current) => ({
      ...current,
      [meta.key]: model
    }));

    if (latestRequestedLevel2KeyRef.current === meta.key) {
      setPendingLevel2Key((pending) => (pending === meta.key ? null : pending));
      setLevel2ComputeError('');
    }
  }, []);

  const applyLevel2ModelError = useCallback((requestId, errorMessage) => {
    const meta = level2RequestMetaRef.current.get(requestId);
    if (!meta) {
      return;
    }

    level2RequestMetaRef.current.delete(requestId);
    level2InFlightKeysRef.current.delete(meta.key);

    if (meta.datasetToken !== level2DatasetTokenRef.current) {
      return;
    }

    if (latestRequestedLevel2KeyRef.current === meta.key) {
      setPendingLevel2Key((pending) => (pending === meta.key ? null : pending));
      setLevel2ComputeError(errorMessage || 'Failed to prepare chapter view.');
    }
  }, []);

  useEffect(() => {
    if (typeof Worker === 'undefined') {
      return undefined;
    }

    const worker = new Worker(new URL('./workers/level2LayoutWorker.js', import.meta.url), {
      type: 'module'
    });
    level2WorkerRef.current = worker;

    worker.onmessage = (event) => {
      const { requestId, model, error } = event.data || {};
      if (!Number.isFinite(requestId)) {
        return;
      }

      if (error) {
        applyLevel2ModelError(requestId, error);
        return;
      }

      applyLevel2ModelResult(requestId, model);
    };

    return () => {
      worker.terminate();
      level2WorkerRef.current = null;
    };
  }, [applyLevel2ModelError, applyLevel2ModelResult]);

  const level2LayoutDataKey = [
    dataset.meta.tableGeneratedAt,
    dataset.meta.prevalenceDatasetId,
    dataset.meta.prevalenceGeneratedAt,
    dataset.concepts.length
  ].join('|');

  useEffect(() => {
    level2DatasetTokenRef.current += 1;
    level2RequestMetaRef.current.clear();
    level2InFlightKeysRef.current.clear();
    level2ModelCacheRef.current.clear();
    latestRequestedLevel2KeyRef.current = '';
    setLevel2Models({});
    setPendingLevel2Key(null);
    setLevel2ComputeError('');
  }, [level2LayoutDataKey]);

  const requestLevel2Model = useCallback((chapterId, nextLayoutMode) => {
    const key = makeLevel2LayoutKey(chapterId, nextLayoutMode);
    if (!key) {
      return;
    }

    latestRequestedLevel2KeyRef.current = key;
    setLevel2ComputeError('');

    const cached = level2ModelCacheRef.current.get(key);
    if (cached) {
      setLevel2Models((current) =>
        current[key]
          ? current
          : {
              ...current,
              [key]: cached
            }
      );
      setPendingLevel2Key((pending) => (pending === key ? null : pending));
      return;
    }

    setPendingLevel2Key(key);
    if (level2InFlightKeysRef.current.has(key)) {
      return;
    }

    const chapterConcept = conceptsById[chapterId] || null;
    const blocks = blocksByChapterId[chapterId] || [];
    const payload = createLevel2LayoutPayload({
      chapterId,
      chapterConcept,
      blocks,
      allConditionsByBlockId,
      layoutMode: nextLayoutMode
    });

    const requestId = level2RequestIdRef.current + 1;
    level2RequestIdRef.current = requestId;
    level2RequestMetaRef.current.set(requestId, {
      key,
      datasetToken: level2DatasetTokenRef.current
    });
    level2InFlightKeysRef.current.add(key);

    const worker = level2WorkerRef.current;
    if (worker) {
      worker.postMessage({ requestId, payload });
      return;
    }

    window.setTimeout(() => {
      try {
        const model = buildLevel2ModelFromPayload(payload);
        applyLevel2ModelResult(requestId, model);
      } catch (error) {
        applyLevel2ModelError(requestId, error instanceof Error ? error.message : String(error));
      }
    }, 0);
  }, [allConditionsByBlockId, applyLevel2ModelError, applyLevel2ModelResult, blocksByChapterId, conceptsById]);

  const activeLevel2ChapterId = currentLevel === 1 ? breadcrumbIds[0] || null : null;
  const activeLevel2Key = useMemo(
    () => makeLevel2LayoutKey(activeLevel2ChapterId, chapterLayoutMode),
    [activeLevel2ChapterId, chapterLayoutMode]
  );

  const level2Model = useMemo(() => {
    if (!activeLevel2Key) {
      return null;
    }
    return level2Models[activeLevel2Key] || level2ModelCacheRef.current.get(activeLevel2Key) || null;
  }, [activeLevel2Key, level2Models]);

  useEffect(() => {
    if (currentLevel !== 1 || !activeLevel2ChapterId) {
      setPendingLevel2Key(null);
      setLevel2ComputeError('');
      return;
    }

    requestLevel2Model(activeLevel2ChapterId, chapterLayoutMode);
  }, [activeLevel2ChapterId, chapterLayoutMode, currentLevel, requestLevel2Model]);

  const layoutMode = currentLevel === 0 ? effectiveAtlasLayoutMode : chapterLayoutMode;
  const layoutModes = currentLevel === 0 ? ATLAS_LAYOUT_MODES : CHAPTER_LAYOUT_MODES;
  const handleLayoutModeChange = currentLevel === 0 ? setAtlasLayoutMode : setChapterLayoutMode;

  const activeContext = dataset.metricAxes.context?.[0] || 'Clinical';
  const activeFilters = useMemo(
    () => ({
      task_mode: loadedUseCase || taskMode,
      context: activeContext,
      age_lens: ageLens,
      sex_lens: sexLens,
      ethnicity_lens: ethnicityLens,
      model_version: loadedModelVersion || modelVersion
    }),
    [loadedUseCase, taskMode, activeContext, ageLens, sexLens, ethnicityLens, loadedModelVersion, modelVersion]
  );

  const viewModel = useMemo(() => {
    if (currentLevel === 0) {
      return level1Model;
    }
    return level2Model || EMPTY_LEVEL2_MODEL;
  }, [currentLevel, level1Model, level2Model]);

  const tilesInView = viewModel.tiles || [];
  const isAwaitingLevel2Model =
    currentLevel === 1 &&
    Boolean(activeLevel2Key) &&
    !level2Model &&
    pendingLevel2Key === activeLevel2Key;
  const showLevel2Loading = isAwaitingLevel2Model && !level2ComputeError;
  const showLevel2Error =
    currentLevel === 1 &&
    Boolean(activeLevel2Key) &&
    !level2Model &&
    Boolean(level2ComputeError) &&
    !isAwaitingLevel2Model;

  const selectedConcept = selectedConceptId ? conceptsById[selectedConceptId] || null : null;
  const selectedConceptPath = selectedConcept ? conceptPathById[selectedConcept.concept_id] || [] : [];
  const selectedMetricRow = selectedConcept ? dataset.getMetricRow?.(selectedConcept.concept_id, activeFilters) || null : null;
  const multimorbiditySelectedConcepts = useMemo(
    () => multimorbidityConditionIds.map((conditionId) => conceptsById[conditionId]).filter(Boolean),
    [conceptsById, multimorbidityConditionIds]
  );
  const multimorbidityCandidateIds = useMemo(
    () => dataset.getMultimorbidityCandidateIds?.(multimorbidityConditionIds) || [],
    [dataset, multimorbidityConditionIds]
  );
  const selectedMultimorbidityMetricRow = useMemo(
    () => dataset.getMultimorbidityRow?.(multimorbidityConditionIds, activeFilters) || null,
    [activeFilters, dataset, multimorbidityConditionIds]
  );
  const activeMetricGetter = useCallback((conceptId, filters) => {
    if (isMultimorbidityMode) {
      return dataset.getMultimorbidityDisplayRow?.(
        conceptId,
        multimorbidityConditionIds,
        filters,
        viewMode
      ) || null;
    }
    return dataset.getMetricRow?.(conceptId, filters) || null;
  }, [dataset, isMultimorbidityMode, multimorbidityConditionIds, viewMode]);
  const selectedTileIds = useMemo(
    () => (
      isMultimorbidityMode
        ? multimorbidityConditionIds.map((conditionId) => `LV1-${conditionId}`)
        : selectedTileId
          ? [selectedTileId]
          : []
    ),
    [isMultimorbidityMode, multimorbidityConditionIds, selectedTileId]
  );

  const breadcrumbItems = useMemo(() => {
    const items = [{ label: 'ICD-11 Atlas', depth: 0 }];

    if (breadcrumbIds[0] && conceptsById[breadcrumbIds[0]]) {
      items.push({ label: conceptsById[breadcrumbIds[0]].pt, depth: 1 });
    }

    return items;
  }, [breadcrumbIds, conceptsById]);

  const nonEmptyTileCount = useMemo(
    () => tilesInView.reduce((count, tile) => (tile.concept_id ? count + 1 : count), 0),
    [tilesInView]
  );

  const searchMatchRows = useMemo(
    () =>
      searchMatches.map((concept) => ({
        concept_id: concept.concept_id,
        pt: concept.pt,
        level: concept.level,
        pathLabel: (conceptPathById[concept.concept_id] || []).join(' > ')
      })),
    [searchMatches, conceptPathById]
  );

  const focusTile = useCallback((tileId) => {
    setFocusState((current) => ({ tileId, token: current.token + 1 }));
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedTileId(null);
    setSelectedConceptId(null);
  }, []);

  const handleUiModeChange = useCallback((nextMode) => {
    setUiMode(nextMode);
    setSearchStatus('');
    setSearchMatches([]);

    if (nextMode === UI_MODE_MULTIMORBIDITY) {
      setCurrentLevel(0);
      setBreadcrumbIds([]);
      setSelectedConceptId(null);
      setSelectedTileId(null);
    }
  }, []);

  const resetMultimorbiditySelection = useCallback(() => {
    setMultimorbidityConditionIds([]);
    setSelectedConceptId(null);
    setSelectedTileId(null);
    setSearchStatus('');
  }, []);

  const handleMultimorbidityBack = useCallback(() => {
    setMultimorbidityConditionIds((current) => current.slice(0, -1));
    setSelectedConceptId(null);
    setSelectedTileId(null);
  }, []);

  const toggleMultimorbidityConcept = useCallback((conceptId, shouldFocus = false) => {
    const canonicalId = dataset.getCanonicalConditionId?.(conceptId);
    if (!canonicalId) {
      return;
    }

    setCurrentLevel(0);
    setBreadcrumbIds([]);
    setSelectedConceptId(canonicalId);
    setSelectedTileId(`LV1-${canonicalId}`);
    setMultimorbidityConditionIds((current) => (
      current.includes(canonicalId)
        ? current.filter((conditionId) => conditionId !== canonicalId)
        : [...current, canonicalId]
    ));
    if (shouldFocus) {
      focusTile(`LV1-${canonicalId}`);
    }
  }, [dataset, focusTile]);

  const navigateToConcept = useCallback((conceptId, shouldFocus) => {
    const concept = conceptsById[conceptId];
    if (!concept) {
      return;
    }

    if (concept.level === 0) {
      const chapterId = concept.concept_id;
      const firstCondition = firstConditionByChapterId[chapterId] || null;
      const focusTileId = firstCondition ? `LV2-${firstCondition.concept_id}` : null;

      requestLevel2Model(chapterId, chapterLayoutMode);
      setCurrentLevel(1);
      setBreadcrumbIds([chapterId]);
      setSelectedConceptId(chapterId);
      setSelectedTileId(null);

      if (shouldFocus && focusTileId) {
        focusTile(focusTileId);
      }
      return;
    }

    if (concept.level === 1) {
      const tileId = `LV1-${concept.concept_id}`;

      setCurrentLevel(0);
      setBreadcrumbIds([]);
      setSelectedConceptId(concept.concept_id);
      setSelectedTileId(tileId);

      if (shouldFocus) {
        focusTile(tileId);
      }
      return;
    }

    const blockId = concept.parent_id;
    const chapterId = blockId ? conceptsById[blockId]?.parent_id : null;
    if (!chapterId) {
      return;
    }

    const tileId = `LV2-${concept.concept_id}`;
    requestLevel2Model(chapterId, chapterLayoutMode);
    setCurrentLevel(1);
    setBreadcrumbIds([chapterId]);
    setSelectedConceptId(concept.concept_id);
    setSelectedTileId(tileId);
    if (shouldFocus) {
      focusTile(tileId);
    }
  }, [chapterLayoutMode, conceptsById, firstConditionByChapterId, focusTile, requestLevel2Model]);

  const handleTileSelect = useCallback((tile) => {
    if (!tile || tile.isEmpty || !tile.concept_id) {
      return;
    }

    setSearchStatus('');

    const concept = conceptsById[tile.concept_id];
    if (!concept) {
      return;
    }

    if (isMultimorbidityMode) {
      if (concept.level === 2) {
        toggleMultimorbidityConcept(concept.concept_id);
      }
      return;
    }

    if (currentLevel === 0) {
      const chapterId = concept.level === 2 ? conceptsById[concept.parent_id]?.parent_id || null : concept.parent_id;
      if (!chapterId) {
        return;
      }

      requestLevel2Model(chapterId, chapterLayoutMode);
      setCurrentLevel(1);
      setBreadcrumbIds([chapterId]);
      setSelectedConceptId(concept.concept_id);
      setSelectedTileId(null);
      return;
    }

    if (currentLevel === 1) {
      const blockId = concept.parent_id;
      const chapterId = breadcrumbIds[0] || (blockId ? conceptsById[blockId]?.parent_id : null);
      if (!chapterId) {
        return;
      }

      if (tile.id === selectedTileId) {
        setSelectedTileId(null);
        setSelectedConceptId(chapterId);
        return;
      }

      setSelectedConceptId(concept.concept_id);
      setSelectedTileId(tile.id);
      return;
    }

    setSelectedConceptId(concept.concept_id);
    setSelectedTileId(tile.id);
  }, [
    breadcrumbIds,
    chapterLayoutMode,
    conceptsById,
    currentLevel,
    isMultimorbidityMode,
    requestLevel2Model,
    selectedTileId,
    toggleMultimorbidityConcept
  ]);

  const handleBack = useCallback(() => {
    if (isMultimorbidityMode) {
      handleMultimorbidityBack();
      return;
    }
    if (currentLevel === 1 && breadcrumbIds[0]) {
      setCurrentLevel(0);
      setBreadcrumbIds([]);
      setSelectedConceptId(null);
      setSelectedTileId(null);
    }
  }, [breadcrumbIds, currentLevel, handleMultimorbidityBack, isMultimorbidityMode]);

  const handleBreadcrumbSelect = useCallback((depth) => {
    if (depth === 0) {
      setCurrentLevel(0);
      setBreadcrumbIds([]);
      setSelectedConceptId(null);
      setSelectedTileId(null);
      return;
    }

    if (depth === 1 && breadcrumbIds[0]) {
      const chapterId = breadcrumbIds[0];
      requestLevel2Model(chapterId, chapterLayoutMode);
      setCurrentLevel(1);
      setBreadcrumbIds([chapterId]);
      setSelectedConceptId(chapterId);
      setSelectedTileId(null);
      return;
    }
  }, [breadcrumbIds, chapterLayoutMode, requestLevel2Model]);

  const handleSearchInputChange = useCallback((value) => {
    setSearchValue(value);
    setSearchStatus('');
    setSearchMatches([]);
  }, []);

  const handleSearchSubmit = useCallback(() => {
    const query = searchValue.trim();
    if (!query) {
      setSearchStatus('Enter an ICD-11 code or partial name.');
      setSearchMatches([]);
      return;
    }

    const normalized = query.toLowerCase();

    const matches = searchableConcepts
      .filter((entry) => {
        return entry.conceptCode.includes(normalized) || entry.haystack.includes(normalized);
      })
      .map((entry) => entry.concept)
      .sort((a, b) => {
        if (a.level !== b.level) {
          return a.level - b.level;
        }
        return a.pt.localeCompare(b.pt);
      });

    if (!matches.length) {
      setSearchStatus(`No matches for "${query}".`);
      setSearchMatches([]);
      return;
    }

    if (matches.length === 1) {
      const single = matches[0];
      if (isMultimorbidityMode && single.level === 2) {
        setSearchStatus(`Updated combination with ${single.pt}.`);
        setSearchMatches([]);
        toggleMultimorbidityConcept(single.concept_id, true);
        return;
      }
      setSearchStatus(`Navigated to ${single.pt}.`);
      setSearchMatches([]);
      navigateToConcept(single.concept_id, true);
      return;
    }

    const trimmedMatches = matches.slice(0, MAX_SEARCH_MATCHES);
    setSearchMatches(trimmedMatches);
    setSearchStatus(
      matches.length > MAX_SEARCH_MATCHES
        ? `${matches.length} matches. Showing first ${MAX_SEARCH_MATCHES} in details panel.`
        : `${matches.length} matches. Choose one from details panel.`
    );
  }, [isMultimorbidityMode, navigateToConcept, searchValue, searchableConcepts, toggleMultimorbidityConcept]);

  const handleSearchResultSelect = useCallback((conceptId) => {
    if (isMultimorbidityMode) {
      const concept = conceptsById[conceptId];
      if (concept?.level === 2) {
        toggleMultimorbidityConcept(conceptId, true);
        setSearchMatches([]);
        setSearchStatus(`Updated combination with ${concept.pt}.`);
      }
      return;
    }
    navigateToConcept(conceptId, true);
    setSearchMatches([]);
    const concept = conceptsById[conceptId];
    setSearchStatus(concept ? `Navigated to ${concept.pt}.` : 'Navigated to selected concept.');
  }, [conceptsById, isMultimorbidityMode, navigateToConcept, toggleMultimorbidityConcept]);

  const handleExport = useCallback(() => {
    downloadTableDatasetJson(dataset, 'atlas-mvp-js-table-export.json');
  }, [dataset]);

  const handleToggleGroupBorders = useCallback(() => {
    setShowGroupBorders((current) => !current);
  }, []);

  return (
    <div className="app-shell">
      <div className="top-stack">
        {datasetError ? (
          <div className="data-banner data-banner-error">
            Failed to load table data: {datasetError.message}
          </div>
        ) : null}
        {isLoadingDataset ? (
          <div className="data-banner">
            {isSwitchingModel ? 'Loading selected model data...' : 'Loading model tables...'}
          </div>
        ) : null}
        <Controls
          projectName="Broad Modelcard"
          uiMode={uiMode}
          onUiModeChange={handleUiModeChange}
          taskMode={taskMode}
          taskModeOptions={availableUseCases}
          onTaskModeChange={setTaskMode}
          ageLens={ageLens}
          ageLensOptions={dataset.metricAxes.age_lens}
          onAgeLensChange={setAgeLens}
          sexLens={sexLens}
          sexLensOptions={dataset.metricAxes.sex_lens}
          onSexLensChange={setSexLens}
          ethnicityLens={ethnicityLens}
          ethnicityLensOptions={dataset.metricAxes.ethnicity_lens}
          onEthnicityLensChange={setEthnicityLens}
          modelVersion={modelVersion}
          modelVersionOptions={availableModels}
          onModelVersionChange={setModelVersion}
          viewMode={viewMode}
          viewModes={VIEW_MODES}
          onViewModeChange={setViewMode}
          layoutMode={layoutMode}
          layoutModes={layoutModes}
          onLayoutModeChange={handleLayoutModeChange}
          showGroupBorders={showGroupBorders}
          onToggleGroupBorders={handleToggleGroupBorders}
          onExport={handleExport}
          breadcrumbItems={breadcrumbItems}
          onBreadcrumbSelect={handleBreadcrumbSelect}
          currentLevel={currentLevel}
          visibleTileCount={nonEmptyTileCount}
          searchValue={searchValue}
          onSearchChange={handleSearchInputChange}
          onSearchSubmit={handleSearchSubmit}
          searchStatus={searchStatus}
          onBack={handleBack}
          canGoBack={isMultimorbidityMode ? multimorbidityConditionIds.length > 0 : currentLevel > 0}
          onResetMultimorbidity={resetMultimorbiditySelection}
          multimorbiditySelectionCount={multimorbidityConditionIds.length}
          multimorbidityCandidateCount={multimorbidityCandidateIds.length}
          hasMultimorbidityData={dataset.hasMultimorbidityData}
        />
      </div>

      <div className="workspace">
        <main className="atlas-area" aria-busy={isSwitchingModel}>
          {isSwitchingModel ? (
            <div className="atlas-switching-overlay" role="status" aria-live="polite">
              <div className="atlas-loading-spinner" aria-hidden="true" />
              <p>Updating model metrics...</p>
            </div>
          ) : null}
          {showLevel2Loading ? (
            <div className="atlas-loading-state" role="status" aria-live="polite">
              <div className="atlas-loading-spinner" aria-hidden="true" />
              <p>Preparing chapter view...</p>
            </div>
          ) : null}
          {showLevel2Error ? (
            <div className="atlas-loading-state atlas-loading-error" role="status" aria-live="polite">
              <p>{level2ComputeError || 'Could not prepare chapter view.'}</p>
              <button
                type="button"
                className="control-btn secondary atlas-loading-action"
                onClick={() => requestLevel2Model(activeLevel2ChapterId, chapterLayoutMode)}
                disabled={!activeLevel2ChapterId}
              >
                Retry
              </button>
            </div>
          ) : null}
          {!showLevel2Loading && !showLevel2Error ? (
            <AtlasRadial
              viewModel={viewModel}
              conceptsById={conceptsById}
              conceptPrevalenceById={conceptPrevalenceById}
              metricGetter={activeMetricGetter}
              metricFilters={activeFilters}
              viewMode={viewMode}
              isExpertMode={isExpertMode || isMultimorbidityMode}
              currentLevel={currentLevel}
              selectedTileId={isMultimorbidityMode ? null : selectedTileId}
              selectedTileIds={selectedTileIds}
              showGroupBorders={showGroupBorders}
              focusTileId={focusState.tileId}
              focusToken={focusState.token}
              onTileSelect={handleTileSelect}
              onBackgroundClick={clearSelection}
            />
          ) : null}
        </main>

        <aside className="details-area">
          <DetailsPanel
            isExpertMode={isExpertMode}
            isMultimorbidityMode={isMultimorbidityMode}
            concept={selectedConcept}
            conceptPath={selectedConceptPath}
            metricRow={selectedMetricRow}
            currentFilters={activeFilters}
            viewMode={viewMode}
            multimorbiditySelection={multimorbiditySelectedConcepts}
            multimorbidityMetricRow={selectedMultimorbidityMetricRow}
            multimorbidityCandidateCount={multimorbidityCandidateIds.length}
            hasMultimorbidityData={dataset.hasMultimorbidityData}
            onMultimorbidityRemove={toggleMultimorbidityConcept}
            searchQuery={searchValue}
            searchMatches={searchMatchRows}
            onSearchSelect={handleSearchResultSelect}
          />
        </aside>
      </div>
    </div>
  );
}

export default App;
