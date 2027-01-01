/**
 * One ground picture per hex, composed at load time from the local tile art and CC0 surface scans.
 *
 * Two rules: no two hexes of a biome share a picture, and every drawn feature sits well inside the
 * hexagon, so the footpath never slices a hill, a pit or a trail in half.
 */

import * as THREE from 'three';
import type { ResourceType } from '../../types';
import type { ArtKit } from './modelRegistry';
import { seededRng } from './noise';

const SIZE = 768;
/** canvas pixels per hex unit (matches the inset planar UVs of the hex mesh) */
const UNIT = SIZE * 0.435;

export interface GroundPaint {
  map: THREE.Texture;
  normal: THREE.Texture;
  /** 128² RGBA copy of the colour map, used to keep standing crop off the lanes */
  pixels?: Uint8ClampedArray;
  dispose: () => void;
}

type Img = CanvasImageSource & { width: number; height: number };
type Rng = () => number;

const canvas = (size = SIZE) => {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
};

/** hex units (x right, z towards the viewer) -> canvas pixels */
const P = (x: number, z: number): [number, number] => [SIZE / 2 + x * UNIT, SIZE / 2 + z * UNIT];

/** a spot between the number pad and the footpath */
function spot(rng: Rng, rMin = 0.46, rMax = 0.68): [number, number] {
  const a = rng() * Math.PI * 2;
  const r = rMin + rng() * (rMax - rMin);
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** Repeats a seamless scan over the whole canvas from a random origin. */
function tile(ctx: CanvasRenderingContext2D, img: Img, repeat: number, rng: Rng) {
  const s = SIZE / repeat;
  const ox = -rng() * s;
  const oy = -rng() * s;
  for (let x = ox; x < SIZE; x += s) for (let y = oy; y < SIZE; y += s) ctx.drawImage(img, x, y, s + 1, s + 1);
}

function wash(ctx: CanvasRenderingContext2D, colour: string, op: GlobalCompositeOperation, alpha = 1) {
  ctx.save();
  ctx.globalCompositeOperation = op;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.restore();
}

/** soft-edged irregular patch */
function blot(ctx: CanvasRenderingContext2D, rng: Rng, x: number, z: number, r: number, rgb: string, alpha: number) {
  for (let i = 0; i < 9; i++) {
    const [cx, cy] = P(x + (rng() - 0.5) * r * 1.1, z + (rng() - 0.5) * r * 1.1);
    const rr = r * UNIT * (0.35 + rng() * 0.5);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
  }
}

function pebbles(ctx: CanvasRenderingContext2D, rng: Rng, x: number, z: number, spread: number, n: number, light: string, size = 7) {
  for (let i = 0; i < n; i++) {
    const [cx, cy] = P(x + (rng() - 0.5) * spread, z + (rng() - 0.5) * spread);
    const r = size * (0.35 + rng() * 0.8);
    const a = rng() * Math.PI;
    ctx.fillStyle = 'rgba(30,20,12,0.38)';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.35, cy + r * 0.45, r, r * 0.7, a, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r, r * 0.68, a, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** a winding trail from the number pad outwards that fades away before it reaches the footpath */
function trail(ctx: CanvasRenderingContext2D, rng: Rng, a: number, rgb: string, width: number) {
  const bend = (rng() - 0.5) * 1.5;
  ctx.lineCap = 'round';
  let prev = P(Math.cos(a) * 0.3, Math.sin(a) * 0.3);
  for (let i = 1; i <= 24; i++) {
    const t = i / 24;
    const r = 0.3 + t * 0.4;
    const aa = a + bend * t + Math.sin(t * 7 + bend * 4) * 0.08;
    const next = P(Math.cos(aa) * r, Math.sin(aa) * r);
    ctx.strokeStyle = `rgba(${rgb},${0.6 * (1 - t * t)})`;
    ctx.lineWidth = width * (1 - t * 0.5);
    ctx.beginPath();
    ctx.moveTo(...prev);
    ctx.lineTo(...next);
    ctx.stroke();
    prev = next;
  }
}

function paintOre(ctx: CanvasRenderingContext2D, kit: ArtKit, rng: Rng, v: number) {
  // cracked earth with the colour drained out reads as bare rock from above, with no grain to slice
  tile(ctx, kit.surfaces.sand.map.image as Img, 1.7, rng);
  wash(ctx, '#808080', 'saturation', 0.88);
  wash(ctx, ['#b0aca4', '#bcae9a', '#a2aab2', '#b0a892', '#aca09e'][v % 5], 'multiply', 0.9);
  for (let i = 0; i < 16; i++) {
    const [x, z] = spot(rng, 0.25, 0.72);
    blot(ctx, rng, x, z, 0.14, i % 2 ? '70,66,62' : '205,200,190', 0.3);
  }
  blot(ctx, rng, 0, 0, 0.42, '168,158,140', 0.3);
  const features = v % 3; // 0 scree fans, 1 alpine moss, 2 late snow
  for (let i = 0; i < 4; i++) {
    const [x, z] = spot(rng);
    if (features === 0) {
      blot(ctx, rng, x, z, 0.16, '78,68,60', 0.4);
      pebbles(ctx, rng, x, z, 0.24, 34, '#b3aca0');
    } else if (features === 1) {
      blot(ctx, rng, x, z, 0.17, '104,118,60', 0.55);
      pebbles(ctx, rng, x, z, 0.2, 10, '#c4bdb0');
    } else {
      blot(ctx, rng, x, z, 0.15, '236,240,246', 0.6);
      pebbles(ctx, rng, x, z, 0.26, 14, '#8f8a82', 9);
    }
  }
  pebbles(ctx, rng, 0, 0, 1.3, 70, '#9d968a', 5);
  trail(ctx, rng, Math.PI * (0.3 + rng() * 0.4), '92,76,56', 30);
}

function paintBrick(ctx: CanvasRenderingContext2D, kit: ArtKit, rng: Rng, v: number) {
  tile(ctx, kit.surfaces.sand.map.image as Img, 1.7, rng);
  wash(ctx, ['#e09468', '#d68258', '#e8a674', '#d07c5c', '#e08c5c'][v % 5], 'multiply', 0.92);
  for (let i = 0; i < 10; i++) {
    const [x, z] = spot(rng, 0.25, 0.72);
    blot(ctx, rng, x, z, 0.14, i % 2 ? '140,66,40' : '236,182,132', 0.32);
  }
  blot(ctx, rng, 0, 0, 0.44, '214,150,100', 0.35);
  // the clay pit being worked
  const side = v % 2 ? -1 : 1;
  const px = side * (0.4 + rng() * 0.08);
  const pz = 0.4 + rng() * 0.08;
  const [cx, cy] = P(px, pz);
  const rx = UNIT * (0.15 + rng() * 0.05);
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = ['rgba(232,170,118,0.9)', 'rgba(168,88,50,0.9)', 'rgba(128,62,36,0.92)', 'rgba(98,46,28,0.94)'][i];
    ctx.beginPath();
    ctx.ellipse(cx + side * i * 3, cy - i * 4, rx * (1 - i * 0.2), rx * 0.62 * (1 - i * 0.2), (rng() - 0.5) * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // drying rows of bricks
  const [bx, bz] = [-side * (0.42 + rng() * 0.08), 0.22 + rng() * 0.2];
  const turn = (rng() - 0.5) * 0.7;
  ctx.save();
  ctx.translate(...P(bx, bz));
  ctx.rotate(turn);
  const rows = 2 + (v % 3);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < 6; c++) {
      ctx.fillStyle = 'rgba(60,24,12,0.5)';
      ctx.fillRect(-66 + c * 22 - 3, -rows * 9 + r * 18 + 4, 17, 10);
      ctx.fillStyle = rng() < 0.5 ? '#a9442a' : '#bb5634';
      ctx.fillRect(-66 + c * 22, -rows * 9 + r * 18, 17, 10);
    }
  }
  ctx.restore();
  for (let i = 0; i < 2; i++) trail(ctx, rng, Math.PI * (0.15 + i * 0.5 + rng() * 0.3), '120,62,38', 22);
  for (let i = 0; i < 3 + (v % 3); i++) {
    const [x, z] = spot(rng, 0.46, 0.7);
    blot(ctx, rng, x, z, 0.08, '110,112,52', 0.5);
  }
  pebbles(ctx, rng, 0, 0, 1.25, 90, '#cf8a60', 5);
}

function paintPasture(ctx: CanvasRenderingContext2D, kit: ArtKit, rng: Rng, v: number) {
  ctx.drawImage(kit.tiles.sheep.map.image as Img, -rng() * SIZE * 0.25, -rng() * SIZE * 0.25, SIZE * 1.25, SIZE * 1.25);
  wash(ctx, ['#ffffff', '#f4ffd0', '#d6efc0', '#fff0c4', '#e6ffe0', '#f0e8b8'][v % 6], 'multiply');
  const flower = ['255,255,245', '255,214,60', '190,150,235', '255,255,245', '240,150,160', '255,214,60'][v % 6];
  for (let i = 0; i < 3; i++) {
    const [x, z] = spot(rng);
    blot(ctx, rng, x, z, 0.16, i === 2 ? '168,132,74' : '62,112,30', 0.4);
    ctx.fillStyle = `rgb(${flower})`;
    const [fx, fz] = spot(rng);
    for (let k = 0; k < 46; k++) {
      const [cx, cy] = P(fx + (rng() - 0.5) * 0.24, fz + (rng() - 0.5) * 0.2);
      ctx.beginPath();
      ctx.arc(cx, cy, 2 + rng() * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (v % 2 === 0) trail(ctx, rng, rng() * Math.PI * 2, '150,114,66', 30);
  if (v % 3 === 2) trail(ctx, rng, rng() * Math.PI * 2, '150,114,66', 22);
}

/** Field layouts: each parcel is a polygon (hex units) with its own furrow direction. */
function fieldLayout(v: number, rng: Rng): Array<{ pts: Array<[number, number]>; angle: number }> {
  const out: Array<{ pts: Array<[number, number]>; angle: number }> = [];
  const rot = (x: number, z: number, a: number): [number, number] => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
  const a0 = rng() * Math.PI;
  if (v % 5 === 1) {
    // patchwork
    const cuts = [-1.3, -0.45, 0.35, 1.3];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const q: Array<[number, number]> = [[cuts[i], cuts[j]], [cuts[i + 1], cuts[j]], [cuts[i + 1], cuts[j + 1]], [cuts[i], cuts[j + 1]]];
      out.push({ pts: q.map(([x, z]) => rot(x, z, a0)), angle: a0 + ((i + j) % 2) * (Math.PI / 2) });
    }
  } else if (v % 5 === 2) {
    // long strips
    for (let i = -4; i < 4; i++) {
      const q: Array<[number, number]> = [[-1.3, i * 0.31], [1.3, i * 0.31], [1.3, (i + 1) * 0.31], [-1.3, (i + 1) * 0.31]];
      out.push({ pts: q.map(([x, z]) => rot(x, z, a0)), angle: a0 });
    }
  } else if (v % 5 === 3) {
    // six wedges round the threshing floor
    for (let i = 0; i < 6; i++) {
      const a = a0 + (i * Math.PI) / 3;
      const b = a + Math.PI / 3;
      out.push({ pts: [[0, 0], [1.4 * Math.cos(a), 1.4 * Math.sin(a)], [1.4 * Math.cos(b), 1.4 * Math.sin(b)]], angle: a + Math.PI / 6 + Math.PI / 2 });
    }
  } else {
    // two big fields either side of a crooked lane
    const lane: Array<[number, number]> = [[-1.3, 0.1], [-0.4, -0.08], [0.35, 0.12], [1.3, -0.06]];
    const top = [[-1.3, -1.3], [1.3, -1.3], ...[...lane].reverse()] as Array<[number, number]>;
    const bottom = [...lane, [1.3, 1.3], [-1.3, 1.3]] as Array<[number, number]>;
    out.push({ pts: top.map(([x, z]) => rot(x, z, a0)), angle: a0 + Math.PI / 2 });
    out.push({ pts: bottom.map(([x, z]) => rot(x, z, a0)), angle: a0 + 0.5 });
  }
  return out;
}

function paintWheat(ctx: CanvasRenderingContext2D, kit: ArtKit, rng: Rng, v: number) {
  if (v % 5 === 0) {
    ctx.drawImage(kit.tiles.wheat.map.image as Img, 0, 0, SIZE, SIZE);
    return;
  }
  ctx.fillStyle = '#76603a';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const golds = [[204, 152, 48], [190, 138, 44], [216, 168, 62], [178, 128, 46], [226, 182, 76]];
  fieldLayout(v, rng).forEach((f, i) => {
    const [r, g, b] = golds[(i + v) % golds.length];
    ctx.save();
    ctx.beginPath();
    f.pts.forEach(([x, z], k) => (k ? ctx.lineTo(...P(x, z)) : ctx.moveTo(...P(x, z))));
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.translate(SIZE / 2, SIZE / 2);
    ctx.rotate(f.angle);
    for (let y = -SIZE; y < SIZE; y += 17) {
      ctx.fillStyle = 'rgba(112,72,22,0.5)';
      ctx.fillRect(-SIZE, y + rng() * 2, SIZE * 2, 5);
      ctx.fillStyle = 'rgba(255,222,120,0.32)';
      ctx.fillRect(-SIZE, y + 8 + rng() * 2, SIZE * 2, 4);
    }
    ctx.rotate(-f.angle);
    ctx.translate(-SIZE / 2, -SIZE / 2);
    // the lane round every parcel
    ctx.strokeStyle = '#76603a';
    ctx.lineWidth = 26;
    ctx.beginPath();
    f.pts.forEach(([x, z], k) => (k ? ctx.lineTo(...P(x, z)) : ctx.moveTo(...P(x, z))));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  });
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(90,60,20,0.25)' : 'rgba(255,230,140,0.22)';
    ctx.fillRect(rng() * SIZE, rng() * SIZE, 2 + rng() * 3, 2 + rng() * 5);
  }
  // threshing floor under the number
  ctx.fillStyle = '#8a7044';
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE / 2, UNIT * 0.36, 0, Math.PI * 2);
  ctx.fill();
  blot(ctx, rng, 0, 0, 0.3, '176,146,92', 0.6);
}

/** A shifted, enlarged window onto a painted tile: same light direction, different arrangement. */
function window_(ctx: CanvasRenderingContext2D, img: Img, ox: number, oy: number, k: number) {
  ctx.drawImage(img, -ox * SIZE * (k - 1), -oy * SIZE * (k - 1), SIZE * k, SIZE * k);
}

export function paintGround(kit: ArtKit, biome: ResourceType, seed: string, v: number): GroundPaint {
  const rng = seededRng(`ground::${seed}`);
  const colour = canvas();
  const ctx = colour.getContext('2d')!;
  const relief = canvas();
  const nctx = relief.getContext('2d')!;
  const base = kit.tiles[biome];

  if (biome === 'ore' || biome === 'brick') {
    const surf = kit.surfaces.sand;
    // same origin for colour and relief so the bumps sit on the rocks that cast them
    const origin = seededRng(`origin::${seed}`);
    const again = seededRng(`origin::${seed}`);
    if (biome === 'ore') paintOre(ctx, kit, mixed(origin, rng), v);
    else paintBrick(ctx, kit, mixed(origin, rng), v);
    tile(nctx, surf.normal.image as Img, 1.7, again);
  } else if (biome === 'sheep' || biome === 'wheat') {
    if (biome === 'sheep') paintPasture(ctx, kit, rng, v);
    else paintWheat(ctx, kit, rng, v);
    if (biome === 'wheat' && v % 5 === 0) nctx.drawImage(base.normal.image as Img, 0, 0, SIZE, SIZE);
    else tile(nctx, kit.surfaces.grass.normal.image as Img, 3, rng);
  } else {
    const ox = (v * 0.41 + rng() * 0.3) % 1;
    const oy = (v * 0.73 + rng() * 0.3) % 1;
    const k = 1.18 + (v % 3) * 0.12;
    window_(ctx, base.map.image as Img, ox, oy, k);
    window_(nctx, base.normal.image as Img, ox, oy, k);
    if (biome === 'wood') {
      // clearings, leaf litter and autumn pockets move from hex to hex
      const litter = ['176,132,60', '96,130,48', '150,84,36', '60,92,50', '170,150,80', '40,70,40'][v % 6];
      for (let i = 0; i < 3; i++) {
        const [x, z] = spot(rng, 0.44, 0.66);
        blot(ctx, rng, x, z, 0.22, litter, 0.5);
      }
      trail(ctx, rng, rng() * Math.PI * 2, '128,100,62', 26);
    }
  }

  const map = new THREE.CanvasTexture(colour);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = base.map.anisotropy;
  const normal = new THREE.CanvasTexture(relief);
  normal.anisotropy = base.map.anisotropy;
  let pixels: Uint8ClampedArray | undefined;
  if (biome === 'wheat') {
    const small = canvas(128);
    const sctx = small.getContext('2d', { willReadFrequently: true })!;
    sctx.drawImage(colour, 0, 0, 128, 128);
    pixels = sctx.getImageData(0, 0, 128, 128).data;
  }
  return { map, normal, pixels, dispose: () => { map.dispose(); normal.dispose(); } };
}

/** first two draws (the scan origin) come from `first`, everything after from `rest` */
function mixed(first: Rng, rest: Rng): Rng {
  let n = 0;
  return () => (n++ < 2 ? first() : rest());
}
