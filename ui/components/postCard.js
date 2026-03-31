import { renderMarkdown } from '../markdown.js';
import { avatarDataUrlForAddress, shortAddress } from '../utils/wallet.js';
import { ARWEAVE_GATEWAY } from '../constants.js';

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatDate(timestamp) {
  if (!timestamp) return 'Unconfirmed';
  return new Date(timestamp * 1000).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function postAttachmentsHtml(post) {
  const attachments = post.attachments || [];
  if (!attachments.length) return '';
  const base = ARWEAVE_GATEWAY.replace(/\/+$/, '');
  const parts = attachments.map((a) => {
    const url = `${base}/raw/${escapeHtml(a.id)}`;
    const isVideo = (a.mediaType || '').toLowerCase().startsWith('video/');
    if (isVideo) {
      return `<video class="post-media-video" controls playsinline preload="metadata" src="${url}"></video>`;
    }
    return `<img class="post-media-img" src="${url}" alt="" loading="lazy" decoding="async" />`;
  });
  return `<div class="post-media">${parts.join('')}</div>`;
}

/**
 * @param {object} post
 * @param {{ liked?: boolean, following?: boolean, showFollowBtn?: boolean }} opts
 */
export function postCardHtml(post, opts = {}) {
  const liked = opts.liked ?? false;
  const following = opts.following ?? false;
  const showFollowBtn = opts.showFollowBtn ?? true;
  const safeTx = escapeHtml(post.id);
  const actor = escapeHtml(shortAddress(post.actorAddress));
  const fullWallet = escapeHtml(post.actorAddress);
  const addrAttr = escapeHtml(post.actorAddress);
  const forkRoot = escapeHtml(post.forkOf);
  const forkBadge = post.forkOf
    ? `<span class="post-fork-meta">🧬 fork of <button type="button" class="linkish" data-action="lineage" data-lineage-root="${forkRoot}">${escapeHtml(shortAddress(post.forkOf))}</button></span>`
    : '';

  const followBtn = showFollowBtn
    ? `<button type="button" class="btn-follow post-follow-btn ${following ? 'is-following' : ''}" data-follow-toggle data-address="${addrAttr}" aria-pressed="${following}">${following ? 'Following' : 'Follow'}</button>`
    : '';

  return `
    <article class="post-card" data-post-id="${safeTx}" tabindex="0">
      <div class="post-card-inner">
        <img class="post-avatar" src="" alt="" data-addr="${addrAttr}" width="40" height="40" />
        <div class="post-body">
          <div class="post-header">
            <div class="post-header-text">
              <span class="post-name">${actor}</span>
              <span class="post-handle" title="${fullWallet}">${fullWallet.slice(0, 8)}…</span>
              <span class="post-dot">·</span>
              <time class="post-time">${escapeHtml(formatDate(post.timestamp))}</time>
            </div>
            ${followBtn}
          </div>
          <div class="post-content">${post.content ? renderMarkdown(post.content) : ''}</div>
          ${postAttachmentsHtml(post)}
          ${forkBadge ? `<div class="post-fork-row">${forkBadge}</div>` : ''}
          <div class="post-actions">
            <button type="button" class="post-action ${liked ? 'active' : ''}" data-action="like" data-post-id="${safeTx}" aria-pressed="${liked}">♥ Like</button>
            <button type="button" class="post-action" data-action="reply" data-post-id="${safeTx}">Reply</button>
            <button type="button" class="post-action" data-action="thread" data-post-id="${safeTx}">Thread</button>
            <button type="button" class="post-action" data-action="share" data-post-id="${safeTx}">Share</button>
            <button type="button" class="post-action post-action-fork" data-action="fork" data-post-id="${safeTx}">🧬 Fork</button>
          </div>
        </div>
      </div>
    </article>
  `;
}

export function applyPostAvatars(container) {
  if (!container) return;
  container.querySelectorAll('img.post-avatar[data-addr]').forEach((img) => {
    const addr = img.getAttribute('data-addr');
    img.src = avatarDataUrlForAddress(addr);
    img.alt = shortAddress(addr);
  });
}

export function shareUrlForPost(postId) {
  return `${ARWEAVE_GATEWAY.replace(/\/+$/, '')}/${postId}`;
}
