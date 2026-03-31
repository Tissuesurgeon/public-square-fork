/**
 * Hash routing: #/, #/explore, #/notifications, #/profile, #/forks, #/forks/<txId>, #/settings
 */
export function parseRoute() {
  const hash = globalThis.location.hash || '#/';
  const raw = hash.replace(/^#/, '') || '/';
  const parts = raw.split('/').filter(Boolean);
  const page = parts[0] || 'home';
  /** Prefer explicit /forks/<id> match so the parent tx id is never dropped if path parsing differs. */
  const forkMatch = hash.match(/#\/forks\/([^/?#]+)/);
  const param = forkMatch ? forkMatch[1] : parts[1] || null;

  const navMap = {
    home: 'home',
    explore: 'explore',
    notifications: 'notifications',
    profile: 'profile',
    forks: 'forks',
    settings: 'settings'
  };

  const nav = navMap[page] || 'home';
  return { page, nav, param };
}

export function setHash(path) {
  const p = path.startsWith('#') ? path : `#${path.startsWith('/') ? '' : '/'}${path}`;
  globalThis.location.hash = p.startsWith('#/') ? p : `#/${path.replace(/^\//, '')}`;
}
