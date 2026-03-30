import { state } from '../ui/state.js';
import { ARWEAVE_GATEWAY } from '../ui/constants.js';
import {
  renderApp,
  renderComposer,
  renderFeed,
  renderFeedQueryModal,
  renderFeedTabs,
  renderStatus,
  renderTopBar,
  setThemePreference,
  getThemePreference,
  toggleLike
} from '../ui/render.js';
import { parseRoute, setHash } from '../ui/router.js';
import { getWalletApi, ensureWalletPermissions, shortAddress, avatarDataUrlForAddress } from '../ui/utils/wallet.js';
import {
  loadFeed,
  fetchPostById,
  saveFollowingAddresses,
  followingAddresses,
  mergePosts
} from '../ui/feed.js';
import { publishPost } from '../ui/publish.js';

function setStatus(message, type = 'neutral') {
  state.statusMessage = message;
  state.statusType = type;
  renderStatus();
}

async function syncRouteAndFeed() {
  const { nav, param } = parseRoute();
  state.nav = nav;

  if (nav === 'forks' && param) {
    state.forksLineageRoot = param;
  } else if (nav === 'forks') {
    state.forksLineageRoot = '';
  }

  if (nav === 'profile') {
    state.mode = 'mine';
    state.threadRoot = null;
  } else if (nav === 'forks' && state.forksLineageRoot) {
    state.mode = 'forks';
    state.threadRoot = null;
  } else if (state.mode === 'thread' && nav === 'home') {
    /* stay in thread while on home hash */
  } else {
    state.mode = 'global';
    state.threadRoot = null;
  }

  state.cursor = null;
  state.hasMore = true;

  try {
    if (nav === 'notifications' || nav === 'settings') {
      renderApp();
      return;
    }
    if (nav === 'forks' && !state.forksLineageRoot) {
      state.posts = [];
      renderApp();
      return;
    }
    if (nav === 'profile' && !state.walletAddress) {
      renderApp();
      return;
    }

    state.loadingFeed = true;
    renderTopBar();
    renderFeedTabs();
    await loadFeed({ append: false });
    setStatus(`Loaded ${state.posts.length} posts.`, 'ok');
  } catch (e) {
    setStatus(e.message || 'Failed to load feed.', 'error');
  } finally {
    state.loadingFeed = false;
    renderApp();
  }
}

async function connectWallet() {
  if (state.connecting) return;
  state.connecting = true;
  renderTopBar();
  try {
    const wallet = await getWalletApi();
    await ensureWalletPermissions(wallet);
    if (typeof wallet.getActiveAddress !== 'function') {
      throw new Error('Wallet provider does not expose getActiveAddress().');
    }
    const address = await wallet.getActiveAddress();
    state.walletAddress = address;
    state.user = {
      address,
      shortAddress: shortAddress(address),
      avatarUrl: avatarDataUrlForAddress(address)
    };
    if (state.nav === 'profile') {
      await syncRouteAndFeed();
    } else {
      renderApp();
    }
    setStatus('Wallet connected.', 'ok');
  } catch (e) {
    setStatus(e.message || 'Wallet connection failed.', 'error');
  } finally {
    state.connecting = false;
    renderTopBar();
    renderApp();
  }
}

function updateComposerMetrics() {
  const ta = document.getElementById('post-content');
  const count = document.getElementById('composer-count');
  if (ta) {
    state._composerValue = ta.value;
    state._composerDraftLen = ta.value.length;
  }
  if (count && ta) {
    count.textContent = `${ta.value.length} / 500`;
  }
}

async function handlePublish(ev) {
  ev.preventDefault();
  const ta = document.getElementById('post-content');
  const content = (ta?.value || '').trim();
  if (!content) {
    setStatus('Write a message before publishing.', 'error');
    return;
  }
  if (content.length > 500) {
    setStatus('Post exceeds 500 characters.', 'error');
    return;
  }
  if (!state.walletAddress) {
    setStatus('Connect a wallet before publishing.', 'error');
    return;
  }

  state.publishing = true;
  renderComposer();
  renderTopBar();
  setStatus('Publishing note to Arweave...', 'neutral');

  try {
    const localPost = await publishPost({
      walletAddress: state.walletAddress,
      content,
      replyingTo: state.replyingTo,
      forkingFrom: state.forkingFrom
    });
    mergePosts([localPost], true);
    state._composerValue = '';
    state._composerDraftLen = 0;
    state.replyingTo = null;
    state.forkingFrom = null;
    const v = localPost.verification?.ok
      ? `Verified on gateway (HTTP ${localPost.verification.status}).`
      : `Submitted (HTTP ${localPost.verification?.status ?? 'n/a'}).`;
    setStatus(`Published ${localPost.id}. ${v} GraphQL indexing may lag.`, 'ok');
  } catch (err) {
    const msg = err?.message || 'Publish failed.';
    const recovery = err?.recovery ? ` Next: ${err.recovery}` : '';
    setStatus(`${msg}${recovery}`, 'error');
  } finally {
    state.publishing = false;
    renderApp();
  }
}

async function handlePostAction(ev) {
  const lineageBtn = ev.target.closest('[data-action="lineage"]');
  if (lineageBtn) {
    const root = lineageBtn.getAttribute('data-lineage-root');
    if (root) {
      state.forksLineageRoot = root;
      setHash(`/forks/${root}`);
      await syncRouteAndFeed();
    }
    return;
  }

  const btn = ev.target.closest('button[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const postId = btn.dataset.postId;
  if (!postId) return;

  const post = state.byId.get(postId) || (await fetchPostById(postId));
  if (!post) {
    setStatus('Unable to locate selected post.', 'error');
    return;
  }

  if (action === 'like') {
    toggleLike(postId);
    renderFeed();
    return;
  }

  if (action === 'reply') {
    state.replyingTo = post;
    state.forkingFrom = null;
    renderApp();
    document.getElementById('post-content')?.focus();
    return;
  }

  if (action === 'thread') {
    state.threadRoot = post.context || post.id;
    state.mode = 'thread';
    state.cursor = null;
    state.hasMore = true;
    state.loadingFeed = true;
    renderApp();
    try {
      await loadFeed({ append: false });
      setStatus(`Thread view loaded.`, 'ok');
    } catch (e) {
      setStatus(e.message || 'Thread load failed.', 'error');
    } finally {
      state.loadingFeed = false;
      renderApp();
    }
    return;
  }

  if (action === 'share') {
    const url = `${ARWEAVE_GATEWAY.replace(/\/+$/, '')}/${postId}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'PermaSquare post', url });
      } else {
        await navigator.clipboard.writeText(url);
        setStatus('Link copied.', 'ok');
      }
    } catch {
      setStatus('Could not share.', 'error');
    }
    return;
  }

  if (action === 'fork') {
    state.forkingFrom = post;
    state.replyingTo = null;
    renderApp();
    document.getElementById('post-content')?.focus();
    setStatus('Compose your fork, then Post.', 'ok');
  }
}

function bindDelegatedEvents() {
  document.body.addEventListener('click', async (ev) => {
    const connect = ev.target.closest('.wallet-connect-trigger');
    if (connect) {
      await connectWallet();
      return;
    }

    const theme = ev.target.closest('#theme-toggle');
    if (theme) {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      setThemePreference(state.theme);
      renderTopBar();
      return;
    }

    const nav = ev.target.closest('[data-nav]');
    if (nav) {
      const key = nav.getAttribute('data-nav');
      state.mode = 'global';
      state.threadRoot = null;
      const paths = {
        home: '#/home',
        explore: '#/explore',
        notifications: '#/notifications',
        profile: '#/profile',
        forks: '#/forks',
        settings: '#/settings'
      };
      if (paths[key]) {
        globalThis.location.hash = paths[key];
      }
      return;
    }

    const ft = ev.target.closest('[data-feed-tab]');
    if (ft) {
      state.feedTab = ft.getAttribute('data-feed-tab');
      state.cursor = null;
      state.hasMore = true;
      renderApp();
      try {
        state.loadingFeed = true;
        await loadFeed({ append: false });
      } catch (e) {
        setStatus(e.message, 'error');
      } finally {
        state.loadingFeed = false;
        renderApp();
      }
      return;
    }

    const pt = ev.target.closest('[data-profile-tab]');
    if (pt) {
      state.profileTab = pt.getAttribute('data-profile-tab');
      renderApp();
      return;
    }

    if (ev.target.closest('#sidebar-post-btn')) {
      setHash('/home');
      document.getElementById('post-content')?.focus();
      return;
    }

    if (ev.target.closest('#refresh-btn')) {
      state.cursor = null;
      state.hasMore = true;
      try {
        state.loadingFeed = true;
        renderApp();
        await loadFeed({ append: false });
        setStatus(`Loaded ${state.posts.length} posts.`, 'ok');
      } catch (e) {
        setStatus(e.message, 'error');
      } finally {
        state.loadingFeed = false;
        renderApp();
      }
      return;
    }

    if (ev.target.closest('#load-more-btn')) {
      if (!state.hasMore) return;
      try {
        state.loadingFeed = true;
        renderApp();
        await loadFeed({ append: true });
      } catch (e) {
        setStatus(e.message, 'error');
      } finally {
        state.loadingFeed = false;
        renderApp();
      }
      return;
    }

    if (ev.target.closest('#exit-thread-btn')) {
      state.mode = 'global';
      state.threadRoot = null;
      globalThis.location.hash = '#/home';
      await syncRouteAndFeed();
      return;
    }

    if (ev.target.closest('#feed-query-toggle')) {
      renderFeedQueryModal();
      const modal = document.getElementById('feed-query-modal');
      modal?.classList.remove('hidden');
      modal?.setAttribute('aria-hidden', 'false');
      return;
    }

    if (ev.target.closest('#feed-query-close') || ev.target.id === 'feed-query-modal') {
      const modal = document.getElementById('feed-query-modal');
      modal?.classList.add('hidden');
      modal?.setAttribute('aria-hidden', 'true');
      return;
    }

    if (ev.target.closest('#feed-query-copy')) {
      const code = document.getElementById('feed-query-code')?.textContent || '';
      try {
        await navigator.clipboard.writeText(code);
        setStatus('Query copied.', 'ok');
      } catch {
        setStatus('Copy failed.', 'error');
      }
      return;
    }

    if (ev.target.closest('#lineage-load-btn')) {
      const input = document.getElementById('lineage-input');
      const v = (input?.value || '').trim();
      if (!v) {
        setStatus('Enter a parent transaction id.', 'error');
        return;
      }
      state.forksLineageRoot = v;
      setHash(`/forks/${v}`);
      await syncRouteAndFeed();
      return;
    }

    if (ev.target.closest('#save-bio-btn')) {
      const bio = document.getElementById('bio-input')?.value || '';
      try {
        localStorage.setItem('public-square-bio', bio);
        setStatus('Bio saved locally.', 'ok');
      } catch {
        setStatus('Could not save bio.', 'error');
      }
      renderApp();
      return;
    }

    const follow = ev.target.closest('[data-follow]');
    if (follow) {
      const addr = follow.getAttribute('data-follow');
      const list = followingAddresses();
      if (!list.includes(addr)) {
        list.push(addr);
        saveFollowingAddresses(list);
        setStatus(`Following ${shortAddress(addr)}`, 'ok');
      }
      return;
    }

    await handlePostAction(ev);
  });

  document.body.addEventListener('input', (ev) => {
    if (ev.target.id === 'post-content') {
      updateComposerMetrics();
    }
  });

  document.body.addEventListener('submit', (ev) => {
    if (ev.target.id === 'composer-form') {
      handlePublish(ev);
    }
  });

  document.body.addEventListener('click', (ev) => {
    if (ev.target.id === 'clear-reply-btn') {
      state.replyingTo = null;
      renderApp();
    }
    if (ev.target.id === 'clear-fork-btn') {
      state.forkingFrom = null;
      renderApp();
    }
  });

  globalThis.addEventListener('hashchange', () => {
    syncRouteAndFeed();
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      const modal = document.getElementById('feed-query-modal');
      if (modal && !modal.classList.contains('hidden')) {
        modal.classList.add('hidden');
        modal.setAttribute('aria-hidden', 'true');
      }
    }
  });
}

async function bootstrap() {
  state.theme = getThemePreference();
  document.documentElement.setAttribute('data-theme', state.theme === 'dark' ? 'dark' : 'light');
  state._composerValue = '';
  state._composerDraftLen = 0;

  bindDelegatedEvents();

  const { nav, param } = parseRoute();
  state.nav = nav;
  if (param && nav === 'forks') {
    state.forksLineageRoot = param;
  }

  if (!globalThis.location.hash || globalThis.location.hash === '#') {
    globalThis.location.hash = '#/home';
  }

  await syncRouteAndFeed();
}

bootstrap().catch((e) => {
  setStatus(e.message || 'Failed to start app.', 'error');
});
