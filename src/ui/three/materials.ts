/**
 * Shared shading for the island.
 *
 * Hex ground = painted tile (locked orientation, inset UVs) + true tangent-space normal map, blended into
 * triplanar scanned rock / clay / sand / turf wherever the sculpted terrain gets steep, plus flagstone
 * seams that are computed per pixel from the hex shape. Neighbouring hexes evaluate the same world-space
 * function, so the footpaths run through without a visible joint.
 */

import * as THREE from 'three';
import type { ResourceType } from '../../types';
import type { ArtKit, SurfaceKey } from './modelRegistry';
import { COAST_NOISE_GLSL } from './noise';

/** One clock for every wind-driven shader. Board3D advances it only while animations are on. */
export const windTime = { value: 0 };

export const PAD_RADIUS = 0.34;
export const SEAM_START = 0.88;

const TRI_FN = /* glsl */ `
  // triplanar tangent-space normal map (whiteout blend); n and the result are in world space
  vec3 hxTriN(sampler2D t, vec3 p, vec3 n, float k) {
    vec3 w = pow(abs(n), vec3(5.0)); w /= (w.x + w.y + w.z);
    vec3 tx = texture2D(t, p.zy).xyz * 2.0 - 1.0, ty = texture2D(t, p.xz).xyz * 2.0 - 1.0, tz = texture2D(t, p.xy).xyz * 2.0 - 1.0;
    tx = vec3(tx.xy * k + n.zy, abs(tx.z) * n.x);
    ty = vec3(ty.xy * k + n.xz, abs(ty.z) * n.y);
    tz = vec3(tz.xy * k + n.xy, abs(tz.z) * n.z);
    return normalize(tx.zyx * w.x + ty.xzy * w.y + tz * w.z);
  }
  vec3 hxTri(sampler2D t, vec3 p, vec3 n) {
    vec3 w = pow(abs(n), vec3(5.0)); w /= (w.x + w.y + w.z);
    return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
  }
  float hxLum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
`;

interface BiomeLook {
  surface: SurfaceKey;
  scale: number;
  /** slope (1 - n.y) where the scanned surface starts / fully replaces the paint */
  slope: [number, number];
  tint: number;
  /** 0 keeps the scan's own colour, 1 recolours it fully with tint */
  recolour: number;
  /** strength of the triplanar normal map */
  bump: number;
  normalScale: number;
  /** height (world units) where the scan takes over regardless of slope; used for turf hills and massifs */
  lift: [number, number];
  strata: number;
  snow: number;
  paintGain: number;
}

const LOOK: Record<ResourceType, BiomeLook> = {
  // Dolomites reference: pale vertical faces, snow only where it can lie.
  ore: { surface: 'cliff', scale: 0.62, slope: [0.06, 0.2], tint: 0xb9b4ad, recolour: 0.78, bump: 1.25, normalScale: 1.2, lift: [0.05, 0.24], strata: 0, snow: 1, paintGain: 1.02 },
  // Eroded clay reference: fluted walls with warm strata and a sunlit bench between each step.
  brick: { surface: 'clay', scale: 0.5, slope: [0.1, 0.32], tint: 0xd0764a, recolour: 0.45, bump: 1.2, normalScale: 1.1, lift: [9, 10], strata: 0.16, snow: 0, paintGain: 1.08 },
  // Erg Chebbi reference: smooth lit flank, rippled shadow flank, one hard crest.
  desert: { surface: 'ripples', scale: 0.55, slope: [0.02, 0.12], tint: 0xe3a862, recolour: 1, bump: 0.8, normalScale: 0.9, lift: [0.1, 0.22], strata: 0, snow: 0, paintGain: 1.02 },
  // Forest reference: rounded turf cones rising out of a layered canopy.
  wood: { surface: 'grass', scale: 0.8, slope: [0.5, 0.9], tint: 0x66803a, recolour: 0.9, bump: 1.8, normalScale: 1.1, lift: [0.07, 0.17], strata: 0, snow: 0, paintGain: 1.3 },
  sheep: { surface: 'grass', scale: 0.8, slope: [0.2, 0.5], tint: 0x86b04a, recolour: 0.94, bump: 1, normalScale: 0.9, lift: [0.3, 0.5], strata: 0, snow: 0, paintGain: 1.06 },
  wheat: { surface: 'grass', scale: 0.8, slope: [0.3, 0.6], tint: 0xc79a3e, recolour: 0.95, bump: 1, normalScale: 1.2, lift: [9, 10], strata: 0, snow: 0, paintGain: 1.08 },
};

export interface HexGroundMaterial extends THREE.MeshStandardMaterial {
  userData: { biome: ResourceType; uLift: { value: number }; uDim: { value: number }; uGlow: { value: number } };
}

export function createHexGroundMaterial(kit: ArtKit, biome: ResourceType, hexRadius: number, tint: THREE.Color, own?: { map: THREE.Texture; normal: THREE.Texture }): HexGroundMaterial {
  const look = LOOK[biome];
  const paint = own ?? kit.tiles[biome];
  const mat = new THREE.MeshStandardMaterial({
    map: paint.map,
    normalMap: paint.normal,
    normalScale: new THREE.Vector2(look.normalScale, look.normalScale),
    color: tint.clone().multiplyScalar(look.paintGain),
    roughness: 0.94,
    metalness: 0,
    envMapIntensity: 0.75,
  }) as unknown as HexGroundMaterial;
  const uniforms = {
    uLift: { value: 0 },
    uDim: { value: 0 },
    uGlow: { value: 0 },
    uR: { value: hexRadius },
    uTri: { value: kit.surfaces[look.surface].map },
    uTriN: { value: kit.surfaces[look.surface].normal },
    uPath: { value: kit.surfaces.path.map },
    uPathN: { value: kit.surfaces.path.normal },
    uTint: { value: new THREE.Color(look.tint).multiply(tint) },
    uTriCfg: { value: new THREE.Vector4(look.scale, look.recolour, look.bump, look.strata) },
    uSlope: { value: new THREE.Vector4(look.slope[0], look.slope[1], look.lift[0], look.lift[1]) },
    uSnow: { value: look.snow },
  };
  mat.userData = { biome, uLift: uniforms.uLift, uDim: uniforms.uDim, uGlow: uniforms.uGlow };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aAo; attribute float aEdge;
        uniform float uLift;
        varying vec3 vHxL; varying vec3 vHxW; varying vec3 vHxN; varying float vHxAo;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.y += uLift * (1.0 - smoothstep(0.84, 0.97, aEdge));
        vHxL = position; vHxAo = aAo; vHxN = normal;
        vHxW = (modelMatrix * vec4(position, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uR; uniform sampler2D uTri; uniform sampler2D uTriN; uniform sampler2D uPath; uniform sampler2D uPathN;
        uniform vec3 uTint; uniform vec4 uTriCfg; uniform vec4 uSlope; uniform float uSnow; uniform float uDim; uniform float uGlow;
        varying vec3 vHxL; varying vec3 vHxW; varying vec3 vHxN; varying float vHxAo;
        float hxPath, hxTriLum, hxSteep, hxSnowAmt, hxEdge;
        ${TRI_FN}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 n = normalize(vHxN);
          vec2 q = abs(vHxL.xz);
          float inr = uR * 0.8660254;
          hxEdge = max(q.x, q.x * 0.5 + q.y * 0.8660254) / inr;
          float corner = min(length(q - vec2(0.0, uR)), length(q - vec2(inr, uR * 0.5))) / uR;
          vec2 wp = vec2(vHxW.x, -vHxW.z);
          float wear = texture2D(uPath, wp * 0.13).g - 0.45;

          // scanned surface on slopes and raised land
          vec3 tri = hxTri(uTri, vHxW * uTriCfg.x, n);
          hxTriLum = hxLum(tri);
          vec3 rec = uTint * (0.35 + hxTriLum * 1.55);
          tri = mix(tri * 1.35, rec, uTriCfg.y);
          if (uTriCfg.w > 0.0) {
            float s = vHxL.y * 30.0 + (hxTriLum - 0.4) * 2.2 + wear * 1.5;
            tri *= 1.0 + uTriCfg.w * sin(s) + uTriCfg.w * 0.6 * sin(s * 2.37 + 1.0);
          }
          float slope = 1.0 - n.y;
          hxSteep = smoothstep(uSlope.x, uSlope.y, slope + (hxTriLum - 0.45) * 0.10);
          hxSteep = max(hxSteep, smoothstep(uSlope.z, uSlope.w, vHxL.y + (hxTriLum - 0.45) * 0.10));
          diffuseColor.rgb = mix(diffuseColor.rgb, tri, hxSteep);

          // snow settles on ledges above the tree line, never on the faces
          hxSnowAmt = uSnow * smoothstep(0.30, 0.52, vHxL.y + (hxTriLum - 0.5) * 0.35)
                    * smoothstep(0.50, 0.70, n.y + (hxTriLum - 0.45) * 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.90, 0.95), hxSnowAmt);

          // worn flagstone seam between hexes, rounded plaza at each intersection, soft dark crevice beside it
          float e = hxEdge + wear * 0.05;
          float pad = corner + wear * 0.035;
          float band = smoothstep(0.934, 0.950, e);
          float plaza = 1.0 - smoothstep(0.104, 0.118, pad);
          hxPath = max(band, plaza);
          float crev = max(smoothstep(0.895, 0.936, e) * (1.0 - band), (1.0 - smoothstep(0.112, 0.150, pad)) * (1.0 - plaza)) * (1.0 - hxPath);
          vec3 stone = texture2D(uPath, wp * 0.62).rgb;
          float sl = hxLum(stone);
          stone = mix(stone, vec3(sl) * vec3(1.16, 1.0, 0.80), 0.6) * 1.34;
          float rim = plaza * smoothstep(0.082, 0.104, pad);
          stone *= 1.0 - rim * 0.28;
          diffuseColor.rgb *= 1.0 - crev * 0.42;
          diffuseColor.rgb = mix(diffuseColor.rgb, stone, hxPath);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(hxLum(diffuseColor.rgb)) * vec3(0.50, 0.48, 0.50), uDim * (1.0 - hxPath * 0.6));
        }`)
      .replace('#include <normal_fragment_maps>', `
        {
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale * (1.0 - hxSteep);
          vec3 pathN = texture2D(uPathN, vec2(vHxW.x, -vHxW.z) * 0.62).xyz * 2.0 - 1.0;
          mapN = normalize(mix(mapN, vec3(pathN.xy * 0.9, pathN.z), hxPath));
          normal = normalize(tbn * mapN);
          vec3 triW = hxTriN(uTriN, vHxW * uTriCfg.x, normalize(vHxN), uTriCfg.z * (1.0 - hxSnowAmt * 0.6));
          normal = normalize(mix(normal, normalize((viewMatrix * vec4(triW, 0.0)).xyz), hxSteep * (1.0 - hxPath)));
        }`)
      .replace('#include <aomap_fragment>', `
        {
          float ao = mix(vHxAo, 1.0, hxPath * 0.7);
          reflectedLight.indirectDiffuse *= ao;
          reflectedLight.directDiffuse *= mix(0.62, 1.0, ao);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // dice-roll harvest light: a warm wave that hugs the rim of the tile
        totalEmissiveRadiance += vec3(1.0, 0.70, 0.22) * uGlow * smoothstep(0.66, 0.92, hxEdge) * (1.0 - smoothstep(0.97, 1.0, hxEdge)) * 1.5;`);
  };
  mat.customProgramCacheKey = () => 'hexhaven-ground-v1';
  return mat;
}

/** Shoreline: limestone cliff -> dry sand -> wet sand -> submerged shelf, all from one height profile. */
export function createCoastMaterial(kit: ArtKit): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, envMapIntensity: 0.7, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uRock: { value: kit.surfaces.coast.map },
      uSand: { value: kit.surfaces.sand.map },
      uRip: { value: kit.surfaces.ripples.map },
      uRockN: { value: kit.surfaces.coast.normal },
      uRipN: { value: kit.surfaces.ripples.normal },
      uTime: windTime,
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHxW; varying vec3 vHxN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHxW = (modelMatrix * vec4(position, 1.0)).xyz; vHxN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uRock; uniform sampler2D uSand; uniform sampler2D uRip; uniform float uTime;
        uniform sampler2D uRockN; uniform sampler2D uRipN;
        varying vec3 vHxW; varying vec3 vHxN; float hxSteepC; ${TRI_FN}`)
      .replace('#include <map_fragment>', `
        {
          vec3 n = normalize(vHxN);
          vec3 rock = hxTri(uRock, vHxW * 0.55, n);
          float rl = hxLum(rock);
          rock = mix(rock, vec3(rl) * vec3(1.10, 0.98, 0.80), 0.35) * 1.45;
          float sg = hxLum(texture2D(uSand, vHxW.xz * 0.5).rgb), rp = hxLum(texture2D(uRip, vHxW.xz * 0.45).rgb);
          vec3 sand = vec3(0.86, 0.72, 0.50) * (0.62 + sg * 0.55) * (0.72 + rp * 0.55);
          float steep = smoothstep(0.16, 0.42, (1.0 - n.y) + (rl - 0.42) * 0.25);
          float y = vHxW.y;
          float wet = smoothstep(-0.30, -0.02, y) * (1.0 - smoothstep(0.03, 0.10, y + (sg - 0.5) * 0.05 + sin(uTime * 0.9 + vHxW.x * 0.6 + vHxW.z * 0.4) * 0.012));
          sand *= mix(vec3(1.0), vec3(0.62, 0.60, 0.58), wet);
          // pebbled shelf further out
          sand = mix(sand, sand * vec3(0.80, 0.86, 0.82) * (0.7 + sg * 0.6), smoothstep(-0.1, -0.6, y));
          diffuseColor.rgb = mix(sand, rock * mix(1.0, 0.66, wet), steep);
          hxSteepC = steep;
        }`)
      .replace('#include <normal_fragment_maps>', `
        {
          vec3 n0 = normalize(vHxN);
          vec3 a = hxTriN(uRockN, vHxW * 0.55, n0, 1.1), b = hxTriN(uRipN, vHxW * 0.45, n0, 0.7);
          normal = normalize((viewMatrix * vec4(mix(b, a, hxSteepC), 0.0)).xyz);
        }`);
  };
  mat.customProgramCacheKey = () => 'hexhaven-coast-v1';
  return mat;
}

/** Triplanar rock for the scanned boulders (they ship without UVs); tint comes from the instance colour. */
export function createBoulderMaterial(kit: ArtKit): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, envMapIntensity: 0.7 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRock = { value: kit.surfaces.coast.map };
    sh.uniforms.uRockN = { value: kit.surfaces.coast.normal };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHxO; varying vec3 vHxN; varying float vHxY;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vHxO = position; vHxN = normal; vHxY = position.y;
        #ifdef USE_INSTANCING
          vHxO *= length(instanceMatrix[0].xyz); vHxO += instanceMatrix[3].xyz; vHxN = normalize(mat3(instanceMatrix) * normal);
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uRock; uniform sampler2D uRockN; varying vec3 vHxO; varying vec3 vHxN; varying float vHxY; ${TRI_FN}`)
      .replace('#include <map_fragment>', `
        { vec3 r = hxTri(uRock, vHxO * 1.3, normalize(vHxN)); 
          diffuseColor.rgb *= (0.42 + hxLum(r) * 1.5) * mix(0.55, 1.0, smoothstep(-0.5, 0.05, vHxY)); }`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(hxTriN(uRockN, vHxO * 1.3, normalize(vHxN), 1.0), 0.0)).xyz);');
  };
  mat.customProgramCacheKey = () => 'hexhaven-boulder-v1';
  return mat;
}

/**
 * Alpha-cut foliage with layered wind: slow trunk lean, mid-frequency bough sway, fast leaf flutter at the tips.
 * Normals are authored (spherical / upward), so back faces must not flip them.
 */
export function createFoliageMaterial(
  map: THREE.Texture | null,
  opts: { sway: number; flutter: number; alphaTest?: number; key: string; translucency?: number; wave?: number },
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map, color: 0xffffff, vertexColors: true, alphaTest: map ? opts.alphaTest ?? 0.42 : 0, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.8,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = windTime;
    sh.uniforms.uSway = { value: new THREE.Vector4(opts.sway, opts.flutter, opts.translucency ?? 0.18, opts.wave ?? 0) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind; uniform vec4 uSway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 o = vec3(0.0);
          #ifdef USE_INSTANCING
            o = instanceMatrix[3].xyz;
          #endif
          vec3 w = (modelMatrix * vec4(o, 1.0)).xyz;
          float hgt = max(0.0, position.y), ph = w.x * 1.7 + w.z * 2.3;
          float gust = 0.55 + 0.45 * sin(uWind * 0.55 + w.x * 0.35 - w.z * 0.25);
          float lean = (sin(uWind * 1.15 + ph) * 0.65 + sin(uWind * 2.3 + ph * 1.7) * 0.35) * gust;
          float wave = sin(uWind * 1.9 - w.x * 1.6 - w.z * 0.7);
          transformed.x += (lean + wave * uSway.w) * uSway.x * hgt * hgt;
          transformed.z += cos(uWind * 0.95 + ph * 1.3) * uSway.x * 0.6 * hgt * hgt * gust;
          transformed.y += sin(uWind * 4.1 + ph + position.x * 21.0 + position.z * 17.0) * uSway.y * hgt * gust;
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uSway;')
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal = normalize(vNormal); nonPerturbedNormal = normal;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * uSway.z;`);
  };
  mat.customProgramCacheKey = () => `hexhaven-foliage-${opts.key}`;
  return mat;
}

export { COAST_NOISE_GLSL };
