/**
 * Browser stand-ins for the Node modules server.ts touches, so the unmodified backend can run inside the page
 * for the static (no-server) build. Live multiplayer rooms genuinely need Node and are not emulated.
 */
type Handler = (req: Req, res: Res) => unknown;
interface Req { body: unknown; params: Record<string, string>; query: Record<string, string>; path: string }
interface Res { status: (c: number) => Res; json: (b: unknown) => void; sendFile: () => void }

const routes: Array<{ method: string; re: RegExp; keys: string[]; handler: Handler }> = [];
const add = (method: string) => (route: string, handler: Handler) => {
  const keys: string[] = [];
  const re = new RegExp(`^${route.replace(/:(\w+)/g, (_m, k) => (keys.push(k), '([^/]+)'))}$`);
  routes.push({ method, re, keys, handler });
};

export default Object.assign(() => ({ use() {}, get: add('GET'), post: add('POST') }), {
  json: () => null,
  static: () => null,
});

export async function handleApi(url: URL, method: string, rawBody?: string): Promise<Response> {
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (url.pathname.startsWith('/api/rooms')) {
    return reply(400, { ok: false, error: 'Live multiplayer rooms need the Node server (bun run dev). This hosted build supports solo, bots and hotseat.' });
  }
  for (const r of routes) {
    const m = r.method === method && r.re.exec(url.pathname);
    if (!m) continue;
    let status = 200;
    let done: (v: Response) => void;
    const out = new Promise<Response>((resolve) => (done = resolve));
    const res: Res = {
      status: (c) => ((status = c), res),
      json: (b) => done(reply(status, b)),
      sendFile: () => done(reply(404, { error: 'Not found' })),
    };
    const req: Req = {
      body: rawBody ? JSON.parse(rawBody) : {},
      params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])),
      query: Object.fromEntries(url.searchParams),
      path: url.pathname,
    };
    await new Promise((tick) => setTimeout(tick, 0)); // let the UI paint before a long engine call
    await r.handler(req, res);
    return out;
  }
  return reply(404, { error: 'API route not found.' });
}
