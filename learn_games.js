// 練習画面のミニゲーム。どれも本物と同じ作り方の谷（generateBoard）を使うので、毎回ちがう谷で遊べる
// ステージは STAGES に並べる。1つのステージは { id, mark, t, sub, intro, learn, run(ui) }
//   intro … 始める前の村長のひとこと／learn … クリア後に出す「覚えたこと」
//   run(ui) … ゲーム本体。ui.area に描き、終わったら ui.finish(星の数 0〜3, ひとこと) を呼ぶ
import { generateBoard, RESOURCES, RES_KEYS, COSTS, pips, vertexNeighbors } from './engine.js?v=a6d8fd88';

// ===== 小道具 =====
const rnd = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rnd(a.length)];
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = rnd(i + 1); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const newBoard = () => generateBoard(1 + rnd(1e6));
const RN = (k) => RESOURCES[k].name;
export const PC = { 朱: '#c23b2a', 藍: '#2c5aa0', 山吹: '#e0a526', 白: '#ece6d8' };
const TC = { forest: '#4f7f44', clay: '#b8684a', mine: '#8b939c', paddy: '#d9b850', mulberry: '#a888c8', mist: '#b9c0c4' };
const TRES = { forest: 'wood', clay: 'clay', mine: 'metal', paddy: 'rice', mulberry: 'silk', mist: null };
const DIE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const ALLCOST = { ...COSTS, scroll: { metal: 1, rice: 1, silk: 1 } };
const KNAME = { road: '山道', house: '家', manor: '屋敷', scroll: '巻物' };
const emptyHand = () => Object.fromEntries(RES_KEYS.map((k) => [k, 0]));
const handSize = (h) => RES_KEYS.reduce((s, k) => s + h[k], 0);
const canBuy = (h, kind) => Object.entries(ALLCOST[kind]).every(([k, n]) => h[k] >= n);
const handText = (h) => RES_KEYS.filter((k) => h[k] > 0).map((k) => `${RN(k)}${h[k]}`).join('・') || 'なし';
export const resTag = (k, n = '') => `<span class="res ${k}" style="background:${RESOURCES[k].color}">${RN(k)}${n}</span>`;
const costTags = (kind) => Object.entries(ALLCOST[kind]).map(([k, n]) => resTag(k, n)).join('');
const card = (k, extra = '', attrs = '') => `<button class="card ${k} ${extra}" style="--c:${RESOURCES[k].color}" ${attrs}>${RN(k)}</button>`;

// 角に接するマスの●（出やすさ）の合計
const pipSum = (b, v, robber = null) => b.vertices[v].hexes.reduce((s, hid) => s + (hid === robber ? 0 : pips(b.hexes[hid].number)), 0);
// 家を置ける（その角にも隣の角にも建物が無い）
const isFree = (b, taken, v) => !taken.has(v) && vertexNeighbors(b, v).every((n) => !taken.has(n));
const edgeBetween = (b, a, c) => b.edges.find((e) => (e.a === a && e.b === c) || (e.a === c && e.b === a));

// ===== 谷の絵（SVG） =====
const S = 34;
function houseSvg(x, y, color, manor) {
  const s = manor ? 1.3 : 1;
  const w = 8 * s, h = 6 * s, roof = 7 * s;
  const p = [[x - w, y + h], [x - w, y - h + 2], [x, y - h - roof + 2], [x + w, y - h + 2], [x + w, y + h]].map((q) => q.map((n) => n.toFixed(1)).join(',')).join(' ');
  return `<polygon points="${p}" fill="${color}" stroke="#2b2116" stroke-width="1.6"/>${manor ? `<rect x="${(x - 3).toFixed(1)}" y="${(y - 1).toFixed(1)}" width="6" height="${(h + 1).toFixed(1)}" fill="#2b2116" opacity="0.5"/>` : ''}`;
}
// o: { buildings: Map(v → {c, manor}), roads: [{e, c}], robber, ports, hexClass: {hid: 'hot'|...}, vMarks: [{v, cls, text}], hexMarks: [{h, cls, text}], dots: true }
export function drawBoard(b, o = {}) {
  const X = (x) => (x * S).toFixed(1), Y = (z) => (z * S).toFixed(1);
  const xs = b.vertices.map((v) => v.x * S), ys = b.vertices.map((v) => v.z * S);
  const pad = o.ports ? 30 : 12;
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad;
  const W = Math.max(...xs) - minX + pad, H = Math.max(...ys) - minY + pad;
  let g = '';
  for (const h of b.hexes) {
    const pts = h.corners.map((v) => `${X(b.vertices[v].x)},${Y(b.vertices[v].z)}`).join(' ');
    g += `<polygon class="hx ${o.hexClass?.[h.id] || ''}" points="${pts}" fill="${TC[h.terrain]}" stroke="#f6f1e6" stroke-width="2.5"/>`;
  }
  for (const h of b.hexes) {
    if (!h.number) continue;
    const red = h.number === 6 || h.number === 8;
    const cx = h.x * S, cy = h.z * S;
    g += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="11" fill="#f6f1e6" stroke="#2b2116" stroke-opacity="0.25"/><text x="${cx.toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="bold" fill="${red ? '#c23b2a' : '#2b2116'}">${h.number}</text>`;
    const p = pips(h.number);
    for (let i = 0; i < p; i++) g += `<circle cx="${(cx + (i - (p - 1) / 2) * 2.8).toFixed(1)}" cy="${(cy + 7).toFixed(1)}" r="1" fill="${red ? '#c23b2a' : '#2b2116'}"/>`;
  }
  if (o.ports) {
    for (const p of b.ports) {
      const [a, c] = p.vertices.map((v) => b.vertices[v]);
      const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2, len = Math.hypot(mx, mz);
      const px = (mx / len) * (len + 0.5) * S, pz = (mz / len) * (len + 0.5) * S;
      const label = p.type === 'any' ? '3:1' : `${RN(p.type)}2:1`;
      g += `<line x1="${X(a.x)}" y1="${Y(a.z)}" x2="${px.toFixed(1)}" y2="${pz.toFixed(1)}" stroke="#7a5a32" stroke-width="1.5"/><line x1="${X(c.x)}" y1="${Y(c.z)}" x2="${px.toFixed(1)}" y2="${pz.toFixed(1)}" stroke="#7a5a32" stroke-width="1.5"/>`;
      g += `<rect x="${(px - 15).toFixed(1)}" y="${(pz - 8).toFixed(1)}" width="30" height="16" rx="4" fill="${p.type === 'any' ? '#f6f1e6' : RESOURCES[p.type].color}" stroke="#7a5a32"/><text x="${px.toFixed(1)}" y="${(pz + 4).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="bold" fill="${p.type === 'any' || p.type === 'rice' ? '#2b2116' : '#fff'}">${label}</text>`;
    }
  }
  const robber = o.robber ?? b.robber;
  if (robber != null && robber >= 0) {
    const h = b.hexes[robber];
    const x = h.x * S - 15, y = h.z * S + 2;
    g += `<g class="robber"><ellipse cx="${x.toFixed(1)}" cy="${(y + 11).toFixed(1)}" rx="7" ry="2" fill="#000" opacity="0.25"/><path d="M${(x - 6).toFixed(1)},${(y + 11).toFixed(1)} L${(x - 4).toFixed(1)},${(y - 2).toFixed(1)} Q${x.toFixed(1)},${(y - 5).toFixed(1)} ${(x + 4).toFixed(1)},${(y - 2).toFixed(1)} L${(x + 6).toFixed(1)},${(y + 11).toFixed(1)} Z" fill="#2b2116"/><circle cx="${x.toFixed(1)}" cy="${(y - 7).toFixed(1)}" r="4.5" fill="#2b2116"/></g>`;
  }
  for (const rd of o.roads || []) {
    const e = b.edges[rd.e];
    const a = b.vertices[e.a], c = b.vertices[e.b];
    g += `<line x1="${X(a.x)}" y1="${Y(a.z)}" x2="${X(c.x)}" y2="${Y(c.z)}" stroke="#2b2116" stroke-width="8" stroke-linecap="round"/><line x1="${X(a.x)}" y1="${Y(a.z)}" x2="${X(c.x)}" y2="${Y(c.z)}" stroke="${PC[rd.c]}" stroke-width="5" stroke-linecap="round"/>`;
  }
  if (o.dots) {
    for (const v of b.vertices) if (!o.buildings?.has(v.id)) g += `<circle cx="${X(v.x)}" cy="${Y(v.z)}" r="2.6" fill="#fff" stroke="#2b2116" stroke-width="0.8" opacity="0.85"/>`;
  }
  for (const [v, bd] of o.buildings || []) g += houseSvg(b.vertices[v].x * S, b.vertices[v].z * S, PC[bd.c], bd.manor);
  for (const m of o.hexMarks || []) {
    const h = b.hexes[m.h];
    g += `<g class="mk ${m.cls || ''}"><circle cx="${(h.x * S + 14).toFixed(1)}" cy="${(h.z * S - 13).toFixed(1)}" r="10"/><text x="${(h.x * S + 14).toFixed(1)}" y="${(h.z * S - 9).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="bold">${m.text}</text></g>`;
  }
  for (const m of o.vMarks || []) {
    const v = b.vertices[m.v];
    g += `<g class="mk ${m.cls || ''}"><circle cx="${X(v.x)}" cy="${Y(v.z)}" r="10"/><text x="${X(v.x)}" y="${(v.z * S + 3.8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="bold">${m.text}</text></g>`;
  }
  return `<svg class="board" viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${W.toFixed(1)} ${H.toFixed(1)}" font-family="Yu Gothic UI, Hiragino Sans, sans-serif">${g}</svg>`;
}
// 谷のタップ：押した点にいちばん近い角・マスを返す（小さい印を狙わなくてよいように）
function onBoardTap(el, b, cb) {
  el.onclick = (e) => {
    const svg = el.querySelector('svg.board');
    if (!svg) return;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    const x = p.x / S, z = p.y / S;
    let bestV = null, dv = 1e9;
    for (const v of b.vertices) { const d = Math.hypot(v.x - x, v.z - z); if (d < dv) { dv = d; bestV = v.id; } }
    let bestH = null, dh = 1e9;
    for (const h of b.hexes) { const d = Math.hypot(h.x - x, h.z - z); if (d < dh) { dh = d; bestH = h.id; } }
    cb({ v: dv < 0.5 ? bestV : null, h: dh < 0.9 ? bestH : null });
  };
}

// 時間の棒：ms で空になり、onEnd を呼ぶ。止める関数を返す
function timerBar(el, ms, onEnd) {
  el.innerHTML = '<i></i>';
  const i = el.firstChild;
  i.style.transition = 'none';
  i.style.width = '100%';
  void i.offsetWidth;
  i.style.transition = `width ${ms}ms linear`;
  i.style.width = '0%';
  const t = setTimeout(() => { if (el.isConnected) onEnd(); }, ms);
  return () => { clearTimeout(t); i.style.transition = 'none'; i.style.width = getComputedStyle(i).width; };
}
// サイコロを転がして見せる（約0.6秒）
function rollAnim(el, d1, d2, done) {
  let n = 0;
  el.classList.add('rolling');
  const iv = setInterval(() => {
    if (!el.isConnected) return clearInterval(iv);
    el.innerHTML = `<span>${DIE[1 + rnd(6)]}</span><span>${DIE[1 + rnd(6)]}</span>`;
    if (++n >= 7) {
      clearInterval(iv);
      el.classList.remove('rolling');
      el.innerHTML = `<span>${DIE[d1]}</span><span>${DIE[d2]}</span><b>${d1 + d2}</b>`;
      done();
    }
  }, 80);
}
const facesFor = (t) => { const lo = Math.max(1, t - 6), hi = Math.min(6, t - 1); const d1 = lo + rnd(hi - lo + 1); return [d1, t - d1]; };
// 星：正解の割合などから
const starsBy = (v, a3, a2, a1) => (v >= a3 ? 3 : v >= a2 ? 2 : v >= a1 ? 1 : 0);

// ランダムに建物を置く（距離の決まりを守る）
function placeRandom(b, taken, color, n, filter = () => true, prefer = null) {
  let cands = b.vertices.filter((v) => v.hexes.length >= 2 && filter(v.id)).map((v) => v.id);
  cands = prefer ? cands.sort((a, c) => prefer(c) - prefer(a)).slice(0, Math.max(6, Math.floor(cands.length / 3))) : cands;
  const out = [];
  for (const v of shuffle(cands)) {
    if (out.length >= n) break;
    if (isFree(b, taken, v)) { taken.set(v, { c: color, manor: false }); out.push(v); }
  }
  return out;
}

// =====================================================================
// ステージ
// =====================================================================
export const STAGES = [];

// ---- 1. 収穫の目：出た数字から、自分に届く資源を当てる ----
STAGES.push({
  id: 'harvest', mark: '収', t: '収穫の目', sub: 'サイコロで資源をもらう',
  intro: 'サイコロの<b>合計と同じ数字のマス</b>から、そのマスの<b>角にある家</b>へ資源が届くのじゃ。<br>朱（あなた）の家に何が届くか、すばやく答えてみよ！',
  learn: '出た数字のマスに接する家が、そのマスの資源をもらえる。7が出たら誰ももらえない。',
  run(ui) {
    const b = newBoard();
    const taken = new Map();
    const mine = placeRandom(b, taken, '朱', 2, (v) => b.vertices[v].hexes.length === 3 && b.vertices[v].hexes.every((h) => b.hexes[h].number), (v) => pipSum(b, v));
    placeRandom(b, taken, '藍', 2);
    placeRandom(b, taken, '山吹', 1);
    const myNums = [...new Set(mine.flatMap((v) => b.vertices[v].hexes.map((h) => b.hexes[h].number)).filter(Boolean))];
    const ROUNDS = 8;
    let round = 0, ok = 0, combo = 0;
    const gain = (t) => {
      const h = emptyHand();
      if (t === 7) return h;
      for (const v of mine) for (const hid of b.vertices[v].hexes) { const hx = b.hexes[hid]; if (hx.number === t && hid !== b.robber) h[TRES[hx.terrain]]++; }
      return h;
    };
    const next = () => {
      if (round >= ROUNDS) return ui.finish(starsBy(ok, 7, 5, 3), `${ROUNDS}問中 ${ok}問 正解`);
      round++;
      ui.status(`${round} / ${ROUNDS}問`, ok, combo);
      const x = Math.random();
      const t = x < 0.12 ? 7 : x < 0.75 ? pick(myNums) : 2 + rnd(6) + rnd(6);
      const [d1, d2] = facesFor(t);
      const right = handText(gain(t));
      // まぎらわしい選択肢：ほかの人に届く資源・自分の別の数字のマスの資源など
      const pool = new Set(['なし']);
      for (const h of b.hexes) if (TRES[h.terrain]) pool.add(`${RN(TRES[h.terrain])}1`);
      for (const v of mine) { const rs = b.vertices[v].hexes.map((h) => TRES[b.hexes[h].terrain]).filter(Boolean); if (rs.length >= 2) pool.add(`${RN(rs[0])}1・${RN(rs[1])}1`); }
      pool.delete(right);
      const near = [...pool].filter((s) => b.hexes.some((h) => h.number === t && TRES[h.terrain] && s.startsWith(RN(TRES[h.terrain]))));
      const choices = shuffle([right, ...shuffle([...new Set([...shuffle(near).slice(0, 2), ...shuffle([...pool])])]).filter((s) => s !== right).slice(0, 3)]);
      ui.area.innerHTML = `<div class="dice" id="dice"></div><div class="tbar" id="tbar"></div><div class="bwrap" id="bw">${drawBoard(b, { buildings: taken })}</div><div class="ask">朱に届くのは？</div><div class="choices">${choices.map((c) => `<button class="ch" disabled>${c}</button>`).join('')}</div>`;
      rollAnim(ui.$('dice'), d1, d2, () => {
        const btns = [...ui.area.querySelectorAll('.ch')];
        btns.forEach((x2) => { x2.disabled = false; });
        let answered = false;
        const answer = (c) => {
          if (answered) return;
          answered = true;
          stop();
          btns.forEach((x2) => { x2.disabled = true; if (x2.textContent === right) x2.classList.add('ok'); if (x2.textContent === c && c !== right) x2.classList.add('ng'); });
          const hot = {};
          b.hexes.forEach((h) => { if (h.number === t) hot[h.id] = 'hot'; });
          ui.$('bw').innerHTML = drawBoard(b, { buildings: taken, hexClass: hot });
          if (c === right) { ok++; combo++; ui.good(combo >= 3 ? `${combo}連続！` : '正解！'); } else { combo = 0; ui.bad(c == null ? '時間切れ' : 'ざんねん'); }
          ui.say(t === 7 ? '7はどのマスにも無い。7が出たら山賊が動くのじゃ。' : `光っている${t}のマスに接する家だけがもらえる。朱は「${right}」じゃ。`);
          ui.status(`${round} / ${ROUNDS}問`, ok, combo);
          ui.later(next, 1900);
        };
        btns.forEach((x2) => { x2.onclick = () => answer(x2.textContent); });
        const stop = timerBar(ui.$('tbar'), 8000, () => answer(null));
      });
    };
    next();
  },
});

// ---- 2. 出やすさ早押し：よく出る数字をすばやく選ぶ ----
STAGES.push({
  id: 'odds', mark: '速', t: '出やすさ早押し', sub: '7に近い数字ほどよく出る',
  intro: 'サイコロ2個の合計は、<b>7に近いほどよく出る</b>。6と8がいちばん、2と12はめったに出ん。<br>数字の下の●の数が出やすさじゃ。<b>よく出るほうを早押し！</b>',
  learn: '●の数＝36回振って出る回数。6・8は5回、5・9は4回、4・10は3回、3・11は2回、2・12は1回。',
  run(ui) {
    const NUMS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];
    const ROUNDS = 10;
    let round = 0, ok = 0, combo = 0;
    const token = (n, extra = '') => `<span class="tok ${n === 6 || n === 8 ? 'red' : ''} ${extra}"><b>${n}</b><i>${'●'.repeat(pips(n))}</i></span>`;
    const next = () => {
      if (round >= ROUNDS) return ui.finish(starsBy(ok, 9, 7, 5), `${ROUNDS}問中 ${ok}問 正解`);
      round++;
      ui.status(`${round} / ${ROUNDS}問`, ok, combo);
      let a = pick(NUMS), c;
      if (Math.random() < 0.25) c = 14 - a; else do { c = pick(NUMS); } while (c === a);
      if (round <= 3) ui.area.classList.remove('nodots'); else ui.area.classList.add('nodots'); // 4問目からは●を隠す
      const right = pips(a) === pips(c) ? 'same' : pips(a) > pips(c) ? 'a' : 'c';
      ui.area.innerHTML = `<div class="tbar" id="tbar"></div><div class="ask">${round <= 3 ? 'よく出るのはどっち？' : 'よく出るのはどっち？（ここからは●なし）'}</div>
        <div class="vs"><button class="pickTok" data-k="a">${token(a)}</button><span class="or">VS</span><button class="pickTok" data-k="c">${token(c)}</button></div>
        <button class="ch same" data-k="same">同じくらい</button>`;
      let answered = false;
      const answer = (k) => {
        if (answered) return;
        answered = true;
        stop();
        ui.area.classList.remove('nodots');
        ui.area.querySelectorAll('[data-k]').forEach((x) => { x.disabled = true; if (x.dataset.k === right) x.classList.add('ok'); else if (x.dataset.k === k) x.classList.add('ng'); });
        if (k === right) { ok++; combo++; ui.good(combo >= 3 ? `${combo}連続！` : '正解！'); } else { combo = 0; ui.bad(k == null ? '時間切れ' : 'ざんねん'); }
        ui.say(right === 'same' ? `${a}と${c}は、7から同じだけ離れているので同じくらい出る（●${pips(a)}つ）。` : `${right === 'a' ? a : c}のほうが7に近い。●${Math.max(pips(a), pips(c))}つ 対 ●${Math.min(pips(a), pips(c))}つ。`);
        ui.status(`${round} / ${ROUNDS}問`, ok, combo);
        ui.later(next, 1500);
      };
      ui.area.querySelectorAll('[data-k]').forEach((x) => { x.onclick = () => answer(x.dataset.k); });
      const stop = timerBar(ui.$('tbar'), 5000, () => answer(null));
    };
    next();
  },
});

// ---- 3. おかいもの：手札で建てられる物を全部選ぶ ----
STAGES.push({
  id: 'shop', mark: '買', t: 'おかいもの', sub: '何を建てるのに何が要る？',
  intro: '建てる物ごとに、払う資源が決まっておる。<br>手札を見て、<b>いま建てられる物をぜんぶ</b>選ぶのじゃ。',
  learn: `山道＝${costTags('road')}　家＝${costTags('house')}<br>屋敷＝${costTags('manor')}　巻物＝${costTags('scroll')}`,
  run(ui) {
    const ROUNDS = 5;
    let round = 0, ok = 0, combo = 0;
    const next = () => {
      if (round >= ROUNDS) return ui.finish(starsBy(ok, 5, 4, 3), `${ROUNDS}問中 ${ok}問 正解`);
      round++;
      ui.status(`${round} / ${ROUNDS}問`, ok, combo);
      const h = emptyHand();
      if (Math.random() < 0.8) for (const [k, n] of Object.entries(ALLCOST[pick(Object.keys(ALLCOST))])) h[k] += n;
      for (let i = rnd(4) + (handSize(h) ? 0 : 4); i > 0; i--) h[pick(RES_KEYS)]++;
      if (Math.random() < 0.5) { const k = pick(RES_KEYS.filter((x) => h[x] > 0)); if (k) h[k]--; } // 1枚足りない引っかけ
      const kinds = Object.keys(ALLCOST);
      const right = kinds.filter((k) => canBuy(h, k));
      const sel = new Set();
      const cards = RES_KEYS.flatMap((k) => Array(h[k]).fill(k));
      ui.area.innerHTML = `<div class="ask">手札（${cards.length}枚）</div><div class="hand">${cards.map((k) => card(k, 'static')).join('') || '<span class="none">なし</span>'}</div>
        <div class="ask">建てられる物をぜんぶ選ぶ（ない時は何も選ばない）</div>
        <div class="kinds">${kinds.map((k) => `<button class="kind" data-k="${k}"><b>${KNAME[k]}</b><span>${costTags(k)}</span></button>`).join('')}</div>
        <button class="go big" id="dec">これで決定</button>`;
      ui.area.querySelectorAll('.kind').forEach((x) => { x.onclick = () => { const k = x.dataset.k; if (sel.has(k)) sel.delete(k); else sel.add(k); x.classList.toggle('on', sel.has(k)); }; });
      ui.$('dec').onclick = () => {
        ui.$('dec').disabled = true;
        const good = right.length === sel.size && right.every((k) => sel.has(k));
        ui.area.querySelectorAll('.kind').forEach((x) => { x.disabled = true; const k = x.dataset.k; x.classList.add(canBuy(h, k) ? 'ok' : 'no'); if (sel.has(k) !== canBuy(h, k)) x.classList.add('ng'); });
        if (good) { ok++; combo++; ui.good(combo >= 3 ? `${combo}連続！` : '正解！'); } else { combo = 0; ui.bad('ざんねん'); }
        const miss = kinds.filter((k) => !canBuy(h, k)).map((k) => { const need = Object.entries(ALLCOST[k]).filter(([r, n]) => h[r] < n).map(([r, n]) => `${RN(r)}${n - h[r]}`).join('・'); return `${KNAME[k]}は${need}が足りない`; });
        ui.say(right.length ? `建てられるのは「${right.map((k) => KNAME[k]).join('・')}」。${miss.slice(0, 2).join('、')}。` : `どれも建てられん。${miss.slice(0, 2).join('、')}。`);
        ui.status(`${round} / ${ROUNDS}問`, ok, combo);
        ui.later(next, 2600);
      };
    };
    next();
  },
});

// ---- 4. 家を建てよう：建てられる角をぜんぶ見つける ----
STAGES.push({
  id: 'place', mark: '建', t: '家を建てよう', sub: '置き方の決まり',
  intro: '家を建ててよいのは、<b>自分の山道がつながった角</b>で、<b>隣の角に家がない所</b>だけじゃ。<br>朱が建てられる角を、<b>ぜんぶ</b>タップして見つけよ。まちがえると♥が減るぞ。',
  learn: '家どうしは必ず1辺以上はなす（だれの家でも）。家は自分の山道の先にしか建てられない。',
  run(ui) {
    const ROUNDS = 3;
    let round = 0, hearts = 3;
    const make = () => {
      for (let t = 0; t < 400; t++) {
        const b = newBoard();
        const v0 = pick(b.vertices.filter((v) => v.hexes.length === 3)).id;
        const path = [v0];
        const roads = [];
        for (let i = 0; i < 4; i++) {
          const cur = path[path.length - 1];
          const ns = vertexNeighbors(b, cur).filter((n) => !path.includes(n));
          if (!ns.length) break;
          const n = pick(ns);
          roads.push({ e: edgeBetween(b, cur, n).id, c: '朱' });
          path.push(n);
        }
        if (path.length < 5) continue;
        const taken = new Map([[v0, { c: '朱' }]]);
        // ほかの人の家：朱の山道のそばに置いて、建てられない角を作る
        const near = [...new Set(path.slice(2).flatMap((v) => vertexNeighbors(b, v)))].filter((v) => !path.includes(v));
        for (const v of shuffle(near).slice(0, 2)) if (isFree(b, taken, v)) taken.set(v, { c: pick(['藍', '山吹']) });
        placeRandom(b, taken, '白', 1);
        const legal = path.filter((v) => isFree(b, taken, v));
        const blocked = path.slice(2).filter((v) => !isFree(b, taken, v));
        if (legal.length >= 1 && legal.length <= 3 && blocked.length >= 1) return { b, taken, roads, path, legal };
      }
      return null;
    };
    const next = () => {
      if (round >= ROUNDS) return ui.finish(hearts, `♥ ${hearts} つ残してクリア`);
      round++;
      const sc = make();
      const { b, taken, roads, path, legal } = sc;
      const found = new Set();
      const marks = [];
      const draw = () => { ui.$('bw').innerHTML = drawBoard(b, { buildings: taken, roads, dots: true, vMarks: marks }); };
      ui.status(`${round} / ${ROUNDS}面`, null, null, hearts);
      ui.area.innerHTML = `<div class="ask">朱が家を建てられる角は <b>${legal.length}か所</b>。ぜんぶタップ！</div><div class="bwrap tap" id="bw"></div>`;
      draw();
      let locked = false;
      onBoardTap(ui.$('bw'), b, ({ v }) => {
        if (v == null || locked || found.has(v) || marks.some((m) => m.v === v)) return;
        if (legal.includes(v)) {
          found.add(v);
          marks.push({ v, cls: 'ok', text: '○' });
          ui.good(found.size === legal.length ? 'ぜんぶ見つけた！' : 'そこはOK！');
          draw();
          if (found.size === legal.length) { locked = true; ui.say('よし！ 山道の先で、隣に家がない角だけが建てられる。'); ui.later(next, 1600); }
          return;
        }
        let why;
        if (taken.has(v)) why = 'そこにはもう家がある。';
        else if (!isFree(b, taken, v)) why = '隣の角に家がある。家どうしは1辺以上はなすのじゃ。';
        else if (!path.includes(v)) why = '朱の山道がつながっておらん。';
        else why = 'そこは建てられん。';
        hearts--;
        marks.push({ v, cls: 'ng', text: '×' });
        draw();
        ui.bad('ちがう！');
        ui.say(why);
        ui.status(`${round} / ${ROUNDS}面`, null, null, hearts);
        if (hearts <= 0) { locked = true; ui.later(() => ui.finish(0, '♥がなくなった'), 1400); }
      });
      ui.say('黒いふちの白い点が角じゃ。朱の山道（赤い線）をたどってみよ。');
    };
    next();
  },
});

// ---- 5. 7が出た！：半分捨てても、建てたい物を残す ----
STAGES.push({
  id: 'seven', mark: '捨', t: '7が出た！', sub: '手札8枚以上は半分すてる',
  intro: '7が出ると、<b>手札が8枚以上の人は半分を捨てる</b>（端数は切り捨て）。<br>捨てる札をうまく選んで、<b>建てたい物の資源は残す</b>のじゃ。',
  learn: '7は6回に1回くらい出る。手札は7枚以下にしておくと捨てずにすむ。',
  run(ui) {
    const ROUNDS = 3;
    let round = 0, ok = 0;
    const next = () => {
      if (round >= ROUNDS) return ui.finish(ok, `${ROUNDS}回中 ${ok}回 守りきった`);
      round++;
      ui.status(`${round} / ${ROUNDS}回`, ok);
      const goal = pick(['house', 'manor', 'house']);
      const n = goal === 'manor' ? 9 + rnd(2) : 8 + rnd(3);
      const h = emptyHand();
      for (const [k, c] of Object.entries(ALLCOST[goal])) h[k] += c;
      while (handSize(h) < n) h[pick(RES_KEYS)]++;
      const cards = shuffle(RES_KEYS.flatMap((k) => Array(h[k]).fill(k)));
      const need = Math.floor(n / 2);
      const sel = new Set();
      ui.area.innerHTML = `<div class="banner7">7</div><div class="ask">手札${n}枚 → <b>${need}枚</b>すてる。残したい物：<b>${KNAME[goal]}</b>（${costTags(goal)}）</div>
        <div class="hand pickable">${cards.map((k, i) => card(k, '', `data-i="${i}"`)).join('')}</div><button class="go big" id="dec" disabled>すてる（0 / ${need}）</button>`;
      const upd = () => { ui.$('dec').disabled = sel.size !== need; ui.$('dec').textContent = `すてる（${sel.size} / ${need}）`; };
      ui.area.querySelectorAll('.card').forEach((x) => {
        x.onclick = () => { const i = Number(x.dataset.i); if (sel.has(i)) sel.delete(i); else if (sel.size < need) sel.add(i); x.classList.toggle('out', sel.has(i)); upd(); };
      });
      ui.$('dec').onclick = () => {
        ui.$('dec').disabled = true;
        ui.area.querySelectorAll('.card').forEach((x) => { x.disabled = true; });
        const left = emptyHand();
        cards.forEach((k, i) => { if (!sel.has(i)) left[k]++; });
        if (canBuy(left, goal)) { ok++; ui.good('守った！'); ui.say(`残りの${handText(left)}で${KNAME[goal]}が建てられる。`); } else { ui.bad('建てられない…'); ui.say(`残りは${handText(left)}。${KNAME[goal]}には${costTags(goal)}が要る。`); }
        ui.status(`${round} / ${ROUNDS}回`, ok);
        ui.later(next, 2400);
      };
    };
    next();
  },
});

// ---- 6. 一等地さがし：いちばん資源が入る角を選ぶ ----
STAGES.push({
  id: 'spot', mark: '地', t: '一等地さがし', sub: '最初の家はどこに置く？',
  intro: '最初の家は、ゲームでいちばん大事な一手じゃ。<br>角に接するマスの<b>●の数を足して</b>、合計がいちばん大きい角を探せ！',
  learn: '角の良さは「接するマスの●の合計」。最初の2軒は合計10以上が目安。2・12や3・11は見た目ほど出ない。',
  run(ui) {
    const ROUNDS = 3;
    let round = 0, sumRatio = 0;
    const next = () => {
      if (round >= ROUNDS) { const avg = sumRatio / ROUNDS; return ui.finish(starsBy(avg, 0.97, 0.85, 0.7), `一等地にどれだけ近かったか：平均 ${Math.round(avg * 100)}点`); }
      round++;
      ui.status(`${round} / ${ROUNDS}面`);
      const b = newBoard();
      const sums = b.vertices.map((v) => pipSum(b, v.id));
      const best = Math.max(...sums);
      ui.area.innerHTML = `<div class="ask">いちばん資源が入る角をタップ！</div><div class="bwrap tap" id="bw">${drawBoard(b, { dots: true })}</div>`;
      let done = false;
      onBoardTap(ui.$('bw'), b, ({ v }) => {
        if (v == null || done) return;
        done = true;
        const r = sums[v] / best;
        sumRatio += r;
        const top = sums.map((s, i) => [s, i]).sort((a, c) => c[0] - a[0]).slice(0, 3).map((x) => x[1]);
        const marks = top.filter((i) => i !== v).map((i) => ({ v: i, cls: 'best', text: sums[i] }));
        marks.push({ v, cls: sums[v] === best ? 'ok' : 'ng', text: sums[v] });
        ui.$('bw').innerHTML = drawBoard(b, { vMarks: marks });
        const parts = b.vertices[v].hexes.map((h) => b.hexes[h].number).filter(Boolean).map((n) => `${n}（●${pips(n)}）`).join('＋');
        if (sums[v] === best) ui.good('一等地！'); else if (r >= 0.85) ui.good('おしい！'); else ui.bad('もっと良い所が…');
        ui.say(`選んだ角は ${parts || '何もない'} ＝ <b>${sums[v]}</b>。いちばんは <b>${best}</b>（金色の印）。`);
        ui.later(next, 3200);
      });
    };
    next();
  },
});

// ---- 7. 交換上手：宿場と銀行で、少ない回数で建てる ----
STAGES.push({
  id: 'trade', mark: '換', t: '交換上手', sub: '銀行4:1・宿場3:1と2:1',
  intro: '足りない資源は交換で作る。<b>銀行は4枚で1枚</b>、宿場に家があれば<b>3枚で1枚</b>や<b>2枚で1枚</b>になる。<br><b>なるべく少ない回数</b>で目標を建てよ！',
  learn: 'たくさん入る資源と同じ種類の2:1宿場を持つと、その資源が何にでも変わる。',
  run(ui) {
    const ROUNDS = 3;
    let round = 0, starSum = 0;
    const rateOf = (ports, k) => (ports.includes(k) ? 2 : ports.includes('any') ? 3 : 4);
    const key = (h) => RES_KEYS.map((k) => h[k]).join(',');
    const minTrades = (h0, ports, goal) => {
      let frontier = [h0];
      const seen = new Set([key(h0)]);
      for (let d = 0; d <= 4; d++) {
        if (frontier.some((h) => canBuy(h, goal))) return d;
        const nf = [];
        for (const h of frontier) for (const a of RES_KEYS) { const r = rateOf(ports, a); if (h[a] < r) continue; for (const c of RES_KEYS) { if (c === a) continue; const n = { ...h, [a]: h[a] - r, [c]: h[c] + 1 }; const kk = key(n); if (!seen.has(kk)) { seen.add(kk); nf.push(n); } } }
        frontier = nf;
      }
      return 99;
    };
    const make = () => {
      for (let t = 0; t < 500; t++) {
        const goal = pick(['house', 'manor']);
        const rich = pick(RES_KEYS);
        const ports = Math.random() < 0.7 ? [rich] : [];
        if (Math.random() < 0.6) ports.push('any');
        const h = emptyHand();
        for (const [k, c] of Object.entries(ALLCOST[goal])) h[k] += c;
        // 目標の資源から1〜2種類を抜き、余る資源を足す
        for (const k of shuffle(Object.keys(ALLCOST[goal])).slice(0, 1 + rnd(2))) h[k] = Math.max(0, h[k] - 1 - rnd(2));
        h[rich] += 2 + rnd(4);
        for (let i = rnd(3); i > 0; i--) h[pick(RES_KEYS)]++;
        const m = minTrades(h, ports, goal);
        if (m >= 2 && m <= 3) return { goal, ports, h, min: m };
      }
      return null;
    };
    const next = () => {
      if (round >= ROUNDS) return ui.finish(Math.round(starSum / ROUNDS), '');
      round++;
      ui.status(`${round} / ${ROUNDS}問`);
      const pz = make();
      let h = { ...pz.h };
      let trades = 0;
      let give = null;
      const portText = pz.ports.length ? pz.ports.map((p) => (p === 'any' ? '3:1宿場' : `${RN(p)}2:1宿場`)).join('・') : 'なし（銀行4:1だけ）';
      const draw = () => {
        const can = canBuy(h, pz.goal);
        ui.area.innerHTML = `<div class="ask">目標：<b>${KNAME[pz.goal]}</b>（${costTags(pz.goal)}）　最少 <b>${pz.min}回</b>で作れる</div>
          <div class="sub2">持っている宿場：${portText}　／　交換 <b>${trades}回</b></div>
          <div class="tgrid">${RES_KEYS.map((k) => { const r = rateOf(pz.ports, k); return `<button class="tcell${give === k ? ' on' : ''}" data-k="${k}" ${h[k] >= r && !can ? '' : 'disabled'} style="--c:${RESOURCES[k].color}"><b>${RN(k)} ×${h[k]}</b><span>${r}枚で1枚</span></button>`; }).join('')}</div>
          ${give ? `<div class="ask">${RN(give)}${rateOf(pz.ports, give)}枚を、何に変える？</div><div class="tgrid">${RES_KEYS.filter((k) => k !== give).map((k) => `<button class="tget" data-k="${k}" style="--c:${RESOURCES[k].color}">${RN(k)}</button>`).join('')}</div>` : '<div class="ask">出す資源をタップ</div>'}
          <div class="row2"><button id="reset">やり直す</button><button class="go" id="build" ${can ? '' : 'disabled'}>${KNAME[pz.goal]}を建てる！</button></div>`;
        ui.area.querySelectorAll('.tcell').forEach((x) => { x.onclick = () => { give = give === x.dataset.k ? null : x.dataset.k; draw(); }; });
        ui.area.querySelectorAll('.tget').forEach((x) => { x.onclick = () => { const r = rateOf(pz.ports, give); h = { ...h, [give]: h[give] - r, [x.dataset.k]: h[x.dataset.k] + 1 }; trades++; give = null; ui.tick(); draw(); }; });
        ui.$('reset').onclick = () => { h = { ...pz.h }; trades = 0; give = null; ui.say(''); draw(); };
        const stuck = !can && RES_KEYS.every((k) => h[k] < rateOf(pz.ports, k));
        if (stuck) ui.say('もう交換できる資源が無い。「やり直す」で最初からじゃ。');
        else if (trades > 0 && !give) ui.say(`交換${trades}回。あと何が足りないか、目標とくらべてみよ。`);
        ui.$('build').onclick = () => {
          const st = trades <= pz.min ? 3 : trades === pz.min + 1 ? 2 : 1;
          starSum += st;
          ui.area.querySelectorAll('button').forEach((x) => { x.disabled = true; });
          if (st === 3) ui.good('最少回数！'); else ui.good('建った！');
          ui.say(st === 3 ? `${trades}回で建てた。みごとじゃ！` : `${trades}回で建てた。最少は${pz.min}回じゃ。率の良い宿場から使うと回数が減るぞ。`);
          ui.later(next, 2200);
        };
      };
      draw();
    };
    next();
  },
});

// ---- 8. 山賊を放て：トップの人のよく出るマスを止める ----
STAGES.push({
  id: 'robber', mark: '賊', t: '山賊を放て', sub: 'だれのどのマスを止める？',
  intro: '7を出したら、山賊を動かすのはお主じゃ。<br><b>いちばん点の高い人</b>の、<b>よく出るマス</b>を止めよ。<b>自分の家があるマス</b>は避けるのじゃぞ。',
  learn: '山賊はトップの人の、●が多いマスへ。屋敷があればなお効く。自分の家のマスには置かない。',
  run(ui) {
    const ROUNDS = 3;
    let round = 0, sumRatio = 0;
    const next = () => {
      if (round >= ROUNDS) { const avg = sumRatio / ROUNDS; return ui.finish(starsBy(avg, 0.95, 0.75, 0.5), `ねらいの良さ：平均 ${Math.round(Math.max(0, avg) * 100)}点`); }
      round++;
      ui.status(`${round} / ${ROUNDS}面`);
      const b = newBoard();
      const taken = new Map();
      const others = ['藍', '山吹', '白'];
      const leader = pick(others);
      const good = (v) => pipSum(b, v);
      placeRandom(b, taken, '朱', 2, () => true, good);
      placeRandom(b, taken, leader, 3, () => true, good).slice(0, 1).forEach((v) => { taken.get(v).manor = true; });
      for (const p of others) if (p !== leader) placeRandom(b, taken, p, 2);
      const pts = { 朱: 0, 藍: 0, 山吹: 0, 白: 0 };
      for (const [, bd] of taken) pts[bd.c] += bd.manor ? 2 : 1;
      pts[leader] += 2 + rnd(2); // 名所やボーナスの分
      const W = (c) => (c === leader ? 3 : c === '朱' ? -4 : 1);
      const value = (hid) => {
        if (hid === b.robber) return -99;
        const hx = b.hexes[hid];
        let s = 0;
        for (const v of hx.corners) { const bd = taken.get(v); if (bd) s += (bd.manor ? 2 : 1) * pips(hx.number) * W(bd.c); }
        return s;
      };
      const vals = b.hexes.map((h) => value(h.id));
      const best = Math.max(...vals);
      const score = `<div class="pts">${Object.entries(pts).map(([c, p]) => `<span style="--c:${PC[c]}" class="${c === leader ? 'lead' : ''}"><i></i>${c === '朱' ? '朱（あなた）' : c} ${p}点</span>`).join('')}</div>`;
      ui.area.innerHTML = `${score}<div class="ask">山賊を置くマスをタップ！（いま山賊は霧の谷）</div><div class="bwrap tap" id="bw">${drawBoard(b, { buildings: taken })}</div>`;
      let done = false;
      onBoardTap(ui.$('bw'), b, ({ h }) => {
        if (h == null || done) return;
        if (h === b.robber) { ui.say('山賊は、今いるマスとは別のマスへ動かすのじゃ。'); return; }
        done = true;
        const r = best > 0 ? Math.max(-1, vals[h]) / best : 1;
        sumRatio += Math.max(0, r);
        const bestH = vals.indexOf(best);
        const marks = [{ h: bestH, cls: 'best', text: '◎' }];
        if (h !== bestH) marks.push({ h, cls: r >= 0.75 ? 'ok' : 'ng', text: r >= 0.75 ? '○' : '×' });
        ui.$('bw').innerHTML = drawBoard(b, { buildings: taken, robber: h, hexMarks: marks });
        const mineThere = b.hexes[h].corners.some((v) => taken.get(v)?.c === '朱');
        const leadThere = b.hexes[h].corners.some((v) => taken.get(v)?.c === leader);
        if (h === bestH || r >= 0.95) ui.good('ど真ん中！');
        else if (r >= 0.75) ui.good('いい所！');
        else ui.bad('もっと効く所が…');
        let why = mineThere ? '自分の家まで止まってしまった。' : !leadThere ? `トップの${leader}の家が無いマスじゃ。` : pips(b.hexes[h].number) <= 2 ? 'そのマスはめったに出ん。' : '';
        ui.say(`${why}いちばん効くのは◎の${b.hexes[bestH].number}のマス（${leader}${b.hexes[bestH].corners.some((v) => taken.get(v)?.c === leader && taken.get(v).manor) ? 'の屋敷' : 'の家'}）じゃ。`);
        ui.later(next, 3200);
      });
    };
    next();
  },
});
