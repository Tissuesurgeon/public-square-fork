import { state } from './state.js';
import { ARWEAVE_GATEWAY } from './constants.js';
import {
  queryGraphQL,
  fetchTransactionData,
  getFeedQuery,
  getByIdQuery,
  baseTags,
  cloneTagFilters,
  followQueryTags,
  forkLineageQueryTags
} from './graphql.js';
import { parsePostPayload, toTagMap } from './parsePost.js';
import { publishFollow } from './publish.js';

/** GraphQL page size; chained when autoPaginate is on. */
const FEED_PAGE_SIZE = 20;
/** Safety cap so we do not unbounded-fetch huge feeds. */
const MAX_AUTO_PAGES = 80;
const MAX_FOLLOW_PAGES = 40;

const ADDR_RE = /^[a-zA-Z0-9_-]{43}$/;
const SUPPRESS_KEY = 'public-square-follow-suppressed';

function extractFollowTargetFromNode(node) {
  const tags = toTagMap(node.tags);
  const t = tags.get('Follow-Target');
  if (t && ADDR_RE.test(t)) return t;
  return null;
}

function rememberPosts(posts) {
  for (const post of posts) {
    state.byId.set(post.id, post);
  }
}

export function mergePosts(nextPosts, append = false) {
  const base = append ? state.posts : [];
  const mergedById = new Map(base.map((item) => [item.id, item]));
  for (const post of nextPosts) {
    mergedById.set(post.id, post);
  }
  let merged = Array.from(mergedById.values());

  if (state.feedTab === 'latest') {
    merged = merged.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }

  state.posts = merged;
  rememberPosts(nextPosts);
}

async function hydratePosts(edges) {
  const gateway = ARWEAVE_GATEWAY;
  const hydrated = await Promise.all(
    edges.map(async (edge) => {
      try {
        const payloadText = await fetchTransactionData(gateway, edge.node.id);
        return parsePostPayload(edge.node, payloadText);
      } catch {
        return null;
      }
    })
  );
  return hydrated.filter(Boolean);
}

export async function fetchPostById(id) {
  const data = await queryGraphQL(getByIdQuery(), { ids: [id] });
  const edge = data.transactions.edges[0];
  if (!edge) return null;
  const payloadText = await fetchTransactionData(ARWEAVE_GATEWAY, edge.node.id);
  const post = parsePostPayload(edge.node, payloadText);
  if (post) state.byId.set(post.id, post);
  return post;
}

/**
 * Load feed for global / mine / thread / forks-of-tx modes.
 * @param {{ append?: boolean, tagOverride?: unknown, autoPaginate?: boolean }} [opts]
 * - `autoPaginate`: after the first page (when append is false), keep requesting until
 *   GraphQL has no next page or MAX_AUTO_PAGES is reached — so older posts appear without "Load more".
 */
export async function loadFeed({ append = false, tagOverride = null, autoPaginate = false } = {}) {
  if (state.mode === 'mine' && !state.walletAddress) {
    state.posts = [];
    return { error: 'Connect your wallet to load My Posts.' };
  }

  let tags = baseTags();

  if (state.mode === 'forks' && state.forksLineageRoot) {
    tags = forkLineageQueryTags(state.forksLineageRoot);
  } else if (state.mode === 'mine') {
    tags = [...tags, { name: 'Actor', values: [state.walletAddress] }];
  } else if (state.mode === 'thread' && state.threadRoot) {
    tags = [...tags, { name: 'Context', values: [state.threadRoot] }];
  }

  if (tagOverride) {
    tags = tagOverride;
  }

  const tagsFiltered = cloneTagFilters(tags);

  const loadOnePage = async (isAppend) => {
    const after = isAppend ? state.cursor : null;
    const variables = {
      first: FEED_PAGE_SIZE,
      after,
      tags: tagsFiltered
    };
    state.feedQueryVariables = variables;

    const data = await queryGraphQL(getFeedQuery(), variables);
    const edges = data.transactions.edges;
    let posts = await hydratePosts(edges);

    if (state.mode === 'thread' && state.threadRoot && !isAppend) {
      const root = state.byId.get(state.threadRoot) || (await fetchPostById(state.threadRoot));
      if (root) posts.unshift(root);
    }

    const deduped = Array.from(new Map(posts.map((post) => [post.id, post])).values());
    mergePosts(deduped, isAppend);

    const lastEdge = edges[edges.length - 1];
    state.cursor = lastEdge?.cursor || null;
    state.hasMore = Boolean(data.transactions.pageInfo.hasNextPage && state.cursor);
  };

  await loadOnePage(append);

  if (autoPaginate && !append && state.hasMore) {
    let pages = 1;
    while (state.hasMore && pages < MAX_AUTO_PAGES) {
      await loadOnePage(true);
      pages += 1;
    }
  }

  return { ok: true, count: state.posts.length };
}

/**
 * Load Follow transactions for this wallet and fill `state.onChainFollowTargets`.
 */
export async function refreshOnChainFollows(walletAddress) {
  if (!walletAddress) {
    state.onChainFollowTargets = [];
    return;
  }
  const tags = cloneTagFilters(followQueryTags(walletAddress));
  const targets = new Set();
  let cursor = null;
  let pages = 0;
  while (pages < MAX_FOLLOW_PAGES) {
    const data = await queryGraphQL(getFeedQuery(), {
      first: 50,
      after: cursor,
      tags
    });
    const edges = data.transactions.edges || [];
    for (const edge of edges) {
      const t = extractFollowTargetFromNode(edge.node);
      if (t) targets.add(t);
    }
    const lastEdge = edges[edges.length - 1];
    cursor = lastEdge?.cursor || null;
    if (!data.transactions.pageInfo.hasNextPage || !cursor) break;
    pages += 1;
  }
  state.onChainFollowTargets = [...targets];
}

export function followingAddresses() {
  try {
    const raw = localStorage.getItem('public-square-following');
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFollowingAddresses(addresses) {
  localStorage.setItem('public-square-following', JSON.stringify(addresses));
}

function suppressedFollowTargets() {
  try {
    const raw = localStorage.getItem(SUPPRESS_KEY);
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveSuppressedFollowTargets(addresses) {
  localStorage.setItem(SUPPRESS_KEY, JSON.stringify(addresses));
}

function addSuppressedFollow(address) {
  const s = new Set(suppressedFollowTargets());
  s.add(address);
  saveSuppressedFollowTargets([...s]);
}

function removeSuppressedFollow(address) {
  saveSuppressedFollowTargets(suppressedFollowTargets().filter((a) => a !== address));
}

/** Local + on-chain follows, minus explicit unfollows (suppressed). */
export function effectiveFollowingAddresses() {
  const suppressed = new Set(suppressedFollowTargets());
  const out = new Set();
  for (const a of state.onChainFollowTargets || []) {
    if (a && !suppressed.has(a)) out.add(a);
  }
  for (const a of followingAddresses()) {
    if (a && !suppressed.has(a)) out.add(a);
  }
  return [...out];
}

/** @param {string} address */
export function isFollowing(address) {
  return effectiveFollowingAddresses().includes(address);
}

/**
 * Toggle follow. With a connected wallet, new follows are published on Arweave (Follow activity).
 * @returns {Promise<boolean>} true if now following
 */
export async function applyFollowToggle(address, walletAddress) {
  if (!address || typeof address !== 'string') return false;
  const eff = effectiveFollowingAddresses();
  const wasFollowing = eff.includes(address);
  if (wasFollowing) {
    saveFollowingAddresses(followingAddresses().filter((a) => a !== address));
    addSuppressedFollow(address);
    return false;
  }
  removeSuppressedFollow(address);
  const list = followingAddresses();
  if (!list.includes(address)) {
    saveFollowingAddresses([...list, address]);
  }
  if (walletAddress && address !== walletAddress) {
    try {
      await publishFollow({ walletAddress, targetAddress: address });
      if (!state.onChainFollowTargets.includes(address)) {
        state.onChainFollowTargets = [...state.onChainFollowTargets, address];
      }
    } catch (e) {
      saveFollowingAddresses(followingAddresses().filter((a) => a !== address));
      throw e;
    }
  }
  return true;
}

/**
 * Following tab: posts from wallets in the merged follow set.
 */
export function filterPostsByFollowing(posts) {
  const follow = new Set(effectiveFollowingAddresses());
  if (follow.size === 0) return [];
  return posts.filter((p) => follow.has(p.actorAddress));
}
