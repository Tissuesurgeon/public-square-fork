import { APP_NAME, APP_VERSION, ARWEAVE_GATEWAY } from './constants.js';
import { ensureWalletPermissions, getWalletApi } from './utils/wallet.js';
import { verifyArweaveTx } from './graphql.js';

let arweaveClientPromise = null;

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

const txFallbackRecovery = 'Retry with a connected wallet that supports dispatching or signing.';

async function signAndDispatchTransaction(arweave, wallet, transaction) {
  if (typeof wallet.dispatch === 'function') {
    const dispatchResult = await wallet.dispatch(transaction);
    return dispatchResult?.id || transaction.id;
  }
  if (typeof wallet.sign === 'function') {
    await wallet.sign(transaction);
    const txId = transaction.id;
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
        recovery: 'Retry publish in a few seconds. If it persists, switch gateways and retry.'
      };
    }
    return txId;
  }
  throw {
    code: 'WALLET_METHOD_UNAVAILABLE',
    message: 'Wallet does not support signing or dispatching transactions.',
    recovery: txFallbackRecovery
  };
}

/**
 * Upload binary data as its own transaction; returns tx id.
 * @param {Uint8Array} data
 * @param {string} contentType
 */
export async function uploadMediaTransaction(data, contentType) {
  const wallet = await getWalletApi();
  await ensureWalletPermissions(wallet);
  const arweave = await getArweaveClient();
  const transaction = await arweave.createTransaction({ data });
  transaction.addTag('Content-Type', contentType);
  transaction.addTag('App-Name', APP_NAME);
  transaction.addTag('App-Version', APP_VERSION);
  const txId = await signAndDispatchTransaction(arweave, wallet, transaction);
  if (!txId) {
    throw {
      code: 'ARWEAVE_TX_ID_MISSING',
      message: 'Media upload did not return a transaction id.',
      recovery: txFallbackRecovery
    };
  }
  return txId;
}

function getReplyMeta(replyingTo) {
  if (!replyingTo) {
    return { inReplyTo: '', context: '' };
  }
  return {
    inReplyTo: replyingTo.id,
    context: replyingTo.context || replyingTo.id
  };
}

/**
 * Publish ActivityPub-style Follow (indexed like Notes under same App-Name).
 * @param {{ walletAddress: string, targetAddress: string }} opts
 */
export async function publishFollow({ walletAddress, targetAddress }) {
  if (!walletAddress || !targetAddress || targetAddress === walletAddress) {
    throw new Error('Invalid follow target.');
  }

  const wallet = await getWalletApi();
  await ensureWalletPermissions(wallet);

  const payload = {
    type: 'Follow',
    actor: `arweave:${walletAddress}`,
    object: `arweave:${targetAddress}`,
    published: new Date().toISOString(),
    to: ['https://www.w3.org/ns/activitystreams#Public']
  };

  const arweave = await getArweaveClient();
  const transaction = await arweave.createTransaction({ data: JSON.stringify(payload) });

  transaction.addTag('Content-Type', 'application/activity+json');
  transaction.addTag('App-Name', APP_NAME);
  transaction.addTag('App-Version', APP_VERSION);
  transaction.addTag('Type', 'activity');
  transaction.addTag('Activity-Type', 'Follow');
  transaction.addTag('Actor', walletAddress);
  transaction.addTag('Follow-Target', targetAddress);
  transaction.addTag('Visibility', 'public');
  transaction.addTag('Unix-Time', String(Math.floor(Date.now() / 1000)));

  const txId = await signAndDispatchTransaction(arweave, wallet, transaction);
  if (!txId) {
    throw {
      code: 'ARWEAVE_TX_ID_MISSING',
      message: 'Follow transaction did not return an ID.',
      recovery: txFallbackRecovery
    };
  }

  const verification = await verifyArweaveTx(ARWEAVE_GATEWAY, txId);
  return { id: txId, verification };
}

/**
 * Publish a Note compatible with ChronoWire Public Square.
 * @param {object} opts
 * @param {string} opts.walletAddress
 * @param {string} opts.content
 * @param {Array<{ data: Uint8Array, contentType: string }>} [opts.attachments]
 * @param {object|null} opts.replyingTo
 * @param {object|null} opts.forkingFrom
 */
export async function publishPost({ walletAddress, content, attachments = [], replyingTo, forkingFrom }) {
  if (!walletAddress) {
    throw new Error('Connect a wallet before publishing.');
  }

  const text = (content || '').trim();
  if (!text && (!attachments || attachments.length === 0)) {
    throw new Error('Add text or attach a photo/video.');
  }
  if (text.length > 500) {
    throw new Error('Post exceeds 500 characters.');
  }

  const wallet = await getWalletApi();
  await ensureWalletPermissions(wallet);

  const { inReplyTo, context } = getReplyMeta(replyingTo);
  const forkOfId = forkingFrom?.id || '';

  const uploadedMeta = [];
  for (const file of attachments) {
    const { data, contentType } = file;
    if (!(data instanceof Uint8Array) || !contentType) continue;
    const id = await uploadMediaTransaction(data, contentType);
    uploadedMeta.push({ id, mediaType: contentType });
  }

  const payload = {
    type: 'Note',
    actor: `arweave:${walletAddress}`,
    published: new Date().toISOString(),
    content: text,
    to: ['https://www.w3.org/ns/activitystreams#Public']
  };

  if (uploadedMeta.length) {
    payload.attachments = uploadedMeta;
  }

  if (inReplyTo) payload.inReplyTo = inReplyTo;
  if (context) payload.context = context;
  if (forkOfId) payload.forkOf = forkOfId;

  const arweave = await getArweaveClient();
  const transaction = await arweave.createTransaction({ data: JSON.stringify(payload) });

  transaction.addTag('Content-Type', 'application/activity+json');
  transaction.addTag('App-Name', APP_NAME);
  transaction.addTag('App-Version', APP_VERSION);
  transaction.addTag('Type', 'activity');
  transaction.addTag('Activity-Type', 'Note');
  transaction.addTag('Actor', walletAddress);
  transaction.addTag('Visibility', 'public');
  transaction.addTag('Unix-Time', String(Math.floor(Date.now() / 1000)));

  if (uploadedMeta.length) {
    transaction.addTag('Has-Attachments', 'true');
  }

  if (inReplyTo) transaction.addTag('In-Reply-To', inReplyTo);
  if (context) transaction.addTag('Context', context);
  if (forkOfId) transaction.addTag('Fork-Of', forkOfId);

  const txId = await signAndDispatchTransaction(arweave, wallet, transaction);

  if (!txId) {
    throw {
      code: 'ARWEAVE_TX_ID_MISSING',
      message: 'Transaction was submitted without a returned ID.',
      recovery: txFallbackRecovery
    };
  }

  const verification = await verifyArweaveTx(ARWEAVE_GATEWAY, txId);

  return {
    id: txId,
    actorAddress: walletAddress,
    content: text,
    timestamp: Math.floor(Date.now() / 1000),
    inReplyTo,
    context: context || txId,
    forkOf: forkOfId,
    attachments: uploadedMeta,
    verification
  };
}
