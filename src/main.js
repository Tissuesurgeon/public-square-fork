import { state } from '../ui/state.js';
import {
  ARWEAVE_GATEWAY,
  MAX_MEDIA_ATTACHMENTS,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES
} from '../ui/constants.js';
import {
  renderApp,
  renderComposer,
  renderFeed,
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
  mergePosts,
  applyFollowToggle,
  refreshOnChainFollows
} from '../ui/feed.js';
import { publishPost } from '../ui/publish.js';

/** Bumps on each route sync so overlapping hashchange + direct sync do not clobber feed state. */
let syncRouteGeneration = 0;

function setStatus(message, type = 'neutral') {
  state.statusMessage = message;
  state.statusType = type;
  renderStatus();
}

async function syncRouteAndFeed() {
  const myGen = ++syncRouteGeneration;
  const { nav, param } = parseRoute();
  state.nav = nav;
  if (nav !== 'forks') {
    state.forksLineageDraft = null;
  }

  const feedComposerNav =
    nav === 'home' || nav === 'explore' || (nav === 'profile' && state.walletAddress);
  if (!feedComposerNav) {
    state.replyingTo = null;
    state.forkingFrom = null;
    state._composerMediaFiles = [];
  }

  if (nav === 'forks' && param) {
    state.forksLineageRoot = param;
    state.forksLineageDraft = null;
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

  let skipFeedLoad =
    nav === 'notifications' ||
    nav === 'settings' ||
    (nav === 'forks' && !state.forksLineageRoot) ||
    (nav === 'profile' && !state.walletAddress);

  if (nav === 'forks' && !state.forksLineageRoot) {
    state.posts = [];
  }

  try {
    if (!skipFeedLoad) {
      state.loadingFeed = true;
      renderTopBar();
      renderFeedTabs();
      await loadFeed({ append: false, autoPaginate: true });
      if (myGen !== syncRouteGeneration) return;
      setStatus(`Loaded ${state.posts.length} posts.`, 'ok');
    }
  } catch (e) {
    if (myGen !== syncRouteGeneration) return;
    setStatus(e.message || 'Failed to load feed.', 'error');
  } finally {
    if (myGen !== syncRouteGeneration) return;
    state.loadingFeed = false;
    if (
      state.walletAddress &&
      (state.nav === 'home' || state.nav === 'explore' || state.nav === 'profile')
    ) {
      try {
        await refreshOnChainFollows(state.walletAddress);
      } catch {
        /* GraphQL may lag */
      }
    }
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
      try {
        await refreshOnChainFollows(state.walletAddress);
      } catch {
        /* ignore */
      }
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

function appendComposerMediaFiles(fileList) {
  const incoming = Array.from(fileList || []);
  let next = [...(state._composerMediaFiles || [])];
  for (const file of incoming) {
    if (next.length >= MAX_MEDIA_ATTACHMENTS) break;
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) continue;
    const cap = file.type.startsWith('video/') ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (file.size > cap) continue;
    next.push(file);
  }
  state._composerMediaFiles = next;
}

async function handlePublish(ev) {
  ev.preventDefault();
  const ta = document.getElementById('post-content');
  const content = (ta?.value || '').trim();
  const files = state._composerMediaFiles || [];
  if (!content && files.length === 0) {
    setStatus('Write a message or add a photo/video.', 'error');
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

  const attachments = [];
  for (const file of files) {
    const buf = new Uint8Array(await file.arrayBuffer());
    attachments.push({
      data: buf,
      contentType: file.type || 'application/octet-stream'
    });
  }

  state.publishing = true;
  renderApp();
  setStatus('Publishing to Arweave (media uploads may require multiple approvals)…', 'neutral');

  try {
    const localPost = await publishPost({
      walletAddress: state.walletAddress,
      content,
      attachments,
      replyingTo: state.replyingTo,
      forkingFrom: state.forkingFrom
    });
    mergePosts([localPost], true);
    state._composerValue = '';
    state._composerDraftLen = 0;
    state._composerMediaFiles = [];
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

async function openThreadForPost(post) {
  if (!post) return;
  state.threadRoot = post.context || post.id;
  state.mode = 'thread';
  state.cursor = null;
  state.hasMore = true;
  state.loadingFeed = true;
  renderApp();
  try {
    await loadFeed({ append: false, autoPaginate: true });
    setStatus(`Thread view loaded.`, 'ok');
  } catch (e) {
    setStatus(e.message || 'Thread load failed.', 'error');
  } finally {
    state.loadingFeed = false;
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
    const prevId = state.replyingTo?.id;
    state.replyingTo = post;
    state.forkingFrom = null;
    if (prevId !== post.id) {
      state._composerValue = '';
      state._composerDraftLen = 0;
      state._composerMediaFiles = [];
    }
    renderApp();
    requestAnimationFrame(() => {
      document.getElementById('inline-reply-composer')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      document.getElementById('post-content')?.focus();
    });
    return;
  }

  if (action === 'thread') {
    await openThreadForPost(post);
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
      state.replyingTo = null;
      state._composerValue = '';
      state._composerDraftLen = 0;
      state._composerMediaFiles = [];
      state.cursor = null;
      state.hasMore = true;
      renderApp();
      try {
        state.loadingFeed = true;
        await loadFeed({ append: false, autoPaginate: true });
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
      state.replyingTo = null;
      state._composerMediaFiles = [];
      setHash('/home');
      renderApp();
      requestAnimationFrame(() => document.getElementById('post-content')?.focus());
      return;
    }

    if (ev.target.closest('#exit-thread-btn')) {
      state.mode = 'global';
      state.threadRoot = null;
      globalThis.location.hash = '#/home';
      await syncRouteAndFeed();
      return;
    }

    if (ev.target.closest('#lineage-load-btn')) {
      const input = document.getElementById('lineage-input');
      const v = (input?.value || '').trim();
      if (!v) {
        setStatus('Enter a parent transaction id.', 'error');
        return;
      }
      state.forksLineageDraft = null;
      setHash(`/forks/${v}`);
      await syncRouteAndFeed();
      return;
    }

    const removeMedia = ev.target.closest('[data-remove-media]');
    if (removeMedia) {
      const i = Number.parseInt(removeMedia.getAttribute('data-remove-media'), 10);
      if (Number.isFinite(i)) {
        state._composerMediaFiles = (state._composerMediaFiles || []).filter((_, idx) => idx !== i);
        renderApp();
      }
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

    const followToggle = ev.target.closest('[data-follow-toggle]');
    if (followToggle) {
      ev.preventDefault();
      const addr = followToggle.getAttribute('data-address');
      if (!addr) return;
      try {
        const nowFollowing = await applyFollowToggle(addr, state.walletAddress);
        const chainNote =
          nowFollowing && state.walletAddress && addr !== state.walletAddress
            ? ' Follow transaction sent to Arweave.'
            : '';
        setStatus(
          nowFollowing
            ? `Following ${shortAddress(addr)}.${chainNote}`
            : `Unfollowed ${shortAddress(addr)}.`,
          'ok'
        );
      } catch (e) {
        setStatus(e?.message || 'Could not publish follow on Arweave.', 'error');
      }
      renderApp();
      return;
    }

    const postCard = ev.target.closest('.post-card[data-post-id]');
    if (postCard && postCard.closest('#feed-list')) {
      const skip =
        ev.target.closest('button, a, video, audio, label, input, textarea, select, [data-no-thread-open]');
      const sel =
        typeof globalThis.getSelection === 'function' ? globalThis.getSelection()?.toString()?.trim() : '';
      if (!skip && !sel) {
        const postId = postCard.getAttribute('data-post-id');
        if (postId) {
          const post = state.byId.get(postId) || (await fetchPostById(postId));
          if (post) {
            await openThreadForPost(post);
          }
          return;
        }
      }
    }

    await handlePostAction(ev);
  });

  document.body.addEventListener('change', (ev) => {
    if (ev.target.id === 'composer-media-input') {
      appendComposerMediaFiles(ev.target.files);
      ev.target.value = '';
      renderApp();
    }
  });

  document.body.addEventListener('input', (ev) => {
    if (ev.target.id === 'post-content') {
      updateComposerMetrics();
    }
    if (ev.target.id === 'lineage-input') {
      state.forksLineageDraft = ev.target.value;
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

  document.body.addEventListener('keydown', async (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const el = ev.target;
    if (!el?.classList?.contains('post-card') || !el.closest('#feed-list')) return;
    ev.preventDefault();
    const postId = el.getAttribute('data-post-id');
    if (!postId) return;
    const post = state.byId.get(postId) || (await fetchPostById(postId));
    if (post) await openThreadForPost(post);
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
