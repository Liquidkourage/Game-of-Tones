import React from 'react';
import {
  defaultStageLabel,
  makeDefaultPrizeStage,
  normalizeLinesRequiredClient,
  type PatternPrizeStage,
} from '../../utils/patternPrizeLadder';
import './HostPatternPrizeLadderEditor.css';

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
  onChange: (next: PatternPrizeStage[]) => void;
  disabled?: boolean;
  className?: string;
};

const HostPatternPrizeLadderEditor: React.FC<Props> = ({
  stages,
  onChange,
  disabled = false,
  className,
}) => {
  const updateAt = (index: number, patch: Partial<PatternPrizeStage>) => {
    const next = stages.map((s, i) => {
      if (i !== index) return s;
      const merged = { ...s, ...patch };
      if (merged.pattern === 'line') {
        merged.linesRequired = normalizeLinesRequiredClient(
          patch.linesRequired != null ? patch.linesRequired : merged.linesRequired,
        );
      } else {
        delete merged.linesRequired;
      }
      merged.label = defaultStageLabel(merged);
      return merged;
    });
    onChange(next);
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
                value={stage.pattern === 'blackout' ? 'full_card' : stage.pattern}
                onChange={(e) => updateAt(index, { pattern: e.target.value })}
              >
                {STAGE_PATTERN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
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
