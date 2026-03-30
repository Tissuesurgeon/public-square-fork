import { state } from './state.js';
import { postCardHtml, applyPostAvatars, escapeHtml } from './components/postCard.js';
import { shortAddress, avatarDataUrlForAddress } from './utils/wallet.js';
import { filterPostsByFollowing } from './feed.js';
import { formatFeedIntegrationQuery } from './graphql.js';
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
    <div class="sidebar-toolbar" role="toolbar" aria-label="Theme">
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
  wrap.classList.remove('hidden');

  let ctx = '';
  if (state.replyingTo) {
    const preview = state.replyingTo.content.replace(/\s+/g, ' ').slice(0, 80);
    ctx = `
      <div class="reply-context" id="reply-context">
        <span>Replying to ${escapeHtml(shortAddress(state.replyingTo.actorAddress))}: ${escapeHtml(preview)}</span>
        <button type="button" id="clear-reply-btn" class="text-btn">Clear</button>
      </div>`;
  }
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
      <textarea id="post-content" maxlength="500" rows="3" placeholder="What's happening?"></textarea>
      <div class="composer-toolbar">
        <label class="image-upload-placeholder" title="Image upload coming soon">
          <input type="file" accept="image/*" disabled />
          <span>🖼</span>
        </label>
        <div class="composer-actions">
          <span id="composer-count" class="char-count">${len} / 500</span>
          <button type="submit" id="publish-btn" class="btn-primary" ${state.publishing ? 'disabled' : ''}>${state.publishing ? 'Posting…' : 'Post'}</button>
        </div>
      </div>
    </form>
  `;

  const ta = document.getElementById('post-content');
  if (ta && state._composerValue != null) {
    ta.value = state._composerValue;
  }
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

  el.innerHTML = `
    <div class="feed-tabs-inner" role="tablist">
      ${tab('foryou', 'For You')}
      ${tab('following', 'Following')}
      ${tab('latest', 'Latest')}
      ${threadTab}
    </div>
    <div class="feed-toolbar-actions">
      ${state.mode === 'thread' ? '<button type="button" class="text-btn" id="exit-thread-btn">← Home</button>' : ''}
      <button type="button" class="text-btn" id="refresh-btn" ${state.loadingFeed ? 'disabled' : ''}>Refresh</button>
      <button type="button" class="text-btn" id="load-more-btn" ${state.loadingFeed || !state.hasMore ? 'disabled' : ''}>Load more</button>
      <button type="button" class="text-btn" id="feed-query-toggle">GraphQL</button>
    </div>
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
        cap.textContent = 'Posts from wallets you follow (stored locally).';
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
    if (cap) cap.textContent = 'Theme and local preferences.';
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
      <input type="text" id="lineage-input" class="lineage-input" placeholder="Parent tx id for lineage…" value="${escapeHtml(state.forksLineageRoot || '')}" />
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
        : '<p class="placeholder-card">Use the moon/sun toggle for theme. Following list is edited from the right panel.</p>';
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
          ? 'Follow wallets from the right panel to see them here.'
          : state.nav === 'profile' && state.profileTab === 'media'
            ? 'No media posts in this protocol version.'
            : 'No posts found for this view.';
    }
    return;
  }

  if (empty) empty.classList.add('hidden');
  list.innerHTML = displayPosts.map((p) => postCardHtml(p, { liked: liked.has(p.id) })).join('');
  applyPostAvatars(list);
}

export function renderRightPanel() {
  const el = document.getElementById('right-inner');
  if (!el) return;

  const trending = ['#permaweb', '#arweave', '#PublicSquare', '#ChronoWire'];
  const actors = [...new Set(state.posts.map((p) => p.actorAddress))].slice(0, 5);

  el.innerHTML = `
    <div class="rp-section">
      <h3 class="rp-title">Trending</h3>
      <ul class="rp-list">
        ${trending.map((t) => `<li><a href="#" class="rp-link" data-trend="${escapeHtml(t)}">${escapeHtml(t)}</a></li>`).join('')}
      </ul>
    </div>
    <div class="rp-section">
      <h3 class="rp-title">Suggested</h3>
      <ul class="rp-list">
        ${actors.length ? actors.map((a) => `
          <li class="rp-user">
            <img class="rp-av" src="${avatarDataUrlForAddress(a)}" alt="" width="32" height="32" />
            <span>${escapeHtml(shortAddress(a))}</span>
            <button type="button" class="btn-follow" data-follow="${escapeHtml(a)}">Follow</button>
          </li>`).join('')
          : '<li class="rp-muted">Load the feed to see wallets.</li>'}
      </ul>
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
  slot.innerHTML = `
    <div class="settings-card">
      <label for="bio-input">Bio (local only)</label>
      <textarea id="bio-input" rows="3" maxlength="160">${escapeHtml(bio)}</textarea>
      <button type="button" id="save-bio-btn" class="btn-primary">Save bio</button>
    </div>
  `;
}

export function renderFeedQueryModal() {
  const modal = document.getElementById('feed-query-modal');
  const code = document.getElementById('feed-query-code');
  if (!modal || !code) return;
  if (state.feedQueryVariables) {
    code.textContent = formatFeedIntegrationQuery(state.feedQueryVariables);
  }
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
