export function toTagMap(tags) {
  const map = new Map();
  for (const tag of tags || []) {
    map.set(tag.name, tag.value);
  }
  return map;
}

const TXID_RE = /^[a-zA-Z0-9_-]{43}$/;

function normalizeAttachments(payload) {
  const out = [];
  const push = (id, mediaType) => {
    if (typeof id !== 'string' || !TXID_RE.test(id)) return;
    if (typeof mediaType !== 'string' || !mediaType.trim()) return;
    const mt = mediaType.trim().toLowerCase();
    if (!mt.startsWith('image/') && !mt.startsWith('video/')) return;
    out.push({ id, mediaType: mediaType.trim() });
  };

  if (Array.isArray(payload.attachments)) {
    for (const a of payload.attachments) {
      if (a && typeof a === 'object') push(a.id, a.mediaType);
    }
  }

  if (Array.isArray(payload.attachment)) {
    for (const a of payload.attachment) {
      if (!a || typeof a !== 'object') continue;
      const url = typeof a.url === 'string' ? a.url : '';
      const m = typeof a.mediaType === 'string' ? a.mediaType : '';
      const idMatch = url.match(/arweave\.net\/(?:raw\/)?([a-zA-Z0-9_-]{43})/i) || url.match(/^([a-zA-Z0-9_-]{43})$/);
      if (idMatch) push(idMatch[1], m);
    }
  }

  return out;
}

export function parsePostPayload(node, payloadText) {
  let payload;
  try {
    payload = JSON.parse(payloadText);
  } catch {
    return null;
  }

  const tags = toTagMap(node.tags);
  const actorFromPayload = typeof payload.actor === 'string' ? payload.actor.replace(/^arweave:/, '') : '';
  const actorAddress = actorFromPayload || tags.get('Actor') || node.owner?.address || 'unknown';

  let content = '';
  if (typeof payload.content === 'string') {
    content = payload.content.trim();
  } else if (typeof payload.object === 'string') {
    content = payload.object.trim();
  } else if (payload.object && typeof payload.object.content === 'string') {
    content = payload.object.content.trim();
  }

  const attachments = normalizeAttachments(payload);

  if (!content && attachments.length === 0) {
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
    context: payload.context || tags.get('Context') || node.id,
    forkOf: payload.forkOf || tags.get('Fork-Of') || '',
    attachments
  };
}
