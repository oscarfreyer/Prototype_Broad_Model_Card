import { useEffect, useMemo, useState } from 'react';
import {
  buildTableDataset,
  createEmptyDataset,
  loadModelMetricsTable,
  loadTableConfig
} from './tableDataset.js';

const EMPTY_DATASET = createEmptyDataset();

function variantsForModel(rawModel) {
  const explicit = Array.isArray(rawModel?.use_case_variants)
    ? rawModel.use_case_variants
        .map((variant) => ({
          use_case: String(variant?.use_case || '').trim(),
          metrics_file: String(variant?.metrics_file || '').trim()
        }))
        .filter((variant) => variant.use_case.length > 0 && variant.metrics_file.length > 0)
    : [];
  if (explicit.length > 0) {
    return explicit;
  }

  const legacyUseCase = String(rawModel?.use_case || '').trim();
  const legacyMetrics = String(rawModel?.metrics_file || '').trim();
  if (legacyUseCase.length > 0 && legacyMetrics.length > 0) {
    return [{ use_case: legacyUseCase, metrics_file: legacyMetrics }];
  }
  return [];
}

function normalizeRegistry(registry) {
  const grouped = new Map();
  (registry?.models || []).forEach((rawModel) => {
    const modelVersion = String(rawModel?.model_version || '').trim();
    if (!modelVersion) {
      return;
    }

    if (!grouped.has(modelVersion)) {
      grouped.set(modelVersion, {
        model_version: modelVersion,
        model_name: rawModel.model_name || null,
        model_release: rawModel.model_release || null,
        display_name: rawModel.display_name || modelVersion,
        status: rawModel.status || 'ACTIVE',
        effects: rawModel.effects || null,
        capabilities: rawModel.capabilities || null,
        default_use_case: String(rawModel.default_use_case || '').trim() || null,
        use_case_variants: []
      });
    }

    const entry = grouped.get(modelVersion);
    variantsForModel(rawModel).forEach((variant) => {
      const exists = entry.use_case_variants.some(
        (current) => current.use_case === variant.use_case && current.metrics_file === variant.metrics_file
      );
      if (!exists) {
        entry.use_case_variants.push(variant);
      }
    });

    if (!entry.default_use_case && String(rawModel.default_use_case || '').trim()) {
      entry.default_use_case = String(rawModel.default_use_case).trim();
    }
  });

  return Array.from(grouped.values()).map((entry) => {
    const defaultUseCase = entry.default_use_case || entry.use_case_variants[0]?.use_case || null;
    return {
      ...entry,
      default_use_case: defaultUseCase
    };
  });
}

export default function useTableDataset() {
  const [tableConfig, setTableConfig] = useState(null);
  const [modelVersion, setModelVersion] = useState('');
  const [useCase, setUseCase] = useState('');
  const [modelMetrics, setModelMetrics] = useState(null);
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
    () => normalizeRegistry(tableConfig?.modelRegistry || null),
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

    let cancelled = false;
    setIsLoadingModel(true);
    setError(null);
    setModelMetrics(null);

    loadModelMetricsTable(selectedVariant.metrics_file)
      .then((payload) => {
        if (cancelled) {
          return;
        }
        setModelMetrics(payload);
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
        setIsLoadingModel(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tableConfig, modelVersion, useCase, selectedModel, selectedVariant]);

  const dataset = useMemo(() => {
    if (!tableConfig || !modelMetrics || !modelVersion) {
      return EMPTY_DATASET;
    }

    return buildTableDataset({
      baseData: tableConfig.baseData,
      prevalenceData: tableConfig.prevalenceData,
      modelRegistry: {
        ...(tableConfig.modelRegistry || {}),
        models: normalizedModels
      },
      modelMetricsData: modelMetrics,
      activeModelVersion: modelVersion,
      activeUseCase: useCase,
      activeModelEntry: selectedModel
    });
  }, [tableConfig, modelMetrics, modelVersion, useCase, normalizedModels, selectedModel]);

  return {
    dataset,
    modelVersion,
    setModelVersion,
    useCase,
    setUseCase,
    availableModels,
    availableUseCases,
    selectedModel,
    isLoading: isLoadingConfig || isLoadingModel,
    isSwitchingModel: isLoadingModel,
    error
  };
}
