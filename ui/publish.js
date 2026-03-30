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
 * Publish a Note compatible with ChronoWire Public Square.
 * @param {object} opts
 * @param {string} opts.walletAddress
 * @param {string} opts.content
 * @param {object|null} opts.replyingTo
 * @param {object|null} opts.forkingFrom - post to fork (adds forkOf + Fork-Of tag)
 */
export async function publishPost({ walletAddress, content, replyingTo, forkingFrom }) {
  if (!walletAddress) {
    throw new Error('Connect a wallet before publishing.');
  }

  const wallet = await getWalletApi();
  await ensureWalletPermissions(wallet);

  const { inReplyTo, context } = getReplyMeta(replyingTo);
  const forkOfId = forkingFrom?.id || '';

  const payload = {
    type: 'Note',
    actor: `arweave:${walletAddress}`,
    published: new Date().toISOString(),
    content,
    to: ['https://www.w3.org/ns/activitystreams#Public']
  };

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

  if (inReplyTo) transaction.addTag('In-Reply-To', inReplyTo);
  if (context) transaction.addTag('Context', context);
  if (forkOfId) transaction.addTag('Fork-Of', forkOfId);

  const txFallbackRecovery = 'Retry publish with a connected wallet that supports dispatching or signing.';

  let txId = '';
  if (typeof wallet.dispatch === 'function') {
    const dispatchResult = await wallet.dispatch(transaction);
    txId = dispatchResult?.id || transaction.id;
  } else if (typeof wallet.sign === 'function') {
    await wallet.sign(transaction);
    txId = transaction.id;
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
        recovery: 'Retry publish in a few seconds. If it persists, switch networks/gateways and retry.'
      };
    }
  } else {
    throw {
      code: 'WALLET_METHOD_UNAVAILABLE',
      message: 'Wallet does not support signing or dispatching transactions.',
      recovery: txFallbackRecovery
    };
  }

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
    content,
    timestamp: Math.floor(Date.now() / 1000),
    inReplyTo,
    context: context || txId,
    forkOf: forkOfId,
    verification
  };
}
