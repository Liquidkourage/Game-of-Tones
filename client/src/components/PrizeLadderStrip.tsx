import React from 'react';
import {
  PRIZE_LADDER_RULES_LINE,
  ladderIsActiveClient,
  normalizePatternPrizeLadder,
  prizeLadderStageRows,
} from '../utils/patternPrizeLadder';

export type PrizeLadderStripProps = {
  /** Raw or normalized ladder (≥2 stages when active). */
  stages: unknown;
  variant: 'player' | 'public';
  className?: string;
};

/**
 * Mid-round prize ladder scoreboard (player phone + public display).
 * Shows every stage with Open / Taken — Name; does not replace winner modal theater.
 */
const PrizeLadderStrip: React.FC<PrizeLadderStripProps> = ({ stages, variant, className }) => {
  const ladder = normalizePatternPrizeLadder(stages);
  if (!ladderIsActiveClient(ladder)) return null;
  const rows = prizeLadderStageRows(ladder);

  return (
    <div
      className={['prize-ladder-strip', `prize-ladder-strip--${variant}`, className]
        .filter(Boolean)
        .join(' ')}
      role="status"
      aria-label="Prize ladder"
    >
      <div className="prize-ladder-strip__rules">
        {variant === 'public' ? 'Prizes this round' : PRIZE_LADDER_RULES_LINE}
      </div>
      <ul className="prize-ladder-strip__list">
        {rows.map((row) => (
          <li
            key={row.id}
            className={`prize-ladder-strip__row${row.open ? ' is-open' : ' is-taken'}`}
          >
            <span className="prize-ladder-strip__stage">{row.label}</span>
            {row.prize ? <span className="prize-ladder-strip__prize">{row.prize}</span> : null}
            <span className="prize-ladder-strip__status">
              {row.open ? 'Open' : `Taken — ${row.claimedByName}`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default PrizeLadderStrip;
