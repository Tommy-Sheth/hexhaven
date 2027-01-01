/**
 * Continuous life on every tile: birds, smoke, carts, workers, drifting cloud and sand.
 * Everything is parented to the hex group (so it lifts with the tile) and driven from one clock.
 */
import * as THREE from 'three';
import type { ResourceType } from '../../types';

export interface AmbientKit {
  /** Populate one hex. `ground` takes hex-normalised x/z and returns the local height. */
  populate: (group: THREE.Group, res: ResourceType, R: number, ground: (x: number, z: number) => number, rng: () => number) => void;
  update: (t: number) => void;
  dispose: () => void;
}

export function createAmbientKit(): AmbientKit {
  const ticks: Array<(t: number) => void> = [];
  const owned: Array<{ dispose: () => void }> = [];
  const own = <T extends { dispose: () => void }>(x: T) => (owned.push(x), x);

  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d')!;
  for (const [x, y, r] of [[64, 70, 46], [42, 66, 32], [88, 64, 34], [62, 48, 34]]) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.3)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  }
  const puffTex = own(new THREE.CanvasTexture(cv));
  puffTex.colorSpace = THREE.SRGBColorSpace;

  const std = (color: number, side: THREE.Side = THREE.FrontSide) => own(new THREE.MeshStandardMaterial({ color, roughness: 0.9, side }));
  const birdDark = std(0x2a2320, THREE.DoubleSide);
  const birdPale = std(0xe9e4da, THREE.DoubleSide);
  const wood = std(0x6b4326);
  const iron = std(0x3a3c40);
  const clay = std(0xb4532e);
  const skin = std(0xd9a577);
  const cloth = [std(0x8c2f24), std(0x2f5a7a), std(0xd8c9a8)];
  const fur = std(0x2b2522);
  const straw = std(0xb08a4a);

  const wing = own(new THREE.BufferGeometry());
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0.03, 0, 0, -0.035, 0, 0, -0.025, 0, 0.13], 3));
  wing.computeVertexNormals();
  const body = own(new THREE.SphereGeometry(0.02, 8, 6).scale(2.2, 0.8, 0.8));
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const ball = own(new THREE.SphereGeometry(0.5, 10, 8));
  const wheel = own(new THREE.CylinderGeometry(0.5, 0.5, 1, 10).rotateX(Math.PI / 2));
  const twig = own(new THREE.IcosahedronGeometry(0.5, 1));
  const twigMat = own(new THREE.MeshBasicMaterial({ color: 0x8a6b42, wireframe: true }));

  const mesh = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.raycast = () => {};
    parent.add(m);
    return m;
  };

  const flock = (g: THREE.Group, n: number, mat: THREE.Material, radius: number, height: number, speed: number, size: number, rng: () => number, glide: number) => {
    const phase = rng() * 6.28;
    const dir = rng() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const b = new THREE.Group();
      mesh(b, body, mat);
      const l = mesh(b, wing, mat);
      const r = mesh(b, wing, mat, 0, 0, 0, 1, 1, -1);
      b.scale.setScalar(size * (0.85 + rng() * 0.3));
      g.add(b);
      const off = i * 0.5 + rng() * 0.3;
      const rr = radius * (0.75 + rng() * 0.45);
      const h = height + rng() * 0.18;
      ticks.push((t) => {
        const a = phase + dir * (t * speed + off);
        b.position.set(Math.cos(a) * rr, h + Math.sin(t * 0.9 + off * 5) * 0.07, Math.sin(a) * rr);
        b.rotation.set(-dir * 0.25, -a - (dir * Math.PI) / 2, 0, 'YXZ');
        const beat = Math.sin(t * 11 + i * 1.7) * Math.max(0, Math.sin(t * 0.7 + i * 2.1) + 1 - glide);
        l.rotation.x = -beat * 0.6;
        r.rotation.x = beat * 0.6;
      });
    }
  };

  /** Soft puffs that loop along a path: chimney smoke, cloud round a summit, blown sand. */
  const puffs = (
    g: THREE.Group, n: number, color: number, opacity: number, rate: number,
    path: (u: number, i: number, p: THREE.Vector3) => { w: number; h: number; a: number },
  ) => {
    for (let i = 0; i < n; i++) {
      const m = own(new THREE.SpriteMaterial({ map: puffTex, color, transparent: true, depthWrite: false, opacity: 0 }));
      const s = new THREE.Sprite(m);
      s.raycast = () => {};
      g.add(s);
      ticks.push((t) => {
        const u = (t * rate + i / n) % 1;
        const { w, h, a } = path(u, i, s.position);
        s.scale.set(w, h, 1);
        m.opacity = opacity * a;
      });
    }
  };

  const person = (parent: THREE.Object3D, shirt: THREE.Material) => {
    const p = new THREE.Group();
    for (const s of [-1, 1]) mesh(p, box, iron, 0, 0.03, s * 0.018, 0.024, 0.06, 0.022);
    const torso = new THREE.Group();
    torso.position.y = 0.06;
    mesh(torso, box, shirt, 0, 0.04, 0, 0.04, 0.085, 0.062);
    mesh(torso, ball, skin, 0, 0.11, 0, 0.044);
    const arm = new THREE.Group();
    arm.position.set(0, 0.07, 0);
    mesh(arm, box, shirt, 0.04, 0, 0, 0.08, 0.018, 0.018);
    mesh(arm, box, wood, 0.11, 0, 0, 0.1, 0.009, 0.009);
    mesh(arm, box, iron, 0.16, 0, 0, 0.014, 0.012, 0.075);
    torso.add(arm);
    p.add(torso);
    parent.add(p);
    return { p, torso, arm };
  };

  /** Rails across the open front of a tile with a loaded cart shuttling along them. */
  const cartRun = (g: THREE.Group, R: number, ground: (x: number, z: number) => number, load: THREE.Material, rng: () => number) => {
    const z = 0.56;
    const y = ground(0, z);
    for (const s of [-1, 1]) mesh(g, box, iron, 0, y + 0.008, z * R + s * 0.05, R * 0.66, 0.012, 0.012);
    for (let i = -6; i <= 6; i++) mesh(g, box, wood, i * R * 0.052, y + 0.004, z * R, 0.035, 0.008, 0.15);
    const cart = new THREE.Group();
    mesh(cart, box, wood, 0, 0.07, 0, 0.17, 0.07, 0.11);
    for (let i = 0; i < 5; i++) mesh(cart, ball, load, -0.05 + i * 0.026, 0.115 + (i % 2) * 0.012, (rng() - 0.5) * 0.05, 0.05);
    const wheels = [-0.055, 0.055].flatMap((x) => [-0.055, 0.055].map((wz) => {
      const w = mesh(cart, wheel, iron, x, 0.032, wz, 0.056, 0.056, 0.014);
      mesh(w, box, wood, 0, 0, 0, 0.8, 0.14, 1.2);
      return w;
    }));
    g.add(cart);
    const phase = rng() * 6.28;
    ticks.push((t) => {
      const x = Math.sin(t * 0.45 + phase) * R * 0.26;
      cart.position.set(x, y + 0.008, z * R);
      for (const w of wheels) w.rotation.z = -x / 0.028;
    });
  };

  return {
    populate: (g, res, R, ground, rng) => {
      const local = new THREE.Group();
      g.add(local);
      if (res === 'wood') {
        flock(local, 4, birdDark, R * 0.56, 1.15, 0.55, 0.9, rng, 0.2);
      } else if (res === 'ore') {
        flock(local, 2, birdDark, R * 0.52, 1.75, 0.32, 1.5, rng, 1.25);
        const ph = rng() * 6.28;
        puffs(local, 7, 0xfff0e2, 0.55, 0.022, (u, i, p) => {
          const a = ph + u * Math.PI * 2;
          p.set(Math.cos(a) * R * 0.5, 0.72 + (i % 3) * 0.17 + Math.sin(a * 2) * 0.05, -R * 0.4 + Math.sin(a) * R * 0.26);
          return { w: 0.8 + (i % 3) * 0.18, h: 0.34, a: 0.75 + 0.25 * Math.sin(a * 3) };
        });
        cartRun(local, R, ground, iron, rng);
      } else if (res === 'brick') {
        const x = (rng() < 0.5 ? -0.5 : 0.5) * R;
        const z = 0.18 * R;
        const y = ground(x / R, z / R);
        mesh(local, box, clay, x, y + 0.08, z, 0.17, 0.16, 0.17);
        mesh(local, box, clay, x, y + 0.23, z, 0.075, 0.15, 0.075);
        puffs(local, 8, 0xd9cfc4, 0.7, 0.16, (u, _i, p) => {
          p.set(x + u * u * 0.55 + Math.sin(u * 9) * 0.03, y + 0.34 + u * 0.95, z - u * 0.12);
          return { w: 0.11 + u * 0.46, h: 0.11 + u * 0.4, a: Math.min(1, u * 6) * (1 - u) };
        });
        cartRun(local, R, ground, clay, rng);
        const worker = person(local, cloth[0]);
        const wx = -x * 0.86;
        worker.p.position.set(wx, ground(wx / R, 0.06), 0.06 * R);
        worker.p.rotation.y = wx > 0 ? 0.5 : Math.PI - 0.5;
        const ph = rng() * 6;
        ticks.push((t) => {
          const u = (t * 0.85 + ph) % 1;
          const swing = u < 0.72 ? THREE.MathUtils.smoothstep(u / 0.72, 0, 1) : 1 - Math.pow((u - 0.72) / 0.28, 2);
          worker.arm.rotation.z = -0.55 + swing * 2.0;
          worker.torso.rotation.z = -0.28 + swing * 0.34;
        });
      } else if (res === 'wheat') {
        flock(local, 3, birdPale, R * 0.6, 0.62, 0.8, 0.7, rng, 0.35);
        // a reaper walks the inner lane, scything as he goes
        const farmer = person(local, cloth[2]);
        mesh(farmer.torso, ball, straw, 0, 0.132, 0, 0.085, 0.032, 0.085);
        const ph = rng() * 6.28;
        ticks.push((t) => {
          const a = ph + t * 0.11;
          const x = Math.cos(a) * 0.46;
          const z = Math.sin(a) * 0.46;
          farmer.p.position.set(x * R, ground(x, z) + Math.abs(Math.sin(t * 4)) * 0.006, z * R);
          farmer.p.rotation.y = -a - Math.PI / 2;
          farmer.arm.rotation.set(0, Math.sin(t * 2.6) * 1.2, -0.75);
        });
      } else if (res === 'sheep') {
        // sheepdog doing rounds, with the shepherd keeping watch
        const dog = new THREE.Group();
        mesh(dog, ball, fur, 0, 0.055, 0, 0.12, 0.06, 0.055);
        mesh(dog, ball, cloth[2], 0.06, 0.08, 0, 0.055, 0.05, 0.048);
        const tail = mesh(dog, box, fur, -0.075, 0.075, 0, 0.06, 0.014, 0.014);
        const legs = [-0.035, 0.035].flatMap((x) => [-0.02, 0.02].map((z) => mesh(dog, box, fur, x, 0.022, z, 0.014, 0.045, 0.014)));
        local.add(dog);
        const ph = rng() * 6.28;
        ticks.push((t) => {
          const a = ph + t * 0.34 + Math.sin(t * 0.5) * 0.35;
          const rad = 0.62 + Math.sin(t * 0.8 + ph) * 0.07;
          const x = Math.cos(a) * rad;
          const z = Math.sin(a) * rad;
          dog.position.set(x * R, ground(x, z) + Math.abs(Math.sin(t * 9)) * 0.018, z * R);
          dog.rotation.y = -a - Math.PI / 2;
          legs.forEach((l, i) => (l.rotation.z = Math.sin(t * 13 + (i % 3 ? Math.PI : 0)) * 0.6));
          tail.rotation.y = Math.sin(t * 8) * 0.6;
          tail.rotation.z = 0.5;
        });
        const sx = 0.5 * R * (rng() < 0.5 ? -1 : 1);
        const shepherd = person(local, cloth[1]);
        shepherd.p.position.set(sx, ground(sx / R, -0.2), -0.2 * R);
        shepherd.arm.rotation.z = -1.5;
        ticks.push((t) => (shepherd.p.rotation.y = Math.sin(t * 0.35 + ph) * 1.4 - Math.PI / 2));
      } else {
        flock(local, 2, birdDark, R * 0.5, 1.2, 0.28, 1.2, rng, 1.2);
        puffs(local, 12, 0xf0c285, 0.55, 0.11, (u, i, p) => {
          const z = ((i * 0.37) % 1 - 0.5) * 1.3 * R;
          const x = (u - 0.5) * 1.4 * R;
          p.set(x, ground(x / R, z / R) + 0.08 + Math.sin(u * 12 + i) * 0.03, z);
          return { w: 0.52, h: 0.11, a: Math.sin(u * Math.PI) };
        });
        const weed = mesh(local, twig, twigMat, 0, 0, 0, 0.15);
        const ph = rng();
        ticks.push((t) => {
          const u = (t * 0.075 + ph) % 1;
          const x = (u - 0.5) * 1.3;
          const z = 0.5 + Math.sin(u * 7) * 0.08;
          weed.position.set(x * R, ground(x, z) + 0.07 + Math.abs(Math.sin(u * 26)) * 0.07, z * R);
          weed.rotation.set(0.3, 0, -u * 34);
        });
      }
    },
    update: (t) => {
      for (const f of ticks) f(t);
    },
    dispose: () => {
      for (const o of owned) o.dispose();
    },
  };
}
