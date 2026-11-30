import React, { useMemo } from 'react';
import {
  STANDARD_BINGO_POSITIONS,
  formatLinePatternProgress,
  getPatternHintLabel,
  patternHintCellPositions,
  type PatternCompositeSpec,
} from '../patternDefinitions';

export type PlayerPatternHintProps = {
  pattern: string;
  linesRequired?: number;
  customPattern?: string[];
  customMatchReverse?: boolean;
  customMatchAllowRotation?: boolean;
  customMatchAllowMirror?: boolean;
  customMatchAnywhere?: boolean;
  customPatternName?: string;
  patternComposite?: PatternCompositeSpec | null;
  /** Override label (e.g. open prize-ladder stages). */
  labelOverride?: string;
  /** Active card — used for line-mode spaces/lines progress. */
  card?: { squares: Array<{ position: string; marked?: boolean; isFreeSpace?: boolean; songId?: string }> } | null;
};

/** Tiny always-on pattern reminder: label + 5×5 dots (does not replace the live card). */
const PlayerPatternHint: React.FC<PlayerPatternHintProps> = ({
  pattern,
  linesRequired,
  customPattern,
  customMatchReverse,
  customMatchAllowRotation,
  customMatchAllowMirror,
  customMatchAnywhere,
  customPatternName,
  patternComposite,
  labelOverride,
  card,
}) => {
  const label = useMemo(() => {
    if (labelOverride && labelOverride.trim()) return labelOverride.trim();
    return getPatternHintLabel(pattern, {
      linesRequired,
      patternComposite,
      customPatternName,
      customMatchAnywhere,
    });
  }, [
    labelOverride,
    pattern,
    linesRequired,
    patternComposite,
    customPatternName,
    customMatchAnywhere,
  ]);

  const lineProgress = useMemo(() => {
    if (pattern !== 'line' || !card) return null;
    return formatLinePatternProgress(card, linesRequired);
  }, [pattern, card, linesRequired]);

  const lit = useMemo(() => {
    const positions = patternHintCellPositions({
      pattern,
      linesRequired,
      customPattern,
      customMatchReverse,
      customMatchAllowRotation,
      customMatchAllowMirror,
      customMatchAnywhere,
      patternComposite,
    });
    return new Set(positions);
  }, [
    pattern,
    linesRequired,
    customPattern,
    customMatchReverse,
    customMatchAllowRotation,
    customMatchAllowMirror,
    customMatchAnywhere,
    patternComposite,
  ]);

  if (!pattern) return null;

  return (
    <div className="player-pattern-hint" role="status" aria-label={`Win pattern: ${label}`}>
      <div className="player-pattern-hint__grid" aria-hidden>
        {STANDARD_BINGO_POSITIONS.map((pos) => (
          <span
            key={pos}
            className={`player-pattern-hint__cell${lit.has(pos) ? ' is-lit' : ''}`}
          />
        ))}
      </div>
      <div className="player-pattern-hint__copy">
        <span className="player-pattern-hint__eyebrow">Win with</span>
        <span className="player-pattern-hint__label">{label}</span>
        {lineProgress ? (
          <span className="player-pattern-hint__progress">{lineProgress}</span>
        ) : null}
      </div>
    </div>
  );
};

export default PlayerPatternHint;
