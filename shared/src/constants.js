// Single source of truth for limits and tuning values (PRD §8.8). Import from "@boardly/shared".

export const PROTOCOL_VERSION = 1;

// --- account / board fields
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 40;
export const BOARD_NAME_MAX = 80;
export const DEFAULT_BOARD_NAME = "Untitled board";

// --- board / element limits
export const MAX_ELEMENTS_PER_BOARD = 20_000;
export const MAX_POINTS_PER_STROKE = 5_000;
export const MAX_TEXT_CHARS = 1_000;
export const MAX_MEMBERS_PER_BOARD = 50;
export const WORLD_LIMIT = 50_000;
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 4;

// --- socket / network limits
export const MAX_OPS_PER_BATCH = 100;
export const MAX_SOCKET_PAYLOAD_BYTES = 1024 * 1024; // 1 MiB
export const SOCKET_RATE = Object.freeze({
  opsPerSecond: 100,
  opsBurst: 300,
  volatilePerSecond: 60,
});
export const SOCKET_PING_INTERVAL_MS = 20_000;
export const SOCKET_PING_TIMEOUT_MS = 25_000;

// --- throttling / batching (milliseconds)
export const CURSOR_THROTTLE_MS = 40;
export const STROKE_PROGRESS_MS = 50;
export const PREVIEW_THROTTLE_MS = 50;
export const OP_FLUSH_MS = 50;
export const CURSOR_IDLE_HIDE_MS = 5_000;

// --- history
export const UNDO_DEPTH = 100;

// --- invites
export const INVITE_CODE_LENGTH = 10;
export const INVITE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

// --- reconnect backoff (client)
export const RECONNECT_BACKOFF = Object.freeze({
  initialMs: 500,
  factor: 2,
  maxMs: 10_000,
  jitter: 0.3,
});

// --- live sessions (M8 / M9)
export const OFFLINE_QUEUE_CAP = 5_000; // changes kept while the connection is down
export const GHOST_STROKE_TIMEOUT_MS = 5_000; // a remote stroke-in-progress with no news is dropped
export const PREVIEW_TIMEOUT_MS = 3_000; // same for a remote drag/resize preview
export const MAX_PROGRESS_NUMBERS = 600; // x,y numbers in ONE stroke:progress message
export const RATE_VIOLATIONS_BEFORE_DISCONNECT = 5; // within RATE_VIOLATION_WINDOW_MS
export const RATE_VIOLATION_WINDOW_MS = 10_000;
export const LAST_ACTIVITY_THROTTLE_MS = 10_000;
// 12 colours that stay apart from each other on a black board (PRD M9-02). Assigned to people
// present on a board, least used first.
export const PRESENCE_COLORS = Object.freeze([
  "#FF6B6B",
  "#FFA94D",
  "#FFE066",
  "#A9E34B",
  "#38D9A9",
  "#22B8CF",
  "#4DABF7",
  "#748FFC",
  "#B197FC",
  "#F783AC",
  "#E599F7",
  "#C0EB75",
]);

// --- big boards (M10)
export const SNAPSHOT_CHUNK_THRESHOLD = 5_000; // boards with at least this many elements open in chunks
export const SNAPSHOT_CHUNK_SIZE = 1_000; // elements per chunk
