import './process';
import '../../server.ts';
import { handleApi } from './shims';

const realFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!raw.startsWith('/api/')) return realFetch(input, init);
  return handleApi(new URL(raw, 'http://local'), (init?.method ?? 'GET').toUpperCase(), init?.body as string | undefined);
};

void import('../main');
