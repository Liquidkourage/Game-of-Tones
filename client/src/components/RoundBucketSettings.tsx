import React from 'react';
import { ListMusic, ListPlus, Pencil, Printer, Save, Trash2 } from 'lucide-react';
import {
  BINGO_PATTERNS,
  DEFAULT_SHAPE_PATTERN,
  HOST_PATTERN_CATEGORY_OPTIONS,
  SHAPE_PATTERNS,
  LINE_PATTERN_MAX_LINES,
  hostPatternCategory,
  isShapePattern,
  normalizeLinesRequired,
  deleteCustomPattern,
  getSavedCustomPatterns,
  renameCustomPattern,
  type BingoPattern,
  type HostPatternCategory,
  type PatternCompositeSpec,
  type SavedCustomPattern,
} from '../patternDefinitions';
import { roundPoolLayout } from '../utils/poolSizeSettings';
import HostPatternMiniPreview from './HostPatternMiniPreview';
import HostPatternPrizeLadderEditor from './host/HostPatternPrizeLadderEditor';
import {
  ladderFromLegacyPattern,
  ladderIsActiveClient,
  type PatternPrizeStage,
} from '../utils/patternPrizeLadder';

export interface RoundBucketSettingsRound {
  id: string;
  name: string;
  playlistIds: string[];
  bingoPattern?: BingoPattern;
  customPatternMask?: string[];
  patternComposite?: PatternCompositeSpec;
  linesRequired?: number;
  freeSpaceEnabled?: boolean;
  customMatchReverse?: boolean;
  customMatchAllowRotation?: boolean;
  customMatchAllowMirror?: boolean;
  customMatchAnywhere?: boolean;
  savedMixSnapshot?: { songs: { length: number }; mixGeometry: string; savedAt: number };
  /** Optional prize shown on projector + night winners board. */
  prize?: string;
  /** Parallel prize stages (≥2 enables multi-winner ladder). null clears ladder mode. */
  patternPrizeLadder?: PatternPrizeStage[] | null;
  /** columns = five playlists. one_list = blend into one carousel. */
  poolLayout?: 'columns' | 'one_list';
}

export interface RoundBucketBingoPatch {
  bingoPattern?: BingoPattern;
  customPatternMask?: string[];
  patternComposite?: import('../patternDefinitions').PatternCompositeSpec;
  freeSpaceEnabled?: boolean;
  linesRequired?: number;
  customMatchReverse?: boolean;
  customMatchAllowRotation?: boolean;
  customMatchAllowMirror?: boolean;
  customMatchAnywhere?: boolean;
  prize?: string;
  patternPrizeLadder?: PatternPrizeStage[] | null;
  poolLayout?: 'columns' | 'one_list';
}

interface RoundBucketSettingsProps {
  round: RoundBucketSettingsRound;
  roundIndex: number;
  hostDefaultFreeSpace: boolean;
  savedCustomPatterns: SavedCustomPattern[];
  onUpdateBingo: (roundIndex: number, patch: RoundBucketBingoPatch) => void;
  /** Refresh React state after localStorage rename/delete (also triggers org shelf replace). */
  onSavedCustomPatternsChange?: (next: SavedCustomPattern[]) => void;
  onSaveRound?: () => void;
  saveRoundBusy?: boolean;
  snapshotReady: boolean;
  printablePdfLoading?: boolean;
  callSheetReady?: boolean;
  onPrintPdf?: () => void;
  onCallSheet?: () => void;
  /** Full locked play order → Spotify playlist (includes unplayed). */
  onExportCallOrderSpotify?: () => void;
  exportCallOrderSpotifyBusy?: boolean;
  onOpenComposite?: () => void;
  /** Open draw-custom modal (create). Wired from top-level New only. */
  onNewCustomPattern?: (roundIndex: number) => void;
  /** Open draw modal preloaded to overwrite this saved library shape. */
  onEditCustomPattern?: (roundIndex: number, pattern: SavedCustomPattern) => void;
  /** Live deduped card-ready pool size for this round (0 = tracks not hydrated yet). */
  poolCount?: number;
  /** Required card-ready tracks (24/25 for MIX by Free Center; 75 for 5×15 / 1×75). */
  minRequired?: number;
  /** Sum of Spotify-listed track counts across assigned playlists (metadata, not loaded tracks). */
  listedTotal?: number;
  /** Tracks for this round are expected to be hydrating right now (round is the active mix). */
  tracksLikelyLoading?: boolean;
  playlistCount?: number;
}

function matchSavedCustomByMask(
  mask: string[] | undefined,
  saved: SavedCustomPattern[],
): SavedCustomPattern | null {
  if (!mask?.length) return null;
  const norm = (arr: string[]) => [...arr].sort().join(',');
  const key = norm(mask);
  return saved.find((p) => norm(p.positions) === key) ?? null;
}

const RoundBucketSettings: React.FC<RoundBucketSettingsProps> = ({
  round,
  roundIndex,
  hostDefaultFreeSpace,
  savedCustomPatterns,
  onUpdateBingo,
  onSavedCustomPatternsChange,
  onSaveRound,
  saveRoundBusy,
  snapshotReady,
  printablePdfLoading,
  callSheetReady,
  onPrintPdf,
  onCallSheet,
  onExportCallOrderSpotify,
  exportCallOrderSpotifyBusy = false,
  onOpenComposite,
  onNewCustomPattern,
  onEditCustomPattern,
  poolCount = 0,
  minRequired,
  listedTotal = 0,
  tracksLikelyLoading = false,
  playlistCount = 0,
}) => {
  const pattern = round.bingoPattern ?? 'line';
  const category = hostPatternCategory(pattern);
  const hasPlaylists = (round.playlistIds || []).length > 0;
  const freeCenter =
    round.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : hostDefaultFreeSpace;
  /** Card-ready tracks required to save: dynamic 24/25 by Free Center unless geometry needs 75. */
  const requiredTracks = minRequired ?? (freeCenter ? 24 : 25);
  const selectedSavedCustom = matchSavedCustomByMask(round.customPatternMask, savedCustomPatterns);

  /**
   * Readiness copy distinguishes Spotify-listed metadata from the actual loaded/deduped
   * card-ready pool — listed totals alone never imply the round is ready.
   */
  const notSavedStatus = (() => {
    if (poolCount >= requiredTracks) {
      return `Not saved · ${poolCount} of ${requiredTracks} card-ready tracks loaded — Save to lock`;
    }
    if (poolCount > 0) {
      return `Not saved · ${poolCount} of ${requiredTracks} card-ready tracks loaded`;
    }
    if (tracksLikelyLoading) {
      return 'Not saved · playlist tracks are still loading…';
    }
    return `Not saved · 0 of ${requiredTracks} card-ready tracks loaded${
      listedTotal > 0 ? ` (${listedTotal} listed on Spotify — not loaded yet)` : ''
    }`;
  })();

  const openCombinedEditor = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    onOpenComposite?.();
  };

  const selectPattern = (v: BingoPattern) => {
    onUpdateBingo(roundIndex, {
      bingoPattern: v,
      ...(v !== 'custom' ? { customPatternMask: undefined } : {}),
      ...(v !== 'composite' ? { patternComposite: undefined } : {}),
      ...(v !== 'custom'
        ? {
            customMatchReverse: undefined,
            customMatchAllowRotation: undefined,
            customMatchAllowMirror: undefined,
            customMatchAnywhere: undefined,
          }
        : {}),
    });
    if (v === 'composite') {
      window.setTimeout(() => openCombinedEditor(), 0);
    }
  };

  const selectCategory = (cat: HostPatternCategory) => {
    if (cat === 'custom') {
      // New: open draw modal only — do not switch into a Custom panel.
      onNewCustomPattern?.(roundIndex);
      return;
    }
    if (cat === 'pattern') {
      if (!isShapePattern(pattern) && pattern !== 'custom') {
        selectPattern(DEFAULT_SHAPE_PATTERN);
      }
      return;
    }
    selectPattern(cat);
  };

  const applySavedCustom = (sp: SavedCustomPattern) => {
    onUpdateBingo(roundIndex, {
      bingoPattern: 'custom',
      customPatternMask: [...sp.positions],
      customMatchReverse: sp.matchReverse === true,
      customMatchAllowRotation: sp.matchAllowRotation === true,
      customMatchAllowMirror: sp.matchAllowMirror === true,
      customMatchAnywhere: sp.matchAnywhere === true,
    });
  };

  const previewLabel =
    pattern === 'custom' && selectedSavedCustom
      ? selectedSavedCustom.name
      : pattern === 'composite'
        ? BINGO_PATTERNS.composite.label
        : BINGO_PATTERNS[pattern]?.label ?? 'Pattern';

  const handleRenameSavedCustom = () => {
    if (!selectedSavedCustom) return;
    const next = window.prompt('Rename shape', selectedSavedCustom.name);
    if (next == null) return;
    const updated = renameCustomPattern(selectedSavedCustom.id, next);
    if (!updated) {
      window.alert('Enter a non-empty name.');
      return;
    }
    onSavedCustomPatternsChange?.(getSavedCustomPatterns());
  };

  const handleDeleteSavedCustom = () => {
    if (!selectedSavedCustom) return;
    if (!window.confirm(`Delete “${selectedSavedCustom.name}”?`)) return;
    deleteCustomPattern(selectedSavedCustom.id);
    onSavedCustomPatternsChange?.(getSavedCustomPatterns());
  };

  const handleEditSavedCustom = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (!selectedSavedCustom || !onEditCustomPattern) return;
    onEditCustomPattern(roundIndex, selectedSavedCustom);
  };

  const ladderStages: PatternPrizeStage[] = Array.isArray(round.patternPrizeLadder)
    ? round.patternPrizeLadder
    : ladderFromLegacyPattern({
        pattern: pattern,
        linesRequired: round.linesRequired,
        prize: round.prize || '',
      });
  const ladderActive = ladderIsActiveClient(round.patternPrizeLadder);

  const layout = roundPoolLayout(round.poolLayout, playlistCount);
  const columnsWaitingForFifth = round.poolLayout === 'columns' && playlistCount !== 5;

  return (
    <div className="round-bucket-settings host-ui">
      <div className="round-bucket-settings__row">
        <span className="round-bucket-settings__label">Layout</span>
        <div className="host-settings-cockpit__segment" role="group" aria-label="Round layout">
          <button
            type="button"
            className={layout === 'columns' ? 'host-settings-cockpit__seg-btn is-on' : 'host-settings-cockpit__seg-btn'}
            style={{ minHeight: 44 }}
            onClick={() => onUpdateBingo(roundIndex, { poolLayout: 'columns' })}
          >
            Five columns
          </button>
          <button
            type="button"
            className={layout === 'one_list' ? 'host-settings-cockpit__seg-btn is-on' : 'host-settings-cockpit__seg-btn'}
            style={{ minHeight: 44 }}
            onClick={() => onUpdateBingo(roundIndex, { poolLayout: 'one_list' })}
          >
            One list
          </button>
        </div>
      </div>
      <p className="host-host-prefs__hint">
        {layout === 'columns'
          ? 'Needs exactly 5 playlists, one per column.'
          : columnsWaitingForFifth
            ? 'These playlists blend into one game. Five columns turns on if you add a fifth playlist.'
            : 'Blends every playlist on this round into one game. Two or more is fine.'}
      </p>
      <div className="round-bucket-settings__row">
        <label className="round-bucket-settings__field round-bucket-settings__field--prize">
          <span className="round-bucket-settings__label">
            {ladderActive ? 'Default prize (fallback)' : 'Prize'}
          </span>
          <input
            type="text"
            className="round-bucket-settings__input"
            maxLength={120}
            placeholder="e.g. Free pitcher"
            value={round.prize ?? ''}
            onChange={(e) => onUpdateBingo(roundIndex, { prize: e.target.value })}
          />
        </label>
      </div>

      <HostPatternPrizeLadderEditor
        stages={ladderStages}
        savedCustomPatterns={savedCustomPatterns}
        onChange={(next) => {
          if (next.length >= 2) {
            onUpdateBingo(roundIndex, {
              patternPrizeLadder: next,
              bingoPattern: (next[0]?.pattern as BingoPattern) || 'line',
              linesRequired:
                next[0]?.pattern === 'line' ? normalizeLinesRequired(next[0].linesRequired) : undefined,
              prize: next.map((s) => (s.prize || '').trim()).filter(Boolean).join(' · ') || round.prize,
            });
          } else {
            const only = next[0];
            onUpdateBingo(roundIndex, {
              patternPrizeLadder: null,
              bingoPattern: (only?.pattern as BingoPattern) || pattern,
              linesRequired:
                only?.pattern === 'line'
                  ? normalizeLinesRequired(only.linesRequired)
                  : undefined,
              prize: only?.prize ?? round.prize,
            });
          }
        }}
      />

      <div className="round-bucket-settings__row">
        <label className="round-bucket-settings__field">
          <span className="round-bucket-settings__label">
            {ladderActive ? 'Primary pattern (chrome)' : 'Pattern'}
          </span>
          <select
            className="round-bucket-settings__select"
            value={category}
            onChange={(e) => selectCategory(e.target.value as HostPatternCategory)}
          >
            {HOST_PATTERN_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        {pattern === 'line' ? (
          <label className="round-bucket-settings__field round-bucket-settings__field--narrow">
            <span className="round-bucket-settings__label">Lines</span>
            <input
              type="number"
              className="round-bucket-settings__input"
              min={1}
              max={LINE_PATTERN_MAX_LINES}
              value={normalizeLinesRequired(round.linesRequired ?? 1)}
              onChange={(e) =>
                onUpdateBingo(roundIndex, {
                  linesRequired: normalizeLinesRequired(parseInt(e.target.value, 10)),
                })
              }
            />
          </label>
        ) : null}

        <label className="round-bucket-settings__field round-bucket-settings__field--check">
          <input
            type="checkbox"
            className="host-control-checkbox"
            checked={freeCenter}
            onChange={(e) => onUpdateBingo(roundIndex, { freeSpaceEnabled: e.target.checked })}
          />
          <span className="round-bucket-settings__label">Free center</span>
        </label>
      </div>

      {category === 'pattern' ? (
        <div className="round-bucket-settings__shapes" role="group" aria-label="Pattern shapes">
          <div className="round-bucket-settings__shape-grid" role="list">
            {SHAPE_PATTERNS.map((shapeKey) => {
              const active = pattern === shapeKey;
              const def = BINGO_PATTERNS[shapeKey];
              return (
                <button
                  key={shapeKey}
                  type="button"
                  role="listitem"
                  className={
                    active
                      ? 'round-bucket-settings__shape-chip round-bucket-settings__shape-chip--active'
                      : 'round-bucket-settings__shape-chip'
                  }
                  aria-pressed={active}
                  title={def.description}
                  onClick={() => selectPattern(shapeKey)}
                >
                  <HostPatternMiniPreview
                    pattern={shapeKey}
                    className="host-pattern-mini-preview--chip"
                    label={def.label}
                  />
                  <span className="round-bucket-settings__shape-chip-name">{def.label}</span>
                </button>
              );
            })}
            {savedCustomPatterns.map((sp) => {
              const active = pattern === 'custom' && selectedSavedCustom?.id === sp.id;
              return (
                <button
                  key={sp.id}
                  type="button"
                  role="listitem"
                  className={
                    active
                      ? 'round-bucket-settings__shape-chip round-bucket-settings__shape-chip--active'
                      : 'round-bucket-settings__shape-chip'
                  }
                  aria-pressed={active}
                  title={sp.name}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    applySavedCustom(sp);
                  }}
                >
                  <HostPatternMiniPreview
                    pattern="custom"
                    customPattern={sp.positions}
                    customMatchReverse={sp.matchReverse === true}
                    customMatchAllowRotation={sp.matchAllowRotation === true}
                    customMatchAllowMirror={sp.matchAllowMirror === true}
                    className="host-pattern-mini-preview--chip"
                    label={sp.name}
                  />
                  <span className="round-bucket-settings__shape-chip-name">{sp.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="round-bucket-settings__preview-row">
        <HostPatternMiniPreview
          pattern={pattern}
          linesRequired={pattern === 'line' ? round.linesRequired : undefined}
          customPattern={pattern === 'custom' ? round.customPatternMask : undefined}
          patternComposite={pattern === 'composite' ? round.patternComposite : undefined}
          label={`Preview: ${previewLabel}`}
        />
        <span className="round-bucket-settings__preview-label">{previewLabel}</span>
      </div>

      {pattern === 'composite' && onOpenComposite ? (
        <div className="round-bucket-settings__pattern-editor">
          <button
            type="button"
            className="round-bucket-settings__pattern-editor-btn round-bucket-settings__pattern-editor-btn--primary"
            onClick={openCombinedEditor}
          >
            Edit combined pattern…
          </button>
        </div>
      ) : null}

      {pattern === 'custom' ? (
        <div className="round-bucket-settings__custom">
          {selectedSavedCustom ? (
            <div className="round-bucket-settings__library-actions">
              {onEditCustomPattern ? (
                <button
                  type="button"
                  className="round-bucket-settings__link-btn"
                  onClick={handleEditSavedCustom}
                >
                  <Pencil className="w-3 h-3" aria-hidden />
                  Edit
                </button>
              ) : null}
              <button
                type="button"
                className="round-bucket-settings__link-btn"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleRenameSavedCustom();
                }}
              >
                <Pencil className="w-3 h-3" aria-hidden />
                Rename
              </button>
              <button
                type="button"
                className="round-bucket-settings__link-btn round-bucket-settings__link-btn--danger"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleDeleteSavedCustom();
                }}
              >
                <Trash2 className="w-3 h-3" aria-hidden />
                Delete
              </button>
            </div>
          ) : null}

          <div className="round-bucket-settings__custom-rules">
            <label className="round-bucket-settings__field round-bucket-settings__field--check">
              <input
                type="checkbox"
                className="host-control-checkbox"
                checked={round.customMatchReverse === true}
                onChange={(e) =>
                  onUpdateBingo(roundIndex, {
                    bingoPattern: 'custom',
                    customPatternMask: round.customPatternMask,
                    customMatchReverse: e.target.checked,
                  })
                }
              />
              <span className="round-bucket-settings__label">Reverse</span>
            </label>
            <label className="round-bucket-settings__field round-bucket-settings__field--check">
              <input
                type="checkbox"
                className="host-control-checkbox"
                checked={round.customMatchAllowRotation === true}
                onChange={(e) =>
                  onUpdateBingo(roundIndex, {
                    bingoPattern: 'custom',
                    customPatternMask: round.customPatternMask,
                    customMatchAllowRotation: e.target.checked,
                  })
                }
              />
              <span className="round-bucket-settings__label">Rotations</span>
            </label>
            <label className="round-bucket-settings__field round-bucket-settings__field--check">
              <input
                type="checkbox"
                className="host-control-checkbox"
                checked={round.customMatchAllowMirror === true}
                onChange={(e) =>
                  onUpdateBingo(roundIndex, {
                    bingoPattern: 'custom',
                    customPatternMask: round.customPatternMask,
                    customMatchAllowMirror: e.target.checked,
                  })
                }
              />
              <span className="round-bucket-settings__label">Mirrors</span>
            </label>
            <label className="round-bucket-settings__field round-bucket-settings__field--check">
              <input
                type="checkbox"
                className="host-control-checkbox"
                checked={round.customMatchAnywhere === true}
                onChange={(e) =>
                  onUpdateBingo(roundIndex, {
                    bingoPattern: 'custom',
                    customPatternMask: round.customPatternMask,
                    customMatchAnywhere: e.target.checked,
                  })
                }
              />
              <span className="round-bucket-settings__label">Anywhere</span>
            </label>
          </div>
        </div>
      ) : null}

      <div className="round-bucket-settings__footer">
        <span
          className={
            snapshotReady
              ? 'round-bucket-settings__status round-bucket-settings__status--ok'
              : hasPlaylists
                ? 'round-bucket-settings__status'
                : 'round-bucket-settings__status round-bucket-settings__status--muted'
          }
        >
          {!hasPlaylists
            ? 'No playlists'
            : snapshotReady
              ? `Saved · ${round.savedMixSnapshot!.songs.length} in bingo pool (${round.savedMixSnapshot!.mixGeometry})`
              : notSavedStatus}
        </span>
        <div className="round-bucket-settings__actions">
          {hasPlaylists && onSaveRound ? (
            <button
              type="button"
              className="round-bucket-settings__action round-bucket-settings__action--primary"
              disabled={saveRoundBusy}
              onClick={onSaveRound}
            >
              <Save className="w-3 h-3" aria-hidden />
              {saveRoundBusy ? 'Saving…' : 'Save'}
            </button>
          ) : null}
          {hasPlaylists && onPrintPdf ? (
            <button
              type="button"
              className="round-bucket-settings__action"
              disabled={printablePdfLoading || !callSheetReady}
              title={!callSheetReady ? 'Save round first' : undefined}
              onClick={onPrintPdf}
            >
              <Printer className="w-3 h-3" aria-hidden />
              Print PDF
            </button>
          ) : null}
          {hasPlaylists && onCallSheet ? (
            <button
              type="button"
              className="round-bucket-settings__action"
              disabled={printablePdfLoading || !callSheetReady}
              onClick={onCallSheet}
            >
              <ListMusic className="w-3 h-3" aria-hidden />
              Call sheet
            </button>
          ) : null}
          {hasPlaylists && onExportCallOrderSpotify ? (
            <button
              type="button"
              className="round-bucket-settings__action"
              disabled={exportCallOrderSpotifyBusy || !callSheetReady}
              title={
                !callSheetReady
                  ? 'Save round first so the #1–N call order is locked'
                  : 'Create a Spotify playlist of this round’s full call order (including songs that never played)'
              }
              onClick={onExportCallOrderSpotify}
            >
              <ListPlus className="w-3 h-3" aria-hidden />
              {exportCallOrderSpotifyBusy ? 'Exporting…' : '→ Spotify'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default RoundBucketSettings;
