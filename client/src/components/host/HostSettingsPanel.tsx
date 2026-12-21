import React from 'react';
import { Copy, Download, Link2, LayoutTemplate } from 'lucide-react';
import HostActivityFeed from './HostActivityFeed';
import HostEventActivationBar from './HostEventActivationBar';
import HostTipJarPanel from './HostTipJarPanel';
import HostTipActivityList, {
  HostTipNightGoalBar,
  type HostTipActivityEntry,
  type HostTipGrantTarget,
  type HostTipNightProgress,
} from './HostTipActivityList';
import HostPlayerFeedbackList, { type PlayerFeedbackEntry } from './HostPlayerFeedbackList';
import HostLabsPanel, { type HostFeatureFlagView } from './HostLabsPanel';
import type { HostActivityEntry } from '../../host/hostActivityLog';
import {
  DEFAULT_PLAYLIST_TITLE_FLAGS,
  GAME_LAYOUT_IDS,
  type BingoWinPolicy,
  type GameLayout,
} from '../../utils/hostPreferences';
import type { PublicDisplayTitleRevealMode } from '../../utils/publicDisplayTitleReveal';

const GAME_LAYOUT_OPTIONS: {
  id: GameLayout;
  name: string;
  blurb: string;
}[] = [
  {
    id: 'classic',
    name: 'Classic',
    blurb: 'Full host chrome, prep cockpit, and secondary panels.',
  },
  {
    id: 'focus',
    name: 'Focus',
    blurb: 'Decluttered host UI. Game centers Now Playing.',
  },
  {
    id: 'transport',
    name: 'Transport',
    blurb: 'Playback-first. Now Playing and call log up front.',
  },
  {
    id: 'compact',
    name: 'Compact',
    blurb: 'Denser spacing on every tab.',
  },
  {
    id: 'show_desk',
    name: 'Show desk',
    blurb: 'Bingo verify and show controls up front.',
  },
];

type HostSettingsPanelProps = {
  roomId: string | null;
  connectionPanel: React.ReactNode;
  activityEntries: HostActivityEntry[];
  onExportEventRecap: () => void;
  playerFeedback: PlayerFeedbackEntry[];
  onDownloadPlayerFeedback: () => void;
  onCopyPlayerFeedback: () => void;
  tipEntries: HostTipActivityEntry[];
  tipNight?: HostTipNightProgress;
  extrasEnabled?: boolean;
  tipNightActive?: boolean;
  resolveTipGrantTarget?: (entry: HostTipActivityEntry) => HostTipGrantTarget | null;
  onGrantTipExtra?: (playerId: string, action: 'card' | 'requests' | 'pass') => void;
  onMarkTipReceived?: (tipId: string) => void;
  markingTipId?: string | null;
  hybridInPersonPlusOnline: boolean;
  onHybridChange: (v: boolean) => void;
  bingoWinPolicy: BingoWinPolicy;
  onBingoWinPolicyChange: (v: BingoWinPolicy) => void;
  oneWinPerRound: boolean;
  onOneWinPerRoundChange: (v: boolean) => void;
  columnSongs: number;
  onColumnSongsChange: (n: number) => void;
  columnSongsOff: boolean;
  onColumnSongsOffChange: (v: boolean) => void;
  listSongs: number;
  onListSongsChange: (n: number) => void;
  listSongsOff: boolean;
  onListSongsOffChange: (v: boolean) => void;
  snippetLength: number;
  onSnippetLengthChange: (n: number) => void;
  randomStarts: 'none' | 'early' | 'random';
  onRandomStartsChange: (v: 'none' | 'early' | 'random') => void;
  playlistTitleFlags: string;
  onPlaylistTitleFlagsChange: (v: string) => void;
  publicDisplayTitleRevealMode: PublicDisplayTitleRevealMode;
  onTitleRevealModeChange: (raw: string) => void;
  letterRevealIntervalSec: number;
  onLetterRevealIntervalChange: (sec: number) => void;
  publicDisplayLetterRevealToast: boolean;
  onLetterRevealToastChange: (v: boolean) => void;
  bingoColumnLetters: string;
  onBingoColumnLettersChange: (v: string) => void;
  maxPlayerBingoCards: number;
  onMaxPlayerBingoCardsChange: (n: number) => void;
  /** True while a round is live — cards-per-player cannot change. */
  maxPlayerBingoCardsLocked?: boolean;
  manualPlayerExtras: boolean;
  onManualPlayerExtrasChange: (enabled: boolean) => void;
  gameLayout: GameLayout;
  onGameLayoutChange: (v: GameLayout) => void;
  /** Opt-in auto Spotify "Played" playlist at round end. */
  autoCreatePlayedSpotifyPlaylist: boolean;
  onAutoCreatePlayedSpotifyPlaylistChange: (v: boolean) => void;
  preferCleanRecordings: boolean;
  onPreferCleanRecordingsChange: (v: boolean) => void;
  onFindCleanRecordings: () => void;
  findCleanBusy: boolean;
  findCleanDisabled: boolean;
  featureFlags: HostFeatureFlagView | null;
  onFeatureFlag: (id: string, on: boolean) => void;
  onFeatureSafeMode: (on: boolean) => void;
};

const HostSettingsPanel: React.FC<HostSettingsPanelProps> = ({
  roomId,
  connectionPanel,
  activityEntries,
  onExportEventRecap,
  playerFeedback,
  onDownloadPlayerFeedback,
  onCopyPlayerFeedback,
  tipEntries,
  tipNight,
  extrasEnabled = false,
  tipNightActive = true,
  resolveTipGrantTarget,
  onGrantTipExtra,
  onMarkTipReceived,
  markingTipId = null,
  hybridInPersonPlusOnline,
  onHybridChange,
  bingoWinPolicy,
  onBingoWinPolicyChange,
  oneWinPerRound,
  onOneWinPerRoundChange,
  columnSongs,
  onColumnSongsChange,
  columnSongsOff,
  onColumnSongsOffChange,
  listSongs,
  onListSongsChange,
  listSongsOff,
  onListSongsOffChange,
  snippetLength,
  onSnippetLengthChange,
  randomStarts,
  onRandomStartsChange,
  playlistTitleFlags,
  onPlaylistTitleFlagsChange,
  publicDisplayTitleRevealMode,
  onTitleRevealModeChange,
  letterRevealIntervalSec,
  onLetterRevealIntervalChange,
  publicDisplayLetterRevealToast,
  onLetterRevealToastChange,
  bingoColumnLetters,
  onBingoColumnLettersChange,
  maxPlayerBingoCards,
  onMaxPlayerBingoCardsChange,
  maxPlayerBingoCardsLocked = false,
  manualPlayerExtras,
  onManualPlayerExtrasChange,
  gameLayout,
  onGameLayoutChange,
  autoCreatePlayedSpotifyPlaylist,
  onAutoCreatePlayedSpotifyPlaylistChange,
  preferCleanRecordings,
  onPreferCleanRecordingsChange,
  onFindCleanRecordings,
  findCleanBusy,
  findCleanDisabled,
  featureFlags,
  onFeatureFlag,
  onFeatureSafeMode,
}) => {
  const lettersIncomplete = bingoColumnLetters.length > 0 && bingoColumnLetters.length < 5;
  const letterRevealEnabled = publicDisplayTitleRevealMode === 'letter';
  const selectedLayout = GAME_LAYOUT_IDS.includes(gameLayout) ? gameLayout : 'classic';
  const selectedLayoutOption =
    GAME_LAYOUT_OPTIONS.find((opt) => opt.id === selectedLayout) ?? GAME_LAYOUT_OPTIONS[0];

  return (
    <div className="host-settings-workspace">
      <div className="host-settings-workspace__main">
      <HostLabsPanel view={featureFlags} onFlag={onFeatureFlag} onSafeMode={onFeatureSafeMode} />
      <section className="host-glass-panel host-settings-cockpit" aria-label="Game defaults">
        <div className="host-settings-cockpit__header">
          <h2 className="host-settings-cockpit__title">Game defaults</h2>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">Snippet</span>
          <div className="host-settings-cockpit__controls host-settings-cockpit__controls--snippet">
            <input
              type="range"
              className="host-range host-range--snippet"
              min={5}
              max={60}
              value={snippetLength}
              onChange={(e) => onSnippetLengthChange(Number(e.target.value))}
              aria-label={`Snippet length ${snippetLength} seconds`}
            />
            <span className="host-settings-cockpit__value">{snippetLength}s</span>
          </div>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">Start</span>
          <div className="host-settings-cockpit__segment" role="group" aria-label="Snippet start">
            {(
              [
                ['none', 'From start'],
                ['early', 'Early'],
                ['random', 'Random'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={
                  randomStarts === val
                    ? 'host-settings-cockpit__seg-btn is-on'
                    : 'host-settings-cockpit__seg-btn'
                }
                onClick={() => onRandomStartsChange(val)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">Cards</span>
          <div className="host-settings-cockpit__controls">
            <select
              className="host-host-prefs__select"
              value={maxPlayerBingoCards}
              disabled={maxPlayerBingoCardsLocked}
              onChange={(e) => onMaxPlayerBingoCardsChange(Number(e.target.value))}
              aria-label="Cards per player"
            >
              <option value={1}>1 per player</option>
              <option value={2}>2 per player</option>
              <option value={3}>3 per player</option>
            </select>
            {maxPlayerBingoCardsLocked ? (
              <span className="host-settings-cockpit__hint">Locked while live</span>
            ) : null}
          </div>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">Extras</span>
          <div className="host-settings-cockpit__controls">
            <button
              type="button"
              className={
                manualPlayerExtras
                  ? 'host-settings-cockpit__seg-btn is-on'
                  : 'host-settings-cockpit__seg-btn'
              }
              aria-pressed={manualPlayerExtras}
              onClick={() => onManualPlayerExtrasChange(!manualPlayerExtras)}
            >
              {manualPlayerExtras ? 'Manual extras on' : 'Manual extras off'}
            </button>
            <span className="host-settings-cockpit__hint">
              {!tipNightActive
                ? 'Tip thank-you is off in Labs, so a tip cannot add a card or requests.'
                : manualPlayerExtras
                  ? 'On: every player still gets the card and request limits above. A tip thank-you can add one card, up to 3, or 5 requests, up to 20.'
                  : 'Off: every player gets the card and request limits above.'}
            </span>
          </div>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">Wins</span>
          <div className="host-settings-cockpit__segment" role="group" aria-label="Official wins">
            {(
              [
                ['any_round', 'Any round'],
                ['one_win', 'Once a night'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={
                  bingoWinPolicy === val
                    ? 'host-settings-cockpit__seg-btn is-on'
                    : 'host-settings-cockpit__seg-btn'
                }
                onClick={() => onBingoWinPolicyChange(val)}
                title={
                  val === 'one_win'
                    ? 'One official win for the whole night. Later rounds get a shout-out and do not pause.'
                    : 'Players can win an official prize again each new round.'
                }
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">This round</span>
          <label
            className="host-settings-cockpit__toggle"
            title="One official call per player this round. That call still awards every prize the card just finished. A later call does not pause the game. They can win again next round, unless Once a night is also on."
          >
            <input
              type="checkbox"
              className="host-control-checkbox"
              checked={oneWinPerRound}
              onChange={(e) => onOneWinPerRoundChange(e.target.checked)}
            />
            <span>One win per round</span>
          </label>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">Column</span>
          <div className="host-settings-cockpit__controls">
            <input
              type="number"
              className="host-host-prefs__input"
              min={5}
              max={15}
              step={1}
              value={columnSongs}
              disabled={columnSongsOff}
              aria-label="Songs per column"
              onChange={(e) => onColumnSongsChange(Number(e.target.value))}
              style={{ width: 72, minHeight: 44 }}
            />
            <label className="host-settings-cockpit__toggle" title="Each column playlist only needs 5 songs. The round is 25 songs.">
              <input
                type="checkbox"
                className="host-control-checkbox"
                checked={columnSongsOff}
                onChange={(e) => onColumnSongsOffChange(e.target.checked)}
              />
              <span>Shortest (5)</span>
            </label>
          </div>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">One list</span>
          <div className="host-settings-cockpit__controls">
            <input
              type="number"
              className="host-host-prefs__input"
              min={25}
              max={75}
              step={1}
              value={listSongs}
              disabled={listSongsOff}
              aria-label="Songs in a one-list round"
              onChange={(e) => onListSongsChange(Number(e.target.value))}
              style={{ width: 72, minHeight: 44 }}
            />
            <label
              className="host-settings-cockpit__toggle"
              title="Off: a one-list round can be as short as 25 songs (24 with a free center) and still stops at 75. On: the number is both the minimum and the maximum."
            >
              <input
                type="checkbox"
                className="host-control-checkbox"
                checked={!listSongsOff}
                onChange={(e) => onListSongsOffChange(!e.target.checked)}
              />
              <span>Require this many</span>
            </label>
          </div>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">Clean versions</span>
          <div className="host-settings-cockpit__controls">
            <label
              className="host-settings-cockpit__toggle"
              title="Before a round starts, look up clean recordings for explicit songs. You confirm the list. Accepted swaps are remembered on this host."
            >
              <input
                type="checkbox"
                className="host-control-checkbox"
                checked={preferCleanRecordings}
                onChange={(e) => onPreferCleanRecordingsChange(e.target.checked)}
              />
              <span>Prefer clean recordings</span>
            </label>
            {preferCleanRecordings ? (
              <button
                type="button"
                className="btn-secondary"
                disabled={findCleanDisabled || findCleanBusy}
                onClick={onFindCleanRecordings}
                style={{ minHeight: 44 }}
              >
                {findCleanBusy ? 'Looking…' : 'Find clean versions'}
              </button>
            ) : null}
          </div>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">Mode</span>
          <label className="host-settings-cockpit__toggle">
            <input
              type="checkbox"
              className="host-control-checkbox"
              checked={hybridInPersonPlusOnline}
              onChange={(e) => onHybridChange(e.target.checked)}
            />
            <span>Hybrid (in-person + online)</span>
          </label>
        </div>

        <div className="host-settings-cockpit__row">
          <span className="host-settings-cockpit__label">Spotify</span>
          <label className="host-settings-cockpit__toggle">
            <input
              type="checkbox"
              className="host-control-checkbox"
              checked={autoCreatePlayedSpotifyPlaylist}
              onChange={(e) => onAutoCreatePlayedSpotifyPlaylistChange(e.target.checked)}
            />
            <span>Auto-create “Played” playlist when a round ends</span>
          </label>
        </div>
        <p className="host-muted" style={{ margin: '0 0 8px', fontSize: '0.78rem', lineHeight: 1.4 }}>
          Off by default. Manual exports (call order → Spotify, tonight’s played) still work anytime.
        </p>
      </section>
      </div>

      <div className="host-settings-workspace__side">
      <section className="host-glass-panel host-settings-workspace__connection">
        <div className="host-settings-workspace__head">
          <h2 className="host-settings-workspace__title">
            <Link2 className="host-settings-workspace__title-icon" aria-hidden />
            Playback
          </h2>
        </div>
        <div className="host-settings-workspace__connection-body">{connectionPanel}</div>
      </section>

      <section className="host-glass-panel host-settings-cockpit" aria-label="Host layout">
        <div className="host-settings-cockpit__header">
          <h2 className="host-settings-cockpit__title">
            <LayoutTemplate className="host-settings-workspace__title-icon" aria-hidden />
            Host layout
          </h2>
        </div>
        <div className="host-settings-cockpit__row">
          <div
            className="host-settings-cockpit__segment"
            role="radiogroup"
            aria-label="Host layout"
          >
            {GAME_LAYOUT_OPTIONS.map((opt) => {
              const selected = selectedLayout === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={
                    selected
                      ? 'host-settings-cockpit__seg-btn is-on'
                      : 'host-settings-cockpit__seg-btn'
                  }
                  title={opt.blurb}
                  onClick={() => onGameLayoutChange(opt.id)}
                >
                  {opt.name}
                </button>
              );
            })}
          </div>
        </div>
        <p className="host-settings-layout-hint">{selectedLayoutOption.blurb}</p>
      </section>

      {roomId ? <HostEventActivationBar roomId={roomId} /> : null}

      <details className="host-glass-panel host-settings-more host-settings-more--keep">
        <summary className="host-settings-more__summary">Tip jar</summary>
        <div className="host-settings-more__body">
          <HostTipJarPanel className="host-settings-tip-jar" />
        </div>
      </details>

      <details className="host-glass-panel host-settings-more host-settings-more--keep">
        <summary className="host-settings-more__summary">
          Tips tonight
          {tipEntries.length > 0 ? (
            <span className="host-settings-more__badge">{tipEntries.length}</span>
          ) : null}
        </summary>
        <div className="host-settings-more__body">
          <p className="host-host-prefs__hint">
            Card tips are confirmed payments. Venmo, Cash App, and PayPal rows mean a player opened
            that app — Tempo cannot see whether they finished paying. Tap Got it when the money
            arrives so it counts toward the night goal.
          </p>
          {tipNight && tipNightActive ? <HostTipNightGoalBar {...tipNight} /> : null}
          {!tipNightActive ? (
            <p className="host-host-prefs__hint">
              Tip thank-you is off in Labs. Players do not see a night goal, and a tip does not add a
              card or requests. Safe mode turns this off with the other experiments.
            </p>
          ) : !extrasEnabled ? (
            <p className="host-host-prefs__hint">
              Turn on manual extras in Game defaults to thank a tipper with an extra card or extra
              requests. Everyone else keeps the limits above. A thank-you can add one card, up to 3,
              or 5 requests, up to 20.
            </p>
          ) : null}
          <HostTipActivityList
            entries={tipEntries}
            extrasEnabled={extrasEnabled && tipNightActive}
            resolveGrantTarget={resolveTipGrantTarget}
            onGrantExtra={onGrantTipExtra}
            onMarkReceived={onMarkTipReceived}
            markingTipId={markingTipId}
          />
        </div>
      </details>

      <details className="host-glass-panel host-settings-more">
        <summary className="host-settings-more__summary">Projector defaults</summary>
        <div className="host-settings-more__body host-settings-more__body--grid">
          <label className="host-host-prefs__field">
            <span className="host-host-prefs__label">Reveal titles</span>
            <select
              className="host-host-prefs__select"
              value={publicDisplayTitleRevealMode}
              onChange={(e) => onTitleRevealModeChange(e.target.value)}
            >
              <option value="letter">By letter (timed)</option>
              <option value="track_start">Full title at clip start</option>
              <option value="track_end">Full title at clip end</option>
            </select>
          </label>
          <label className="host-host-prefs__field">
            <span className="host-host-prefs__label">Letter interval</span>
            <select
              className="host-host-prefs__select"
              value={letterRevealIntervalSec}
              disabled={!letterRevealEnabled}
              onChange={(e) => onLetterRevealIntervalChange(Number(e.target.value))}
            >
              {[5, 10, 15, 20, 30, 45, 60, 90, 120].map((sec) => (
                <option key={sec} value={sec}>
                  {sec}s
                </option>
              ))}
            </select>
          </label>
          <label className="host-host-prefs__field host-host-prefs__field--checkbox">
            <span className="host-host-prefs__label">Reveal toast</span>
            <span className="host-host-prefs__checkbox-row">
              <input
                type="checkbox"
                checked={publicDisplayLetterRevealToast}
                disabled={!letterRevealEnabled}
                onChange={(e) => onLetterRevealToastChange(e.target.checked)}
              />
              Show “Revealed:…” banner
            </span>
          </label>
        </div>
      </details>

      <details className="host-glass-panel host-settings-more">
        <summary className="host-settings-more__summary">Library &amp; column letters</summary>
        <div className="host-settings-more__body host-settings-more__body--grid">
          <label className="host-host-prefs__field">
            <span className="host-host-prefs__label">Playlist title flags</span>
            <input
              type="text"
              className="host-host-prefs__input"
              value={playlistTitleFlags}
              maxLength={200}
              placeholder={DEFAULT_PLAYLIST_TITLE_FLAGS}
              onChange={(e) => onPlaylistTitleFlagsChange(e.target.value)}
            />
            <span className="host-host-prefs__hint">
              Comma-separated. Library picks/All uses titles that contain one of these.
            </span>
          </label>
          <label className="host-host-prefs__field">
            <span className="host-host-prefs__label">Column letters</span>
            <input
              type="text"
              className="host-host-prefs__input host-settings-cockpit__letters"
              value={bingoColumnLetters}
              maxLength={5}
              placeholder="BINGO"
              spellCheck={false}
              autoCapitalize="characters"
              onChange={(e) => onBingoColumnLettersChange(e.target.value)}
            />
            <span
              className="host-host-prefs__hint"
              style={lettersIncomplete ? { color: '#f5d061' } : undefined}
            >
              {lettersIncomplete
                ? 'Needs exactly 5 letters — BINGO is used until then.'
                : 'Exactly 5 letters for cards + call list (BINGO, TEMPO, TONES…).'}
            </span>
          </label>
        </div>
      </details>

      <details className="host-glass-panel host-settings-more">
        <summary className="host-settings-more__summary">
          Recap &amp; feedback
          {playerFeedback.length > 0 ? (
            <span className="host-settings-more__badge">{playerFeedback.length}</span>
          ) : null}
        </summary>
        <div className="host-settings-more__body">
          <div className="host-settings-more__actions">
            <button type="button" className="btn-secondary" onClick={onExportEventRecap}>
              <Download className="w-4 h-4" aria-hidden />
              Export recap JSON
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={onDownloadPlayerFeedback}
              disabled={playerFeedback.length === 0}
            >
              <Download className="w-4 h-4" aria-hidden />
              Feedback .txt
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={onCopyPlayerFeedback}
              disabled={playerFeedback.length === 0}
            >
              <Copy className="w-4 h-4" aria-hidden />
              Copy feedback
            </button>
          </div>
          <p className="host-host-prefs__hint">
            {playerFeedback.length === 0
              ? 'No player feedback yet.'
              : `${playerFeedback.length} message${playerFeedback.length === 1 ? '' : 's'} in this browser (max 500).`}
          </p>
          <HostPlayerFeedbackList entries={playerFeedback} />
        </div>
      </details>

      <details className="host-glass-panel host-settings-more">
        <summary className="host-settings-more__summary">
          Activity
          {activityEntries.length > 0 ? (
            <span className="host-settings-more__badge">{activityEntries.length}</span>
          ) : null}
        </summary>
        <div className="host-settings-more__body host-settings-more__body--activity">
          <HostActivityFeed entries={activityEntries} />
        </div>
      </details>
      </div>
    </div>
  );
};

export default HostSettingsPanel;
