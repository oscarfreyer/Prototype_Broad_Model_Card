import { memo } from 'react';

function OptionList({ options }) {
  return options.map((option) => (
    <option key={option} value={option}>
      {option}
    </option>
  ));
}

function displayUseCase(value) {
  return String(value || '').replace('Clinician Facing', 'Clinician-Facing').trim();
}

function Controls({
  projectName,
  uiMode,
  onUiModeChange,
  taskMode,
  taskModeOptions,
  onTaskModeChange,
  ageLens,
  ageLensOptions,
  onAgeLensChange,
  sexLens,
  sexLensOptions,
  onSexLensChange,
  ethnicityLens,
  ethnicityLensOptions,
  onEthnicityLensChange,
  modelVersion,
  modelVersionOptions,
  onModelVersionChange,
  viewMode,
  viewModes,
  onViewModeChange,
  layoutMode,
  layoutModes,
  onLayoutModeChange,
  showGroupBorders,
  onToggleGroupBorders,
  onExport,
  breadcrumbItems,
  onBreadcrumbSelect,
  currentLevel,
  visibleTileCount,
  searchValue,
  onSearchChange,
  onSearchSubmit,
  searchStatus,
  onBack,
  canGoBack,
  onResetMultimorbidity,
  multimorbiditySelectionCount = 0,
  multimorbidityCandidateCount = 0,
  hasMultimorbidityData = false
}) {
  const isExpertMode = uiMode === 'expert';
  const isMultimorbidityMode = uiMode === 'multimorbidity';
  const isAdvancedMode = isExpertMode || isMultimorbidityMode;
  const levelLabel = isMultimorbidityMode
    ? 'Combination'
    : currentLevel === 0
      ? 'Atlas'
      : 'Chapter';
  const levelDetail = isMultimorbidityMode
    ? `${multimorbiditySelectionCount} selected`
    : `${visibleTileCount} bubbles`;
  const activeCaption = [
    modelVersion,
    displayUseCase(taskMode),
    isMultimorbidityMode ? 'Multimorbidity' : null,
    viewMode
  ].filter(Boolean).join(' · ');
  const showBreadcrumb = isExpertMode;

  return (
    <header className="top-controls" data-ui-mode={uiMode}>
      <div className="controls-primary">
        <div className="title-block">
          <h1>{projectName}</h1>
          <p className="active-filter-caption">{activeCaption}</p>
        </div>

        <div className="core-controls">
          {isAdvancedMode ? (
            <div className="current-level" aria-label={`Current level: ${levelLabel}`}>
              <span>{isMultimorbidityMode ? 'Disease set' : 'Current level'}</span>
              <strong>{levelLabel}</strong>
              <small>{levelDetail}</small>
            </div>
          ) : null}

          {!isAdvancedMode && canGoBack ? (
            <button type="button" className="control-btn tertiary simple-back-btn" onClick={onBack}>
              Back
            </button>
          ) : null}

          <label className="control-field">
            Model
            <select value={modelVersion} onChange={(event) => onModelVersionChange(event.target.value)}>
              <OptionList options={modelVersionOptions} />
            </select>
          </label>

          <label className="control-field control-field-use-case">
            Use case
            <select value={taskMode} onChange={(event) => onTaskModeChange(event.target.value)}>
              <OptionList options={taskModeOptions} />
            </select>
          </label>

          <label className="control-field">
            Metric
            <select value={viewMode} onChange={(event) => onViewModeChange(event.target.value)}>
              <OptionList options={viewModes} />
            </select>
          </label>

          <div className="ui-mode-switch" role="group" aria-label="Interface mode">
            <button
              type="button"
              className={uiMode === 'simple' ? 'active' : ''}
              onClick={() => onUiModeChange('simple')}
              aria-pressed={uiMode === 'simple'}
            >
              Focused
            </button>
            <button
              type="button"
              className={isExpertMode ? 'active' : ''}
              onClick={() => onUiModeChange('expert')}
              aria-pressed={isExpertMode}
            >
              Detailed
            </button>
            <button
              type="button"
              className={isMultimorbidityMode ? 'active' : ''}
              onClick={() => onUiModeChange('multimorbidity')}
              aria-pressed={isMultimorbidityMode}
            >
              Multimorbidity
            </button>
          </div>
        </div>
      </div>

      {isAdvancedMode ? (
        <div className="expert-controls">
          <div className="expert-filter-row">
            <label className="control-field">
              Age
              <select value={ageLens} onChange={(event) => onAgeLensChange(event.target.value)}>
                <OptionList options={ageLensOptions} />
              </select>
            </label>
            <label className="control-field">
              Sex
              <select value={sexLens} onChange={(event) => onSexLensChange(event.target.value)}>
                <OptionList options={sexLensOptions} />
              </select>
            </label>
            <label className="control-field">
              Ethnicity
              <select value={ethnicityLens} onChange={(event) => onEthnicityLensChange(event.target.value)}>
                <OptionList options={ethnicityLensOptions} />
              </select>
            </label>
            {isExpertMode ? (
              <label className="control-field">
                View mode
                <select
                  value={layoutMode}
                  onChange={(event) => onLayoutModeChange(event.target.value)}
                  disabled={layoutModes.length === 1}
                >
                  <OptionList options={layoutModes} />
                </select>
              </label>
            ) : null}
            <button
              type="button"
              className={`toggle-btn compact${showGroupBorders ? ' active' : ''}`}
              onClick={onToggleGroupBorders}
            >
              Labels {showGroupBorders ? 'On' : 'Off'}
            </button>
            {isMultimorbidityMode ? (
              <>
                <button
                  type="button"
                  className="control-btn tertiary"
                  onClick={onBack}
                  disabled={!canGoBack}
                >
                  Back
                </button>
                <button
                  type="button"
                  className="control-btn secondary"
                  onClick={onResetMultimorbidity}
                  disabled={!multimorbiditySelectionCount}
                >
                  Reset
                </button>
              </>
            ) : null}
          </div>

          <form
            className="search-group"
            onSubmit={(event) => {
              event.preventDefault();
              onSearchSubmit();
            }}
          >
            <label className="control-field">
              ICD-11 search
              <input
                type="search"
                value={searchValue}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="Code or condition"
              />
            </label>
            <button type="submit" className="control-btn secondary">Go</button>
          </form>

          {isExpertMode ? (
            <button type="button" className="control-btn secondary" onClick={onExport}>Export JSON</button>
          ) : (
            <div className={`multimorbidity-status-pill${hasMultimorbidityData ? '' : ' muted'}`}>
              {hasMultimorbidityData
                ? `${multimorbidityCandidateCount} candidates`
                : 'No combination data'}
            </div>
          )}
        </div>
      ) : null}

      {isAdvancedMode ? (
        <p className="search-status" aria-hidden={!searchStatus}>
          {searchStatus || '\u00a0'}
        </p>
      ) : null}

      {isExpertMode && (showBreadcrumb || canGoBack) ? (
        <div className="navigation-row">
          {showBreadcrumb ? (
            <nav className="breadcrumb" aria-label="Current zoom path">
              {breadcrumbItems.map((item, index) => (
                <div className="crumb-wrap" key={`${item.label}-${item.depth}`}>
                  <button
                    type="button"
                    className={`crumb-btn${index === breadcrumbItems.length - 1 ? ' active' : ''}`}
                    onClick={() => onBreadcrumbSelect(item.depth)}
                  >
                    {item.label}
                  </button>
                  {index < breadcrumbItems.length - 1 ? <span className="crumb-sep">/</span> : null}
                </div>
              ))}
            </nav>
          ) : <div className="breadcrumb breadcrumb-placeholder" aria-hidden="true" />}
          {canGoBack ? (
            <button type="button" className="control-btn tertiary back-btn" onClick={onBack}>Back</button>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}

const MemoizedControls = memo(Controls);
MemoizedControls.displayName = 'Controls';

export default MemoizedControls;
