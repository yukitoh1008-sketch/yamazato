// ルール係（engine.js）
// 盤面・手札・点数などの「今の状態」を扱う。画面（3D）のことは何も知らない。
// 段階1では「盤面を作る」部分だけを入れている。

export const RESOURCES = {
  wood: { name: '木材', color: '#3f6b35' },
  clay: { name: '粘土', color: '#b0583a' },
  metal: { name: '金属', color: '#7d8590' },
  rice: { name: '米', color: '#d2ac3c' },
  silk: { name: '絹', color: '#a07cc0' },
};

export const TERRAINS = {
  forest: { name: '森', res: 'wood' },
  clay: { name: '粘土山', res: 'clay' },
  mine: { name: '鉱山', res: 'metal' },
  paddy: { name: '棚田', res: 'rice' },
  mulberry: { name: '桑畑', res: 'silk' },
  mist: { name: '霧の谷', res: null },
};

// ルール書 1. 盤面 の枚数
export const TERRAIN_BAG = [
  ...Array(4).fill('forest'),
  ...Array(3).fill('clay'),
  ...Array(3).fill('mine'),
  ...Array(4).fill('paddy'),
  ...Array(4).fill('mulberry'),
  'mist',
];
export const NUMBER_BAG = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
export const PORT_BAG = ['any', 'any', 'any', 'any', 'wood', 'clay', 'metal', 'rice', 'silk'];

// 2個のサイコロでその目が出る組み合わせの数（2と12は1、6と8は5）
export function pips(n) {
  return n === 7 || n == null ? 0 : 6 - Math.abs(7 - n);
}

// 同じシード（種の数）からは必ず同じ盤面ができる乱数
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 六角形の座標（q, r の2つの数で位置を表す方式）
export const HEX_DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

// 盤面上の位置（x, z）。六角形の中心から角までの長さを1とする。角が上下を向く並べ方。
export function hexToXZ(q, r) {
  return { x: Math.sqrt(3) * (q + r / 2), z: 1.5 * r };
}

// 角の向き：30°, 90°, 150°, … （x = cos, z = sin）
export function cornerOffset(k) {
  const a = (Math.PI / 180) * (60 * k + 30);
  return { x: Math.cos(a), z: Math.sin(a) };
}

function hexLayout(radius) {
  const list = [];
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      const s = -q - r;
      if (Math.abs(s) > radius) continue;
      list.push({ q, r, ring: Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) });
    }
  }
  // 中央 → 内側 → 外側の順にそろえる（並びを毎回同じにするため）
  list.sort((a, b) => a.ring - b.ring || a.r - b.r || a.q - b.q);
  return list;
}

export function neighborsOf(board, hex) {
  return HEX_DIRS.map(([dq, dr]) => board.hexes.find((h) => h.q === hex.q + dq && h.r === hex.r + dr)).filter(Boolean);
}

// 6と8（赤字の数字）が隣り合っている組を返す。空なら決まりを守れている。
export function redNumbersAdjacent(board) {
  const pairs = [];
  for (const h of board.hexes) {
    if (h.number !== 6 && h.number !== 8) continue;
    for (const n of neighborsOf(board, h)) {
      if ((n.number === 6 || n.number === 8) && h.id < n.id) pairs.push([h.id, n.id]);
    }
  }
  return pairs;
}

// 角（家を建てる場所）と辺（山道を置く場所）を作る
function buildGraph(hexes) {
  const vertices = [];
  const vIndex = new Map();
  // 小数のまま文字にすると「-0.000」と「0.000」が別物になるので、整数に丸めてから比べる
  const key = (x, z) => `${Math.round(x * 1000)},${Math.round(z * 1000)}`;
  for (const h of hexes) {
    h.corners = [];
    for (let k = 0; k < 6; k++) {
      const o = cornerOffset(k);
      const x = h.x + o.x;
      const z = h.z + o.z;
      const kk = key(x, z);
      let v = vIndex.get(kk);
      if (v === undefined) {
        v = vertices.length;
        vIndex.set(kk, v);
        vertices.push({ id: v, x, z, hexes: [] });
      }
      vertices[v].hexes.push(h.id);
      h.corners.push(v);
    }
  }
  const edges = [];
  const eIndex = new Map();
  for (const h of hexes) {
    h.edges = [];
    for (let k = 0; k < 6; k++) {
      const a = h.corners[k];
      const b = h.corners[(k + 1) % 6];
      const kk = a < b ? `${a}-${b}` : `${b}-${a}`;
      let e = eIndex.get(kk);
      if (e === undefined) {
        e = edges.length;
        eIndex.set(kk, e);
        edges.push({ id: e, a: Math.min(a, b), b: Math.max(a, b), hexes: [] });
      }
      edges[e].hexes.push(h.id);
      h.edges.push(e);
    }
  }
  for (const v of vertices) {
    v.edges = edges.filter((e) => e.a === v.id || e.b === v.id).map((e) => e.id);
  }
  return { vertices, edges };
}

// 宿場：外周の辺30本から、ほぼ等間隔に9本を選ぶ
function placePorts(hexes, vertices, edges, rng) {
  const outer = edges
    .filter((e) => e.hexes.length === 1)
    .map((e) => {
      const va = vertices[e.a];
      const vb = vertices[e.b];
      return { e, ang: Math.atan2((va.z + vb.z) / 2, (va.x + vb.x) / 2) };
    })
    .sort((p, q) => p.ang - q.ang);
  const offset = Math.floor(rng() * 3);
  const types = shuffle(PORT_BAG, rng);
  const ports = [];
  for (let i = 0; i < 9; i++) {
    const idx = (Math.round((i * outer.length) / 9) + offset) % outer.length;
    const edge = outer[idx].e;
    const type = types[i];
    ports.push({ id: i, edge: edge.id, vertices: [edge.a, edge.b], hex: edge.hexes[0], type, ratio: type === 'any' ? 3 : 2 });
  }
  return ports;
}

export function generateBoard(seed) {
  const rng = makeRng(seed);
  const terrains = shuffle(TERRAIN_BAG, rng);
  const hexes = hexLayout(2).map((c, i) => {
    const p = hexToXZ(c.q, c.r);
    return { id: i, q: c.q, r: c.r, ring: c.ring, x: p.x, z: p.z, terrain: terrains[i], number: null };
  });

  // 数字札：6と8が隣り合わない並びが出るまで配り直す
  const board = { seed, hexes };
  const numbered = hexes.filter((h) => h.terrain !== 'mist');
  let tries = 0;
  for (;;) {
    tries++;
    const nums = shuffle(NUMBER_BAG, rng);
    numbered.forEach((h, i) => (h.number = nums[i]));
    if (redNumbersAdjacent(board).length === 0) break;
    if (tries > 5000) throw new Error('数字札を並べられませんでした');
  }

  const { vertices, edges } = buildGraph(hexes);
  const ports = placePorts(hexes, vertices, edges, rng);
  const robber = hexes.find((h) => h.terrain === 'mist').id;
  return { seed, hexes, vertices, edges, ports, robber, numberTries: tries };
}

// =====================================================================
// 段階2：手札・銀行・サイコロ・資源の配布
// 状態（state）は直接書き換えず、操作のたびに新しい状態を返す。
// こうしておくと、②の通信対戦で「同じ操作を全員に配れば、全員が同じ状態になる」。
// =====================================================================

export const RES_KEYS = ['wood', 'clay', 'metal', 'rice', 'silk'];
export const BANK_START = 19; // 銀行にある各資源の枚数

export const PLAYER_COLORS = [
  { key: 'shu', name: '朱', hex: '#c23b2a' },
  { key: 'ai', name: '藍', hex: '#2c5aa0' },
  { key: 'yamabuki', name: '山吹', hex: '#e0a526' },
  { key: 'shiro', name: '白', hex: '#ece6d8' },
];

const emptyHand = () => Object.fromEntries(RES_KEYS.map((k) => [k, 0]));
export const handTotal = (hand) => RES_KEYS.reduce((s, k) => s + hand[k], 0);

// ゲームの始まりの状態
// players: [{ name, cpu }] を3〜4人分
export function createGame(board, players, opts = {}) {
  return {
    board,
    players: players.map((p, i) => ({
      id: i, name: p.name, cpu: !!p.cpu, color: PLAYER_COLORS[i], hand: emptyHand(),
      scrolls: emptyScrolls(), // 使える巻物
      newScrolls: emptyScrolls(), // この手番に引いた巻物（次の手番から使える）
      knights: 0, // 使った用心棒の数
    })),
    bank: Object.fromEntries(RES_KEYS.map((k) => [k, BANK_START])),
    buildings: {}, // 角の番号 → { owner, type: 'house' | 'manor' }
    roads: {}, // 辺の番号 → 持ち主
    robber: board.robber,
    turn: validOrder(opts.order, players.length)[0], // 手番の人
    // 'setup'＝最初の配置 / 'roll'＝サイコロを振る前 / 'main'＝交換・建設
    phase: 'setup',
    // 最初の配置：1人目→最後の人→（逆順で）最後の人→1人目
    // 手番の順（最初にサイコロを振って、出目の大きい順に決める）
    order: validOrder(opts.order, players.length),
    orderRolls: opts.orderRolls ?? null, // 順番決めのサイコロの記録（表示用）
    setup: { order: snakeOrder(validOrder(opts.order, players.length)), index: 0, step: 'house', lastHouse: null },
    lastRoll: null,
    target: opts.target ?? 10, // 勝ちに必要な点数
    longestRoad: null, // 最長の山道 { player, length }
    strongestGuard: null, // 最強の用心棒団 { player, count }
    winner: null,
    deck: shuffle(SCROLL_BAG, makeRng((board.seed ^ 0x5eed) >>> 0)), // 巻物の山札（最後の1枚から引く）
    scrollPlayed: false, // この手番に巻物を使ったか
    pending: null, // 7のときに捨てる枚数 { discard: { 人: 枚数 } } / 奪う相手の候補 { victims: [...] }
    returnPhase: null, // 山賊・山道普請が終わったら戻る段階
    freeRoads: 0, // 山道普請で残っている無料の山道
    offer: null, // プレイヤー同士の交換の申し出 { from, to, give, get }
  };
}

function validOrder(order, n) {
  const ok = Array.isArray(order) && order.length === n && [...order].sort().every((v, i) => v === i);
  return ok ? order.slice() : [...Array(n).keys()];
}

// 手番の順：1人目→最後の人、のあとの人
export function nextPlayer(state, p) {
  const ord = state.order ?? [...state.players.keys()];
  return ord[(ord.indexOf(p) + 1) % ord.length];
}

// 順番決め：全員がサイコロを2つ振り、合計の大きい順。同じ目の人どうしは振り直す
// 返り値 { order: [人, ...], rounds: [{ 人: [目, 目], ... }, ...] }
export function rollForOrder(n, rng = Math.random) {
  const rounds = [];
  const decide = (group) => {
    if (group.length <= 1) return group;
    const round = {};
    for (const p of group) round[p] = rollDice(rng);
    rounds.push(round);
    const tot = (p) => round[p][0] + round[p][1];
    const totals = [...new Set(group.map(tot))].sort((a, b) => b - a);
    return totals.flatMap((t) => decide(group.filter((p) => tot(p) === t)));
  };
  return { order: decide([...Array(n).keys()]), rounds };
}

function snakeOrder(order) {
  const a = order.slice();
  return [...a, ...a.slice().reverse()];
}

// 状態の写しを作る（盤面は変わらないので写さない）
function cloneState(s) {
  return {
    ...s,
    players: s.players.map((p) => ({ ...p, hand: { ...p.hand }, scrolls: { ...p.scrolls }, newScrolls: { ...p.newScrolls } })),
    bank: { ...s.bank },
    deck: s.deck ? s.deck.slice() : [],
    pending: s.pending ? { ...s.pending, discard: s.pending.discard ? { ...s.pending.discard } : undefined } : null,
    buildings: { ...s.buildings },
    roads: { ...s.roads },
    setup: s.setup ? { ...s.setup } : null,
  };
}

// サイコロ2個。rng は 0以上1未満の数を返す関数
export function rollDice(rng = Math.random) {
  return [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
}

// 角のとなりの角
export function vertexNeighbors(board, v) {
  return board.vertices[v].edges.map((e) => {
    const ed = board.edges[e];
    return ed.a === v ? ed.b : ed.a;
  });
}

// その角に家を建てられる「距離の決まり」を満たしているか（その角と隣の角に建物がない）
export function vertexIsOpen(state, v) {
  if (state.buildings[v]) return false;
  return vertexNeighbors(state.board, v).every((n) => !state.buildings[n]);
}

// 出た目で「誰が・どの資源を・何枚」もらうかを計算する（状態は変えない）
// 戻り値:
//   payouts  実際に配る分 [{ player, res, amount, hex, vertex }]
//   blocked  山賊がいて出なかったマス
//   shortage 銀行が足りず誰ももらえなかった資源
export function computeProduction(state, total) {
  const { board } = state;
  const result = { payouts: [], blocked: [], shortage: [] };
  if (total === 7) return result;

  // まず「本来もらえる分」を集める
  const claims = []; // { player, res, amount, hex, vertex }
  for (const h of board.hexes) {
    if (h.number !== total) continue;
    const res = TERRAINS[h.terrain].res;
    if (!res) continue;
    if (h.id === state.robber) {
      result.blocked.push(h.id);
      continue;
    }
    for (const v of h.corners) {
      const b = state.buildings[v];
      if (!b) continue;
      claims.push({ player: b.owner, res, amount: b.type === 'manor' ? 2 : 1, hex: h.id, vertex: v });
    }
  }

  // 資源ごとに銀行の残りと比べる
  for (const res of RES_KEYS) {
    const list = claims.filter((c) => c.res === res);
    if (!list.length) continue;
    const need = list.reduce((s, c) => s + c.amount, 0);
    const owners = new Set(list.map((c) => c.player));
    if (need <= state.bank[res]) {
      result.payouts.push(...list);
    } else if (owners.size === 1) {
      // 1人だけなら、銀行にある分だけもらえる
      let left = state.bank[res];
      for (const c of list) {
        if (left <= 0) break;
        const a = Math.min(c.amount, left);
        left -= a;
        result.payouts.push({ ...c, amount: a });
      }
    } else {
      result.shortage.push(res);
    }
  }
  return result;
}

// 操作を1つ受けて、新しい状態と「何が起きたか」を返す
// 戻り値: { state, events } または { error }
export function applyAction(state, action) {
  if (state.phase === 'over') return { error: 'ゲームは終わりました' };
  const r = applyCore(state, action);
  if (r.error || r.state.phase === 'setup') return r;
  // 動いたあと、ボーナス点の持ち主と勝ちを確かめる
  const events = [...r.events, ...updateBonuses(r.state, state)];
  const me = r.state.turn;
  const pts = totalPoints(r.state, me);
  if (pts >= r.state.target) {
    r.state.phase = 'over';
    r.state.winner = me;
    r.state.offer = null;
    events.push({ type: 'win', player: me, points: pts });
  }
  return { state: r.state, events };
}

function applyCore(state, action) {
  const me = state.players[state.turn];
  if (state.offer && action.type !== 'respondTrade' && action.type !== 'cancelOffer') return { error: '交換の返事を待っています' };
  if (action.type === 'respondTrade') return respondTrade(state, action);
  if (action.type === 'cancelOffer') return cancelOffer(state, action);
  switch (action.type) {
    case 'roll': {
      if (action.player !== state.turn) return { error: '手番ではありません' };
      if (state.phase !== 'roll') return { error: 'サイコロはもう振りました' };
      const d = action.dice;
      if (!Array.isArray(d) || d.length !== 2 || d.some((x) => !Number.isInteger(x) || x < 1 || x > 6)) return { error: 'サイコロの目がおかしいです' };
      const total = d[0] + d[1];
      const s = cloneState(state);
      const prod = computeProduction(state, total);
      for (const p of prod.payouts) {
        s.players[p.player].hand[p.res] += p.amount;
        s.bank[p.res] -= p.amount;
      }
      s.lastRoll = { dice: d, total };
      s.phase = 'main';
      let discards = null;
      if (total === 7) {
        // 手札が8枚以上の人は半分（端数切り捨て）を捨てる → そのあと山賊を動かす
        const need = {};
        for (const p of state.players) {
          const t = handTotal(p.hand);
          if (t >= 8) need[p.id] = Math.floor(t / 2);
        }
        s.returnPhase = 'main';
        if (Object.keys(need).length) {
          s.phase = 'discard';
          s.pending = { discard: need };
          discards = need;
        } else s.phase = 'robber';
      }
      return { state: s, events: [{ type: 'roll', player: me.id, dice: d, total, discards, ...prod }] };
    }
    case 'endTurn': {
      if (action.player !== state.turn) return { error: '手番ではありません' };
      if (state.phase === 'roll') return { error: '先にサイコロを振ってください' };
      if (state.phase !== 'main') return { error: '今は手番を終えられません' };
      const s = cloneState(state);
      // この手番に引いた巻物は、次の手番から使える
      for (const k of SCROLL_KEYS) {
        s.players[me.id].scrolls[k] += s.players[me.id].newScrolls[k];
        s.players[me.id].newScrolls[k] = 0;
      }
      s.scrollPlayed = false;
      s.turn = nextPlayer(state, state.turn);
      s.phase = 'roll';
      return { state: s, events: [{ type: 'endTurn', player: me.id, next: s.turn }] };
    }
    case 'placeHouse':
      return placeHouse(state, action);
    case 'discard':
      return discard(state, action);
    case 'moveRobber':
      return moveRobber(state, action);
    case 'steal':
      return stealAction(state, action);
    case 'bankTrade':
      return bankTrade(state, action);
    case 'bankTradeMulti':
      return bankTradeMulti(state, action);
    case 'offerTrade':
      return offerTrade(state, action);
    case 'buyScroll':
      return buyScroll(state, action);
    case 'playScroll':
      return playScroll(state, action);
    case 'placeRoad':
      return placeRoad(state, action);
    case 'upgrade':
      return upgrade(state, action);
    default:
      return { error: `知らない操作です: ${action.type}` };
  }
}

// ---- 確認用の仮置き（段階3で「最初の配置」を作ったら使わなくなる）----
// 各プレイヤーに家2軒と山道1本ずつを、距離の決まりを守って置く。1人目の1軒は屋敷にする。
export function setupDemo(state, rng = Math.random) {
  const s = cloneState(state);
  const vs = s.board.vertices.filter((v) => v.hexes.length >= 2).map((v) => v.id);
  for (let round = 0; round < 2; round++) {
    for (const p of s.players) {
      for (let tries = 0; tries < 200; tries++) {
        const v = vs[Math.floor(rng() * vs.length)];
        if (!vertexIsOpen(s, v)) continue;
        s.buildings[v] = { owner: p.id, type: round === 0 && p.id === 0 ? 'manor' : 'house' };
        const e = s.board.vertices[v].edges.find((id) => s.roads[id] == null);
        if (e != null) s.roads[e] = p.id;
        break;
      }
    }
  }
  s.phase = 'roll';
  s.setup = null;
  return s;
}

// =====================================================================
// 段階3：最初の配置と建設
// =====================================================================

// ルール書 2. 建てるもの
export const COSTS = {
  road: { wood: 1, clay: 1 },
  house: { wood: 1, clay: 1, rice: 1, silk: 1 },
  manor: { rice: 2, metal: 3 },
};
export const LIMITS = { road: 15, house: 5, manor: 4 };
export const BUILD_NAMES = { road: '山道', house: '家', manor: '屋敷' };

export function canAfford(hand, kind) {
  return Object.entries(COSTS[kind]).every(([k, n]) => hand[k] >= n);
}

// 手元に残っているコマの数
export function piecesLeft(state, player) {
  const bs = Object.values(state.buildings).filter((b) => b.owner === player);
  return {
    road: LIMITS.road - Object.values(state.roads).filter((o) => o === player).length,
    house: LIMITS.house - bs.filter((b) => b.type === 'house').length,
    manor: LIMITS.manor - bs.filter((b) => b.type === 'manor').length,
  };
}

// 建物の点数（家1点・屋敷2点）。巻物とボーナスは段階4・5で足す
export function buildingPoints(state, player) {
  return Object.values(state.buildings)
    .filter((b) => b.owner === player)
    .reduce((s, b) => s + (b.type === 'manor' ? 2 : 1), 0);
}

function pay(s, player, kind) {
  for (const [k, n] of Object.entries(COSTS[kind])) {
    s.players[player].hand[k] -= n;
    s.bank[k] += n;
  }
}

// 自分の山道がその角につながっているか
function ownRoadAt(state, v, player, exceptEdge = null) {
  return state.board.vertices[v].edges.some((e) => e !== exceptEdge && state.roads[e] === player);
}

// 山道をその辺に置けるか（つながり）：
// 端の角に自分の建物がある、または「端の角に相手の建物がなく、その角に自分の山道が来ている」
function roadConnects(state, e, player) {
  const ed = state.board.edges[e];
  return [ed.a, ed.b].some((v) => {
    const b = state.buildings[v];
    if (b && b.owner === player) return true;
    if (b && b.owner !== player) return false; // 相手の家を通り抜けてはつながらない
    return ownRoadAt(state, v, player, e);
  });
}

// ---- 置ける場所の一覧（画面で光らせる場所・CPUが選ぶ候補に使う）----
export function legalHouseSpots(state, player) {
  if (state.phase === 'setup') {
    if (state.setup.step !== 'house' || state.turn !== player) return [];
    return state.board.vertices.filter((v) => vertexIsOpen(state, v.id)).map((v) => v.id);
  }
  if (state.phase !== 'main' || state.turn !== player) return [];
  if (piecesLeft(state, player).house <= 0) return [];
  return state.board.vertices.filter((v) => vertexIsOpen(state, v.id) && ownRoadAt(state, v.id, player)).map((v) => v.id);
}

export function legalRoadSpots(state, player) {
  if (state.turn !== player) return [];
  if (state.phase === 'setup') {
    if (state.setup.step !== 'road') return [];
    return state.board.vertices[state.setup.lastHouse].edges.filter((e) => state.roads[e] == null);
  }
  if ((state.phase !== 'main' && state.phase !== 'roadwork') || piecesLeft(state, player).road <= 0) return [];
  return state.board.edges.filter((e) => state.roads[e.id] == null && roadConnects(state, e.id, player)).map((e) => e.id);
}

export function legalUpgradeSpots(state, player) {
  if (state.phase !== 'main' || state.turn !== player) return [];
  if (piecesLeft(state, player).manor <= 0) return [];
  return Object.entries(state.buildings)
    .filter(([, b]) => b.owner === player && b.type === 'house')
    .map(([v]) => Number(v));
}

// ---- 操作 ----
function placeHouse(state, { player, vertex }) {
  if (player !== state.turn) return { error: '手番ではありません' };
  if (!state.board.vertices[vertex]) return { error: 'そこには置けません' };
  if (!vertexIsOpen(state, vertex)) return { error: 'ほかの家や屋敷に近すぎます（1辺以上離してください）' };
  const s = cloneState(state);

  if (state.phase === 'setup') {
    if (state.setup.step !== 'house') return { error: '先に山道を置いてください' };
    s.buildings[vertex] = { owner: player, type: 'house' };
    s.setup.step = 'road';
    s.setup.lastHouse = vertex;
    // 2周目の家：接しているマスの資源を1枚ずつもらう
    const payouts = [];
    if (state.setup.index >= state.players.length) {
      for (const hid of state.board.vertices[vertex].hexes) {
        const h = state.board.hexes[hid];
        const res = TERRAINS[h.terrain].res;
        if (!res || s.bank[res] <= 0) continue;
        s.bank[res] -= 1;
        s.players[player].hand[res] += 1;
        payouts.push({ player, res, amount: 1, hex: hid, vertex });
      }
    }
    return { state: s, events: [{ type: 'build', kind: 'house', player, vertex, setup: true, payouts }] };
  }

  if (state.phase !== 'main') return { error: '先にサイコロを振ってください' };
  if (!ownRoadAt(state, vertex, player)) return { error: '自分の山道がつながっている角にしか建てられません' };
  if (piecesLeft(state, player).house <= 0) return { error: '家のコマが残っていません' };
  if (!canAfford(state.players[player].hand, 'house')) return { error: '資源が足りません（木材・粘土・米・絹 各1）' };
  pay(s, player, 'house');
  s.buildings[vertex] = { owner: player, type: 'house' };
  return { state: s, events: [{ type: 'build', kind: 'house', player, vertex }] };
}

function placeRoad(state, { player, edge }) {
  if (player !== state.turn) return { error: '手番ではありません' };
  if (!state.board.edges[edge]) return { error: 'そこには置けません' };
  if (state.roads[edge] != null) return { error: 'もう山道があります' };
  const s = cloneState(state);

  if (state.phase === 'setup') {
    if (state.setup.step !== 'road') return { error: '先に家を置いてください' };
    const ed = state.board.edges[edge];
    if (ed.a !== state.setup.lastHouse && ed.b !== state.setup.lastHouse) return { error: '今置いた家から伸ばしてください' };
    s.roads[edge] = player;
    s.setup.index += 1;
    s.setup.step = 'house';
    s.setup.lastHouse = null;
    if (s.setup.index >= s.setup.order.length) {
      // 配置が終わったら、1人目からサイコロを振って始める
      s.phase = 'roll';
      s.turn = s.setup.order[0];
      s.setup = null;
    } else {
      s.turn = s.setup.order[s.setup.index];
    }
    return { state: s, events: [{ type: 'build', kind: 'road', player, edge, setup: true, setupDone: s.phase === 'roll' }] };
  }

  if (state.phase !== 'main' && state.phase !== 'roadwork') return { error: '先にサイコロを振ってください' };
  if (!roadConnects(state, edge, player)) return { error: '自分の山道・家・屋敷につながる辺にしか置けません' };
  if (piecesLeft(state, player).road <= 0) return { error: '山道のコマが残っていません' };
  if (state.phase === 'roadwork') {
    // 山道普請：無料で置く。置き終わるか、もう置ける所がなければ元の段階に戻る
    s.roads[edge] = player;
    s.freeRoads -= 1;
    if (s.freeRoads <= 0 || legalRoadSpots(s, player).length === 0) {
      s.freeRoads = 0;
      s.phase = s.returnPhase;
      s.returnPhase = null;
    }
    return { state: s, events: [{ type: 'build', kind: 'road', player, edge, free: true }] };
  }
  if (!canAfford(state.players[player].hand, 'road')) return { error: '資源が足りません（木材・粘土 各1）' };
  pay(s, player, 'road');
  s.roads[edge] = player;
  return { state: s, events: [{ type: 'build', kind: 'road', player, edge }] };
}

function upgrade(state, { player, vertex }) {
  if (player !== state.turn) return { error: '手番ではありません' };
  if (state.phase !== 'main') return { error: '今は建てられません' };
  const b = state.buildings[vertex];
  if (!b || b.owner !== player || b.type !== 'house') return { error: '自分の家にしか建て替えられません' };
  if (piecesLeft(state, player).manor <= 0) return { error: '屋敷のコマが残っていません' };
  if (!canAfford(state.players[player].hand, 'manor')) return { error: '資源が足りません（米2・金属3）' };
  const s = cloneState(state);
  pay(s, player, 'manor');
  s.buildings[vertex] = { owner: player, type: 'manor' };
  return { state: s, events: [{ type: 'build', kind: 'manor', player, vertex }] };
}

// =====================================================================
// 段階4：交換・山賊・巻物
// =====================================================================

export const SCROLLS = {
  knight: { name: '用心棒', count: 14, desc: '山賊を動かし、そのマスの人から1枚もらう' },
  roadwork: { name: '山道普請', count: 2, desc: '山道を2本、無料で置く' },
  harvest: { name: '豊作', count: 2, desc: '好きな資源を銀行から2枚もらう' },
  monopoly: { name: '買い占め', count: 2, desc: '資源を1種類言い、全員からその資源を全部もらう' },
  landmark: { name: '村の名所', count: 5, desc: '1点。持っているだけで数える' },
};
export const SCROLL_KEYS = Object.keys(SCROLLS);
const SCROLL_BAG = SCROLL_KEYS.flatMap((k) => Array(SCROLLS[k].count).fill(k));
function emptyScrolls() {
  return Object.fromEntries(SCROLL_KEYS.map((k) => [k, 0]));
}
COSTS.scroll = { metal: 1, rice: 1, silk: 1 };
BUILD_NAMES.scroll = '巻物';

const isRes = (r) => RES_KEYS.includes(r);
const sumCards = (cards) => Object.values(cards || {}).reduce((a, n) => a + n, 0);
const validCards = (cards) => cards && Object.entries(cards).every(([k, n]) => isRes(k) && Number.isInteger(n) && n >= 0);
const hasCards = (hand, cards) => Object.entries(cards).every(([k, n]) => hand[k] >= n);

// ---- 銀行・宿場との交換 ----
// その資源を何枚で1枚と交換できるか（4、なんでもの宿場なら3、その資源の宿場なら2）
export function tradeRate(state, player, res) {
  let rate = 4;
  for (const port of state.board.ports) {
    if (!port.vertices.some((v) => state.buildings[v]?.owner === player)) continue;
    if (port.type === 'any') rate = Math.min(rate, 3);
    else if (port.type === res) rate = Math.min(rate, 2);
  }
  return rate;
}

function bankTrade(state, { player, give, get, times = 1 }) {
  if (player !== state.turn) return { error: '手番ではありません' };
  if (state.phase !== 'main') return { error: 'サイコロを振ったあとに交換できます' };
  if (!isRes(give) || !isRes(get) || give === get) return { error: '出す資源ともらう資源を別々に選んでください' };
  if (!Number.isInteger(times) || times < 1) return { error: '枚数がおかしいです' };
  const rate = tradeRate(state, player, give);
  if (state.players[player].hand[give] < rate * times) return { error: `${RESOURCES[give].name}が${rate * times}枚必要です` };
  if (state.bank[get] < times) return { error: `銀行に${RESOURCES[get].name}が足りません` };
  const s = cloneState(state);
  s.players[player].hand[give] -= rate * times;
  s.bank[give] += rate * times;
  s.players[player].hand[get] += times;
  s.bank[get] -= times;
  return { state: s, events: [{ type: 'bankTrade', player, give, get, rate, times }] };
}

// まとめて交換：いくつかの資源を出して、いくつかの資源をもらう（1回で済ませる）
// gives は出す枚数（それぞれの資源の交換レートの倍数）、gets はもらう枚数。出す分の「組」の数ともらう枚数が同じであること
function bankTradeMulti(state, { player, gives, gets }) {
  if (player !== state.turn) return { error: '手番ではありません' };
  if (state.phase !== 'main') return { error: 'サイコロを振ったあとに交換できます' };
  if (!validCards(gives) || !validCards(gets)) return { error: '資源の指定がおかしいです' };
  let lots = 0;
  for (const [k, n] of Object.entries(gives)) {
    if (!n) continue;
    const rate = tradeRate(state, player, k);
    if (n % rate) return { error: `${RESOURCES[k].name}は${rate}枚ずつ出してください` };
    if (gets[k]) return { error: '同じ資源を出してもらうことはできません' };
    lots += n / rate;
  }
  const want = sumCards(gets);
  if (!lots || lots !== want) return { error: `出す分で${lots}枚もらえます（今は${want}枚）` };
  if (!hasCards(state.players[player].hand, gives)) return { error: '出す資源が足りません' };
  for (const [k, n] of Object.entries(gets)) if (state.bank[k] < n) return { error: `銀行に${RESOURCES[k].name}が足りません` };
  const s = cloneState(state);
  const h = s.players[player].hand;
  for (const [k, n] of Object.entries(gives)) { h[k] -= n; s.bank[k] += n; }
  for (const [k, n] of Object.entries(gets)) { h[k] += n; s.bank[k] -= n; }
  const clean = (c) => Object.fromEntries(Object.entries(c).filter(([, n]) => n > 0));
  return { state: s, events: [{ type: 'bankTradeMulti', player, gives: clean(gives), gets: clean(gets) }] };
}

// ---- プレイヤー同士の交換（手番の人が持ちかけ、相手が返事をする）----
function offerTrade(state, { player, to, give, get }) {
  if (player !== state.turn) return { error: '手番ではありません' };
  if (state.phase !== 'main') return { error: 'サイコロを振ったあとに交換できます' };
  if (to === player || !state.players[to]) return { error: '相手を選んでください' };
  if (!validCards(give) || !validCards(get) || sumCards(give) === 0 || sumCards(get) === 0) return { error: '出す資源ともらう資源を1枚以上選んでください' };
  if (RES_KEYS.some((k) => give[k] > 0 && get[k] > 0)) return { error: '同じ資源を出してもらうことはできません' };
  if (!hasCards(state.players[player].hand, give)) return { error: '出す資源が足りません' };
  const s = cloneState(state);
  s.offer = { from: player, to, give: { ...give }, get: { ...get } };
  return { state: s, events: [{ type: 'offer', ...s.offer }] };
}

function respondTrade(state, { player, accept }) {
  const o = state.offer;
  if (!o) return { error: '交換の申し出はありません' };
  if (player !== o.to) return { error: 'あなたへの申し出ではありません' };
  const s = cloneState(state);
  s.offer = null;
  if (!accept) return { state: s, events: [{ type: 'tradeDeclined', ...o }] };
  if (!hasCards(state.players[o.to].hand, o.get)) return { error: '渡す資源が足りません' };
  if (!hasCards(state.players[o.from].hand, o.give)) return { error: '相手の資源が足りなくなっています' };
  for (const [k, n] of Object.entries(o.give)) {
    s.players[o.from].hand[k] -= n;
    s.players[o.to].hand[k] += n;
  }
  for (const [k, n] of Object.entries(o.get)) {
    s.players[o.to].hand[k] -= n;
    s.players[o.from].hand[k] += n;
  }
  return { state: s, events: [{ type: 'tradeAccepted', ...o }] };
}

function cancelOffer(state, { player }) {
  if (!state.offer) return { error: '交換の申し出はありません' };
  if (player !== state.offer.from) return { error: '申し出た人だけが取り下げられます' };
  const s = cloneState(state);
  s.offer = null;
  return { state: s, events: [{ type: 'tradeCancelled' }] };
}

// ---- 7が出たとき：捨てる ----
function discard(state, { player, cards }) {
  if (state.phase !== 'discard') return { error: '今は捨てる場面ではありません' };
  const need = state.pending.discard[player];
  if (need == null) return { error: '捨てる必要はありません' };
  if (!validCards(cards) || sumCards(cards) !== need) return { error: `${need}枚選んでください` };
  if (!hasCards(state.players[player].hand, cards)) return { error: '持っていない資源は捨てられません' };
  const s = cloneState(state);
  for (const [k, n] of Object.entries(cards)) {
    s.players[player].hand[k] -= n;
    s.bank[k] += n;
  }
  delete s.pending.discard[player];
  if (Object.keys(s.pending.discard).length === 0) {
    s.pending = null;
    s.phase = 'robber';
  }
  return { state: s, events: [{ type: 'discard', player, cards: { ...cards } }] };
}

// 山賊をそのマスに置いたとき、1枚もらえる相手の候補
export function robberVictims(state, hexId, player) {
  const owners = new Set();
  for (const v of state.board.hexes[hexId].corners) {
    const b = state.buildings[v];
    if (b && b.owner !== player && handTotal(state.players[b.owner].hand) > 0) owners.add(b.owner);
  }
  return [...owners];
}

// 手札から無作為に1枚。rand は 0以上1未満（通信対戦では親のPCが決める）
function takeRandomCard(s, from, to, rand) {
  const cards = RES_KEYS.flatMap((k) => Array(s.players[from].hand[k]).fill(k));
  if (!cards.length) return null;
  const r = Math.min(0.999999, Math.max(0, Number(rand) || 0));
  const res = cards[Math.floor(r * cards.length)];
  s.players[from].hand[res] -= 1;
  s.players[to].hand[res] += 1;
  return res;
}

function moveRobber(state, { player, hex, rand }) {
  if (state.phase !== 'robber') return { error: '今は山賊を動かせません' };
  if (player !== state.turn) return { error: '手番ではありません' };
  if (!state.board.hexes[hex]) return { error: 'そのマスはありません' };
  if (hex === state.robber) return { error: '山賊は別のマスへ動かしてください' };
  const s = cloneState(state);
  s.robber = hex;
  const victims = robberVictims(s, hex, player);
  let stolen = null;
  if (victims.length === 1) {
    const res = takeRandomCard(s, victims[0], player, rand);
    stolen = { from: victims[0], res };
  }
  if (victims.length >= 2) {
    s.phase = 'steal';
    s.pending = { victims };
  } else {
    s.phase = s.returnPhase || 'main';
    s.returnPhase = null;
  }
  return { state: s, events: [{ type: 'robber', player, hex, victims, stolen }] };
}

function stealAction(state, { player, victim, rand }) {
  if (state.phase !== 'steal') return { error: '今はもらう相手を選ぶ場面ではありません' };
  if (player !== state.turn) return { error: '手番ではありません' };
  if (!state.pending.victims.includes(victim)) return { error: 'その人からはもらえません' };
  const s = cloneState(state);
  const res = takeRandomCard(s, victim, player, rand);
  s.pending = null;
  s.phase = s.returnPhase || 'main';
  s.returnPhase = null;
  return { state: s, events: [{ type: 'steal', player, victim, res }] };
}

// ---- 巻物 ----
function buyScroll(state, { player }) {
  if (player !== state.turn) return { error: '手番ではありません' };
  if (state.phase !== 'main') return { error: 'サイコロを振ったあとに引けます' };
  if (!state.deck.length) return { error: '巻物の山札がありません' };
  if (!canAfford(state.players[player].hand, 'scroll')) return { error: '資源が足りません（金属・米・絹 各1）' };
  const s = cloneState(state);
  pay(s, player, 'scroll');
  const card = s.deck.pop();
  s.players[player].newScrolls[card] += 1;
  return { state: s, events: [{ type: 'buyScroll', player, card }] };
}

// 今使える巻物（引いた手番のものは使えない・1手番に1枚まで）
export function playableScrolls(state, player) {
  if (player !== state.turn || state.scrollPlayed) return [];
  if (state.phase !== 'roll' && state.phase !== 'main') return [];
  return SCROLL_KEYS.filter((k) => k !== 'landmark' && state.players[player].scrolls[k] > 0);
}

function playScroll(state, { player, scroll, res, res2 }) {
  if (player !== state.turn) return { error: '手番ではありません' };
  if (state.phase !== 'roll' && state.phase !== 'main') return { error: '今は巻物を使えません' };
  if (!SCROLLS[scroll]) return { error: 'その巻物はありません' };
  if (scroll === 'landmark') return { error: '村の名所は持っているだけで1点です' };
  if (state.scrollPlayed) return { error: '巻物は1手番に1枚までです' };
  if (state.players[player].scrolls[scroll] <= 0) {
    if (state.players[player].newScrolls[scroll] > 0) return { error: '引いた手番には使えません' };
    return { error: 'その巻物を持っていません' };
  }
  const s = cloneState(state);
  const ev = { type: 'playScroll', player, scroll };
  if (scroll === 'knight') {
    s.players[player].knights += 1;
    s.returnPhase = state.phase;
    s.phase = 'robber';
  } else if (scroll === 'roadwork') {
    const n = Math.min(2, piecesLeft(state, player).road);
    const t = { ...s, phase: 'roadwork' };
    if (n <= 0 || legalRoadSpots(t, player).length === 0) return { error: '山道を置ける場所がありません' };
    s.freeRoads = n;
    s.returnPhase = state.phase;
    s.phase = 'roadwork';
  } else if (scroll === 'harvest') {
    if (!isRes(res) || !isRes(res2)) return { error: '資源を2つ選んでください' };
    const need = { [res]: 0, [res2]: 0 };
    need[res] += 1;
    need[res2] += 1;
    for (const [k, n] of Object.entries(need)) if (state.bank[k] < n) return { error: `銀行に${RESOURCES[k].name}が足りません` };
    for (const [k, n] of Object.entries(need)) {
      s.bank[k] -= n;
      s.players[player].hand[k] += n;
    }
    ev.res = [res, res2];
  } else if (scroll === 'monopoly') {
    if (!isRes(res)) return { error: '資源を1つ選んでください' };
    let total = 0;
    for (const p of s.players) {
      if (p.id === player) continue;
      total += p.hand[res];
      s.players[player].hand[res] += p.hand[res];
      p.hand[res] = 0;
    }
    ev.res = res;
    ev.total = total;
  }
  s.players[player].scrolls[scroll] -= 1;
  s.scrollPlayed = true;
  return { state: s, events: [ev] };
}

// =====================================================================
// 段階5：点数と勝ち
// =====================================================================
export const LONGEST_MIN = 5;
export const GUARD_MIN = 3;

// つながった自分の山道の、いちばん長い1本道の本数（同じ辺は2回通らない・他人の建物では切れる）
export function longestRoadLength(state, player) {
  const { board } = state;
  const mine = (e) => state.roads[e] === player;
  const blocked = (v) => state.buildings[v] && state.buildings[v].owner !== player;
  const used = new Set();
  let best = 0;
  const walk = (v, len) => {
    if (len > best) best = len;
    if (len > 0 && blocked(v)) return; // 他人の家・屋敷の先へは続かない
    for (const e of board.vertices[v].edges) {
      if (!mine(e) || used.has(e)) continue;
      const ed = board.edges[e];
      used.add(e);
      walk(ed.a === v ? ed.b : ed.a, len + 1);
      used.delete(e);
    }
  };
  const starts = new Set();
  for (const [e, o] of Object.entries(state.roads)) {
    if (o !== player) continue;
    starts.add(board.edges[e].a);
    starts.add(board.edges[e].b);
  }
  for (const v of starts) walk(v, 0);
  return best;
}

export function landmarkCount(p) {
  return p.scrolls.landmark + p.newScrolls.landmark;
}

// 点数の内訳。hideLandmarks なら村の名所を数えない（ほかの人に見せる用）
export function scoreBreakdown(state, player, hideLandmarks = false) {
  const p = state.players[player];
  let houses = 0;
  let manors = 0;
  for (const b of Object.values(state.buildings)) {
    if (b.owner !== player) continue;
    if (b.type === 'manor') manors++;
    else houses++;
  }
  const landmarks = hideLandmarks ? 0 : landmarkCount(p);
  const road = state.longestRoad?.player === player ? 2 : 0;
  const guard = state.strongestGuard?.player === player ? 2 : 0;
  return { houses, manors, landmarks, road, guard, total: houses + manors * 2 + landmarks + road + guard };
}
export function totalPoints(state, player) {
  return scoreBreakdown(state, player).total;
}

// ボーナス点の持ち主を決め直す。s を書き換え、変わったら知らせを返す
function updateBonuses(s, prev) {
  const events = [];
  const n = s.players.length;
  // 最長の山道
  const lens = s.players.map((p) => longestRoadLength(s, p.id));
  const holder = s.longestRoad?.player;
  let next = null;
  const top = Math.max(...lens);
  if (top >= LONGEST_MIN) {
    const leaders = lens.map((l, i) => (l === top ? i : -1)).filter((i) => i >= 0);
    if (holder != null && leaders.includes(holder)) next = holder; // 並んだら、先に持っていた人のまま
    else if (leaders.length === 1) next = leaders[0];
    // 持っていた人が切られて、ほかの人が並んだときは、だれも持たない
  }
  s.longestRoad = next == null ? null : { player: next, length: lens[next] };
  if ((holder ?? null) !== next) events.push({ type: 'bonus', kind: 'road', from: holder ?? null, to: next, length: next == null ? top : lens[next] });
  // 最強の用心棒団（使った数は減らないので、上回ったときだけ移る）
  const gh = s.strongestGuard?.player;
  let g = gh ?? null;
  for (let i = 0; i < n; i++) {
    const k = s.players[i].knights;
    if (k < GUARD_MIN) continue;
    if (g == null ? true : k > s.players[g].knights) g = i;
  }
  s.strongestGuard = g == null ? null : { player: g, count: s.players[g].knights };
  if ((gh ?? null) !== g) events.push({ type: 'bonus', kind: 'guard', from: gh ?? null, to: g, count: s.players[g].knights });
  return events;
}

// テスト・画面用：ボーナス点の持ち主を決め直した写しを返す
export function recalcBonuses(state) {
  const s = cloneState(state);
  const events = updateBonuses(s, state);
  return { state: s, events };
}
