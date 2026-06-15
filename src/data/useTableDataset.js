import { useEffect, useMemo, useState } from 'react';
import {
  buildTableDataset,
  createEmptyDataset,
  loadModelMetricsTable,
  loadMultimorbidityMetricsTable,
  loadTableConfig
} from './tableDataset.js';
import { normalizeModelRegistry } from './modelRegistry.js';

const EMPTY_DATASET = createEmptyDataset();

export default function useTableDataset() {
  const [tableConfig, setTableConfig] = useState(null);
  const [modelVersion, setModelVersion] = useState('');
  const [useCase, setUseCase] = useState('');
  const [loadedModel, setLoadedModel] = useState(null);
  const [isLoadingConfig, setIsLoadingConfig] = useState(true);
  const [isLoadingModel, setIsLoadingModel] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingConfig(true);
    setError(null);

    loadTableConfig()
      .then((config) => {
        if (cancelled) {
          return;
        }
        setTableConfig(config);
      })
      .catch((loadError) => {
        if (cancelled) {
          return;
        }
        setError(loadError);
      })
      .finally(() => {
        if (cancelled) {
          return;
        }
        setIsLoadingConfig(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const normalizedModels = useMemo(
    () => normalizeModelRegistry(tableConfig?.modelRegistry || null),
    [tableConfig]
  );

  const availableModels = useMemo(
    () => normalizedModels.map((model) => model.model_version),
    [normalizedModels]
  );

  const selectedModel = useMemo(
    () => normalizedModels.find((model) => model.model_version === modelVersion) || null,
    [normalizedModels, modelVersion]
  );

  const availableUseCases = useMemo(
    () => (selectedModel?.use_case_variants || []).map((variant) => variant.use_case),
    [selectedModel]
  );

  useEffect(() => {
    if (!tableConfig || availableModels.length === 0) {
      return;
    }
    const fallbackVersion =
      tableConfig.modelRegistry?.default_model_version || availableModels[0] || '';
    if (!modelVersion || !availableModels.includes(modelVersion)) {
      setModelVersion(fallbackVersion);
    }
  }, [tableConfig, availableModels, modelVersion]);

  useEffect(() => {
    if (!selectedModel) {
      return;
    }

    const preferred = selectedModel.default_use_case;
    const fallbackUseCase =
      (preferred && availableUseCases.includes(preferred) ? preferred : null) ||
      availableUseCases[0] ||
      '';

    if (!useCase || !availableUseCases.includes(useCase)) {
      setUseCase(fallbackUseCase);
    }
  }, [selectedModel, availableUseCases, useCase]);

  const selectedVariant = useMemo(
    () => selectedModel?.use_case_variants.find((variant) => variant.use_case === useCase) || null,
    [selectedModel, useCase]
  );

  useEffect(() => {
    if (!tableConfig || !modelVersion) {
      return;
    }
    if (!selectedModel) {
      return;
    }
    if (!useCase || !selectedVariant) {
      return;
    }

    const controller = new AbortController();
    setIsLoadingModel(true);
    setError(null);

    Promise.all([
      loadModelMetricsTable(selectedVariant.metrics_file, { signal: controller.signal }),
      loadMultimorbidityMetricsTable(selectedVariant.multimorbidity_metrics_file, { signal: controller.signal })
    ])
      .then(([payload, multimorbidityPayload]) => {
        if (controller.signal.aborted) {
          return;
        }
        setLoadedModel({
          payload,
          multimorbidityPayload,
          modelVersion,
          useCase,
          modelEntry: selectedModel
        });
      })
      .catch((loadError) => {
        if (controller.signal.aborted || loadError?.name === 'AbortError') {
          return;
        }
        setError(loadError);
      })
      .finally(() => {
        if (controller.signal.aborted) {
          return;
        }
        setIsLoadingModel(false);
      });

    return () => {
      controller.abort();
    };
  }, [tableConfig, modelVersion, useCase, selectedModel, selectedVariant]);

  const dataset = useMemo(() => {
    if (!tableConfig || !loadedModel) {
      return EMPTY_DATASET;
    }

    return buildTableDataset({
      baseData: tableConfig.baseData,
      prevalenceData: tableConfig.prevalenceData,
      modelRegistry: {
        ...(tableConfig.modelRegistry || {}),
        models: normalizedModels
      },
      modelMetricsData: loadedModel.payload,
      multimorbidityMetricsData: loadedModel.multimorbidityPayload,
      activeModelVersion: loadedModel.modelVersion,
      activeUseCase: loadedModel.useCase,
      activeModelEntry: loadedModel.modelEntry
    });
  }, [tableConfig, loadedModel, normalizedModels]);

  const isSwitchingModel = Boolean(
    isLoadingModel &&
    loadedModel &&
    (loadedModel.modelVersion !== modelVersion || loadedModel.useCase !== useCase)
  );

  return {
    dataset,
    modelVersion,
    setModelVersion,
    useCase,
    setUseCase,
    availableModels,
    availableUseCases,
    selectedModel,
    loadedModelVersion: loadedModel?.modelVersion || '',
    loadedUseCase: loadedModel?.useCase || '',
    isLoading: isLoadingConfig || isLoadingModel,
    isSwitchingModel,
    error
  };
}
