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
  /** highest screen position (NDC y) of the island's surrounding water */
  islandTop: (camera: THREE.Camera) => number;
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
  uniform float uHorizon;
  uniform float uSunX;
  uniform vec2 uRes;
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
    vec3 shallow = vec3(0.09, 0.50, 0.55), mid = vec3(0.018, 0.25, 0.43), deep = vec3(0.008, 0.115, 0.28), abyss = vec3(0.012, 0.09, 0.22);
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
    vec3 sky = mix(vec3(0.95, 0.46, 0.14), vec3(0.16, 0.28, 0.55), pow(up, 0.38));
    float fr = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(N, V)), 5.0);
    col = mix(col, sky, clamp(fr * 1.15, 0.0, 0.85));
    float s = max(0.0, dot(Rf, L));
    col += vec3(1.0, 0.62, 0.28) * (pow(s, 260.0) * 1.1 + pow(s, 40.0) * 0.07);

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

    float alpha = clamp(max(0.30 + 0.70 * (1.0 - exp(-depth * 2.6)), foam) + fr * 0.4, 0.0, 1.0);
    alpha = mix(alpha, 1.0, smoothstep(1.0, 2.3, off));
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    {
      vec2 ndc = gl_FragCoord.xy / uRes * 2.0 - 1.0;
      float below = uHorizon - ndc.y;
      if (below < 0.0) discard;
      float aspect = uRes.x / uRes.y;
      float dx = (ndc.x - uSunX) * aspect;
      float warm = exp(-below * 4.5);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.93, 0.53, 0.22), warm * 0.55);
      float seam = exp(-below * 30.0);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.98, 0.76, 0.36), seam);

      // Sun glade: waves seen in perspective, so the dashes are long and thin and pack towards the horizon.
      float sunR = min(0.5, aspect * 0.4);
      float depth = 1.0 / (below * 0.9 + 0.055);
      float wx = dx * depth;
      float sway = (vnoise(vec2(depth * 2.3, uTime * 0.35)) - 0.5) * 0.09;
      float n1 = vnoise(vec2(wx * 2.6 + uTime * 0.16, depth * 7.5 - uTime * 0.9));
      float n2 = vnoise(vec2(wx * 6.5 - uTime * 0.3, depth * 17.0 + uTime * 1.3));
      float n3 = vnoise(vec2(wx * 1.1, depth * 2.6 - uTime * 0.35));
      float wave = n1 * 0.55 + n2 * 0.3 + n3 * 0.15 + h0 * 0.35;
      float halfW = sunR * mix(0.72, 0.5, smoothstep(0.0, 0.35, below)) + max(0.0, below - 0.35) * 0.42;
      float across = abs(dx + sway * (0.3 + below)) / halfW;
      float core = exp(-across * across * 2.2);
      float skirt = exp(-across * across * 0.4);
      float reach = exp(-below * 0.5);
      float crest = smoothstep(0.47, 0.68, wave);
      float glint = smoothstep(0.63, 0.8, wave);
      // dark troughs give the crests their contrast
      gl_FragColor.rgb *= 1.0 - 0.3 * skirt * reach * (1.0 - smoothstep(0.36, 0.52, wave));
      vec3 amber = vec3(1.0, 0.50, 0.08), gold = vec3(1.0, 0.80, 0.30), hot = vec3(1.0, 0.96, 0.74);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, amber, clamp(crest * skirt * reach * 0.85, 0.0, 1.0));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, gold, clamp(crest * core * reach * 1.15, 0.0, 1.0));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, hot, glint * core * exp(-below * 0.6));
      // the molten foot of the reflected disc, broken up by the swell
      float foot = exp(-below * 11.0) * exp(-pow(abs(dx) / (sunR * 0.8), 4.0));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, hot, foot * (0.5 + 0.5 * smoothstep(0.3, 0.6, wave)));
      gl_FragColor.rgb += amber * core * reach * 0.16;
      // the sea away from the glade falls off to a deep evening blue
      float away = smoothstep(0.7, 2.4, across) * smoothstep(0.04, 0.5, below);
      gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.66, 0.72, 0.86), away);
      gl_FragColor.a = max(gl_FragColor.a, warm);
    }
  }
`;

export function createMediterraneanOcean(): OceanHandle {
  const uniforms = {
    uTime: { value: 0 },
    ...horizonUniforms,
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
    const s = (v: number) => v * 34 + Math.sign(v) * Math.pow(Math.abs(v), 7) * 2200;
    p.setXYZ(i, s(p.getX(i)), 0, s(p.getZ(i)));
  }
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mediterranean_ocean';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.raycast = () => {};
  const probe = new THREE.Vector3();
  return {
    mesh,
    uniforms,
    islandTop: (camera) => {
      let top = -10;
      const r = uniforms.uHexRadius.value * 1.5;
      for (let i = 0; i < uniforms.uHexCount.value; i++) {
        const c = uniforms.uHexCenters.value[i];
        for (let k = 0; k < 6; k++) {
          probe.set(c.x + Math.cos(k * 1.0472) * r, 0, c.y + Math.sin(k * 1.0472) * r).applyMatrix4(camera.matrixWorldInverse);
          if (probe.z < -1) top = Math.max(top, probe.applyMatrix4((camera as THREE.PerspectiveCamera).projectionMatrix).y);
        }
      }
      return top;
    },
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

/** Screen height (NDC) of the painted horizon, and the sun's screen x; shared by sky and sea. */
export const horizonUniforms = {
  uHorizon: { value: 0.34 },
  uSunX: { value: 0 },
  uRes: { value: new THREE.Vector2(1, 1) },
};

/**
 * Sunset backdrop drawn in screen space: crimson zenith, orange to gold horizon, a huge half-set sun
 * and thin dark cloud streaks. The sea fades into it at the same horizon line.
 */
export function createSkyDome(): SkyDomeHandle {
  const uniforms = { uTime: { value: 0 }, ...horizonUniforms };
  const geo = new THREE.PlaneGeometry(2, 2);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    depthWrite: false,
    depthTest: false,
    vertexShader: 'varying vec2 vN; void main(){ vN = position.xy; gl_Position = vec4(position.xy, 0.999, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uHorizon; uniform float uSunX; uniform vec2 uRes;
      varying vec2 vN;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      vec3 rgb(float r, float g, float b) { return vec3(r, g, b) / 255.0; }
      // one wind-drawn cloud: a thin blade, thick at one end, with a torn edge
      float streak(vec2 p, vec2 c, float len, float th) {
        vec2 q = p - c;
        float u = q.x / len;
        if (abs(u) >= 1.0) return 0.0;
        float taper = pow(1.0 - u * u, 1.4) * (0.55 + 0.45 * smoothstep(-1.0, 0.8, u));
        float tear = vn(vec2(q.x * 14.0 - uTime * 0.05, q.y * 60.0)) - 0.5;
        float w = th * taper * (1.0 + tear * 0.9);
        return smoothstep(w, w * 0.25, abs(q.y + tear * th * 0.6)) * smoothstep(0.0, 0.08, taper);
      }
      void main() {
        float aspect = uRes.x / uRes.y;
        vec2 p = vec2(vN.x * aspect, vN.y - uHorizon);
        float h = clamp(p.y / max(0.25, 1.0 - uHorizon), 0.0, 1.0);
        vec3 col = mix(rgb(250.0, 196.0, 88.0), rgb(242.0, 146.0, 46.0), smoothstep(0.0, 0.2, h));
        col = mix(col, rgb(212.0, 92.0, 31.0), smoothstep(0.18, 0.5, h));
        col = mix(col, rgb(174.0, 48.0, 27.0), smoothstep(0.48, 0.76, h));
        col = mix(col, rgb(142.0, 28.0, 25.0), smoothstep(0.74, 1.0, h));

        vec2 s = vec2(p.x - uSunX * aspect, p.y - 0.02);
        float r = min(0.5, aspect * 0.4);
        float d = length(s);
        col += rgb(255.0, 170.0, 50.0) * (exp(-max(0.0, d - r) * 5.5) * 0.42 + exp(-max(0.0, d - r) * 1.5) * 0.14);
        vec3 disc = mix(rgb(255.0, 214.0, 86.0), rgb(255.0, 243.0, 142.0), smoothstep(-0.05, 0.5, s.y));
        disc = mix(disc, rgb(255.0, 226.0, 104.0), smoothstep(0.72, 1.0, d / r));
        col = mix(col, disc, smoothstep(r + 0.008, r - 0.008, d));

        // the horizon haze swallows the foot of the disc
        col = mix(col, rgb(252.0, 206.0, 104.0), exp(-max(p.y, 0.0) * 16.0) * 0.6);

        float drift = sin(uTime * 0.021) * 0.05;
        vec3 ink = mix(rgb(176.0, 94.0, 28.0), rgb(226.0, 150.0, 40.0), smoothstep(0.0, 0.5, 0.5 - h));
        vec2 k = vec2(p.x - uSunX * aspect, p.y);
        float cl = streak(k, vec2(0.34 + drift, r * 0.64), r * 0.78, 0.030);
        cl = max(cl, streak(k, vec2(-r * 0.62 - drift, r * 0.22), r * 0.66, 0.022));
        cl = max(cl, streak(k, vec2(r * 0.18 + drift, r * 0.56), r * 0.34, 0.011));
        cl = max(cl, 0.5 * streak(k, vec2(r * 2.0 - drift, r * 0.4), r * 0.7, 0.014));
        cl = max(cl, 0.4 * streak(k, vec2(-r * 2.1 + drift, r * 0.75), r * 0.8, 0.012));
        col = mix(col, ink, cl * 0.9);
        col += (hash(vN * uRes) - 0.5) / 190.0;
        // under the horizon this is only what shows through clear water past the seabed: keep it sea-coloured
        col = mix(col, rgb(22.0, 112.0, 158.0), smoothstep(0.0, -0.12, p.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mediterranean_sky';
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  return { mesh, uniforms, dispose: () => { geo.dispose(); mat.dispose(); } };
}
