/**
 * Painted PBR tile texture loader, cached luminance height-field sampler,
 * high-DPI 512×512 merchant sailcloth generator, and procedural fallback bundle
 * for Hexhaven.
 *
 * Loads the six local high-resolution painted hex artworks from /assets/tiles/*.png
 * (forest, hills, fields, pasture, mountains, desert) via THREE.TextureLoader with
 * SRGBColorSpace, max GPU anisotropy, ClampToEdgeWrapping, derived luminance
 * bump/roughness maps, AND a 128×128 normalized grayscale height grid for real
 * 3D vertex displacement in terrainBuilder.ts.
 *
 * Zero external URLs, zero paid APIs, zero sparkle/glitter textures.
 */

import * as THREE from 'three';
import type { PortType, ResourceType } from '../../types';

export interface HeightField {
  size: number;
  /** Normalized [0..1] luminance grid stored row-major top-to-bottom (v=1 -> row 0) */
  data: Float32Array;
}

export interface BiomePBR {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  heightField: HeightField | null;
  isReal: boolean;
}

export interface WoodPBR {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export type BiomeUpdateListener = (resource: ResourceType, pbr: BiomePBR) => void;

export interface TextureBundle {
  biomes: Record<ResourceType, BiomePBR>;
  darkWood: WoodPBR;
  pierWood: WoodPBR;
  cliffRock: BiomePBR;
  sandSkirt: BiomePBR;
  parchment: THREE.CanvasTexture;
  parchmentBump: THREE.CanvasTexture;
  paintedGrain: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  sampleBiomeHeight: (resource: ResourceType, u: number, v: number) => number;
  createTokenTexture: (num: number, pips: number) => THREE.CanvasTexture;
  createSailTexture: (portType: PortType) => THREE.CanvasTexture;
  createHarborBadgeTexture: (portType: PortType) => THREE.CanvasTexture;
  onBiomeTextureUpdate: (listener: BiomeUpdateListener) => () => void;
  dispose: () => void;
}

const TILE_ASSET_URLS: Record<ResourceType, string> = {
  wood: '/assets/tiles/forest.png',
  brick: '/assets/tiles/hills.png',
  wheat: '/assets/tiles/fields.png',
  sheep: '/assets/tiles/pasture.png',
  ore: '/assets/tiles/mountains.png',
  desert: '/assets/tiles/desert.png',
};

/** Contrast/roughness calibration per biome for derived luminance height/roughness maps */
const BUMP_CALIBRATION: Record<
  ResourceType,
  { contrast: number; roughBase: number; roughSpan: number }
> = {
  wood: { contrast: 1.45, roughBase: 205, roughSpan: 38 },
  brick: { contrast: 1.55, roughBase: 200, roughSpan: 42 },
  wheat: { contrast: 1.32, roughBase: 210, roughSpan: 34 },
  sheep: { contrast: 1.18, roughBase: 214, roughSpan: 28 },
  ore: { contrast: 1.75, roughBase: 170, roughSpan: 64 },
  desert: { contrast: 1.35, roughBase: 222, roughSpan: 26 },
};

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size = 512): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor: boolean,
  repeat = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  if (repeat > 1) tex.repeat.set(repeat, repeat);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function fillNoiseField(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: () => number,
  base: number,
  amp: number,
  blobCount: number,
  minR: number,
  maxR: number,
) {
  ctx.fillStyle = `rgb(${base},${base},${base})`;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < blobCount; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = minR + rng() * (maxR - minR);
    const v = Math.max(0, Math.min(255, Math.round(base + (rng() - 0.5) * 2 * amp)));
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${v},${v},${v},0.48)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Derive crisp grayscale luminance bump/roughness maps AND a smoothed 128×128
 * normalized height field directly from a decoded painted tile image.
 */
function deriveMapsAndHeightField(
  image: HTMLImageElement | ImageBitmap,
  resource: ResourceType,
  aniso: number,
): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  heightField: HeightField;
} {
  const S = 512;
  const cal = BUMP_CALIBRATION[resource];

  const src = makeCanvas(S);
  src.ctx.drawImage(image as CanvasImageSource, 0, 0, S, S);
  const px = src.ctx.getImageData(0, 0, S, S).data;

  const bump = makeCanvas(S);
  const bumpImg = bump.ctx.createImageData(S, S);
  const bpx = bumpImg.data;

  const rough = makeCanvas(S);
  const roughImg = rough.ctx.createImageData(S, S);
  const rpx = roughImg.data;

  let sum = 0;
  for (let i = 0; i < px.length; i += 4) {
    sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  }
  const mean = sum / (S * S);

  for (let i = 0; i < px.length; i += 4) {
    const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    const bVal = Math.max(0, Math.min(255, Math.round(128 + (lum - mean) * cal.contrast)));
    bpx[i] = bVal;
    bpx[i + 1] = bVal;
    bpx[i + 2] = bVal;
    bpx[i + 3] = 255;

    const norm = bVal / 255;
    const rVal = Math.max(
      92,
      Math.min(248, Math.round(cal.roughBase + (0.5 - norm) * cal.roughSpan)),
    );
    rpx[i] = rVal;
    rpx[i + 1] = rVal;
    rpx[i + 2] = rVal;
    rpx[i + 3] = 255;
  }

  bump.ctx.putImageData(bumpImg, 0, 0);
  rough.ctx.putImageData(roughImg, 0, 0);

  // Downsample luminance into a smooth 128×128 height grid for true 3D vertex displacement
  const H = 128;
  const hc = makeCanvas(H);
  hc.ctx.drawImage(image as CanvasImageSource, 0, 0, H, H);
  const hpx = hc.ctx.getImageData(0, 0, H, H).data;
  const raw = new Float32Array(H * H);
  let minL = 255;
  let maxL = 0;
  for (let i = 0; i < H * H; i++) {
    const lum = 0.299 * hpx[i * 4] + 0.587 * hpx[i * 4 + 1] + 0.114 * hpx[i * 4 + 2];
    raw[i] = lum;
    if (lum < minL) minL = lum;
    if (lum > maxL) maxL = lum;
  }
  const span = Math.max(12, maxL - minL);
  const normArr = new Float32Array(H * H);
  for (let i = 0; i < H * H; i++) {
    normArr[i] = Math.max(0, Math.min(1, (raw[i] - minL) / span));
  }

  // Light 3×3 box blur to eliminate pixel-level spikes before displacing vertices
  const smoothed = new Float32Array(H * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < H; x++) {
      let acc = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= H) continue;
          acc += normArr[ny * H + nx];
          cnt++;
        }
      }
      smoothed[y * H + x] = acc / cnt;
    }
  }

  return {
    bumpMap: finalizeTexture(bump.canvas, aniso, false, 1),
    roughnessMap: finalizeTexture(rough.canvas, aniso, false, 1),
    heightField: { size: H, data: smoothed },
  };
}

// ============================================================================
// Procedural Fallback Textures (shown instantly while PNGs decode or on error)
// ============================================================================

function buildProceduralBiomeFallback(
  res: ResourceType,
  aniso: number,
  disposables: THREE.Texture[],
): BiomePBR {
  const S = 512;
  const seedMap: Record<ResourceType, number> = {
    wood: 101,
    brick: 201,
    wheat: 301,
    sheep: 401,
    ore: 501,
    desert: 601,
  };
  const palette: Record<ResourceType, [string, string, string]> = {
    wood: ['#5f7841', '#3b582d', '#243c1f'],
    brick: ['#d29460', '#b45c36', '#7e3b23'],
    wheat: ['#e9c960', '#d09b32', '#ab7823'],
    sheep: ['#9bd35a', '#6eb243', '#4e8732'],
    ore: ['#a0a8b2', '#6e7784', '#49525e'],
    desert: ['#eed298', '#deb169', '#c58f48'],
  };
  const rng = makeRng(seedMap[res]);
  const a = makeCanvas(S);
  const b = makeCanvas(S);
  const r = makeCanvas(S);

  const [c0, c1, c2] = palette[res];
  const grad = a.ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.05, S * 0.5, S * 0.5, S * 0.56);
  grad.addColorStop(0, c0);
  grad.addColorStop(0.55, c1);
  grad.addColorStop(1, c2);
  a.ctx.fillStyle = grad;
  a.ctx.fillRect(0, 0, S, S);

  fillNoiseField(b.ctx, S, rng, 125, 48, 180, 10, 42);
  fillNoiseField(r.ctx, S, rng, 212, 26, 140, 14, 46);

  const map = finalizeTexture(a.canvas, aniso, true, 1);
  const bumpMap = finalizeTexture(b.canvas, aniso, false, 1);
  const roughnessMap = finalizeTexture(r.canvas, aniso, false, 1);
  disposables.push(map, bumpMap, roughnessMap);
  return { map, bumpMap, roughnessMap, heightField: null, isReal: false };
}

function buildWoodPBR(
  aniso: number,
  seed: number,
  baseHex: string,
  darkHex: string,
  highlightHex: string,
  disposables: THREE.Texture[],
): WoodPBR {
  const S = 512;
  const rng = makeRng(seed);
  const a = makeCanvas(S);
  const b = makeCanvas(S);
  const r = makeCanvas(S);

  a.ctx.fillStyle = baseHex;
  a.ctx.fillRect(0, 0, S, S);
  b.ctx.fillStyle = '#808080';
  b.ctx.fillRect(0, 0, S, S);
  r.ctx.fillStyle = '#b8b8b8';
  r.ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 150; i++) {
    const y = rng() * S;
    const thickness = 1.5 + rng() * 3.5;
    a.ctx.strokeStyle = rng() < 0.65 ? darkHex : highlightHex;
    a.ctx.globalAlpha = 0.24 + rng() * 0.24;
    a.ctx.lineWidth = thickness;
    a.ctx.beginPath();
    for (let x = 0; x <= S; x += 32) {
      const yy = y + Math.sin(x * 0.015 + i * 0.4) * 4;
      if (x === 0) a.ctx.moveTo(x, yy);
      else a.ctx.lineTo(x, yy);
    }
    a.ctx.stroke();

    b.ctx.strokeStyle = rng() < 0.5 ? '#585858' : '#a8a8a8';
    b.ctx.globalAlpha = 0.28;
    b.ctx.lineWidth = thickness;
    b.ctx.beginPath();
    for (let x = 0; x <= S; x += 32) {
      const yy = y + Math.sin(x * 0.015 + i * 0.4) * 4;
      if (x === 0) b.ctx.moveTo(x, yy);
      else b.ctx.lineTo(x, yy);
    }
    b.ctx.stroke();
  }
  a.ctx.globalAlpha = 1;
  b.ctx.globalAlpha = 1;

  for (let p = 0; p < 5; p++) {
    const py = (p * S) / 5;
    a.ctx.fillStyle = 'rgba(18,10,5,0.44)';
    a.ctx.fillRect(0, py, S, 3);
    b.ctx.fillStyle = '#242424';
    b.ctx.fillRect(0, py, S, 4);
  }

  const map = finalizeTexture(a.canvas, aniso, true, 1);
  const bumpMap = finalizeTexture(b.canvas, aniso, false, 1);
  const roughnessMap = finalizeTexture(r.canvas, aniso, false, 1);
  disposables.push(map, bumpMap, roughnessMap);
  return { map, bumpMap, roughnessMap };
}

function buildCliffRockPBR(aniso: number, disposables: THREE.Texture[]): BiomePBR {
  const S = 512;
  const rng = makeRng(801);
  const a = makeCanvas(S);
  const b = makeCanvas(S);
  const r = makeCanvas(S);

  const grad = a.ctx.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, '#c2ad8f');
  grad.addColorStop(0.45, '#9d876d');
  grad.addColorStop(0.82, '#716354');
  grad.addColorStop(1, '#4c4943');
  a.ctx.fillStyle = grad;
  a.ctx.fillRect(0, 0, S, S);

  fillNoiseField(b.ctx, S, makeRng(802), 120, 74, 280, 10, 42);
  fillNoiseField(r.ctx, S, makeRng(803), 220, 26, 160, 16, 48);

  for (let i = 0; i < 110; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const w = 18 + rng() * 54;
    const h = 10 + rng() * 34;
    a.ctx.fillStyle = rng() < 0.52 ? 'rgba(222,206,182,0.28)' : 'rgba(60,48,36,0.34)';
    a.ctx.fillRect(x, y, w, h);
  }

  const map = finalizeTexture(a.canvas, aniso, true, 1);
  const bumpMap = finalizeTexture(b.canvas, aniso, false, 1);
  const roughnessMap = finalizeTexture(r.canvas, aniso, false, 1);
  disposables.push(map, bumpMap, roughnessMap);
  return { map, bumpMap, roughnessMap, heightField: null, isReal: false };
}

function buildSandSkirtPBR(aniso: number, disposables: THREE.Texture[]): BiomePBR {
  const S = 256;
  const rng = makeRng(851);
  const a = makeCanvas(S);
  const b = makeCanvas(S);
  const r = makeCanvas(S);

  a.ctx.fillStyle = '#ebd4a6';
  a.ctx.fillRect(0, 0, S, S);
  fillNoiseField(b.ctx, S, makeRng(852), 128, 28, 120, 8, 26);
  fillNoiseField(r.ctx, S, makeRng(853), 224, 18, 120, 10, 32);

  for (let i = 0; i < 280; i++) {
    a.ctx.fillStyle = rng() < 0.5 ? 'rgba(255,248,228,0.32)' : 'rgba(182,144,92,0.2)';
    a.ctx.fillRect(rng() * S, rng() * S, 2, 2);
  }

  const map = finalizeTexture(a.canvas, aniso, true, 1);
  const bumpMap = finalizeTexture(b.canvas, aniso, false, 1);
  const roughnessMap = finalizeTexture(r.canvas, aniso, false, 1);
  disposables.push(map, bumpMap, roughnessMap);
  return { map, bumpMap, roughnessMap, heightField: null, isReal: false };
}

function buildSoftRadialTex(
  size: number,
  stops: Array<[number, string]>,
  aniso: number,
  disposables: THREE.Texture[],
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [pos, col] of stops) g.addColorStop(pos, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = finalizeTexture(canvas, aniso, true, 1);
  disposables.push(tex);
  return tex;
}

const PORT_LABEL: Record<
  PortType,
  { ratio: string; accent: string; bandDark: string; bg: string }
> = {
  generic: { ratio: '3:1', accent: '#1e3a5f', bandDark: '#0f233d', bg: '#fffaf0' },
  wood: { ratio: '2:1', accent: '#1f6436', bandDark: '#123e21', bg: '#f3faf1' },
  brick: { ratio: '2:1', accent: '#a83c24', bandDark: '#6e2514', bg: '#fef4f0' },
  sheep: { ratio: '2:1', accent: '#3d7d26', bandDark: '#234c14', bg: '#f6fdef' },
  wheat: { ratio: '2:1', accent: '#b7791f', bandDark: '#7a4d0e', bg: '#fffbeb' },
  ore: { ratio: '2:1', accent: '#3b4958', bandDark: '#1f2833', bg: '#f2f5f9' },
};

function drawPortEmblem(
  ctx: CanvasRenderingContext2D,
  portType: PortType,
  cx: number,
  cy: number,
  radius: number,
) {
  ctx.save();
  ctx.translate(cx, cy);
  if (portType === 'wood') {
    // Stacked timber logs emblem + subtle conifer silhouette
    ctx.fillStyle = '#1f6436';
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.95);
    ctx.lineTo(radius * 0.68, radius * 0.08);
    ctx.lineTo(radius * 0.32, radius * 0.08);
    ctx.lineTo(radius * 0.82, radius * 0.56);
    ctx.lineTo(-radius * 0.82, radius * 0.56);
    ctx.lineTo(-radius * 0.32, radius * 0.08);
    ctx.lineTo(-radius * 0.68, radius * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#5c3b20';
    ctx.fillRect(-radius * 0.16, radius * 0.52, radius * 0.32, radius * 0.34);
  } else if (portType === 'brick') {
    // Crisp terracotta masonry bricks
    ctx.fillStyle = '#a83c24';
    ctx.strokeStyle = '#621d0f';
    ctx.lineWidth = Math.max(2, radius * 0.06);
    const drawBrick = (bx: number, by: number, bw: number, bh: number) => {
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx, by, bw, bh);
    };
    drawBrick(-radius * 0.82, -radius * 0.52, radius * 0.78, radius * 0.42);
    drawBrick(radius * 0.04, -radius * 0.52, radius * 0.78, radius * 0.42);
    drawBrick(-radius * 0.46, -radius * 0.02, radius * 0.92, radius * 0.42);
    drawBrick(-radius * 0.82, radius * 0.46, radius * 0.72, radius * 0.38);
    drawBrick(-radius * 0.02, radius * 0.46, radius * 0.84, radius * 0.38);
  } else if (portType === 'sheep') {
    // Fluffy wool sheep silhouette
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#2d611b';
    ctx.lineWidth = Math.max(2, radius * 0.09);
    ctx.beginPath();
    ctx.arc(-radius * 0.28, 0, radius * 0.40, 0, Math.PI * 2);
    ctx.arc(radius * 0.22, -0.02 * radius, radius * 0.40, 0, Math.PI * 2);
    ctx.arc(-radius * 0.02, -radius * 0.28, radius * 0.38, 0, Math.PI * 2);
    ctx.arc(-radius * 0.02, radius * 0.20, radius * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2b2118';
    ctx.beginPath();
    ctx.arc(radius * 0.56, radius * 0.04, radius * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-radius * 0.34, radius * 0.44, radius * 0.14, radius * 0.34);
    ctx.fillRect(radius * 0.18, radius * 0.44, radius * 0.14, radius * 0.34);
  } else if (portType === 'wheat') {
    // Golden wheat sheaf emblem
    ctx.strokeStyle = '#8b5710';
    ctx.fillStyle = '#dfaa2e';
    ctx.lineWidth = Math.max(3, radius * 0.13);
    ctx.beginPath();
    ctx.moveTo(0, radius * 0.78);
    ctx.lineTo(0, -radius * 0.78);
    ctx.stroke();
    for (let i = -2; i <= 1; i++) {
      ctx.beginPath();
      ctx.ellipse(-radius * 0.30, i * radius * 0.28, radius * 0.29, radius * 0.13, -0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(radius * 0.30, i * radius * 0.28, radius * 0.29, radius * 0.13, 0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (portType === 'ore') {
    // Sharp snow-capped ore peak cluster
    ctx.fillStyle = '#3b4958';
    ctx.strokeStyle = '#1f2833';
    ctx.lineWidth = Math.max(2, radius * 0.06);
    ctx.beginPath();
    ctx.moveTo(-radius * 0.88, radius * 0.62);
    ctx.lineTo(-radius * 0.22, -radius * 0.72);
    ctx.lineTo(radius * 0.18, radius * 0.08);
    ctx.lineTo(radius * 0.48, -radius * 0.48);
    ctx.lineTo(radius * 0.90, radius * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#eef2f6';
    ctx.beginPath();
    ctx.moveTo(-radius * 0.22, -radius * 0.72);
    ctx.lineTo(-radius * 0.48, -radius * 0.14);
    ctx.lineTo(-radius * 0.18, -radius * 0.24);
    ctx.lineTo(0.02 * radius, -radius * 0.14);
    ctx.closePath();
    ctx.fill();
  } else {
    // Classic maritime compass star + bold question mark for 3:1 generic port
    ctx.fillStyle = '#c5922f';
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      const len = i % 2 === 0 ? radius * 0.94 : radius * 0.56;
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(radius * 0.16, 0);
      ctx.lineTo(-radius * 0.16, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#fffaf0';
    ctx.strokeStyle = '#1e3a5f';
    ctx.lineWidth = Math.max(2, radius * 0.08);
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1e3a5f';
    ctx.font = `900 ${Math.round(radius * 0.78)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, radius * 0.05);
  }
  ctx.restore();
}

export function createTextureBundle(maxAnisotropy: number): TextureBundle {
  const disposables: THREE.Texture[] = [];
  const aniso = Math.max(1, maxAnisotropy);
  const listeners = new Set<BiomeUpdateListener>();
  let disposed = false;

  const biomes: Record<ResourceType, BiomePBR> = {
    wood: buildProceduralBiomeFallback('wood', aniso, disposables),
    brick: buildProceduralBiomeFallback('brick', aniso, disposables),
    wheat: buildProceduralBiomeFallback('wheat', aniso, disposables),
    sheep: buildProceduralBiomeFallback('sheep', aniso, disposables),
    ore: buildProceduralBiomeFallback('ore', aniso, disposables),
    desert: buildProceduralBiomeFallback('desert', aniso, disposables),
  };

  const loader = new THREE.TextureLoader();
  for (const res of ['wood', 'brick', 'wheat', 'sheep', 'ore', 'desert'] as ResourceType[]) {
    const url = TILE_ASSET_URLS[res];
    loader.load(
      url,
      (loadedTex) => {
        if (disposed) {
          loadedTex.dispose();
          return;
        }
        loadedTex.colorSpace = THREE.SRGBColorSpace;
        loadedTex.anisotropy = aniso;
        loadedTex.wrapS = THREE.ClampToEdgeWrapping;
        loadedTex.wrapT = THREE.ClampToEdgeWrapping;
        loadedTex.minFilter = THREE.LinearMipmapLinearFilter;
        loadedTex.magFilter = THREE.LinearFilter;
        loadedTex.generateMipmaps = true;
        loadedTex.needsUpdate = true;

        let bumpMap = biomes[res].bumpMap;
        let roughnessMap = biomes[res].roughnessMap;
        let heightField: HeightField | null = null;
        try {
          if (loadedTex.image) {
            const derived = deriveMapsAndHeightField(loadedTex.image, res, aniso);
            bumpMap = derived.bumpMap;
            roughnessMap = derived.roughnessMap;
            heightField = derived.heightField;
            disposables.push(bumpMap, roughnessMap);
          }
        } catch (err) {
          console.warn(
            `[Hexhaven Textures] Could not derive luminance maps for "${url}", using fallback:`,
            err,
          );
        }

        disposables.push(loadedTex);
        const realPbr: BiomePBR = {
          map: loadedTex,
          bumpMap,
          roughnessMap,
          heightField,
          isReal: true,
        };
        biomes[res] = realPbr;
        listeners.forEach((cb) => cb(res, realPbr));
      },
      undefined,
      (err) => {
        console.error(
          `[Hexhaven Textures] Failed to load painted tile asset "${url}". Keeping procedural fallback.`,
          err,
        );
      },
    );
  }

  /** Bilinear sampler into cached 128×128 normalized PNG luminance height field */
  const sampleBiomeHeight = (resource: ResourceType, u: number, v: number): number => {
    const hf = biomes[resource].heightField;
    if (!hf) return 0.5;
    const S = hf.size;
    const cx = Math.max(0, Math.min(S - 1.001, u * (S - 1)));
    // Canvas row 0 corresponds to UV v=1
    const cy = Math.max(0, Math.min(S - 1.001, (1 - v) * (S - 1)));
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const fx = cx - x0;
    const fy = cy - y0;
    const d = hf.data;
    const a = d[y0 * S + x0];
    const b = d[y0 * S + (x0 + 1)];
    const c = d[(y0 + 1) * S + x0];
    const e = d[(y0 + 1) * S + (x0 + 1)];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
  };

  const darkWood = buildWoodPBR(aniso, 701, '#4d3320', '#29190e', '#7a5233', disposables);
  const pierWood = buildWoodPBR(aniso, 711, '#8a603b', '#52351c', '#bc8c60', disposables);
  const cliffRock = buildCliffRockPBR(aniso, disposables);
  const sandSkirt = buildSandSkirtPBR(aniso, disposables);

  const pA = makeCanvas(256);
  const pB = makeCanvas(256);
  fillNoiseField(pA.ctx, 256, makeRng(901), 248, 7, 80, 12, 38);
  fillNoiseField(pB.ctx, 256, makeRng(902), 128, 18, 110, 8, 26);
  const parchment = finalizeTexture(pA.canvas, aniso, true, 1);
  const parchmentBump = finalizeTexture(pB.canvas, aniso, false, 1);
  disposables.push(parchment, parchmentBump);

  const pg = makeCanvas(256);
  fillNoiseField(pg.ctx, 256, makeRng(911), 128, 18, 150, 4, 18);
  const paintedGrain = finalizeTexture(pg.canvas, aniso, false, 1);
  const sb = makeCanvas(256);
  fillNoiseField(sb.ctx, 256, makeRng(921), 128, 48, 190, 6, 22);
  const stoneBump = finalizeTexture(sb.canvas, aniso, false, 1);
  disposables.push(paintedGrain, stoneBump);

  const contactShadow = buildSoftRadialTex(
    128,
    [
      [0, 'rgba(14,18,22,0.56)'],
      [0.48, 'rgba(14,18,22,0.28)'],
      [1, 'rgba(14,18,22,0)'],
    ],
    aniso,
    disposables,
  );

  // High-contrast crisp ivory parchment number tokens tuned for amber sunlight
  const tokenCache = new Map<number, THREE.CanvasTexture>();
  const createTokenTexture = (num: number, pips: number): THREE.CanvasTexture => {
    const cached = tokenCache.get(num);
    if (cached) return cached;
    const S = 512;
    const { canvas, ctx } = makeCanvas(S);
    const isHot = num === 6 || num === 8;

    const bg = ctx.createRadialGradient(S * 0.44, S * 0.36, S * 0.04, S * 0.5, S * 0.5, S * 0.5);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.74, '#fcf6e8');
    bg.addColorStop(1, '#e6d4b0');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, S, S);

    ctx.strokeStyle = isHot ? '#b91c1c' : '#85663e';
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.455, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(133,102,62,0.28)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.405, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = isHot ? '#c81e1e' : '#1b140f';
    ctx.font = `900 ${num >= 10 ? 228 : 254}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), S / 2, S * 0.445);

    const pipR = 18;
    const gap = 48;
    const startX = S / 2 - ((pips - 1) * gap) / 2;
    ctx.fillStyle = isHot ? '#c81e1e' : '#1f1711';
    for (let i = 0; i < pips; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * gap, S * 0.74, pipR, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = finalizeTexture(canvas, aniso, true, 1);
    tokenCache.set(num, tex);
    disposables.push(tex);
    return tex;
  };

  // High-DPI 512×512 woven linen sailcloth with crisp painted ratio + resource emblem
  const sailCache = new Map<PortType, THREE.CanvasTexture>();
  const createSailTexture = (portType: PortType): THREE.CanvasTexture => {
    const cached = sailCache.get(portType);
    if (cached) return cached;
    const S = 512;
    const { canvas, ctx } = makeCanvas(S);
    const info = PORT_LABEL[portType];
    const rng = makeRng(441 + portType.length * 19);

    // Warm woven cream linen gradient
    const g = ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, '#fffdf6');
    g.addColorStop(0.55, '#f8eed6');
    g.addColorStop(1, '#e8d6b2');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);

    // Fine vertical & horizontal sailcloth weave + sewn horizontal reef seams
    ctx.strokeStyle = 'rgba(130,104,70,0.08)';
    ctx.lineWidth = 1.5;
    for (let x = 0; x < S; x += 8) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, S);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(120,90,56,0.16)';
    ctx.lineWidth = 3;
    for (let y = 92; y < S; y += 92) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(S, y);
      ctx.stroke();
    }
    // Subtle organic flax speckle
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = rng() < 0.5 ? 'rgba(145,112,72,0.08)' : 'rgba(255,255,248,0.12)';
      ctx.fillRect(rng() * S, rng() * S, 4, 2);
    }

    // Bold painted top/bottom heraldic trim stripes + thin dark piping
    ctx.fillStyle = info.accent;
    ctx.fillRect(0, 26, S, 36);
    ctx.fillRect(0, S - 62, S, 36);
    ctx.fillStyle = info.bandDark;
    ctx.fillRect(0, 62, S, 5);
    ctx.fillRect(0, S - 67, S, 5);

    // Side stitched border accents
    ctx.strokeStyle = info.bandDark;
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, S - 20, S - 20);

    // Subtle ivory halo medallion behind emblem for instant clarity at isometric zoom
    ctx.fillStyle = 'rgba(255,253,246,0.68)';
    ctx.beginPath();
    ctx.arc(S / 2, S * 0.39, 108, 0, Math.PI * 2);
    ctx.fill();

    // Large painted resource emblem + bold ratio typography
    drawPortEmblem(ctx, portType, S / 2, S * 0.39, 86);

    ctx.fillStyle = info.bandDark;
    ctx.font = '900 116px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(info.ratio, S / 2, S * 0.725);

    const tex = finalizeTexture(canvas, aniso, true, 1);
    sailCache.set(portType, tex);
    disposables.push(tex);
    return tex;
  };

  // Dockside medallion texture kept for legacy export parity
  const badgeCache = new Map<PortType, THREE.CanvasTexture>();
  const createHarborBadgeTexture = (portType: PortType): THREE.CanvasTexture => {
    const cached = badgeCache.get(portType);
    if (cached) return cached;
    const S = 256;
    const { canvas, ctx } = makeCanvas(S);
    const info = PORT_LABEL[portType];

    ctx.fillStyle = info.bg;
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = info.accent;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2);
    ctx.stroke();

    drawPortEmblem(ctx, portType, S / 2, S * 0.36, 44);
    ctx.fillStyle = '#1f1711';
    ctx.font = '900 66px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(info.ratio, S / 2, S * 0.71);

    const tex = finalizeTexture(canvas, aniso, true, 1);
    badgeCache.set(portType, tex);
    disposables.push(tex);
    return tex;
  };

  const onBiomeTextureUpdate = (listener: BiomeUpdateListener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    biomes,
    darkWood,
    pierWood,
    cliffRock,
    sandSkirt,
    parchment,
    parchmentBump,
    paintedGrain,
    stoneBump,
    contactShadow,
    sampleBiomeHeight,
    createTokenTexture,
    createSailTexture,
    createHarborBadgeTexture,
    onBiomeTextureUpdate,
    dispose: () => {
      disposed = true;
      listeners.clear();
      for (const t of disposables) t.dispose();
    },
  };
}
