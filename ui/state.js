/**
 * Global app state (vanilla, no framework).
 */
export const state = {
  user: null,
  posts: [],
  theme: 'light',
  /** 'foryou' | 'following' | 'latest' */
  feedTab: 'foryou',
  /** 'home' | 'explore' | 'notifications' | 'profile' | 'forks' | 'settings' */
  nav: 'home',
  walletAddress: '',
  connecting: false,
  publishing: false,
  /** Protocol feed mode: 'global' | 'mine' | 'thread' | 'forks' */
  mode: 'global',
  cursor: null,
  loadingFeed: false,
  replyingTo: null,
  forkingFrom: null,
  threadRoot: null,
  hasMore: true,
  feedQueryVariables: null,
  byId: new Map(),
  statusMessage: 'Connect a wallet to publish, or browse the global feed now.',
  statusType: 'neutral',
  profileTab: 'posts',
  /** GraphQL lineage target when nav === 'forks' */
  forksLineageRoot: null
};
