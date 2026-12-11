// 地面などの質感（テクスチャ）。
// まずはプログラムで描いた仮の質感を使う。
// assets/textures/ に画像（例: forest.jpg）を置き、manifest.json に名前を書くと、その画像に差し替わる。
import * as THREE from 'three';

// ---- なめらかな乱れ（ノイズ）----
function hash(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
const smooth = (t) => t * t * (3 - 2 * t);

export function vnoise(x, y, seed = 0, period = 0) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const w = (a) => (period ? ((a % period) + period) % period : a);
  const a = hash(w(x0), w(y0), seed);
  const b = hash(w(x0 + 1), w(y0), seed);
  const c = hash(w(x0), w(y0 + 1), seed);
  const d = hash(w(x0 + 1), w(y0 + 1), seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export function fbm(x, y, oct = 4, seed = 0, period = 0) {
  let s = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(x * f, y * f, seed + i * 17, period ? period * f : 0);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return s / norm;
}

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (t) => Math.max(0, Math.min(1, t));

// ---- 仮の質感の描き方（u, v は 0〜1。端と端がつながるように描く）----
const P = 8; // ノイズの周期。継ぎ目が出ないようにする
const RECIPES = {
  forest(u, v) {
    const n = fbm(u * P, v * P, 5, 1, P);
    let c = mix([30, 36, 22], [62, 58, 34], n);
    const s = vnoise(u * 64, v * 64, 9, 64);
    if (s > 0.72) c = mix(c, [104, 78, 48], (s - 0.72) * 3);
    return c;
  },
  clay(u, v) {
    const n = fbm(u * P, v * P, 5, 2, P);
    const streak = 0.5 + 0.5 * Math.sin((v * 6 + n * 1.5) * Math.PI * 2);
    return mix(mix([104, 66, 46], [146, 98, 66], n), [82, 54, 38], streak * 0.35);
  },
  mine(u, v) {
    const n = fbm(u * P, v * P, 5, 3, P);
    let c = mix([86, 86, 84], [156, 152, 144], n);
    const k = fbm(u * P * 2, v * P * 2, 3, 4, P * 2);
    if (Math.abs(k - 0.5) < 0.018) c = mix(c, [40, 40, 40], 0.7);
    return c;
  },
  paddy(u, v) {
    // 水を張った田に、苗の列が並ぶ
    const n = fbm(u * P, v * P, 4, 5, P);
    const row = Math.abs(((u * 28) % 1) - 0.5);
    const plant = vnoise(u * 28, v * 110, 13, 110);
    const water = mix([92, 112, 116], [128, 146, 142], n);
    const rice = mix([70, 104, 42], [104, 132, 52], n);
    const t = clamp01((0.22 - row) * 10) * clamp01((plant - 0.25) * 3);
    return mix(water, rice, t);
  },
  mulberry(u, v) {
    const n = fbm(u * P, v * P, 5, 6, P);
    const furrow = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 10);
    return mix(mix([84, 66, 46], [116, 92, 64], n), [62, 48, 34], furrow * 0.4);
  },
  mist(u, v) {
    const n = fbm(u * P, v * P, 5, 7, P);
    return mix([58, 66, 56], [104, 108, 94], n);
  },
  soil(u, v) {
    const n = fbm(u * P, v * P * 0.5, 5, 8, P);
    const band = 0.5 + 0.5 * Math.sin((v * 5 + n) * Math.PI * 2);
    return mix(mix([62, 48, 34], [96, 76, 54], n), [50, 40, 30], band * 0.3);
  },
  ground(u, v) {
    // 山の地面の細かい模様。色は頂点の色で付けるので、ここは明るい灰色の濃淡だけ
    const n = fbm(u * P, v * P, 5, 9, P);
    const g = 175 + n * 80;
    return [g, g, g];
  },
  wood(u, v) {
    const n = fbm(u * P, v * P * 0.25, 4, 10, P);
    const grain = 0.5 + 0.5 * Math.sin((v * 24 + n * 6) * Math.PI * 2);
    return mix([150, 110, 68], [118, 82, 48], grain * 0.6);
  },
  thatch(u, v) {
    const n = fbm(u * P, v * P * 0.2, 4, 11, P);
    const s = vnoise(u * 90, v * 8, 12, 90);
    return mix(mix([92, 80, 56], [140, 122, 84], n), [70, 60, 42], s * 0.5);
  },
};

function paintCanvas(name, size = 256) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  const f = RECIPES[name];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = f(x / size, y / size);
      const i = (y * size + x) * 4;
      img.data[i] = c[0];
      img.data[i + 1] = c[1];
      img.data[i + 2] = c[2];
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// ---- 画像への差し替え ----
let manifestPromise = null;
function loadManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch('../assets/textures/manifest.json')
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
  }
  return manifestPromise;
}

const cache = new Map();
const loader = new THREE.TextureLoader();

function setupTex(t, repeat) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.repeat.set(repeat, repeat);
  return t;
}

// 名前ごとに1つの材質を作って使い回す（描く回数と記憶の量を減らすため）
export function material(name, opts = {}) {
  const k = name + JSON.stringify(opts);
  if (cache.has(k)) return cache.get(k);
  const repeat = opts.repeat ?? 1;
  const tex = setupTex(new THREE.CanvasTexture(paintCanvas(name)), repeat);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    bumpMap: tex,
    bumpScale: opts.bump ?? 2,
    roughness: opts.roughness ?? 0.92,
    metalness: 0,
    vertexColors: !!opts.vertexColors,
    flatShading: !!opts.flatShading,
  });
  cache.set(k, mat);
  loadManifest().then((list) => {
    if (!Array.isArray(list) || !list.includes(name)) return;
    loader.load(`../assets/textures/${name}.jpg`, (t) => {
      setupTex(t, repeat);
      mat.map = t;
      mat.bumpMap = t;
      mat.needsUpdate = true;
    });
  });
  return mat;
}

// 木札・看板に文字を書く
export function signTexture(draw, w = 256, h = 160) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.drawImage(paintCanvas('wood', 256), 0, 0, w, h);
  ctx.strokeStyle = 'rgba(50,30,15,0.85)';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// 霧のもや（ふちがぼやけた白い丸）
export function mistTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.5, 'rgba(240,244,246,0.45)');
  g.addColorStop(1, 'rgba(230,236,240,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
