/**
 * Crystal-clear Mediterranean ocean and crisp late-afternoon sky dome shaders
 * for Hexhaven.
 *
 * Uses fixed-size uniform vec2 uHexCenters[30] + uniform int uHexCount with an
 * explicit bounded loop so dynamic 4P/6P shoreline seafoam compiles reliably
 * across all WebGL/ANGLE drivers.
 *
 * Safeguard 3: Unified low amber sun (~32° elevation) casts deep sculptural relief
 * across the island while horizon fog stays distant and crisp (zero orange washout).
 */

import * as THREE from 'three';

export const MAX_HEX_UNIFORMS = 30;

/**
 * Single unified late-afternoon sun vector (~32° elevation, west-southwest):
 * Drives the shadow-casting DirectionalLight, locked tile UV orientation,
 * terrain bump raking, sky glow, and ocean specular glints in complete agreement.
 */
export const KEY_LIGHT_DIRECTION = new THREE.Vector3(-0.74, 0.53, 0.42).normalize();
export const SUN_DIRECTION = KEY_LIGHT_DIRECTION.clone();

export interface OceanHandle {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uHexCenters: { value: THREE.Vector2[] };
    uHexCount: { value: number };
    uHexRadius: { value: number };
  };
  setIslandHexes: (centers: Array<{ x: number; z: number }>, hexRadius: number) => void;
  dispose: () => void;
}

export interface SkyDomeHandle {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
  };
  dispose: () => void;
}

const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying float vWaveH;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float dist = length(wp.xz);
    float swellAmp = smoothstep(2.2, 13.5, dist);

    float w1 = sin(wp.x * 0.22 + wp.z * 0.14 + uTime * 0.85) * 0.036;
    float w2 = cos(wp.x * 0.18 - wp.z * 0.25 + uTime * 0.68) * 0.026;
    float w3 = sin((wp.x * 0.6 - wp.z * 0.8) * 0.55 + uTime * 1.12) * 0.014;
    float h = (w1 + w2 + w3) * swellAmp;

    wp.y += h;
    vWorldPos = wp.xyz;
    vWaveH = h;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec2 uHexCenters[30];
  uniform int uHexCount;
  uniform float uHexRadius;

  varying vec3 vWorldPos;
  varying float vWaveH;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  // Two-octave organic noise for sandy seabed pebbles & lacy surf breakup
  float fbm2(vec2 p) {
    return vnoise(p) * 0.65 + vnoise(p * 2.3 + vec2(4.7, 9.2)) * 0.35;
  }

  // Exact pointy-top hex SDF in XZ plane (matches backend rotateX(-PI/2) orientation)
  float sdHex(vec2 p, float r) {
    const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
    p = abs(p);
    p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
    p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
    return length(p) * sign(p.y);
  }

  // Minimum signed distance to the island perimeter using fixed-size 30-hex loop
  float islandShoreDist(vec2 p) {
    float minD = 999.0;
    float inradius = uHexRadius * 0.8660254;
    for (int i = 0; i < 30; i++) {
      if (i >= uHexCount) break;
      float d = sdHex(p - uHexCenters[i], inradius);
      minD = min(minD, d);
    }
    return minD;
  }

  // Layered crisp capillary micro-wave normal field (zero blurry noise blobs)
  float rippleField(vec2 p, float t) {
    float w1 = sin(p.x * 1.35 + p.y * 0.72 + t * 1.08);
    float w2 = sin(p.x * 0.92 - p.y * 1.48 - t * 0.88);
    float w3 = sin(p.x * 2.75 + p.y * 1.95 + t * 1.55) * 0.42;
    float w4 = sin(p.x * 3.80 - p.y * 2.65 - t * 1.42) * 0.24;
    float w5 = sin(p.x * 5.60 + p.y * 4.30 + t * 1.95) * 0.12;
    float n = (vnoise(p * 2.1 + vec2(t * 0.14, -t * 0.11)) - 0.5) * 0.55;
    return (w1 + w2) * 0.23 + (w3 + w4 + w5) * 0.17 + n * 0.28;
  }

  // Crisp Voronoi-like underwater caustic filaments hugging shallow sandy shelf
  float causticWeb(vec2 p, float t) {
    vec2 uv1 = p * 1.85 + vec2(t * 0.18, -t * 0.14);
    vec2 uv2 = p * 2.35 + vec2(-t * 0.15, t * 0.19);
    float a = abs(sin(uv1.x + sin(uv1.y * 1.35 + t * 0.75)));
    float b = abs(sin(uv1.y + sin(uv1.x * 1.25 - t * 0.65)));
    float c = abs(sin(uv2.x - cos(uv2.y * 1.2 + t * 0.62)));
    float d = abs(sin(uv2.y + cos(uv2.x * 1.3 - t * 0.78)));
    float w1 = 1.0 - min(a, b);
    float w2 = 1.0 - min(c, d);
    return smoothstep(0.76, 0.99, w1) * 0.65 + smoothstep(0.78, 0.99, w2) * 0.55;
  }

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Crisp multi-frequency water surface normal
    float eps = 0.065;
    float h0 = rippleField(p, uTime);
    float hx = rippleField(p + vec2(eps, 0.0), uTime);
    float hz = rippleField(p + vec2(0.0, eps), uTime);
    float distFromOrigin = length(p);
    float normalStrength = mix(0.115, 0.04, smoothstep(24.0, 140.0, distFromOrigin));
    vec3 N = normalize(vec3((h0 - hx) * normalStrength / eps, 1.0, (h0 - hz) * normalStrength / eps));

    // Exact hexagonal coastline SDF
    float shoreD = islandShoreDist(p);
    if (uHexCount == 0) {
      shoreD = max(0.0, distFromOrigin - 8.5);
    }

    // Subtle sunlit sandy/pebble seabed visible through shallow coastal water
    float depth = max(0.0, shoreD);
    vec2 refractUv = p + N.xz * 0.28;
    float sandVar = fbm2(refractUv * 1.9);
    float pebble = vnoise(refractUv * 9.5);
    vec3 seabedCol = mix(vec3(0.74, 0.68, 0.54), vec3(0.56, 0.53, 0.44), sandVar * 0.75);
    seabedCol = mix(seabedCol, vec3(0.42, 0.40, 0.36), smoothstep(0.68, 0.94, pebble) * 0.45);

    // Animated dappled sunlight caustics refracted over the shallow sandy shelf
    float caust = causticWeb(refractUv, uTime);
    float shelfVisibility = exp(-depth * 0.85);
    seabedCol += vec3(0.42, 0.46, 0.36) * caust * shelfVisibility * 0.78;

    // Beer-Lambert optical absorption: crystal turquoise shallows -> reef teal -> deep sapphire/cobalt
    vec3 shallowTint = vec3(0.14, 0.78, 0.76);
    vec3 reefTint    = vec3(0.06, 0.52, 0.71);
    vec3 deepCobalt  = vec3(0.022, 0.19, 0.46);
    vec3 abyssBlue   = vec3(0.014, 0.13, 0.36);

    float tReef = 1.0 - exp(-depth * 0.36);
    float tDeep = 1.0 - exp(-depth * 0.11);
    float tAbyss = smoothstep(14.0, 58.0, depth);

    vec3 volumeCol = mix(shallowTint, reefTint, tReef);
    volumeCol = mix(volumeCol, deepCobalt, tDeep);
    volumeCol = mix(volumeCol, abyssBlue, tAbyss);

    // Blend visible sunlit seabed cleanly beneath translucent shallow coastal water
    vec3 waterCol = mix(volumeCol, seabedCol, shelfVisibility * 0.58);

    // Crisp sunlit ripple subsurface scatter along shallow crests
    waterCol += vec3(0.08, 0.24, 0.22) * caust * (1.0 - smoothstep(0.2, 4.8, depth)) * 0.28;

    // Clean azure sky Fresnel reflection with delicate warm amber grazing highlight
    vec3 skyRef = vec3(0.42, 0.71, 0.90);
    vec3 amberRef = vec3(0.95, 0.79, 0.56);
    float refSun = pow(max(0.0, dot(reflect(-V, N), L)), 5.0);
    vec3 envRef = mix(skyRef, amberRef, refSun * 0.32);

    float fresnel = pow(1.0 - max(0.0, dot(N, V)), 4.2);
    fresnel = clamp(0.05 + fresnel * 0.52, 0.0, 0.60);
    vec3 color = mix(waterCol, envRef, fresnel * 0.68);

    // Realistic directional warm-amber sun specular glints aligned with the single sun vector
    vec3 H = normalize(L + V);
    float specBroad = pow(max(0.0, dot(N, H)), 90.0);
    float specTight = pow(max(0.0, dot(N, H)), 380.0);
    color += vec3(1.0, 0.91, 0.74) * (specBroad * 0.34 + specTight * 0.92);

    // Thin, lacy hexagonal shoreline surf foam (zero blurry blobs)
    float shoreBandMask = 1.0 - smoothstep(0.42, 1.05, shoreD);
    float lacy = fbm2(p * 3.8 + vec2(uTime * 0.16, -uTime * 0.14));
    float laceCut = smoothstep(0.32, 0.78, lacy);
    float contactFoam = 1.0 - smoothstep(-0.06, 0.22, shoreD);
    float surfPhase = sin(shoreD * 13.5 - uTime * 2.15 + lacy * 3.8);
    float surfLip = smoothstep(0.62, 0.96, surfPhase) * (1.0 - smoothstep(0.08, 0.85, shoreD));
    float foamAlpha = clamp((contactFoam * 0.84 + surfLip * 0.56 * laceCut) * (0.65 + laceCut * 0.35), 0.0, 0.92) * shoreBandMask;
    color = mix(color, vec3(0.96, 0.98, 0.99), foamAlpha * 0.90);

    // Subtle sunlit ripple crest sheen in open ocean
    color += vec3(0.035, 0.055, 0.075) * smoothstep(0.015, 0.065, vWaveH);

    // Safeguard 3: Keep horizon fog distant and clean (zero orange washout on far hexes)
    vec3 fogCol = vec3(0.56, 0.78, 0.90);
    float fogFactor = smoothstep(78.0, 200.0, distFromOrigin);
    color = mix(color, fogCol, fogFactor);

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createMediterraneanOcean(): OceanHandle {
  const initialCenters: THREE.Vector2[] = [];
  for (let i = 0; i < MAX_HEX_UNIFORMS; i++) {
    initialCenters.push(new THREE.Vector2(9999, 9999));
  }

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIRECTION.clone() },
    uHexCenters: { value: initialCenters },
    uHexCount: { value: 0 },
    uHexRadius: { value: 2.214 },
  };

  const geo = new THREE.PlaneGeometry(400, 400, 112, 112);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: OCEAN_VERTEX_SHADER,
    fragmentShader: OCEAN_FRAGMENT_SHADER,
    transparent: false,
    depthWrite: true,
    toneMapped: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.name = 'mediterranean_ocean';
  mesh.frustumCulled = false;

  const setIslandHexes = (centers: Array<{ x: number; z: number }>, hexRadius: number) => {
    const count = Math.min(MAX_HEX_UNIFORMS, centers.length);
    for (let i = 0; i < MAX_HEX_UNIFORMS; i++) {
      if (i < count) {
        uniforms.uHexCenters.value[i].set(centers[i].x, centers[i].z);
      } else {
        uniforms.uHexCenters.value[i].set(9999, 9999);
      }
    }
    uniforms.uHexCount.value = count;
    uniforms.uHexRadius.value = hexRadius;
  };

  return {
    mesh,
    uniforms,
    setIslandHexes,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec3 dir = normalize(vDir);
    vec3 L = normalize(uSunDir);
    float elev = clamp(dir.y, -0.15, 1.0);
    float sunDot = max(0.0, dot(dir, L));

    // Crisp clear Aegean azure zenith fading into clean pale-blue horizon (zero muddy orange wash)
    vec3 zenithCol  = vec3(0.16, 0.44, 0.78);
    vec3 midCol     = vec3(0.38, 0.67, 0.89);
    vec3 horizonCol = vec3(0.56, 0.78, 0.90);

    vec3 col = mix(zenithCol, midCol, smoothstep(0.75, 0.16, elev));
    col = mix(col, horizonCol, smoothstep(0.24, -0.02, elev));

    // Tight warm-amber sun halo localized strictly near the sun disc
    col += vec3(1.0, 0.88, 0.66) * pow(sunDot, 24.0) * 0.28;
    float sunDisc = smoothstep(0.9965, 0.9986, sunDot);
    col = mix(col, vec3(1.0, 0.95, 0.84) * 1.25, sunDisc);

    // Subtle wispy high-altitude fair-weather cirrus clouds
    if (elev > 0.05) {
      vec2 cloudUv = dir.xz / (elev + 0.22) * 1.15 + vec2(uTime * 0.0022, -uTime * 0.0010);
      float c1 = noise(cloudUv * 2.0);
      float c2 = noise(cloudUv * 4.2 + vec2(2.7, 1.4));
      float cloud = smoothstep(0.64, 0.89, c1 * 0.68 + c2 * 0.32);
      float fade = smoothstep(0.05, 0.18, elev) * smoothstep(0.82, 0.32, elev);
      vec3 cloudCol = mix(vec3(0.95, 0.97, 0.99), vec3(1.0, 0.93, 0.82), pow(sunDot, 4.0) * 0.35);
      col = mix(col, cloudCol, cloud * fade * 0.30);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSunsetSkyDome(): SkyDomeHandle {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIRECTION.clone() },
  };
  const geo = new THREE.SphereGeometry(235, 48, 32);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'aegean_afternoon_sky';
  mesh.renderOrder = -10;
  return {
    mesh,
    uniforms,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
