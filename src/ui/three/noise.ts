/** Small deterministic noise toolkit shared by terrain, props and coast. */

export function seededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iy: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Value noise in [0..1] with quintic interpolation. */
export function noise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return mix(
    mix(hash2(ix, iy), hash2(ix + 1, iy), ux),
    mix(hash2(ix, iy + 1), hash2(ix + 1, iy + 1), ux),
    uy,
  );
}

export function fbm(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x, y) * amp;
    norm += amp;
    amp *= 0.5;
    const nx = x * 1.62 - y * 1.18 + 7.3;
    y = x * 1.18 + y * 1.62 - 3.1;
    x = nx;
  }
  return sum / norm;
}

/** Ridged multifractal in [0..1]: sharp crests, the signature of alpine rock. */
export function ridged(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let prev = 1;
  for (let i = 0; i < octaves; i++) {
    const r = 1 - Math.abs(noise2(x, y) * 2 - 1);
    const v = r * r * prev;
    sum += v * amp;
    norm += amp;
    prev = clamp01(v * 1.6);
    amp *= 0.55;
    const nx = x * 1.7 - y * 1.1 + 11.7;
    y = x * 1.1 + y * 1.7 - 5.9;
    x = nx;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------
// Coastline. The same function runs here (beach mesh) and in GLSL (ocean foam),
// so the surf line always lands exactly on the modelled waterline.
// ---------------------------------------------------------------------------

export const COAST_NOISE_GLSL = /* glsl */ `
  float coastNoise(vec2 p) {
    return sin(p.x * 1.13 + p.y * 0.71 + 1.7) * 0.5
         + sin(p.y * 1.31 - p.x * 0.83 + 0.4) * 0.3
         + sin(p.x * 2.3 + p.y * 1.9) * 0.2;
  }
  float waterlineOffset(vec2 p) { return 0.40 + 0.17 * coastNoise(p); }
`;

export function coastNoise(x: number, z: number): number {
  return (
    Math.sin(x * 1.13 + z * 0.71 + 1.7) * 0.5 +
    Math.sin(z * 1.31 - x * 0.83 + 0.4) * 0.3 +
    Math.sin(x * 2.3 + z * 1.9) * 0.2
  );
}

export const waterlineOffset = (x: number, z: number) => 0.4 + 0.17 * coastNoise(x, z);

/** Signed distance to a pointy-top hex of the given inradius (XZ plane). */
export function sdHex(px: number, pz: number, inradius: number): number {
  const kx = -0.866025404;
  const ky = 0.5;
  const kz = 0.577350269;
  // pointy-top: swap axes of the flat-top formula
  let x = Math.abs(pz);
  let y = Math.abs(px);
  const d = 2 * Math.min(kx * x + ky * y, 0);
  x -= d * kx;
  y -= d * ky;
  x -= Math.max(-kz * inradius, Math.min(kz * inradius, x));
  y -= inradius;
  return Math.hypot(x, y) * Math.sign(y || 1);
}
