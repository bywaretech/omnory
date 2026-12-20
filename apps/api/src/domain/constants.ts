const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const ENTITLEMENT_HEADER = 'x-omnory-entitlement';
export const PART_HASH_HEADER = 'x-omnory-part-sha256';
export const ENTITLEMENT_TTL = 15 * MINUTE;
export const SESSION_TTL = 30 * DAY;
export const SESSION_TOUCH_INTERVAL = HOUR;
export const CODE_TTL = 10 * MINUTE;
export const MAX_CODE_ATTEMPTS = 5;
export const INVITE_TTL = 10 * MINUTE;
export const ORPHAN_GRACE = HOUR;
export const PENDING_UPLOAD_TTL = HOUR;
export const UPLOAD_PART_BYTES = 5 * 1024 * 1024;
export const UPLOAD_TAKEOVER_IDLE = 5 * MINUTE;
export const SEAL_OVERHEAD = 41;
export const DAY_MS = DAY;
export const CHALLENGE_TTL = 5 * MINUTE;
export const MFA_TICKET_TTL = 5 * MINUTE;
export const RECOVERY_CODE_COUNT = 10;

export const MAX_OPS_PER_PUSH = 1000;
export const MAX_OP_CIPHERTEXT = 2 * 1024 * 1024;
export const MAX_PULL_BYTES = 8 * 1024 * 1024;
export const MAX_RETAIN_KEYS = 50_000;
export const MAX_UPLOAD_PARTS = 10_000;
export const WEBHOOK_BODY_LIMIT = 1024 * 1024;
