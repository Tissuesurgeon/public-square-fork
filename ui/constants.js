/** Tags written on new posts (must match the original Public Square protocol). */
export const APP_NAME = 'ChronoWire-Public-Square';
export const APP_VERSION = '2.1.0';

/**
 * GraphQL feed: transactions with App-Name in this list are OR-matched.
 * Keeps the fork on the same permaweb feed as the seed app (kkTIO…).
 * Optional: set window.__FEED_APP_NAMES_EXTRA__ = ['Other-App'] before load.
 */
export const FEED_APP_NAMES = ['ChronoWire-Public-Square'];
export const ARWEAVE_GATEWAY = (typeof process !== 'undefined' && process.env?.ARWEAVE_GATEWAY
  ? process.env.ARWEAVE_GATEWAY
  : ''
).replace(/\/+$/, '') || 'https://arweave.net';

export const GRAPHQL_URL = `${ARWEAVE_GATEWAY.replace(/\/+$/, '')}/graphql`;
export const PERMISSIONS = ['ACCESS_ADDRESS', 'SIGN_TRANSACTION', 'DISPATCH'];
export const MAX_POST_CHARS = 500;
/** Max photos/videos per post */
export const MAX_MEDIA_ATTACHMENTS = 4;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 32 * 1024 * 1024;
export const WALLET_CONNECT_NAME = 'ChronoWire Public Square';

/** Seed app manifest this UI fork traces to (lineage). */
export const FORK_OF_SEED = 'kkTIOszueFOmJ2pBo3ymi5Qkw7xgVBYTGe4irFJnZ4M';
