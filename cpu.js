// CPUの考え方：今の状態を見て「次の一手」を1つ返すだけ（状態は書き換えない）
// ルール係（engine.js）の applyAction に渡せる形で返す。画面・通信対戦でも同じものを使う。
import {
  TERRAINS, RES_KEYS, COSTS, pips, handTotal, vertexIsOpen,
  legalHouseSpots, legalRoadSpots, legalUpgradeSpots, canAfford, piecesLeft,
  tradeRate, robberVictims, playableScrolls, totalPoints, scoreBreakdown, longestRoadLength,
} from './engine.js?v=41dc9001';

// ---- 盤面の読み方 ----
const hexRes = (state, h) => TERRAINS[state.board.hexes[h].terrain].res;

// その人が今、各資源をどれくらい得やすいか（出やすさの合計。屋敷は2倍）
export function production(state, player) {
  const prod = Object.fromEntries(RES_KEYS.map((k) => [k, 0]));
  for (const [v, b] of Object.entries(state.buildings)) {
    if (b.owner !== player) continue;
    for (const h of state.board.vertices[v].hexes) {
      const res = hexRes(state, h);
      if (!res || h === state.robber) continue;
      prod[res] += pips(state.board.hexes[h].number) * (b.type === 'manor' ? 2 : 1);
    }
  }
  return prod;
}

// 角の値打ち：まわりのマスの出やすさ＋まだ持っていない資源のおまけ＋宿場
export function vertexValue(state, v, player, prod = production(state, player)) {
  const vx = state.board.vertices[v];
  let val = 0;
  const kinds = new Set();
  for (const h of vx.hexes) {
    const res = hexRes(state, h);
    if (!res) continue;
    const p = pips(state.board.hexes[h].number);
    const robbed = h === state.robber ? 0.4 : 1;
    // 序盤は木材・粘土（山道と家）が大事。足りていない資源ほど重く見る
    const scarce = 1 + Math.max(0, 4 - prod[res]) * 0.08;
    val += p * robbed * scarce;
    kinds.add(res);
  }
  for (const k of kinds) if (prod[k] === 0) val += 1.6;
  for (const port of state.board.ports) {
    if (!port.vertices.includes(v)) continue;
    if (port.type === 'any') val += 1.2;
    else val += prod[port.type] >= 4 || kinds.has(port.type) ? 2 : 0.5;
  }
  return val;
}

// 自分の山道の網から、家を建てられる良い角へ向かう最初の1本を探す
// from を渡すと、その角から出る辺だけで始める（最初の配置の山道）
function roadToward(state, player, from = null) {
  const { board } = state;
  const prod = production(state, player);
  const blocked = (v) => state.buildings[v] && state.buildings[v].owner !== player;
  // 出発点：自分の山道・建物がある角
  const starts = new Set();
  if (from != null) starts.add(from);
  else {
    for (const [e, o] of Object.entries(state.roads)) {
      if (o !== player) continue;
      for (const v of [board.edges[e].a, board.edges[e].b]) if (!blocked(v)) starts.add(v);
    }
    for (const [v, b] of Object.entries(state.buildings)) if (b.owner === player) starts.add(Number(v));
  }
  // 幅優先で3本先まで見る
  let best = null;
  const seen = new Map(); // 角 → { dist, first }
  const queue = [];
  for (const v of starts) {
    seen.set(v, { dist: 0, first: null });
    queue.push(v);
  }
  while (queue.length) {
    const v = queue.shift();
    const cur = seen.get(v);
    if (cur.dist >= 3) continue;
    if (cur.dist > 0 && blocked(v)) continue;
    for (const e of board.vertices[v].edges) {
      if (state.roads[e] != null) continue; // 置かれている辺は通らない（自分の道は出発点に入っている）
      const ed = board.edges[e];
      const w = ed.a === v ? ed.b : ed.a;
      if (seen.has(w)) continue;
      const first = cur.first ?? e;
      seen.set(w, { dist: cur.dist + 1, first });
      queue.push(w);
      if (vertexIsOpen(state, w) && !blocked(w)) {
        const score = vertexValue(state, w, player, prod) / (cur.dist + 1);
        if (!best || score > best.score) best = { score, edge: first, target: w };
      }
    }
  }
  return best;
}

// 最長の山道に近づく辺（今いちばん長くなるもの）
function longestRoadEdge(state, player, spots) {
  let best = null;
  let bestLen = longestRoadLength(state, player);
  for (const e of spots) {
    const L = longestRoadLength({ ...state, roads: { ...state.roads, [e]: player } }, player);
    if (L > bestLen) {
      bestLen = L;
      best = e;
    }
  }
  return best;
}

// ---- ねらい（次に何を建てるか）----
function goals(state, player) {
  const out = [];
  const left = piecesLeft(state, player);
  if (left.manor > 0 && legalUpgradeSpots(state, player).length) out.push('manor');
  if (left.house > 0 && legalHouseSpots(state, player).length) out.push('house');
  if (left.road > 0 && legalRoadSpots(state, player).length && (roadToward(state, player) || nearLongest(state, player))) out.push('road');
  if (state.deck.length) out.push('scroll');
  return out;
}
function nearLongest(state, player) {
  const mine = longestRoadLength(state, player);
  const holder = state.longestRoad;
  return mine >= 3 && (!holder || (holder.player !== player && mine + 2 >= holder.length));
}
const missing = (hand, kind) => {
  const m = {};
  for (const [k, n] of Object.entries(COSTS[kind])) if (hand[k] < n) m[k] = n - hand[k];
  return m;
};
const missCount = (hand, kind) => Object.values(missing(hand, kind)).reduce((a, n) => a + n, 0);

// いちばん近いねらい（足りない枚数が少ないもの。同じなら点になるほう）
function mainGoal(state, player) {
  const hand = state.players[player].hand;
  const order = { manor: 0, house: 1, road: 2, scroll: 3 };
  const gs = goals(state, player);
  if (!gs.length) return null;
  return gs.slice().sort((a, b) => missCount(hand, a) + (a === 'road' ? 1 : 0) + (a === 'scroll' ? 1.5 : 0) - (missCount(hand, b) + (b === 'road' ? 1 : 0) + (b === 'scroll' ? 1.5 : 0)) || order[a] - order[b])[0];
}

// 資源ごとの「手放したくなさ」（ねらいに要る分は手放さない）
function keepNeed(state, player) {
  const need = Object.fromEntries(RES_KEYS.map((k) => [k, 0]));
  const g = mainGoal(state, player);
  for (const kind of [g, 'house', 'road'].filter(Boolean)) for (const [k, n] of Object.entries(COSTS[kind])) need[k] = Math.max(need[k], n);
  return need;
}

// ---- 一手を決める ----
export function decide(state, player, rng = Math.random) {
  if (state.phase === 'over') return null;
  // 交換の申し出への返事
  if (state.offer) {
    if (state.offer.to === player) return { type: 'respondTrade', player, accept: judgeOffer(state, player) };
    return null;
  }
  if (state.phase === 'discard') {
    const n = state.pending.discard[player];
    return n ? { type: 'discard', player, cards: chooseDiscard(state, player, n) } : null;
  }
  if (state.turn !== player) return null;
  switch (state.phase) {
    case 'setup':
      return state.setup.step === 'house' ? { type: 'placeHouse', player, vertex: bestSetupHouse(state, player) } : { type: 'placeRoad', player, edge: bestSetupRoad(state, player) };
    case 'roll': {
      const k = knightNow(state, player, true);
      if (k) return k;
      const d = [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
      return { type: 'roll', player, dice: d };
    }
    case 'robber':
      return { type: 'moveRobber', player, hex: bestRobberHex(state, player), rand: rng() };
    case 'steal':
      return { type: 'steal', player, victim: bestVictim(state, player, state.pending.victims), rand: rng() };
    case 'roadwork': {
      const spots = legalRoadSpots(state, player);
      return { type: 'placeRoad', player, edge: pickRoad(state, player, spots) };
    }
    case 'main':
      return mainMove(state, player) || { type: 'endTurn', player };
  }
  return null;
}

function bestSetupHouse(state, player) {
  const spots = legalHouseSpots(state, player);
  const prod = production(state, player);
  let best = spots[0];
  let bv = -1;
  for (const v of spots) {
    // 1軒目は数字の良さ、2軒目は足りない資源を補えるか（vertexValue が見ている）
    const val = vertexValue(state, v, player, prod) + state.board.vertices[v].hexes.length * 0.2;
    if (val > bv) {
      bv = val;
      best = v;
    }
  }
  return best;
}
function bestSetupRoad(state, player) {
  const spots = legalRoadSpots(state, player);
  const t = roadToward(state, player, state.setup.lastHouse);
  return t && spots.includes(t.edge) ? t.edge : spots[0];
}
function pickRoad(state, player, spots) {
  const t = roadToward(state, player);
  if (t && spots.includes(t.edge)) return t.edge;
  return longestRoadEdge(state, player, spots) ?? spots[0];
}

// 交換・建設・巻物を1つ選ぶ。もうやることがなければ null
function mainMove(state, player) {
  const hand = state.players[player].hand;
  // 巻物（サイコロのあと）
  const sc = scrollMove(state, player);
  if (sc) return sc;
  // 建てられるものは建てる（点になるもの優先）
  const ups = legalUpgradeSpots(state, player);
  if (canAfford(hand, 'manor') && ups.length) {
    const prod0 = production(state, player);
    const v = ups.slice().sort((a, b) => vertexValue(state, b, player, prod0) - vertexValue(state, a, player, prod0))[0];
    return { type: 'upgrade', player, vertex: v };
  }
  const hs = legalHouseSpots(state, player);
  if (canAfford(hand, 'house') && hs.length) {
    const prod0 = production(state, player);
    const v = hs.slice().sort((a, b) => vertexValue(state, b, player, prod0) - vertexValue(state, a, player, prod0))[0];
    return { type: 'placeHouse', player, vertex: v };
  }
  const goal = mainGoal(state, player);
  const rs = legalRoadSpots(state, player);
  // 山道：家の場所が無いとき、または最長の山道をねらえるとき。家の材料を削りすぎない
  if (canAfford(hand, 'road') && rs.length && (hs.length === 0 || nearLongest(state, player)) && goal !== 'manor') {
    const e = hs.length === 0 ? roadToward(state, player)?.edge : longestRoadEdge(state, player, rs);
    if (e != null && rs.includes(e)) return { type: 'placeRoad', player, edge: e };
  }
  // 銀行・宿場で、ねらいに足りない資源を補う
  if (goal) {
    const t = bankTradeFor(state, player, goal);
    if (t) return t;
  }
  // 巻物を引く（ほかにやることがなく、材料がそろっているとき）
  if (canAfford(hand, 'scroll') && state.deck.length && (goal === 'scroll' || !goal || handTotal(hand) >= 6)) {
    // 屋敷の材料（米・金属）を食ってしまうときは控える
    if (goal !== 'manor' || hand.rice >= 3) return { type: 'buyScroll', player };
  }
  // 手札が多すぎると7で失うので、余りを交換して減らす
  if (handTotal(hand) >= 8) {
    const t = bankTradeFor(state, player, goal || 'house', true);
    if (t) return t;
  }
  return null;
}

function bankTradeFor(state, player, goal, loose = false) {
  const hand = state.players[player].hand;
  const miss = missing(hand, goal);
  const want = Object.keys(miss).sort((a, b) => miss[b] - miss[a]);
  if (!want.length) return null;
  const need = { ...COSTS[goal] };
  for (const get of want) {
    if (state.bank[get] <= 0) continue;
    // 余っている資源を、いちばん少ない枚数で出せるものから
    const offers = RES_KEYS.filter((k) => k !== get)
      .map((k) => ({ k, rate: tradeRate(state, player, k), spare: hand[k] - (need[k] || 0) }))
      .filter((o) => o.spare >= o.rate)
      .sort((a, b) => a.rate - b.rate || b.spare - a.spare);
    // 足りないのが多すぎる（交換2回以上でも届かない）なら、loose のときだけ
    const total = Object.values(miss).reduce((a, n) => a + n, 0);
    if (offers.length && (total <= 2 || loose)) return { type: 'bankTrade', player, give: offers[0].k, get };
  }
  return null;
}

function scrollMove(state, player) {
  const usable = playableScrolls(state, player);
  if (!usable.length) return null;
  const hand = state.players[player].hand;
  const k = knightNow(state, player, false);
  if (k) return k;
  if (usable.includes('roadwork')) {
    const rs = legalRoadSpots({ ...state, phase: 'roadwork' }, player);
    if (rs.length && (legalHouseSpots(state, player).length === 0 || nearLongest(state, player))) return { type: 'playScroll', player, scroll: 'roadwork' };
  }
  const goal = mainGoal(state, player);
  if (usable.includes('harvest') && goal) {
    const miss = missing(hand, goal);
    const want = Object.entries(miss).flatMap(([r, n]) => Array(n).fill(r)).filter((r) => state.bank[r] > 0);
    if (want.length >= 1 && want.length <= 2) {
      const res = want[0];
      const res2 = want[1] || want[0];
      if (state.bank[res] + (res === res2 ? 0 : 1) >= (res === res2 ? 2 : 1)) return { type: 'playScroll', player, scroll: 'harvest', res, res2 };
    }
  }
  if (usable.includes('monopoly')) {
    // ほかの人が合わせて4枚以上持っていそうな資源（手札の合計から見当をつける）
    let best = null;
    for (const r of RES_KEYS) {
      const others = state.players.filter((p) => p.id !== player).reduce((a, p) => a + p.hand[r], 0);
      if (others >= 4 && (!best || others > best.n)) best = { r, n: others };
    }
    if (best) return { type: 'playScroll', player, scroll: 'monopoly', res: best.r };
  }
  return null;
}

// 用心棒を使うか：自分のマスに山賊がいる・最強の用心棒団まであと少し
function knightNow(state, player, beforeRoll) {
  if (!playableScrolls(state, player).includes('knight')) return null;
  const onMine = state.board.hexes[state.robber].corners.some((v) => state.buildings[v]?.owner === player);
  const p = state.players[player];
  const guard = state.strongestGuard;
  const chase = p.knights + 1 >= 3 && (!guard || (guard.player !== player && p.knights + 1 > guard.count));
  if (onMine || chase || (!beforeRoll && p.scrolls.knight >= 2)) return { type: 'playScroll', player, scroll: 'knight' };
  return null;
}

// 山賊を置くマス：ほかの人（特に点の高い人）の出やすさを止められる所。自分の建物があるマスは避ける
function bestRobberHex(state, player) {
  let best = null;
  for (const h of state.board.hexes) {
    if (h.id === state.robber) continue;
    let score = 0;
    let mine = false;
    for (const v of h.corners) {
      const b = state.buildings[v];
      if (!b) continue;
      if (b.owner === player) mine = true;
      else score += (h.number ? pips(h.number) : 0) * (b.type === 'manor' ? 2 : 1) * (1 + totalPoints(state, b.owner) * 0.15);
    }
    if (robberVictims(state, h.id, player).length) score += 1;
    if (mine) score -= 20;
    if (!best || score > best.score) best = { score, id: h.id };
  }
  return best.id;
}
function bestVictim(state, player, victims) {
  return victims.slice().sort((a, b) => scoreBreakdown(state, b, true).total * 2 + handTotal(state.players[b].hand) - (scoreBreakdown(state, a, true).total * 2 + handTotal(state.players[a].hand)))[0];
}

// 7のとき捨てる：ねらいに要らない資源・多く持っている資源から
function chooseDiscard(state, player, n) {
  const hand = { ...state.players[player].hand };
  const need = keepNeed(state, player);
  const cards = Object.fromEntries(RES_KEYS.map((k) => [k, 0]));
  for (let i = 0; i < n; i++) {
    const k = RES_KEYS.filter((r) => hand[r] > 0).sort((a, b) => hand[b] - need[b] - (hand[a] - need[a]))[0];
    hand[k]--;
    cards[k]++;
  }
  return cards;
}

// 交換の申し出を受けるか：自分にとって得で、相手が勝ちそうでないとき
function judgeOffer(state, player) {
  const o = state.offer;
  const me = state.players[player];
  if (RES_KEYS.some((k) => me.hand[k] < (o.get[k] || 0))) return false;
  if (scoreBreakdown(state, o.from, true).total >= state.target - 2) return false;
  const need = keepNeed(state, player);
  // もらう資源の値打ち：足りていない資源ほど高い
  const worth = (k, have) => (have < need[k] ? 1.5 : 0.7);
  let gain = 0;
  for (const [k, n] of Object.entries(o.give)) for (let i = 0; i < n; i++) gain += worth(k, me.hand[k] + i);
  let loss = 0;
  for (const [k, n] of Object.entries(o.get)) for (let i = 0; i < n; i++) loss += worth(k, me.hand[k] - 1 - i);
  return gain > loss;
}
