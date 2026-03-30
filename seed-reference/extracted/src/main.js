import { marked } from 'marked';
import DOMPurify from 'dompurify';

const APP_NAME = 'ChronoWire-Public-Square';
const APP_VERSION = '2.0.0';
const ARWEAVE_GATEWAY = (process.env.ARWEAVE_GATEWAY || 'https://arweave.net').replace(/\/+$/, '');
const GRAPHQL_URL = `${ARWEAVE_GATEWAY}/graphql`;
const PERMISSIONS = ['ACCESS_ADDRESS', 'SIGN_TRANSACTION', 'DISPATCH'];
const MAX_POST_CHARS = 500;

const elements = {
  connectWalletButton: document.getElementById('connect-wallet-btn'),
  composerForm: document.getElementById('composer-form'),
  postContent: document.getElementById('post-content'),
  composerCount: document.getElementById('composer-count'),
  publishButton: document.getElementById('publish-btn'),
  status: document.getElementById('status'),
  replyContext: document.getElementById('reply-context'),
  replyContextText: document.getElementById('reply-context-text'),
  clearReplyButton: document.getElementById('clear-reply-btn'),
  tabGlobal: document.getElementById('tab-global'),
  tabMine: document.getElementById('tab-mine'),
  tabThread: document.getElementById('tab-thread'),
  refreshButton: document.getElementById('refresh-btn'),
  loadMoreButton: document.getElementById('load-more-btn'),
  feedCaptionText: document.getElementById('feed-caption-text'),
  feedQueryToggle: document.getElementById('feed-query-toggle'),
  feedQueryModal: document.getElementById('feed-query-modal'),
  feedQueryCode: document.getElementById('feed-query-code'),
  feedQueryCopy: document.getElementById('feed-query-copy'),
  feedQueryClose: document.getElementById('feed-query-close'),
  feedList: document.getElementById('feed-list'),
  feedEmpty: document.getElementById('feed-empty')
};

const state = {
  walletAddress: '',
  connecting: false,
  publishing: false,
  mode: 'global',
  posts: [],
  cursor: null,
  loadingFeed: false,
  replyingTo: null,
  threadRoot: null,
  hasMore: true,
  feedQueryVariables: null,
  byId: new Map()
};

let arweaveClientPromise = null;

marked.use({ gfm: true, breaks: true });

function shortAddress(address) {
  if (!address) {
    return 'Unknown';
  }
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function setStatus(message, type = 'neutral') {
  elements.status.textContent = message;
  elements.status.classList.remove('ok', 'error');
  if (type === 'ok') {
    elements.status.classList.add('ok');
  }
  if (type === 'error') {
    elements.status.classList.add('error');
  }
}

function updateWalletUi() {
  if (state.connecting) {
    elements.connectWalletButton.classList.remove('connected');
    elements.connectWalletButton.textContent = 'Connecting...';
    return;
  }

  if (state.walletAddress) {
    elements.connectWalletButton.classList.add('connected');
    elements.connectWalletButton.textContent = shortAddress(state.walletAddress);
  } else {
    elements.connectWalletButton.classList.remove('connected');
    elements.connectWalletButton.textContent = 'Connect';
  }
}

function setPublishing(isPublishing) {
  state.publishing = isPublishing;
  elements.publishButton.disabled = isPublishing;
  elements.publishButton.textContent = isPublishing ? 'Publishing...' : 'Publish';
  elements.postContent.disabled = isPublishing;
}

function setFeedLoading(isLoading) {
  state.loadingFeed = isLoading;
  elements.refreshButton.disabled = isLoading;
  elements.loadMoreButton.disabled = isLoading || !state.hasMore;
  elements.tabGlobal.disabled = isLoading;
  elements.tabMine.disabled = isLoading;
  elements.tabThread.disabled = isLoading;
}

function updateComposerCount() {
  const length = elements.postContent.value.length;
  elements.composerCount.textContent = `${length} / ${MAX_POST_CHARS}`;
}

function setReplyContext(post) {
  state.replyingTo = post;
  if (!post) {
    elements.replyContext.classList.add('hidden');
    elements.replyContextText.textContent = '';
    return;
  }

  const preview = post.content.replace(/\s+/g, ' ').slice(0, 80);
  elements.replyContext.classList.remove('hidden');
  elements.replyContextText.textContent = `Replying to ${shortAddress(post.actorAddress)}: ${preview}`;
}

function formatDate(timestamp) {
  if (!timestamp) {
    return 'Unconfirmed';
  }
  return new Date(timestamp * 1000).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderPostContent(content) {
  const markdownHtml = marked.parse(content || '');
  return DOMPurify.sanitize(markdownHtml, { USE_PROFILES: { html: true } });
}

function setMode(mode) {
  state.mode = mode;
  elements.tabGlobal.classList.toggle('active', mode === 'global');
  elements.tabMine.classList.toggle('active', mode === 'mine');
  elements.tabThread.classList.toggle('active', mode === 'thread');

  if (mode === 'thread') {
    elements.tabThread.classList.remove('hidden');
  }

  if (mode !== 'thread') {
    state.threadRoot = null;
    elements.tabThread.classList.add('hidden');
  }

  if (mode === 'global') {
    elements.feedCaptionText.textContent = 'Latest public notes indexed by Arweave GraphQL tags.';
  }

  if (mode === 'mine') {
    elements.feedCaptionText.textContent = state.walletAddress
      ? `Posts published by ${shortAddress(state.walletAddress)}.`
      : 'Connect your wallet to filter your own posts.';
  }

  if (mode === 'thread') {
    elements.feedCaptionText.textContent = `Thread view rooted at ${shortAddress(state.threadRoot || '')}.`;
  }
}

function escapeGraphQLString(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function getFeedIntegrationQueryText() {
  const variables = state.feedQueryVariables || {
    first: 20,
    after: null,
    tags: cloneTagFilters(baseTags())
  };
  const { first, after, tags } = variables;
  const lines = [];
  lines.push('query Feed {');
  lines.push('  transactions(');
  lines.push(`    first: ${first},`);
  if (after) {
    lines.push(`    after: "${escapeGraphQLString(after)}",`);
  }
  lines.push('    sort: HEIGHT_DESC,');
  lines.push('    tags: [');

  tags.forEach((tag, index) => {
    const values = tag.values.map((value) => `"${escapeGraphQLString(value)}"`).join(', ');
    lines.push('      {');
    lines.push(`        name: "${escapeGraphQLString(tag.name)}",`);
    lines.push(`        values: [${values}]`);
    lines.push(`      }${index < tags.length - 1 ? ',' : ''}`);
  });

  lines.push('    ]');
  lines.push('  ) {');
  lines.push('    pageInfo {');
  lines.push('      hasNextPage');
  lines.push('    }');
  lines.push('    edges {');
  lines.push('      cursor');
  lines.push('      node {');
  lines.push('        id');
  lines.push('        owner {');
  lines.push('          address');
  lines.push('        }');
  lines.push('        block {');
  lines.push('          timestamp');
  lines.push('          height');
  lines.push('        }');
  lines.push('        tags {');
  lines.push('          name');
  lines.push('          value');
  lines.push('        }');
  lines.push('      }');
  lines.push('    }');
  lines.push('  }');
  lines.push('}');

  return lines.join('\n');
}

function populateFeedQueryModal() {
  elements.feedQueryCode.textContent = getFeedIntegrationQueryText();
}

function showFeedQueryModal() {
  populateFeedQueryModal();
  elements.feedQueryModal.classList.remove('hidden');
  elements.feedQueryModal.setAttribute('aria-hidden', 'false');
  elements.feedQueryToggle.setAttribute('aria-expanded', 'true');
}

function hideFeedQueryModal() {
  elements.feedQueryModal.classList.add('hidden');
  elements.feedQueryModal.setAttribute('aria-hidden', 'true');
  elements.feedQueryToggle.setAttribute('aria-expanded', 'false');
}

async function copyFeedQueryPayload() {
  const payload = getFeedIntegrationQueryText();
  try {
    await navigator.clipboard.writeText(payload);
    setStatus('Query copied to clipboard.', 'ok');
  } catch {
    setStatus('Unable to copy query.', 'error');
  }
}

function renderFeed() {
  const items = state.posts
    .map((post) => {
      const safeTx = escapeHtml(post.id);
      const contextLabel = post.context && post.context !== post.id
        ? `<span class="post-time">context ${shortAddress(post.context)}</span>`
        : '';
      return `
        <article class="post-card" data-post-id="${safeTx}">
          <div class="post-meta">
            <span class="post-actor">${escapeHtml(shortAddress(post.actorAddress))}</span>
            <span class="post-time">${escapeHtml(formatDate(post.timestamp))}</span>
          </div>
          <div class="post-content">${renderPostContent(post.content)}</div>
          <div class="post-meta">
            <span class="post-time">tx ${safeTx}</span>
            ${contextLabel}
          </div>
          <div class="post-actions">
            <button class="post-action" type="button" data-action="reply" data-post-id="${safeTx}">Reply</button>
            <button class="post-action" type="button" data-action="thread" data-post-id="${safeTx}">View Thread</button>
          </div>
        </article>
      `;
    })
    .join('');

  elements.feedList.innerHTML = items;
  elements.feedEmpty.classList.toggle('hidden', state.posts.length > 0);
  elements.loadMoreButton.disabled = state.loadingFeed || !state.hasMore;
}

function rememberPosts(posts) {
  for (const post of posts) {
    state.byId.set(post.id, post);
  }
}

function mergePosts(nextPosts, append = false) {
  const base = append ? state.posts : [];
  const mergedById = new Map(base.map((item) => [item.id, item]));

  for (const post of nextPosts) {
    mergedById.set(post.id, post);
  }

  const merged = Array.from(mergedById.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  state.posts = merged;
  rememberPosts(nextPosts);
  renderFeed();
}

function toTagMap(tags) {
  const map = new Map();
  for (const tag of tags || []) {
    map.set(tag.name, tag.value);
  }
  return map;
}

async function queryGraphQL(query, variables) {
  const response = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables })
  });

  if (!response.ok) {
    throw new Error(`GraphQL request failed with ${response.status}.`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(payload.errors[0].message || 'GraphQL error');
  }

  return payload.data;
}

async function fetchTransactionData(txId) {
  const response = await fetch(`${ARWEAVE_GATEWAY}/${txId}`, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Unable to fetch transaction data ${txId}.`);
  }
  return response.text();
}

async function verifyArweaveTx(txId) {
  const response = await fetch(`${ARWEAVE_GATEWAY}/${txId}`, { method: 'HEAD', cache: 'no-store' });
  return {
    ok: response.ok,
    status: response.status
  };
}

function parsePostPayload(node, payloadText) {
  let payload;
  try {
    payload = JSON.parse(payloadText);
  } catch {
    return null;
  }

  const tags = toTagMap(node.tags);
  const actorFromPayload = typeof payload.actor === 'string' ? payload.actor.replace(/^arweave:/, '') : '';
  const actorAddress = actorFromPayload || tags.get('Actor') || node.owner?.address || 'unknown';
  const content = typeof payload.content === 'string' ? payload.content.trim() : '';

  if (!content) {
    return null;
  }

  const unixFromTag = Number.parseInt(tags.get('Unix-Time') || '', 10);
  const timestamp = Number.isFinite(unixFromTag) ? unixFromTag : node.block?.timestamp || 0;

  return {
    id: node.id,
    actorAddress,
    content,
    timestamp,
    inReplyTo: payload.inReplyTo || tags.get('In-Reply-To') || '',
    context: payload.context || tags.get('Context') || node.id
  };
}

async function hydratePosts(edges) {
  const hydrated = await Promise.all(
    edges.map(async (edge) => {
      try {
        const payloadText = await fetchTransactionData(edge.node.id);
        return parsePostPayload(edge.node, payloadText);
      } catch {
        return null;
      }
    })
  );

  return hydrated.filter(Boolean);
}

function getFeedQuery() {
  return `
    query Feed($first: Int!, $after: String, $tags: [TagFilter!]) {
      transactions(first: $first, after: $after, sort: HEIGHT_DESC, tags: $tags) {
        pageInfo {
          hasNextPage
        }
        edges {
          cursor
          node {
            id
            owner {
              address
            }
            block {
              timestamp
              height
            }
            tags {
              name
              value
            }
          }
        }
      }
    }
  `;
}

function baseTags() {
  return [
    { name: 'App-Name', values: [APP_NAME] },
    { name: 'Type', values: ['activity'] },
    { name: 'Activity-Type', values: ['Note'] }
  ];
}

function cloneTagFilters(tags) {
  return tags.map((tag) => ({
    name: tag.name,
    values: Array.isArray(tag.values) ? [...tag.values] : [tag.values]
  }));
}

async function loadFeed({ append = false } = {}) {
  if (state.loadingFeed) {
    return;
  }

  if (state.mode === 'mine' && !state.walletAddress) {
    state.posts = [];
    renderFeed();
    setStatus('Connect your wallet to load My Posts.', 'error');
    return;
  }

  setFeedLoading(true);
  const after = append ? state.cursor : null;

  try {
    let tags = baseTags();

    if (state.mode === 'mine') {
      tags = [...tags, { name: 'Actor', values: [state.walletAddress] }];
    }

    if (state.mode === 'thread' && state.threadRoot) {
      tags = [...tags, { name: 'Context', values: [state.threadRoot] }];
    }

    const variables = {
      first: 20,
      after,
      tags: cloneTagFilters(tags)
    };
    state.feedQueryVariables = variables;

    const data = await queryGraphQL(getFeedQuery(), variables);

    const edges = data.transactions.edges;
    const posts = await hydratePosts(edges);

    if (state.mode === 'thread' && state.threadRoot) {
      const root = state.byId.get(state.threadRoot) || (await fetchPostById(state.threadRoot));
      if (root) {
        posts.unshift(root);
      }
    }

    const deduped = Array.from(new Map(posts.map((post) => [post.id, post])).values());
    mergePosts(deduped, append);

    const lastEdge = edges[edges.length - 1];
    state.cursor = lastEdge?.cursor || null;
    state.hasMore = Boolean(data.transactions.pageInfo.hasNextPage && state.cursor);

    if (!append) {
      setStatus(`Loaded ${state.posts.length} posts from ${state.mode} feed.`, 'ok');
    }
  } catch (error) {
    setStatus(error.message || 'Failed to load feed.', 'error');
  } finally {
    setFeedLoading(false);
  }
}

async function fetchPostById(id) {
  const query = `
    query ById($ids: [ID!]) {
      transactions(ids: $ids) {
        edges {
          node {
            id
            owner {
              address
            }
            block {
              timestamp
            }
            tags {
              name
              value
            }
          }
        }
      }
    }
  `;

  const data = await queryGraphQL(query, { ids: [id] });
  const edge = data.transactions.edges[0];
  if (!edge) {
    return null;
  }

  const payloadText = await fetchTransactionData(edge.node.id);
  const post = parsePostPayload(edge.node, payloadText);
  if (post) {
    state.byId.set(post.id, post);
  }
  return post;
}

async function getWalletApi() {
  if (window.arweaveWallet) {
    return window.arweaveWallet;
  }

  await new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      window.removeEventListener('arweaveWalletLoaded', onLoaded);
      reject(new Error('ArConnect/Wander not detected. Install and unlock a wallet extension.'));
    }, 8000);

    function onLoaded() {
      window.clearTimeout(timeout);
      resolve();
    }

    window.addEventListener('arweaveWalletLoaded', onLoaded, { once: true });
  });

  if (!window.arweaveWallet) {
    throw new Error('Wallet provider was not injected into this page.');
  }

  return window.arweaveWallet;
}

async function ensureWalletPermissions(wallet) {
  let currentPermissions = [];

  if (typeof wallet.getPermissions === 'function') {
    try {
      currentPermissions = await wallet.getPermissions();
    } catch {
      currentPermissions = [];
    }
  }

  const missing = PERMISSIONS.filter((permission) => !currentPermissions.includes(permission));
  if (missing.length > 0) {
    await wallet.connect(PERMISSIONS, { name: 'ChronoWire Public Square' });
  }
}

async function connectWallet() {
  if (state.connecting) {
    return;
  }

  state.connecting = true;
  elements.connectWalletButton.disabled = true;
  updateWalletUi();

  try {
    const wallet = await getWalletApi();
    await ensureWalletPermissions(wallet);

    if (typeof wallet.getActiveAddress !== 'function') {
      throw new Error('Wallet provider does not expose getActiveAddress().');
    }

    state.walletAddress = await wallet.getActiveAddress();
    updateWalletUi();

    if (state.mode === 'mine') {
      await loadFeed();
    }
  } catch (error) {
    setStatus(error.message || 'Wallet connection failed.', 'error');
  } finally {
    state.connecting = false;
    elements.connectWalletButton.disabled = false;
    updateWalletUi();
  }
}

async function getArweaveClient() {
  if (!arweaveClientPromise) {
    arweaveClientPromise = import('arweave').then((module) => {
      const candidates = [
        module,
        module?.default,
        module?.Arweave,
        module?.default?.Arweave,
        module?.default?.default,
        module?.default?.default?.Arweave
      ];

      const factory = candidates.find((item) => item && typeof item.init === 'function');
      if (!factory) {
        throw new Error('Unsupported Arweave module export shape.');
      }

      const gatewayUrl = new URL(ARWEAVE_GATEWAY);
      return factory.init({
        host: gatewayUrl.hostname,
        port: gatewayUrl.port
          ? Number.parseInt(gatewayUrl.port, 10)
          : gatewayUrl.protocol === 'https:'
            ? 443
            : 80,
        protocol: gatewayUrl.protocol.replace(':', '')
      });
    });
  }

  return arweaveClientPromise;
}

function getReplyMeta() {
  if (!state.replyingTo) {
    return { inReplyTo: '', context: '' };
  }

  const inReplyTo = state.replyingTo.id;
  const context = state.replyingTo.context || state.replyingTo.id;
  return { inReplyTo, context };
}

async function publishPost(content) {
  if (!state.walletAddress) {
    throw new Error('Connect a wallet before publishing.');
  }

  const wallet = await getWalletApi();
  await ensureWalletPermissions(wallet);

  const { inReplyTo, context } = getReplyMeta();
  const payload = {
    type: 'Note',
    actor: `arweave:${state.walletAddress}`,
    published: new Date().toISOString(),
    content,
    to: ['https://www.w3.org/ns/activitystreams#Public']
  };

  if (inReplyTo) {
    payload.inReplyTo = inReplyTo;
  }

  if (context) {
    payload.context = context;
  }

  const arweave = await getArweaveClient();
  const transaction = await arweave.createTransaction({ data: JSON.stringify(payload) });

  transaction.addTag('Content-Type', 'application/activity+json');
  transaction.addTag('App-Name', APP_NAME);
  transaction.addTag('App-Version', APP_VERSION);
  transaction.addTag('Type', 'activity');
  transaction.addTag('Activity-Type', 'Note');
  transaction.addTag('Actor', state.walletAddress);
  transaction.addTag('Visibility', 'public');
  transaction.addTag('Unix-Time', String(Math.floor(Date.now() / 1000)));

  if (inReplyTo) {
    transaction.addTag('In-Reply-To', inReplyTo);
  }

  if (context) {
    transaction.addTag('Context', context);
  }

  const txFallbackRecovery = 'Retry publish with a connected wallet that supports dispatching or signing.';

  let txId = '';
  if (typeof wallet.dispatch === 'function') {
    const dispatchResult = await wallet.dispatch(transaction);
    txId = dispatchResult?.id || transaction.id;
  } else if (typeof wallet.sign === 'function') {
    await wallet.sign(transaction);
    txId = transaction.id;

    if (!txId) {
      throw {
        code: 'ARWEAVE_TX_ID_MISSING',
        message: 'Signed transaction did not return an ID.',
        recovery: txFallbackRecovery
      };
    }

    const postResponse = await arweave.transactions.post(transaction);
    if (postResponse.status >= 300 || postResponse.status < 200) {
      throw {
        code: 'ARWEAVE_POST_FAILED',
        message: `Gateway rejected transaction ${txId} with status ${postResponse.status}.`,
        recovery: 'Retry publish in a few seconds. If it persists, switch networks/gateways and retry.'
      };
    }
  } else {
    throw {
      code: 'WALLET_METHOD_UNAVAILABLE',
      message: 'Wallet does not support signing or dispatching transactions.',
      recovery: txFallbackRecovery
    };
  }

  if (!txId) {
    throw {
      code: 'ARWEAVE_TX_ID_MISSING',
      message: 'Transaction was submitted without a returned ID.',
      recovery: txFallbackRecovery
    };
  }

  const verification = await verifyArweaveTx(txId);

  return {
    id: txId,
    actorAddress: state.walletAddress,
    content,
    timestamp: Math.floor(Date.now() / 1000),
    inReplyTo,
    context: context || txId,
    verification
  };
}

async function handlePublish(event) {
  event.preventDefault();
  const content = elements.postContent.value.trim();

  if (!content) {
    setStatus('Write a message before publishing.', 'error');
    return;
  }

  if (content.length > MAX_POST_CHARS) {
    setStatus(`Post exceeds ${MAX_POST_CHARS} characters.`, 'error');
    return;
  }

  setPublishing(true);
  setStatus('Publishing note to Arweave...', 'neutral');

  try {
    const localPost = await publishPost(content);
    mergePosts([localPost], true);
    elements.postContent.value = '';
    updateComposerCount();
    setReplyContext(null);
    const verificationText = localPost.verification?.ok
      ? `Verified on gateway (HTTP ${localPost.verification.status}).`
      : `Submitted but not yet retrievable (HTTP ${localPost.verification?.status ?? 'n/a'}).`;
    setStatus(`Published ${localPost.id}. ${verificationText} GraphQL indexing may lag.`, 'ok');
  } catch (error) {
    const message = error?.message || 'Publish failed.';
    const recovery = error?.recovery ? ` Next: ${error.recovery}` : '';
    setStatus(`${message}${recovery}`, 'error');
  } finally {
    setPublishing(false);
  }
}

async function handlePostActionClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) {
    return;
  }

  const action = button.dataset.action;
  const postId = button.dataset.postId;

  if (!postId) {
    return;
  }

  const post = state.byId.get(postId) || (await fetchPostById(postId));
  if (!post) {
    setStatus('Unable to locate selected post.', 'error');
    return;
  }

  if (action === 'reply') {
    setReplyContext(post);
    elements.postContent.focus();
    return;
  }

  if (action === 'thread') {
    const rootId = post.context || post.id;
    state.threadRoot = rootId;
    setMode('thread');
    await loadFeed();
  }
}

function bindEvents() {
  elements.connectWalletButton.addEventListener('click', connectWallet);
  elements.composerForm.addEventListener('submit', handlePublish);
  elements.postContent.addEventListener('input', updateComposerCount);
  elements.clearReplyButton.addEventListener('click', () => setReplyContext(null));

  elements.tabGlobal.addEventListener('click', async () => {
    setMode('global');
    state.cursor = null;
    state.hasMore = true;
    await loadFeed();
  });

  elements.tabMine.addEventListener('click', async () => {
    setMode('mine');
    state.cursor = null;
    state.hasMore = true;
    await loadFeed();
  });

  elements.tabThread.addEventListener('click', async () => {
    if (!state.threadRoot) {
      return;
    }
    setMode('thread');
    state.cursor = null;
    state.hasMore = true;
    await loadFeed();
  });

  elements.refreshButton.addEventListener('click', async () => {
    state.cursor = null;
    state.hasMore = true;
    await loadFeed();
  });

  elements.feedQueryToggle.addEventListener('click', showFeedQueryModal);
  elements.feedQueryClose.addEventListener('click', hideFeedQueryModal);
  elements.feedQueryCopy.addEventListener('click', copyFeedQueryPayload);
  elements.feedQueryModal.addEventListener('click', (event) => {
    if (event.target === elements.feedQueryModal) {
      hideFeedQueryModal();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !elements.feedQueryModal.classList.contains('hidden')) {
      hideFeedQueryModal();
    }
  });

  elements.loadMoreButton.addEventListener('click', async () => {
    if (!state.hasMore) {
      return;
    }
    await loadFeed({ append: true });
  });

  elements.feedList.addEventListener('click', (event) => {
    handlePostActionClick(event).catch((error) => {
      setStatus(error.message || 'Action failed.', 'error');
    });
  });
}

async function bootstrap() {
  updateWalletUi();
  updateComposerCount();
  setReplyContext(null);
  bindEvents();
  setMode('global');
  await loadFeed();
}

bootstrap().catch((error) => {
  setStatus(error.message || 'Failed to start app.', 'error');
});
