/** Canvas-painted lettering: number tokens and harbour sails. Everything else is a file in public/assets. */

import * as THREE from 'three';
import type { PortType } from '../../types';
import { seededRng } from './noise';

export interface LetteringKit {
  token: (num: number, pips: number) => THREE.CanvasTexture;
  sail: (portType: PortType) => THREE.CanvasTexture;
  dispose: () => void;
}

// A sturdy slab: thin strokes disappear at board distance and turn a 4 into a 1.
const DISPLAY_FONT = '"Bitter Variable", Bitter, Georgia, "Times New Roman", serif';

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

function canvasTexture(size: number, aniso: number, draw: (c: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  draw(cv.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

export function createLetteringKit(maxAnisotropy: number): LetteringKit {
  const aniso = Math.max(1, maxAnisotropy);
  const tokens = new Map<number, THREE.CanvasTexture>();
  const sails = new Map<PortType, THREE.CanvasTexture>();

  const token = (num: number, pips: number) => {
    const hit = tokens.get(num);
    if (hit) return hit;
    const hot = num === 6 || num === 8;
    const t = canvasTexture(512, aniso, (c, S) => {
      const rng = seededRng(`token-${num}`);
      const g = c.createRadialGradient(S * 0.42, S * 0.36, S * 0.05, S / 2, S / 2, S * 0.52);
      g.addColorStop(0, '#fbf3df');
      g.addColorStop(0.7, '#f1e3c3');
      g.addColorStop(1, '#d9c195');
      c.fillStyle = g;
      c.fillRect(0, 0, S, S);
      // fine turned-wood / bone grain
      for (let i = 0; i < 90; i++) {
        c.strokeStyle = `rgba(120,88,48,${0.03 + rng() * 0.05})`;
        c.lineWidth = 1 + rng() * 2;
        c.beginPath();
        const y = rng() * S;
        c.moveTo(0, y);
        c.bezierCurveTo(S * 0.3, y + (rng() - 0.5) * 26, S * 0.7, y + (rng() - 0.5) * 26, S, y + (rng() - 0.5) * 12);
        c.stroke();
      }
      const ink = hot ? '#a5150f' : '#241a12';
      c.strokeStyle = hot ? 'rgba(165,21,15,0.85)' : 'rgba(92,66,36,0.7)';
      c.lineWidth = 7;
      c.beginPath();
      c.arc(S / 2, S / 2, S * 0.43, 0, Math.PI * 2);
      c.stroke();
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      c.font = `700 ${num >= 10 ? 262 : 300}px ${DISPLAY_FONT}`;
      c.fillStyle = 'rgba(255,255,255,0.6)';
      c.fillText(String(num), S / 2 + 2, S * 0.625 + 4); // light lower edge: reads as engraved
      c.fillStyle = ink;
      c.fillText(String(num), S / 2, S * 0.625);
      for (let i = 0; i < pips; i++) {
        c.beginPath();
        c.arc(S / 2 + (i - (pips - 1) / 2) * 44, S * 0.755, 15, 0, Math.PI * 2);
        c.fill();
      }
    });
    tokens.set(num, t);
    return t;
  };

  const sail = (portType: PortType) => {
    const hit = sails.get(portType);
    if (hit) return hit;
    const info = PORT_LABEL[portType];
    const t = canvasTexture(512, aniso, (c, S) => {
      const rng = seededRng(`sail-${portType}`);
      const g = c.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#f8efdc');
      g.addColorStop(1, '#e6d5b2');
      c.fillStyle = g;
      c.fillRect(0, 0, S, S);
      // sewn canvas panels
      for (let i = 1; i < 6; i++) {
        c.strokeStyle = 'rgba(112,84,48,0.28)';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo((i * S) / 6, 0);
        c.lineTo((i * S) / 6, S);
        c.stroke();
      }
      for (let i = 0; i < 260; i++) {
        c.fillStyle = `rgba(124,94,52,${rng() * 0.05})`;
        c.fillRect(rng() * S, rng() * S, 2 + rng() * 50, 2);
      }
      c.fillStyle = info.accent;
      c.fillRect(0, 0, S, 34);
      c.fillRect(0, S - 34, S, 34);
      c.fillStyle = info.bandDark;
      c.fillRect(0, 34, S, 6);
      c.fillRect(0, S - 40, S, 6);
      drawPortEmblem(c, portType, S / 2, S * 0.32, 122);
      c.fillStyle = info.bandDark;
      c.font = `800 206px ${DISPLAY_FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      c.fillText(info.ratio, S / 2, S * 0.865);
    });
    sails.set(portType, t);
    return t;
  };

  return {
    token,
    sail,
    dispose: () => {
      for (const t of tokens.values()) t.dispose();
      for (const t of sails.values()) t.dispose();
    },
  };
}
