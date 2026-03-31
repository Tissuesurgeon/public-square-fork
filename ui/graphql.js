import { FEED_APP_NAMES, GRAPHQL_URL } from './constants.js';

export async function queryGraphQL(query, variables) {
  const response = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables })
  });

  if (!response.ok) {
    throw new Error(`GraphQL request failed with ${response.status}.`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(payload.errors[0].message || 'GraphQL error');
  }

  return payload.data;
}

export async function fetchTransactionData(gateway, txId) {
  const base = gateway.replace(/\/+$/, '');
  // Prefer /raw/ — fast JSON body; bare /{id} often redirects through slow per-tx CDN hosts.
  let response = await fetch(`${base}/raw/${txId}`, { cache: 'no-store' });
  if (!response.ok) {
    response = await fetch(`${base}/${txId}`, { cache: 'no-store' });
  }
  if (!response.ok) {
    throw new Error(`Unable to fetch transaction data ${txId}.`);
  }
  return response.text();
}

export async function verifyArweaveTx(gateway, txId) {
  const base = gateway.replace(/\/+$/, '');
  const response = await fetch(`${base}/${txId}`, { method: 'HEAD', cache: 'no-store' });
  return { ok: response.ok, status: response.status };
}

export function resolveFeedAppNames() {
  const extra =
    typeof globalThis !== 'undefined' && Array.isArray(globalThis.__FEED_APP_NAMES_EXTRA__)
      ? globalThis.__FEED_APP_NAMES_EXTRA__.filter((x) => typeof x === 'string' && x.trim())
      : [];
  return [...new Set([...FEED_APP_NAMES, ...extra])];
}

export function baseTags() {
  const appNames = resolveFeedAppNames();
  return [
    { name: 'App-Name', values: appNames },
    { name: 'Type', values: ['activity'] },
    { name: 'Activity-Type', values: ['Note'] }
  ];
}

/** GraphQL tag filter for on-chain Follow activities by follower wallet. */
export function followQueryTags(actorAddress) {
  const appNames = resolveFeedAppNames();
  return [
    { name: 'App-Name', values: appNames },
    { name: 'Type', values: ['activity'] },
    { name: 'Activity-Type', values: ['Follow'] },
    { name: 'Actor', values: [actorAddress] }
  ];
}

/**
 * Fork lineage feed: same activity shape as notes but no App-Name filter so forks from any
 * compatible client still appear in GraphQL results.
 */
export function forkLineageQueryTags(lineageRootTxId) {
  return [
    { name: 'Type', values: ['activity'] },
    { name: 'Activity-Type', values: ['Note'] },
    { name: 'Fork-Of', values: [lineageRootTxId] }
  ];
}

export function cloneTagFilters(tags) {
  return tags.map((tag) => ({
    name: tag.name,
    values: Array.isArray(tag.values) ? [...tag.values] : [tag.values]
  }));
}

export function getFeedQuery() {
  return `
    query Feed($first: Int!, $after: String, $tags: [TagFilter!]) {
      transactions(first: $first, after: $after, sort: HEIGHT_DESC, tags: $tags) {
        pageInfo {
          hasNextPage
        }
        edges {
          cursor
          node {
            id
            owner {
              address
            }
            block {
              timestamp
              height
            }
            tags {
              name
              value
            }
          }
        }
      }
    }
  `;
}

export function getByIdQuery() {
  return `
    query ById($ids: [ID!]) {
      transactions(ids: $ids) {
        edges {
          node {
            id
            owner {
              address
            }
            block {
              timestamp
            }
            tags {
              name
              value
            }
          }
        }
      }
    }
  `;
}

export function escapeGraphQLString(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function formatFeedIntegrationQuery(variables) {
  const { first, after, tags } = variables;
  const lines = [];
  lines.push('query Feed {');
  lines.push('  transactions(');
  lines.push(`    first: ${first},`);
  if (after) {
    lines.push(`    after: "${escapeGraphQLString(after)}",`);
  }
  lines.push('    sort: HEIGHT_DESC,');
  lines.push('    tags: [');
  tags.forEach((tag, index) => {
    const values = tag.values.map((v) => `"${escapeGraphQLString(v)}"`).join(', ');
    lines.push('      {');
    lines.push(`        name: "${escapeGraphQLString(tag.name)}",`);
    lines.push(`        values: [${values}]`);
    lines.push(`      }${index < tags.length - 1 ? ',' : ''}`);
  });
  lines.push('    ]');
  lines.push('  ) {');
  lines.push('    pageInfo { hasNextPage }');
  lines.push('    edges { cursor node { id owner { address } block { timestamp height } tags { name value } } }');
  lines.push('  }');
  lines.push('}');
  return lines.join('\n');
}
