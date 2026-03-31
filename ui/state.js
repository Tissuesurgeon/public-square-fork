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
  forksLineageRoot: null,
  /** Draft text in the forks parent-id field (survives renderApp while typing). */
  forksLineageDraft: null,
  /** Wallets discovered from Follow txs (same App-Name) */
  onChainFollowTargets: [],
  /** Pending `File` objects for next post/reply */
  _composerMediaFiles: []
};
