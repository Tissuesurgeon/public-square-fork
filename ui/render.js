import { state } from './state.js';
import { postCardHtml, applyPostAvatars, escapeHtml } from './components/postCard.js';
import { shortAddress, avatarDataUrlForAddress } from './utils/wallet.js';
import { filterPostsByFollowing, effectiveFollowingAddresses, isFollowing } from './feed.js';
import { MOCK_POSTS } from './mock/posts.js';
import { FORK_OF_SEED } from './constants.js';

const THEME_KEY = 'public-square-theme';
const LIKES_KEY = 'public-square-likes';

export function getThemePreference() {
  try {
    return localStorage.getItem(THEME_KEY) || 'light';
  } catch {
    return 'light';
  }
}

export function setThemePreference(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* ignore */
  }
  document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
}

export function getLikedSet() {
  try {
    const raw = localStorage.getItem(LIKES_KEY);
    const arr = JSON.parse(raw || '[]');
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function toggleLike(postId) {
  const s = getLikedSet();
  if (s.has(postId)) s.delete(postId);
  else s.add(postId);
  try {
    localStorage.setItem(LIKES_KEY, JSON.stringify([...s]));
  } catch {
    /* ignore */
  }
}

/**
 * Group posts by thread root (`context` tag / field). Root post first, then replies oldest → newest.
 */
function nestPostsIntoThreads(posts) {
  const byKey = new Map();
  for (const p of posts) {
    const key = p.context || p.id;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(p);
  }
  const groups = [];
  for (const [threadKey, group] of byKey) {
    const rootPost = group.find((x) => x.id === threadKey) || null;
    const replies = group
      .filter((x) => x.id !== threadKey)
      .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    groups.push({ threadKey, rootPost, replies });
  }
  const groupTs = ({ rootPost, replies }) => {
    const all = rootPost ? [rootPost, ...replies] : replies;
    if (!all.length) return 0;
    return Math.max(...all.map((p) => p.timestamp || 0));
  };
  groups.sort((a, b) => groupTs(b) - groupTs(a));
  return groups;
}

function postsForDisplay() {
  const useMock = (() => {
    try {
      return localStorage.getItem('public-square-use-mock') === '1';
    } catch {
      return false;
    }
  })();

  let list = useMock && state.posts.length === 0 ? [...MOCK_POSTS] : [...state.posts];

  if (state.nav === 'home' && state.feedTab === 'following') {
    list = filterPostsByFollowing(list);
  }

  if (state.nav === 'profile' && state.walletAddress) {
    list = list.filter((p) => p.actorAddress === state.walletAddress);
    if (state.profileTab === 'replies') {
      list = list.filter((p) => p.inReplyTo);
    }
    if (state.profileTab === 'forks') {
      list = list.filter((p) => p.forkOf);
    }
    if (state.profileTab === 'media') {
      list = []; // placeholder — no media posts in protocol v1
    }
  }

  return list;
}

export function renderSidebar() {
  const el = document.getElementById('sidebar-inner');
  if (!el) return;

  const nav = state.nav;
  const item = (key, label, icon) => `
    <button type="button" class="nav-item ${nav === key ? 'active' : ''}" data-nav="${key}">
      <span class="nav-icon" aria-hidden="true">${icon}</span>
      <span>${label}</span>
    </button>
  `;

  el.innerHTML = `
    <div class="sidebar-brand">
      <span class="logo-mark" aria-hidden="true">◆</span>
      <span class="logo-text">PermaSquare</span>
    </div>
    <div class="sidebar-middle">
      <nav class="sidebar-nav" aria-label="Main">
        ${item('home', 'Home', '🏠')}
        ${item('explore', 'Explore', '🔎')}
        ${item('notifications', 'Notifications', '🔔')}
        ${item('profile', 'Profile', '👤')}
        ${item('forks', 'Forks', '🧬')}
        ${item('settings', 'Settings', '⚙️')}
      </nav>
      <button type="button" class="sidebar-post-btn" id="sidebar-post-btn">Post</button>
    </div>
    <div class="sidebar-wallet-fallback" aria-label="Wallet (compact layout)">
      <button type="button" class="btn-connect sidebar-wallet-fallback-btn wallet-connect-trigger">Connect Wallet</button>
    </div>
    <div class="sidebar-toolbar" role="toolbar" aria-label="Theme and display">
      <button type="button" id="theme-toggle" class="icon-btn sidebar-theme-btn" aria-label="Toggle theme">🌙</button>
    </div>
  `;
}

export function renderTopBar() {
  const walletEls = document.querySelectorAll('.wallet-connect-trigger');
  const themeEl = document.getElementById('theme-toggle');
  for (const walletEl of walletEls) {
    if (state.connecting) {
      walletEl.textContent = 'Connecting...';
      walletEl.disabled = true;
      walletEl.classList.remove('connected');
    } else if (state.user?.address) {
      walletEl.textContent = state.user.shortAddress || shortAddress(state.user.address);
      walletEl.disabled = false;
      walletEl.classList.add('connected');
    } else {
      walletEl.textContent = 'Connect Wallet';
      walletEl.disabled = false;
      walletEl.classList.remove('connected');
    }
  }
  if (themeEl) {
    themeEl.setAttribute('aria-label', state.theme === 'dark' ? 'Switch to light' : 'Switch to dark');
    themeEl.textContent = state.theme === 'dark' ? '☀️' : '🌙';
  }
}

function composerMediaRowHtml() {
  const files = state._composerMediaFiles || [];
  const chips = files
    .map(
      (f, i) =>
        `<span class="composer-media-chip">${escapeHtml(f.name || 'attachment')} <button type="button" class="composer-media-remove" data-remove-media="${i}" aria-label="Remove attachment">×</button></span>`
    )
    .join('');
  return `
    <div class="composer-media-row">
      <label class="composer-media-pick">
        <input type="file" id="composer-media-input" class="sr-only" accept="image/*,video/*" multiple />
        <span class="composer-media-pick-label">Add photo or video</span>
      </label>
      <div class="composer-media-chips">${chips}</div>
    </div>`;
}

function inlineReplyComposerHtml() {
  if (!state.replyingTo) return '';
  const preview = state.replyingTo.content.replace(/\s+/g, ' ').slice(0, 80);
  const len = state._composerDraftLen ?? 0;
  return `
    <div class="inline-reply-wrap" id="inline-reply-composer">
      <div class="reply-context inline-reply-context">
        <span>Replying to ${escapeHtml(shortAddress(state.replyingTo.actorAddress))}: ${escapeHtml(preview)}</span>
        <button type="button" id="clear-reply-btn" class="text-btn">Cancel</button>
      </div>
      <form id="composer-form" class="composer composer-inline">
        <label class="sr-only" for="post-content">Reply</label>
        <textarea id="post-content" maxlength="500" rows="3" placeholder="Post your reply (caption optional if you add media)"></textarea>
        ${composerMediaRowHtml()}
        <div class="composer-toolbar">
          <div class="composer-actions">
            <span id="composer-count" class="char-count">${len} / 500</span>
            <button type="submit" id="publish-btn" class="btn-primary" ${state.publishing ? 'disabled' : ''}>${state.publishing ? 'Posting…' : 'Reply'}</button>
          </div>
        </div>
      </form>
    </div>`;
}

function restoreComposerDraftFromState() {
  const ta = document.getElementById('post-content');
  if (ta && state._composerValue != null) {
    ta.value = state._composerValue;
  }
  const count = document.getElementById('composer-count');
  if (count && ta) {
    count.textContent = `${ta.value.length} / 500`;
  }
}

export function renderComposer() {
  const wrap = document.getElementById('composer-wrap');
  if (!wrap) return;

  const showComposer =
    state.nav === 'home' ||
    state.nav === 'explore' ||
    (state.nav === 'profile' && !!state.walletAddress);

  if (!showComposer) {
    wrap.innerHTML = '';
    wrap.classList.add('hidden');
    return;
  }

  if (state.replyingTo) {
    wrap.innerHTML = '';
    wrap.classList.add('hidden');
    return;
  }

  wrap.classList.remove('hidden');

  let ctx = '';
  if (state.forkingFrom) {
    const preview = state.forkingFrom.content.replace(/\s+/g, ' ').slice(0, 80);
    ctx += `
      <div class="reply-context fork-context">
        <span>🧬 Forking ${escapeHtml(shortAddress(state.forkingFrom.actorAddress))}: ${escapeHtml(preview)}</span>
        <button type="button" id="clear-fork-btn" class="text-btn">Clear</button>
      </div>`;
  }

  const len = state._composerDraftLen ?? 0;
  wrap.innerHTML = `
    ${ctx}
    <form id="composer-form" class="composer">
      <label class="sr-only" for="post-content">What's happening?</label>
      <textarea id="post-content" maxlength="500" rows="3" placeholder="What's happening? (caption optional if you add media)"></textarea>
      ${composerMediaRowHtml()}
      <div class="composer-toolbar">
        <div class="composer-actions">
          <span id="composer-count" class="char-count">${len} / 500</span>
          <button type="submit" id="publish-btn" class="btn-primary" ${state.publishing ? 'disabled' : ''}>${state.publishing ? 'Posting…' : 'Post'}</button>
        </div>
      </div>
    </form>
  `;

  restoreComposerDraftFromState();
}

export function renderFeedTabs() {
  const el = document.getElementById('feed-tabs');
  if (!el || (state.nav !== 'home' && state.nav !== 'explore')) {
    if (el) el.innerHTML = '';
    return;
  }

  const t = state.feedTab;
  const tab = (id, label) =>
    `<button type="button" role="tab" class="feed-tab ${t === id ? 'active' : ''}" data-feed-tab="${id}">${label}</button>`;

  const threadTab =
    state.mode === 'thread'
      ? `<button type="button" role="tab" class="feed-tab active" data-action="thread-tab" disabled>Thread</button>`
      : '';

  const threadExit =
    state.mode === 'thread'
      ? `<div class="feed-thread-exit"><button type="button" class="text-btn" id="exit-thread-btn">← Home</button></div>`
      : '';

  el.innerHTML = `
    <div class="feed-tabs-inner" role="tablist">
      ${tab('foryou', 'For You')}
      ${tab('following', 'Following')}
      ${tab('latest', 'Latest')}
      ${threadTab}
    </div>
    ${threadExit}
  `;
}

export function renderFeedTitle() {
  const title = document.getElementById('feed-title');
  const cap = document.getElementById('feed-caption-text');
  if (!title) return;

  if (state.nav === 'home') {
    title.textContent = 'Home';
    if (cap) {
      if (state.feedTab === 'following') {
        cap.textContent =
          'Posts from wallets you follow (on-chain Follow activity + this device).';
      } else {
        cap.textContent =
          'Same Arweave feed as the original ChronoWire Public Square (App-Name ChronoWire-Public-Square).';
      }
    }
  } else if (state.nav === 'explore') {
    title.textContent = 'Explore';
    if (cap) cap.textContent = 'Same global feed — discover permaweb posts.';
  } else if (state.nav === 'notifications') {
    title.textContent = 'Notifications';
    if (cap) cap.textContent = 'Placeholder — no notification indexer yet.';
  } else if (state.nav === 'profile') {
    title.textContent = 'Profile';
    if (cap) cap.textContent = state.walletAddress
      ? `Wallet ${shortAddress(state.walletAddress)}`
      : 'Connect a wallet to view your profile.';
  } else if (state.nav === 'forks') {
    title.textContent = 'Forks';
    if (cap) {
      cap.textContent = state.forksLineageRoot
        ? `Lineage for parent ${shortAddress(state.forksLineageRoot)}`
        : 'Enter a transaction id to list forks, or fork a post from the feed.';
    }
  } else if (state.nav === 'settings') {
    title.textContent = 'Settings';
    if (cap) cap.textContent = 'Bio, following list, and local preferences.';
  }

  if (state.mode === 'thread' && state.threadRoot) {
    title.textContent = 'Thread';
    if (cap) cap.textContent = `Thread rooted at ${shortAddress(state.threadRoot)}`;
  }
}

export function renderProfileTabs() {
  const el = document.getElementById('profile-tabs');
  if (!el) {
    return;
  }
  if (state.nav !== 'profile' || !state.walletAddress) {
    el.innerHTML = '';
    return;
  }
  const t = state.profileTab;
  const tab = (id, label) =>
    `<button type="button" class="profile-tab ${t === id ? 'active' : ''}" data-profile-tab="${id}">${label}</button>`;
  el.innerHTML = `<div class="profile-tabs-inner">${tab('posts', 'Posts')} ${tab('replies', 'Replies')} ${tab('media', 'Media')} ${tab('forks', '🧬 Forks')}</div>`;
}

export function renderForksPanel() {
  const el = document.getElementById('forks-panel');
  if (!el) return;
  if (state.nav !== 'forks') {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = `
    <div class="forks-controls">
      <label class="sr-only" for="lineage-input">Parent transaction id</label>
      <input type="text" id="lineage-input" class="lineage-input" placeholder="Parent post tx id (not the seed manifest)…" value="${escapeHtml(
        state.forksLineageDraft != null ? state.forksLineageDraft : state.forksLineageRoot || ''
      )}" />
      <button type="button" id="lineage-load-btn" class="btn-secondary">Load forks</button>
    </div>
    <p class="fork-seed-meta">Seed lineage: <code>${FORK_OF_SEED}</code></p>
  `;
}

export function renderFeed() {
  const list = document.getElementById('feed-list');
  const empty = document.getElementById('feed-empty');
  if (!list) return;

  if (state.nav === 'notifications' || state.nav === 'settings') {
    list.innerHTML =
      state.nav === 'notifications'
        ? '<p class="placeholder-card">No notifications yet.</p>'
        : '<p class="placeholder-card">Theme: moon/sun at the bottom of the sidebar. Following: follow from posts or Suggested, manage in Settings.</p>';
    if (empty) empty.classList.add('hidden');
    return;
  }

  if (state.nav === 'profile' && !state.walletAddress) {
    list.innerHTML = '<p class="placeholder-card">Connect your wallet to see profile content.</p>';
    if (empty) empty.classList.add('hidden');
    return;
  }

  const displayPosts = postsForDisplay();
  const liked = getLikedSet();

  if (displayPosts.length === 0) {
    list.innerHTML = '';
    if (empty) {
      empty.classList.remove('hidden');
      empty.textContent =
        state.nav === 'home' && state.feedTab === 'following'
          ? 'Follow people from posts or Who to follow. Connect a wallet so follows are also stored on Arweave.'
          : state.nav === 'profile' && state.profileTab === 'media'
            ? 'No media posts in this protocol version.'
            : 'No posts found for this view.';
    }
    return;
  }

  if (empty) empty.classList.add('hidden');

  const postOpts = (p) => ({
    liked: liked.has(p.id),
    following: isFollowing(p.actorAddress),
    showFollowBtn: !state.walletAddress || p.actorAddress !== state.walletAddress
  });

  const threaded = nestPostsIntoThreads(displayPosts);
  list.innerHTML = threaded
    .map(({ threadKey, rootPost, replies }) => {
      let block = '<div class="post-thread-group">';
      if (rootPost) {
        block += postCardHtml(rootPost, postOpts(rootPost));
        if (state.replyingTo?.id === rootPost.id) block += inlineReplyComposerHtml();
      } else if (replies.length) {
        block += `<div class="post-thread-orphan"><p class="post-thread-orphan-label">Replies in thread <span class="mono">${escapeHtml(shortAddress(threadKey))}</span></p>`;
      }
      for (const r of replies) {
        block += '<div class="post-reply-nest">';
        block += postCardHtml(r, postOpts(r));
        if (state.replyingTo?.id === r.id) block += inlineReplyComposerHtml();
        block += '</div>';
      }
      if (!rootPost && replies.length) block += '</div>';
      block += '</div>';
      return block;
    })
    .join('');
  applyPostAvatars(list);
  if (state.replyingTo) {
    restoreComposerDraftFromState();
  }
}

export function renderRightPanel() {
  const el = document.getElementById('right-inner');
  if (!el) return;

  const trending = ['#permaweb', '#arweave', '#PublicSquare', '#ChronoWire'];
  const actors = [...new Set(state.posts.map((p) => p.actorAddress))].slice(0, 8);
  const followCount = effectiveFollowingAddresses().length;

  el.innerHTML = `
    <div class="rp-section">
      <h3 class="rp-title">Trending</h3>
      <ul class="rp-list">
        ${trending.map((t) => `<li><a href="#" class="rp-link" data-trend="${escapeHtml(t)}">${escapeHtml(t)}</a></li>`).join('')}
      </ul>
    </div>
    <div class="rp-section">
      <h3 class="rp-title">Who to follow</h3>
      <p class="rp-muted rp-follow-hint">With a connected wallet, Follow is written to Arweave. Without a wallet, follows stay on this device only.</p>
      <ul class="rp-list">
        ${actors.length ? actors.map((a) => {
          const following = isFollowing(a);
          return `
          <li class="rp-user">
            <img class="rp-av" src="${avatarDataUrlForAddress(a)}" alt="" width="32" height="32" />
            <span class="rp-user-label">${escapeHtml(shortAddress(a))}</span>
            <button type="button" class="btn-follow ${following ? 'is-following' : ''}" data-follow-toggle data-address="${escapeHtml(a)}" aria-pressed="${following}">${following ? 'Following' : 'Follow'}</button>
          </li>`;
        }).join('')
          : '<li class="rp-muted">Load the feed to see wallets.</li>'}
      </ul>
      ${followCount > 0 ? `<p class="rp-muted rp-following-count">Following <strong>${followCount}</strong> — edit in Settings.</p>` : ''}
    </div>
    <div class="rp-section rp-ai">
      <h3 class="rp-title">🧠 AI insights</h3>
      <p class="rp-muted">Placeholder for on-chain or indexer-driven summaries.</p>
    </div>
  `;
}

export function renderStatus() {
  const el = document.getElementById('status');
  if (!el) return;
  el.textContent = state.statusMessage;
  el.classList.remove('ok', 'error');
  if (state.statusType === 'ok') el.classList.add('ok');
  if (state.statusType === 'error') el.classList.add('error');
}

export function renderProfileHeader() {
  const el = document.getElementById('profile-header');
  if (!el) return;
  if (state.nav !== 'profile') {
    el.innerHTML = '';
    return;
  }
  if (!state.walletAddress) {
    el.innerHTML = '';
    return;
  }
  const bio = (() => {
    try {
      return localStorage.getItem('public-square-bio') || '';
    } catch {
      return '';
    }
  })();
  el.innerHTML = `
    <div class="profile-banner"></div>
    <div class="profile-info">
      <img class="profile-avatar" id="profile-avatar" src="${avatarDataUrlForAddress(state.walletAddress)}" alt="" width="72" height="72" />
      <div>
        <div class="profile-name">${escapeHtml(shortAddress(state.walletAddress))}</div>
        <div class="profile-wallet mono">${escapeHtml(state.walletAddress)}</div>
        <p class="profile-bio">${escapeHtml(bio) || 'No bio yet — set one in Settings.'}</p>
      </div>
    </div>
  `;
}

export function renderSettingsForm() {
  const slot = document.getElementById('settings-slot');
  if (!slot) return;
  if (state.nav !== 'settings') {
    slot.innerHTML = '';
    return;
  }
  const bio = (() => {
    try {
      return localStorage.getItem('public-square-bio') || '';
    } catch {
      return '';
    }
  })();
  const following = effectiveFollowingAddresses();
  slot.innerHTML = `
    <div class="settings-card">
      <label for="bio-input">Bio (local only)</label>
      <textarea id="bio-input" rows="3" maxlength="160">${escapeHtml(bio)}</textarea>
      <button type="button" id="save-bio-btn" class="btn-primary">Save bio</button>
    </div>
    <div class="settings-card settings-following-card">
      <h3 class="settings-card-title">Following</h3>
      <p class="settings-hint">Follow merges on-chain Follow transactions (this app) with local follows. Unfollow hides someone in this browser even if a Follow tx exists on-chain.</p>
      ${
        following.length === 0
          ? '<p class="rp-muted">You are not following anyone yet. Use <strong>Follow</strong> on posts or under Who to follow.</p>'
          : `<ul class="following-settings-list">
        ${following
          .map(
            (addr) => `<li class="following-settings-row">
            <span class="mono following-settings-addr" title="${escapeHtml(addr)}">${escapeHtml(shortAddress(addr))}</span>
            <button type="button" class="btn-follow btn-follow-unfollow" data-follow-toggle data-address="${escapeHtml(addr)}">Unfollow</button>
          </li>`
          )
          .join('')}
      </ul>`
      }
    </div>
  `;
}

export function renderApp() {
  state.theme = getThemePreference();
  document.documentElement.setAttribute('data-theme', state.theme === 'dark' ? 'dark' : 'light');

  renderSidebar();
  renderTopBar();
  renderFeedTitle();
  renderFeedTabs();
  renderProfileTabs();
  renderProfileHeader();
  renderForksPanel();
  renderComposer();
  renderSettingsForm();
  renderFeed();
  renderRightPanel();
  renderStatus();
}
