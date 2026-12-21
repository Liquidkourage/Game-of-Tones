const express = require('express');
const http = require('http');
const https = require('https');
const socketIo = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const { OAuth2Client } = require('google-auth-library');
const SpotifyService = require('./spotify');
const spotifyDevices = require('./spotifyDevices');
const showLog = require('./showLog');
const fs = require('fs');
const path = require('path');
const hostAuth = require('./hostAuth');
const usersStore = require('./users');
const organizationsStore = require('./organizations');
const billingStore = require('./billing');
const tipsStore = require('./tips');
const hostRoomPrepStore = require('./hostRoomPrep');
const orgHostSharedAssetsStore = require('./orgHostSharedAssets');
const roomSongRequestsStore = require('./roomSongRequests');
const songRequestArchive = require('./songRequestArchive');
const requestCardPlacement = require('./game/requestCardPlacement');
const hostPreferencesStore = require('./hostPreferences');
const playersStore = require('./players');
const playerAuth = require('./playerAuth');
const playerAccountsStore = require('./playerAccounts');
const lkAccounts = require('./lkAccounts');
const playerAchievements = require('./playerAchievements');
const songAliasesStore = require('./songAliases');
const fiveByFifteenAssign = require('./fiveByFifteenAssign');
const poolSizeSettings = require('./game/poolSizeSettings');
const cleanEditMatch = require('./game/cleanEditMatch');
const venueLogoCache = require('./venueLogoCache');
const playerAvatarStore = require('./playerAvatarStore');
const credentialCrypto = require('./credentialCrypto');
const spotifyPipelineLog = require('./spotifyPipelineLog');
const catalogSpotify = require('./catalogSpotify');
const youtubeMusic = require('./youtubeMusic');
const appleMusic = require('./appleMusic');
const { applyYoutubeCatalogTrackVerification } = require('./youtubeTrackCatalogVerify');
const playerBingoCards = require('./playerBingoCards');
const liveRoomsStore = require('./liveRoomsStore');
const {
  serializeRoom: serializeLiveRoom,
  hydrateRoom: hydrateLiveRoom,
  shouldPersistRoom: shouldPersistLiveRoom,
} = require('./game/liveRoomSnapshot');
const participantIdentity = require('./game/participantIdentity');
const { roomStateSafeForPlayers } = require('./game/roomStateForPlayers');
const manualPlayerExtras = require('./game/manualPlayerExtras');
const virtualPlayers = require('./game/virtualPlayers');
const roomFeatureFlags = require('./game/roomFeatureFlags');
const {
  beginRoundStartCountdown,
  roundStartCountdownEndsAtForClient,
  cancelRoundStartCountdown,
  roundStartCountdownStillActive,
} = require('./game/roundStartCountdown');
const { createSocketGate, createTokenBucket } = require('./game/socketGate');
const { properShuffle } = require('./game/shuffle');
const playbackTimers = require('./playback/timers');
const {
  FREE_SPACE_SONG_ID,
  isFreeBingoSquare,
  isMarkedSquareValidPlayed,
} = require('./game/markedSquare');
const {
  LINE_PATTERN_MAX_LINES_SRV,
  normalizeLinesRequiredSrv,
  sanitizeCustomPatternNameSrv,
  readOrientationBoolSrv,
  patternExtrasForClient,
  patternMetaForClient,
  listCompletedLinesPlayedStrict,
  checkBingoWithPlayedSongs,
  validateBingoCardGrid,
  cardWithClientMarks,
  applyClientMarksInPlace,
  validateBingoForPattern,
  customPatternMaskVariantsSrv,
  normalizePatternComposite,
  patternCompositeForClient,
} = require('./game/validateBingo');
const {
  normalizePatternPrizeLadder,
  ladderIsActive,
  openLadderStages,
  allLadderStagesClaimed,
  cloneLadderForNewRound,
  ladderForClient,
  defaultStageLabel,
  ladderFromLegacyRoom,
  stampLadderCustomShape,
  roomKeepsOwnShape,
} = require('./game/patternPrizeLadder');
const {
  applyBingoApprovalAwards,
  alignNightBoardRounds,
  nextNightRoundNumber,
  markCardDisqualifiedStages,
} = require('./game/applyPrizeLadderApproval');
const callState = require('./game/callState');

/** Host-facing bingo patterns; `blackout` incoming values normalize to `full_card`. */
const ALLOWED_BINGO_PATTERNS = new Set([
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
  'composite',
]);

function canonicalHostBingoPattern(pattern) {
  return pattern === 'blackout' ? 'full_card' : pattern;
}

// Song title cleaning — shared with client/src/utils/songTitleCleaner.ts
const { cleanSongTitle, cleanArtistName } = require('./songTitleCleaner');

// Database connection for persistent token storage
let db = null;
if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  db = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
  });
  routineServerLog('🗄️ Database connection initialized');
  playerAvatarStore.bindPlayerAvatarDb(db);
} else {
  routineServerLog('⚠️ No DATABASE_URL found - using file-based storage (not persistent on Railway)');
}

/** When MISSION_CRITICAL_LOGS=1 (or true), suppress routine logs; keep console.error and Spotify [SPOTIFY_429_DIAGNOSTIC]. */
function missionCriticalLogsOnly() {
  const v = process.env.MISSION_CRITICAL_LOGS;
  return v === '1' || String(v || '').toLowerCase() === 'true';
}

function routineServerLog(...args) {
  if (missionCriticalLogsOnly()) return;
  console.log(...args);
}

// Enhanced logging with production optimization
class Logger {
  constructor() {
    this.logCounts = new Map();
    this.isProduction = process.env.NODE_ENV === 'production';
    this.quietMode = process.env.QUIET_MODE === '1';
    this.resetInterval = setInterval(() => {
      this.logCounts.clear();
    }, 60000); // Reset counts every minute
  }

  throttle(key, maxPerMinute = 10) {
    const count = this.logCounts.get(key) || 0;
    if (count >= maxPerMinute) return false;
    this.logCounts.set(key, count + 1);
    return true;
  }

  // Production-safe logging methods
  log(message, throttleKey = null, maxPerMinute = 30) {
    if (this.quietMode || missionCriticalLogsOnly()) return;
    if (throttleKey && !this.throttle(throttleKey, maxPerMinute)) return;
    routineServerLog(message);
  }

  // Debug logs are suppressed in production unless explicitly enabled
  debug(message, throttleKey = null, maxPerMinute = 5) {
    if (missionCriticalLogsOnly()) return;
    if (this.isProduction && !process.env.DEBUG) return;
    if (throttleKey && !this.throttle(throttleKey, maxPerMinute)) return;
    routineServerLog(`[DEBUG] ${message}`);
  }

  // Info logs are throttled more aggressively in production
  info(message, throttleKey = null, maxPerMinute = 10) {
    if (missionCriticalLogsOnly()) return;
    const limit = this.isProduction ? Math.min(maxPerMinute, 5) : maxPerMinute;
    if (throttleKey && !this.throttle(throttleKey, limit)) return;
    routineServerLog(message);
  }

  warn(message, throttleKey = null, maxPerMinute = 10) {
    if (throttleKey && !this.throttle(throttleKey, maxPerMinute)) return;
    console.warn(message);
  }

  error(message, throttleKey = null, maxPerMinute = 10) {
    if (throttleKey && !this.throttle(throttleKey, maxPerMinute)) return;
    console.error(message);
  }
}

const logger = new Logger();
require('dotenv').config();

// Environment validation for critical variables
function validateEnvironment() {
  const requiredVars = {
    'SPOTIFY_CLIENT_ID': 'Spotify API client ID',
    'SPOTIFY_CLIENT_SECRET': 'Spotify API client secret',
    'SPOTIFY_REDIRECT_URI': 'Spotify OAuth redirect URI'
  };

  const missing = [];
  for (const [key, description] of Object.entries(requiredVars)) {
    if (!process.env[key]) {
      missing.push(`${key} (${description})`);
    }
  }

  if (missing.length > 0) {
    console.error('❌ CRITICAL: Missing required environment variables:');
    missing.forEach(var_ => console.error(`   - ${var_}`));
    console.error('\n📋 Set these in Railway dashboard or your .env file');
    console.error('🚫 Server cannot start without Spotify credentials');
    process.exit(1);
  }

  // Validate production-specific settings
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.CORS_ORIGINS) {
      console.warn('⚠️  WARNING: CORS_ORIGINS not set in production - this allows ALL origins');
      console.warn('   Set CORS_ORIGINS to your production domain for security');
    }
  }

  routineServerLog('✅ Environment validation passed');
}

// Validate environment before starting
validateEnvironment();
if (spotifyPipelineLog.isEnabled()) {
  routineServerLog(
    '📣 TEMPO_SPOTIFY_PIPELINE_LOG: ON — structured logs for host user → org credentials → tokens → Spotify (no secrets).'
  );
  if (spotifyPipelineLog.isWebApiLogEnabled()) {
    routineServerLog('📣 TEMPO_SPOTIFY_LOG_WEBAPI: ON — logs each api.spotify.com path + HTTP status (verbose).');
  }
}

const app = express();
// Logging verbosity
const VERBOSE = process.env.VERBOSE_LOGS === '1' || process.env.DEBUG === '1';
const QUIET_MODE = process.env.QUIET_MODE === '1'; // Reduce logging for production
/** Absolute ceiling for printable card exports (client soft-warns at 200). Override with PRINTABLE_CARDS_MAX. */
const PRINTABLE_CARDS_HARD_MAX = (() => {
  const n = Number(process.env.PRINTABLE_CARDS_MAX);
  return Number.isFinite(n) && n >= 1 ? Math.min(5000, Math.floor(n)) : 1000;
})();
const server = http.createServer(app);
const clientBuildPath = path.join(__dirname, '..', 'client', 'build');
const hasClientBuild = fs.existsSync(clientBuildPath);
routineServerLog('NODE_ENV:', process.env.NODE_ENV, 'Client build exists:', hasClientBuild, 'at', clientBuildPath);

// CORS configuration
const isProduction = process.env.NODE_ENV === 'production';
const allowedOriginsEnv = process.env.CORS_ORIGINS || '';

// Security fix: Only allow all CORS if explicitly set to '*'
const allowAllCors = allowedOriginsEnv === '*';

const allowedOrigins = allowedOriginsEnv && allowedOriginsEnv !== '*'
  ? allowedOriginsEnv.split(',').map(s => s.trim()).filter(Boolean)
  : ["http://127.0.0.1:7094", "http://localhost:7094", "http://127.0.0.1:3002", "http://localhost:3002"];

/** Same origin as publicAppOrigin() below — merged into CORS so production works when CORS_ORIGINS is unset. */
function getPublicAppOriginForCors() {
  const raw = (process.env.PUBLIC_APP_URL || process.env.CLIENT_APP_URL || '').trim();
  if (!raw) return '';
  let s = raw;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    return new URL(s).origin;
  } catch {
    return '';
  }
}

const publicAppOriginForCors = getPublicAppOriginForCors();

/** www ↔ apex twins so players on either host can POST (avatar paste, login, etc.). */
function expandCorsOriginAliases(origins) {
  const out = new Set();
  for (const raw of origins) {
    const o = String(raw || '').trim();
    if (!o) continue;
    out.add(o);
    try {
      const u = new URL(o);
      if (!u.protocol || !u.hostname) continue;
      const port = u.port ? `:${u.port}` : '';
      if (u.hostname.startsWith('www.')) {
        out.add(`${u.protocol}//${u.hostname.slice(4)}${port}`);
      } else if (u.hostname.includes('.')) {
        out.add(`${u.protocol}//www.${u.hostname}${port}`);
      }
    } catch {
      /* ignore bad origin */
    }
  }
  return [...out];
}

const corsAllowedOrigins = expandCorsOriginAliases(
  [...allowedOrigins, publicAppOriginForCors].filter(Boolean),
);

// Log CORS configuration for debugging
if (isProduction) {
  if (allowAllCors) {
    console.error(
      '🚨 SECURITY: CORS_ORIGINS=* in production — Socket.IO and HTTP allow all origins. Set CORS_ORIGINS to your app origin(s).',
    );
    routineServerLog('🔓 CORS: Allowing ALL origins (*)');
  } else {
    routineServerLog('🔒 CORS: Restricting to origins:', corsAllowedOrigins);
  }
}

const io = socketIo(server, {
  cors: {
    origin: allowAllCors ? '*' : corsAllowedOrigins,
    methods: ["GET", "POST"],
    credentials: true
  }
});

// Middleware — allow Synapse (and self) to embed this app in an iframe; rely on CSP, not X-Frame-Options
// (default helmet SAMEORIGIN blocks cross-origin parents even if CSP allows them).
const helmetCspDirectives = {
  ...helmet.contentSecurityPolicy.getDefaultDirectives(),
};
delete helmetCspDirectives['frame-ancestors'];
helmetCspDirectives.frameAncestors = ["'self'", 'https://synapse.liquidkourage.com'];

// YouTube IFrame API + embedded player (host playback for YouTube Music tracks)
// Apple MusicKit JS (host browser playback + authorize)
helmetCspDirectives['script-src'] = [
  ...(helmetCspDirectives['script-src'] || ["'self'"]),
  'https://www.youtube.com',
  'https://s.ytimg.com',
  'https://js-cdn.music.apple.com',
];
helmetCspDirectives['frame-src'] = [
  "'self'",
  'https://www.youtube.com',
  'https://www.youtube-nocookie.com',
  'https://authorize.music.apple.com',
  'https://music.apple.com',
];
helmetCspDirectives['connect-src'] = [
  ...(helmetCspDirectives['connect-src'] || ["'self'"]),
  'https://api.music.apple.com',
  'https://*.apple.com',
  'https://*.mzstatic.com',
];
helmetCspDirectives['media-src'] = [
  ...(helmetCspDirectives['media-src'] || ["'self'"]),
  'blob:',
  'https://*.apple.com',
  'https://*.mzstatic.com',
];
helmetCspDirectives['img-src'] = [
  ...(helmetCspDirectives['img-src'] || ["'self'"]),
  'https://i.ytimg.com',
  'https://yt3.ggpht.com',
  'https://*.mzstatic.com',
  // Venue / corporate branding: hosts paste arbitrary logo URLs in Admin
  'https:',
  'data:',
];

app.use(
  helmet({
    frameguard: false,
    // MusicKit JS authorize() hangs / returns Unauthorized if Referrer-Policy is no-referrer (Helmet default).
    // Forums: policy "origin" fixes Allow → token handoff.
    referrerPolicy: { policy: 'origin' },
    contentSecurityPolicy: {
      directives: helmetCspDirectives,
    },
  }),
);
app.use(compression());
// Per-request CORS so we can allow Origin when it matches this deployment's Host
// (e.g. https://tempomusicbingo.com hitting the same Railway service even if CORS_ORIGINS omitted it).
app.use((req, res, next) => {
  cors({
    origin(origin, callback) {
      if (allowAllCors) {
        return callback(null, true);
      }
      if (!origin || corsAllowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      try {
        const originUrl = new URL(origin);
        const reqHost = String(req.headers.host || '')
          .split(':')[0]
          .toLowerCase();
        const originHost = originUrl.hostname.toLowerCase();
        if (reqHost && originHost && (originHost === reqHost || `www.${originHost}` === reqHost || originHost === `www.${reqHost}`)) {
          return callback(null, true);
        }
      } catch {
        /* ignore */
      }
      console.warn(`🚫 CORS rejected Origin: ${origin} (Host: ${req.headers.host || ''})`);
      return callback(null, false);
    },
    credentials: true,
  })(req, res, next);
});
app.post(
  '/api/webhooks/stripe',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    try {
      await billingStore.handleStripeWebhook(db, req, res);
    } catch (e) {
      console.error('POST /api/webhooks/stripe:', e?.message || e);
      if (!res.headersSent) res.status(500).send('Webhook handler failed');
    }
  }
);

app.use(express.json({ limit: '8mb' }));
app.use(cookieParser());
app.use(express.static('public'));
venueLogoCache.registerVenueLogoRoutes(app);
playerAvatarStore.registerPlayerAvatarRoutes(app);

// Note: production static serving is registered after API routes below

// Game state management
const games = new Map();
const rooms = new Map();

const socketGate = createSocketGate({
  requireHost: (socket, room) => participantIdentity.requireHost(socket, room),
  getRoom: (roomId) => rooms.get(roomId),
});
/** Player tap / claim spam protection (per socket). */
const playerSocketRate = createTokenBucket({ capacity: 20, refillPerSec: 8 });
const bingoClaimRate = createTokenBucket({ capacity: 4, refillPerSec: 0.5 });

/** Debounced live_rooms writes (P0 #3 mid-show restart persistence). */
const liveRoomSnapshotTimers = new Map();
const LIVE_ROOM_SNAPSHOT_DEBOUNCE_MS = 250;

function scheduleLiveRoomSnapshot(roomId) {
  if (!db || !roomId) return;
  const existing = liveRoomSnapshotTimers.get(roomId);
  if (existing) clearTimeout(existing);
  const t = setTimeout(() => {
    liveRoomSnapshotTimers.delete(roomId);
    void flushLiveRoomSnapshot(roomId);
  }, LIVE_ROOM_SNAPSHOT_DEBOUNCE_MS);
  liveRoomSnapshotTimers.set(roomId, t);
}

async function flushLiveRoomSnapshot(roomId) {
  if (!db || !roomId) return;
  const room = rooms.get(roomId);
  if (!room || !shouldPersistLiveRoom(room)) return;
  const state = serializeLiveRoom(room);
  if (!state) return;
  await liveRoomsStore.upsertLiveRoom(db, roomId, state, {
    orgId: room.dbOrganizationId ?? room.organizationId ?? null,
    ownerUserId: room.ownerUserId ?? null,
    gameState: room.gameState,
  });
}

async function flushAllLiveRoomSnapshots() {
  if (!db) return;
  for (const [roomId, timer] of liveRoomSnapshotTimers.entries()) {
    clearTimeout(timer);
    liveRoomSnapshotTimers.delete(roomId);
    await flushLiveRoomSnapshot(roomId);
  }
  for (const roomId of rooms.keys()) {
    await flushLiveRoomSnapshot(roomId);
  }
}

async function deleteLiveRoomSnapshot(roomId) {
  if (!db || !roomId) return;
  const t = liveRoomSnapshotTimers.get(roomId);
  if (t) {
    clearTimeout(t);
    liveRoomSnapshotTimers.delete(roomId);
  }
  await liveRoomsStore.deleteLiveRoom(db, roomId);
}

async function tryRestoreRoomFromLiveSnapshot(roomId) {
  if (!db || !roomId || rooms.has(roomId)) return null;
  const row = await liveRoomsStore.loadLiveRoom(db, roomId);
  if (!row?.state) return null;
  const state = typeof row.state === 'string' ? JSON.parse(row.state) : row.state;
  const room = hydrateLiveRoom(state);
  if (!room) return null;
  rooms.set(roomId, room);
  try {
    await hydrateRoomSongRequests(room);
  } catch (_) {}
  routineServerLog(
    `♻️ Restored room ${roomId} from live_rooms (calls=${(room.calledSongIds || []).length}, state=${room.gameState}, needsHostResume=${!!room.needsHostResume})`,
  );
  return room;
}

async function hydrateLiveRoomsOnBoot() {
  if (!db) return 0;
  const rows = await liveRoomsStore.listRecentLiveRooms(db);
  let n = 0;
  for (const row of rows) {
    if (!row?.room_id || rooms.has(row.room_id)) continue;
    const state = typeof row.state === 'string' ? JSON.parse(row.state) : row.state;
    const room = hydrateLiveRoom(state);
    if (!room) continue;
    rooms.set(row.room_id, room);
    n += 1;
  }
  if (n > 0) {
    routineServerLog(`♻️ Hydrated ${n} live room snapshot(s) from Postgres (host must Resume playback)`);
  }
  return n;
}

/** organization_id -> Map(songId -> { title, artist }) — loaded from song_display_aliases. */
const songAliasCacheByOrg = new Map();
const songAliasOrgLoaded = new Set();

async function ensureRoomDbOrganizationId(room, socket) {
  if (!room) return null;
  if (room.dbOrganizationId != null) return room.dbOrganizationId;
  const uid = room.ownerUserId ?? socket?.hostUserId ?? null;
  if (uid == null || !db) return null;
  const orgId = await songAliasesStore.getOrganizationIdForUserId(db, Number(uid));
  if (orgId != null) room.dbOrganizationId = orgId;
  return room.dbOrganizationId ?? null;
}

function playerDataRoundTokenForRoom(room) {
  if (!room) return 'unknown';
  if (room.playerDataRoundToken) return room.playerDataRoundToken;
  const token = playersStore.buildRoundTokenFromRoom(room);
  room.playerDataRoundToken = token;
  return token;
}

function playerDataSessionContext(room, player) {
  return {
    clientId: player?.clientId,
    roomId: room?.id,
    roundToken: playerDataRoundTokenForRoom(room),
    displayName: player?.name,
    inPerson: player?.inPerson !== false,
    hostUserId: room?.ownerUserId ?? null,
    organizationId: room?.dbOrganizationId ?? null,
    socketId: player?.id,
    playerUserId: player?.playerUserId ?? null,
  };
}

function playerStatsContext(room, player) {
  return {
    roomId: room?.id,
    roundToken: playerDataRoundTokenForRoom(room),
    organizationId: room?.dbOrganizationId ?? null,
    displayName: player?.name,
  };
}

function resolvePlayerUserIdFromJoin(socket, data) {
  if (socket.playerUserId != null) return socket.playerUserId;
  const fromPayload =
    typeof data?.playerToken === 'string' && data.playerToken.trim()
      ? playerAuth.decodePlayerJwtPayload(data.playerToken.trim())
      : null;
  if (fromPayload?.userId != null) return fromPayload.userId;
  const fromHandshake = playerAuth.getPlayerSessionTokenFromHandshake(socket.handshake);
  if (fromHandshake) {
    const p = playerAuth.decodePlayerJwtPayload(fromHandshake);
    if (p?.userId != null) return p.userId;
  }
  return null;
}

async function persistPlayerDataCard(room, player, cardOrCards) {
  if (!db || !player?.clientId || !room?.id || !cardOrCards) return;
  const payload = playerBingoCards.cardPayloadForDb(cardOrCards);
  if (!payload) return;
  try {
    await playersStore.savePlayerSession(db, {
      ...playerDataSessionContext(room, player),
      card: payload,
    });
  } catch (e) {
    console.error('persistPlayerDataCard:', e?.message || e);
  }
}

function savedRoundCardOwnerKeys(playerId, player) {
  const keys = [];
  if (player?.clientId) keys.push(`client:${player.clientId}`);
  if (player?.playerUserId != null) keys.push(`user:${player.playerUserId}`);
  if (playerId) keys.push(`socket:${playerId}`);
  return keys;
}

function savedRoundCardIdentity(savedRoundId, songs, playOrder, freeSpace) {
  const songIds = (Array.isArray(songs) ? songs : [])
    .map((song) => (typeof song === 'string' ? song : song?.id))
    .filter(Boolean)
    .map(String);
  const orderIds = (Array.isArray(playOrder) ? playOrder : [])
    .map((song) => (typeof song === 'string' ? song : song?.id))
    .filter(Boolean)
    .map(String);
  if (!savedRoundId || songIds.length === 0) return null;
  return `${String(savedRoundId)}|free:${freeSpace ? 1 : 0}|songs:${songIds.join(',')}|order:${orderIds.join(',')}`;
}

function cacheSavedRoundPlayerCards(room, playerId, player, cards) {
  const roundKey = room?.activeSavedRoundCardKey;
  if (!roundKey || !cards?.length) return;
  if (!room.savedRoundCardsByKey) room.savedRoundCardsByKey = new Map();
  if (!room.savedRoundCardsByKey.has(roundKey)) {
    room.savedRoundCardsByKey.set(roundKey, new Map());
  }
  const roundCards = room.savedRoundCardsByKey.get(roundKey);
  for (const ownerKey of savedRoundCardOwnerKeys(playerId, player)) {
    roundCards.set(ownerKey, cards);
  }
}

function savedRoundCardsForPlayer(room, roundKey, playerId, player) {
  const roundCards = room?.savedRoundCardsByKey?.get(roundKey);
  if (!roundCards) return [];
  for (const ownerKey of savedRoundCardOwnerKeys(playerId, player)) {
    const cards = playerBingoCards.asBingoCardList(roundCards.get(ownerKey));
    if (cards.length) return cards;
  }
  return [];
}

/** Cards cached under a saved-round identity — reuse on prep hop / Start Game when pool still matches. */
function collectPreservedSavedRoundCards(room, roundKey) {
  const preserved = new Map();
  if (!room?.players || !roundKey) return preserved;
  for (const [playerId, player] of room.players.entries()) {
    if (!player || player.isHost || player.name === 'Display' || isDisplayConnectionPlayer(player)) {
      continue;
    }
    const priorCards = savedRoundCardsForPlayer(room, roundKey, playerId, player);
    if (
      priorCards.length &&
      priorCards.every((card) => bingoCardMatchesCurrentRoundPool(room, card))
    ) {
      preserved.set(playerId, priorCards);
    }
  }
  return preserved;
}

function storePlayerBingoCards(room, playerId, player, cardsOrCard, preferredCardId = null) {
  let list = playerBingoCards
    .asBingoCardList(cardsOrCard)
    .map((c) => playerBingoCards.ensureBingoCardIdentity(c, playerId));
  let repairedFreeSpace = false;
  if (resolveRoomUsesFreeSpace(room, list)) {
    list = list.map((c) => {
      if (bingoCardHasFreeCenter(c)) return c;
      repairedFreeSpace = true;
      return ensureBingoCardFreeCenter(c);
    });
  }
  if (!room.bingoCards) room.bingoCards = new Map();
  room.bingoCards.set(playerId, list);
  if (player) {
    player.bingoCards = list;
    // Keep the active/claimed card pointer (card 2/3 wins must not snap back to list[0]).
    const preferId = preferredCardId || player.bingoCard?.cardId || null;
    player.bingoCard =
      playerBingoCards.findBingoCardInList(list, preferId) || list[0] || null;
  }
  if (player?.clientId) {
    if (!room.clientCards) room.clientCards = new Map();
    room.clientCards.set(player.clientId, list);
  }
  cacheSavedRoundPlayerCards(room, playerId, player, list);
  if (repairedFreeSpace) {
    routineServerLog(`🆓 Repaired FREE center on card(s) for ${player?.name || playerId}`);
    void persistPlayerDataCard(room, player, list);
  }
  return list;
}

function emitBingoCardsToSocket(socketId, cardsOrCard, opts = {}) {
  const list = playerBingoCards
    .asBingoCardList(cardsOrCard)
    .map((c) => playerBingoCards.ensureBingoCardIdentity({ ...c, squares: c.squares }, socketId));
  const seated = opts.room?.players?.get(socketId);
  const maxCards = seated
    ? cardAllowanceForRoomPlayer(opts.room, seated)
    : playerBingoCards.normalizeMaxPlayerBingoCards(
        opts.maxCards ?? opts.room?.maxPlayerBingoCards,
        1,
      );
  io.to(socketId).emit('bingo-cards', {
    cards: list,
    maxCards,
    isNewCard: opts.isNewCard === true,
  });
  // Legacy single-card emit only when N=1 — avoids racing bingo-cards for multi-card players.
  if (list.length === 1 && list[0]) {
    io.to(socketId).emit('bingo-card', { ...list[0], isNewCard: opts.isNewCard === true });
  }
}

/** Push each seated player's current dealt cards (Start Game skip-regen path). */
function reemitAllPlayerBingoCards(room, { isNewCard = false } = {}) {
  if (!room?.players) return 0;
  let n = 0;
  for (const [playerId, player] of room.players.entries()) {
    if (!player || player.isHost || player.name === 'Display' || isDisplayConnectionPlayer(player)) {
      continue;
    }
    const have = resolveActivePlayerCards(room, player, playerId);
    if (!have.length) continue;
    emitBingoCardsToSocket(playerId, have, { isNewCard: !!isNewCard, room });
    n += 1;
  }
  return n;
}

function maxPlayerBingoCardsForRoom(room) {
  return playerBingoCards.normalizeMaxPlayerBingoCards(room?.maxPlayerBingoCards, 1);
}

const DEFAULT_MAX_SONG_REQUESTS_PER_PLAYER = 5;

function normalizeMaxSongRequestsPerPlayer(raw, fallback = DEFAULT_MAX_SONG_REQUESTS_PER_PLAYER) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(20, Math.max(1, n));
}

function maxSongRequestsPerPlayerForRoom(room) {
  return normalizeMaxSongRequestsPerPlayer(
    room?.maxSongRequestsPerPlayer,
    DEFAULT_MAX_SONG_REQUESTS_PER_PLAYER,
  );
}

function cardAllowanceForRoomPlayer(room, player) {
  return manualPlayerExtras.cardAllowanceForPlayer(room, player, maxPlayerBingoCardsForRoom(room));
}

function requestAllowanceForRoomPlayer(room, player) {
  return manualPlayerExtras.requestAllowanceForPlayer(
    room,
    player,
    maxSongRequestsPerPlayerForRoom(room),
  );
}

function socketIsRoomHost(room, socket) {
  if (!room || !socket) return false;
  return room.host === socket.id || room.players?.get(socket.id)?.isHost === true;
}

function emitPlayerRequestAllowances(roomId, room) {
  if (!room?.players) return;
  for (const [playerId, player] of room.players.entries()) {
    if (!player || player.isHost || isDisplayConnectionPlayer(player)) continue;
    io.to(playerId).emit('max-song-requests-per-player-updated', {
      maxRequests: requestAllowanceForRoomPlayer(room, player),
    });
  }
}

function hostExtrasPayload(room, player, heldCards) {
  const requestsUsed = countPlayerSongRequestsTowardCap(room, {
    clientId: typeof player?.clientId === 'string' ? player.clientId : '',
    playerName: player?.name || '',
  });
  return manualPlayerExtras.hostExtrasSummary(room, player, {
    heldCards,
    requestsUsed,
    cardCeiling: maxPlayerBingoCardsForRoom(room),
    requestCeiling: maxSongRequestsPerPlayerForRoom(room),
  });
}

/** Pending + approved count toward the per-player cap (rejected do not count). */
function countPlayerSongRequestsTowardCap(room, { clientId, playerName } = {}) {
  const list = Array.isArray(room?.songRequests) ? room.songRequests : [];
  const cid = typeof clientId === 'string' ? clientId.trim() : '';
  const name = typeof playerName === 'string' ? playerName.trim() : '';
  return list.filter((entry) => {
    if (!entry || (entry.status !== 'pending' && entry.status !== 'approved')) return false;
    const entryCid = typeof entry.clientId === 'string' ? entry.clientId.trim() : '';
    if (cid && entryCid) return entryCid === cid;
    if (!entryCid && name && entry.playerName === name) return true;
    return false;
  }).length;
}

function normalizeBingoWinPolicy(raw, fallback = 'any_round') {
  return raw === 'one_win' || raw === 'any_round' ? raw : fallback;
}

function bingoWinPolicyForRoom(room) {
  return normalizeBingoWinPolicy(room?.bingoWinPolicy, 'any_round');
}

/** One official prize per player inside the current round. Independent of the night-long one-win policy. */
function oneWinPerRoundForRoom(room) {
  return room?.oneWinPerRound === true;
}

async function recordPlayerDataJoin(room, player, preferences) {
  if (!db || !player?.clientId || !room?.id) return;
  try {
    await playersStore.recordPlayerJoin(db, {
      ...playerDataSessionContext(room, player),
      preferences,
    });
  } catch (e) {
    console.error('recordPlayerDataJoin:', e?.message || e);
  }
}

async function tryRestorePlayerCardFromDb(room, clientId) {
  if (!db || !clientId || !room?.id) return null;
  try {
    const session = await playersStore.loadPlayerSession(
      db,
      clientId,
      room.id,
      playerDataRoundTokenForRoom(room),
    );
    const list = playerBingoCards.asBingoCardList(session?.card);
    return list.length ? list : null;
  } catch (e) {
    console.error('tryRestorePlayerCardFromDb:', e?.message || e);
    return null;
  }
}

/** Re-bind stored card to the current socket and emit (refresh / sync-state / re-join). */
async function restoreAndEmitBingoCardForJoiner(room, socket, clientIdOpt) {
  if (!room || !socket) return false;
  const player = room.players.get(socket.id);
  if (!player || player.isHost || isDisplayConnectionPlayer(player)) return false;

  if (!room.bingoCards) room.bingoCards = new Map();
  const clientId = clientIdOpt || player.clientId;

  const bySocket = playerBingoCards.asBingoCardList(room.bingoCards.get(socket.id));
  if (bySocket.length) {
    if (!bySocket.every((c) => bingoCardMatchesCurrentRoundPool(room, c))) {
      routineServerLog(
        `🔄 Skipping stale in-memory card(s) for ${player.name} — songs not in current round pool (not deleted)`,
      );
    } else {
      storePlayerBingoCards(room, socket.id, player, bySocket);
      emitBingoCardsToSocket(socket.id, bySocket, { room });
      return true;
    }
  }

  if (clientId && room.clientCards && room.clientCards.has(clientId)) {
    const existingCards = playerBingoCards.asBingoCardList(room.clientCards.get(clientId));
    if (!existingCards.length || !existingCards.every((c) => bingoCardMatchesCurrentRoundPool(room, c))) {
      const stillLive = Array.from(room.bingoCards.values()).some((v) => {
        const list = playerBingoCards.asBingoCardList(v);
        return list.some((c) => existingCards.includes(c));
      });
      if (!stillLive) room.clientCards.delete(clientId);
      routineServerLog(
        `🔄 Dropped stale clientCards entry for ${player.name} — card songs not in current round pool`,
      );
    } else {
      for (const [pid, c] of room.bingoCards.entries()) {
        if (pid === socket.id) continue;
        const list = playerBingoCards.asBingoCardList(c);
        if (list.length && list[0] === existingCards[0]) {
          room.bingoCards.delete(pid);
        }
      }
      storePlayerBingoCards(room, socket.id, player, existingCards);
      emitBingoCardsToSocket(socket.id, existingCards, { room });
      void persistPlayerDataCard(room, player, existingCards);
      return true;
    }
  }

  if (room.activeSavedRoundCardKey) {
    const cached = savedRoundCardsForPlayer(
      room,
      room.activeSavedRoundCardKey,
      socket.id,
      player,
    );
    if (
      cached.length &&
      cached.every((c) => bingoCardMatchesCurrentRoundPool(room, c))
    ) {
      storePlayerBingoCards(room, socket.id, player, cached);
      emitBingoCardsToSocket(socket.id, cached, { isNewCard: false, room });
      void persistPlayerDataCard(room, player, cached);
      return true;
    }
  }

  if (clientId && db) {
    const dbCards = await tryRestorePlayerCardFromDb(room, clientId);
    if (dbCards) {
      if (!dbCards.every((c) => bingoCardMatchesCurrentRoundPool(room, c))) {
        routineServerLog(
          `🔄 Ignored stale DB card for ${player.name} — round token or pool mismatch`,
        );
      } else {
        storePlayerBingoCards(room, socket.id, player, dbCards);
        emitBingoCardsToSocket(socket.id, dbCards, { room });
        return true;
      }
    }
  }
  return false;
}

async function restoreOrDealBingoCardForJoiner(room, roomId, socket, clientIdOpt, opts = {}) {
  const { allowDeal = true } = opts;
  const player = room?.players?.get(socket.id);
  if (!player || player.isHost || player.name === 'Display') return false;

  rebindBingoCardsToActivePlayers(room);
  let bound = resolveActivePlayerCards(room, player, socket.id);
  if (bound.length) {
    storePlayerBingoCards(room, socket.id, player, bound);
    emitBingoCardsToSocket(socket.id, bound, { room });
    if (allowDeal && bound.length < cardAllowanceForRoomPlayer(room, player)) {
      await ensurePlayerCardsFilledToRoomMax(roomId, room, socket.id, player);
    }
    return true;
  }

  const restored = await restoreAndEmitBingoCardForJoiner(room, socket, clientIdOpt);
  if (restored) {
    if (allowDeal) {
      await ensurePlayerCardsFilledToRoomMax(roomId, room, socket.id, player);
    }
    return true;
  }
  if (!allowDeal) return false;

  const live =
    room.gameState === 'playing' || room.gameState === 'paused_for_verification';
  const hasPool =
    (Array.isArray(room.playlistSongs) && room.playlistSongs.length > 0) ||
    (Array.isArray(room.finalizedSongOrder) && room.finalizedSongOrder.length > 0) ||
    (Array.isArray(room.oneBySeventyFivePool) && room.oneBySeventyFivePool.length > 0) ||
    (Array.isArray(room.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5) ||
    (Array.isArray(room.playlists) && room.playlists.length > 0) ||
    (Array.isArray(room.finalizedPlaylists) && room.finalizedPlaylists.length > 0);

  if (!live || !hasPool) return false;

  routineServerLog(`🎲 Dealing card(s) after failed restore for ${player.name}`);
  const card = await generateBingoCardForPlayer(roomId, socket.id, { fillToMax: true });
  return !!card;
}

function findPriorPlayerByClientId(room, clientId, excludeSocketId) {
  if (!room?.players || !clientId) return null;
  for (const [pid, p] of room.players.entries()) {
    if (pid === excludeSocketId || !p || p.isHost) continue;
    if (p.clientId === clientId) return p;
  }
  return null;
}

function snapshotPlayerByClientId(room, clientId) {
  const list = room?.snapshotPlayersByClientId;
  if (!clientId || !Array.isArray(list)) return null;
  return list.find((player) => player && player.clientId === clientId) || null;
}

async function clearPlayerDataForRoom(roomId) {
  if (!db || !roomId) return;
  try {
    await playersStore.clearRoomSessions(db, roomId);
  } catch (e) {
    console.error('clearPlayerDataForRoom:', e?.message || e);
  }
}

async function ensureSongAliasCacheForOrg(orgId) {
  if (orgId == null) return;
  if (songAliasOrgLoaded.has(orgId)) return;
  const map = new Map();
  if (db) {
    try {
      const rows = await songAliasesStore.listAliasesForOrganization(db, orgId);
      for (const row of rows) {
        map.set(row.songId, { title: row.title, artist: row.artist });
      }
    } catch (e) {
      console.error('ensureSongAliasCacheForOrg:', e?.message || e);
    }
  }
  songAliasCacheByOrg.set(orgId, map);
  songAliasOrgLoaded.add(orgId);
}

function getSongAliasForOrg(orgId, songId) {
  if (orgId == null || !songId) return null;
  const map = songAliasCacheByOrg.get(orgId);
  const a = map?.get(songId);
  if (!a || typeof a !== 'object') return null;
  const title = a.title != null ? String(a.title).trim() : '';
  const artist = a.artist != null ? String(a.artist).trim() : '';
  if (!title || !artist) return null;
  return { title, artist };
}

function setSongAliasInOrgCache(orgId, songId, title, artist) {
  if (orgId == null) return;
  if (!songAliasCacheByOrg.has(orgId)) songAliasCacheByOrg.set(orgId, new Map());
  songAliasCacheByOrg.get(orgId).set(songId, { title, artist });
  songAliasOrgLoaded.add(orgId);
}

function deleteSongAliasFromOrgCache(orgId, songId) {
  songAliasCacheByOrg.get(orgId)?.delete(songId);
}

function songAliasDisplayFields(songId, fallbackName, fallbackArtist, orgId) {
  const alias = getSongAliasForOrg(orgId, songId);
  if (alias) {
    return {
      customSongName: alias.title,
      customArtistName: cleanArtistName(alias.artist || ''),
    };
  }
  return {
    customSongName: cleanSongTitle(fallbackName || ''),
    customArtistName: undefined,
  };
}

/** Walk every dealt copy, including multi-card lists and the saved-round cache. */
function forEachDealtCardInRoom(room, fn) {
  playerBingoCards.forEachBingoCardInRoomMaps(room, fn);
  if (!room?.savedRoundCardsByKey) return;
  for (const roundCards of room.savedRoundCardsByKey.values()) {
    for (const value of roundCards.values()) {
      for (const card of playerBingoCards.asBingoCardList(value)) fn(card);
    }
  }
}

/**
 * Apply a title change to every card in the org's live rooms, then push those
 * cards back to the phones. The map value is a list, so walking only
 * `card.squares` skipped every card after the first.
 */
function applySongAliasOnAllCards(orgId, songId, applySquare) {
  const roomsTouched = [];
  for (const room of rooms.values()) {
    if (room.dbOrganizationId !== orgId) continue;
    let touched = false;
    forEachDealtCardInRoom(room, (card) => {
      if (!card?.squares) return;
      for (const sq of card.squares) {
        if (!sq || sq.songId !== songId) continue;
        applySquare(sq);
        touched = true;
      }
    });
    if (touched) roomsTouched.push(room);
  }
  for (const room of roomsTouched) {
    reemitAllPlayerBingoCards(room, { isNewCard: false });
    if (!room.players) continue;
    for (const [playerId, player] of room.players.entries()) {
      const cards = playerBingoCards.asBingoCardList(
        room.bingoCards?.get(playerId) || player?.bingoCards || player?.bingoCard,
      );
      const hasSong = cards.some((card) =>
        (card?.squares || []).some((sq) => sq && sq.songId === songId),
      );
      if (hasSong) void persistPlayerDataCard(room, player, cards);
    }
  }
}

function patchSongAliasOnAllCards(orgId, songId, title, artist) {
  const artistName = cleanArtistName(artist || '');
  applySongAliasOnAllCards(orgId, songId, (sq) => {
    sq.customSongName = title;
    sq.customArtistName = artistName;
  });
}

function clearSongAliasOnAllCards(orgId, songId) {
  applySongAliasOnAllCards(orgId, songId, (sq) => {
    sq.customSongName = cleanSongTitle(sq.songName || '');
    delete sq.customArtistName;
  });
}

function emitSongAliasEventToOrg(orgId, eventName, payload) {
  for (const [roomId, room] of rooms.entries()) {
    if (room.dbOrganizationId !== orgId) continue;
    io.to(roomId).emit(eventName, payload);
  }
}

function findRoomForHostSocket(socket, roomIdHint) {
  if (roomIdHint && rooms.has(roomIdHint)) {
    const room = rooms.get(roomIdHint);
    if (room && room.host === socket.id) return { roomId: roomIdHint, room };
  }
  for (const [roomId, room] of rooms.entries()) {
    if (room.host === socket.id) return { roomId, room };
  }
  return null;
}

async function pushSongAliasesToHostSocket(socket, room) {
  const orgId = await ensureRoomDbOrganizationId(room, socket);
  if (orgId == null) {
    socket.emit('all-song-aliases-response', {});
    return;
  }
  await ensureSongAliasCacheForOrg(orgId);
  const map = songAliasCacheByOrg.get(orgId);
  const record = {};
  if (map) {
    for (const [songId, alias] of map.entries()) {
      record[songId] = alias;
    }
  }
  socket.emit('all-song-aliases-response', record);
}
const PREQUEUE_WINDOW_DEFAULT = 10;
// Utility: count non-host players in a room
function getNonHostPlayerCount(room) {
  if (!room) return 0;
  let count = 0;
  for (const player of room.players.values()) {
    // Exclude host and display connections from the visible player count
    const isDisplay = typeof player.name === 'string' && /display/i.test(player.name);
    if (!player.isHost && !isDisplay) count++;
  }
  return count;
}

function isDisplayConnectionPlayer(player) {
  return typeof player?.name === 'string' && /display/i.test(player.name);
}

/** Host + projector only — never broadcast pool/order payloads to player phones. */
function emitToHostAndDisplays(roomId, room, event, payload) {
  const targets = new Set();
  if (room?.host) targets.add(room.host);
  if (room?.players) {
    for (const [sid, player] of room.players) {
      if (!player) continue;
      if (player.isHost || isDisplayConnectionPlayer(player)) targets.add(sid);
    }
  }
  for (const sid of targets) {
    io.to(sid).emit(event, payload);
  }
}

function emitToHostOnly(roomId, room, event, payload) {
  const targets = new Set();
  if (room?.host) targets.add(room.host);
  if (room?.players) {
    for (const [sid, player] of room.players) {
      if (player?.isHost) targets.add(sid);
    }
  }
  for (const sid of targets) {
    io.to(sid).emit(event, payload);
  }
}

function rememberRoomTip(room, payload) {
  if (!room || !payload?.id) return;
  if (!Array.isArray(room.tipActivity)) room.tipActivity = [];
  const idx = room.tipActivity.findIndex((row) => row && row.id === payload.id);
  if (idx >= 0) {
    room.tipActivity[idx] = payload;
    return;
  }
  room.tipActivity.unshift(payload);
  if (room.tipActivity.length > 100) room.tipActivity.length = 100;
}

function roomIdForTipRoom(room) {
  if (!room) return '';
  if (typeof room.id === 'string' && room.id.trim()) return room.id.trim();
  for (const [id, candidate] of rooms) {
    if (candidate === room) return String(id);
  }
  return '';
}

async function refreshRoomTipRaised(room) {
  if (!room) return 0;
  const roomId = roomIdForTipRoom(room);
  if (!db || room.dbOrganizationId == null || !roomId) {
    if (!Number.isFinite(room.tipRaisedCents)) room.tipRaisedCents = 0;
    return room.tipRaisedCents;
  }
  try {
    room.tipRaisedCents = await tipsStore.sumHostTipsRaised(db, {
      organizationId: room.dbOrganizationId,
      roomId,
    });
  } catch (e) {
    console.warn('[tips] raised total:', e?.message || e);
    if (!Number.isFinite(room.tipRaisedCents)) room.tipRaisedCents = 0;
  }
  return room.tipRaisedCents;
}

function emitRoomTipJar(roomId, room) {
  if (!roomId || !room) return;
  io.to(String(roomId)).emit('tip-jar', { tipJar: tipJarForRoom(room) });
}

function emitPlayerTipThanks(room, payload) {
  if (!room?.players || !payload) return;
  const clientId = typeof payload.playerId === 'string' ? payload.playerId.trim() : '';
  const name = typeof payload.playerName === 'string' ? payload.playerName.trim().toLowerCase() : '';
  let target = null;
  if (clientId) {
    for (const [sid, player] of room.players) {
      if (!player || player.isHost || isDisplayConnectionPlayer(player)) continue;
      if (player.clientId === clientId) {
        target = sid;
        break;
      }
    }
  }
  if (!target && name) {
    const matches = [];
    for (const [sid, player] of room.players) {
      if (!player || player.isHost || isDisplayConnectionPlayer(player)) continue;
      if (String(player.name || '').trim().toLowerCase() === name) matches.push(sid);
    }
    if (matches.length === 1) target = matches[0];
  }
  if (!target) return;
  const cents = Number(payload.amountCents);
  const dollars = Number.isFinite(cents) && cents > 0 ? `$${(cents / 100).toFixed(2)}` : '';
  io.to(target).emit('player-tip-thanks', {
    amountCents: Number.isFinite(cents) && cents > 0 ? cents : null,
    message: dollars ? `Thank you for the ${dollars} tip.` : 'Thank you for the tip.',
  });
}

async function noteConfirmedRoomTip(roomId, room, payload) {
  if (!room || !payload) return;
  rememberRoomTip(room, payload);
  emitToHostOnly(String(roomId), room, 'host-tip-received', payload);
  if (roomFeatureFlags.isActive(room, 'tip-night')) emitPlayerTipThanks(room, payload);
  if (tipsStore.tipCountsTowardGoal(payload)) {
    await refreshRoomTipRaised(room);
    emitRoomTipJar(roomId, room);
  }
}

const tipOpenNotifyAt = new Map();
function shouldAcceptTipOpen(roomId, playerKey, rail) {
  const key = `${roomId}|${playerKey}|${rail}`;
  const now = Date.now();
  const prev = tipOpenNotifyAt.get(key) || 0;
  if (now - prev < 20000) return false;
  tipOpenNotifyAt.set(key, now);
  return true;
}

/** Stripe tip webhook → player thank-you + quiet host toast (not projector). */
billingStore.setHostTipNotifier((tip) => {
  if (!tip?.room_id) return;
  const room = rooms.get(String(tip.room_id));
  if (!room) return;
  const payload = tipsStore.hostTipPublicPayload(tip);
  if (!payload) return;
  void noteConfirmedRoomTip(String(tip.room_id), room, payload);
});

/** True for host / projector seats — may receive call identity, pool order, roster fan-out. */
function isStaffRoomSocket(room, socketId) {
  if (!room || !socketId) return false;
  if (room.host === socketId) return true;
  const player = room.players?.get(socketId);
  if (!player) return false;
  return !!(player.isHost || isDisplayConnectionPlayer(player));
}

/** Emit to non-host, non-display players only. */
function emitToPlayersOnly(roomId, room, event, payload) {
  if (!room?.players) return;
  for (const [sid, player] of room.players) {
    if (!player || player.isHost || isDisplayConnectionPlayer(player)) continue;
    if (event === 'room-state' && payload && typeof payload === 'object') {
      io.to(sid).emit(event, {
        ...payload,
        maxSongRequestsPerPlayer: requestAllowanceForRoomPlayer(room, player),
      });
      continue;
    }
    io.to(sid).emit(event, payload);
  }
}

/** Full room-state → host/display; call-safe subset → player phones. */
function emitRoomStateSplit(roomId, room, fullPayload) {
  emitToHostAndDisplays(roomId, room, 'room-state', fullPayload);
  emitToPlayersOnly(roomId, room, 'room-state', roomStateSafeForPlayers(fullPayload));
}

/** Projector/host theater only — never emit to player phones (asymmetric clients). */
function emitSnippetBumped(roomId, room, songIndex, startMs) {
  const idx = typeof songIndex === 'number' && songIndex >= 0 ? songIndex : 0;
  emitToHostAndDisplays(roomId, room, 'snippet-bumped', {
    roomId,
    songIndex: idx,
    callNumber: idx + 1,
    startMs: typeof startMs === 'number' && Number.isFinite(startMs) ? startMs : null,
    at: Date.now(),
  });
}

/** Playlist rows safe for the whole room (no embedded track lists). */
function playlistsPublicSummary(playlists) {
  if (!Array.isArray(playlists)) return [];
  return playlists.map((p) => ({
    id: p?.id,
    name: typeof p?.name === 'string' ? p.name : '',
    catalog: p?.catalog === true,
    youtubeMusic: p?.youtubeMusic === true,
    appleMusic: p?.appleMusic === true,
  }));
}

/**
 * mix-finalized: players/display get a summary; host socket gets the full songList.
 * (Room-wide songList was console-logged on player devices and enabled pool cheating.)
 */
function emitMixFinalized(roomId, room, hostSocket, playlists, songList) {
  const summary = {
    playlists: playlistsPublicSummary(playlists),
    poolLayout: room?.poolLayout === 'columns' ? 'columns' : 'one_list',
  };
  io.to(roomId).emit('mix-finalized', summary);
  if (hostSocket) {
    hostSocket.emit('mix-finalized', {
      playlists,
      songList: Array.isArray(songList) ? songList : [],
    });
  } else {
    emitToHostAndDisplays(roomId, room, 'mix-finalized', {
      playlists,
      songList: Array.isArray(songList) ? songList : [],
    });
  }
}

/** Keep in-memory live rounds when the host tab closes/refreshes — do not wipe playback/display state. */
function shouldRetainRoomAfterHostDisconnect(room) {
  if (!room) return false;
  const gs = room.gameState;
  if (
    gs === 'playing' ||
    gs === 'paused_for_verification' ||
    gs === 'paused' ||
    gs === 'round_complete'
  ) {
    return true;
  }
  const called = Array.isArray(room.calledSongIds) ? room.calledSongIds.length : 0;
  if (called > 0) return true;
  if (room.mixFinalized && room.bingoCards && room.bingoCards.size > 0) return true;
  if (
    room.mixFinalized &&
    Array.isArray(room.playlistSongs) &&
    room.playlistSongs.length > 0
  ) {
    return true;
  }
  return false;
}

/**
 * Grace period before removing a setup-state room after its host disconnects.
 * Covers host page refreshes, Spotify OAuth redirects, and normal navigation —
 * deleting immediately wiped round/playlist setup and recreated the room empty.
 */
const HOST_DISCONNECT_ROOM_GRACE_MS = 10 * 60 * 1000;
/** Keep the host seat through a short socket blip so a wifi flicker cannot hand the room away. */
const HOST_RECLAIM_GRACE_MS = 15 * 1000;
/** roomId -> timeout handle for pending delayed cleanup. */
const pendingRoomCleanupTimers = new Map();
/** roomId -> timeout that clears room.host after HOST_RECLAIM_GRACE_MS. */
const pendingHostClearTimers = new Map();

function cancelPendingHostClear(roomId) {
  const t = pendingHostClearTimers.get(roomId);
  if (!t) return;
  clearTimeout(t);
  pendingHostClearTimers.delete(roomId);
}

function scheduleHostReclaimGrace(roomId, socketId) {
  cancelPendingHostClear(roomId);
  const t = setTimeout(() => {
    pendingHostClearTimers.delete(roomId);
    const live = rooms.get(roomId);
    if (!live || live.host !== socketId) return;
    const sock = io.sockets.sockets.get(socketId);
    if (sock && sock.connected) return;
    live.host = null;
    routineServerLog(
      `Host grace elapsed for room ${roomId}; host seat cleared until a host reconnects`,
    );
  }, HOST_RECLAIM_GRACE_MS);
  pendingHostClearTimers.set(roomId, t);
}

function cancelPendingRoomCleanup(roomId, reason) {
  const t = pendingRoomCleanupTimers.get(roomId);
  if (!t) return;
  clearTimeout(t);
  pendingRoomCleanupTimers.delete(roomId);
  routineServerLog(`Cancelled pending cleanup for room ${roomId}${reason ? ` (${reason})` : ''}`);
}

async function hydrateRoomSongRequests(room) {
  if (!room?.id) return;
  try {
    room.songRequests = await roomSongRequestsStore.loadRequests(db, room.id);
  } catch (error) {
    console.error('hydrateRoomSongRequests failed:', error?.message || error);
    if (!Array.isArray(room.songRequests)) room.songRequests = [];
  }
}

function persistRoomSongRequests(room) {
  if (!room?.id || !db) return;
  const requests = Array.isArray(room.songRequests) ? room.songRequests : [];
  void roomSongRequestsStore.saveRequests(db, room.id, requests).catch((error) => {
    console.error('persistRoomSongRequests failed:', error?.message || error);
  });
}

/** Append/update durable request log (independent of room queue clears). */
function archiveSongRequest(room, request) {
  if (!db || !room || !request) return;
  void songRequestArchive.recordSongRequestReceived(db, room, request).catch((error) => {
    console.error('archiveSongRequest failed:', error?.message || error);
  });
}

function clearPersistedRoomSongRequests(roomId) {
  if (!roomId || !db) return;
  void roomSongRequestsStore.clearRequests(db, roomId).catch((error) => {
    console.error('clearPersistedRoomSongRequests failed:', error?.message || error);
  });
}

function scheduleRoomCleanupAfterHostDisconnect(roomId) {
  const existing = pendingRoomCleanupTimers.get(roomId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    pendingRoomCleanupTimers.delete(roomId);
    const room = rooms.get(roomId);
    if (!room) return;
    const hostSocket = room.host ? io.sockets.sockets.get(room.host) : null;
    if (hostSocket && hostSocket.connected) return; // host returned
    if (virtualPlayers.roomHasSeatedHumans(room)) return; // a real player is still here
    const hostReturned = [...room.players.values()].some((player) => player?.isHost);
    if (hostReturned) return;
    virtualPlayers.removeVirtualPlayers(room);
    void finalizeOrgEventForRoom(room);
    rooms.delete(roomId);
    clearPersistedRoomSongRequests(roomId);
    routineServerLog(`Removed abandoned room after grace period: ${roomId}`);
  }, HOST_DISCONNECT_ROOM_GRACE_MS);
  if (typeof timer.unref === 'function') timer.unref();
  pendingRoomCleanupTimers.set(roomId, timer);
  routineServerLog(
    `Host disconnected from room ${roomId}; retaining setup state for ${Math.round(
      HOST_DISCONNECT_ROOM_GRACE_MS / 60000,
    )} min pending host return`,
  );
}

const DISPLAY_PRESENCE_STALE_MS = 25000;

function buildDisplayPresencePayload(room) {
  const p = room?.displayPresence;
  const lastSeenAt = typeof p?.lastSeenAt === 'number' ? p.lastSeenAt : null;
  const connected = !!(p?.connected && p?.socketId);
  const ageMs = lastSeenAt != null ? Date.now() - lastSeenAt : null;
  return {
    connected,
    lastSeenAt,
    ageMs,
    stale: connected && ageMs != null && ageMs > DISPLAY_PRESENCE_STALE_MS,
  };
}

function touchDisplayPresence(room, socketId) {
  if (!room.displayPresence) {
    room.displayPresence = { socketId: null, connected: false, lastSeenAt: null };
  }
  room.displayPresence.socketId = socketId;
  room.displayPresence.connected = true;
  room.displayPresence.lastSeenAt = Date.now();
}

function clearDisplayPresenceIfSocket(room, socketId) {
  if (!room?.displayPresence || room.displayPresence.socketId !== socketId) return;
  room.displayPresence.connected = false;
  room.displayPresence.socketId = null;
}

function emitDisplayPresence(roomId, room) {
  io.to(roomId).emit('display-presence', buildDisplayPresencePayload(room));
}

/**
 * Re-play the current pool index without advancing (host bump → new snippet start).
 * Spotify: prefer seek/resume on the current track (no transfer + 800ms settle).
 * Returns a real success/failure for the host toast.
 */
async function replayCurrentSnippet(roomId, deviceId) {
  const room = rooms.get(roomId);
  if (!room || !Array.isArray(room.playlistSongs) || !room.playlistSongs.length) {
    return { ok: false, error: 'not_playing' };
  }
  const bumpable =
    room.gameState === 'playing' ||
    room.gameState === 'paused_for_verification' ||
    room.gameState === 'paused';
  if (!bumpable) {
    return { ok: false, error: 'not_playing' };
  }
  const idx = typeof room.currentSongIndex === 'number' ? room.currentSongIndex : -1;
  if (idx < 0 || idx >= room.playlistSongs.length) {
    return { ok: false, error: 'no_current' };
  }
  const song = room.playlistSongs[idx];
  if (!song?.id) {
    return { ok: false, error: 'no_current' };
  }

  // Lift bingo/host pause so the new clip can run; invalidate in-flight bingo pause.
  if (room.gameState !== 'playing') {
    room._bingoPauseGen = (room._bingoPauseGen || 0) + 1;
    room.gameState = 'playing';
  }
  room.snippetPausedElapsedMs = null;
  room.snippetPausedAtMs = null;

  clearRoomTimer(roomId);
  clearPlaybackWatcher(roomId);
  const dev = deviceId || room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id || '';

  // Host-browser (YouTube / Apple): emit new start — no Spotify round-trips.
  if (songUsesHostBrowserPlayback(song)) {
    const result = await playSongAtIndex(roomId, dev, idx, { bump: true });
    if (result?.ok) return { ok: true, songIndex: idx, startMs: result.startMs };
    return { ok: false, error: result?.error || 'playback_failed', songIndex: idx };
  }

  // Spotify: seek-first when already on this track; fall back to a lean startPlayback.
  try {
    let sp = null;
    try {
      sp = spotifyFor(roomId);
    } catch {
      /* ignore */
    }
    if (sp && sp.isQuarantined()) {
      return { ok: false, error: 'spotify_quarantined', songIndex: idx };
    }

    let targetDeviceId = dev;
    if (!targetDeviceId) {
      return { ok: false, error: 'no_device', songIndex: idx };
    }
    targetDeviceId = await resolveRoomSpotifyPlaybackDeviceId(roomId, room, targetDeviceId, null);
    if (spotifyDevices.isVenueSpotifyJamMode(room) && !spotifyDevices.isSpotifyJamDeviceId(targetDeviceId)) {
      io.to(roomId).emit('playback-error', {
        message:
          'Venue Jam mode is on but no Jam session was found. Start Jam on the venue speaker, refresh devices in Connection, then try again.',
        type: 'jam_not_found',
      });
      return { ok: false, error: 'jam_not_found', songIndex: idx };
    }
    room.selectedDeviceId = targetDeviceId;

    const startMs = computeBumpSnippetStartMs(room, song, {
      avoidMs: room.currentSongStartMs,
      contextLabel: 'bump-spotify',
    });
    routineServerLog(
      `🔁 Bump snippet start → ${startMs}ms (${Math.floor(startMs / 1000)}s) for ${song.name}`,
    );

    const sameTrack = room.currentSong?.id === song.id;
    const t0 = Date.now();
    if (sameTrack && sp) {
      try {
        await sp.resumePlayback(targetDeviceId);
      } catch (resumeErr) {
        routineServerLog(`⚠️ Bump resume before seek: ${resumeErr?.message || resumeErr}`);
      }
      await sp.seekToPosition(startMs, targetDeviceId);
      routineServerLog(`✅ Bump seek completed in ${Date.now() - t0}ms (same track)`);
    } else if (sp) {
      // Lean restart: no transfer retries, no 800ms volume settle. Never bind@0 after audible Early.
      await sp.startPlayback(targetDeviceId, [`spotify:track:${song.id}`], startMs, songSpotifyPlaybackOptions(song, {
        allowBindAtZero: false,
      }));
      consumeSpotifyCountrySwap(roomId, room, sp);
      routineServerLog(`✅ Bump startPlayback completed in ${Date.now() - t0}ms`);
    } else {
      return { ok: false, error: 'no_spotify', songIndex: idx };
    }

    callState.setCurrentSong(room, song);
    room.currentSongStartMs = startMs;
    room.songStartAtMs = Date.now();
    emitSongPlayingToRoom(roomId, room, song, idx);
    sendPlayerCardUpdates(roomId, true);
    startSimpleProgression(roomId, targetDeviceId, room.snippetLength);
    emitSnippetBumped(roomId, room, idx, startMs);
    io.to(roomId).emit('game-resumed', { reason: 'Host bumped clip' });
    return { ok: true, songIndex: idx, startMs };
  } catch (e) {
    routineServerLog(`⚠️ Fast bump failed (${e?.message || e}) — trying full playSongAtIndex`);
    const result = await playSongAtIndex(roomId, dev, idx, {
      bump: true,
      skipStabilization: true,
    });
    if (result?.ok) {
      io.to(roomId).emit('game-resumed', { reason: 'Host bumped clip' });
      return { ok: true, songIndex: idx, startMs: result.startMs };
    }
    return {
      ok: false,
      error: result?.error || e?.message || 'playback_failed',
      songIndex: idx,
    };
  }
}

/** Mark current song as called (pool + display) without advancing playback. */
function markCurrentSongPlayed(roomId) {
  const room = rooms.get(roomId);
  if (!room?.currentSong?.id) return { ok: false, error: 'no_current' };
  const songId = room.currentSong.id;
  const added = callState.appendCalledSongId(room, songId);
  syncRoomStateAfterSongStart(roomId, room);
  sendPlayerCardUpdates(roomId, true);
  const songMeta = clientSongMetaFromPlaylistSong(
    room.playlistSongs?.find((s) => s.id === songId),
    room.dbOrganizationId ?? null,
  );
  emitToHostAndDisplays(roomId, room, 'song-marked-played', {
    songId,
    added,
    calledCount: room.calledSongIds.length,
    songName: songMeta?.name ?? room.currentSong.name,
    artistName: songMeta?.artist ?? room.currentSong.artist,
  });
  scheduleLiveRoomSnapshot(roomId);
  return {
    ok: true,
    added,
    songId,
    songName: songMeta?.name ?? room.currentSong.name,
    artistName: songMeta?.artist ?? room.currentSong.artist,
  };
}

/** Record call in pool + push song-playing/room-state before Spotify transport (display must not depend on playback succeeding). */
function markNextSongCalledAndNotify(roomId, room, song, songIndex) {
  if (!roomId || !room || !song?.id) return;
  if (typeof songIndex === 'number' && songIndex >= 0) {
    room.currentSongIndex = songIndex;
  }
  callState.setCurrentSong(room, {
    ...song,
    youtubeMusic: songUsesYoutubePlayback(song),
    appleMusic: songUsesApplePlayback(song),
  });
  try {
    const r = rooms.get(roomId);
    if (r) r.songStartAtMs = Date.now();
  } catch {}
  syncCalledSongIdsFromPlaybackIndex(room);
  emitSongPlayingToRoom(roomId, room, song, songIndex);
  syncRoomStateAfterSongStart(roomId, room);
  sendPlayerCardUpdates(roomId, true);
  syncEventStatsForRoom(room);
  scheduleLiveRoomSnapshot(roomId);
}

/**
 * Play-order calls 1…(index+1) from shuffled playlistSongs — complete prefix, no gaps.
 * Keeps calledSongIds aligned with currentSongIndex for host pool + projector.
 */
function syncCalledSongIdsFromPlaybackIndex(room) {
  if (!room) return [];
  const idx =
    typeof room.currentSongIndex === 'number' && room.currentSongIndex >= 0
      ? room.currentSongIndex
      : -1;
  const songs = room.playlistSongs;
  if (
    idx >= 0 &&
    Array.isArray(songs) &&
    songs.length > 0 &&
    (room.gameState === 'playing' || room.gameState === 'paused_for_verification')
  ) {
    const prefix = songs.slice(0, idx + 1).map((s) => s?.id).filter(Boolean);
    callState.setCalledSongIds(room, prefix);
    noteVirtualPlayersHeardCalls(room);
    return [...prefix];
  }
  const existing = Array.isArray(room.calledSongIds) ? room.calledSongIds.filter(Boolean) : [];
  callState.setCalledSongIds(room, existing);
  noteVirtualPlayersHeardCalls(room);
  return [...existing];
}

function roomCanDealVirtualCards(room) {
  const five =
    Array.isArray(room?.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5;
  const one = Array.isArray(room?.oneBySeventyFivePool) && room.oneBySeventyFivePool.length >= 24;
  const flat = Array.isArray(room?.playlistSongs) && room.playlistSongs.length >= 24;
  return five || one || flat;
}

function noteVirtualPlayersHeardCalls(room) {
  if (!room || virtualPlayers.countVirtualPlayers(room) === 0) return;
  const roomId = roomIdForTipRoom(room);
  if (!roomId) return;
  virtualPlayers.scheduleMarksForCalledSongs(room, {
    validate: validateBingoForPattern,
    onCardsChanged: () => sendPlayerCardUpdates(roomId, true),
    claimBingo: (claim) => {
      try {
        submitPlayerBingoClaim(
          { id: claim.playerId, emit() {} },
          {
            roomId,
            cardId: claim.cardId,
            markedPositions: claim.markedPositions,
          },
        );
      } catch (error) {
        console.error('virtual bingo claim:', error?.message || error);
      }
    },
  });
}

function dropVirtualBingoClaims(room, roomId, removedIds) {
  const gone = new Set(removedIds);
  if (!gone.size || !Array.isArray(room?.bingoVerificationQueue)) return;
  const headId = room.bingoVerificationQueue[0]?.verificationData?.playerId;
  room.bingoVerificationQueue = room.bingoVerificationQueue.filter(
    (item) => !gone.has(item?.verificationData?.playerId),
  );
  if (!gone.has(headId)) return;
  if (room.bingoVerificationQueue.length > 0) {
    emitBingoVerificationToHosts(io, room, roomId, room.bingoVerificationQueue[0].verificationData);
    return;
  }
  room.bingoVerificationQueue = [];
  if (room.gameState === 'paused_for_verification') {
    resumeGameAfterVerificationQueueEmpty(roomId, room, 'Virtual players removed');
    return;
  }
  io.to(roomId).emit('bingo-verification-cleared', { reason: 'virtual_players_removed' });
}

function tryAcquireSongAdvance(room, { retrying = false } = {}) {
  if (!room) return false;
  if (retrying) return true;
  if (room._advanceInFlight) {
    routineServerLog('⏭️ Song advance already in flight — skipping duplicate');
    return false;
  }
  room._advanceInFlight = true;
  return true;
}

function releaseSongAdvance(room) {
  if (room) room._advanceInFlight = false;
}

async function advancePlaybackFromWatchdog(roomId, deviceId) {
  if (!roomStillPlaying(roomId)) return;
  const room = rooms.get(roomId);
  if (room?.simpleProgressionActive) {
    await playNextSongSimple(roomId, deviceId);
  } else {
    await playNextSong(roomId, deviceId);
  }
}

/** Host skip / manual advance — must stay on simple progression path during live shows. */
async function advanceToNextSongInRoom(roomId, deviceId, options = {}) {
  const room = rooms.get(roomId);
  if (!room) return;
  const dev = deviceId || room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id || '';
  if (room.simpleProgressionActive) {
    await playNextSongSimple(roomId, dev, options);
  } else {
    await playNextSong(roomId, dev);
  }
}

/** Non-host roster for host UI (in-person vs online/remote join). */
function buildRoomPlayersRoster(room) {
  if (!room?.players) return [];
  const roster = [];
  for (const [playerId, p] of room.players) {
    if (!p || p.isHost || isDisplayConnectionPlayer(p)) continue;
    roster.push({
      playerId,
      playerName: p.name,
      inPerson: p.inPerson !== false,
      isVirtual: virtualPlayers.isVirtualPlayer(p),
      avatar: typeof p.avatar === 'string' ? p.avatar : '',
    });
  }
  return roster;
}

/**
 * Drop a superseded host seat entirely. Demoting with isHost=false left the host
 * visible as a normal player (roster + bingo cards).
 */
function removeSupersededHostSeat(room, oldSocketId, reason) {
  if (!room?.players || !oldSocketId) return false;
  const op = room.players.get(oldSocketId);
  if (!op) return false;
  if (op.participantId) {
    participantIdentity.unbindParticipantSocket(room, op.participantId, oldSocketId);
  }
  room.players.delete(oldSocketId);
  routineServerLog(
    `Removed superseded host seat ${op.name || '?'} (${oldSocketId})${reason ? `: ${reason}` : ''}`,
  );
  return true;
}

function normalizePlayerAvatarFromJoin(data, accountAvatar) {
  const fromAccount = playerAvatarStore.sanitizeAvatarValue(accountAvatar);
  if (fromAccount) return fromAccount;
  const fromPrefs =
    data?.playerPreferences && typeof data.playerPreferences === 'object'
      ? playerAvatarStore.sanitizeAvatarValue(data.playerPreferences.avatar)
      : '';
  if (fromPrefs) return fromPrefs;
  return playerAvatarStore.sanitizeAvatarValue(data?.avatar || data?.playerAvatar || '');
}

/** Prefer same-origin mirrored path when join/prefs still carry a remote https URL. */
async function resolvePlayerAvatarValue(raw) {
  const sanitized = playerAvatarStore.sanitizeAvatarValue(raw);
  if (!sanitized) return '';
  if (playerAvatarStore.isPresetAvatar(sanitized) || playerAvatarStore.isLocalAvatarPath(sanitized)) {
    return sanitized;
  }
  if (/^https?:\/\//i.test(sanitized)) {
    try {
      return (await playerAvatarStore.mirrorRemoteUrl(sanitized)) || sanitized;
    } catch (e) {
      console.warn('resolvePlayerAvatarValue mirror failed:', e?.message || e);
      return sanitized;
    }
  }
  return sanitized;
}

function emitRoomPlayersRosterToHosts(roomId, room) {
  const players = buildRoomPlayersRoster(room);
  const payload = { players };
  let sent = 0;
  for (const [pid, p] of room.players) {
    if (!p?.isHost) continue;
    const hostSocket = io.sockets.sockets.get(pid);
    if (hostSocket) {
      hostSocket.emit('room-players-roster', payload);
      sent++;
    }
  }
  if (sent === 0 && room.host) {
    const fallback = io.sockets.sockets.get(room.host);
    if (fallback) fallback.emit('room-players-roster', payload);
  }
}

async function refreshPlayerAchievementCache(player) {
  if (!player) return [];
  if (player.playerUserId == null || !db) {
    player.achievements = [];
    return [];
  }
  try {
    const rows = await playerAccountsStore.syncAchievementsFromStats(db, player.playerUserId);
    player.achievements = playerAchievements.compactPublicRows(rows);
  } catch (e) {
    console.warn('refreshPlayerAchievementCache:', e?.message || e);
    if (!Array.isArray(player.achievements)) player.achievements = [];
  }
  return player.achievements;
}

function hostPlayerCardEmitPayload(room, playerId, cardsOrCard, playedSongs) {
  const player = room.players.get(playerId);
  const cards = playerBingoCards.asBingoCardList(cardsOrCard);
    const achievements = Array.isArray(player?.achievements) ? player.achievements : [];
  return {
    playerName: player?.name || 'Unknown',
    clientId: typeof player?.clientId === 'string' ? player.clientId : '',
    avatar: typeof player?.avatar === 'string' ? player.avatar : '',
    card: cards[0] || null,
    cards,
    playedSongs,
    inPerson: player?.inPerson !== false,
    ...hostExtrasPayload(room, player, cards.length),
    ...(achievements.length ? { achievements } : {}),
  };
}

/** Played-song ids for host player-card legitimacy colors — aligned with playback index + current call. */
function playedSongIdsForHostPlayerCards(room) {
  const played = syncCalledSongIdsFromPlaybackIndex(room);
  if (room?.currentSong?.id && !played.includes(room.currentSong.id)) {
    played.push(room.currentSong.id);
  }
  return played;
}

// Token storage file path
const TOKEN_FILE = path.join(__dirname, 'spotify_tokens.json');
// Device storage file path
const DEVICE_FILE = path.join(__dirname, 'spotify_device.json');

// Load tokens from environment variables or file
function loadTokens() {
  try {
    // First try environment variables (for Railway deployment persistence)
    if (process.env.SPOTIFY_ACCESS_TOKEN && process.env.SPOTIFY_REFRESH_TOKEN) {
      routineServerLog('🌍 Loaded Spotify tokens from environment variables');
      return {
        accessToken: process.env.SPOTIFY_ACCESS_TOKEN,
        refreshToken: process.env.SPOTIFY_REFRESH_TOKEN,
        expiresIn: 3600 // Default 1 hour, will be refreshed automatically
      };
    }
    
    // Fallback to file (for local development)
    if (fs.existsSync(TOKEN_FILE)) {
      const tokenData = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
      routineServerLog('📁 Loaded Spotify tokens from file');
      return tokenData;
    }
  } catch (error) {
    console.error('❌ Error loading tokens:', error);
  }
  return null;
}

// Save tokens to file and log environment variable instructions
function saveTokens(tokens) {
  try {
    // Save to file (for local development)
    fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokens, null, 2), 'utf8');
    logger.debug('💾 Saved Spotify tokens to file', 'save-tokens');
    
    // Log environment variable instructions for Railway deployment
    routineServerLog('🚀 To persist Spotify tokens across Railway deployments, set these environment variables:');
    routineServerLog(`   SPOTIFY_ACCESS_TOKEN=${tokens.accessToken}`);
    routineServerLog(`   SPOTIFY_REFRESH_TOKEN=${tokens.refreshToken}`);
    routineServerLog('   Add these in your Railway project settings under "Variables"');
    
  } catch (error) {
    console.error('❌ Error saving tokens to file:', error);
  }
}

// Load saved device from file (legacy single file, no host user)
function loadSavedDevice() {
  try {
    if (fs.existsSync(DEVICE_FILE)) {
      const deviceData = JSON.parse(fs.readFileSync(DEVICE_FILE, 'utf8'));
      logger.debug('📁 Loaded saved device:', deviceData.name, 'load-device');
      return deviceData;
    }
  } catch (error) {
    console.error('❌ Error loading device from file:', error);
  }
  return null;
}

function deviceFileForUserId(uid) {
  if (uid == null || !Number.isFinite(Number(uid))) return DEVICE_FILE;
  return path.join(__dirname, `spotify_device_user_${Number(uid)}.json`);
}

function loadSavedDeviceForUser(uid) {
  try {
    const file = deviceFileForUserId(uid);
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (error) {
    console.error('❌ Error loading device for user:', error);
  }
  return null;
}

/** Prefer host-owned room's saved device (per Spotify account). */
function loadSavedDeviceForRoom(roomId) {
  const room = rooms.get(roomId);
  const uid = room?.ownerUserId;
  if (uid != null && Number.isFinite(Number(uid))) {
    const d = loadSavedDeviceForUser(Number(uid));
    if (d) return d;
  }
  return loadSavedDevice();
}

// Save device to file
function saveDevice(device) {
  try {
    fs.writeFileSync(DEVICE_FILE, JSON.stringify(device, null, 2), 'utf8');
    routineServerLog('💾 Saved device to file:', device.name);
  } catch (error) {
    console.error('❌ Error saving device to file:', error);
  }
}

function saveDeviceForUser(uid, device) {
  try {
    const file = deviceFileForUserId(uid);
    fs.writeFileSync(file, JSON.stringify(device, null, 2), 'utf8');
    routineServerLog(`💾 Saved device for host user ${uid}:`, device.name);
  } catch (error) {
    console.error('❌ Error saving device for user:', error);
  }
}

// Timer management — snippet advance via playbackTimers registry (#9)
function clearRoomTimer(roomId) {
  const hadLegacy = roomTimers.has(roomId);
  if (hadLegacy) {
    clearTimeout(roomTimers.get(roomId));
    roomTimers.delete(roomId);
  }
  const cleared = playbackTimers.clear(roomId, 'snippetAdvance');
  if (hadLegacy || cleared) {
    if (VERBOSE) {
      const room = rooms.get(roomId);
      routineServerLog(`🔍 TIMER CLEARED - Room: ${roomId}`);
      routineServerLog(`🔍 Current Song: ${room?.currentSong?.name} by ${room?.currentSong?.artist}`);
    }
    routineServerLog(`⏰ Cleared timer for room: ${roomId}`);
  }
}

function setRoomTimer(roomId, callback, delay) {
  clearRoomTimer(roomId);
  const room = rooms.get(roomId);
  const seq = room?.callSequence || 0;
  const actualDelay = delay;
  playbackTimers.schedule(
    roomId,
    'snippetAdvance',
    actualDelay,
    () => {
      if (VERBOSE) {
        const r = rooms.get(roomId);
        routineServerLog(
          `🔍 TIMER FIRED - Room: ${roomId}, GameState: ${r?.gameState}, Index: ${r?.currentSongIndex}`,
        );
      }
      if (!roomStillPlaying(roomId)) {
        if (VERBOSE) routineServerLog(`🔍 Timer callback skipped — room ${roomId} no longer playing`);
        return;
      }
      callback();
    },
    { callSequence: seq, getRoom: (id) => rooms.get(id), requirePlaying: true },
  );
  routineServerLog(`⏰ Set timer for room ${roomId}: ${actualDelay}ms (${actualDelay / 1000}s)`);
}

// Play song at specific index without changing the index.
// Returns { ok, error?, startMs? } so bump/undo can report real success.
async function playSongAtIndex(roomId, deviceId, songIndex, options = {}) {
  routineServerLog(`🎵 Playing song at index ${songIndex} for room:`, roomId);
  const room = rooms.get(roomId);
  if (!room || !room.playlistSongs) {
    routineServerLog('❌ Cannot play song: Room missing or no playlist songs');
    return { ok: false, error: 'no_playlist' };
  }
  const bump = options?.bump === true;
  const skipStabilization = options?.skipStabilization === true || bump;
  if (room.gameState !== 'playing') {
    if (!bump) {
      routineServerLog('❌ Cannot play song: Room not in playing state or no playlist songs');
      return { ok: false, error: 'not_playing' };
    }
    // Bump may lift pause; allow play once state is playing.
    if (
      room.gameState !== 'paused_for_verification' &&
      room.gameState !== 'paused'
    ) {
      return { ok: false, error: 'not_playing' };
    }
    room.gameState = 'playing';
  }

  try {
    const song = room.playlistSongs[songIndex];
    if (!song?.id) {
      return { ok: false, error: 'no_current' };
    }
    routineServerLog(`🎵 Playing song ${songIndex + 1}/${room.playlistSongs.length}: ${song.name} by ${song.artist}`);

    if (songUsesHostBrowserPlayback(song) || roomSimulatesSpotifyPlayback(room)) {
      const sim = roomSimulatesSpotifyPlayback(room);
      const startMs = bump
        ? computeBumpSnippetStartMs(room, song, {
            avoidMs: room.currentSongStartMs,
            contextLabel: sim
              ? 'bump-sim'
              : songUsesApplePlayback(song)
                ? 'bump-apple'
                : 'bump-youtube',
          })
        : sim
          ? computeSpotifySnippetRandomStartMs(room, song, 'playSongAtIndex sim')
          : computeSnippetRandomStartMs(room, song);
      room.currentSongStartMs = startMs;
      if (bump) {
        routineServerLog(`🔁 Bump snippet start → ${startMs}ms (${Math.floor(startMs / 1000)}s) for ${song.name}`);
      }
      callState.setCurrentSong(room, {
        ...song,
        youtubeMusic: songUsesYoutubePlayback(song),
        appleMusic: songUsesApplePlayback(song),
      });
      try {
        const r = rooms.get(roomId);
        if (r) r.songStartAtMs = Date.now();
      } catch {}
      emitSongPlayingToRoom(roomId, room, song, songIndex);
      sendPlayerCardUpdates(roomId, true);
      routineServerLog(
        sim
          ? `🧪 Simulated snippet (no Connect): ${song.name}`
          : `✅ ${songUsesApplePlayback(song) ? 'Apple Music' : 'YouTube'} snippet (host browser): ${song.name}`,
      );
      const saved = loadSavedDeviceForRoom(roomId);
      const dev = deviceId || (saved && saved.id) || '';
      startSimpleProgression(roomId, dev, room.snippetLength);
      if (bump) emitSnippetBumped(roomId, room, songIndex, startMs);
      return { ok: true, startMs };
    }

    // STRICT device control: use provided device or saved device only
    let targetDeviceId = deviceId;
    if (!targetDeviceId) {
      const savedDevice = loadSavedDeviceForRoom(roomId);
      if (savedDevice) {
        targetDeviceId = savedDevice.id;
        routineServerLog(`🎵 Using saved device for song: ${savedDevice.name}`);
      }
    }
    if (!targetDeviceId) {
      console.error('❌ Strict mode: no locked device available for playback');
      io.to(roomId).emit('playback-error', { message: 'Locked device not available. Open Spotify on your chosen device or reselect in Host.' });
      return { ok: false, error: 'no_device' };
    }

    targetDeviceId = await resolveRoomSpotifyPlaybackDeviceId(roomId, room, targetDeviceId, null);
    if (spotifyDevices.isVenueSpotifyJamMode(room) && !spotifyDevices.isSpotifyJamDeviceId(targetDeviceId)) {
      io.to(roomId).emit('playback-error', {
        message:
          'Venue Jam mode is on but no Jam session was found. Start Jam on the venue speaker, refresh devices in Connection, then try again.',
        type: 'jam_not_found',
      });
      return { ok: false, error: 'jam_not_found' };
    }
    room.selectedDeviceId = targetDeviceId;

    // Do not transfer(play=false) before URI play — that primes Windows Connect paused/empty.
    // play({ device_id }) asserts the locked device; transfer only when device actually changes (playNextSong).
    routineServerLog(`🎵 Starting playback on device: ${targetDeviceId}`);

    let startMs = 0;
    try {
      const startTime = Date.now();
      routineServerLog(`🎵 Starting playback at ${startTime} - Song: ${song.name} by ${song.artist}`);
      startMs = bump
        ? computeBumpSnippetStartMs(room, song, {
            avoidMs: room.currentSongStartMs,
            contextLabel: 'bump-spotify',
          })
        : computeSpotifySnippetRandomStartMs(room, song, 'playSongAtIndex');
      if (bump) {
        routineServerLog(`🔁 Bump snippet start → ${startMs}ms (${Math.floor(startMs / 1000)}s) for ${song.name}`);
      }
      room.currentSongIndex = songIndex;
      room.currentSongStartMs = startMs;
      const spStarted = spotifyFor(roomId);
      await spStarted.startPlayback(targetDeviceId, [`spotify:track:${song.id}`], startMs, songSpotifyPlaybackOptions(song, {
        allowBindAtZero: false,
      }));
      consumeSpotifyCountrySwap(roomId, room, spStarted);
      try {
        await spotifyFor(roomId).setRepeatState('track', targetDeviceId);
      } catch (repeatErr) {
        if (isSpotifyRateLimitOrQuarantineError(repeatErr, spotifyFor(roomId))) throw repeatErr;
      }
      const endTime = Date.now();
      routineServerLog(`✅ Successfully started playback on device: ${targetDeviceId} (took ${endTime - startTime}ms)`);
    } catch (playbackError) {
      console.error('❌ Error starting playback:', playbackError);
      console.error('❌ Playback error in strict mode:', playbackError?.body?.error?.message || playbackError?.message || playbackError);
      const errorMsg = playbackError?.body?.error?.message || playbackError?.message || '';
      const spErr = spotifyFor(roomId);
      clearRoomTimer(roomId);
      if (isSpotifyRateLimitOrQuarantineError(playbackError, spErr)) {
        lockRoomSpotifyPlayback(roomId, room, 'play_at_index_429', spErr);
        return { ok: false, error: 'spotify_quarantined' };
      }
      if (isSpotifyTransient5xx(playbackError) || playbackError?.code === 'spotify_not_playing') {
        room.currentSongIndex = songIndex;
        if (startMs > 0) room.currentSongStartMs = startMs;
        holdSpotifyCallUntilConfirmed(roomId, room, targetDeviceId, {
          reason: 'spotify_hold',
          message: isSpotifyTransient5xx(playbackError)
            ? 'Spotify is unavailable — holding this call until the speaker confirms.'
            : 'Waiting for the locked speaker to confirm this track. The round clock is paused.',
          pauseSpeaker: true,
        });
        return { ok: false, error: 'spotify_hold', soft: true };
      }
      if (/restriction/i.test(errorMsg) || playbackError?.body?.error?.status === 403) {
        io.to(roomId).emit('playback-error', { 
          message: `Playback failed: ${errorMsg}`,
          type: 'restriction',
          suggestions: [
            'Ensure you have Spotify Premium (required for remote control)',
            'Open Spotify on the target device and press play once',
            'Prefer Spotify Web Player if the Windows app stays silent',
            'Refresh devices in Connection and lock the working one',
          ]
        });
      } else {
        io.to(roomId).emit('playback-error', { message: 'Playback failed on locked device. Ensure it is online and try again.' });
      }
      return { ok: false, error: errorMsg || 'playback_failed' };
    }

    callState.setCurrentSong(room, song);
    try {
      const r = rooms.get(roomId);
      if (r) {
        r.currentSongStartMs = startMs;
        r.songStartAtMs = Date.now();
      }
    } catch {}

    emitSongPlayingToRoom(roomId, room, song, songIndex);

    // Send real-time player card updates to host
    sendPlayerCardUpdates(roomId, true); // Immediate update on game start

    routineServerLog(`✅ Playing song in room ${roomId}: ${song.name} by ${song.artist} on device ${targetDeviceId}`);

    // Use simplified progression system
    startSimpleProgression(roomId, targetDeviceId, room.snippetLength);
    if (bump) emitSnippetBumped(roomId, room, songIndex, startMs);
    return { ok: true, startMs };
  } catch (error) {
    console.error('❌ Error playing song at index:', error);
    const live = rooms.get(roomId);
    const sp = live ? spotifyFor(roomId) : null;
    if (live && isSpotifyRateLimitOrQuarantineError(error, sp)) {
      lockRoomSpotifyPlayback(roomId, live, 'play_at_index_429', sp);
      return { ok: false, error: 'spotify_quarantined' };
    }
    // Same index again — never step the board forward because a bump or jump failed.
    if (live && (roomStillPlaying(roomId) || bump)) {
      live.currentSongIndex = songIndex;
      holdSpotifyCallUntilConfirmed(roomId, live, deviceId, {
        reason: 'spotify_hold',
        message: 'Waiting for the locked speaker to confirm this track. The round clock is paused.',
        pauseSpeaker: isSpotifyTransient5xx(error),
      });
    }
    return { ok: false, error: error?.message || 'playback_failed' };
  }
}

function parseUserIdFromSpotifyOrgKey(organizationId) {
  if (typeof organizationId !== 'string' || !organizationId.startsWith('user_')) return null;
  const id = parseInt(organizationId.slice(5), 10);
  return Number.isFinite(id) ? id : null;
}

// Multi-Tenant Spotify Manager
class MultiTenantSpotifyManager {
  constructor() {
    this.orgServices = new Map();
    this.orgTokens = new Map();
    this.defaultOrg = 'DEFAULT';
  }

  /** Drop cached SpotifyService when tenant credentials change (call after primeTenantSpotifyCredentials). */
  invalidateUserService(uid) {
    if (uid == null) return;
    const key = `user_${uid}`;
    this.orgServices.delete(key);
  }

  /** Drop all cached SpotifyService instances (platform client id/secret rotated). Tokens stay loaded. */
  invalidateAllServices() {
    this.orgServices.clear();
  }
  
  getService(organizationId = this.defaultOrg) {
    if (!this.orgServices.has(organizationId)) {
      const uid = parseUserIdFromSpotifyOrgKey(organizationId);
      let credentialOverride;
      if (uid != null) {
        const o = organizationsStore.getCredentialOptionsForUser(uid);
        if (o !== undefined) credentialOverride = o;
      }
      const credDesc =
        credentialOverride === undefined
          ? 'unprimed_map_uses_env'
          : credentialOverride === null
            ? 'primed_no_org_row_uses_env'
            : 'organizations_table_client';
      const platformSpotifyCredentials = require('./platformSpotifyCredentials');
      const newClientPrefix =
        credentialOverride && credentialOverride.clientId
          ? spotifyPipelineLog.clientIdPrefix(credentialOverride.clientId)
          : spotifyPipelineLog.clientIdPrefix(platformSpotifyCredentials.getEffectiveClientId());
      if (spotifyPipelineLog.isEnabled()) {
        spotifyPipelineLog.log('spotify_service_constructed', {
          organization_id: organizationId,
          host_user_id: uid != null ? String(uid) : 'n/a',
          credential_path: credDesc,
          client_id_prefix: newClientPrefix,
        });
      }
      const service = new SpotifyService(credentialOverride);
      if (typeof service.setMeterHostUserId === 'function') {
        service.setMeterHostUserId(uid);
      }
      service.setNonEssentialBlockedChecker(() => orgHasAnyLiveRoom(organizationId));
      service.setOnQuarantineApplied(() => {
        lockAllLiveRoomsForSpotifyOrg(organizationId, 'spotify_429_quarantine');
      });
      this.orgServices.set(organizationId, service);
      // Tokens are applied via setTokens() after OAuth, or ensureOrgTokensLoaded() from DB.
      // Do NOT call async loadOrgTokens here without await (would store a Promise in orgTokens).
    }
    const service = this.orgServices.get(organizationId);
    if (service && typeof service.setNonEssentialBlockedChecker === 'function') {
      service.setNonEssentialBlockedChecker(() => orgHasAnyLiveRoom(organizationId));
    }
    if (service && typeof service.setOnQuarantineApplied === 'function') {
      service.setOnQuarantineApplied(() => {
        lockAllLiveRoomsForSpotifyOrg(organizationId, 'spotify_429_quarantine');
      });
    }
    // After invalidateUserService, the new SpotifyService has no tokens even though orgTokens may still hold them.
    const tok = this.orgTokens.get(organizationId);
    if (tok && tok.accessToken && (!service.accessToken || !service.refreshToken)) {
      if (spotifyPipelineLog.isEnabled()) {
        spotifyPipelineLog.log('spotify_service_rehydrate_tokens', {
          organization_id: organizationId,
          has_access_token: '1',
          has_refresh_token: tok.refreshToken ? '1' : '0',
        });
      }
      service.setTokens(tok.accessToken, tok.refreshToken);
    }
    return service;
  }

  /**
   * Ensure in-memory tokens exist for this org (e.g. after server restart). Loads from DB if needed.
   * Clears corrupted entries (e.g. a Promise mistakenly stored by old getService).
   */
  async ensureOrgTokensLoaded(organizationId = this.defaultOrg) {
    let tok = this.orgTokens.get(organizationId);
    if (tok && typeof tok.then === 'function') {
      this.orgTokens.delete(organizationId);
      tok = undefined;
    }
    if (tok && tok.accessToken) {
      if (spotifyPipelineLog.isEnabled()) {
        spotifyPipelineLog.log('org_tokens_in_memory', { organization_id: organizationId, source: 'cache' });
      }
      return true;
    }
    if (spotifyPipelineLog.isEnabled()) {
      spotifyPipelineLog.log('org_tokens_load_start', { organization_id: organizationId, source: 'db_or_env' });
    }
    const loaded = await this.loadOrgTokens(organizationId);
    if (!loaded || !loaded.accessToken) {
      if (spotifyPipelineLog.isEnabled()) {
        spotifyPipelineLog.log('org_tokens_load_miss', { organization_id: organizationId });
      }
      return false;
    }
    if (spotifyPipelineLog.isEnabled()) {
      spotifyPipelineLog.log('org_tokens_load_ok', {
        organization_id: organizationId,
        has_refresh: loaded.refreshToken ? '1' : '0',
      });
    }
    await this.setTokens(organizationId, loaded);
    return true;
  }
  
  getTokens(organizationId = this.defaultOrg) {
    return this.orgTokens.get(organizationId);
  }

  /** Org keys that currently have an access token (for failsafe / bulk clear). */
  getOrganizationIdsWithStoredTokens() {
    const out = [];
    for (const [k, v] of this.orgTokens.entries()) {
      if (v && v.accessToken) out.push(k);
    }
    return out;
  }
  
  async setTokens(organizationId, tokens) {
    this.orgTokens.set(organizationId, tokens);
    if (spotifyPipelineLog.isEnabled()) {
      spotifyPipelineLog.log('org_tokens_set', {
        organization_id: organizationId,
        has_access_token: tokens && tokens.accessToken ? '1' : '0',
        has_refresh_token: tokens && tokens.refreshToken ? '1' : '0',
        persist: 'db',
      });
    }
    const service = this.getService(organizationId);
    service.setTokens(tokens.accessToken, tokens.refreshToken);
    await this.saveOrgTokens(organizationId, tokens);
  }
  
  async loadOrgTokens(organizationId) {
    try {
      // Try database first (persistent across deployments)
      const dbTokens = await loadTokensFromDatabase(organizationId);
      if (dbTokens) {
        return dbTokens;
      }
      
      // Fallback to environment variables (for backward compatibility)
      const envPrefix = organizationId === this.defaultOrg ? '' : `ORG_${organizationId}_`;
      const accessToken = process.env[`${envPrefix}SPOTIFY_ACCESS_TOKEN`];
      const refreshToken = process.env[`${envPrefix}SPOTIFY_REFRESH_TOKEN`];
      
      if (accessToken && refreshToken) {
        routineServerLog(`🌍 Loaded Spotify tokens for ${organizationId} from environment variables`);
        const tokens = {
          accessToken,
          refreshToken,
          expiresIn: 3600
        };
        
        // Migrate to database for future persistence
        await saveTokensToDatabase(organizationId, tokens);
        routineServerLog(`🔄 Migrated ${organizationId} tokens to database`);
        
        return tokens;
      }
      
      // Fallback to file (for local development)
      const tokenFile = organizationId === this.defaultOrg ? 
        TOKEN_FILE : 
        path.join(__dirname, `spotify_tokens_${organizationId.toLowerCase()}.json`);
        
      if (fs.existsSync(tokenFile)) {
        const tokenData = JSON.parse(fs.readFileSync(tokenFile, 'utf8'));
        routineServerLog(`📁 Loaded Spotify tokens for ${organizationId} from file`);
        
        // Migrate to database for future persistence
        await saveTokensToDatabase(organizationId, tokenData);
        routineServerLog(`🔄 Migrated ${organizationId} tokens from file to database`);
        
        return tokenData;
      }
    } catch (error) {
      console.error(`❌ Error loading tokens for ${organizationId}:`, error);
    }
    return null;
  }
  
  async saveOrgTokens(organizationId, tokens) {
    try {
      // Save to database (persistent across deployments)
      const dbSaved = await saveTokensToDatabase(organizationId, tokens);
      
      if (dbSaved) {
        routineServerLog(`✅ Tokens for ${organizationId} saved to database - will persist across deployments`);
      } else {
        // Fallback to file (for local development)
        const tokenFile = organizationId === this.defaultOrg ? 
          TOKEN_FILE : 
          path.join(__dirname, `spotify_tokens_${organizationId.toLowerCase()}.json`);
          
        fs.writeFileSync(tokenFile, JSON.stringify(tokens, null, 2), 'utf8');
        routineServerLog(`📁 Tokens for ${organizationId} saved to file (local development only)`);
      }
      
    } catch (error) {
      console.error(`❌ Error saving tokens for ${organizationId}:`, error);
    }
  }
  
  async clearOrgTokens(organizationId) {
    this.orgTokens.delete(organizationId);
    this.orgServices.delete(organizationId);
    
    // Remove from database
    const dbDeleted = await deleteTokensFromDatabase(organizationId);
    
    if (!dbDeleted) {
      // Fallback: Remove token file
      try {
        const tokenFile = organizationId === this.defaultOrg ? 
          TOKEN_FILE : 
          path.join(__dirname, `spotify_tokens_${organizationId.toLowerCase()}.json`);
          
        if (fs.existsSync(tokenFile)) {
          fs.unlinkSync(tokenFile);
          routineServerLog(`✅ Removed token file for ${organizationId}`);
        }
      } catch (error) {
        console.error(`❌ Error removing token file for ${organizationId}:`, error);
      }
    }
  }
}

// Database functions for persistent token storage
async function initializeDatabase() {
  if (!db) return false;
  
  try {
    // Create spotify_tokens table if it doesn't exist
    await db.query(`
      CREATE TABLE IF NOT EXISTS spotify_tokens (
        organization_id VARCHAR(50) PRIMARY KEY,
        access_token TEXT NOT NULL,
        refresh_token TEXT NOT NULL,
        expires_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await usersStore.ensureUsersTable(db);
    await usersStore.ensureHostAllowlistTable(db);
    await organizationsStore.ensureOrganizationsTable(db);
    const platformSpotifyCredentials = require('./platformSpotifyCredentials');
    await platformSpotifyCredentials.ensureTable(db);
    await platformSpotifyCredentials.refreshFromDb(db);
    await billingStore.ensureBillingTables(db);
    await tipsStore.ensureHostTipsTable(db);
    await songAliasesStore.ensureSongAliasesTable(db);
    await hostRoomPrepStore.ensureHostRoomPrepTable(db);
    await orgHostSharedAssetsStore.ensureOrgHostSharedAssetsTable(db);
    await roomSongRequestsStore.ensureRoomSongRequestsTable(db);
    await songRequestArchive.ensureSongRequestArchiveTable(db);
    await hostPreferencesStore.ensureHostPreferencesTable(db);
    await playersStore.ensurePlayerTables(db);
    await playerAccountsStore.ensurePlayerAccountTables(db);
    await playerAvatarStore.ensureAvatarBlobTable(db);
    await liveRoomsStore.ensureLiveRoomsTable(db);
    await db.query(`
      CREATE TABLE IF NOT EXISTS host_spotify_playlist_list_cache (
        organization_id VARCHAR(50) PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS host_spotify_playlist_tracks_cache (
        organization_id VARCHAR(50) NOT NULL,
        playlist_id VARCHAR(64) NOT NULL,
        data JSONB NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (organization_id, playlist_id)
      )
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS catalog_pack_summaries_cache (
        cache_key VARCHAR(128) PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    routineServerLog('✅ Database tables initialized');
    return true;
  } catch (error) {
    console.error('❌ Database initialization failed:', error);
    return false;
  }
}

async function saveTokensToDatabase(organizationId, tokens) {
  if (!db) return false;
  
  try {
    const expiresAt = new Date(Date.now() + (tokens.expiresIn || 3600) * 1000);
    
    await db.query(`
      INSERT INTO spotify_tokens (organization_id, access_token, refresh_token, expires_at, updated_at)
      VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
      ON CONFLICT (organization_id) 
      DO UPDATE SET 
        access_token = $2,
        refresh_token = $3,
        expires_at = $4,
        updated_at = CURRENT_TIMESTAMP
    `, [organizationId, tokens.accessToken, tokens.refreshToken, expiresAt]);
    
    routineServerLog(`💾 Saved Spotify tokens for ${organizationId} to database`);
    return true;
  } catch (error) {
    console.error(`❌ Failed to save tokens for ${organizationId}:`, error);
    return false;
  }
}

async function loadTokensFromDatabase(organizationId) {
  if (!db) return null;
  
  try {
    const result = await db.query(
      'SELECT access_token, refresh_token, expires_at FROM spotify_tokens WHERE organization_id = $1',
      [organizationId]
    );
    
    if (result.rows.length > 0) {
      const row = result.rows[0];
      routineServerLog(`📁 Loaded Spotify tokens for ${organizationId} from database`);
      return {
        accessToken: row.access_token,
        refreshToken: row.refresh_token,
        expiresIn: 3600 // Will be refreshed automatically
      };
    }
    return null;
  } catch (error) {
    console.error(`❌ Failed to load tokens for ${organizationId}:`, error);
    return null;
  }
}

async function deleteTokensFromDatabase(organizationId) {
  if (!db) return false;
  
  try {
    await db.query('DELETE FROM spotify_tokens WHERE organization_id = $1', [organizationId]);
    routineServerLog(`🗑️ Deleted Spotify tokens for ${organizationId} from database`);
    return true;
  } catch (error) {
    console.error(`❌ Failed to delete tokens for ${organizationId}:`, error);
    return false;
  }
}

function parseSpotifyPlaylistIdFromUserInput(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  const mUrl = s.match(/playlist\/([a-zA-Z0-9]+)/);
  if (mUrl) return mUrl[1];
  const mUri = s.match(/spotify:playlist:([a-zA-Z0-9]+)/i);
  if (mUri) return mUri[1];
  if (/^[a-zA-Z0-9]{8,}$/.test(s) && !s.includes('/') && !s.includes(':')) {
    return s;
  }
  return null;
}

/** Keep previously fetched Spotify descriptions when /me/playlists returns null for most rows. */
function mergePlaylistListPreservingDescriptions(freshPlaylists, priorPlaylists) {
  const fresh = Array.isArray(freshPlaylists) ? freshPlaylists : [];
  const prior = Array.isArray(priorPlaylists) ? priorPlaylists : [];
  if (prior.length === 0) return fresh;
  const priorById = new Map();
  for (const p of prior) {
    if (!p || p.id == null) continue;
    priorById.set(String(p.id).trim(), p);
  }
  return fresh.map((p) => {
    if (!p || p.id == null) return p;
    const nextDesc = typeof p.description === 'string' ? p.description.trim() : '';
    if (nextDesc) return p;
    const old = priorById.get(String(p.id).trim());
    const oldDesc = old && typeof old.description === 'string' ? old.description.trim() : '';
    // Skip org-shelf synthetic copy — not a real Spotify setlist note.
    if (!oldDesc || oldDesc === 'Shared by a co-host in your organization') return p;
    return { ...p, description: old.description };
  });
}

async function saveHostPlaylistListCache(organizationId, { playlists, spotifyListTotal }) {
  if (!db) return false;
  try {
    const payload = {
      playlists: Array.isArray(playlists) ? playlists : [],
      spotifyListTotal: spotifyListTotal != null && Number.isFinite(spotifyListTotal) ? spotifyListTotal : null,
    };
    await db.query(
      `
      INSERT INTO host_spotify_playlist_list_cache (organization_id, data, updated_at)
      VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
      ON CONFLICT (organization_id) DO UPDATE SET data = $2::jsonb, updated_at = CURRENT_TIMESTAMP
    `,
      [organizationId, JSON.stringify(payload)]
    );
    return true;
  } catch (e) {
    console.error('saveHostPlaylistListCache:', e?.message || e);
    return false;
  }
}

/** Patch one playlist's description (and optional fields) in the host library list cache. */
async function patchHostPlaylistListCacheMeta(organizationId, playlistId, fields) {
  if (!db) return false;
  const pid = String(playlistId || '').trim();
  if (!pid || !fields || typeof fields !== 'object') return false;
  try {
    const row = await loadHostPlaylistListCache(organizationId);
    if (!row || !Array.isArray(row.playlists) || row.playlists.length === 0) return false;
    let changed = false;
    const playlists = row.playlists.map((p) => {
      if (!p || String(p.id || '').trim() !== pid) return p;
      changed = true;
      const next = { ...p };
      if (typeof fields.description === 'string') next.description = fields.description;
      if (typeof fields.name === 'string' && fields.name.trim()) next.name = fields.name;
      if (typeof fields.tracks === 'number' && Number.isFinite(fields.tracks) && fields.tracks >= 0) {
        next.tracks = fields.tracks;
      }
      return next;
    });
    if (!changed) return false;
    return saveHostPlaylistListCache(organizationId, {
      playlists,
      spotifyListTotal: row.spotifyListTotal,
    });
  } catch (e) {
    console.error('patchHostPlaylistListCacheMeta:', e?.message || e);
    return false;
  }
}

async function loadHostPlaylistListCache(organizationId) {
  if (!db) return null;
  try {
    const r = await db.query(
      'SELECT data, updated_at FROM host_spotify_playlist_list_cache WHERE organization_id = $1',
      [organizationId]
    );
    if (r.rows.length === 0) return null;
    const row = r.rows[0];
    const d = row.data;
    if (!d || typeof d !== 'object') return null;
    const playlists = Array.isArray(d.playlists) ? d.playlists : [];
    const st = d.spotifyListTotal;
    const spotifyListTotal = typeof st === 'number' && st >= 0 ? st : null;
    return {
      playlists,
      spotifyListTotal,
      updatedAt: row.updated_at,
    };
  } catch (e) {
    console.error('loadHostPlaylistListCache:', e?.message || e);
    return null;
  }
}

async function saveHostPlaylistTracksCache(organizationId, playlistId, { tracks, snapshotId }) {
  if (!db) return false;
  const pid = String(playlistId || '').trim();
  if (!pid || !Array.isArray(tracks) || tracks.length === 0) return false;
  try {
    const payload = {
      tracks,
      snapshotId: snapshotId != null && String(snapshotId).trim() !== '' ? String(snapshotId) : null,
    };
    await db.query(
      `
      INSERT INTO host_spotify_playlist_tracks_cache (organization_id, playlist_id, data, updated_at)
      VALUES ($1, $2, $3::jsonb, CURRENT_TIMESTAMP)
      ON CONFLICT (organization_id, playlist_id) DO UPDATE SET data = $3::jsonb, updated_at = CURRENT_TIMESTAMP
    `,
      [organizationId, pid, JSON.stringify(payload)]
    );
    return true;
  } catch (e) {
    console.error('saveHostPlaylistTracksCache:', e?.message || e);
    return false;
  }
}

async function loadHostPlaylistTracksCache(organizationId, playlistId) {
  if (!db) return null;
  const pid = String(playlistId || '').trim();
  if (!pid) return null;
  try {
    const r = await db.query(
      'SELECT data, updated_at FROM host_spotify_playlist_tracks_cache WHERE organization_id = $1 AND playlist_id = $2',
      [organizationId, pid]
    );
    if (r.rows.length === 0) return null;
    const row = r.rows[0];
    const d = row.data;
    if (!d || typeof d !== 'object') return null;
    const tracks = Array.isArray(d.tracks) ? d.tracks : [];
    const snapshotId =
      d.snapshotId != null && String(d.snapshotId).trim() !== '' ? String(d.snapshotId) : null;
    return { tracks, snapshotId, updatedAt: row.updated_at };
  } catch (e) {
    console.error('loadHostPlaylistTracksCache:', e?.message || e);
    return null;
  }
}

/** Drop one playlist’s track cache — used by explicit host refresh so stale rows cannot mask new Spotify tracks. */
async function deleteHostPlaylistTracksCache(organizationId, playlistId) {
  if (!db) return false;
  const pid = String(playlistId || '').trim();
  if (!pid) return false;
  try {
    await db.query(
      'DELETE FROM host_spotify_playlist_tracks_cache WHERE organization_id = $1 AND playlist_id = $2',
      [organizationId, pid],
    );
    return true;
  } catch (e) {
    console.error('deleteHostPlaylistTracksCache:', e?.message || e);
    return false;
  }
}

/** Site creator / admin emails from TEMPO_ADMIN_EMAILS (same list as /api/admin/*). */
function getTempoAdminEmailSet() {
  return new Set(
    (process.env.TEMPO_ADMIN_EMAILS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** True when the request host JWT user is listed in TEMPO_ADMIN_EMAILS. */
async function isRequestTempoAdminUser(req) {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (uid == null || !db) return false;
  try {
    const row = await usersStore.getUserById(db, uid);
    const email = usersStore.normalizeHostEmail(row?.email || '');
    return !!(email && getTempoAdminEmailSet().has(email));
  } catch {
    return false;
  }
}

function parsePlaylistTracksCacheRow(row) {
  if (!row) return null;
  const d = row.data;
  if (!d || typeof d !== 'object') return null;
  const tracks = Array.isArray(d.tracks) ? d.tracks : [];
  if (tracks.length === 0) return null;
  const snapshotId =
    d.snapshotId != null && String(d.snapshotId).trim() !== '' ? String(d.snapshotId) : null;
  return {
    tracks,
    snapshotId,
    updatedAt: row.updated_at,
    sourceOrgKey: row.organization_id,
  };
}

/**
 * Find the fullest Spotify track cache for a playlist among other org members
 * (organization_id column is `user_${uid}` per host — not the Tempo org id).
 * Scoped to the caller's Tempo organization only.
 */
async function loadOrgTeammatePlaylistTracksCache(tempoOrganizationId, playlistId, excludeOrgKey) {
  if (!db || tempoOrganizationId == null) return null;
  const pid = String(playlistId || '').trim();
  if (!pid) return null;
  try {
    const r = await db.query(
      `SELECT c.organization_id, c.data, c.updated_at
       FROM host_spotify_playlist_tracks_cache c
       INNER JOIN users u ON c.organization_id = ('user_' || u.id::text)
       WHERE c.playlist_id = $1
         AND (
           u.organization_id = $2
           OR u.id = (SELECT owner_user_id FROM organizations WHERE id = $2)
         )
         AND ($3::text IS NULL OR c.organization_id <> $3)
       ORDER BY jsonb_array_length(COALESCE(c.data->'tracks', '[]'::jsonb)) DESC,
                c.updated_at DESC
       LIMIT 1`,
      [pid, tempoOrganizationId, excludeOrgKey || null],
    );
    if (r.rows.length === 0) return null;
    return parsePlaylistTracksCacheRow(r.rows[0]);
  } catch (e) {
    console.error('loadOrgTeammatePlaylistTracksCache:', e?.message || e);
    return null;
  }
}

/**
 * Site admin / creator only: fullest track cache for a playlist from *any* host.
 * Stored snapshots only — never uses another host's Spotify token.
 */
async function loadAnyHostPlaylistTracksCache(playlistId, excludeOrgKey) {
  if (!db) return null;
  const pid = String(playlistId || '').trim();
  if (!pid) return null;
  try {
    const r = await db.query(
      `SELECT c.organization_id, c.data, c.updated_at
       FROM host_spotify_playlist_tracks_cache c
       WHERE c.playlist_id = $1
         AND ($2::text IS NULL OR c.organization_id <> $2)
         AND jsonb_array_length(COALESCE(c.data->'tracks', '[]'::jsonb)) > 0
       ORDER BY jsonb_array_length(COALESCE(c.data->'tracks', '[]'::jsonb)) DESC,
                c.updated_at DESC
       LIMIT 1`,
      [pid, excludeOrgKey || null],
    );
    if (r.rows.length === 0) return null;
    return parsePlaylistTracksCacheRow(r.rows[0]);
  } catch (e) {
    console.error('loadAnyHostPlaylistTracksCache:', e?.message || e);
    return null;
  }
}

/**
 * Enrich shelf playlist refs that still show 0 with lengths from org teammate track caches.
 */
async function enrichPlaylistRefsWithOrgTrackCacheCounts(tempoOrganizationId, playlistRefs) {
  if (!db || tempoOrganizationId == null || !Array.isArray(playlistRefs) || playlistRefs.length === 0) {
    return playlistRefs;
  }
  const needIds = playlistRefs
    .filter((r) => r && (!r.tracks || r.tracks === 0) && typeof r.id === 'string')
    .map((r) => String(r.id).trim())
    .filter((id) => id && !id.startsWith('__'));
  if (needIds.length === 0) return playlistRefs;
  try {
    const r = await db.query(
      `SELECT c.playlist_id, MAX(jsonb_array_length(COALESCE(c.data->'tracks', '[]'::jsonb))) AS track_count
       FROM host_spotify_playlist_tracks_cache c
       INNER JOIN users u ON c.organization_id = ('user_' || u.id::text)
       WHERE c.playlist_id = ANY($1::text[])
         AND (
           u.organization_id = $2
           OR u.id = (SELECT owner_user_id FROM organizations WHERE id = $2)
         )
       GROUP BY c.playlist_id`,
      [needIds, tempoOrganizationId],
    );
    if (r.rows.length === 0) return playlistRefs;
    const byId = new Map(
      r.rows.map((row) => [String(row.playlist_id), Math.max(0, Number(row.track_count) || 0)]),
    );
    return playlistRefs.map((ref) => {
      if (!ref || (ref.tracks && ref.tracks > 0)) return ref;
      const n = byId.get(String(ref.id));
      if (!n || n <= 0) return ref;
      return { ...ref, tracks: n };
    });
  } catch (e) {
    console.error('enrichPlaylistRefsWithOrgTrackCacheCounts:', e?.message || e);
    return playlistRefs;
  }
}

/**
 * Site admin / creator: fill remaining 0-count shelf refs from any host's track cache.
 */
async function enrichPlaylistRefsWithAnyHostTrackCacheCounts(playlistRefs) {
  if (!db || !Array.isArray(playlistRefs) || playlistRefs.length === 0) return playlistRefs;
  const needIds = playlistRefs
    .filter((r) => r && (!r.tracks || r.tracks === 0) && typeof r.id === 'string')
    .map((r) => String(r.id).trim())
    .filter((id) => id && !id.startsWith('__'));
  if (needIds.length === 0) return playlistRefs;
  try {
    const r = await db.query(
      `SELECT c.playlist_id, MAX(jsonb_array_length(COALESCE(c.data->'tracks', '[]'::jsonb))) AS track_count
       FROM host_spotify_playlist_tracks_cache c
       WHERE c.playlist_id = ANY($1::text[])
       GROUP BY c.playlist_id`,
      [needIds],
    );
    if (r.rows.length === 0) return playlistRefs;
    const byId = new Map(
      r.rows.map((row) => [String(row.playlist_id), Math.max(0, Number(row.track_count) || 0)]),
    );
    return playlistRefs.map((ref) => {
      if (!ref || (ref.tracks && ref.tracks > 0)) return ref;
      const n = byId.get(String(ref.id));
      if (!n || n <= 0) return ref;
      return { ...ref, tracks: n };
    });
  } catch (e) {
    console.error('enrichPlaylistRefsWithAnyHostTrackCacheCounts:', e?.message || e);
    return playlistRefs;
  }
}

function spotifyStatusCodeFromError(error) {
  return Number(error?.statusCode ?? error?.body?.error?.status ?? error?.status ?? 0);
}

function isSpotifyPlaylistAccessError(error) {
  const sc = spotifyStatusCodeFromError(error);
  return sc === 403 || sc === 404;
}

async function deleteHostPlaylistTracksCacheForOrg(organizationId) {
  if (!db) return;
  try {
    await db.query('DELETE FROM host_spotify_playlist_tracks_cache WHERE organization_id = $1', [
      organizationId,
    ]);
  } catch (e) {
    console.error('deleteHostPlaylistTracksCacheForOrg:', e?.message || e);
  }
}

/** Spotify upstream blip (502/503/504) — transient; never an auth/token problem. Distinct from 429 quarantine. */
function isSpotifyTransient5xx(e) {
  const sc = Number(e?.statusCode ?? e?.body?.error?.status ?? e?.status ?? 0);
  return sc === 502 || sc === 503 || sc === 504;
}

/**
 * Backstop only — primary fix is call-site try/catch. A transient Spotify 5xx escaping an
 * unawaited promise must never take down the show (Node 18 exits on unhandledRejection by
 * default). Non-Spotify rejections are logged loudly so programming errors stay visible.
 */
process.on('unhandledRejection', (reason) => {
  if (isSpotifyTransient5xx(reason)) {
    console.warn(
      `[Spotify] upstream ${Number(reason?.statusCode ?? reason?.body?.error?.status ?? 503)} on an unawaited call; continuing (${reason?.message || reason})`
    );
    return;
  }
  console.error('⚠️ Unhandled promise rejection (server kept alive — fix the call site):', reason);
});

let tempoShuttingDown = false;
async function tempoGracefulShutdown(signal) {
  if (tempoShuttingDown) return;
  tempoShuttingDown = true;
  console.log(`🛑 ${signal}: flushing live room snapshots and closing…`);
  try {
    await flushAllLiveRoomSnapshots();
  } catch (e) {
    console.error('live_rooms flush on shutdown failed:', e?.message || e);
  }
  try {
    io.close();
  } catch (_) {}
  try {
    if (db && typeof db.end === 'function') await db.end();
  } catch (_) {}
  process.exit(0);
}
process.on('SIGTERM', () => {
  void tempoGracefulShutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void tempoGracefulShutdown('SIGINT');
});

const SPOTIFY_TRACKS_5XX_COOLDOWN_MS = 45000;
/** `${orgId}:${playlistId}` -> epoch ms until which live Spotify track fetches are skipped after a 5xx. */
const hostPlaylistTracks5xxCooldownUntil = new Map();

function playlistTracks5xxCooldownRemainingSec(orgId, playlistId) {
  const key = `${orgId || 'anon'}:${playlistId}`;
  const until = hostPlaylistTracks5xxCooldownUntil.get(key) || 0;
  const remainMs = until - Date.now();
  if (remainMs <= 0) {
    if (until) hostPlaylistTracks5xxCooldownUntil.delete(key);
    return 0;
  }
  return Math.ceil(remainMs / 1000);
}

function markPlaylistTracks5xxCooldown(orgId, playlistId) {
  hostPlaylistTracks5xxCooldownUntil.set(
    `${orgId || 'anon'}:${playlistId}`,
    Date.now() + SPOTIFY_TRACKS_5XX_COOLDOWN_MS,
  );
}

const SPOTIFY_UPSTREAM_UNAVAILABLE_MESSAGE =
  'Spotify is temporarily unavailable. Try again in a moment.';
const SPOTIFY_UPSTREAM_CACHE_MESSAGE =
  'Using cached tracks because Spotify is temporarily unavailable.';

function makeSpotifyUpstreamUnavailableError(retryAfterSec) {
  const err = new Error(SPOTIFY_UPSTREAM_UNAVAILABLE_MESSAGE);
  err.statusCode = 503;
  err.code = 'spotify_upstream_unavailable';
  if (retryAfterSec != null && retryAfterSec > 0) err.retryAfterSec = retryAfterSec;
  return err;
}

/**
 * Host playlist-tracks route: DB seed + quarantine fallback + persist after live fetch.
 * Org teammates: when this host's Spotify token cannot see a co-host private playlist (or cache
 * is empty), fall back to org-scoped teammate track caches and room-prep mix snapshots.
 * Site admin (TEMPO_ADMIN_EMAILS): if org-scoped lookup fails, fall back to *any* host's
 * stored cache/prep snapshot (never another host's live Spotify token).
 * @returns {{ tracks: object[], fromTracksCache?: boolean, stale?: boolean, cacheUpdatedAt?: Date, upstreamUnavailable?: boolean, cacheMessage?: string, fromOrgTeammateCache?: boolean, fromOrgPrepSnapshot?: boolean, fromAdminHostCache?: boolean, fromAdminPrepSnapshot?: boolean }}
 */
async function fetchHostPlaylistTracksForApi(req, playlistId, playlistInfo, { forceRefresh, allowDuringLiveShow = false }) {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  const orgId = uid != null ? `user_${uid}` : null;
  const svc = spotifyForRequest(req);
  if (!svc) {
    const err = new Error('Spotify not connected');
    err.statusCode = 401;
    throw err;
  }

  const mapTracks = (rows) =>
    (Array.isArray(rows) ? rows : []).map((t) => ({
      ...t,
      artist: cleanArtistName(t?.artist || ''),
      sourcePlaylistId: playlistId,
      sourcePlaylistName: playlistInfo?.name || t.sourcePlaylistName || 'Unknown Playlist',
    }));

  if (isInternalPlaylistId(playlistId)) {
    const embedded = dedupeSongsByIdPreserveOrder(
      Array.isArray(playlistInfo?.songs) ? playlistInfo.songs : [],
    );
    if (embedded.length > 0) {
      return { tracks: mapTracks(embedded), fromTracksCache: true };
    }
    const err = new Error('Internal playlist snapshot has no embedded tracks');
    err.statusCode = 400;
    throw err;
  }

  /** Resolve Tempo org id for cross-host cache/prep fallback (org-scoped unless admin). */
  async function resolveTempoOrgIdForHost() {
    if (uid == null || !db) return null;
    try {
      const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
      return ctx.organization?.id ?? null;
    } catch {
      return null;
    }
  }

  async function tryOrgSharedTrackFallbacks(reason) {
    const tempoOrgId = await resolveTempoOrgIdForHost();
    const isAdmin = await isRequestTempoAdminUser(req);

    if (tempoOrgId != null) {
      const teammate = await loadOrgTeammatePlaylistTracksCache(tempoOrgId, playlistId, orgId);
      if (teammate && Array.isArray(teammate.tracks) && teammate.tracks.length > 0) {
        if (spotifyPipelineLog.isEnabled()) {
          spotifyPipelineLog.log('playlist_tracks_serving_from_org_teammate_cache', {
            org_key: orgId,
            tempo_org_id: tempoOrgId,
            playlist_id: String(playlistId),
            source_org_key: teammate.sourceOrgKey,
            track_count: teammate.tracks.length,
            reason,
          });
        }
        console.log(
          `[org playlist-tracks] user=${uid} playlist=${playlistId} served ${teammate.tracks.length} tracks from teammate cache ${teammate.sourceOrgKey} (${reason})`,
        );
        // Seed this host's cache so subsequent loads stay local without re-hitting Spotify.
        if (orgId) {
          void saveHostPlaylistTracksCache(orgId, playlistId, {
            tracks: teammate.tracks,
            snapshotId: teammate.snapshotId,
          });
        }
        return {
          tracks: mapTracks(teammate.tracks),
          fromTracksCache: true,
          fromOrgTeammateCache: true,
          stale: true,
          cacheUpdatedAt: teammate.updatedAt,
          cacheMessage:
            'Using a co-host’s cached Spotify tracks (this playlist may be private on their account).',
        };
      }

      const prepSongs = await orgHostSharedAssetsStore.loadOrgPrepPlaylistTracks(
        db,
        tempoOrgId,
        playlistId,
      );
      if (Array.isArray(prepSongs) && prepSongs.length > 0) {
        if (spotifyPipelineLog.isEnabled()) {
          spotifyPipelineLog.log('playlist_tracks_serving_from_org_prep_snapshot', {
            org_key: orgId,
            tempo_org_id: tempoOrgId,
            playlist_id: String(playlistId),
            track_count: prepSongs.length,
            reason,
          });
        }
        console.log(
          `[org playlist-tracks] user=${uid} playlist=${playlistId} served ${prepSongs.length} tracks from org prep snapshot (${reason})`,
        );
        if (orgId) {
          void saveHostPlaylistTracksCache(orgId, playlistId, {
            tracks: prepSongs,
            snapshotId: null,
          });
        }
        return {
          tracks: mapTracks(prepSongs),
          fromTracksCache: true,
          fromOrgPrepSnapshot: true,
          stale: true,
          cacheMessage:
            'Using songs saved in a co-host’s round snapshot (full Spotify playlist may be private on their account).',
        };
      }
    }

    // Site admin / creator: any host's stored cache or prep (beyond org boundary).
    if (isAdmin) {
      const anyCache = await loadAnyHostPlaylistTracksCache(playlistId, orgId);
      if (anyCache && Array.isArray(anyCache.tracks) && anyCache.tracks.length > 0) {
        if (spotifyPipelineLog.isEnabled()) {
          spotifyPipelineLog.log('playlist_tracks_serving_from_admin_host_cache', {
            org_key: orgId,
            playlist_id: String(playlistId),
            source_org_key: anyCache.sourceOrgKey,
            track_count: anyCache.tracks.length,
            reason,
          });
        }
        console.log(
          `[admin playlist-tracks] user=${uid} playlist=${playlistId} served ${anyCache.tracks.length} tracks from host cache ${anyCache.sourceOrgKey} (${reason})`,
        );
        if (orgId) {
          void saveHostPlaylistTracksCache(orgId, playlistId, {
            tracks: anyCache.tracks,
            snapshotId: anyCache.snapshotId,
          });
        }
        return {
          tracks: mapTracks(anyCache.tracks),
          fromTracksCache: true,
          fromAdminHostCache: true,
          stale: true,
          cacheUpdatedAt: anyCache.updatedAt,
          cacheMessage: 'Using another host’s cached Spotify tracks (site admin).',
        };
      }

      const anyPrep = await orgHostSharedAssetsStore.loadAnyHostPrepPlaylistTracks(db, playlistId);
      if (Array.isArray(anyPrep) && anyPrep.length > 0) {
        if (spotifyPipelineLog.isEnabled()) {
          spotifyPipelineLog.log('playlist_tracks_serving_from_admin_prep_snapshot', {
            org_key: orgId,
            playlist_id: String(playlistId),
            track_count: anyPrep.length,
            reason,
          });
        }
        console.log(
          `[admin playlist-tracks] user=${uid} playlist=${playlistId} served ${anyPrep.length} tracks from any-host prep snapshot (${reason})`,
        );
        if (orgId) {
          void saveHostPlaylistTracksCache(orgId, playlistId, {
            tracks: anyPrep,
            snapshotId: null,
          });
        }
        return {
          tracks: mapTracks(anyPrep),
          fromTracksCache: true,
          fromAdminPrepSnapshot: true,
          stale: true,
          cacheMessage: 'Using songs from another host’s round snapshot (site admin).',
        };
      }
    }

    return null;
  }

  const force = forceRefresh === true;
  /**
   * `force` (refresh=1) means: skip in-memory trust/snapshot shortcuts and hit Spotify.
   * It must NOT mean “delete Tempo’s only copy and refuse co-host fallbacks.”
   * Finalize always sends refresh=1; Car Parts is 403 for this host and only works via
   * org teammate cache — deleting that path produced “0 tracks in the mix.”
   *
   * Own-DB staleness after playlist edits: we still prefer a live Spotify fetch when
   * force=true (invalidate memory first). Own DB is only a fallback if live fails.
   */
  let dbRow = null;
  if (force) {
    svc.invalidatePlaylistTracksCache(playlistId);
  }
  if (orgId) {
    dbRow = await loadHostPlaylistTracksCache(orgId, playlistId);
    if (!force && dbRow && Array.isArray(dbRow.tracks) && dbRow.tracks.length > 0) {
      svc.seedPlaylistTracksCache(playlistId, {
        tracks: dbRow.tracks,
        snapshotId: dbRow.snapshotId,
      });
    }
  }

  const tracksQuarantined = svc.isQuarantined();
  const tracksBurst =
    typeof svc.isNonEssentialSuppressed === 'function' && svc.isNonEssentialSuppressed();
  const tracksBlocked =
    tracksQuarantined ||
    tracksBurst ||
    (typeof svc.isNonEssentialTrafficBlocked === 'function' && svc.isNonEssentialTrafficBlocked());
  const tracksLiveOnly = tracksBlocked && !tracksQuarantined && !tracksBurst;
  // Explicit one-playlist refresh may read tracks during a live round. Quarantine still blocks.
  if (tracksBlocked && !(allowDuringLiveShow && tracksLiveOnly)) {
    if (dbRow && Array.isArray(dbRow.tracks) && dbRow.tracks.length > 0) {
      if (spotifyPipelineLog.isEnabled()) {
        spotifyPipelineLog.log('playlist_tracks_serving_from_db_cache', {
          org_key: orgId,
          playlist_id: String(playlistId),
          reason: svc.isQuarantined() ? 'in_process_quarantine' : 'live_show_api_locked',
        });
      }
      return {
        tracks: mapTracks(dbRow.tracks),
        fromTracksCache: true,
        stale: true,
        cacheUpdatedAt: dbRow.updatedAt,
      };
    }
    const orgFallback = await tryOrgSharedTrackFallbacks(
      svc.isQuarantined() ? 'quarantine_no_own_cache' : 'live_show_no_own_cache',
    );
    if (orgFallback) return orgFallback;
    if (svc.isQuarantined()) {
      const err = new Error('Spotify API quarantined (getPlaylistTracks)');
      err.statusCode = 429;
      err.headers = { 'retry-after': String(Math.max(1, svc.getQuarantineRemainingSec())) };
      throw err;
    }
    const err = new Error('Spotify playlist tracks locked during live show');
    err.statusCode = 503;
    err.code = 'live_show_api_locked';
    throw err;
  }

  // Recent Spotify 5xx for this org+playlist: don't hammer upstream — serve DB cache or friendly 503.
  const cooldownRemainingSec = playlistTracks5xxCooldownRemainingSec(orgId, playlistId);
  if (cooldownRemainingSec > 0) {
    const cooldownRow =
      dbRow || (orgId ? await loadHostPlaylistTracksCache(orgId, playlistId) : null);
    if (cooldownRow && Array.isArray(cooldownRow.tracks) && cooldownRow.tracks.length > 0) {
      return {
        tracks: mapTracks(cooldownRow.tracks),
        fromTracksCache: true,
        stale: true,
        cacheUpdatedAt: cooldownRow.updatedAt,
        upstreamUnavailable: true,
        cacheMessage: SPOTIFY_UPSTREAM_CACHE_MESSAGE,
      };
    }
    const orgFallback = await tryOrgSharedTrackFallbacks('spotify_5xx_cooldown');
    if (orgFallback) {
      return { ...orgFallback, upstreamUnavailable: true };
    }
    throw makeSpotifyUpstreamUnavailableError(cooldownRemainingSec);
  }

  try {
    const fetched = await svc.getPlaylistTracks(playlistId, playlistInfo, {
      forceRefresh: force,
      returnLoadStats: true,
      allowDuringLiveShow: allowDuringLiveShow && tracksLiveOnly,
    });
    const tracks = fetched.tracks;
    const loadStats = fetched.loadStats || null;
    if (orgId && Array.isArray(tracks) && tracks.length > 0) {
      const peek = svc.peekPlaylistTracksCache(playlistId);
      void saveHostPlaylistTracksCache(orgId, playlistId, {
        tracks: peek?.tracks?.length ? peek.tracks : tracks,
        snapshotId: peek?.snapshotId ?? null,
      });
      return { tracks, loadStats, fromTracksCache: false };
    }
    // Spotify returned empty — private/unreadable to this token, or truly empty. Try org snapshots.
    const orgFallback = await tryOrgSharedTrackFallbacks('spotify_empty_tracks');
    if (orgFallback) return orgFallback;
    return { tracks: Array.isArray(tracks) ? tracks : [], loadStats, fromTracksCache: false };
  } catch (error) {
    if (svc.isRateLimitError(error) && dbRow && Array.isArray(dbRow.tracks) && dbRow.tracks.length > 0) {
      if (spotifyPipelineLog.isEnabled()) {
        spotifyPipelineLog.log('playlist_tracks_serving_from_db_cache', {
          org_key: orgId,
          playlist_id: String(playlistId),
          reason: 'spotify_429',
        });
      }
      return {
        tracks: mapTracks(dbRow.tracks),
        fromTracksCache: true,
        stale: true,
        cacheUpdatedAt: dbRow.updatedAt,
      };
    }
    if (svc.isRateLimitError(error)) {
      const orgFallback = await tryOrgSharedTrackFallbacks('spotify_429');
      if (orgFallback) return orgFallback;
    }
    if (isSpotifyTransient5xx(error)) {
      // Transient upstream outage: short per-org+playlist cooldown; never an auth problem, never clears tokens.
      markPlaylistTracks5xxCooldown(orgId, playlistId);
      const fallbackRow =
        dbRow || (orgId ? await loadHostPlaylistTracksCache(orgId, playlistId) : null);
      if (fallbackRow && Array.isArray(fallbackRow.tracks) && fallbackRow.tracks.length > 0) {
        if (spotifyPipelineLog.isEnabled()) {
          spotifyPipelineLog.log('playlist_tracks_serving_from_db_cache', {
            org_key: orgId,
            playlist_id: String(playlistId),
            reason: `spotify_${error?.statusCode || '5xx'}`,
          });
        }
        return {
          tracks: mapTracks(fallbackRow.tracks),
          fromTracksCache: true,
          stale: true,
          cacheUpdatedAt: fallbackRow.updatedAt,
          upstreamUnavailable: true,
          cacheMessage: SPOTIFY_UPSTREAM_CACHE_MESSAGE,
        };
      }
      const orgFallback = await tryOrgSharedTrackFallbacks(`spotify_${error?.statusCode || '5xx'}`);
      if (orgFallback) {
        return { ...orgFallback, upstreamUnavailable: true };
      }
      throw makeSpotifyUpstreamUnavailableError(Math.ceil(SPOTIFY_TRACKS_5XX_COOLDOWN_MS / 1000));
    }
    if (isSpotifyPlaylistAccessError(error)) {
      // Private / unfollowable for this host token. Prefer the *fullest* Tempo copy
      // (own DB vs co-host) — a thin own cache must not beat a teammate’s 15-track list.
      const accessReason = `spotify_${spotifyStatusCodeFromError(error) || 'access'}`;
      const orgFallback = await tryOrgSharedTrackFallbacks(accessReason);
      const ownLen =
        dbRow && Array.isArray(dbRow.tracks) ? dbRow.tracks.length : 0;
      const orgLen =
        orgFallback && Array.isArray(orgFallback.tracks) ? orgFallback.tracks.length : 0;
      if (orgLen > ownLen && orgFallback) return orgFallback;
      if (ownLen > 0) {
        if (spotifyPipelineLog.isEnabled()) {
          spotifyPipelineLog.log('playlist_tracks_serving_from_db_cache', {
            org_key: orgId,
            playlist_id: String(playlistId),
            track_count: ownLen,
            reason: `${accessReason}_own_cache`,
          });
        }
        return {
          tracks: mapTracks(dbRow.tracks),
          fromTracksCache: true,
          stale: true,
          cacheUpdatedAt: dbRow.updatedAt,
          cacheMessage:
            'This playlist is not readable on your Spotify account. Using Tempo’s last saved track list for this host.',
        };
      }
      if (orgFallback) return orgFallback;
      const sc = spotifyStatusCodeFromError(error) || 403;
      const err = new Error(
        'This playlist is private on another Spotify account. Tempo has no saved snapshot or co-host cache for it yet — ask that host to open/save the round once, or share/follow the playlist.',
      );
      err.statusCode = sc;
      err.code = 'org_playlist_private_no_snapshot';
      throw err;
    }
    throw error;
  }
}

/** TTL for Postgres snapshot of official catalog packs (`TEMPO_CATALOG_PACKS_SERVER_CACHE_MS`). Default 7d; 0 = always fetch live (still use stale row on hard errors). */
function readCatalogPacksServerCacheTtlMs() {
  const raw = process.env.TEMPO_CATALOG_PACKS_SERVER_CACHE_MS;
  if (raw === '0') return 0;
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 0) return n;
  return 7 * 86400000;
}

/** Cooldown between host manual official-pack refreshes (`TEMPO_CATALOG_PACKS_MANUAL_REFRESH_COOLDOWN_MS`). Default 5m; min 60s unless env is `0`. */
function readCatalogPacksManualRefreshCooldownMs() {
  const raw = process.env.TEMPO_CATALOG_PACKS_MANUAL_REFRESH_COOLDOWN_MS;
  if (raw === '0') return 0;
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 0) {
    if (n === 0) return 0;
    return Math.max(60000, Math.floor(n));
  }
  return 300000;
}

/** @type {number} */
let catalogPacksManualRefreshLastAtMs = 0;

/** After Spotify invalid_client, do not call the catalog app again until this time. */
let catalogInvalidClientUntilMs = 0;
const CATALOG_INVALID_CLIENT_BACKOFF_MS = 6 * 60 * 60 * 1000;

function noteCatalogInvalidClient() {
  catalogInvalidClientUntilMs = Date.now() + CATALOG_INVALID_CLIENT_BACKOFF_MS;
}

function hostHasLivePlaybackRoom(userId) {
  if (userId == null) return false;
  const uid = Number(userId);
  for (const room of rooms.values()) {
    if (Number(room?.ownerUserId) === uid && room.gameState === 'playing') return true;
  }
  return false;
}

/** Why a catalog packs request must not call Spotify right now, or null. */
function catalogLiveFetchBlockedReason(userId) {
  if (catalogInvalidClientUntilMs > Date.now()) return 'invalid_client';
  if (hostHasLivePlaybackRoom(userId)) return 'live_round';
  return null;
}

function catalogPacksManualRefreshState(now = Date.now()) {
  const cooldownMs = readCatalogPacksManualRefreshCooldownMs();
  if (cooldownMs <= 0) {
    return { cooldownMs, allowed: true, remainingMs: 0 };
  }
  if (catalogPacksManualRefreshLastAtMs <= 0) {
    return { cooldownMs, allowed: true, remainingMs: 0 };
  }
  const elapsed = now - catalogPacksManualRefreshLastAtMs;
  if (elapsed >= cooldownMs) {
    return { cooldownMs, allowed: true, remainingMs: 0 };
  }
  return {
    cooldownMs,
    allowed: false,
    remainingMs: Math.ceil(cooldownMs - elapsed),
  };
}

function markCatalogPacksManualRefreshAttempt() {
  catalogPacksManualRefreshLastAtMs = Date.now();
}

function formatCatalogPacksCooldownMessage(remainingMs) {
  const mins = Math.max(1, Math.ceil(remainingMs / 60000));
  return `Official packs were refreshed recently. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`;
}

/** Optional background refresh interval for Postgres catalog pack snapshots (`TEMPO_CATALOG_PACKS_BACKGROUND_WARM_MS`). Minimum 300000 (5m); unset or lower disables. */
function readCatalogPacksBackgroundWarmIntervalMs() {
  const raw = process.env.TEMPO_CATALOG_PACKS_BACKGROUND_WARM_MS;
  if (raw == null || String(raw).trim() === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 300000) return 0;
  return Math.floor(n);
}

/**
 * @returns {Promise<null | { data: { packs: unknown[], catalogPrefixDiscoverySkipped: boolean }, updatedAtMs: number, updatedAtIso: string }>}
 */
async function loadCatalogPackSummariesCacheRow(cacheKey) {
  if (!db) return null;
  try {
    const r = await db.query(
      'SELECT data, updated_at FROM catalog_pack_summaries_cache WHERE cache_key = $1',
      [cacheKey]
    );
    if (r.rows.length === 0) return null;
    const row = r.rows[0];
    const d = row.data;
    if (!d || typeof d !== 'object') return null;
    const packs = Array.isArray(d.packs) ? d.packs : [];
    const catalogPrefixDiscoverySkipped = d.catalogPrefixDiscoverySkipped === true;
    const updatedAt = row.updated_at;
    const updatedAtMs = updatedAt instanceof Date ? updatedAt.getTime() : new Date(updatedAt).getTime();
    const updatedAtIso =
      updatedAt instanceof Date ? updatedAt.toISOString() : new Date(updatedAt).toISOString();
    return {
      data: { packs, catalogPrefixDiscoverySkipped },
      updatedAtMs,
      updatedAtIso,
    };
  } catch (e) {
    console.error('loadCatalogPackSummariesCacheRow:', e?.message || e);
    return null;
  }
}

async function saveCatalogPackSummariesCacheRow(cacheKey, payload) {
  if (!db) return false;
  try {
    await db.query(
      `
      INSERT INTO catalog_pack_summaries_cache (cache_key, data, updated_at)
      VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
      ON CONFLICT (cache_key) DO UPDATE SET data = $2::jsonb, updated_at = CURRENT_TIMESTAMP
    `,
      [cacheKey, JSON.stringify(payload)]
    );
    return true;
  } catch (e) {
    console.error('saveCatalogPackSummariesCacheRow:', e?.message || e);
    return false;
  }
}

/**
 * Persist live catalog pack summaries to Postgres using the same rules as GET /api/spotify/catalog/packs.
 * @returns {Promise<boolean>} true if a row was written
 */
async function persistCatalogPackSummariesToPostgresIfAllowed(catalogResult) {
  if (!db || !catalogResult || !Array.isArray(catalogResult.packs)) return false;
  const ttlMs = readCatalogPacksServerCacheTtlMs();
  const prefixSkipped = catalogResult.catalogPrefixDiscoverySkipped === true;
  const wipeWouldErasePrior = catalogResult.packs.length === 0 && prefixSkipped && ttlMs > 0;
  if (wipeWouldErasePrior) return false;
  const cacheKey = catalogSpotify.getCatalogPackSummariesCacheKey();
  await saveCatalogPackSummariesCacheRow(cacheKey, {
    packs: catalogResult.packs,
    catalogPrefixDiscoverySkipped: prefixSkipped,
  });
  return true;
}

// Initialize Multi-Tenant Spotify Manager
const multiTenantSpotify = new MultiTenantSpotifyManager();

// Backward compatibility - initialize default organization
(async () => {
  const defaultTokens = loadTokens();
  if (defaultTokens) {
    await multiTenantSpotify.setTokens('DEFAULT', defaultTokens);
    routineServerLog('✅ Restored default Spotify connection from saved tokens');
  }
})().catch((e) => {
  console.warn('⚠️ Restoring default Spotify tokens at startup failed (continuing):', e?.message || e);
});

// Legacy support - DEFAULT org (no host user on room)
const spotifyServiceDefault = multiTenantSpotify.getService('DEFAULT');
let spotifyTokens = multiTenantSpotify.getTokens('DEFAULT');

const spotifyWebApiMeter = require('./spotifyWebApiMeter');
/**
 * Failsafe (opt-in TEMPO_SPOTIFY_FAILSAFE): NON-DESTRUCTIVE + PLAYBACK-SAFE.
 * For hosts on the hottest developer Client ID prefix, suppress NONESSENTIAL Spotify Web API
 * only (library / prep / search). Does NOT apply real 429 quarantine, does NOT lock live rooms,
 * does NOT clear tokens or playlist caches. Essential playback stays allowed until Spotify
 * itself returns a 429 (applyRateLimitQuarantine).
 * Duration: TEMPO_SPOTIFY_FAILSAFE_QUARANTINE_MS (default 120s, capped by SPOTIFY_QUARANTINE_MAX_MS).
 */
spotifyWebApiMeter.setFailsafeHandler(async (info) => {
  const orgIds = multiTenantSpotify.getOrganizationIdsWithStoredTokens();
  const targetPrefix =
    info && info.dominantClientIdPrefix != null && String(info.dominantClientIdPrefix).trim()
      ? String(info.dominantClientIdPrefix).trim()
      : null;
  const envPrefix = spotifyPipelineLog.clientIdPrefix(process.env.SPOTIFY_CLIENT_ID);
  const qRaw = parseInt(process.env.TEMPO_SPOTIFY_FAILSAFE_QUARANTINE_MS || '120000', 10);
  const quarantineMs = Number.isFinite(qRaw) && qRaw >= 15_000 ? qRaw : 120_000;

  const affected = [];
  for (const orgId of orgIds) {
    const uid = parseUserIdFromSpotifyOrgKey(orgId);
    let prefix = envPrefix;
    if (uid != null) {
      const o = organizationsStore.getCredentialOptionsForUser(uid);
      if (o && o.clientId) prefix = spotifyPipelineLog.clientIdPrefix(o.clientId);
    }
    if (!targetPrefix || prefix === targetPrefix || (!prefix && !targetPrefix)) {
      affected.push(orgId);
    }
  }

  console.error(
    `🛡️ TEMPO_SPOTIFY_FAILSAFE: ~${info.count30s} Spotify Web API calls in the last 30s (threshold ${info.max}). ` +
      `Suppressing nonessential Spotify API for ${affected.length}/${orgIds.length} host org(s) for ~${Math.round(quarantineMs / 1000)}s` +
      (targetPrefix ? ` (developer client_id prefix ${targetPrefix})` : '') +
      ' — live playback NOT quarantined; tokens/caches kept.'
  );

  let suppressed = 0;
  for (const orgId of affected) {
    try {
      const svc = multiTenantSpotify.getService(orgId);
      if (svc && typeof svc.applyTrafficBurstQuarantine === 'function') {
        svc.applyTrafficBurstQuarantine(quarantineMs, 'tempo_failsafe_burst');
        suppressed += 1;
      }
      // Do NOT lockAllLiveRoomsForSpotifyOrg — that is reserved for real Spotify 429 quarantine.
    } catch (e) {
      console.error('TEMPO_SPOTIFY_FAILSAFE suppress org', orgId, e);
    }
  }

  try {
    io.emit('spotify-failsafe', {
      message:
        'Tempo deferred nonessential Spotify API traffic after a high-volume burst. Live playback continues; library refresh may wait until the cooldown ends.',
      count30s: info.count30s,
      max: info.max,
      reason: 'web_api_30s_burst_nonessential_suppress',
      dominantClientIdPrefix: targetPrefix,
      suppressedOrgCount: suppressed,
      quarantineMs,
      disconnected: false,
      tokensCleared: false,
      cachesCleared: false,
      blocksPlayback: false,
      blocksNonEssential: true,
    });
  } catch (e) {
    console.error('TEMPO_SPOTIFY_FAILSAFE socket emit', e);
  }
});

function spotifyOrgForRoom(room) {
  if (!room) return 'DEFAULT';
  if (room.ownerUserId != null && Number.isFinite(Number(room.ownerUserId))) return `user_${room.ownerUserId}`;
  return room.organizationId || 'DEFAULT';
}

/** Playing / bingo-verify — same live lock as late-join pool-only deal. */
function roomIsLiveRound(room) {
  return room?.gameState === 'playing' || room?.gameState === 'paused_for_verification';
}

/** Any in-progress bingo round for this Spotify org key (shared Web API quota / quarantine). */
function orgHasAnyLiveRoom(orgKey) {
  const key = orgKey || 'DEFAULT';
  for (const room of rooms.values()) {
    if (spotifyOrgForRoom(room) !== key) continue;
    if (roomIsLiveRound(room)) return true;
  }
  return false;
}

catalogSpotify.setAnyLiveShowChecker(() => {
  for (const room of rooms.values()) {
    if (roomIsLiveRound(room)) return true;
  }
  return false;
});

/** True when this SpotifyService must refuse library/playlist traffic (live show or quarantine). */
function spotifyNonEssentialBlockedForOrg(orgKey, svc) {
  if (svc && typeof svc.isNonEssentialTrafficBlocked === 'function' && svc.isNonEssentialTrafficBlocked()) {
    return true;
  }
  if (svc && typeof svc.isQuarantined === 'function' && svc.isQuarantined()) return true;
  return orgHasAnyLiveRoom(orgKey);
}

function respondSpotifyNonEssentialBlocked(res, svc, message) {
  const quarantined = svc && typeof svc.isQuarantined === 'function' && svc.isQuarantined();
  const retryAfterSec =
    quarantined && typeof svc.getQuarantineRemainingSec === 'function'
      ? svc.getQuarantineRemainingSec()
      : undefined;
  const status = quarantined ? 429 : 503;
  return res.status(status).json({
    error: quarantined ? 'spotify_quarantine' : 'live_show_api_locked',
    code: quarantined ? 'spotify_quarantine' : 'live_show_api_locked',
    message:
      message ||
      (quarantined
        ? 'Spotify API quarantine active (recent 429).'
        : 'Playlist/library Spotify API is locked while a live round is in progress for this host. Playback controls still work; refresh playlists between rounds.'),
    ...(retryAfterSec != null ? { retryAfterSec } : {}),
  });
}

function spotifyFor(roomId) {
  const room = rooms.get(roomId);
  return multiTenantSpotify.getService(spotifyOrgForRoom(room));
}

/** True when playback uses host browser YouTube iframe (not Spotify Web API transport). */
function songUsesYoutubePlayback(song) {
  return !!(song && song.youtubeMusic === true);
}

/** True when playback uses host browser MusicKit JS (not Spotify Web API transport). */
function songUsesApplePlayback(song) {
  return !!(song && song.appleMusic === true);
}

/** Host-browser transport (YouTube iframe or MusicKit) — skip Spotify Connect. */
function songUsesHostBrowserPlayback(song) {
  return songUsesYoutubePlayback(song) || songUsesApplePlayback(song);
}

/** Host test mode: advance calls on snippet timer with zero Spotify player API calls. */
function roomSimulatesSpotifyPlayback(room) {
  return !!room?.simulateSpotifyPlayback;
}

function emitFeatureFlagsToHosts(roomId, room) {
  emitToHostOnly(roomId, room, 'feature-flags', roomFeatureFlags.view(room));
}

function sweepInactiveVirtualPlayers(roomId, room) {
  if (!room || roomFeatureFlags.isActive(room, 'virtual-players')) return;
  const { removedIds } = virtualPlayers.removeVirtualPlayers(room);
  if (!removedIds.length) return;
  dropVirtualBingoClaims(room, roomId, removedIds);
  for (const playerId of removedIds) {
    emitToHostAndDisplays(roomId, room, 'player-left', {
      playerId,
      playerName: 'Virtual player',
      playerCount: getNonHostPlayerCount(room),
    });
  }
  emitRoomPlayersRosterToHosts(roomId, room);
  sendPlayerCardUpdates(roomId, true);
}

/** Requests made during the previous round become this round's behavior before cards are dealt. */
function applyFeatureFlagsForRoundStart(roomId, room) {
  if (!room) return;
  roomFeatureFlags.noteRoundStarting(room);
  sweepInactiveVirtualPlayers(roomId, room);
  emitFeatureFlagsToHosts(roomId, room);
  emitRoomTipJar(roomId, room);
}

/** Spotify track ids are 22-char base62; YouTube video ids are often 11 chars. */
function looksLikeSpotifyTrackId(id) {
  const s = String(id || '');
  return s.length === 22 && /^[a-zA-Z0-9]{22}$/.test(s);
}

function looksLikeYoutubeVideoId(id) {
  const s = String(id || '');
  return s.length === 11 && /^[a-zA-Z0-9_-]{11}$/.test(s);
}

/**
 * Host payloads sometimes omit `youtubeMusic` on tracks; 5x15 card generation also replaces
 * finalizedSongOrder with ids only. Recover flags from playlist rows and/or id shape.
 */
function applyYoutubePlaybackHints(playlists, songs) {
  if (!Array.isArray(songs) || songs.length === 0) return songs;
  const ytPlaylistIds = new Set(
    (Array.isArray(playlists) ? playlists : [])
      .filter((p) => p && p.youtubeMusic === true)
      .map((p) => String(p.id))
  );
  let tagged = 0;
  const out = songs.map((s) => {
    if (!s || s.youtubeMusic === true) return s;
    const pid = s.sourcePlaylistId != null ? String(s.sourcePlaylistId) : '';
    if (pid && ytPlaylistIds.has(pid)) {
      tagged++;
      return { ...s, youtubeMusic: true };
    }
    if (!looksLikeSpotifyTrackId(s.id) && looksLikeYoutubeVideoId(s.id)) {
      tagged++;
      return { ...s, youtubeMusic: true };
    }
    return s;
  });
  if (tagged > 0) {
    routineServerLog(`🎬 Tagged ${tagged} song row(s) as YouTube playback (playlist metadata and/or id shape)`);
  }
  return out;
}

/**
 * Host payloads sometimes omit `appleMusic` on tracks. Recover from playlist rows.
 * If every playlist in the round is Apple Music, tag the whole deck (avoids Spotify locked-device path).
 */
function applyApplePlaybackHints(playlists, songs) {
  if (!Array.isArray(songs) || songs.length === 0) return songs;
  const applePlaylists = (Array.isArray(playlists) ? playlists : []).filter(
    (p) => p && p.appleMusic === true,
  );
  const allPlaylistsApple =
    Array.isArray(playlists) &&
    playlists.length > 0 &&
    playlists.every((p) => p && p.appleMusic === true);

  if (allPlaylistsApple) {
    let tagged = 0;
    const out = songs.map((s) => {
      if (!s) return s;
      if (s.appleMusic === true) return s;
      tagged++;
      return { ...s, appleMusic: true };
    });
    if (tagged > 0) {
      routineServerLog(`🍎 Tagged ${tagged} song row(s) as Apple Music (Apple-only playlist mix)`);
    }
    return out;
  }

  const applePlaylistIds = new Set(applePlaylists.map((p) => String(p.id)));
  let tagged = 0;
  const out = songs.map((s) => {
    if (!s || s.appleMusic === true) return s;
    const pid = s.sourcePlaylistId != null ? String(s.sourcePlaylistId) : '';
    if (pid && applePlaylistIds.has(pid)) {
      tagged++;
      return { ...s, appleMusic: true };
    }
    return s;
  });
  if (tagged > 0) {
    routineServerLog(`🍎 Tagged ${tagged} song row(s) as Apple Music playback (playlist metadata)`);
  }
  return out;
}

const DEFAULT_LETTER_REVEAL_INTERVAL_SEC = 15;
const MIN_LETTER_REVEAL_INTERVAL_SEC = 5;
const MAX_LETTER_REVEAL_INTERVAL_SEC = 120;

function clampLetterRevealIntervalSec(raw) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return DEFAULT_LETTER_REVEAL_INTERVAL_SEC;
  return Math.min(MAX_LETTER_REVEAL_INTERVAL_SEC, Math.max(MIN_LETTER_REVEAL_INTERVAL_SEC, n));
}

function letterRevealIntervalSecForRoom(room) {
  return clampLetterRevealIntervalSec(room?.letterRevealIntervalSec ?? DEFAULT_LETTER_REVEAL_INTERVAL_SEC);
}

const DEFAULT_PUBLIC_DISPLAY_TITLE_REVEAL_MODE = 'letter';

/** How projector shows song titles: letter-by-letter, full at clip start, or full at clip end. */
function publicDisplayTitleRevealModeForRoom(room) {
  const m = String(room?.publicDisplayTitleRevealMode || '').toLowerCase().replace(/-/g, '_');
  if (m === 'track_start' || m === 'beginning' || m === 'start') return 'track_start';
  if (m === 'track_end' || m === 'end') return 'track_end';
  return DEFAULT_PUBLIC_DISPLAY_TITLE_REVEAL_MODE;
}

/** When false, projector still reveals letters but hides the “Revealed: …” banner toast. */
function letterRevealToastEnabledForRoom(room) {
  return room?.publicDisplayLetterRevealToast !== false;
}

function emptyPublicDisplayRevealState(seqEpoch = 0) {
  return {
    revealSequence: [],
    songBaselines: {},
    carouselIndex: 0,
    seqEpoch: Math.max(0, Math.floor(Number(seqEpoch) || 0)),
  };
}

function ensurePublicDisplayRevealState(room) {
  if (!room.publicDisplayRevealState || typeof room.publicDisplayRevealState !== 'object') {
    room.publicDisplayRevealState = emptyPublicDisplayRevealState();
  }
  const s = room.publicDisplayRevealState;
  if (!Array.isArray(s.revealSequence)) s.revealSequence = [];
  if (!s.songBaselines || typeof s.songBaselines !== 'object') s.songBaselines = {};
  if (typeof s.carouselIndex !== 'number' || !Number.isFinite(s.carouselIndex)) s.carouselIndex = 0;
  if (typeof s.seqEpoch !== 'number' || !Number.isFinite(s.seqEpoch)) s.seqEpoch = 0;
  return s;
}

function publicDisplayRevealStateForClient(room) {
  const s = ensurePublicDisplayRevealState(room);
  return {
    revealSequence: [...s.revealSequence],
    songBaselines: { ...s.songBaselines },
    carouselIndex: Math.max(0, Math.floor(s.carouselIndex)),
    seqEpoch: Math.max(0, Math.floor(s.seqEpoch || 0)),
  };
}

function clearPublicDisplayRevealState(room) {
  const prevEpoch = ensurePublicDisplayRevealState(room).seqEpoch || 0;
  room.publicDisplayRevealState = emptyPublicDisplayRevealState(prevEpoch + 1);
}

/** Append-only reveal log: accept extensions; never shrink unless forceClear / new seqEpoch. */
function revealSequenceExtends(existing, incoming) {
  if (!Array.isArray(existing) || existing.length === 0) return true;
  if (!Array.isArray(incoming) || incoming.length < existing.length) return false;
  for (let i = 0; i < existing.length; i++) {
    if (existing[i] !== incoming[i]) return false;
  }
  return true;
}

function mergeSongBaselinesPreferLower(existing, incoming, raiseIds) {
  const out = { ...(existing && typeof existing === 'object' ? existing : {}) };
  if (!incoming || typeof incoming !== 'object') return out;
  const raise =
    raiseIds instanceof Set
      ? raiseIds
      : Array.isArray(raiseIds)
        ? new Set(raiseIds.filter((id) => typeof id === 'string' && id))
        : null;
  for (const [songId, baseline] of Object.entries(incoming)) {
    if (typeof songId !== 'string' || typeof baseline !== 'number' || !Number.isFinite(baseline)) continue;
    const floor = Math.max(0, Math.floor(baseline));
    const prev = out[songId];
    if (raise && raise.has(songId)) {
      // Call-time stamp: allow a correct higher baseline to beat a stale lower (e.g. backfill 0).
      out[songId] = typeof prev === 'number' && Number.isFinite(prev) ? Math.max(prev, floor) : floor;
      continue;
    }
    // Lower baseline = more revealed letters stay visible. Never raise (that blanks cards).
    out[songId] = typeof prev === 'number' && Number.isFinite(prev) ? Math.min(prev, floor) : floor;
  }
  return out;
}

function clearPublicDisplaySessionState(room) {
  clearPublicDisplayRevealState(room);
  room.lastDisplayWinner = null;
}

/** Clear per-player bingo-call locks so a player can call again this round. */
function clearPlayerBingoCallState(room) {
  if (!room?.players) return;
  virtualPlayers.resetForNewRound(room);
  room.players.forEach((player) => {
    player.hasBingo = false;
    player.patternComplete = false;
  });
}

/** Clear the per-round win cap so the next round can be won again. */
function clearPlayerRoundBingoWins(room) {
  if (!room?.players) return;
  room.players.forEach((player) => {
    player.hasOfficialRoundWin = false;
  });
}

/** Clear official win flags and per-card DQs (any_round mode / end of event / next round). */
function clearPlayerSessionBingoWins(room) {
  if (!room?.players) return;
  room.players.forEach((player) => {
    player.hasOfficialBingoWin = false;
    player.disqualifiedCardIds = [];
  });
  room.liveNightBoardRoundNumber = null;
}

function playerDisqualifiedCardIds(player) {
  return Array.isArray(player?.disqualifiedCardIds) ? player.disqualifiedCardIds : [];
}

function disqualifyPlayerBingoCard(player, cardId) {
  if (!player || !cardId) return;
  if (!Array.isArray(player.disqualifiedCardIds)) player.disqualifiedCardIds = [];
  const id = String(cardId);
  if (!player.disqualifiedCardIds.includes(id)) player.disqualifiedCardIds.push(id);
}

/**
 * Unofficial pattern complete: celebrate for the player, notify the room, do not pause.
 * Used for hybrid online players and one-win prior winners.
 */
function emitUnofficialBingoAck(io, room, roomId, socket, player, validationResult, reason) {
  player.hasBingo = true;
  const isPriorWin = reason === 'prior_session_win';
  const isPriorRoundWin = reason === 'prior_round_win';
  socket.emit('bingo-result', {
    success: true,
    hybridUnofficial: reason === 'hybrid_remote',
    priorWinUnofficial: isPriorWin,
    priorRoundUnofficial: isPriorRoundWin,
    message: isPriorWin
      ? 'You completed the pattern! (You already won this event — the round continues.)'
      : isPriorRoundWin
        ? 'You completed the pattern! (You already won this round — it continues for everyone else.)'
        : 'You completed the pattern! (Online — the round continues until an in-person player wins.)',
    awaitingVerification: false,
    isWinner: false,
  });
  io.to(roomId).emit('bingo-remote-unofficial', {
    playerId: socket.id,
    playerName: player.name,
    patternType: validationResult.type || room.pattern,
    timestamp: Date.now(),
    reason,
  });
  routineServerLog(
    isPriorWin
      ? `🏅 Prior-winner unofficial bingo for ${player.name} (one_win policy)`
      : `🌐 Remote hybrid bingo (unofficial) for ${player.name}`,
  );
  if (player.playerUserId != null) {
    void playerAccountsStore
      .recordBingoCalled(db, player.playerUserId, playerStatsContext(room, player))
      .then((rows) => {
        if (rows) player.achievements = playerAchievements.compactPublicRows(rows);
      })
      .catch((e) => console.warn('recordBingoCalled achievements:', e?.message || e));
  }
}

/** Wipe pool layout + card caches when advancing rounds (reset-game / saved-round start). */
function clearRoundScopedRoomState(room, roomId, opts = {}) {
  if (!room) return;
  const { clearPlayerSessions = true, resetPlayerCardState = true } = opts;

  room.oneBySeventyFivePool = [];
  room.fiveByFifteenColumnsIds = null;
  room.fiveByFifteenColumns = null;
  room.fiveByFifteenPlaylistNames = null;
  room.fiveByFifteenMeta = null;
  room.finalizedSongs = [];
  room.finalizedSongOrder = null;

  if (room.bingoCards) room.bingoCards.clear();
  else room.bingoCards = new Map();
  if (room.clientCards) room.clientCards.clear();
  else room.clientCards = new Map();
  room.playerDataRoundToken = null;

  if (clearPlayerSessions && roomId) {
    void clearPlayerDataForRoom(roomId);
  }

  // Always unlock bingo calls when wiping round scope (even if card refs are kept briefly).
  clearPlayerBingoCallState(room);
  clearPlayerRoundBingoWins(room);
  if (resetPlayerCardState && room.players) {
    room.players.forEach((player) => {
      player.bingoCard = null;
    });
  }
}

function currentRoundPoolIdSet(room) {
  const ids = new Set();
  if (!room) return ids;

  const addId = (raw) => {
    if (raw != null && String(raw).trim() !== '') ids.add(String(raw));
  };
  const addFromSongs = (list) => {
    if (!Array.isArray(list)) return;
    for (const s of list) {
      if (typeof s === 'string') addId(s);
      else if (s?.id) addId(s.id);
    }
  };

  addFromSongs(room.playlistSongs);
  addFromSongs(room.finalizedSongOrder);
  addFromSongs(room.finalizedSongs);
  if (Array.isArray(room.oneBySeventyFivePool)) {
    for (const s of room.oneBySeventyFivePool) addId(s?.id);
  }
  if (Array.isArray(room.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5) {
    for (const col of room.fiveByFifteenColumnsIds) {
      if (Array.isArray(col)) {
        for (const id of col) addId(id);
      }
    }
  }
  return ids;
}

function bingoCardMatchesCurrentRoundPool(room, card) {
  if (!card?.squares?.length || !room) return false;
  const poolIds = currentRoundPoolIdSet(room);
  if (poolIds.size < 25) return true;
  for (const sq of card.squares) {
    const sid = sq?.songId;
    if (!sid || sid === 'FREE' || sid === '__FREE_SPACE__' || sq?.isFreeSpace) continue;
    if (!poolIds.has(String(sid))) return false;
  }
  return true;
}

/** Resolve a player's live card list from socket map, player object, or stable clientId cache. */
function resolveActivePlayerCards(room, player, playerId) {
  if (!room || !player || player.isHost || player.name === 'Display') return [];

  // Prefer the longest pool-valid list. A stale 1-card socket entry must not beat
  // clientCards/player.bingoCards with 2–3 cards (that was wiping second cards on rebind).
  const candidates = [];
  const bySocket = playerBingoCards.asBingoCardList(room.bingoCards?.get(playerId));
  if (bySocket.length && bySocket.every((c) => bingoCardMatchesCurrentRoundPool(room, c))) {
    candidates.push(bySocket);
  }

  const byPlayerList = playerBingoCards.asBingoCardList(player.bingoCards);
  if (
    byPlayerList.length &&
    byPlayerList.every((c) => bingoCardMatchesCurrentRoundPool(room, c))
  ) {
    candidates.push(byPlayerList);
  } else {
    const byPlayerSingular = playerBingoCards.asBingoCardList(player.bingoCard);
    if (
      byPlayerSingular.length &&
      byPlayerSingular.every((c) => bingoCardMatchesCurrentRoundPool(room, c))
    ) {
      candidates.push(byPlayerSingular);
    }
  }

  const clientId = player.clientId;
  if (clientId && room.clientCards?.has(clientId)) {
    const byClient = playerBingoCards.asBingoCardList(room.clientCards.get(clientId));
    if (byClient.length && byClient.every((c) => bingoCardMatchesCurrentRoundPool(room, c))) {
      candidates.push(byClient);
    }
  }

  if (!candidates.length) return [];
  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    if (candidates[i].length > best.length) best = candidates[i];
  }
  return best;
}

/** After restore/rejoin: pad dealt cards up to room.maxPlayerBingoCards. */
async function ensurePlayerCardsFilledToRoomMax(roomId, room, playerId, player) {
  if (!room || !player || player.isHost || player.name === 'Display') return false;
  const max = cardAllowanceForRoomPlayer(room, player);
  let have = resolveActivePlayerCards(room, player, playerId);
  if (have.length >= max) return false;
  if (have.length === 0) return false;
  routineServerLog(
    `🃏 Padding cards for ${player.name}: ${have.length}→${max} (restore left them under their allowance)`,
  );
  await generateBingoCardForPlayer(roomId, playerId, { append: true, fillToMax: true });
  have = resolveActivePlayerCards(room, player, playerId);
  return have.length > 0 && have.length <= max;
}

/** Resolve primary (first) card — legacy callers. */
function resolveActivePlayerCard(room, player, playerId) {
  return resolveActivePlayerCards(room, player, playerId)[0] || null;
}

/** Re-key in-memory cards onto current player socket ids (survives disconnect/reconnect). */
function rebindBingoCardsToActivePlayers(room) {
  if (!room?.players) return 0;
  if (!room.bingoCards) room.bingoCards = new Map();
  if (!room.clientCards) room.clientCards = new Map();

  let rebound = 0;
  for (const [playerId, player] of room.players.entries()) {
    if (!player || player.isHost || player.name === 'Display') continue;

    const cards = resolveActivePlayerCards(room, player, playerId);
    if (!cards.length) continue;

    const missingFree =
      resolveRoomUsesFreeSpace(room, cards) && cards.some((c) => !bingoCardHasFreeCenter(c));
    storePlayerBingoCards(room, playerId, player, cards);
    if (missingFree) {
      const fixed = resolveActivePlayerCards(room, player, playerId);
      emitBingoCardsToSocket(playerId, fixed, { isNewCard: false, room });
    }
    rebound++;
  }
  return rebound;
}

async function buildHostPlayerCardsData(room) {
  rebindBingoCardsToActivePlayers(room);
  const playedSongs = playedSongIdsForHostPlayerCards(room);
  const playerCardsData = {};

  if (room?.players) {
    for (const [playerId, player] of room.players.entries()) {
      if (!player || player.isHost || player.name === 'Display') continue;
      const cards = resolveActivePlayerCards(room, player, playerId);
      if (!cards.length && !manualPlayerExtras.manualPlayerExtrasEnabled(room)) continue;
      if (player.playerUserId != null && player.achievements === undefined) {
        await refreshPlayerAchievementCache(player);
      }
      playerCardsData[playerId] = hostPlayerCardEmitPayload(room, playerId, cards, playedSongs);
    }
  }

  return playerCardsData;
}

function cardRecoveryCooldownKey(player, playerId) {
  if (player?.clientId) return `c:${player.clientId}`;
  if (player?.name) return `n:${String(player.name).toLowerCase()}`;
  return `p:${playerId}`;
}

/** Host card polling must not re-pump late-join deals every few seconds after a soft failure. */
function shouldSkipCardRecovery(room, player, playerId) {
  const until = room?._cardRecoveryCooldownUntil?.get(cardRecoveryCooldownKey(player, playerId));
  return typeof until === 'number' && Date.now() < until;
}

function markCardRecoveryCooldown(room, player, playerId, reason) {
  if (!room) return;
  if (!room._cardRecoveryCooldownUntil) room._cardRecoveryCooldownUntil = new Map();
  let ms = 180_000; // 3 min — enough to stop request-player-cards retry storms
  try {
    const rid = room.id;
    if (rid) {
      const sp = spotifyFor(rid);
      if (typeof sp?.isQuarantined === 'function' && sp.isQuarantined()) {
        const remSec =
          typeof sp.getQuarantineRemainingSec === 'function' ? sp.getQuarantineRemainingSec() : 0;
        // Cap so a 13h Spotify Retry-After doesn't permanently strand late-joiners after pool is fine.
        ms = Math.max(ms, Math.min(Math.max(0, remSec) * 1000, 10 * 60_000));
      }
    }
  } catch {
    /* spotifyFor may throw if room has no tokens — keep default cooldown */
  }
  const key = cardRecoveryCooldownKey(player, playerId);
  room._cardRecoveryCooldownUntil.set(key, Date.now() + ms);
  routineServerLog(
    `⏳ Card recovery cooldown ${Math.round(ms / 1000)}s for ${player?.name || playerId}` +
      (reason ? ` (${reason})` : ''),
  );
}

function clearCardRecoveryCooldown(room, player, playerId) {
  room?._cardRecoveryCooldownUntil?.delete(cardRecoveryCooldownKey(player, playerId));
}

async function ensureActivePlayersHaveCards(roomId, room) {
  if (!room?.players) return 0;
  const live =
    room.gameState === 'playing' || room.gameState === 'paused_for_verification';
  if (!live) return 0;

  const hasPool =
    (Array.isArray(room.playlistSongs) && room.playlistSongs.length > 0) ||
    (Array.isArray(room.finalizedSongOrder) && room.finalizedSongOrder.length > 0) ||
    (Array.isArray(room.oneBySeventyFivePool) && room.oneBySeventyFivePool.length > 0) ||
    (Array.isArray(room.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5);
  if (!hasPool) return 0;

  rebindBingoCardsToActivePlayers(room);

  let dealt = 0;
  for (const [playerId, player] of room.players.entries()) {
    if (!player || player.isHost || player.name === 'Display') continue;
    let have = resolveActivePlayerCards(room, player, playerId);
    if (have.length >= cardAllowanceForRoomPlayer(room, player)) {
      clearCardRecoveryCooldown(room, player, playerId);
      continue;
    }

    // Prefer restore (saved-round cache / clientCards / DB) over dealing a new card mid-round.
    if (room.activeSavedRoundCardKey) {
      const prior = savedRoundCardsForPlayer(
        room,
        room.activeSavedRoundCardKey,
        playerId,
        player,
      );
      if (
        prior.length &&
        prior.every((c) => bingoCardMatchesCurrentRoundPool(room, c))
      ) {
        storePlayerBingoCards(room, playerId, player, prior);
        emitBingoCardsToSocket(playerId, prior, { isNewCard: false, room });
        if (prior.length < cardAllowanceForRoomPlayer(room, player)) {
          try {
            await ensurePlayerCardsFilledToRoomMax(roomId, room, playerId, player);
            dealt++;
          } catch (e) {
            console.error(`❌ Pad after saved-round restore failed for ${player.name}:`, e?.message || e);
          }
        }
        clearCardRecoveryCooldown(room, player, playerId);
        continue;
      }
    }

    const sock = typeof io !== 'undefined' ? io.sockets?.sockets?.get(playerId) : null;
    if (sock) {
      try {
        const restored = await restoreAndEmitBingoCardForJoiner(room, sock, player.clientId);
        if (restored) {
          have = resolveActivePlayerCards(room, player, playerId);
          if (have.length < cardAllowanceForRoomPlayer(room, player)) {
            try {
              await ensurePlayerCardsFilledToRoomMax(roomId, room, playerId, player);
              dealt++;
            } catch (e) {
              console.error(`❌ Pad after restore failed for ${player.name}:`, e?.message || e);
            }
          }
          clearCardRecoveryCooldown(room, player, playerId);
          continue;
        }
      } catch (e) {
        console.error(`❌ Restore before recovery deal failed for ${player.name}:`, e?.message || e);
      }
    }

    have = resolveActivePlayerCards(room, player, playerId);
    if (have.length >= cardAllowanceForRoomPlayer(room, player)) {
      clearCardRecoveryCooldown(room, player, playerId);
      continue;
    }

    if (shouldSkipCardRecovery(room, player, playerId)) continue;
    try {
      routineServerLog(`🔄 Dealing missing card for ${player.name} (active player recovery)`);
      const card = await generateBingoCardForPlayer(roomId, playerId, {
        append: have.length > 0,
        fillToMax: true,
      });
      if (card) {
        clearCardRecoveryCooldown(room, player, playerId);
        dealt++;
      } else {
        markCardRecoveryCooldown(room, player, playerId, 'deal returned empty');
      }
    } catch (e) {
      console.error(`❌ Failed recovery deal for ${player.name}:`, e?.message || e);
      markCardRecoveryCooldown(room, player, playerId, e?.message || 'deal threw');
    }
  }
  return dealt;
}

function refreshRoomRoundToken(room) {
  if (!room) return;
  room.playerDataRoundToken = playersStore.buildRoundTokenFromRoom(room);
}

function persistAllDealtCardsRoundToken(room) {
  if (!room?.players || !room.bingoCards) return;
  refreshRoomRoundToken(room);
  for (const [pid, player] of room.players.entries()) {
    if (!player || player.isHost || player.name === 'Display') continue;
    const cards = playerBingoCards.asBingoCardList(room.bingoCards.get(pid));
    if (cards.length) void persistPlayerDataCard(room, player, cards);
  }
}

/** Prep round switch / refinalize while waiting — drop stale call log from the prior round. */
function resetRoomCallHistoryForPrepSwitch(room) {
  if (!room) return false;
  if (room.gameState === 'playing' || room.gameState === 'paused_for_verification') {
    return false;
  }
  callState.resetCalls(room);
  room.currentSongIndex = 0;
  room.currentSongStartMs = 0;
  room.songStartAtMs = null;
  clearPublicDisplaySessionState(room);
  return true;
}

function emitRoomCallLogReset(roomId, room) {
  const payload = {
    isPlaying: room.gameState === 'playing',
    ...patternMetaForClient(room),
    currentSong: null,
    snippetLength: room.snippetLength || 30,
    playerCount: getNonHostPlayerCount(room),
    gameState: room.gameState,
    winners: room.winners || [],
    roundWinners: room.roundWinners || [],
    publicDisplayFontSize: room.publicDisplayFontSize || 1.0,
    publicDisplayCallListMode: room.publicDisplayCallListMode || 'auto',
    letterRevealIntervalSec: letterRevealIntervalSecForRoom(room),
    publicDisplayTitleRevealMode: publicDisplayTitleRevealModeForRoom(room),
    publicDisplayLetterRevealToast: letterRevealToastEnabledForRoom(room),
    venueBranding: venueBrandingForRoom(room),
    tipJar: tipJarForRoom(room),
    playedSongs: [],
    playedSongIds: [],
    totalPlayedCount: 0,
    currentSongIndex: 0,
    totalSongs: room.playlistSongs?.length || 0,
    syncTimestamp: Date.now(),
    hybridInPersonPlusOnline: !!room.hybridInPersonPlusOnline,
    simulateSpotifyPlayback: roomSimulatesSpotifyPlayback(room),
    mixFinalized: !!room.mixFinalized,
  };
  Object.assign(payload, publicDisplayRoomStateExtras(room));
  emitRoomStateSplit(roomId, room, payload);
  emitToHostAndDisplays(roomId, room, 'display-reveal-state', publicDisplayRevealStateForClient(room));
}

/** Room-state / sync-state fields for public display reconnect (letters, carousel, bingo UI). */
/** Five column letters for cards / call list headers (host pref, e.g. BINGO / TEMPO / TONES). */
function sanitizeBingoColumnLetters(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  return cleaned.length === 5 ? cleaned : null;
}

function bingoColumnLettersForRoom(room) {
  return sanitizeBingoColumnLetters(room?.bingoColumnLetters) || 'BINGO';
}

function sanitizeRoundPrizeText(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 120);
}

function sanitizeRoundNameText(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 80);
}

function sanitizeRoundPlaylistNames(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 12).map((name) =>
    typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 120) : '',
  );
}

function playlistNamesEqualIgnoreOrder(a, b) {
  const norm = (raw) =>
    sanitizeRoundPlaylistNames(raw)
      .map((name) => String(name || '').trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join('\0');
  return norm(a) === norm(b) && norm(a).length > 0;
}

function roomIsLivePlay(room) {
  return room?.gameState === 'playing' || room?.gameState === 'paused_for_verification';
}

function fiveByFifteenColumnIdSet(room) {
  const cols = room?.fiveByFifteenColumnsIds;
  if (!Array.isArray(cols) || cols.length !== 5) return null;
  const ids = new Set();
  for (const col of cols) {
    if (!Array.isArray(col)) return null;
    for (const id of col) {
      if (id != null && String(id).trim()) ids.add(String(id));
    }
  }
  return ids.size > 0 ? ids : null;
}

/**
 * The stored 5×15 columns belong to this deck. An empty deck (prep, before songs load)
 * keeps them. A 1×75 deck that doesn't share those ids does not.
 */
function fiveByFifteenColumnsMatchCurrentDeck(room) {
  const colSet = fiveByFifteenColumnIdSet(room);
  if (!colSet) return false;
  const deck = Array.isArray(room?.playlistSongs) ? room.playlistSongs : [];
  const deckIds = deck
    .map((song) => (song && song.id != null ? String(song.id).trim() : ''))
    .filter(Boolean);
  if (deckIds.length === 0) return true;
  let hit = 0;
  for (const id of deckIds) {
    if (colSet.has(id)) hit += 1;
  }
  return hit >= Math.ceil(deckIds.length * 0.8);
}

function singlePlaylistTitle(list) {
  if (!Array.isArray(list) || list.length !== 1) return '';
  const row = list[0];
  if (typeof row === 'string') return row.trim();
  return String(row?.name || '').trim();
}

/** Title for the 1×75 bar: the one playlist, not the previous round's five categories. */
function oneBy75HeaderName(room) {
  if (!room) return '';
  const current = sanitizeRoundPlaylistNames(room.currentRoundPlaylistNames).filter((name) =>
    String(name || '').trim(),
  );
  if (current.length === 1) return current[0];
  const fromLists =
    singlePlaylistTitle(room.playlists) || singlePlaylistTitle(room.finalizedPlaylists);
  if (fromLists) return fromLists;
  const deck = []
    .concat(Array.isArray(room.playlistSongs) ? room.playlistSongs : [])
    .concat(Array.isArray(room.finalizedSongs) ? room.finalizedSongs : []);
  const counts = new Map();
  for (const song of deck) {
    const name = String(song?.sourcePlaylistName || song?.originPlaylistName || '').trim();
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  let best = '';
  let bestN = 0;
  let total = 0;
  for (const [name, n] of counts) {
    total += n;
    if (n > bestN) {
      best = name;
      bestN = n;
    }
  }
  if (best && total > 0 && bestN >= Math.ceil(total * 0.8)) return best;
  const roundName = sanitizeRoundNameText(room.currentRoundName || '');
  return roundName || '';
}

/** Drop a previous round's 5×15 columns when the songs on the room are a different mix. */
function clearStaleFiveByFifteenIfDeckMoved(room) {
  if (!room || !fiveByFifteenColumnIdSet(room)) return false;
  if (fiveByFifteenColumnsMatchCurrentDeck(room)) return false;
  const staleNames = sanitizeRoundPlaylistNames(room.fiveByFifteenPlaylistNames);
  room.fiveByFifteenColumnsIds = null;
  room.fiveByFifteenColumns = null;
  room.fiveByFifteenPlaylistNames = null;
  room.fiveByFifteenMeta = null;
  const current = sanitizeRoundPlaylistNames(room.currentRoundPlaylistNames);
  if (playlistNamesEqualIgnoreOrder(current, staleNames)) {
    const title = oneBy75HeaderName({ ...room, currentRoundPlaylistNames: [] });
    room.currentRoundPlaylistNames = title ? [title] : [];
  }
  routineServerLog('🧹 Cleared stale 5×15 columns — current deck is not that mix');
  return true;
}

/**
 * Live play: 5×15 column names win only while those columns are still this round's songs.
 * Prep / waiting: host round-display-meta wins so headers can change with the selected round.
 */
function authoritativeRoundPlaylistNames(room) {
  const current = sanitizeRoundPlaylistNames(room?.currentRoundPlaylistNames);
  const five = sanitizeRoundPlaylistNames(room?.fiveByFifteenPlaylistNames);
  const fiveOk =
    five.filter((name) => String(name || '').trim()).length === 5 &&
    fiveByFifteenColumnsMatchCurrentDeck(room);
  if (roomIsLivePlay(room) && fiveOk) return five;
  if (current.some((name) => String(name || '').trim())) return current;
  if (fiveOk) return five;
  return current;
}

function syncCurrentRoundPlaylistNamesFromFiveByFifteen(room) {
  if (!room) return;
  const five = sanitizeRoundPlaylistNames(room.fiveByFifteenPlaylistNames);
  if (five.filter((name) => String(name || '').trim()).length !== 5) return;
  room.currentRoundPlaylistNames = five;
}

/** Drop stale 5×15 / 1×75 display pools when host switches prep rounds (headers must unlock). */
function clearPublicDisplayPoolLayout(room) {
  if (!room) return;
  room.oneBySeventyFivePool = null;
  room.fiveByFifteenColumnsIds = null;
  room.fiveByFifteenColumns = null;
  room.fiveByFifteenPlaylistNames = null;
  room.fiveByFifteenMeta = null;
}

function sanitizeHttpUrl(raw, maxLen = 2000) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, maxLen);
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString();
  } catch {
    return '';
  }
}

function detectSponsorMediaKind(mediaUrl, explicit) {
  if (explicit === 'video' || explicit === 'image') return explicit;
  if (typeof mediaUrl === 'string' && /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(mediaUrl)) return 'video';
  return 'image';
}

function sanitizeSponsorScreenConfig(raw = {}) {
  const mediaUrl = sanitizeHttpUrl(raw.mediaUrl, 2000);
  const qrUrl = sanitizeHttpUrl(raw.qrUrl, 2000);
  const text =
    typeof raw.text === 'string' ? raw.text.replace(/\s+/g, ' ').trim().slice(0, 280) : '';
  const mediaKind = detectSponsorMediaKind(mediaUrl, raw.mediaKind);
  return { mediaUrl, text, qrUrl, mediaKind };
}

function sponsorScreenForClient(room) {
  const cfg = sanitizeSponsorScreenConfig(room.sponsorScreen || {});
  return {
    mediaUrl: cfg.mediaUrl || '',
    text: cfg.text || '',
    qrUrl: cfg.qrUrl || '',
    mediaKind: cfg.mediaKind === 'video' ? 'video' : 'image',
    visible: room.sponsorScreenVisible === true,
  };
}

function roomAllowsSponsorScreenShow(room) {
  const gs = room?.gameState;
  // Never during a live round (playing or paused for bingo verify).
  return gs !== 'playing' && gs !== 'paused_for_verification';
}

function hideSponsorScreen(room) {
  if (!room) return false;
  if (room.sponsorScreenVisible !== true) return false;
  room.sponsorScreenVisible = false;
  return true;
}

/** Public playlist header: five column titles, or one line when the round is not in column mode. */
function publicHeaderLayout(room) {
  if (roomIsLivePlay(room)) {
    if (room?.poolLayout === 'one_list') return 'one_list';
    if (room?.poolLayout === 'columns') return 'columns';
    const five =
      Array.isArray(room?.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5;
    return five ? 'columns' : 'one_list';
  }
  if (room?.displayPoolLayout === 'columns' || room?.displayPoolLayout === 'one_list') {
    return room.displayPoolLayout;
  }
  if (room?.poolLayout === 'columns') return 'columns';
  return 'one_list';
}

function publicDisplayRoomStateExtras(room) {
  const pending =
    room.gameState === 'paused_for_verification' &&
    Array.isArray(room.bingoVerificationQueue) &&
    room.bingoVerificationQueue.length > 0;
  const head = pending ? room.bingoVerificationQueue[0]?.verificationData : null;
  const prize = sanitizeRoundPrizeText(room.currentRoundPrize || '');
  const roundName = sanitizeRoundNameText(room.currentRoundName || '');
  const playlistNames = authoritativeRoundPlaylistNames(room);
  const ladder = ladderForClient(room.patternPrizeLadder);
  return {
    publicDisplayRevealState: publicDisplayRevealStateForClient(room),
    bingoVerificationPending: pending,
    bingoVerificationPlayerName: head?.playerName ? String(head.playerName) : null,
    lastDisplayWinner: room.lastDisplayWinner || null,
    bingoColumnLetters: bingoColumnLettersForRoom(room),
    maxPlayerBingoCards: maxPlayerBingoCardsForRoom(room),
    maxSongRequestsPerPlayer: maxSongRequestsPerPlayerForRoom(room),
    manualPlayerExtras: manualPlayerExtras.manualPlayerExtrasEnabled(room),
    bingoWinPolicy: bingoWinPolicyForRoom(room),
    oneWinPerRound: oneWinPerRoundForRoom(room),
    currentRoundName: roundName || null,
    currentRoundPrize: prize || null,
    currentRoundPlaylistNames: playlistNames,
    poolLayout: publicHeaderLayout(room),
    showNightBoard: room.showNightBoard === true,
    sponsorScreen: sponsorScreenForClient(room),
    // Null when this round has no ladder, so a sync cannot leave the previous round's prizes up.
    patternPrizeLadder: ladder && ladder.length >= 2 ? ladder : null,
  };
}

function snippetElapsedMsForRoom(room) {
  const snippetMs = (room?.snippetLength || 30) * 1000;
  // While paused, the clip clock is frozen at the moment the host hit pause. A newer
  // songStartAtMs means a new clip started (skip/next while paused) — drop the stale freeze.
  if (room?.snippetPausedElapsedMs != null && Number.isFinite(room.snippetPausedElapsedMs)) {
    if (
      typeof room.songStartAtMs === 'number' &&
      typeof room.snippetPausedAtMs === 'number' &&
      room.songStartAtMs > room.snippetPausedAtMs
    ) {
      room.snippetPausedElapsedMs = null;
      room.snippetPausedAtMs = null;
    } else {
      return Math.min(snippetMs, Math.max(0, room.snippetPausedElapsedMs));
    }
  }
  if (!room?.songStartAtMs || typeof room.songStartAtMs !== 'number') return 0;
  return Math.min(snippetMs, Math.max(0, Date.now() - room.songStartAtMs));
}

function expectedPlaybackProgressMsForRoom(room) {
  const clipElapsedMs = room?.songStartAtMs && typeof room.songStartAtMs === 'number'
    ? Math.max(0, Date.now() - room.songStartAtMs)
    : 0;
  const startOffsetMs = room?.currentSongStartMs && typeof room.currentSongStartMs === 'number'
    ? Math.max(0, room.currentSongStartMs)
    : 0;
  return startOffsetMs + clipElapsedMs;
}

function syncClipClockFromPlaybackProgress(room, playbackProgressMs) {
  if (!room || typeof room !== 'object') return;
  const progressMs =
    typeof playbackProgressMs === 'number' && Number.isFinite(playbackProgressMs)
      ? Math.max(0, playbackProgressMs)
      : 0;
  const startOffsetMs =
    room.currentSongStartMs && typeof room.currentSongStartMs === 'number'
      ? Math.max(0, room.currentSongStartMs)
      : 0;
  const clipElapsedMs = Math.max(0, progressMs - startOffsetMs);
  room.songStartAtMs = Date.now() - clipElapsedMs;
}

function emitCurrentSongPlayingToSocket(socket, room) {
  if (!socket || !room?.currentSong?.id || !room.snippetLength) return;
  // Never push currently-playing identity to player phones (cheat / auto-mark vector).
  if (!isStaffRoomSocket(room, socket.id)) return;
  const idx = room.currentSongIndex || 0;
  socket.emit('song-playing', buildSongPlayingPayload(room, room.currentSong, idx));
}

function emitSongPlayingToRoom(roomId, room, song, currentIndex) {
  if (!roomId || !room || !song?.id) return;
  const fallbackIndex =
    typeof room.currentSongIndex === 'number' && room.currentSongIndex >= 0 ? room.currentSongIndex : 0;
  const idx =
    typeof currentIndex === 'number' && currentIndex >= 0
      ? currentIndex
      : Array.isArray(room.playlistSongs)
        ? Math.max(
            0,
            room.playlistSongs.findIndex((candidate) => candidate?.id === song.id),
          )
        : fallbackIndex;
  // Host + projector only — players mark from the PA / board, not socket call identity.
  emitToHostAndDisplays(roomId, room, 'song-playing', buildSongPlayingPayload(room, song, idx));
}

function storeLastDisplayWinnerFromBingoCalled(room, payload) {
  if (!payload?.playerName || !payload?.winningCard || !Array.isArray(payload.winningCard.squares)) return;
  const prize = sanitizeRoundPrizeText(payload.prize || '');
  room.lastDisplayWinner = {
    playerName: String(payload.playerName),
    squares: payload.winningCard.squares,
    winningPositions: Array.isArray(payload.winningPositions) ? payload.winningPositions : [],
    pattern: typeof payload.pattern === 'string' ? payload.pattern : 'line',
    ...(prize ? { prize } : {}),
  };
}

/** How long Tonight's winners list stays on the projector after a round win. */
const NIGHT_BOARD_AUTO_HIDE_MS = 14_000;

function clearNightBoardAutoHideTimer(room) {
  if (!room?._nightBoardAutoHideTimer) return;
  clearTimeout(room._nightBoardAutoHideTimer);
  room._nightBoardAutoHideTimer = null;
}

/**
 * Show/hide the night winners board on the projector.
 * Default: stay up until the call board updates (start-game / set-round) — no timed auto-hide.
 */
function setRoomNightBoardVisible(room, roomId, visible, opts = {}) {
  if (!room || !roomId) return;
  clearNightBoardAutoHideTimer(room);
  room.showNightBoard = visible === true;
  io.to(roomId).emit('night-board-visibility', {
    visible: room.showNightBoard,
    roundWinners: room.roundWinners || [],
  });
  if (!room.showNightBoard) return;
  // Only schedule auto-hide when explicitly requested (legacy / rare).
  const autoHideMs = opts.autoHideMs;
  if (autoHideMs === false || autoHideMs == null) return;
  const ms =
    typeof autoHideMs === 'number' && Number.isFinite(autoHideMs)
      ? Math.max(4_000, autoHideMs)
      : NIGHT_BOARD_AUTO_HIDE_MS;
  room._nightBoardAutoHideTimer = setTimeout(() => {
    room._nightBoardAutoHideTimer = null;
    if (!rooms.has(roomId) || rooms.get(roomId) !== room) return;
    if (!room.showNightBoard) return;
    room.showNightBoard = false;
    room.lastDisplayWinner = null;
    io.to(roomId).emit('night-board-visibility', {
      visible: false,
      roundWinners: room.roundWinners || [],
    });
    io.to(roomId).emit('public-winner-dismissed');
    routineServerLog(`🏆 Night board auto-hidden for room ${roomId}`);
  }, ms);
}

/** After round win: drop the winner card and pin Tonight's winners until the call list updates. */
function revealWinnersBoardBetweenRounds(room, roomId) {
  if (!room || !roomId) return;
  room.lastDisplayWinner = null;
  io.to(roomId).emit('public-winner-dismissed');
  setRoomNightBoardVisible(room, roomId, true);
  routineServerLog(`🏆 Winners board revealed between rounds for room ${roomId}`);
}

/** Call list is taking over the projector — clear card + winners list. */
function clearProjectorWinnerOverlays(room, roomId) {
  if (!room || !roomId) return;
  room.lastDisplayWinner = null;
  clearNightBoardAutoHideTimer(room);
  const wasBoard = room.showNightBoard === true;
  room.showNightBoard = false;
  io.to(roomId).emit('public-winner-dismissed');
  if (wasBoard) {
    io.to(roomId).emit('night-board-visibility', {
      visible: false,
      roundWinners: room.roundWinners || [],
    });
  }
}

const YOUTUBE_FALLBACK_DURATION_MS = 10 * 60 * 1000;

function computeSnippetRandomStartMs(room, song) {
  if (!room.randomStarts || room.randomStarts === 'none') return 0;
  const snippetMs = (room.snippetLength || 30) * 1000;
  const bufferMs = 1500;
  const durationMs =
    Number.isFinite(song.duration) && Number(song.duration) > 0
      ? Math.max(0, Number(song.duration))
      : YOUTUBE_FALLBACK_DURATION_MS;
  let startMs = 0;
  if (room.randomStarts === 'early') {
    const maxStartMs = 90000;
    const safeWindow = Math.min(maxStartMs, Math.max(0, durationMs - snippetMs - bufferMs));
    if (safeWindow > 3000) startMs = Math.floor(Math.random() * safeWindow);
  } else if (room.randomStarts === 'random') {
    const safeWindow = Math.max(0, durationMs - snippetMs - bufferMs - 30000);
    if (safeWindow > 3000) startMs = Math.floor(Math.random() * safeWindow);
  }
  return startMs;
}

/**
 * Normalize track duration to milliseconds.
 * Some playlist merges store Spotify `duration` in seconds (~180–600); treat small values as seconds.
 */
function normalizeTrackDurationMs(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  // Values under 10s-as-ms are almost certainly seconds (e.g. 210 → 3:30).
  if (n < 10000) return Math.round(n * 1000);
  return Math.round(n);
}

/** Prefer duration_ms, then duration (ms or seconds). Used for Random Starts + pool meta. */
function pickSongDurationMs(song) {
  if (!song || typeof song !== 'object') return null;
  return normalizeTrackDurationMs(song.duration_ms) ?? normalizeTrackDurationMs(song.duration);
}

/** Spread onto song/meta payloads so ID rematerialize keeps Random Starts honest. */
function durationFieldsFromSong(song) {
  const ms = pickSongDurationMs(song);
  return ms != null ? { duration: ms } : {};
}

/**
 * Spotify rows in room.playlistSongs often omit `duration` after ID-only finalized reorder merges.
 * Use duration_ms when present, then duration. Returns null when unknown — callers must NOT
 * invent a long fake length (that seeks past EOF → silent play + early-fail skip cascades).
 */
function resolveSpotifyTrackDurationMsForRandomStart(song, contextLabel) {
  const resolved = pickSongDurationMs(song);
  if (resolved != null) return resolved;
  routineServerLog(
    `⚠️ Random start (${contextLabel || 'spotify'}): missing/zero duration on "${song?.name || song?.id || '?'}" (raw=${song?.duration_ms ?? song?.duration}) — using intro-only offset (no 10min fallback)`,
  );
  return null;
}

/** Randomized start offset (ms) for Spotify transport — mirrors early/full-track logic with resilient duration. */
function computeSpotifySnippetRandomStartMs(room, song, contextLabel) {
  if (!room.randomStarts || room.randomStarts === 'none') return 0;
  const snippetMs = (room.snippetLength || 30) * 1000;
  const bufferMs = 1500;
  const durationMs = resolveSpotifyTrackDurationMsForRandomStart(song, contextLabel);

  // Unknown duration: only allow a short intro window so we never seek past the real track end.
  if (durationMs == null) {
    const maxUnknownMs = 45000;
    const safeWindow = Math.max(0, maxUnknownMs - snippetMs - bufferMs);
    if (room.randomStarts === 'early' || room.randomStarts === 'random') {
      if (safeWindow > 3000) return Math.floor(Math.random() * safeWindow);
    }
    return 0;
  }

  let startMs = 0;
  if (room.randomStarts === 'early') {
    const maxStartMs = 90000;
    const safeWindow = Math.min(maxStartMs, Math.max(0, durationMs - snippetMs - bufferMs));
    if (safeWindow > 3000) startMs = Math.floor(Math.random() * safeWindow);
  } else if (room.randomStarts === 'random') {
    const safeWindow = Math.max(0, durationMs - snippetMs - bufferMs - 30000);
    if (safeWindow > 3000) startMs = Math.floor(Math.random() * safeWindow);
  }
  return startMs;
}

/**
 * Host "Bump": always pick a new snippet start on the same track (does not advance the pool).
 * Uses the full-track random window so hosts can escape bad intros, tone shifts, or fade-outs
 * even when Random Starts is Off. Tries to land away from the current offset.
 */
function computeBumpSnippetStartMs(room, song, { avoidMs = null, contextLabel = 'bump' } = {}) {
  const snippetMs = (room.snippetLength || 30) * 1000;
  const bufferMs = 1500;
  // Always normalize via the shared resolver — seconds-vs-ms mixups collapse the window to 0
  // and make bump replay the same intro (startMs = 0).
  const durationMs = resolveSpotifyTrackDurationMsForRandomStart(song, contextLabel);
  // Unknown duration: stay in the first ~45s so bump never seeks past EOF.
  const effectiveDurationMs = durationMs == null ? 45000 : durationMs;

  const safeWindow = Math.max(0, effectiveDurationMs - snippetMs - bufferMs - 30000);
  const avoid = Number.isFinite(Number(avoidMs)) ? Math.max(0, Number(avoidMs)) : null;
  const minDeltaMs = 12000;

  const pickAwayFromAvoid = (windowMs) => {
    if (windowMs <= 3000) return 0;
    let startMs = Math.floor(Math.random() * windowMs);
    if (avoid == null || windowMs <= minDeltaMs + 1000) return startMs;
    for (let i = 0; i < 16; i++) {
      const candidate = Math.floor(Math.random() * windowMs);
      if (Math.abs(candidate - avoid) >= minDeltaMs) return candidate;
    }
    // Deterministic escape when RNG keeps landing near the same intro.
    if (avoid < windowMs / 2) {
      return Math.min(windowMs - 1, avoid + minDeltaMs);
    }
    return Math.max(0, avoid - minDeltaMs);
  };

  if (safeWindow <= 3000) {
    // Short tracks: fall back to early window (or 0).
    const earlyWindow = Math.min(90000, Math.max(0, durationMs - snippetMs - bufferMs));
    return pickAwayFromAvoid(earlyWindow);
  }

  return pickAwayFromAvoid(safeWindow);
}

function normalizeSnippetLengthSec(value, fallback = 30) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(120, Math.max(5, n));
}

function normalizeRandomStartsMode(value, fallback = 'none') {
  const v = String(value || '').trim().toLowerCase();
  if (v === 'early' || v === 'random' || v === 'none') return v;
  return fallback === 'early' || fallback === 'random' || fallback === 'none' ? fallback : 'none';
}

function remainingSnippetMsForRoom(room) {
  const snippetMs = (room.snippetLength || 30) * 1000;
  return Math.max(0, snippetMs - snippetElapsedMsForRoom(room));
}

/** Reschedule auto-advance for the in-progress clip (used when snippet length changes mid-round). */
function scheduleSimpleProgressionRemaining(roomId, deviceId, remainingMs) {
  const room = rooms.get(roomId);
  if (!room || !roomStillPlaying(roomId)) return;

  const remaining = Math.max(0, Math.floor(Number(remainingMs) || 0));
  const idx = room.currentSongIndex ?? 0;
  const total = Array.isArray(room.playlistSongs) ? room.playlistSongs.length : 0;
  const isLast = total > 0 && idx >= total - 1;

  room.simpleProgressionActive = true;
  clearRoomTimer(roomId);
  startSimpleContextMonitor(roomId, deviceId);

  const fireAdvance = async () => {
    if (!roomStillPlaying(roomId)) return;
    if (isLast) {
      routineServerLog('⏰ Final song timer fired (remaining reschedule) — ending game');
      emitFinalSongStartedIfNeeded(roomId, room, room.snippetLength || 30);
      await endGamePlaylistComplete(roomId, deviceId);
      return;
    }
    routineServerLog('⏰ Timer fired (remaining reschedule) — advancing to next song');
    await playNextSongSimple(roomId, deviceId);
  };

  if (remaining <= 0) {
    void fireAdvance();
    return;
  }

  routineServerLog(`⏰ Rescheduled progression: ${Math.round(remaining / 1000)}s remaining on current clip`);
  setRoomTimer(roomId, () => {
    void fireAdvance();
  }, remaining);
}

function applyLivePlaybackSettings(roomId, room, patch = {}) {
  let snippetChanged = false;
  let randomChanged = false;

  if (patch.snippetLength !== undefined) {
    const next = normalizeSnippetLengthSec(patch.snippetLength, room.snippetLength || 30);
    if (next !== room.snippetLength) {
      room.snippetLength = next;
      snippetChanged = true;
    }
  }
  if (patch.randomStarts !== undefined) {
    const next = normalizeRandomStartsMode(patch.randomStarts, room.randomStarts || 'none');
    if (next !== room.randomStarts) {
      room.randomStarts = next;
      randomChanged = true;
    }
  }

  if (!snippetChanged && !randomChanged) return { changed: false };

  const live =
    room.gameState === 'playing' || room.gameState === 'paused_for_verification';

  if (snippetChanged && room.gameState === 'playing' && room.currentSong?.id) {
    const deviceId = room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id;
    if (deviceId) {
      scheduleSimpleProgressionRemaining(roomId, deviceId, remainingSnippetMsForRoom(room));
    }
    emitSongPlayingToRoom(roomId, room, room.currentSong, room.currentSongIndex);
  }

  if (live) {
    syncRoomStateAfterSongStart(roomId, room);
  }

  io.to(roomId).emit('playback-settings-updated', {
    snippetLength: room.snippetLength || 30,
    randomStarts: room.randomStarts || 'none',
  });

  routineServerLog(
    `🎚️ Playback settings for room ${roomId}: snippet=${room.snippetLength}s random=${room.randomStarts}` +
      (snippetChanged ? ' (snippet timer rescheduled)' : '') +
      (randomChanged ? ' (random starts apply from next song)' : ''),
  );

  return { changed: true, snippetChanged, randomChanged };
}

/** Resolve "Requested by" from song field or live room request queue. */
function resolveRequestedByForSong(room, songOrId) {
  const song =
    songOrId && typeof songOrId === 'object'
      ? songOrId
      : room?.playlistSongs?.find((s) => s && String(s.id) === String(songOrId));
  const fromSong =
    song && typeof song.requestedBy === 'string' && song.requestedBy.trim()
      ? song.requestedBy.trim().slice(0, 200)
      : '';
  if (fromSong) return fromSong;
  const songId =
    song && song.id != null
      ? String(song.id)
      : songOrId != null && typeof songOrId !== 'object'
        ? String(songOrId)
        : '';
  if (!songId || !room) return '';
  const attrMap = requestCardPlacement.buildRequestAttributionBySongId(room.songRequests);
  const fields = requestCardPlacement.requestedByFieldsFromAttribution(attrMap.get(songId));
  return typeof fields.requestedBy === 'string' ? fields.requestedBy.slice(0, 200) : '';
}

/** Display titles for room-state: matches song-playing (host overrides + cleaned Spotify titles). */
function clientSongMetaFromPlaylistSong(foundSong, orgId, room = null) {
  if (!foundSong) return null;
  const requestedBy = resolveRequestedByForSong(room, foundSong);
  return {
    id: foundSong.id,
    name: foundSong.name,
    artist: foundSong.artist,
    ...songAliasDisplayFields(foundSong.id, foundSong.name, foundSong.artist, orgId),
    ...(requestedBy ? { requestedBy } : {}),
  };
}

/** One entry per calledSongId — never drop ids missing from playlistSongs (display call cards). */
function playedSongMetaForRoomState(room, songId) {
  const orgId = room?.dbOrganizationId ?? null;
  const foundSong = room?.playlistSongs?.find((s) => s.id === songId);
  const meta = clientSongMetaFromPlaylistSong(foundSong, orgId, room);
  if (meta) return meta;
  if (room?.currentSong?.id === songId) {
    const cur = clientSongMetaFromPlaylistSong(room.currentSong, orgId, room);
    if (cur) return cur;
  }
  const requestedBy = resolveRequestedByForSong(room, songId);
  return {
    id: songId,
    name: 'Unknown',
    artist: '',
    ...songAliasDisplayFields(songId, 'Unknown', '', orgId),
    ...(requestedBy ? { requestedBy } : {}),
  };
}

function playedSongsPayloadForRoomState(room, playedSongIds) {
  if (!Array.isArray(playedSongIds)) return [];
  return playedSongIds.map((songId) => playedSongMetaForRoomState(room, songId));
}

function buildSongPlayingPayload(room, song, currentIndex) {
  const yt = songUsesYoutubePlayback(song);
  const apple = songUsesApplePlayback(song);
  const startMs = room.currentSongStartMs || 0;
  const totalSongs = Array.isArray(room.playlistSongs) ? room.playlistSongs.length : 0;
  const playedSongIds = syncCalledSongIdsFromPlaybackIndex(room);
  const requestedBy = resolveRequestedByForSong(room, song);
  const payload = {
    songId: song.id,
    songName: song.name,
    ...songAliasDisplayFields(song.id, song.name, song.artist, room.dbOrganizationId ?? null),
    artistName: cleanArtistName(song.artist || ''),
    ...(requestedBy ? { requestedBy } : {}),
    explicit: song.explicit === true,
    snippetLength: room.snippetLength,
    currentIndex,
    totalSongs,
    playbackNumber: currentIndex + 1,
    isFinalSong: totalSongs > 0 && currentIndex >= totalSongs - 1,
    previewUrl: song.previewUrl || null,
    youtubeMusic: yt,
    appleMusic: apple,
    playedSongIds,
    totalPlayedCount: playedSongIds.length,
    playedSongs: playedSongsPayloadForRoomState(room, playedSongIds),
  };
  if (yt) {
    payload.youtubeVideoId = song.id;
    payload.startMs = startMs;
  }
  if (apple) {
    payload.appleSongId = song.id;
    payload.startMs = startMs;
  }
  payload.snippetElapsedMs = snippetElapsedMsForRoom(room);
  return payload;
}

function currentSongPayloadForRoomState(currentSong, orgId, room = null) {
  if (!currentSong || !currentSong.id) return currentSong || null;
  const requestedBy = resolveRequestedByForSong(room, currentSong);
  return {
    ...currentSong,
    ...songAliasDisplayFields(currentSong.id, currentSong.name, currentSong.artist, orgId),
    ...(requestedBy ? { requestedBy } : {}),
  };
}

function syncRoomStateAfterSongStart(roomId, room) {
  const playedSongIds = syncCalledSongIdsFromPlaybackIndex(room);
  const syncPayload = {
    isPlaying: room.gameState === 'playing',
    ...patternMetaForClient(room),
    currentSong: currentSongPayloadForRoomState(
      room.currentSong,
      room.dbOrganizationId ?? null,
      room,
    ),
    snippetLength: room.snippetLength || 30,
    randomStarts: room.randomStarts || 'none',
    playerCount: getNonHostPlayerCount(room),
    gameState: room.gameState,
    winners: room.winners || [],
    roundWinners: room.roundWinners || [],
    publicDisplayFontSize: room.publicDisplayFontSize || 1.0,
    publicDisplayCallListMode: room.publicDisplayCallListMode || 'auto',
    letterRevealIntervalSec: letterRevealIntervalSecForRoom(room),
    publicDisplayTitleRevealMode: publicDisplayTitleRevealModeForRoom(room),
    publicDisplayLetterRevealToast: letterRevealToastEnabledForRoom(room),
    venueBranding: venueBrandingForRoom(room),
    tipJar: tipJarForRoom(room),
    simulateSpotifyPlayback: roomSimulatesSpotifyPlayback(room),
    playedSongs: playedSongsPayloadForRoomState(room, playedSongIds),
    playedSongIds,
    totalPlayedCount: playedSongIds.length,
    currentSongIndex: room.currentSongIndex || 0,
    totalSongs: room.playlistSongs?.length || 0,
    syncTimestamp: Date.now(),
    roundStartCountdownEndsAt: roundStartCountdownEndsAtForClient(room),
    ...publicDisplayRoomStateExtras(room),
  };
  // Host + projector only — do not ping player phones on every song change (timing + call-list leak).
  emitToHostAndDisplays(roomId, room, 'room-state', syncPayload);
  routineServerLog(`🔄 Synced room-state after song start: ${playedSongIds.length} played songs`);
}

// Helper function to get organization from room
function getOrganizationFromRoom(roomId) {
  const room = rooms.get(roomId);
  return room ? spotifyOrgForRoom(room) : 'DEFAULT';
}

/** Spotify HTTP API: logged-in host only — each host uses user_${uid} tokens (never shared DEFAULT). */
function spotifyForRequest(req) {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (uid == null) return null;
  return multiTenantSpotify.getService(`user_${uid}`);
}

function hostSpotifyHasTokens(req) {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (uid == null) return false;
  const t = multiTenantSpotify.getTokens(`user_${uid}`);
  return !!(t && t.accessToken);
}

// Timer management to prevent conflicts
const roomTimers = new Map();
// Playback watchdogs per room to recover from mid-snippet stalls
const roomPlaybackWatchers = new Map();

function clearPlaybackWatcher(roomId) {
  if (roomPlaybackWatchers.has(roomId)) {
    clearInterval(roomPlaybackWatchers.get(roomId));
    roomPlaybackWatchers.delete(roomId);
  }
}

/** True only while the live round is actively advancing songs (not paused/ended/waiting). */
function roomStillPlaying(roomId) {
  const room = rooms.get(roomId);
  return !!room && room.gameState === 'playing';
}

/** Context monitor must not act on cached / 429-backoff playback reads (progress_ms goes stale). */
function monitorPlaybackStateIsFresh(sp) {
  if (!sp) return false;
  if (sp._playbackNullDueToRateLimit) return false;
  if (typeof sp.isQuarantined === 'function' && sp.isQuarantined()) return false;
  if (Date.now() < (sp._playbackStateBackoffUntil || 0)) return false;
  return true;
}

function isSpotifyRateLimitOrQuarantineError(error, sp) {
  if (sp && typeof sp.isQuarantined === 'function' && sp.isQuarantined()) return true;
  if (sp && typeof sp.isRateLimitError === 'function' && sp.isRateLimitError(error)) return true;
  const sc = Number(error?.statusCode || error?.body?.error?.status || 0);
  if (sc === 429) return true;
  const msg = String(error?.message || error?.code || '');
  return /quarantin|rate.?limit|429/i.test(msg);
}

function clearSpotifyCallRetryTimer(room) {
  if (room?._spotifyCallRetryTimer) {
    clearTimeout(room._spotifyCallRetryTimer);
    room._spotifyCallRetryTimer = null;
  }
  if (room?.id) playbackTimers.clear(room.id, 'spotifyCallRetry');
}

/**
 * Hard stop auto-advance + context monitor for a live room after Spotify 429.
 * Bingo/projector keep running; host must DJ Spotify manually until cooldown ends.
 */
function lockRoomSpotifyPlayback(roomId, room, reason, sp) {
  if (!room) return;
  const already = !!room._spotifyAdvanceLocked;
  room._spotifyAdvanceLocked = true;
  room._spotifyAdvanceLockedAt = Date.now();
  room._spotifyAdvanceLockReason = reason || 'spotify_api_quarantined';
  clearSpotifyCallRetryTimer(room);
  stopLiveRoundTimers(roomId, room);
  const retryAfterSec =
    sp && typeof sp.getQuarantineRemainingSec === 'function' ? sp.getQuarantineRemainingSec() : 0;
  const untilMs =
    sp && typeof sp.isQuarantined === 'function' && sp.isQuarantined()
      ? Date.now() + retryAfterSec * 1000
      : null;
  const payload = {
    code: 'spotify_api_quarantined',
    message:
      'Spotify rate-limited this host. TEMPO paused auto-advance and speaker API calls for this room. Play/skip from the Spotify app on the locked device until the cooldown ends — do not spam Skip/Resume.',
    reason: reason || '429',
    retryAfterSec,
    untilIso: untilMs ? new Date(untilMs).toISOString() : null,
    roomId,
  };
  try {
    io.to(roomId).emit('spotify-api-quarantined', payload);
  } catch (e) {
    console.warn('emit spotify-api-quarantined failed:', e?.message || e);
  }
  if (!already) {
    console.warn(
      `🛑 Spotify HOST QUARANTINE LOCK room ${roomId}: ${payload.reason}` +
        (retryAfterSec ? ` (~${retryAfterSec}s)` : ''),
    );
  }
}

/** On service 429 — lock every live room sharing that Spotify org key. */
function lockAllLiveRoomsForSpotifyOrg(orgKey, reason) {
  const key = orgKey || 'DEFAULT';
  let locked = 0;
  for (const [roomId, room] of rooms.entries()) {
    if (!roomIsLiveRound(room)) continue;
    if (spotifyOrgForRoom(room) !== key) continue;
    const sp = multiTenantSpotify.getService(key);
    lockRoomSpotifyPlayback(roomId, room, reason, sp);
    locked++;
  }
  if (locked > 0) {
    routineServerLog(`🛑 Locked ${locked} live room(s) for Spotify org ${key} (${reason})`);
  }
}

function stopLiveRoundTimers(roomId, room) {
  if (!room) return;
  room.simpleProgressionActive = false;
  room._playbackEpoch = (room._playbackEpoch || 0) + 1;
  releaseSongAdvance(room);
  clearSpotifyCallRetryTimer(room);
  clearRoomTimer(roomId);
  playbackTimers.clear(roomId, 'spotifyCallRetry');
  playbackTimers.clearAll(roomId);
  clearPlaybackWatcher(roomId);
}

async function pauseSpotifyForRoom(roomId, room) {
  if (roomSimulatesSpotifyPlayback(room)) return;
  const deviceId = room?.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id;
  if (!deviceId) return;
  try {
    const sp = spotifyFor(roomId);
    let deviceVisible = true;
    try {
      const devices = await sp.getUserDevices();
      deviceVisible = devices.some((d) => d.id === deviceId);
    } catch {
      /* proceed with pause attempt */
    }
    if (!deviceVisible) {
      routineServerLog(`⏸️ Skipping Spotify pause — device ${deviceId} not in device list`);
      return;
    }
    try {
      // Do not transfer(play=false) before pause — that empties Windows Now Playing.
      await sp.pausePlayback(deviceId);
    } catch (e) {
      console.warn('⚠️ pauseSpotifyForRoom failed:', e?.message || e);
    }
  } catch (e) {
    console.warn('⚠️ pauseSpotifyForRoom failed:', e?.message || e);
  }
}

async function transferToLockedDeviceIfNeeded(roomId, room, targetDeviceId, currentDeviceId, state, sp) {
  if (!spotifyDevices.shouldEnforceDeviceLock(room)) {
    if (currentDeviceId) spotifyDevices.cacheJamDeviceId(room, currentDeviceId);
    return true;
  }
  if (!targetDeviceId || !currentDeviceId) return true;
  if (spotifyDevices.playbackDevicesMatch(room, targetDeviceId, currentDeviceId)) return true;

  let transferTarget = targetDeviceId;
  if (spotifyDevices.isVenueSpotifyJamMode(room) && !spotifyDevices.isSpotifyJamDeviceId(transferTarget)) {
    const jamId = await spotifyDevices.findJamDeviceId(sp || spotifyFor(roomId), room, state);
    if (jamId) transferTarget = jamId;
  }

  if (
    !spotifyDevices.shouldAttemptJamDeviceCorrection(room, currentDeviceId, transferTarget, state)
  ) {
    spotifyDevices.maybeEmitJamActiveWarning(io, roomId, room);
    return false;
  }
  if (spotifyDevices.isSpotifyJamDeviceId(currentDeviceId) || spotifyDevices.isVenueSpotifyJamMode(room)) {
    spotifyDevices.maybeEmitJamActiveWarning(io, roomId, room);
    if (spotifyDevices.jamTransferOnCooldown(room)) return false;
    spotifyDevices.markJamTransferAttempt(room);
  }
  // play:true — play:false empties Windows Now Playing on device-switch restore.
  await spotifyFor(roomId).transferPlayback(transferTarget, true);
  spotifyDevices.cacheJamDeviceId(room, transferTarget);
  return true;
}

async function resolveRoomSpotifyPlaybackDeviceId(roomId, room, explicitDeviceId, state) {
  let target =
    explicitDeviceId != null && String(explicitDeviceId).trim() !== ''
      ? String(explicitDeviceId).trim()
      : room?.selectedDeviceId || null;
  if (!target) {
    const saved = loadSavedDeviceForRoom(roomId);
    if (saved?.id) target = saved.id;
  }
  return spotifyDevices.resolveRoomPlaybackDeviceId(room, target, spotifyFor(roomId), state);
}

/** Remember the recording Spotify actually started, and tell the host when the title differs. */
function consumeSpotifyCountrySwap(roomId, room, sp) {
  if (!room || !sp || typeof sp.takePlaybackCountrySwap !== 'function') return;
  const note = sp.takePlaybackCountrySwap();
  room.spotifyPlayingTrackId = note && note.itemId ? note.itemId : null;
  if (!note || !note.itemId) return;
  if (note.sameSong) return;
  const heard = [note.name, note.artist].filter(Boolean).join(' — ');
  const called = note.calledName || 'this song';
  const message = heard
    ? `Spotify is playing "${heard}" instead of the playlist copy of ${called}. The round is continuing.`
    : `Spotify is playing a different recording of ${called}. The round is continuing.`;
  routineServerLog(`🎧 ${message}`);
  io.to(roomId).emit('playback-warning', { type: 'recording_swap', message });
}

/** True when Connect is on the called clip, including the recording Spotify actually started. */
function connectMatchesCalledClip(state, room) {
  const songId = room?.currentSong?.id;
  if (!songId || !state) return false;
  if (SpotifyService.playbackItemMatchesTrackId(state.item, songId)) return true;
  if (
    room.spotifyPlayingTrackId &&
    SpotifyService.playbackItemMatchesTrackId(state.item, room.spotifyPlayingTrackId)
  ) {
    return true;
  }
  if (SpotifyService.playbackItemMatchesSongMeta(state.item, room.currentSong)) return true;
  if (!state.is_playing) return false;
  const prog = Number(state.progress_ms || 0);
  const wantMs = Number(room.currentSongStartMs || 0);
  if (wantMs > 0 && SpotifyService.isProgressAlignedWithEarlyStart(prog, wantMs)) return true;
  const expected = expectedPlaybackProgressMsForRoom(room);
  return Math.abs(prog - expected) <= 12000;
}

// NEW: Simplified context monitor - watches for context hijacks AND device switches
function startSimpleContextMonitor(roomId, deviceId) {
  clearPlaybackWatcher(roomId);
  
  // Get the target device ID (use saved device if deviceId not provided)
  let targetDeviceId = deviceId;
  if (!targetDeviceId) {
    const savedDevice = loadSavedDeviceForRoom(roomId);
    if (savedDevice) {
      targetDeviceId = savedDevice.id;
    }
  }
  
  const intervalId = setInterval(async () => {
    try {
      const room = rooms.get(roomId);
      if (!room || room.gameState !== 'playing') { 
        clearPlaybackWatcher(roomId); 
        return; 
      }
      const clearMonitorSuspect = () => {
        room._simpleMonitorSuspect = null;
      };
      const confirmMonitorSuspect = (kind, key, minAgeMs = 5000) => {
        const existing = room._simpleMonitorSuspect;
        if (!existing || existing.kind !== kind || existing.key !== key) {
          room._simpleMonitorSuspect = { kind, key, firstSeenAtMs: Date.now() };
          return false;
        }
        return Date.now() - existing.firstSeenAtMs >= minAgeMs;
      };

      const idx = room.currentSongIndex;
      const activeSong =
        Array.isArray(room.playlistSongs) && typeof idx === 'number' && idx >= 0
          ? room.playlistSongs[idx]
          : null;
      if (songUsesHostBrowserPlayback(activeSong)) return;

      const spMon = spotifyFor(roomId);
      if (room._spotifyAdvanceLocked || spMon.isQuarantined()) {
        // Halt restorations — do not poll or correct while rate-limited.
        clearMonitorSuspect();
        return;
      }
      if (room._spotifyAwaitingConfirm || room._advanceInFlight) {
        clearMonitorSuspect();
        return;
      }
      
      // Get current playback state to check device
      const state = await spMon.getCurrentPlaybackState();
      if (state == null && spMon._playbackNullDueToRateLimit) return;
      if (!monitorPlaybackStateIsFresh(spMon)) return;
      const currentDeviceId = state?.device?.id;
      const targetDeviceId = await spotifyDevices.resolveMonitorTargetDeviceId(
        roomId,
        room,
        deviceId,
        state,
        spMon,
      );
      if (currentDeviceId && spotifyDevices.isSpotifyJamDeviceId(currentDeviceId)) {
        spotifyDevices.cacheJamDeviceId(room, currentDeviceId);
      }

      // Venue Jam: Spotify routes audio — do not fight device switches; fix track/context only.
      if (spotifyDevices.isVenueSpotifyJamMode(room)) {
        if (currentDeviceId) spotifyDevices.cacheJamDeviceId(room, currentDeviceId);
      } else if (targetDeviceId && currentDeviceId && !spotifyDevices.playbackDevicesMatch(room, targetDeviceId, currentDeviceId)) {
        const currentIsJam = spotifyDevices.isSpotifyJamDeviceId(currentDeviceId);
        if (
          !spotifyDevices.shouldAttemptJamDeviceCorrection(room, currentDeviceId, targetDeviceId, state)
        ) {
          spotifyDevices.maybeEmitJamActiveWarning(io, roomId, room);
          clearMonitorSuspect();
          return;
        }

        if (!confirmMonitorSuspect('device-switch', `${currentDeviceId}->${targetDeviceId}`)) {
          routineServerLog(`🕵️ Device switch suspected once (${currentDeviceId} → ${targetDeviceId}); waiting for confirmation before correction`);
          return;
        }

        if (currentIsJam || spotifyDevices.isVenueSpotifyJamMode(room)) {
          spotifyDevices.maybeEmitJamActiveWarning(io, roomId, room);
          if (spotifyDevices.jamTransferOnCooldown(room)) {
            return;
          }
          spotifyDevices.markJamTransferAttempt(room);
        }

        let transferTarget = targetDeviceId;
        if (spotifyDevices.isVenueSpotifyJamMode(room) && !spotifyDevices.isSpotifyJamDeviceId(transferTarget)) {
          const jamId = await spotifyDevices.findJamDeviceId(spMon, room, state);
          if (jamId) transferTarget = jamId;
        }

        console.warn(`⚠️ Device switch detected! Expected: ${transferTarget}, Got: ${currentDeviceId}. Transferring back...`);
        
        try {
          // play:true — play:false empties Windows Connect Now Playing on restore.
          await spotifyFor(roomId).transferPlayback(transferTarget, true);
          spotifyDevices.cacheJamDeviceId(room, transferTarget);
          routineServerLog(`✅ Transferred playback back to locked device: ${transferTarget}`);
          clearMonitorSuspect();
          
          await new Promise(resolve => setTimeout(resolve, 500));
          const verifyState = await spotifyFor(roomId).getCurrentPlaybackState();
          if (spotifyDevices.playbackDevicesMatch(room, transferTarget, verifyState?.device?.id)) {
            routineServerLog(`✅ Device lock restored successfully`);
          } else if (spotifyDevices.isSpotifyJamDeviceId(verifyState?.device?.id)) {
            spotifyDevices.cacheJamDeviceId(room, verifyState.device.id);
            routineServerLog(`ℹ️ Playback on Spotify Jam session (${verifyState.device.id})`);
          } else {
            console.warn(`⚠️ Device transfer may have failed - still on ${verifyState?.device?.id}`);
          }
        } catch (e) {
          console.warn('⚠️ Failed to transfer playback back to locked device:', e?.message);
        }
        return;
      }
      
      const expectedContext = room.temporaryPlaylistId ? `spotify:playlist:${room.temporaryPlaylistId}` : null;
      const currentContext = state?.context?.uri || null;
      
      // Handle context issues and track restart corrections
      const currentTrackId = state?.item?.id;
      const expectedTrackId = room?.currentSong?.id;
      const progress = Number(state?.progress_ms || 0);
      const expectedProgress = expectedPlaybackProgressMsForRoom(room);
      
      // Case 1: Wrong playlist context
      if (expectedContext && currentContext && currentContext !== expectedContext && currentTrackId && currentTrackId !== expectedTrackId) {
        if (!monitorPlaybackStateIsFresh(spMon)) {
          clearMonitorSuspect();
          return;
        }
        if (!confirmMonitorSuspect('context-loss', `${currentContext}->${expectedContext}`)) {
          routineServerLog(`🕵️ Context loss suspected once (${currentContext} → ${expectedContext}); waiting for confirmation before correction`);
          return;
        }
        console.warn(`🔄 Context lost. Expected: ${expectedContext}, Got: ${currentContext}. Restoring...`);
        
        try {
          if (!roomStillPlaying(roomId) || spMon.isQuarantined() || room._spotifyAdvanceLocked) return;
          // Ensure we're on the correct device first
          await transferToLockedDeviceIfNeeded(roomId, room, targetDeviceId, currentDeviceId, state, spMon);
          if (!roomStillPlaying(roomId)) return;
          
          // Restore playlist context with original start position
          const originalStartMs = room.currentSongStartMs || 0;
          if (room.currentSongIndex !== undefined) {
            await spotifyFor(roomId).startPlaybackFromPlaylist(targetDeviceId || deviceId, room.temporaryPlaylistId, room.currentSongIndex, originalStartMs);
          }
          clearMonitorSuspect();
        } catch (e) {
          console.warn('⚠️ Context restore failed:', e?.message);
          if (isSpotifyRateLimitOrQuarantineError(e, spMon)) {
            lockRoomSpotifyPlayback(roomId, room, 'context_restore_429', spMon);
          }
        }
      }
      // Case 2: Same track restarted from beginning (back button pressed)
      else if (
        currentTrackId === expectedTrackId &&
        progress < 3000 &&
        room.currentSongStartMs > 0 &&
        expectedProgress - progress > 8000
      ) {
        if (!monitorPlaybackStateIsFresh(spMon)) {
          routineServerLog(
            `🕵️ Track restart skipped — playback state not fresh (429/cache); progress=${progress}ms expected≈${expectedProgress}ms`,
          );
          return;
        }
        // Early-snippet progress_ms blips are common on desktop Connect; don't seek yet.
        if (snippetElapsedMsForRoom(room) < 5000) {
          return;
        }
        if (!confirmMonitorSuspect('track-restart', `${expectedTrackId}:${room.currentSongStartMs}`)) {
          routineServerLog(
            `🕵️ Track restart suspected once (progress=${progress}ms, expected≈${expectedProgress}ms); waiting for confirmation before seek correction`,
          );
          return;
        }

        const verifySp = spotifyFor(roomId);
        const verifyState = await verifySp.getCurrentPlaybackState();
        if (!monitorPlaybackStateIsFresh(verifySp) || !verifyState) {
          routineServerLog('🕵️ Track restart correction aborted — verify poll not fresh');
          clearMonitorSuspect();
          return;
        }
        const verifyProgress = Number(verifyState?.progress_ms || 0);
        const verifyExpected = expectedPlaybackProgressMsForRoom(room);
        if (
          verifyState?.item?.id !== expectedTrackId ||
          verifyProgress >= 3000 ||
          verifyExpected - verifyProgress <= 8000
        ) {
          routineServerLog(
            `🕵️ Track restart correction aborted — verify poll disagrees (progress=${verifyProgress}ms expected≈${verifyExpected}ms)`,
          );
          clearMonitorSuspect();
          return;
        }

        routineServerLog(`🔄 Track restart detected. Restoring original start position: ${room.currentSongStartMs}ms`);
        
        try {
          if (!roomStillPlaying(roomId)) return;
          // Ensure we're on the correct device first
          await transferToLockedDeviceIfNeeded(roomId, room, targetDeviceId, currentDeviceId, verifyState, verifySp);
          if (!roomStillPlaying(roomId)) return;
          
          // Restore original start position for this track
          await spotifyFor(roomId).seekToPosition(room.currentSongStartMs, targetDeviceId || deviceId);
          clearMonitorSuspect();
        } catch (e) {
          console.warn('⚠️ Failed to restore original start position:', e?.message);
        }
      }
      // Case 3: Wrong track in the correct temp playlist (Spotify auto-advanced or device skip)
      else if (
        expectedContext &&
        currentContext === expectedContext &&
        expectedTrackId &&
        currentTrackId &&
        currentTrackId !== expectedTrackId &&
        currentTrackId !== room.spotifyPlayingTrackId &&
        !SpotifyService.playbackItemMatchesSongMeta(state?.item, room.currentSong) &&
        room.temporaryPlaylistId &&
        typeof room.currentSongIndex === 'number'
      ) {
        if (!monitorPlaybackStateIsFresh(spMon)) {
          clearMonitorSuspect();
          return;
        }
        const nowRestore = Date.now();
        if (room._lastWrongTrackRestoreAt && nowRestore - room._lastWrongTrackRestoreAt < 45_000) {
          return;
        }
        if (!confirmMonitorSuspect('wrong-track', `${expectedTrackId}->${currentTrackId}`)) {
          routineServerLog(
            `🕵️ Wrong track in playlist suspected once (expected ${expectedTrackId}, got ${currentTrackId}); waiting for confirmation`,
          );
          return;
        }
        routineServerLog(
          `🔄 Wrong track in temp playlist. Restoring index ${room.currentSongIndex} (${room.currentSong?.name || expectedTrackId})…`,
        );
        try {
          if (!roomStillPlaying(roomId)) return;
          if (spMon.isQuarantined() || room._spotifyAdvanceLocked) return;
          await transferToLockedDeviceIfNeeded(roomId, room, targetDeviceId, currentDeviceId, state, spMon);
          if (!roomStillPlaying(roomId)) return;
          const resumeMs = Math.min(
            Math.max(0, expectedProgress),
            Math.max(0, Number(state?.item?.duration_ms || 0) - 1000),
          );
          await spotifyFor(roomId).startPlaybackFromPlaylist(
            targetDeviceId || deviceId,
            room.temporaryPlaylistId,
            room.currentSongIndex,
            resumeMs,
          );
          room._lastWrongTrackRestoreAt = Date.now();
          clearMonitorSuspect();
        } catch (e) {
          console.warn('⚠️ Wrong-track playlist restore failed:', e?.message);
          if (isSpotifyRateLimitOrQuarantineError(e, spMon)) {
            lockRoomSpotifyPlayback(roomId, room, 'wrong_track_restore_429', spMon);
          }
        }
      }
      // Case 4: Speaker drifted off the confirmed call (source-playlist context, no temp playlist).
      else if (
        expectedTrackId &&
        room.currentSong &&
        state?.item &&
        !connectMatchesCalledClip(state, room)
      ) {
        if (!monitorPlaybackStateIsFresh(spMon)) {
          clearMonitorSuspect();
          return;
        }
        const nowDrift = Date.now();
        if (room._lastWrongTrackRestoreAt && nowDrift - room._lastWrongTrackRestoreAt < 15_000) {
          return;
        }
        if (!confirmMonitorSuspect('called-clip-drift', `${expectedTrackId}->${currentTrackId || 'none'}`)) {
          routineServerLog(
            `🕵️ Speaker left the called track once (expected ${expectedTrackId}, got ${currentTrackId || 'none'}); holding before restore`,
          );
          return;
        }
        routineServerLog(
          `🔄 Speaker left the called clip (${room.currentSong.name || expectedTrackId}). Holding the clock and putting it back.`,
        );
        clearRoomTimer(roomId);
        try {
          if (!roomStillPlaying(roomId) || spMon.isQuarantined() || room._spotifyAdvanceLocked) return;
          const restoreDevice = targetDeviceId || deviceId;
          await pauseLockedSpeakerBestEffort(roomId, restoreDevice);
          if (!roomStillPlaying(roomId)) return;
          const startMs = room.currentSongStartMs || 0;
          const spRestore = spotifyFor(roomId);
          await spRestore.startPlayback(
            restoreDevice,
            [`spotify:track:${expectedTrackId}`],
            startMs,
            songSpotifyPlaybackOptions(room.currentSong, { allowBindAtZero: false }),
          );
          consumeSpotifyCountrySwap(roomId, room, spRestore);
          try {
            await spotifyFor(roomId).setRepeatState('track', restoreDevice);
          } catch (_) {
            /* repeat is best-effort */
          }
          room.songStartAtMs = Date.now();
          room._lastWrongTrackRestoreAt = Date.now();
          clearMonitorSuspect();
          if (roomStillPlaying(roomId)) {
            startSimpleProgression(roomId, restoreDevice, room.snippetLength);
          }
        } catch (e) {
          console.warn('⚠️ Called-clip restore failed:', showLog.spotifyErrorSummary(e));
          if (isSpotifyRateLimitOrQuarantineError(e, spMon)) {
            lockRoomSpotifyPlayback(roomId, room, 'called_clip_restore_429', spMon);
            return;
          }
          holdSpotifyCallUntilConfirmed(roomId, room, targetDeviceId || deviceId, {
            reason: 'spotify_hold',
            message: 'Spotify left the called track and would not take it back — holding this call.',
            pauseSpeaker: isSpotifyTransient5xx(e),
          });
        }
      } else {
        clearMonitorSuspect();
      }
    } catch (_e) {
      // Ignore monitor errors to prevent spam
    }
  }, 12_000); // Polling /v1/me/player (was 6s; 12s cuts API volume ~in half, slower device-context detection)
  
  roomPlaybackWatchers.set(roomId, intervalId);
}

/** Playback order (1…N) for host pool / finalized-order — not 1×75 band layout order. */
function getPlaybackSongIdOrder(room) {
  if (!room) return null;
  if (Array.isArray(room.playlistSongs) && room.playlistSongs.length > 0) {
    return room.playlistSongs.map((s) => s.id).filter(Boolean);
  }
  const fos = room.finalizedSongOrder;
  if (!Array.isArray(fos) || fos.length === 0) return null;
  return fos
    .map((entry) => (typeof entry === 'string' ? entry : entry?.id))
    .filter(Boolean);
}

function emitFinalSongStartedIfNeeded(roomId, room, snippetLengthSeconds) {
  const total = Array.isArray(room.playlistSongs) ? room.playlistSongs.length : 0;
  const idx = room.currentSongIndex ?? 0;
  if (total <= 0 || idx < total - 1) return;
  if (room.finalSongNotified) return;
  room.finalSongNotified = true;
  const snippetSec = Number.isFinite(snippetLengthSeconds)
    ? snippetLengthSeconds
    : room.snippetLength || 30;
  emitToHostAndDisplays(roomId, room, 'final-song-started', {
    roomId,
    songNumber: idx + 1,
    totalSongs: total,
    snippetSec,
  });
}

async function endGamePlaylistComplete(roomId, deviceId) {
  routineServerLog('🏁 Playlist complete. Ending game.');
  const room = rooms.get(roomId);
  if (!room) return;
  room.gameState = 'ended';
  room.simpleProgressionActive = false;
  clearRoomTimer(roomId);
  clearPlaybackWatcher(roomId);

  const dev = deviceId || room.selectedDeviceId;
  const needsSpotifyTransport =
    Array.isArray(room.playlistSongs) && room.playlistSongs.some((s) => !songUsesHostBrowserPlayback(s));
  if (dev && needsSpotifyTransport) {
    try {
      await spotifyFor(roomId).pausePlayback(dev);
    } catch (err) {
      console.warn('⚠️ pausePlayback on playlist complete:', err?.message || err);
    }
  }

  if (room.temporaryPlaylistId) {
    spotifyFor(roomId)
      .deleteTemporaryPlaylist(room.temporaryPlaylistId)
      .catch((err) => console.warn('⚠️ Failed to delete temporary playlist:', err));
    room.temporaryPlaylistId = null;
  }

  io.to(roomId).emit('game-ended', { roomId, reason: 'playlist-complete' });
}

/** Speaker left the called clip (or never confirmed). Clock stays stopped until play confirms. */
function spotifyHoldRetryDelayMs(attempt) {
  const n = Math.max(1, Number(attempt) || 1);
  return Math.min(12000, 2000 + n * 1500);
}

/** Hold the first song until the venue countdown finishes. A restart bumps the token and skips play. */
async function waitForRoundStartCountdown(roomId, token) {
  const room = rooms.get(roomId);
  if (!roundStartCountdownStillActive(room, token)) return false;
  const endsAt = Number(room.roundStartCountdownEndsAt) || 0;
  const waitMs = endsAt - Date.now();
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  const after = rooms.get(roomId);
  if (!roundStartCountdownStillActive(after, token)) return false;
  after.roundStartCountdownEndsAt = null;
  return true;
}

/** Send the Tempo volume to Spotify. Round start forces it so a mute does not carry over. */
async function applyRoomVolumeIfNeeded(roomId, room, deviceId, { force = false } = {}) {
  if (!room || !deviceId) return;
  const target = Math.max(0, Math.min(100, Math.round(Number(room.volume ?? 100))));
  if (!Number.isFinite(target)) return;
  if (!force && room._spotifyVolumeApplied === target) return;
  await spotifyFor(roomId).setVolume(target, deviceId);
  room._spotifyVolumeApplied = target;
  room._spotifyVolumeMuted = false;
  routineServerLog(`🔊 Applied room volume ${target}% on device ${deviceId}`);
}

async function pauseLockedSpeakerBestEffort(roomId, deviceId) {
  if (!deviceId) return;
  try {
    await spotifyFor(roomId).pausePlayback(deviceId);
    routineServerLog('⏸️ Hold: paused locked speaker so leftover audio stops');
  } catch (error) {
    if (isSpotifyTransient5xx(error)) {
      routineServerLog(
        '⏸️ Hold: pause also unavailable (Spotify 5xx) — speaker may keep playing until the API returns',
      );
    } else {
      routineServerLog(`⏸️ Hold: pause did not land (${showLog.spotifyErrorSummary(error)})`);
    }
  }
}

/**
 * Do not mark the next call or run the snippet clock. Retry the same track until
 * startPlayback confirms. On 5xx, pause the locked speaker when Spotify still accepts it.
 */
function holdSpotifyCallUntilConfirmed(roomId, room, deviceId, { reason, message, pauseSpeaker }) {
  if (!room) return;
  clearRoomTimer(roomId);
  room._spotifyAwaitingConfirm = true;
  const attempt = Number(room._spotifyHoldRetries || 0) + 1;
  room._spotifyHoldRetries = attempt;
  if (!room._spotifyHoldWarnedAt || Date.now() - room._spotifyHoldWarnedAt > 20000) {
    room._spotifyHoldWarnedAt = Date.now();
    io.to(roomId).emit('playback-warning', {
      message:
        message ||
        'Spotify is unavailable — holding this call until the speaker confirms.',
      type: reason || 'spotify_hold',
    });
  }
  const delay = spotifyHoldRetryDelayMs(attempt);
  routineServerLog(
    `⏳ Holding call (no board advance) — retry same track in ${delay}ms (attempt ${attempt}, ${reason || 'hold'})`,
  );
  clearSpotifyCallRetryTimer(room);
  if (pauseSpeaker) {
    pauseLockedSpeakerBestEffort(roomId, deviceId).catch(() => {});
  }
  room._spotifyCallRetryTimer = setTimeout(() => {
    room._spotifyCallRetryTimer = null;
    if (!roomStillPlaying(roomId) || room._spotifyAdvanceLocked) return;
    playNextSongSimple(roomId, deviceId, { retrying: true });
  }, delay);
}

// NEW: Simple timer-based song progression - let timer control everything
function startSimpleProgression(roomId, deviceId, snippetLengthSeconds) {
  const room = rooms.get(roomId);
  if (!room || !roomStillPlaying(roomId)) return;
  if (room._spotifyAdvanceLocked) {
    routineServerLog('🛑 Simple progression not started — Spotify host quarantine lock active');
    return;
  }
  let spProg = null;
  try {
    spProg = spotifyFor(roomId);
  } catch {
    /* ignore */
  }
  if (spProg && spProg.isQuarantined()) {
    lockRoomSpotifyPlayback(roomId, room, 'progression_quarantine', spProg);
    return;
  }
  room.simpleProgressionActive = true;

  const total = Array.isArray(room.playlistSongs) ? room.playlistSongs.length : 0;
  const idx = room.currentSongIndex ?? 0;
  const isLast = total > 0 && idx >= total - 1;
  const delaySec = snippetLengthSeconds;
  const sim = roomSimulatesSpotifyPlayback(room);

  routineServerLog(
    `⏰ Starting simple progression: ${snippetLengthSeconds}s per song${isLast ? ' (final — then end game)' : ''}${sim ? ' [simulate Spotify]' : ''}`,
  );

  clearRoomTimer(roomId);
  if (!sim) {
    startSimpleContextMonitor(roomId, deviceId);
  }

  setRoomTimer(
    roomId,
    async () => {
      if (isLast) {
        routineServerLog('⏰ Final song timer fired — notifying host and ending game');
        emitFinalSongStartedIfNeeded(roomId, room, snippetLengthSeconds);
        await endGamePlaylistComplete(roomId, deviceId);
        return;
      }
      routineServerLog(`⏰ Timer fired - advancing to next song`);
      await playNextSongSimple(roomId, deviceId);
    },
    delaySec * 1000,
  );
}

// NEW: Simplified song progression without complex verification
async function playNextSongSimple(roomId, deviceId, options = {}) {
  const { retrying = false } = options;
  routineServerLog('🎵 Simple next song for room:', roomId, retrying ? '(retry same index)' : '');
  const room = rooms.get(roomId);
  
  if (!room || room.gameState !== 'playing' || !room.playlistSongs) {
    routineServerLog('❌ Cannot advance: invalid room state');
    return;
  }

  // Brief silence between songs so a new track is obvious. Not used on the first song or a retry.
  if (!retrying) {
    const gapEpoch = room._playbackEpoch || 0;
    const gapIndex = room.currentSongIndex ?? 0;
    try {
      await pauseSpotifyForRoom(roomId, room);
    } catch {
      /* pause is best-effort; the wait still marks the change */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    const liveGap = rooms.get(roomId);
    if (!liveGap || liveGap.gameState !== 'playing' || !liveGap.playlistSongs) return;
    if ((liveGap._playbackEpoch || 0) !== gapEpoch) return;
    if ((liveGap.currentSongIndex ?? 0) !== gapIndex) return;
  }

  let spGate = null;
  try {
    spGate = spotifyFor(roomId);
  } catch {
    /* ignore */
  }
  if (room._spotifyAdvanceLocked || (spGate && spGate.isQuarantined())) {
    lockRoomSpotifyPlayback(
      roomId,
      room,
      room._spotifyAdvanceLocked ? room._spotifyAdvanceLockReason : 'spotify_quarantine_block_advance',
      spGate,
    );
    routineServerLog('🛑 Simple advance aborted — Spotify host quarantine lock active');
    return;
  }

  if (!tryAcquireSongAdvance(room, { retrying })) {
    if (!retrying) {
      routineServerLog('⏭️ Advance in flight — retrying same timer tick in 500ms');
      clearSpotifyCallRetryTimer(room);
      room._spotifyCallRetryTimer = setTimeout(() => {
        room._spotifyCallRetryTimer = null;
        if (!roomStillPlaying(roomId)) return;
        playNextSongSimple(roomId, deviceId);
      }, 500);
    }
    return;
  }

  if (!retrying) clearSpotifyCallRetryTimer(room);

  try {
  if (!retrying) {
    if (room.currentSongIndex + 1 >= room.playlistSongs.length) {
      await endGamePlaylistComplete(roomId, deviceId);
      return;
    }
    room.currentSongIndex++;
  }

  const nextSong = room.playlistSongs[room.currentSongIndex];
  
  if (!nextSong) {
    routineServerLog('❌ No next song found');
    return;
  }

  if (songUsesHostBrowserPlayback(nextSong) || roomSimulatesSpotifyPlayback(room)) {
    if (!roomStillPlaying(roomId)) return;
    room.currentSongStartMs = roomSimulatesSpotifyPlayback(room)
      ? computeSpotifySnippetRandomStartMs(room, nextSong, 'playNextSongSimple sim')
      : computeSnippetRandomStartMs(room, nextSong);
    markNextSongCalledAndNotify(roomId, room, nextSong, room.currentSongIndex);
    routineServerLog(
      roomSimulatesSpotifyPlayback(room)
        ? `🧪 Simulated advance (no Connect): ${nextSong.name}`
        : `✅ Simple advance (${songUsesApplePlayback(nextSong) ? 'Apple Music' : 'YouTube'}): ${nextSong.name}`,
    );
    startSimpleProgression(roomId, deviceId, room.snippetLength);
    return;
  }

  // Reuse the Early offset while this call is still unconfirmed (retries must not re-roll it).
  if (!retrying || !(room.currentSongStartMs > 0)) {
    room.currentSongStartMs = computeSpotifySnippetRandomStartMs(room, nextSong, 'playNextSongSimple');
  }

  const resolvedDeviceId = await resolveRoomSpotifyPlaybackDeviceId(roomId, room, deviceId, null);
  if (!roomStillPlaying(roomId)) return;
  if (spotifyDevices.isVenueSpotifyJamMode(room)) {
    room.selectedDeviceId = resolvedDeviceId;
  }

  room._spotifyAwaitingConfirm = true;

  try {
    routineServerLog(`🎵 Starting playback for: ${nextSong.name} by ${nextSong.artist} at ${room.currentSongStartMs}ms`);

    const spPlay = spotifyFor(roomId);
    if (spPlay.isQuarantined()) {
      lockRoomSpotifyPlayback(roomId, room, 'spotify_quarantine_before_start', spPlay);
      return;
    }

    if (room.temporaryPlaylistId) {
      routineServerLog(`🎼 Using playlist context: ${room.temporaryPlaylistId}, track ${room.currentSongIndex}`);
      await spPlay.startPlaybackFromPlaylist(resolvedDeviceId, room.temporaryPlaylistId, room.currentSongIndex, room.currentSongStartMs);
    } else {
      routineServerLog(`🎵 Using individual track: ${nextSong.id}`);
      await spPlay.startPlayback(
        resolvedDeviceId,
        [`spotify:track:${nextSong.id}`],
        room.currentSongStartMs,
        songSpotifyPlaybackOptions(nextSong, { allowBindAtZero: false }),
      );
      consumeSpotifyCountrySwap(roomId, room, spPlay);
    }

    try {
      await spPlay.setRepeatState('track', resolvedDeviceId);
    } catch (repeatErr) {
      if (isSpotifyRateLimitOrQuarantineError(repeatErr, spPlay)) throw repeatErr;
    }

    // Clock and call number start only after Spotify confirmed this clip.
    markNextSongCalledAndNotify(roomId, room, nextSong, room.currentSongIndex);
    room._spotifyAwaitingConfirm = false;
    room._spotifyHoldRetries = 0;
    room._spotifyHoldWarnedAt = 0;
    room._spotifyAdvanceSoftRetries = 0;
    room._spotifyNotPlayingSoftRetries = 0;
    routineServerLog(
      `📝 SIMPLE PLAYBACK: Call #${room.currentSongIndex + 1} confirmed: ${nextSong.name} (${nextSong.id})`,
    );
    routineServerLog(`✅ Playback started successfully for: ${nextSong.name}`);
    routineServerLog(`✅ Simple advance: ${nextSong.name} by ${nextSong.artist}`);

    if (roomStillPlaying(roomId)) {
      startSimpleProgression(roomId, resolvedDeviceId, room.snippetLength);
    }

  } catch (error) {
    showLog.logSpotifyApiError('simple song advance', error);
    const spErr = spotifyFor(roomId);
    clearRoomTimer(roomId);

    if (isSpotifyRateLimitOrQuarantineError(error, spErr)) {
      room._spotifyAwaitingConfirm = false;
      lockRoomSpotifyPlayback(roomId, room, 'advance_429', spErr);
      routineServerLog('🛑 No auto-retry — Spotify 429/quarantine host lock engaged');
      return;
    }

    const transient = isSpotifyTransient5xx(error) || error?.code === 'spotify_not_playing';
    holdSpotifyCallUntilConfirmed(roomId, room, resolvedDeviceId, {
      reason: transient ? 'spotify_hold' : 'spotify_hold',
      message: isSpotifyTransient5xx(error)
        ? 'Spotify is unavailable — holding this call until the speaker confirms.'
        : 'Waiting for the locked speaker to confirm this track. The round clock is paused.',
      pauseSpeaker: true,
    });
  }
  } finally {
    releaseSongAdvance(room);
  }
}

function startPlaybackWatchdog(roomId, deviceId, snippetMs) {
  clearPlaybackWatcher(roomId);
  let attempts = 0;
  const intervalId = setInterval(async () => {
    try {
      const room = rooms.get(roomId);
      if (!room || room.gameState !== 'playing') { clearPlaybackWatcher(roomId); return; }
      const spPlayback = spotifyFor(roomId);
      const state = await spPlayback.getCurrentPlaybackState();
      if (state == null && spPlayback._playbackNullDueToRateLimit) return;
      const isPlaying = !!state?.is_playing;
      const currentId = state?.item?.id;
      const progress = Number(state?.progress_ms || 0);
      const expectedId = room?.currentSong?.id || null;
      const now = Date.now();

      // Hard guard: wrong track correction with ping-pong prevention
      // Check for track mismatch OR wrong playlist context
      const expectedContext = room.temporaryPlaylistId ? `spotify:playlist:${room.temporaryPlaylistId}` : null;
      const currentContext = state?.context?.uri || null;
      const wrongTrack = expectedId && currentId && currentId !== expectedId;
      const wrongContext = expectedContext && currentContext && currentContext !== expectedContext;
      
      // More tolerant validation: Only correct if we have BOTH wrong track AND wrong context
      // OR if progress is excessively beyond snippet length (indicating auto-advance)
      const excessiveProgress = progress > (snippetMs * 2); // More than 2x snippet length
      const needsCorrection = (wrongTrack && wrongContext) || excessiveProgress;
      
      if (needsCorrection) {
        const room = rooms.get(roomId);
        // Check for ping-pong correction (same wrong track corrected recently)
        const lastWrongTrack = room?.lastCorrectedFromTrack;
        const lastCorrectionTime = room?.lastCorrectionAtMs || 0;
        const timeSinceLastCorrection = now - lastCorrectionTime;
        
        if (lastWrongTrack === currentId && timeSinceLastCorrection < 10000) {
          console.warn(`⚠️ Ping-pong detected: ${currentId} corrected ${Math.floor(timeSinceLastCorrection/1000)}s ago. Advancing to next song instead.`);
          clearPlaybackWatcher(roomId);
          clearRoomTimer(roomId);
          await advancePlaybackFromWatchdog(roomId, deviceId);
          return;
        }
        
        if (excessiveProgress) {
          console.warn(`⚠️ Watchdog detected excessive progress (${progress}ms > ${snippetMs*2}ms limit). Auto-advance likely occurred. Correcting…`);
        } else if (wrongTrack && wrongContext) {
          console.warn(`⚠️ Watchdog detected track AND context mismatch. Expected ${expectedId} in ${expectedContext}, got ${currentId} in ${currentContext}. Correcting…`);
        } else if (wrongContext) {
          console.warn(`⚠️ Watchdog detected wrong playlist context. Expected ${expectedContext}, got ${currentContext}. Correcting…`);
        } else {
          console.warn(`⚠️ Watchdog detected track mismatch. Expected ${expectedId}, got ${currentId}. Correcting…`);
        }
        if (!roomStillPlaying(roomId)) return;
        try {
          // Store correction info for ping-pong detection
          if (room) {
            room.lastCorrectedFromTrack = currentId;
            room.lastCorrectionAtMs = now;
          }
          
          // Do not transfer(play=false) before correction — empties Windows Now Playing.
          if (!roomStillPlaying(roomId)) return;
          // Hard pause to stop any stray context audio before restart
          try { await spotifyFor(roomId).pausePlayback(deviceId); } catch {}
          // Restart intended track (position 0 to avoid drift); timers already handle overrun
          // Try to calculate expected progress from when song started
          let expectedProgress = 0;
          try {
            const r = rooms.get(roomId);
            expectedProgress = expectedPlaybackProgressMsForRoom(r);
          } catch {}
          // Use playlist context for correction if available
          if (room.temporaryPlaylistId && room.currentSongIndex !== undefined) {
            routineServerLog(`🎼 Watchdog correcting via playlist context at index ${room.currentSongIndex}`);
            await spotifyFor(roomId).startPlaybackFromPlaylist(deviceId, room.temporaryPlaylistId, room.currentSongIndex, expectedProgress);
          } else {
            await spotifyFor(roomId).startPlayback(deviceId, [`spotify:track:${expectedId}`], expectedProgress);
          }
          // Double-seek to clamp exact resume position and avoid restart sputter
          try {
            await new Promise(r => setTimeout(r, 150));
            await spotifyFor(roomId).seekToPosition(expectedProgress, deviceId);
            await new Promise(r => setTimeout(r, 120));
            await spotifyFor(roomId).seekToPosition(expectedProgress, deviceId);
          } catch {}
          // Verify and seek precisely if needed
          try {
            const verify = await spotifyFor(roomId).getCurrentPlaybackState();
            const vid = verify?.item?.id;
            const vprog = Number(verify?.progress_ms || 0);
            if (vid === expectedId && Math.abs(vprog - expectedProgress) > 1200) {
              try { await spotifyFor(roomId).seekToPosition(expectedProgress, deviceId); } catch {}
            }
          } catch {}
          // Enforce deterministic playback settings after correction
          try { await spotifyFor(roomId).setShuffleState(false, deviceId); } catch {}
          // Note: Do NOT set repeat to 'off' here - we want 'track' mode to prevent auto-advance
          try {
            const r = rooms.get(roomId);
            if (r) syncClipClockFromPlaybackProgress(r, expectedProgress);
          } catch {}
        } catch (e) {
          console.warn('⚠️ Correction attempt failed:', e?.message || e);
        }
        // Reset attempts to avoid immediate stall escalation
        attempts = 0;
        // Surface a warning with context info to host
        try {
          const ctx = await spotifyFor(roomId).getCurrentPlaybackState();
          let devices = [];
          const r = rooms.get(roomId);
          const devGate = 60000; // do not list devices on every correction (extra API weight)
          if (r && (!r._lastPlaybackDiagDeviceFetchAt || now - r._lastPlaybackDiagDeviceFetchAt > devGate)) {
            r._lastPlaybackDiagDeviceFetchAt = now;
            try {
              devices = (await spotifyFor(roomId).getUserDevices()) || [];
            } catch (_) {
              devices = [];
            }
          }
          const ctxUri = ctx?.context?.uri || '(none)';
          const ctxName = ctx?.item?.name || '(unknown track)';
          const ctxArtist = ctx?.item?.artists?.map?.((a) => a?.name).filter(Boolean).join(', ') || '';
          const expectedCtx = room.temporaryPlaylistId ? `spotify:playlist:${room.temporaryPlaylistId}` : '(none)';
          const correctionType = excessiveProgress ? 'excessive progress (auto-advance)' : 
                                 wrongTrack && wrongContext ? 'track and context mismatch' : 
                                 wrongContext ? 'wrong context' : 'track mismatch';
          const diag = {
            message: `Context hijack corrected (${correctionType}). Was: ${ctxName}${ctxArtist ? ' — ' + ctxArtist : ''} in ${ctxUri} (expected: ${room?.currentSong?.name || 'unknown'} in ${expectedCtx} at index ${room.currentSongIndex})`,
            contextUri: ctxUri,
            expectedContext: expectedCtx,
            expectedTrackIndex: room.currentSongIndex,
            correctionType: correctionType,
            track: { id: ctx?.item?.id, name: ctxName, artist: ctxArtist },
            isPlaying: !!ctx?.is_playing,
            progressMs: Number(ctx?.progress_ms || 0),
            device: { id: ctx?.device?.id, name: ctx?.device?.name, isActive: !!ctx?.device?.is_active },
            shuffle: !!ctx?.shuffle_state,
            repeat: ctx?.repeat_state || 'off',
            devices: (devices || []).map(d => ({ id: d.id, name: d.name, is_active: d.is_active }))
          };
          io.to(roomId).emit('playback-warning', { message: diag.message });
          io.to(roomId).emit('playback-diagnostic', diag);
        } catch {}
        // Do not early-return; still run stall logic below
      }

      if (isPlaying && (!expectedId || currentId === expectedId)) { attempts = 0; return; }
      attempts += 1;
      if (attempts === 1) {
        if (roomStillPlaying(roomId)) {
          try { await spotifyFor(roomId).resumePlayback(deviceId); } catch {}
        }
      } else if (attempts >= 2) {
        if (!roomStillPlaying(roomId)) return;
        io.to(roomId).emit('playback-warning', { message: 'Playback stalled; restarting current track.' });
        // Try to restart the intended current track at expected progress
        try {
          const r = rooms.get(roomId);
          const currentExpectedId = r?.currentSong?.id || expectedId;
          if (currentExpectedId) {
            // Calculate expected progress from when song started, or use 0 if unknown
            let expectedProgress = 0;
            try {
              expectedProgress = expectedPlaybackProgressMsForRoom(r);
            } catch {}
            // Do not transfer(play=false) before stall restart — empties Windows Now Playing.
            try { await spotifyFor(roomId).pausePlayback(deviceId); } catch {}
            await spotifyFor(roomId).startPlayback(deviceId, [`spotify:track:${currentExpectedId}`], expectedProgress);
            try { await new Promise(res => setTimeout(res, 150)); await spotifyFor(roomId).seekToPosition(expectedProgress, deviceId); } catch {}
            try {
              if (r) syncClipClockFromPlaybackProgress(r, expectedProgress);
            } catch {}
            attempts = 0; // reset attempts after restart
          } else {
            // Fallback if no track id known: advance
            clearPlaybackWatcher(roomId);
            clearRoomTimer(roomId);
            await advancePlaybackFromWatchdog(roomId, deviceId);
          }
        } catch (_) {
          // As a last resort, advance
          clearPlaybackWatcher(roomId);
          clearRoomTimer(roomId);
          await advancePlaybackFromWatchdog(roomId, deviceId);
        }
      }
      
      // Aggressive auto-advance prevention: pause playback if it exceeds snippet length
      const snippetLimitMs = snippetMs * 0.95; // Allow 5% buffer for timing variations
      if (room.temporaryPlaylistId && isPlaying && progress > snippetLimitMs) {
        try {
          routineServerLog(`⏸️ AGGRESSIVE PAUSE: Progress ${progress}ms exceeds snippet limit ${snippetLimitMs}ms. Pausing to prevent auto-advance.`);
          await spotifyFor(roomId).pausePlayback(deviceId);
          // Let timer handle the next song transition
        } catch (e) {
          console.warn('⚠️ Failed to pause at snippet limit:', e?.message);
        }
      }
      
      // Enforce repeat mode (throttled: avoid setRepeat on every poll tick)
      if (room.temporaryPlaylistId && state?.repeat_state !== 'track') {
        const rptLast = room._lastRepeatEnforceAtMs || 0;
        if (now - rptLast > 20000) {
          room._lastRepeatEnforceAtMs = now;
        try {
            routineServerLog(`🔄 Enforcing repeat 'track' mode (was: ${state?.repeat_state})`);
            await spotifyFor(roomId).setRepeatState('track', deviceId);
        } catch (e) {
          console.warn('⚠️ Failed to enforce repeat mode:', e?.message);
          }
        }
      }
      
      // Overrun guard: if snippet time essentially elapsed on same track, force advance
      const lastCorrection = room?.lastCorrectionAtMs || 0;
      const recentlyCorrected = (now - lastCorrection) < 2500;
      if (!recentlyCorrected && room?.currentSong?.id && currentId === room.currentSong.id && progress >= Math.max(0, snippetMs - 300)) {
        clearPlaybackWatcher(roomId);
        clearRoomTimer(roomId);
        await advancePlaybackFromWatchdog(roomId, deviceId);
      }
    } catch (_e) {
      // ignore
    }
  // Intervals: avoid sustained sub-3s polling of /v1/me/player (Spotify quota + enforcement risk)
  }, Math.max(5000, Math.min(10000, snippetMs / 4)));
  roomPlaybackWatchers.set(roomId, intervalId);
}

/** Ordered playlist ids from finalize payload — column order matters for 5×15. */
/** Max tracks per bingo round (1×75 / 5×15). Shorter rounds use the host's list cap. */
const SHOW_DECK_MAX_TRACKS = 75;
const SHOW_DECK_MIN_TRACKS = 25;

function columnSlotsForRoom(room) {
  const n = Math.round(Number(room?.columnSongSlots));
  return Number.isFinite(n) && n >= 5 && n <= 15 ? n : 15;
}

function listCapForRoom(room) {
  const n = Math.round(Number(room?.listSongCap));
  return Number.isFinite(n) && n >= 25 && n <= 75 ? n : SHOW_DECK_MAX_TRACKS;
}

/** Missing list minimum stays at the card floor so an older short round still starts. */
function listMinForRoom(room) {
  const cap = listCapForRoom(room);
  const n = Math.round(Number(room?.listSongMin));
  if (!Number.isFinite(n)) return Math.min(cap, room?.freeSpaceEnabled ? 24 : SHOW_DECK_MIN_TRACKS);
  return Math.min(cap, Math.max(24, n));
}

function deckCapForRoom(room) {
  if (room?.poolLayout === 'columns') return columnSlotsForRoom(room) * 5;
  return listCapForRoom(room);
}

function incomingPoolSize(data, playlistCount) {
  const layout = poolSizeSettings.roundPoolLayout(data?.poolLayout, playlistCount);
  const slots =
    data?.columnSongSlots != null
      ? poolSizeSettings.normalizeColumnSongs(data.columnSongSlots)
      : 15;
  const cap =
    data?.listSongCap != null ? poolSizeSettings.normalizeListSongs(data.listSongCap) : SHOW_DECK_MAX_TRACKS;
  let min = Math.round(Number(data?.listSongMin));
  if (!Number.isFinite(min)) min = data?.listSongMin != null ? cap : SHOW_DECK_MIN_TRACKS;
  min = Math.min(cap, Math.max(24, min));
  return { layout, slots, cap, min };
}

function applyPoolSizeToRoom(room, size) {
  if (!room || !size) return;
  room.poolLayout = size.layout;
  room.columnSongSlots = size.slots;
  room.columnSideMin = size.slots;
  room.columnCenterMin = size.slots;
  room.listSongCap = size.cap;
  room.listSongMin = size.min;
}

function poolSizeNeedsRefinal(room, size) {
  if (!size) return false;
  const prevLayout =
    room.poolLayout ||
    (Array.isArray(room.finalizedPlaylists) && room.finalizedPlaylists.length === 5 ? 'columns' : 'one_list');
  if (prevLayout !== size.layout) return true;
  if (size.layout === 'columns' && columnSlotsForRoom(room) !== size.slots) return true;
  if (size.layout === 'one_list') {
    const prevCap = room.listSongCap != null ? listCapForRoom(room) : SHOW_DECK_MAX_TRACKS;
    const prevMin = room.listSongMin != null ? listMinForRoom(room) : SHOW_DECK_MIN_TRACKS;
    if (prevCap !== size.cap || prevMin !== size.min) return true;
  }
  return false;
}

function finalizeMixPlaylistFingerprint(playlists) {
  if (!Array.isArray(playlists) || playlists.length === 0) return '';
  return playlists.map((p) => (p && p.id != null ? String(p.id).trim() : '')).join('|');
}

/**
 * Host sent finalize-mix while room is already finalized — refinalize when playlists or free-space
 * changed (e.g. Save round for another prep bucket). Otherwise replay cached order only.
 */
function hostFinalizeNeedsPlaylistRefinal(room, playlists, freeSpace, incomingSize) {
  if (!room || !room.mixFinalized) return false;
  const oldFp = finalizeMixPlaylistFingerprint(room.finalizedPlaylists);
  const newFp = finalizeMixPlaylistFingerprint(playlists);
  if (oldFp !== newFp) return true;
  if (!!freeSpace !== !!room.freeSpaceEnabled) return true;
  if (poolSizeNeedsRefinal(room, incomingSize)) return true;
  return false;
}

/** True when any dealt player card disagrees with the free-center flag for this start. */
function dealtCardsMismatchFreeSpace(room, wantFreeSpace) {
  if (!room?.bingoCards || room.bingoCards.size === 0) return false;
  const want = !!wantFreeSpace;
  for (const [playerId, raw] of room.bingoCards.entries()) {
    const player = room.players?.get(playerId);
    if (!player || player.isHost || player.name === 'Display' || isDisplayConnectionPlayer(player)) {
      continue;
    }
    const list = playerBingoCards.asBingoCardList(raw);
    if (!list.length) continue;
    for (const card of list) {
      if (bingoCardHasFreeCenter(card) !== want) return true;
    }
  }
  return false;
}

/** True when start-game should build a new deck (not when prep finalize already dealt cards). */
function shouldRegenerateBingoCardsOnStartGame(room, playlists, freeSpace, opts = {}) {
  const { useSavedRoundPlayback = false, deckSourceIds = null, savedRoundCardKey = null } = opts;
  if (!room?.bingoCards || room.bingoCards.size === 0) return true;
  if (!room.mixFinalized) return true;
  if (hostFinalizeNeedsPlaylistRefinal(room, playlists, freeSpace)) return true;
  // Prep may have toggled Free center after cards were dealt (or reused a snapshot without FREE).
  if (freeSpace !== undefined && dealtCardsMismatchFreeSpace(room, freeSpace)) return true;

  // Saved-round Start: keep prep-dealt cards when they still match this round's song set.
  // (Previously always regenerated, which dealt new grids after Load for prep.)
  if (useSavedRoundPlayback) {
    if (
      savedRoundCardKey &&
      room.activeSavedRoundCardKey &&
      room.activeSavedRoundCardKey !== savedRoundCardKey
    ) {
      routineServerLog(
        '🃏 Start Game: saved-round card key mismatch vs prep — regenerating cards',
      );
      return true;
    }
    // Prep UI round vs last finalize identity can diverge after bounce races.
    if (savedRoundCardKey && !room.activeSavedRoundCardKey) {
      routineServerLog(
        '🃏 Start Game: no active saved-round card key on room — regenerating cards',
      );
      return true;
    }
    for (const [playerId, raw] of room.bingoCards.entries()) {
      const player = room.players?.get(playerId);
      if (!player || player.isHost || player.name === 'Display' || isDisplayConnectionPlayer(player)) {
        continue;
      }
      const list = playerBingoCards.asBingoCardList(raw);
      if (!list.length || !list.every((c) => bingoCardMatchesCurrentRoundPool(room, c))) {
        return true;
      }
    }
    return false;
  }

  if (Array.isArray(deckSourceIds) && deckSourceIds.length > 0) {
    const newKey = deckSourceIds.filter(Boolean).join('|');
    const oldOrder = Array.isArray(room.finalizedSongOrder) ? room.finalizedSongOrder : [];
    const oldKey = oldOrder.map((s) => (typeof s === 'string' ? s : s?.id)).filter(Boolean).join('|');
    if (oldKey && newKey && oldKey !== newKey) return true;
  }
  return false;
}

/** True when any seated player’s held card count is outside their allowance or the room ceiling. */
function playersNeedBingoCardCountSync(room) {
  if (!room?.players) return false;
  const ceiling = maxPlayerBingoCardsForRoom(room);
  for (const [playerId, player] of room.players.entries()) {
    if (!player || player.isHost || player.name === 'Display' || isDisplayConnectionPlayer(player)) continue;
    const n = resolveActivePlayerCards(room, player, playerId).length;
    const allowance = cardAllowanceForRoomPlayer(room, player);
    if (n < allowance || n > ceiling) return true;
  }
  return false;
}

/** Pad each player to their allowance. Trim only cards above the room ceiling. */
async function syncPlayerBingoCardCountsToRoomMax(roomId, room) {
  if (!room?.players) return;
  const ceiling = maxPlayerBingoCardsForRoom(room);
  for (const [playerId, player] of room.players.entries()) {
    if (!player || player.isHost || player.name === 'Display' || isDisplayConnectionPlayer(player)) continue;
    const have = resolveActivePlayerCards(room, player, playerId);
    const allowance = cardAllowanceForRoomPlayer(room, player);
    try {
      if (have.length === 0) {
        routineServerLog(`🎲 Sync cards: dealing ${allowance} for ${player.name}`);
        await generateBingoCardForPlayer(roomId, playerId, { fillToMax: true });
      } else if (have.length < allowance) {
        routineServerLog(`🎲 Sync cards: padding ${player.name} ${have.length}→${allowance}`);
        await generateBingoCardForPlayer(roomId, playerId, { append: true, fillToMax: true });
      } else if (have.length > ceiling) {
        const trimmed = have.slice(0, ceiling);
        storePlayerBingoCards(room, playerId, player, trimmed);
        emitBingoCardsToSocket(playerId, trimmed, { isNewCard: false, room });
        void persistPlayerDataCard(room, player, trimmed);
        routineServerLog(`🃏 Sync cards: trimmed ${player.name} ${have.length}→${ceiling}`);
      }
    } catch (e) {
      console.error(`❌ Failed card-count sync for ${player.name}:`, e?.message || e);
    }
  }
}

io.use((socket, next) => {
  try {
    const token = hostAuth.getHostSessionTokenFromHandshake(socket.handshake);
    if (typeof token === 'string' && token.length > 0) {
      const p = hostAuth.decodeHostJwtPayload(token);
      if (p) {
        socket.hostUserId = p.userId;
        socket.hostEmailFromJwt = p.email || null;
      }
    }
    const playerToken = playerAuth.getPlayerSessionTokenFromHandshake(socket.handshake);
    if (playerToken) {
      const pp = playerAuth.decodePlayerJwtPayload(playerToken);
      if (pp?.userId != null) socket.playerUserId = pp.userId;
    }
  } catch (_) {}
  next();
});

// Socket.io connection handling

/** Attach queue depth so host UI can show “N waiting behind this one”. */
function attachVerificationQueueMeta(room, verificationData) {
  const depth = Array.isArray(room.bingoVerificationQueue) ? room.bingoVerificationQueue.length : 0;
  verificationData.verificationQueueDepth = Math.max(1, depth);
  verificationData.verificationQueueAheadCount = Math.max(0, depth - 1);
}

function emitBingoVerificationToHosts(io, room, roomId, verificationData) {
  attachVerificationQueueMeta(room, verificationData);
  let hostsFound = 0;
  room.players.forEach((playerData, pid) => {
    if (playerData.isHost) {
      const hostSocket = io.sockets.sockets.get(pid);
      if (hostSocket) {
        hostSocket.emit('bingo-verification-needed', verificationData);
        hostsFound++;
        routineServerLog(`📤 Sent bingo verification to host: ${playerData.name} (${pid})`);
      } else {
        console.warn(`⚠️ Host socket not found for ${playerData.name} (${pid}) - may have disconnected`);
      }
    }
  });
  const potentialName =
    verificationData?.playerName != null ? String(verificationData.playerName).trim() : '';
  if (potentialName) {
    emitToHostAndDisplays(roomId, room, 'potential-winner', { playerName: potentialName });
  }
  if (hostsFound === 0 && room.host) {
    const fallbackHostSocket = io.sockets.sockets.get(room.host);
    if (fallbackHostSocket) {
      fallbackHostSocket.emit('bingo-verification-needed', verificationData);
      routineServerLog(`📤 Sent bingo verification to fallback host (${room.host})`);
    } else {
      console.error(
        `❌ CRITICAL: No host sockets found! Room host: ${room.host}, Hosts in players: ${Array.from(room.players.entries())
          .filter(([_, p]) => p.isHost)
          .map(([id, p]) => `${p.name}(${id})`)
          .join(', ')}`,
      );
      io.to(roomId).emit('bingo-verification-needed', verificationData);
      routineServerLog(`📤 Emitted bingo verification to entire room as fallback`);
    }
  }
}

function enqueueBingoVerification(io, room, roomId, verificationData, callerDisplayName) {
  if (!room.bingoVerificationQueue) room.bingoVerificationQueue = [];
  room.bingoVerificationQueue.push({
    verificationData,
    enqueuedAt: Date.now(),
  });
  const depth = room.bingoVerificationQueue.length;
  if (depth === 1) {
    emitBingoVerificationToHosts(io, room, roomId, verificationData);
  } else {
    routineServerLog(`📋 Bingo verification queued (${depth} total): ${callerDisplayName}`);
    io.to(roomId).emit('bingo-verification-queued', {
      playerId: verificationData.playerId,
      playerName: callerDisplayName,
      queueDepth: depth,
      waitingAhead: depth - 1,
    });
  }
  scheduleLiveRoomSnapshot(roomId);
}

function supersedeRemainingBingoQueue(room, roomId, io) {
  if (!Array.isArray(room.bingoVerificationQueue)) return;
  while (room.bingoVerificationQueue.length > 0) {
    const item = room.bingoVerificationQueue.shift();
    const vd = item.verificationData;
    let pid = vd.playerId;
    if (!room.players.has(pid) && vd.playerName) {
      for (const [id, p] of room.players) {
        if (p.name === vd.playerName && !p.isHost) {
          pid = id;
          break;
        }
      }
    }
    const victim = room.players.get(pid);
    if (victim) {
      victim.hasBingo = false;
      victim.patternComplete = false;
    }
    room.winners = room.winners.filter((w) => w.playerId !== pid);
    io.to(pid).emit('bingo-result', {
      success: false,
      rejected: true,
      superseded: true,
      message: "Another player's bingo was confirmed first.",
    });
  }
}

/**
 * Pause transport for bingo verification. Freezes the snippet clock and bumps a generation
 * counter so a late Spotify pause cannot overwrite a completed resume.
 */
function beginBingoVerificationPause(roomId, room, reasonLabel) {
  if (!room || room.gameState !== 'playing') return;
  room.gameState = 'paused_for_verification';
  clearRoomTimer(roomId);
  if (room.snippetPausedElapsedMs == null) {
    room.snippetPausedElapsedMs = snippetElapsedMsForRoom(room);
    room.snippetPausedAtMs = Date.now();
  }
  room._bingoPauseGen = (room._bingoPauseGen || 0) + 1;
  const pauseGen = room._bingoPauseGen;
  routineServerLog(`🛑 Game auto-paused for bingo verification (${reasonLabel || 'claim'})`);
  (async () => {
    try {
      const live = rooms.get(roomId);
      if (!live || live._bingoPauseGen !== pauseGen) return;
      if (live.gameState !== 'paused_for_verification') return;
      await pauseSpotifyForRoom(roomId, live);
      if (live._bingoPauseGen !== pauseGen) return;
      routineServerLog(`⏸️ Spotify paused for bingo verification (${reasonLabel || 'claim'})`);
    } catch (error) {
      routineServerLog(`⚠️ Failed to pause Spotify during bingo verification: ${error?.message || error}`);
    }
  })();
}

/**
 * Resume after the bingo verification queue is empty (or host manual resume).
 * Always clears the projector verifying overlay via game-resumed — even if Spotify fails.
 */
function resumeGameAfterVerificationQueueEmpty(roomId, room, reason = 'Bingo verification queue cleared') {
  if (room.gameState !== 'paused_for_verification') return;
  (async () => {
    const live = rooms.get(roomId);
    if (!live || live.gameState !== 'paused_for_verification') {
      routineServerLog('⏹️ Skipping bingo resume — no longer paused for verification');
      io.to(roomId).emit('bingo-verification-cleared', { reason: 'state_changed' });
      return;
    }
    // Invalidate any in-flight pause so it cannot re-pause after we resume.
    live._bingoPauseGen = (live._bingoPauseGen || 0) + 1;
    live.gameState = 'playing';
    live.needsHostResume = false;

    const pausedElapsedMs =
      live.snippetPausedElapsedMs != null && Number.isFinite(live.snippetPausedElapsedMs)
        ? Math.max(0, live.snippetPausedElapsedMs)
        : null;
    const deviceId = live.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id;

    try {
      if (deviceId && roomStillPlaying(roomId)) {
        const seekPositionMs =
          pausedElapsedMs != null
            ? Math.max(0, Number(live.currentSongStartMs) || 0) + pausedElapsedMs
            : null;
        await spotifyFor(roomId).resumePlayback(deviceId);
        if (seekPositionMs != null) {
          try {
            await spotifyFor(roomId).seekToPosition(seekPositionMs, deviceId);
          } catch (seekErr) {
            routineServerLog(`⚠️ Seek after bingo resume failed: ${seekErr?.message || seekErr}`);
          }
        }
        routineServerLog(`▶️ Spotify resumed — ${reason}`);
      } else if (!deviceId) {
        routineServerLog(`⚠️ No device ID available for resuming after bingo verification`);
      }
    } catch (error) {
      routineServerLog(`⚠️ Failed to resume Spotify after bingo verification: ${error?.message || error}`);
    }

    if (!roomStillPlaying(roomId)) {
      io.to(roomId).emit('bingo-verification-cleared', { reason: 'room_not_playing' });
      return;
    }

    if (pausedElapsedMs != null) {
      live.songStartAtMs = Date.now() - pausedElapsedMs;
      live.snippetPausedElapsedMs = null;
      live.snippetPausedAtMs = null;
      const remainingMs = remainingSnippetMsForRoom(live);
      if (remainingMs > 1500) {
        scheduleSimpleProgressionRemaining(roomId, live.selectedDeviceId, remainingMs);
      } else {
        // Clip already spent during verification — advance rather than restart a full snippet.
        clearRoomTimer(roomId);
        void playNextSongSimple(roomId, live.selectedDeviceId);
      }
    } else {
      startSimpleProgression(roomId, live.selectedDeviceId, live.snippetLength || 30);
    }

    io.to(roomId).emit('bingo-verification-cleared', { reason });
    io.to(roomId).emit('game-resumed', { reason });
    scheduleLiveRoomSnapshot(roomId);
  })();
}

function advanceBingoVerificationQueueAfterReject(io, room, roomId) {
  const q = room.bingoVerificationQueue;
  if (!Array.isArray(q)) return;
  q.shift();
  if (q.length > 0) {
    emitBingoVerificationToHosts(io, room, roomId, q[0].verificationData);
  } else {
    room.bingoVerificationQueue = [];
    resumeGameAfterVerificationQueueEmpty(roomId, room);
  }
}

let submitPlayerBingoClaim = () => {};

io.on('connection', (socket) => {
  logger.log('User connected:', 'user-connect', 20);

  // Join room
  socket.on('join-room', async (data) => {
    const { roomId, playerName, isHost = false, clientId, hostSecret, hostToken, playerPreferences, playerToken } = data;
    const hostSecretEnv = (process.env.TEMPO_HOST_SECRET || '').trim();
    let wantsHost = isHost;

    /** Google host user id from handshake or join payload (used for owner checks and owner takeover). */
    let claimUid = null;
    if (wantsHost) {
      claimUid = socket.hostUserId ?? null;
      if (claimUid == null && typeof hostToken === 'string' && hostToken.length > 0) {
        const p = hostAuth.decodeHostJwtPayload(hostToken);
        claimUid = p ? p.userId : null;
      }
    }

    /** Email from JWT (same as Google OAuth allowlist source); hostToken may carry it if handshake lacked it. */
    let hostEmailFromJwt = socket.hostEmailFromJwt || null;
    if (!hostEmailFromJwt && typeof hostToken === 'string' && hostToken.length > 0) {
      hostEmailFromJwt = hostAuth.getHostEmailFromJwtToken(hostToken);
    }

    /**
     * Approved-hosts-only: require Google JWT + allowlisted email. TEMPO_HOST_SECRET cannot substitute
     * (prevents anonymous hosting with only the shared secret).
     */
    if (wantsHost && usersStore.isApprovedHostsOnlyMode()) {
      if (claimUid == null) {
        socket.emit('host-join-denied', {
          roomId,
          reason: 'host_not_approved',
          message: 'Sign in with Google as an approved host to run games.',
        });
        return;
      }
      if (!db) {
        socket.emit('host-join-denied', {
          roomId,
          reason: 'host_not_approved',
          message: 'Server is missing DATABASE_URL; host approval cannot be verified.',
        });
        return;
      }
      try {
        const urow = await usersStore.getUserById(db, claimUid);
        const dbEmail = urow?.email;
        if (
          !usersStore.normalizeHostEmail(hostEmailFromJwt || '') &&
          !usersStore.normalizeHostEmail(dbEmail || '')
        ) {
          socket.emit('host-join-denied', {
            roomId,
            reason: 'host_not_approved',
            message:
              'Your host account has no email on file. Sign out and sign in with Google again, then try hosting.',
          });
          return;
        }
        if (!(await usersStore.isEmailAllowlistedForHostUser(db, hostEmailFromJwt, dbEmail))) {
          socket.emit('host-join-denied', {
            roomId,
            reason: 'host_not_approved',
            message:
              'This account is not approved to host games. Ask your organizer to add your Google email (or an equivalent Gmail address) to the allowlist.',
          });
          return;
        }
      } catch (e) {
        console.error('join-room approved-host check:', e);
        socket.emit('host-join-denied', {
          roomId,
          reason: 'host_not_approved',
          message: 'Could not verify host approval. Try again.',
        });
        return;
      }
    }

    if (wantsHost && claimUid != null && db) {
      try {
        await organizationsStore.primeTenantSpotifyCredentials(db, multiTenantSpotify, claimUid);
      } catch (e) {
        console.error('join-room primeTenantSpotifyCredentials:', e?.message || e);
      }
    }

    /** If TEMPO_HOST_SECRET is set, only callers who send the same value may host — unless they prove host identity via Google JWT (socket handshake or hostToken). */
    if (isHost && hostSecretEnv) {
      const authedHostUid =
        socket.hostUserId ??
        (typeof hostToken === 'string' && hostToken.length > 0
          ? (hostAuth.decodeHostJwtPayload(hostToken) || {}).userId ?? null
          : null);
      if (authedHostUid == null && (hostSecret || '').trim() !== hostSecretEnv) {
        console.warn(`Host join rejected: invalid or missing host secret for ${playerName} room ${roomId}`);
        socket.emit('host-join-denied', {
          roomId,
          reason: 'invalid_host_secret',
          message: 'Invalid host access code. Hosting is restricted.',
        });
        return;
      }
    }
    logger.info(`Player ${playerName} (${wantsHost ? 'host' : 'player'}) joining room: ${roomId}`, 'player-join');

    let organizationId = 'DEFAULT';

    // Any join into an existing room means it is not abandoned — keep it alive.
    if (rooms.has(roomId)) {
      cancelPendingRoomCleanup(roomId, wantsHost ? 'host rejoined' : 'player joined');
    }

    // Create room if it doesn't exist (prefer live_rooms snapshot after deploy/restart)
    if (!rooms.has(roomId)) {
      const restored = await tryRestoreRoomFromLiveSnapshot(roomId);
      if (!restored) {
        logger.info(`Creating new room: ${roomId} for organization: ${organizationId}`, 'room-create');
        const newRoom = {
          id: roomId,
          organizationId: organizationId,
          host: wantsHost ? socket.id : null,
          hostClientId: wantsHost && clientId ? clientId : null,
          players: new Map(),
          gameState: 'waiting',
          snippetLength: 30,
          winners: [],
          repeatMode: false,
          volume: 100,
          /** When true, only in-person players can pause/end the round with a verified bingo; online players get unofficial bingo. */
          hybridInPersonPlusOnline: false,
          simulateSpotifyPlayback: false,
          sandbox: false,
          playlistSongs: [],
          currentSongIndex: 0,
          // Pre-queue system removed for deterministic playback
          pattern: 'line', // Default pattern
          linesRequired: 1,
          customPattern: undefined, // Will be set when custom pattern is chosen
          customPatternName: '',
          customPatternReverse: false,
          customPatternAllowRotation: false,
          customPatternAllowMirror: false,
          customPatternAnywhere: false,
          patternComposite: undefined,
          letterRevealIntervalSec: DEFAULT_LETTER_REVEAL_INTERVAL_SEC,
          publicDisplayTitleRevealMode: DEFAULT_PUBLIC_DISPLAY_TITLE_REVEAL_MODE,
          publicDisplayLetterRevealToast: true,
          maxPlayerBingoCards: 1,
          maxSongRequestsPerPlayer: DEFAULT_MAX_SONG_REQUESTS_PER_PLAYER,
          manualPlayerExtras: false,
          bingoWinPolicy: 'any_round',
          oneWinPerRound: false,
          songRequests: [],
          createdAt: new Date().toISOString()
        };
        rooms.set(roomId, newRoom);
        await hydrateRoomSongRequests(newRoom);

        // Log organization info
        if (organizationId !== 'DEFAULT') {
          routineServerLog(`🏢 Room ${roomId} created for organization ${organizationId}`);
        }
      }
    }

    const room = rooms.get(roomId);

    /**
     * Socket-first room creation (above) does not set ownerUserId. Without it, spotifyOrgForRoom()
     * falls back to DEFAULT and uses the wrong token row — refresh can fail with invalid_client
     * when env/DB was migrated to a new Spotify app while user tokens live on user_${uid}.
     * Claim the room for the first signed-in host (same as POST /api/host/rooms pre-seeded rooms).
     */
    if (wantsHost && claimUid != null && room && room.ownerUserId == null) {
      room.ownerUserId = claimUid;
    }

    /** Host-owned rooms: only the signed-in host may take the host role. */
    if (wantsHost && room.ownerUserId != null) {
      if (claimUid == null || Number(claimUid) !== Number(room.ownerUserId)) {
        socket.emit('host-join-denied', {
          roomId,
          reason: 'not_room_owner',
          message: 'Sign in as the host who created this room to run the host controls.',
        });
        return;
      }
    }

    /**
     * Seed projector defaults from the host's saved DB preferences the first time the owner
     * joins this room. Rooms otherwise start at hard-coded defaults (e.g. 15s letter reveal),
     * and the join room-state echo could overwrite the host's saved value (e.g. 10s) before
     * the client pushed its preferences — making saved defaults appear to never apply.
     */
    if (wantsHost && room.ownerUserId != null && db && !room.hostProjectorPrefsSeeded) {
      room.hostProjectorPrefsSeeded = true;
      try {
        const prefRow = await hostPreferencesStore.getHostPreferences(db, room.ownerUserId);
        const p = prefRow?.payload;
        if (p && typeof p === 'object') {
          if (p.letterRevealIntervalSec != null && Number.isFinite(Number(p.letterRevealIntervalSec))) {
            room.letterRevealIntervalSec = clampLetterRevealIntervalSec(Number(p.letterRevealIntervalSec));
          }
          if (
            p.publicDisplayTitleRevealMode === 'letter' ||
            p.publicDisplayTitleRevealMode === 'track_start' ||
            p.publicDisplayTitleRevealMode === 'track_end'
          ) {
            room.publicDisplayTitleRevealMode = p.publicDisplayTitleRevealMode;
          }
          if (typeof p.publicDisplayLetterRevealToast === 'boolean') {
            room.publicDisplayLetterRevealToast = p.publicDisplayLetterRevealToast;
          }
          const seededLetters = sanitizeBingoColumnLetters(p.bingoColumnLetters);
          if (seededLetters) room.bingoColumnLetters = seededLetters;
          // Never clobber a live / restored room's cards-per-player from saved prefs
          // (after deploy, host rejoin used to reset max→1 and wipe second cards).
          if (
            p.maxPlayerBingoCards != null &&
            !room.restoredFromLiveSnapshot &&
            !room.mixFinalized &&
            room.gameState === 'waiting'
          ) {
            room.maxPlayerBingoCards = playerBingoCards.normalizeMaxPlayerBingoCards(
              p.maxPlayerBingoCards,
              1,
            );
          }
          if (p.bingoWinPolicy === 'one_win' || p.bingoWinPolicy === 'any_round') {
            room.bingoWinPolicy = p.bingoWinPolicy;
          }
          if (typeof p.oneWinPerRound === 'boolean') {
            room.oneWinPerRound = p.oneWinPerRound;
          }
          routineServerLog(
            `🔤 Seeded projector defaults from saved host prefs for room ${roomId} (letter reveal ${letterRevealIntervalSecForRoom(room)}s)`,
          );
        }
      } catch (e) {
        console.warn('Projector prefs seed failed (using room defaults):', e?.message || e);
      }
    }
    
    // Join the socket room
    socket.join(roomId);
    
    /** Only one active host; reconnect allowed if clientId matches room.hostClientId; takeover if old host socket disconnected */
    let effectiveIsHost = wantsHost;
    participantIdentity.ensureRoomIdentityMaps(room);
    if (wantsHost) {
      const hostParticipantId = participantIdentity.participantIdForJoin({
        isHost: true,
        clientId,
        ownerUserId: room.ownerUserId ?? claimUid,
        hostClientId: room.hostClientId,
      });
      if (!room.host) {
        participantIdentity.setHostBinding(room, {
          participantId: hostParticipantId,
          socketId: socket.id,
          clientId: clientId || undefined,
        });
        effectiveIsHost = true;
        routineServerLog(`Set ${playerName} as host for room: ${roomId}`);
      } else if (room.host === socket.id) {
        participantIdentity.setHostBinding(room, {
          participantId: hostParticipantId || room.hostParticipantId,
          socketId: socket.id,
          clientId: clientId || room.hostClientId || undefined,
        });
        effectiveIsHost = true;
      } else {
        const oldHostSocket = io.sockets.sockets.get(room.host);
        const oldHostConnected = !!(oldHostSocket && oldHostSocket.connected);
        const sameClientReconnect = clientId && room.hostClientId && clientId === room.hostClientId;
        const sameHostParticipant =
          hostParticipantId &&
          room.hostParticipantId &&
          hostParticipantId === room.hostParticipantId;
        if (sameClientReconnect || sameHostParticipant) {
          if (room.host && room.host !== socket.id) {
            removeSupersededHostSeat(room, room.host, 'host reconnect');
          }
          participantIdentity.setHostBinding(room, {
            participantId: hostParticipantId || room.hostParticipantId,
            socketId: socket.id,
            clientId: clientId || room.hostClientId || undefined,
          });
          effectiveIsHost = true;
          routineServerLog(`Host reconnected (stable id) for room ${roomId}`);
        } else if (!oldHostConnected) {
          if (pendingHostClearTimers.has(roomId)) {
            effectiveIsHost = false;
            routineServerLog(`Host grace active — refusing takeover of room ${roomId}`);
            socket.emit('host-join-denied', {
              roomId,
              reason: 'host_reconnecting',
              message: 'The host connection blipped. Give them a few seconds to reconnect.',
            });
            return;
          }
          participantIdentity.setHostBinding(room, {
            participantId: hostParticipantId,
            socketId: socket.id,
            clientId: clientId || undefined,
          });
          effectiveIsHost = true;
          routineServerLog(`New host claimed room ${roomId} (previous host disconnected)`);
        } else {
          /** Active host socket still connected, but room is host-owned and joiner is that owner (e.g. "Continue" after modal, new tab, or clientId mismatch). Allow takeover. */
          const ownerUid = room.ownerUserId != null ? Number(room.ownerUserId) : null;
          if (
            ownerUid != null &&
            claimUid != null &&
            Number(claimUid) === ownerUid
          ) {
            if (room.host && room.host !== socket.id) {
              removeSupersededHostSeat(room, room.host, 'host owner takeover');
            }
            participantIdentity.setHostBinding(room, {
              participantId: hostParticipantId || `host:user:${ownerUid}`,
              socketId: socket.id,
              clientId: clientId || undefined,
            });
            effectiveIsHost = true;
            routineServerLog(`Host takeover by room owner (uid ${ownerUid}) for room ${roomId}`);
          } else {
            effectiveIsHost = false;
            console.warn(`Host claim rejected for ${playerName} — room ${roomId} already has an active host`);
            socket.emit('host-join-denied', {
              roomId,
              reason: 'room_has_host',
              message: 'This room already has a host. Use the player link to join, or wait for the host to leave.'
            });
            // Do not seat a denied host claim as a normal player — that left Host UI able to
            // emit finalize-mix and get "Only the host can finalize the mix".
            return;
          }
        }
      }
    }

    if (effectiveIsHost) cancelPendingHostClear(roomId);

    if (wantsHost && !effectiveIsHost) {
      // Other denial paths (secret/owner) already emitted host-join-denied above.
      return;
    }
    
    const inPerson = data.inPerson !== false;
    const joinedPlayerUserId = !effectiveIsHost ? resolvePlayerUserIdFromJoin(socket, data) : null;
    if (joinedPlayerUserId != null) socket.playerUserId = joinedPlayerUserId;

    let accountAvatar = '';
    if (!effectiveIsHost && joinedPlayerUserId != null && db) {
      try {
        const acct = await playerAccountsStore.getAccountById(db, joinedPlayerUserId);
        accountAvatar = acct?.avatar || '';
      } catch (e) {
        console.warn('join-room load account avatar:', e?.message || e);
      }
    }
    const priorPlayer =
      !effectiveIsHost && clientId ? findPriorPlayerByClientId(room, clientId, socket.id) : null;
    let joinedAvatar = '';
    if (!effectiveIsHost) {
      const rawJoinAvatar =
        normalizePlayerAvatarFromJoin(data, accountAvatar) ||
        (typeof priorPlayer?.avatar === 'string' ? priorPlayer.avatar : '');
      joinedAvatar = rawJoinAvatar ? await resolvePlayerAvatarValue(rawJoinAvatar) : '';
    }

    // Guest name is not a credential — block joining as another active player's display name.
    if (!effectiveIsHost && typeof playerName === 'string' && playerName.trim()) {
      const want = playerName.trim().toLowerCase();
      let nameTakenBy = null;
      for (const [sid, p] of room.players) {
        if (sid === socket.id) continue;
        if (priorPlayer && sid === priorPlayer.id) continue;
        if (!p || p.isHost || isDisplayConnectionPlayer(p)) continue;
        if (String(p.name || '').trim().toLowerCase() !== want) continue;
        const sameClient = clientId && p.clientId && p.clientId === clientId;
        const sameAccount =
          joinedPlayerUserId != null &&
          p.playerUserId != null &&
          Number(p.playerUserId) === Number(joinedPlayerUserId);
        if (sameClient || sameAccount) continue;
        nameTakenBy = p;
        break;
      }
      if (nameTakenBy) {
        socket.emit('join-denied', {
          roomId,
          reason: 'name_taken',
          message: `“${playerName.trim()}” is already playing in this room. Pick a different name.`,
        });
        return;
      }
    }

    if (priorPlayer && priorPlayer.id !== socket.id) {
      if (priorPlayer.participantId) {
        participantIdentity.unbindParticipantSocket(room, priorPlayer.participantId, priorPlayer.id);
      }
      room.players.delete(priorPlayer.id);
    }

    const joinedParticipantId =
      priorPlayer?.participantId ||
      participantIdentity.participantIdForJoin({
        isHost: effectiveIsHost,
        isDisplay: String(playerName || '').trim() === 'Display',
        clientId,
        ownerUserId: room.ownerUserId ?? claimUid,
        hostClientId: room.hostClientId,
      });

    const player = {
      id: socket.id,
      name: playerName,
      isHost: effectiveIsHost,
      hasBingo: priorPlayer?.hasBingo === true,
      hasOfficialBingoWin:
        priorPlayer?.hasOfficialBingoWin === true ||
        (!priorPlayer && snapshotPlayerByClientId(room, clientId)?.hasOfficialBingoWin === true),
      hasOfficialRoundWin:
        priorPlayer?.hasOfficialRoundWin === true ||
        (!priorPlayer && snapshotPlayerByClientId(room, clientId)?.hasOfficialRoundWin === true),
      disqualifiedCardIds: Array.isArray(priorPlayer?.disqualifiedCardIds)
        ? [...priorPlayer.disqualifiedCardIds]
        : [],
      clientId: clientId || null,
      participantId: joinedParticipantId || null,
      /** false = joined as remote/online when host enables hybrid mode */
      inPerson,
      playerUserId: joinedPlayerUserId,
      avatar: joinedAvatar || '',
      bingoCard: priorPlayer?.bingoCard || null,
      patternComplete: priorPlayer?.patternComplete === true,
    };
    if (!effectiveIsHost) {
      manualPlayerExtras.copyManualExtras(
        player,
        priorPlayer || snapshotPlayerByClientId(room, clientId),
      );
    }
    
    room.players.set(socket.id, player);
    if (joinedParticipantId) {
      if (!socket.data) socket.data = {};
      socket.data.participantId = joinedParticipantId;
      participantIdentity.bindParticipantSocket(room, joinedParticipantId, socket.id);
    }
    if (effectiveIsHost && joinedParticipantId) {
      room.hostParticipantId = joinedParticipantId;
    }

    if (!effectiveIsHost && clientId) {
      void recordPlayerDataJoin(room, player, playerPreferences);
      if (joinedPlayerUserId != null) {
        void playerAccountsStore.linkClientToAccount(db, clientId, joinedPlayerUserId);
        void playerAccountsStore
          .recordGameJoin(db, joinedPlayerUserId, playerStatsContext(room, player))
          .then((rows) => {
            if (rows) player.achievements = playerAchievements.compactPublicRows(rows);
          })
          .catch((e) => console.warn('recordGameJoin achievements:', e?.message || e));
      }
    }

    if (isDisplayConnectionPlayer(player)) {
      touchDisplayPresence(room, socket.id);
      emitDisplayPresence(roomId, room);
    }

    ensureRoomOwnerFromHostSocket(room);
    
    if (room.ownerUserId != null && db) {
      try {
        await resolveRoomVenueBranding(room);
      } catch (e) {
        console.error('join-room resolveRoomVenueBranding:', e?.message || e);
      }
    }
    try {
      io.to(roomId).emit('venue-branding', { venueBranding: venueBrandingForRoom(room) });
    } catch (e) {
      console.error('join-room venue-branding emit:', e?.message || e);
    }

    if (effectiveIsHost) {
      for (const [pid, p] of [...room.players.entries()]) {
        if (pid !== socket.id && p?.isHost) {
          removeSupersededHostSeat(room, pid, 'replaced by new host join');
        }
      }
      try {
        await ensureRoomDbOrganizationId(room, socket);
        await pushSongAliasesToHostSocket(socket, room);
      } catch (e) {
        console.error('join-room song aliases:', e?.message || e);
      }
    }
    
    routineServerLog(`Player ${playerName} joined room ${roomId}. Total players: ${room.players.size}`);
    showLog.routineLogThrottled(
      `room-host:${roomId}`,
      `Room host: ${room.host ?? 'null'}, current socket: ${socket.id}`,
      routineServerLog,
      120_000,
    );
    
    // Host + projector only — players do not need roster fan-out on every join/card deal.
    emitToHostAndDisplays(roomId, room, 'player-joined', {
      playerId: socket.id,
      playerName: playerName,
      isHost: effectiveIsHost,
      isVirtual: virtualPlayers.isVirtualPlayer(player),
      playerCount: getNonHostPlayerCount(room),
      inPerson,
      avatar: typeof player.avatar === 'string' ? player.avatar : '',
    });
    emitRoomPlayersRosterToHosts(roomId, room);

    if (effectiveIsHost) {
      socket.emit('display-presence', buildDisplayPresencePayload(room));
    }

    // Emit successful room join confirmation to the joining socket
    if (!effectiveIsHost) {
      socket.emit('max-song-requests-per-player-updated', {
        maxRequests: requestAllowanceForRoomPlayer(room, player),
      });
    }

    socket.emit('room-joined', {
      roomId: roomId,
      organizationId: organizationId,
      playerName: playerName,
      isHost: effectiveIsHost,
      participantId: player.participantId || null,
      playerCount: getNonHostPlayerCount(room),
      hybridInPersonPlusOnline: !!room.hybridInPersonPlusOnline,
      featureFlags: effectiveIsHost ? roomFeatureFlags.view(room) : undefined,
      venueBranding: venueBrandingForRoom(room),
    tipJar: tipJarForRoom(room),
    });

    // Log join roster count only (full name list is noisy with 50+ players).
    showLog.routineLogThrottled(
      `room-roster:${roomId}`,
      `👥 Room ${roomId}: ${getNonHostPlayerCount(room)} players (+${effectiveIsHost ? 'host' : playerName})`,
      routineServerLog,
      60_000,
    );

    // If a game is already in progress or mix is finalized, provide the joining player with state
    (async () => {
      try {
        // HOST RECONNECTION: Send comprehensive state sync
        if (effectiveIsHost) {
          routineServerLog(`🔄 Host reconnecting - sending full state sync for ${playerName}`);
          
          // Send current game state
          const playedSongIds = syncCalledSongIdsFromPlaybackIndex(room);
          
          socket.emit('room-state', {
            isPlaying: room.gameState === 'playing',
            ...patternMetaForClient(room),
            currentSong: currentSongPayloadForRoomState(room.currentSong, room.dbOrganizationId ?? null),
            snippetLength: room.snippetLength || 30,
            randomStarts: room.randomStarts || 'none',
            playerCount: getNonHostPlayerCount(room),
            gameState: room.gameState,
            needsHostResume: !!room.needsHostResume,
            winners: room.winners || [],
            playedSongs: playedSongsPayloadForRoomState(room, playedSongIds),
            playedSongIds,
            totalPlayedCount: playedSongIds.length,
            currentSongIndex: room.currentSongIndex || 0,
            totalSongs: room.playlistSongs?.length || 0,
            syncTimestamp: Date.now(),
            roundWinners: room.roundWinners || [],
            mixFinalized: room.mixFinalized || false,
            playlists: room.finalizedPlaylists || room.playlists || [],
            selectedDeviceId: room.selectedDeviceId || null,
            hybridInPersonPlusOnline: !!room.hybridInPersonPlusOnline,
            simulateSpotifyPlayback: roomSimulatesSpotifyPlayback(room),
            featureFlags: roomFeatureFlags.view(room),
            publicDisplayFontSize: room.publicDisplayFontSize || 1.0,
            publicDisplayCallListMode: room.publicDisplayCallListMode || 'auto',
            letterRevealIntervalSec: letterRevealIntervalSecForRoom(room),
            publicDisplayTitleRevealMode: publicDisplayTitleRevealModeForRoom(room),
            publicDisplayLetterRevealToast: letterRevealToastEnabledForRoom(room),
            venueBranding: venueBrandingForRoom(room),
    tipJar: tipJarForRoom(room),
            ...publicDisplayRoomStateExtras(room),
          });
          if (room.needsHostResume) {
            socket.emit('playback-warning', {
              message:
                'Server restarted mid-show — call board and pool were restored. Press Resume / Start on the locked speaker to continue audio.',
              type: 'needs_host_resume',
            });
          }
          
          // Send current song info if playing
          if (room.currentSong && room.snippetLength) {
            emitCurrentSongPlayingToSocket(socket, room);
          }
          
          // Immediately send player cards to reconnecting host
          void ensureActivePlayersHaveCards(roomId, room).then((recovered) => {
            if (recovered > 0) {
              routineServerLog(`✅ Host reconnect: recovered ${recovered} missing player card(s)`);
            }
            sendPlayerCardUpdates(roomId, true);
          });
          emitRoomPlayersRosterToHosts(roomId, room);

          if (Array.isArray(room.bingoVerificationQueue) && room.bingoVerificationQueue.length > 0) {
            const head = room.bingoVerificationQueue[0]?.verificationData;
            if (head) {
              emitBingoVerificationToHosts(io, room, roomId, head);
              routineServerLog(`📤 Re-sent head bingo verification to reconnecting host (${room.bingoVerificationQueue.length} in queue)`);
            }
          }
          
          // Note: Pending verifications use bingoVerificationQueue; head is replayed above.
          
          routineServerLog(`✅ Host reconnection state sync complete for ${playerName}`);
        } else {
          // Non-host player: do NOT push currently-playing track (cheat vector).
          // Cards via bingo-cards; pattern via pattern-updated + sync-state room-state.
          socket.emit('pattern-updated', patternMetaForClient(room));
        }

        await restoreOrDealBingoCardForJoiner(room, roomId, socket, clientId, { allowDeal: true });
        if (
          !playerBingoCards.asBingoCardList(room.bingoCards?.get(socket.id)).length &&
          !effectiveIsHost &&
          (room.playlistSongs?.length || room.playlists?.length || room.finalizedPlaylists?.length)
        ) {
          // Non-host only — host does not need a bingo card
          routineServerLog(`🎲 Generating bingo card for player ${playerName}`);
          // generateBingoCardForPlayer already storePlayerBingoCards (full list) — do not overwrite clientCards with card[0].
          await generateBingoCardForPlayer(roomId, socket.id);
        }
      } catch (e) {
        console.error('❌ Error preparing join-in-progress state:', e?.message || e);
      }
    })();
  });

  // Short rehearsal feedback from a joined player to the active host.
  socket.on('player-feedback', (data = {}, acknowledge) => {
    const reply = (payload) => {
      if (typeof acknowledge === 'function') acknowledge(payload);
    };

    try {
      const roomId = typeof data.roomId === 'string' ? data.roomId : '';
      const room = rooms.get(roomId);
      const player = room?.players?.get(socket.id);
      const message =
        typeof data.message === 'string'
          ? data.message.replace(/\s+/g, ' ').trim().slice(0, 300)
          : '';

      if (!room || !player || player.isHost || isDisplayConnectionPlayer(player) || !message) {
        reply({ ok: false });
        return;
      }

      const now = Date.now();
      if (socket.lastPlayerFeedbackAt && now - socket.lastPlayerFeedbackAt < 2000) {
        reply({ ok: false });
        return;
      }
      socket.lastPlayerFeedbackAt = now;

      const feedback = {
        id: `${now}-${socket.id}`,
        playerName: player.name || 'Player',
        avatar: typeof player.avatar === 'string' ? player.avatar : '',
        message,
        submittedAt: now,
      };
      // A rehearsal night should fit comfortably while keeping room memory bounded.
      room.playerFeedback = [
        ...(Array.isArray(room.playerFeedback) ? room.playerFeedback : []),
        feedback,
      ].slice(-500);

      const hostSocketIds = new Set();
      if (room.host) hostSocketIds.add(room.host);
      for (const [playerId, roomPlayer] of room.players) {
        if (roomPlayer?.isHost) hostSocketIds.add(playerId);
      }
      for (const hostSocketId of hostSocketIds) {
        io.to(hostSocketId).emit('player-feedback', feedback);
      }

      routineServerLog(`💬 Player feedback in room ${roomId} from ${feedback.playerName}: ${message}`);
      reply({ ok: true });
    } catch (error) {
      console.error('player-feedback failed:', error?.message || error);
      reply({ ok: false });
    }
  });

  // Audience song requests for the room-level Requests meta-round.
  socket.on('song-request', (data = {}, acknowledge) => {
    const reply = (payload) => {
      if (typeof acknowledge === 'function') acknowledge(payload);
    };
    try {
      const roomId = typeof data.roomId === 'string' ? data.roomId : '';
      const room = rooms.get(roomId);
      const player = room?.players?.get(socket.id);
      const title =
        typeof data.title === 'string' ? data.title.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      const artist =
        typeof data.artist === 'string' ? data.artist.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      if (!room || !player || player.isHost || isDisplayConnectionPlayer(player) || !title) {
        reply({ ok: false });
        return;
      }
      const now = Date.now();
      if (socket.lastSongRequestAt && now - socket.lastSongRequestAt < 3000) {
        reply({ ok: false, reason: 'too_fast' });
        return;
      }
      socket.lastSongRequestAt = now;
      const clientId =
        typeof player.clientId === 'string' && player.clientId.trim()
          ? player.clientId.trim().slice(0, 128)
          : undefined;
      const cap = requestAllowanceForRoomPlayer(room, player);
      const used = countPlayerSongRequestsTowardCap(room, {
        clientId: clientId || undefined,
        playerName: player.name || '',
      });
      if (used >= cap) {
        reply({
          ok: false,
          reason: 'limit_reached',
          maxSongRequestsPerPlayer: cap,
          message: `Request limit reached (${cap} per player). Ask the host if you need more.`,
        });
        return;
      }
      const request = {
        id: `${now}-${socket.id}`,
        playerName: player.name || 'Player',
        avatar: typeof player.avatar === 'string' ? player.avatar : '',
        ...(clientId ? { clientId } : {}),
        title,
        artist,
        submittedAt: now,
        status: 'pending',
      };
      room.songRequests = [
        ...(Array.isArray(room.songRequests) ? room.songRequests : []),
        request,
      ].slice(-roomSongRequestsStore.MAX_ROOM_SONG_REQUESTS);
      persistRoomSongRequests(room);
      archiveSongRequest(room, request);
      for (const [playerId, roomPlayer] of room.players) {
        if (playerId === room.host || roomPlayer?.isHost) {
          io.to(playerId).emit('song-request-updated', request);
        }
      }
      const mySongRequests = roomSongRequestsStore.filterMySongRequests(room.songRequests, {
        clientId: clientId || undefined,
        playerName: player.name || '',
      });
      reply({
        ok: true,
        request,
        mySongRequests,
        maxSongRequestsPerPlayer: cap,
      });
    } catch (error) {
      console.error('song-request failed:', error?.message || error);
      reply({ ok: false });
    }
  });

  /** Host adds a request into the same audience queue (counts under a synthetic host client key). */
  socket.on('host-song-request', (data = {}, acknowledge) => {
    const reply = (payload) => {
      if (typeof acknowledge === 'function') acknowledge(payload);
    };
    try {
      const roomId = typeof data.roomId === 'string' ? data.roomId : '';
      const room = rooms.get(roomId);
      if (!room) {
        reply({ ok: false });
        return;
      }
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) {
        reply({ ok: false });
        return;
      }
      const title =
        typeof data.title === 'string' ? data.title.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      const artist =
        typeof data.artist === 'string' ? data.artist.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      if (!title) {
        reply({ ok: false, reason: 'missing_title' });
        return;
      }
      const now = Date.now();
      const hostPlayer = room.players.get(socket.id);
      const request = {
        id: `${now}-host-${socket.id}`,
        playerName:
          (typeof data.playerName === 'string' && data.playerName.trim()
            ? data.playerName.trim().slice(0, 120)
            : null) ||
          hostPlayer?.name ||
          'Host',
        avatar: typeof hostPlayer?.avatar === 'string' ? hostPlayer.avatar : '',
        clientId: `host:${room.hostClientId || room.id || 'room'}`,
        title,
        artist,
        submittedAt: now,
        status: 'pending',
        fromHost: true,
      };
      room.songRequests = [
        ...(Array.isArray(room.songRequests) ? room.songRequests : []),
        request,
      ].slice(-roomSongRequestsStore.MAX_ROOM_SONG_REQUESTS);
      persistRoomSongRequests(room);
      archiveSongRequest(room, request);
      for (const [playerId, roomPlayer] of room.players) {
        if (playerId === room.host || roomPlayer?.isHost) {
          io.to(playerId).emit('song-request-updated', request);
        }
      }
      reply({ ok: true, request });
    } catch (error) {
      console.error('host-song-request failed:', error?.message || error);
      reply({ ok: false });
    }
  });

  socket.on('set-max-song-requests-per-player', (data = {}) => {
    try {
      const { roomId, maxRequests } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      const next = normalizeMaxSongRequestsPerPlayer(maxRequests, maxSongRequestsPerPlayerForRoom(room));
      if (maxSongRequestsPerPlayerForRoom(room) === next) {
        emitToHostAndDisplays(roomId, room, 'max-song-requests-per-player-updated', { maxRequests: next });
        emitPlayerRequestAllowances(roomId, room);
        return;
      }
      room.maxSongRequestsPerPlayer = next;
      emitToHostAndDisplays(roomId, room, 'max-song-requests-per-player-updated', { maxRequests: next });
      emitPlayerRequestAllowances(roomId, room);
      routineServerLog(`🎫 Max song requests per player for room ${roomId}: ${next}`);
    } catch (e) {
      console.error('❌ Error setting max song requests per player:', e?.message || e);
    }
  });

  socket.on('moderate-song-request', (data = {}, acknowledge) => {
    const reply = (payload) => {
      if (typeof acknowledge === 'function') acknowledge(payload);
    };
    try {
      const roomId = typeof data.roomId === 'string' ? data.roomId : '';
      const room = rooms.get(roomId);
      const player = room?.players?.get(socket.id);
      const isHost = !!room && (socket.id === room.host || player?.isHost);
      const status =
        data.status === 'approved'
          ? 'approved'
          : data.status === 'rejected'
            ? 'rejected'
            : data.status === 'pending'
              ? 'pending'
              : '';
      if (!room || !isHost || !status || typeof data.requestId !== 'string') {
        reply({ ok: false });
        return;
      }
      const requests = Array.isArray(room.songRequests) ? room.songRequests : [];
      const index = requests.findIndex((entry) => entry?.id === data.requestId);
      if (index < 0) {
        reply({ ok: false });
        return;
      }
      const existing = requests[index];
      // Reopen only from rejected → pending (host Try again).
      if (status === 'pending' && existing?.status !== 'rejected') {
        reply({ ok: false });
        return;
      }
      let resolvedSong;
      if (status === 'approved') {
        const raw = data.resolvedSong;
        const id = typeof raw?.id === 'string' ? raw.id.trim() : '';
        const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 200) : '';
        const artist = typeof raw?.artist === 'string' ? raw.artist.trim().slice(0, 200) : '';
        if (!id || !name || !artist) {
          reply({ ok: false });
          return;
        }
        const albumIdRaw =
          raw.albumId != null
            ? String(raw.albumId).trim()
            : raw.spotifyContextAlbumId != null
              ? String(raw.spotifyContextAlbumId).trim()
              : '';
        const albumId = /^[A-Za-z0-9]{22}$/.test(albumIdRaw) ? albumIdRaw : '';
        resolvedSong = {
          id,
          name,
          artist,
          duration:
            Number.isFinite(Number(raw.duration)) && Number(raw.duration) > 0
              ? Number(raw.duration)
              : undefined,
          explicit: raw.explicit === true,
          ...(albumId ? { albumId, spotifyContextAlbumId: albumId } : {}),
        };
      }
      const titlePatch =
        typeof data.title === 'string' ? data.title.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      const artistPatch =
        typeof data.artist === 'string' ? data.artist.replace(/\s+/g, ' ').trim().slice(0, 120) : null;
      const updated = {
        ...existing,
        status,
        moderatedAt: Date.now(),
        ...(titlePatch ? { title: titlePatch } : {}),
        ...(artistPatch != null ? { artist: artistPatch } : {}),
        ...(status === 'approved' && resolvedSong ? { resolvedSong } : {}),
        ...(status === 'pending' || status === 'rejected'
          ? { resolvedSong: undefined }
          : {}),
      };
      if (status === 'pending' || status === 'rejected') {
        delete updated.resolvedSong;
      }
      room.songRequests = requests.map((entry, i) => (i === index ? updated : entry));
      persistRoomSongRequests(room);
      archiveSongRequest(room, updated);
      const submitterClientId =
        typeof updated.clientId === 'string' && updated.clientId.trim()
          ? updated.clientId.trim()
          : '';
      const submitterName =
        typeof updated.playerName === 'string' ? updated.playerName.trim() : '';
      for (const [playerId, roomPlayer] of room.players) {
        if (playerId === room.host || roomPlayer?.isHost) {
          io.to(playerId).emit('song-request-updated', updated);
          continue;
        }
        if (isDisplayConnectionPlayer(roomPlayer)) continue;
        const playerClientId =
          typeof roomPlayer?.clientId === 'string' ? roomPlayer.clientId.trim() : '';
        if (submitterClientId && playerClientId && playerClientId === submitterClientId) {
          io.to(playerId).emit('song-request-updated', updated);
        } else if (!submitterClientId && submitterName && roomPlayer?.name === submitterName) {
          io.to(playerId).emit('song-request-updated', updated);
        }
      }
      reply({ ok: true, request: updated });
    } catch (error) {
      console.error('moderate-song-request failed:', error?.message || error);
      reply({ ok: false });
    }
  });

  socket.on('remove-song-request', (data = {}, acknowledge) => {
    const reply = (payload) => {
      if (typeof acknowledge === 'function') acknowledge(payload);
    };
    try {
      const roomId = typeof data.roomId === 'string' ? data.roomId : '';
      const room = rooms.get(roomId);
      const player = room?.players?.get(socket.id);
      const isHost = !!room && (socket.id === room.host || player?.isHost);
      const requestId = typeof data.requestId === 'string' ? data.requestId.trim() : '';
      if (!room || !isHost || !requestId) {
        reply({ ok: false });
        return;
      }
      const requests = Array.isArray(room.songRequests) ? room.songRequests : [];
      const index = requests.findIndex((entry) => entry?.id === requestId);
      if (index < 0) {
        reply({ ok: false });
        return;
      }
      const removed = requests[index];
      room.songRequests = requests.filter((_, i) => i !== index);
      persistRoomSongRequests(room);
      const submitterClientId =
        typeof removed?.clientId === 'string' && removed.clientId.trim()
          ? removed.clientId.trim()
          : '';
      const submitterName =
        typeof removed?.playerName === 'string' ? removed.playerName.trim() : '';
      for (const [playerId, roomPlayer] of room.players) {
        if (playerId === room.host || roomPlayer?.isHost) {
          io.to(playerId).emit('song-request-removed', { requestId });
          continue;
        }
        if (isDisplayConnectionPlayer(roomPlayer)) continue;
        const playerClientId =
          typeof roomPlayer?.clientId === 'string' ? roomPlayer.clientId.trim() : '';
        if (submitterClientId && playerClientId && playerClientId === submitterClientId) {
          io.to(playerId).emit('song-request-removed', { requestId });
        } else if (!submitterClientId && submitterName && roomPlayer?.name === submitterName) {
          io.to(playerId).emit('song-request-removed', { requestId });
        }
      }
      reply({ ok: true, requestId });
    } catch (error) {
      console.error('remove-song-request failed:', error?.message || error);
      reply({ ok: false });
    }
  });

  socket.on('clear-song-requests', (data = {}) => {
    const roomId = typeof data.roomId === 'string' ? data.roomId : '';
    const room = rooms.get(roomId);
    const player = room?.players?.get(socket.id);
    if (!room || (socket.id !== room.host && !player?.isHost)) return;
    room.songRequests = [];
    clearPersistedRoomSongRequests(roomId);
    for (const [playerId, roomPlayer] of room.players) {
      if (playerId === room.host || roomPlayer?.isHost) {
        io.to(playerId).emit('song-requests-cleared');
      } else if (!isDisplayConnectionPlayer(roomPlayer)) {
        io.to(playerId).emit('song-requests-cleared');
      }
    }
  });

  // Start game
  socket.on('find-clean-edits', async (data) => {
    const roomId = data && data.roomId != null ? String(data.roomId) : '';
    const room = rooms.get(roomId);
    if (!room || !participantIdentity.requireHost(socket, room)) {
      socket.emit('clean-edits-found', { ok: false, message: 'Only the host can look for clean recordings.' });
      return;
    }
    if (room.gameState === 'playing' || room.gameState === 'paused_for_verification') {
      socket.emit('clean-edits-found', {
        ok: false,
        message: 'Wait until the live round is over. A round that is already playing stays as it is.',
      });
      return;
    }
    const uid = socket.hostUserId != null ? Number(socket.hostUserId) : null;
    const spotify = uid != null ? multiTenantSpotify.getService(`user_${uid}`) : null;
    const songs = Array.isArray(data?.songs) ? data.songs.slice(0, 80) : [];
    const explicitSongs = songs.filter((song) => song && song.explicit === true && song.id && song.name);
    const proposals = [];
    const claimed = new Set(songs.map((song) => (song && song.id != null ? String(song.id) : '')).filter(Boolean));
    const needsSearch = [];
    for (const song of explicitSongs) {
      const localPool = songs.filter((other) => other && String(other.id) !== String(song.id) && other.explicit !== true);
      const local = cleanEditMatch.pickBestCleanCandidate(song, localPool);
      if (local && local.confidence === 'high' && !claimed.has(String(local.song.id))) {
        claimed.add(String(local.song.id));
        proposals.push({
          fromId: String(song.id),
          fromName: String(song.name || ''),
          fromArtist: String(song.artist || ''),
          confidence: 'high',
          source: 'pool',
          match: {
            id: String(local.song.id),
            name: String(local.song.name || ''),
            artist: String(local.song.artist || ''),
          },
        });
      } else {
        needsSearch.push(song);
      }
    }
    let rateLimited = false;
    const SEARCH_CAP = 30;
    for (let i = 0; i < needsSearch.length; i++) {
      const song = needsSearch[i];
      if (rateLimited || i >= SEARCH_CAP || !spotify) {
        proposals.push({
          fromId: String(song.id),
          fromName: String(song.name || ''),
          fromArtist: String(song.artist || ''),
          confidence: 'none',
          reason: !spotify ? 'no_spotify' : rateLimited ? 'rate_limit' : 'not_checked',
        });
        continue;
      }
      const query = cleanEditMatch.cleanSearchQuery(song);
      if (!query) {
        proposals.push({
          fromId: String(song.id),
          fromName: String(song.name || ''),
          fromArtist: String(song.artist || ''),
          confidence: 'none',
          reason: 'no_match',
        });
        continue;
      }
      try {
        const tracks = await spotify.searchTracksForSongRequest(query, 5, 0);
        const picked = cleanEditMatch.pickBestCleanCandidate(song, tracks);
        const albumId =
          picked && typeof picked.song.albumId === 'string' && /^[A-Za-z0-9]{22}$/.test(picked.song.albumId)
            ? picked.song.albumId
            : '';
        if (picked && albumId && !claimed.has(String(picked.song.id))) {
          claimed.add(String(picked.song.id));
          proposals.push({
            fromId: String(song.id),
            fromName: String(song.name || ''),
            fromArtist: String(song.artist || ''),
            confidence: picked.confidence,
            source: 'spotify',
            match: {
              id: String(picked.song.id),
              name: String(picked.song.name || ''),
              artist: String(picked.song.artist || ''),
              albumId,
              duration_ms: Number(picked.song.duration_ms) || undefined,
            },
          });
        } else {
          proposals.push({
            fromId: String(song.id),
            fromName: String(song.name || ''),
            fromArtist: String(song.artist || ''),
            confidence: 'none',
            reason: 'no_match',
          });
        }
      } catch (error) {
        if (spotify.isRateLimitError && spotify.isRateLimitError(error)) rateLimited = true;
        proposals.push({
          fromId: String(song.id),
          fromName: String(song.name || ''),
          fromArtist: String(song.artist || ''),
          confidence: 'none',
          reason: rateLimited ? 'rate_limit' : 'error',
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 280));
    }
    socket.emit('clean-edits-found', { ok: true, proposals, rateLimited });
  });

  socket.on('finalize-mix', async (data) => {
    const { roomId, playlists, songList, freeSpace, savedRoundId, lockedPlayOrder } = data || {};
    routineServerLog('🎵 Finalizing mix for room:', roomId);
    
    const room = rooms.get(roomId);
    if (!room) {
      routineServerLog('❌ Room not found for mix finalization');
      return;
    }

    /** Commit round card identity BEFORE dealing so storePlayerBingoCards caches cards.
     * Prefer host snapshot `songList` (+ lockedPlayOrder) so the key matches Start Game. */
    const commitSavedRoundCardKey = (songsForKey) => {
      const rid = savedRoundId != null ? String(savedRoundId).trim() : '';
      if (!rid) {
        room.activeSavedRoundCardKey = null;
        return null;
      }
      const songsForIdentity =
        Array.isArray(songList) && songList.length > 0 ? songList : songsForKey;
      const order =
        Array.isArray(lockedPlayOrder) && lockedPlayOrder.length > 0 ? lockedPlayOrder : [];
      const key = savedRoundCardIdentity(rid, songsForIdentity, order, !!freeSpace);
      room.activeSavedRoundCardKey = key;
      if (key) {
        routineServerLog(`🃏 Committed saved-round card key at finalize (${rid})`);
      }
      return key;
    };

    const generateBingoCardsPreservingSavedRound = async (playlistsForCards, songsForCards) => {
      const roundKey = commitSavedRoundCardKey(songsForCards);
      const preservedCardsByPlayer = collectPreservedSavedRoundCards(room, roundKey);
      if (preservedCardsByPlayer.size > 0) {
        routineServerLog(
          `♻️ finalize-mix: restoring ${preservedCardsByPlayer.size} player card set(s) for saved-round key`,
        );
      }
      return generateBingoCards(roomId, playlistsForCards, songsForCards, {
        preservedCardsByPlayer,
      });
    };

    // Enhanced host validation with detailed logging
    let player = room.players.get(socket.id);
    const roomHostId = room.host;
    const currentSocketId = socket.id;
    let playerIsHost = !!(player && player.isHost);
    let socketIsRoomHost = roomHostId === currentSocketId;
    let isCurrentHost = socketIsRoomHost || playerIsHost;

    // Room owner on a reconnected socket: reclaim host if claim was lost (common after
    // socket reconnect / Strict Mode remount before join-room finishes reclaiming).
    const ownerUid = room.ownerUserId != null ? Number(room.ownerUserId) : null;
    const socketUid = socket.hostUserId != null ? Number(socket.hostUserId) : null;
    if (!isCurrentHost && participantIdentity.requireHost(socket, room)) {
      if (room.host && room.host !== socket.id) {
        removeSupersededHostSeat(room, room.host, 'host reclaim on finalize');
      }
      const reclaimPid =
        participantIdentity.participantIdForJoin({
          isHost: true,
          ownerUserId: ownerUid ?? socketUid,
          clientId: player?.clientId,
          hostClientId: room.hostClientId,
        }) || room.hostParticipantId;
      participantIdentity.setHostBinding(room, {
        participantId: reclaimPid,
        socketId: socket.id,
        clientId: player?.clientId || room.hostClientId || undefined,
      });
      socket.join(roomId);
      if (!player) {
        player = {
          id: socket.id,
          name: 'Host',
          isHost: true,
          clientId: null,
          participantId: reclaimPid,
          inPerson: true,
        };
        room.players.set(socket.id, player);
      } else {
        player.isHost = true;
        if (reclaimPid) player.participantId = reclaimPid;
      }
      if (reclaimPid) {
        if (!socket.data) socket.data = {};
        socket.data.participantId = reclaimPid;
        participantIdentity.bindParticipantSocket(room, reclaimPid, socket.id);
      }
      playerIsHost = true;
      socketIsRoomHost = true;
      isCurrentHost = true;
      emitRoomPlayersRosterToHosts(roomId, room);
      routineServerLog(`✅ finalize-mix: reclaimed host for room owner (uid ${ownerUid})`);
    }
    
    routineServerLog(`🔍 Host validation - Room: ${roomId}, Socket: ${currentSocketId}, Room Host: ${room.host}, Player Found: ${!!player}, Player isHost: ${!!playerIsHost}, Valid: ${isCurrentHost}`);
    
    if (!isCurrentHost) {
      routineServerLog('❌ Only host can finalize mix');
      socket.emit('finalize-mix-failed', {
        code: 'not_host',
        message:
          'Only the host can finalize the mix. Your host session may have dropped — refresh the host page or re-open this room from Home.',
      });
      socket.emit('error', {
        message:
          'Only the host can finalize the mix. Refresh the host page or re-open this room from Home.',
      });
      return;
    }

    if (room.gameState === 'playing' || room.gameState === 'paused_for_verification') {
      routineServerLog('❌ finalize-mix rejected — live round in progress:', roomId);
      socket.emit('finalize-mix-failed', {
        code: 'live_round_in_progress',
        message:
          'Cannot finalize mix while a round is live. Save other rounds as local prep only, or wait until between rounds.',
      });
      return;
    }

    // Columns need exactly 5 playlists. One list blends 1–12 playlists into a single pool.
    const finalizePlaylistCount = Array.isArray(playlists) ? playlists.length : 0;
    const finalizePoolSize = incomingPoolSize(data, finalizePlaylistCount);
    if (!poolSizeSettings.playlistCountAllowed(finalizePlaylistCount, finalizePoolSize.layout)) {
      routineServerLog(`❌ finalize-mix rejected — invalid playlist count (${finalizePlaylistCount}, ${finalizePoolSize.layout}):`, roomId);
      socket.emit('finalize-mix-failed', {
        code: 'invalid_playlist_count',
        message:
          finalizePoolSize.layout === 'columns'
            ? 'Five columns needs exactly 5 playlists.'
            : `One list uses 1 to ${poolSizeSettings.ONE_LIST_PLAYLIST_MAX} playlists. This round has ${finalizePlaylistCount}.`,
      });
      return;
    }

    if (socket.hostUserId != null && room.ownerUserId == null) {
      room.ownerUserId = socket.hostUserId;
    }
    if (room.ownerUserId != null && db) {
      try {
        await resolveRoomVenueBranding(room);
        io.to(roomId).emit('venue-branding', { venueBranding: venueBrandingForRoom(room) });
      } catch (e) {
        console.error('finalize-mix resolveRoomVenueBranding:', e?.message || e);
      }
    }

    if (resetRoomCallHistoryForPrepSwitch(room)) {
      emitRoomCallLogReset(roomId, room);
    }

    // Already finalized: replay only if playlists + free-space unchanged; otherwise full refinalize
    // (Save round / switching prep rounds sends new playlists — must not reuse prior 75 pool).
    const finalizeSizeChanged = poolSizeNeedsRefinal(room, finalizePoolSize);
    const finalizeSelectionChanged = hostFinalizeNeedsPlaylistRefinal(room, playlists, freeSpace);
    applyPoolSizeToRoom(room, finalizePoolSize);

    if (room.mixFinalized) {
      if (!finalizeSelectionChanged && !finalizeSizeChanged) {
        const rebuilt =
          Array.isArray(songList) && songList.length > 0
            ? songList
            : Array.isArray(room.finalizedSongs)
              ? room.finalizedSongs
              : [];
        if (rebuilt.length > 0) {
          const rebuiltCapped = capShowDeckLength(rebuilt, deckCapForRoom(room));
          room.finalizedSongOrder = rebuiltCapped;
          room.finalizedSongs = rebuiltCapped;
          routineServerLog(`📝 Refinalize rebuild (${rebuiltCapped.length} tracks) — same playlists, build pool (shuffle at Start Game)`);
          if (!(await requireEventCreditGate(room, roomId, socket, 'finalize-mix-failed'))) return;
          const bingoOk = await generateBingoCardsPreservingSavedRound(playlists, rebuiltCapped);
          if (!bingoOk) {
            socket.emit('finalize-mix-failed', {
              code: 'bingo_generation_failed',
              message: 'Could not rebuild bingo cards after refinalize.',
            });
            return;
          }
          emitFinalizedOrderFromRoomState(roomId, room);
          emitMixFinalized(roomId, room, socket, room.finalizedPlaylists, rebuiltCapped);
          return;
        }
        routineServerLog('⚠️ Mix already finalized for room (unchanged):', roomId);
        emitFinalizedOrderFromRoomState(roomId, room);
        socket.emit('mix-finalized', { playlists: room.finalizedPlaylists });
        return;
      }
      routineServerLog('🔄 Refinalizing mix — playlist selection or free-space changed:', roomId);
      room.mixFinalized = false;
      room.finalizedPlaylists = null;
      room.finalizedSongOrder = null;
      room.finalizedSongs = null;
      room.freeSpaceEnabled = false;
      if (room.bingoCards) room.bingoCards.clear();
      if (room.clientCards) room.clientCards.clear();
      room.playerDataRoundToken = null;
      void clearPlayerDataForRoom(roomId);
      room.fiveByFifteenColumnsIds = null;
      room.fiveByFifteenColumns = null;
      room.fiveByFifteenPlaylistNames = null;
      room.fiveByFifteenMeta = null;
      room.oneBySeventyFivePool = null;
    }

    try {
      if (!room.mixFinalized) {
        room.oneBySeventyFivePool = null;
        room.fiveByFifteenColumnsIds = null;
        room.fiveByFifteenColumns = null;
        room.fiveByFifteenPlaylistNames = null;
        room.fiveByFifteenMeta = null;
      }

      if (!Array.isArray(songList) || songList.length === 0) {
        console.warn('⚠️ finalize-mix rejected: empty songList');
        socket.emit('finalize-mix-failed', {
          code: 'empty_song_list',
          message:
            'No songs were loaded from Spotify for your playlists. Wait out rate limits, refresh your library, then finalize again.',
        });
        return;
      }

      // Persist finalized data; song order is set after optional YouTube → catalog title pass
      room.finalizedPlaylists = playlists;
      room.freeSpaceEnabled = !!freeSpace;
      
      routineServerLog('📋 Received songList for finalization:', {
          length: songList.length,
        hasPlaylistInfo: !!songList[0]?.sourcePlaylistId,
        firstSong: {
            id: songList[0].id,
            name: songList[0].name,
            sourcePlaylistId: songList[0].sourcePlaylistId,
          sourcePlaylistName: songList[0].sourcePlaylistName,
        },
      });

      let songListVerified = songList;
      try {
        songListVerified = await applyYoutubeCatalogTrackVerification(songList, {
          log: (...a) => routineServerLog('[yt-metadata]', ...a),
        });
      } catch (e) {
        routineServerLog('⚠️ YouTube metadata verification failed (using heuristic titles):', e?.message || e);
        songListVerified = songList;
      }

      // Build the 75-track pool in host send order; playback shuffle happens at Start Game only.
      let poolForCards = dedupeSongsByIdPreserveOrder(songListVerified);
      const finalizeLayout = room.poolLayout === 'columns' ? 'columns' : 'one_list';
      if (finalizeLayout === 'one_list') poolForCards = dedupeSongsForOneList(poolForCards);
      const finalizeCap = deckCapForRoom(room);
      if (finalizeLayout === 'one_list' && poolForCards.length > finalizeCap) {
        routineServerLog(
          `⚠️ Finalize: prep list has ${poolForCards.length} tracks — using first ${finalizeCap} for the bingo pool`,
        );
        poolForCards = poolForCards.slice(0, finalizeCap);
      }
      if (finalizeLayout === 'columns' && Array.isArray(playlists) && playlists.length === 5) {
        let perList = buildPerListUniqueFromSongOrder(playlists, poolForCards);
        perList = await supplementPerListPlaylistsFromSpotify(roomId, perList, playlists);
        const columnSlots = columnSlotsForRoom(room);
        const assignResult = assignGloballyUniqueFiveByFifteenColumns(perList, poolForCards, columnSlots);
        if (
          assignResult.warnings.length === 0 &&
          assignResult.perListGloballyUnique.every((pl) => pl.songs.length >= columnSlots)
        ) {
          poolForCards = flattenFiveByFifteenColumns(assignResult.perListGloballyUnique);
          routineServerLog(`📝 Column finalized pool: ${poolForCards.length} tracks (${columnSlots} per playlist column)`);
        }
      }
      room.finalizedSongOrder = poolForCards;
      room.finalizedSongs = poolForCards;
      routineServerLog(`📝 Stored ${poolForCards.length} finalized songs (build pool) for room ${roomId}`);

      if (!(await requireEventCreditGate(room, roomId, socket, 'finalize-mix-failed'))) return;

      const bingoOk = await generateBingoCardsPreservingSavedRound(playlists, poolForCards);
      if (
        Array.isArray(playlists) &&
        playlists.length === 1 &&
        Array.isArray(room.oneBySeventyFivePool) &&
        room.oneBySeventyFivePool.length > 0
      ) {
        poolForCards = normalizeShowDeckForRoom(room, poolForCards, { alignToPool: true });
        room.finalizedSongOrder = poolForCards.map((s) => ({ ...s }));
        room.finalizedSongs = poolForCards;
      }
      if (!bingoOk) {
        room.finalizedPlaylists = null;
        room.finalizedSongOrder = null;
        room.finalizedSongs = null;
        room.freeSpaceEnabled = false;
        const poolError = room.bingoPoolError;
        room.bingoPoolError = null;
        socket.emit('finalize-mix-failed', {
          code: 'bingo_generation_failed',
          message:
            poolError ||
            'Could not build the bingo pool or deal cards. Check that each playlist has enough different songs for this round’s length.',
        });
        return;
      }

      room.mixFinalized = true;
      // After mixFinalized so ID+meta rematerialize includes durations (5×15 / 1×75).
      emitFinalizedOrderFromRoomState(roomId, room);

      emitMixFinalized(roomId, room, socket, playlists, poolForCards);
      
      routineServerLog('✅ Mix finalized for room:', roomId);
    } catch (error) {
      console.error('❌ Error finalizing mix:', error);
      room.finalizedPlaylists = null;
      room.finalizedSongOrder = null;
      room.finalizedSongs = null;
      room.freeSpaceEnabled = false;
      socket.emit('finalize-mix-failed', {
        code: 'server_error',
        message: error && error.message ? String(error.message) : 'Finalize failed on server.',
      });
    }
  });

  socket.on('verify-printable-card', (data = {}) => {
    try {
      const roomId = data.roomId;
      const room = rooms.get(roomId);
      if (!room) {
        socket.emit('printable-verify-result', { ok: false, message: 'Room not found.' });
        return;
      }
      if (!participantIdentity.requireHost(socket, room)) {
        socket.emit('printable-verify-result', { ok: false, message: 'Only the host can verify a paper card.' });
        return;
      }
      const live =
        room.gameState === 'playing' || room.gameState === 'paused_for_verification';
      if (!live) {
        socket.emit('printable-verify-result', {
          ok: false,
          message: 'Start the round before verifying a paper card.',
        });
        return;
      }
      const code = normalizePrintableHostCode(data.code);
      if (!code || code === 'PREVIEW') {
        socket.emit('printable-verify-result', { ok: false, message: 'Enter the card code printed on the sheet.' });
        return;
      }
      const entry = ensurePrintableCardRegistry(room).find((row) => row && row.code === code);
      if (!entry) {
        socket.emit('printable-verify-result', {
          ok: false,
          message: `No printed card uses ${code}. Print the cards from this room, then use the code on the sheet.`,
        });
        return;
      }
      const result = queuePrintedCardCheck(roomId, room, entry);
      socket.emit('printable-verify-result', result);
      if (result.ok) {
        io.to(roomId).emit('host-card-check', { paused: room.gameState === 'paused_for_verification' });
      }
    } catch (e) {
      console.error('verify-printable-card:', e);
      socket.emit('printable-verify-result', {
        ok: false,
        message: 'Could not verify that card. Try again.',
      });
    }
  });

  socket.on('host-manual-card-pause', (data = {}) => {
    try {
      const roomId = data.roomId;
      const room = rooms.get(roomId);
      if (!room) return;
      if (!participantIdentity.requireHost(socket, room)) return;
      if (room.gameState !== 'playing') return;
      beginBingoVerificationPause(roomId, room, 'host mouse — card check');
      const payload = { paused: true, reason: 'manual_card_check' };
      room.players.forEach((playerData, hostSocketId) => {
        if (!playerData.isHost) return;
        const hostSocket = io.sockets.sockets.get(hostSocketId);
        if (hostSocket) hostSocket.emit('host-card-check', payload);
      });
      routineServerLog(`🛑 Host paused room ${roomId} from the mouse for a card check`);
    } catch (e) {
      console.warn('host-manual-card-pause:', e?.message || e);
    }
  });

  socket.on('request-finalized-order', (data = {}) => {
    try {
      const roomId = data.roomId;
      if (!roomId) return;
      const room = rooms.get(roomId);
      if (!room || !room.mixFinalized) return;
      const player = room.players.get(socket.id);
      const isCurrentHost = room.host === socket.id || !!(player && player.isHost);
      if (!isCurrentHost) return;
      emitFinalizedOrderFromRoomState(roomId, room);
    } catch (e) {
      console.warn('request-finalized-order:', e?.message || e);
    }
  });

  const PRINTABLE_HOST_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function ensurePrintableCardRegistry(room) {
    if (!Array.isArray(room.printableCardRegistry)) room.printableCardRegistry = [];
    return room.printableCardRegistry;
  }

  function mintPrintableHostCode(room) {
    const used = new Set(
      ensurePrintableCardRegistry(room)
        .map((row) => (row && row.code ? String(row.code) : ''))
        .filter(Boolean),
    );
    for (let attempt = 0; attempt < 48; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        code += PRINTABLE_HOST_CODE_ALPHABET[Math.floor(Math.random() * PRINTABLE_HOST_CODE_ALPHABET.length)];
      }
      if (!used.has(code)) return code;
    }
    return `Z${Date.now().toString(36).toUpperCase().slice(-3)}`;
  }

  function normalizePrintableHostCode(raw) {
    return String(raw || '')
      .toUpperCase()
      .replace(/[^A-Z2-9]/g, '')
      .slice(0, 6);
  }

  function calledSongIdSetForRoom(room) {
    const ids = new Set(Array.isArray(room?.calledSongIds) ? room.calledSongIds : []);
    if (room?.currentSong?.id) ids.add(room.currentSong.id);
    return ids;
  }

  function bingoCardFromPrintableEntry(entry, calledIds) {
    const squares = (Array.isArray(entry?.squares) ? entry.squares : []).map((sq) => ({
      position: sq.position,
      songId: sq.songId,
      songName: sq.songName,
      customSongName: sq.customSongName,
      artistName: sq.artistName,
      isFreeSpace: !!sq.isFreeSpace,
      marked: !!sq.isFreeSpace || !!(sq.songId && calledIds.has(sq.songId)),
    }));
    return {
      id: `print-${entry.code}`,
      cardId: `print-${entry.code}`,
      size: 5,
      squares,
    };
  }

  /** Open the same host card-check used for a phone bingo. Marks are the songs already called. */
  function queuePrintedCardCheck(roomId, room, entry) {
    const playerId = `paper:${entry.code}`;
    const queue = Array.isArray(room.bingoVerificationQueue) ? room.bingoVerificationQueue : [];
    if (queue.some((item) => item?.verificationData?.playerId === playerId)) {
      return { ok: true, queued: true, message: `Card ${entry.code} is already up for a check.` };
    }
    const calledIds = calledSongIdSetForRoom(room);
    const sourceCard = bingoCardFromPrintableEntry(entry, calledIds);
    const validationResult = validateBingoForPattern(sourceCard, room) || {
      valid: false,
      reason: 'Not a bingo yet',
    };
    const playerName = `Card ${entry.code}`;
    const playedSongs = [];
    for (const songId of calledIds) {
      const found = Array.isArray(room.playlistSongs)
        ? room.playlistSongs.find((song) => song && song.id === songId)
        : null;
      if (found) playedSongs.push({ id: found.id, name: found.name, artist: found.artist });
    }
    let winningPatternPositions = getWinningPatternPositions(sourceCard, room, validationResult);
    if (!Array.isArray(winningPatternPositions)) winningPatternPositions = [];
    const markedSquares = sourceCard.squares.filter((sq) => sq.marked);
    const matchedStages = Array.isArray(validationResult.matchedStages) ? validationResult.matchedStages : [];
    const verificationData = {
      playerId,
      participantId: null,
      playerName,
      avatar: '',
      inPerson: true,
      paperCard: true,
      paperCode: entry.code,
      playerCard: sourceCard,
      cardId: sourceCard.cardId,
      cardIndex: 1,
      cardCount: 1,
      markedSquares,
      requiredPattern: room.pattern,
      customMask: room.pattern === 'custom' ? Array.from(room.customPattern || []) : null,
      playedSongs,
      calledSongIds: Array.from(calledIds),
      currentSongIndex: room.currentSongIndex || 0,
      timestamp: Date.now(),
      validationReason: validationResult.reason || (validationResult.valid ? 'Pattern complete' : 'Not a bingo yet'),
      isValid: !!validationResult.valid,
      winningPatternPositions,
      winningPatternType: validationResult.type || room.pattern,
      ...(matchedStages.length
        ? {
            matchedStages,
            patternPrizeLadder: ladderForClient(room.patternPrizeLadder),
          }
        : {}),
    };
    const showingNow = queue.length === 0;
    if (showingNow && room.gameState === 'playing') {
      beginBingoVerificationPause(roomId, room, `paper card ${entry.code}`);
    }
    enqueueBingoVerification(io, room, roomId, verificationData, playerName);
    if (showingNow) {
      io.to(roomId).emit('bingo-verification-pending', {
        playerId,
        playerName,
        awaitingVerification: true,
      });
    }
    routineServerLog(`📄 Paper card ${entry.code} opened for host check in room ${roomId}`);
    return {
      ok: true,
      queued: true,
      message: showingNow
        ? `Card ${entry.code} is up for a check.`
        : `Card ${entry.code} is queued behind the current check.`,
    };
  }

  socket.on('request-printable-cards', (data = {}) => {
    void (async () => {
      try {
        const roomId = data.roomId;
        const raw = Number(data.count);
        const count = Number.isFinite(raw)
          ? Math.min(PRINTABLE_CARDS_HARD_MAX, Math.max(1, Math.floor(raw)))
          : 30;
        const isPreviewOnly = data.previewOnly === true && count === 1;
        const room = rooms.get(roomId);
        if (!room) {
          socket.emit('printable-cards-error', { message: 'Room not found.' });
          return;
        }
        const player = room.players.get(socket.id);
        const isCurrentHost = room.host === socket.id || !!(player && player.isHost);
        if (!isCurrentHost) {
          socket.emit('printable-cards-error', { message: 'Only the host can export printable cards.' });
          return;
        }
        if (!isPreviewOnly) {
          if (!(await requireEventCreditGate(room, roomId, socket, 'printable-cards-error'))) return;
        }
        ensureRoomOwnerFromHostSocket(room);
        try {
          await resolveRoomVenueBranding(room);
        } catch (e) {
          console.warn('request-printable-cards resolveRoomVenueBranding:', e?.message || e);
        }
        const roundExport =
          data.roundExport && typeof data.roundExport === 'object' ? data.roundExport : null;
        const exportSongs = roundExport ? normalizeRoundExportSongs(roundExport.songs) : [];
        const useRoundSnapshot = exportSongs.length > 0;

        const useFreeSpace = useRoundSnapshot
          ? typeof roundExport.freeSpace === 'boolean'
            ? roundExport.freeSpace
            : !!room.freeSpaceEnabled
          : typeof data.freeSpace === 'boolean'
            ? data.freeSpace
            : !!room.freeSpaceEnabled;

        if (!useRoundSnapshot && !room.mixFinalized) {
          socket.emit('printable-cards-error', {
            message: 'Finalize the mix first so the bingo pool is locked.',
          });
          return;
        }

        const minPool = useFreeSpace ? 24 : 25;
        if (useRoundSnapshot && exportSongs.length < minPool) {
          socket.emit('printable-cards-error', {
            message: `Saved round needs at least ${minPool} tracks in its snapshot to print cards.`,
          });
          return;
        }

        const cards = [];
        for (let i = 0; i < count; i++) {
          const chosen25 = useRoundSnapshot
            ? pickChosen25ForRoundExport(roundExport, useFreeSpace)
            : pickChosen25ForPrintableCard(room, useFreeSpace);
          if (!chosen25) {
            socket.emit('printable-cards-error', {
              message: useRoundSnapshot
                ? 'Could not build cards from this round snapshot. Check playlist layout (5×15 needs 15 tracks per column) or save the round again.'
                : 'Could not build cards from the current room pool. Try finalizing again or check playlist sizes.',
            });
            return;
          }
          const card = buildPrintableCardFromChosen(chosen25, useFreeSpace, i, room.dbOrganizationId ?? null);
          if (!card) {
            socket.emit('printable-cards-error', { message: 'Card build failed.' });
            return;
          }
          if (!isPreviewOnly) {
            const code = mintPrintableHostCode(room);
            card.hostCode = code;
            const registry = ensurePrintableCardRegistry(room);
            registry.push({
              code,
              squares: card.squares.map((sq) => ({
                position: sq.position,
                songId: sq.songId,
                songName: sq.songName,
                customSongName: sq.customSongName,
                artistName: sq.artistName,
                isFreeSpace: !!sq.isFreeSpace,
              })),
            });
            if (registry.length > 2000) registry.splice(0, registry.length - 2000);
          } else {
            card.hostCode = 'PREVIEW';
          }
          cards.push(card);
        }
        if (!isPreviewOnly) scheduleLiveRoomSnapshot(roomId);
        if (!isPreviewOnly && room.dbOrganizationId && db) {
          const activeEv =
            room.activeOrgEventId != null
              ? { id: room.activeOrgEventId }
              : await billingStore.eventCredits.getActiveEventForRoom(db, room.dbOrganizationId, roomId);
          if (activeEv?.id) {
            await billingStore.eventCredits.markFullPdfIssued(db, activeEv.id);
          }
        }
        socket.emit('printable-cards-result', {
          cards,
          roomId,
          previewOnly: isPreviewOnly,
          freeSpace: useFreeSpace,
          venueBranding: venueBrandingForRoom(room),
    tipJar: tipJarForRoom(room),
        });
        routineServerLog(
          `📄 Exported ${count} printable bingo cards for room ${roomId} (${useRoundSnapshot ? 'round snapshot' : 'live finalized pool'})`,
        );
      } catch (e) {
        console.error('request-printable-cards:', e);
        socket.emit('printable-cards-error', {
          message: e && e.message ? String(e.message) : 'Export failed.',
        });
      }
    })();
  });

  // Set game pattern
  socket.on('set-pattern', (data = {}) => {
    try {
      const {
        roomId,
        pattern,
        customMask,
        patternComposite: incomingComposite,
        linesRequired: lrIn,
        customMatchReverse,
        customMatchAllowRotation,
        customMatchAllowMirror,
        customMatchAnywhere,
        customPatternName: incomingCustomPatternName,
        patternPrizeLadder: incomingPrizeLadder,
      } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost = room && (room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost));
      if (!isCurrentHost) return;

      const incomingLadder = normalizePatternPrizeLadder(incomingPrizeLadder);
      if (incomingLadder && incomingLadder.length >= 2) {
        // Prep / between-rounds: configure parallel stages (claims cleared).
        // A round shape such as Diamond stays claimable; the ladder does not erase it.
        const keepShape = roomKeepsOwnShape(room);
        const seeded = cloneLadderForNewRound(incomingLadder, { newIds: false });
        room.patternPrizeLadder = stampLadderCustomShape(seeded, {
          customPattern: room.customPattern,
          customPatternName: room.customPatternName,
          customPatternReverse: room.customPatternReverse,
          customPatternAllowRotation: room.customPatternAllowRotation,
          customPatternAllowMirror: room.customPatternAllowMirror,
          customPatternAnywhere: room.customPatternAnywhere,
        });
        if (!keepShape) {
          const first = room.patternPrizeLadder[0];
          room.pattern = canonicalHostBingoPattern(first.pattern || 'line');
          room.linesRequired =
            room.pattern === 'line'
              ? normalizeLinesRequiredSrv(first.linesRequired)
              : 1;
          room.customPattern = undefined;
          room.patternComposite = undefined;
          room.customPatternName = '';
          room.customPatternReverse = false;
          room.customPatternAllowRotation = false;
          room.customPatternAllowMirror = false;
          room.customPatternAnywhere = false;
        }
        io.to(roomId).emit('pattern-updated', patternMetaForClient(room));
        routineServerLog(
          `🎯 Prize ladder set (${room.patternPrizeLadder.length} stages) for room ${roomId}`,
        );
        return;
      }

      const allowed = ALLOWED_BINGO_PATTERNS;
      const canonPattern = canonicalHostBingoPattern(pattern);
      room.pattern = allowed.has(canonPattern) ? canonPattern : 'line';
      room.patternPrizeLadder = null;
      room.customPatternReverse = false;
      room.customPatternAllowRotation = false;
      room.customPatternAllowMirror = false;
      room.customPatternAnywhere = false;
      room.customPatternName = '';
      if (room.pattern === 'custom') {
        const mask = Array.isArray(customMask) ? customMask.filter(p => /^(0|1|2|3|4)-(0|1|2|3|4)$/.test(p)) : [];
        if (mask.length === 0) {
          // Never leave pattern=custom with an empty mask — Start Game / bingo break.
          room.pattern = 'line';
          room.customPattern = undefined;
          room.customPatternName = '';
          room.patternComposite = undefined;
          room.linesRequired = normalizeLinesRequiredSrv(lrIn != null ? lrIn : room.linesRequired != null ? room.linesRequired : 1);
          io.to(roomId).emit('pattern-updated', patternMetaForClient(room));
          socket.emit('error', {
            message:
              'Custom pattern needs at least one square. Choose a saved shape or draw one before starting.',
          });
          return;
        }
        room.customPattern = new Set(mask);
        room.patternComposite = undefined;
        room.customPatternReverse = readOrientationBoolSrv(customMatchReverse);
        room.customPatternAllowRotation = readOrientationBoolSrv(customMatchAllowRotation);
        room.customPatternAllowMirror = readOrientationBoolSrv(customMatchAllowMirror);
        room.customPatternAnywhere = readOrientationBoolSrv(customMatchAnywhere);
        room.customPatternName =
          sanitizeCustomPatternNameSrv(incomingCustomPatternName) || 'Custom shape';
      } else if (room.pattern === 'composite') {
        room.customPattern = undefined;
        room.patternComposite = normalizePatternComposite(incomingComposite);
        if (!room.patternComposite) room.pattern = 'line';
      } else {
        room.customPattern = undefined;
        room.patternComposite = undefined;
      }
      if (room.pattern === 'line') {
        room.linesRequired = normalizeLinesRequiredSrv(lrIn != null ? lrIn : room.linesRequired != null ? room.linesRequired : 1);
      } else {
        room.linesRequired = 1;
      }
      io.to(roomId).emit('pattern-updated', patternMetaForClient(room));
      routineServerLog(`🎯 Pattern set to ${room.pattern} for room ${roomId}`);
    } catch (e) {
      console.error('❌ Error setting pattern:', e?.message || e);
    }
  });

  socket.on('set-selected-playback-device', (data = {}) => {
    const { roomId, deviceId, device } = data;
    const room = rooms.get(roomId);
    if (!room) return;
    const isCurrentHost =
      room.host === socket.id ||
      (room.players.get(socket.id) && room.players.get(socket.id).isHost);
    if (!isCurrentHost) return;
    const id =
      deviceId != null && String(deviceId).trim() !== ''
        ? String(deviceId).trim()
        : device && device.id != null
          ? String(device.id).trim()
          : '';
    if (id && spotifyDevices.isSpotifyJamDeviceId(id) && !room.venueSpotifyJamMode) {
      socket.emit('playback-warning', {
        message:
          'Spotify Jam is selected but Venue Jam mode is off. Enable “Venue uses Spotify Jam” in Connection, or pick your speaker.',
        code: 'spotify_jam_not_allowed',
      });
      return;
    }
    room.selectedDeviceId = id || null;
    if (id && spotifyDevices.isSpotifyJamDeviceId(id)) {
      spotifyDevices.cacheJamDeviceId(room, id);
    }
    if (id && device && typeof device.name === 'string') {
      const uid = room.ownerUserId;
      if (uid != null && Number.isFinite(Number(uid))) {
        saveDeviceForUser(Number(uid), {
          id,
          name: device.name,
          type: device.type || 'Computer',
        });
      }
    }
    socket.emit('playback-device-updated', { deviceId: room.selectedDeviceId });
    routineServerLog(
      `🔊 Room ${roomId} selected playback device: ${room.selectedDeviceId || '(none)'}`,
    );
  });

  socket.on('set-venue-spotify-jam-mode', (data = {}) => {
    try {
      const { roomId, venueSpotifyJamMode } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id ||
        (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      room.venueSpotifyJamMode = !!venueSpotifyJamMode;
      room._jamWarningEmitted = false;
      room._jamVenueModeInfoEmitted = false;
      io.to(roomId).emit('venue-spotify-jam-mode-updated', {
        venueSpotifyJamMode: room.venueSpotifyJamMode,
      });
      routineServerLog(
        `🎧 Venue Spotify Jam mode for room ${roomId}: ${room.venueSpotifyJamMode ? 'ON' : 'OFF'}`,
      );
    } catch (e) {
      console.error('❌ Error setting venue Spotify Jam mode:', e?.message || e);
    }
  });

  socket.on('set-simulate-spotify-playback', (data = {}) => {
    try {
      const { roomId, enabled } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id ||
        (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      room.simulateSpotifyPlayback = !!enabled;
      io.to(roomId).emit('simulate-spotify-playback-updated', {
        simulateSpotifyPlayback: room.simulateSpotifyPlayback,
      });
      routineServerLog(
        `🧪 Simulate Spotify playback for room ${roomId}: ${room.simulateSpotifyPlayback ? 'ON' : 'OFF'}`,
      );
      scheduleLiveRoomSnapshot(roomId);
    } catch (e) {
      console.error('❌ Error setting simulate Spotify playback:', e?.message || e);
    }
  });

  socket.on('host-set-feature-flag', (data = {}) => {
    try {
      const { roomId, id, on } = data;
      const room = rooms.get(roomId);
      if (!room || !participantIdentity.requireHost(socket, room)) return;
      if (!roomFeatureFlags.setFlag(room, id, on === true)) {
        socket.emit('error', { message: 'That experiment is not available.' });
        return;
      }
      if (!roomFeatureFlags.roundIsLive(room)) sweepInactiveVirtualPlayers(roomId, room);
      emitFeatureFlagsToHosts(roomId, room);
      emitRoomTipJar(roomId, room);
      scheduleLiveRoomSnapshot(roomId);
    } catch (error) {
      console.error('host-set-feature-flag:', error?.message || error);
    }
  });

  socket.on('host-set-feature-safe-mode', (data = {}) => {
    try {
      const { roomId, on } = data;
      const room = rooms.get(roomId);
      if (!room || !participantIdentity.requireHost(socket, room)) return;
      roomFeatureFlags.setSafeMode(room, on === true);
      if (!roomFeatureFlags.roundIsLive(room)) sweepInactiveVirtualPlayers(roomId, room);
      emitFeatureFlagsToHosts(roomId, room);
      emitRoomTipJar(roomId, room);
      scheduleLiveRoomSnapshot(roomId);
    } catch (error) {
      console.error('host-set-feature-safe-mode:', error?.message || error);
    }
  });

  socket.on('host-add-virtual-players', async (data = {}) => {
    const reply = (payload) => socket.emit('virtual-players-updated', payload);
    try {
      const { roomId, count } = data;
      const room = rooms.get(roomId);
      if (!room || !participantIdentity.requireHost(socket, room)) {
        reply({ ok: false, message: 'Only the host can add virtual players.' });
        return;
      }
      if (!roomFeatureFlags.isActive(room, 'virtual-players')) {
        reply({
          ok: false,
          message: 'Turn on Practice players in Settings, under Labs. If a round is live, it starts next round.',
        });
        return;
      }
      const result = virtualPlayers.addVirtualPlayers(room, count);
      for (const player of result.players) {
        emitToHostAndDisplays(roomId, room, 'player-joined', {
          playerId: player.id,
          playerName: player.name,
          isHost: false,
          isVirtual: true,
          playerCount: getNonHostPlayerCount(room),
          inPerson: true,
          avatar: '',
        });
      }
      emitRoomPlayersRosterToHosts(roomId, room);
      const live =
        room.gameState === 'playing' ||
        room.gameState === 'paused' ||
        room.gameState === 'paused_for_verification';
      const canDeal = live && roomCanDealVirtualCards(room);
      if (canDeal) {
        for (const player of result.players) {
          await generateBingoCardForPlayer(roomId, player.id, { fillToMax: true });
        }
        sendPlayerCardUpdates(roomId, true);
        noteVirtualPlayersHeardCalls(room);
      }
      const added = result.players.length;
      let message;
      if (added === 0) {
        message = `This room already has ${virtualPlayers.MAX_VIRTUAL_PLAYERS} virtual players.`;
      } else if (canDeal) {
        message = `Added ${added} virtual player${added === 1 ? '' : 's'}. They're in the round.`;
      } else if (live) {
        message = `Added ${added} virtual player${added === 1 ? '' : 's'}. Cards wait until the song pool is locked.`;
      } else {
        message = `Added ${added} virtual player${added === 1 ? '' : 's'}. They get cards when you start the round.`;
      }
      if (result.capped && added > 0) {
        message += ` Stopped at ${virtualPlayers.MAX_VIRTUAL_PLAYERS}.`;
      }
      routineServerLog(`🎭 Virtual players in ${roomId}: +${added} (now ${result.virtualCount})`);
      reply({ ok: true, added, virtualCount: result.virtualCount, message });
    } catch (error) {
      console.error('host-add-virtual-players:', error?.message || error);
      reply({ ok: false, message: 'Could not add virtual players.' });
    }
  });

  socket.on('host-remove-virtual-players', (data = {}) => {
    const reply = (payload) => socket.emit('virtual-players-updated', payload);
    try {
      const { roomId } = data;
      const room = rooms.get(roomId);
      if (!room || !participantIdentity.requireHost(socket, room)) {
        reply({ ok: false, message: 'Only the host can remove virtual players.' });
        return;
      }
      if (!roomFeatureFlags.isActive(room, 'virtual-players') && virtualPlayers.countVirtualPlayers(room) === 0) {
        reply({ ok: false, message: 'Practice players are off.' });
        return;
      }
      const { removedIds } = virtualPlayers.removeVirtualPlayers(room);
      dropVirtualBingoClaims(room, roomId, removedIds);
      for (const playerId of removedIds) {
        emitToHostAndDisplays(roomId, room, 'player-left', {
          playerId,
          playerName: 'Virtual player',
          playerCount: getNonHostPlayerCount(room),
        });
      }
      emitRoomPlayersRosterToHosts(roomId, room);
      sendPlayerCardUpdates(roomId, true);
      const removed = removedIds.length;
      routineServerLog(`🎭 Virtual players removed from ${roomId}: ${removed}`);
      reply({
        ok: true,
        removed,
        virtualCount: 0,
        message:
          removed === 0
            ? 'No virtual players in this room.'
            : `Removed ${removed} virtual player${removed === 1 ? '' : 's'}.`,
      });
    } catch (error) {
      console.error('host-remove-virtual-players:', error?.message || error);
      reply({ ok: false, message: 'Could not remove virtual players.' });
    }
  });

  // Hybrid in-person + online: only in-person verified bingos end the round / prize
  socket.on('set-hybrid-mode', (data = {}) => {
    try {
      const { roomId, hybridInPersonPlusOnline } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost = room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      room.hybridInPersonPlusOnline = !!hybridInPersonPlusOnline;
      io.to(roomId).emit('hybrid-mode-updated', { hybridInPersonPlusOnline: room.hybridInPersonPlusOnline });
      routineServerLog(`🌐 Hybrid in-person+online for room ${roomId}: ${room.hybridInPersonPlusOnline}`);
    } catch (e) {
      console.error('❌ Error setting hybrid mode:', e?.message || e);
    }
  });

  /** Host: update snippet length and/or random starts during live play (applies to current + future clips). */
  socket.on('set-playback-settings', (data = {}) => {
    try {
      const { roomId, snippetLength, randomStarts } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id ||
        (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;

      if (snippetLength === undefined && randomStarts === undefined) return;

      const result = applyLivePlaybackSettings(roomId, room, { snippetLength, randomStarts });
      if (result.changed) {
        socket.emit('playback-settings-updated', {
          snippetLength: room.snippetLength || 30,
          randomStarts: room.randomStarts || 'none',
        });
      }
    } catch (e) {
      console.error('❌ Error setting playback settings:', e?.message || e);
    }
  });

  // Set public display font size multiplier
  socket.on('set-public-display-font-size', (data = {}) => {
    try {
      const { roomId, fontSize } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost = room && (room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost));
      if (!isCurrentHost) return;
      
      // Validate font size (0.5 to 3.0 multiplier)
      const validFontSize = Math.max(0.5, Math.min(3.0, parseFloat(fontSize) || 1.0));
      room.publicDisplayFontSize = validFontSize;
      
      // Broadcast to all clients in room
      io.to(roomId).emit('public-display-font-size-updated', { fontSize: validFontSize });
      routineServerLog(`📏 Public display font size set to ${validFontSize}x for room ${roomId}`);
    } catch (e) {
      console.error('❌ Error setting public display font size:', e?.message || e);
    }
  });

  // Host: force public display call list layout (5×15 BINGO columns vs 1×75 carousel) or follow mix/URL
  socket.on('set-public-display-call-list-mode', (data = {}) => {
    try {
      const { roomId, mode } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost = room && (room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost));
      if (!isCurrentHost) return;
      const m = String(mode || '').toLowerCase();
      const next = m === 'grouped' || m === '1x75' ? 'grouped' : m === '5x15' || m === 'columns' ? '5x15' : 'auto';
      room.publicDisplayCallListMode = next;
      io.to(roomId).emit('public-display-call-list-mode-updated', { mode: next });
      routineServerLog(`🖥️ Public display call list mode for room ${roomId}: ${next}`);
    } catch (e) {
      console.error('❌ Error setting public display call list mode:', e?.message || e);
    }
  });

  // Host: interval between automatic letter reveals on the public display (seconds)
  socket.on('set-public-display-letter-reveal-interval', (data = {}) => {
    try {
      const { roomId, intervalSec } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      const clamped = clampLetterRevealIntervalSec(intervalSec);
      room.letterRevealIntervalSec = clamped;
      io.to(roomId).emit('public-display-letter-reveal-interval-updated', { intervalSec: clamped });
      routineServerLog(`🔤 Public display letter reveal interval for room ${roomId}: ${clamped}s`);
    } catch (e) {
      console.error('❌ Error setting letter reveal interval:', e?.message || e);
    }
  });

  // Host: projector title masking — letter timing vs full title at clip start/end
  socket.on('set-public-display-title-reveal-mode', (data = {}) => {
    try {
      const { roomId, mode } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      const m = String(mode || '').toLowerCase().replace(/-/g, '_');
      const next =
        m === 'track_start' || m === 'beginning' || m === 'start'
          ? 'track_start'
          : m === 'track_end' || m === 'end'
            ? 'track_end'
            : 'letter';
      room.publicDisplayTitleRevealMode = next;
      io.to(roomId).emit('public-display-title-reveal-mode-updated', { mode: next });
      routineServerLog(`🖥️ Public display title reveal mode for room ${roomId}: ${next}`);
    } catch (e) {
      console.error('❌ Error setting title reveal mode:', e?.message || e);
    }
  });

  // Host: show/hide the “Revealed: …” banner on the projector (letters still reveal when off)
  socket.on('set-public-display-letter-reveal-toast', (data = {}) => {
    try {
      const { roomId, enabled } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      const next = enabled !== false;
      room.publicDisplayLetterRevealToast = next;
      io.to(roomId).emit('public-display-letter-reveal-toast-updated', { enabled: next });
      routineServerLog(`🔤 Public display letter reveal toast for room ${roomId}: ${next ? 'on' : 'off'}`);
    } catch (e) {
      console.error('❌ Error setting letter reveal toast:', e?.message || e);
    }
  });

  // Host: push round name, prize, and playlist headers before/after Start Game.
  socket.on('set-round-display-meta', (data = {}) => {
    try {
      const { roomId } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      const nextRoundName = sanitizeRoundNameText(data.roundName);
      const roundNameChanged = nextRoundName !== sanitizeRoundNameText(room.currentRoundName || '');
      room.currentRoundName = nextRoundName;
      room.currentRoundPrize = sanitizeRoundPrizeText(data.prize);
      // Live play: keep 5×15 column headers locked. Prep/waiting: accept host round names
      // so projector headers follow round changes (next / load / prep select).
      const fiveLocked =
        sanitizeRoundPlaylistNames(room.fiveByFifteenPlaylistNames).filter((n) =>
          String(n || '').trim(),
        ).length === 5;
      if (roomIsLivePlay(room) && fiveLocked) {
        syncCurrentRoundPlaylistNamesFromFiveByFifteen(room);
      } else {
        room.currentRoundPlaylistNames = sanitizeRoundPlaylistNames(data.playlistNames);
      }
      if (!roomIsLivePlay(room) && (data.poolLayout === 'columns' || data.poolLayout === 'one_list')) {
        room.displayPoolLayout = data.poolLayout;
      }
      // Prep and between rounds follow the round the host is looking at.
      // A live round keeps the prizes already in play.
      let clearWinnerOverlay = false;
      if (!roomIsLivePlay(room)) {
        if (Object.prototype.hasOwnProperty.call(data, 'patternPrizeLadder')) {
          const seeded = cloneLadderForNewRound(data.patternPrizeLadder, { newIds: false });
          room.patternPrizeLadder = seeded && seeded.length >= 2 ? seeded : null;
        }
        if (roundNameChanged) {
          room.lastDisplayWinner = null;
          room.showNightBoard = false;
          clearNightBoardAutoHideTimer(room);
          clearWinnerOverlay = true;
        }
      }
      const displayLadder = ladderForClient(room.patternPrizeLadder);
      const payload = {
        currentRoundName: room.currentRoundName || null,
        currentRoundPrize: room.currentRoundPrize || null,
        currentRoundPlaylistNames: authoritativeRoundPlaylistNames(room),
        poolLayout: publicHeaderLayout(room),
        patternPrizeLadder: displayLadder && displayLadder.length >= 2 ? displayLadder : null,
        ...(clearWinnerOverlay ? { clearWinnerOverlay: true } : {}),
      };
      io.to(roomId).emit('round-display-meta', payload);
      routineServerLog(
        `🏷️ Round display meta for room ${roomId}: ${payload.currentRoundName || '—'} / ${payload.currentRoundPrize || '—'}`,
      );
    } catch (e) {
      console.error('❌ Error setting round display meta:', e?.message || e);
    }
  });

  // Host: show/hide night winners board on the projector
  socket.on('set-night-board-visible', (data = {}) => {
    try {
      const { roomId, visible } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      setRoomNightBoardVisible(room, roomId, visible === true);
      if (visible !== true) {
        room.lastDisplayWinner = null;
        io.to(roomId).emit('public-winner-dismissed');
      }
      routineServerLog(`🏆 Night board for room ${roomId}: ${room.showNightBoard ? 'visible' : 'hidden'}`);
    } catch (e) {
      console.error('❌ Error setting night board visibility:', e?.message || e);
    }
  });

  // Host advances after a round win: clear winner card, show Tonight's winners until call list updates.
  socket.on('reveal-winners-board', (data = {}) => {
    try {
      const { roomId } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      revealWinnersBoardBetweenRounds(room, roomId);
    } catch (e) {
      console.error('❌ Error revealing winners board:', e?.message || e);
    }
  });

  // Host: dismiss winner card + winners list overlays on the projector.
  socket.on('dismiss-public-winner', (data = {}) => {
    try {
      const { roomId } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      clearProjectorWinnerOverlays(room, roomId);
      routineServerLog(`🏆 Public winner overlays dismissed for room ${roomId}`);
    } catch (e) {
      console.error('❌ Error dismissing public winner card:', e?.message || e);
    }
  });

  // Host: configure between-rounds sponsor screen (media + text + optional QR)
  socket.on('set-sponsor-screen', (data = {}) => {
    try {
      const { roomId } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      room.sponsorScreen = sanitizeSponsorScreenConfig(data);
      // If media cleared while visible, hide.
      if (!room.sponsorScreen.mediaUrl && !room.sponsorScreen.text && !room.sponsorScreen.qrUrl) {
        room.sponsorScreenVisible = false;
      }
      io.to(roomId).emit('sponsor-screen-updated', { sponsorScreen: sponsorScreenForClient(room) });
      routineServerLog(`📣 Sponsor screen config updated for room ${roomId}`);
    } catch (e) {
      console.error('❌ Error setting sponsor screen:', e?.message || e);
    }
  });

  // Host: show/hide sponsor screen — never while a round is live
  socket.on('set-sponsor-screen-visible', (data = {}) => {
    try {
      const { roomId, visible } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      if (visible === true) {
        if (!roomAllowsSponsorScreenShow(room)) {
          socket.emit('sponsor-screen-updated', {
            sponsorScreen: sponsorScreenForClient(room),
            error: 'Sponsor screen can only be shown between rounds.',
          });
          return;
        }
        const cfg = sanitizeSponsorScreenConfig(room.sponsorScreen || {});
        if (!cfg.mediaUrl && !cfg.text && !cfg.qrUrl) {
          socket.emit('sponsor-screen-updated', {
            sponsorScreen: sponsorScreenForClient(room),
            error: 'Add media, text, or a QR link before showing the sponsor screen.',
          });
          return;
        }
        room.sponsorScreenVisible = true;
      } else {
        room.sponsorScreenVisible = false;
      }
      io.to(roomId).emit('sponsor-screen-updated', { sponsorScreen: sponsorScreenForClient(room) });
      routineServerLog(
        `📣 Sponsor screen for room ${roomId}: ${room.sponsorScreenVisible ? 'visible' : 'hidden'}`,
      );
    } catch (e) {
      console.error('❌ Error setting sponsor screen visibility:', e?.message || e);
    }
  });

  // Host: custom five column letters for cards / call list headers (BINGO, TEMPO, TONES, …)
  socket.on('set-bingo-column-letters', (data = {}) => {
    try {
      const { roomId, letters } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      const next = sanitizeBingoColumnLetters(letters) || 'BINGO';
      if (room.bingoColumnLetters === next) return;
      room.bingoColumnLetters = next;
      io.to(roomId).emit('bingo-column-letters-updated', { letters: next });
      routineServerLog(`🔤 Column letters for room ${roomId}: ${next}`);
    } catch (e) {
      console.error('❌ Error setting column letters:', e?.message || e);
    }
  });

  // Host: night win policy (any_round | one_win) and the separate per-round cap.
  socket.on('set-bingo-win-policy', (data = {}) => {
    try {
      const { roomId, bingoWinPolicy, oneWinPerRound } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      if (bingoWinPolicy != null) {
        room.bingoWinPolicy = normalizeBingoWinPolicy(bingoWinPolicy, bingoWinPolicyForRoom(room));
      }
      if (typeof oneWinPerRound === 'boolean') {
        room.oneWinPerRound = oneWinPerRound;
      }
      io.to(roomId).emit('bingo-win-policy-updated', {
        bingoWinPolicy: bingoWinPolicyForRoom(room),
        oneWinPerRound: oneWinPerRoundForRoom(room),
      });
      routineServerLog(
        `🏅 Bingo win policy for room ${roomId}: ${bingoWinPolicyForRoom(room)}; one per round: ${oneWinPerRoundForRoom(room)}`,
      );
    } catch (e) {
      console.error('❌ Error setting bingo win policy:', e?.message || e);
    }
  });

  // Host: cards per player (1–3). Locked while a round is live / paused for verification.
  socket.on('set-max-player-bingo-cards', (data = {}) => {
    try {
      const { roomId, maxCards } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost =
        room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isCurrentHost) return;
      if (room.gameState === 'playing' || room.gameState === 'paused_for_verification') {
        socket.emit('max-player-bingo-cards-updated', {
          maxCards: maxPlayerBingoCardsForRoom(room),
          rejected: true,
          reason: 'locked_while_live',
        });
        return;
      }
      const next = playerBingoCards.normalizeMaxPlayerBingoCards(maxCards, 1);
      if (maxPlayerBingoCardsForRoom(room) === next) return;
      room.maxPlayerBingoCards = next;
      io.to(roomId).emit('max-player-bingo-cards-updated', { maxCards: next });
      routineServerLog(`🃏 Max player bingo cards for room ${roomId}: ${next}`);
    } catch (e) {
      console.error('❌ Error setting max player bingo cards:', e?.message || e);
    }
  });

  socket.on('set-manual-player-extras', async (data = {}) => {
    try {
      const roomId = typeof data.roomId === 'string' ? data.roomId : '';
      const room = rooms.get(roomId);
      if (!room || !socketIsRoomHost(room, socket)) return;
      const next = data.enabled === true;
      room.manualPlayerExtras = next;
      io.to(roomId).emit('manual-player-extras-updated', { enabled: next });
      emitPlayerRequestAllowances(roomId, room);
      await syncPlayerBingoCardCountsToRoomMax(roomId, room);
      sendPlayerCardUpdates(roomId, true);
      scheduleLiveRoomSnapshot(roomId);
      routineServerLog(`🎟️ Manual player extras for room ${roomId}: ${next ? 'on' : 'off'}`);
    } catch (e) {
      console.error('❌ Error setting manual player extras:', e?.message || e);
    }
  });

  socket.on('host-grant-player-extra', async (data = {}, acknowledge) => {
    const reply = (payload) => {
      if (typeof acknowledge === 'function') acknowledge(payload);
    };
    try {
      const roomId = typeof data.roomId === 'string' ? data.roomId : '';
      const playerId = typeof data.playerId === 'string' ? data.playerId : '';
      const action = typeof data.action === 'string' ? data.action : '';
      const room = rooms.get(roomId);
      if (!room || !socketIsRoomHost(room, socket)) {
        reply({ ok: false, reason: 'not_host' });
        return;
      }
      if (!manualPlayerExtras.manualPlayerExtrasEnabled(room)) {
        reply({ ok: false, reason: 'extras_off' });
        return;
      }
      if (
        (action === 'card' || action === 'requests' || action === 'pass') &&
        !roomFeatureFlags.isActive(room, 'tip-night')
      ) {
        reply({ ok: false, reason: 'tip_night_off' });
        return;
      }
      const player = room.players.get(playerId);
      if (!player || player.isHost || isDisplayConnectionPlayer(player)) {
        reply({ ok: false, reason: 'player_not_found' });
        return;
      }
      const held = resolveActivePlayerCards(room, player, playerId);
      const requestsUsed = countPlayerSongRequestsTowardCap(room, {
        clientId: typeof player.clientId === 'string' ? player.clientId : '',
        playerName: player.name || '',
      });
      if (action === 'card') {
        manualPlayerExtras.grantExtraCard(player, maxPlayerBingoCardsForRoom(room));
      } else if (action === 'requests') {
        manualPlayerExtras.grantExtraRequests(player, maxSongRequestsPerPlayerForRoom(room));
      } else if (action === 'pass') {
        manualPlayerExtras.grantNightPass(
          player,
          maxPlayerBingoCardsForRoom(room),
          maxSongRequestsPerPlayerForRoom(room),
        );
      } else if (action === 'undo') {
        manualPlayerExtras.undoManualExtraGrant(player, {
          heldCards: held.length,
          requestsUsed,
          cardBaseline: maxPlayerBingoCardsForRoom(room),
          requestBaseline: maxSongRequestsPerPlayerForRoom(room),
        });
      } else {
        reply({ ok: false, reason: 'unknown_action' });
        return;
      }
      const allowance = cardAllowanceForRoomPlayer(room, player);
      if (held.length < allowance) {
        const live =
          room.gameState === 'playing' ||
          room.gameState === 'paused' ||
          room.gameState === 'paused_for_verification';
        if (live || held.length > 0) {
          await generateBingoCardForPlayer(roomId, playerId, {
            append: held.length > 0,
            fillToMax: true,
          });
        }
      } else if (held.length) {
        emitBingoCardsToSocket(playerId, held, { room });
      }
      io.to(playerId).emit('max-song-requests-per-player-updated', {
        maxRequests: requestAllowanceForRoomPlayer(room, player),
      });
      sendPlayerCardUpdates(roomId, true);
      scheduleLiveRoomSnapshot(roomId);
      reply({ ok: true, ...hostExtrasPayload(room, player, resolveActivePlayerCards(room, player, playerId).length) });
    } catch (e) {
      console.error('❌ Error granting player extra:', e?.message || e);
      reply({ ok: false, reason: 'failed' });
    }
  });

  // Player calls BINGO (validated server-side)
  submitPlayerBingoClaim = (claimSocket, data) => {
    const socket = claimSocket;
    const { roomId } = data || {};
    const room = rooms.get(roomId);
    if (!room) {
      socket.emit('bingo-result', { success: false, reason: 'Room not found' });
      return;
    }
    const player = room.players.get(socket.id);
    if (!player) {
      console.error(`❌ Player not found for socket ${socket.id} in room ${roomId}`);
      routineServerLog(`Room has players:`, Array.from(room.players.keys()));
      socket.emit('bingo-result', { success: false, reason: 'Player not found in room' });
      return;
    }
    if (player.inPerson === undefined) player.inPerson = true;

    const { cardId, markedPositions: claimMarkedPositions } = data || {};
    const playerCards = resolveActivePlayerCards(room, player, socket.id);
    let bingoCard = playerBingoCards.findBingoCardInList(playerCards, cardId);
    if (!bingoCard && playerCards.length) bingoCard = playerCards[0];
    if (!bingoCard) {
      console.error(`❌ Player ${player.name} (${socket.id}) has no bingo card`);
      routineServerLog(`Room bingo cards:`, Array.from(room.bingoCards?.keys() || []));
      socket.emit('bingo-result', { success: false, reason: 'No bingo card assigned. Please refresh and rejoin.' });
      return;
    }
    player.bingoCard = bingoCard;
    storePlayerBingoCards(
      room,
      socket.id,
      player,
      playerCards.length ? playerCards : [bingoCard],
      bingoCard.cardId || null,
    );

    const claimCardId = bingoCard.cardId ? String(bingoCard.cardId) : null;
    if (claimCardId && playerDisqualifiedCardIds(player).includes(claimCardId)) {
      socket.emit('bingo-result', {
        success: false,
        reason: 'This card already won — it cannot win again this round. Switch cards or wait for the next round.',
        cardDisqualified: true,
      });
      return;
    }
    if (ladderIsActive(room)) {
      if (allLadderStagesClaimed(room.patternPrizeLadder)) {
        socket.emit('bingo-result', {
          success: false,
          reason: 'All prize stages for this round are already claimed.',
        });
        return;
      }
      const openForCard = openLadderStages(
        room.patternPrizeLadder,
        bingoCard.disqualifiedStageIds || [],
      );
      if (openForCard.length === 0) {
        socket.emit('bingo-result', {
          success: false,
          reason:
            'This card already claimed its open prize stages — keep marking for other stages on another card, or wait for the next round.',
          cardDisqualified: true,
        });
        return;
      }
    }
    
    if (player.hasBingo) {
      socket.emit('bingo-result', { success: false, reason: 'You have already called bingo!' });
      return;
    }
    
    // CRITICAL: Mark current song as played BEFORE validation so it's included in validation
    // This ensures that if a player calls bingo while a song is playing, that song counts
    if (room.currentSong && room.currentSong.id) {
      if (callState.appendCalledSongId(room, room.currentSong.id)) {
        logger.debug(`📝 BINGO CALL: Marked current song as played BEFORE validation: ${room.currentSong.name} (${room.currentSong.id})`);
      } else {
        logger.debug(`✅ BINGO CALL: Current song already in played list: ${room.currentSong.name} (${room.currentSong.id})`);
      }
    } else {
      console.warn(`⚠️ BINGO CALL: No current song to mark as played! This could cause validation issues.`);
    }
    logger.log(
      `Bingo: ${player.name} — ${(room.calledSongIds || []).length} call(s) on list, validating…`,
      'bingo-call-summary',
      20
    );

    // Option B: phone owns marks — claim payload markedPositions ∩ called is authority.
    // Legacy clients omit markedPositions → fall back to server card mark map.
    const hasClientMarks = Array.isArray(claimMarkedPositions);
    if (hasClientMarks) {
      applyClientMarksInPlace(bingoCard, claimMarkedPositions);
      player.bingoCard = bingoCard;
      storePlayerBingoCards(
        room,
        socket.id,
        player,
        playerCards.length ? playerCards : [bingoCard],
        bingoCard.cardId || null,
      );
    }
    const claimCard = hasClientMarks
      ? cardWithClientMarks(bingoCard, claimMarkedPositions)
      : bingoCard;
    const validationResult = validateBingoForPattern(claimCard, room);

    const hybridMode = !!room.hybridInPersonPlusOnline;
    const isRemotePlayer = hybridMode && player.inPerson === false;
    const oneWinOnly = bingoWinPolicyForRoom(room) === 'one_win';
    const alreadyWonSession = oneWinOnly && player.hasOfficialBingoWin === true;
    const alreadyWonRound = oneWinPerRoundForRoom(room) && player.hasOfficialRoundWin === true;
    const treatAsUnofficial = isRemotePlayer || alreadyWonSession || alreadyWonRound;
    const unofficialReason = isRemotePlayer
      ? 'hybrid_remote'
      : alreadyWonSession
        ? 'prior_session_win'
        : 'prior_round_win';

    if (treatAsUnofficial) {
      if (validationResult.valid) {
        emitUnofficialBingoAck(
          io,
          room,
          roomId,
          socket,
          player,
          validationResult,
          unofficialReason,
        );
      } else {
        socket.emit('bingo-result', {
          success: false,
          reason: validationResult.reason || 'Pattern not complete or invalid marks',
          hybridUnofficial: isRemotePlayer,
          priorWinUnofficial: alreadyWonSession,
          priorRoundUnofficial: alreadyWonRound && !alreadyWonSession,
        });
      }
      return;
    }
    
    // Get winning pattern positions for verification display
    const winningPatternPositions = getWinningPatternPositions(claimCard, room, validationResult);
    
    if (validationResult.valid) {
      // AUTO-PAUSE the game for host verification
      if (room.gameState === 'playing') {
        beginBingoVerificationPause(roomId, room, player.name);
      }
      
      // Current song already added to calledSongIds before validation above
      // No need to add it again here
      
      player.hasBingo = true;
      const winnerData = {
        playerId: socket.id,
        playerName: player.name,
        avatar: typeof player.avatar === 'string' ? player.avatar : '',
        timestamp: Date.now(),
      };
      room.winners.push(winnerData);
      if (player.playerUserId != null) {
        void playerAccountsStore
          .recordBingoCalled(db, player.playerUserId, playerStatsContext(room, player))
          .then((rows) => {
            if (rows) player.achievements = playerAchievements.compactPublicRows(rows);
          })
          .catch((e) => console.warn('recordBingoCalled achievements:', e?.message || e));
      }
      
      // Send success to the caller
      socket.emit('bingo-result', { 
        success: true, 
        message: 'BINGO! Waiting for host verification...',
        isWinner: true,
        totalWinners: room.winners.length,
        awaitingVerification: true
      });
      
      // Send detailed verification data to ALL HOSTS (in case host reconnected)
      // Build actual played songs from calledSongIds with enhanced validation
      const actuallyPlayedSongs = [];
      const calledIds = room.calledSongIds || [];
      const missingFromPlaylist = [];
      
      logger.debug(`🔍 BINGO VERIFICATION: Building played songs list from ${calledIds.length} called IDs`);
      const idSample =
        calledIds.length <= 12
          ? calledIds.join(', ')
          : `${calledIds.slice(0, 8).join(', ')} … +${calledIds.length - 8} more`;
      logger.debug(`🔍 Called song IDs (sample): [${idSample}]`);
      
      for (const songId of calledIds) {
        // Find the song in the playlist
        const foundSong = room.playlistSongs?.find(s => s.id === songId);
        if (foundSong) {
          actuallyPlayedSongs.push({
            id: foundSong.id,
            name: foundSong.name,
            artist: foundSong.artist
          });
        } else {
          missingFromPlaylist.push(songId);
          console.warn(`⚠️ Song ID ${songId} in calledSongIds but NOT found in room.playlistSongs`);
        }
      }
      
      logger.log(
        `Bingo verify: ${actuallyPlayedSongs.length} resolved from playlist, ${missingFromPlaylist.length} id(s) missing (player ${player.name})`,
        'bingo-verify-summary',
        20
      );
      logger.debug(
        `📊 VERIFICATION: first songs ${actuallyPlayedSongs.slice(0, 3).map(s => s.name).join('; ') || '—'} … (${actuallyPlayedSongs.length} total)`
      );
      if (missingFromPlaylist.length > 0) {
        console.warn(`🚨 MISSING SONGS: [${missingFromPlaylist.join(', ')}] - This could indicate a data integrity issue`);
      }
      
      // Prefer claim-time card (Option B client marks already applied) for host verify UI
      const sourceCardList = playerBingoCards.asBingoCardList(
        room.bingoCards?.get(socket.id) || player.bingoCards || player.bingoCard,
      );
      const sourceCard =
        claimCard ||
        playerBingoCards.findBingoCardInList(sourceCardList, bingoCard?.cardId || player.bingoCard?.cardId) ||
        bingoCard ||
        sourceCardList[0] ||
        player.bingoCard ||
        null;
      if (!sourceCard) {
        console.error(`❌ No card found for player ${player.name} (${socket.id})`);
        socket.emit('bingo-result', { success: false, reason: 'Card data not found' });
        return;
      }
      
      // Validate marked squares data using the source card
      const markedSquares = sourceCard.squares.filter(s => s.marked);
      const notPlayedMarks = markedSquares.filter(
        (sq) => !actuallyPlayedSongs.some((p) => p.id === sq.songId) && !sq.isFreeSpace
      );
      logger.debug(`🔍 MARKED SQUARES: ${markedSquares.length} marked; ${notPlayedMarks.length} not in played list (non-free)`);
      logger.debug(
        `🔍 Card source: ${room.bingoCards?.get(socket.id) ? 'room.bingoCards' : 'player.bingoCard'}`
      );
      if (notPlayedMarks.length) {
        logger.warn(
          `⚠️ Bingo host verify: ${notPlayedMarks.length} marked square(s) not in playedSongs: ${notPlayedMarks
            .slice(0, 5)
            .map((s) => s.songId)
            .join(', ')}${notPlayedMarks.length > 5 ? '…' : ''}`
        );
      }
      const markedCount = sourceCard.squares.filter(s => s.marked).length;
      logger.debug(
        `🔍 Card: ${markedCount} marked / ${sourceCard.squares.length} sq; positions: ${sourceCard.squares
          .filter((s) => s.marked)
          .map((s) => s.position)
          .join(', ')}`
      );
      
      // Create a deep copy to ensure we're sending fresh data
      const cardToSend = {
        ...sourceCard,
        squares: sourceCard.squares.map(s => ({
          ...s,
          marked: s.marked === true // Explicit boolean conversion
        }))
      };
      
      const cardOrdinal =
        sourceCardList.findIndex((c) => c.cardId && c.cardId === sourceCard.cardId) >= 0
          ? sourceCardList.findIndex((c) => c.cardId && c.cardId === sourceCard.cardId) + 1
          : 1;
      const matchedStages = Array.isArray(validationResult.matchedStages)
        ? validationResult.matchedStages
        : [];
      const verificationData = {
        playerId: socket.id,
        participantId: player.participantId || null,
        playerName: player.name,
        avatar: typeof player.avatar === 'string' ? player.avatar : '',
        inPerson: player.inPerson !== false,
        playerCard: cardToSend, // Use the synchronized card with explicit marked properties
        cardId: sourceCard.cardId || null,
        cardIndex: cardOrdinal,
        cardCount: Math.max(1, sourceCardList.length),
        markedSquares: markedSquares,
        requiredPattern: room.pattern,
        customMask: room.pattern === 'custom' ? Array.from(room.customPattern || []) : null,
        playedSongs: actuallyPlayedSongs, // Use the proper actually played songs
        calledSongIds: room.calledSongIds || [],
        currentSongIndex: room.currentSongIndex || 0,
        timestamp: Date.now(),
        validationReason: validationResult.reason,
        winningPatternPositions: winningPatternPositions, // Positions that form the winning pattern
        winningPatternType: validationResult.type || room.pattern, // Type of winning pattern
        ...(matchedStages.length
          ? {
              matchedStages,
              patternPrizeLadder: ladderForClient(room.patternPrizeLadder),
            }
          : {}),
        // Add debug info for troubleshooting
        debugInfo: {
          totalCalledIds: calledIds.length,
          totalPlayedSongs: actuallyPlayedSongs.length,
          totalMarkedSquares: markedSquares.length,
          missingFromPlaylist: missingFromPlaylist.length,
          cardMarkedCount: markedCount,
          cardSource: room.bingoCards?.get(socket.id) ? 'room.bingoCards' : 'player.bingoCard'
        }
      };

      enqueueBingoVerification(io, room, roomId, verificationData, player.name);

      // Notify all players about the bingo call (but not confirmed yet)
      io.to(roomId).emit('bingo-verification-pending', { 
        playerId: socket.id, 
        playerName: player.name, 
        awaitingVerification: true
      });
    } else {
      // INVALID BINGO: Still send to host for verification (host can reject)
      // This allows players to attempt bingo calls even with invalid marks
      routineServerLog(`⚠️ Invalid bingo call from ${player.name}, but sending to host for verification`);
      
      // AUTO-PAUSE the game for host verification even if invalid
      if (room.gameState === 'playing') {
        beginBingoVerificationPause(roomId, room, `invalid:${player.name}`);
      }
      
      // Build played songs list
      const actuallyPlayedSongs = [];
      const calledIds = room.calledSongIds || [];
      
      for (const songId of calledIds) {
        const foundSong = room.playlistSongs?.find(s => s.id === songId);
        if (foundSong) {
          actuallyPlayedSongs.push({
            id: foundSong.id,
            name: foundSong.name,
            artist: foundSong.artist
          });
        }
      }
      
      // Prefer claim-time card (Option B client marks) for host verify UI
      const sourceCardListFail = playerBingoCards.asBingoCardList(
        room.bingoCards?.get(socket.id) || player.bingoCards || player.bingoCard,
      );
      const sourceCard =
        claimCard ||
        playerBingoCards.findBingoCardInList(sourceCardListFail, bingoCard?.cardId || player.bingoCard?.cardId) ||
        bingoCard ||
        sourceCardListFail[0] ||
        player.bingoCard ||
        null;
      if (!sourceCard) {
        socket.emit('bingo-result', { success: false, reason: 'Card data not found' });
        return;
      }
      
      const markedSquares = sourceCard.squares.filter(s => s.marked);
      const winningPatternPositions = getWinningPatternPositions(claimCard, room, validationResult);
      
      const cardToSend = {
        ...sourceCard,
        squares: sourceCard.squares.map(s => ({
          ...s,
          marked: s.marked === true
        }))
      };
      
      const cardOrdinalFail =
        sourceCardListFail.findIndex((c) => c.cardId && c.cardId === sourceCard.cardId) >= 0
          ? sourceCardListFail.findIndex((c) => c.cardId && c.cardId === sourceCard.cardId) + 1
          : 1;
      const verificationData = {
        playerId: socket.id,
        participantId: player.participantId || null,
        playerName: player.name,
        inPerson: player.inPerson !== false,
        playerCard: cardToSend,
        cardId: sourceCard.cardId || null,
        cardIndex: cardOrdinalFail,
        cardCount: Math.max(1, sourceCardListFail.length),
        markedSquares: markedSquares,
        requiredPattern: room.pattern,
        customMask: room.pattern === 'custom' ? Array.from(room.customPattern || []) : null,
        playedSongs: actuallyPlayedSongs,
        calledSongIds: room.calledSongIds || [],
        currentSongIndex: room.currentSongIndex || 0,
        timestamp: Date.now(),
        validationReason: validationResult.reason || 'Invalid bingo pattern',
        isValid: false, // Mark as invalid for host
        winningPatternPositions: winningPatternPositions,
        winningPatternType: validationResult.type || room.pattern
      };

      enqueueBingoVerification(io, room, roomId, verificationData, player.name);

      // Notify player that bingo call was received (awaiting host verification)
      socket.emit('bingo-result', { 
        success: true, 
        message: 'BINGO! Waiting for host verification...',
        isWinner: false,
        awaitingVerification: true,
        isValid: false // Let player know validation failed but host will verify
      });
      
      // Notify all players about the bingo call
      io.to(roomId).emit('bingo-verification-pending', { 
        playerId: socket.id, 
        playerName: player.name, 
        awaitingVerification: true
      });
    }
  };

  socketGate.on(socket, 'player-bingo', { rate: bingoClaimRate }, (data) => {
    submitPlayerBingoClaim(socket, data);
  });

  // Host approves or rejects bingo verification
  socketGate.on(socket, 'verify-bingo', { hostOnly: true }, (data) => {
    const { roomId, playerId, approved, reason, playerName: bodyPlayerName, continueRound } = data || {};
    const room = rooms.get(roomId);
    if (!room) {
      socket.emit('bingo-verified', {
        approved: false,
        error: 'no_room',
        reason: 'Room not found — refresh and try again.',
        playerName: bodyPlayerName || 'Unknown'
      });
      return;
    }
    if (!participantIdentity.requireHost(socket, room)) {
      socket.emit('bingo-verified', {
        approved: false,
        error: 'not_host',
        reason: 'Only the host can approve or reject bingo.',
        playerName: bodyPlayerName || 'Unknown'
      });
      return;
    }
    
    const q = room.bingoVerificationQueue;
    if (!Array.isArray(q) || q.length === 0) {
      socket.emit('bingo-verified', {
        approved: false,
        error: 'no_pending',
        reason: 'No bingo claim is pending verification.',
        playerName: bodyPlayerName || 'Unknown',
      });
      return;
    }

    const headData = q[0].verificationData;
    let resolvedPlayerId = participantIdentity.resolveLivePlayerSocketId(room, {
      participantId: headData.participantId,
      playerId: headData.playerId,
      playerName: headData.playerName,
    });
    let player = resolvedPlayerId ? room.players.get(resolvedPlayerId) : null;

    if (!player && headData.playerName) {
      for (const [pid, p] of room.players) {
        if (p.name === headData.playerName && !p.isHost) {
          player = p;
          resolvedPlayerId = pid;
          routineServerLog(`verify-bingo: queue head "${headData.playerName}" → socket ${pid}`);
          break;
        }
      }
    }

    if (!player && headData.paperCard) {
      resolvedPlayerId = headData.playerId;
      player = {
        name: headData.playerName || `Card ${headData.paperCode || ''}`,
        avatar: '',
        isHost: false,
        paperCard: true,
        bingoCard: headData.playerCard || null,
        hasOfficialBingoWin: false,
        hasOfficialRoundWin: false,
      };
    }

    if (!player) {
      routineServerLog(
        `verify-bingo: dropping stale queue head ${headData.playerName || headData.playerId} — player gone`,
      );
      q.shift();
      if (q.length > 0) {
        emitBingoVerificationToHosts(io, room, roomId, q[0].verificationData);
      } else {
        room.bingoVerificationQueue = [];
        resumeGameAfterVerificationQueueEmpty(roomId, room);
      }
      return;
    }

    if (
      playerId &&
      playerId !== resolvedPlayerId &&
      bodyPlayerName &&
      bodyPlayerName !== headData.playerName
    ) {
      routineServerLog(
        `verify-bingo: host sent (${playerId} / ${bodyPlayerName}) but FIFO queue head is (${resolvedPlayerId} / ${headData.playerName}) — using queue`,
      );
    }
    if (approved) {
      // APPROVED: Confirm the win — either end the round or award & keep playing
      const keepPlayingEarly = continueRound === true;
      routineServerLog(
        `✅ Host approved bingo for ${player.name}${keepPlayingEarly ? ' (continue round)' : ''}`,
      );
      // End-round always marks a session win; continue only does so under one_win policy
      // (set again after card DQ below). For any_round + continue, other cards can still win.
      // A verified prize also counts as this round's win for the separate per-round cap.
      player.hasOfficialRoundWin = true;
      if (!keepPlayingEarly) {
        player.hasOfficialBingoWin = true;
      }
      if (player.paperCard && headData.paperCode) {
        const printed = ensurePrintableCardRegistry(room).find((row) => row && row.code === headData.paperCode);
        if (printed) printed.awarded = true;
      }
      
      // Current song already marked as played during bingo call
      
      // Notify the winner (use resolved socket id — may differ after player reconnect)
      io.to(resolvedPlayerId).emit('bingo-result', {
        success: true,
        message: keepPlayingEarly
          ? 'BINGO CONFIRMED! You win — the round continues.'
          : 'BINGO CONFIRMED! You win!',
        isWinner: true,
        verified: true,
        continueRound: keepPlayingEarly,
      });
      
      // Notify all players of confirmed win
      io.to(roomId).emit('bingo-confirmed', {
        playerId: resolvedPlayerId,
        playerName: player.name,
        verified: true,
        continueRound: keepPlayingEarly,
      });
      
      // Serialize winning card + pattern positions for public display modal.
      // Prefer the queued claim's cardId (multi-card: win may be card 2/3, not list[0]).
      const sourceCardList = playerBingoCards.asBingoCardList(
        room.bingoCards?.get(resolvedPlayerId) || player.bingoCards || player.bingoCard,
      );
      const claimedCardId =
        headData.cardId ||
        headData.playerCard?.cardId ||
        player.bingoCard?.cardId ||
        null;
      const sourceCard =
        playerBingoCards.findBingoCardInList(sourceCardList, claimedCardId) ||
        (headData.playerCard && Array.isArray(headData.playerCard.squares)
          ? headData.playerCard
          : null) ||
        player.bingoCard ||
        sourceCardList[0] ||
        null;
      if (sourceCard) {
        player.bingoCard = sourceCard;
      }
      let winningCardPayload = null;
      let winningPositions = [];
      let matchedStages = Array.isArray(headData.matchedStages) ? headData.matchedStages : [];
      if (sourceCard && Array.isArray(sourceCard.squares)) {
        const validationResult = validateBingoForPattern(sourceCard, room);
        if (Array.isArray(validationResult.matchedStages) && validationResult.matchedStages.length) {
          matchedStages = validationResult.matchedStages;
        }
        winningPositions = getWinningPatternPositions(sourceCard, room, validationResult);
        if (!winningPositions.length && matchedStages.length) {
          for (const m of matchedStages) {
            for (const p of m.winningPositions || []) winningPositions.push(p);
          }
          winningPositions = [...new Set(winningPositions)];
        }
        if (!winningPositions.length) {
          winningPositions = sourceCard.squares.filter((s) => s.marked).map((s) => s.position);
        }
        winningCardPayload = {
          size: sourceCard.size || 5,
          squares: sourceCard.squares.map((s) => ({
            position: s.position,
            songId: s.songId,
            songName: s.songName,
            customSongName: s.customSongName,
            artistName: s.artistName,
            youtubeMusic: s.youtubeMusic === true,
            appleMusic: s.appleMusic === true,
            marked: !!s.marked,
            isFreeSpace: !!s.isFreeSpace,
          })),
        };
      }
      
      // Store round winner(s) + claim ladder stages (testable helper).
      const awardResult = applyBingoApprovalAwards(room, {
        player,
        playerId: resolvedPlayerId,
        matchedStages,
        continueRound: keepPlayingEarly,
        sourceCard,
        claimedCardId: claimedCardId || sourceCard?.cardId || null,
      });
      const {
        ladderActive,
        keepPlaying,
        stagesRemain,
        awardedStageIds,
        awardedStageSummaries,
        displayPrize,
        winnerRoundName,
      } = awardResult;

      // Approval shows the winner card only — winners list waits until the host advances.
      clearNightBoardAutoHideTimer(room);
      room.showNightBoard = false;

      const bingoCalledPayload = { 
        playerId: resolvedPlayerId, 
        playerName: player.name,
        avatar: typeof player.avatar === 'string' ? player.avatar : '',
        winners: room.winners,
        totalWinners: room.winners.length,
        isFirstWinner: room.winners.length === 1,
        awaitingVerification: false,
        verified: true,
        pattern: room.pattern || 'line',
        winningCard: winningCardPayload,
        winningPositions,
        prize: displayPrize || null,
        roundName: winnerRoundName || null,
        roundNumber: room.liveNightBoardRoundNumber,
        roundWinners: room.roundWinners,
        showNightBoard: false,
        continueRound: keepPlaying,
        ...(awardedStageSummaries.length
          ? {
              awardedStages: awardedStageSummaries,
              patternPrizeLadder: ladderForClient(room.patternPrizeLadder),
            }
          : {}),
      };
      storeLastDisplayWinnerFromBingoCalled(room, bingoCalledPayload);
      io.to(roomId).emit('bingo-called', bingoCalledPayload);

      if (player.playerUserId != null) {
        void playerAccountsStore
          .recordBingoWon(db, player.playerUserId, playerStatsContext(room, player))
          .then((rows) => {
            if (rows) player.achievements = playerAchievements.compactPublicRows(rows);
          })
          .catch((e) => console.warn('recordBingoWon achievements:', e?.message || e));
      }

      // Award & keep playing: celebrate, resume (do not end the round).
      if (keepPlaying) {
        const dqCardId =
          claimedCardId ||
          (sourceCard && sourceCard.cardId ? String(sourceCard.cardId) : null);
        // Ladder: card can still chase remaining stages — only stage-DQ, not full card DQ.
        if (!ladderActive || !stagesRemain) {
          disqualifyPlayerBingoCard(player, dqCardId);
        } else if (sourceCard && !player.paperCard) {
          markCardDisqualifiedStages(sourceCard, awardedStageIds);
          // Persist card DQ stages back into room maps
          const cards = playerBingoCards.asBingoCardList(
            room.bingoCards?.get(resolvedPlayerId) || player.bingoCards || [sourceCard],
          );
          const idx = cards.findIndex((c) => c && c.cardId && c.cardId === sourceCard.cardId);
          if (idx >= 0) cards[idx] = sourceCard;
          storePlayerBingoCards(room, resolvedPlayerId, player, cards, sourceCard.cardId || null);
        }
        // Session one-win policy still blocks this player from another official pause/win.
        if (bingoWinPolicyForRoom(room) === 'one_win') {
          player.hasOfficialBingoWin = true;
        }
        // Free the player to mark other cards; this card stays DQ'd.
        player.hasBingo = false;
        player.patternComplete = false;

        if (Array.isArray(room.bingoVerificationQueue) && room.bingoVerificationQueue.length > 0) {
          room.bingoVerificationQueue.shift();
        }

        const hostPayload = {
          approved: true,
          playerName: player.name,
          avatar: typeof player.avatar === 'string' ? player.avatar : '',
          gameEnded: false,
          roundComplete: false,
          continued: true,
          disqualifiedCardId: ladderActive && stagesRemain ? null : dqCardId,
          awardedStages: awardedStageSummaries,
          roundWinners: room.roundWinners,
          patternPrizeLadder: ladderForClient(room.patternPrizeLadder),
          roundNumber: room.liveNightBoardRoundNumber || room.roundWinners.length,
          message:
            ladderActive && stagesRemain
              ? `${player.name} awarded — round continues for remaining prize stages.`
              : `${player.name} wins — round continues (winning card disqualified).`,
        };
        let hostsNotified = 0;
        room.players.forEach((playerData, hostSocketId) => {
          if (!playerData.isHost) return;
          const hostSocket = io.sockets.sockets.get(hostSocketId);
          if (!hostSocket) return;
          hostSocket.emit('bingo-verified', hostPayload);
          hostsNotified++;
        });
        if (hostsNotified === 0) {
          io.to(roomId).emit('bingo-verified', hostPayload);
        }

        io.to(roomId).emit('bingo-verification-cleared', { reason: 'bingo_awarded_continue' });
        routineServerLog(
          `✅ Awarded bingo for ${player.name} and continuing round (DQ card ${dqCardId || 'n/a'})`,
        );

        if (Array.isArray(room.bingoVerificationQueue) && room.bingoVerificationQueue.length > 0) {
          // Stay paused; show next claim in the FIFO queue.
          if (room.gameState === 'playing') {
            beginBingoVerificationPause(roomId, room, 'next-claim');
          } else if (room.gameState !== 'paused_for_verification') {
            room.gameState = 'paused_for_verification';
          }
          emitBingoVerificationToHosts(io, room, roomId, room.bingoVerificationQueue[0].verificationData);
        } else {
          room.bingoVerificationQueue = [];
          if (room.gameState === 'paused_for_verification') {
            resumeGameAfterVerificationQueueEmpty(
              roomId,
              room,
              'Bingo awarded — round continues',
            );
          } else {
            io.to(roomId).emit('game-resumed', { reason: 'Bingo awarded — round continues' });
          }
        }
      } else {
      // PAUSE GAME for host to decide: next round or end completely
      room.gameState = 'round_complete';
      clearRoomTimer(roomId);
      clearPlaybackWatcher(roomId);
      
      // CRITICAL: Stop Spotify playback when round completes
      (async () => {
        try {
          const deviceId = room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id;
          if (deviceId) {
            await spotifyFor(roomId).pausePlayback(deviceId);
            routineServerLog(`⏸️ Spotify paused - round complete`);
          }
        } catch (error) {
          console.warn(`⚠️ Failed to pause Spotify on round complete: ${error.message}`);
        }
      })();
      
      routineServerLog(`🏁 Round complete - ${player.name} wins! Waiting for host decision...`);
      
      // Notify ALL hosts with next round options (not just the approving host)
      // This ensures modal appears even if host reconnected or multiple hosts exist
      let hostsNotified = 0;
      room.players.forEach((playerData, hostSocketId) => {
        if (playerData.isHost) {
          const hostSocket = io.sockets.sockets.get(hostSocketId);
          if (hostSocket) {
            hostSocket.emit('bingo-verified', { 
              approved: true, 
              playerName: player.name,
              avatar: typeof player.avatar === 'string' ? player.avatar : '',
              gameEnded: false,
              roundComplete: true,
              awardedStages: awardedStageSummaries,
              roundWinners: room.roundWinners,
              patternPrizeLadder: ladderForClient(room.patternPrizeLadder),
              roundNumber: room.liveNightBoardRoundNumber || room.roundWinners.length,
              message: `Round ${room.liveNightBoardRoundNumber || room.roundWinners.length} complete - ${player.name} wins!`,
              options: {
                nextRound: true,
                endGame: true,
                changePattern: true,
                changePlaylists: true
              }
            });
            hostsNotified++;
            routineServerLog(`📤 Sent round-complete notification to host: ${playerData.name} (${hostSocketId})`);
          }
        }
      });
      
      // Fallback: if no active host sockets found, try room.host
      if (hostsNotified === 0 && room.host) {
        const fallbackHostSocket = io.sockets.sockets.get(room.host);
        if (fallbackHostSocket) {
          fallbackHostSocket.emit('bingo-verified', { 
            approved: true, 
            playerName: player.name,
            avatar: typeof player.avatar === 'string' ? player.avatar : '',
            gameEnded: false,
            roundComplete: true,
            awardedStages: awardedStageSummaries,
            roundWinners: room.roundWinners,
            patternPrizeLadder: ladderForClient(room.patternPrizeLadder),
            roundNumber: room.liveNightBoardRoundNumber || room.roundWinners.length,
            message: `Round ${room.liveNightBoardRoundNumber || room.roundWinners.length} complete - ${player.name} wins!`,
            options: {
              nextRound: true,
              endGame: true,
              changePattern: true,
              changePlaylists: true
            }
          });
          routineServerLog(`📤 Sent round-complete notification to fallback host (${room.host})`);
        } else {
          // Last resort: emit to entire room
          io.to(roomId).emit('bingo-verified', { 
            approved: true, 
            playerName: player.name,
            avatar: typeof player.avatar === 'string' ? player.avatar : '',
            gameEnded: false,
            roundComplete: true,
            roundNumber: room.liveNightBoardRoundNumber || room.nightRoundsPlayed || 1,
            message: `Round ${room.liveNightBoardRoundNumber || room.nightRoundsPlayed || 1} complete - ${player.name} wins!`,
            options: {
              nextRound: true,
              endGame: true,
              changePattern: true,
              changePlaylists: true
            }
          });
          routineServerLog(`📤 Emitted round-complete notification to entire room as last resort`);
        }
      }
      
      // Clear verifying overlay before/with round-complete so the projector never sticks.
      io.to(roomId).emit('bingo-verification-cleared', { reason: 'bingo_approved' });

      // Notify all clients that round is complete (not game ended)
      const completedRoundNumber =
        room.liveNightBoardRoundNumber || room.nightRoundsPlayed || 1;
      io.to(roomId).emit('round-complete', { 
        roomId, 
        winner: player.name,
        roundNumber: completedRoundNumber,
        roundWinners: room.roundWinners,
        prize: winnerPrize || null,
        roundName: winnerRoundName || null,
        showNightBoard: false,
        message: `Round ${completedRoundNumber} complete! Waiting for next round...`
      });

      // Pop confirmed winner from FIFO queue; dismiss anyone still waiting (same round ended)
      if (Array.isArray(room.bingoVerificationQueue) && room.bingoVerificationQueue.length > 0) {
        room.bingoVerificationQueue.shift();
      }
      supersedeRemainingBingoQueue(room, roomId, io);
      }
      
    } else {
      // REJECTED: Remove from winners, notify player, resume game
      routineServerLog(`❌ Host rejected bingo for ${player.name}: ${reason}`);
      
      // Remove from winners list (drop both stale and resolved ids after reconnect)
      room.winners = room.winners.filter((w) => w.playerId !== resolvedPlayerId);
      player.hasBingo = false;
      player.patternComplete = false; // Allow them to call again
      
      // Notify the player
      io.to(resolvedPlayerId).emit('bingo-result', {
        success: false,
        message: `Bingo rejected: ${reason || 'Invalid pattern'}`,
        rejected: true
      });
      
      // Notify host
      socket.emit('bingo-verified', { 
        approved: false, 
        playerName: player.name,
        reason: reason 
      });
      
      // Advance FIFO: show next pending bingo, or resume if queue empty
      advanceBingoVerificationQueueAfterReject(io, room, roomId);
    }
  });

  // Host manually resumes game (for recovery if verification modal didn't appear)
  socket.on('manual-resume-game', (data) => {
    const { roomId } = data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    
    // Verify this is the host
    const isHost = room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
    if (!isHost) return;

    if (Array.isArray(room.bingoVerificationQueue) && room.bingoVerificationQueue.length > 0) {
      routineServerLog(
        `⚠️ manual-resume blocked: ${room.bingoVerificationQueue.length} bingo verification(s) pending`,
      );
      socket.emit('error', {
        message: `Finish bingo verification first (${room.bingoVerificationQueue.length} pending).`,
      });
      return;
    }
    
    // Only resume if game is paused for verification
    if (room.gameState === 'paused_for_verification') {
      routineServerLog(`▶️ Host manually resuming game from paused_for_verification state`);
      // Clear any stale queue entries so Resume is never blocked after a reject race.
      room.bingoVerificationQueue = [];
      resumeGameAfterVerificationQueueEmpty(roomId, room, 'Host manually resumed game');
    } else if (room.gameState === 'playing') {
      // Host hit Resume while already playing (e.g. reject auto-resume partially applied).
      io.to(roomId).emit('bingo-verification-cleared', { reason: 'already_playing' });
      io.to(roomId).emit('game-resumed', { reason: 'Host manually resumed game' });
      (async () => {
        try {
          const deviceId = room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id;
          if (deviceId) await spotifyFor(roomId).resumePlayback(deviceId);
        } catch (e) {
          routineServerLog(`⚠️ Manual resume nudge (already playing) failed: ${e?.message || e}`);
        }
      })();
    } else {
      routineServerLog(`⚠️ Cannot manually resume: game state is ${room.gameState}, expected paused_for_verification`);
      socket.emit('error', {
        message: `Cannot resume — game is ${room.gameState || 'idle'}, not paused for verification.`,
      });
    }
  });

  // Host chooses to continue or end after approving bingo
  socket.on('continue-or-end', (data) => {
    const { roomId, action } = data || {}; // action: 'continue' or 'end'
    const room = rooms.get(roomId);
    if (!room) return;
    
    // Verify this is the host
    const isHost = room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
    if (!isHost) return;
    
    if (action === 'continue') {
      if (room.gameState === 'paused_for_verification') {
        room.bingoVerificationQueue = [];
        routineServerLog(`▶️ Host chose to continue game after bingo verification`);
        resumeGameAfterVerificationQueueEmpty(roomId, room, 'Host continued after bingo');
      }
    } else if (action === 'end') {
      stopLiveRoundTimers(roomId, room);
      room.gameState = 'ended';
      (async () => {
        await pauseSpotifyForRoom(roomId, room);
      })();
      routineServerLog(`🏁 Host ended game after bingo verification`);
      io.to(roomId).emit('game-ended', { reason: 'Host ended after bingo', winners: room.winners });
    }
  });

  // Emergency stop - immediate halt of all playback
  socket.on('emergency-stop', (data) => {
    const { roomId } = data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    
    // Verify this is the host
    const isHost = room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
    if (!isHost) return;
    
    routineServerLog(`🚨 EMERGENCY STOP requested for room ${roomId}`);
    
    // Immediate stop
    clearRoomTimer(roomId);
    
    // Try to pause Spotify immediately
    (async () => {
      try {
        if (room.selectedDeviceId) {
          await spotifyApi.pause();
          routineServerLog('🛑 Emergency stop: Spotify paused');
        }
      } catch (error) {
        routineServerLog('Emergency stop: Spotify pause failed (continuing anyway)');
      }
    })();
    
    // Notify all clients
    io.to(roomId).emit('emergency-stopped', { message: 'Emergency stop activated by host' });
  });

  // Host restarts the round: stop playback + clear marks/progress, keep card assignments + mix.
  socket.on('restart-game', async (data) => {
    const { roomId, stopPlayback = true } = data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    
    // Verify this is the host
    const isHost = room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
    if (!isHost) return;
    
    routineServerLog(`🔄 Host restarting round (keep cards) for room ${roomId}`);
    
    // Stop any current playback
    clearRoomTimer(roomId);
    stopLiveRoundTimers(roomId, room);
    if (stopPlayback) {
      try {
        await pauseSpotifyForRoom(roomId, room);
      } catch (e) {
        routineServerLog('restart-game: Spotify pause failed (continuing)');
      }
    }
    
    // Reset live progress; keep mixFinalized, pool, and player cards
    room.gameState = 'waiting';
    cancelRoundStartCountdown(room);
    callState.resetCalls(room);
    room.currentSongIndex = 0;
    room.currentSongStartMs = 0;
    room.songStartAtMs = null;
    room.winners = [];
    room.playedSongs = [];
    room.bingoVerificationQueue = [];
    room.roundWinners = [];
    room.liveNightBoardRoundNumber = null;
    room.nightRoundsPlayed = 0;
    room.showNightBoard = false;
    clearNightBoardAutoHideTimer(room);
    clearPublicDisplaySessionState(room);
    
    // Reset all player bingo status but keep their cards
    clearPlayerBingoCallState(room);
    clearPlayerRoundBingoWins(room);
    clearPlayerSessionBingoWins(room);
    playerBingoCards.forEachBingoCardInRoomMaps(room, resetBingoCardMarks);
    
    // Notify all clients of the restart (do NOT emit game-reset — that wipes cards)
    io.to(roomId).emit('game-restarted', {
      message: 'Game has been restarted by the host',
      clearCard: false,
      roomState: {
        gameState: room.gameState,
        currentSong: null,
        winners: [],
        playedSongs: [],
        roundWinners: [],
        showNightBoard: false,
        currentRoundName: room.currentRoundName || null,
        currentRoundPrize: room.currentRoundPrize || null,
      }
    });
    
    routineServerLog(`✅ Round restarted (cards kept) for room ${roomId}`);
  });

  // NEW: Host starts next round after a bingo win (FULL RESET to setup)
  socket.on('start-next-round', (data) => {
    const { roomId, fullReset = true } = data || {};
    const room = rooms.get(roomId);
    if (!room) {
      console.error(`❌ start-next-round: Room ${roomId} not found`);
      socket.emit('error', { message: 'Room not found' });
      return;
    }
    
    // Verify this is the host
    const isHost = room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
    if (!isHost) {
      console.warn(`⚠️ start-next-round: Socket ${socket.id} is not host for room ${roomId}`);
      socket.emit('error', { message: 'Only host can start next round' });
      return;
    }
    
    // Allow starting next round from round_complete or waiting (in case state got stuck)
    // Also allow from 'playing' or 'paused_for_verification' as fallback recovery
    const allowedStates = ['round_complete', 'waiting', 'playing', 'paused_for_verification'];
    if (!allowedStates.includes(room.gameState)) {
      console.warn(`⚠️ start-next-round: Unexpected game state ${room.gameState} for room ${roomId}. Forcing reset anyway...`);
      // Don't return - allow the reset to proceed to fix stuck states
    } else {
      routineServerLog(`✅ start-next-round: Game state is ${room.gameState} - proceeding with reset`);
    }
    
    routineServerLog(`🔄 Host starting a fresh round for room ${roomId}`);
    
    // CRITICAL: Clean up all active timers and watchers BEFORE reset
    clearRoomTimer(roomId);
    clearPlaybackWatcher(roomId);
    clearPlayerCardUpdateTimer(roomId); // Clear debounce timer
    
    // CRITICAL: Stop Spotify playback before reset
    (async () => {
      try {
        const deviceId = room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id;
        if (deviceId) {
          await spotifyFor(roomId).pausePlayback(deviceId);
          routineServerLog(`⏸️ Spotify paused before round reset`);
        }
      } catch (error) {
        console.warn(`⚠️ Failed to pause Spotify before reset: ${error.message}`);
      }
    })();
    
    // FULL RESET - back to point 0 of game setup (but keep players & Spotify)
    const playersToKeep = room.players; // Preserve players
    const hostToKeep = room.host; // Preserve host
    const roundWinnersToKeep = room.roundWinners || []; // Preserve round history
    const deviceToKeep = room.selectedDeviceId; // Preserve Spotify device
    
    // Reset EVERYTHING else back to initial setup state
    room.gameState = 'waiting';
    callState.resetCalls(room);
    room.currentSongIndex = 0;
    room.currentSongStartMs = 0;
    room.winners = [];
    room.playedSongs = [];
    room.bingoVerificationQueue = [];
    clearPublicDisplaySessionState(room);
    
    // Reset playlist and mix state - host needs to select playlists again
    room.playlists = [];
    room.selectedPlaylists = [];
    room.finalizedPlaylists = [];
    room.playlistSongs = [];
    room.mixFinalized = false;
    room.temporaryPlaylistId = null;
    room.finalizedSongOrder = [];
    
    // Reset pattern to default
    room.pattern = 'line';
    room.patternPrizeLadder = null;
    room.customPattern = new Set();
    room.customPatternName = '';
    room.customPatternReverse = false;
    room.customPatternAllowRotation = false;
    room.customPatternAllowMirror = false;
    room.customPatternAnywhere = false;
    room.patternComposite = undefined;
    const preservedSnippetLength =
      typeof room.snippetLength === 'number' && Number.isFinite(room.snippetLength) && room.snippetLength > 0
        ? room.snippetLength
        : 30;
    const preservedRandomStarts =
      room.randomStarts === 'early' || room.randomStarts === 'random' || room.randomStarts === 'none'
        ? room.randomStarts
        : 'none';
    
    // Keep host playback defaults across fresh setup resets.
    room.snippetLength = preservedSnippetLength;
    room.randomStarts = preservedRandomStarts;
    room.revealMode = 'off';
    
    // Clear all bingo cards - they'll be regenerated when new playlists are selected
    room.bingoCards = new Map();
    room.clientCards = new Map();
    room.playerDataRoundToken = null;
    void clearPlayerDataForRoom(roomId);
    room.oneBySeventyFivePool = [];
    room.fiveByFifteenColumnsIds = [];
    room.fiveByFifteenPlaylistNames = [];
    room.fiveByFifteenMeta = {};
    
    // Reset all player states but keep them in the room
    clearPlayerBingoCallState(room);
    clearPlayerRoundBingoWins(room);
    if (bingoWinPolicyForRoom(room) === 'any_round') {
      clearPlayerSessionBingoWins(room);
    }
    room.players.forEach((player) => {
      player.bingoCard = null; // Will be regenerated with new playlists
    });
    
    // Preserve what we want to keep
    room.players = playersToKeep;
    room.host = hostToKeep;
    room.roundWinners = roundWinnersToKeep;
    room.selectedDeviceId = deviceToKeep;
    room.currentRoundName = '';
    room.currentRoundPrize = '';
    room.currentRoundPlaylistNames = [];
    room.showNightBoard = false;
    clearNightBoardAutoHideTimer(room);
    
    // CRITICAL: Clean up temporary playlist if it exists
    if (room.temporaryPlaylistId) {
      spotifyFor(roomId).deleteTemporaryPlaylist(room.temporaryPlaylistId).catch(err => 
        console.warn('⚠️ Failed to delete temporary playlist during reset:', err)
      );
      room.temporaryPlaylistId = null;
    }
    
    routineServerLog(`🔄 Room ${roomId} reset to setup state, keeping ${room.players.size} players and Spotify connection`);
    
    // Notify all clients that we're starting fresh
    const upcomingRound = nextNightRoundNumber(room);
    io.to(roomId).emit('next-round-reset', {
      message: `Round ${upcomingRound} - Fresh Setup!`,
      roundNumber: upcomingRound,
      totalRounds: room.nightRoundsPlayed || roundWinnersToKeep.length,
      roundWinners: roundWinnersToKeep,
      showNightBoard: false,
      currentRoundName: null,
      currentRoundPrize: null,
      patternPrizeLadder: null,
      resetToSetup: true,
      roomState: {
        gameState: 'waiting',
        pattern: 'line',
        currentSong: null,
        winners: [],
        playedSongs: [],
        mixFinalized: false,
        playlists: [],
        snippetLength: preservedSnippetLength
      }
    });
    
    // Also emit game-restarted for players to reset their cards
    // Include clearCard flag so players know to clear their cards completely
    io.to(roomId).emit('game-restarted', {
      roomId,
      roundNumber: upcomingRound,
      message: 'New round starting - fresh setup!',
      clearCard: true, // Signal that cards should be cleared (will be regenerated)
      resetToSetup: true
    });
    
    routineServerLog(`✅ Fresh round ${upcomingRound} setup ready for room ${roomId}`);
  });

  // NEW: Host ends the entire multi-round game session
  socket.on('end-game-session', (data) => {
    const { roomId } = data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    
    // Verify this is the host
    const isHost = room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
    if (!isHost) return;
    
    routineServerLog(`🏁 Host ending game session for room ${roomId}`);
    
    void finalizeOrgEventForRoom(room);
    
    stopLiveRoundTimers(roomId, room);
    clearPlayerCardUpdateTimer(roomId); // Clear debounce timer
    room.gameState = 'ended';
    pauseSpotifyForRoom(roomId, room).catch(() => {});
    
    // Clean up temporary playlist
    if (room.temporaryPlaylistId) {
      spotifyFor(roomId).deleteTemporaryPlaylist(room.temporaryPlaylistId).catch(err => 
        console.warn('⚠️ Failed to delete temporary playlist:', err)
      );
      room.temporaryPlaylistId = null;
    }
    
    clearPublicDisplaySessionState(room);
    clearPlayerBingoCallState(room);
    clearPlayerRoundBingoWins(room);
    clearPlayerSessionBingoWins(room);
    
    // Notify all clients that the entire game session has ended
    io.to(roomId).emit('game-session-ended', { 
      roomId,
      totalRounds: room.roundWinners?.length || 0,
      roundWinners: room.roundWinners || [],
      finalMessage: `Game session complete! ${room.roundWinners?.length || 0} rounds played.`
    });
    
    routineServerLog(`✅ Game session ended for room ${roomId} after ${room.roundWinners?.length || 0} rounds`);
  });

  // Client requests a state sync (useful if they joined before start or missed events)
  socket.on('sync-state', async (data = {}) => {
    try {
      const { roomId } = data;
      const room = rooms.get(roomId);
      if (!room) {
        routineServerLog(`🔄 SYNC-STATE: Room ${roomId} not found`);
        return;
      }

      ensureRoomOwnerFromHostSocket(room);

      if (room.ownerUserId != null && db) {
        try {
          await resolveRoomVenueBranding(room);
          try {
            io.to(roomId).emit('venue-branding', { venueBranding: venueBrandingForRoom(room) });
          } catch (emitErr) {
            console.error('sync-state venue-branding emit:', emitErr?.message || emitErr);
          }
        } catch (e) {
          console.error('sync-state resolveRoomVenueBranding:', e?.message || e);
        }
      }

      // Build played songs list from playback index prefix (no gaps when a transport retry skips emit)
      const playedSongIds = syncCalledSongIdsFromPlaybackIndex(room);
      
      // Enhanced payload with more comprehensive state data
      const payload = {
        isPlaying: room.gameState === 'playing',
        ...patternMetaForClient(room),
        currentSong: currentSongPayloadForRoomState(room.currentSong, room.dbOrganizationId ?? null),
        snippetLength: room.snippetLength || 30,
        playerCount: getNonHostPlayerCount(room),
        gameState: room.gameState,
        winners: room.winners || [],
        roundWinners: room.roundWinners || [],
        publicDisplayFontSize: room.publicDisplayFontSize || 1.0,
        publicDisplayCallListMode: room.publicDisplayCallListMode || 'auto',
        letterRevealIntervalSec: letterRevealIntervalSecForRoom(room),
        publicDisplayTitleRevealMode: publicDisplayTitleRevealModeForRoom(room),
        publicDisplayLetterRevealToast: letterRevealToastEnabledForRoom(room),
        venueBranding: venueBrandingForRoom(room),
    tipJar: tipJarForRoom(room),
        // Include played songs for PublicDisplay sync (includes current song)
        playedSongs: playedSongsPayloadForRoomState(room, playedSongIds),
        // Also send song IDs array for client state sync
        playedSongIds: playedSongIds,
        totalPlayedCount: playedSongIds.length,
        currentSongIndex: room.currentSongIndex || 0,
        totalSongs: room.playlistSongs?.length || 0,
        // Sync timestamp for client reference
        syncTimestamp: Date.now(),
        roundStartCountdownEndsAt: roundStartCountdownEndsAtForClient(room),
        hybridInPersonPlusOnline: !!room.hybridInPersonPlusOnline,
        simulateSpotifyPlayback: roomSimulatesSpotifyPlayback(room),
      };

      const syncingPlayer = room.players.get(socket.id);
      if (socket.id === room.host || syncingPlayer?.isHost) {
        payload.playerFeedback = Array.isArray(room.playerFeedback) ? room.playerFeedback : [];
        payload.songRequests = Array.isArray(room.songRequests) ? room.songRequests : [];
        payload.featureFlags = roomFeatureFlags.view(room);
      }
      
      Object.assign(payload, publicDisplayRoomStateExtras(room));
      const staffSync = isStaffRoomSocket(room, socket.id);

      if (staffSync) {
        if (clearStaleFiveByFifteenIfDeckMoved(room)) {
          payload.currentRoundPlaylistNames = authoritativeRoundPlaylistNames(room);
        }
        if (room.fiveByFifteenColumnsIds && Array.isArray(room.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5) {
          const idToCol = {};
          room.fiveByFifteenColumnsIds.forEach((colIds, colIdx) => {
            colIds.forEach((id) => { idToCol[id] = colIdx; });
          });
          // Host/display: full columns + map
          socket.emit('fiveby15-pool', {
            columns: room.fiveByFifteenColumnsIds,
            names: room.fiveByFifteenPlaylistNames || [],
            meta: room.fiveByFifteenMeta || {}
          });
          socket.emit('fiveby15-map', { idToColumn: idToCol });
        }

        // Include oneby75 pool only when not in 5×15 (avoid wiping display columns via stale pool)
        const hasFiveBy15Active =
          room.fiveByFifteenColumnsIds &&
          Array.isArray(room.fiveByFifteenColumnsIds) &&
          room.fiveByFifteenColumnsIds.length === 5;
        if (
          !hasFiveBy15Active &&
          room.oneBySeventyFivePool &&
          Array.isArray(room.oneBySeventyFivePool) &&
          room.oneBySeventyFivePool.length > 0
        ) {
          const oneBy75Ids = room.oneBySeventyFivePool.map(s => s.id).filter(Boolean);
          const oneBy75Names = playlistNamesForOneBy75Emit(room);
          socket.emit('oneby75-pool', {
            ids: oneBy75Ids,
            ...(oneBy75Names.length > 0 ? { names: oneBy75Names } : {}),
          });
        }

        emitCurrentSongPlayingToSocket(socket, room);
        socket.emit('display-reveal-state', publicDisplayRevealStateForClient(room));
        io.to(socket.id).emit('room-state', payload);
      } else {
        // Players: column titles only (no pool ids / call order / now-playing).
        const fiveNames = Array.isArray(room.fiveByFifteenPlaylistNames)
          ? room.fiveByFifteenPlaylistNames
          : [];
        if (fiveNames.length === 5) {
          socket.emit('fiveby15-pool', { names: fiveNames });
        } else {
          const oneBy75Names = playlistNamesForOneBy75Emit(room);
          if (oneBy75Names.length > 0) {
            socket.emit('oneby75-pool', { names: oneBy75Names });
          }
        }
        const safePayload = roomStateSafeForPlayers(payload);
        const syncClientIdForRequests =
          (typeof data.clientId === 'string' && data.clientId.trim()) ||
          (typeof syncingPlayer?.clientId === 'string' && syncingPlayer.clientId.trim()) ||
          '';
        safePayload.mySongRequests = roomSongRequestsStore.filterMySongRequests(
          room.songRequests,
          {
            clientId: syncClientIdForRequests || undefined,
            playerName: syncingPlayer?.name || '',
          },
        );
        safePayload.maxSongRequestsPerPlayer = requestAllowanceForRoomPlayer(room, syncingPlayer);
        io.to(socket.id).emit('room-state', safePayload);
      }

      const syncClientId = data.clientId || room.players.get(socket.id)?.clientId;
      if (syncClientId) {
        await restoreOrDealBingoCardForJoiner(room, roomId, socket, syncClientId, { allowDeal: false });
      }
      showLog.routineLogThrottled(
        `sync-state:${roomId}`,
        `✅ SYNC-STATE room ${roomId}: ${payload.totalPlayedCount} played, ${payload.playerCount} players → ${socket.id}${staffSync ? ' (staff)' : ' (player-safe)'}`,
        routineServerLog,
        60_000,
      );
    } catch (e) {
      console.error('❌ SYNC-STATE error:', e?.message || e);
    }
  });

  socket.on('update-player-preferences', (data = {}) => {
    try {
      const { roomId, clientId, playerPreferences } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const player = room.players.get(socket.id);
      if (!player || player.isHost || player.name === 'Display') return;
      if (clientId && player.clientId && player.clientId !== clientId) return;
      const nextAvatar = playerAvatarStore.sanitizeAvatarValue(
        playerPreferences && typeof playerPreferences === 'object'
          ? playerPreferences.avatar
          : '',
      );
      if (nextAvatar && nextAvatar !== player.avatar) {
        player.avatar = nextAvatar;
        emitRoomPlayersRosterToHosts(roomId, room);
        // Mirror remote URLs async so projector gets same-origin assets.
        if (/^https?:\/\//i.test(nextAvatar)) {
          void resolvePlayerAvatarValue(nextAvatar).then((mirrored) => {
            if (!mirrored || mirrored === player.avatar) return;
            player.avatar = mirrored;
            emitRoomPlayersRosterToHosts(roomId, room);
          });
        }
      }
      void recordPlayerDataJoin(room, player, playerPreferences);
    } catch (e) {
      console.error('❌ update-player-preferences:', e?.message || e);
    }
  });

  /**
   * Set avatar over the existing room socket (avoids browser CORS on POST /api/player/avatar
   * when the page Origin is a www/apex twin missing from CORS_ORIGINS).
   */
  socket.on('set-player-avatar', async (data = {}, acknowledge) => {
    const reply = (payload) => {
      if (typeof acknowledge === 'function') acknowledge(payload);
    };
    try {
      const roomId = typeof data.roomId === 'string' ? data.roomId : '';
      const room = rooms.get(roomId);
      const player = room?.players?.get(socket.id);
      if (!room || !player || player.isHost || isDisplayConnectionPlayer(player)) {
        reply({ ok: false, message: 'Not seated as a player in this room.' });
        return;
      }
      let avatar = await playerAvatarStore.resolveAvatarFromBody(data);
      if (avatar == null && data.avatar !== undefined) {
        avatar = await resolvePlayerAvatarValue(data.avatar);
      }
      if (avatar == null) {
        reply({ ok: false, message: 'Send avatar, dataUrl, imageBase64, or imageUrl.' });
        return;
      }
      avatar = avatar === '' ? '' : (await resolvePlayerAvatarValue(avatar)) || avatar;
      player.avatar = avatar;
      emitRoomPlayersRosterToHosts(roomId, room);
      const uid = player.playerUserId != null ? Number(player.playerUserId) : null;
      if (uid != null && db) {
        try {
          await playerAccountsStore.updateProfile(db, uid, { avatar });
        } catch (e) {
          console.warn('set-player-avatar persist account:', e?.message || e);
        }
      }
      void recordPlayerDataJoin(room, player, {
        ...(typeof data.playerPreferences === 'object' && data.playerPreferences
          ? data.playerPreferences
          : {}),
        ...(avatar ? { avatar } : {}),
      });
      reply({ ok: true, avatar });
    } catch (e) {
      console.error('set-player-avatar failed:', e?.message || e);
      reply({ ok: false, message: e?.message || 'Could not save avatar' });
    }
  });

  // Host requests to view all player cards.
  // Default = snapshot only (no recovery deals / no playlist API).
  // Pass { recover: true } only for an explicit host "fill missing cards" action.
  socket.on('request-player-cards', async (data = {}) => {
    try {
      const { roomId } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      
      // Verify this is the host
      const isHost = room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
      if (!isHost) return;

      if (data?.recover === true) {
        const recovered = await ensureActivePlayersHaveCards(roomId, room);
        if (recovered > 0) {
          routineServerLog(`✅ Host card recovery: dealt ${recovered} missing player card(s)`);
        }
      }

      const playerCardsData = await buildHostPlayerCardsData(room);
      
      socket.emit('player-cards-update', playerCardsData);
      if (room.players.get(socket.id)?.isHost) {
        emitRoomPlayersRosterToHosts(roomId, room);
      }
      showLog.routineLogThrottled(
        `player-cards:${roomId}`,
        `📋 Sent ${Object.keys(playerCardsData).length} player cards (${room.calledSongIds?.length || 0} calls) → host in room ${roomId}`,
        routineServerLog,
        30_000,
      );
    } catch (e) {
      console.error('❌ Error sending player cards:', e?.message || e);
    }
  });

  // New Round (preserve device and snippet)
  socket.on('new-round', (data = {}) => {
    const { roomId } = data;
    const room = rooms.get(roomId);
    if (!room) return;
    const isCurrentHost = room && (room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost));
    if (!isCurrentHost) return;
    try {
      room.winners = [];
      callState.resetCalls(room);
      room.bingoVerificationQueue = [];
      clearPublicDisplaySessionState(room);
      clearPlayerBingoCallState(room);
      clearPlayerRoundBingoWins(room);
      if (bingoWinPolicyForRoom(room) === 'any_round') {
        clearPlayerSessionBingoWins(room);
      }
      room.bingoCards = new Map();
      room.clientCards = new Map();
      room.currentSongIndex = 0;
      // Queue cleared by removing pre-queue system
      room.round = (room.round || 0) + 1;
      io.to(roomId).emit('round-reset', { round: room.round });
      routineServerLog(`🔄 New round started for room ${roomId} (round ${room.round})`);
    } catch (e) {
      console.error('❌ Error starting new round:', e?.message || e);
    }
  });

  socket.on('prep-select-round', (data = {}) => {
    const { roomId } = data;
    const room = rooms.get(roomId);
    if (!room) return;
    const isCurrentHost =
      room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost);
    if (!isCurrentHost) return;
    try {
      if (!resetRoomCallHistoryForPrepSwitch(room)) return;
      // Unlock projector headers: prior round's fiveByFifteenPlaylistNames must not
      // keep authoritativeRoundPlaylistNames / set-round-display-meta stuck.
      clearPublicDisplayPoolLayout(room);
      io.to(roomId).emit('round-pool-cleared', { roomId });
      emitRoomCallLogReset(roomId, room);
      routineServerLog(`🔄 Prep round selected — call log + display pool cleared for room ${roomId}`);
    } catch (e) {
      console.error('❌ Error on prep-select-round:', e?.message || e);
    }
  });

  // Pre-queue system removed - deterministic playback only

  // hostOnly not used here: start-game may recreate a missing room for the owner before host binds.
  socketGate.on(socket, 'start-game', { requireRoomId: true }, async (data) => {
    routineServerLog('🎮 Start game event received:', data);
    const { roomId, playlists, snippetLength = 30, deviceId, songList, lockedPlayOrder, randomStarts = 'none', pattern: incomingPattern, customMask: incomingCustomMask, patternComposite: incomingPatternComposite, linesRequired: incomingLinesRequired, customMatchReverse: incomingCustomReverse, customMatchAllowRotation: incomingCustomRot, customMatchAllowMirror: incomingCustomMir, customMatchAnywhere: incomingCustomAnywhere, customPatternName: incomingCustomPatternName, patternPrizeLadder: incomingPrizeLadder, freeSpace, savedRoundPlayback, savedRoundId, roundName: incomingRoundName, prize: incomingRoundPrize } = data;
    const room = rooms.get(roomId);
    
    routineServerLog('🔍 Room found:', !!room);
    routineServerLog('🔍 Room host:', room?.host);
    routineServerLog('🔍 Socket ID:', socket.id);
    routineServerLog('🔍 Is host:', room?.host === socket.id);
    routineServerLog('🔍 Available rooms:', Array.from(rooms.keys()));
    routineServerLog('🔍 Room players:', Array.from(room?.players.entries() || []).map(([id, player]) => `${player.name}(${player.isHost ? 'host' : 'player'})`));
    
    // Check if this socket is the host (either by room.host or by player.isHost)
    const isCurrentHost = room && (room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost));
    routineServerLog('🔍 Is current host check:', { roomHost: room?.host, socketId: socket.id, playerIsHost: room?.players.get(socket.id)?.isHost, isCurrentHost });
    
    if (room && isCurrentHost) {
      try {
        // Tempo round rule: when playlists are supplied for this round, only 1 (Round Mix)
        // or 5 (Column mode) may start — start-game can regenerate cards from them.
        const startPlaylistCount = Array.isArray(playlists) ? playlists.length : 0;
        const startPoolSize = incomingPoolSize(data, startPlaylistCount);
        if (startPlaylistCount > 0 && !poolSizeSettings.playlistCountAllowed(startPlaylistCount, startPoolSize.layout)) {
          routineServerLog(`❌ start-game rejected — invalid playlist count (${startPlaylistCount}, ${startPoolSize.layout}):`, roomId);
          socket.emit('error', {
            message:
              startPoolSize.layout === 'columns'
                ? 'Five columns needs exactly 5 playlists.'
                : `One list uses 1 to ${poolSizeSettings.ONE_LIST_PLAYLIST_MAX} playlists. This round has ${startPlaylistCount}.`,
          });
          return;
        }
        applyPoolSizeToRoom(room, startPoolSize);
        if (!(await requireEventCreditGate(room, roomId, socket, 'error'))) return;
        const orgRowForRound = await resolveOrgBillingRowForRoom(room);
        if (orgRowForRound && billingStore.isBillingReady()) {
          const roundGate = await billingStore.eventCredits.incrementEventRound(db, orgRowForRound.id, roomId);
          if (roundGate?.error) {
            socket.emit('error', { message: roundGate.message });
            return;
          }
        }
        routineServerLog('✅ Starting game for room:', roomId);
      if (!roomFeatureFlags.roundIsLive(room)) {
        applyFeatureFlagsForRoundStart(roomId, room);
      }
      room.gameState = 'playing';
      {
        const tempoVolume = Number(data?.tempoVolume);
        if (Number.isFinite(tempoVolume)) {
          room.volume = Math.max(0, Math.min(100, Math.round(tempoVolume)));
          room._spotifyVolumeApplied = null;
        }
      }
      room.snippetLength = snippetLength;
      room.playlists = playlists;
        // A 1-playlist round is 1×75. Last night's 5×15 columns must not stay
        // locked on the venue screen (headers + a 25-cell window).
        if (startPlaylistCount === 1) {
          room.fiveByFifteenColumnsIds = null;
          room.fiveByFifteenColumns = null;
          room.fiveByFifteenPlaylistNames = null;
          room.fiveByFifteenMeta = null;
        }
        room.selectedDeviceId = deviceId; // Store the selected device ID
        room.randomStarts = randomStarts || 'none';
        room.currentRoundName = sanitizeRoundNameText(incomingRoundName) || '';
        room.currentRoundPrize = sanitizeRoundPrizeText(incomingRoundPrize);
        {
          const fromPlaylists = sanitizeRoundPlaylistNames(
            Array.isArray(playlists) ? playlists.map((playlist) => playlist?.name) : [],
          );
          const five = sanitizeRoundPlaylistNames(room.fiveByFifteenPlaylistNames);
          const fiveLocked = five.filter((n) => String(n || '').trim()).length === 5;
          const fromOk = fromPlaylists.filter((n) => String(n || '').trim()).length > 0;
          // Same mix: prefer locked column order. New round (different names): use Start Game playlists.
          if (fiveLocked && fromOk && playlistNamesEqualIgnoreOrder(five, fromPlaylists)) {
            room.currentRoundPlaylistNames = five;
          } else if (fromOk) {
            room.currentRoundPlaylistNames = fromPlaylists;
          } else if (fiveLocked) {
            room.currentRoundPlaylistNames = five;
          } else {
            room.currentRoundPlaylistNames = [];
          }
        }
        room.showNightBoard = false;
        clearNightBoardAutoHideTimer(room);
        // Never show sponsor during a live round.
        hideSponsorScreen(room);
        // Initialize call history and round
        callState.resetCalls(room);
        room.bingoVerificationQueue = [];
        room.winners = [];
        // Hosts often Start Game for the next planned round without start-next-round;
        // never carry a prior-round call lock into this start. Session wins depend on policy.
        clearPlayerBingoCallState(room);
        clearPlayerRoundBingoWins(room);
        if (bingoWinPolicyForRoom(room) === 'any_round') {
          clearPlayerSessionBingoWins(room);
        } else {
          // Keep session one-win flags; still reset per-card DQs for the new round's cards.
          room.players.forEach((p) => {
            p.disqualifiedCardIds = [];
          });
        }
        const nightRound = nextNightRoundNumber(room);
        room.liveNightBoardRoundNumber = nightRound;
        room.nightRoundsPlayed = nightRound;
        if (!room.currentRoundName) room.currentRoundName = `Round ${nightRound}`;
        clearPublicDisplaySessionState(room);
        room.currentSongIndex = 0;
        room.round = (room.round || 0) + 1;
        // Apply pattern from host if provided; default to 'line' if still unset
        try {
          const allowed = ALLOWED_BINGO_PATTERNS;
          if (incomingPattern && allowed.has(canonicalHostBingoPattern(incomingPattern))) {
            room.pattern = canonicalHostBingoPattern(incomingPattern);
          }
          if (room.pattern === 'custom') {
            const mask = Array.isArray(incomingCustomMask)
              ? incomingCustomMask.filter((p) => /^(0|1|2|3|4)-(0|1|2|3|4)$/.test(p))
              : Array.from(room.customPattern || []).filter((p) =>
                  /^(0|1|2|3|4)-(0|1|2|3|4)$/.test(p),
                );
            if (mask.length === 0) {
              socket.emit('error', {
                message:
                  'This round uses a custom pattern but no squares are saved. Choose a saved custom pattern in Round builder, then Start Game again.',
              });
              return;
            }
            room.customPattern = new Set(mask);
            room.patternComposite = undefined;
            room.customPatternName =
              sanitizeCustomPatternNameSrv(incomingCustomPatternName) ||
              sanitizeCustomPatternNameSrv(room.customPatternName) ||
              'Custom shape';
          } else if (room.pattern === 'composite') {
            room.customPattern = undefined;
            room.customPatternName = '';
            room.patternComposite = normalizePatternComposite(incomingPatternComposite);
            if (!room.patternComposite) room.pattern = 'line';
          } else {
            room.customPattern = undefined;
            room.customPatternName = '';
            room.patternComposite = undefined;
          }
        } catch {}
        room.pattern = room.pattern || 'line';
        room.linesRequired =
          room.pattern === 'line'
            ? normalizeLinesRequiredSrv(incomingLinesRequired != null ? incomingLinesRequired : room.linesRequired)
            : 1;
        if (room.pattern === 'custom') {
          room.customPatternReverse = readOrientationBoolSrv(incomingCustomReverse);
          room.customPatternAllowRotation = readOrientationBoolSrv(incomingCustomRot);
          room.customPatternAllowMirror = readOrientationBoolSrv(incomingCustomMir);
          room.customPatternAnywhere = readOrientationBoolSrv(incomingCustomAnywhere);
        } else {
          room.customPatternReverse = false;
          room.customPatternAllowRotation = false;
          room.customPatternAllowMirror = false;
          room.customPatternAnywhere = false;
        }

        {
          const seeded = cloneLadderForNewRound(
            normalizePatternPrizeLadder(incomingPrizeLadder),
            { newIds: false },
          );
          if (seeded && seeded.length >= 2) {
            const keepShape = roomKeepsOwnShape(room);
            room.patternPrizeLadder = stampLadderCustomShape(seeded, {
              customPattern: room.customPattern,
              customPatternName: room.customPatternName,
              customPatternReverse: room.customPatternReverse,
              customPatternAllowRotation: room.customPatternAllowRotation,
              customPatternAllowMirror: room.customPatternAllowMirror,
              customPatternAnywhere: room.customPatternAnywhere,
            });
            // Line ladders still use the first stage as the room pattern.
            // A painted shape (Diamond) stays the room pattern so it can be claimed too.
            if (!keepShape) {
              const first = room.patternPrizeLadder[0];
              if (first?.pattern) {
                room.pattern = canonicalHostBingoPattern(first.pattern);
                if (room.pattern === 'line') {
                  room.linesRequired = normalizeLinesRequiredSrv(first.linesRequired);
                }
              }
            }
          } else {
            room.patternPrizeLadder = null;
          }
        }

        const savedRoundSongs =
          savedRoundPlayback === true ? normalizeSongSnapshotForPrint(songList) || [] : [];
        const fsForMin = freeSpace !== undefined ? !!freeSpace : !!room.freeSpaceEnabled;
        const minSnapTracks = fsForMin ? 24 : 25;
        if (savedRoundPlayback === true && savedRoundSongs.length < minSnapTracks) {
          socket.emit('error', {
            message: `Saved round playback needs at least ${minSnapTracks} tracks in the snapshot (have ${savedRoundSongs.length}). Save the round again after loading playlists.`,
          });
          return;
        }
        const useSavedRoundPlayback =
          savedRoundPlayback === true && savedRoundSongs.length >= minSnapTracks;
        const requestedLockedOrder =
          useSavedRoundPlayback ? normalizeSongSnapshotForPrint(lockedPlayOrder) || [] : [];
        const useLockedPlayOrder =
          requestedLockedOrder.length > 0 &&
          songListsContainSameIds(savedRoundSongs, requestedLockedOrder);
        if (requestedLockedOrder.length > 0 && !useLockedPlayOrder) {
          routineServerLog(
            `⚠️ Ignoring invalid saved-round locked order (${requestedLockedOrder.length}/${savedRoundSongs.length} tracks); shuffling legacy pool once`,
          );
        }

        const deckSource =
          useSavedRoundPlayback && savedRoundSongs.length > 0
            ? savedRoundSongs
            : Array.isArray(songList) && songList.length > 0
              ? songList
              : Array.isArray(room.finalizedSongs) && room.finalizedSongs.length > 0
                ? room.finalizedSongs
                : [];
        const deckSourceIds = deckSource.map((s) => (typeof s === 'string' ? s : s?.id)).filter(Boolean);
        let showDeck = buildShowPoolDeck(
          room,
          deckSource,
          useLockedPlayOrder ? requestedLockedOrder : null,
        );
        showDeck = normalizeShowDeckForRoom(room, showDeck);
        if (showDeck.length === 0) {
          socket.emit('error', {
            message:
              'Could not build a valid playback pool (need at least 25 tracks after deduplication). Check playlists and try Show Playlists / Save round again.',
          });
          return;
        }

        routineServerLog('🎵 Generating bingo cards...');
        const savedRoundCardKey = useSavedRoundPlayback
          ? savedRoundCardIdentity(
              savedRoundId,
              savedRoundSongs,
              useLockedPlayOrder ? requestedLockedOrder : [],
              fsForMin,
            )
          : null;
        const preservedSavedRoundCards = savedRoundCardKey
          ? collectPreservedSavedRoundCards(room, savedRoundCardKey)
          : new Map();
        if (savedRoundCardKey) {
          room.activeSavedRoundCardKey = savedRoundCardKey;
        } else {
          room.activeSavedRoundCardKey = null;
        }
        // Apply Start Game free-center before regen checks — previously only set inside
        // forceRegenerate, so skip-regen starts could keep no-FREE cards while the round wanted FREE.
        if (freeSpace !== undefined) {
          room.freeSpaceEnabled = !!freeSpace;
        }
        const forceRegenerateCards = shouldRegenerateBingoCardsOnStartGame(
          room,
          playlists,
          freeSpace,
          { useSavedRoundPlayback, deckSourceIds, savedRoundCardKey },
        );
        if (forceRegenerateCards) {
          io.to(roomId).emit('round-pool-cleared', { roomId });
        }
        if (forceRegenerateCards) {
          clearRoundScopedRoomState(room, roomId, {
            clearPlayerSessions: true,
            resetPlayerCardState: false,
          });
          if (freeSpace !== undefined) {
            room.freeSpaceEnabled = !!freeSpace;
          }
          // Clear old cards before generating new ones to ensure fresh start
          if (room.bingoCards) {
            room.bingoCards.clear();
          }
          if (room.clientCards) {
            room.clientCards.clear();
          }
          room.playerDataRoundToken = null;
          void clearPlayerDataForRoom(roomId);

          const SNAP = SAVED_ROUND_SNAP_PLAYLIST_ID;
          let playlistsToUse;
          let songOrderForCards;
          if (useSavedRoundPlayback) {
            routineServerLog(`📋 Saved-round playback: generating cards from ${showDeck.length} pool tracks`);
            room.oneBySeventyFivePool = null;
            const useFiveByFifteenSnap =
              poolSizeSettings.roundPoolLayout(room.poolLayout, Array.isArray(playlists) ? playlists.length : 0) ===
                'columns' &&
              snapshotSupportsFiveByFifteenStartGame(playlists, showDeck, columnSlotsForRoom(room));
            if (useFiveByFifteenSnap) {
              routineServerLog(
                '📋 Saved-round 5×15: partitioning play-order pool by sourcePlaylistId into host five playlists (display columns)',
              );
              playlistsToUse = playlists;
              songOrderForCards = showDeck;
            } else {
              routineServerLog('📋 Saved-round playback: synthetic single pool (1×75 / merged fallback)');
              room.fiveByFifteenColumnsIds = null;
              room.fiveByFifteenColumns = null;
              room.fiveByFifteenPlaylistNames = null;
              room.fiveByFifteenMeta = null;
              const tagged = showDeck.map((s) => ({
                ...s,
                sourcePlaylistId: SNAP,
                sourcePlaylistName:
                  typeof s.sourcePlaylistName === 'string' && s.sourcePlaylistName.trim() !== ''
                    ? s.sourcePlaylistName.trim()
                    : 'Saved round',
              }));
              playlistsToUse = [{ id: SNAP, name: 'Saved round snapshot', songs: tagged }];
              songOrderForCards = tagged;
            }
            if (useFiveByFifteenSnap) {
              room.fiveByFifteenColumnsIds = null;
              room.fiveByFifteenColumns = null;
              room.fiveByFifteenPlaylistNames = null;
              room.fiveByFifteenMeta = null;
            }
          } else {
            playlistsToUse =
              room.finalizedPlaylists && room.finalizedPlaylists.length > 0
                ? room.finalizedPlaylists
                : playlists;
            routineServerLog(`📋 Using ${room.finalizedPlaylists ? 'finalized' : 'regular'} playlists for card generation`);
            routineServerLog(`📋 Playlist order: ${playlistsToUse.map((p, i) => `${i + 1}. ${p.name}`).join(', ')}`);
            songOrderForCards =
              showDeck.length > 0
                ? showDeck
                : room.finalizedSongOrder ||
                  (Array.isArray(songList) && songList.length > 0 ? songList : null);
          }
          applyShowPoolOrderToRoom(room, roomId, showDeck);
          const cardsOk = await generateBingoCards(roomId, playlistsToUse, songOrderForCards, {
            preservedCardsByPlayer: preservedSavedRoundCards,
          });
          if (!cardsOk) {
            const playersNeedingCards = Array.from(room.players.values()).filter(
              (p) => p && !p.isHost && p.name !== 'Display',
            ).length;
            if (playersNeedingCards > 0) {
              socket.emit('error', {
                message:
                  'Could not generate bingo cards for this round. If using a saved round, try Show Playlists and Start Game again.',
              });
              return;
            }
          }

          if (useSavedRoundPlayback) {
            // Stale 1×75 pool breaks 5×15 projector columns; only clear when this round is 5×15.
            if (Array.isArray(room.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5) {
              room.oneBySeventyFivePool = null;
            }
            if (!(Array.isArray(room.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5)) {
              room.fiveByFifteenColumnsIds = null;
              room.fiveByFifteenColumns = null;
              room.fiveByFifteenPlaylistNames = null;
              room.fiveByFifteenMeta = null;
            }
          }

        } else {
          routineServerLog(
            '🛑 Skipping full card regeneration (mix finalized, cards already exist — same playlists/free-center as prep)',
          );
          // Belt-and-suspenders: repair FREE centers if flag is on but a card was dealt without it.
          if (room.freeSpaceEnabled) {
            for (const [playerId, player] of room.players.entries()) {
              if (
                !player ||
                player.isHost ||
                player.name === 'Display' ||
                isDisplayConnectionPlayer(player)
              ) {
                continue;
              }
              const have = resolveActivePlayerCards(room, player, playerId);
              if (have.length && have.some((c) => !bingoCardHasFreeCenter(c))) {
                storePlayerBingoCards(room, playerId, player, have);
                const fixed = resolveActivePlayerCards(room, player, playerId);
                emitBingoCardsToSocket(playerId, fixed, { isNewCard: false, room });
                void persistPlayerDataCard(room, player, fixed);
              }
            }
          }
          // Host may have changed cards-per-player after finalize — pad/trim to N.
          if (playersNeedBingoCardCountSync(room)) {
            routineServerLog(
              `🃏 Card count sync needed (room max=${maxPlayerBingoCardsForRoom(room)}) before Start Game`,
            );
            await syncPlayerBingoCardCountsToRoomMax(roomId, room);
          } else {
            // Anyone still missing a map entry (joined after finalize with zero cards)
            const playersWithoutCards = [];
            room.players.forEach((player, playerId) => {
              if (
                !player.isHost &&
                player.name !== 'Display' &&
                !isDisplayConnectionPlayer(player) &&
                !resolveActivePlayerCards(room, player, playerId).length
              ) {
                playersWithoutCards.push({ playerId, playerName: player.name });
              }
            });

            if (playersWithoutCards.length > 0) {
              routineServerLog(
                `🎲 Generating cards for ${playersWithoutCards.length} late-joining players:`,
                playersWithoutCards.map((p) => p.playerName),
              );
              for (const { playerId, playerName } of playersWithoutCards) {
                try {
                  const card = await generateBingoCardForPlayer(roomId, playerId);
                  if (card) {
                    routineServerLog(`✅ Generated bingo card for late-joiner: ${playerName}`);
                  }
                } catch (error) {
                  console.error(`❌ Failed to generate card for ${playerName}:`, error);
                }
              }
            }
          }
          // Prep bouncing can leave phones on a prior round's grids while the server already
          // holds the correct prep-dealt cards — always re-push on skip-regen Start Game.
          const resent = reemitAllPlayerBingoCards(room, { isNewCard: false });
          if (resent > 0) {
            routineServerLog(
              `🃏 Re-emitted dealt cards to ${resent} player(s) (skip-regen Start Game sync)`,
            );
          }
        }

        // Re-sync pool after card generation (generateBingoCards may adjust 1×75 / 5×15 layout).
        applyShowPoolOrderToRoom(room, roomId, showDeck);

        const hasFiveBy15Start =
          Array.isArray(room.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5;
        const hasOneBy75Start =
          Array.isArray(room.oneBySeventyFivePool) && room.oneBySeventyFivePool.length > 0;
        if (hasOneBy75Start && !hasFiveBy15Start) {
          room.fiveByFifteenColumnsIds = null;
          room.fiveByFifteenColumns = null;
          room.fiveByFifteenPlaylistNames = null;
          room.fiveByFifteenMeta = null;
        }

        // CRITICAL: Do not auto-force full_card on 1×75 — host round pattern (line / custom /
        // combined / corners) is authoritative for win checks and player “WIN WITH” hints.
        // Legacy behavior stomped set-pattern when start-game omitted `pattern`.

        routineServerLog(
          `🎲 Start-game playback order (${showDeck.length} tracks, ${useLockedPlayOrder ? 'locked at Save round' : 'shuffled now'}) — play 1→${showDeck.length}${useSavedRoundPlayback ? ' [saved round]' : ''}`,
        );

        persistAllDealtCardsRoundToken(room);
        emitPublicDisplayPoolLayout(roomId, room);
        // game-started clears the venue header, then puts this list back.
        // A 1×75 round must have one title here or the bar stays blank.
        if (!fiveByFifteenColumnsMatchCurrentDeck(room)) {
          const existing = sanitizeRoundPlaylistNames(room.currentRoundPlaylistNames).filter((name) =>
            String(name || '').trim(),
          );
          // A blended one-list round keeps every playlist title. A single-playlist
          // round still uses one title so the venue bar does not go blank.
          if (!(existing.length > 1 && room.poolLayout !== 'columns')) {
            const title =
              existing.length === 1
                ? existing[0]
                : oneBy75HeaderName({ ...room, currentRoundPlaylistNames: [] });
            if (title) room.currentRoundPlaylistNames = [title];
          }
        }
        clearProjectorWinnerOverlays(room, roomId);

        const playbackOrderPayload = showDeck.map((s) => ({
          id: s.id,
          name: s.name || '',
          artist: s.artist || '',
          explicit: s.explicit === true,
          youtubeMusic: s.youtubeMusic === true,
            appleMusic: s.appleMusic === true,
          ...durationFieldsFromSong(s),
          sourcePlaylistId: s.sourcePlaylistId != null ? String(s.sourcePlaylistId) : undefined,
          sourcePlaylistName:
            typeof s.sourcePlaylistName === 'string' ? s.sourcePlaylistName : undefined,
          ...(typeof s.originPlaylistName === 'string' && s.originPlaylistName.trim() !== ''
            ? { originPlaylistName: s.originPlaylistName.trim() }
            : {}),
          ...(typeof s.requestedBy === 'string' && s.requestedBy.trim()
            ? { requestedBy: s.requestedBy.trim().slice(0, 200) }
            : {}),
          ...((() => {
            const albumIdRaw =
              s.spotifyContextAlbumId != null
                ? String(s.spotifyContextAlbumId).trim()
                : s.albumId != null
                  ? String(s.albumId).trim()
                  : '';
            const albumId = /^[A-Za-z0-9]{22}$/.test(albumIdRaw) ? albumIdRaw : '';
            const ctxPlRaw =
              s.spotifyContextPlaylistId != null ? String(s.spotifyContextPlaylistId).trim() : '';
            const spotifyContextPlaylistId = /^[A-Za-z0-9]{22}$/.test(ctxPlRaw) ? ctxPlRaw : '';
            return {
              ...(albumId ? { albumId, spotifyContextAlbumId: albumId } : {}),
              ...(spotifyContextPlaylistId ? { spotifyContextPlaylistId } : {}),
            };
          })()),
        }));

        const roundStartCountdownEndsAt = beginRoundStartCountdown(room);
        io.to(roomId).emit('game-started', {
          roomId,
          snippetLength,
          deviceId,
          roundStartCountdownEndsAt,
          ...patternMetaForClient(room),
          // playbackOrder omitted from room broadcast — host gets it via finalized-order
          currentRoundName: room.currentRoundName || null,
          currentRoundPrize: room.currentRoundPrize || null,
          currentRoundPlaylistNames: authoritativeRoundPlaylistNames(room),
          poolLayout: publicHeaderLayout(room),
          showNightBoard: false,
          roundWinners: room.roundWinners || [],
          sponsorScreen: sponsorScreenForClient(room),
        });
        if (playbackOrderPayload.length > 0) {
          emitToHostAndDisplays(roomId, room, 'finalized-order', { order: playbackOrderPayload });
        }
        io.to(roomId).emit('sponsor-screen-updated', { sponsorScreen: sponsorScreenForClient(room) });

        routineServerLog('🎵 Starting automatic playback (sequential 1→N through pool)...');
        await startAutomaticPlayback(roomId, playlists, deviceId, showDeck);
        room.needsHostResume = false;
        scheduleLiveRoomSnapshot(roomId);
        
        routineServerLog('✅ Game state set and playback attempt triggered');
      } catch (error) {
        console.error('❌ Error starting game:', error);
        // Start mutates room early (gameState=playing, index/round). Roll back so Retry
        // does not resume a half-started round (e.g. mid-pool index / song 75).
        try {
          if (room && room.gameState === 'playing') {
            room.gameState = 'waiting';
            room.needsHostResume = false;
            room.currentSongIndex = 0;
            callState.resetCalls(room);
          }
        } catch (_) {
          /* ignore rollback errors */
        }
        socket.emit('error', {
          message:
            error && error.message
              ? `Failed to start game: ${String(error.message).slice(0, 160)}`
              : 'Failed to start game',
        });
      }
    } else {
      routineServerLog('❌ Cannot start game: Room not found or not host');
      routineServerLog('🔍 Room details:', room);
      routineServerLog('🔍 Socket details:', { id: socket.id, roomId });
      
      // Try to recreate the room if it doesn't exist
      if (!room) {
        routineServerLog('🔄 Attempting to recreate room:', roomId);
        const newRoom = {
          id: roomId,
          host: socket.id,
          players: new Map(),
          gameState: 'waiting',
          snippetLength: 30,
          winners: [],
          repeatMode: false,
          volume: 100,
          playlistSongs: [],
          currentSongIndex: 0,
          pattern: 'line', // Default pattern
          linesRequired: 1,
          customPattern: undefined, // Will be set when custom pattern is chosen
          customPatternName: '',
          customPatternReverse: false,
          customPatternAllowRotation: false,
          customPatternAllowMirror: false,
          customPatternAnywhere: false,
          patternComposite: undefined,
          letterRevealIntervalSec: DEFAULT_LETTER_REVEAL_INTERVAL_SEC,
          publicDisplayTitleRevealMode: DEFAULT_PUBLIC_DISPLAY_TITLE_REVEAL_MODE,
          publicDisplayLetterRevealToast: true,
          maxPlayerBingoCards: 1,
          maxSongRequestsPerPlayer: DEFAULT_MAX_SONG_REQUESTS_PER_PLAYER,
          manualPlayerExtras: false,
          bingoWinPolicy: 'any_round',
          oneWinPerRound: false,
          songRequests: [],
        };
        rooms.set(roomId, newRoom);
        await hydrateRoomSongRequests(newRoom);
        socket.join(roomId);
        
        // Try starting the game again
        setTimeout(async () => {
          try {
            routineServerLog('🔄 Retrying game start for recreated room:', roomId);
            applyFeatureFlagsForRoundStart(roomId, newRoom);
            newRoom.gameState = 'playing';
            newRoom.snippetLength = snippetLength;
            newRoom.playlists = playlists;
            newRoom.selectedDeviceId = deviceId;
            
            // Emit immediately so UI updates even if playback has issues
            const roundStartCountdownEndsAt = beginRoundStartCountdown(newRoom);
      io.to(roomId).emit('game-started', {
              roomId,
        snippetLength,
              deviceId,
              pattern: room.pattern,
              roundStartCountdownEndsAt,
            });

            if (!newRoom.mixFinalized || !newRoom.bingoCards || newRoom.bingoCards.size === 0) {
              const orderRec =
                newRoom.finalizedSongOrder ||
                (Array.isArray(songList) && songList.length > 0 ? songList : null);
              await generateBingoCards(roomId, playlists, orderRec);
            } else {
              routineServerLog('🛑 Skipping card regeneration after room recreation');
            }
            await startAutomaticPlayback(roomId, playlists, deviceId, songList);
            
            routineServerLog('✅ Game state set and playback attempt triggered after room recreation');
          } catch (error) {
            console.error('❌ Error starting game after room recreation:', error);
            socket.emit('error', { message: 'Failed to start game after room recreation' });
          }
        }, 1000);
      } else {
        socket.emit('error', { message: 'Cannot start game: Room not found or not host' });
      }
    }
  });

  // End current game gracefully (stop timers, optionally pause Spotify, keep cards/history)
  socketGate.on(socket, 'end-game', { hostOnly: true }, async (data) => {
    const { roomId, stopPlayback = true } = data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    if (!participantIdentity.requireHost(socket, room)) return;
    try {
      await finalizeOrgEventForRoom(room);
      stopLiveRoundTimers(roomId, room);
      room.gameState = 'ended';
      if (stopPlayback) {
        await pauseSpotifyForRoom(roomId, room);
      }
      
      // Clean up temporary playlist
      if (room.temporaryPlaylistId) {
        spotifyFor(roomId).deleteTemporaryPlaylist(room.temporaryPlaylistId).catch(err => 
          console.warn('⚠️ Failed to delete temporary playlist:', err)
        );
        room.temporaryPlaylistId = null;
      }
      
      io.to(roomId).emit('game-ended', { roomId });
      await deleteLiveRoomSnapshot(roomId);
      routineServerLog(`🛑 Game ended gracefully for room ${roomId}`);
    } catch (e) {
      console.error('❌ Error ending game:', e?.message || e);
    }
  });

  // Reset room to a fresh waiting state (clears cards, winners, playlist order)
  socketGate.on(socket, 'reset-game', { hostOnly: true }, async (data) => {
    const { roomId, stopPlayback = true } = data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    if (!participantIdentity.requireHost(socket, room)) return;
    try {
      await finalizeOrgEventForRoom(room);
      stopLiveRoundTimers(roomId, room);
      room.gameState = 'waiting';
      if (stopPlayback) {
        await pauseSpotifyForRoom(roomId, room);
      }
      // Reset state but keep players and host
      room.winners = [];
      room.playlistSongs = [];
      room.currentSongIndex = 0;
      callState.resetCalls(room);
      room.bingoVerificationQueue = [];
      room.mixFinalized = false;
      room.finalizedPlaylists = undefined;
      clearPublicDisplaySessionState(room);
      clearRoundScopedRoomState(room, roomId, { resetPlayerCardState: true });
      clearPlayerSessionBingoWins(room);
      io.to(roomId).emit('game-reset', { roomId, clearPool: true });
      io.to(roomId).emit('round-pool-cleared', { roomId });
      // Keep night winners / board visibility alone — host may reveal the list right after
      // reset while prepping the next round. restart-game still clears them explicitly.
      io.to(roomId).emit('game-restarted', {
        roomId,
        clearCard: true,
        message: 'Round cleared — waiting for next start',
        roundWinners: room.roundWinners || [],
      });
      await deleteLiveRoomSnapshot(roomId);
      routineServerLog(`🔁 Game reset for room ${roomId} (full pool/card cache cleared)`);
    } catch (e) {
      console.error('❌ Error resetting game:', e?.message || e);
    }
  });

  // Advanced playback controls
  socket.on('skip-song', async (data) => {
    const { roomId } = data;
    const room = rooms.get(roomId);
    
    if (room && room.host === socket.id) {
      try {
        routineServerLog('⏭️ Skipping to next song in room:', roomId);
        const prevIndex =
          typeof room.currentSongIndex === 'number' ? room.currentSongIndex : -1;
        const prevSong = room.currentSong ? { ...room.currentSong } : null;
        // Clear existing timer and immediately play next song under our control
        clearRoomTimer(roomId);
        await advanceToNextSongInRoom(roomId, room.selectedDeviceId);
        if (prevIndex >= 0 && prevSong?.id) {
          room.lastSkipUndo = {
            previousIndex: prevIndex,
            previousSong: prevSong,
            atMs: Date.now(),
          };
        }
      } catch (error) {
        console.error('❌ Error skipping song:', error);
        socket.emit('error', { message: 'Failed to skip song' });
      }
    }
  });

  socket.on('undo-skip-song', async (data) => {
    const { roomId } = data || {};
    const room = rooms.get(roomId);
    if (!room || room.host !== socket.id) return;
    const undo = room.lastSkipUndo;
    const UNDO_MS = 15000;
    if (!undo || Date.now() - undo.atMs > UNDO_MS) {
      socket.emit('undo-skip-result', { ok: false, error: 'expired' });
      return;
    }
    if (room.gameState !== 'playing' || !room.playlistSongs?.length) {
      socket.emit('undo-skip-result', { ok: false, error: 'not_playing' });
      return;
    }
    try {
      clearRoomTimer(roomId);
      clearPlaybackWatcher(roomId);
      room.currentSongIndex = undo.previousIndex;
      callState.restoreCurrentSong(room, undo.previousSong);
      const dev = room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id || '';
      await playSongAtIndex(roomId, dev, undo.previousIndex);
      room.lastSkipUndo = null;
      socket.emit('undo-skip-result', { ok: true, songIndex: undo.previousIndex });
      routineServerLog(`↩️ Host undid skip in room ${roomId} → index ${undo.previousIndex}`);
    } catch (e) {
      console.error('❌ undo-skip-song:', e?.message || e);
      socket.emit('undo-skip-result', { ok: false, error: 'failed' });
    }
  });

  socket.on('replay-current-snippet', async (data) => {
    const { roomId } = data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    const isHost =
      room.host === socket.id ||
      (room.players.get(socket.id) && room.players.get(socket.id).isHost);
    if (!isHost) {
      socket.emit('replay-snippet-result', { ok: false, error: 'not_host' });
      return;
    }
    try {
      const result = await replayCurrentSnippet(roomId, room.selectedDeviceId);
      socket.emit('replay-snippet-result', result);
      if (result.ok) {
        routineServerLog(`🔁 Host bumped current snippet in room ${roomId} (index ${result.songIndex})`);
      } else {
        routineServerLog(`⚠️ Bump failed in room ${roomId}: ${result.error || 'unknown'}`);
      }
    } catch (e) {
      console.error('❌ replay-current-snippet:', e?.message || e);
      socket.emit('replay-snippet-result', { ok: false, error: 'failed' });
    }
  });

  socket.on('mark-current-song-played', (data) => {
    const { roomId } = data || {};
    const room = rooms.get(roomId);
    if (!room || room.host !== socket.id) return;
    const result = markCurrentSongPlayed(roomId);
    socket.emit('mark-song-played-result', result);
    if (result.ok) {
      routineServerLog(
        `✓ Host marked current song played in room ${roomId}: ${result.songId}${result.added ? '' : ' (already called)'}`,
      );
    }
  });

  socket.on('display-heartbeat', (data) => {
    const { roomId } = data || {};
    const room = rooms.get(roomId);
    if (!room || !room.players.has(socket.id)) return;
    const player = room.players.get(socket.id);
    if (!isDisplayConnectionPlayer(player)) return;
    touchDisplayPresence(room, socket.id);
    emitDisplayPresence(roomId, room);
  });

  socket.on('pause-song', async (data) => {
    const { roomId } = data;
    const room = rooms.get(roomId);
    
    if (room && room.host === socket.id) {
      try {
        const pauseTime = Date.now();
        routineServerLog(`⏸️ PAUSE REQUESTED - Room: ${roomId}, Time: ${pauseTime}`);
        routineServerLog(`⏸️ Current Song: ${room.currentSong?.name} by ${room.currentSong?.artist}`);
        routineServerLog(`⏸️ Game State: ${room.gameState}`);

        // Freeze the clip clock NOW (the moment the host clicked) — the Spotify pause call lands
        // 1–3s later, and resume re-aligns audio to this point so displays and audio stay in sync.
        if (room.snippetPausedElapsedMs == null) {
          room.snippetPausedElapsedMs = snippetElapsedMsForRoom(room);
          room.snippetPausedAtMs = Date.now();
        }

        // Clear the timer when pausing
        clearRoomTimer(roomId);

        if (roomSimulatesSpotifyPlayback(room)) {
          room.gameState = 'paused';
          io.to(roomId).emit('playback-paused');
          routineServerLog('🧪 Simulated pause (no Connect)');
          return;
        }

        const deviceId = room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id;
        if (!deviceId) {
          console.error('❌ No device found for pause');
          socket.emit('error', { message: 'No device available for pause' });
          return;
        }
        // Do not transfer(play=false) before pause — empties Windows Now Playing (Connect rule).

        // If already paused, treat as success
        try {
          const state = await spotifyFor(roomId).getCurrentPlaybackState();
          const isPlaying = !!state?.is_playing;
          if (!isPlaying) {
            routineServerLog('⏸️ Already paused according to playback state — treating as success');
          room.gameState = 'paused';
          io.to(roomId).emit('playback-paused');
            return;
          }
        } catch (_) {}

        // Attempt to pause; add fallbacks for restriction errors
        try {
          await spotifyFor(roomId).pausePlayback(deviceId);
        } catch (pauseErr) {
          const msg = pauseErr?.body?.error?.message || pauseErr?.message || String(pauseErr);
          const status = pauseErr?.body?.error?.status || pauseErr?.statusCode;
          const isRestriction = /Restriction/i.test(msg) || status === 403;
          if (isRestriction) {
            console.warn('⚠️ Pause restricted; attempting device activation then retry');
            try {
              await spotifyFor(roomId).activateDevice(deviceId);
              await new Promise(r => setTimeout(r, 200));
              await spotifyFor(roomId).pausePlayback(deviceId);
            } catch (retryErr) {
              console.warn('⚠️ Pause retry failed:', retryErr?.message || retryErr);
              // Don't mute as fallback - let the user handle this manually
              throw retryErr;
            }
        } else {
            throw pauseErr;
        }
        }
        room.gameState = 'paused';
        io.to(roomId).emit('playback-paused');
        routineServerLog('✅ Playback paused successfully');
      } catch (error) {
        const msg = error?.body?.error?.message || error?.message || 'Failed to pause song';
        console.error('❌ Error pausing song:', msg);
        // Pause failed — audio is still running, so unfreeze the clip clock.
        room.snippetPausedElapsedMs = null;
        room.snippetPausedAtMs = null;

        // Provide specific guidance for restriction errors
        if (/restriction/i.test(msg) || error?.body?.error?.status === 403) {
          io.to(roomId).emit('playback-warning', { 
            message: `Pause restricted: ${msg}`,
            type: 'restriction',
            suggestions: [
              'Ensure you have Spotify Premium (required for remote control)',
              'Try using the Spotify app directly to pause',
              'Check if the device allows remote control',
              'Wait a moment and try again'
            ]
          });
        } else {
          io.to(roomId).emit('playback-warning', { message: `Pause problem: ${msg}` });
        }
      }
    }
  });

  socket.on('resume-song', async (data) => {
    const { roomId, resumePosition, auto } = data;
    const room = rooms.get(roomId);
    
    if (room && room.host === socket.id) {
      try {
        // Automatic resync nudges (e.g. socket reconnect) must never override a deliberate
        // host pause — only an explicit host resume (no `auto` flag) lifts it.
        if (
          auto === true &&
          (room.gameState === 'paused' || room.gameState === 'paused_for_verification')
        ) {
          routineServerLog(
            `▶️ Auto resume nudge ignored — playback is paused (${room.gameState}) in room: ${roomId}`,
          );
          return;
        }
        // Transport Resume during bingo pause: clear verification and use the shared resume path
        // (freeze/seek/remaining timer) instead of a bare Spotify resume that often errors mid-race.
        if (auto !== true && room.gameState === 'paused_for_verification') {
          if (Array.isArray(room.bingoVerificationQueue) && room.bingoVerificationQueue.length > 0) {
            socket.emit('error', {
              message: `Finish bingo verification first (${room.bingoVerificationQueue.length} pending).`,
            });
            return;
          }
          routineServerLog('▶️ Transport resume during paused_for_verification — clearing bingo pause');
          resumeGameAfterVerificationQueueEmpty(roomId, room, 'Host resumed after bingo pause');
          return;
        }
        routineServerLog('▶️ Resuming song in room:', roomId);
        room.needsHostResume = false;
        if (room.gameState === 'paused') {
          room.gameState = 'playing';
        }
        if (roomSimulatesSpotifyPlayback(room)) {
          scheduleLiveRoomSnapshot(roomId);
          const remainingSim = Math.max(
            1000,
            (Number(room.snippetLength) || 30) * 1000 -
              (Number(room.snippetPausedElapsedMs) || 0),
          );
          room.snippetPausedElapsedMs = null;
          room.snippetPausedAtMs = null;
          room.songStartAtMs = Date.now() - ((Number(room.snippetLength) || 30) * 1000 - remainingSim);
          startSimpleProgression(roomId, room.selectedDeviceId || '', room.snippetLength);
          io.to(roomId).emit('playback-resumed');
          routineServerLog('🧪 Simulated resume (no Connect)');
          return;
        }
        const deviceId = room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id;
        if (!deviceId) {
          console.error('❌ No device found for resume');
          socket.emit('error', { message: 'No device available for resume' });
          return;
        }
        scheduleLiveRoomSnapshot(roomId);

        // Tab-focus / socket resync often emits resume while Connect is already playing — skip to avoid blips.
        if (resumePosition === undefined && room.snippetPausedElapsedMs == null && room.currentSong?.id) {
          try {
            const spCheck = spotifyFor(roomId);
            const playingNow = await spCheck.getCurrentPlaybackState();
            if (
              playingNow?.is_playing &&
              playingNow?.device?.id === deviceId &&
              playingNow?.item?.id === room.currentSong.id
            ) {
              routineServerLog('▶️ Resume skipped — already playing on target device');
              room.gameState = 'playing';
              return;
            }
          } catch (e) {
            routineServerLog('▶️ Resume pre-check failed, continuing:', e?.message || e);
          }
        }

        // Never transfer(play=false) before resume — that clears Desktop Now Playing and
        // leaves Web Player / Connect in a Restriction-prone empty state. If the locked
        // device isn't active, transfer with play:true (Activate path), then resume/seek.
        try {
          const spResume = spotifyFor(roomId);
          const before = await spResume.getCurrentPlaybackState();
          const activeId = before?.device?.id || null;
          if (activeId && deviceId && activeId !== deviceId) {
            await spResume.transferPlayback(deviceId, true);
          }
        } catch (e) {
          console.warn('⚠️ Transfer before resume failed:', e?.message || e);
        }

          // Server-frozen clip clock beats the client's locally-extrapolated position: the Spotify
          // pause API landed 1–3s after the host clicked, so seek back to the click point.
          const pausedElapsedMs =
            room.snippetPausedElapsedMs != null && Number.isFinite(room.snippetPausedElapsedMs)
              ? Math.max(0, room.snippetPausedElapsedMs)
              : null;
          const seekPositionMs =
            pausedElapsedMs != null
              ? Math.max(0, Number(room.currentSongStartMs) || 0) + pausedElapsedMs
              : resumePosition;

          if (seekPositionMs !== undefined) {
            routineServerLog(`🎯 Resuming from position: ${seekPositionMs}ms`);
          await spotifyFor(roomId).resumePlayback(deviceId);
          await spotifyFor(roomId).seekToPosition(seekPositionMs, deviceId);
            routineServerLog(`✅ Resumed and seeked to position: ${seekPositionMs}ms`);
          } else {
          await spotifyFor(roomId).resumePlayback(deviceId);
            routineServerLog('✅ Playback resumed successfully');
          }
          
          room.gameState = 'playing';
          // Re-anchor the clip clock so elapsed/remaining math excludes the pause duration.
          if (pausedElapsedMs != null) {
            room.songStartAtMs = Date.now() - pausedElapsedMs;
            room.snippetPausedElapsedMs = null;
            room.snippetPausedAtMs = null;
          }
          io.to(roomId).emit('playback-resumed', {
            snippetElapsedMs: snippetElapsedMsForRoom(room),
            snippetLength: room.snippetLength || 30,
          });
          
          // Calculate remaining time and set timer
          if (room.snippetLength) {
            const elapsedForTimer =
              pausedElapsedMs != null ? pausedElapsedMs : resumePosition || 0;
            const remainingTime = room.snippetLength * 1000 - elapsedForTimer;
            const advanceAfterResume = room.simpleProgressionActive
              ? playNextSongSimple
              : playNextSong;
            if (remainingTime > 0) {
              setRoomTimer(roomId, async () => {
                advanceAfterResume(roomId, room.selectedDeviceId);
              }, remainingTime);
            } else {
              advanceAfterResume(roomId, room.selectedDeviceId);
            }
        }
      } catch (error) {
        const msg = error?.body?.error?.message || error?.message || 'Failed to resume song';
        console.error('❌ Error resuming song:', msg);
        
        // Provide specific guidance for restriction errors
        if (/restriction/i.test(msg) || error?.body?.error?.status === 403) {
          io.to(roomId).emit('playback-warning', { 
            message: `Resume restricted: ${msg}`,
            type: 'restriction',
            suggestions: [
              'Ensure you have Spotify Premium (required for remote control)',
              'Try using the Spotify app directly to resume',
              'Check if the device allows remote control',
              'Wait a moment and try again'
            ]
          });
        } else {
          socket.emit('error', { message: `Failed to resume song: ${msg}` });
        }
      }
    }
  });

  socket.on('previous-song', async (data) => {
    const { roomId, currentPosition = 0 } = data;
    const room = rooms.get(roomId);
    
    if (room && room.host === socket.id) {
      try {
        routineServerLog(`⏮️ Previous button clicked at position: ${currentPosition}ms in room:`, roomId);
        
        // Clear existing timer
        clearRoomTimer(roomId);
        
        // If we're in the first second of the song, go to previous song
        // Otherwise, restart the current song from the beginning
        if (currentPosition <= 1000) {
          routineServerLog('📍 Position ≤ 1 second, going to previous song');
          if (room.playlistSongs && room.currentSongIndex > 0) {
            room.currentSongIndex = room.currentSongIndex - 1;
          } else if (room.playlistSongs) {
            room.currentSongIndex = room.playlistSongs.length - 1;
          }
        } else {
          routineServerLog('📍 Position > 1 second, restarting current song');
          // Keep the same song index, just restart it
        }
        
        // Use the new function to play the song at the current index without incrementing
        await playSongAtIndex(roomId, room.selectedDeviceId, room.currentSongIndex);
      } catch (error) {
        console.error('❌ Error playing previous song:', error);
        socket.emit('error', { message: 'Failed to play previous song' });
      }
    }
  });

  socket.on('shuffle-playlist', async (data) => {
    const { roomId } = data;
    const room = rooms.get(roomId);
    
    if (room && room.host === socket.id) {
      try {
        routineServerLog('🔀 Shuffling playlist in room:', roomId);
        if (room.playlistSongs) {
          // Use proper Fisher-Yates shuffle function
          room.playlistSongs = properShuffle(room.playlistSongs);
          room.currentSongIndex = 0;
          routineServerLog('✅ Playlist shuffled successfully with proper Fisher-Yates algorithm');
          io.to(roomId).emit('playlist-shuffled');
        }
      } catch (error) {
        console.error('❌ Error shuffling playlist:', error);
        socket.emit('error', { message: 'Failed to shuffle playlist' });
      }
    }
  });

  socket.on('toggle-repeat', async (data) => {
    const { roomId } = data;
    const room = rooms.get(roomId);
    
    if (room && room.host === socket.id) {
      try {
        room.repeatMode = !room.repeatMode;
        routineServerLog(`🔁 Repeat mode ${room.repeatMode ? 'enabled' : 'disabled'} in room:`, roomId);
        io.to(roomId).emit('repeat-toggled', { repeatMode: room.repeatMode });
      } catch (error) {
        console.error('❌ Error toggling repeat:', error);
        socket.emit('error', { message: 'Failed to toggle repeat' });
      }
    }
  });

  // Host-triggered staged call reveal (separate from playback)
  socket.on('reveal-call', (data = {}) => {
    try {
      const { roomId, revealToDisplay = true, revealToPlayers = false, hint = 'full' } = data;
      const room = rooms.get(roomId);
      if (!room) {
        console.warn(`⚠️ Reveal-call: Room ${roomId} not found`);
        return;
      }
      // Only host can reveal
      const isCurrentHost = room && (room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost));
      if (!isCurrentHost) {
        console.warn(`⚠️ Reveal-call: Socket ${socket.id} is not the host for room ${roomId}`);
        return;
      }
      // Allow reveals even when game is paused for verification - use currentSong or last played song
      let song = room.currentSong;
      
      // Fallback strategies if currentSong is null:
      // 1. If we have played songs (calledSongIds), use the last one from playlistSongs
      // 2. If currentSongIndex is valid, use that song from playlistSongs
      // 3. If no songs have played yet, use the first song from playlistSongs (for reveals before game starts)
      if (!song && room.playlistSongs && room.playlistSongs.length > 0) {
        // Try to find last played song from calledSongIds
        if (room.calledSongIds && room.calledSongIds.length > 0) {
          const lastPlayedId = room.calledSongIds[room.calledSongIds.length - 1];
          song = room.playlistSongs.find(s => s.id === lastPlayedId);
          if (song) {
            routineServerLog(`📣 Reveal-call: Using last played song as fallback: "${song.name}"`);
          }
        }
        
        // If still no song, try using currentSongIndex
        if (!song && room.currentSongIndex !== undefined && room.currentSongIndex >= 0) {
          const index = Math.min(room.currentSongIndex, room.playlistSongs.length - 1);
          song = room.playlistSongs[index];
          if (song) {
            routineServerLog(`📣 Reveal-call: Using song at currentSongIndex ${index} as fallback: "${song.name}"`);
          }
        }
        
        // Last resort: use first song in playlist (for reveals before any songs have played)
        if (!song) {
          song = room.playlistSongs[0];
          if (song) {
            routineServerLog(`📣 Reveal-call: Using first song in playlist as fallback: "${song.name}"`);
          }
        }
      }
      
      if (!song) {
        console.warn(`⚠️ Reveal-call: No song available in room ${roomId}. GameState: ${room.gameState}, CurrentSongIndex: ${room.currentSongIndex}, PlaylistSongs: ${room.playlistSongs?.length || 0}, CalledSongIds: ${room.calledSongIds?.length || 0}`);
        return;
      }
      routineServerLog(`📣 Reveal-call: Revealing ${hint} for song "${song.name}" by ${song.artist} in room ${roomId}`);
      // Build payload according to hint level
      let payload = {
        roomId,
        songId: song.id,
        snippetLength: room.snippetLength,
        revealToDisplay: !!revealToDisplay,
        revealToPlayers: !!revealToPlayers,
        hint
      };
      if (hint === 'artist') {
        payload = { ...payload, artistName: cleanArtistName(song.artist || '') };
      } else if (hint === 'title') {
        payload = { ...payload, songName: song.name };
      } else {
        payload = {
          ...payload,
          songName: song.name,
          artistName: cleanArtistName(song.artist || ''),
        };
      }
      // Call identity: host/display always; players only when host opts in (revealToPlayers).
      if (payload.revealToPlayers) {
        io.to(roomId).emit('call-revealed', payload);
      } else {
        emitToHostAndDisplays(roomId, room, 'call-revealed', payload);
      }
      if (VERBOSE) routineServerLog('📣 Call revealed:', payload);
    } catch (e) {
      console.error('❌ Error revealing call:', e?.message || e);
    }
  });

  // Host-triggered hard refresh/reset for all clients in room
  socket.on('force-refresh', (data = {}) => {
    try {
      const { roomId, reason = 'host-request' } = data;
      const room = rooms.get(roomId);
      if (!room) return;
      const isCurrentHost = room && (room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost));
      if (!isCurrentHost) return;
      const ts = Date.now();
      io.to(roomId).emit('force-refresh', { ts, reason });
      if (VERBOSE) routineServerLog(`🔁 Force refresh broadcast to room ${roomId} (reason=${reason})`);
    } catch (e) {
      console.error('❌ Error forcing refresh:', e?.message || e);
    }
  });

  socket.on('set-volume', async (data) => {
    const { roomId, volume } = data;
    const room = rooms.get(roomId);
    
    if (room && room.host === socket.id) {
      try {
        routineServerLog(`🔊 Setting volume to ${volume}% in room:`, roomId);
        // TODO: Implement volume control via Spotify API
        room.volume = volume;
        io.to(roomId).emit('volume-changed', { volume });
      } catch (error) {
        console.error('❌ Error setting volume:', error);
        socket.emit('error', { message: 'Failed to set volume' });
      }
    }
  });

  socket.on('seek-song', async (data) => {
    const { roomId, position } = data;
    const room = rooms.get(roomId);
    
    if (room && room.host === socket.id) {
      try {
        routineServerLog(`⏱️ Seeking to position ${position}ms in room:`, roomId);
        // TODO: Implement seek via Spotify API
        io.to(roomId).emit('song-seeked', { position });
      } catch (error) {
        console.error('❌ Error seeking song:', error);
        socket.emit('error', { message: 'Failed to seek song' });
      }
    }
  });

  // Play song
  socket.on('play-song', (data) => {
    const { roomId, songId, songName, artistName } = data;
    const room = rooms.get(roomId);
    
    if (room && room.host === socket.id) {
      const fromPool = room.playlistSongs?.find((s) => s.id === songId);
      const poolIndex = Array.isArray(room.playlistSongs)
        ? room.playlistSongs.findIndex((s) => s.id === songId)
        : -1;
      callState.setCurrentSong(room, {
        id: songId,
        name: songName,
        artist: artistName,
        explicit: fromPool?.explicit === true,
      });
      if (poolIndex >= 0) {
        room.currentSongIndex = poolIndex;
      }
      room.currentSongStartMs = 0;
      room.songStartAtMs = Date.now();

      emitSongPlayingToRoom(
        roomId,
        room,
        fromPool || room.currentSong,
        poolIndex >= 0 ? poolIndex : room.currentSongIndex,
      );
      
      // Send real-time player card updates to host
      sendPlayerCardUpdates(roomId, true); // Immediate update on game start
    }
  });

  // Mark bingo square
  // Option B: mark-square is telemetry for host live cards — claim authority is phone markedPositions.
  // Prefer absolute `marked` from the phone so FREE / mid-game free-space can't invert vs toggle.
  socketGate.on(socket, 'mark-square', { rate: playerSocketRate }, (data) => {
    const { roomId, songId, position, cardId, marked: markedRaw } = data || {};
    const room = rooms.get(roomId);
    
    if (room) {
      const player = room.players.get(socket.id);
      const cards = resolveActivePlayerCards(room, player, socket.id);
      const roomCard =
        playerBingoCards.findBingoCardInList(cards, cardId) ||
        playerBingoCards.findBingoCardInList(room.bingoCards?.get(socket.id), cardId) ||
        player?.bingoCard ||
        null;
      if (player && roomCard) {
        const card = roomCard;
        player.bingoCard = card;
        storePlayerBingoCards(
          room,
          socket.id,
          player,
          cards.length ? cards : [card],
          card.cardId || null,
        );
        const square = card.squares.find(s => s.position === position);
        const isFree = square && (square.isFreeSpace || square.songId === FREE_SPACE_SONG_ID);
        // FREE is clickable for fun; still counts as marked for bingo validation.
        // Accept FREE by position even if phone still has a pre–free-space songId.
        if (square && (isFree || square.songId === songId || songId === FREE_SPACE_SONG_ID)) {
          const prevMarked = !!square.marked;
          if (typeof markedRaw === 'boolean') {
            square.marked = markedRaw;
          } else {
            // Legacy clients that only toggle
            square.marked = !square.marked;
          }
          if (isFree || songId === FREE_SPACE_SONG_ID) {
            square.isFreeSpace = true;
            square.songId = FREE_SPACE_SONG_ID;
          }

          // Ack for legacy clients; modern PlayerView ignores this (phone owns marks).
          socket.emit('mark-confirmed', {
            position,
            songId: isFree || songId === FREE_SPACE_SONG_ID ? FREE_SPACE_SONG_ID : songId,
            marked: square.marked,
            cardId: card.cardId || card.id,
          });
          
          // Host live cards (throttled batch path still applies via sendPlayerCardUpdates)
          sendPlayerCardUpdates(roomId, true);
          void persistPlayerDataCard(room, player, cards.length ? cards : [card]);
          // Fun FREE taps shouldn't inflate mark stats; only count newly marked non-free squares
          if (
            !isFree &&
            songId !== FREE_SPACE_SONG_ID &&
            square.marked &&
            !prevMarked &&
            player.playerUserId != null
          ) {
            void playerAccountsStore
              .recordMark(db, player.playerUserId, playerStatsContext(room, player), 1)
              .then((rows) => {
                if (rows) player.achievements = playerAchievements.compactPublicRows(rows);
              })
              .catch((e) => console.warn('recordMark achievements:', e?.message || e));
          }
          
          // Hint only — win claims use player-bingo + markedPositions (Option B)
          const validationResult = validateBingoForPattern(card, room);
          if (validationResult.valid && !player.patternComplete) {
            player.patternComplete = true; // Use separate flag for pattern completion
            routineServerLog(`🎯 Player ${player.name} completed bingo pattern but hasn't called it yet`);
            
            // Send notification to player that they can call bingo
            socket.emit('pattern-complete', {
              message: 'You have a bingo pattern! Hold the BINGO button to call it.',
              hasPattern: true
            });
          } else if (!validationResult.valid && player.patternComplete) {
            // Reset only if none of the player's cards still complete the pattern
            const stillComplete = (cards.length ? cards : [card]).some(
              (c) => validateBingoForPattern(c, room).valid,
            );
            if (!stillComplete) {
              player.patternComplete = false;
              routineServerLog(`🎯 Player ${player.name} no longer has a valid bingo pattern`);
              socket.emit('pattern-complete', {
                message: '',
                hasPattern: false
              });
            }
          }
        }
      }
    }
  });

  // Display control events
  socket.on('display-show-splash', (data) => {
    const { roomId } = data;
    if (roomId && rooms.has(roomId)) {
      io.to(roomId).emit('display-show-splash');
      routineServerLog(`🎬 Splash screen shown for room ${roomId}`);
    }
  });

  socket.on('display-show-call-list', (data) => {
    const { roomId } = data;
    if (roomId && rooms.has(roomId)) {
      // Hide all overlay screens to show main display (which is the call list)
      io.to(roomId).emit('display-hide-splash');
      routineServerLog(`🎵 Main display (call list) shown for room ${roomId}`);
    }
  });

  /** Host "Set round" (pre-start): re-broadcast the finalized pool layout (column headers /
   *  call grid) and drop the splash so the projector shows the real call list — with this
   *  round's playlists as column names — before any music plays. */
  socket.on('display-set-round', (data) => {
    const { roomId } = data || {};
    if (!roomId || !rooms.has(roomId)) return;
    const room = rooms.get(roomId);
    clearProjectorWinnerOverlays(room, roomId);
    emitPublicDisplayPoolLayout(roomId, room);
    io.to(roomId).emit('display-hide-splash');
    routineServerLog(`🎬 Set round: call list shown on display for room ${roomId}`);
  });

  socket.on('display-reset-letters', (data) => {
    const { roomId } = data;
    const room = rooms.get(roomId);
    if (!room) return;
    
    // Only host can reset letters
    const isCurrentHost = room && (room.host === socket.id || (room.players.get(socket.id) && room.players.get(socket.id).isHost));
    if (!isCurrentHost) return;
    
    routineServerLog(`🔤 Letter reset requested for public display in room ${roomId}`);
    clearPublicDisplayRevealState(room);
    io.to(roomId).emit('display-reset-letters');
    io.to(roomId).emit('display-reveal-state', publicDisplayRevealStateForClient(room));
  });

  socket.on('display-reveal-state-update', (data = {}) => {
    try {
      const { roomId, revealSequence, songBaselines, carouselIndex } = data;
      if (!roomId) return;
      const room = rooms.get(roomId);
      if (!room || !room.players.has(socket.id)) return;

      const state = ensurePublicDisplayRevealState(room);
      const clientEpoch =
        typeof data.seqEpoch === 'number' && Number.isFinite(data.seqEpoch)
          ? Math.max(0, Math.floor(data.seqEpoch))
          : null;
      // Lagging projector from before an intentional clear must not restore old letters.
      // forceClear is always allowed (may race with server-side clear that already bumped epoch).
      const staleEpoch =
        data.forceClear !== true && clientEpoch != null && clientEpoch < state.seqEpoch;

      if (Array.isArray(revealSequence) && !staleEpoch) {
        const filtered = revealSequence
          .filter((ch) => typeof ch === 'string' && /^[A-Z0-9]$/.test(ch))
          .slice(0, 8000);
        if (data.forceClear === true) {
          state.seqEpoch = Math.max(state.seqEpoch || 0, clientEpoch || 0) + 1;
          state.revealSequence = filtered;
        } else if (
          filtered.length > state.revealSequence.length &&
          revealSequenceExtends(state.revealSequence, filtered)
        ) {
          // Dual-display last-write-wins used to accept shorter/equal sequences and blank letters.
          state.revealSequence = filtered;
        }
        // Shorter, equal-length, or divergent: ignore (keep longer authoritative log).
      }
      if (songBaselines && typeof songBaselines === 'object' && !staleEpoch) {
        const nextBaselines = {};
        for (const [songId, baseline] of Object.entries(songBaselines)) {
          if (typeof songId === 'string' && typeof baseline === 'number' && Number.isFinite(baseline)) {
            nextBaselines[songId] = Math.max(0, Math.floor(baseline));
          }
        }
        if (data.forceClear === true) {
          state.songBaselines = nextBaselines;
        } else if (Object.keys(nextBaselines).length > 0) {
          state.songBaselines = mergeSongBaselinesPreferLower(
            state.songBaselines,
            nextBaselines,
            data.raiseBaselineIds,
          );
        }
      }
      if (typeof carouselIndex === 'number' && Number.isFinite(carouselIndex) && !staleEpoch) {
        // Never regress carousel from a lagging display — except intentional 1×75 forward-loop wrap.
        const nextIdx = Math.max(0, Math.floor(carouselIndex));
        if (data.forceClear === true || data.carouselWrap === true || nextIdx >= state.carouselIndex) {
          state.carouselIndex = nextIdx;
        }
      }
      state.updatedAt = Date.now();
      io.to(roomId).emit('display-reveal-state', publicDisplayRevealStateForClient(room));
    } catch (e) {
      console.error('display-reveal-state-update:', e?.message || e);
    }
  });

  // Song display aliases (per organization, persisted in song_display_aliases).
  socket.on('set-song-alias', async (data) => {
    try {
      const { roomId: roomIdHint, songId, title, artist } = data || {};
      const t = title != null ? String(title).trim() : '';
      const a = artist != null ? String(artist).trim() : '';
      if (!songId || !t || !a) return;
      const located = findRoomForHostSocket(socket, roomIdHint);
      if (!located) return;
      const { room } = located;
      const orgId = await ensureRoomDbOrganizationId(room, socket);
      if (orgId == null || !db) {
        socket.emit('song-alias-error', {
          message:
            'Assign this host to an organization in Admin (and set DATABASE_URL) to save track aliases.',
        });
        return;
      }
      await songAliasesStore.upsertAlias(db, orgId, songId, t, a);
      setSongAliasInOrgCache(orgId, songId, t, a);
      patchSongAliasOnAllCards(orgId, songId, t, a);
      routineServerLog(`✏️ Song alias (org ${orgId}) for ${songId}: "${t}" — ${a}`);
      emitSongAliasEventToOrg(orgId, 'song-alias-updated', { songId, title: t, artist: a });
    } catch (e) {
      console.error('set-song-alias:', e?.message || e);
      socket.emit('song-alias-error', { message: e?.message || 'Failed to save alias' });
    }
  });

  socket.on('clear-song-alias', async (data) => {
    try {
      const { roomId: roomIdHint, songId } = data || {};
      if (!songId) return;
      const located = findRoomForHostSocket(socket, roomIdHint);
      if (!located) return;
      const { room } = located;
      const orgId = await ensureRoomDbOrganizationId(room, socket);
      if (orgId == null || !db) {
        socket.emit('song-alias-error', {
          message: 'Assign this host to an organization in Admin to manage track aliases.',
        });
        return;
      }
      await songAliasesStore.deleteAlias(db, orgId, songId);
      deleteSongAliasFromOrgCache(orgId, songId);
      clearSongAliasOnAllCards(orgId, songId);
      routineServerLog(`✏️ Song alias cleared (org ${orgId}) for ${songId}`);
      emitSongAliasEventToOrg(orgId, 'song-alias-cleared', { songId });
    } catch (e) {
      console.error('clear-song-alias:', e?.message || e);
      socket.emit('song-alias-error', { message: e?.message || 'Failed to clear alias' });
    }
  });

  socket.on('get-all-song-aliases', async (data) => {
    try {
      const roomIdHint = data && typeof data === 'object' ? data.roomId : undefined;
      const located = findRoomForHostSocket(socket, roomIdHint);
      if (!located) {
        socket.emit('all-song-aliases-response', {});
        return;
      }
      await pushSongAliasesToHostSocket(socket, located.room);
    } catch (e) {
      console.error('get-all-song-aliases:', e?.message || e);
      socket.emit('all-song-aliases-response', {});
    }
  });


  // Handle disconnection
  socket.on('disconnect', () => {
    routineServerLog(`User disconnected: ${socket.id}`);
    
    // Find and remove player from all rooms
    for (const [roomId, room] of rooms.entries()) {
      if (room.players.has(socket.id)) {
        const player = room.players.get(socket.id);
        if (player?.participantId) {
          participantIdentity.unbindParticipantSocket(room, player.participantId, socket.id);
        }
        room.players.delete(socket.id);
        
        routineServerLog(`Player ${player.name} left room ${roomId}`);

        if (isDisplayConnectionPlayer(player)) {
          clearDisplayPresenceIfSocket(room, socket.id);
          if (rooms.has(roomId)) emitDisplayPresence(roomId, room);
        }
        
        // If the host disconnected, promote another HOST-role socket only — never the TV Display client.
        // Keep hostParticipantId so the same host can reclaim on reconnect.
        if (room.host === socket.id) {
          if (room.players.size > 0) {
            const nmLower = (n) => String(n || '').trim().toLowerCase();
            const candidates = Array.from(room.players.values()).filter(
              (p) =>
                p &&
                p.isHost === true &&
                nmLower(p.name) !== 'display'
            );
            if (candidates.length > 0) {
              const newHost = candidates[0];
              participantIdentity.setHostBinding(room, {
                participantId: newHost.participantId || room.hostParticipantId,
                socketId: newHost.id,
                clientId: newHost.clientId || room.hostClientId || undefined,
              });
              routineServerLog(`Assigned ${newHost.name} as new host for room ${roomId}`);
            } else {
              scheduleHostReclaimGrace(roomId, socket.id);
              routineServerLog(
                `Host disconnected from room ${roomId}; keeping the host seat for ${HOST_RECLAIM_GRACE_MS / 1000}s (players unchanged)`,
              );
              // Practice players have no socket, so they must not keep an empty
              // setup room in memory after the host is gone.
              if (
                !virtualPlayers.roomHasSeatedHumans(room) &&
                !shouldRetainRoomAfterHostDisconnect(room)
              ) {
                scheduleRoomCleanupAfterHostDisconnect(roomId);
              }
            }
          } else {
            room.host = null;
            if (shouldRetainRoomAfterHostDisconnect(room)) {
              routineServerLog(
                `Host disconnected from room ${roomId}; retaining live session in memory until host reconnects (state=${room.gameState})`,
              );
            } else {
              // Setup-state room: keep it through refreshes/OAuth redirects; delete only if the host never returns.
              scheduleRoomCleanupAfterHostDisconnect(roomId);
            }
          }
        }

        if (!rooms.has(roomId)) break;

        // Host + projector only — no player-phone roster fan-out
        emitToHostAndDisplays(roomId, room, 'player-left', {
          playerId: socket.id,
          playerName: player.name,
          playerCount: getNonHostPlayerCount(room)
        });
        emitRoomPlayersRosterToHosts(roomId, room);

        break; // Player can only be in one room
      }
    }
  });
});

// Helper functions

// properShuffle / FREE_SPACE / mark helpers → server/game/{shuffle,markedSquare}.js

/** Synthetic playlist id for saved-round 1×75 card pool — never call Spotify /items with this. */
const SAVED_ROUND_SNAP_PLAYLIST_ID = '__saved_round_snap__';

function isInternalPlaylistId(id) {
  const s = String(id || '').trim();
  return s.length > 4 && s.startsWith('__') && s.endsWith('__');
}

/** Real Spotify playlist id on a deck song — used as context_uri so Windows Connect binds (URI-only often clears Now Playing). */
function songSpotifyContextPlaylistId(song) {
  if (!song || song.youtubeMusic === true || song.appleMusic === true) return null;
  // A confirmed clean edit is a different track and is usually not in the source playlist.
  // Album context is the playback path that can start that recording. URI-only play is not.
  if (song.cleanEditPlayback === 'album') return null;
  // Prefer explicit context (meta-rounds keep sourcePlaylistId as __requests__/__leftovers__).
  for (const key of ['spotifyContextPlaylistId', 'sourcePlaylistId']) {
    const id = song[key] != null ? String(song[key]).trim() : '';
    if (!id || isInternalPlaylistId(id)) continue;
    if (/^[A-Za-z0-9]{22}$/.test(id)) return id;
  }
  return null;
}

/** Album id fallback for Requests (and any track without a real playlist context). */
function songSpotifyContextAlbumId(song) {
  if (!song || song.youtubeMusic === true || song.appleMusic === true) return null;
  for (const key of ['spotifyContextAlbumId', 'albumId']) {
    const id = song[key] != null ? String(song[key]).trim() : '';
    if (!id || isInternalPlaylistId(id)) continue;
    if (/^[A-Za-z0-9]{22}$/.test(id)) return id;
  }
  return null;
}

function songSpotifyPlaybackContextOptions(song) {
  return {
    contextPlaylistId: songSpotifyContextPlaylistId(song),
    contextAlbumId: songSpotifyContextAlbumId(song),
  };
}

/** Context plus the title/artist Tempo asked for, so a remaster with a different Spotify id still counts. */
function songSpotifyPlaybackOptions(song, extra = {}) {
  return {
    ...songSpotifyPlaybackContextOptions(song),
    expectedSong: {
      name: song?.spotifyTrackName || song?.name || song?.customSongName || '',
      artist: song?.spotifyTrackArtist || song?.artist || song?.artistName || '',
    },
    ...extra,
  };
}

function makeFreeSpaceSquare() {
  return {
    position: '2-2',
    songId: FREE_SPACE_SONG_ID,
    songName: 'FREE',
    customSongName: 'FREE',
    artistName: '',
    marked: true,
    isFreeSpace: true,
  };
}

function bingoCardHasFreeCenter(card) {
  const sq = card?.squares?.find((s) => s && s.position === '2-2');
  return !!(sq && (sq.isFreeSpace || sq.songId === FREE_SPACE_SONG_ID));
}

/**
 * Room flag wins when true; otherwise infer from already-dealt cards.
 * Snapshot used to omit freeSpaceEnabled — first cards kept FREE, padded 2nd cards did not.
 */
function resolveRoomUsesFreeSpace(room, existingCards) {
  if (room?.freeSpaceEnabled === true) return true;
  const list = playerBingoCards.asBingoCardList(existingCards);
  if (list.some(bingoCardHasFreeCenter)) {
    if (room) room.freeSpaceEnabled = true;
    return true;
  }
  return !!room?.freeSpaceEnabled;
}

/** Ensure center is FREE when the round uses free space (fixes padded cards dealt without the flag). */
function ensureBingoCardFreeCenter(card) {
  if (!card?.squares?.length || bingoCardHasFreeCenter(card)) return card;
  const squares = card.squares.map((sq) =>
    sq && sq.position === '2-2' ? makeFreeSpaceSquare() : sq,
  );
  return { ...card, squares };
}

/** Leftovers rounds: original playlist name for a third bingo-square line. */
function bingoSquareOriginPlaylistFields(s) {
  const origin =
    typeof s?.originPlaylistName === 'string' ? s.originPlaylistName.trim() : '';
  return origin ? { originPlaylistName: origin } : {};
}

function resetBingoCardMarks(card) {
  if (!card?.squares) return;
  for (const square of card.squares) {
    if (square.isFreeSpace || square.songId === FREE_SPACE_SONG_ID) square.marked = true;
    else square.marked = false;
  }
}

/** Dedupe songs by Spotify track id (order-preserving). */
function dedupeSongsByIdPreserveOrder(arr) {
  const seen = new Set();
  const out = [];
  for (const s of arr) {
    if (s && s.id && !seen.has(s.id)) {
      seen.add(s.id);
      out.push(s);
    }
  }
  return out;
}

/**
 * When the host already fetched tracks client-side, partition finalize songList by sourcePlaylistId
 * so generateBingoCards skips redundant GET /v1/playlists/{id}/items pagination (major 429 source).
 */
function playlistsWithSongsFromHostSongOrder(playlists, songOrder) {
  if (!Array.isArray(playlists) || playlists.length === 0) return null;
  if (!Array.isArray(songOrder) || songOrder.length === 0) return null;
  const byPid = new Map();
  for (const s of songOrder) {
    if (!s || typeof s !== 'object' || !s.id) return null;
    const pid = canonicalPlaylistIdForMatch(s.sourcePlaylistId);
    if (!pid) return null;
    if (!byPid.has(pid)) byPid.set(pid, []);
    byPid.get(pid).push(s);
  }
  const rows = [];
  for (let i = 0; i < playlists.length; i++) {
    const pl = playlists[i];
    const pid = canonicalPlaylistIdForMatch(pl.id);
    const songs = dedupeSongsByIdPreserveOrder(byPid.get(pid) || []);
    rows.push({ ...pl, songs, originalIndex: i });
  }
  if (!rows.every((r) => r.songs.length > 0)) return null;
  return rows;
}

/**
 * Playlists that already carry a non-empty songs[] (e.g. saved-round snapshot on Start Game).
 * Avoids Spotify GET /items for synthetic ids like __saved_round_snap__.
 */
function playlistsWithEmbeddedSongLists(playlists) {
  if (!Array.isArray(playlists) || playlists.length === 0) return null;
  const rows = [];
  for (let i = 0; i < playlists.length; i++) {
    const pl = playlists[i];
    const songs = dedupeSongsByIdPreserveOrder(Array.isArray(pl?.songs) ? pl.songs : []);
    if (songs.length === 0) return null;
    rows.push({ ...pl, songs, originalIndex: i });
  }
  return rows;
}

const {
  assignGloballyUniqueFiveByFifteenColumns,
  flattenFiveByFifteenColumns,
  buildPerListUnique: buildPerListUniqueFromSongOrder,
  trackTitleArtistDedupKey,
} = fiveByFifteenAssign;

function dedupeSongsForOneList(songs) {
  const seenId = new Set();
  const seenSoft = new Set();
  const out = [];
  for (const song of songs || []) {
    if (!song?.id || seenId.has(String(song.id))) continue;
    const soft = trackTitleArtistDedupKey(song);
    if (soft && seenSoft.has(soft)) continue;
    seenId.add(String(song.id));
    if (soft) seenSoft.add(soft);
    out.push(song);
  }
  return out;
}

/**
 * Best Tempo-stored track list for a playlist (own host cache, then fullest org teammate /
 * prep snapshot). Used when live Spotify cannot read a private co-host playlist (403).
 */
async function loadBestCachedPlaylistTracksForRoom(room, playlistId) {
  const pid = String(playlistId || '').trim();
  if (!pid || !room) return [];
  const orgKey = spotifyOrgForRoom(room);
  let best = [];
  let source = null;

  if (orgKey && orgKey !== 'DEFAULT') {
    const own = await loadHostPlaylistTracksCache(orgKey, pid);
    if (own && Array.isArray(own.tracks) && own.tracks.length > best.length) {
      best = own.tracks;
      source = `own_cache:${orgKey}`;
    }
  }

  let tempoOrgId = room.dbOrganizationId != null ? room.dbOrganizationId : null;
  if (tempoOrgId == null && room.ownerUserId != null && db) {
    try {
      tempoOrgId = await songAliasesStore.getOrganizationIdForUserId(db, Number(room.ownerUserId));
      if (tempoOrgId != null) room.dbOrganizationId = tempoOrgId;
    } catch {
      tempoOrgId = null;
    }
  }

  if (tempoOrgId != null) {
    const teammate = await loadOrgTeammatePlaylistTracksCache(
      tempoOrgId,
      pid,
      orgKey && orgKey !== 'DEFAULT' ? orgKey : null,
    );
    if (teammate && Array.isArray(teammate.tracks) && teammate.tracks.length > best.length) {
      best = teammate.tracks;
      source = `teammate_cache:${teammate.sourceOrgKey || 'unknown'}`;
    }
    try {
      const prepSongs = await orgHostSharedAssetsStore.loadOrgPrepPlaylistTracks(db, tempoOrgId, pid);
      if (Array.isArray(prepSongs) && prepSongs.length > best.length) {
        best = prepSongs;
        source = 'org_prep_snapshot';
      }
    } catch (e) {
      console.warn('loadBestCachedPlaylistTracksForRoom prep:', e?.message || e);
    }
  }

  if (best.length > 0 && source) {
    routineServerLog(
      `📋 Cache top-up candidate for ${pid}: ${best.length} tracks (${source})`,
    );
  }
  return Array.isArray(best) ? best : [];
}

/** Top up per-playlist song lists when the host mix has fewer than 15 tagged tracks. */
async function supplementPerListPlaylistsFromSpotify(roomId, perListUnique, playlistsMeta) {
  const room = rooms.get(roomId);
  if (!room || !Array.isArray(perListUnique) || perListUnique.length !== 5) return perListUnique;
  const ytOnly =
    Array.isArray(playlistsMeta) &&
    playlistsMeta.length > 0 &&
    playlistsMeta.every((p) => p?.youtubeMusic === true);
  const appleOnly =
    Array.isArray(playlistsMeta) &&
    playlistsMeta.length > 0 &&
    playlistsMeta.every((p) => p?.appleMusic === true);
  if (ytOnly || appleOnly) return perListUnique;
  const org = spotifyOrgForRoom(room);
  const tokensOk = await multiTenantSpotify.ensureOrgTokensLoaded(org);
  const supplementSlots = columnSlotsForRoom(room);

  for (let i = 0; i < perListUnique.length; i++) {
    if (perListUnique[i].songs.length >= supplementSlots) continue;
    const pl = playlistsMeta[i] || { id: perListUnique[i].id, name: perListUnique[i].name };
    if (isInternalPlaylistId(pl.id)) continue;

    let fetched = [];
    if (tokensOk) {
      try {
        fetched = (await spotifyFor(roomId).getPlaylistTracks(pl.id, pl)) || [];
      } catch (e) {
        console.warn(`supplementPerListPlaylistsFromSpotify("${pl.name}"):`, e?.message || e);
      }
    }

    // Private / unreadable for this host (Car Parts 403): top up from Tempo cache / co-host.
    if (!Array.isArray(fetched) || fetched.length < supplementSlots) {
      const cached = await loadBestCachedPlaylistTracksForRoom(room, pl.id);
      if (cached.length > 0) {
        const tagged = cached.map((t) => ({
          ...t,
          sourcePlaylistId:
            t?.sourcePlaylistId != null && String(t.sourcePlaylistId).trim() !== ''
              ? t.sourcePlaylistId
              : pl.id,
          sourcePlaylistName:
            typeof t?.sourcePlaylistName === 'string' && t.sourcePlaylistName.trim() !== ''
              ? t.sourcePlaylistName
              : pl.name || 'Unknown Playlist',
        }));
        fetched = dedupeSongsByIdPreserveOrder([...(fetched || []), ...tagged]);
      }
    }

    const merged = dedupeSongsByIdPreserveOrder([...perListUnique[i].songs, ...(fetched || [])]);
    if (merged.length > perListUnique[i].songs.length) {
      routineServerLog(
        `📋 Supplemented "${pl.name}": ${perListUnique[i].songs.length} → ${merged.length} tracks for 5×15`,
      );
      perListUnique[i] = { ...perListUnique[i], songs: merged };
    }
  }
  return perListUnique;
}

/** Saved-round Start Game: use real 5 playlists + snapshot only when each playlist has ≥15 snapshot tracks (real sourcePlaylistIds). */
function snapshotSupportsFiveByFifteenStartGame(playlists, savedRoundSongs, slots = 15) {
  if (!Array.isArray(playlists) || playlists.length !== 5) return false;
  if (!Array.isArray(savedRoundSongs) || savedRoundSongs.length === 0) return false;
  const need = Number.isFinite(Number(slots)) ? Math.round(Number(slots)) : 15;
  const rows = playlistsWithSongsFromHostSongOrder(playlists, savedRoundSongs);
  if (!rows) return false;
  return rows.every((r) => Array.isArray(r.songs) && r.songs.length >= need);
}

function ingestSongsIntoIdMap(idToSong, list) {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (!item) continue;
    if (typeof item === 'string') {
      const id = item.trim();
      if (id && !idToSong.has(id)) idToSong.set(id, { id });
      continue;
    }
    if (typeof item === 'object' && item.id) {
      idToSong.set(String(item.id).trim(), item);
    }
  }
}

/** 1×75 playback + host pool list order (tempo shuffle / playlistSongs, not band-layout iteration). */
function playbackSongsFromOneBySeventyFivePool(room, metadataSources = []) {
  const pool = room?.oneBySeventyFivePool;
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const idToSong = new Map();
  ingestSongsIntoIdMap(idToSong, room.finalizedSongOrder);
  ingestSongsIntoIdMap(idToSong, room.finalizedSongs);
  ingestSongsIntoIdMap(idToSong, room.playlistSongs);
  for (const src of metadataSources) ingestSongsIntoIdMap(idToSong, src);
  const playbackIds = getPlaybackSongIdOrder(room);
  const idOrder =
    playbackIds && playbackIds.length > 0
      ? playbackIds
      : pool.map((row) => (row && row.id != null ? String(row.id).trim() : '')).filter(Boolean);
  const ordered = idOrder.map((id) => idToSong.get(id)).filter(Boolean);
  return ordered.length > 0 ? ordered : null;
}

function showDeckFromFinalizedOrder(room, deckSource) {
  const fos = room?.finalizedSongOrder;
  const base = Array.isArray(deckSource) ? deckSource : [];
  const idToSong = new Map();
  for (const s of base) {
    if (s?.id) idToSong.set(String(s.id).trim(), s);
  }
  ingestSongsIntoIdMap(idToSong, room?.finalizedSongs);
  if (!Array.isArray(fos) || fos.length === 0) return [];
  if (typeof fos[0] === 'object') {
    return fos.map((s) => ({ ...s }));
  }
  return fos
    .map((id) => idToSong.get(typeof id === 'string' ? id.trim() : String(id)))
    .filter(Boolean);
}

function playlistNamesForOneBy75Emit(room) {
  if (room?.poolLayout === 'columns') {
    const title = oneBy75HeaderName(room);
    return title ? [title] : [];
  }
  const current = sanitizeRoundPlaylistNames(room?.currentRoundPlaylistNames).filter((name) =>
    String(name || '').trim(),
  );
  if (current.length > 1) return current;
  const lists = Array.isArray(room?.finalizedPlaylists) ? room.finalizedPlaylists : room?.playlists;
  if (Array.isArray(lists) && lists.length > 1) {
    const names = lists
      .map((playlist) => (playlist && typeof playlist.name === 'string' ? playlist.name.trim() : ''))
      .filter(Boolean)
      .slice(0, 12);
    if (names.length > 1) return names;
  }
  const title = oneBy75HeaderName(room);
  return title ? [title] : [];
}

function emitOneBy75Pool(roomId, room) {
  const pool = room?.oneBySeventyFivePool;
  if (!Array.isArray(pool) || pool.length === 0) return;
  const ids = pool.map((s) => s.id).filter(Boolean);
  if (ids.length === 0) return;
  const names = playlistNamesForOneBy75Emit(room);
  // Players only need playlist title(s) for card chrome — not the 75 ids.
  const publicPayload = names.length > 0 ? { names } : {};
  if (Object.keys(publicPayload).length > 0) {
    io.to(roomId).emit('oneby75-pool', publicPayload);
  }
  const staffPayload = { ids };
  if (names.length > 0) staffPayload.names = names;
  emitToHostAndDisplays(roomId, room, 'oneby75-pool', staffPayload);
}

/**
 * Dedupe and cap prep/playback lists to the bingo round size (does not align to a prior pool).
 */
function capShowDeckLength(showDeck, maxTracks) {
  const cap = Number.isFinite(Number(maxTracks)) ? Math.round(Number(maxTracks)) : SHOW_DECK_MAX_TRACKS;
  if (!Array.isArray(showDeck) || showDeck.length === 0) return [];
  let deck = dedupeSongsByIdPreserveOrder(showDeck);
  if (deck.length > cap) {
    routineServerLog(
      `⚠️ Capping playback deck from ${deck.length} to ${cap} tracks (bingo round limit)`,
    );
    deck = deck.slice(0, cap);
  }
  return deck;
}

/**
 * Playback / host pool must match the 75-track bingo pool (cards + projector), not the longer prep list.
 * Only align to oneBySeventyFivePool when alignToPool is true (after generateBingoCards).
 */
function normalizeShowDeckForRoom(room, showDeck, opts = {}) {
  if (!Array.isArray(showDeck) || showDeck.length === 0) return [];
  let deck = dedupeSongsByIdPreserveOrder(showDeck);
  const alignToPool = opts.alignToPool === true;
  const hasFiveBy15 =
    Array.isArray(room?.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5;
  const poolRows = room?.oneBySeventyFivePool;
  const poolIds =
    alignToPool &&
    !hasFiveBy15 &&
    Array.isArray(poolRows) &&
    poolRows.length >= 24 &&
    poolRows.length <= deckCapForRoom(room)
      ? poolRows.map((r) => (r && r.id != null ? String(r.id).trim() : '')).filter(Boolean)
      : null;

  if (poolIds && poolIds.length > 0) {
    const byId = new Map(deck.filter((s) => s && s.id).map((s) => [s.id, s]));
    const aligned = poolIds.map((id) => byId.get(id)).filter(Boolean);
    if (aligned.length === poolIds.length) {
      deck = aligned;
    } else if (aligned.length > 0) {
      routineServerLog(
        `⚠️ Skipping pool align (${aligned.length}/${poolIds.length} tracks matched prep deck) — using capped prep order`,
      );
    }
  }

  const deckCap = deckCapForRoom(room);
  if (deck.length > deckCap) {
    routineServerLog(
      `⚠️ Capping playback deck from ${deck.length} to ${deckCap} tracks (bingo round limit)`,
    );
    deck = deck.slice(0, deckCap);
  }

  return deck;
}

/**
 * Bingo pool #1…N for host + 1×75 display; playback runs this list in order (not re-shuffled per song).
 */
function enrichSongDurationFromRoomMeta(room, song) {
  if (!song || typeof song !== 'object' || !song.id) return song;
  if (pickSongDurationMs(song) != null) return song;
  const meta =
    room?.fiveByFifteenMeta && typeof room.fiveByFifteenMeta === 'object'
      ? room.fiveByFifteenMeta[song.id]
      : null;
  const ms = pickSongDurationMs(meta);
  if (ms == null) return song;
  return { ...song, duration: ms };
}

function applyShowPoolOrderToRoom(room, roomId, showDeck) {
  if (!room || !Array.isArray(showDeck) || showDeck.length === 0) return;
  // The Start Game deck is the round's source of truth. Never reorder it to a stale
  // finalize/card-layout cache; card generation uses the same track set.
  const requestAttr = requestCardPlacement.buildRequestAttributionBySongId(room.songRequests);
  const normalized = normalizeShowDeckForRoom(room, showDeck).map((s) =>
    requestCardPlacement.applyRequestAttributionToSong(
      enrichSongDurationFromRoomMeta(room, s),
      requestAttr,
    ),
  );
  if (normalized.length === 0) return;
  room.finalizedSongOrder = normalized.map((s) => ({ ...s }));
  room.finalizedSongs = normalized.map((s) => ({ ...s }));
  room.playlistSongs = normalized.map((s) => ({ ...s }));
  const n = normalized.length;
  const hasFiveBy15 =
    Array.isArray(room.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5;
  if (n >= 24 && n <= deckCapForRoom(room) && !hasFiveBy15) {
    room.oneBySeventyFivePool = normalized.map((s) => ({ id: s.id }));
    const ids = room.oneBySeventyFivePool.map((r) => r.id).filter(Boolean);
    if (ids.length > 0) {
      emitOneBy75Pool(roomId, room);
      routineServerLog(`📊 oneby75-pool synced to pool positions 1–${ids.length}`);
    }
  }
  emitFinalizedOrderFromRoomState(roomId, room);
}

function songListsContainSameIds(poolSongs, orderedSongs) {
  const pool = dedupeSongsByIdPreserveOrder(poolSongs);
  const ordered = dedupeSongsByIdPreserveOrder(orderedSongs);
  if (pool.length === 0 || ordered.length !== pool.length) return false;
  const poolIds = new Set(pool.map((song) => String(song.id)));
  return ordered.every((song) => poolIds.has(String(song.id)));
}

/** Start Game: preserve a validated saved order, otherwise shuffle the finalized pool once. */
function buildShowPoolDeck(_room, deckSource, lockedPlayOrder) {
  if (!Array.isArray(deckSource) || deckSource.length === 0) return [];
  if (
    Array.isArray(lockedPlayOrder) &&
    lockedPlayOrder.length > 0 &&
    songListsContainSameIds(deckSource, lockedPlayOrder)
  ) {
    return capShowDeckLength(lockedPlayOrder, deckCapForRoom(_room));
  }
  return capShowDeckLength(properShuffle(deckSource), deckCapForRoom(_room));
}

function syncRoomPlaybackOrderAfterStartGame(room, roomId, playbackOrderSongs) {
  applyShowPoolOrderToRoom(room, roomId, playbackOrderSongs);
}

/**
 * Rebuild host/public `finalized-order` payload from room caches (5×15 meta + id order, 1×75 pool, or full objects).
 * Used when replaying to hosts who missed the original emit (refresh, race, skip-refinalize client path).
 */
function finalizedOrderRowPayload(s, idOverride) {
  const id = idOverride != null ? idOverride : s?.id;
  if (id == null || String(id).trim() === '') return null;
  const albumIdRaw =
    s?.spotifyContextAlbumId != null
      ? String(s.spotifyContextAlbumId).trim()
      : s?.albumId != null
        ? String(s.albumId).trim()
        : '';
  const albumId = /^[A-Za-z0-9]{22}$/.test(albumIdRaw) ? albumIdRaw : '';
  const ctxPlRaw =
    s?.spotifyContextPlaylistId != null ? String(s.spotifyContextPlaylistId).trim() : '';
  const spotifyContextPlaylistId = /^[A-Za-z0-9]{22}$/.test(ctxPlRaw) ? ctxPlRaw : '';
  const requestedBy =
    typeof s?.requestedBy === 'string' && s.requestedBy.trim()
      ? s.requestedBy.trim().slice(0, 200)
      : '';
  return {
    id,
    name: s?.name || '',
    artist: s?.artist || '',
    explicit: s?.explicit === true,
    youtubeMusic: s?.youtubeMusic === true,
    appleMusic: s?.appleMusic === true,
    sourcePlaylistId: s?.sourcePlaylistId != null ? String(s.sourcePlaylistId) : undefined,
    sourcePlaylistName: typeof s?.sourcePlaylistName === 'string' ? s.sourcePlaylistName : undefined,
    ...(albumId ? { albumId, spotifyContextAlbumId: albumId } : {}),
    ...(spotifyContextPlaylistId ? { spotifyContextPlaylistId } : {}),
    ...(requestedBy ? { requestedBy } : {}),
    ...durationFieldsFromSong(s),
  };
}

function buildFinalizedOrderPayloadFromRoom(room) {
  if (!room || !room.mixFinalized) return [];

  const fos = room.finalizedSongOrder;
  if (Array.isArray(fos) && fos.length > 0 && typeof fos[0] === 'object') {
    return fos.map((s) => finalizedOrderRowPayload(s)).filter(Boolean);
  }

  if (Array.isArray(room.playlistSongs) && room.playlistSongs.length > 0 && room.gameState === 'playing') {
    return room.playlistSongs.map((s) => finalizedOrderRowPayload(s)).filter(Boolean);
  }
  const meta5 = room.fiveByFifteenMeta;

  if (
    meta5 &&
    typeof meta5 === 'object' &&
    Array.isArray(fos) &&
    fos.length > 0 &&
    typeof fos[0] === 'string'
  ) {
    const order = fos
      .map((id) => {
        const m = meta5[id];
        if (!m) return null;
        return finalizedOrderRowPayload(m, id);
      })
      .filter(Boolean);
    if (order.length > 0) return order;
  }

  const ob75 = room.oneBySeventyFivePool;
  if (Array.isArray(ob75) && ob75.length > 0) {
    const idToSong = new Map();
    const addSong = (s) => {
      if (s && typeof s === 'object' && s.id) idToSong.set(s.id, s);
    };
    if (Array.isArray(room.finalizedSongOrder)) {
      for (const entry of room.finalizedSongOrder) {
        if (typeof entry === 'string') continue;
        addSong(entry);
      }
    }
    if (Array.isArray(room.finalizedSongs)) {
      for (const s of room.finalizedSongs) addSong(s);
    }
    const solePl =
      Array.isArray(room.finalizedPlaylists) && room.finalizedPlaylists.length === 1
        ? room.finalizedPlaylists[0]
        : null;
    const solePlaylistId = solePl != null && solePl.id != null ? String(solePl.id).trim() : '';
    const solePlaylistName = solePl != null && typeof solePl.name === 'string' ? solePl.name : '';

    const playbackIds = getPlaybackSongIdOrder(room);
    const idOrder =
      playbackIds && playbackIds.length > 0
        ? playbackIds
        : ob75.map((row) => (row && row.id != null ? row.id : null)).filter(Boolean);

    return idOrder
      .map((id) => {
        const s = idToSong.get(id) || {};
        const row = finalizedOrderRowPayload(
          {
            ...s,
            sourcePlaylistId:
              s?.sourcePlaylistId != null && String(s.sourcePlaylistId).trim() !== ''
                ? String(s.sourcePlaylistId)
                : solePlaylistId || undefined,
            sourcePlaylistName:
              typeof s?.sourcePlaylistName === 'string' && s.sourcePlaylistName.trim() !== ''
                ? s.sourcePlaylistName
                : solePlaylistName || undefined,
          },
          id,
        );
        return row;
      })
      .filter(Boolean);
  }

  if (Array.isArray(fos) && fos.length > 0 && typeof fos[0] === 'object') {
    return fos.map((s) => finalizedOrderRowPayload(s)).filter(Boolean);
  }

  if (
    Array.isArray(fos) &&
    fos.length > 0 &&
    typeof fos[0] === 'string' &&
    Array.isArray(room.finalizedSongs)
  ) {
    const idToSong = new Map(
      room.finalizedSongs.filter((s) => s && s.id).map((s) => [s.id, s]),
    );
    return fos.map((id) => {
      const s = idToSong.get(id);
      if (!s) return finalizedOrderRowPayload({}, id);
      return finalizedOrderRowPayload(s, id);
    }).filter(Boolean);
  }

  return [];
}

/** Emit exactly one public-display pool: 5×15 columns or 1×75 ids (never both). */
function emitPublicDisplayPoolLayout(roomId, room) {
  clearStaleFiveByFifteenIfDeckMoved(room);
  const hasFiveBy15 =
    Array.isArray(room.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5;
  if (hasFiveBy15) {
    routineServerLog(`📊 Emitting fiveby15-pool (${room.fiveByFifteenColumnsIds.length} columns)`);
    const names = room.fiveByFifteenPlaylistNames || [];
    // Players: column titles only. Host/display: full column ids + track meta.
    io.to(roomId).emit('fiveby15-pool', { names });
    emitToHostAndDisplays(roomId, room, 'fiveby15-pool', {
      columns: room.fiveByFifteenColumnsIds,
      names,
      meta: room.fiveByFifteenMeta || {},
    });
    const idToCol = {};
    room.fiveByFifteenColumnsIds.forEach((colIds, colIdx) => {
      colIds.forEach((id) => {
        idToCol[id] = colIdx;
      });
    });
    emitToHostAndDisplays(roomId, room, 'fiveby15-map', { idToColumn: idToCol });
    return;
  }
  if (room.oneBySeventyFivePool && Array.isArray(room.oneBySeventyFivePool) && room.oneBySeventyFivePool.length > 0) {
    const oneBy75Ids = room.oneBySeventyFivePool.map((s) => s.id).filter(Boolean);
    if (oneBy75Ids.length > 0) {
      routineServerLog(`📊 Emitting oneby75-pool (${oneBy75Ids.length} ids)`);
      emitOneBy75Pool(roomId, room);
    }
  }
}

function emitFinalizedOrderFromRoomState(roomId, room) {
  try {
    const order = buildFinalizedOrderPayloadFromRoom(room);
    if (order.length > 0) {
      emitToHostAndDisplays(roomId, room, 'finalized-order', { order });
      routineServerLog(`📻 finalized-order replay (${order.length} tracks) → host/display ${roomId}`);
      return true;
    }
  } catch (e) {
    console.warn('emitFinalizedOrderFromRoomState:', e?.message || e);
  }
  return false;
}

async function generateBingoCards(roomId, playlists, songOrder = null, options = {}) {
  routineServerLog('🎲 Generating bingo cards for room:', roomId);
  const room = rooms.get(roomId);
  if (!room) {
    routineServerLog('❌ Room not found for bingo card generation');
    return false;
  }

  if (room.ownerUserId == null && room.host) {
    const hs = io.sockets.sockets.get(room.host);
    if (hs && hs.hostUserId != null) {
      room.ownerUserId = hs.hostUserId;
      routineServerLog(`📌 Room ${roomId}: ownerUserId=${room.ownerUserId} (from host socket — Spotify org key)`);
    }
  }
  if (room.dbOrganizationId == null && room.ownerUserId != null && db) {
    const orgId = await songAliasesStore.getOrganizationIdForUserId(db, Number(room.ownerUserId));
    if (orgId != null) {
      room.dbOrganizationId = orgId;
      await ensureSongAliasCacheForOrg(orgId);
    }
  }

  try {
    routineServerLog(`📋 Playlist order received: ${playlists.map((p, i) => `${i + 1}. ${p.name}`).join(', ')}`);

    let playlistsWithSongs = playlistsWithSongsFromHostSongOrder(playlists, songOrder);

    if (!playlistsWithSongs) {
      playlistsWithSongs = playlistsWithEmbeddedSongLists(playlists);
    }

    if (playlistsWithSongs) {
      const trackTotal = playlistsWithSongs.reduce((n, pl) => n + (Array.isArray(pl.songs) ? pl.songs.length : 0), 0);
      routineServerLog(
        `📋 Using host-provided track lists (${trackTotal} songs) — skipping Spotify /items pagination for bingo`
      );
    } else {
      const ytOnly =
        (Array.isArray(playlists) && playlists.length > 0 && playlists.every((p) => p && p.youtubeMusic === true)) ||
        (Array.isArray(songOrder) &&
          songOrder.length > 0 &&
          songOrder.every((s) => s && typeof s === 'object' && s.youtubeMusic === true));
      const appleOnly =
        (Array.isArray(playlists) && playlists.length > 0 && playlists.every((p) => p && p.appleMusic === true)) ||
        (Array.isArray(songOrder) &&
          songOrder.length > 0 &&
          songOrder.every((s) => s && typeof s === 'object' && s.appleMusic === true));

      if (ytOnly) {
        const uid = room.ownerUserId;
        if (uid == null || !youtubeMusic.hasCredentials(uid)) {
          console.error('❌ Cannot generate bingo cards: YouTube Music not connected for this host');
          return false;
        }
        routineServerLog('📋 Fetching songs from playlists via YouTube Data API...');
        playlistsWithSongs = [];
        for (let i = 0; i < playlists.length; i++) {
          const playlist = playlists[i];
          try {
            routineServerLog(`📋 [${i + 1}/${playlists.length}] Fetching YouTube items for playlist: ${playlist.name}`);
            const songs = await youtubeMusic.listPlaylistItems(uid, String(playlist.id), {
              playlistName: playlist.name || '',
            });
            routineServerLog(`✅ Found ${songs.length} videos in playlist: ${playlist.name}`);
            playlistsWithSongs.push({ ...playlist, songs, originalIndex: i });
          } catch (error) {
            console.error(`❌ Error fetching YouTube playlist ${playlist.id}:`, error);
            playlistsWithSongs.push({ ...playlist, songs: [], originalIndex: i });
          }
        }
      } else if (appleOnly) {
        const uid = room.ownerUserId;
        if (uid == null || !appleMusic.hasCredentials(uid)) {
          console.error('❌ Cannot generate bingo cards: Apple Music not connected for this host');
          return false;
        }
        routineServerLog('📋 Fetching songs from playlists via Apple Music API...');
        playlistsWithSongs = [];
        for (let i = 0; i < playlists.length; i++) {
          const playlist = playlists[i];
          try {
            routineServerLog(`📋 [${i + 1}/${playlists.length}] Fetching Apple Music items for playlist: ${playlist.name}`);
            const songs = await appleMusic.listPlaylistItems(uid, String(playlist.id), {
              playlistName: playlist.name || '',
            });
            routineServerLog(`✅ Found ${songs.length} songs in playlist: ${playlist.name}`);
            playlistsWithSongs.push({ ...playlist, songs, originalIndex: i });
          } catch (error) {
            console.error(`❌ Error fetching Apple Music playlist ${playlist.id}:`, error);
            playlistsWithSongs.push({ ...playlist, songs: [], originalIndex: i });
          }
        }
      } else {
        const org = spotifyOrgForRoom(room);
        const tokensOk = await multiTenantSpotify.ensureOrgTokensLoaded(org);
        if (!tokensOk) {
          console.error('❌ Cannot generate bingo cards: Spotify not connected for this host');
          return false;
        }
        routineServerLog('📋 Fetching songs from playlists via Spotify Web API...');
        playlistsWithSongs = [];
        for (let i = 0; i < playlists.length; i++) {
          const playlist = playlists[i];
          if (isInternalPlaylistId(playlist.id)) {
            const embedded = dedupeSongsByIdPreserveOrder(
              Array.isArray(playlist.songs) && playlist.songs.length > 0
                ? playlist.songs
                : Array.isArray(songOrder) && playlists.length === 1
                  ? songOrder
                  : [],
            );
            routineServerLog(
              `📋 Using embedded snapshot for internal playlist "${playlist.name}" (${embedded.length} songs) — skipping Spotify`,
            );
            playlistsWithSongs.push({ ...playlist, songs: embedded, originalIndex: i });
            continue;
          }
          try {
            routineServerLog(`📋 [${i + 1}/${playlists.length}] Fetching songs for playlist: ${playlist.name}`);
            const songs = await spotifyFor(roomId).getPlaylistTracks(playlist.id, playlist);
            routineServerLog(`✅ Found ${songs.length} songs in playlist: ${playlist.name}`);
            playlistsWithSongs.push({ ...playlist, songs, originalIndex: i });
          } catch (error) {
            console.error(`❌ Error fetching songs for playlist ${playlist.id}:`, error);
            playlistsWithSongs.push({ ...playlist, songs: [], originalIndex: i });
          }
        }
      }
    }

    const useFreeSpace = resolveRoomUsesFreeSpace(room, null);
    const songsNeededPerCard = useFreeSpace ? 24 : 25;
    if (useFreeSpace) {
      routineServerLog('🆓 Free space enabled: center square (2-2) is FREE (24 song squares per card)');
    }

    // Helper: dedup by ID preserving order
    const dedup = (arr) => {
      const seen = new Set();
      const out = [];
      for (const s of arr) { if (s && s.id && !seen.has(s.id)) { seen.add(s.id); out.push(s); } }
      return out;
    };

    // Prepare per-playlist unique arrays (dedup within each playlist first)
    let perListUnique = playlistsWithSongs.map((pl) => ({
      id: pl.id,
      name: pl.name,
      songs: dedup(Array.isArray(pl.songs) ? pl.songs : []),
    }));

    const roomForSizes = rooms.get(roomId);
    const wantColumns =
      poolSizeSettings.roundPoolLayout(roomForSizes?.poolLayout, perListUnique.length) === 'columns';
    const columnSlots = columnSlotsForRoom(roomForSizes);
    const listCap = listCapForRoom(roomForSizes);
    const listMin = listMinForRoom(roomForSizes);

    if (wantColumns && perListUnique.length === 5) {
      perListUnique = await supplementPerListPlaylistsFromSpotify(roomId, perListUnique, playlistsWithSongs);
      for (let i = 0; i < 5; i++) {
        if (playlistsWithSongs[i]) playlistsWithSongs[i].songs = perListUnique[i].songs;
      }
    }

    // Column rounds assign globally unique tracks per column. A one-list round keeps every playlist in one pool.
    let perListGloballyUnique = perListUnique;
    if (wantColumns && perListUnique.length === 5) {
      routineServerLog('🔍 Assigning 5×15 columns with cross-playlist deduplication...');
      const assignResult = assignGloballyUniqueFiveByFifteenColumns(
        perListUnique,
        Array.isArray(songOrder) ? songOrder : [],
        columnSlots,
      );
      perListGloballyUnique = assignResult.perListGloballyUnique;
      const warnings = assignResult.warnings;
      if (warnings.length > 0) {
        console.warn('⚠️ Cannot use 5x15 mode due to insufficient unique songs after cross-playlist deduplication:');
        warnings.forEach((warning) => console.warn(`   ${warning}`));
        io.to(roomId).emit('mode-warning', {
          type: 'insufficient-unique-songs-5x15',
          message:
            `Cannot use column mode: some playlists have fewer than ${columnSlots} unique songs after removing songs that appear twice.`,
          details: warnings,
        });
        // Keep deduped column pools — do not revert to perListUnique (that hid shortages and allowed duplicate IDs across columns).
      } else {
        routineServerLog(`✅ Column mode: each playlist has ≥${columnSlots} globally unique tracks.`);
        io.to(roomId).emit('deduplication-success', {
          totalDuplicatesRemoved: 0,
          totalReplacementsAdded: 0,
          playlistDetails: perListGloballyUnique.map((pl) => ({
            name: pl.name,
            originalCount: pl.originalCount,
            finalCount: pl.songs.length,
          })),
        });
      }
    }

    let mode = 'fallback';
    let oneListHave = 0;
    if (!wantColumns) {
      const blended = dedupeSongsForOneList(perListUnique.flatMap((pl) => pl.songs || []));
      oneListHave = blended.length;
      if (blended.length >= listMin) mode = '1x75';
    } else if (
      perListGloballyUnique.length === 5 &&
      perListGloballyUnique.every((pl) => pl.songs.length >= columnSlots)
    ) {
      mode = '5x15';
    }

    const blendNames = (Array.isArray(playlists) ? playlists : [])
      .map((p) => (p && typeof p.name === 'string' ? p.name.replace(/^GoT\s+/i, '').trim() : ''))
      .filter(Boolean);
    const blendLabel = blendNames.length ? blendNames.join(', ') : 'This one-list round';
    const blendVerb = blendNames.length === 1 || blendNames.length === 0 ? 'has' : 'have';
    if ((wantColumns && mode !== '5x15') || (!wantColumns && mode !== '1x75')) {
      const message = wantColumns
        ? `Each column playlist needs ${columnSlots} different songs.`
        : oneListHave < listMin && listMin > 25
          ? `${blendLabel} ${blendVerb} ${oneListHave} different songs. Settings asks for ${listMin}. Uncheck “Require this many” to play this shorter blend, or add songs.`
          : `${blendLabel} ${blendVerb} ${oneListHave} different songs. It needs at least ${listMin}.`;
      console.error(`❌ ${message}`);
      if (roomForSizes) roomForSizes.bingoPoolError = message;
      io.to(roomId).emit('bingo-card-error', {
        message,
        required: wantColumns ? columnSlots * 5 : listMin,
        available: wantColumns ? undefined : oneListHave,
      });
      return false;
    }

    routineServerLog(`🎯 Card generation mode: ${mode}`);

    // Keep 1×75 and 5×15 room caches mutually exclusive. Stale oneBySeventyFivePool caused
    // sync-state to emit oneby75-pool after fiveby15-pool; PublicDisplay clears column layout
    // when handling oneby75-pool — playlists looked "merged" into sequential buckets (YT + Spotify).
    const roomForMode = rooms.get(roomId);
    if (roomForMode) {
      if (mode !== '5x15') {
        roomForMode.fiveByFifteenColumnsIds = null;
        roomForMode.fiveByFifteenColumns = null;
        roomForMode.fiveByFifteenPlaylistNames = null;
        roomForMode.fiveByFifteenMeta = null;
      }
      if (mode !== '1x75') {
        roomForMode.oneBySeventyFivePool = null;
      }
    }

    // If 5x15, compute and broadcast fixed 5 columns × 15 songs for the display
    if (mode === '5x15') {
      try {
        routineServerLog(`🎯 5x15 Mode: Assigning columns based on playlist order:`);
        perListGloballyUnique.forEach((pl, idx) => {
          routineServerLog(`   Column ${idx} (left-to-right position ${idx + 1}): ${pl.name}`);
        });
        
        const fiveCols = [];
        const colNames = [];
        const metaMap = {};
        for (let col = 0; col < 5; col++) {
          // Use the globally deduplicated song pools - order matches input playlist order
          const src = properShuffle(perListGloballyUnique[col].songs).slice(0, columnSlots);
          fiveCols.push(src);
          colNames.push(perListGloballyUnique[col].name || `Column ${col+1}`);
          routineServerLog(`   ✅ Column ${col} assigned to playlist: ${perListGloballyUnique[col].name}`);
          src.forEach(s => {
            if (s && s.id) {
              const plRow = perListGloballyUnique[col];
              metaMap[s.id] = {
                name: s.name,
                artist: s.artist,
                explicit: s.explicit === true,
                youtubeMusic: s.youtubeMusic === true,
            appleMusic: s.appleMusic === true,
                ...durationFieldsFromSong(s),
                sourcePlaylistId:
                  s.sourcePlaylistId != null ? String(s.sourcePlaylistId) : String(plRow?.id ?? ''),
                sourcePlaylistName:
                  typeof s.sourcePlaylistName === 'string'
                    ? s.sourcePlaylistName
                    : typeof plRow?.name === 'string'
                      ? plRow.name
                      : '',
              };
            }
          });
        }
        const roomRef = rooms.get(roomId);
        if (roomRef) {
          roomRef.fiveByFifteenColumnsIds = fiveCols.map(col => col.map(s => s.id));
          roomRef.fiveByFifteenPlaylistNames = colNames;
          syncCurrentRoundPlaylistNamesFromFiveByFifteen(roomRef);
          roomRef.fiveByFifteenMeta = metaMap;
          // Finalize a single global shuffled order of the 75 picks
          const globalOrder = properShuffle(fiveCols.flat().map(s => s.id));
          // Deduplicate IDs to prevent duplicates in output playlist
          roomRef.finalizedSongOrder = [...new Set(globalOrder)];
          routineServerLog(`📊 Final column assignment for display:`);
          colNames.forEach((name, idx) => {
            routineServerLog(`   Column ${idx} (left-to-right position ${idx + 1}): "${name}"`);
          });
          
          io.to(roomId).emit('fiveby15-pool', { names: colNames });
          emitToHostAndDisplays(roomId, roomRef, 'fiveby15-pool', {
            columns: roomRef.fiveByFifteenColumnsIds,
            names: colNames,
            meta: metaMap,
          });
          
          // Build and emit id->column map for clients (needed for display)
          const idToCol = {};
          roomRef.fiveByFifteenColumnsIds.forEach((colIds, colIdx) => {
            colIds.forEach((id) => { idToCol[id] = colIdx; });
          });
          emitToHostAndDisplays(roomId, roomRef, 'fiveby15-map', { idToColumn: idToCol });
          
          // Emit finalized global order for Host UI
          try {
            const orderWithMeta = globalOrder.map((id) => {
              const m = metaMap[id];
              return {
                id,
                name: m?.name || '',
                artist: m?.artist || '',
                explicit: m?.explicit === true,
                youtubeMusic: m?.youtubeMusic === true,
                appleMusic: m?.appleMusic === true,
                ...durationFieldsFromSong(m),
                sourcePlaylistId: m?.sourcePlaylistId,
                sourcePlaylistName: m?.sourcePlaylistName,
              };
            });
            emitToHostAndDisplays(roomId, roomRef, 'finalized-order', { order: orderWithMeta });
          } catch (_) {}
        }
      } catch (e) {
        console.warn('⚠️ Failed to compute/emit fiveby15-pool:', e?.message || e);
      }
    }

    // Build fallback global pool when needed (INDEPENDENT from playback order)
    const buildGlobalPool = () => {
      // CRITICAL FIX: Never use host-provided songOrder for bingo cards in fallback mode
      // This was causing massive bias - cards were limited to songs that would play early
      routineServerLog('🎲 Building INDEPENDENT global pool for bingo cards (ignoring playback order)');
      const map = new Map();
      // Use globally deduplicated pools to ensure no cross-playlist duplicates
      for (const pl of perListGloballyUnique) {
        for (const s of pl.songs) { if (!map.has(s.id)) map.set(s.id, s); }
      }
      return Array.from(map.values());
    };

    // Validate we have enough songs in any mode
    const ensureEnough = (available) => {
      if (available < songsNeededPerCard) {
        const message = `Need at least ${songsNeededPerCard} unique songs to generate a card. Only ${available} available.`;
    console.error(`❌ ${message}`);
        io.to(roomId).emit('bingo-card-error', { message, required: songsNeededPerCard, available });
        return false;
      }
      return true;
    };

    // If 1x75, compute the fixed pool of 75 and share it with clients (ids only)
    if (mode === '1x75') {
      let base = [];
      if (Array.isArray(songOrder) && songOrder.length > 0) {
        // CRITICAL: Use the host-provided order for PERFECT alignment with playback
        routineServerLog('🎯 1x75: Using client songList order for perfect playback/card alignment');
        const allowed = new Set(perListUnique.flatMap((pl) => (pl.songs || []).map((s) => s.id)));
        base = dedupeSongsForOneList(songOrder.filter((s) => allowed.has(s.id))).slice(0, listCap);
      } else {
        routineServerLog('🎯 1x75: Using server-side shuffle (no client songList provided)');
        base = properShuffle(dedupeSongsForOneList(perListUnique.flatMap((pl) => pl.songs || []))).slice(0, listCap);
      }
      if (base.length < listMin) {
        const shortNames = (Array.isArray(playlists) ? playlists : [])
          .map((p) => (p && typeof p.name === 'string' ? p.name.replace(/^GoT\s+/i, '').trim() : ''))
          .filter(Boolean);
        const shortLabel = shortNames.length ? shortNames.join(', ') : 'This one-list round';
        const shortVerb = shortNames.length === 1 || shortNames.length === 0 ? 'has' : 'have';
        const message =
          listMin > 25
            ? `${shortLabel} ${shortVerb} ${base.length} different songs. Settings asks for ${listMin}. Uncheck “Require this many” to play this shorter blend, or add songs.`
            : `${shortLabel} ${shortVerb} ${base.length} different songs. It needs at least ${listMin}.`;
        console.error(`❌ ${message}`);
        const roomShort = rooms.get(roomId);
        if (roomShort) roomShort.bingoPoolError = message;
        io.to(roomId).emit('bingo-card-error', { message, required: listMin, available: base.length });
        return false;
      }
      const roomRef = rooms.get(roomId);
      if (roomRef) {
        roomRef.oneBySeventyFivePool = base.map(s => ({ id: s.id }));
        routineServerLog(`✅ 1x75: Stored ${base.length} songs in oneBySeventyFivePool for card/playback alignment`);
        emitOneBy75Pool(roomId, roomRef);
        try {
          if (base.length > 0) {
            const solePl = Array.isArray(playlists) && playlists.length > 0 ? playlists[0] : null;
            const solePlaylistId =
              solePl != null && solePl.id != null ? String(solePl.id).trim() : '';
            const solePlaylistName =
              solePl != null && typeof solePl.name === 'string' ? solePl.name : '';
            const requestAttr1x75 = requestCardPlacement.buildRequestAttributionBySongId(
              roomRef.songRequests,
            );
            const orderWithMeta = base.map((s) => {
              const attributed = requestCardPlacement.applyRequestAttributionToSong(
                s,
                requestAttr1x75,
              );
              return {
                id: attributed.id,
                name: attributed.name || '',
                artist: attributed.artist || '',
                explicit: attributed.explicit === true,
                youtubeMusic: attributed.youtubeMusic === true,
                appleMusic: attributed.appleMusic === true,
                ...durationFieldsFromSong(attributed),
                sourcePlaylistId:
                  attributed.sourcePlaylistId != null &&
                  String(attributed.sourcePlaylistId).trim() !== ''
                    ? String(attributed.sourcePlaylistId)
                    : solePlaylistId || undefined,
                sourcePlaylistName:
                  typeof attributed.sourcePlaylistName === 'string' &&
                  attributed.sourcePlaylistName.trim() !== ''
                    ? attributed.sourcePlaylistName
                    : solePlaylistName || undefined,
                ...(typeof attributed.originPlaylistName === 'string' &&
                attributed.originPlaylistName.trim() !== ''
                  ? { originPlaylistName: attributed.originPlaylistName.trim() }
                  : {}),
                ...(typeof attributed.requestedBy === 'string' && attributed.requestedBy.trim()
                  ? { requestedBy: attributed.requestedBy.trim().slice(0, 200) }
                  : {}),
              };
            });
            emitToHostAndDisplays(roomId, roomRef, 'finalized-order', { order: orderWithMeta });
          }
        } catch (_) {}
      }
  }

    if (mode === 'fallback') {
      try {
        const poolSongs = buildGlobalPool();
        if (poolSongs.length > 0) {
          const orderWithMeta = poolSongs.map(s => ({
            id: s.id,
            name: s.name || '',
            artist: s.artist || '',
            explicit: s.explicit === true,
            youtubeMusic: s.youtubeMusic === true,
            appleMusic: s.appleMusic === true,
            ...durationFieldsFromSong(s),
            sourcePlaylistId: s.sourcePlaylistId != null ? String(s.sourcePlaylistId) : undefined,
            sourcePlaylistName: typeof s.sourcePlaylistName === 'string' ? s.sourcePlaylistName : undefined,
          }));
          emitToHostAndDisplays(roomId, room, 'finalized-order', { order: orderWithMeta });
        }
      } catch (e) {
        console.warn('⚠️ Failed to emit finalized-order for fallback mode:', e?.message || e);
      }
  }

  const cards = new Map();
    if (!room.clientCards) room.clientCards = new Map();
  routineServerLog(`👥 Generating cards for ${room.players.size} players`);

  for (const [playerId, player] of room.players) {
    try {
      if (!player || player.isHost || isDisplayConnectionPlayer(player)) continue;
      const preservedCards = playerBingoCards.asBingoCardList(
        options.preservedCardsByPlayer?.get(playerId),
      );
      const columnPoolsForAlignment = perListGloballyUnique.map((pl) => pl.songs || []);
      const savedColumnsAligned =
        mode !== '5x15' ||
        preservedCards.every((card) =>
          requestCardPlacement.cardSquaresRespectPlaylistColumns(card, columnPoolsForAlignment),
        );
      if (preservedCards.length && !savedColumnsAligned) {
        routineServerLog(
          `♻️ Saved card for ${player.name} does not match playlist columns — dealing a new card`,
        );
      }
      if (
        preservedCards.length &&
        preservedCards.every((card) => bingoCardMatchesCurrentRoundPool(room, card)) &&
        savedColumnsAligned
      ) {
        preservedCards.forEach(resetBingoCardMarks);
        storePlayerBingoCards(room, playerId, player, preservedCards);
        cards.set(playerId, preservedCards);
        emitBingoCardsToSocket(playerId, preservedCards, { isNewCard: false, room });
        void persistPlayerDataCard(room, player, preservedCards);
        routineServerLog(
          `♻️ Reused ${preservedCards.length} saved-round card(s) for ${player.name}`,
        );
        continue;
      }
      routineServerLog(`🎲 Generating card for player: ${player.name} (${playerId})`);
      let chosen25 = [];
      if (mode === '1x75') {
        // Use the same base computed above to ensure consistency
        const base = (rooms.get(roomId)?.oneBySeventyFivePool || []).map(x => perListGloballyUnique[0].songs.find(s => s.id === x.id)).filter(Boolean);
        if (!ensureEnough(base.length)) {
          console.error(`❌ Not enough songs for 1x75 mode for player ${player.name}: need ${songsNeededPerCard}, have ${base.length}`);
          continue; // Skip this player but continue with others
        }
        chosen25 = properShuffle(base).slice(0, songsNeededPerCard);
      } else if (mode === '5x15') {
        // For each of 5 playlists, sample unique tracks from globally deduplicated pools
        // With free space: middle column (2) has 4 songs; center cell (2-2) is FREE
        // Note: Cross-playlist duplicates are already removed, so we only need cross-column uniqueness within this card
        // CRITICAL: Use perListGloballyUnique in the SAME ORDER as display columns to ensure alignment
        const used = new Set();
        const columns = [];
        let ok = true;
        for (let col = 0; col < 5; col++) {
          const need = useFreeSpace && col === 2 ? 4 : 5;
          // Use perListGloballyUnique[col] which matches display column col
          const playlistName = perListGloballyUnique[col].name || `Column ${col}`;
          const pool = properShuffle(perListGloballyUnique[col].songs);
          const colPicks = [];
          for (const s of pool) {
            if (!used.has(s.id)) { colPicks.push(s); used.add(s.id); }
            if (colPicks.length === need) break;
          }
          if (colPicks.length < need) { ok = false; break; }
          columns.push(colPicks);
          routineServerLog(`🎯 Card for ${player.name}: Column ${col} (${playlistName}) - ${colPicks.length} songs selected`);
        }
        if (!ok) {
          console.error(`❌ 5x15 mode failed for player ${player.name} - insufficient unique songs per column`);
          console.error(`❌ This should not happen if playlists have enough songs. Skipping player.`);
          continue; // Skip this player - don't use fallback that creates different card types
        } else {
          // Flatten column-major into row-major 5x5 (skip center when free space)
          // This ensures column 0 songs go to card column 0, column 1 to card column 1, etc.
          for (let row = 0; row < 5; row++) {
            for (let col = 0; col < 5; col++) {
              if (useFreeSpace && row === 2 && col === 2) continue;
              if (useFreeSpace && col === 2) {
                const idxInCol = row < 2 ? row : row - 1;
                chosen25.push(columns[2][idxInCol]);
              } else {
              chosen25.push(columns[col][row]);
            }
          }
          }
          routineServerLog(`✅ Card for ${player.name}: Built with columns in order: ${columns.map((_, idx) => perListGloballyUnique[idx].name).join(', ')}`);
        }
      } else {
        const pool = buildGlobalPool();
        if (!ensureEnough(pool.length)) {
          console.error(`❌ Not enough songs in global pool for player ${player.name}: need ${songsNeededPerCard}, have ${pool.length}`);
          continue; // Skip this player but continue with others
        }
        // CRITICAL: Use completely independent shuffle for bingo cards
        // This ensures fair randomness separate from playback order
        chosen25 = properShuffle(pool).slice(0, songsNeededPerCard);
        routineServerLog(`🎲 Generated TRULY FAIR blackout card for ${player.name} from ${pool.length} song pool`);
      }

      // Build N cards for this player (dealt at start; N = room.maxPlayerBingoCards)
      const cardsToDeal = cardAllowanceForRoomPlayer(room, player);
      const playerCardList = [];
      const requestPoolById = new Map();
      for (const pl of perListGloballyUnique) {
        for (const s of pl.songs || []) {
          if (s && s.id) requestPoolById.set(String(s.id), s);
        }
      }
      const playerRequestSongs = requestCardPlacement.approvedRequestSongsForPlayer(
        room.songRequests,
        player,
        requestPoolById,
      );
      const fullPoolForRequests = Array.from(requestPoolById.values());
      for (let dealIdx = 0; dealIdx < cardsToDeal; dealIdx++) {
        let pick25 = chosen25;
        let dealPool = fullPoolForRequests;
        if (dealIdx > 0) {
          pick25 = [];
          if (mode === '1x75') {
            const base = (rooms.get(roomId)?.oneBySeventyFivePool || []).map(x => perListGloballyUnique[0].songs.find(sg => sg.id === x.id)).filter(Boolean);
            if (base.length < songsNeededPerCard) break;
            dealPool = base;
            pick25 = playerRequestSongs.length
              ? requestCardPlacement.buildPickWithGuaranteedRequests(
                  base,
                  playerRequestSongs,
                  songsNeededPerCard,
                  properShuffle,
                )
              : properShuffle(base).slice(0, songsNeededPerCard);
          } else if (mode === '5x15') {
            const used = new Set();
            const columns = [];
            let ok = true;
            for (let col = 0; col < 5; col++) {
              const need = useFreeSpace && col === 2 ? 4 : 5;
              const pool = properShuffle(perListGloballyUnique[col].songs);
              const colPicks = [];
              for (const sng of pool) {
                if (!used.has(sng.id)) { colPicks.push(sng); used.add(sng.id); }
                if (colPicks.length === need) break;
              }
              if (colPicks.length < need) { ok = false; break; }
              columns.push(colPicks);
            }
            if (!ok) break;
            for (let row = 0; row < 5; row++) {
              for (let col = 0; col < 5; col++) {
                if (useFreeSpace && row === 2 && col === 2) continue;
                if (useFreeSpace && col === 2) {
                  const idxInCol = row < 2 ? row : row - 1;
                  pick25.push(columns[2][idxInCol]);
                } else {
                  pick25.push(columns[col][row]);
                }
              }
            }
            if (playerRequestSongs.length > 0) {
              pick25 = requestCardPlacement.placeRequestsKeepingFiveByFifteenColumns(
                pick25,
                perListGloballyUnique.map((pl) => pl.songs || []),
                playerRequestSongs,
                properShuffle,
                useFreeSpace,
              );
            }
          } else {
            const pool = buildGlobalPool();
            if (pool.length < songsNeededPerCard) break;
            dealPool = pool;
            pick25 = playerRequestSongs.length
              ? requestCardPlacement.buildPickWithGuaranteedRequests(
                  pool,
                  playerRequestSongs,
                  songsNeededPerCard,
                  properShuffle,
                )
              : properShuffle(pool).slice(0, songsNeededPerCard);
          }
        } else if (playerRequestSongs.length > 0 && mode === '5x15') {
          // Keep the request inside its playlist column. A flat shuffle puts this
          // one player's songs under the wrong column headers.
          pick25 = requestCardPlacement.placeRequestsKeepingFiveByFifteenColumns(
            pick25,
            perListGloballyUnique.map((pl) => pl.songs || []),
            playerRequestSongs,
            properShuffle,
            useFreeSpace,
          );
        } else if (playerRequestSongs.length > 0) {
          // First card: rebuild from full pool so requests land in random slots (not bottom swaps).
          if (mode === '1x75') {
            const base = (rooms.get(roomId)?.oneBySeventyFivePool || [])
              .map((x) => perListGloballyUnique[0].songs.find((sg) => sg.id === x.id))
              .filter(Boolean);
            dealPool = base.length ? base : fullPoolForRequests;
          } else if (mode === 'fallback') {
            dealPool = buildGlobalPool();
          } else {
            dealPool = pick25.concat(
              playerRequestSongs.filter((s) => !pick25.some((p) => p && p.id === s.id)),
            );
          }
          pick25 = requestCardPlacement.buildPickWithGuaranteedRequests(
            dealPool.length ? dealPool : fullPoolForRequests,
            playerRequestSongs,
            songsNeededPerCard,
            properShuffle,
          );
        }

        const card = {
          id: playerId,
          cardId: playerBingoCards.newBingoCardId(),
          squares: [],
        };
        let idx = 0;
        for (let row = 0; row < 5; row++) {
          for (let col = 0; col < 5; col++) {
            if (useFreeSpace && row === 2 && col === 2) {
              card.squares.push(makeFreeSpaceSquare());
              continue;
            }
            const song = pick25[idx++];
            if (!song || !song.id) {
              console.error(`❌ Invalid song at position ${row}-${col} for player ${player.name}`);
              continue;
            }
            card.squares.push({
              position: `${row}-${col}`,
              songId: song.id,
              songName: song.name,
              ...songAliasDisplayFields(song.id, song.name, song.artist, room.dbOrganizationId ?? null),
              artistName: cleanArtistName(song.artist || ''),
              youtubeMusic: song.youtubeMusic === true,
              appleMusic: song.appleMusic === true,
              ...bingoSquareOriginPlaylistFields(song),
              ...(song.youtubeMusic === true &&
              typeof song.youtubeRawTitle === 'string' &&
              song.youtubeRawTitle.trim() !== ''
                ? { youtubeRawTitle: song.youtubeRawTitle.trim() }
                : {}),
              ...(song.youtubeMusic === true && song.catalogDisplayVerified ? { catalogDisplayVerified: true } : {}),
              marked: false
            });
          }
        }

        if (card.squares.length < 25) {
          console.error(`❌ Card incomplete for player ${player.name}: only ${card.squares.length}/25 squares`);
          break;
        }

        const uniqueOnCard = new Set(card.squares.map(q => q.songId));
        routineServerLog(`✅ Generated card ${dealIdx + 1}/${cardsToDeal} for ${player.name} with ${uniqueOnCard.size} unique songs (mode=${mode})`);
        playerCardList.push(card);
      }

      if (!playerCardList.length) {
        continue; // Skip this player
      }

      routineServerLog(`🎲 Card generation method: ${mode === '5x15' ? '5x15 column-based' : mode === '1x75' ? '1x75 pool-based' : 'global pool'} (dealt ${playerCardList.length})`);

      if (!room.bingoCards) room.bingoCards = new Map();
      storePlayerBingoCards(room, playerId, player, playerCardList);
      cards.set(playerId, playerCardList);
      emitBingoCardsToSocket(playerId, playerCardList, { isNewCard: true, room });
      void persistPlayerDataCard(room, player, playerCardList);
    } catch (e) {
      console.error(`❌ Error generating card for player ${player.name} (${playerId}):`, e?.message || e);
      // Continue with other players
    }
  }

  room.bingoCards = cards;
  routineServerLog(`✅ Generated ${cards.size} bingo cards for room ${roomId}`);
  routineServerLog(`📋 Players with cards: ${Array.from(cards.keys()).map(id => room.players.get(id)?.name || id).join(', ')}`);
  routineServerLog(`⚠️ Players without cards: ${Array.from(room.players.keys()).filter(id => !cards.has(id)).map(id => room.players.get(id)?.name || id).join(', ') || 'None'}`);

  // Host / Display never receive cards. Prep + Save Round must still finalize the 75-pool
  // when there are zero eligible player seats (cards deal on join / Start Game).
  if (cards.size > 0) return true;
  let eligibleSeats = 0;
  for (const p of room.players.values()) {
    if (p && !p.isHost && !isDisplayConnectionPlayer(p)) eligibleSeats++;
  }
  if (eligibleSeats === 0) {
    const poolOk =
      (mode === '1x75' &&
        Array.isArray(room.oneBySeventyFivePool) &&
        room.oneBySeventyFivePool.length >= songsNeededPerCard) ||
      (mode === '5x15' &&
        Array.isArray(room.fiveByFifteenColumnsIds) &&
        room.fiveByFifteenColumnsIds.length === 5) ||
      (mode === 'fallback' &&
        ((Array.isArray(room.playlistSongs) && room.playlistSongs.length >= songsNeededPerCard) ||
          (Array.isArray(songOrder) && songOrder.length >= songsNeededPerCard) ||
          (Array.isArray(room.finalizedSongOrder) && room.finalizedSongOrder.length >= songsNeededPerCard)));
    if (poolOk) {
      routineServerLog(
        `✅ Pool finalized with 0 eligible player seats (host/Display only) — mix OK; cards deal when players join`,
      );
      return true;
    }
  }
  return false;
  } catch (error) {
    console.error('❌ Error generating bingo cards:', error);
    return false;
  }
}

/** Pick 24/25 for one printable card using frozen 5×15 columns (same geometry as live cards). */
function pickChosen25ForPrintableFiveByFifteen(room, useFreeSpace) {
  const songsNeededPerCard = useFreeSpace ? 24 : 25;
  const mode5x15 =
    Array.isArray(room.fiveByFifteenColumnsIds) &&
    room.fiveByFifteenColumnsIds.length === 5 &&
    room.fiveByFifteenColumnsIds.every((col) => Array.isArray(col) && col.length >= columnSlotsForRoom(room));
  if (!mode5x15) return null;

  const map = buildCanonicalSongMapFromRoom(room);
  const meta =
    room.fiveByFifteenMeta && typeof room.fiveByFifteenMeta === 'object' ? room.fiveByFifteenMeta : {};
  const perListGloballyUnique = room.fiveByFifteenColumnsIds.map((colIds) =>
    colIds
      .map((id) => {
        let s = map.get(id);
        if (!s && meta[id]) {
          s = {
            id,
            name: meta[id].name || '',
            artist: meta[id].artist || '',
            explicit: meta[id].explicit === true,
            youtubeMusic: meta[id].youtubeMusic === true,
              appleMusic: meta[id].appleMusic === true,
            ...durationFieldsFromSong(meta[id]),
          };
        }
        return s;
      })
      .filter(Boolean),
  );

  for (let col = 0; col < 5; col++) {
    const need = useFreeSpace && col === 2 ? 4 : 5;
    if (perListGloballyUnique[col].length < need) return null;
  }

  const used = new Set();
  const columns = [];
  let ok = true;
  for (let col = 0; col < 5; col++) {
    const need = useFreeSpace && col === 2 ? 4 : 5;
    const pool = properShuffle(perListGloballyUnique[col]);
    const colPicks = [];
    for (const s of pool) {
      if (!used.has(s.id)) {
        colPicks.push(s);
        used.add(s.id);
      }
      if (colPicks.length === need) break;
    }
    if (colPicks.length < need) {
      ok = false;
      break;
    }
    columns.push(colPicks);
  }
  if (!ok) return null;

  const chosen25 = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      if (useFreeSpace && row === 2 && col === 2) continue;
      if (useFreeSpace && col === 2) {
        const idxInCol = row < 2 ? row : row - 1;
        chosen25.push(columns[2][idxInCol]);
      } else {
        chosen25.push(columns[col][row]);
      }
    }
  }

  if (chosen25.length !== songsNeededPerCard) return null;
  return chosen25;
}

/**
 * Pick 24 or 25 songs for one extra printable card using the same geometry as generateBingoCards,
 * from pools stored on the room at finalize time (1x75, 5x15 columns, or canonical fallback pool).
 */
function pickChosen25ForPrintableCard(room, useFreeSpaceOpt) {
  const useFreeSpace =
    typeof useFreeSpaceOpt === 'boolean' ? useFreeSpaceOpt : !!room.freeSpaceEnabled;
  const songsNeededPerCard = useFreeSpace ? 24 : 25;
  const map = buildCanonicalSongMapFromRoom(room);

  const mode5x15 =
    Array.isArray(room.fiveByFifteenColumnsIds) &&
    room.fiveByFifteenColumnsIds.length === 5 &&
    room.fiveByFifteenColumnsIds.every((col) => Array.isArray(col) && col.length >= columnSlotsForRoom(room));
  const mode1x75 =
    Array.isArray(room.oneBySeventyFivePool) && room.oneBySeventyFivePool.length >= songsNeededPerCard;

  let chosen25 = [];

  if (mode5x15) {
    return pickChosen25ForPrintableFiveByFifteen(room, useFreeSpace);
  } else if (mode1x75) {
    const base = room.oneBySeventyFivePool
      .map((e) => map.get(typeof e === 'string' ? e : e.id))
      .filter(Boolean);
    if (base.length < songsNeededPerCard) return null;
    chosen25 = properShuffle(base).slice(0, songsNeededPerCard);
  } else {
    const pool = Array.from(map.values());
    if (pool.length < songsNeededPerCard) return null;
    chosen25 = properShuffle(pool).slice(0, songsNeededPerCard);
  }

  if (chosen25.length !== songsNeededPerCard) return null;
  return chosen25;
}

function canonicalPlaylistIdForMatch(id) {
  const s = String(id || '').trim();
  const m = /^spotify:playlist:([a-zA-Z0-9]+)$/i.exec(s);
  return m ? m[1] : s;
}

function normalizeRoundExportSongs(songs) {
  if (!Array.isArray(songs)) return [];
  const out = [];
  for (const s of songs) {
    if (!s || !s.id) continue;
    out.push({
      id: String(s.id),
      name: s.name || '',
      artist: s.artist || '',
      explicit: s.explicit === true,
      youtubeMusic: s.youtubeMusic === true,
            appleMusic: s.appleMusic === true,
      sourcePlaylistId:
        s.sourcePlaylistId != null ? String(s.sourcePlaylistId) : undefined,
      sourcePlaylistName: s.sourcePlaylistName,
      ...(typeof s.originPlaylistName === 'string' && s.originPlaylistName.trim() !== ''
        ? { originPlaylistName: s.originPlaylistName.trim() }
        : {}),
      ...spotifyConnectContextFieldsFromSong(s),
    });
  }
  return out;
}

/** Printable cards from a saved round snapshot (pre-show PDF — not the live room pool). */
function pickChosen25ForRoundExport(exportSpec, useFreeSpaceOpt) {
  const useFreeSpace =
    typeof useFreeSpaceOpt === 'boolean' ? useFreeSpaceOpt : !!exportSpec?.freeSpace;
  const songsNeededPerCard = useFreeSpace ? 24 : 25;
  const songs = normalizeRoundExportSongs(exportSpec?.songs);
  const geometry = String(exportSpec?.mixGeometry || 'merged');
  const playlistIds = Array.isArray(exportSpec?.playlistIds) ? exportSpec.playlistIds : [];

  if (songs.length < songsNeededPerCard) return null;

  if (geometry === '5x15' && playlistIds.length === 5) {
    const perListGloballyUnique = playlistIds.map((pid) => {
      const canon = canonicalPlaylistIdForMatch(pid);
      const seen = new Set();
      const col = [];
      for (const s of songs) {
        if (canonicalPlaylistIdForMatch(s.sourcePlaylistId) !== canon) continue;
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        col.push(s);
      }
      return col;
    });

    for (let col = 0; col < 5; col++) {
      const need = useFreeSpace && col === 2 ? 4 : 5;
      if (perListGloballyUnique[col].length < need) return null;
    }

    const used = new Set();
    const columns = [];
    let ok = true;
    for (let col = 0; col < 5; col++) {
      const need = useFreeSpace && col === 2 ? 4 : 5;
      const pool = properShuffle(perListGloballyUnique[col]);
      const colPicks = [];
      for (const s of pool) {
        if (!used.has(s.id)) {
          colPicks.push(s);
          used.add(s.id);
        }
        if (colPicks.length === need) break;
      }
      if (colPicks.length < need) {
        ok = false;
        break;
      }
      columns.push(colPicks);
    }
    if (!ok) return null;

    const chosen25 = [];
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 5; col++) {
        if (useFreeSpace && row === 2 && col === 2) continue;
        if (useFreeSpace && col === 2) {
          const idxInCol = row < 2 ? row : row - 1;
          chosen25.push(columns[2][idxInCol]);
        } else {
          chosen25.push(columns[col][row]);
        }
      }
    }
    if (chosen25.length !== songsNeededPerCard) return null;
    return chosen25;
  }

  return properShuffle(songs).slice(0, songsNeededPerCard);
}

function buildPrintableCardFromChosen(chosen25, useFreeSpace, index, orgId) {
  const card = {
    id: `print-${index}-${Date.now()}`,
    printableIndex: index + 1,
    squares: [],
  };
  let idx = 0;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      if (useFreeSpace && row === 2 && col === 2) {
        card.squares.push({
          position: '2-2',
          songId: FREE_SPACE_SONG_ID,
          songName: 'FREE',
          customSongName: 'FREE',
          artistName: '',
          marked: false,
          isFreeSpace: true,
        });
        continue;
      }
      const s = chosen25[idx++];
      if (!s || !s.id) return null;
      card.squares.push({
        position: `${row}-${col}`,
        songId: s.id,
        songName: s.name,
        ...songAliasDisplayFields(s.id, s.name, s.artist, orgId ?? null),
        artistName: cleanArtistName(s.artist || ''),
        youtubeMusic: s.youtubeMusic === true,
            appleMusic: s.appleMusic === true,
        ...bingoSquareOriginPlaylistFields(s),
        ...(s.youtubeMusic === true &&
        typeof s.youtubeRawTitle === 'string' &&
        s.youtubeRawTitle.trim() !== ''
          ? { youtubeRawTitle: s.youtubeRawTitle.trim() }
          : {}),
        ...(s.youtubeMusic === true && s.catalogDisplayVerified ? { catalogDisplayVerified: true } : {}),
        marked: false,
      });
    }
  }
  if (card.squares.length !== 25) return null;
  return card;
}

/** Merge playback/finalized caches into full song rows for late-join cards. */
function buildCanonicalSongMapFromRoom(room) {
  const map = new Map();
  function addSong(s) {
    if (!s || !s.id) return;
    if (!map.has(s.id)) map.set(s.id, s);
  }
  function ingestObjects(arr) {
    if (!Array.isArray(arr)) return;
    for (const entry of arr) {
      if (entry && typeof entry === 'object' && entry.id) addSong(entry);
    }
  }
  ingestObjects(room.playlistSongs);
  ingestObjects(room.finalizedSongs);
  ingestObjects(room.finalizedSongOrder);

  const meta =
    room.fiveByFifteenMeta && typeof room.fiveByFifteenMeta === 'object' ? room.fiveByFifteenMeta : null;
  function rowFromMeta(id) {
    const m = meta && meta[id];
    if (!m) return null;
    return {
      id,
      name: m.name || '',
      artist: m.artist || '',
      explicit: m.explicit === true,
      youtubeMusic: m.youtubeMusic === true,
          appleMusic: m.appleMusic === true,
      ...durationFieldsFromSong(m),
    };
  }
  function resolveBareId(id) {
    if (typeof id !== 'string' || map.has(id)) return;
    const fromMeta = rowFromMeta(id);
    if (fromMeta) addSong(fromMeta);
  }
  if (Array.isArray(room.finalizedSongOrder)) {
    for (const entry of room.finalizedSongOrder) {
      if (typeof entry === 'string') resolveBareId(entry);
    }
  }
  if (Array.isArray(room.oneBySeventyFivePool)) {
    for (const entry of room.oneBySeventyFivePool) {
      const id = typeof entry === 'string' ? entry : entry?.id;
      if (id) resolveBareId(id);
    }
  }
  return map;
}

function songsForPlaylistFromRoomCache(room, playlistId) {
  const want = canonicalPlaylistIdForMatch(playlistId);
  const map = buildCanonicalSongMapFromRoom(room);
  const out = [];
  const seen = new Set();
  for (const s of map.values()) {
    if (!s?.id || s.sourcePlaylistId == null) continue;
    if (canonicalPlaylistIdForMatch(s.sourcePlaylistId) !== want) continue;
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  // 5×15 live columns are authoritative when sourcePlaylistId tags are missing/mismatched.
  if (
    out.length === 0 &&
    Array.isArray(room.fiveByFifteenColumnsIds) &&
    room.fiveByFifteenColumnsIds.length === 5
  ) {
    const pls = Array.isArray(room.finalizedPlaylists) && room.finalizedPlaylists.length === 5
      ? room.finalizedPlaylists
      : Array.isArray(room.playlists) && room.playlists.length === 5
        ? room.playlists
        : null;
    if (pls) {
      const colIdx = pls.findIndex((p) => canonicalPlaylistIdForMatch(p?.id) === want);
      const col = colIdx >= 0 ? room.fiveByFifteenColumnsIds[colIdx] : null;
      if (Array.isArray(col)) {
        const meta =
          room.fiveByFifteenMeta && typeof room.fiveByFifteenMeta === 'object'
            ? room.fiveByFifteenMeta
            : null;
        for (const entry of col) {
          const id = typeof entry === 'string' ? entry : entry?.id;
          if (!id || seen.has(id)) continue;
          let song = map.get(id);
          if (!song && entry && typeof entry === 'object' && entry.id) song = entry;
          if (!song && meta && meta[id]) {
            song = {
              id,
              name: meta[id].name || '',
              artist: meta[id].artist || '',
              explicit: meta[id].explicit === true,
              youtubeMusic: meta[id].youtubeMusic === true,
              appleMusic: meta[id].appleMusic === true,
              ...durationFieldsFromSong(meta[id]),
              sourcePlaylistId: String(playlistId),
            };
          }
          if (!song) continue;
          seen.add(id);
          out.push({
            ...song,
            sourcePlaylistId: song.sourcePlaylistId || String(playlistId),
          });
        }
      }
    }
  }
  return out;
}

/** Copy Spotify Connect context fields through song snapshot mappers (Requests/Leftovers). */
function spotifyConnectContextFieldsFromSong(s) {
  if (!s || typeof s !== 'object') return {};
  const albumIdRaw =
    s.spotifyContextAlbumId != null
      ? String(s.spotifyContextAlbumId).trim()
      : s.albumId != null
        ? String(s.albumId).trim()
        : '';
  const albumId = /^[A-Za-z0-9]{22}$/.test(albumIdRaw) ? albumIdRaw : '';
  const ctxPlRaw =
    s.spotifyContextPlaylistId != null ? String(s.spotifyContextPlaylistId).trim() : '';
  const spotifyContextPlaylistId = /^[A-Za-z0-9]{22}$/.test(ctxPlRaw) ? ctxPlRaw : '';
  return {
    ...(albumId ? { albumId, spotifyContextAlbumId: albumId } : {}),
    ...(spotifyContextPlaylistId ? { spotifyContextPlaylistId } : {}),
  };
}

/** Host-provided frozen pool for saved-round playback / start-game snapshot — deduped, capped. */
function normalizeSongSnapshotForPrint(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out = [];
  const seen = new Set();
  for (const item of raw.slice(0, 650)) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: typeof item.name === 'string' ? item.name : '',
      artist: typeof item.artist === 'string' ? item.artist : '',
      explicit: item.explicit === true,
      youtubeMusic: item.youtubeMusic === true,
      appleMusic: item.appleMusic === true,
      sourcePlaylistId: item.sourcePlaylistId != null ? String(item.sourcePlaylistId) : undefined,
      sourcePlaylistName: typeof item.sourcePlaylistName === 'string' ? item.sourcePlaylistName : undefined,
      originPlaylistName:
        typeof item.originPlaylistName === 'string' && item.originPlaylistName.trim() !== ''
          ? item.originPlaylistName.trim()
          : undefined,
      ...(typeof item.requestedBy === 'string' && item.requestedBy.trim()
        ? { requestedBy: item.requestedBy.trim().slice(0, 200) }
        : {}),
      ...spotifyConnectContextFieldsFromSong(item),
      ...durationFieldsFromSong(item),
      youtubeRawTitle: typeof item.youtubeRawTitle === 'string' ? item.youtubeRawTitle : undefined,
      catalogDisplayVerified: item.catalogDisplayVerified === true,
    });
  }
  return out.length ? out : null;
}

/** Live show, finalized mix, or shared org quarantine: never burn Web API on late-join card deal. */
function lateJoinMustUseRoomPoolOnly(roomId, room) {
  if (roomIsLiveRound(room)) return true;
  if (room?.mixFinalized) return true;
  try {
    const sp = spotifyFor(roomId);
    if (typeof sp?.isQuarantined === 'function' && sp.isQuarantined()) return true;
  } catch {
    /* ignore */
  }
  return false;
}

async function fetchTracksForLateJoinPlaylist(roomId, room, playlist) {
  const cached = songsForPlaylistFromRoomCache(room, playlist.id);
  if (cached.length > 0) {
    routineServerLog(`📋 Late-join: ${cached.length} cached tracks for playlist "${playlist.name}" (${playlist.id})`);
    return cached;
  }
  if (isInternalPlaylistId(playlist.id)) {
    const embedded = dedupeSongsByIdPreserveOrder(Array.isArray(playlist.songs) ? playlist.songs : []);
    if (embedded.length > 0) {
      routineServerLog(`📋 Late-join: ${embedded.length} embedded snapshot tracks for "${playlist.name}"`);
      return embedded;
    }
    return [];
  }

  // Embedded host/snapshot songs on the playlist object (no network).
  const embeddedLive = dedupeSongsByIdPreserveOrder(Array.isArray(playlist.songs) ? playlist.songs : []);
  if (embeddedLive.length > 0) {
    routineServerLog(`📋 Late-join: ${embeddedLive.length} embedded playlist.songs for "${playlist.name}"`);
    return embeddedLive;
  }

  if (lateJoinMustUseRoomPoolOnly(roomId, room)) {
    routineServerLog(
      `📋 Late-join: no room-cache tracks for "${playlist.name}" — skipping external fetch ` +
        `(${
          roomIsLiveRound(room)
            ? 'live round'
            : room?.mixFinalized
              ? 'mix finalized'
              : 'Spotify quarantine'
        }; pool-only deal)`,
    );
    return [];
  }

  if (playlist.youtubeMusic === true) {
    const uid = room.ownerUserId;
    if (uid != null && youtubeMusic.hasCredentials(uid)) {
      try {
        const tracks = await youtubeMusic.listPlaylistItems(uid, String(playlist.id), {
          playlistName: playlist.name || '',
        });
        routineServerLog(`📋 Late-join: fetched ${tracks.length} YouTube tracks for "${playlist.name}"`);
        return tracks;
      } catch (e) {
        console.error(`❌ Late-join YouTube fetch failed for ${playlist.id}:`, e?.message || e);
        return [];
      }
    }
    routineServerLog(
      `⚠️ Late-join: YouTube playlist "${playlist.name}" — no cached tracks and no YouTube token in memory for host`
    );
    return [];
  }
  if (playlist.appleMusic === true) {
    const uid = room.ownerUserId;
    if (uid != null && appleMusic.hasCredentials(uid)) {
      try {
        const tracks = await appleMusic.listPlaylistItems(uid, String(playlist.id), {
          playlistName: playlist.name || '',
        });
        routineServerLog(`📋 Late-join: fetched ${tracks.length} Apple Music tracks for "${playlist.name}"`);
        return tracks;
      } catch (e) {
        console.error(`❌ Late-join Apple Music fetch failed for ${playlist.id}:`, e?.message || e);
        return [];
      }
    }
    routineServerLog(
      `⚠️ Late-join: Apple Music playlist "${playlist.name}" — no cached tracks and no Apple Music token in memory for host`
    );
    return [];
  }
  try {
    const songs = await spotifyFor(roomId).getPlaylistTracks(playlist.id, playlist);
    return songs;
  } catch (error) {
    console.error(`❌ Error fetching Spotify songs for playlist ${playlist.id}:`, error);
    return [];
  }
}

/**
 * Build one additional bingo card for a player (same geometry as generateBingoCardForPlayer),
 * append to their list, emit, and persist. Used to fill dealt-at-start N for late join.
 */
async function appendBingoCardsUntilCap(roomId, playerId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  const p = room.players.get(playerId);
  const existing = resolveActivePlayerCards(room, p, playerId);
  const maxCards = cardAllowanceForRoomPlayer(room, p);
  if (existing.length >= maxCards) {
    emitBingoCardsToSocket(playerId, existing, { room });
    return existing[0] || null;
  }
  // generateBingoCardForPlayer builds one fresh card and replaces or appends via options.
  return generateBingoCardForPlayer(roomId, playerId, { append: true, fillToMax: true });
}

// Generate bingo card(s) for one player (late join / recovery). Deals up to room.maxPlayerBingoCards.
async function generateBingoCardForPlayer(roomId, playerId, options = {}) {
  const room = rooms.get(roomId);
  if (!room) return;
  
  // CRITICAL: Use finalized playlists if available to preserve order, otherwise fall back to regular playlists
  const playlists = room.finalizedPlaylists && room.finalizedPlaylists.length > 0 
    ? room.finalizedPlaylists 
    : room.playlists;
  if (!Array.isArray(playlists)) return;
  routineServerLog(`📋 Late-join card generation using ${room.finalizedPlaylists ? 'finalized' : 'regular'} playlists`);
  routineServerLog(`📋 Playlist order: ${playlists.map((p, i) => `${i + 1}. ${p.name}`).join(', ')}`);
  
  // Build a single card using the same 1x75 / 5x15 logic used for all players
  try {
    const existingForFree = resolveActivePlayerCards(room, room.players.get(playerId), playerId);
    const useFreeSpace = resolveRoomUsesFreeSpace(room, existingForFree);
    const songsNeededPerCard = useFreeSpace ? 24 : 25;

    const hasLockedFive =
      Array.isArray(room.fiveByFifteenColumnsIds) &&
      room.fiveByFifteenColumnsIds.length === 5 &&
      room.fiveByFifteenColumnsIds.every((col) => Array.isArray(col) && col.length >= columnSlotsForRoom(room));
    const hasLockedOne =
      Array.isArray(room.oneBySeventyFivePool) &&
      room.oneBySeventyFivePool.length >= songsNeededPerCard;

    const playlistsWithSongs = [];
    if (hasLockedFive || hasLockedOne) {
      // Locked show pool already on the room — deal without playlist API calls.
      routineServerLog(
        `📋 Late-join: locked ${hasLockedFive ? '5×15' : '1×75'} room pool — skipping playlist API fetches`,
      );
      for (const playlist of playlists) {
        playlistsWithSongs.push({
          ...playlist,
          songs: songsForPlaylistFromRoomCache(room, playlist.id),
        });
      }
    } else {
      for (const playlist of playlists) {
        const songs = await fetchTracksForLateJoinPlaylist(roomId, room, playlist);
        playlistsWithSongs.push({ ...playlist, songs });
      }
    }

    let totalFetched = playlistsWithSongs.reduce((n, pl) => n + (Array.isArray(pl.songs) ? pl.songs.length : 0), 0);
    if (totalFetched === 0) {
      const flat = Array.from(buildCanonicalSongMapFromRoom(room).values());
      const plMeta = Array.isArray(room.finalizedPlaylists) ? room.finalizedPlaylists : room.playlists;
      const hinted = applyYoutubePlaybackHints(Array.isArray(plMeta) ? plMeta : [], flat);
      if (hinted.length >= songsNeededPerCard) {
        routineServerLog(`🎯 Late-join: using flat room song cache (${hinted.length} tracks, no per-playlist split)`);
        playlistsWithSongs.length = 0;
        playlistsWithSongs.push({ id: '__room_flat__', name: 'Room song cache', songs: hinted });
      }
    }

    const dedup = (arr) => {
      const seen = new Set();
      const out = [];
      for (const s of arr) { if (s && s.id && !seen.has(s.id)) { seen.add(s.id); out.push(s); } }
      return out;
    };

    const perListUnique = playlistsWithSongs.map(pl => ({
      id: pl.id,
      name: pl.name,
      songs: dedup(Array.isArray(pl.songs) ? pl.songs : [])
    }));

    // For 5x15 mode, apply global deduplication (same logic as main card generation)
    let perListGloballyUnique = perListUnique;
    if (
      poolSizeSettings.roundPoolLayout(room.poolLayout, perListUnique.length) === 'columns' &&
      perListUnique.length === 5
    ) {
      routineServerLog('🔍 Late-join: Checking for cross-playlist duplicates in column mode...');
      const lateColumnSlots = columnSlotsForRoom(room);
      const globalSeen = new Set();
      
      perListGloballyUnique = perListUnique.map((pl, index) => {
        const uniqueSongs = [];
        const duplicatesFound = [];
        const replacementsFound = [];
        
        // First pass: collect unique songs and identify duplicates
        for (const song of pl.songs) {
          if (!globalSeen.has(song.id)) {
            globalSeen.add(song.id);
            uniqueSongs.push(song);
          } else {
            duplicatesFound.push(song);
          }
        }
        
        // Second pass: replace duplicates with alternative songs from the same playlist
        if (duplicatesFound.length > 0 && uniqueSongs.length < lateColumnSlots) {
          const needed = lateColumnSlots - uniqueSongs.length;
          let replacementsAdded = 0;
          
          // Look for replacement songs from the same playlist
          for (const song of pl.songs) {
            if (replacementsAdded >= needed) break;
            
            // Skip if already in uniqueSongs or if it's a duplicate we're replacing
            const isAlreadyIncluded = uniqueSongs.some(s => s.id === song.id);
            const isDuplicate = duplicatesFound.some(d => d.id === song.id);
            
            if (!isAlreadyIncluded && !isDuplicate && !globalSeen.has(song.id)) {
              globalSeen.add(song.id);
              uniqueSongs.push(song);
              replacementsFound.push(song);
              replacementsAdded++;
              routineServerLog(`✅ Late-join replacement found for playlist "${pl.name}": "${song.name}" by ${song.artist}`);
            }
          }
          
          if (duplicatesFound.length > 0) {
            routineServerLog(`⚠️ Late-join: Playlist "${pl.name}" had ${duplicatesFound.length} duplicate songs removed`);
          }
          if (replacementsFound.length > 0) {
            routineServerLog(`✅ Late-join: Playlist "${pl.name}" had ${replacementsFound.length} replacement songs added`);
          }
        } else if (duplicatesFound.length > 0) {
          routineServerLog(`⚠️ Late-join: Playlist "${pl.name}" had ${duplicatesFound.length} duplicate songs removed`);
        }
        
        return {
          ...pl,
          songs: uniqueSongs,
          duplicatesRemoved: duplicatesFound.length,
          replacementsAdded: replacementsFound.length
        };
      });
    }

    let mode = 'fallback';
    // Prefer locked room geometry when present (same pool as bulk deal / projector).
    if (
      Array.isArray(room.fiveByFifteenColumnsIds) &&
      room.fiveByFifteenColumnsIds.length === 5 &&
      room.fiveByFifteenColumnsIds.every((col) => Array.isArray(col) && col.length >= columnSlotsForRoom(room))
    ) {
      mode = '5x15';
    } else if (
      Array.isArray(room.oneBySeventyFivePool) &&
      room.oneBySeventyFivePool.length >= songsNeededPerCard
    ) {
      mode = '1x75';
    } else {
      const lateSlots = columnSlotsForRoom(room);
      const lateMin = listMinForRoom(room);
      const lateLayout = poolSizeSettings.roundPoolLayout(room.poolLayout, perListGloballyUnique.length);
      if (lateLayout !== 'columns') {
        const blended = dedupeSongsForOneList(perListGloballyUnique.flatMap((pl) => pl.songs || []));
        if (blended.length >= lateMin) mode = '1x75';
      } else if (
        perListGloballyUnique.length === 5 &&
        perListGloballyUnique.every((pl) => pl.songs.length >= lateSlots)
      ) {
        mode = '5x15';
      }
    }
    routineServerLog(`🎯 Late-join card mode: ${mode}`);

    const buildGlobalPool = () => {
      // CRITICAL FIX: Never use finalizedSongOrder for bingo cards in fallback mode
      // This was causing massive bias - cards were limited to songs that would play early
      routineServerLog('🎲 Late-join: Building INDEPENDENT global pool for bingo card (ignoring playback order)');
      const map = new Map();
      // Use globally deduplicated pools to ensure no cross-playlist duplicates
      for (const pl of perListGloballyUnique) { for (const s of pl.songs) { if (!map.has(s.id)) map.set(s.id, s); } }
      return Array.from(map.values());
    };
    const ensureEnough = (available) => {
      if (available < songsNeededPerCard) {
        const message = `Need at least ${songsNeededPerCard} unique songs to generate a card. Only ${available} available.`;
        console.error(`❌ ${message}`);
        io.to(playerId).emit('bingo-card-error', { message, required: songsNeededPerCard, available });
        return false;
      }
      return true;
    };

    const songMap = buildCanonicalSongMapFromRoom(room);
    const resolvePoolSong = (id) => {
      if (!id) return null;
      const sid = String(id);
      return (
        songMap.get(sid) ||
        perListGloballyUnique.flatMap((pl) => pl.songs || []).find((s) => s && s.id === sid) ||
        null
      );
    };

    let chosen25 = [];
    if (mode === '1x75') {
      let base = [];
      if (Array.isArray(room.oneBySeventyFivePool) && room.oneBySeventyFivePool.length >= songsNeededPerCard) {
        base = room.oneBySeventyFivePool
          .map((x) => resolvePoolSong(x?.id != null ? x.id : x))
          .filter(Boolean);
        routineServerLog(`🎯 Late-join 1×75: using locked oneBySeventyFivePool (${base.length} tracks)`);
      } else if (Array.isArray(room.finalizedSongOrder) && room.finalizedSongOrder.length > 0) {
        const allowed = new Set(perListGloballyUnique.flatMap((pl) => (pl.songs || []).map((s) => s.id)));
        base = dedupeSongsForOneList(room.finalizedSongOrder.filter((s) => allowed.has(s.id))).slice(
          0,
          listCapForRoom(room),
        );
      } else {
        base = properShuffle(
          dedupeSongsForOneList(perListGloballyUnique.flatMap((pl) => pl.songs || [])),
        ).slice(0, listCapForRoom(room));
      }
      if (!ensureEnough(base.length)) return;
      chosen25 = properShuffle(base).slice(0, songsNeededPerCard);
    } else if (mode === '5x15') {
      const used = new Set();
      const columns = [];
      let ok = true;
      for (let col = 0; col < 5; col++) {
        const need = useFreeSpace && col === 2 ? 4 : 5;
        let poolSongs = [];
        if (
          Array.isArray(room.fiveByFifteenColumnsIds) &&
          Array.isArray(room.fiveByFifteenColumnsIds[col])
        ) {
          poolSongs = room.fiveByFifteenColumnsIds[col]
            .map((id) => resolvePoolSong(id))
            .filter(Boolean);
        }
        if (poolSongs.length < need) {
          poolSongs = perListGloballyUnique[col]?.songs || [];
        }
        const pool = properShuffle(poolSongs);
        const colPicks = [];
        for (const s of pool) {
          if (!used.has(s.id)) { colPicks.push(s); used.add(s.id); }
          if (colPicks.length === need) break;
        }
        if (colPicks.length < need) { ok = false; break; }
        columns.push(colPicks);
      }
      if (!ok) {
        console.error('❌ 5x15 late-join failed - insufficient unique songs per column');
        console.error('❌ This should not happen if playlists have enough songs. Cannot generate card.');
        return; // Don't use fallback that creates different card types
      } else {
        for (let row = 0; row < 5; row++) {
          for (let col = 0; col < 5; col++) {
            if (useFreeSpace && row === 2 && col === 2) continue;
            if (useFreeSpace && col === 2) {
              const idxInCol = row < 2 ? row : row - 1;
              chosen25.push(columns[2][idxInCol]);
            } else {
            chosen25.push(columns[col][row]);
            }
          }
        }
      }
    } else {
      const pool = buildGlobalPool();
      if (!ensureEnough(pool.length)) return;
      // CRITICAL: Use completely independent shuffle for late-join bingo cards
      chosen25 = properShuffle(pool).slice(0, songsNeededPerCard);
      routineServerLog(`🎲 Generated TRULY FAIR late-join card from ${pool.length} song pool`);
    }

    const lateJoinPlayer = room.players.get(playerId);
    const lateJoinRequestPool = new Map();
    for (const pl of perListGloballyUnique) {
      for (const s of pl.songs || []) {
        if (s && s.id) lateJoinRequestPool.set(String(s.id), s);
      }
    }
    for (const [, song] of songMap) {
      if (song && song.id) lateJoinRequestPool.set(String(song.id), song);
    }
    const lateJoinRequestSongs = requestCardPlacement.approvedRequestSongsForPlayer(
      room.songRequests,
      lateJoinPlayer,
      lateJoinRequestPool,
    );
    if (lateJoinRequestSongs.length > 0) {
      if (mode === '5x15') {
        chosen25 = requestCardPlacement.placeRequestsKeepingFiveByFifteenColumns(
          chosen25,
          perListGloballyUnique.map((pl) => pl.songs || []),
          lateJoinRequestSongs,
          properShuffle,
          useFreeSpace,
        );
      } else {
        // Preload request songs into random slots, then fill from the full pool
        // (not end-swap on an already-sliced pick — that clustered requests at the bottom).
        let lateJoinDealPool;
        if (mode === '1x75') {
          lateJoinDealPool = (room.oneBySeventyFivePool || [])
            .map((x) => perListGloballyUnique[0]?.songs?.find((sg) => sg.id === x.id))
            .filter(Boolean);
          if (lateJoinDealPool.length < songsNeededPerCard) {
            lateJoinDealPool = Array.from(lateJoinRequestPool.values());
          }
        } else {
          lateJoinDealPool = buildGlobalPool();
          if (lateJoinDealPool.length < songsNeededPerCard) {
            lateJoinDealPool = Array.from(lateJoinRequestPool.values());
          }
        }
        chosen25 = requestCardPlacement.buildPickWithGuaranteedRequests(
          lateJoinDealPool,
          lateJoinRequestSongs,
          songsNeededPerCard,
          properShuffle,
        );
      }
    }

    const card = {
      id: playerId,
      cardId: playerBingoCards.newBingoCardId(),
      squares: [],
    };
    let idx = 0;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 5; col++) {
        if (useFreeSpace && row === 2 && col === 2) {
          card.squares.push(makeFreeSpaceSquare());
          continue;
        }
        const s = chosen25[idx++];
        card.squares.push({
          position: `${row}-${col}`,
          songId: s.id,
          songName: s.name,
          ...songAliasDisplayFields(s.id, s.name, s.artist, room.dbOrganizationId ?? null),
          artistName: cleanArtistName(s.artist || ''),
          youtubeMusic: s.youtubeMusic === true,
            appleMusic: s.appleMusic === true,
          ...bingoSquareOriginPlaylistFields(s),
          ...(s.youtubeMusic === true &&
          typeof s.youtubeRawTitle === 'string' &&
          s.youtubeRawTitle.trim() !== ''
            ? { youtubeRawTitle: s.youtubeRawTitle.trim() }
            : {}),
          ...(s.youtubeMusic === true && s.catalogDisplayVerified ? { catalogDisplayVerified: true } : {}),
          marked: false
        });
      }
    }
    if (!room.bingoCards) room.bingoCards = new Map();
    const p = room.players.get(playerId);
    const existing = resolveActivePlayerCards(room, p, playerId);
    const maxCards = cardAllowanceForRoomPlayer(room, p);
    const append = options.append === true || existing.length > 0;
    let nextList;
    if (append && existing.length > 0) {
      if (existing.length >= maxCards) {
        emitBingoCardsToSocket(playerId, existing, { room });
        return existing[0];
      }
      nextList = [...existing, card];
    } else {
      nextList = [card];
    }
    storePlayerBingoCards(room, playerId, p, nextList);
    const silent = options.silent === true;
    if (p) void persistPlayerDataCard(room, p, nextList);

    // Dealt-at-start: after a fresh deal (or recovery), fill until N without player request.
    if (options.fillToMax !== false && nextList.length < maxCards) {
      while (resolveActivePlayerCards(room, p, playerId).length < maxCards) {
        const before = resolveActivePlayerCards(room, p, playerId).length;
        const more = await generateBingoCardForPlayer(roomId, playerId, {
          append: true,
          fillToMax: false,
          silent: true,
        });
        if (!more) break;
        const after = resolveActivePlayerCards(room, p, playerId).length;
        if (after <= before) break;
      }
      const finalList = resolveActivePlayerCards(room, p, playerId);
      if (!silent) {
        emitBingoCardsToSocket(playerId, finalList, {
          isNewCard: existing.length === 0,
          room,
        });
      }
      return finalList[0] || card;
    }
    if (!silent) {
      const isBrandNewDeal = !append || existing.length === 0;
      emitBingoCardsToSocket(playerId, nextList, { isNewCard: isBrandNewDeal, room });
    }
    return card;
  } catch (e) {
    console.error('❌ Error generating single player card:', e?.message || e);
  }
}

/**
 * Delay before building the temp Spotify playlist after Start Game.
 * Clears the transfer/play burst first; must finish before song 2 (snippetLength later).
 */
function computeTempPlaylistDeferMs(room, trackCount) {
  const envOverride = parseInt(process.env.SPOTIFY_TEMP_PLAYLIST_DEFER_MS || '', 10);
  if (Number.isFinite(envOverride) && envOverride > 0) return envOverride;

  const snippetSec = Math.max(5, Number(room?.snippetLength) || 30);
  const snippetMs = snippetSec * 1000;
  const tracks = Math.max(1, Number(trackCount) || 75);
  const postStartSettleMs = Math.min(6000, Math.max(3500, Math.round(snippetMs * 0.18)));
  const addBatches = Math.max(1, Math.ceil(tracks / 100));
  const pacingMs = 700;
  const buildEstimateMs = 1800 + addBatches * pacingMs;
  const marginBeforeSong2Ms = 2500;
  const latestStartMs = Math.max(0, snippetMs - buildEstimateMs - marginBeforeSong2Ms);
  const deferMs = Math.max(postStartSettleMs, Math.min(latestStartMs, snippetMs - marginBeforeSong2Ms));
  return Math.max(0, deferMs);
}

async function startAutomaticPlayback(roomId, playlists, deviceId, songList = null) {
  routineServerLog('🎵 Starting automatic playback for room:', roomId);
  const room = rooms.get(roomId);
  if (!room) {
    routineServerLog('❌ Room not found for automatic playback');
    return;
  }

  const org = spotifyOrgForRoom(room);

  try {
    let allSongs = [];
    const perListFetched = [];
    
    if (songList && songList.length > 0) {
      allSongs = [...songList];
      routineServerLog(`📋 Using start-game deck order (${allSongs.length} songs)`);
    } else if (Array.isArray(room.finalizedSongOrder) && room.finalizedSongOrder.length > 0) {
      const isIdArray = typeof room.finalizedSongOrder[0] === 'string';
      if (isIdArray && Array.isArray(room.finalizedSongs)) {
        const idToSong = new Map(room.finalizedSongs.filter((s) => s?.id).map((s) => [s.id, s]));
        allSongs = room.finalizedSongOrder.map((id) => idToSong.get(id)).filter(Boolean);
      } else if (!isIdArray) {
        allSongs = [...room.finalizedSongOrder];
      }
      routineServerLog(`📋 Playback from finalizedSongOrder (${allSongs.length} songs)`);
    } else {
      const poolPlayback = playbackSongsFromOneBySeventyFivePool(room, []);
      if (poolPlayback?.length) {
        allSongs = poolPlayback;
        routineServerLog(`📋 Playback from 1×75 pool (${allSongs.length} songs)`);
      }
    }
    if (allSongs.length === 0) {
      // Fallback: fetch songs from playlists (for backward compatibility)
      routineServerLog('📋 Fetching songs from playlists for playback...');
      for (const playlist of playlists) {
        if (isInternalPlaylistId(playlist.id)) {
          const embedded = dedupeSongsByIdPreserveOrder(Array.isArray(playlist.songs) ? playlist.songs : []);
          routineServerLog(
            `📋 Playback: using embedded snapshot for "${playlist.name}" (${embedded.length} songs) — skipping Spotify`,
          );
          perListFetched.push({ id: playlist.id, name: playlist.name, songs: embedded });
          allSongs.push(...embedded);
          continue;
        }
        if (playlist.youtubeMusic === true) {
          const uid = room.ownerUserId;
          if (uid != null && youtubeMusic.hasCredentials(uid)) {
            try {
              const songs = await youtubeMusic.listPlaylistItems(uid, String(playlist.id), {
                playlistName: playlist.name || '',
              });
              perListFetched.push({ id: playlist.id, name: playlist.name, songs });
              allSongs.push(...songs);
            } catch (error) {
              console.error(`❌ Error fetching YouTube playlist ${playlist.id}:`, error);
              perListFetched.push({ id: playlist.id, name: playlist.name, songs: [] });
            }
          }
          continue;
        }
        if (playlist.appleMusic === true) {
          const uid = room.ownerUserId;
          if (uid != null && appleMusic.hasCredentials(uid)) {
            try {
              const songs = await appleMusic.listPlaylistItems(uid, String(playlist.id), {
                playlistName: playlist.name || '',
              });
              perListFetched.push({ id: playlist.id, name: playlist.name, songs });
              allSongs.push(...songs);
            } catch (error) {
              console.error(`❌ Error fetching Apple Music playlist ${playlist.id}:`, error);
              perListFetched.push({ id: playlist.id, name: playlist.name, songs: [] });
            }
          }
          continue;
        }
        try {
          routineServerLog(`📋 Fetching songs for playlist: ${playlist.name}`);
          const songs = await spotifyFor(roomId).getPlaylistTracks(playlist.id, playlist);
          routineServerLog(`✅ Found ${songs.length} songs in playlist: ${playlist.name}`);
          perListFetched.push({ id: playlist.id, name: playlist.name, songs });
          allSongs.push(...songs);
        } catch (error) {
          console.error(`❌ Error fetching songs for playlist ${playlist.id}:`, error);
          perListFetched.push({ id: playlist.id, name: playlist.name, songs: [] });
        }
      }
    }

    // If 5x15 columns were finalized during card generation, prefer those 75 songs for playback
    let fiveCols = Array.isArray(room.fiveByFifteenColumns) ? room.fiveByFifteenColumns : null;
    // If not present (e.g., starting without regenerating cards), compute columns now from fetched playlists
    if (
      !fiveCols &&
      poolSizeSettings.roundPoolLayout(room.poolLayout, Array.isArray(perListFetched) ? perListFetched.length : 0) ===
        'columns' &&
      Array.isArray(perListFetched) &&
      perListFetched.length === 5
    ) {
      const dedup = (arr) => {
        const seen = new Set();
        const out = [];
        for (const s of arr) { if (s && s.id && !seen.has(s.id)) { seen.add(s.id); out.push(s); } }
        return out;
      };
      const perListUnique = perListFetched.map(pl => ({ id: pl.id, name: pl.name, songs: dedup(Array.isArray(pl.songs) ? pl.songs : []) }));
      
      // Apply global deduplication for 5x15 mode (same logic as card generation)
      let perListGloballyUnique = perListUnique;
      if (perListUnique.length === 5) {
        routineServerLog('🔍 Playback: Applying cross-playlist deduplication for 5x15 mode...');
        const globalSeen = new Set();
        
        perListGloballyUnique = perListUnique.map((pl, index) => {
          const uniqueSongs = [];
          const duplicatesFound = [];
          const replacementsFound = [];
          
          // First pass: collect unique songs and identify duplicates
          for (const song of pl.songs) {
            if (!globalSeen.has(song.id)) {
              globalSeen.add(song.id);
              uniqueSongs.push(song);
            } else {
              duplicatesFound.push(song);
            }
          }
          
          // Second pass: replace duplicates with alternative songs from the same playlist
          const playbackSlots = columnSlotsForRoom(room);
          if (duplicatesFound.length > 0 && uniqueSongs.length < playbackSlots) {
            const needed = playbackSlots - uniqueSongs.length;
            let replacementsAdded = 0;
            
            // Look for replacement songs from the same playlist
            for (const song of pl.songs) {
              if (replacementsAdded >= needed) break;
              
              // Skip if already in uniqueSongs or if it's a duplicate we're replacing
              const isAlreadyIncluded = uniqueSongs.some(s => s.id === song.id);
              const isDuplicate = duplicatesFound.some(d => d.id === song.id);
              
              if (!isAlreadyIncluded && !isDuplicate && !globalSeen.has(song.id)) {
                globalSeen.add(song.id);
                uniqueSongs.push(song);
                replacementsFound.push(song);
                replacementsAdded++;
                routineServerLog(`✅ Playback replacement found for playlist "${pl.name}": "${song.name}" by ${song.artist}`);
              }
            }
            
            if (duplicatesFound.length > 0) {
              routineServerLog(`⚠️ Playback: Playlist "${pl.name}" had ${duplicatesFound.length} duplicate songs removed`);
            }
            if (replacementsFound.length > 0) {
              routineServerLog(`✅ Playback: Playlist "${pl.name}" had ${replacementsFound.length} replacement songs added`);
            }
          } else if (duplicatesFound.length > 0) {
            routineServerLog(`⚠️ Playback: Playlist "${pl.name}" had ${duplicatesFound.length} duplicate songs removed`);
          }
          
          return {
            ...pl,
            songs: uniqueSongs,
            duplicatesRemoved: duplicatesFound.length,
            replacementsAdded: replacementsFound.length
          };
        });
      }
      
      if (perListGloballyUnique.every(pl => pl.songs.length >= columnSlotsForRoom(room))) {
        try {
          const built = [];
          const colNames = [];
          const metaMap = {};
          const playbackPickSlots = columnSlotsForRoom(room);
          for (let col = 0; col < 5; col++) {
            const pool = properShuffle(perListGloballyUnique[col].songs);
            const picks = pool.slice(0, playbackPickSlots);
            built.push(picks);
            colNames.push(perListGloballyUnique[col].name || `Column ${col + 1}`);
            picks.forEach(s => {
              if (s && s.id) {
                metaMap[s.id] = {
                  name: s.name,
                  artist: s.artist,
                  explicit: s.explicit === true,
                  youtubeMusic: s.youtubeMusic === true,
            appleMusic: s.appleMusic === true,
                  ...durationFieldsFromSong(s),
                };
              }
            });
          }
          fiveCols = built.map(col => col.map(s => ({ id: s.id })));
          room.fiveByFifteenColumns = fiveCols;
          room.fiveByFifteenColumnsIds = built.map(col => col.map(s => s.id));
          room.fiveByFifteenPlaylistNames = colNames;
          syncCurrentRoundPlaylistNamesFromFiveByFifteen(room);
          room.fiveByFifteenMeta = metaMap;
          // Emit to host/display so Public Display can render (players get names only)
          io.to(roomId).emit('fiveby15-pool', { names: colNames });
          emitToHostAndDisplays(roomId, room, 'fiveby15-pool', {
            columns: room.fiveByFifteenColumnsIds,
            names: colNames,
            meta: metaMap,
          });
          const idToCol = {};
          room.fiveByFifteenColumnsIds.forEach((colIds, colIdx) => { colIds.forEach(id => { idToCol[id] = colIdx; }); });
          emitToHostAndDisplays(roomId, room, 'fiveby15-map', { idToColumn: idToCol });
        } catch (e) {
          console.warn('⚠️ Could not compute 5x15 columns at playback start:', e?.message || e);
        }
      }
    }
    if (!songList && fiveCols && Array.isArray(room.fiveByFifteenColumnsIds) && room.fiveByFifteenColumnsIds.length === 5) {
      try {
        // Use the finalized global shuffle order if present
        if (Array.isArray(room.finalizedSongOrder) && room.finalizedSongOrder.length > 0) {
          const isIdArray = typeof room.finalizedSongOrder[0] === 'string';
          if (isIdArray) {
            const idToSong = new Map(allSongs.map(s => [s.id, s]));
            allSongs = room.finalizedSongOrder.map(id => idToSong.get(id)).filter(Boolean);
            routineServerLog('🎼 Using finalized 5x15 global shuffled order (75 songs) from IDs');
          } else {
            allSongs = room.finalizedSongOrder;
            routineServerLog('🎼 Using finalized 5x15 global shuffled order (75 songs) from full objects');
          }
        }
      } catch (e) {
        console.warn('⚠️ Failed to align playback with 5x15 columns:', e?.message || e);
      }
    }

    routineServerLog(`📊 Total songs available: ${allSongs.length}`);

    if (allSongs.length === 0) {
      console.error('❌ No songs available for playback');
      return;
    }

    // CRITICAL: If finalizedSongOrder exists, ensure allSongs matches that exact order
    // Skip when 1×75 pool already set allSongs — pool order must match bingo cards, not a stale snapshot.
    const poolAlreadyAligned =
      Array.isArray(room.oneBySeventyFivePool) &&
      room.oneBySeventyFivePool.length > 0 &&
      allSongs.length > 0 &&
      allSongs.length === room.oneBySeventyFivePool.length &&
      allSongs[0]?.id === room.oneBySeventyFivePool[0]?.id;
    if (
      !poolAlreadyAligned &&
      Array.isArray(room.finalizedSongOrder) &&
      room.finalizedSongOrder.length > 0
    ) {
      const idToSong = new Map(allSongs.map(s => [s.id, s]));
      // Deduplicate finalizedSongOrder IDs to prevent duplicate songs in output playlist
      const seenIds = new Set();
      const orderedSongs = room.finalizedSongOrder
        .map((entry) => {
          const id = typeof entry === 'string' ? entry : entry && entry.id;
          if (!id) return null;
          if (seenIds.has(id)) {
            routineServerLog(`⚠️ Skipping duplicate ID in finalizedSongOrder: ${id}`);
            return null;
          }
          seenIds.add(id);
          return idToSong.get(id);
        })
        .filter(Boolean);
      if (orderedSongs.length > 0) {
        routineServerLog(`🎯 Reordering allSongs to match finalizedSongOrder (${orderedSongs.length} unique songs)`);
        allSongs = orderedSongs;
      }
    }

    allSongs = applyYoutubePlaybackHints(playlists, allSongs);
    allSongs = applyApplePlaybackHints(playlists, allSongs);
    allSongs = normalizeShowDeckForRoom(room, allSongs, { alignToPool: true });
    if (allSongs.length === 0) {
      console.error('❌ No songs available for playback after bingo pool normalization');
      return;
    }

    const appleCount = allSongs.filter((s) => songUsesApplePlayback(s)).length;
    const ytCount = allSongs.filter((s) => songUsesYoutubePlayback(s)).length;
    if (appleCount > 0 && appleCount < allSongs.length) {
      console.error('❌ Apple Music v1 requires an Apple-only mix (no Spotify/YouTube tracks in the same round)');
      io.to(roomId).emit('playback-error', {
        message:
          'Apple Music rounds must use only Apple Music playlists for now. Remove Spotify/YouTube playlists from this mix, or use Spotify/YouTube alone.',
      });
      return;
    }
    if (appleCount > 0) {
      const uid = room.ownerUserId;
      if (uid == null || !appleMusic.hasCredentials(uid)) {
        console.error('❌ Cannot start playback: Apple Music not connected for this host');
        io.to(roomId).emit('playback-error', {
          message: 'Apple Music is not connected for this host. Open Connection and connect Apple Music, then try Start Game again.',
        });
        return;
      }
    }

    const simulatePlayback = roomSimulatesSpotifyPlayback(room);
    if (simulatePlayback) {
      routineServerLog('🧪 Simulate Spotify playback ON — skipping Connect transport');
    }
    const needsSpotifyTransport =
      !simulatePlayback && allSongs.some((s) => !songUsesHostBrowserPlayback(s));
    const playlistHasYoutube = ytCount > 0;
    const playlistHasApple = appleCount > 0;
    if (needsSpotifyTransport) {
      const tokensOk = await multiTenantSpotify.ensureOrgTokensLoaded(org);
      if (!tokensOk) {
        console.error('❌ Cannot start playback: Spotify not connected for this host (no tokens in memory or DB)');
        io.to(roomId).emit('playback-error', {
          message: 'Spotify is not connected for this host. Open Connection and connect Spotify, then try Start Game again.',
        });
        return;
      }
      await spotifyFor(roomId).ensureValidToken();
    } else if (playlistHasApple) {
      routineServerLog('🍎 Apple Music-only mix — Spotify Web API not required for playback transport');
    } else {
      routineServerLog('🎬 YouTube-only mix — Spotify Web API not required for playback transport');
    }

    // Store the song list in the room for ordered playback.
    // Re-apply request attribution here — Start Game deck can wipe fields set earlier
    // in applyShowPoolOrderToRoom, which left projector without "Requested by".
    {
      const requestAttr = requestCardPlacement.buildRequestAttributionBySongId(room.songRequests);
      allSongs = allSongs.map((s) =>
        requestCardPlacement.applyRequestAttributionToSong(s, requestAttr),
      );
    }
    room.playlistSongs = allSongs;
    room.currentSongIndex = 0;
    room.finalSongNotified = false;
    room.gameState = 'playing';
    room._spotifyAdvanceLocked = false;
    room._spotifyAdvanceSoftRetries = 0;
    room._spotifyNotPlayingSoftRetries = 0;
    room._spotifyHoldRetries = 0;
    room._spotifyHoldWarnedAt = 0;
    room._spotifyAwaitingConfirm = false;
    room._spotifyAdvanceLockReason = null;
    clearSpotifyCallRetryTimer(room);
    if (room.mixFinalized) {
      room.finalizedSongOrder = allSongs.map((s) => ({ ...s }));
      emitFinalizedOrderFromRoomState(roomId, room);
    }
    routineServerLog(`📝 Stored ${allSongs.length} songs in room ${roomId} for ordered playback`);
    routineServerLog(`📋 First 5 songs in order: ${allSongs.slice(0, 5).map(s => `${s.name} (${s.id})`).join(', ')}`);
    
    // Spotify-only: defer temp playlist + GOT cleanup so Start Game does not burst Web API calls.
    if (needsSpotifyTransport && !playlistHasYoutube) {
      try {
        const trackUris = allSongs.map((song) => `spotify:track:${song.id}`);
        const playlistName = `TEMPO Bingo Room ${roomId} - ${new Date().toISOString().slice(0, 16)}`;
        room.temporaryPlaylistId = null;
        if (room._tempPlaylistDeferTimer) clearTimeout(room._tempPlaylistDeferTimer);
        if (room._gotPlaylistCleanupTimer) clearTimeout(room._gotPlaylistCleanupTimer);
        const deferTempPlaylistMs = computeTempPlaylistDeferMs(room, trackUris.length);
        const snippetSec = Math.max(5, Number(room.snippetLength) || 30);
        const gotCleanupEnv = parseInt(process.env.SPOTIFY_GOT_PLAYLIST_CLEANUP_DEFER_MS || '', 10);
        const deferGotCleanupMs =
          Number.isFinite(gotCleanupEnv) && gotCleanupEnv > 0
            ? gotCleanupEnv
            : Math.max(120_000, snippetSec * trackUris.length * 1000 + 60_000);
        room._tempPlaylistDeferTimer = setTimeout(() => {
          room._tempPlaylistDeferTimer = null;
          void (async () => {
            try {
              const sp = spotifyFor(roomId);
              // Never burn library/playlist quota mid-show — URI playback is enough.
              if (!sp || sp.isNonEssentialTrafficBlocked()) {
                routineServerLog('📋 Deferred temp playlist skipped (live-show lock or Spotify quarantine)');
                return;
              }
              const id = await sp.createTemporaryPlaylist(playlistName, trackUris);
              const r = rooms.get(roomId);
              if (r && r.gameState === 'playing') {
                r.temporaryPlaylistId = id;
                routineServerLog(`🎼 Deferred temp playlist ready: ${id} (${trackUris.length} tracks)`);
              }
            } catch (err) {
              console.warn(
                '⚠️ Deferred temp playlist failed (per-track playback continues):',
                err?.message || err
              );
            }
          })();
        }, deferTempPlaylistMs);
        room._gotPlaylistCleanupTimer = setTimeout(() => {
          room._gotPlaylistCleanupTimer = null;
          void (async () => {
            try {
              const r = rooms.get(roomId);
              const sp = spotifyFor(roomId);
              if (!sp || sp.isNonEssentialTrafficBlocked() || (r && roomIsLiveRound(r))) {
                routineServerLog('🧹 Deferred GOT playlist cleanup skipped (live-show lock or quarantine)');
                return;
              }
              await sp.deleteAllGameOfTonesOutputPlaylists();
            } catch (clearErr) {
              console.warn(
                '⚠️ Deferred GOT output playlist cleanup failed (non-fatal):',
                clearErr?.message || clearErr
              );
            }
          })();
        }, deferGotCleanupMs);
        routineServerLog(
          `📋 First track via URIs; temp playlist in ${Math.round(deferTempPlaylistMs / 1000)}s (${snippetSec}s snippets, song 2 ~${snippetSec}s) — first 5: ${trackUris.slice(0, 5).join(', ')}`,
        );
      } catch (error) {
        console.warn('⚠️ Failed to schedule temporary playlist, falling back to individual track playback:', error);
        room.temporaryPlaylistId = null;
      }
    } else {
      room.temporaryPlaylistId = null;
      if (playlistHasYoutube && needsSpotifyTransport) {
        routineServerLog('🎬 Mixed Spotify + YouTube list — skipping temporary Spotify playlist (per-track playback)');
      }
      if (playlistHasApple) {
        routineServerLog('🍎 Apple Music mix — skipping temporary Spotify playlist');
      }
    }

    // Play the first song from the list
    const firstSong = allSongs[0];
    routineServerLog(`🎵 Playing song 1/${allSongs.length}: ${firstSong.name} by ${firstSong.artist}`);

    let targetDeviceId = deviceId;
    if (!targetDeviceId && needsSpotifyTransport) {
      const savedDevice = loadSavedDeviceForRoom(roomId);
      if (savedDevice) {
        targetDeviceId = savedDevice.id;
        routineServerLog(`🎵 Using saved device for playback: ${savedDevice.name}`);
      }
    }

    if (needsSpotifyTransport) {
      targetDeviceId = await resolveRoomSpotifyPlaybackDeviceId(roomId, room, targetDeviceId, null);
      if (spotifyDevices.isVenueSpotifyJamMode(room) && !spotifyDevices.isSpotifyJamDeviceId(targetDeviceId)) {
        io.to(roomId).emit('playback-error', {
          message:
            'Venue Jam mode is on but no Jam session was found. Start Jam on the venue speaker, refresh devices in Connection, then Start Game again.',
          type: 'jam_not_found',
        });
        return;
      }
      room.selectedDeviceId = targetDeviceId;
    }

    const countdownToken = room.roundStartCountdownToken;
    if (!(await waitForRoundStartCountdown(roomId, countdownToken))) {
      routineServerLog('⏱️ First song skipped — the start countdown was cancelled');
      return;
    }

    if (songUsesHostBrowserPlayback(firstSong) || simulatePlayback) {
      const startMsBrowser = simulatePlayback
        ? computeSpotifySnippetRandomStartMs(room, firstSong, 'auto first sim')
        : computeSnippetRandomStartMs(room, firstSong);
      room.currentSongStartMs = startMsBrowser;
      callState.callSong(room, {
        ...firstSong,
        youtubeMusic: songUsesYoutubePlayback(firstSong),
        appleMusic: songUsesApplePlayback(firstSong),
      });
      try {
        const r = rooms.get(roomId);
        if (r) r.songStartAtMs = Date.now();
      } catch {}
      emitSongPlayingToRoom(roomId, room, firstSong, 0);
      syncRoomStateAfterSongStart(roomId, room);
      sendPlayerCardUpdates(roomId, true);
      routineServerLog(
        simulatePlayback
          ? `🧪 Simulated playback start (no Connect): ${firstSong.name} by ${firstSong.artist}`
          : `✅ Started automatic playback (${songUsesApplePlayback(firstSong) ? 'Apple Music' : 'YouTube'} host browser): ${firstSong.name} by ${firstSong.artist}`,
      );
      startSimpleProgression(roomId, targetDeviceId || '', room.snippetLength);
      return;
    }

    if (!targetDeviceId) {
      console.error('❌ Strict mode: no locked device available for playback');
      io.to(roomId).emit('playback-error', { message: 'Locked device not available. Open Spotify on your chosen device or reselect in Host.' });
      return;
    }

    routineServerLog(`🎵 Starting playback on device: ${targetDeviceId}`);

    let startMs = 0;
    try {
      // Skip transfer(play=false) before first play — it primes Windows Connect paused/empty.
      startMs = computeSpotifySnippetRandomStartMs(room, firstSong, 'auto first');
      routineServerLog(
        `🎯 Starting first song at ${startMs}ms (${Math.floor(startMs / 1000)}s) mode=${room.randomStarts}`,
      );

      const spFirst = spotifyFor(roomId);
      await spFirst.startPlayback(
        targetDeviceId,
        [`spotify:track:${firstSong.id}`],
        startMs,
        songSpotifyPlaybackOptions(firstSong, { allowBindAtZero: false }),
      );
      consumeSpotifyCountrySwap(roomId, room, spFirst);
      try {
        await spotifyFor(roomId).setShuffleState(false, targetDeviceId);
      } catch (_) {}
      try {
        await spotifyFor(roomId).setRepeatState('track', targetDeviceId);
      } catch (_) {}

      routineServerLog(`✅ Successfully started playback on device: ${targetDeviceId}`);
      try {
        const r = rooms.get(roomId);
        if (r) {
          r.songStartAtMs = Date.now();
          r.currentSongStartMs = startMs;
        }
      } catch {}

      try {
        await applyRoomVolumeIfNeeded(roomId, room, targetDeviceId, { force: true });
      } catch (volumeError) {
        console.error('❌ Error setting initial volume:', volumeError);
      }
    } catch (playbackError) {
      console.error('❌ Error starting playback in strict mode:', playbackError);
      let spStart = null;
      try {
        spStart = spotifyFor(roomId);
      } catch (_) {
        /* ignore */
      }
      if (isSpotifyRateLimitOrQuarantineError(playbackError, spStart)) {
        lockRoomSpotifyPlayback(roomId, room, 'start_game_429', spStart);
        return;
      }
      if (
        isSpotifyTransient5xx(playbackError) ||
        playbackError?.code === 'spotify_not_playing'
      ) {
        room.currentSongIndex = 0;
        room.currentSongStartMs = startMs;
        holdSpotifyCallUntilConfirmed(roomId, room, targetDeviceId, {
          reason: 'spotify_hold',
          message: isSpotifyTransient5xx(playbackError)
            ? 'Spotify is unavailable — holding the first call until the speaker confirms.'
            : 'Waiting for the locked speaker to confirm the first track. The round clock is paused.',
          pauseSpeaker: true,
        });
        return;
      }
      const message = playbackError?.body?.error?.message || playbackError?.message || '';
      io.to(roomId).emit('playback-error', {
        message:
          message ||
          'Spotify did not start audio on the locked device. Open Spotify, press play once, then Start Game.',
        type: playbackError?.code || 'playback_start_failed',
      });
      return;
    }

    // Track called song only after Spotify confirmed playback above.
    callState.callSong(room, firstSong);

    emitSongPlayingToRoom(roomId, room, firstSong, 0);
    syncRoomStateAfterSongStart(roomId, room);
    sendPlayerCardUpdates(roomId, true);

    routineServerLog(
      `✅ Started automatic playback in room ${roomId}: ${firstSong.name} by ${firstSong.artist} on device ${targetDeviceId}`,
    );

    routineServerLog(`🚀 Starting simplified playback control for room ${roomId}`);
    room._spotifyAwaitingConfirm = false;
    room._spotifyHoldRetries = 0;
    startSimpleProgression(roomId, targetDeviceId, room.snippetLength);

  } catch (error) {
    console.error('❌ Error starting automatic playback:', error);
  }
}

async function playNextSong(roomId, deviceId) {
  routineServerLog('🎵 PLAY NEXT SONG CALLED for room:', roomId, 'deviceId:', deviceId);
  const room = rooms.get(roomId);
  if (!room || room.gameState !== 'playing' || !room.playlistSongs) {
    routineServerLog(`❌ Cannot play next song: Room not in playing state or no playlist songs`);
    routineServerLog(`❌ Room exists: ${!!room}, GameState: ${room?.gameState}, HasPlaylistSongs: ${!!room?.playlistSongs}`);
    routineServerLog(`❌ Room details: ${JSON.stringify({
      gameState: room?.gameState,
      currentSongIndex: room?.currentSongIndex,
      playlistSongsLength: room?.playlistSongs?.length,
      currentSong: room?.currentSong
    })}`);
    return;
  }

  try {
    // Handle repeat mode / end-of-playlist (prevent wrap for 1x75)
    if (room.repeatMode) {
      // Stay on the same song
      routineServerLog('🔁 Repeat mode: staying on current song');
    } else {
      // If we're at the end, end the game instead of wrapping
      if (room.currentSongIndex + 1 >= room.playlistSongs.length) {
        routineServerLog('🏁 Playlist complete. Ending game for room', roomId);
        room.gameState = 'ended';
        clearRoomTimer(roomId);
        try {
          const deviceToPause = deviceId || room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id;
          if (deviceToPause) { await spotifyFor(roomId).pausePlayback(deviceToPause); }
        } catch (_) {}
        
        // Clean up temporary playlist
        if (room.temporaryPlaylistId) {
          spotifyFor(roomId).deleteTemporaryPlaylist(room.temporaryPlaylistId).catch(err => 
            console.warn('⚠️ Failed to delete temporary playlist:', err)
          );
          room.temporaryPlaylistId = null;
        }
        
        io.to(roomId).emit('game-ended', { roomId, reason: 'playlist-complete' });
        return;
      }
      // Move to next song
      room.currentSongIndex = room.currentSongIndex + 1;
    }
    
    const nextSong = room.playlistSongs[room.currentSongIndex];
    if (!nextSong) {
      routineServerLog('❌ No next song found');
      return;
    }
    routineServerLog(`🎵 Playing song ${room.currentSongIndex + 1}/${room.playlistSongs.length}: ${nextSong.name} by ${nextSong.artist}`);

    if (songUsesHostBrowserPlayback(nextSong) || roomSimulatesSpotifyPlayback(room)) {
      if (!roomStillPlaying(roomId)) return;
      const sim = roomSimulatesSpotifyPlayback(room);
      room.currentSongStartMs = sim
        ? computeSpotifySnippetRandomStartMs(room, nextSong, 'playNextSong sim')
        : computeSnippetRandomStartMs(room, nextSong);
      markNextSongCalledAndNotify(roomId, room, nextSong, room.currentSongIndex);
      routineServerLog(
        sim
          ? `🧪 Simulated next song (no Connect): ${nextSong.name}`
          : `✅ Playing next song (${songUsesApplePlayback(nextSong) ? 'Apple Music' : 'YouTube'} host browser): ${nextSong.name}`,
      );
      const devPass = deviceId || room.selectedDeviceId || loadSavedDeviceForRoom(roomId)?.id || '';
      if (sim) {
        startSimpleProgression(roomId, devPass, room.snippetLength);
      } else {
        const playbackDuration = room.snippetLength * 1000;
        setRoomTimer(roomId, async () => {
          clearRoomTimer(roomId);
          playNextSong(roomId, devPass);
        }, playbackDuration);
      }
      return;
    }

    room.currentSongStartMs = computeSpotifySnippetRandomStartMs(room, nextSong, 'playNextSong');

    // STRICT device control: use provided device or saved device only
    let targetDeviceId = deviceId;
    if (!targetDeviceId) {
      const savedDevice = loadSavedDeviceForRoom(roomId);
      if (savedDevice) {
        targetDeviceId = savedDevice.id;
        routineServerLog(`🎵 Using saved device for next song: ${savedDevice.name}`);
      }
    }
    if (!targetDeviceId) {
      console.error('❌ Strict mode: no locked device available for playback');
      io.to(roomId).emit('playback-error', { message: 'Locked device not available. Open Spotify on your chosen device or reselect in Host.' });
          return;
    }

    // Prefer play({ device_id }) over transfer(play=false), which wedges Windows Connect paused.
    // Only transfer when another device is active — and transfer with play:true.
    try {
      const current = await spotifyFor(roomId).getCurrentPlaybackState();
      const currentDeviceId = current?.device?.id;
      if (currentDeviceId && currentDeviceId !== targetDeviceId) {
        await spotifyFor(roomId).transferPlayback(targetDeviceId, true);
      } else if (VERBOSE) {
        routineServerLog('🔒 Skipping pre-play transfer (already on locked device or no active device)');
      }
    } catch (e) {
      console.warn('⚠️ Transfer playback failed (will still try play):', e?.message || e);
    }
    if (!roomStillPlaying(roomId)) return;
    routineServerLog(`🎵 Starting playback on device: ${targetDeviceId}`);

    try {
      routineServerLog(`🎵 Starting Spotify playback for: ${nextSong.name}`);
      if (!roomStillPlaying(roomId)) return;
      const startMs = room.currentSongStartMs || 0;
      if (room.temporaryPlaylistId) {
        routineServerLog(`🎼 Playing next song from playlist context at index ${room.currentSongIndex}`);
        await spotifyFor(roomId).startPlaybackFromPlaylist(
          targetDeviceId,
          room.temporaryPlaylistId,
          room.currentSongIndex,
          startMs,
        );
      } else {
        const spNext = spotifyFor(roomId);
        await spNext.startPlayback(
          targetDeviceId,
          [`spotify:track:${nextSong.id}`],
          startMs,
          songSpotifyPlaybackOptions(nextSong, { allowBindAtZero: false }),
        );
        consumeSpotifyCountrySwap(roomId, room, spNext);
      }
      try {
        await spotifyFor(roomId).setRepeatState('track', targetDeviceId);
      } catch (repeatErr) {
        if (isSpotifyRateLimitOrQuarantineError(repeatErr, spotifyFor(roomId))) throw repeatErr;
      }
      routineServerLog(`✅ Successfully started playback on device: ${targetDeviceId}`);
    } catch (playbackError) {
      console.error('❌ Error starting playback:', playbackError);
      const errorMsg = playbackError?.body?.error?.message || playbackError?.message || '';
      const spErr = spotifyFor(roomId);
      clearRoomTimer(roomId);
      if (isSpotifyRateLimitOrQuarantineError(playbackError, spErr)) {
        lockRoomSpotifyPlayback(roomId, room, 'play_next_429', spErr);
        return;
      }
      if (isSpotifyTransient5xx(playbackError) || playbackError?.code === 'spotify_not_playing') {
        holdSpotifyCallUntilConfirmed(roomId, room, targetDeviceId, {
          reason: 'spotify_hold',
          message: isSpotifyTransient5xx(playbackError)
            ? 'Spotify is unavailable — holding this call until the speaker confirms.'
            : 'Waiting for the locked speaker to confirm this track. The round clock is paused.',
          pauseSpeaker: true,
        });
        return;
      }
      io.to(roomId).emit('playback-error', {
        message: errorMsg || 'Playback failed on locked device. Ensure it is online and try again.',
        type: playbackError?.code || (/restriction/i.test(errorMsg) ? 'restriction' : 'playback_failed'),
      });
      return;
    }

    markNextSongCalledAndNotify(roomId, room, nextSong, room.currentSongIndex);
    routineServerLog(`✅ Call recorded and playback started for: ${nextSong.name} by ${nextSong.artist} on device ${targetDeviceId}`);

    if (!roomStillPlaying(roomId)) return;
    startSimpleProgression(roomId, targetDeviceId, room.snippetLength);

  } catch (error) {
    console.error('❌ Error playing next song:', error);
    const live = rooms.get(roomId);
    const sp = live ? spotifyFor(roomId) : null;
    if (live && isSpotifyRateLimitOrQuarantineError(error, sp)) {
      lockRoomSpotifyPlayback(roomId, live, 'play_next_429', sp);
      return;
    }
    if (live && roomStillPlaying(roomId)) {
      clearRoomTimer(roomId);
      holdSpotifyCallUntilConfirmed(roomId, live, deviceId, {
        reason: 'spotify_hold',
        message: 'Waiting for the locked speaker to confirm this track. The round clock is paused.',
        pauseSpeaker: isSpotifyTransient5xx(error),
      });
    }
  }
}

// Helper function to send real-time player card updates to host
// Debounce timers for player card updates (one per room)
const playerCardUpdateTimers = new Map();

function sendPlayerCardUpdates(roomId, immediate = false) {
  try {
    const room = rooms.get(roomId);
    if (!room) return;
    if (!room.bingoCards && !manualPlayerExtras.manualPlayerExtrasEnabled(room)) return;
    
    // If immediate flag is set (e.g., game start/end), send right away
    if (immediate) {
      clearPlayerCardUpdateTimer(roomId);
      sendPlayerCardUpdatesNow(roomId);
      return;
    }
    
    // Debounce: clear existing timer and set new one
    clearPlayerCardUpdateTimer(roomId);
    const timerId = setTimeout(() => {
      sendPlayerCardUpdatesNow(roomId);
      playerCardUpdateTimers.delete(roomId);
    }, 120); // debounce for batched updates (marks use immediate path)
    playerCardUpdateTimers.set(roomId, timerId);
  } catch (e) {
    console.error('❌ Error scheduling player card updates:', e?.message || e);
  }
}

function clearPlayerCardUpdateTimer(roomId) {
  const timerId = playerCardUpdateTimers.get(roomId);
  if (timerId) {
    clearTimeout(timerId);
    playerCardUpdateTimers.delete(roomId);
  }
}

function sendPlayerCardUpdatesNow(roomId) {
  void (async () => {
    try {
      const room = rooms.get(roomId);
      if (!room) return;

      const playerCardsData = await buildHostPlayerCardsData(room);

      // Send to all hosts in the room
      room.players.forEach((player, playerId) => {
        if (player.isHost) {
          const hostSocket = io.sockets.sockets.get(playerId);
          if (hostSocket) {
            hostSocket.emit('player-cards-update', playerCardsData);
          }
        }
      });

      showLog.routineLogThrottled(
        `player-cards-rt:${roomId}`,
        `📋 Real-time update: ${Object.keys(playerCardsData).length} player cards → host(s) in room ${roomId}`,
        routineServerLog,
        30_000,
      );
    } catch (e) {
      console.error('❌ Error sending real-time player card updates:', e?.message || e);
    }
  })();
}

// Legacy mark-only checkBingo removed (unused) — wins use validateBingoForPattern (Option B).
// Bingo pattern validation → server/game/validateBingo.js

// Helper function to get winning pattern positions for verification display
function getWinningPatternPositions(card, room, validationResult) {
  const pattern = room?.pattern || 'line';
  const playedSongIds = Array.isArray(room?.calledSongIds) ? [...room.calledSongIds] : [];
  
  // Include current song if it exists
  if (room?.currentSong?.id && !playedSongIds.includes(room.currentSong.id)) {
    playedSongIds.push(room.currentSong.id);
  }
  
  const isMarkedSquareValid = (square) => isMarkedSquareValidPlayed(square, playedSongIds);

  // Prize ladder: highlight the stages that actually matched.
  // Do not fall through to room.pattern — that stays on the first stage (often U)
  // and paints unmarked squares that are not part of the prize being awarded.
  if (validationResult?.ladderAward) {
    const fromResult = Array.isArray(validationResult.winningPositions)
      ? validationResult.winningPositions.map((p) => String(p))
      : [];
    const fromStages = [];
    for (const stage of validationResult.matchedStages || []) {
      for (const p of stage?.winningPositions || []) fromStages.push(String(p));
    }
    return [...new Set(fromResult.length ? fromResult : fromStages)];
  }
  
  if (pattern === 'composite' && Array.isArray(validationResult?.winningPositions) && validationResult.winningPositions.length > 0) {
    return validationResult.winningPositions;
  }

  if (pattern === 'custom' && Array.isArray(validationResult?.customWinningMask) && validationResult.customWinningMask.length > 0) {
    return validationResult.customWinningMask;
  }
  if (pattern === 'custom' && room?.customPattern && room.customPattern.size > 0) {
    return customPatternMaskVariantsSrv(room)[0] || [];
  }

  if (pattern === 'line' && Array.isArray(validationResult?.lineWinningPositions) && validationResult.lineWinningPositions.length > 0) {
    return validationResult.lineWinningPositions;
  }  
  if (pattern === 'full_card' || pattern === 'blackout') {
    // All 25 squares
    const positions = [];
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 5; col++) {
        positions.push(`${row}-${col}`);
      }
    }
    return positions;
  }
  
  if (pattern === 'four_corners') {
    return ['0-0', '0-4', '4-0', '4-4'];
  }
  
  if (pattern === 'x') {
    const positions = [];
    for (let i = 0; i < 5; i++) {
      positions.push(`${i}-${i}`);
      positions.push(`${i}-${4-i}`);
    }
    return positions;
  }
  
  if (pattern === 't') {
    return ['0-0', '0-1', '0-2', '0-3', '0-4', '1-2', '2-2', '3-2', '4-2'];
  }
  
  if (pattern === 'l') {
    return ['0-0', '1-0', '2-0', '3-0', '4-0', '4-1', '4-2', '4-3', '4-4'];
  }
  
  if (pattern === 'u') {
    return ['0-0', '1-0', '2-0', '3-0', '4-0', '0-4', '1-4', '2-4', '3-4', '4-4', '4-1', '4-2', '4-3'];
  }
  
  if (pattern === 'plus') {
    return ['2-0', '2-1', '2-2', '2-3', '2-4', '0-2', '1-2', '3-2', '4-2'];
  }
  
  // Default: line pattern - find which line won
  if (validationResult.valid && validationResult.type) {
    const type = validationResult.type;
    const positions = [];
    
    // Extract row/column number from type string like "Row 1" or "Column 3"
    if (type.startsWith('Row')) {
      const rowNum = parseInt(type.replace('Row ', '')) - 1;
      for (let col = 0; col < 5; col++) {
        positions.push(`${rowNum}-${col}`);
      }
    } else if (type.startsWith('Column')) {
      const colNum = parseInt(type.replace('Column ', '')) - 1;
      for (let row = 0; row < 5; row++) {
        positions.push(`${row}-${colNum}`);
      }
    } else if (type.includes('top-left to bottom-right')) {
      for (let i = 0; i < 5; i++) {
        positions.push(`${i}-${i}`);
      }
    } else if (type.includes('top-right to bottom-left')) {
      for (let i = 0; i < 5; i++) {
        positions.push(`${i}-${4-i}`);
      }
    }
    
    return positions;
  }
  
  // Fallback: return empty array if pattern not found
  return [];
}

// API Routes
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'TEMPO - Music Bingo Server Running' });
});

app.get('/api/rooms', (req, res) => {
  try {
    const list = Array.from(rooms.values()).map((room) => ({
      id: room.id,
      playerCount: getNonHostPlayerCount(room),
      gameState: room.gameState,
      pattern: room.pattern || 'line',
      started: room.gameState === 'playing',
      mixFinalized: !!room.mixFinalized,
      currentSong: room.currentSong
        ? { id: room.currentSong.id, name: room.currentSong.name, artist: room.currentSong.artist }
        : null
    }));
    // Filter archived rooms from the response
    const active = list.filter(r => !rooms.get(r.id)?.archived);
    res.json({ rooms: active });
  } catch (e) {
    res.status(500).json({ error: 'Failed to list rooms' });
  }
});

app.get('/api/rooms/:roomId', (req, res) => {
  const room = rooms.get(req.params.roomId);
  if (room) {
    const playedSongIds = syncCalledSongIdsFromPlaybackIndex(room);
    res.json({
      id: room.id,
      playerCount: getNonHostPlayerCount(room),
      gameState: room.gameState,
      isPlaying: room.gameState === 'playing',
      currentSong: room.currentSong,
      mixFinalized: !!room.mixFinalized,
      snippetLength: room.snippetLength,
      hybridInPersonPlusOnline: !!room.hybridInPersonPlusOnline,
      hasPlaylist: Array.isArray(room.playlistSongs) && room.playlistSongs.length > 0,
      playedSongIds,
      totalPlayedCount: playedSongIds.length,
    });
  } else {
    res.status(404).json({ error: 'Room not found' });
  }
});

/**
 * Public display: venue branding as soon as the room exists (HTTP races the socket join handshake).
 * No auth — same information shown on the projector splash; logo URL is host-configured public asset.
 */
app.get('/api/display/:roomId/venue-branding', async (req, res) => {
  try {
    const roomId = String(req.params.roomId || '').trim();
    if (!roomId || roomId.length > 80) {
      return res.status(400).json({ error: 'invalid_room_id' });
    }
    const room = rooms.get(roomId);
    if (!room) {
      return res.json({ ok: true, roomExists: false, venueBranding: null });
    }
    try {
      ensureRoomOwnerFromHostSocket(room);
      if (room.ownerUserId != null && db) {
        await resolveRoomVenueBranding(room);
      }
    } catch (e) {
      console.error('GET /api/display/:roomId/venue-branding resolve:', e?.message || e);
    }
    return res.json({
      ok: true,
      roomExists: true,
      venueBranding: venueBrandingForRoom(room),
    tipJar: tipJarForRoom(room),
    });
  } catch (e) {
    console.error('GET /api/display/:roomId/venue-branding', e);
    return res.status(500).json({ error: 'failed' });
  }
});

app.post('/api/rooms/:roomId/end', async (req, res) => {
  try {
    const { roomId } = req.params;
    const room = rooms.get(roomId);
    if (!room) return res.status(404).json({ error: 'Room not found' });
    try {
      stopLiveRoundTimers(roomId, room);
      room.gameState = 'ended';
      await pauseSpotifyForRoom(roomId, room);
      
      // Clean up temporary playlist
      if (room.temporaryPlaylistId) {
        spotifyFor(roomId).deleteTemporaryPlaylist(room.temporaryPlaylistId).catch(err => 
          console.warn('⚠️ Failed to delete temporary playlist:', err)
        );
        room.temporaryPlaylistId = null;
      }
      
      io.to(roomId).emit('game-ended', { roomId });
      return res.json({ success: true });
    } catch (e) {
      return res.status(500).json({ error: 'Failed to end game' });
    }
  } catch (e) {
    return res.status(500).json({ error: 'Failed to process request' });
  }
});

app.post('/api/rooms/:roomId/archive', (req, res) => {
  try {
    const { roomId } = req.params;
    const room = rooms.get(roomId);
    if (!room) return res.status(404).json({ error: 'Room not found' });
    room.archived = true;
    room.archivedAt = Date.now();
    return res.json({ success: true });
  } catch (e) {
    return res.status(500).json({ error: 'Failed to archive room' });
  }
});

// Serve React build (after API routes). Do it whenever build exists (prod or not)
if (hasClientBuild) {
  // Strong-cache hashed assets, but keep index.html no-cache so UI updates immediately.
  app.use(express.static(clientBuildPath, {
    etag: true,
    lastModified: true,
    setHeaders: (res, filePath) => {
      const ext = path.extname(filePath).toLowerCase();
      const isHtml = ext === '.html' || /index\.html$/i.test(filePath);
      if (isHtml) {
        // Ensure the HTML shell is always revalidated
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      } else if (/\.(js|css|png|jpg|jpeg|svg|ico|webp|woff2?|ttf|eot|map)$/i.test(ext)) {
        // Fingerprinted assets can be cached for a year
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        // Default
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
    }
  }));

  app.get(/^(?!\/api\/).*/, (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(clientBuildPath, 'index.html'));
  });
}

/** Scheme + host (+ port). Strips paths so PUBLIC_APP_URL can be a full URL without doubling `/api/auth/google/callback`. */
function publicAppOrigin() {
  const raw = (process.env.PUBLIC_APP_URL || process.env.CLIENT_APP_URL || '').trim();
  if (!raw) return '';
  let s = raw;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    return new URL(s).origin;
  } catch {
    return '';
  }
}

function publicAppOriginOrDefault() {
  return publicAppOrigin() || 'http://localhost:3000';
}

function getGoogleOAuthClient() {
  const base = publicAppOriginOrDefault();
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${base}/api/auth/google/callback`;
  return new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    redirectUri
  );
}

// --- Host account (Google) ---
app.get('/api/auth/google', (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(503).json({ error: 'Google OAuth not configured (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)' });
  }
  const client = getGoogleOAuthClient();
  const url = client.generateAuthUrl({
    access_type: 'offline',
    scope: ['openid', 'email', 'profile'],
    prompt: 'select_account',
    state: hostAuth.randomStateToken(),
  });
  res.redirect(302, url);
});

app.get('/api/auth/google/callback', async (req, res) => {
  const appBase = publicAppOriginOrDefault();
  try {
    if (!db) {
      return res.status(503).send('DATABASE_URL is required for host accounts.');
    }
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.status(503).send('Google OAuth not configured.');
    }
    const { code } = req.query;
    if (!code || typeof code !== 'string') {
      return res.redirect(302, `${appBase}/?auth_error=missing_code`);
    }
    const client = getGoogleOAuthClient();
    const r = await client.getToken(code);
    const tokens = r.tokens || r;
    if (!tokens.id_token) {
      return res.redirect(302, `${appBase}/?auth_error=no_id_token`);
    }
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const googleSub = payload?.sub;
    const email = payload?.email;
    const displayName = payload?.name || payload?.email;
    if (!googleSub) {
      return res.redirect(302, `${appBase}/?auth_error=no_sub`);
    }
    const normEmail = usersStore.normalizeHostEmail(email || '');
    /** TEMPO_APPROVED_HOSTS_ONLY=1: only allowlisted emails may obtain a host session (new and existing users). */
    if (usersStore.isApprovedHostsOnlyMode()) {
      if (!normEmail || !(await usersStore.isEmailAllowlistedForHostSignin(db, normEmail))) {
        return res.redirect(302, `${appBase}/?auth_error=not_invited`);
      }
    } else if (String(process.env.TEMPO_HOST_SIGNIN_MODE || '').trim().toLowerCase() === 'allowlist') {
      /** Legacy: new Google accounts only — existing users always sign in. Prefer TEMPO_APPROVED_HOSTS_ONLY=1 for full enforcement. */
      const existing = await usersStore.getUserByGoogleSub(db, googleSub);
      if (!existing) {
        const allowed = await usersStore.isEmailAllowlistedForHostSignin(db, normEmail);
        if (!allowed) {
          return res.redirect(302, `${appBase}/?auth_error=not_invited`);
        }
      }
    }
    const row = await usersStore.upsertUserByGoogle(db, {
      googleSub,
      email,
      displayName,
    });
    try {
      await organizationsStore.applyPendingInvitesForUser(db, row.id, normEmail || row.email || email);
    } catch (inviteErr) {
      console.error('applyPendingInvitesForUser:', inviteErr?.message || inviteErr);
    }
    const signedEmail = usersStore.normalizeHostEmail(normEmail || row.email || '');
    const token = hostAuth.signHostJwt(row.id, signedEmail);
    hostAuth.setSessionCookie(res, row.id, signedEmail);
    return res.redirect(302, `${appBase}/callback-google?token=${encodeURIComponent(token)}&userId=${row.id}`);
  } catch (e) {
    console.error('Google callback error:', e?.message || e);
    return res.redirect(302, `${appBase}/?auth_error=1`);
  }
});

async function publishGotLogin(row, password) {
  try {
    return await lkAccounts.publishFromGotAccount(db, row, password);
  } catch (error) {
    console.error('lk login:', error && error.message ? error.message : error);
    return null;
  }
}

function sharedLoginPayload(linked) {
  if (!linked) return {};
  return { lkAccountsUrl: linked.accountsUrl, lkExchange: linked.exchangeCode };
}

/** Player accounts (email/password) — separate from host Google OAuth. */
app.post('/api/player/signup', async (req, res) => {
  try {
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const row = await playerAccountsStore.createAccount(db, {
      email: body.email,
      password: body.password,
      displayName: body.displayName || body.display_name,
    });
    const token = playerAuth.setPlayerSessionCookie(res, row.id);
    const stats = await playerAccountsStore.getStats(db, row.id);
    const recentRounds = playerAccountsStore.roundHistoryPublicRows(
      await playerAccountsStore.listRecentRounds(db, row.id, 10),
    );
    const achievements = await playerAccountsStore.syncAchievementsFromStats(db, row.id);
    const linked = await publishGotLogin(row, body.password);
    return res.json({
      ok: true,
      token,
      user: playerAccountsStore.accountPublicRow(row),
      stats: playerAccountsStore.statsPublicRow(stats),
      recentRounds,
      achievements,
      ...lkAccounts.bridgeHint(),
      ...sharedLoginPayload(linked),
    });
  } catch (e) {
    console.error('POST /api/player/signup:', e?.message || e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Signup failed' });
  }
});

app.post('/api/player/login', async (req, res) => {
  try {
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const row = await lkAccounts.resolveGotLogin(db, body.email, body.password);
    const token = playerAuth.setPlayerSessionCookie(res, row.id);
    const stats = await playerAccountsStore.getStats(db, row.id);
    const recentRounds = playerAccountsStore.roundHistoryPublicRows(
      await playerAccountsStore.listRecentRounds(db, row.id, 10),
    );
    const achievements = await playerAccountsStore.syncAchievementsFromStats(db, row.id);
    const linked = await publishGotLogin(row, body.password);
    return res.json({
      ok: true,
      token,
      user: playerAccountsStore.accountPublicRow(row),
      stats: playerAccountsStore.statsPublicRow(stats),
      recentRounds,
      achievements,
      ...lkAccounts.bridgeHint(),
      ...sharedLoginPayload(linked),
    });
  } catch (e) {
    console.error('POST /api/player/login:', e?.message || e);
    res.status(401).json({ error: 'failed', message: e?.message || 'Login failed' });
  }
});

app.get('/api/player/me', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  try {
    let uid = playerAuth.getPlayerUserIdFromRequest(req);
    let adoptedToken = null;
    if (!uid) {
      try {
        const adopted = await lkAccounts.adoptLinkedPlayer(db, req, res);
        if (adopted && adopted.playerId != null) {
          uid = adopted.playerId;
          adoptedToken = adopted.token;
        }
      } catch (adoptErr) {
        console.error('lk adopt:', adoptErr?.message || adoptErr);
      }
    }
    if (!uid) return res.json({ user: null });
    if (!db) {
      return res.json({
        user: { id: uid },
        stats: playerAccountsStore.statsPublicRow(null),
        achievements: [],
      });
    }
    const row = await playerAccountsStore.getAccountById(db, uid);
    if (!row) return res.json({ user: null });
    const stats = await playerAccountsStore.getStats(db, uid);
    const recentRounds = playerAccountsStore.roundHistoryPublicRows(
      await playerAccountsStore.listRecentRounds(db, uid, 10),
    );
    // Backfill unlocks for accounts that earned counters before achievements shipped
    const achievements = await playerAccountsStore.syncAchievementsFromStats(db, uid);
    const rawJwt = playerAuth.getPlayerJwtRawFromRequest(req);
    return res.json({
      user: playerAccountsStore.accountPublicRow(row),
      stats: playerAccountsStore.statsPublicRow(stats),
      recentRounds,
      achievements,
      ...(rawJwt ? { playerToken: rawJwt } : adoptedToken ? { playerToken: adoptedToken } : {}),
      ...lkAccounts.bridgeHint(),
    });
  } catch (e) {
    console.error('GET /api/player/me:', e?.message || e);
    res.status(500).json({ error: 'failed', message: 'Failed to load player account' });
  }
});

app.patch('/api/player/profile', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  try {
    const uid = playerAuth.getPlayerUserIdFromRequest(req);
    if (!uid) return res.status(401).json({ error: 'unauthorized', message: 'Sign in required' });
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const patch = {};
    if (body.displayName != null || body.display_name != null) {
      patch.displayName = body.displayName || body.display_name;
    }
    if (body.avatar !== undefined) {
      let avatarVal = body.avatar;
      // Allow profile patch to also accept upload/URL fields (mirrors POST /api/player/avatar).
      if (body.dataUrl || body.imageBase64 || body.imageUrl || body.url) {
        avatarVal = await playerAvatarStore.resolveAvatarFromBody(body);
      } else if (typeof avatarVal === 'string' && /^https?:\/\//i.test(avatarVal.trim())) {
        avatarVal = await playerAvatarStore.mirrorRemoteUrl(avatarVal);
      } else {
        avatarVal = playerAvatarStore.sanitizeAvatarValue(avatarVal);
      }
      patch.avatar = avatarVal == null ? '' : avatarVal;
    }
    const row = await playerAccountsStore.updateProfile(db, uid, patch);
    try {
      await lkAccounts.pushProfile(row);
    } catch (linkErr) {
      console.error('lk profile:', linkErr?.message || linkErr);
    }
    return res.json({
      ok: true,
      user: playerAccountsStore.accountPublicRow(row),
    });
  } catch (e) {
    console.error('PATCH /api/player/profile:', e?.message || e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Could not update profile' });
  }
});

/** Upload / paste-URL / preset → stored avatar path (also persists for signed-in players). */
app.post('/api/player/avatar', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const avatar = await playerAvatarStore.resolveAvatarFromBody(body);
    if (avatar == null) {
      return res.status(400).json({ error: 'missing', message: 'Send avatar, dataUrl, imageBase64, or imageUrl.' });
    }
    const uid = playerAuth.getPlayerUserIdFromRequest(req);
    if (uid != null && db) {
      const row = await playerAccountsStore.updateProfile(db, uid, { avatar });
      try {
        await lkAccounts.pushProfile(row);
      } catch (linkErr) {
        console.error('lk avatar:', linkErr?.message || linkErr);
      }
      return res.json({
        ok: true,
        avatar,
        user: playerAccountsStore.accountPublicRow(row),
      });
    }
    return res.json({ ok: true, avatar });
  } catch (e) {
    console.error('POST /api/player/avatar:', e?.message || e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Could not save avatar' });
  }
});

app.post('/api/player/logout', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  playerAuth.clearPlayerSessionCookie(res);
  lkAccounts.clearSharedCookie(res);
  res.json({ ok: true });
});

app.get('/api/player/lk-public', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const url = lkAccounts.isEnabled()
    ? String(process.env.LK_ACCOUNTS_URL || '').trim().replace(/\/$/, '')
    : '';
  res.json({ lkAccountsUrl: url });
});

app.post('/api/player/password', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const uid = playerAuth.getPlayerUserIdFromRequest(req);
    if (!uid) return res.status(401).json({ error: 'unauthorized', message: 'Sign in required' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < playerAuth.MIN_PASSWORD_LEN) {
      return res.status(400).json({
        error: 'invalid',
        message: `Password must be at least ${playerAuth.MIN_PASSWORD_LEN} characters`,
      });
    }
    const row = await playerAccountsStore.getAccountForLink(db, uid);
    if (!row || !playerAuth.verifyPassword(currentPassword, row.password_hash)) {
      return res.status(400).json({ error: 'invalid', message: 'Current password is incorrect.' });
    }
    const passwordHash = playerAuth.hashPassword(newPassword);
    await playerAccountsStore.setPasswordHash(db, uid, passwordHash);
    let shared = false;
    try {
      const synced = await lkAccounts.syncChangedPassword(
        { ...row, password_hash: passwordHash },
        currentPassword,
      );
      shared = synced.shared;
      if (synced.id && row.lk_account_id !== synced.id) {
        await playerAccountsStore.attachLkAccountId(db, uid, synced.id);
      }
    } catch (linkErr) {
      console.error('lk password:', linkErr && linkErr.message ? linkErr.message : linkErr);
    }
    return res.json({
      ok: true,
      message: shared
        ? 'Password updated for all Liquid Kourage games.'
        : 'Password updated.',
    });
  } catch (e) {
    console.error('POST /api/player/password:', e?.message || e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Could not change the password' });
  }
});

app.post('/api/player/lk-bridge', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const uid = playerAuth.getPlayerUserIdFromRequest(req);
    if (!uid || !db || !lkAccounts.isEnabled()) return res.json({ ok: true });
    const linked = await lkAccounts.bridgeSession(db, uid);
    if (!linked) return res.json({ ok: true });
    return res.json({
      ok: true,
      lkAccountsUrl: linked.accountsUrl,
      lkExchange: linked.exchangeCode,
    });
  } catch (e) {
    console.error('POST /api/player/lk-bridge:', e?.message || e);
    return res.json({ ok: true });
  }
});

app.get('/api/auth/me', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    // 200 + { user: null } (not 401) so the SPA "am I a host?" probe does not look like a failed request in DevTools.
    if (!uid) return res.json({ user: null });
    const rawJwt = hostAuth.getHostJwtRawFromRequest(req);
    if (!db) {
      return res.json({
        user: { id: uid },
        ...(rawJwt ? { hostToken: rawJwt } : {}),
      });
    }
    const row = await usersStore.getUserById(db, uid);
    let organization = null;
    let orgRole = null;
    try {
      const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
      organization = ctx.organization;
      orgRole = ctx.role;
    } catch (orgErr) {
      console.error('GET /api/auth/me org context:', orgErr?.message || orgErr);
    }
    const billing =
      organization != null
        ? await billingStore.billingSummaryFromOrg(
            db,
            await billingStore.getOrganizationBillingRow(db, organization.id),
          )
        : await billingStore.billingSummaryFromOrg(db, null);
    return res.json({
      user: row ? { id: row.id, email: row.email, displayName: row.display_name } : { id: uid },
      organization: organization
        ? {
            id: organization.id,
            name: organization.name,
            role: orgRole,
            hasCustomSpotifyApp: !!(organization.spotify_client_id && String(organization.spotify_client_id).trim()),
          }
        : null,
      billing,
      ...(rawJwt ? { hostToken: rawJwt } : {}),
    });
  } catch (e) {
    res.status(500).json({ error: 'Failed to load user' });
  }
});

/**
 * After host logout, full-page redirect target (hardening — only allow our app surfaces).
 * Used by GET /api/auth/logout; fetch + Set-Cookie often fails to clear session across origins (CORS).
 */
function getLogoutRedirectTarget(req) {
  const fallback = `${publicAppOriginOrDefault()}/`;
  const raw = (req.query && (req.query.return || req.query.next)) || '';
  if (!raw || typeof raw !== 'string') return fallback;
  const s = raw.trim();
  if (s.length > 2048) return fallback;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return fallback;
    const o = u.origin;
    if (corsAllowedOrigins.includes(o)) return s;
    if (publicAppOriginForCors && o === publicAppOriginForCors) return s;
    if (/^https:\/\/[a-z0-9-]+\.liquidkourage\.com$/i.test(o)) return s;
    if (o.startsWith('https://') && /\.railway\.app$/i.test(o)) return s;
    if (o.startsWith('https://') && /\.vercel\.app$/i.test(o)) return s;
    if (/^http:\/\/localhost(:\d+)?$/.test(o) || /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(o)) return s;
  } catch (e) {
    /* ignore */
  }
  return fallback;
}

app.get('/api/auth/logout', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  hostAuth.clearSessionCookie(res);
  res.redirect(302, getLogoutRedirectTarget(req));
});

app.post('/api/auth/logout', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  hostAuth.clearSessionCookie(res);
  res.json({ success: true });
});

/** Shared secret for scripts/curl. Also send X-Admin-Secret so it never conflicts with a Bearer JWT. */
function verifyAdminSecret(req) {
  const secret = (process.env.TEMPO_ADMIN_SECRET || '').trim();
  if (!secret) return false;
  const h = req.headers['x-admin-secret'];
  if (typeof h === 'string' && h.trim() === secret) return true;
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    if (t === secret) return true;
  }
  return false;
}

function getAdminConfigured() {
  return (
    !!(process.env.TEMPO_ADMIN_SECRET || '').trim() ||
    !!(process.env.TEMPO_ADMIN_EMAILS || '').trim()
  );
}

/** Returns true if authorized; otherwise sends response and returns false. */
async function requireAdmin(req, res) {
  if (!getAdminConfigured()) {
    res.status(503).json({
      error: 'admin_not_configured',
      message:
        'Set TEMPO_ADMIN_EMAILS (comma-separated Google emails) and/or TEMPO_ADMIN_SECRET on the server.',
    });
    return false;
  }
  if (verifyAdminSecret(req)) return true;
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid || !db) {
    res.status(401).json({
      error: 'admin_session_required',
      message: 'Sign in with Google as an admin, or use X-Admin-Secret with the configured secret.',
    });
    return false;
  }
  const row = await usersStore.getUserById(db, uid);
  const email = usersStore.normalizeHostEmail(row?.email || '');
  if (email && getTempoAdminEmailSet().has(email)) return true;
  res.status(401).json({
    error: 'forbidden',
    message: 'This account is not listed in TEMPO_ADMIN_EMAILS.',
  });
  return false;
}

app.get('/api/admin/me', async (req, res) => {
  try {
    const adminConfigured = getAdminConfigured();
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (!uid || !db) {
      return res.json({
        admin: false,
        adminConfigured,
        signedIn: false,
        allowlistMode:
          usersStore.isApprovedHostsOnlyMode() ||
          String(process.env.TEMPO_HOST_SIGNIN_MODE || '').trim().toLowerCase() === 'allowlist',
        approvedHostsOnly: usersStore.isApprovedHostsOnlyMode(),
      });
    }
    const row = await usersStore.getUserById(db, uid);
    const email = usersStore.normalizeHostEmail(row?.email || '');
    const admin = !!(email && getTempoAdminEmailSet().has(email));
    return res.json({
      admin,
      adminConfigured,
      signedIn: true,
      email: row?.email ?? null,
      displayName: row?.display_name ?? null,
      allowlistMode:
        usersStore.isApprovedHostsOnlyMode() ||
        String(process.env.TEMPO_HOST_SIGNIN_MODE || '').trim().toLowerCase() === 'allowlist',
      approvedHostsOnly: usersStore.isApprovedHostsOnlyMode(),
    });
  } catch (e) {
    console.error('GET /api/admin/me:', e);
    res.status(500).json({ error: 'failed' });
  }
});

/**
 * Invite a host email so they can complete Google sign-in when TEMPO_HOST_SIGNIN_MODE=allowlist.
 * Also useful to record who is cleared before you turn allowlist on.
 */
app.post('/api/admin/host-allowlist', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const raw = typeof body.email === 'string' ? body.email : '';
    const email = usersStore.normalizeHostEmail(raw);
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'invalid_email', message: 'Provide { "email": "user@example.com" }' });
    }
    const row = await usersStore.addHostAllowlistEmail(db, email);
    return res.json({ ok: true, email: row.email, createdAt: row.created_at });
  } catch (e) {
    console.error('POST /api/admin/host-allowlist:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/**
 * One-shot host provisioning: allowlist + org (create or attach) + owner + optional credits/venue/co-hosts.
 * Does not create a Google user or connect Spotify — those remain host-side.
 */
app.post('/api/admin/setup-host', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = usersStore.normalizeHostEmail(typeof body.email === 'string' ? body.email : '');
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'invalid_email', message: 'Provide a valid host email.' });
    }

    const orgName = typeof body.orgName === 'string' ? body.orgName.trim() : '';
    const existingOrgIdRaw = body.organizationId;
    const existingOrgId =
      existingOrgIdRaw === null || existingOrgIdRaw === undefined || existingOrgIdRaw === ''
        ? null
        : parseInt(String(existingOrgIdRaw), 10);
    if (existingOrgId != null && !Number.isFinite(existingOrgId)) {
      return res.status(400).json({ error: 'invalid_org', message: 'organizationId must be a number.' });
    }
    if (!orgName && existingOrgId == null) {
      return res.status(400).json({
        error: 'org_required',
        message: 'Provide orgName (create new) or organizationId (attach existing).',
      });
    }

    const spotifyClientId = typeof body.spotifyClientId === 'string' ? body.spotifyClientId.trim() : '';
    const spotifyClientSecret =
      typeof body.spotifyClientSecret === 'string' ? body.spotifyClientSecret.trim() : '';
    const creditsRaw = Math.round(Number(body.credits));
    const credits = Number.isFinite(creditsRaw) && creditsRaw > 0 ? creditsRaw : 0;
    const makeOwner = body.makeOwner !== false;
    const coHostEmails = Array.isArray(body.coHostEmails)
      ? body.coHostEmails
          .map((e) => usersStore.normalizeHostEmail(String(e || '')))
          .filter((e) => e && e.includes('@') && e !== email)
      : [];
    const venuePatch =
      body.venueSettings && typeof body.venueSettings === 'object' ? body.venueSettings : null;

    await usersStore.addHostAllowlistEmail(db, email);

    let organization;
    let createdOrg = false;
    if (existingOrgId != null) {
      organization = await organizationsStore.getOrganizationById(db, existingOrgId);
      if (!organization) {
        return res.status(404).json({ error: 'org_not_found', message: `Organization ${existingOrgId} not found.` });
      }
      if (makeOwner) {
        await organizationsStore.setPendingOwnerEmail(db, existingOrgId, email);
      }
    } else {
      organization = await organizationsStore.createProvisionedOrganization(db, {
        name: orgName,
        spotifyClientId: spotifyClientId || undefined,
        spotifyClientSecret: spotifyClientSecret || undefined,
        pendingOwnerEmail: makeOwner ? email : null,
      });
      createdOrg = true;
    }

    const orgId = Number(organization.id);
    await organizationsStore.inviteHostToOrganization(db, {
      organizationId: orgId,
      email,
      invitedByUserId: null,
    });

    const existingUser = await usersStore.getUserByEmail(db, email);
    let ownerStatus = 'pending_first_login';
    let userId = existingUser?.id ?? null;
    if (existingUser) {
      await organizationsStore.setUserOrganizationId(db, existingUser.id, orgId);
      if (makeOwner) {
        await organizationsStore.setOrganizationOwner(db, orgId, existingUser.id);
        ownerStatus = 'owner_set';
      } else {
        ownerStatus = 'member_attached';
      }
      userId = existingUser.id;
    }

    for (const co of coHostEmails) {
      try {
        await organizationsStore.inviteHostToOrganization(db, {
          organizationId: orgId,
          email: co,
          invitedByUserId: userId,
        });
      } catch (coErr) {
        console.warn('setup-host co-host invite failed:', co, coErr?.message || coErr);
      }
    }

    if (venuePatch) {
      try {
        await organizationsStore.patchOrganizationVenueSettings(db, orgId, venuePatch);
      } catch (venueErr) {
        console.warn('setup-host venue patch failed:', venueErr?.message || venueErr);
      }
    }

    let creditSummary = null;
    if (credits > 0) {
      await billingStore.eventCredits.grantCredits(db, orgId, {
        amount: credits,
        source: 'admin',
        note: `Admin setup-host for ${email}`,
      });
      creditSummary = await billingStore.eventCredits.getCreditSummary(db, orgId);
    }

    const remainingHostSteps = [
      existingUser ? null : 'Sign in with Google as Host (creates their account)',
      'Paste their own Spotify app Client ID and secret (Account or Connection)',
      'Connect Spotify Premium in TEMPO',
      'Create a room and run a show',
    ].filter(Boolean);

    return res.json({
      ok: true,
      email,
      userId,
      userExisted: !!existingUser,
      organization: {
        id: orgId,
        name: organization.name || orgName || null,
        created: createdOrg,
        hasTenantSpotify: !!(organization.spotify_client_id || spotifyClientId),
      },
      ownerStatus,
      creditsGranted: credits,
      credits: creditSummary,
      coHostsInvited: coHostEmails,
      remainingHostSteps,
    });
  } catch (e) {
    console.error('POST /api/admin/setup-host:', e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.get('/api/admin/host-allowlist', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const rows = await usersStore.listHostAllowlist(db);
    return res.json({ emails: rows });
  } catch (e) {
    console.error('GET /api/admin/host-allowlist:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.delete('/api/admin/host-allowlist', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const raw = typeof body.email === 'string' ? body.email : '';
    const email = usersStore.normalizeHostEmail(raw);
    if (!email) {
      return res.status(400).json({ error: 'invalid_email', message: 'Provide { "email": "..." } in body.' });
    }
    const removed = await usersStore.removeHostAllowlistEmail(db, email);
    return res.json({ ok: true, removed: !!removed, email });
  } catch (e) {
    console.error('DELETE /api/admin/host-allowlist:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/** Enterprise: tenant-specific Spotify Developer apps (credentials encrypted with TEMPO_ORG_CREDENTIALS_KEY). */
app.get('/api/admin/organizations', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const organizations = await organizationsStore.listOrganizations(db);
    res.json({ organizations });
  } catch (e) {
    console.error('GET /api/admin/organizations:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/** Admin: examine orgs + hosts (Spotify link status, no secrets). */
app.get('/api/admin/orgs-hosts', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const overview = await organizationsStore.getAdminOrgsHostsOverview(db);
    res.json({ ok: true, ...overview });
  } catch (e) {
    console.error('GET /api/admin/orgs-hosts:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/admin/organizations', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const organization = await organizationsStore.createOrganization(db, {
      name: body.name,
      spotifyClientId: body.spotifyClientId,
      spotifyClientSecret: body.spotifyClientSecret,
    });
    res.json({ ok: true, organization });
  } catch (e) {
    console.error('POST /api/admin/organizations:', e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.patch('/api/admin/users/:userId/organization', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const userId = parseInt(req.params.userId, 10);
    if (!Number.isFinite(userId)) {
      return res.status(400).json({ error: 'invalid_user_id', message: 'userId must be a number.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const raw = body.organizationId;
    const organizationId =
      raw === null || raw === undefined || raw === '' ? null : parseInt(String(raw), 10);
    if (organizationId != null && !Number.isFinite(organizationId)) {
      return res.status(400).json({ error: 'invalid_organization_id', message: 'organizationId must be a number or null.' });
    }
    const result = await organizationsStore.setUserOrganizationId(db, userId, organizationId);
    await organizationsStore.primeTenantSpotifyCredentials(db, multiTenantSpotify, userId);
    res.json({ ok: true, ...result });
  } catch (e) {
    console.error('PATCH /api/admin/users/:userId/organization:', e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.get('/api/admin/organizations/:id', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id', message: 'Invalid organization id.' });
    }
    const org = await organizationsStore.getOrganizationById(db, id);
    if (!org) return res.status(404).json({ error: 'not_found', message: 'Organization not found.' });
    res.json({ organization: org });
  } catch (e) {
    console.error('GET /api/admin/organizations/:id:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.patch('/api/admin/organizations/:id', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id', message: 'Invalid organization id.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const patch = body.venueSettings;
    if (patch == null || typeof patch !== 'object') {
      return res.status(400).json({
        error: 'invalid_body',
        message: 'Provide { "venueSettings": { ... } } with venue / corporate fields.',
      });
    }
    const venueSettings = await organizationsStore.patchOrganizationVenueSettings(db, id, patch);
    res.json({ ok: true, venueSettings });
  } catch (e) {
    console.error('PATCH /api/admin/organizations/:id:', e);
    const msg = e?.message || 'Failed';
    const code = msg === 'organization not found' ? 404 : 400;
    res.status(code).json({ error: 'failed', message: msg });
  }
});

/** Admin: update or clear tenant Spotify client id/secret for an existing org (plaintext in body → encrypted). */
app.put('/api/admin/organizations/:id/spotify', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id', message: 'Invalid organization id.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await organizationsStore.updateOrganizationSpotifyCredentials(db, id, {
      spotifyClientId: body.spotifyClientId,
      spotifyClientSecret: body.spotifyClientSecret,
      clear: body.clear === true,
    });
    for (const uid of result.memberUserIds || []) {
      await organizationsStore.primeTenantSpotifyCredentials(db, multiTenantSpotify, uid);
    }
    res.json({
      ok: true,
      organization: {
        id: result.id,
        name: result.name,
        spotify_client_id: result.spotify_client_id,
        hasSpotifySecret: result.hasSpotifySecret,
      },
      membersReprimed: (result.memberUserIds || []).length,
      note: result.spotify_client_id
        ? 'Tenant Spotify app updated. Hosts on this org must Connect Spotify again if the client id changed.'
        : 'Tenant Spotify app cleared — hosts on this org use the platform Spotify app.',
    });
  } catch (e) {
    console.error('PUT /api/admin/organizations/:id/spotify:', e);
    const msg = e?.message || 'Failed';
    const code = msg === 'organization not found' ? 404 : 400;
    res.status(code).json({ error: 'failed', message: msg });
  }
});

/** Hints for onboarding tenant Spotify apps: exact redirect URIs and encryption key status. */
app.get('/api/admin/spotify-tenant-setup', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    res.json({
      spotifyDashboardUrl: 'https://developer.spotify.com/dashboard',
      redirectUris: collectSpotifySpaRedirectUrisForAdmin(),
      orgEncryptionKeyConfigured: credentialCrypto.isOrgCredentialsKeyConfigured(),
    });
  } catch (e) {
    console.error('GET /api/admin/spotify-tenant-setup:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/**
 * Platform Spotify Developer app (hosts on the default / allowlisted API — not tenant org apps).
 * Admin can rotate client id/secret after Spotify 429 app recreations without Railway redeploy.
 */
app.get('/api/admin/platform-spotify-app', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    const platformSpotifyCredentials = require('./platformSpotifyCredentials');
    if (db) await platformSpotifyCredentials.refreshFromDb(db);
    res.json({
      ok: true,
      ...platformSpotifyCredentials.getAdminStatus(),
      spotifyDashboardUrl: 'https://developer.spotify.com/dashboard',
      redirectUris: collectSpotifySpaRedirectUrisForAdmin(),
      note:
        'Hosts without a tenant Spotify app use these credentials. Changing client id invalidates existing Spotify refresh tokens — those hosts must Connect Spotify again.',
    });
  } catch (e) {
    console.error('GET /api/admin/platform-spotify-app:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.put('/api/admin/platform-spotify-app', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) {
      return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    }
    const platformSpotifyCredentials = require('./platformSpotifyCredentials');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const adminUid = hostAuth.getHostUserIdFromRequest(req);
    const status = await platformSpotifyCredentials.savePlatformCredentials(db, {
      clientId: body.clientId,
      clientSecret: body.clientSecret,
      updatedByUserId: adminUid,
    });
    if (typeof multiTenantSpotify.invalidateAllServices === 'function') {
      multiTenantSpotify.invalidateAllServices();
    }
    res.json({
      ok: true,
      ...status,
      note: 'Saved. Platform hosts must re-connect Spotify if the client id changed.',
    });
  } catch (e) {
    console.error('PUT /api/admin/platform-spotify-app:', e);
    const msg = e?.message || 'Failed';
    const code =
      msg === 'database_required'
        ? 503
        : msg.includes('TEMPO_ORG_CREDENTIALS_KEY') ||
            msg === 'client_id_required' ||
            msg === 'client_secret_required' ||
            msg === 'client_secret_required_reenter'
          ? 400
          : 500;
    res.status(code).json({ error: 'failed', message: msg });
  }
});

app.delete('/api/admin/platform-spotify-app', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) {
      return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    }
    const platformSpotifyCredentials = require('./platformSpotifyCredentials');
    const status = await platformSpotifyCredentials.clearPlatformCredentials(db);
    if (typeof multiTenantSpotify.invalidateAllServices === 'function') {
      multiTenantSpotify.invalidateAllServices();
    }
    res.json({
      ok: true,
      ...status,
      note: 'Cleared DB override — using Railway SPOTIFY_CLIENT_ID / SECRET again.',
    });
  } catch (e) {
    console.error('DELETE /api/admin/platform-spotify-app:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/** Self-serve organization portal (owner invites hosts; org-level pay-as-you-like billing). */
app.get('/api/org/me', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    const orgRow = ctx.organization
      ? await billingStore.getOrganizationBillingRow(db, ctx.organization.id)
      : null;
    const billing = await billingStore.billingSummaryFromOrg(db, orgRow || ctx.organization);
    const payments =
      ctx.organization && ctx.role === 'owner'
        ? await billingStore.listOrgPayments(db, ctx.organization.id, 15)
        : [];
    const invites =
      ctx.organization && ctx.role === 'owner'
        ? await organizationsStore.listOrganizationInvites(db, ctx.organization.id)
        : [];
    const members =
      ctx.organization ? await organizationsStore.listOrganizationMembers(db, ctx.organization.id) : [];
    let tipJar = null;
    if (ctx.organization?.id) {
      tipJar = await tipsStore.getTipJarForOrganization(db, ctx.organization.id);
    }
    return res.json({
      role: ctx.role,
      organization: ctx.organization,
      members,
      invites,
      payments,
      billing,
      tipJar,
    });
  } catch (e) {
    console.error('GET /api/org/me:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/** Host tip jar settings (stored on organization venue_settings.tipJar). */
app.get('/api/org/tip-jar', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization?.id) {
      return res.status(400).json({
        error: 'no_organization',
        message: 'Join or create an organization before setting up tipping.',
      });
    }
    await tipsStore.ensureHostTipsTable(db);
    let tipJar = await tipsStore.getTipJarForOrganization(db, ctx.organization.id);
    try {
      tipJar = await tipsStore.refreshConnectStatus(db, ctx.organization.id);
    } catch (e) {
      console.warn('[tips] refresh connect status:', e?.message || e);
    }
    return res.json({
      tipJar,
      public: tipsStore.tipJarPublicPayload(tipJar),
      stripeConfigured: !!(process.env.STRIPE_SECRET_KEY || '').trim(),
    });
  } catch (e) {
    console.error('GET /api/org/tip-jar:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.put('/api/org/tip-jar', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization?.id) {
      return res.status(400).json({ error: 'no_organization' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const tipJar = await tipsStore.patchTipJarForOrganization(db, ctx.organization.id, body);
    // Refresh live rooms owned by this host so players see tip jar updates.
    for (const [roomId, room] of rooms) {
      if (Number(room.ownerUserId) !== Number(uid)) continue;
      try {
        await resolveRoomVenueBranding(room);
        emitRoomTipJar(roomId, room);
      } catch {
        /* ignore */
      }
    }
    return res.json({ tipJar, public: tipsStore.tipJarPublicPayload(tipJar) });
  } catch (e) {
    console.error('PUT /api/org/tip-jar:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/org/tip-jar/stripe-connect/onboard', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required' });
    if (!(process.env.STRIPE_SECRET_KEY || '').trim()) {
      return res.status(503).json({ error: 'stripe_not_configured' });
    }
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization?.id) {
      return res.status(400).json({ error: 'no_organization' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await tipsStore.createConnectOnboardingLink(db, {
      organizationId: ctx.organization.id,
      hostUserId: uid,
      returnPath: typeof body.returnPath === 'string' ? body.returnPath : '/org',
    });
    return res.json({ url: result.url, accountId: result.accountId });
  } catch (e) {
    console.error('POST /api/org/tip-jar/stripe-connect/onboard:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/** Player: create Stripe Checkout for a tip to the room host (Connect destination). */
app.post('/api/rooms/:roomId/tips/checkout', async (req, res) => {
  try {
    const roomId = String(req.params.roomId || '').trim();
    if (!roomId || roomId.length > 80) {
      return res.status(400).json({ error: 'invalid_room_id' });
    }
    if (!db) return res.status(503).json({ error: 'database_required' });
    if (!(process.env.STRIPE_SECRET_KEY || '').trim()) {
      return res.status(503).json({ error: 'stripe_not_configured' });
    }
    const room = rooms.get(roomId);
    if (!room) return res.status(404).json({ error: 'room_not_found' });
    try {
      ensureRoomOwnerFromHostSocket(room);
      await resolveRoomVenueBranding(room);
    } catch {
      /* ignore */
    }
    const orgId = room.dbOrganizationId;
    if (!orgId) {
      return res.status(400).json({
        error: 'no_organization',
        message: 'This host has no organization for tipping.',
      });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const amountCents = body.amountCents;
    const playerName = typeof body.playerName === 'string' ? body.playerName : '';
    const playerId = typeof body.playerId === 'string' ? body.playerId : '';
    const checkout = await tipsStore.createHostTipCheckout(db, {
      organizationId: orgId,
      roomId,
      amountCents,
      playerId,
      playerName,
    });
    return res.json({ ok: true, url: checkout.url, amountCents: checkout.amountCents });
  } catch (e) {
    const code = e?.code || 'failed';
    const status =
      code === 'tips_disabled' || code === 'tips_card_unavailable' || code === 'tips_bad_amount'
        ? 400
        : 500;
    if (status === 500) console.error('POST /api/rooms/:roomId/tips/checkout:', e);
    return res.status(status).json({ error: code, message: e?.message || 'Failed' });
  }
});

/** Host: recent card tips and tip-app opens for this organization / room. */
app.get('/api/org/tips', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization?.id) {
      return res.status(400).json({
        error: 'no_organization',
        message: 'Join or create an organization before viewing tips.',
      });
    }
    const roomId = typeof req.query.roomId === 'string' ? req.query.roomId.trim() : '';
    const tips = await tipsStore.listHostTips(db, {
      organizationId: ctx.organization.id,
      roomId: roomId || null,
      limit: 50,
    });
    const tipJar = await tipsStore.getTipJarForOrganization(db, ctx.organization.id);
    const raisedCents = await tipsStore.sumHostTipsRaised(db, {
      organizationId: ctx.organization.id,
      roomId: roomId || null,
    });
    return res.json({
      tips,
      raisedCents,
      goalCents: tipJar.nightGoalCents || 0,
    });
  } catch (e) {
    console.error('GET /api/org/tips:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/** Player: opened Venmo / Cash App / PayPal / other tip link. Not a confirmed payment. */
app.post('/api/rooms/:roomId/tips/opened', async (req, res) => {
  try {
    const roomId = String(req.params.roomId || '').trim();
    if (!roomId || roomId.length > 80) {
      return res.status(400).json({ error: 'invalid_room_id' });
    }
    const room = rooms.get(roomId);
    if (!room) return res.status(404).json({ error: 'room_not_found' });
    try {
      ensureRoomOwnerFromHostSocket(room);
      await resolveRoomVenueBranding(room);
    } catch {
      /* ignore */
    }
    const orgId = room.dbOrganizationId;
    if (!orgId) {
      return res.status(400).json({
        error: 'no_organization',
        message: 'This host has no organization for tipping.',
      });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rail = tipsStore.normalizeTipOpenRail(body.rail);
    const playerName = typeof body.playerName === 'string' ? body.playerName : '';
    const playerId = typeof body.playerId === 'string' ? body.playerId : '';
    if (!rail) {
      return res.status(400).json({ error: 'tips_bad_rail', message: 'Unknown tip link.' });
    }
    const playerKey = String(playerId || playerName || 'anon').slice(0, 80);
    if (!shouldAcceptTipOpen(roomId, playerKey, rail)) {
      return res.json({ ok: true, duplicate: true });
    }

    let tip = null;
    if (db) {
      tip = await tipsStore.recordHostTipOpen(db, {
        organizationId: orgId,
        roomId,
        playerId,
        playerName,
        amountCents: body.amountCents,
        rail,
      });
    } else {
      const tipJar = room.tipJar || {};
      if (!tipsStore.tipJarHasOpenRail(tipJar, rail)) {
        return res.status(400).json({ error: 'tips_rail_unavailable', message: 'That tip link is not available.' });
      }
      const cents = tipsStore.clampTipAmountCents(body.amountCents);
      if (cents == null) {
        return res.status(400).json({ error: 'tips_bad_amount', message: 'Tip amount is out of range.' });
      }
      tip = {
        id: `open-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        room_id: roomId,
        player_name: playerName,
        amount_cents: cents,
        currency: 'usd',
        rail,
        status: 'opened',
        created_at: new Date().toISOString(),
      };
    }

    const payload = tipsStore.hostTipPublicPayload(tip);
    if (payload) {
      rememberRoomTip(room, payload);
      emitToHostOnly(roomId, room, 'host-tip-received', payload);
    }
    return res.json({ ok: true, tip: payload });
  } catch (e) {
    const code = e?.code || 'failed';
    const status =
      code === 'tips_disabled' ||
      code === 'tips_rail_unavailable' ||
      code === 'tips_bad_amount' ||
      code === 'tips_bad_rail'
        ? 400
        : 500;
    if (status === 500) console.error('POST /api/rooms/:roomId/tips/opened:', e);
    return res.status(status).json({ error: code, message: e?.message || 'Failed' });
  }
});

/** Host: mark a Venmo / Cash App / PayPal open as received so it can count toward the night goal. */
app.post('/api/org/tips/:tipId/received', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization?.id) {
      return res.status(400).json({ error: 'no_organization' });
    }
    const row = await tipsStore.markHostTipReceived(db, {
      organizationId: ctx.organization.id,
      tipId: req.params.tipId,
    });
    if (!row) {
      return res.status(404).json({ error: 'tip_not_found', message: 'That tip is not waiting to be marked received.' });
    }
    const payload = tipsStore.hostTipPublicPayload(row);
    const roomId = payload?.roomId ? String(payload.roomId) : '';
    const room = roomId ? rooms.get(roomId) : null;
    if (room && payload) {
      await noteConfirmedRoomTip(roomId, room, payload);
    }
    const raisedCents = await tipsStore.sumHostTipsRaised(db, {
      organizationId: ctx.organization.id,
      roomId: roomId || null,
    });
    return res.json({ ok: true, tip: payload, raisedCents });
  } catch (e) {
    console.error('POST /api/org/tips/:tipId/received:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/**
 * Host self-serve Spotify Developer app. Each host brings their own app so they
 * are not one of the five users on the platform app.
 */
app.get('/api/org/spotify-app', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    let role = null;
    let organizationId = null;
    let clientId = '';
    if (db) {
      const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
      role = ctx.role || null;
      organizationId = ctx.organization?.id ?? null;
      clientId = String(ctx.organization?.spotify_client_id || '').trim();
    }
    return res.json({
      ok: true,
      role,
      organizationId,
      hasOwnApp: !!clientId,
      clientIdPrefix: clientId ? clientId.slice(0, 8) : null,
      canEdit: !organizationId || role === 'owner',
      dashboardUrl: 'https://developer.spotify.com/dashboard',
      redirectUris: collectSpotifySpaRedirectUrisForAdmin(),
    });
  } catch (e) {
    console.error('GET /api/org/spotify-app:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.put('/api/org/spotify-app', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    let ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization) {
      const user = await usersStore.getUserById(db, uid);
      const fromProfile = String(user?.display_name || user?.email || 'My shows').trim().slice(0, 80);
      const orgName = fromProfile.length >= 2 ? fromProfile : 'My shows';
      await organizationsStore.createSelfServeOrganization(db, { name: orgName, ownerUserId: uid });
      ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    }
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({
        error: 'forbidden',
        message: 'Only the organization owner can save the Spotify app.',
      });
    }
    const result = await organizationsStore.updateOrganizationSpotifyCredentials(db, ctx.organization.id, {
      spotifyClientId: body.clientId || body.spotifyClientId,
      spotifyClientSecret: body.clientSecret || body.spotifyClientSecret,
    });
    for (const memberId of result.memberUserIds || []) {
      await organizationsStore.primeTenantSpotifyCredentials(db, multiTenantSpotify, memberId);
    }
    const savedId = String(result.spotify_client_id || '').trim();
    return res.json({
      ok: true,
      organizationId: result.id,
      hasOwnApp: !!savedId,
      clientIdPrefix: savedId ? savedId.slice(0, 8) : null,
    });
  } catch (e) {
    console.error('PUT /api/org/spotify-app:', e);
    const msg = e?.message || 'Failed';
    res.status(400).json({ error: 'failed', message: msg });
  }
});

app.post('/api/org', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const organization = await organizationsStore.createSelfServeOrganization(db, {
      name: body.name,
      ownerUserId: uid,
    });
    return res.json({ ok: true, organization });
  } catch (e) {
    console.error('POST /api/org:', e);
    const msg = e?.message || 'Failed';
    const code = msg.includes('already') ? 409 : 400;
    res.status(code).json({ error: 'failed', message: msg });
  }
});

app.post('/api/org/invites', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({ error: 'forbidden', message: 'Only the organization owner can invite hosts.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const invite = await organizationsStore.inviteHostToOrganization(db, {
      organizationId: ctx.organization.id,
      email: body.email,
      invitedByUserId: uid,
    });
    return res.json({ ok: true, invite });
  } catch (e) {
    console.error('POST /api/org/invites:', e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.delete('/api/org/invites', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({ error: 'forbidden', message: 'Only the organization owner can manage invites.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await organizationsStore.removeOrganizationInvite(db, {
      organizationId: ctx.organization.id,
      email: body.email,
    });
    return res.json({ ok: true, ...result });
  } catch (e) {
    console.error('DELETE /api/org/invites:', e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/** Recent events for the signed-in host's org — lets hosts confirm past events closed (auto-expire after 36h). */
app.get('/api/org/events', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization) return res.json({ events: [] });
    const rows = await billingStore.eventCredits.listRecentOrgEvents(db, ctx.organization.id, 20);
    const toIso = (v) => (v instanceof Date ? v.toISOString() : v != null ? String(v) : null);
    return res.json({
      events: rows.map((r) => ({
        id: r.id,
        roomId: r.room_id,
        // Auto-expired actives read as closed to hosts — nothing for them to clean up.
        status: r.expired ? 'expired' : r.status,
        creditConsumed: !!r.credit_consumed,
        activatedAt: toIso(r.activated_at),
        closesAt: toIso(r.closes_at),
        closedAt: toIso(r.closed_at),
        roundsStarted: Number(r.rounds_started) || 0,
        songsPlayed: Number(r.songs_played) || 0,
        playerPeak: Number(r.player_peak) || 0,
      })),
    });
  } catch (e) {
    console.error('GET /api/org/events:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/**
 * Org owner read-only: cloud prep backup for a room hosted by a member of this org.
 * Does not join the room, mutate prep, or affect live host/player/display sessions.
 */
app.get('/api/org/events/:roomId/prep', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({
        error: 'forbidden',
        message: 'Only the organization owner can view another host’s saved prep.',
      });
    }
    const roomId = sanitizeHostPrepRoomId(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'invalid_room_id' });

    const row = await hostRoomPrepStore.getOrgMemberPrepByRoomId(db, ctx.organization.id, roomId);
    if (!row) {
      return res.status(404).json({
        error: 'not_found',
        message: 'No cloud prep backup found for this room from a host in your organization.',
      });
    }
    const p = row.payload && typeof row.payload === 'object' ? row.payload : {};
    const updatedAt =
      row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : row.updatedAt != null
          ? String(row.updatedAt)
          : null;
    return res.json({
      roomId,
      hostUserId: row.userId,
      hostEmail: row.hostEmail,
      hostDisplayName: row.hostDisplayName,
      updatedAt,
      currentRoundIndex: typeof p.currentRoundIndex === 'number' ? p.currentRoundIndex : -1,
      rounds: Array.isArray(p.rounds) ? p.rounds : [],
    });
  } catch (e) {
    console.error('GET /api/org/events/:roomId/prep:', e?.message || e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.get('/api/org/billing/setup', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({ error: 'forbidden', message: 'Only the organization owner can view billing setup.' });
    }
    return res.json({ ok: true, setup: billingStore.billingSetupStatus(req) });
  } catch (e) {
    console.error('GET /api/org/billing/setup:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/org/claim-ownership', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization) {
      return res.status(400).json({ error: 'no_org', message: 'Join or create an organization first.' });
    }
    if (ctx.role === 'owner') {
      return res.json({ ok: true, role: 'owner', organization: ctx.organization });
    }
    const result = await organizationsStore.claimOrganizationOwnership(db, uid, ctx.organization.id);
    const refreshed = await organizationsStore.getUserOrganizationContext(db, uid);
    return res.json({ ok: true, ...result, organization: refreshed.organization, role: refreshed.role });
  } catch (e) {
    console.error('POST /api/org/claim-ownership:', e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/org/billing/checkout', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({ error: 'forbidden', message: 'Only the organization owner can pay for the organization.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const checkout = await billingStore.createPayAsYouLikeCheckout(db, {
      organizationId: ctx.organization.id,
      orgName: ctx.organization.name,
      amountCents: body.amountCents,
      hostUserId: uid,
    });
    return res.json({ ok: true, ...checkout });
  } catch (e) {
    console.error('POST /api/org/billing/checkout:', e);
    const msg = e?.message || 'Failed';
    const code = msg.includes('Stripe') || msg.includes('Amount') ? 400 : 500;
    res.status(code).json({ error: 'failed', message: msg });
  }
});

app.get('/api/org/billing/tiers', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    return res.json({
      ok: true,
      tiers: billingStore.getSubscriptionTiers().map(({ key, label, usd }) => ({ key, label, usd })),
      subscriptionsConfigured: billingStore.isSubscriptionsConfigured(),
    });
  } catch (e) {
    console.error('GET /api/org/billing/tiers:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/org/billing/subscribe', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({ error: 'forbidden', message: 'Only the organization owner can subscribe for the organization.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    let tierKey = String(body.tierKey || body.tier_key || '').trim().toLowerCase();
    const priceId = String(body.priceId || body.price_id || '').trim();
    if (!tierKey && priceId) {
      const tier = billingStore.getSubscriptionTiers().find((t) => t.priceId === priceId);
      tierKey = tier?.key || '';
    }
    if (!tierKey) {
      return res.status(400).json({ error: 'invalid', message: 'tierKey is required' });
    }
    const checkout = await billingStore.createSubscriptionCheckout(db, {
      organizationId: ctx.organization.id,
      orgName: ctx.organization.name,
      tierKey,
      priceId: priceId || undefined,
      billingInterval: body.billingInterval || body.billing_interval || 'month',
      hostUserId: uid,
      promoCode: body.promoCode || body.promo_code || '',
    });
    return res.json({ ok: true, ...checkout });
  } catch (e) {
    console.error('POST /api/org/billing/subscribe:', e);
    const msg = e?.message || 'Failed';
    const code = msg.includes('Stripe') || msg.includes('subscription') || msg.includes('configured') ? 400 : 500;
    res.status(code).json({ error: 'failed', message: msg });
  }
});

app.post('/api/org/billing/portal', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({ error: 'forbidden', message: 'Only the organization owner can manage billing.' });
    }
    const portal = await billingStore.createBillingPortalSession(db, {
      organizationId: ctx.organization.id,
    });
    return res.json({ ok: true, ...portal });
  } catch (e) {
    console.error('POST /api/org/billing/portal:', e);
    const msg = e?.message || 'Failed';
    res.status(400).json({ error: 'failed', message: msg });
  }
});

app.get('/api/org/event-status', async (req, res) => {
  try {
    const access = await resolveHostRoomForOrgBilling(req, res, req.query.roomId);
    if (!access) return;
    const { roomId, orgRow } = access;
    if (!billingStore.isBillingReady()) {
      return res.json({ ok: true, billingReady: false, skipped: true });
    }
    if (!orgRow) {
      return res.json({ ok: true, billingReady: true, noOrg: true, active: false });
    }
    const credits = await billingStore.eventCredits.getCreditSummary(db, orgRow.id);
    const ev = await billingStore.eventCredits.getActiveEventForRoom(db, orgRow.id, roomId);
    return res.json({
      ok: true,
      billingReady: true,
      active: !!ev,
      trialActive: billingStore.eventCredits.isTrialActive(orgRow),
      enterpriseUnlimited:
        billingStore.eventCredits.isEnterpriseTier(orgRow.subscription_tier) &&
        ['active', 'trialing'].includes(String(orgRow.subscription_status || '').toLowerCase()),
      credits: credits.total,
      creditsBySource: credits.bySource,
      event: ev
        ? {
            id: ev.id,
            activatedAt: ev.activated_at,
            closesAt: ev.closes_at,
            creditConsumed: ev.credit_consumed,
            roundsStarted: ev.rounds_started,
            songsPlayed: ev.songs_played,
            playerPeak: ev.player_peak,
          }
        : null,
    });
  } catch (e) {
    console.error('GET /api/org/event-status:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/org/event/activate', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const access = await resolveHostRoomForOrgBilling(req, res, body.roomId);
    if (!access) return;
    const { room, roomId, orgRow } = access;
    if (!billingStore.isBillingReady()) {
      return res.json({ ok: true, billingReady: false, skipped: true });
    }
    if (!orgRow) {
      return res.status(400).json({ error: 'no_org', message: 'Organization billing is not linked to this room.' });
    }
    const gate = await billingStore.gateHostedEventAction(db, orgRow, roomId, { billingReady: true });
    if (!gate.ok) {
      return res.status(402).json({
        error: gate.code || 'no_credits',
        message: gate.message || 'No event credits available.',
        orgPortalUrl: gate.orgPortalUrl || '/org',
      });
    }
    if (gate.event?.id) room.activeOrgEventId = gate.event.id;
    return res.json({
      ok: true,
      active: true,
      activated: !!gate.activated,
      consumed: !!gate.consumed,
      trial: !!gate.trial,
      enterprise: !!gate.enterprise,
      alreadyActive: !!gate.alreadyActive,
      event: gate.event
        ? {
            id: gate.event.id,
            closesAt: gate.event.closes_at,
            creditConsumed: gate.event.credit_consumed,
          }
        : null,
    });
  } catch (e) {
    console.error('POST /api/org/event/activate:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/org/event/end', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const access = await resolveHostRoomForOrgBilling(req, res, body.roomId);
    if (!access) return;
    const { room } = access;
    const result = await finalizeOrgEventForRoom(room);
    const orgRow = access.orgRow;
    const credits =
      orgRow && db ? await billingStore.eventCredits.getCreditSummary(db, orgRow.id) : { total: 0, bySource: {} };
    return res.json({
      ok: true,
      closed: !!result.closed,
      refunded: !!result.refunded,
      credits: credits.total,
    });
  } catch (e) {
    console.error('POST /api/org/event/end:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/org/billing/trial', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({ error: 'forbidden', message: 'Only the organization owner can purchase a trial.' });
    }
    const checkout = await billingStore.createTrialCheckout(db, {
      organizationId: ctx.organization.id,
      orgName: ctx.organization.name,
      hostUserId: uid,
    });
    return res.json({ ok: true, ...checkout });
  } catch (e) {
    console.error('POST /api/org/billing/trial:', e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/org/billing/single-event', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({ error: 'forbidden', message: 'Only the organization owner can purchase event credits.' });
    }
    const checkout = await billingStore.createSingleEventCheckout(db, {
      organizationId: ctx.organization.id,
      orgName: ctx.organization.name,
      hostUserId: uid,
    });
    return res.json({ ok: true, ...checkout });
  } catch (e) {
    console.error('POST /api/org/billing/single-event:', e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/org/billing/pack', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization || ctx.role !== 'owner') {
      return res.status(403).json({ error: 'forbidden', message: 'Only the organization owner can purchase packs.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const packKey = String(body.packKey || body.pack_key || '').trim();
    if (!packKey) return res.status(400).json({ error: 'invalid', message: 'packKey is required' });
    const checkout = await billingStore.createPackCheckout(db, {
      organizationId: ctx.organization.id,
      orgName: ctx.organization.name,
      hostUserId: uid,
      packKey,
    });
    return res.json({ ok: true, ...checkout });
  } catch (e) {
    console.error('POST /api/org/billing/pack:', e);
    const msg = e?.message || 'Failed';
    res.status(msg.includes('Basic') || msg.includes('pack') ? 403 : 400).json({ error: 'failed', message: msg });
  }
});

app.get('/api/org/billing/products', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    return res.json({
      ok: true,
      tiers: billingStore.getSubscriptionPlans(),
      packs: billingStore.getPackProducts(),
      oneTime: billingStore.getOneTimeProducts(),
      singleEventUsd: billingStore.SINGLE_EVENT_USD,
    });
  } catch (e) {
    console.error('GET /api/org/billing/products:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/admin/organizations/:id/credits', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_id', message: 'Invalid organization id.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const delta = Math.round(Number(body.delta));
    if (!Number.isFinite(delta) || delta === 0) {
      return res.status(400).json({ error: 'invalid', message: 'delta must be a non-zero number' });
    }
    if (delta > 0) {
      const bucket = await billingStore.eventCredits.grantCredits(db, id, {
        amount: delta,
        source: 'admin',
        note: String(body.reason || body.note || 'Admin grant').slice(0, 500),
      });
      return res.json({ ok: true, bucket, credits: await billingStore.eventCredits.getCreditSummary(db, id) });
    }
    return res.status(400).json({ error: 'invalid', message: 'Manual debit not supported in v1 — use positive delta only.' });
  } catch (e) {
    console.error('POST /api/admin/organizations/:id/credits:', e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.get('/api/admin/promo-codes', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const codes = await billingStore.eventCredits.listPromoCodes(db);
    return res.json({ ok: true, promoCodes: codes });
  } catch (e) {
    console.error('GET /api/admin/promo-codes:', e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

app.post('/api/admin/promo-codes', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!db) return res.status(503).json({ error: 'database_required', message: 'DATABASE_URL is required.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const promo = await billingStore.eventCredits.createPromoCode(db, {
      code: body.code,
      stripePromotionCodeId: body.stripePromotionCodeId || body.stripe_promotion_code_id,
      percentOff: body.percentOff ?? body.percent_off,
      amountOffCents: body.amountOffCents ?? body.amount_off_cents,
      bonusEventCredits: body.bonusEventCredits ?? body.bonus_event_credits ?? 0,
      maxRedemptions: body.maxRedemptions ?? body.max_redemptions,
      redeemBy: body.redeemBy ?? body.redeem_by,
      active: body.active,
    });
    return res.json({ ok: true, promo });
  } catch (e) {
    console.error('POST /api/admin/promo-codes:', e);
    res.status(400).json({ error: 'failed', message: e?.message || 'Failed' });
  }
});

/**
 * When TEMPO_APPROVED_HOSTS_ONLY is on, require JWT + allowlisted email. Sends response and returns null if denied.
 */
async function requireApprovedHostUid(req, res) {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) {
    res.status(401).json({
      error: 'login_required',
      loginUrl: '/api/auth/google',
      message: 'Sign in with Google first.',
    });
    return null;
  }
  if (!usersStore.isApprovedHostsOnlyMode()) return uid;
  if (!db) {
    res.status(503).json({ error: 'database_required', message: 'DATABASE_URL required' });
    return null;
  }
  const urow = await usersStore.getUserById(db, uid);
  const jwtEmail = hostAuth.getHostEmailFromRequest(req);
  const dbEmail = urow?.email;
  if (
    !usersStore.normalizeHostEmail(jwtEmail || '') &&
    !usersStore.normalizeHostEmail(dbEmail || '')
  ) {
    res.status(403).json({
      error: 'host_profile_incomplete',
      message:
        'Your host account has no email on file. Sign out, then sign in with Google again so your email can be verified against the allowlist.',
    });
    return null;
  }
  if (!(await usersStore.isEmailAllowlistedForHostUser(db, jwtEmail, dbEmail))) {
    res.status(403).json({
      error: 'host_not_approved',
      message:
        'This account is not approved to host games. Ask your organizer to add your exact Google email (or an equivalent Gmail address) to the allowlist.',
    });
    return null;
  }
  return uid;
}

/** When TEMPO_REQUIRE_ORG_BILLING=1 and Stripe is fully configured, host must have active org billing. */
async function requireHostOrgBillingAccess(uid, res) {
  if (!billingStore.isBillingGateEnforced()) return true;
  if (!db) {
    res.status(503).json({ error: 'database_required', message: 'DATABASE_URL required' });
    return false;
  }
  const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
  if (!ctx.organization) {
    res.status(402).json({
      error: 'org_required',
      message: 'Join or create an organization and complete payment before hosting.',
      orgPortalUrl: '/org',
    });
    return false;
  }
  const orgRow = await billingStore.getOrganizationBillingRow(db, ctx.organization.id);
  if (!(await billingStore.isOrgBillingActive(db, orgRow))) {
    res.status(402).json({
      error: 'org_billing_required',
      message: 'Your organization needs an active plan, trial, or event credits before hosting.',
      orgPortalUrl: '/org',
    });
    return false;
  }
  return true;
}

/**
 * Pick a room id for a host: reuse default MDY+userId if free; claim socket-created rooms with no owner;
 * idempotent if this host already owns that id; otherwise try random suffixes.
 */
function allocateHostOwnedRoom(uid, options = {}) {
  const sandbox = options.sandbox === true;
  const forceNew = options.forceNew === true || sandbox;
  const base = hostAuth.buildDefaultRoomCode(uid);
  const candidates = [];
  // A sandbox never reuses the show room code, even when that room is not in memory.
  if (!sandbox) candidates.push(base);
  for (let i = 0; i < 32; i++) {
    candidates.push(`${base}${Math.random().toString(36).slice(2, 6)}`);
  }
  for (const code of candidates) {
    if (sandbox && code === base) continue;
    if (!rooms.has(code)) {
      return { code, mode: 'create', sandbox };
    }
    if (sandbox) continue;
    const room = rooms.get(code);
    if (!room || typeof room !== 'object') {
      rooms.delete(code);
      return { code, mode: 'create', sandbox: false };
    }
    const owner = room.ownerUserId;
    if (owner == null) {
      room.ownerUserId = uid;
      cancelPendingRoomCleanup(code, 'room claimed by host');
      return { code, mode: 'claim', sandbox: false };
    }
    if (Number(owner) === Number(uid)) {
      if (!forceNew) {
        cancelPendingRoomCleanup(code, 'room reused by owner');
        return { code, mode: 'reuse', sandbox: false };
      }
      continue;
    }
  }
  return null;
}

/** Create a new room owned by the logged-in host (default code = MDY + user id). */
app.post('/api/host/rooms', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!(await requireHostOrgBillingAccess(uid, res))) return;
    if (!db) return res.status(503).json({ error: 'DATABASE_URL required' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const forceNewRoom = body.forceNewRoom === true || body.forceNew === true;
    const sandbox = body.sandbox === true;
    const picked = allocateHostOwnedRoom(uid, { forceNew: forceNewRoom || sandbox, sandbox });
    if (!picked) {
      return res.status(409).json({ error: 'room_code_collision', message: 'Try again in a moment.' });
    }
    const { code, mode } = picked;
    if (sandbox && mode !== 'create') {
      return res.status(409).json({
        error: 'sandbox_needs_new_room',
        message: 'Could not open a separate sandbox room. Try again.',
      });
    }
    if (mode === 'create') {
      const newRoom = {
        id: code,
        organizationId: 'DEFAULT',
        ownerUserId: uid,
        host: null,
        hostClientId: null,
        players: new Map(),
        gameState: 'waiting',
        snippetLength: 30,
        winners: [],
        repeatMode: false,
        volume: 100,
        hybridInPersonPlusOnline: false,
        simulateSpotifyPlayback: false,
        sandbox: sandbox === true,
        playlistSongs: [],
        currentSongIndex: 0,
        pattern: 'line',
        customPattern: undefined,
        patternComposite: undefined,
        maxPlayerBingoCards: 1,
        maxSongRequestsPerPlayer: DEFAULT_MAX_SONG_REQUESTS_PER_PLAYER,
        manualPlayerExtras: false,
        bingoWinPolicy: 'any_round',
        oneWinPerRound: false,
        songRequests: [],
        createdAt: new Date().toISOString(),
      };
      rooms.set(code, newRoom);
      await hydrateRoomSongRequests(newRoom);
    }
    const roomRef = rooms.get(code);
    if (roomRef) {
      try {
        await resolveRoomVenueBranding(roomRef);
        const b = roomRef.venueBranding;
        if (b && typeof b.defaultSnippetLength === 'number') {
          roomRef.snippetLength = b.defaultSnippetLength;
        }
        if (b && typeof b.volumeCap === 'number') {
          roomRef.volume = Math.min(typeof roomRef.volume === 'number' ? roomRef.volume : 100, b.volumeCap);
        }
      } catch (e) {
        console.error('resolveRoomVenueBranding:', e?.message || e);
      }
    }
    return res.json({ roomId: code, ownerUserId: uid, mode, sandbox: sandbox === true && mode === 'create' });
  } catch (e) {
    console.error('POST /api/host/rooms:', e);
    res.status(500).json({ error: 'Failed to create room', message: e?.message || 'Failed to create room' });
  }
});

function sanitizeHostPrepRoomId(raw) {
  if (raw == null || typeof raw !== 'string') return null;
  try {
    const s = decodeURIComponent(raw).trim();
    if (s.length === 0 || s.length > 64) return null;
    if (!/^[a-zA-Z0-9_-]+$/.test(s)) return null;
    return s;
  } catch {
    return null;
  }
}

/** List this host's cloud-saved events/rooms (newest first). Org members also see teammates' rooms. */
app.get('/api/host/rooms/prep', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_unavailable', message: 'DATABASE_URL required for cloud prep.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    const orgId = ctx.organization?.id ?? null;
    const rows =
      orgId != null
        ? await hostRoomPrepStore.listOrgHostRoomPrep(db, orgId, { limit: 40 })
        : await hostRoomPrepStore.listHostRoomPrep(db, uid, { limit: 40 });
    const events = rows.map((row) => ({
      roomId: row.roomId,
      updatedAt:
        row.updatedAt instanceof Date
          ? row.updatedAt.toISOString()
          : row.updatedAt != null
            ? String(row.updatedAt)
            : null,
      roundCount: row.roundCount,
      savedRoundCount: row.savedRoundCount,
      roundNames: row.roundNames,
      currentRoundIndex: row.currentRoundIndex,
      live: rooms.has(row.roomId),
      shared: row.sourceUserId != null ? Number(row.sourceUserId) !== Number(uid) : false,
      sourceHostEmail: row.sourceHostEmail || null,
      sourceHostDisplayName: row.sourceHostDisplayName || null,
    }));
    res.json({ events });
  } catch (e) {
    console.error('GET /api/host/rooms/prep:', e?.message || e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed to list events' });
  }
});

/** Load persisted prep rounds for this host + room (org teammates share newest prep for the room). */
app.get('/api/host/rooms/:roomId/prep', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_unavailable', message: 'DATABASE_URL required for cloud prep.' });
    const roomId = sanitizeHostPrepRoomId(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'invalid_room_id' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    const orgId = ctx.organization?.id ?? null;
    const row = await hostRoomPrepStore.resolveHostRoomPrepForUser(db, uid, roomId, orgId);
    if (!row) return res.status(404).json({ error: 'not_found' });
    const p = row.payload && typeof row.payload === 'object' ? row.payload : {};
    const updatedAt =
      row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : row.updatedAt != null
          ? String(row.updatedAt)
          : new Date().toISOString();
    res.json({
      rounds: Array.isArray(p.rounds) ? p.rounds : [],
      currentRoundIndex: typeof p.currentRoundIndex === 'number' ? p.currentRoundIndex : -1,
      updatedAt,
      shared: row.shared === true,
      sourceUserId: row.sourceUserId ?? null,
      sourceHostEmail: row.sourceHostEmail || null,
      sourceHostDisplayName: row.sourceHostDisplayName || null,
    });
  } catch (e) {
    console.error('GET /api/host/rooms/:roomId/prep:', e?.message || e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed to load prep' });
  }
});

/** Save prep rounds for this host + room (debounced client uploads). Also shares playlist refs + embedded patterns with the org. */
app.put('/api/host/rooms/:roomId/prep', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_unavailable', message: 'DATABASE_URL required for cloud prep.' });
    const roomId = sanitizeHostPrepRoomId(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'invalid_room_id' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (!Array.isArray(body.rounds)) {
      return res.status(400).json({ error: 'invalid_body', message: '`rounds` array required' });
    }
    if (body.rounds.length > 64) {
      return res.status(400).json({ error: 'too_many_rounds', message: 'At most 64 rounds per save.' });
    }
    const currentRoundIndex = typeof body.currentRoundIndex === 'number' ? body.currentRoundIndex : -1;
    const payload = { v: 1, rounds: body.rounds, currentRoundIndex };
    const updatedAt = await hostRoomPrepStore.upsertHostRoomPrep(db, uid, roomId, payload);
    const iso =
      updatedAt instanceof Date ? updatedAt.toISOString() : updatedAt != null ? String(updatedAt) : new Date().toISOString();
    const savedSnapCount = body.rounds.filter(
      (r) => r && r.savedMixSnapshot && Array.isArray(r.savedMixSnapshot.songs) && r.savedMixSnapshot.songs.length > 0,
    ).length;
    console.log(
      `[host_room_prep] PUT ok room=${roomId} user=${uid} rounds=${body.rounds.length} withSnapshot=${savedSnapCount}`,
    );

    try {
      const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
      if (ctx.organization?.id != null) {
        await orgHostSharedAssetsStore.shareAssetsFromPrepRounds(db, ctx.organization.id, body.rounds);
      }
    } catch (shareErr) {
      console.warn('PUT prep org shared-assets share failed:', shareErr?.message || shareErr);
    }

    res.json({ ok: true, updatedAt: iso });
  } catch (e) {
    console.error('PUT /api/host/rooms/:roomId/prep:', e?.message || e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed to save prep' });
  }
});

/** Delete cloud-saved prep for this host + room (removes from Your saved events). */
app.delete('/api/host/rooms/:roomId/prep', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_unavailable', message: 'DATABASE_URL required for cloud prep.' });
    const roomId = sanitizeHostPrepRoomId(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'invalid_room_id' });
    await hostRoomPrepStore.deleteHostRoomPrep(db, uid, roomId);
    res.json({ ok: true, roomId });
  } catch (e) {
    console.error('DELETE /api/host/rooms/:roomId/prep:', e?.message || e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed to delete event prep' });
  }
});

/**
 * Org team library: custom patterns, combined recipes, and Spotify playlist refs
 * shared by every host in the caller's organization.
 *
 * HARD BAN (Oct 2026 429): this route and its helpers must stay Spotify-free.
 * Counts come only from Postgres caches / prep. Never reintroduce live
 * getPlaylist* / fetchHostPlaylistTracksForApi here — see npm run check:spotify-shelf.
 */
app.get('/api/org/shared-host-assets', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_unavailable', message: 'DATABASE_URL required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization?.id) {
      return res.status(404).json({
        error: 'no_org',
        message: 'Join an organization to share patterns and playlists with co-hosts.',
      });
    }
    // Backfill playlist refs + custom/combined patterns embedded in teammate room prep.
    const assets = await orgHostSharedAssetsStore.ensureOrgAssetsFromPrep(db, ctx.organization.id);
    let playlistRefs = await enrichPlaylistRefsWithOrgTrackCacheCounts(
      ctx.organization.id,
      assets.playlistRefs,
    );
    // Site admin: fill remaining 0s from any host's track cache (stored data only).
    // Do NOT probe Spotify here for zero-count shelf ids — that auto-hydrate burned rate limit (429).
    if (await isRequestTempoAdminUser(req)) {
      playlistRefs = await enrichPlaylistRefsWithAnyHostTrackCacheCounts(playlistRefs);
    }
    const updatedAt =
      assets.updatedAt instanceof Date
        ? assets.updatedAt.toISOString()
        : assets.updatedAt != null
          ? String(assets.updatedAt)
          : null;
    const withCounts = playlistRefs.filter((r) => r && r.tracks > 0).length;
    console.log(
      `[org shared-host-assets] GET user=${uid} org=${ctx.organization.id} custom=${assets.customPatterns.length} composite=${assets.compositePatterns.length} playlists=${playlistRefs.length} withTrackCounts=${withCounts}`,
    );
    res.json({
      organizationId: ctx.organization.id,
      customPatterns: assets.customPatterns,
      compositePatterns: assets.compositePatterns,
      playlistRefs,
      updatedAt,
    });
  } catch (e) {
    console.error('GET /api/org/shared-host-assets:', e?.message || e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed to load shared assets' });
  }
});

/**
 * Push local pattern library / playlist refs to the org team shelf.
 * Body: { mode?: 'merge'|'replace', customPatterns?, compositePatterns?, playlistRefs? }
 * Default mode is merge (by id). Use replace when pushing a full post-delete library.
 */
app.put('/api/org/shared-host-assets', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_unavailable', message: 'DATABASE_URL required.' });
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    if (!ctx.organization?.id) {
      return res.status(404).json({
        error: 'no_org',
        message: 'Join an organization to share patterns and playlists with co-hosts.',
      });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const mode = body.mode === 'replace' ? 'replace' : 'merge';
    const patch = {
      customPatterns: Array.isArray(body.customPatterns) ? body.customPatterns : undefined,
      compositePatterns: Array.isArray(body.compositePatterns) ? body.compositePatterns : undefined,
      playlistRefs: Array.isArray(body.playlistRefs) ? body.playlistRefs : undefined,
    };
    const hasAny =
      patch.customPatterns != null || patch.compositePatterns != null || patch.playlistRefs != null;
    if (!hasAny) {
      return res.status(400).json({
        error: 'invalid_body',
        message: 'Provide customPatterns, compositePatterns, and/or playlistRefs.',
      });
    }
    const assets =
      mode === 'replace'
        ? await orgHostSharedAssetsStore.replaceOrgHostSharedAssets(db, ctx.organization.id, patch)
        : await orgHostSharedAssetsStore.mergeOrgHostSharedAssets(db, ctx.organization.id, patch);
    const updatedAt =
      assets.updatedAt instanceof Date
        ? assets.updatedAt.toISOString()
        : assets.updatedAt != null
          ? String(assets.updatedAt)
          : new Date().toISOString();
    console.log(
      `[org shared-host-assets] PUT user=${uid} org=${ctx.organization.id} mode=${mode} custom=${assets.customPatterns.length} composite=${assets.compositePatterns.length} playlists=${assets.playlistRefs.length}`,
    );
    res.json({
      ok: true,
      organizationId: ctx.organization.id,
      customPatterns: assets.customPatterns,
      compositePatterns: assets.compositePatterns,
      playlistRefs: assets.playlistRefs,
      updatedAt,
    });
  } catch (e) {
    console.error('PUT /api/org/shared-host-assets:', e?.message || e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed to save shared assets' });
  }
});

/** Load saved host preferences for this account (cross-device defaults). */
app.get('/api/host/preferences', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_unavailable', message: 'DATABASE_URL required for saved preferences.' });
    const row = await hostPreferencesStore.getHostPreferences(db, uid);
    if (!row) return res.status(404).json({ error: 'not_found' });
    const updatedAt =
      row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : row.updatedAt != null
          ? String(row.updatedAt)
          : new Date().toISOString();
    res.json({
      preferences: row.payload && typeof row.payload === 'object' ? row.payload : {},
      updatedAt,
    });
  } catch (e) {
    console.error('GET /api/host/preferences:', e?.message || e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed to load preferences' });
  }
});

/** Save host preferences for this account (debounced client uploads). */
app.put('/api/host/preferences', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    if (!db) return res.status(503).json({ error: 'database_unavailable', message: 'DATABASE_URL required for saved preferences.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const prefs = body.preferences;
    if (prefs == null || typeof prefs !== 'object' || Array.isArray(prefs)) {
      return res.status(400).json({ error: 'invalid_body', message: '`preferences` object required' });
    }
    let serialized;
    try {
      serialized = JSON.stringify(prefs);
    } catch {
      return res.status(400).json({ error: 'invalid_body', message: 'preferences must be JSON-serializable' });
    }
    if (serialized.length > 16384) {
      return res.status(400).json({ error: 'too_large', message: 'preferences payload too large' });
    }
    const updatedAt = await hostPreferencesStore.upsertHostPreferences(db, uid, prefs);
    const iso =
      updatedAt instanceof Date ? updatedAt.toISOString() : updatedAt != null ? String(updatedAt) : new Date().toISOString();
    res.json({ ok: true, updatedAt: iso });
  } catch (e) {
    console.error('PUT /api/host/preferences:', e?.message || e);
    res.status(500).json({ error: 'failed', message: e?.message || 'Failed to save preferences' });
  }
});

/**
 * If the room was created before ownerUserId was persisted (e.g. display joined first),
 * copy hostUserId from the current host socket so venue branding and Spotify org key resolve.
 */
function ensureRoomOwnerFromHostSocket(room) {
  if (!room || room.ownerUserId != null || !room.host) return;
  try {
    const hostSocket = io.sockets.sockets.get(room.host);
    if (hostSocket && hostSocket.hostUserId != null) {
      room.ownerUserId = hostSocket.hostUserId;
      routineServerLog(`📌 Room ${room.id}: ownerUserId backfilled from host socket → ${room.ownerUserId}`);
    }
  } catch (e) {
    console.warn('ensureRoomOwnerFromHostSocket:', e?.message || e);
  }
}

/** Load venue / corporate branding for a host-owned room (organization venue_settings). */
async function resolveRoomVenueBranding(room) {
  if (!room) return;
  if (!db || room.ownerUserId == null) {
    room.venueBranding = null;
    room.tipJar = null;
    room.tipRaisedCents = 0;
    return;
  }
  const uid = Number(room.ownerUserId);
  if (!Number.isFinite(uid)) {
    room.venueBranding = null;
    room.tipJar = null;
    room.tipRaisedCents = 0;
    return;
  }
  const { branding, orgId, tipJar } = await organizationsStore.getVenueBrandingContextForHostUserId(
    db,
    uid,
  );
  if (orgId != null) room.dbOrganizationId = Number(orgId);
  let b = branding;
  if (b && b.logoUrl && orgId != null) {
    try {
      const local = await venueLogoCache.mirroredPublicPathOrNull(b.logoUrl, orgId);
      if (local) b = { ...b, logoUrl: local };
    } catch (e) {
      console.warn('[venue-logo-cache] mirror:', e?.message || e);
    }
  }
  room.venueBranding = b;
  room.tipJar = tipJar || null;
  await refreshRoomTipRaised(room);
}

async function resolveOrgBillingRowForRoom(room) {
  if (!db || !room) return null;
  ensureRoomOwnerFromHostSocket(room);
  if (room.dbOrganizationId == null && room.ownerUserId != null) {
    try {
      await resolveRoomVenueBranding(room);
    } catch {
      /* ignore */
    }
  }
  if (room.dbOrganizationId == null) return null;
  return billingStore.getOrganizationBillingRow(db, room.dbOrganizationId);
}

/** Gate printable / finalize / start-game when Stripe billing is ready. */
async function requireEventCreditGate(room, roomId, socket, emitEvent) {
  if (!billingStore.isBillingReady()) return true;
  const orgRow = await resolveOrgBillingRowForRoom(room);
  if (!orgRow) return true;
  const gate = await billingStore.gateHostedEventAction(db, orgRow, roomId, { billingReady: true });
  if (!gate.ok) {
    socket.emit(emitEvent, {
      code: gate.code || 'no_credits',
      message: gate.message || 'No event credits available.',
      orgPortalUrl: gate.orgPortalUrl || '/org',
    });
    return false;
  }
  if (gate.event?.id) room.activeOrgEventId = gate.event.id;
  return true;
}

function syncEventStatsForRoom(room) {
  if (!db || !room?.dbOrganizationId || !room.id) return;
  const playerCount = getNonHostPlayerCount(room);
  const songsPlayed =
    typeof room.currentSongIndex === 'number' && room.currentSongIndex >= 0 ? room.currentSongIndex + 1 : 0;
  void billingStore.eventCredits
    .updateEventStats(db, room.dbOrganizationId, room.id, { songsPlayed, playerCount })
    .catch((e) => console.warn('syncEventStatsForRoom:', e?.message || e));
}

/** Sync stats, auto-refund if eligible, and close active org event when host ends a session. */
async function finalizeOrgEventForRoom(room) {
  if (!db || !room?.dbOrganizationId || !room?.id) return { closed: false, refunded: false };
  if (!billingStore.isBillingReady()) return { closed: false, refunded: false, skipped: true };
  try {
    syncEventStatsForRoom(room);
    const result = await billingStore.eventCredits.closeActiveOrgEvent(db, room.dbOrganizationId, room.id);
    if (result.refunded) {
      routineServerLog(`💰 Auto-refunded event credit for org ${room.dbOrganizationId} room ${room.id}`);
    }
    room.activeOrgEventId = null;
    return result;
  } catch (e) {
    console.warn('finalizeOrgEventForRoom:', e?.message || e);
    return { closed: false, refunded: false, error: true };
  }
}

async function resolveHostRoomForOrgBilling(req, res, roomIdRaw) {
  const uid = await requireApprovedHostUid(req, res);
  if (!uid) return null;
  const roomId = String(roomIdRaw || '').trim();
  if (!roomId) {
    res.status(400).json({ error: 'invalid', message: 'roomId is required' });
    return null;
  }
  const room = rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'room_not_found', message: 'Room not found or not active on this server.' });
    return null;
  }
  if (room.ownerUserId != null && Number(room.ownerUserId) !== Number(uid)) {
    const ctx = await organizationsStore.getUserOrganizationContext(db, uid);
    await resolveRoomVenueBranding(room);
    if (!ctx.organization || !room.dbOrganizationId || ctx.organization.id !== room.dbOrganizationId) {
      res.status(403).json({ error: 'forbidden', message: 'You do not have access to this room.' });
      return null;
    }
  }
  if (room.dbOrganizationId == null) {
    await resolveRoomVenueBranding(room);
  }
  const orgRow =
    room.dbOrganizationId != null
      ? await billingStore.getOrganizationBillingRow(db, room.dbOrganizationId)
      : null;
  return { uid, room, roomId, orgRow };
}

function venueBrandingForRoom(room) {
  return room && room.venueBranding ? room.venueBranding : null;
}

function tipJarForRoom(room) {
  const jar = room && room.tipJar ? room.tipJar : null;
  if (!jar) return null;
  const tipNight = roomFeatureFlags.isActive(room, 'tip-night');
  return {
    ...jar,
    nightGoalCents: tipNight ? Number(jar.nightGoalCents) || 0 : 0,
    nightRaisedCents: tipNight ? Math.max(0, Number(room.tipRaisedCents) || 0) : 0,
  };
}

/** Normalize to origin for Spotify app redirect allowlist (https; localhost http allowed). */
function normalizeHttpsOrigin(input) {
  const s = String(input || '').trim();
  if (!s) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !isLocal) return '';
    return u.origin;
  } catch {
    return '';
  }
}

/**
 * SPA origins allowed to complete Spotify OAuth on /callback (must match Spotify app redirect URIs).
 * Set TEMPO_ALLOWED_APP_ORIGINS=https://got.example.com,https://tempo.example.com when using multiple subdomains.
 */
function isAllowedSpotifyAppOrigin(origin) {
  const o = normalizeHttpsOrigin(origin);
  if (!o) return false;
  const extras = (process.env.TEMPO_ALLOWED_APP_ORIGINS || '')
    .split(',')
    .map((x) => normalizeHttpsOrigin(x.trim()))
    .filter(Boolean);
  const base = publicAppOrigin();
  const allowed = new Set([base, publicAppOriginOrDefault(), ...extras].filter(Boolean));
  if (allowed.has(o)) return true;
  const parent = (process.env.TEMPO_TRUST_PARENT_DOMAIN || '').trim().toLowerCase();
  if (parent && base) {
    try {
      const bh = new URL(base).hostname.toLowerCase();
      const oh = new URL(o).hostname.toLowerCase();
      if (oh === parent || oh.endsWith(`.${parent}`)) {
        if (bh === parent || bh.endsWith(`.${parent}`)) return true;
      }
    } catch {
      /* ignore */
    }
  }
  return false;
}

function spotifyRedirectUriFromAppOrigin(appOrigin) {
  const o = normalizeHttpsOrigin(appOrigin);
  if (!o || !isAllowedSpotifyAppOrigin(appOrigin)) return null;
  return `${o}/callback`;
}

/** Redirect URIs to register in each tenant Spotify app (SPA /callback + optional server SPOTIFY_REDIRECT_URI). */
function collectSpotifySpaRedirectUrisForAdmin() {
  const entries = [];
  const seenUris = new Set();
  const addOrigin = (originInput, label) => {
    const o = normalizeHttpsOrigin(originInput);
    if (!o) return;
    const uri = `${o}/callback`;
    if (seenUris.has(uri)) return;
    seenUris.add(uri);
    entries.push({ redirectUri: uri, origin: o, label });
  };

  const base = publicAppOrigin();
  if (base) {
    addOrigin(base, 'Primary app URL (PUBLIC_APP_URL or CLIENT_APP_URL)');
  } else {
    addOrigin('http://localhost:3000', 'When PUBLIC_APP_URL is unset (typical local dev)');
  }

  const def = publicAppOriginOrDefault();
  addOrigin(def, 'Resolved public app default');

  const extras = (process.env.TEMPO_ALLOWED_APP_ORIGINS || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  extras.forEach((raw, i) => {
    addOrigin(
      raw,
      extras.length > 1
        ? `Extra allowed origin #${i + 1} (TEMPO_ALLOWED_APP_ORIGINS)`
        : 'Extra allowed origin (TEMPO_ALLOWED_APP_ORIGINS)'
    );
  });

  const srv = (process.env.SPOTIFY_REDIRECT_URI || '').trim();
  if (srv) {
    try {
      const u = new URL(/^https?:\/\//i.test(srv) ? srv : `https://${srv}`);
      const full = u.href.split('?')[0];
      if (!seenUris.has(full)) {
        seenUris.add(full);
        entries.push({ redirectUri: full, origin: u.origin, label: 'SPOTIFY_REDIRECT_URI (server OAuth default)' });
      }
    } catch {
      /* ignore */
    }
  }

  return entries;
}

// Spotify API Routes — hosts must be signed in (Google JWT); each host uses their own Spotify tokens (user_${id}).
/** HttpOnly cookie: host explicitly opted into Spotify Web API this browser session (survives new tabs vs sessionStorage). */
const SPOTIFY_WEB_SESSION_COOKIE = 'TempoHostSpotifyWeb';

function spotifyWebSessionCookieOpts() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 90 * 24 * 3600 * 1000,
    path: '/',
  };
}

function hasSpotifyWebSessionCookie(req) {
  return req.cookies && String(req.cookies[SPOTIFY_WEB_SESSION_COOKIE] || '') === '1';
}

function clearSpotifyWebSessionCookie(res) {
  res.clearCookie(SPOTIFY_WEB_SESSION_COOKIE, {
    path: '/',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
  });
}

app.use('/api/spotify', async (req, res, next) => {
  const full = (req.originalUrl || req.url || '').split('?')[0];
  const rel = (req.path || '').split('?')[0] || full.replace(/^.*\/api\/spotify/, '') || full;
  if (full.includes('/api/spotify/callback') || rel === '/callback' || rel.endsWith('/callback')) return next();
  if (req.method === 'GET' && (full.endsWith('/api/spotify/status') || rel === '/status')) return next();
  if (req.method === 'GET' && (full.endsWith('/api/spotify/link-state') || rel === '/link-state')) return next();
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) {
    return res.status(401).json({
      error: 'login_required',
      loginUrl: '/api/auth/google',
      message: 'Sign in with Google to use Spotify as a host.',
    });
  }

  const tailNorm = String(rel || '/').replace(/^\/+/, '');
  const exemptNoWebSession =
    (req.method === 'POST' && tailNorm === 'clear') ||
    (req.method === 'POST' && tailNorm === 'web-session/start') ||
    (req.method === 'GET' && tailNorm === 'auth');

  if (!exemptNoWebSession && !hasSpotifyWebSessionCookie(req)) {
    return res.status(403).json({
      error: 'spotify_web_session_required',
      message: 'Open Connection and use Connect Spotify before loading your Spotify library.',
    });
  }

  try {
    if (db) await organizationsStore.primeTenantSpotifyCredentials(db, multiTenantSpotify, uid);
  } catch (e) {
    console.error('primeTenantSpotifyCredentials:', e?.message || e);
  }
  if (spotifyPipelineLog.isEnabled() && spotifyPipelineLog.isApiRequestLogEnabled()) {
    spotifyPipelineLog.log('api_spotify_request', {
      method: req.method,
      path: rel,
      host_user_id: String(uid),
      org_key: `user_${uid}`,
    });
  }
  next();
});

app.get('/api/spotify/auth', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    const roomId = String(req.query.roomId || '').trim();
    if (!roomId) {
      return res.status(400).json({
        error: 'room_required',
        message: 'Open a host room before connecting Spotify (stay on /host/your-room).',
      });
    }
    let spotifyRedirectUri = null;
    const appOrigin = String(req.query.appOrigin || '').trim();
    if (appOrigin) {
      spotifyRedirectUri = spotifyRedirectUriFromAppOrigin(appOrigin);
      if (!spotifyRedirectUri) {
        return res.status(400).json({
          error: 'invalid_app_origin',
          message:
            'This app origin is not allowed for Spotify OAuth. Set TEMPO_ALLOWED_APP_ORIGINS to include it, or omit appOrigin to use SPOTIFY_REDIRECT_URI.',
        });
      }
    }
    const state = hostAuth.signSpotifyOAuthState({
      userId: uid,
      roomId,
      spotifyRedirectUri: spotifyRedirectUri || undefined,
    });
    if (db) await organizationsStore.primeTenantSpotifyCredentials(db, multiTenantSpotify, uid);
    const svc = multiTenantSpotify.getService(`user_${uid}`);
    const authUrl = svc.getAuthorizationURL(state, spotifyRedirectUri);
    res.json({ authUrl });
  } catch (error) {
    console.error('Error generating auth URL:', error);
    res.status(500).json({ error: 'Failed to generate auth URL' });
  }
});

/** Marks this browser as allowed to call Spotify Web API routes until Disconnect (HttpOnly cookie). */
app.post('/api/spotify/web-session/start', async (req, res) => {
  try {
    const uid = await requireApprovedHostUid(req, res);
    if (!uid) return;
    res.cookie(SPOTIFY_WEB_SESSION_COOKIE, '1', spotifyWebSessionCookieOpts());
    res.json({ ok: true });
  } catch (error) {
    console.error('Spotify web-session/start:', error?.message || error);
    res.status(500).json({ ok: false, error: 'web_session_start_failed' });
  }
});

app.get('/api/spotify/status', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (uid != null && db) await organizationsStore.primeTenantSpotifyCredentials(db, multiTenantSpotify, uid);
    const orgId = uid != null ? `user_${uid}` : 'DEFAULT';
    const tok = multiTenantSpotify.getTokens(orgId);
    if (!tok || !tok.accessToken) {
      return res.json({ connected: false, hasTokens: false, organizationId: orgId, webApiQuarantine: { active: false } });
    }
    const svc = multiTenantSpotify.getService(orgId);
    const webApiQuarantine = svc.getWebApiQuarantineInfo();
    if (!hasSpotifyWebSessionCookie(req)) {
      return res.json({
        connected: false,
        hasTokens: true,
        organizationId: orgId,
        webApiQuarantine,
        spotifyWebSessionRequired: true,
      });
    }
    try {
      await svc.ensureValidToken();
    } catch (e) {
      console.error('Spotify status ensureValidToken:', e?.message || e);
      return res.json({
        connected: true,
        hasTokens: true,
        organizationId: orgId,
        webApiQuarantine,
        tokenRefreshError: e && e.message ? String(e.message) : 'token_refresh_failed',
      });
    }
    return res.json({ connected: true, hasTokens: true, organizationId: orgId, webApiQuarantine });
  } catch (error) {
    console.error('Spotify status error:', error);
    res.status(500).json({ 
      connected: false,
      hasTokens: false,
      error: 'Status check failed',
      webApiQuarantine: { active: false },
    });
  }
});

/** Token presence only — no ensureValidToken / no Spotify HTTP (for UI before host opts into Web API). */
app.get('/api/spotify/link-state', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (!uid) {
      return res.status(401).json({ error: 'login_required', linked: false });
    }
    if (db) await organizationsStore.primeTenantSpotifyCredentials(db, multiTenantSpotify, uid);
    const orgId = `user_${uid}`;
    const tok = multiTenantSpotify.getTokens(orgId);
    const linked = !!(tok && (tok.accessToken || tok.refreshToken));
    return res.json({ linked, organizationId: orgId });
  } catch (error) {
    console.error('Spotify link-state error:', error);
    res.status(500).json({ linked: false, error: 'link_state_failed' });
  }
});

/** Rolling estimate of api.spotify.com calls + failsafe threshold (no extra Spotify request). */
app.get('/api/spotify/web-api-meter', (req, res) => {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (uid == null) {
    return res.status(401).json({ error: 'login_required' });
  }
  const diag =
    typeof spotifyWebApiMeter.getDiagnostics === 'function'
      ? spotifyWebApiMeter.getDiagnostics()
      : null;
  res.json({
    windowMs: 30_000,
    estimate: spotifyWebApiMeter.getEstimateLast30s(),
    estimate5m:
      typeof spotifyWebApiMeter.getEstimateLast5m === 'function'
        ? spotifyWebApiMeter.getEstimateLast5m()
        : undefined,
    estimate60m:
      typeof spotifyWebApiMeter.getEstimateLast60m === 'function'
        ? spotifyWebApiMeter.getEstimateLast60m()
        : undefined,
    threshold: spotifyWebApiMeter.getThreshold(),
    failsafeEnabled: spotifyWebApiMeter.isFailsafeEnabled(),
    diagnostics: diag,
  });
});

/**
 * Returns which Spotify user the stored token represents (GET /v1/me). Check in DevTools or curl; does not return email.
 */
app.get('/api/spotify/whoami', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (uid == null) {
      return res
        .status(401)
        .json({ error: 'login_required', message: 'Sign in with Google to verify Spotify account.' });
    }
    const orgId = `user_${uid}`;
    await multiTenantSpotify.ensureOrgTokensLoaded(orgId);
    const svc = spotifyForRequest(req);
    if (!svc) {
      return res.status(401).json({ error: 'login_required' });
    }
    if (!multiTenantSpotify.getTokens(orgId)) {
      return res.status(401).json({
        error: 'spotify_not_connected',
        message: 'Connect Spotify on the host screen first.',
        organizationId: orgId,
      });
    }
    if (svc.isQuarantined()) {
      return res.status(429).json({
        error: 'spotify_rate_limited',
        message: 'Spotify API quarantine active (recent 429).',
        retryAfterSec: svc.getQuarantineRemainingSec(),
        webApiQuarantine: svc.getWebApiQuarantineInfo(),
      });
    }
    const me = await svc.getCurrentUserProfileBrief();
    return res.json({
      success: true,
      organizationId: orgId,
      source: 'https://api.spotify.com/v1/me',
      spotifyUserId: me.spotifyUserId,
      displayName: me.displayName,
      product: me.product,
      country: me.country,
      hint: 'In development mode, this Spotify user id must be among users allowed in the Spotify app dashboard.',
    });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('GET /api/spotify/whoami:', error);
    return res
      .status(500)
      .json({ error: 'whoami_failed', message: error?.message || 'Failed to load Spotify profile' });
  }
});

/**
 * Direct probe of api.spotify.com (bypasses in-process 429 quarantine). Open in a browser while
 * signed in as a host (same site cookie) — no command line. Add ?playlists=1 to also call playlists.
 * Compare with /api/spotify/whoami when isolating our quarantine vs Spotify.
 */
app.get('/api/spotify/diagnostic-raw', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (uid == null) {
      return res.status(401).json({
        error: 'login_required',
        message: 'Sign in with Google, then open this URL again in the same browser.',
      });
    }
    const orgId = `user_${uid}`;
    const ok = await multiTenantSpotify.ensureOrgTokensLoaded(orgId);
    if (!ok || !multiTenantSpotify.getTokens(orgId)) {
      return res.status(400).json({
        error: 'spotify_not_connected',
        message: 'Connect Spotify from the host screen first, then use this link again.',
      });
    }
    const svc = spotifyForRequest(req);
    if (!svc) {
      return res.status(401).json({ error: 'login_required' });
    }
    try {
      await svc.ensureValidToken();
    } catch (e) {
      return res.status(401).json({
        error: 'token_refresh_failed',
        message: e && e.message ? String(e.message) : 'Could not refresh Spotify access token',
      });
    }
    const access = svc.accessToken;
    if (!access) {
      return res.status(500).json({ error: 'no_access_token' });
    }

    const withPlaylists =
      req.query.playlists === '1' || req.query.playlists === 'true' || req.query.playlists === 'yes';
    const note =
      'Bypasses TEMPO in-process 429 quarantine. status/retry-after are from api.spotify.com.';

    async function one(url) {
      const r = await fetch(url, {
        headers: { Authorization: `Bearer ${access}` },
      });
      const ra = r.headers.get('retry-after') || r.headers.get('Retry-After') || null;
      const text = await r.text();
      let body;
      try {
        const j = JSON.parse(text);
        if (j && (j.id || j.error)) {
          body = j;
        } else {
          body = { _preview: text.length > 400 ? text.slice(0, 400) + '…' : text };
        }
      } catch {
        body = { _raw: text.length > 400 ? text.slice(0, 400) + '…' : text };
      }
      return { url, status: r.status, retryAfter: ra, body };
    }

    const results = [];
    results.push(await one('https://api.spotify.com/v1/me'));
    if (withPlaylists) {
      results.push(await one('https://api.spotify.com/v1/me/playlists?limit=1'));
    }

    return res.json({ ok: true, note, client_id_prefix: svc._pipelineClientIdPrefix, results });
  } catch (error) {
    console.error('GET /api/spotify/diagnostic-raw:', error);
    return res
      .status(500)
      .json({ error: 'diagnostic_raw_failed', message: error && error.message ? String(error.message) : 'error' });
  }
});

// Get current tokens for debugging (signed-in host only — their own Spotify connection)
app.get('/api/spotify/tokens', (req, res) => {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) {
    return res.status(401).json({ error: 'login_required', message: 'Sign in with Google first.' });
  }
  const tok = multiTenantSpotify.getTokens(`user_${uid}`);
  if (!tok || !tok.accessToken || !tok.refreshToken) {
    return res.status(404).json({ 
      error: 'No Spotify tokens for this host. Connect Spotify from the host screen first.',
    });
  }
  
  res.json({ 
    success: true,
    message: 'These tokens belong to the signed-in host Spotify account (user-specific).',
    envVars: {
      SPOTIFY_ACCESS_TOKEN: tok.accessToken,
      SPOTIFY_REFRESH_TOKEN: tok.refreshToken,
    },
    instructions: [
      'Per-host tokens are stored in the database under organization_id user_<hostId>.',
      'You normally do not need to copy these; use Connect Spotify in the app.',
    ],
  });
});

// Force clear Spotify tokens (for testing)
app.post('/api/spotify/clear', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
  spotifyTokens = null;
    if (uid != null) {
      await multiTenantSpotify.clearOrgTokens(`user_${uid}`);
      try {
        if (db) {
          await db.query('DELETE FROM host_spotify_playlist_list_cache WHERE organization_id = $1', [
            `user_${uid}`,
          ]);
          await deleteHostPlaylistTracksCacheForOrg(`user_${uid}`);
        }
      } catch (e) {
        console.error('clear playlist list cache:', e?.message || e);
      }
      try {
        const devFile = deviceFileForUserId(uid);
        if (fs.existsSync(devFile)) fs.unlinkSync(devFile);
      } catch (_) {}
      } else {
      await multiTenantSpotify.clearOrgTokens('DEFAULT');
      if (spotifyServiceDefault && typeof spotifyServiceDefault.setTokens === 'function') {
        spotifyServiceDefault.setTokens(null, null);
      }
    }
    clearSpotifyWebSessionCookie(res);
    try {
      if (fs.existsSync(TOKEN_FILE)) fs.unlinkSync(TOKEN_FILE);
    } catch (_) {}
    spotifyTokens = multiTenantSpotify.getTokens('DEFAULT');
  res.json({ success: true, message: 'Spotify tokens cleared' });
  } catch (error) {
    console.error('❌ Error in /api/spotify/clear:', error);
    res.status(500).json({ success: false, error: 'Failed to clear tokens' });
  }
});

/** Fetch/XHR to /api/spotify/callback should get JSON; top-level Spotify redirect should get 302. */
function spotifyCallbackWantsJson(req) {
  const sec = req.get('Sec-Fetch-Mode') || '';
  if (sec === 'cors' || sec === 'same-origin') return true;
  const accept = req.headers.accept || '';
  if (accept.includes('application/json')) return true;
  return false;
}

/** Decode `rid` from state JWT payload without verify (redirect URL only; tokens use verified state). */
function roomIdFromSpotifyStatePayload(state) {
  if (!state || typeof state !== 'string') return '';
  try {
    const parts = String(state).split('.');
    if (parts.length < 2) return '';
    const seg = parts[1];
    const pad = seg.length % 4 === 0 ? '' : '='.repeat(4 - (seg.length % 4));
    const b64 = seg.replace(/-/g, '+').replace(/_/g, '/') + pad;
    const json = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
    if (json.typ !== 'spotify_oauth' || json.rid == null || json.rid === '') return '';
    return String(json.rid).trim();
  } catch {
    return '';
  }
}

function roomIdFromYoutubeMusicStatePayload(state) {
  if (!state || typeof state !== 'string') return '';
  try {
    const parts = String(state).split('.');
    if (parts.length < 2) return '';
    const seg = parts[1];
    const pad = seg.length % 4 === 0 ? '' : '='.repeat(4 - (seg.length % 4));
    const b64 = seg.replace(/-/g, '+').replace(/_/g, '/') + pad;
    const json = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
    if (json.typ !== 'ytm_oauth' || json.rid == null || json.rid === '') return '';
    return String(json.rid).trim();
  } catch {
    return '';
  }
}

/** User-safe detail for client when token exchange or OAuth pre-check fails. */
function spotifyCallbackUserMessage(err) {
  const body = err?.body;
  const desc = body && (body.error_description || body.error);
  if (typeof desc === 'string' && desc.length > 0) {
    const s = desc.length > 220 ? `${desc.slice(0, 217)}…` : desc;
    return s;
  }
  if (err?.message && typeof err.message === 'string' && !err.message.includes('Webapi')) {
    return err.message.length > 220 ? `${err.message.slice(0, 217)}…` : err.message;
  }
  return 'Failed to connect Spotify';
}

app.get('/api/spotify/callback', async (req, res) => {
  const { code, state } = req.query;
  
  const appBase = publicAppOrigin();
  const wantsJson = spotifyCallbackWantsJson(req);
  const shouldRedirectBrowser = appBase && !wantsJson;
  
  if (!code) {
    if (shouldRedirectBrowser) {
      return res.redirect(302, `${appBase}/?spotify_error=missing_code`);
    }
    return res.status(400).json({ error: 'Authorization code required' });
  }

  const rawState = state != null ? String(state).trim() : '';
  const parsed = rawState ? hostAuth.verifySpotifyOAuthState(rawState) : null;
  if (rawState && !parsed) {
    if (shouldRedirectBrowser) {
      return res.redirect(302, `${appBase}/?spotify_error=state`);
    }
    return res.status(400).json({
      success: false,
      error: 'oauth_state_expired',
      message:
        'The Spotify sign-in page was open too long, or the session was invalid. Close this tab, go back to the host room, and click Connect to Spotify again.',
    });
  }

  try {
    const redirectForGrant = parsed?.spotifyRedirectUri || null;
    if (parsed?.userId != null && db) {
      await organizationsStore.primeTenantSpotifyCredentials(db, multiTenantSpotify, parsed.userId);
    }
    if (parsed?.userId != null) {
      const copt = organizationsStore.getCredentialOptionsForUser(parsed.userId);
      const platformSpotifyCredentials = require('./platformSpotifyCredentials');
      const platformCid = String(platformSpotifyCredentials.getEffectiveClientId() || '').trim();
      const platformSource = platformSpotifyCredentials.getEffectiveCredentials().source;
      if (copt && copt.clientId) {
        routineServerLog(
          `[Spotify OAuth] user_${parsed.userId} token exchange: ORGANIZATION row client_id prefix ${String(
            copt.clientId
          ).slice(0, 8)}… (must match secret in same row; TEMPO_ORG_CREDENTIALS_KEY must match encrypt step)`
        );
      } else {
        routineServerLog(
          `[Spotify OAuth] user_${parsed.userId} token exchange: platform Spotify app (${platformSource})${
            platformCid
              ? ` (client_id prefix ${platformCid.slice(0, 8)}…)`
              : ' (no client id — set Admin platform app or SPOTIFY_CLIENT_ID)'
          }`
        );
      }
      if (spotifyPipelineLog.isEnabled()) {
        spotifyPipelineLog.log('oauth_code_exchange', {
          host_user_id: String(parsed.userId),
          org_key: `user_${parsed.userId}`,
          client_source: copt && copt.clientId ? 'organizations_table' : platformSource,
          client_id_prefix: spotifyPipelineLog.clientIdPrefix(
            copt && copt.clientId ? copt.clientId : platformCid
          ),
        });
      }
    }
    // New OAuth must not reuse a SpotifyService that is still in 429 quarantine: getService()
    // returns the same instance until invalidated; fresh tokens on a quarantined instance keep
    // /api/spotify/* returning 429 without calling api.spotify.com (playlists, devices, etc.).
    if (parsed?.userId != null) {
      multiTenantSpotify.invalidateUserService(parsed.userId);
    }
    const svc =
      parsed?.userId != null
        ? multiTenantSpotify.getService(`user_${parsed.userId}`)
        : spotifyServiceDefault;
    const tokens = await svc.handleCallback(code, redirectForGrant);
    if (parsed && parsed.userId != null) {
      await multiTenantSpotify.setTokens(`user_${parsed.userId}`, tokens);
      if (spotifyPipelineLog.isEnabled()) {
        spotifyPipelineLog.log('oauth_callback_tokens_stored', {
          org_key: `user_${parsed.userId}`,
          host_user_id: String(parsed.userId),
        });
      }
    } else {
      await multiTenantSpotify.setTokens('DEFAULT', tokens);
    spotifyTokens = tokens;
    saveTokens(tokens);
      if (spotifyPipelineLog.isEnabled()) {
        spotifyPipelineLog.log('oauth_callback_tokens_stored', { org_key: 'DEFAULT' });
      }
    }

    if (shouldRedirectBrowser) {
      const room =
        (parsed?.roomId && String(parsed.roomId)) ||
        (state ? roomIdFromSpotifyStatePayload(String(state)) : '');
      const path = room ? `/host/${encodeURIComponent(room)}` : '/';
      res.cookie(SPOTIFY_WEB_SESSION_COOKIE, '1', spotifyWebSessionCookieOpts());
      return res.redirect(302, `${appBase}${path}?spotify=connected`);
    }

    res.cookie(SPOTIFY_WEB_SESSION_COOKIE, '1', spotifyWebSessionCookieOpts());
    res.json({ success: true, message: 'Spotify connected' });
  } catch (error) {
    const detail = spotifyCallbackUserMessage(error);
    if (spotifyPipelineLog.isEnabled()) {
      spotifyPipelineLog.log('oauth_callback_fail', { message: detail });
    }
    console.error('❌ Spotify callback failed:', error?.body || error?.message || error);
    if (shouldRedirectBrowser) {
      return res.redirect(302, `${appBase}/?spotify_error=1`);
    }
    res.status(500).json({
      success: false,
      error: 'Failed to connect Spotify',
      message: detail,
    });
  }
});

// --- YouTube Music (library via Google APIs; host playback in browser is a separate milestone) ---
app.get('/api/youtube/music/status', (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    res.json({
      success: true,
      configured: youtubeMusic.isConfigured(),
      connected: uid != null && youtubeMusic.hasCredentials(uid),
    });
  } catch (_) {
    res.status(500).json({ success: false, error: 'status_failed' });
  }
});

app.get('/api/youtube/music/callback', async (req, res) => {
  const { code, state } = req.query;

  const appBase = publicAppOrigin();
  const wantsJson = spotifyCallbackWantsJson(req);
  const shouldRedirectBrowser = appBase && !wantsJson;

  if (!youtubeMusic.isConfigured()) {
    if (shouldRedirectBrowser) {
      return res.redirect(302, `${appBase}/?youtube_music_error=not_configured`);
    }
    return res.status(503).json({
      success: false,
      error: 'youtube_music_not_configured',
      message: 'Server is missing YouTube Music OAuth credentials.',
    });
  }

  if (!code) {
    if (shouldRedirectBrowser) {
      return res.redirect(302, `${appBase}/?youtube_music_error=missing_code`);
    }
    return res.status(400).json({ error: 'Authorization code required' });
  }

  const rawState = state != null ? String(state).trim() : '';
  const parsed = rawState ? hostAuth.verifyYoutubeMusicOAuthState(rawState) : null;
  if (!parsed) {
    if (shouldRedirectBrowser) {
      return res.redirect(302, `${appBase}/?youtube_music_error=state`);
    }
    return res.status(400).json({
      success: false,
      error: 'oauth_state_expired',
      message:
        'The Google sign-in page was open too long, or the session was invalid. Close this tab, go back to the host room, and connect again.',
    });
  }

  try {
    await youtubeMusic.handleCallback(String(code), parsed.userId);
    if (shouldRedirectBrowser) {
      const room =
        (parsed.roomId && String(parsed.roomId)) ||
        (rawState ? roomIdFromYoutubeMusicStatePayload(rawState) : '');
      const path = room ? `/host/${encodeURIComponent(room)}` : '/';
      return res.redirect(302, `${appBase}${path}?youtube_music=connected`);
    }
    res.json({ success: true, message: 'YouTube Music connected' });
  } catch (error) {
    console.error('❌ YouTube Music callback failed:', error?.message || error);
    if (shouldRedirectBrowser) {
      return res.redirect(302, `${appBase}/?youtube_music_error=1`);
    }
    res.status(500).json({
      success: false,
      error: 'Failed to connect YouTube Music',
      message: typeof error?.message === 'string' ? error.message : 'token_exchange_failed',
    });
  }
});

app.use('/api/youtube/music', (req, res, next) => {
  const full = (req.originalUrl || req.url || '').split('?')[0];
  if (full.includes('/api/youtube/music/callback')) return next();
  if (req.method === 'GET' && full.endsWith('/status')) return next();
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) {
    return res.status(401).json({
      error: 'login_required',
      loginUrl: '/api/auth/google',
      message: 'Sign in with Google to connect YouTube Music for this host.',
    });
  }
  next();
});

app.get('/api/youtube/music/auth-url', (req, res) => {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) {
    return res.status(401).json({ error: 'login_required', loginUrl: '/api/auth/google' });
  }
  if (!youtubeMusic.isConfigured()) {
    return res.status(503).json({
      success: false,
      error: 'youtube_music_not_configured',
      message:
        'Set YOUTUBE_MUSIC_GOOGLE_CLIENT_ID and YOUTUBE_MUSIC_GOOGLE_CLIENT_SECRET for YouTube Music hosting.',
    });
  }
  const roomId = typeof req.query.roomId === 'string' ? req.query.roomId.trim() : '';
  try {
    const url = youtubeMusic.generateAuthUrl(uid, roomId || null);
    res.json({ success: true, url });
  } catch (e) {
    console.error('YouTube Music auth-url:', e?.message || e);
    res.status(500).json({ success: false, error: 'auth_url_failed' });
  }
});

app.get('/api/youtube/music/playlists', async (req, res) => {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) return res.status(401).json({ error: 'login_required' });
  try {
    const playlists = await youtubeMusic.listMyPlaylists(uid);
    res.json({ success: true, playlists });
  } catch (e) {
    const sc = e && e.statusCode;
    if (sc === 401) {
      return res.status(401).json({
        success: false,
        error: 'youtube_not_connected',
        message: 'Connect YouTube Music first.',
      });
    }
    console.error('YouTube Music playlists:', e?.message || e);
    res.status(500).json({ success: false, error: 'playlists_failed' });
  }
});

/** Full video list for a host-owned playlist (same shape as Spotify playlist-tracks `tracks`). */
app.get('/api/youtube/music/playlist/:playlistId/items', async (req, res) => {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) return res.status(401).json({ error: 'login_required' });
  const { playlistId } = req.params;
  const q = req.query || {};
  const rawName = q.playlistName != null ? q.playlistName : q.name;
  const playlistName =
    rawName != null && String(rawName).trim() !== '' ? String(rawName).trim() : '';
  try {
    const tracks = await youtubeMusic.listPlaylistItems(uid, playlistId, {
      playlistName,
    });
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.json({ success: true, tracks });
  } catch (e) {
    const sc = e && e.statusCode;
    if (sc === 401) {
      return res.status(401).json({
        success: false,
        error: 'youtube_not_connected',
        message: 'Connect YouTube Music first.',
      });
    }
    if (sc === 400) {
      return res.status(400).json({
        success: false,
        error: 'bad_request',
        message: e.message || 'Invalid playlist id.',
      });
    }
    console.error('YouTube Music playlist items:', e?.message || e);
    res.status(500).json({ success: false, error: 'playlist_items_failed' });
  }
});

app.post('/api/youtube/music/disconnect', (req, res) => {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) return res.status(401).json({ error: 'login_required' });
  youtubeMusic.clearHost(uid);
  res.json({ success: true });
});

// --- Apple Music (MusicKit developer token + music-user-token library; host browser playback) ---
app.get('/api/apple/music/status', (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    res.json({
      success: true,
      configured: appleMusic.isConfigured(),
      connected: uid != null && appleMusic.hasCredentials(uid),
    });
  } catch (_) {
    res.status(500).json({ success: false, error: 'status_failed' });
  }
});

app.use('/api/apple/music', (req, res, next) => {
  const full = (req.originalUrl || req.url || '').split('?')[0];
  if (req.method === 'GET' && full.endsWith('/status')) return next();
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) {
    return res.status(401).json({
      error: 'login_required',
      loginUrl: '/api/auth/google',
      message: 'Sign in with Google to connect Apple Music for this host.',
    });
  }
  next();
});

app.get('/api/apple/music/developer-token', (req, res) => {
  if (!appleMusic.isConfigured()) {
    return res.status(503).json({
      success: false,
      error: 'apple_music_not_configured',
      message:
        'Set APPLE_MUSIC_TEAM_ID, APPLE_MUSIC_KEY_ID, and APPLE_MUSIC_PRIVATE_KEY (or PRIVATE_KEY_PATH).',
    });
  }
  try {
    const token = appleMusic.getDeveloperToken();
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.json({ success: true, token });
  } catch (e) {
    console.error('Apple Music developer-token:', e?.message || e);
    res.status(500).json({ success: false, error: 'developer_token_failed' });
  }
});

app.post('/api/apple/music/user-token', (req, res) => {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) return res.status(401).json({ error: 'login_required' });
  if (!appleMusic.isConfigured()) {
    return res.status(503).json({
      success: false,
      error: 'apple_music_not_configured',
    });
  }
  const token =
    (req.body && (req.body.musicUserToken || req.body.userToken || req.body.token)) || '';
  try {
    appleMusic.setMusicUserToken(uid, String(token));
    res.json({ success: true, connected: true });
  } catch (e) {
    const sc = e && e.statusCode;
    if (sc === 400) {
      return res.status(400).json({ success: false, error: 'bad_request', message: e.message });
    }
    console.error('Apple Music user-token:', e?.message || e);
    res.status(500).json({ success: false, error: 'user_token_failed' });
  }
});

app.get('/api/apple/music/playlists', async (req, res) => {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) return res.status(401).json({ error: 'login_required' });
  try {
    const playlists = await appleMusic.listMyPlaylists(uid);
    res.json({ success: true, playlists });
  } catch (e) {
    const sc = e && e.statusCode;
    if (sc === 401) {
      return res.status(401).json({
        success: false,
        error: 'apple_not_connected',
        message: 'Connect Apple Music first.',
      });
    }
    console.error('Apple Music playlists:', e?.message || e);
    res.status(500).json({ success: false, error: 'playlists_failed' });
  }
});

app.get('/api/apple/music/playlist/:playlistId/tracks', async (req, res) => {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) return res.status(401).json({ error: 'login_required' });
  const { playlistId } = req.params;
  const q = req.query || {};
  const rawName = q.playlistName != null ? q.playlistName : q.name;
  const playlistName =
    rawName != null && String(rawName).trim() !== '' ? String(rawName).trim() : '';
  try {
    const tracks = await appleMusic.listPlaylistItems(uid, playlistId, {
      playlistName,
    });
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.json({ success: true, tracks });
  } catch (e) {
    const sc = e && e.statusCode;
    if (sc === 401) {
      return res.status(401).json({
        success: false,
        error: 'apple_not_connected',
        message: 'Connect Apple Music first.',
      });
    }
    if (sc === 400) {
      return res.status(400).json({
        success: false,
        error: 'bad_request',
        message: e.message || 'Invalid playlist id.',
      });
    }
    console.error('Apple Music playlist tracks:', e?.message || e);
    res.status(500).json({ success: false, error: 'playlist_tracks_failed' });
  }
});

app.post('/api/apple/music/disconnect', (req, res) => {
  const uid = hostAuth.getHostUserIdFromRequest(req);
  if (!uid) return res.status(401).json({ error: 'login_required' });
  appleMusic.clearHost(uid);
  res.json({ success: true });
});

function isSpotifyHttp429(e) {
  return !!(e && (e.statusCode === 429 || e?.body?.error?.status === 429));
}

/** OAuth client id/secret mismatch — catalog or org credential path. */
function isSpotifyInvalidClientError(e) {
  if (!e) return false;
  const bodyErr = e?.body?.error;
  if (bodyErr === 'invalid_client') return true;
  if (bodyErr && typeof bodyErr === 'object' && bodyErr.error === 'invalid_client') return true;
  const msg = `${e?.message || ''} ${e?.body?.error_description || ''} ${e?.error_description || ''}`;
  return /invalid_client/i.test(msg);
}

function sendSpotify429IfNeeded(res, error) {
  if (!isSpotifyHttp429(error)) return false;
  const h = error.headers || {};
  const ra = h['retry-after'] ?? h['Retry-After'];
  const raNum = ra != null && !Number.isNaN(Number(ra)) ? Number(ra) : null;
  res.status(429).json({
    error: 'spotify_rate_limited',
    message:
      'Spotify is rate-limiting this application. Check the app in the Spotify Developer Dashboard; the server will avoid hammering the API until Retry-After elapses.',
    retryAfterSec: raNum,
  });
  return true;
}

/**
 * Friendly 503 for Spotify upstream blips (502/503/504) on playlist-track loading.
 * Separate from 429 quarantine; returns true if a response was sent.
 */
function sendSpotifyUpstreamUnavailableIfNeeded(res, error) {
  const isFlagged = error?.code === 'spotify_upstream_unavailable';
  if (!isFlagged && !isSpotifyTransient5xx(error)) return false;
  const retryAfterSec =
    error?.retryAfterSec != null && Number(error.retryAfterSec) > 0
      ? Number(error.retryAfterSec)
      : Math.ceil(SPOTIFY_TRACKS_5XX_COOLDOWN_MS / 1000);
  const upstreamStatus = Number(error?.statusCode ?? error?.body?.error?.status ?? 503) || 503;
  res.status(503).json({
    error: 'spotify_upstream_unavailable',
    message: SPOTIFY_UPSTREAM_UNAVAILABLE_MESSAGE,
    retryAfterSec,
    upstreamStatus,
  });
  return true;
}

/** Map Web API / HTTP layer errors to JSON for clients; returns true if response was sent. */
function sendSpotifyWebApiErrorIfNeeded(res, error) {
  if (sendSpotify429IfNeeded(res, error)) return true;
  if (error?.code === 'live_show_api_locked' || /live show/i.test(String(error?.message || ''))) {
    res.status(503).json({
      error: 'live_show_api_locked',
      code: 'live_show_api_locked',
      message:
        error?.message ||
        'Playlist/library Spotify API is locked while a live round is in progress for this host.',
    });
    return true;
  }
  // Transient upstream outage (502/503/504) → friendly 503, distinct from 429 quarantine.
  if (sendSpotifyUpstreamUnavailableIfNeeded(res, error)) return true;
  const sc = Number(
    error?.statusCode ?? error?.body?.error?.status ?? error?.code ?? 0
  );
  if (!sc) return false;
  const msg =
    (error.body && error.body.error && (error.body.error.message || String(error.body.error))) ||
    error?.message ||
    'Spotify request failed';
  const payload = { error: 'spotify_error', message: msg, status: sc, details: error?.body || null };
  if (sc === 401) {
    res.status(401).json({ ...payload, error: 'spotify_unauthorized' });
    return true;
  }
  if (sc === 403) {
    res.status(403).json({ ...payload, error: 'spotify_forbidden' });
    return true;
  }
  if (sc === 404) {
    res.status(404).json({ ...payload, error: 'spotify_not_found' });
    return true;
  }
  if (sc >= 500 && sc < 600) {
    res.status(502).json({ ...payload, error: 'spotify_unavailable' });
    return true;
  }
  return false;
}

/** When TEMPO_SPOTIFY_LOG_ACCOUNT_PROOF=1, log GET /v1/me once per org (extra API call) alongside playlist proof. */
const spotifyAccountProofLoggedForOrg = new Set();

/**
 * Railway-friendly proof that Spotify returned real playlist data (no extra API calls).
 * Optional env adds one /v1/me per org for account id + display name.
 */
function logSpotifyPlaylistSuccessProof(orgId, svc, { spotifyListTotal, playlists }) {
  const rows = playlists || [];
  const sample = rows
    .slice(0, 3)
    .map((p) => (p && p.name ? String(p.name).slice(0, 80) : ''))
    .filter(Boolean);
  const sampleStr = sample.length ? ` sample_first_playlist_names=${JSON.stringify(sample)}` : '';
  const base = `✅ Spotify playlist data [${orgId}]: source=GET /v1/me/playlists spotify_paging_total=${
    spotifyListTotal ?? 'n/a'
  } returned_rows=${rows.length}${sampleStr}`;

  const wantMe =
    process.env.TEMPO_SPOTIFY_LOG_ACCOUNT_PROOF === '1' || process.env.TEMPO_SPOTIFY_LOG_ACCOUNT_PROOF === 'true';
  if (wantMe && !spotifyAccountProofLoggedForOrg.has(orgId)) {
    spotifyAccountProofLoggedForOrg.add(orgId);
    (async () => {
      try {
        const me = await svc.getCurrentUserProfileBrief();
        routineServerLog(
          `${base} | account_proof=GET /v1/me spotify_user_id=${me.spotifyUserId || 'n/a'} display_name=${JSON.stringify(
            me.displayName || ''
          )} product=${me.product || 'n/a'} country=${me.country || 'n/a'}`
        );
      } catch (e) {
        console.warn(`Spotify account proof (GET /v1/me) failed for ${orgId}:`, e?.message || e);
        routineServerLog(base);
      }
    })();
    return;
  }
  routineServerLog(base);
}

app.get('/api/spotify/playlists', async (req, res) => {
  let orgId;
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (uid == null) {
      return res.status(401).json({ error: 'login_required', message: 'Sign in with Google to load playlists.' });
    }
    orgId = `user_${uid}`;
    await multiTenantSpotify.ensureOrgTokensLoaded(orgId);
    const svc = spotifyForRequest(req);
    if (!svc) {
      return res.status(401).json({ error: 'login_required', message: 'Sign in with Google to load playlists.' });
    }
    const orgTokens = multiTenantSpotify.getTokens(orgId);
    if (!orgTokens) {
      return res.status(401).json({ 
        error: `Spotify not connected for ${orgId}`,
        organizationId: orgId,
      });
    }

    /** Host asks for live Spotify list (`?refresh=1`). Normal loads use DB cache when present — avoids redundant GET /v1/me/playlists. */
    const forceLivePlaylistList =
      String(process.env.SPOTIFY_PLAYLIST_LIST_ALWAYS_LIVE || '').trim() === '1' ||
      req.query.refresh === '1' ||
      req.query.force_refresh === '1';

    const playlistListCacheRow = await loadHostPlaylistListCache(orgId);
    const playlistListCacheUsable =
      playlistListCacheRow &&
      Array.isArray(playlistListCacheRow.playlists) &&
      playlistListCacheRow.playlists.length > 0;

    const playlistListQuarantined = svc.isQuarantined();
    const playlistListBurst =
      typeof svc.isNonEssentialSuppressed === 'function' && svc.isNonEssentialSuppressed();
    const playlistListLiveLocked =
      !playlistListQuarantined &&
      !playlistListBurst &&
      typeof svc.isNonEssentialTrafficBlocked === 'function' &&
      svc.isNonEssentialTrafficBlocked();
    // An explicit Refresh may list /me/playlists during a live round (one paced fetch).
    // Quarantine and burst suppression still win. This does not fetch playlist tracks.
    const allowLivePlaylistRefresh = forceLivePlaylistList && playlistListLiveLocked;
    if (
      playlistListQuarantined ||
      playlistListBurst ||
      (playlistListLiveLocked && !forceLivePlaylistList)
    ) {
      if (playlistListCacheUsable) {
        if (spotifyPipelineLog.isEnabled()) {
          spotifyPipelineLog.log('playlists_serving_from_list_cache', {
            org_key: orgId,
            reason: svc.isQuarantined() ? 'in_process_quarantine' : 'live_show_api_locked',
          });
        }
        return res.json({
          success: true,
          playlists: playlistListCacheRow.playlists,
          organizationId: orgId,
          spotifyListTotal:
            playlistListCacheRow.spotifyListTotal != null ? playlistListCacheRow.spotifyListTotal : undefined,
          fromSpotifyListCache: true,
          stale: true,
          liveShowLocked: playlistListLiveLocked,
          cacheUpdatedAt: playlistListCacheRow.updatedAt,
          cacheMessage: playlistListQuarantined
            ? 'Spotify quarantine active — serving last saved playlist list.'
            : playlistListBurst
              ? 'Spotify library refresh is waiting out a short cooldown. Showing the last saved list.'
              : 'Live round in progress — playlist library refresh is locked. Showing last saved list.',
          webApiQuarantine: svc.getWebApiQuarantineInfo(),
        });
      }
      return respondSpotifyNonEssentialBlocked(
        res,
        svc,
        playlistListQuarantined
          ? 'Spotify API quarantine active (recent 429).'
          : playlistListBurst
            ? 'Spotify library refresh is in a short cooldown after heavy traffic. Try again when it ends.'
            : 'Cannot refresh Spotify playlists while a live round is in progress.',
      );
    }

    if (!forceLivePlaylistList && playlistListCacheUsable) {
      if (spotifyPipelineLog.isEnabled()) {
        spotifyPipelineLog.log('playlists_serving_from_list_cache', {
          org_key: orgId,
          host_user_id: String(uid),
          reason: 'server_playlist_list_cache_no_live_fetch',
        });
      }
      return res.json({
        success: true,
        playlists: playlistListCacheRow.playlists,
        organizationId: orgId,
        spotifyListTotal:
          playlistListCacheRow.spotifyListTotal != null ? playlistListCacheRow.spotifyListTotal : undefined,
        fromSpotifyListCache: true,
        stale: true,
        cacheUpdatedAt: playlistListCacheRow.updatedAt,
        cacheMessage:
          'Showing your Spotify library list cached on Tempo (no Spotify request for this load). Tap Refresh Spotify library when you create or follow new playlists — fewer live refreshes reduce Spotify rate limits.',
        webApiQuarantine: svc.getWebApiQuarantineInfo(),
      });
    }

    if (spotifyPipelineLog.isEnabled()) {
      const copt = organizationsStore.getCredentialOptionsForUser(uid);
      spotifyPipelineLog.log('playlists_route_pre_getUserPlaylists', {
        org_key: orgId,
        host_user_id: String(uid),
        cred_map: copt === undefined ? 'unprimed' : copt === null ? 'env' : 'org_row',
        org_client_id_prefix: copt && copt.clientId ? spotifyPipelineLog.clientIdPrefix(copt.clientId) : 'n/a',
        server_env_client_id_prefix: spotifyPipelineLog.clientIdPrefix(process.env.SPOTIFY_CLIENT_ID),
        spotifyService_client_id_prefix: svc._pipelineClientIdPrefix,
        spotifyService_cred_mode: svc._pipelineCredentialMode,
        force_live_playlist_list: String(forceLivePlaylistList),
      });
    }

    const priorListCache = await loadHostPlaylistListCache(orgId);
    const { playlists: livePlaylists, spotifyListTotal } = await svc.getUserPlaylists(
      allowLivePlaylistRefresh ? { allowDuringLiveShow: true } : undefined,
    );
    // /me/playlists often returns description:null — keep notes we already fetched via brief GET.
    const playlists = mergePlaylistListPreservingDescriptions(
      livePlaylists,
      priorListCache && priorListCache.playlists,
    );
    await saveHostPlaylistListCache(orgId, { playlists, spotifyListTotal });
    logSpotifyPlaylistSuccessProof(orgId, svc, { spotifyListTotal, playlists });

    res.json({ 
      success: true, 
      playlists,
      organizationId: orgId,
      /** Spotify PagingObject total from /v1/me/playlists (same account as the access token). */
      spotifyListTotal: spotifyListTotal != null ? spotifyListTotal : undefined,
      webApiQuarantine: svc.getWebApiQuarantineInfo(),
    });
  } catch (error) {
    if (isSpotifyHttp429(error)) {
      const cached429 = await loadHostPlaylistListCache(orgId);
      if (cached429 && Array.isArray(cached429.playlists) && cached429.playlists.length > 0) {
        if (spotifyPipelineLog.isEnabled()) {
          spotifyPipelineLog.log('playlists_serving_from_list_cache', { org_key: orgId, reason: 'spotify_429' });
        }
        return res.json({
          success: true,
          playlists: cached429.playlists,
          organizationId: orgId,
          spotifyListTotal: cached429.spotifyListTotal != null ? cached429.spotifyListTotal : undefined,
          fromSpotifyListCache: true,
          stale: true,
          cacheUpdatedAt: cached429.updatedAt,
          cacheMessage:
            'Spotify is rate-limiting the library list (GET /v1/me/playlists). Showing the last list we saved. You can add a playlist by link without listing the library, or use Refresh after cooldown.',
          webApiQuarantine: spotifyForRequest(req).getWebApiQuarantineInfo(),
        });
      }
    }
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error getting playlists:', error);
    res.status(500).json({ error: 'Failed to get playlists' });
  }
});

app.post('/api/spotify/playlist-lookup', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (uid == null) {
      return res.status(401).json({ error: 'login_required', message: 'Sign in with Google first.' });
    }
    const orgId = `user_${uid}`;
    await multiTenantSpotify.ensureOrgTokensLoaded(orgId);
    if (!multiTenantSpotify.getTokens(orgId)) {
      return res.status(400).json({ error: 'spotify_not_connected', message: 'Connect Spotify from the host screen first.' });
    }
    const svc = spotifyForRequest(req);
    if (!svc) {
      return res.status(401).json({ error: 'login_required' });
    }
    if (typeof svc.isNonEssentialTrafficBlocked === 'function' && svc.isNonEssentialTrafficBlocked()) {
      return respondSpotifyNonEssentialBlocked(
        res,
        svc,
        'Cannot look up Spotify playlists while a live round is in progress (or during Spotify quarantine).',
      );
    }
    const raw = req.body && (req.body.urlOrId != null ? String(req.body.urlOrId) : String(req.body.input || ''));
    const pid = parseSpotifyPlaylistIdFromUserInput(raw);
    if (!pid) {
      return res.status(400).json({
        error: 'bad_input',
        message: 'Paste a Spotify playlist link (open.spotify.com/playlist/…) or the playlist id.',
      });
    }
    const playlist = await svc.getPlaylistMetadataBrief(pid, { emergencyBypassQuarantine: true });
    if (playlist && typeof playlist.description === 'string' && playlist.description.trim()) {
      await patchHostPlaylistListCacheMeta(orgId, playlist.id, {
        description: playlist.description,
        name: playlist.name,
        tracks: playlist.tracks,
      });
    }
    return res.json({ success: true, playlist });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('POST /api/spotify/playlist-lookup:', error);
    res.status(500).json({ error: 'playlist_lookup_failed', message: error && error.message ? String(error.message) : 'error' });
  }
});

/**
 * On-demand playlist note for Plan Rounds (click-to-load only on the host).
 * Uses GET /v1/playlists/{id} — never bulk / never shelf auto-hydrate.
 */
app.get('/api/spotify/playlist-metadata/:playlistId', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (uid == null) {
      return res.status(401).json({ error: 'login_required', message: 'Sign in with Google first.' });
    }
    const orgId = `user_${uid}`;
    await multiTenantSpotify.ensureOrgTokensLoaded(orgId);
    if (!multiTenantSpotify.getTokens(orgId)) {
      return res.status(400).json({ error: 'spotify_not_connected', message: 'Connect Spotify from the host screen first.' });
    }
    const svc = spotifyForRequest(req);
    if (!svc) {
      return res.status(401).json({ error: 'login_required' });
    }
    const metaAllowLive = req.query.allowLive === '1';
    const metaQuarantined = typeof svc.isQuarantined === 'function' && svc.isQuarantined();
    const metaBurst =
      typeof svc.isNonEssentialSuppressed === 'function' && svc.isNonEssentialSuppressed();
    const metaBlocked =
      metaQuarantined ||
      metaBurst ||
      (typeof svc.isNonEssentialTrafficBlocked === 'function' && svc.isNonEssentialTrafficBlocked());
    const metaLiveOnly = metaBlocked && !metaQuarantined && !metaBurst;
    // Refuse before any Spotify call when quarantined, in a burst cooldown, or live-locked
    // without an explicit one-playlist refresh.
    if (metaBlocked && !(metaAllowLive && metaLiveOnly)) {
      return respondSpotifyNonEssentialBlocked(
        res,
        svc,
        metaQuarantined
          ? 'Cannot load playlist notes while Spotify quarantine is active.'
          : metaBurst
            ? 'Playlist refresh is in a short cooldown. Try again when it ends.'
            : 'Cannot load playlist notes while a live round is in progress.',
      );
    }
    const pid = parseSpotifyPlaylistIdFromUserInput(req.params.playlistId);
    if (!pid) {
      return res.status(400).json({ error: 'bad_input', message: 'Invalid Spotify playlist id.' });
    }
    if (isInternalPlaylistId(pid)) {
      return res.status(400).json({
        error: 'internal_playlist_id',
        message: 'This playlist id is a server snapshot, not a Spotify playlist.',
      });
    }
    // No emergency bypass — playlist notes are non-essential; respect quarantine.
    const playlist = await svc.getPlaylistMetadataBrief(pid, {
      allowDuringLiveShow: metaAllowLive && metaLiveOnly,
    });
    // Always patch list-cache meta on explicit metadata fetch (title / count / description).
    if (playlist && playlist.id) {
      await patchHostPlaylistListCacheMeta(orgId, playlist.id, {
        description:
          typeof playlist.description === 'string' ? playlist.description : undefined,
        name: playlist.name,
        tracks: playlist.tracks,
      });
    }
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    return res.json({ success: true, playlist });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('GET /api/spotify/playlist-metadata:', error);
    res.status(500).json({
      error: 'playlist_metadata_failed',
      message: error && error.message ? String(error.message) : 'error',
    });
  }
});

app.get('/api/spotify/playlists/:playlistId/tracks', async (req, res) => {
  try {
    const { playlistId } = req.params;
    if (isInternalPlaylistId(playlistId)) {
      return res.status(400).json({
        error: 'internal_playlist_id',
        message: 'This playlist id is a server snapshot, not a Spotify playlist.',
      });
    }
    // Same resilient path as /api/spotify/playlist-tracks (DB cache fallback + 5xx cooldown).
    const result = await fetchHostPlaylistTracksForApi(req, playlistId, null, {
      forceRefresh: false,
    });
    res.json(result.tracks);
  } catch (error) {
    if (sendSpotifyUpstreamUnavailableIfNeeded(res, error)) {
      console.warn(
        `⚠️ Spotify upstream unavailable for playlist ${req.params?.playlistId || '?'} — served friendly 503`,
      );
      return;
    }
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error getting playlist tracks:', error);
    res.status(500).json({ error: 'Failed to get playlist tracks' });
  }
});

// Spotify API endpoints
app.get('/api/spotify/devices', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    const orgId = `user_${uid}`;
    const orgTokens = multiTenantSpotify.getTokens(orgId);
    if (!orgTokens || !orgTokens.accessToken) {
      return res.status(401).json({ error: 'Spotify not connected', organizationId: orgId });
    }

    const spotifyReq = spotifyForRequest(req);
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    if (spotifyReq && spotifyReq.isQuarantined() && forceRefresh) {
      return res.status(429).json({
        error: 'spotify_rate_limited',
        message: 'Spotify API quarantine active (recent 429). Wait a few seconds, then tap Refresh devices.',
        retryAfterSec: spotifyReq.getQuarantineRemainingSec(),
        webApiQuarantine: spotifyReq.getWebApiQuarantineInfo(),
      });
    }
    if (forceRefresh && orgHasAnyLiveRoom(orgId)) {
      return respondSpotifyNonEssentialBlocked(
        res,
        spotifyReq,
        'Device refresh is locked while a live round is in progress. Use the locked speaker already selected.',
      );
    }
    routineServerLog(
      `📱 Fetching available Spotify devices (org ${orgId}${forceRefresh ? ', refresh=1' : ''})...`,
    );
    const devices = await spotifyReq.getUserDevices({ forceRefresh });
    let currentPlayback = null;
    if (!spotifyReq.wasLastUserDevicesFromCache() && !orgHasAnyLiveRoom(orgId)) {
      try {
        currentPlayback = await spotifyReq.getCurrentPlaybackState();
      } catch (_) {}
    }
    const currentDevice = currentPlayback?.device || null;
    
    const savedDevice = loadSavedDeviceForUser(uid);
    
    if (devices.length === 0) {
      routineServerLog('⚠️  No devices found - user may need to open Spotify on a device');
    } else {
      routineServerLog(`✅ Found ${devices.length} devices:`);
      devices.forEach(device => {
        const status = device.is_active ? '🟢 Active' : '⚪ Inactive';
        const isSaved = savedDevice && savedDevice.id === device.id ? ' 💾 Saved' : '';
        routineServerLog(`  - ${device.name} (${device.type}) ${status}${isSaved}`);
      });
    }
    
    // If we have a saved device but it's not in the current list, add it
    let allDevices = devices.map(spotifyDevices.annotateSpotifyDevice);
    if (savedDevice && !devices.find(d => d.id === savedDevice.id)) {
      routineServerLog(`📁 Adding saved device to list: ${savedDevice.name}`);
      allDevices.push(
        spotifyDevices.annotateSpotifyDevice({
          ...savedDevice,
          is_active: false,
          is_restricted: false,
          is_private_session: false,
        }),
      );
    }

    const jamActive = allDevices.some((d) => d.isJam && d.is_active);
    if (jamActive) {
      routineServerLog('ℹ️ Spotify Jam (social-connect) session is active');
    }
    
    res.json({ 
      devices: allDevices,
      savedDevice: savedDevice,
      currentDevice: currentDevice ? spotifyDevices.annotateSpotifyDevice(currentDevice) : null,
      jamActive,
    });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error getting devices:', error);
    res.status(500).json({ error: 'Failed to retrieve devices' });
  }
});

// Save selected device
app.post('/api/spotify/save-device', async (req, res) => {
  try {
    const { device, venueSpotifyJamMode } = req.body;
    const uid = hostAuth.getHostUserIdFromRequest(req);
    
    if (!device || !device.id) {
      return res.status(400).json({ error: 'Device information required' });
    }
    if (spotifyDevices.isSpotifyJamDevice(device) && !venueSpotifyJamMode) {
      return res.status(400).json({
        error: 'jam_device_requires_venue_mode',
        message:
          'Enable “Venue uses Spotify Jam” in Connection before saving a Jam session as your playback device.',
      });
    }
    if (uid == null) {
      return res.status(401).json({ error: 'login_required' });
    }
    
    saveDeviceForUser(uid, device);
    routineServerLog(`💾 Device saved: ${device.name} (${device.id})`);
    
    res.json({ 
      success: true, 
      message: `Device saved: ${device.name}`,
      device: device
    });
  } catch (error) {
    console.error('Error saving device:', error);
    res.status(500).json({ error: 'Failed to save device' });
  }
});

app.post('/api/spotify/play', async (req, res) => {
  try {
    const { deviceId, uris, position } = req.body;
    await spotifyForRequest(req).startPlayback(deviceId, uris, position);
    res.json({ success: true, message: 'Playback started' });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error starting playback:', error);
    res.status(500).json({ error: 'Failed to start playback' });
  }
});

app.post('/api/spotify/pause', async (req, res) => {
  try {
    const { deviceId } = req.body;
    await spotifyForRequest(req).pausePlayback(deviceId);
    res.json({ success: true, message: 'Playback paused' });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error pausing playback:', error);
    res.status(500).json({ error: 'Failed to pause playback' });
  }
});

app.post('/api/spotify/next', async (req, res) => {
  try {
    const { deviceId } = req.body;
    await spotifyForRequest(req).nextTrack(deviceId);
    res.json({ success: true, message: 'Skipped to next track' });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error skipping track:', error);
    res.status(500).json({ error: 'Failed to skip track' });
  }
});

// Explicit transfer to locked device (Activate / recover). play=true keeps Windows Now Playing bound.
app.post('/api/spotify/transfer', async (req, res) => {
  try {
    const { deviceId, play = true } = req.body || {};
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ success: false, error: 'Spotify not connected' });
    }
    if (!deviceId || typeof deviceId !== 'string') {
      return res.status(400).json({ success: false, error: 'deviceId required' });
    }

    routineServerLog(`🔀 Transfer request to device ${deviceId} (play=${!!play})`);
    await spotifyForRequest(req).ensureValidToken();

    const spTransfer = spotifyForRequest(req);
    // One devices list for presence check — host UI force-refreshes after Activate; skip
    // redundant profile + post-transfer devices + player-state (saved ~3–4 Web API calls).
    const devices = await spTransfer.getUserDevices({ forceRefresh: true });
    const found = devices.find((d) => d.id === deviceId);
    if (!found) {
      routineServerLog('⚠️ Target device not in list; attempting activation...');
      const activated = await spTransfer.activateDevice(deviceId);
      if (!activated) {
        return res.status(404).json({ success: false, error: 'Device not available; open Spotify on that device and try again' });
      }
    }

    await spTransfer.transferPlayback(deviceId, !!play);
    spTransfer.invalidateUserDevicesCache();
    routineServerLog(`✅ Transferred playback to ${deviceId}`);

    res.json({
      success: true,
      deviceId,
      profile: null,
      devices,
      currentPlayback: null,
    });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    const msg = error?.body?.error?.message || error?.message || 'Unknown error';
    console.error('❌ Error transferring playback:', msg);
    res.status(500).json({ success: false, error: msg });
  }
});

app.get('/api/spotify/current', async (req, res) => {
  try {
    const track = await spotifyForRequest(req).getCurrentTrack();
    res.json(track);
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error getting current track:', error);
    res.status(500).json({ error: 'Failed to get current track' });
  }
});

// QR proxy to avoid cross-origin embed restrictions
app.get('/api/qr', (req, res) => {
  try {
    const data = req.query.data;
    const size = String(req.query.size || '192');
    if (!data) return res.status(400).send('data required');
    const primary = `https://api.qrserver.com/v1/create-qr-code/?size=${encodeURIComponent(size)}x${encodeURIComponent(size)}&data=${encodeURIComponent(data)}`;
    const fallback = `https://chart.googleapis.com/chart?cht=qr&chs=${encodeURIComponent(size)}x${encodeURIComponent(size)}&chl=${encodeURIComponent(data)}`;

    const pipeImage = (url) => {
      https.get(url, (r) => {
        if (r.statusCode && r.statusCode >= 400) {
          // try fallback
          if (url !== fallback) return pipeImage(fallback);
          return res.status(502).send('QR service failed');
        }
        res.setHeader('Content-Type', r.headers['content-type'] || 'image/png');
        r.pipe(res);
      }).on('error', () => {
        if (url !== fallback) return pipeImage(fallback);
        res.status(502).send('QR fetch error');
      });
    };

    pipeImage(primary);
  } catch (e) {
    res.status(500).send('QR error');
  }
});

// Extended Spotify control endpoints
app.post('/api/spotify/shuffle', async (req, res) => {
  try {
    const { shuffle, deviceId } = req.body;
    if (shuffle === undefined) return res.status(400).json({ success: false, error: 'shuffle boolean required' });
    await spotifyForRequest(req).ensureValidToken();
    await spotifyForRequest(req).setShuffleState(!!shuffle, deviceId);
    res.json({ success: true });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error setting shuffle:', error);
    res.status(500).json({ success: false, error: 'Failed to set shuffle' });
  }
});

app.post('/api/spotify/repeat', async (req, res) => {
  try {
    const { state, deviceId } = req.body;
    if (!['track', 'context', 'off'].includes(state)) {
      return res.status(400).json({ success: false, error: 'Invalid repeat state' });
    }
    await spotifyForRequest(req).ensureValidToken();
    await spotifyForRequest(req).setRepeatState(state, deviceId);
    res.json({ success: true });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error setting repeat:', error);
    res.status(500).json({ success: false, error: 'Failed to set repeat' });
  }
});

app.post('/api/spotify/previous', async (req, res) => {
  try {
    const { deviceId } = req.body;
    await spotifyForRequest(req).ensureValidToken();
    await spotifyForRequest(req).previousTrack(deviceId);
    res.json({ success: true });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error going to previous track:', error);
    res.status(500).json({ success: false, error: 'Failed to go to previous track' });
  }
});

app.post('/api/spotify/queue', async (req, res) => {
  try {
    const { uri, deviceId } = req.body;
    if (!uri) return res.status(400).json({ success: false, error: 'uri required' });
    await spotifyForRequest(req).ensureValidToken();
    await spotifyForRequest(req).addToQueue(uri, deviceId);
    res.json({ success: true });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error adding to queue:', error);
    res.status(500).json({ success: false, error: 'Failed to add to queue' });
  }
});

// Force device detection by attempting playback
app.post('/api/spotify/force-device', async (req, res) => {
  try {
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ error: 'Spotify not connected' });
    }

    routineServerLog('🔄 Attempting to force device detection...');
    
    // Use the enhanced forceDeviceActivation method
    const result = await spotifyForRequest(req).forceDeviceActivation();
    
    if (result.success) {
      routineServerLog(`✅ Device activated: ${result.device.name}`);
      res.json({ 
        success: true, 
        message: `Device activated: ${result.device.name}`,
        device: result.device
      });
    } else {
      routineServerLog('❌ No devices available for activation');
      res.status(404).json({ 
        success: false, 
        error: 'No devices available for activation',
        message: 'Please open Spotify on any device and try again'
      });
    }
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error forcing device detection:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Failed to force device detection',
      message: 'Please try again or open Spotify on your device'
    });
  }
});

// Refresh Spotify connection endpoint (current host's tokens only)
app.post('/api/spotify/refresh', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (!uid) return res.status(401).json({ error: 'login_required' });
    const orgId = `user_${uid}`;
    const tok = multiTenantSpotify.getTokens(orgId);
    if (!tok || !tok.refreshToken) {
      return res.status(401).json({ error: 'No refresh token available' });
    }

    routineServerLog('🔄 Refreshing Spotify access token for', orgId);
    const svc = multiTenantSpotify.getService(orgId);
    await svc.refreshAccessToken();
    await multiTenantSpotify.setTokens(orgId, {
      accessToken: svc.accessToken,
      refreshToken: svc.refreshToken || tok.refreshToken,
      expiresIn: 3600,
    });
    // Never punch through Spotify Retry-After — clearing quarantine mid-cooldown restarts 429 death spirals.
    if (svc.isQuarantined()) {
      return res.json({
        success: true,
        message: 'Access token refreshed; Spotify API quarantine still active until Retry-After elapses.',
        webApiQuarantine: svc.getWebApiQuarantineInfo(),
        quarantineCleared: false,
      });
    }

    routineServerLog('✅ Spotify access token refreshed successfully');
    res.json({ success: true, message: 'Spotify connection refreshed', quarantineCleared: false });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error refreshing Spotify connection:', error);
    res.status(500).json({ error: 'Failed to refresh Spotify connection' });
  }
});

// Volume control endpoint
app.post('/api/spotify/volume', async (req, res) => {
  try {
    const { volume, deviceId, roomId } = req.body;
    
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ error: 'Spotify not connected' });
    }
    
    if (volume === undefined || volume < 0 || volume > 100) {
      return res.status(400).json({ error: 'Invalid volume level (0-100)' });
    }
    
    routineServerLog(`🔊 Setting volume to ${volume}% on device: ${deviceId}`);
    
    await spotifyForRequest(req).ensureValidToken();
    await spotifyForRequest(req).setVolume(volume, deviceId);
    
    // Mute is for the current round only. The Tempo slider stays room.volume so the next round is not silent.
    const ephemeral = req.body?.ephemeral === true;
    if (roomId) {
      const room = rooms.get(roomId);
      if (room) {
        if (ephemeral) {
          room._spotifyVolumeMuted = Number(volume) === 0;
          routineServerLog(`🔇 Device volume ${volume}% (not saved as the round volume) in room ${roomId}`);
        } else {
          room.volume = volume;
          room._spotifyVolumeApplied = volume;
          room._spotifyVolumeMuted = false;
          routineServerLog(`💾 Saved volume ${volume}% to room ${roomId}`);
        }
      }
    }
    
    routineServerLog('✅ Volume set successfully');
    res.json({ success: true, message: 'Volume updated' });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error setting volume:', error);
    res.status(500).json({ error: 'Failed to set volume' });
  }
});

// Seek endpoint
app.post('/api/spotify/seek', async (req, res) => {
  try {
    const { position, deviceId } = req.body;
    
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ error: 'Spotify not connected' });
    }
    
    if (position === undefined || position < 0) {
      return res.status(400).json({ error: 'Invalid position' });
    }
    
    routineServerLog(`⏩ Seeking to position ${position}ms on device: ${deviceId}`);
    
    await spotifyForRequest(req).ensureValidToken();
    await spotifyForRequest(req).seekToPosition(position, deviceId);
    
    routineServerLog('✅ Seek successful');
    res.json({ success: true, message: 'Seek completed' });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error seeking:', error);
    res.status(500).json({ error: 'Failed to seek' });
  }
});

// Get current playback state (normalized for client)
app.get('/api/spotify/current-playback', async (req, res) => {
  try {
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ success: false, error: 'Spotify not connected' });
    }
    const uid = hostAuth.getHostUserIdFromRequest(req);
    const orgId = uid != null ? `user_${uid}` : null;
    const s = spotifyForRequest(req);
    if (s && s.isQuarantined() && s.getQuarantineRemainingSec() > 0) {
      return res.status(429).json({
        success: false,
        error: 'spotify_rate_limited',
        retryAfterSec: s.getQuarantineRemainingSec(),
      });
    }
    // Host HTTP poll must not burn /me/player while a live round uses the same org quota.
    if (orgId && orgHasAnyLiveRoom(orgId)) {
      return res.json({
        success: true,
        playbackState: null,
        liveShowLocked: true,
        message: 'Playback sync poll skipped during live round — Tempo controls the speaker.',
      });
    }
    await s.ensureValidToken();
    const playback = await s.getCurrentPlaybackState();
    res.json({ success: true, playbackState: playback || null });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error getting current playback:', error);
    res.status(500).json({ success: false, error: 'Failed to get current playback' });
  }
});

// Get playlist tracks
app.get('/api/spotify/playlist-tracks/:playlistId', async (req, res) => {
  try {
    const { playlistId } = req.params;
    
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ error: 'Spotify not connected' });
    }
    
    const svc = spotifyForRequest(req);
    await svc.ensureValidToken();
    
    // If the host already has the name (e.g. from the library), skip an extra getPlaylist() Web API call.
    const q = req.query || {};
    const rawName = q.playlistName != null ? q.playlistName : q.name;
    const nameFromClient =
      rawName != null && String(rawName).trim() !== '' ? String(rawName).trim() : '';
    let playlistInfo = null;
    if (nameFromClient) {
      playlistInfo = { id: playlistId, name: nameFromClient };
    }
    // Never call raw spotifyApi.getPlaylist here — bypasses quarantine / live-show locks.

    const forceRefresh =
      req.query.refresh === '1' ||
      req.query.refresh === 'true' ||
      req.query.forceRefresh === '1';
    const allowDuringLiveShow = forceRefresh && (req.query.allowLive === '1' || req.query.allowLive === 'true');
    const result = await fetchHostPlaylistTracksForApi(req, playlistId, playlistInfo, {
      forceRefresh,
      allowDuringLiveShow,
    });

    // Dynamic per-host Spotify data — discourage proxy/browser caching of playlist payloads (was showing as 304 + tiny transfer in DevTools).
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');

    res.json({
      success: true,
      tracks: result.tracks,
      ...(result.loadStats ? { loadStats: result.loadStats } : {}),
      ...(result.fromTracksCache ? { fromTracksCache: true } : {}),
      ...(result.stale ? { stale: true } : {}),
      ...(result.cacheUpdatedAt ? { cacheUpdatedAt: result.cacheUpdatedAt } : {}),
      ...(result.upstreamUnavailable ? { upstreamUnavailable: true } : {}),
      ...(result.cacheMessage ? { cacheMessage: result.cacheMessage } : {}),
      ...(result.fromOrgTeammateCache ? { fromOrgTeammateCache: true } : {}),
      ...(result.fromOrgPrepSnapshot ? { fromOrgPrepSnapshot: true } : {}),
      ...(result.fromAdminHostCache ? { fromAdminHostCache: true } : {}),
      ...(result.fromAdminPrepSnapshot ? { fromAdminPrepSnapshot: true } : {}),
      webApiQuarantine: svc.getWebApiQuarantineInfo(),
    });
  } catch (error) {
    if (error?.code === 'org_playlist_private_no_snapshot') {
      return res.status(403).json({
        error: 'org_playlist_private_no_snapshot',
        message:
          error.message ||
          'This playlist is private on another Spotify account and Tempo has no saved snapshot yet.',
        status: 403,
      });
    }
    if (sendSpotifyUpstreamUnavailableIfNeeded(res, error)) {
      console.warn(
        `⚠️ Spotify upstream unavailable for playlist ${req.params?.playlistId || '?'} — served friendly 503`,
      );
      return;
    }
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error getting playlist tracks:', error);
    res.status(500).json({ error: 'Failed to get playlist tracks' });
  }
});

/**
 * LK-owned catalog Spotify account — playlist summaries (allowlisted ids only).
 * Host Google session required; does not use the host’s Spotify token.
 */
app.get('/api/spotify/catalog/packs', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (uid == null) {
      return res.status(401).json({ error: 'login_required', message: 'Sign in with Google first.' });
    }
    if (catalogSpotify.isCatalogPublicFetchDisabled()) {
      routineServerLog(
        '[catalog] GET /api/spotify/catalog/packs: TEMPO_CATALOG_PUBLIC_FETCH_DISABLED — not calling Spotify'
      );
      return res.json({
        success: true,
        configured: false,
        packs: [],
        catalogPublicFetchDisabled: true,
      });
    }
    if (!catalogSpotify.isCatalogFeatureConfigured()) {
      return res.json({ success: true, configured: false, packs: [] });
    }

    const forceRefresh = req.query.force === '1' || req.query.refresh === '1';
    const cacheKey = catalogSpotify.getCatalogPackSummariesCacheKey();
    const ttlMs = readCatalogPacksServerCacheTtlMs();
    const manualRefreshCooldownMs = readCatalogPacksManualRefreshCooldownMs();

    const respondFromPostgresCache = async (extra = {}) => {
      if (!db) return null;
      const cached = await loadCatalogPackSummariesCacheRow(cacheKey);
      if (!cached || !Array.isArray(cached.data.packs)) return null;
      return res.json({
        success: true,
        configured: true,
        packs: cached.data.packs,
        catalogPrefixDiscoverySkipped: cached.data.catalogPrefixDiscoverySkipped,
        fromCatalogServerCache: true,
        catalogCacheUpdatedAt: cached.updatedAtIso,
        manualRefreshCooldownMs,
        ...extra,
      });
    };

    const catalogBlock = catalogLiveFetchBlockedReason(uid);
    if (catalogBlock) {
      routineServerLog(
        `[catalog] GET /api/spotify/catalog/packs: skipping live Spotify (${catalogBlock})`,
      );
      const cachedOnly = await respondFromPostgresCache({
        catalogLiveFetchSkipped: catalogBlock,
        message:
          catalogBlock === 'live_round'
            ? 'Official packs stay on the saved list during a live round.'
            : 'Spotify rejected the catalog app credentials (invalid_client). Showing the last saved packs.',
      });
      if (cachedOnly) return cachedOnly;
      return res.json({
        success: true,
        configured: true,
        packs: [],
        catalogLiveFetchSkipped: catalogBlock,
        manualRefreshCooldownMs,
        message:
          catalogBlock === 'live_round'
            ? 'Official packs stay on the saved list during a live round.'
            : 'Spotify rejected the catalog app credentials (invalid_client). No saved pack list yet.',
      });
    }

    if (forceRefresh) {
      const cd = catalogPacksManualRefreshState();
      if (!cd.allowed) {
        routineServerLog(
          `[catalog] GET /api/spotify/catalog/packs?force=1: cooldown active (${Math.round(cd.remainingMs / 1000)}s remaining) — not calling Spotify`
        );
        const skipped = await respondFromPostgresCache({
          refreshSkipped: true,
          cooldownRemainingMs: cd.remainingMs,
          message: formatCatalogPacksCooldownMessage(cd.remainingMs),
        });
        if (skipped) return skipped;
        return res.json({
          success: true,
          configured: true,
          packs: [],
          refreshSkipped: true,
          cooldownRemainingMs: cd.remainingMs,
          message: formatCatalogPacksCooldownMessage(cd.remainingMs),
          manualRefreshCooldownMs,
        });
      }

      catalogSpotify.invalidateCatalogPrefixDiscoveryCache();
      markCatalogPacksManualRefreshAttempt();
      routineServerLog('[catalog] GET /api/spotify/catalog/packs?force=1: manual refresh — live Spotify fetch');

      let catalogResult;
      try {
        catalogResult = await catalogSpotify.loadCatalogPackSummariesForApi();
      } catch (fetchErr) {
        if (db) {
          const stale = await loadCatalogPackSummariesCacheRow(cacheKey);
          if (stale && Array.isArray(stale.data.packs) && stale.data.packs.length > 0) {
            const is429 = isSpotifyHttp429(fetchErr);
            const badClient = isSpotifyInvalidClientError(fetchErr);
            if (badClient) noteCatalogInvalidClient();
            routineServerLog(
              `[catalog] GET /api/spotify/catalog/packs?force=1: live fetch failed — returning stale Postgres cache${
                is429 ? ' (429)' : badClient ? ' (invalid_client)' : ''
              }`
            );
            return res.json({
              success: true,
              configured: true,
              packs: stale.data.packs,
              catalogPrefixDiscoverySkipped: stale.data.catalogPrefixDiscoverySkipped,
              fromCatalogServerCache: true,
              catalogCacheStale: true,
              catalogCacheUpdatedAt: stale.updatedAtIso,
              manualRefresh: true,
              refreshFailed: true,
              manualRefreshCooldownMs,
              message: is429
                ? 'Spotify is rate-limiting catalog discovery. Showing the last saved official packs list — try again after cooldown.'
                : badClient
                  ? 'Spotify rejected the catalog app credentials (invalid_client). Showing the last saved packs — reconnect Spotify or check Admin catalog/org client id+secret.'
                  : 'Could not refresh official packs from Spotify. Showing the last saved list.',
            });
          }
        }
        if (isSpotifyInvalidClientError(fetchErr)) noteCatalogInvalidClient();
        throw fetchErr;
      }

      if (db && catalogResult && Array.isArray(catalogResult.packs)) {
        await persistCatalogPackSummariesToPostgresIfAllowed(catalogResult);
      }

      const packs = catalogResult.packs;
      const catalogPrefixDiscoverySkipped = catalogResult.catalogPrefixDiscoverySkipped === true;
      catalogInvalidClientUntilMs = 0;
      if (packs.length === 0) {
        routineServerLog(
          catalogPrefixDiscoverySkipped
            ? '[catalog] GET /api/spotify/catalog/packs?force=1: 0 packs — prefix discovery skipped (Spotify rate limit / quarantine)'
            : '[catalog] GET /api/spotify/catalog/packs?force=1: configured but 0 packs after manual refresh'
        );
      } else {
        routineServerLog(
          `[catalog] GET /api/spotify/catalog/packs?force=1: returning ${packs.length} pack(s) from Spotify`
        );
      }
      return res.json({
        success: true,
        configured: true,
        packs,
        catalogPrefixDiscoverySkipped,
        fromCatalogServerCache: false,
        manualRefresh: true,
        manualRefreshCooldownMs,
        ...(catalogPrefixDiscoverySkipped
          ? {
              message:
                'Spotify blocked catalog playlist discovery (rate limit / quarantine). Pack list may be incomplete — static allowlist ids still work.',
            }
          : {}),
      });
    }

    if (db && ttlMs > 0) {
      const cached = await loadCatalogPackSummariesCacheRow(cacheKey);
      if (cached && Array.isArray(cached.data.packs)) {
        const ageMs = Date.now() - cached.updatedAtMs;
        if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < ttlMs) {
          routineServerLog(
            `[catalog] GET /api/spotify/catalog/packs: ${cached.data.packs.length} pack(s) from Postgres cache (${Math.round(ageMs / 1000)}s old, ttl ${Math.round(ttlMs / 1000)}s)`
          );
          return res.json({
            success: true,
            configured: true,
            packs: cached.data.packs,
            catalogPrefixDiscoverySkipped: cached.data.catalogPrefixDiscoverySkipped,
            fromCatalogServerCache: true,
            catalogCacheUpdatedAt: cached.updatedAtIso,
            manualRefreshCooldownMs,
          });
        }
      }
    }

    let catalogResult;
    try {
      catalogResult = await catalogSpotify.loadCatalogPackSummariesForApi();
    } catch (fetchErr) {
      if (db) {
        const stale = await loadCatalogPackSummariesCacheRow(cacheKey);
        if (stale && Array.isArray(stale.data.packs) && stale.data.packs.length > 0) {
          const badClient = isSpotifyInvalidClientError(fetchErr);
          if (badClient) noteCatalogInvalidClient();
          routineServerLog(
            `[catalog] GET /api/spotify/catalog/packs: live fetch failed — returning stale Postgres cache${
              badClient ? ' (invalid_client)' : ''
            }`
          );
          return res.json({
            success: true,
            configured: true,
            packs: stale.data.packs,
            catalogPrefixDiscoverySkipped: stale.data.catalogPrefixDiscoverySkipped,
            fromCatalogServerCache: true,
            catalogCacheStale: true,
            catalogCacheUpdatedAt: stale.updatedAtIso,
            manualRefreshCooldownMs,
            ...(badClient
              ? {
                  refreshFailed: true,
                  message:
                    'Spotify rejected the catalog app credentials (invalid_client). Showing the last saved packs — reconnect Spotify or check Admin catalog/org client id+secret.',
                }
              : {}),
          });
        }
      }
      if (isSpotifyInvalidClientError(fetchErr)) noteCatalogInvalidClient();
      throw fetchErr;
    }

    if (db && catalogResult && Array.isArray(catalogResult.packs)) {
      await persistCatalogPackSummariesToPostgresIfAllowed(catalogResult);
    }

    const packs = catalogResult.packs;
    const catalogPrefixDiscoverySkipped = catalogResult.catalogPrefixDiscoverySkipped === true;
    catalogInvalidClientUntilMs = 0;
    if (packs.length === 0) {
      routineServerLog(
        catalogPrefixDiscoverySkipped
          ? '[catalog] GET /api/spotify/catalog/packs: 0 packs — prefix discovery skipped (Spotify rate limit / quarantine); use static ids or retry later'
          : '[catalog] GET /api/spotify/catalog/packs: configured but 0 packs — check TEMPO_CATALOG_PLAYLIST_NAME_PREFIX / allowlist / playlist names on the catalog Spotify account'
      );
    } else {
      routineServerLog(`[catalog] GET /api/spotify/catalog/packs: returning ${packs.length} pack(s) from Spotify`);
    }
    res.json({
      success: true,
      configured: true,
      packs,
      catalogPrefixDiscoverySkipped,
      fromCatalogServerCache: false,
      manualRefreshCooldownMs,
    });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    if (isSpotifyInvalidClientError(error)) {
      console.warn(
        '[catalog] GET /api/spotify/catalog/packs: invalid_client — catalog/org Spotify credentials do not match Spotify. Reconnect or fix Admin client id+secret.',
      );
      return res.status(503).json({
        error: 'spotify_invalid_client',
        message:
          'Spotify rejected the app credentials (invalid_client). Reconnect Spotify, or check Admin platform/org catalog client id and secret.',
      });
    }
    console.error('GET /api/spotify/catalog/packs:', error?.message || error);
    res.status(500).json({ error: 'catalog_packs_failed', message: error?.message || 'Failed to load catalog packs' });
  }
});

/**
 * Full track list for an allowlisted catalog playlist (catalog Spotify token — not host token).
 */
app.get('/api/spotify/catalog/playlist/:playlistId/tracks', async (req, res) => {
  try {
    const uid = hostAuth.getHostUserIdFromRequest(req);
    if (uid == null) {
      return res.status(401).json({ error: 'login_required', message: 'Sign in with Google first.' });
    }
    const { playlistId } = req.params;
    const q = req.query || {};
    const rawName = q.playlistName != null ? q.playlistName : q.name;
    const nameFromClient =
      rawName != null && String(rawName).trim() !== '' ? String(rawName).trim() : '';
    const playlistInfo = nameFromClient ? { id: playlistId, name: nameFromClient } : null;
    const tracks = await catalogSpotify.fetchCatalogPlaylistTracks(playlistId, playlistInfo);
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.json({
      success: true,
      tracks,
      source: 'tempo_catalog',
    });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    const sc = Number(error?.statusCode ?? error?.body?.error?.status ?? 0);
    const msg = error?.message || String(error);
    if (sc === 400) {
      return res.status(400).json({ error: 'catalog_allowlist', message: msg });
    }
    if (sc === 503) {
      return res.status(503).json({ error: 'catalog_unconfigured', message: msg });
    }
    console.error('GET /api/spotify/catalog/playlist/:playlistId/tracks:', error);
    res.status(500).json({ error: 'catalog_tracks_failed', message: msg });
  }
});

// Create permanent output playlist
app.post('/api/spotify/create-output-playlist', async (req, res) => {
  try {
    const { name, trackIds, description } = req.body;
    
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ error: 'Spotify not connected' });
    }
    
    if (!name || !trackIds || !Array.isArray(trackIds)) {
      return res.status(400).json({ error: 'Name and trackIds array required' });
    }
    
    await spotifyForRequest(req).ensureValidToken();
    
    // Convert track IDs to URIs
    const trackUris = trackIds.map(id => `spotify:track:${id}`);
    
    // Create the output playlist
    const result = await spotifyForRequest(req).createOutputPlaylist(name, trackUris, description);
    
    res.json({
      success: true,
      playlistId: result.playlistId,
      playlistName: result.name,
      playlistUrl: result.externalUrl || `https://open.spotify.com/playlist/${result.playlistId}`,
      trackCount: trackIds.length
    });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error creating output playlist:', error);
    res.status(500).json({ error: 'Failed to create output playlist' });
  }
});

// Get user's Game Of Tones output playlists
app.get('/api/spotify/got-playlists', async (req, res) => {
  try {
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ error: 'Spotify not connected' });
    }
    
    await spotifyForRequest(req).ensureValidToken();
    const playlists = await spotifyForRequest(req).getGameOfTonesPlaylists();
    
    res.json({
      success: true,
      playlists: playlists
    });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error getting Game Of Tones playlists:', error);
    res.status(500).json({ error: 'Failed to get playlists' });
  }
});

// Delete multiple playlists
app.post('/api/spotify/delete-playlists', async (req, res) => {
  routineServerLog('🗑️ Delete playlists request received');
  try {
    const { playlistIds } = req.body;
    routineServerLog('🗑️ Request body:', { playlistIds: playlistIds?.length ? `${playlistIds.length} playlists` : 'none' });
    
    if (!hostSpotifyHasTokens(req)) {
      routineServerLog('❌ Spotify not connected');
      return res.status(401).json({ error: 'Spotify not connected' });
    }
    
    if (!playlistIds || !Array.isArray(playlistIds) || playlistIds.length === 0) {
      routineServerLog('❌ Invalid playlistIds:', playlistIds);
      return res.status(400).json({ error: 'playlistIds array required' });
    }
    
    routineServerLog('🔑 Ensuring valid token...');
    await spotifyForRequest(req).ensureValidToken();
    
    routineServerLog('🗑️ Deleting playlists...');
    const results = await spotifyForRequest(req).deleteMultiplePlaylists(playlistIds, {
      requireGotOutputPrefix: true
    });
    
    const successful = results.filter(r => r.success).length;
    const failed = results.filter(r => !r.success).length;
    
    routineServerLog(`✅ Delete results: ${successful} successful, ${failed} failed`);
    
    res.json({
      success: true,
      deleted: successful,
      failed: failed,
      results: results
    });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error deleting playlists:', error);
    console.error('❌ Error stack:', error.stack);
    res.status(500).json({ error: 'Failed to delete playlists', details: error.message });
  }
});

// Search for tracks
app.get('/api/spotify/search-tracks', async (req, res) => {
  try {
    const { q, limit: limitQ, offset: offsetQ, purpose } = req.query;
    const forSongRequest = String(purpose || '') === 'song_request';
    const limit = forSongRequest
      ? Math.min(5, SpotifyService.clampSearchLimit(limitQ ?? 5))
      : SpotifyService.clampSearchLimit(limitQ);
    const offset = SpotifyService.normalizeSearchOffset(offsetQ);
    
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ error: 'Spotify not connected' });
    }
    
    if (!q) {
      return res.status(400).json({ error: 'Query parameter q is required' });
    }
    
    const sp = spotifyForRequest(req);
    await sp.ensureValidToken();

    // Request approval must work mid-show; general library search stays live-locked.
    const tracks = forSongRequest
      ? await sp.searchTracksForSongRequest(q, limit, offset)
      : await sp.searchTracks(q, limit, offset);
    
    res.json({
      success: true,
      tracks: tracks
    });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error searching tracks:', error);
    res.status(500).json({ error: 'Failed to search tracks', details: error.message });
  }
});

// Replace a song in the finalized playlist and update the original playlist
app.post('/api/spotify/replace-song', async (req, res) => {
  try {
    const { roomId, oldSongId, newSongId, position } = req.body;
    
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ error: 'Spotify not connected' });
    }
    
    if (!roomId || !oldSongId || !newSongId) {
      return res.status(400).json({ error: 'roomId, oldSongId, and newSongId are required' });
    }
    
    const room = rooms.get(roomId);
    if (!room) {
      return res.status(404).json({ error: 'Room not found' });
    }

    const svcReplace = spotifyForRequest(req);
    if (
      roomIsLiveRound(room) ||
      (svcReplace && typeof svcReplace.isNonEssentialTrafficBlocked === 'function' && svcReplace.isNonEssentialTrafficBlocked())
    ) {
      return respondSpotifyNonEssentialBlocked(
        res,
        svcReplace,
        'Cannot replace playlist tracks via Spotify API during a live round or API quarantine.',
      );
    }
    
    await svcReplace.ensureValidToken();
    
    // Find the old song in various possible data structures
    let oldSong = null;
    
    // Check room.playlistSongs first (for active games)
    if (room.playlistSongs) {
      oldSong = room.playlistSongs.find(song => song.id === oldSongId);
    }
    
    // If not found, check finalizedSongOrder (for 5x15 mode)
    if (!oldSong && room.finalizedSongOrder) {
      // For finalizedSongOrder, we need to find the song in the original song list
      // This is a bit tricky since finalizedSongOrder only contains IDs
      routineServerLog('🔍 Searching in finalizedSongOrder for song:', oldSongId);
    }
    
    // If not found, check oneBySeventyFivePool (for 1x75 mode)
    if (!oldSong && room.oneBySeventyFivePool) {
      oldSong = room.oneBySeventyFivePool.find(song => song.id === oldSongId);
    }
    
    // If not found, check fiveByFifteenColumns (for 5x15 mode)
    if (!oldSong && room.fiveByFifteenColumns) {
      for (const column of room.fiveByFifteenColumns) {
        oldSong = column.find(song => song.id === oldSongId);
        if (oldSong) break;
      }
    }
    
    // If not found, check finalizedSongs (for pre-game song replacement)
    if (!oldSong && room.finalizedSongs) {
      oldSong = room.finalizedSongs.find(song => song.id === oldSongId);
    }
    
    if (!oldSong) {
      routineServerLog('❌ Song not found in any room data structure:', oldSongId);
      routineServerLog('📊 Room data structures available:', {
        hasPlaylistSongs: !!room.playlistSongs,
        playlistSongsLength: room.playlistSongs?.length || 0,
        hasFinalizedSongOrder: !!room.finalizedSongOrder,
        finalizedSongOrderLength: room.finalizedSongOrder?.length || 0,
        hasFinalizedSongs: !!room.finalizedSongs,
        finalizedSongsLength: room.finalizedSongs?.length || 0,
        hasOneBySeventyFivePool: !!room.oneBySeventyFivePool,
        oneBySeventyFivePoolLength: room.oneBySeventyFivePool?.length || 0,
        hasFiveByFifteenColumns: !!room.fiveByFifteenColumns,
        fiveByFifteenColumnsLength: room.fiveByFifteenColumns?.length || 0
      });
      return res.status(404).json({ error: 'Old song not found in playlist' });
    }
    
    // Get the new song details from Spotify
    const newSongResponse = await spotifyForRequest(req).spotifyApi.getTrack(newSongId);
    const newSongData = newSongResponse.body;
    
    const newSong = {
      id: newSongData.id,
      name: newSongData.name,
      artist: newSongData.artists.map(artist => artist.name).join(', '),
      album: newSongData.album.name,
      duration: newSongData.duration_ms,
      uri: newSongData.uri,
      previewUrl: newSongData.preview_url || null,
      sourcePlaylistId: oldSong.sourcePlaylistId,
      sourcePlaylistName: oldSong.sourcePlaylistName
    };
    
    // Replace the song in the original Spotify playlist
    if (oldSong.sourcePlaylistId) {
      try {
        await spotifyForRequest(req).replaceTrackInPlaylist(
          oldSong.sourcePlaylistId,
          `spotify:track:${oldSongId}`,
          `spotify:track:${newSongId}`,
          position
        );
        routineServerLog(`✅ Replaced song in original playlist: ${oldSong.sourcePlaylistName}`);
      } catch (error) {
        console.error('❌ Failed to replace song in original playlist:', error);
        // Continue with local replacement even if Spotify update fails
      }
    }
    
    // Update the song in all relevant data structures
    let updatedInAnyStructure = false;
    
    // Update room.playlistSongs if it exists
    if (room.playlistSongs) {
      const songIndex = room.playlistSongs.findIndex(song => song.id === oldSongId);
      if (songIndex !== -1) {
        room.playlistSongs[songIndex] = newSong;
        updatedInAnyStructure = true;
        routineServerLog(`✅ Updated song in room.playlistSongs at index ${songIndex}`);
      }
    }
    
    // Update finalized song order if it exists (this only contains IDs, so we just replace the ID)
    if (room.finalizedSongOrder) {
      const orderIndex = room.finalizedSongOrder.indexOf(oldSongId);
      if (orderIndex !== -1) {
        room.finalizedSongOrder[orderIndex] = newSongId;
        updatedInAnyStructure = true;
        routineServerLog(`✅ Updated song ID in room.finalizedSongOrder at index ${orderIndex}`);
      }
    }
    
    // Update oneBySeventyFivePool if it exists
    if (room.oneBySeventyFivePool) {
      const poolIndex = room.oneBySeventyFivePool.findIndex(item => item.id === oldSongId);
      if (poolIndex !== -1) {
        room.oneBySeventyFivePool[poolIndex] = newSong;
        updatedInAnyStructure = true;
        routineServerLog(`✅ Updated song in room.oneBySeventyFivePool at index ${poolIndex}`);
      }
    }
    
    // Update fiveByFifteenColumns if they exist
    if (room.fiveByFifteenColumns) {
      for (let col = 0; col < room.fiveByFifteenColumns.length; col++) {
        const colIndex = room.fiveByFifteenColumns[col].findIndex(item => item.id === oldSongId);
        if (colIndex !== -1) {
          room.fiveByFifteenColumns[col][colIndex] = newSong;
          updatedInAnyStructure = true;
          routineServerLog(`✅ Updated song in room.fiveByFifteenColumns[${col}] at index ${colIndex}`);
        }
      }
    }
    
    // Update finalizedSongs if it exists (for pre-game song replacement)
    if (room.finalizedSongs) {
      const finalizedIndex = room.finalizedSongs.findIndex(item => item.id === oldSongId);
      if (finalizedIndex !== -1) {
        room.finalizedSongs[finalizedIndex] = newSong;
        updatedInAnyStructure = true;
        routineServerLog(`✅ Updated song in room.finalizedSongs at index ${finalizedIndex}`);
      }
    }
    
    if (!updatedInAnyStructure) {
      routineServerLog('⚠️ Song was found but not updated in any data structure');
    }
    
    // Host/display only — players should not receive pool/call identity updates
    emitToHostAndDisplays(roomId, room, 'song-replaced', {
      oldSongId,
      newSong,
      position: songIndex
    });
    
    routineServerLog(`✅ Song replaced successfully: ${oldSong.name} -> ${newSong.name}`);
    
    res.json({
      success: true,
      oldSong: oldSong,
      newSong: newSong,
      position: songIndex
    });
    
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('Error replacing song:', error);
    res.status(500).json({ error: 'Failed to replace song', details: error.message });
  }
});

// AI-powered song suggestions for playlists
app.post('/api/spotify/suggest-songs', async (req, res) => {
  try {
    routineServerLog('🤖 AI suggestion request received');
    routineServerLog('🤖 Request body keys:', Object.keys(req.body || {}));
    try {
      routineServerLog('🤖 Request body:', JSON.stringify(req.body, null, 2));
    } catch (jsonError) {
      routineServerLog('🤖 Request body (stringify failed):', req.body);
      routineServerLog('🤖 JSON stringify error:', jsonError.message);
    }
    
    const { playlistId, playlistName, existingSongs, targetCount } = req.body || {};
    
    routineServerLog('🤖 Extracted values:', { 
      playlistId, 
      playlistName, 
      existingSongsCount: existingSongs?.length || 0, 
      targetCount 
    });
    
    if (!hostSpotifyHasTokens(req)) {
      routineServerLog('🤖 Returning Spotify not connected error');
      return res.status(401).json({ error: 'Spotify not connected' });
    }
    
    await spotifyForRequest(req).ensureValidToken();
    
    routineServerLog(`🤖 Generating AI suggestions for playlist: "${playlistName}"`);
    routineServerLog(`📊 Current songs: ${existingSongs?.length || 0}, Target: ${targetCount}`);
    
    // Analyze playlist name for themes and keywords
    const spotifySvc = spotifyForRequest(req);
    if (!spotifySvc) {
      return res.status(401).json({ error: 'login_required' });
    }
    const suggestions = await generateSmartSuggestions(playlistName, existingSongs, targetCount, spotifySvc);
    
    res.json({
      success: true,
      suggestions: suggestions,
      analysis: {
        playlistTheme: suggestions.theme,
        searchStrategies: suggestions.strategies,
        confidence: suggestions.confidence
      }
    });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error generating song suggestions:', error);
    
    // Provide more specific error messages based on the error type
    let errorMessage = 'Failed to generate suggestions';
    let statusCode = 500;
    
    if (error.message) {
      if (error.message.includes('rate limit') || error.message.includes('429')) {
        errorMessage = 'Spotify API rate limit exceeded. Please wait a moment and try again.';
        statusCode = 429;
      } else if (error.message.includes('network') || error.message.includes('ENOTFOUND')) {
        errorMessage = 'Network error connecting to Spotify. Please check your internet connection.';
        statusCode = 503;
      } else if (error.message.includes('token') || error.message.includes('401')) {
        errorMessage = 'Spotify authentication expired. Please reconnect to Spotify.';
        statusCode = 401;
      } else if (error.message.includes('timeout')) {
        errorMessage = 'Request timed out. Spotify may be experiencing issues. Please try again.';
        statusCode = 504;
      } else {
        errorMessage = `Suggestion generation failed: ${error.message}`;
      }
    }
    
    console.error(`🤖 Returning error (${statusCode}): ${errorMessage}`);
    res.status(statusCode).json({ 
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// Smart suggestion generation function
async function generateSmartSuggestions(playlistName, existingSongs = [], targetCount = 15, spotifyService) {
  if (!spotifyService) {
    throw new Error('Spotify service required');
  }
  const songsNeeded = Math.max(0, targetCount - existingSongs.length);
  
  if (songsNeeded <= 0) {
    return {
      theme: 'Playlist is already sufficient',
      strategies: [],
      confidence: 1.0,
      songs: []
    };
  }
  
  // Analyze playlist name for themes, genres, eras, and patterns
  const analysis = analyzePlaylistName(playlistName);
  
  // Extract common elements from existing songs
  const existingAnalysis = analyzeExistingSongs(existingSongs);
  
  // Generate search queries based on analysis
  const searchQueries = generateSearchQueries(analysis, existingAnalysis);
  
  routineServerLog(`🔍 Generated ${searchQueries.length} search strategies for "${playlistName}"`);
  
  // Search for songs using multiple strategies
  const allSuggestions = [];
  const seenSongs = new Set(existingSongs.map(s => s.id));
  
  for (const query of searchQueries.slice(0, 5)) { // Limit to 5 strategies to avoid rate limits
    try {
      routineServerLog(`🎵 Searching: "${query.query}" (${query.strategy})`);
      const results = await spotifyService.searchTracks(query.query, 10);
      
      const filteredResults = results
        .filter(song => !seenSongs.has(song.id))
        .map(song => ({
          ...song,
          strategy: query.strategy,
          confidence: query.confidence,
          reasoning: query.reasoning
        }));
      
      filteredResults.forEach(song => seenSongs.add(song.id));
      allSuggestions.push(...filteredResults);
      
    } catch (error) {
      console.warn(`⚠️ Search failed for "${query.query}":`, error.message);
    }
  }
  
  // Score and rank suggestions
  const rankedSuggestions = rankSuggestions(allSuggestions, analysis, existingAnalysis);
  
  // Return top suggestions
  const topSuggestions = rankedSuggestions.slice(0, Math.min(songsNeeded * 2, 20));
  
  routineServerLog(`✅ Generated ${topSuggestions.length} ranked suggestions`);
  
  return {
    theme: analysis.primaryTheme,
    strategies: searchQueries.map(q => q.strategy),
    confidence: analysis.confidence,
    songs: topSuggestions,
    songsNeeded: songsNeeded
  };
}

// Analyze playlist name for themes, genres, eras, etc.
function analyzePlaylistName(name) {
  const cleanName = name.toLowerCase().replace(/^got\s*[-–:]*\s*/i, '').trim();
  
  // Genre patterns
  const genrePatterns = {
    rock: /rock|metal|punk|grunge|alternative/i,
    pop: /pop|mainstream|hits|chart|radio/i,
    jazz: /jazz|swing|bebop|smooth/i,
    blues: /blues|bb king|muddy waters/i,
    country: /country|nashville|honky|bluegrass/i,
    hiphop: /hip.?hop|rap|urban|trap/i,
    electronic: /electronic|edm|techno|house|synth/i,
    classical: /classical|symphony|orchestra|baroque/i,
    folk: /folk|acoustic|singer.songwriter/i,
    reggae: /reggae|ska|dub/i,
    latin: /latin|salsa|bachata|reggaeton/i
  };
  
  // Era patterns
  const eraPatterns = {
    '60s': /60s?|sixties|1960/i,
    '70s': /70s?|seventies|1970/i,
    '80s': /80s?|eighties|1980/i,
    '90s': /90s?|nineties|1990/i,
    '2000s': /2000s?|millennium|y2k/i,
    'oldies': /oldies|classic|vintage|retro/i,
    'modern': /modern|current|recent|new/i
  };
  
  // Theme patterns with semantic concepts
  const themePatterns = {
    love: /love|romantic|valentine|heart|crush/i,
    party: /party|dance|club|celebration|fun/i,
    sad: /sad|melancholy|heartbreak|tears|blue/i,
    workout: /workout|gym|fitness|running|energy/i,
    chill: /chill|relax|mellow|calm|ambient/i,
    driving: /driving|road|highway|cruise/i,
    summer: /summer|beach|sun|vacation/i,
    winter: /winter|christmas|holiday|snow/i,
    duos: /duos?|pairs?|featuring|feat|collaboration/i,
    covers: /covers?|tribute|version/i,
    instrumentals: /instrumental|no vocals|background/i,
    transportation: /transportation|transport|travel|vehicle|car|truck|bike|plane|train|boat|ship|motorcycle|bus|taxi|drive|fly|sail|ride/i,
    animals: /animals?|pets?|dog|cat|bird|horse|lion|tiger|bear|wolf|elephant|monkey|zoo|wild/i,
    colors: /colors?|red|blue|green|yellow|orange|purple|pink|black|white|rainbow|bright/i,
    weather: /weather|rain|snow|sun|storm|cloud|wind|thunder|lightning|hurricane|tornado/i,
    food: /food|eat|drink|hungry|restaurant|kitchen|cook|recipe|meal|dinner|lunch|breakfast/i,
    emotions: /emotions?|feelings?|happy|sad|angry|excited|nervous|scared|proud|jealous|lonely/i,
    time: /time|clock|hour|minute|second|morning|afternoon|evening|night|today|tomorrow|yesterday/i,
    nature: /nature|forest|mountain|ocean|river|lake|tree|flower|garden|park|outdoor/i,
    city: /city|town|urban|street|building|downtown|neighborhood|metro|skyline/i,
    space: /space|star|moon|planet|galaxy|universe|cosmic|astronaut|rocket|satellite/i,
    sports: /sports?|game|team|player|win|lose|championship|football|basketball|baseball|soccer/i,
    music: /music|song|band|singer|guitar|piano|drum|concert|album|melody|rhythm/i
  };
  
  const analysis = {
    genres: [],
    eras: [],
    themes: [],
    keywords: [],
    confidence: 0.5
  };
  
  // Check for genre matches
  for (const [genre, pattern] of Object.entries(genrePatterns)) {
    if (pattern.test(cleanName)) {
      analysis.genres.push(genre);
      analysis.confidence += 0.2;
    }
  }
  
  // Check for era matches
  for (const [era, pattern] of Object.entries(eraPatterns)) {
    if (pattern.test(cleanName)) {
      analysis.eras.push(era);
      analysis.confidence += 0.15;
    }
  }
  
  // Check for theme matches
  for (const [theme, pattern] of Object.entries(themePatterns)) {
    if (pattern.test(cleanName)) {
      analysis.themes.push(theme);
      analysis.confidence += 0.1;
    }
  }
  
  // Extract potential artist names or specific keywords
  const words = cleanName.split(/\s+/).filter(word => word.length > 2);
  analysis.keywords = words;
  
  // Determine primary theme
  if (analysis.genres.length > 0) {
    analysis.primaryTheme = `${analysis.genres[0]} music`;
  } else if (analysis.themes.length > 0) {
    analysis.primaryTheme = `${analysis.themes[0]} songs`;
  } else if (analysis.eras.length > 0) {
    analysis.primaryTheme = `${analysis.eras[0]} music`;
  } else {
    analysis.primaryTheme = cleanName;
  }
  
  analysis.confidence = Math.min(analysis.confidence, 1.0);
  
  return analysis;
}

// Analyze existing songs to find common patterns
function analyzeExistingSongs(songs) {
  if (!songs || songs.length === 0) {
    return { artists: [], commonWords: [], avgYear: null };
  }
  
  const artists = {};
  const words = {};
  
  songs.forEach(song => {
    // Count artists
    if (song.artist) {
      const artistNames = song.artist.split(/,|\s+&\s+|\s+feat\.?\s+/i);
      artistNames.forEach(artist => {
        const cleanArtist = artist.trim().toLowerCase();
        artists[cleanArtist] = (artists[cleanArtist] || 0) + 1;
      });
    }
    
    // Count words in song titles
    if (song.name) {
      const titleWords = song.name.toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter(word => word.length > 2 && !['the', 'and', 'for', 'you', 'are', 'not'].includes(word));
      
      titleWords.forEach(word => {
        words[word] = (words[word] || 0) + 1;
      });
    }
  });
  
  // Get most common artists and words
  const topArtists = Object.entries(artists)
    .sort(([,a], [,b]) => b - a)
    .slice(0, 5)
    .map(([artist]) => artist);
  
  const commonWords = Object.entries(words)
    .filter(([,count]) => count > 1)
    .sort(([,a], [,b]) => b - a)
    .slice(0, 10)
    .map(([word]) => word);
  
  // Detect strong patterns - words that appear in most songs (like "Sun" in "Sun songs")
  const strongPatterns = Object.entries(words)
    .filter(([,count]) => count >= Math.max(2, Math.ceil(songs.length * 0.4))) // At least 40% of songs or 2 minimum
    .sort(([,a], [,b]) => b - a)
    .slice(0, 3)
    .map(([word]) => word);

  return {
    artists: topArtists,
    commonWords: commonWords,
    strongPatterns: strongPatterns, // NEW: Words that appear in most songs
    songCount: songs.length
  };
}

// Generate search queries based on analysis
function generateSearchQueries(analysis, existingAnalysis) {
  const queries = [];
  
  // PRIORITY: Strong pattern-based searches (like "Sun" in "Sun songs")
  if (existingAnalysis.strongPatterns && existingAnalysis.strongPatterns.length > 0) {
    existingAnalysis.strongPatterns.forEach(pattern => {
      queries.push({
        query: `"${pattern}"`,
        strategy: 'Pattern Match',
        confidence: 0.95,
        reasoning: `Songs with "${pattern}" (detected pattern from existing tracks)`
      });
      
      // Also search in artist names
      queries.push({
        query: `artist:"${pattern}"`,
        strategy: 'Artist Pattern',
        confidence: 0.9,
        reasoning: `Artists with "${pattern}" in their name`
      });
    });
  }
  
  // Genre-based searches
  analysis.genres.forEach(genre => {
    queries.push({
      query: `genre:"${genre}"`,
      strategy: 'Genre Match',
      confidence: 0.8,
      reasoning: `Songs in the ${genre} genre`
    });
    
    if (analysis.eras.length > 0) {
      queries.push({
        query: `genre:"${genre}" year:${analysis.eras[0]}`,
        strategy: 'Genre + Era',
        confidence: 0.9,
        reasoning: `${genre} songs from the ${analysis.eras[0]}`
      });
    }
  });
  
  // Era-based searches
  analysis.eras.forEach(era => {
    const yearRange = getYearRange(era);
    if (yearRange) {
      queries.push({
        query: `year:${yearRange}`,
        strategy: 'Era Match',
        confidence: 0.7,
        reasoning: `Songs from the ${era}`
      });
    }
  });
  
  // Theme-based searches
  analysis.themes.forEach(theme => {
    const themeQueries = getThemeQueries(theme);
    themeQueries.forEach(q => {
      queries.push({
        query: q,
        strategy: 'Theme Match',
        confidence: 0.6,
        reasoning: `Songs matching the ${theme} theme`
      });
    });
  });
  
  // Artist similarity searches (if we have existing songs)
  existingAnalysis.artists.slice(0, 3).forEach(artist => {
    queries.push({
      query: `artist:"${artist}"`,
      strategy: 'Artist Match',
      confidence: 0.8,
      reasoning: `More songs by ${artist}`
    });
  });
  
  // Keyword-based searches
  analysis.keywords.slice(0, 3).forEach(keyword => {
    queries.push({
      query: keyword,
      strategy: 'Keyword Match',
      confidence: 0.4,
      reasoning: `Songs related to "${keyword}"`
    });
  });
  
  // Fallback: general searches based on primary theme
  if (queries.length === 0) {
    queries.push({
      query: analysis.primaryTheme,
      strategy: 'Theme Search',
      confidence: 0.3,
      reasoning: `General search for ${analysis.primaryTheme}`
    });
  }
  
  return queries.sort((a, b) => b.confidence - a.confidence);
}

// Helper function to get year ranges for eras
function getYearRange(era) {
  const ranges = {
    '60s': '1960-1969',
    '70s': '1970-1979',
    '80s': '1980-1989',
    '90s': '1990-1999',
    '2000s': '2000-2009',
    'oldies': '1950-1979',
    'modern': '2010-2024'
  };
  return ranges[era];
}

// Helper function to get theme-specific search queries
function getThemeQueries(theme) {
  const themeQueries = {
    love: ['love song', 'romantic', 'valentine', 'heart', 'crush', 'romance'],
    party: ['party', 'dance', 'celebration', 'fun', 'club', 'disco'],
    sad: ['sad song', 'heartbreak', 'melancholy', 'blues', 'tears', 'lonely'],
    workout: ['workout', 'energy', 'pump up', 'motivation', 'gym', 'running'],
    chill: ['chill', 'relax', 'mellow', 'ambient', 'calm', 'peaceful'],
    driving: ['driving', 'road trip', 'highway', 'cruise', 'car', 'journey'],
    summer: ['summer', 'beach', 'sunshine', 'vacation', 'hot', 'sunny'],
    winter: ['winter', 'christmas', 'holiday', 'snow', 'cold', 'cozy'],
    duos: ['duet', 'featuring', 'collaboration', 'feat', 'with', 'together'],
    covers: ['cover version', 'tribute', 'acoustic version', 'remake'],
    instrumentals: ['instrumental', 'no vocals', 'background music', 'piano', 'guitar'],
    transportation: [
      'car', 'truck', 'motorcycle', 'bike', 'bicycle', 'vehicle',
      'plane', 'airplane', 'flight', 'fly', 'pilot', 'airport',
      'train', 'railroad', 'locomotive', 'subway', 'metro',
      'boat', 'ship', 'sail', 'ocean', 'cruise', 'yacht',
      'bus', 'taxi', 'ride', 'drive', 'highway', 'road',
      'travel', 'journey', 'trip', 'transportation', 'moving'
    ],
    animals: [
      'dog', 'cat', 'bird', 'horse', 'lion', 'tiger', 'bear', 'wolf',
      'elephant', 'monkey', 'rabbit', 'fox', 'deer', 'eagle', 'snake',
      'fish', 'shark', 'whale', 'dolphin', 'butterfly', 'bee', 'spider'
    ],
    colors: [
      'red', 'blue', 'green', 'yellow', 'orange', 'purple', 'pink',
      'black', 'white', 'brown', 'gray', 'silver', 'gold', 'rainbow'
    ],
    weather: [
      'rain', 'snow', 'sun', 'storm', 'thunder', 'lightning', 'wind',
      'cloud', 'hurricane', 'tornado', 'sunshine', 'rainbow', 'fog'
    ],
    food: [
      'food', 'eat', 'drink', 'hungry', 'restaurant', 'kitchen', 'cook',
      'pizza', 'burger', 'coffee', 'wine', 'beer', 'chocolate', 'sugar'
    ],
    emotions: [
      'happy', 'sad', 'angry', 'excited', 'nervous', 'scared', 'proud',
      'jealous', 'lonely', 'grateful', 'hopeful', 'worried', 'calm'
    ],
    time: [
      'time', 'clock', 'morning', 'afternoon', 'evening', 'night',
      'today', 'tomorrow', 'yesterday', 'midnight', 'dawn', 'sunset'
    ],
    nature: [
      'nature', 'forest', 'mountain', 'ocean', 'river', 'lake', 'tree',
      'flower', 'garden', 'park', 'outdoor', 'wilderness', 'valley'
    ],
    city: [
      'city', 'town', 'urban', 'street', 'building', 'downtown',
      'neighborhood', 'metro', 'skyline', 'lights', 'traffic'
    ],
    space: [
      'space', 'star', 'moon', 'planet', 'galaxy', 'universe', 'cosmic',
      'astronaut', 'rocket', 'satellite', 'mars', 'earth', 'sky'
    ],
    sports: [
      'sports', 'game', 'team', 'player', 'win', 'lose', 'championship',
      'football', 'basketball', 'baseball', 'soccer', 'tennis', 'golf'
    ],
    music: [
      'music', 'song', 'band', 'singer', 'guitar', 'piano', 'drum',
      'concert', 'album', 'melody', 'rhythm', 'rock', 'jazz', 'blues'
    ]
  };
  
  return themeQueries[theme] || [theme];
}

// Rank suggestions based on relevance
function rankSuggestions(suggestions, analysis, existingAnalysis) {
  return suggestions.map(song => {
    let score = song.confidence || 0.5;
    
    // Boost score for popularity
    if (song.popularity) {
      score += (song.popularity / 100) * 0.2;
    }
    
    // Boost score if artist appears in existing songs
    if (existingAnalysis.artists.some(artist => 
      song.artist.toLowerCase().includes(artist) || artist.includes(song.artist.toLowerCase())
    )) {
      score += 0.3;
    }
    
    // Boost score for common words in title
    if (existingAnalysis.commonWords.some(word => 
      song.name.toLowerCase().includes(word)
    )) {
      score += 0.2;
    }
    
    // Boost score for genre matches in song name
    analysis.genres.forEach(genre => {
      if (song.name.toLowerCase().includes(genre) || song.artist.toLowerCase().includes(genre)) {
        score += 0.1;
      }
    });
    
    return { ...song, score };
  }).sort((a, b) => b.score - a.score);
}

// Resume playback endpoint
app.post('/api/spotify/resume', async (req, res) => {
  try {
    const { deviceId } = req.body;
    
    if (!hostSpotifyHasTokens(req)) {
      return res.status(401).json({ error: 'Spotify not connected' });
    }
    
    routineServerLog(`▶️ Resuming playback on device: ${deviceId}`);
    
    await spotifyForRequest(req).ensureValidToken();
    await spotifyForRequest(req).resumePlayback(deviceId);
    
    routineServerLog('✅ Playback resumed successfully');
    res.json({ success: true, message: 'Playback resumed' });
  } catch (error) {
    if (sendSpotifyWebApiErrorIfNeeded(res, error)) return;
    console.error('❌ Error resuming playback:', error);
    res.status(500).json({ error: 'Failed to resume playback' });
  }
});

/**
 * Legacy DEFAULT-org background device activation. Off by default — burned quota without
 * helping multi-tenant hosts. Set TEMPO_SPOTIFY_DEVICE_KEEPALIVE=1 to restore.
 */
function startDeviceKeepAlive() {
  const v = String(process.env.TEMPO_SPOTIFY_DEVICE_KEEPALIVE || '').trim().toLowerCase();
  if (!(v === '1' || v === 'true' || v === 'on' || v === 'yes')) {
    routineServerLog(
      '🔋 Device keep-alive disabled (set TEMPO_SPOTIFY_DEVICE_KEEPALIVE=1 to enable legacy DEFAULT activation every 10m)'
    );
    return;
  }
  routineServerLog('🔋 Starting device keep-alive (every 10 minutes)...');

  setInterval(async () => {
    try {
      if (spotifyTokens && spotifyTokens.accessToken) {
        if (typeof spotifyServiceDefault.isQuarantined === 'function' && spotifyServiceDefault.isQuarantined()) {
          return;
        }
        await spotifyServiceDefault.ensureValidToken();

        const hasActiveGames = Array.from(rooms.values()).some((room) => roomIsLiveRound(room));
        if (!hasActiveGames) {
          await activatePreferredDevice();
        } else {
          routineServerLog('🎵 Skipping device activation - games are actively playing');
        }
      }
    } catch (error) {
      routineServerLog('⚠️ Device keep-alive failed (this is normal if no active session)');
    }
  }, 10 * 60 * 1000);
}

// Start the server only after DB + tenant/catalog Spotify credential maps are primed (avoids accepting HTTP
// traffic during initializeDatabase and creating a stale catalog SpotifyService singleton).
const PORT = process.env.PORT || 7093;
(async function tempoServerBootstrap() {
  try {
    await initializeDatabase();
    await hydrateLiveRoomsOnBoot();

    if (db) {
      try {
        const r = await db.query('SELECT id FROM users WHERE organization_id IS NOT NULL');
        for (const row of r.rows) {
          await organizationsStore.primeTenantSpotifyCredentials(db, multiTenantSpotify, row.id);
        }
        const catalogCredUid = Number(process.env.TEMPO_CATALOG_SPOTIFY_CREDENTIALS_USER_ID);
        if (
          Number.isFinite(catalogCredUid) &&
          catalogCredUid > 0 &&
          catalogSpotify.isCatalogFeatureConfigured()
        ) {
          try {
            const catalogCreds = await organizationsStore.getCredentialsForUserId(db, catalogCredUid);
            if (catalogCreds && catalogCreds.clientId && catalogCreds.clientSecret) {
              catalogSpotify.primeCatalogSpotifyCredentialsFromOrg(catalogCreds);
              routineServerLog(
                `[catalog] Spotify client credentials for official packs loaded from organizations row (users.id=${catalogCredUid}); refresh token must be from this same Developer app.`
              );
            } else {
              console.warn(
                `[catalog] TEMPO_CATALOG_SPOTIFY_CREDENTIALS_USER_ID=${catalogCredUid} but no decrypted credentials for that user — pack refresh may fail with invalid_client until SPOTIFY_CLIENT_SECRET or TEMPO_CATALOG_SPOTIFY_CLIENT_SECRET is set.`
              );
            }
          } catch (catalogPrimeErr) {
            console.warn('[catalog] Failed to prime org credentials:', catalogPrimeErr?.message || catalogPrimeErr);
          }
        }
      } catch (e) {
        console.error('Startup tenant Spotify prime:', e?.message || e);
      }
    }

    if (usersStore.isApprovedHostsOnlyMode()) {
      routineServerLog(
        '🔒 TEMPO_APPROVED_HOSTS_ONLY: only allowlisted emails may sign in as hosts, create rooms, or join as host (see TEMPO_HOST_ALLOWLIST_EMAILS + host_allowlist).'
      );
    }

    server.listen(PORT, async () => {
      console.log(`🎵 TEMPO - Music Bingo server running on port ${PORT}`);
      routineServerLog('🎮 Ready for some musical bingo action!');
      routineServerLog('🚀 Cache-busting fix deployed - version 2.0');

      await autoConnectSpotify();

      startDeviceKeepAlive();

      const catalogWarmMs = readCatalogPacksBackgroundWarmIntervalMs();
      if (
        catalogWarmMs > 0 &&
        db &&
        catalogSpotify.isCatalogFeatureConfigured() &&
        !catalogSpotify.isCatalogPublicFetchDisabled()
      ) {
        routineServerLog(
          `[catalog] Background Postgres warm every ${Math.round(catalogWarmMs / 1000)}s (TEMPO_CATALOG_PACKS_BACKGROUND_WARM_MS)`
        );
        const runCatalogPackCacheWarm = async () => {
          try {
            if (Array.from(rooms.values()).some((room) => roomIsLiveRound(room))) {
              routineServerLog('[catalog] Background pack warm skipped — live round in progress');
              return;
            }
            const catalogResult = await catalogSpotify.loadCatalogPackSummariesForApi();
            await persistCatalogPackSummariesToPostgresIfAllowed(catalogResult);
          } catch (e) {
            console.warn('[catalog] Background pack cache warm failed:', e?.message || e);
          }
        };
        setTimeout(() => {
          void runCatalogPackCacheWarm();
          setInterval(runCatalogPackCacheWarm, catalogWarmMs);
        }, catalogWarmMs);
      }
    });
  } catch (bootstrapErr) {
    console.error('❌ Server bootstrap failed:', bootstrapErr?.message || bootstrapErr);
    process.exit(1);
  }
})();

// Auto-connect to Spotify on server startup (SIMPLIFIED FOR TONIGHT)
async function autoConnectSpotify() {
  routineServerLog('🔄 Attempting automatic Spotify connection (single-tenant mode)...');
  
  try {
    // Use DEFAULT organization for everyone
    const defaultTokens = multiTenantSpotify.getTokens('DEFAULT');
    if (defaultTokens && defaultTokens.accessToken && defaultTokens.refreshToken) {
      try {
        const defaultService = multiTenantSpotify.getService('DEFAULT');
        await defaultService.ensureValidToken();
        routineServerLog('✅ Restored DEFAULT Spotify connection from saved tokens');
        
        // Activate preferred device
        await activatePreferredDevice();
        routineServerLog('🎵 Ready to serve playlists and control playback');
        return true;
      } catch (error) {
        routineServerLog('❌ DEFAULT tokens are invalid, clearing...');
        multiTenantSpotify.clearOrgTokens('DEFAULT');
      }
    }
    
    routineServerLog('⚠️ Manual Spotify connection required');
    return false;
  } catch (error) {
    console.error('❌ Error in auto-connect:', error);
    return false;
  }
}

// Activate the preferred device automatically
async function activatePreferredDevice() {
  try {
    if (typeof spotifyServiceDefault.isQuarantined === 'function' && spotifyServiceDefault.isQuarantined()) {
      return;
    }
    routineServerLog('🔧 Activating preferred device...');
    
    // Get available devices
    const devices = await spotifyServiceDefault.getUserDevices();
    const savedDevice = loadSavedDevice();
    
    if (devices.length === 0) {
      routineServerLog('⚠️ No devices available, will activate when needed');
      return;
    }
    
    // Try to use saved device first, then any available device
    let targetDevice = null;
    if (savedDevice) {
      targetDevice = devices.find(d => d.id === savedDevice.id);
      if (targetDevice) {
        routineServerLog(`🎯 Found saved device: ${targetDevice.name}`);
      }
    }
    
    // If saved device not found, use first available
    if (!targetDevice && devices.length > 0) {
      targetDevice = devices[0];
      routineServerLog(`🎯 Using first available device: ${targetDevice.name}`);
    }
    
    if (targetDevice) {
      // play:true — play:false empties Windows Now Playing when asserting control.
      try {
        await spotifyServiceDefault.transferPlayback(targetDevice.id, true);
        try { await spotifyServiceDefault.setShuffleState(false, targetDevice.id); } catch (_) {}
        try { await spotifyServiceDefault.setRepeatState('off', targetDevice.id); } catch (_) {}
        routineServerLog(`✅ Asserted control on device (play=true): ${targetDevice.name}`);
          } catch (error) {
        routineServerLog(`⚠️ Could not assert control on ${targetDevice.name}, but device is available`);
      }
    }
  } catch (error) {
    console.error('❌ Error activating preferred device:', error);
  }
} 

