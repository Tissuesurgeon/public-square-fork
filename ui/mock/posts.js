/** Optional mock posts for empty-state UI testing. Set localStorage public-square-use-mock=1 */
export const MOCK_POSTS = [
  {
    id: 'mock-1',
    actorAddress: 'mock1111111111111111111111111111111',
    content: 'Welcome to the **permaweb** public square. This is mock data.',
    timestamp: Math.floor(Date.now() / 1000) - 3600,
    inReplyTo: '',
    context: 'mock-1',
    forkOf: '',
    attachments: []
  },
  {
    id: 'mock-reply-1',
    actorAddress: 'mock2222222222222222222222222222222',
    content: 'Nested replies appear under the root post in the feed.',
    timestamp: Math.floor(Date.now() / 1000) - 3500,
    inReplyTo: 'mock-1',
    context: 'mock-1',
    forkOf: '',
    attachments: []
  },
  {
    id: 'mock-2',
    actorAddress: 'mock2222222222222222222222222222222',
    content: 'Fork the seed and ship your own UI.',
    timestamp: Math.floor(Date.now() / 1000) - 7200,
    inReplyTo: '',
    context: 'mock-2',
    forkOf: '',
    attachments: []
  }
];
