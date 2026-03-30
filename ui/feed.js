import { state } from './state.js';
import { ARWEAVE_GATEWAY } from './constants.js';
import {
  queryGraphQL,
  fetchTransactionData,
  getFeedQuery,
  getByIdQuery,
  baseTags,
  cloneTagFilters
} from './graphql.js';
import { parsePostPayload } from './parsePost.js';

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
 */
export async function loadFeed({ append = false, tagOverride = null } = {}) {
  if (state.loadingFeed) return;

  if (state.mode === 'mine' && !state.walletAddress) {
    state.posts = [];
    return { error: 'Connect your wallet to load My Posts.' };
  }

  const after = append ? state.cursor : null;

  let tags = baseTags();

  if (state.mode === 'mine') {
    tags = [...tags, { name: 'Actor', values: [state.walletAddress] }];
  }

  if (state.mode === 'thread' && state.threadRoot) {
    tags = [...tags, { name: 'Context', values: [state.threadRoot] }];
  }

  if (state.mode === 'forks' && state.forksLineageRoot) {
    tags = [...tags, { name: 'Fork-Of', values: [state.forksLineageRoot] }];
  }

  if (tagOverride) {
    tags = tagOverride;
  }

  const variables = {
    first: 20,
    after,
    tags: cloneTagFilters(tags)
  };
  state.feedQueryVariables = variables;

  const data = await queryGraphQL(getFeedQuery(), variables);
  const edges = data.transactions.edges;
  let posts = await hydratePosts(edges);

  if (state.mode === 'thread' && state.threadRoot) {
    const root = state.byId.get(state.threadRoot) || (await fetchPostById(state.threadRoot));
    if (root) posts.unshift(root);
  }

  const deduped = Array.from(new Map(posts.map((post) => [post.id, post])).values());
  mergePosts(deduped, append);

  const lastEdge = edges[edges.length - 1];
  state.cursor = lastEdge?.cursor || null;
  state.hasMore = Boolean(data.transactions.pageInfo.hasNextPage && state.cursor);

  return { ok: true, count: state.posts.length };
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

/**
 * Client-side filter for Following tab (no on-chain graph).
 */
export function filterPostsByFollowing(posts) {
  const follow = new Set(followingAddresses());
  if (follow.size === 0) return [];
  return posts.filter((p) => follow.has(p.actorAddress));
}
