import React from 'react';
import type { SavedCustomPattern } from '../../patternDefinitions';
import {
  canonicalStagePattern,
  defaultStageLabel,
  makeDefaultPrizeStage,
  normalizeLinesRequiredClient,
  type PatternPrizeStage,
} from '../../utils/patternPrizeLadder';
import './HostPatternPrizeLadderEditor.css';

const PRIZE_IDEAS = ['Extra request next week', 'Name a category next week'];

const STAGE_PATTERN_OPTIONS: { value: string; label: string }[] = [
  { value: 'line', label: 'Any N lines' },
  { value: 'four_corners', label: 'Four corners' },
  { value: 'x', label: 'X' },
  { value: 't', label: 'T' },
  { value: 'l', label: 'L' },
  { value: 'u', label: 'U' },
  { value: 'plus', label: 'Plus' },
  { value: 'full_card', label: 'Full card / blackout' },
];

type Props = {
  stages: PatternPrizeStage[];
  savedCustomPatterns?: SavedCustomPattern[];
  onChange: (next: PatternPrizeStage[]) => void;
  disabled?: boolean;
  className?: string;
};

function stagePatternSelectValue(stage: PatternPrizeStage, customs: SavedCustomPattern[]): string {
  if (stage.pattern === 'blackout') return 'full_card';
  if (stage.pattern !== 'custom') return stage.pattern;
  const name = String(stage.customPatternName || '').trim();
  const match = customs.find((row) => row.name === name);
  return match ? `custom:${match.id}` : 'custom';
}

const HostPatternPrizeLadderEditor: React.FC<Props> = ({
  stages,
  savedCustomPatterns = [],
  onChange,
  disabled = false,
  className,
}) => {
  const useSeveralPatterns = () => {
    const prizeFor = (pattern: string, lines?: number) => {
      const found = stages.find((stage) => {
        if (pattern === 'line') {
          return (
            stage.pattern === 'line' &&
            normalizeLinesRequiredClient(stage.linesRequired) === (lines || 1)
          );
        }
        return stage.pattern === pattern || (pattern === 'full_card' && stage.pattern === 'blackout');
      });
      return (found?.prize || '').trim();
    };
    onChange([
      makeDefaultPrizeStage('line', prizeFor('line', 1), 1),
      makeDefaultPrizeStage('four_corners', prizeFor('four_corners')),
      makeDefaultPrizeStage('x', prizeFor('x')),
      makeDefaultPrizeStage('full_card', prizeFor('full_card')),
    ]);
  };

  const updateAt = (index: number, patch: Partial<PatternPrizeStage>) => {
    const next = stages.map((s, i) => {
      if (i !== index) return s;
      const merged = { ...s, ...patch };
      const patternChanged =
        patch.pattern != null &&
        canonicalStagePattern(patch.pattern) !== canonicalStagePattern(s.pattern);
      const linesChanged =
        patch.linesRequired != null &&
        normalizeLinesRequiredClient(patch.linesRequired) !==
          normalizeLinesRequiredClient(s.linesRequired);
      const customNameChanged =
        patch.customPatternName != null && patch.customPatternName !== s.customPatternName;
      if (patternChanged || linesChanged || customNameChanged) delete merged.label;
      if (merged.pattern === 'line') {
        merged.linesRequired = normalizeLinesRequiredClient(
          patch.linesRequired != null ? patch.linesRequired : merged.linesRequired,
        );
      } else {
        delete merged.linesRequired;
      }
      if (merged.pattern !== 'custom') {
        delete merged.customMask;
        delete merged.customPatternName;
        delete merged.customMatchReverse;
        delete merged.customMatchAllowRotation;
        delete merged.customMatchAllowMirror;
        delete merged.customMatchAnywhere;
      }
      merged.label = defaultStageLabel(merged);
      return merged;
    });
    onChange(next);
  };

  const applyPrizeIdea = (idea: string) => {
    const emptyIndex = stages.findIndex((stage) => !(stage.prize || '').trim());
    updateAt(emptyIndex >= 0 ? emptyIndex : 0, { prize: idea });
  };

  return (
    <div className={['host-prize-ladder', className].filter(Boolean).join(' ')}>
      <div className="host-prize-ladder__intro">
        <strong>Prize ladder</strong>
        <p>
          Stages are all open at once — whoever completes an unclaimed stage first wins that prize.
          Approving a card awards every open stage it completes (e.g. 2 lines also takes 1 line).
        </p>
      </div>
      <ul className="host-prize-ladder__list">
        {stages.map((stage, index) => (
          <li key={stage.id} className="host-prize-ladder__row">
            <label className="host-prize-ladder__field">
              <span>Pattern</span>
              <select
                disabled={disabled}
                value={stagePatternSelectValue(stage, savedCustomPatterns)}
                onChange={(e) => {
                  const value = e.target.value;
                  if (value.startsWith('custom:')) {
                    const saved = savedCustomPatterns.find((row) => row.id === value.slice(7));
                    if (!saved) return;
                    updateAt(index, {
                      pattern: 'custom',
                      customMask: saved.positions,
                      customPatternName: saved.name,
                      customMatchReverse: !!saved.matchReverse,
                      customMatchAllowRotation: !!saved.matchAllowRotation,
                      customMatchAllowMirror: !!saved.matchAllowMirror,
                      customMatchAnywhere: !!saved.matchAnywhere,
                    });
                    return;
                  }
                  updateAt(index, { pattern: value });
                }}
              >
                {STAGE_PATTERN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                {savedCustomPatterns.map((row) => (
                  <option key={row.id} value={`custom:${row.id}`}>
                    {row.name}
                  </option>
                ))}
                {stage.pattern === 'custom' &&
                !savedCustomPatterns.some(
                  (row) => row.name === String(stage.customPatternName || '').trim(),
                ) ? (
                  <option value="custom">{stage.customPatternName || 'Custom pattern'}</option>
                ) : null}
              </select>
            </label>
            {stage.pattern === 'line' ? (
              <label className="host-prize-ladder__field host-prize-ladder__field--narrow">
                <span>Lines</span>
                <input
                  type="number"
                  min={1}
                  max={6}
                  disabled={disabled}
                  value={normalizeLinesRequiredClient(stage.linesRequired)}
                  onChange={(e) =>
                    updateAt(index, {
                      linesRequired: normalizeLinesRequiredClient(e.target.value),
                    })
                  }
                />
              </label>
            ) : null}
            <label className="host-prize-ladder__field host-prize-ladder__field--grow">
              <span>Prize</span>
              <input
                type="text"
                disabled={disabled}
                placeholder="e.g. Free pitcher"
                value={stage.prize || ''}
                maxLength={120}
                onChange={(e) => updateAt(index, { prize: e.target.value })}
              />
            </label>
            <button
              type="button"
              className="btn-secondary host-prize-ladder__remove"
              disabled={disabled || stages.length <= 1}
              title="Remove stage"
              onClick={() => onChange(stages.filter((_, i) => i !== index))}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <div className="host-prize-ladder__actions">
        <button
          type="button"
          className="btn-secondary"
          disabled={disabled || stages.length >= 12}
          onClick={() =>
            onChange([
              ...stages,
              makeDefaultPrizeStage(
                'line',
                '',
                Math.min(6, (stages.filter((s) => s.pattern === 'line').length || 0) + 1),
              ),
            ])
          }
        >
          Add stage
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={disabled}
          title="One line, four corners, an X, and a full card, all open in the same round"
          onClick={useSeveralPatterns}
        >
          Several patterns
        </button>
        {PRIZE_IDEAS.map((idea) => (
          <button
            key={idea}
            type="button"
            className="btn-secondary"
            disabled={disabled || stages.length === 0}
            title="Fills the next empty prize"
            onClick={() => applyPrizeIdea(idea)}
          >
            {idea}
          </button>
        ))}
        {stages.length >= 2 ? (
          <span className="host-prize-ladder__hint">
            {stages.length} stages open in parallel until claimed
          </span>
        ) : (
          <span className="host-prize-ladder__hint">
            Add a second stage to enable multi-prize rounds
          </span>
        )}
      </div>
    </div>
  );
};

export default HostPatternPrizeLadderEditor;
