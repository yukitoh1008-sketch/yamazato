// 3Dマップ（board3d.js）
// ルール係が作った盤面を受け取り、写実寄りの山奥の谷として描く。
// 画質は控えめ（影の細かさ・画面の解像度を抑える）にして、スマホでも動く軽さを保つ。
import * as THREE from 'three';
import { mergeGeometries } from './BufferGeometryUtils.js?v=3bb9e8ed';
import { TERRAINS, RESOURCES, cornerOffset, pips } from './engine.js?v=3bb9e8ed';
import { material, signTexture, mistTexture, fbm, vnoise } from './textures.js?v=3bb9e8ed';

const TILE_R = 0.965; // 六角形の大きさ（隣とわずかにすき間をあける）
const TILE_DEPTH = 0.9;
const RING_BASE = [0, 0.07, 0.14]; // 真ん中が低い「すり鉢状」
const SQ3 = Math.sqrt(3);

// ---------- 小さな道具 ----------
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// 六角形の中心=0、ふち=1 になる距離
function hexDist(x, z, R) {
  let m = 0;
  for (let k = 0; k < 3; k++) {
    const a = (Math.PI / 3) * k;
    m = Math.max(m, Math.abs(x * Math.cos(a) + z * Math.sin(a)));
  }
  return m / ((R * SQ3) / 2);
}

// ---------- 地形ごとの起伏 ----------
function heightFn(terrain, seed) {
  const n = (x, z, s = 1, o = 0) => fbm(x * s + 50, z * s + 50, 4, seed + o);
  return (x, z) => {
    const t = hexDist(x, z, TILE_R);
    const edge = 1 - smoothstep(0.72, 1.0, t); // ふちで0になり、隣のマスと高さがそろう
    switch (terrain) {
      case 'forest':
        return (0.05 + 0.07 * n(x, z, 2.2)) * edge;
      case 'clay': {
        const mound = 0.2 * Math.max(0, 1 - t * t * 1.2);
        const pit = -0.06 * smoothstep(0.16, 0.05, Math.hypot(x - 0.32, z + 0.28));
        return (mound + 0.05 * n(x, z, 3) + pit) * edge;
      }
      case 'mine': {
        const ridge = 1 - Math.abs(2 * n(x, z, 1.8) - 1);
        return (0.08 + 0.32 * Math.pow(ridge, 2) * (1 - t * 0.6)) * edge;
      }
      case 'paddy': {
        // 段々の田んぼ：中心ほど1段ずつ高い
        const lv = Math.floor((1 - t) * 3.2 + 0.25 * (n(x, z, 1.5) - 0.5));
        return Math.max(0, Math.min(3, lv)) * 0.07 * edge + 0.01;
      }
      case 'mulberry':
        return (0.03 + 0.03 * n(x, z, 2)) * edge;
      case 'mist':
        return (-0.14 * Math.max(0, 1 - t * t) + 0.04 * n(x, z, 2.5)) * edge;
      default:
        return 0;
    }
  };
}

// 六角形の上面を細かい三角形に分けて、起伏をつける
function buildHexTop(R, n, hfn, wx, wz) {
  const pos = [];
  const uv = [];
  const idx = [];
  const map = new Map();
  const corner = (k) => {
    const o = cornerOffset(k % 6);
    return [o.x * R, o.z * R];
  };
  const vid = (x, z) => {
    const key = `${x.toFixed(4)},${z.toFixed(4)}`;
    let i = map.get(key);
    if (i === undefined) {
      i = pos.length / 3;
      map.set(key, i);
      pos.push(x, hfn(x, z), z);
      uv.push((x + wx) / 2.2, (z + wz) / 2.2);
    }
    return i;
  };
  for (let k = 0; k < 6; k++) {
    const B = corner(k);
    const C = corner(k + 1);
    const P = (i, j) => vid((B[0] * i) / n + (C[0] * j) / n, (B[1] * i) / n + (C[1] * j) / n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n - i; j++) {
        idx.push(P(i, j), P(i, j + 1), P(i + 1, j));
        if (j < n - i - 1) idx.push(P(i + 1, j), P(i, j + 1), P(i + 1, j + 1));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // 面の向きが下向きなら裏返す
  if (g.attributes.normal.getY(0) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}

// ---------- 使い回す形 ----------
function coniferGeoms() {
  const parts = [
    new THREE.ConeGeometry(0.15, 0.26, 9).translate(0, 0.25, 0),
    new THREE.ConeGeometry(0.12, 0.24, 9).translate(0, 0.37, 0),
    new THREE.ConeGeometry(0.08, 0.22, 9).translate(0, 0.49, 0),
  ];
  return {
    foliage: mergeGeometries(parts),
    trunk: new THREE.CylinderGeometry(0.022, 0.03, 0.16, 5).translate(0, 0.08, 0),
  };
}

function lumpGeom(detail, jitter, seed) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 1 + jitter * (vnoise(x * 3 + 10, y * 3 + z * 2 + 10, seed) - 0.5) * 2;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

const SHARED = {};
function shared() {
  if (SHARED.ready) return SHARED;
  const c = coniferGeoms();
  SHARED.foliage = c.foliage;
  SHARED.trunk = c.trunk;
  SHARED.rock = lumpGeom(0, 0.35, 3);
  SHARED.bush = lumpGeom(1, 0.25, 5);
  SHARED.box = new THREE.BoxGeometry(1, 1, 1);
  SHARED.foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  SHARED.trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1 });
  SHARED.rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
  SHARED.bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
  SHARED.brickMat = new THREE.MeshStandardMaterial({ color: 0xa4573a, roughness: 0.95 });
  SHARED.darkMat = new THREE.MeshStandardMaterial({ color: 0x14110e, roughness: 1 });
  SHARED.ready = true;
  return SHARED;
}

// 位置・大きさ・色のリストから、まとめて1回で描く物を作る
function instanced(geom, mat, items, { cast = true, receive = false } = {}) {
  const mesh = new THREE.InstancedMesh(geom, mat, Math.max(1, items.length));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const col = new THREE.Color();
  items.forEach((it, i) => {
    e.set(it.rx || 0, it.ry || 0, it.rz || 0);
    q.setFromEuler(e);
    const s = it.s;
    m.compose(new THREE.Vector3(it.x, it.y, it.z), q, typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
    mesh.setMatrixAt(i, m);
    if (it.c) mesh.setColorAt(i, col.set(it.c));
  });
  mesh.count = items.length;
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

// ---------- 本体 ----------
export class BoardView {
  constructor(canvas) {
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    // スマホでは、裏に回したりメモリが足りなくなったりすると3D表示が止まることがある。止まったら知らせる
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      window.__showTrouble?.('3Dの表示が止まりました。');
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5)); // 画質は控えめ
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    this.scene = scene;
    const HORIZON = 0xc8d4dc;
    scene.fog = new THREE.Fog(HORIZON, 22, 62);

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
    this.orbit = { az: 0.35, polar: 0.9, dist: 12.5, tAz: 0.35, tPolar: 0.9, tDist: 12.5, target: new THREE.Vector3(0, 0.1, 0), tTarget: new THREE.Vector3(0, 0.1, 0) };

    this.addSky(HORIZON);
    this.addLights();
    this.addMountains();

    this.boardGroup = null;
    this.mists = [];
    this.billboards = [];
    this.tileMeshes = [];
    this.hoverRing = this.makeHoverRing();
    scene.add(this.hoverRing);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.onHover = null;
    // 押して選べる物（置ける場所の目印など）。userData.pick に中身を入れる
    this.pickables = [];
    this.onPick = null;
    this.onPickHover = null;
    this.bindInput();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.clock = new THREE.Clock();
    this.frames = 0;
    this.tickers = []; // 毎フレーム呼ぶ処理（サイコロの動きなど）
    renderer.setAnimationLoop(() => this.tick());
  }

  addSky(horizon) {
    const geo = new THREE.SphereGeometry(150, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color(0x5e8fc4) }, mid: { value: new THREE.Color(0xa9c3da) }, bottom: { value: new THREE.Color(horizon) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.15 ? mix(mid, top, smoothstep(0.15, 0.7, h)) : mix(bottom, mid, smoothstep(-0.05, 0.15, h)); gl_FragColor = vec4(c,1.0); }',
    });
    this.scene.add(new THREE.Mesh(geo, mat));
  }

  addLights() {
    const hemi = new THREE.HemisphereLight(0xc6d6e6, 0x3e3528, 0.85);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff0d6, 2.8);
    sun.position.set(7, 11, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); // 影は控えめな細かさ
    const c = sun.shadow.camera;
    c.left = -7;
    c.right = 7;
    c.top = 7;
    c.bottom = -7;
    c.near = 1;
    c.far = 30;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.scene.add(sun.target);
  }

  // 盤面を囲む山。中心から離れるほど高くなり、緑 → 岩 → 雪 と色を変える
  groundHeight(x, z) {
    const r = Math.hypot(x, z);
    const rise = smoothstep(7, 21, r);
    const n = fbm(x * 0.12 + 7, z * 0.12 + 7, 5, 21);
    const ridge = 1 - Math.abs(2 * fbm(x * 0.07 + 3, z * 0.07 + 3, 4, 22) - 1);
    return -0.02 + 0.06 * n + Math.pow(rise, 1.3) * (7 + 10 * ridge + 4 * n);
  }

  addMountains() {
    const size = 120;
    const seg = 200;
    const g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const colors = [];
    const grass = new THREE.Color(0x4a5530);
    const forest = new THREE.Color(0x26351f);
    const rock = new THREE.Color(0x77736a);
    const snow = new THREE.Color(0xf1f3f5);
    const tmp = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const h = this.groundHeight(x, z);
      p.setY(i, h);
      const n = fbm(x * 0.3, z * 0.3, 3, 31);
      tmp.copy(grass).lerp(forest, smoothstep(0.4, 2.0, h + n));
      tmp.lerp(rock, smoothstep(7.5, 10.5, h + n * 3));
      tmp.lerp(snow, smoothstep(12.5, 14.5, h + n * 3));
      colors.push(tmp.r, tmp.g, tmp.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    const mat = material('ground', { repeat: 30, vertexColors: true, bump: 1.5 });
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    // 斜面の杉林
    const S = shared();
    const rnd = seeded(77);
    const items = [];
    for (let tries = 0; tries < 8000 && items.length < 1600; tries++) {
      const a = rnd() * Math.PI * 2;
      const r = 8.2 + Math.pow(rnd(), 0.7) * 22;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const h = this.groundHeight(x, z);
      if (h > 9 || h < 0.25) continue; // 谷底の草地と、高い岩場には生やさない
      const dens = fbm(x * 0.25, z * 0.25, 3, 41);
      if (dens < 0.45) continue;
      const s = 0.9 + rnd() * 0.8 + h * 0.06;
      const g2 = 0.75 + rnd() * 0.35;
      items.push({ x, y: h - 0.05, z, s, ry: rnd() * 6, c: new THREE.Color(0.09 * g2, 0.16 * g2, 0.09 * g2) });
    }
    this.scene.add(instanced(S.foliage, S.foliageMat, items, { cast: false }));
    this.scene.add(instanced(S.trunk, S.trunkMat, items, { cast: false }));
  }

  makeHoverRing() {
    const shape = new THREE.Shape();
    const outer = [];
    const inner = [];
    for (let k = 0; k < 6; k++) {
      const o = cornerOffset(k);
      outer.push(new THREE.Vector2(o.x * TILE_R, -o.z * TILE_R));
      inner.push(new THREE.Vector2(o.x * TILE_R * 0.9, -o.z * TILE_R * 0.9));
    }
    shape.setFromPoints(outer);
    shape.holes.push(new THREE.Path(inner.reverse()));
    const g = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.85, depthWrite: false }));
    m.visible = false;
    m.renderOrder = 5;
    return m;
  }

  // ---------- 盤面 ----------
  setBoard(board) {
    if (this.boardGroup) {
      this.scene.remove(this.boardGroup);
      this.boardGroup.traverse((o) => {
        if (o.geometry && !Object.values(SHARED).includes(o.geometry)) o.geometry.dispose();
        if (o.isInstancedMesh) o.dispose();
      });
    }
    this.board = board;
    this.mists = [];
    this.billboards = [];
    this.tileMeshes = [];
    const group = new THREE.Group();
    this.boardGroup = group;
    const S = shared();

    const trees = [];
    const rocks = [];
    const bushes = [];
    const bricks = [];
    const soilMat = material('soil', { bump: 3 });
    const sides = [];

    for (const h of board.hexes) {
      const base = RING_BASE[h.ring];
      const seed = board.seed * 31 + h.id * 7;
      const hf = heightFn(h.terrain, seed);
      h._hf = hf;
      h._base = base;
      const tileGroup = new THREE.Group();
      tileGroup.position.set(h.x, base, h.z);

      const opts = {
        forest: { bump: 3 },
        clay: { bump: 3 },
        mine: { bump: 4, flatShading: true },
        paddy: { bump: 1, roughness: 0.38 },
        mulberry: { bump: 2.5 },
        mist: { bump: 2 },
      }[h.terrain];
      const top = new THREE.Mesh(buildHexTop(TILE_R, h.terrain === 'paddy' ? 18 : 13, hf, h.x, h.z), material(h.terrain, opts));
      top.receiveShadow = true;
      top.castShadow = h.terrain === 'mine' || h.terrain === 'clay';
      top.userData.hex = h;
      this.tileMeshes.push(top);
      tileGroup.add(top);

      sides.push(new THREE.CylinderGeometry(TILE_R, TILE_R * 1.015, TILE_DEPTH, 6, 1, true).translate(h.x, base - TILE_DEPTH / 2, h.z));
      group.add(tileGroup);

      // 地形ごとの飾り（座標は盤面全体の位置で集める）
      const rnd = seeded(seed + 5);
      const spot = (minR = 0.4, maxT = 0.8) => {
        for (let i = 0; i < 40; i++) {
          const x = (rnd() * 2 - 1) * TILE_R;
          const z = (rnd() * 2 - 1) * TILE_R;
          if (hexDist(x, z, TILE_R) > maxT) continue;
          if (Math.hypot(x, z) < minR) continue; // 真ん中は木札のために空ける
          return { x, z, y: hf(x, z) };
        }
        return null;
      };
      const W = (p) => ({ x: h.x + p.x, y: base + p.y, z: h.z + p.z });

      if (h.terrain === 'forest') {
        for (let i = 0; i < 18; i++) {
          const p = spot(0.36, 0.88);
          if (!p) continue;
          const g = 0.75 + rnd() * 0.4;
          trees.push({ ...W(p), s: 0.58 + rnd() * 0.3, ry: rnd() * 6, c: new THREE.Color(0.1 * g, 0.19 * g, 0.1 * g) });
        }
      } else if (h.terrain === 'mine') {
        for (let i = 0; i < 16; i++) {
          const p = spot(0.3, 0.88);
          if (!p) continue;
          const s = 0.04 + rnd() * 0.09;
          const g = 0.45 + rnd() * 0.25;
          rocks.push({ ...W(p), s: [s * 1.2, s * 0.8, s], ry: rnd() * 6, rx: rnd() * 0.5, c: new THREE.Color(g, g * 0.98, g * 0.94) });
        }
        this.addMineEntrance(group, h, hf, base);
      } else if (h.terrain === 'clay') {
        for (let i = 0; i < 6; i++) {
          const p = spot(0.3, 0.85);
          if (!p) continue;
          const g = 0.55 + rnd() * 0.2;
          rocks.push({ ...W(p), s: 0.04 + rnd() * 0.04, ry: rnd() * 6, c: new THREE.Color(g * 0.9, g * 0.55, g * 0.4) });
        }
        // 干してある粘土のかたまり
        const p0 = { x: -0.42, z: 0.3 };
        const y0 = hf(p0.x, p0.z);
        for (let i = 0; i < 9; i++) {
          const row = Math.floor(i / 3);
          const col = i % 3;
          bricks.push({ x: h.x + p0.x + col * 0.085, y: base + y0 + 0.02 + (row === 2 ? 0.045 : 0), z: h.z + p0.z + (row % 2) * 0.06, s: [0.075, 0.04, 0.05] });
        }
      } else if (h.terrain === 'mulberry') {
        for (let gx = -0.8; gx <= 0.8; gx += 0.2) {
          for (let gz = -0.8; gz <= 0.8; gz += 0.15) {
            const x = gx + (rnd() - 0.5) * 0.03;
            const z = gz + (Math.round(gx * 5) % 2) * 0.07;
            if (hexDist(x, z, TILE_R) > 0.84 || Math.hypot(x, z) < 0.36) continue;
            const g = 0.75 + rnd() * 0.35;
            const s = 0.07 + rnd() * 0.03;
            bushes.push({ x: h.x + x, y: base + hf(x, z) + s * 0.6, z: h.z + z, s: [s, s * 0.8, s], ry: rnd() * 6, c: new THREE.Color(0.16 * g, 0.27 * g, 0.1 * g) });
          }
        }
      } else if (h.terrain === 'mist') {
        const tex = mistTexture();
        for (let i = 0; i < 6; i++) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.55, fog: true }));
          const a = (i / 6) * Math.PI * 2;
          sp.userData = { cx: h.x, cz: h.z, y: base + 0.12 + rnd() * 0.15, a, r: 0.25 + rnd() * 0.35, sp: 0.05 + rnd() * 0.08, ph: rnd() * 6 };
          sp.scale.set(1.1, 0.55, 1);
          sp.renderOrder = 3;
          this.mists.push(sp);
          group.add(sp);
        }
        // 枯れ木
        for (let i = 0; i < 3; i++) {
          const p = spot(0.4, 0.8);
          if (!p) continue;
          rocks.push({ ...W(p), s: [0.012, 0.22, 0.012], c: new THREE.Color(0.12, 0.1, 0.08) });
        }
      }

      if (h.number) this.addNumberSign(group, h, hf, base);
    }

    const sideMesh = new THREE.Mesh(mergeGeometries(sides), soilMat);
    sideMesh.receiveShadow = true;
    group.add(sideMesh);

    if (trees.length) {
      group.add(instanced(S.foliage, S.foliageMat, trees));
      group.add(instanced(S.trunk, S.trunkMat, trees));
    }
    if (rocks.length) group.add(instanced(S.rock, S.rockMat, rocks, { receive: true }));
    if (bushes.length) group.add(instanced(S.bush, S.bushMat, bushes, { receive: true }));
    if (bricks.length) group.add(instanced(S.box, S.brickMat, bricks, { receive: true }));

    for (const port of board.ports) this.addPort(group, board, port);

    this.scene.add(group);
    this.hoverRing.visible = false;
  }

  addMineEntrance(group, h, hf, base) {
    const S = shared();
    const lx = 0.05;
    const lz = 0.5;
    const y = base + hf(lx, lz);
    const g = new THREE.Group();
    g.position.set(h.x + lx, y, h.z + lz);
    const wood = material('wood', { bump: 1 });
    const hole = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.04), S.darkMat);
    hole.position.set(0, 0.09, 0);
    g.add(hole);
    for (const sx of [-0.11, 0.11]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.03), wood);
      post.position.set(sx, 0.11, 0.025);
      post.castShadow = true;
      g.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 0.035), wood);
    beam.position.set(0, 0.225, 0.025);
    beam.castShadow = true;
    g.add(beam);
    // 入口の後ろの岩山
    const back = new THREE.Mesh(shared().rock, new THREE.MeshStandardMaterial({ color: 0x6d6a64, roughness: 1, flatShading: true }));
    back.scale.set(0.24, 0.2, 0.16);
    back.position.set(0, 0.1, -0.1);
    back.castShadow = true;
    back.receiveShadow = true;
    g.add(back);
    group.add(g);
  }

  addNumberSign(group, h, hf, base) {
    const red = h.number === 6 || h.number === 8;
    if (!this.signCache) this.signCache = new Map();
    let tex = this.signCache.get(h.number);
    if (!tex) {
      tex = signTexture((ctx, w, hh) => {
        ctx.fillStyle = red ? '#9b1d12' : '#1c140c';
        ctx.font = "bold 104px 'Yu Mincho','Hiragino Mincho ProN','Noto Serif JP',serif";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(h.number), w / 2, hh * 0.44);
        const p = pips(h.number);
        for (let i = 0; i < p; i++) {
          ctx.beginPath();
          ctx.arc(w / 2 + (i - (p - 1) / 2) * 22, hh * 0.83, 7, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      this.signCache.set(h.number, tex);
    }
    const y = base + Math.max(hf(0, 0), hf(0.05, 0), hf(-0.05, 0));
    const sign = new THREE.Group();
    sign.position.set(h.x, y, h.z);
    const wood = material('wood', { bump: 1 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.42, 6).translate(0, 0.21, 0), wood);
    post.castShadow = true;
    sign.add(post);
    // 数字の札は、木や家・山賊の陰になっても隠れないよう、いちばん手前に描く（札どうしは奥から順に重なる）
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, depthTest: false, transparent: true });
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x5a3e22, roughness: 0.9, depthTest: false, transparent: true });
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.36, 0.035), [edgeMat, edgeMat, edgeMat, edgeMat, faceMat, faceMat]);
    board.position.y = 0.55;
    board.renderOrder = 10;
    board.castShadow = true;
    sign.add(board);
    sign.userData.plank = board;
    this.billboards.push(sign);
    group.add(sign);
  }

  addPort(group, board, port) {
    const va = board.vertices[port.vertices[0]];
    const vb = board.vertices[port.vertices[1]];
    const hx = board.hexes[port.hex];
    const mx = (va.x + vb.x) / 2;
    const mz = (va.z + vb.z) / 2;
    let nx = mx - hx.x;
    let nz = mz - hx.z;
    const nl = Math.hypot(nx, nz);
    nx /= nl;
    nz /= nl;
    const px = mx + nx * 0.85;
    const pz = mz + nz * 0.85;
    const gy = this.groundHeight(px, pz);
    const wood = material('wood', { bump: 1 });
    const thatch = material('thatch', { bump: 3 });

    // 宿場の小屋（茅葺き）
    const hut = new THREE.Group();
    hut.position.set(px, gy, pz);
    hut.rotation.y = Math.atan2(-nx, -nz);
    const walls = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.3), wood);
    walls.position.y = 0.1;
    walls.castShadow = walls.receiveShadow = true;
    hut.add(walls);
    const roofGeo = new THREE.CylinderGeometry(0.0001, 0.3, 0.42, 4, 1).rotateY(Math.PI / 4).scale(1.15, 1, 0.85);
    const roof = new THREE.Mesh(roofGeo, thatch);
    roof.position.y = 0.36;
    roof.scale.y = 0.55;
    roof.castShadow = true;
    hut.add(roof);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.13, 0.01), shared().darkMat);
    door.position.set(0, 0.065, 0.152);
    hut.add(door);
    group.add(hut);

    // 小屋から2つの角へ伸びる踏み石の道
    const stones = [];
    for (const v of [va, vb]) {
      for (let i = 1; i <= 4; i++) {
        const t = i / 5;
        const x = v.x + (px - v.x) * t;
        const z = v.z + (pz - v.z) * t;
        stones.push({ x, y: this.groundHeight(x, z) + 0.01, z, s: [0.045, 0.015, 0.035], ry: i, c: new THREE.Color(0.55, 0.53, 0.5) });
      }
    }
    group.add(instanced(shared().rock, shared().rockMat, stones, { cast: false, receive: true }));

    // 看板：何を何枚で交換できるか
    const label = port.type === 'any' ? 'なんでも' : RESOURCES[port.type].name;
    const color = port.type === 'any' ? '#e9dfc8' : RESOURCES[port.type].color;
    const tex = signTexture((ctx, w, hh) => {
      ctx.fillStyle = color;
      ctx.fillRect(14, 14, 26, hh - 28);
      ctx.fillStyle = '#1c140c';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = "bold 46px 'Yu Mincho','Hiragino Mincho ProN',serif";
      ctx.fillText(label, w / 2 + 14, hh * 0.32);
      ctx.font = "bold 62px 'Yu Mincho','Hiragino Mincho ProN',serif";
      ctx.fillText(`${port.ratio} : 1`, w / 2 + 14, hh * 0.72);
    });
    const sign = new THREE.Group();
    sign.position.set(px + nx * 0.05 + nz * 0.32, gy, pz + nz * 0.05 - nx * 0.32);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.5, 6).translate(0, 0.25, 0), wood);
    post.castShadow = true;
    sign.add(post);
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.37, 0.035), [wood, wood, wood, wood, faceMat, faceMat]);
    plank.position.y = 0.62;
    plank.castShadow = true;
    sign.add(plank);
    sign.userData.plank = plank;
    this.billboards.push(sign);
    group.add(sign);
  }

  // ---------- カメラ操作 ----------
  bindInput() {
    const el = this.canvas;
    const pts = new Map();
    let pinch0 = 0;
    let dist0 = 0;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      try { el.setPointerCapture(e.pointerId); } catch {}
      // 右ボタン・中ボタン・Shift＋左ボタンのドラッグは「画面の移動」
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0, pan: e.button === 2 || e.button === 1 || e.shiftKey });
      this.multiTouch = pts.size > 1;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
        dist0 = this.orbit.tDist;
      }
    });
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (p) {
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        p.x = e.clientX;
        p.y = e.clientY;
        p.moved += Math.abs(dx) + Math.abs(dy);
        if (pts.size === 1 && p.pan) {
          this.pan(dx, dy);
        } else if (pts.size === 1) {
          this.orbit.tAz -= dx * 0.006;
          this.orbit.tPolar = Math.min(1.0, Math.max(0.02, this.orbit.tPolar - dy * 0.005));
        } else if (pts.size === 2) {
          const [a, b] = [...pts.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinch0 > 0) this.orbit.tDist = Math.min(this.maxDist, Math.max(4, (dist0 * pinch0) / d));
          // 2本指を一緒に動かすと画面の移動（2本の真ん中が動いた分の半分＝この指の動きの半分）
          this.pan(dx / 2, dy / 2);
        }
      }
      this.updateHover(e);
    });
    const up = (e) => {
      const p = pts.get(e.pointerId);
      // ほとんど動かさずに離したら「押した」とみなす（ドラッグで回したときは押したことにしない）
      if (p && p.moved < 8 && !this.multiTouch && e.type === 'pointerup') this.handleClick(e);
      pts.delete(e.pointerId);
      if (pts.size === 0) this.multiTouch = false;
      pinch0 = 0;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => {
      this.hoverRing.visible = false;
      if (this.onHover) this.onHover(null);
    });
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.orbit.tDist = Math.min(this.maxDist, Math.max(4, this.orbit.tDist * (1 + Math.sign(e.deltaY) * 0.1)));
      },
      { passive: false },
    );
  }

  pickAt(e) {
    if (!this.pickables.length) return null;
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
    return hit ? hit.object : null;
  }

  handleClick(e) {
    const obj = this.pickAt(e);
    if (obj && this.onPick) this.onPick(obj.userData.pick);
  }

  updateHover(e) {
    const picked = this.pickAt(e);
    this.canvas.style.cursor = picked ? 'pointer' : '';
    if (this.onPickHover) this.onPickHover(picked);
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.tileMeshes, false)[0];
    const h = hit ? hit.object.userData.hex : null;
    if (h) {
      this.hoverRing.position.set(h.x, h._base + 0.012, h.z);
      this.hoverRing.visible = true;
    } else this.hoverRing.visible = false;
    if (this.onHover) this.onHover(h, e.clientX, e.clientY);
  }

  defaultDist() {
    return this.portrait ? 17 : this.narrowFree ? 13 : 12.5;
  }

  // 画面の移動（ドラッグした分だけ盤面が指についてくる）。盤面の外へは行き過ぎない
  pan(dx, dy) {
    const o = this.orbit;
    const h = this.canvas.clientHeight || window.innerHeight;
    const perPx = (2 * o.dist * Math.tan((this.camera.fov * Math.PI) / 360)) / h;
    const rx = Math.cos(o.az), rz = -Math.sin(o.az); // 画面の右向き（地面の上）
    const fx = -Math.sin(o.az), fz = -Math.cos(o.az); // 画面の奥向き（地面の上）
    const up = o.polar < 0.3 ? 1 : 1 / Math.max(0.35, Math.cos(o.polar)); // 斜めから見るときは奥行きが縮んで見える分を補う
    o.tTarget.x += -rx * dx * perPx + fx * dy * perPx * up;
    o.tTarget.z += -rz * dx * perPx + fz * dy * perPx * up;
    const r = Math.hypot(o.tTarget.x, o.tTarget.z);
    if (r > 5) o.tTarget.multiplyScalar(5 / r).setY(0.1);
  }

  resetPan() {
    this.orbit.tTarget.set(0, 0.1, 0);
    this.focusSaved = null;
  }

  // 置ける場所が集まっている所へカメラを寄せる（終わったら focusRestore で元に戻す）
  focusOn(cx, cz, r) {
    const o = this.orbit;
    if (!this.focusSaved) this.focusSaved = { target: o.tTarget.clone(), dist: o.tDist };
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const fa = this.freeArea || { top: 0, bottom: 0, left: 0, right: 0 };
    const fw = Math.max(100, w - (fa.left || 0) - (fa.right || 0));
    const fh = Math.max(100, h - fa.top - fa.bottom);
    const tanH = Math.tan((this.camera.fov * Math.PI) / 360); // 画面の縦半分の見える割合
    const half = Math.min(tanH * (fh / h), tanH * (fw / h)); // 空いている所の狭い方
    const need = (r + 1.1) / half; // 目印の広がりに余白をつけて入る距離
    const d = Math.min(this.focusSaved.dist, Math.max(this.portrait ? 10 : 7.5, need)); // 寄りすぎず、まわりのマスも見える距離
    const rr = Math.hypot(cx, cz);
    const k = rr > 5 ? 5 / rr : 1;
    // 広がりが盤面ほどあるときは寄らない（今のまま）
    if (d >= this.focusSaved.dist - 0.5) {
      o.tTarget.copy(this.focusSaved.target);
      o.tDist = this.focusSaved.dist;
      return;
    }
    o.tTarget.set(cx * k, 0.1, cz * k);
    o.tDist = d;
  }
  focusRestore() {
    if (!this.focusSaved) return;
    this.orbit.tTarget.copy(this.focusSaved.target);
    this.orbit.tDist = this.focusSaved.dist;
    this.focusSaved = null;
  }

  topView() {
    this.resetPan();
    this.orbit.tPolar = 0.02;
    this.orbit.tDist = this.portrait ? 18 : 13;
  }

  obliqueView() {
    this.resetPan();
    this.orbit.tPolar = this.portrait ? 0.65 : 0.9;
    this.orbit.tDist = this.defaultDist();
  }

  // 画面の上・下でパネルが占めている高さ（ピクセル）。変わったときだけ映し直す
  setFreeArea(top, bottom, left = 0, right = 0) {
    const fa = this.freeArea || {};
    const same = (a, b) => Math.abs((a ?? -1) - b) < 4;
    if (same(fa.top, top) && same(fa.bottom, bottom) && same(fa.left, left) && same(fa.right, right)) return;
    this.freeArea = { top, bottom, left, right };
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // 縦長の画面（スマホ）では視野を広げ、うんと引いて盤面の横幅を入れる
    const portrait = w / h < 1;
    this.camera.fov = portrait ? 62 : 38;
    // 上下のパネルに隠れない「空いている所」の真ん中に盤面が来るよう、映す範囲をずらす
    const fa = this.freeArea || { top: 0, bottom: 0, left: 0, right: 0 };
    const shift = Math.round((fa.top - fa.bottom) / 2);
    const shiftX = Math.round(((fa.left || 0) - (fa.right || 0)) / 2);
    // 横長のスマホは盤面に使える幅が狭いので、少し引いて全体を入れる
    const narrow = !portrait && w - (fa.left || 0) - (fa.right || 0) < w * 0.7;
    if (narrow !== !!this.narrowFree && portrait === this.portrait) {
      this.narrowFree = narrow;
      this.orbit.tDist = this.defaultDist();
    }
    this.narrowFree = narrow;
    if (shift || shiftX) this.camera.setViewOffset(w, h, -shiftX, -shift, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.maxDist = portrait ? 22 : 15;
    if (portrait !== this.portrait) {
      this.portrait = portrait;
      this.orbit.tDist = this.orbit.dist = this.defaultDist();
      // 縦長では真上寄りから見下ろし、縦の空きを使う
      this.orbit.tPolar = this.orbit.polar = portrait ? 0.65 : 0.9;
    }
  }

  tick() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    const o = this.orbit;
    const k = 1 - Math.pow(0.001, dt);
    o.az += (o.tAz - o.az) * k;
    o.polar += (o.tPolar - o.polar) * k;
    o.dist += (o.tDist - o.dist) * k;
    o.target.lerp(o.tTarget, k);
    const cam = this.camera;
    cam.position.set(
      o.target.x + o.dist * Math.sin(o.polar) * Math.sin(o.az),
      o.target.y + o.dist * Math.cos(o.polar),
      o.target.z + o.dist * Math.sin(o.polar) * Math.cos(o.az),
    );
    // 真上から見るときに向きが乱れないよう、上方向をカメラの回転に合わせる
    cam.up.set(-Math.sin(o.az) * (o.polar < 0.05 ? 1 : 0), o.polar < 0.05 ? 0 : 1, -Math.cos(o.az) * (o.polar < 0.05 ? 1 : 0));
    cam.lookAt(o.target);

    // 木札・看板はカメラの向きにそろえ、見下ろす角度に合わせて上を向かせる（真上からでも読めるように）
    for (const b of this.billboards) {
      b.rotation.y = o.az;
      b.userData.plank.rotation.x = -(Math.PI / 2 - o.polar); // カメラの仰ぎ角ぶん上を向き、正面からカメラに向く
    }
    for (const m of this.mists) {
      const u = m.userData;
      const a = u.a + t * u.sp;
      m.position.set(u.cx + Math.cos(a) * u.r, u.y + Math.sin(t * 0.4 + u.ph) * 0.03, u.cz + Math.sin(a) * u.r);
      m.material.opacity = 0.4 + 0.18 * Math.sin(t * 0.3 + u.ph);
    }
    for (const f of this.tickers) f(dt, t);
    this.renderer.render(this.scene, cam);
    this.frames++;
  }
}
