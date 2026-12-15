/** Parallel pattern-prize ladder (client). Keep in sync with server/game/patternPrizeLadder.js */

export type PatternPrizeStageClaim = {
  playerName: string;
  playerId?: string;
  avatar?: string;
  cardId?: string;
  atMs?: number;
};

export type PatternPrizeStage = {
  id: string;
  pattern: string;
  linesRequired?: number;
  label?: string;
  prize: string;
  customMask?: boolean[][] | string[];
  customPatternName?: string;
  customMatchReverse?: boolean;
  customMatchAllowRotation?: boolean;
  customMatchAllowMirror?: boolean;
  customMatchAnywhere?: boolean;
  claimedBy?: PatternPrizeStageClaim;
};

const STAGE_PATTERNS = new Set([
  'line',
  'four_corners',
  'x',
  'full_card',
  'blackout',
  't',
  'l',
  'u',
  'plus',
  'custom',
]);

export function newPrizeStageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `stage_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function canonicalStagePattern(pattern: string | undefined): string {
  const p = String(pattern || 'line').trim();
  if (p === 'blackout') return 'full_card';
  return STAGE_PATTERNS.has(p) ? p : 'line';
}

export function normalizeLinesRequiredClient(raw: unknown): number {
  const x = parseInt(String(raw), 10);
  if (!Number.isFinite(x)) return 1;
  return Math.min(6, Math.max(1, Math.round(x)));
}

function isAutoLineStageLabel(label: string): boolean {
  return /^any\s+\d+\s+lines?$/i.test(label.trim());
}

export function defaultStageLabel(stage: Partial<PatternPrizeStage> | null | undefined): string {
  const pat = canonicalStagePattern(stage?.pattern);
  const custom = String(stage?.label || '').trim();
  // "Any 4 lines" left over from adding a stage must not stick when the pattern is Full card.
  if (custom && !(pat !== 'line' && isAutoLineStageLabel(custom))) return custom;
  if (pat === 'line') {
    const n = normalizeLinesRequiredClient(stage?.linesRequired);
    return n === 1 ? 'Any 1 line' : `Any ${n} lines`;
  }
  if (pat === 'full_card') return 'Full card';
  if (pat === 'four_corners') return 'Four corners';
  if (pat === 'x') return 'X';
  if (pat === 't') return 'T';
  if (pat === 'l') return 'L';
  if (pat === 'u') return 'U';
  if (pat === 'plus') return 'Plus';
  if (pat === 'custom') return String(stage?.customPatternName || '').trim() || 'Custom pattern';
  return pat;
}

export function normalizePatternPrizeStage(
  raw: unknown,
): PatternPrizeStage | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const pattern = canonicalStagePattern(typeof o.pattern === 'string' ? o.pattern : 'line');
  if (pattern === 'composite') return null;
  const id =
    typeof o.id === 'string' && o.id.trim()
      ? o.id.trim().slice(0, 64)
      : newPrizeStageId();
  const stage: PatternPrizeStage = {
    id,
    pattern,
    prize: typeof o.prize === 'string' ? o.prize.trim().slice(0, 120) : '',
  };
  const label = typeof o.label === 'string' ? o.label.trim().slice(0, 80) : '';
  if (label) stage.label = label;
  if (pattern === 'line') {
    stage.linesRequired = normalizeLinesRequiredClient(o.linesRequired);
  }
  if (pattern === 'custom') {
    if (Array.isArray(o.customMask)) stage.customMask = o.customMask as boolean[][] | string[];
    const cpn = typeof o.customPatternName === 'string' ? o.customPatternName.trim() : '';
    if (cpn) stage.customPatternName = cpn;
    if (o.customMatchReverse != null) stage.customMatchReverse = !!o.customMatchReverse;
    if (o.customMatchAllowRotation != null) {
      stage.customMatchAllowRotation = !!o.customMatchAllowRotation;
    }
    if (o.customMatchAllowMirror != null) stage.customMatchAllowMirror = !!o.customMatchAllowMirror;
    if (o.customMatchAnywhere != null) stage.customMatchAnywhere = !!o.customMatchAnywhere;
  }
  if (o.claimedBy && typeof o.claimedBy === 'object') {
    const cb = o.claimedBy as Record<string, unknown>;
    const playerName = typeof cb.playerName === 'string' ? cb.playerName.trim() : '';
    if (playerName) {
      stage.claimedBy = {
        playerName,
        ...(typeof cb.playerId === 'string' ? { playerId: cb.playerId } : {}),
        ...(typeof cb.avatar === 'string' ? { avatar: cb.avatar } : {}),
        ...(typeof cb.cardId === 'string' ? { cardId: cb.cardId } : {}),
        atMs: Number.isFinite(Number(cb.atMs)) ? Number(cb.atMs) : undefined,
      };
    }
  }
  if (stage.label && stage.pattern !== 'line' && isAutoLineStageLabel(stage.label)) {
    delete stage.label;
  }
  if (!stage.label) stage.label = defaultStageLabel(stage);
  return stage;
}

export function normalizePatternPrizeLadder(raw: unknown): PatternPrizeStage[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: PatternPrizeStage[] = [];
  const seen = new Set<string>();
  for (const row of raw) {
    const stage = normalizePatternPrizeStage(row);
    if (!stage) continue;
    if (seen.has(stage.id)) stage.id = newPrizeStageId();
    seen.add(stage.id);
    out.push(stage);
    if (out.length >= 12) break;
  }
  return out.length > 0 ? out : null;
}

export function ladderIsActiveClient(ladder: unknown): boolean {
  return Array.isArray(ladder) && ladder.length >= 2;
}

/** Still-open prize stages. A one-stage round is not a ladder. */
export function openPrizeStages(ladder: unknown): PatternPrizeStage[] {
  if (!ladderIsActiveClient(ladder)) return [];
  return (ladder as PatternPrizeStage[]).filter(
    (stage) => stage && !String(stage.claimedBy?.playerName || '').trim(),
  );
}

export function makeDefaultPrizeStage(
  pattern = 'line',
  prize = '',
  linesRequired = 1,
): PatternPrizeStage {
  return (
    normalizePatternPrizeStage({
      id: newPrizeStageId(),
      pattern,
      prize,
      linesRequired,
    }) || {
      id: newPrizeStageId(),
      pattern: 'line',
      prize: '',
      linesRequired: 1,
      label: 'Any 1 line',
    }
  );
}

/** Migrate legacy single pattern + prize into a one-stage list (editor seed). */
export function ladderFromLegacyPattern(opts: {
  pattern?: string;
  linesRequired?: number;
  prize?: string;
  customPatternName?: string;
}): PatternPrizeStage[] {
  const stage = makeDefaultPrizeStage(
    opts.pattern || 'line',
    opts.prize || '',
    opts.linesRequired || 1,
  );
  if (opts.customPatternName) stage.customPatternName = opts.customPatternName;
  return [stage];
}

export function openStagesSummary(ladder: PatternPrizeStage[] | null | undefined): string {
  if (!ladderIsActiveClient(ladder)) return '';
  return (ladder || [])
    .filter((s) => !s.claimedBy)
    .map((s) => {
      const prize = (s.prize || '').trim();
      return prize ? `${defaultStageLabel(s)} (${prize})` : defaultStageLabel(s);
    })
    .join(' · ');
}

/** Player / public scoreboard copy — parallel stages, not sequential unlock. */
export const PRIZE_LADDER_RULES_LINE =
  'All stages open — first to complete each wins that prize.';

export type PrizeLadderStageRow = {
  id: string;
  label: string;
  prize: string;
  claimedByName: string;
  open: boolean;
};

/** Full ladder rows including claimed (Taken) — for mid-round scoreboards. */
export function prizeLadderStageRows(
  ladder: PatternPrizeStage[] | null | undefined,
): PrizeLadderStageRow[] {
  if (!ladderIsActiveClient(ladder)) return [];
  return (ladder || []).map((stage) => {
    const claimedByName = String(stage.claimedBy?.playerName || '').trim();
    return {
      id: stage.id,
      label: defaultStageLabel(stage),
      prize: String(stage.prize || '').trim(),
      claimedByName,
      open: !claimedByName,
    };
  });
}

type VerificationAwardSource = {
  matchedStages?: Array<{ label?: string; pattern?: string; winningPositions?: string[] }> | null;
  winningPatternPositions?: string[] | null;
  winningPatternType?: string;
  requiredPattern?: string;
} | null;

/** Squares that belong to the prize stages this claim actually matched. */
export function verificationAwardPositions(pending: VerificationAwardSource): string[] {
  const source = pending || {};
  const stages = Array.isArray(source.matchedStages) ? source.matchedStages : [];
  const fromStages: string[] = [];
  for (const stage of stages) {
    if (!Array.isArray(stage?.winningPositions)) continue;
    for (const pos of stage.winningPositions) {
      const cell = String(pos || '').trim();
      if (cell && !fromStages.includes(cell)) fromStages.push(cell);
    }
  }
  if (fromStages.length) return fromStages;
  return Array.isArray(source.winningPatternPositions)
    ? source.winningPatternPositions.map((pos) => String(pos))
    : [];
}

/** Pattern name for the host check. Prefer the awarded stage over the round's first shape. */
export function verificationAwardLabel(pending: VerificationAwardSource): string {
  const source = pending || {};
  const stages = Array.isArray(source.matchedStages) ? source.matchedStages : [];
  const labels = stages
    .map((stage) => String(stage?.label || stage?.pattern || '').trim())
    .filter(Boolean);
  if (labels.length) return labels.join(' + ');
  return String(source.winningPatternType || source.requiredPattern || '').trim();
}
