import { PERMISSIONS, WALLET_CONNECT_NAME } from '../constants.js';

export function shortAddress(address) {
  if (!address) return 'Unknown';
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

/**
 * Deterministic gradient avatar from address (SVG data URL).
 */
export function avatarDataUrlForAddress(address) {
  if (!address) {
    return 'data:image/svg+xml,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect fill="#ccc" width="64" height="64"/></svg>'
    );
  }
  let h = 0;
  for (let i = 0; i < address.length; i += 1) {
    h = (h * 31 + address.charCodeAt(i)) >>> 0;
  }
  const c1 = `hsl(${h % 360} 70% 45%)`;
  const c2 = `hsl(${(h * 7) % 360} 65% 35%)`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>
    </linearGradient></defs>
    <rect width="64" height="64" fill="url(#g)"/>
    <text x="32" y="38" text-anchor="middle" fill="white" font-size="20" font-family="system-ui,sans-serif">${shortAddress(address).slice(0, 2)}</text>
  </svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export async function getWalletApi() {
  if (globalThis.arweaveWallet) {
    return globalThis.arweaveWallet;
  }

  await new Promise((resolve, reject) => {
    const timeout = globalThis.setTimeout(() => {
      globalThis.removeEventListener('arweaveWalletLoaded', onLoaded);
      reject(new Error('ArConnect/Wander not detected. Install and unlock a wallet extension.'));
    }, 8000);

    function onLoaded() {
      globalThis.clearTimeout(timeout);
      resolve();
    }

    globalThis.addEventListener('arweaveWalletLoaded', onLoaded, { once: true });
  });

  if (!globalThis.arweaveWallet) {
    throw new Error('Wallet provider was not injected into this page.');
  }

  return globalThis.arweaveWallet;
}

export async function ensureWalletPermissions(wallet) {
  let currentPermissions = [];
  if (typeof wallet.getPermissions === 'function') {
    try {
      currentPermissions = await wallet.getPermissions();
    } catch {
      currentPermissions = [];
    }
  }
  const missing = PERMISSIONS.filter((p) => !currentPermissions.includes(p));
  if (missing.length > 0) {
    await wallet.connect(PERMISSIONS, { name: WALLET_CONNECT_NAME });
  }
}
