// 盤面の上に乗る物（pieces3d.js）
// 家・屋敷・山道、サイコロ、資源が配られるときの演出。
// ゲームの状態を受け取って描くだけで、ルールの判定はしない。
import * as THREE from 'three';
import { cornerOffset, RESOURCES } from './engine.js?v=a6d8fd88';
import { material } from './textures.js?v=a6d8fd88';

// プレイヤーの印（1文字）。山吹は「山」。白の札は文字を濃くする
export const playerMark = (color) => (color.name === '山吹' ? '山' : color.name[0]);
const markCache = new Map();
function markMaterial(color) {
  if (markCache.has(color.key)) return markCache.get(color.key);
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.beginPath();
  g.arc(32, 32, 29, 0, Math.PI * 2);
  g.fillStyle = color.hex;
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(20,14,8,0.85)';
  g.stroke();
  g.fillStyle = color.key === 'shiro' || color.key === 'yamabuki' ? '#2b2116' : '#fff';
  g.font = 'bold 38px "Yu Mincho", "Hiragino Mincho ProN", serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(playerMark(color), 32, 35);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map: tex, depthWrite: false, sizeAttenuation: false }); // 引いて見ても同じ大きさに見える
  markCache.set(color.key, m);
  return m;
}

const RES_CHAR = { wood: '木', clay: '粘', metal: '金', rice: '米', silk: '絹' };
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

// ---------- 家・屋敷の形 ----------
function hipRoof(w, d, h, mat) {
  // 四方に傾いた屋根（寄棟）
  const g = new THREE.CylinderGeometry(0.0001, Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0);
  g.scale(w, h, d);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

function flag(colorHex, h = 0.34) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, h, 5).translate(0, h / 2, 0), new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 1 }));
  pole.castShadow = true;
  g.add(pole);
  // のぼり（縦長の旗）
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(0.06, 0.16).translate(0.032, h - 0.1, 0),
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.8, side: THREE.DoubleSide }),
  );
  cloth.castShadow = true;
  g.add(cloth);
  return g;
}

// 屋根の色：プレイヤーの色。茅葺き・瓦の凹凸だけ質感から借りて、色ははっきり出す
const roofCache = new Map();
function roofMaterial(colorHex, kind) {
  const key = `${colorHex}-${kind}`;
  if (!roofCache.has(key)) {
    const base = new THREE.Color(colorHex);
    // 屋敷の瓦は少し落ち着いた色に、家の茅葺きは少し明るく
    const color = kind === 'tile' ? base.clone().lerp(new THREE.Color(0x2a2a2a), 0.22) : base.clone().lerp(new THREE.Color(0xffffff), 0.08);
    const thatch = material('thatch', { bump: 3 });
    roofCache.set(key, new THREE.MeshStandardMaterial({
      color,
      bumpMap: thatch.map,
      bumpScale: kind === 'tile' ? 1 : 3,
      roughness: kind === 'tile' ? 0.55 : 0.85,
    }));
  }
  return roofCache.get(key);
}

function makeHouse(colorHex) {
  const g = new THREE.Group();
  const wood = material('wood', { bump: 1 });
  const walls = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.15).translate(0, 0.06, 0), wood);
  walls.castShadow = walls.receiveShadow = true;
  g.add(walls);
  // 足元の帯をプレイヤーの色にする（遠くからでも誰の家か分かるように）
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.215, 0.03, 0.165).translate(0, 0.015, 0), new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.7 }));
  g.add(band);
  const roof = hipRoof(0.3, 0.24, 0.17, roofMaterial(colorHex, 'thatch'));
  roof.position.y = 0.115;
  g.add(roof);
  const f = flag(colorHex);
  f.position.set(0.13, 0, 0.09);
  g.add(f);
  return g;
}

function makeManor(colorHex) {
  const g = new THREE.Group();
  const wood = material('wood', { bump: 1 });
  const tile = roofMaterial(colorHex, 'tile');
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.13, 0.22).translate(0, 0.065, 0), wood);
  base.castShadow = base.receiveShadow = true;
  g.add(base);
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.315, 0.035, 0.235).translate(0, 0.0175, 0), new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.7 }));
  g.add(band);
  const roof1 = hipRoof(0.42, 0.32, 0.07, tile);
  roof1.position.y = 0.13;
  g.add(roof1);
  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.1, 0.14).translate(0, 0.05, 0), wood);
  upper.position.y = 0.17;
  upper.castShadow = true;
  g.add(upper);
  const roof2 = hipRoof(0.3, 0.23, 0.12, tile);
  roof2.position.y = 0.27;
  g.add(roof2);
  for (const sx of [-1, 1]) {
    const f = flag(colorHex, 0.44);
    f.position.set(sx * 0.18, 0, 0.13);
    g.add(f);
  }
  return g;
}

// ---------- サイコロ ----------
// 面の並び（three.js の箱の面の順：+x, -x, +y, -y, +z, -z）。向かい合う面の合計は7
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
// その目を上に向けるための回転
const UP_ROT = {
  1: new THREE.Euler(0, 0, 0),
  6: new THREE.Euler(Math.PI, 0, 0),
  2: new THREE.Euler(-Math.PI / 2, 0, 0),
  5: new THREE.Euler(Math.PI / 2, 0, 0),
  3: new THREE.Euler(0, 0, Math.PI / 2),
  4: new THREE.Euler(0, 0, -Math.PI / 2),
};
const PIP_POS = {
  1: [[0.5, 0.5]],
  2: [[0.27, 0.27], [0.73, 0.73]],
  3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
  4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
  5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
  6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]],
};

function diceFaceTexture(n) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 20, 64, 64, 95);
  g.addColorStop(0, '#f4eddc');
  g.addColorStop(1, '#d9cfb6');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  for (const [x, y] of PIP_POS[n]) {
    ctx.beginPath();
    ctx.fillStyle = n === 1 ? '#b3241a' : '#1d1712'; // 1の目は赤くて大きい
    ctx.arc(x * 128, y * 128, n === 1 ? 22 : 11, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeDie() {
  const mats = FACE_VALUES.map((n) => new THREE.MeshStandardMaterial({ map: diceFaceTexture(n), roughness: 0.45 }));
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), mats);
  m.castShadow = true;
  return m;
}

// ---------- 配布の演出 ----------
function chipTexture(res, amount) {
  const cv = document.createElement('canvas');
  cv.width = 160;
  cv.height = 96;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = RESOURCES[res].color;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(48, 48, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = "bold 46px 'Yu Mincho','Hiragino Mincho ProN',serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(RES_CHAR[res], 48, 51);
  ctx.font = "bold 40px 'Yu Gothic UI',sans-serif";
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(20,14,8,0.85)';
  ctx.strokeText(`+${amount}`, 124, 50);
  ctx.fillText(`+${amount}`, 124, 50);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function hexRingGeometry(r0, r1) {
  const shape = new THREE.Shape();
  const outer = [];
  const inner = [];
  for (let k = 0; k < 6; k++) {
    const o = cornerOffset(k);
    outer.push(new THREE.Vector2(o.x * r1, -o.z * r1));
    inner.push(new THREE.Vector2(o.x * r0, -o.z * r0));
  }
  shape.setFromPoints(outer);
  shape.holes.push(new THREE.Path(inner.reverse()));
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

// 山賊のコマ：黒い着物に笠、腰に刀。段階6で人物の体に置き換える予定
function makeBandit() {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: 0x23201d, roughness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141210, roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: 0x9a7358, roughness: 0.8 });
  const straw = material('thatch');
  const sash = new THREE.MeshStandardMaterial({ color: 0x8e1f1a, roughness: 0.8 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a8d90, roughness: 0.35, metalness: 0.8 });
  const parts = [
    [new THREE.CylinderGeometry(0.11, 0.17, 0.42, 10).translate(0, 0.21, 0), cloth], // 胴と袴
    [new THREE.CylinderGeometry(0.118, 0.118, 0.05, 10).translate(0, 0.3, 0), sash], // 赤い帯
    [new THREE.SphereGeometry(0.075, 12, 10).translate(0, 0.5, 0), skin], // 頭
    [new THREE.SphereGeometry(0.082, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 0.505, -0.006), dark], // 頭巾
    [new THREE.ConeGeometry(0.2, 0.1, 16).translate(0, 0.6, 0), straw], // 笠
    [new THREE.CylinderGeometry(0.06, 0.06, 0.28, 8).rotateZ(0.35).translate(-0.15, 0.3, 0.03), cloth], // 腕
    [new THREE.CylinderGeometry(0.012, 0.012, 0.38, 6).rotateZ(-1.0).translate(0.07, 0.28, 0.13), steel], // 刀
    [new THREE.CylinderGeometry(0.016, 0.016, 0.1, 6).rotateZ(-1.0).translate(-0.1, 0.42, 0.13), dark], // 柄
  ];
  for (const [geo, mat] of parts) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    g.add(m);
  }
  // 足元の黒い台（コマだとわかるように）
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.04, 20).translate(0, 0.02, 0), dark);
  base.castShadow = base.receiveShadow = true;
  g.add(base);
  g.scale.setScalar(1.9);
  return g;
}

export class PiecesLayer {
  constructor(view) {
    this.view = view;
    this.group = new THREE.Group();
    view.scene.add(this.group);
    this.fx = new THREE.Group();
    view.scene.add(this.fx);
    this.anims = [];
    this.dice = [makeDie(), makeDie()];
    this.tray = this.makeTray();
    this.tray.visible = false;
    view.scene.add(this.tray);
    for (const d of this.dice) {
      d.scale.setScalar(1.4);
      d.visible = false;
      view.scene.add(d);
    }
    this.ringGeo = hexRingGeometry(0.8, 0.95);
    this.bandit = makeBandit();
    this.bandit.visible = false;
    view.scene.add(this.bandit);
    view.tickers.push((dt) => this.tick(dt));
  }

  vertexY(board, v) {
    return Math.max(...board.vertices[v].hexes.map((id) => board.hexes[id]._base ?? 0));
  }

  // 状態どおりに家・屋敷・山道を置き直す
  setState(state) {
    const { board } = state;
    this.lastState = state;
    const fresh = this.board !== board; // 盤面が変わったら、前の建物との比較はしない
    this.board = board;
    const prev = fresh ? new Set() : this.keys || new Set();
    this.keys = new Set();
    const popIn = (obj, key, scale) => {
      this.keys.add(key);
      if (fresh || prev.has(key)) return;
      obj.scale.multiplyScalar(0.001);
      const target = scale;
      this.anims.push({
        t: 0,
        dur: 0.45,
        step: (k) => {
          const e = k < 0.7 ? (k / 0.7) * 1.15 : 1.15 - ((k - 0.7) / 0.3) * 0.15; // 少し大きくなってから落ち着く
          obj.scale.setScalar(target * e);
          if (key.startsWith('r')) obj.scale.set(target * e, 1, 1);
        },
        end: () => (key.startsWith('r') ? obj.scale.set(1, 1, 1) : obj.scale.setScalar(target)),
      });
    };
    this.placeBandit(state.robber, !fresh);
    for (const c of [...this.group.children]) this.group.remove(c);
    for (const [eid, owner] of Object.entries(state.roads)) {
      const e = board.edges[eid];
      const a = board.vertices[e.a];
      const b = board.vertices[e.b];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const y = Math.max(this.vertexY(board, e.a), this.vertexY(board, e.b));
      const road = new THREE.Mesh(
        new THREE.BoxGeometry(len * 0.66, 0.035, 0.075),
        new THREE.MeshStandardMaterial({ color: state.players[owner].color.hex, roughness: 0.75 }),
      );
      road.position.set((a.x + b.x) / 2, y + 0.02, (a.z + b.z) / 2);
      road.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      road.castShadow = road.receiveShadow = true;
      this.group.add(road);
      popIn(road, `r${eid}`, 1);
    }
    for (const [vid, bld] of Object.entries(state.buildings)) {
      const v = board.vertices[vid];
      const color = state.players[bld.owner].color.hex;
      const m = bld.type === 'manor' ? makeManor(color) : makeHouse(color);
      m.position.set(v.x, this.vertexY(board, vid), v.z);
      m.scale.setScalar(1.7); // 盤面の上で見分けやすい大きさにする
      popIn(m, `${bld.type}${vid}`, 1.7);
      // 盤面の中心に正面を向ける
      m.rotation.y = Math.atan2(-v.x, -v.z);
      this.group.add(m);
      // 色が見分けにくい人のために、屋根の上に持ち主の1文字（朱・藍・山・白）の札を浮かべる
      const badge = new THREE.Sprite(markMaterial(state.players[bld.owner].color));
      badge.position.set(v.x, this.vertexY(board, vid) + (bld.type === 'manor' ? 0.78 : 0.52), v.z);
      badge.scale.setScalar(0.032);
      badge.renderOrder = 6;
      this.group.add(badge);
    }
  }

  // 置ける場所の目印の広がり（カメラを寄せるのに使う）。{ cx, cz, r }
  spotBounds() {
    if (!this.spotGroup || !this.spotGroup.children.length) return null;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const c of this.spotGroup.children) {
      x0 = Math.min(x0, c.position.x); x1 = Math.max(x1, c.position.x);
      z0 = Math.min(z0, c.position.z); z1 = Math.max(z1, c.position.z);
    }
    return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 };
  }

  // 選んだ目印を、確定するまで大きくしたままにする（スマホの「置く前の確認」）
  selectSpot(pick) {
    this.selected = null;
    if (!pick) return this.setHoverSpot(null);
    const obj = this.view.pickables.find((o) => o.userData.pick.kind === pick.kind && o.userData.pick.id === pick.id);
    this.setHoverSpot(obj || null);
    this.selected = obj || null;
  }

  // ---- 置ける場所の目印 ----
  // spots: { houses: [角], roads: [辺], upgrades: [角] }。押すと view.onPick に { kind, id } が届く
  showSpots(spots, colorHex) {
    this.clearSpots();
    const board = this.board;
    const g = new THREE.Group();
    this.spotGroup = g;
    // 自分の山道や赤土と見分けられるよう、プレイヤーの色に白を混ぜて明るく光らせる
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(colorHex).lerp(new THREE.Color(0xffffff), 0.55), transparent: true, opacity: 0.85, depthWrite: false });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    this.spotMats = [glow, white];
    const add = (visual, pickGeo, pos, rotY, pick) => {
      const holder = new THREE.Group();
      holder.position.copy(pos);
      holder.rotation.y = rotY;
      holder.add(visual);
      const hit = new THREE.Mesh(pickGeo, hidden);
      hit.userData.pick = pick;
      hit.userData.visual = visual;
      holder.add(hit);
      this.view.pickables.push(hit);
      g.add(holder);
    };
    for (const v of spots.houses || []) {
      const vv = board.vertices[v];
      const vis = new THREE.Group();
      vis.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 20), glow));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 6, 24).rotateX(Math.PI / 2), white);
      ring.position.y = 0.02;
      vis.add(ring);
      vis.renderOrder = 7;
      add(vis, new THREE.SphereGeometry(0.24, 8, 6), new THREE.Vector3(vv.x, this.vertexY(board, v) + 0.04, vv.z), 0, { kind: 'house', id: v });
    }
    for (const e of spots.roads || []) {
      const ed = board.edges[e];
      const a = board.vertices[ed.a];
      const b = board.vertices[ed.b];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const y = Math.max(this.vertexY(board, ed.a), this.vertexY(board, ed.b)) + 0.04;
      const vis = new THREE.Group();
      vis.add(new THREE.Mesh(new THREE.BoxGeometry(len * 0.55, 0.04, 0.08), glow));
      const edge = new THREE.Mesh(new THREE.BoxGeometry(len * 0.6, 0.02, 0.13), white);
      edge.position.y = -0.012;
      vis.add(edge);
      vis.position.y = 0.03;
      vis.renderOrder = 7;
      add(vis, new THREE.BoxGeometry(len * 0.7, 0.2, 0.26), new THREE.Vector3((a.x + b.x) / 2, y, (a.z + b.z) / 2), -Math.atan2(b.z - a.z, b.x - a.x), { kind: 'road', id: e });
    }
    for (const hid of spots.hexes || []) {
      const h = board.hexes[hid];
      const vis = new THREE.Group();
      vis.add(new THREE.Mesh(hexRingGeometry(0.72, 0.9), glow));
      vis.add(new THREE.Mesh(hexRingGeometry(0.9, 0.95), white));
      vis.renderOrder = 7;
      add(vis, new THREE.CylinderGeometry(0.85, 0.85, 0.3, 6).rotateY(Math.PI / 6), new THREE.Vector3(h.x, h._base + 0.03, h.z), 0, { kind: 'hex', id: hid });
    }
    for (const v of spots.upgrades || []) {
      const vv = board.vertices[v];
      const vis = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.025, 6, 32).rotateX(Math.PI / 2), white);
      vis.renderOrder = 7;
      add(vis, new THREE.SphereGeometry(0.36, 8, 6), new THREE.Vector3(vv.x, this.vertexY(board, v) + 0.05, vv.z), 0, { kind: 'manor', id: v });
    }
    this.view.scene.add(g);
  }

  clearSpots() {
    this.selected = null;
    if (this.spotGroup) {
      this.view.scene.remove(this.spotGroup);
      this.spotGroup.traverse((o) => o.geometry && o.geometry.dispose());
      this.spotGroup = null;
    }
    this.view.pickables.length = 0;
    this.hoverSpot = null;
  }

  // 山賊をマスに置く。animate なら前の場所から跳んで移る
  banditPos(hexId) {
    const h = this.board.hexes[hexId];
    // 数字の立て札と重ならないよう、横にずらす（立て札はマスの真ん中）
    return new THREE.Vector3(h.x + (h.number ? 0.5 : 0), h._base, h.z + (h.number ? 0.12 : 0));
  }
  placeBandit(hexId, animate) {
    if (hexId == null || !this.board.hexes[hexId]) return;
    const to = this.banditPos(hexId);
    const b = this.bandit;
    b.visible = true;
    if (!animate || this.banditHex == null || this.banditHex === hexId) {
      b.position.copy(to);
      this.banditHex = hexId;
      return;
    }
    this.banditHex = hexId;
    const from = b.position.clone();
    const yaw = Math.atan2(to.x - from.x, to.z - from.z);
    b.rotation.y = yaw;
    this.anims.push({
      t: 0,
      dur: 0.7,
      step: (k) => {
        const e = easeOut(k);
        b.position.lerpVectors(from, to, e);
        b.position.y += Math.sin(Math.PI * k) * 1.1;
      },
      end: () => b.position.copy(to),
    });
  }

  // 指がのっている目印を大きくする
  setHoverSpot(obj) {
    if (this.selected && obj !== this.selected) return; // 確認中の目印は、指が離れても大きいまま
    if (this.hoverSpot === obj) return;
    if (this.hoverSpot) this.hoverSpot.userData.visual.scale.setScalar(1);
    this.hoverSpot = obj;
    if (obj) obj.userData.visual.scale.setScalar(1.45);
  }

  // サイコロを転がす。止まったら終わる Promise を返す
  rollDice(values) {
    const o = this.view.orbit;
    // カメラから見て盤面の奥にあるサイコロ盆に転がす（画面の上の真ん中は手札やボタンに隠れない）
    const a = o.az + Math.PI;
    const cx = Math.sin(a) * 5.7;
    const cz = Math.cos(a) * 5.7;
    const side = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
    const gy = this.placeTray(cx, cz, a);
    const dur = 1.25;
    return new Promise((resolve) => {
      let done = 0;
      this.dice.forEach((d, i) => {
        const off = (i === 0 ? -1 : 1) * 0.36;
        const end = new THREE.Vector3(cx + side.x * off, gy + 0.21, cz + side.z * off);
        const start = end.clone().add(new THREE.Vector3(-side.x * 1.2 + (Math.random() - 0.5) * 0.4, 1.6 + Math.random() * 0.4, -side.z * 1.2));
        const q0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
        const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2);
        const q1 = yaw.multiply(new THREE.Quaternion().setFromEuler(UP_ROT[values[i]]));
        const spins = 2 + Math.random() * 2;
        const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
        d.visible = true;
        this.anims.push({
          t: 0,
          dur: dur + i * 0.12,
          step: (k) => {
            // 落ちて2回はずむ
            const x = easeOut(Math.min(1, k * 1.15));
            d.position.lerpVectors(start, end, x);
            const bounce = k < 0.45 ? 0 : Math.abs(Math.sin((k - 0.45) * Math.PI * 3.2)) * 0.18 * (1 - k);
            d.position.y = k < 0.45 ? start.y + (end.y - start.y) * (k / 0.45) * (k / 0.45) : end.y + bounce;
            // 回りながら、最後は決まった目が上を向く
            const spin = new THREE.Quaternion().setFromAxisAngle(axis, (1 - easeOut(k)) * spins * Math.PI * 2);
            d.quaternion.copy(q0).slerp(q1, easeOut(k)).premultiply(spin);
          },
          end: () => {
            d.position.copy(end);
            d.quaternion.copy(q1);
            if (++done === 2) resolve();
          },
        });
      });
    });
  }

  // サイコロ盆（浅い木の箱）
  makeTray() {
    const g = new THREE.Group();
    const wood = material('wood', { bump: 1 });
    const W = 1.5;
    const D = 0.9;
    const base = new THREE.Mesh(new THREE.BoxGeometry(W, 0.06, D).translate(0, 0.03, 0), wood);
    base.receiveShadow = base.castShadow = true;
    g.add(base);
    const felt = new THREE.Mesh(new THREE.BoxGeometry(W - 0.12, 0.01, D - 0.12).translate(0, 0.065, 0), new THREE.MeshStandardMaterial({ color: 0x2f4a3a, roughness: 1 }));
    felt.receiveShadow = true;
    g.add(felt);
    for (const [w, d, x, z] of [[W, 0.06, 0, (D - 0.06) / 2], [W, 0.06, 0, -(D - 0.06) / 2], [0.06, D, (W - 0.06) / 2, 0], [0.06, D, -(W - 0.06) / 2, 0]]) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d).translate(x, 0.11, z), wood);
      rim.castShadow = rim.receiveShadow = true;
      g.add(rim);
    }
    return g;
  }

  placeTray(x, z, a) {
    const gy = Math.max(this.view.groundHeight(x, z), this.view.groundHeight(x + 0.6, z), this.view.groundHeight(x - 0.6, z));
    this.tray.position.set(x, gy, z);
    this.tray.rotation.y = a;
    this.tray.visible = true;
    return gy + 0.07; // 盆の底の高さ
  }

  // 勝った人の建物から、金色の輪が何度か広がる
  celebrate(player, state) {
    const board = this.board;
    const st = state || this.lastState;
    if (!st) return;
    const spots = Object.entries(st.buildings).filter(([, b]) => b.owner === player).map(([v]) => Number(v));
    const geo = new THREE.TorusGeometry(0.3, 0.03, 6, 32).rotateX(Math.PI / 2);
    for (let wave = 0; wave < 4; wave++) {
      for (const v of spots) {
        const vv = board.vertices[v];
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0, depthWrite: false }));
        const y0 = this.vertexY(board, v) + 0.1;
        m.position.set(vv.x, y0, vv.z);
        m.renderOrder = 9;
        this.fx.add(m);
        this.anims.push({
          t: -wave * 0.55,
          dur: 1.4,
          step: (k) => {
            m.scale.setScalar(1 + k * 2.2);
            m.position.y = y0 + k * 0.9;
            m.material.opacity = (1 - k) * 0.95;
          },
          end: () => {
            this.fx.remove(m);
            m.material.dispose();
          },
        });
      }
    }
  }

  // 出た目のマスを光らせ、資源が建物から浮かび上がる
  showProduction(event) {
    const board = this.board;
    const ring = (hexId, color, life) => {
      const h = board.hexes[hexId];
      const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }));
      m.position.set(h.x, h._base + 0.015, h.z);
      m.renderOrder = 6;
      this.fx.add(m);
      this.anims.push({
        t: 0,
        dur: life,
        step: (k) => (m.material.opacity = Math.sin(Math.min(1, k * 1.4) * Math.PI) * 0.9),
        end: () => this.fx.remove(m),
      });
    };
    const lit = new Set(event.payouts.map((p) => p.hex));
    for (const h of board.hexes) if (h.number === event.total && !event.blocked.includes(h.id)) lit.add(h.id);
    for (const id of lit) ring(id, 0xffd76a, 2.2);
    for (const id of event.blocked) ring(id, 0xd0402c, 2.2);

    event.payouts.forEach((p, i) => {
      const v = board.vertices[p.vertex];
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: chipTexture(p.res, p.amount), transparent: true, depthTest: false, opacity: 0 }));
      sp.scale.set(0.5, 0.3, 1);
      sp.renderOrder = 10;
      const y0 = this.vertexY(board, p.vertex) + 0.45;
      sp.position.set(v.x, y0, v.z);
      this.fx.add(sp);
      this.anims.push({
        t: -0.15 * i,
        dur: 1.8,
        step: (k) => {
          sp.position.y = y0 + easeOut(k) * 0.55;
          sp.material.opacity = k < 0.15 ? k / 0.15 : k > 0.75 ? (1 - k) / 0.25 : 1;
        },
        end: () => this.fx.remove(sp),
      });
    });
  }

  tick(dt) {
    this.time = (this.time || 0) + dt;
    if (this.spotGroup) {
      const k = 0.55 + 0.35 * Math.sin(this.time * 4);
      this.spotMats[0].opacity = k;
      this.spotMats[1].opacity = 0.4 + k * 0.5;
    }
    for (const a of [...this.anims]) {
      a.t += dt;
      if (a.t < 0) continue;
      const k = Math.min(1, a.t / a.dur);
      a.step(k);
      if (k >= 1) {
        this.anims.splice(this.anims.indexOf(a), 1);
        a.end();
      }
    }
  }
}
