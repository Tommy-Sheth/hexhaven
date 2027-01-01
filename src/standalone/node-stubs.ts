/** Inert stubs for the remaining Node-only imports of the backend. */
export const createServer = () => ({ listen() {}, on() {} });
export const existsSync = () => false;
export const resolve = (...p: string[]) => p.join('/');
export const join = resolve;
export const dirname = () => '/';
export const fileURLToPath = () => '/server.ts';
export class WebSocketServer { on() {} handleUpgrade() {} }
export const WebSocket = globalThis.WebSocket;
export class GoogleGenAI { interactions: never = undefined as never; models: never = undefined as never }
const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export const randomBytes = (n: number) => {
  const b = bytes(n);
  return Object.assign(b, { toString: () => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('') });
};
export const randomUUID = () => crypto.randomUUID();
export const randomInt = (min: number, max?: number) => {
  const [lo, hi] = max === undefined ? [0, min] : [min, max];
  return lo + (new DataView(bytes(4).buffer).getUint32(0) % (hi - lo));
};
export default { createServer, existsSync, resolve, join, dirname, randomBytes, randomUUID, randomInt };
