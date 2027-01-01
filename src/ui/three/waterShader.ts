/**
 * Mediterranean sea and sky.
 *
 * The shoreline distance uses a fixed 30-slot hex loop (fits both the 4P and the 5-6P island) and the same
 * coastNoise() as the beach mesh, so foam breaks exactly where the modelled sand meets y = 0. Near the shore
 * the surface is translucent and the real seabed geometry shows through; absorption takes over with depth.
 */

import * as THREE from 'three';
import { COAST_NOISE_GLSL } from './noise';

export const MAX_HEX_UNIFORMS = 30;

/** The one sun: shadows, painted tiles, ocean glitter and sky rotation all agree with this vector. */
export const KEY_LIGHT_DIRECTION = new THREE.Vector3(-0.74, 0.62, 0.42).normalize();

export interface OceanHandle {
  mesh: THREE.Mesh;
  uniforms: { uTime: { value: number } };
  setIslandHexes: (centers: Array<{ x: number; z: number }>, hexRadius: number) => void;
  dispose: () => void;
}

export interface SkyDomeHandle {
  mesh: THREE.Mesh;
  uniforms: { uTime: { value: number } };
  dispose: () => void;
}

/** Swell height, shared with the ship animation so hulls ride the same waves that are drawn. */
export function oceanHeight(x: number, z: number, t: number): number {
  return (
    Math.sin(x * 0.42 + z * 0.24 + t * 0.85) * 0.034 +
    Math.cos(x * 0.3 - z * 0.46 + t * 0.68) * 0.026 +
    Math.sin((x * 0.6 - z * 0.8) * 0.9 + t * 1.12) * 0.013
  );
}

const VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vW;
  varying float vH;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vH = sin(wp.x * 0.42 + wp.z * 0.24 + uTime * 0.85) * 0.034
       + cos(wp.x * 0.30 - wp.z * 0.46 + uTime * 0.68) * 0.026
       + sin((wp.x * 0.6 - wp.z * 0.8) * 0.9 + uTime * 1.12) * 0.013;
    wp.y += vH;
    vW = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec2 uHexCenters[30];
  uniform int uHexCount;
  uniform float uHexRadius;
  varying vec3 vW;
  varying float vH;

  ${COAST_NOISE_GLSL}

  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  const mat2 TURN = mat2(1.62, 1.28, -1.28, 1.62); // rotate octaves so the lattice never lines up
  float fbm(vec2 p) { vec2 a = TURN * p, b = TURN * a; return vnoise(p) * 0.5 + vnoise(a + 4.7) * 0.32 + vnoise(b + 9.2) * 0.18; }

  // Pointy-top hex (corners on +-Z), matching the board layout.
  float sdHex(vec2 p, float r) {
    const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
    p = abs(p.yx);
    p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
    p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
    return length(p) * sign(p.y);
  }
  float shoreDist(vec2 p) {
    float d = 999.0, r = uHexRadius * 0.8660254;
    for (int i = 0; i < 30; i++) { if (i >= uHexCount) break; d = min(d, sdHex(p - uHexCenters[i], r)); }
    return d;
  }

  // Directional chop: a handful of crossed wave trains plus noise, returned as a height.
  float chop(vec2 p, float t) {
    vec2 q = p + 0.35 * vec2(vnoise(p * 0.7 + t * 0.10), vnoise(p * 0.7 - t * 0.08));
    float h = 0.0;
    h += sin(dot(q, vec2(1.25, 0.62)) * 1.3 + t * 1.15) * 0.30;
    h += sin(dot(q, vec2(0.72, -1.18)) * 1.9 - t * 1.35) * 0.20;
    h += sin(dot(q, vec2(-0.9, 1.5)) * 2.9 + t * 1.9) * 0.11;
    h += (vnoise(q * 3.4 + vec2(t * 0.5, -t * 0.35)) - 0.5) * 0.42;
    h += (vnoise(q * 7.5 - vec2(t * 0.7, t * 0.55)) - 0.5) * 0.20;
    return h;
  }

  // Refracted light web on the seabed.
  float caustics(vec2 p, float t) {
    mat2 m = mat2(-2.0, -1.0, 3.0, -2.0) * 0.5 * 0.72;
    vec3 k = vec3(p * 1.5, t * 0.42);
    k.xy += 0.25 * vec2(sin(t * 0.4 + p.y), cos(t * 0.35 + p.x));
    float a, b, c;
    k.xy *= m; a = length(0.5 - fract(k.xy + k.z * 0.35));
    k.xy *= m; b = length(0.5 - fract(k.xy - k.z * 0.28 + 0.3));
    k.xy *= m; c = length(0.5 - fract(k.xy + k.z * 0.22 + 0.7));
    return pow(min(min(a, b), c), 5.0) * 26.0;
  }

  void main() {
    vec2 p = vW.xz;
    float far = length(p);
    vec3 V = normalize(cameraPosition - vW), L = normalize(uSunDir);

    float e = 0.05;
    float h0 = chop(p, uTime), hx = chop(p + vec2(e, 0.0), uTime), hz = chop(p + vec2(0.0, e), uTime);
    float ns = mix(0.105, 0.02, smoothstep(18.0, 110.0, far));
    vec3 N = normalize(vec3((h0 - hx) * ns / e, 1.0, (h0 - hz) * ns / e));

    float sd = uHexCount == 0 ? far - 8.5 : shoreDist(p);
    float off = sd - waterlineOffset(p);          // 0 on the waterline, grows seaward
    float depth = max(0.0, off * 0.30 + off * off * 0.07);

    // Absorption: clear -> turquoise -> deep blue
    vec3 shallow = vec3(0.16, 0.70, 0.66), mid = vec3(0.035, 0.42, 0.56), deep = vec3(0.012, 0.155, 0.335), abyss = vec3(0.008, 0.10, 0.25);
    float patchy = fbm(p * 0.35 + 3.0);
    float d2 = depth * (0.88 + patchy * 0.28);
    vec3 col = mix(shallow, mid, 1.0 - exp(-d2 * 1.25));
    col = mix(col, deep, 1.0 - exp(-d2 * 0.34));
    col = mix(col, abyss, smoothstep(10.0, 60.0, far) * 0.7);
    col *= 0.93 + 0.14 * patchy;

    float c1 = caustics(p + N.xz * 0.5, uTime);
    float seen = exp(-depth * 1.5);
    col += vec3(0.55, 0.72, 0.58) * c1 * seen * 0.34;
    col += vec3(0.03, 0.10, 0.09) * clamp(h0 + 0.2, 0.0, 0.9) * (0.3 + seen);

    // Sky mirror and a narrow sun path
    vec3 Rf = reflect(-V, N);
    float up = clamp(Rf.y, 0.0, 1.0);
    vec3 sky = mix(vec3(0.66, 0.80, 0.90), vec3(0.20, 0.44, 0.74), pow(up, 0.55));
    float fr = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(N, V)), 5.0);
    col = mix(col, sky, clamp(fr * 1.15, 0.0, 0.85));
    float s = max(0.0, dot(Rf, L));
    col += vec3(1.0, 0.90, 0.72) * (pow(s, 260.0) * 1.6 + pow(s, 40.0) * 0.10);

    // Surf: a washing edge, then two thin breaking lines that travel shoreward and break into lace
    float lace = fbm(p * 5.2 + vec2(uTime * 0.12, -uTime * 0.09));
    float wash = 0.05 + 0.045 * sin(uTime * 0.9 + p.x * 0.6 + p.y * 0.4);
    float foam = (1.0 - smoothstep(0.0, 0.10 + wash, off + (lace - 0.5) * 0.14)) * 0.95;
    for (int i = 0; i < 2; i++) {
      float ph = fract(uTime * 0.085 + float(i) * 0.5 + coastNoise(p * 0.35) * 0.12);
      float pos = mix(1.05, 0.08, ph);
      float w = mix(0.030, 0.085, ph);
      float line = 1.0 - smoothstep(0.0, w, abs(off - pos + (lace - 0.5) * 0.16));
      foam = max(foam, line * smoothstep(0.34, 0.66, lace + ph * 0.18) * sin(ph * 3.1416) * 0.85);
    }
    foam *= step(0.0, off + 0.35);
    col = mix(col, vec3(0.95, 0.97, 0.96), clamp(foam, 0.0, 1.0) * 0.92);
    // sparse whitecaps on the open sea
    col += vec3(0.30, 0.34, 0.36) * smoothstep(0.055, 0.075, vH) * smoothstep(0.62, 0.80, lace) * smoothstep(3.0, 7.0, off) * 0.5;

    col = mix(col, vec3(0.60, 0.755, 0.87), smoothstep(60.0, 190.0, far));
    float alpha = clamp(max(0.30 + 0.70 * (1.0 - exp(-depth * 2.6)), foam) + fr * 0.4, 0.0, 1.0);
    alpha = mix(alpha, 1.0, smoothstep(1.0, 2.3, off)); // the modelled shelf ends out there
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createMediterraneanOcean(): OceanHandle {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: KEY_LIGHT_DIRECTION.clone() },
    uHexCenters: { value: Array.from({ length: MAX_HEX_UNIFORMS }, () => new THREE.Vector2(9999, 9999)) },
    uHexCount: { value: 0 },
    uHexRadius: { value: 2.214 },
  };
  // dense grid near the island where ships ride the swell, stretched towards the horizon
  const geo = new THREE.PlaneGeometry(2, 2, 150, 150);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const s = (v: number) => v * 34 + Math.sign(v) * Math.pow(Math.abs(v), 5) * 190;
    p.setXYZ(i, s(p.getX(i)), 0, s(p.getZ(i)));
  }
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mediterranean_ocean';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.raycast = () => {};
  return {
    mesh,
    uniforms,
    setIslandHexes: (centers, hexRadius) => {
      const n = Math.min(MAX_HEX_UNIFORMS, centers.length);
      for (let i = 0; i < MAX_HEX_UNIFORMS; i++) {
        if (i < n) uniforms.uHexCenters.value[i].set(centers[i].x, centers[i].z);
        else uniforms.uHexCenters.value[i].set(9999, 9999);
      }
      uniforms.uHexCount.value = n;
      uniforms.uHexRadius.value = hexRadius;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/** Azimuth of the brightest texel of an equirectangular sky, so the photo's sun can be turned onto ours. */
export function skySunAzimuth(tex: THREE.DataTexture): number {
  const { width, height } = tex.image as { width: number; height: number };
  const data = tex.image.data as unknown as Uint16Array | Float32Array;
  const half = data instanceof Uint16Array;
  let sx = 0;
  let sy = 0;
  let sum = 0;
  for (let y = 0; y < height / 2; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const v = half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i];
      if (v < 4.5) continue;
      const a = (x / width) * Math.PI * 2;
      sx += Math.cos(a) * v;
      sy += Math.sin(a) * v;
      sum += v;
    }
  }
  return sum > 0 ? Math.atan2(sy, sx) : 0;
}

/** Visible sky: the HDR photo above the horizon, melting into the sea haze below it. */
export function createSkyDome(hdr: THREE.Texture | null, rotation: number): SkyDomeHandle {
  const uniforms = {
    uTime: { value: 0 },
    uSky: { value: hdr },
    uHas: { value: hdr ? 1 : 0 },
    uRot: { value: rotation },
    uSunDir: { value: KEY_LIGHT_DIRECTION.clone() },
  };
  const geo = new THREE.SphereGeometry(280, 48, 32);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uSky; uniform float uHas; uniform float uRot; uniform vec3 uSunDir; uniform float uTime;
      varying vec3 vD;
      void main() {
        vec3 d = normalize(vD);
        vec3 haze = vec3(0.60, 0.755, 0.87);
        vec3 col = mix(haze, vec3(0.17, 0.42, 0.74), smoothstep(0.0, 0.7, d.y));
        if (uHas > 0.5) {
          float a = atan(d.z, d.x) + uRot;
          vec2 uv = vec2(fract(a * 0.15915494 + 0.5), asin(clamp(max(d.y, 0.01), -1.0, 1.0)) * 0.31830989 + 0.5);
          col = textureLod(uSky, uv, 0.0).rgb * 0.95;
        }
        col += vec3(1.0, 0.85, 0.6) * pow(max(0.0, dot(d, normalize(uSunDir))), 40.0) * 0.25;
        col = mix(haze, col, smoothstep(0.0, 0.16, d.y));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mediterranean_sky';
  mesh.renderOrder = -10;
  mesh.raycast = () => {};
  return { mesh, uniforms, dispose: () => { geo.dispose(); mat.dispose(); } };
}
