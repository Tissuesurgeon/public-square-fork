export function toTagMap(tags) {
  const map = new Map();
  for (const tag of tags || []) {
    map.set(tag.name, tag.value);
  }
  return map;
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
    context: payload.context || tags.get('Context') || node.id,
    forkOf: payload.forkOf || tags.get('Fork-Of') || ''
  };
}
