// 画面のつなぎ役：ルール係に操作を渡し、返ってきた状態を3Dと手札の表示に反映する
import {
  generateBoard, createGame, applyAction, rollDice, TERRAINS, RESOURCES, RES_KEYS, redNumbersAdjacent, pips, handTotal,
  legalHouseSpots, legalRoadSpots, legalUpgradeSpots, canAfford, piecesLeft, buildingPoints, COSTS, BUILD_NAMES,
  SCROLLS, SCROLL_KEYS, tradeRate, playableScrolls, robberVictims,
  scoreBreakdown, longestRoadLength, makeRng, rollForOrder,
} from './engine.js?v=a6d8fd88';
import { BoardView } from './board3d.js?v=a6d8fd88';
import { PiecesLayer, playerMark } from './pieces3d.js?v=a6d8fd88';
import { decide } from './cpu.js?v=a6d8fd88';

const $ = (id) => document.getElementById(id);
const view = new BoardView($('view'));
const pieces = new PiecesLayer(view);
window.__view = view;
window.__pieces = pieces;

// URLに &humans=2 を付けると、前から2人を人が操作する（1台を回して遊ぶとき）。ふだんは「あなた」1人＋CPU3人
const HUMANS = Math.min(4, Math.max(0, Number(new URLSearchParams(location.search).get('humans') ?? 1)));
const PLAYERS = ['あなた', '藍', '山吹', '白'].map((name, i) => ({ name: i === 0 && HUMANS !== 1 ? '朱' : name, cpu: i >= HUMANS }));
let cpuDelay = 700; // CPUが1手ごとに待つ時間（ミリ秒）
let cpuTimer = null;
let cpuMoves = 0; // この手番にCPUが動いた回数（同じ交換をくり返す事故よけ）
let cpuTurnKey = '';
let gameNo = 0; // 新しい谷をつくったら、前のゲームのCPUの予定は捨てる
let state = null;
let busy = false; // サイコロが転がっている間はボタンを止める
let mode = null; // 建設中に選んでいる物：'road' | 'house' | 'manor'
let rollHistory = []; // 出目の記録：{ player, dice, total }
let dlg = null; // 開いている小窓：{ kind: 'trade' | 'scrolls' | 'harvest' | 'monopoly', ... }
let discardSel = {}; // 捨てる資源の選択中の枚数
let lookingAtBoard = false; // 勝負がついたあと、結果の小窓を閉じて盤面を見ているか
const RN = (k) => RESOURCES[k].name;
const resTag = (k, n = '') => `<span class="res" style="background:${RESOURCES[k].color}">${RN(k)}${n}</span>`;
const cardsText = (c) => Object.entries(c).filter(([, n]) => n > 0).map(([k, n]) => `${RN(k)}${n}`).join('・');
const log = [];

const pname = (p) => (p.cpu ? `${p.name}` : `${p.name}（${p.color.name}）`);
// 色の丸の中に1文字（朱・藍・山・白）。色が見分けにくくても分かるように
const markHtml = (p) => `<i class="pm" style="background:${p.color.hex};color:${p.color.key === 'shiro' || p.color.key === 'yamabuki' ? '#2b2116' : '#fff'}">${playerMark(p.color)}</i>`;

function newGame(seed) {
  const board = generateBoard(seed);
  view.setBoard(board);
  // URLに &target=8 を付けると8点で勝つ短いゲームになる
  const tq = Number(new URLSearchParams(location.search).get('target'));
  // 手番の順：全員がサイコロを振り、出目の大きい順（同じ盤面の番号なら、いつも同じ結果）
  const ord = rollForOrder(PLAYERS.length, makeRng((seed ^ 0x0d1ce) >>> 0));
  state = createGame(board, PLAYERS, { target: tq >= 3 && tq <= 15 ? tq : 10, order: ord.order, orderRolls: ord.rounds });
  $('target').textContent = state.target;
  mode = null;
  dlg = { kind: 'order' };
  rollHistory = [];
  lookingAtBoard = false;
  gameNo++;
  clearTimeout(cpuTimer);
  cpuTimer = null;
  pieces.setState(state);
  window.__game = () => state;
  $('seed').textContent = seed;
  const sp = new URLSearchParams(location.search);
  // 盤面番号のほか、遊び方の設定（人数・勝ち点・確認用）もアドレスに残す。読み込み直しても同じ設定で続く
  const extra = (sp.has('debug') ? '&debug=1' : '') + (sp.get('target') ? `&target=${sp.get('target')}` : '') + (sp.get('humans') ? `&humans=${sp.get('humans')}` : '');
  history.replaceState(null, '', `?seed=${seed}${extra}`);
  const bad = redNumbersAdjacent(board);
  $('check').textContent = bad.length === 0 ? '✓ 6と8は隣り合っていません' : `✗ 6と8が隣り合っています（${bad.length}組）`;
  log.length = 0;
  $('toasts').innerHTML = '';
  lastTurnSeen = null;
  addLog('新しい谷ができました。', false);
  addLog(`順番決めのサイコロ：${state.order.map((p, i) => `${i + 1}番 ${pname(state.players[p])}`).join(' → ')}`, false);
  addLog('最初の配置を始めます。', false);
  $('result').textContent = '―';
  render();
}

// だれが動く番か（交換の返事・捨てる人・手番の人）
function actor() {
  if (!state || state.phase === 'over') return null;
  if (state.offer) return state.offer.to;
  if (state.phase === 'discard') return Number(Object.keys(state.pending.discard)[0]);
  return state.turn;
}
const cpuActing = () => {
  const a = actor();
  return a != null && state.players[a].cpu;
};
// 手札や村の名所を見てよい人（人が1人ならその人、何人かで回すときは手番の人）
const viewer = () => (HUMANS === 1 ? 0 : state.turn);

function addLog(text, toast = true) {
  log.unshift(text);
  log.length = Math.min(log.length, 40);
  $('logRows').innerHTML = log.slice(0, 9).map((t) => `<div class="row">${t}</div>`).join('');
  if (toast) showToast(text);
}

// さっき起きたことを、盤面の上に数秒だけ出す（スマホだけ。PCは右上の「できごと」に出ている）
function showToast(text) {
  const box = $('toasts');
  if (getComputedStyle(box).display === 'none') return;
  const t = document.createElement('div');
  t.className = `t${/あなた/.test(text) ? ' mine' : ''}`;
  t.textContent = text;
  t.onclick = openLog;
  box.appendChild(t);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => t.classList.add('out'), 3600);
  setTimeout(() => t.remove(), 4100);
}
function openLog() {
  if (!state) return;
  dlg = { kind: 'log' };
  closeMenu();
  renderDialog();
}
// 建てる物の早見表（メニューか、建てるボタンの長押しで開く）
function openCosts() {
  if (!state) return;
  dlg = { kind: 'costs' };
  closeMenu();
  renderDialog();
}
function costsHtml() {
  const row = (name, cost, what) => `<tr><td><b>${name}</b></td><td>${cost}</td><td>${what}</td></tr>`;
  const c = (kind) => RES_KEYS.filter((k) => COSTS[kind][k]).map((k) => resTag(k, COSTS[kind][k])).join('');
  return `<h3>建てる物の早見表</h3><div class="note">10点で勝ち。建てるボタンを長押ししても開きます。</div><table class="costs">` +
    row('山道', c('road'), '家と家をつなぐ。5本以上いちばん長くつなぐと「最長の山道」＋2点') +
    row('家', c('house'), '＋1点。山道の先の角に建てる（となりの角は空ける）。接するマスの数字が出たら資源1枚') +
    row('屋敷', c('manor'), '家を建て替える。家の1点が2点に。資源が2枚ずつになる') +
    row('巻物', c('scroll'), '1枚引く。用心棒・山道普請・豊作・買い占め・村の名所（1点）。使えるのは次の手番から') +
    `</table><div class="note" style="margin-top:8px">交換：銀行は同じ資源4枚で1枚。宿場に家があれば3枚（なんでも）か2枚（その資源）で1枚。<br>7が出たら：手札8枚以上の人は半分を捨て、出した人が山賊を動かす。<br>用心棒を3人以上いちばん多く使うと「最強の用心棒団」＋2点。</div>` +
    `<div class="foot"><button data-a="close">閉じる</button></div>`;
}

function logHtml() {
  return `<h3>できごとの記録</h3><div class="note">新しいものが上です（最近の${log.length}件）。</div><div class="logall">${log.map((t) => `<div class="row">${t}</div>`).join('')}</div><div class="foot"><button data-a="close">閉じる</button></div>`;
}

// 今、どこが押せるか（光らせる場所）
function currentSpots() {
  if (busy || cpuActing()) return null;
  const me = state.turn;
  if (state.phase === 'setup') {
    return state.setup.step === 'house' ? { houses: legalHouseSpots(state, me) } : { roads: legalRoadSpots(state, me) };
  }
  if (state.phase === 'robber') return { hexes: state.board.hexes.filter((h) => h.id !== state.robber).map((h) => h.id) };
  if (state.phase === 'roadwork') return { roads: legalRoadSpots(state, me) };
  if (state.phase !== 'main' || !mode || state.offer || dlg) return null;
  if (mode === 'road') return { roads: legalRoadSpots(state, me) };
  if (mode === 'house') return { houses: legalHouseSpots(state, me) };
  if (mode === 'manor') return { upgrades: legalUpgradeSpots(state, me) };
  return null;
}

// 建設ボタンが押せるか。押せないときは理由を返す
function buildBlock(kind) {
  const me = state.turn;
  if (state.phase !== 'main' || busy) return 'サイコロを振ったあとに建てられます';
  if (state.offer) return '交換の返事を待っています';
  if (kind === 'scroll') {
    if (!state.deck.length) return '巻物の山札がありません';
    return canAfford(state.players[me].hand, 'scroll') ? null : '資源が足りません';
  }
  if (piecesLeft(state, me)[kind] <= 0) return `${BUILD_NAMES[kind]}のコマが残っていません`;
  if (!canAfford(state.players[me].hand, kind)) return '資源が足りません';
  const spots = kind === 'road' ? legalRoadSpots(state, me) : kind === 'house' ? legalHouseSpots(state, me) : legalUpgradeSpots(state, me);
  if (!spots.length) return kind === 'house' ? '建てられる角がありません（山道を伸ばしてください）' : '置ける場所がありません';
  return null;
}

function guideText() {
  const me = state.players[state.turn];
  if (busy) return '';
  if (pendingPick) return '大きくなっている場所でよければ、下のボタンで確定してください（ほかの場所も選べます）';
  if (cpuActing() && state.phase !== 'over') {
    const a = state.players[actor()];
    if (state.offer) return `${pname(a)}が交換の返事を考えています…`;
    if (state.phase === 'discard') return `${pname(a)}が捨てる資源を選んでいます…`;
    return `${pname(a)}が考えています…`;
  }
  if (state.phase === 'setup') {
    const n = state.setup.index < state.players.length ? 1 : 2;
    if (state.setup.step === 'house') return `${pname(me)}：${n}軒目の家を建てる角を選んでください${n === 2 ? '（接しているマスの資源をもらえます）' : ''}`;
    return `${pname(me)}：今の家から伸ばす山道を選んでください`;
  }
  if (state.phase === 'over') return `${pname(state.players[state.winner])}の勝ちです（「新しい谷をつくる」でもう一度）`;
  if (state.phase === 'discard') return '7が出ました：手札が8枚以上の人は半分を捨てます';
  if (state.phase === 'robber') return `${pname(me)}：山賊を動かすマスを選んでください（光っているマス）`;
  if (state.phase === 'steal') return `${pname(me)}：1枚もらう相手を選んでください`;
  if (state.phase === 'roadwork') return `山道普請：無料の山道をあと${state.freeRoads}本置いてください`;
  if (state.offer) return `${pname(state.players[state.offer.to])}の返事を待っています`;
  if (state.phase === 'roll') return `${pname(me)}：サイコロを振るか、先に巻物を使ってください`;
  if (mode) return `${BUILD_NAMES[mode]}を${mode === 'manor' ? '建て替える家' : '置く場所'}を選んでください（もう一度ボタンで取りやめ）`;
  return `${pname(me)}：建てるものを選ぶか、手番を終えてください`;
}

// 途中のゲームを端末に残す（読み込み直しても、閉じてからホーム画面の「続きから」でも再開できるように）
const SAVE_KEY = 'yamazato-save';
try { // 前の版はタブだけに残していた。残っていれば引き継ぐ
  const old = sessionStorage.getItem(SAVE_KEY);
  if (old && !localStorage.getItem(SAVE_KEY)) localStorage.setItem(SAVE_KEY, old);
} catch {}
function saveGame() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ seed: Number($('seed').textContent), search: location.search, at: Date.now(), state, rollHistory, log: log.slice(0, 30), result: $('result').textContent }));
  } catch {}
}
function loadSaved(seed) {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!d || d.seed !== seed || !d.state || d.state.phase === 'over') return false;
    const board = generateBoard(seed);
    view.setBoard(board);
    state = { ...d.state, board };
    $('target').textContent = state.target;
    mode = null;
    dlg = null;
    rollHistory = d.rollHistory || [];
    lookingAtBoard = false;
    gameNo++;
    pieces.setState(state);
    window.__game = () => state;
    $('seed').textContent = seed;
    const bad = redNumbersAdjacent(board);
    $('check').textContent = bad.length === 0 ? '✓ 6と8は隣り合っていません' : `✗ 6と8が隣り合っています（${bad.length}組）`;
    log.length = 0;
    log.push(...(d.log || []));
    $('toasts').innerHTML = '';
    addLog('読み込み直したので、続きから再開しました。', false);
    lastTurnSeen = state.turn;
    $('result').textContent = d.result || '―';
    render();
    return true;
  } catch {
    return false;
  }
}

function render(gains = {}) {
  if (!busy) saveGame();
  const count = {};
  for (const h of state.board.hexes) count[h.terrain] = (count[h.terrain] || 0) + 1;
  $('legend').innerHTML =
    '<h2>地形</h2>' +
    Object.entries(TERRAINS)
      .map(([k, t]) => {
        const color = t.res ? RESOURCES[t.res].color : '#cfd6d8';
        const res = t.res ? `（${RESOURCES[t.res].name}）` : '（なし・山賊）';
        return `<div><i style="background:${color}"></i>${t.name}${res} ×${count[k] || 0}</div>`;
      })
      .join('') +
    `<div class="bank">銀行の残り：${RES_KEYS.map((k) => `${RESOURCES[k].name}${state.bank[k]}`).join('　')}</div>`;

  const turnOrder = state.order ?? state.players.map((p) => p.id);
  $('players').innerHTML = turnOrder.map((id) => state.players[id])
    .map((p) => {
      const chips = RES_KEYS.map((k) => {
        const n = p.hand[k];
        const g = gains[p.id]?.[k] ? ' gain' : '';
        return `<span class="chip${n ? '' : ' zero'}${g}" style="background:${RESOURCES[k].color}"><b>${n}</b>${RESOURCES[k].name}</span>`;
      }).join('');
      // ほかの人は手札の枚数だけ見せる（中身・点数・巻物は見せない）。勝負がついたら結果表で全部見せる
      const open = p.id === viewer() || state.phase === 'over' || !!debugMode;
      const cls = `pc${p.id === state.turn ? ' turn' : ''}${p.cpu ? ' cpu' : ''}${p.id === viewer() ? ' me' : ''}`;
      // 使った用心棒の数と、最長の山道・最強の用心棒団の持ち主は、みんなに見える
      const od = `<span class="od" title="手番の順">${turnOrder.indexOf(p.id) + 1}番</span>`;
      if (!open) return `<div class="${cls}"><div class="nm">${od}${markHtml(p)}${pname(p)}${knightBadge(p)}${bonusBadges(p)}<small>手札${handTotal(p.hand)}枚</small></div></div>`;
      return `<div class="${cls}"><div class="nm">${od}${markHtml(p)}${pname(p)}${pointBadge(p)}${scrollBadge(p)}${bonusBadges(p)}<small>手札${handTotal(p.hand)}</small></div><div class="hand">${chips}</div></div>`;
    })
    .join('');

  const me = state.players[state.turn];
  $('who').textContent = `${pname(me)}の手番`;
  const lock = cpuActing();
  $('btnRoll').disabled = busy || lock || state.phase !== 'roll';
  // 押してほしいボタンを光らせる（サイコロ）
  $('btnRoll').classList.toggle('go', !$('btnRoll').disabled);
  announceTurn();
  markCosts();
  $('btnEnd').disabled = busy || lock || state.phase !== 'main' || !!state.offer;

  // 建設ボタン
  for (const kind of ['road', 'house', 'manor', 'scroll']) {
    const btn = $(`b_${kind}`);
    const why = buildBlock(kind);
    btn.disabled = lock || (!!why && mode !== kind);
    btn.title = why || (kind === 'scroll' ? '巻物を1枚引く（使えるのは次の手番から）' : `${BUILD_NAMES[kind]}を建てる`);
    btn.classList.toggle('on', mode === kind);
  }
  $('b_scroll').disabled = lock || !!buildBlock('scroll');
  $('b_trade').disabled = lock || busy || state.phase !== 'main' || !!state.offer;
  $('b_trade').title = state.phase === 'main' ? '銀行・宿場や、ほかの人と資源を交換する' : 'サイコロを振ったあとに交換できます';
  const usable = busy || lock || state.offer ? [] : playableScrolls(state, state.turn);
  $('b_myScrolls').disabled = usable.length === 0;
  $('b_myScrolls').title = usable.length ? '' : state.scrollPlayed ? '巻物は1手番に1枚までです' : '今使える巻物がありません（引いた手番には使えません）';
  $('build').style.display = state.phase === 'setup' ? 'none' : '';

  $('guide').textContent = guideText();
  $('guide').style.display = $('guide').textContent ? '' : 'none';

  const spots = currentSpots();
  const spotKey = spots ? JSON.stringify(spots) : '';
  if (spotKey !== lastSpotKey) pendingPick = null; // 置ける場所が変わったら、選びかけは取り消す
  if (spots) pieces.showSpots(spots, me.color.hex);
  else pieces.clearSpots();
  if (spotKey !== lastSpotKey) {
    lastSpotKey = spotKey;
    // 置ける場所が集まっていれば、そこへ寄る。選び終わったら元の見え方に戻す
    const b = spots && pieces.spotBounds();
    if (b) view.focusOn(b.cx, b.cz, b.r);
    else view.focusRestore();
  }
  if (pendingPick) pieces.selectSpot(pendingPick);
  renderConfirm();
  renderDialog();
  fitBoard();
  scheduleCpu();
}

// 人の番が回ってきたら、大きく知らせる（スマホは短く震わせる）
let lastTurnSeen = null;
let turnTimer = null;
function announceTurn() {
  if (dlg?.kind === 'order' || state.phase === 'over') return;
  if (state.turn === lastTurnSeen) return;
  lastTurnSeen = state.turn;
  const p = state.players[state.turn];
  if (p.cpu) return;
  const el = $('yourTurn');
  el.textContent = HUMANS === 1 ? 'あなたの番です' : `${pname(p)}の番です`;
  el.classList.add('show');
  clearTimeout(turnTimer);
  turnTimer = setTimeout(() => el.classList.remove('show'), 1600);
  try { navigator.vibrate?.(120); } catch {}
}

// 建てるボタン：足りない資源の札を薄くする（見ている人の手札で数える）
function markCosts() {
  const hand = state.players[HUMANS === 1 ? viewer() : state.turn].hand;
  document.querySelectorAll('#build .c[data-k]').forEach((c) => c.classList.toggle('lack', hand[c.dataset.k] < Number(c.dataset.n)));
}

// スマホ：盤面を、まわりのパネルに隠れない「空いている所」の真ん中に寄せる
function fitBoard() {
  const W = window.innerWidth, H = window.innerHeight;
  const vis = (el) => el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
  const landscapePhone = W > H && H <= 520;
  if (W > 900 && !landscapePhone) {
    $('players').style.bottom = '';
    return view.setFreeArea(0, 0, 0, 0);
  }
  if (landscapePhone) {
    $('toasts').style.top = '';
    $('players').style.bottom = '';
    // 横向き：左の列（操作・手札）と右の列（建てる・サイコロ）のあいだ
    const left = Math.max($('top').getBoundingClientRect().right, $('players').getBoundingClientRect().right);
    const right = W - Math.min($('build').getBoundingClientRect().left, $('actions').getBoundingClientRect().left);
    const top = vis($('guide')) ? $('guide').getBoundingClientRect().bottom : 0;
    return view.setFreeArea(top, 0, left, right);
  }
  // 縦向き：上の案内と下の手札のあいだ。手札の欄は「建てる」の欄（高さが変わる）のすぐ上に置く
  const below = vis($('build')) ? $('build') : $('actions');
  $('players').style.bottom = `${H - below.getBoundingClientRect().top + 6}px`;
  let top = $('top').getBoundingClientRect().bottom;
  if (vis($('guide'))) top = Math.max(top, $('guide').getBoundingClientRect().bottom);
  $('toasts').style.top = `${top + 6}px`;
  const bottom = H - $('players').getBoundingClientRect().top;
  view.setFreeArea(top, bottom, 0, 0);
}
window.addEventListener('resize', () => state && fitBoard());

// 点数（村の名所は本人の手番のときだけ数える＝ほかの人には見せない。勝負がついたら全員見せる）
function pointBadge(p) {
  const hide = p.id !== viewer() && state.phase !== 'over';
  const b = scoreBreakdown(state, p.id, hide);
  const parts = [`家${b.houses}軒 ${b.houses}点`, `屋敷${b.manors}軒 ${b.manors * 2}点`];
  if (!hide) parts.push(`村の名所 ${b.landmarks}点`);
  if (b.road) parts.push('最長の山道 2点');
  if (b.guard) parts.push('最強の用心棒団 2点');
  return `<span class="pt" title="${parts.join('／')}${hide ? '（村の名所は隠れています）' : ''}">${b.total}点</span>`;
}
function bonusBadges(p) {
  let h = '';
  if (state.longestRoad?.player === p.id) h += `<span class="bn" title="最長の山道（${state.longestRoad.length}本）＋2点">最長山道${state.longestRoad.length}</span>`;
  if (state.strongestGuard?.player === p.id) h += `<span class="bn" title="最強の用心棒団（${state.strongestGuard.count}人）＋2点">最強用心棒</span>`;
  return h;
}

function knightBadge(p) {
  return p.knights ? `<span class="kn" title="使った用心棒 ${p.knights}人">用心棒${p.knights}</span>` : '';
}

function scrollBadge(p) {
  const n = SCROLL_KEYS.reduce((a, k) => a + p.scrolls[k] + p.newScrolls[k], 0);
  if (!n && !p.knights) return '';
  // 幅を取らないよう短く書き、詳しくは指をのせると出る
  const text = `巻${n}${p.knights ? `・用${p.knights}` : ''}`;
  return `<span class="sc" title="巻物 ${n}枚／使った用心棒 ${p.knights}人">${text}</span>`;
}

// ---- 小窓（捨てる・奪う・交換の返事・交換・巻物）----
function renderDialog() {
  const wrap = $('dlgWrap');
  const html = state.phase === 'over' && lookingAtBoard ? '' : dialogHtml();
  wrap.style.display = html ? 'flex' : 'none';
  if (html) $('dlg').innerHTML = html;
}

// 交換のまとめ：「渡す（赤）→ もらう（緑）」
function tradeSum(give, get) {
  const chips = (c) => RES_KEYS.filter((k) => c[k] > 0).map((k) => resTag(k, c[k])).join('') || '<span class="none">なし</span>';
  return `<div class="tsum"><div class="g"><small>渡す</small>${chips(give)}</div><b>→</b><div class="w"><small>もらう</small>${chips(get)}</div></div>`;
}

function counterRows(sel, max, prefix, label = (k) => `持っている ${max(k)}`) {
  return RES_KEYS.map((k) => `<div class="row">${resTag(k)}<button data-a="${prefix}-" data-k="${k}" ${sel[k] ? '' : 'disabled'}>−</button><span class="n">${sel[k] || 0}</span><button data-a="${prefix}+" data-k="${k}" ${(sel[k] || 0) < max(k) ? '' : 'disabled'}>＋</button><span class="have">${label(k)}</span></div>`).join('');
}

// 出目の記録（CPUの手番中でも開ける）
function diceHtml() {
    // 2〜12の出た回数を横棒で。うすい線は「よく振ったらこのくらい出る」目安
    const n = rollHistory.length;
    const count = (t) => rollHistory.filter((r) => r.total === t).length;
    const ways = (t) => 6 - Math.abs(7 - t);
    const max = Math.max(1, ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(count), Math.ceil((n * 6) / 36));
    const bars = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((t) => {
      const c = count(t);
      const exp = (n * ways(t)) / 36;
      const col = t === 7 ? '#8a8a8a' : t === 6 || t === 8 ? '#c0392b' : '#d9b45a';
      return `<div class="dbar"><span class="t">${t}</span><span class="track"><i style="width:${(c / max) * 100}%;background:${col}"></i><u style="left:${(exp / max) * 100}%"></u></span><span class="c">${c}</span></div>`;
    }).join('');
    const recent = rollHistory.slice(-12).reverse().map((r) => `<span class="rh" title="${pname(state.players[r.player])}"><i style="background:${state.players[r.player].color.hex}"></i>${r.total}</span>`).join('');
    return `<h3>出目の記録（${n}回）</h3><div class="note">棒が出た回数、うすい縦線は「たくさん振ったらこのくらい」の目安です。</div>${bars}` +
      `<div class="note" style="margin-top:8px">最近の出目（左が新しい）</div><div class="rhs">${recent || 'まだ振っていません'}</div><div class="foot"><button data-a="close">閉じる</button></div>`;
  }

// 順番決めのサイコロ（ゲームの最初に出す）
const DIE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
function orderHtml() {
  const rounds = state.orderRolls || [];
  const rows = rounds.map((r, i) => {
    const cells = Object.entries(r).map(([p, d]) => {
      const pl = state.players[p];
      return `<div class="orow">${markHtml(pl)}<span class="on">${pname(pl)}</span><span class="dd">${DIE[d[0]]}${DIE[d[1]]}</span><b>${d[0] + d[1]}</b></div>`;
    }).join('');
    return `${i ? '<div class="note">同じ目の人どうしで振り直し</div>' : ''}${cells}`;
  }).join('');
  const list = state.order.map((p, i) => `<span class="ol">${markHtml(state.players[p])}${i + 1}番 ${pname(state.players[p])}</span>`).join('');
  return `<h3>順番決め</h3><div class="note">全員がサイコロを振り、出目の大きい順に手番が回ります。</div>${rows}` +
    `<div class="olist">${list}</div><div class="note">最初の配置は 1番→${state.order.length}番、そのあと ${state.order.length}番→1番 の順です。</div><div class="foot"><button data-a="close">始める</button></div>`;
}

function dialogHtml() {
  if (dlg?.kind === 'dice') return diceHtml();
  if (dlg?.kind === 'order') return orderHtml();
  if (dlg?.kind === 'log') return logHtml();
  if (dlg?.kind === 'costs') return costsHtml();
  if (busy) return '';
  if (cpuActing()) return '';
  const me = state.turn;
  if (state.phase === 'over') {
    const rows = state.players
      .map((p) => ({ p, b: scoreBreakdown(state, p.id) }))
      .sort((a, b) => b.b.total - a.b.total)
      .map(({ p, b }) => `<tr class="${p.id === state.winner ? 'win' : ''}"><td><i style="background:${p.color.hex}"></i>${pname(p)}</td><td>${b.houses}</td><td>${b.manors * 2}</td><td>${b.landmarks}</td><td>${b.road}</td><td>${b.guard}</td><td><b>${b.total}</b></td></tr>`)
      .join('');
    return `<h3 class="wintitle">${pname(state.players[state.winner])}の勝ち！</h3><div class="note">${state.target}点に届きました。村の名所もここで明かします。</div>` +
      `<table class="score"><tr><th></th><th>家</th><th>屋敷</th><th>名所</th><th>最長の山道</th><th>用心棒団</th><th>計</th></tr>${rows}</table>` +
      `<div class="foot"><button data-a="look">盤面を見る</button><button class="go" data-a="again">新しい谷でもう一度</button></div>`;
  }
  if (state.phase === 'discard') {
    const pid = Number(Object.keys(state.pending.discard)[0]);
    const need = state.pending.discard[pid];
    const p = state.players[pid];
    const n = Object.values(discardSel).reduce((a, x) => a + x, 0);
    return `<h3>${pname(p)}：${need}枚捨ててください</h3><div class="note">7が出たので、手札${handTotal(p.hand)}枚の半分を銀行に返します。</div>` +
      counterRows(discardSel, (k) => p.hand[k], 'd') +
      `<div class="foot"><span style="flex:1;align-self:center">${n} / ${need}枚</span><button class="go" data-a="discard" data-p="${pid}" ${n === need ? '' : 'disabled'}>捨てる</button></div>`;
  }
  if (state.phase === 'steal') {
    return `<h3>だれから1枚もらいますか</h3><div class="note">山賊を置いたマスに、2人以上の家があります。もらう資源は手札から無作為に決まります。</div><div class="pick">` +
      state.pending.victims.map((v) => `<button data-a="steal" data-p="${v}">${pname(state.players[v])}（手札${handTotal(state.players[v].hand)}枚）</button>`).join('') + '</div>';
  }
  if (state.offer) {
    const o = state.offer;
    const to = state.players[o.to];
    const can = RES_KEYS.every((k) => to.hand[k] >= (o.get[k] || 0));
    return `<h3>${pname(to)}への交換の申し出</h3><div class="note">${pname(state.players[o.from])}から</div>` +
      `<div class="note">${pname(to)}から見た交換です。</div>${tradeSum(o.get, o.give)}` +
      (can ? '' : '<div class="note">渡す資源が足りないので受けられません</div>') +
      `<div class="foot"><button data-a="cancelOffer">取り下げる（${pname(state.players[o.from])}）</button><button data-a="decline">断る</button><button class="go" data-a="accept" ${can ? '' : 'disabled'}>受ける</button></div>`;
  }
  if (!dlg) return '';
  const hand = state.players[me].hand;
  if (dlg.kind === 'trade') {
    const tabs = `<div class="pick tabs"><button data-a="tab" data-k="bank" class="${dlg.tab === 'bank' ? 'on' : ''}">銀行・宿場と</button><button data-a="tab" data-k="player" class="${dlg.tab === 'player' ? 'on' : ''}">ほかの人と</button></div>`;
    if (dlg.tab === 'bank') {
      // まとめて交換：出す資源はレートの枚数ずつ増減。出した組の数だけ、好きな資源をもらえる
      const bg = dlg.bgive, bw = dlg.bget;
      const lots = RES_KEYS.reduce((a, k) => a + (bg[k] || 0) / tradeRate(state, me, k), 0);
      const want = RES_KEYS.reduce((a, k) => a + (bw[k] || 0), 0);
      const giveRows = RES_KEYS.map((k) => {
        const r = tradeRate(state, me, k);
        const n = bg[k] || 0;
        return `<div class="row">${resTag(k)}<button data-a="bg-" data-k="${k}" ${n ? '' : 'disabled'}>−</button><span class="n">${n}</span><button data-a="bg+" data-k="${k}" ${n + r <= hand[k] && !bw[k] ? '' : 'disabled'}>＋</button><span class="have">${r}枚で1枚（持っている ${hand[k]}）</span></div>`;
      }).join('');
      const getRows = RES_KEYS.map((k) => {
        const n = bw[k] || 0;
        return `<div class="row">${resTag(k)}<button data-a="bw-" data-k="${k}" ${n ? '' : 'disabled'}>−</button><span class="n">${n}</span><button data-a="bw+" data-k="${k}" ${want < lots && !bg[k] && n < state.bank[k] ? '' : 'disabled'}>＋</button><span class="have">銀行の残り ${state.bank[k]}</span></div>`;
      }).join('');
      const ok = lots > 0 && lots === want;
      const msg = !lots ? '出す資源を選んでください' : want < lots ? `あと${lots - want}枚、もらう資源を選べます` : `${lots}枚もらいます`;
      return `<h3>交換する</h3>${tabs}<div class="sec give"><div class="sh">渡す <small>銀行・宿場へ出す資源（宿場に家があると枚数が減ります）</small></div>${giveRows}</div><div class="tarrow">▼</div>` +
        `<div class="sec get"><div class="sh">もらう <small>${msg}</small></div>${getRows}</div>${tradeSum(dlg.bgive, dlg.bget)}` +
        `<div class="foot"><button data-a="bclear">やり直す</button><button data-a="close">閉じる</button><button class="go" data-a="bankTrade" ${ok ? '' : 'disabled'}>まとめて交換する</button></div>`;
    }
    const others = state.players.filter((p) => p.id !== me);
    const giveN = Object.values(dlg.give2).reduce((a, x) => a + x, 0);
    const getN = Object.values(dlg.get2).reduce((a, x) => a + x, 0);
    return `<h3>交換する</h3>${tabs}<div class="note">相手</div><div class="pick">` +
      others.map((p) => `<button data-a="to" data-p="${p.id}" class="${dlg.to === p.id ? 'on' : ''}">${pname(p)}</button>`).join('') + '</div>' +
      `<div class="sec give"><div class="sh">渡す <small>相手にあげる資源</small></div>${counterRows(dlg.give2, (k) => hand[k], 'g')}</div><div class="tarrow">▼</div>` +
      `<div class="sec get"><div class="sh">もらう <small>相手からほしい資源</small></div>${counterRows(dlg.get2, () => 9, 'w', () => '')}</div>${tradeSum(dlg.give2, dlg.get2)}<div class="note">相手が持っていないものは、受けてもらえません。</div>` +
      `<div class="foot"><button data-a="close">閉じる</button><button class="go" data-a="offer" ${dlg.to != null && giveN && getN ? '' : 'disabled'}>持ちかける</button></div>`;
  }
  if (dlg.kind === 'scrolls') {
    const p = state.players[me];
    const usable = playableScrolls(state, me);
    const rows = SCROLL_KEYS.filter((k) => p.scrolls[k] + p.newScrolls[k] > 0).map((k) => {
      const n = p.scrolls[k] + p.newScrolls[k];
      const note = k === 'landmark' ? '持っているだけで1点' : p.scrolls[k] === 0 ? 'この手番に引いたので次の手番から' : '';
      return `<div class="scroll"><div><b>${SCROLLS[k].name}</b> ×${n}<small>${SCROLLS[k].desc}${note ? `（${note}）` : ''}</small></div>${k === 'landmark' ? '' : `<button data-a="use" data-k="${k}" ${usable.includes(k) ? '' : 'disabled'}>使う</button>`}</div>`;
    }).join('');
    return `<h3>${pname(p)}の巻物</h3><div class="note">1手番に1枚まで。サイコロの前にも使えます。</div>${rows || '<div class="note">巻物を持っていません</div>'}<div class="foot"><button data-a="close">閉じる</button></div>`;
  }
  if (dlg.kind === 'harvest') {
    const n = dlg.picks.length;
    return `<h3>豊作：資源を2枚選ぶ</h3><div class="note">同じ資源を2枚でもかまいません。</div><div class="pick">` +
      RES_KEYS.map((k) => `<button data-a="hpick" data-k="${k}" ${n < 2 && state.bank[k] > dlg.picks.filter((x) => x === k).length ? '' : 'disabled'}>${RN(k)}</button>`).join('') +
      `</div><div class="row">選んだもの：${dlg.picks.map(RN).join('・') || 'まだ'}</div><div class="foot"><button data-a="hclear">選び直す</button><button data-a="close">やめる</button><button class="go" data-a="harvest" ${n === 2 ? '' : 'disabled'}>もらう</button></div>`;
  }
  if (dlg.kind === 'monopoly') {
    return `<h3>買い占め：資源を1種類選ぶ</h3><div class="note">ほかの全員から、その資源を全部もらいます。</div><div class="pick">` +
      RES_KEYS.map((k) => `<button data-a="mpick" data-k="${k}">${RN(k)}</button>`).join('') + `</div><div class="foot"><button data-a="close">やめる</button></div>`;
  }
  return '';
}

$('dlg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b && ['dice', 'order', 'log', 'costs'].includes(dlg?.kind) && b.dataset.a === 'close') {
    dlg = null;
    return render();
  }
  if (!b || b.disabled || (cpuActing() && state.phase !== 'over')) return;
  const a = b.dataset.a;
  const k = b.dataset.k;
  const pid = b.dataset.p != null ? Number(b.dataset.p) : null;
  const me = state.turn;
  const who = pname(state.players[me]);
  const adj = (obj, d) => (obj[k] = Math.max(0, (obj[k] || 0) + d));
  if (a === 'd+') adj(discardSel, 1);
  else if (a === 'd-') adj(discardSel, -1);
  else if (a === 'g+') adj(dlg.give2, 1);
  else if (a === 'g-') adj(dlg.give2, -1);
  else if (a === 'w+') adj(dlg.get2, 1);
  else if (a === 'w-') adj(dlg.get2, -1);
  else if (a === 'discard') {
    const ev = act({ type: 'discard', player: pid, cards: discardSel });
    if (ev) addLog(`${pname(state.players[pid])}：${cardsText(ev.cards)}を捨てた`);
    discardSel = {};
  } else if (a === 'steal') {
    const ev = act({ type: 'steal', player: me, victim: pid, rand: Math.random() });
    if (ev) addLog(`${who}：${pname(state.players[pid])}から${ev.res ? RN(ev.res) : '何も'}をもらった`);
  } else if (a === 'accept' || a === 'decline') {
    const o = state.offer;
    const ev = act({ type: 'respondTrade', player: o.to, accept: a === 'accept' });
    if (ev) addLog(a === 'accept' ? `${pname(state.players[o.from])}と${pname(state.players[o.to])}：${cardsText(o.give)} ⇄ ${cardsText(o.get)}を交換した` : `${pname(state.players[o.to])}：交換を断った`);
  } else if (a === 'cancelOffer') {
    act({ type: 'cancelOffer', player: state.offer.from });
    addLog(`${who}：交換の申し出を取り下げた`);
  } else if (a === 'close') dlg = null;
  else if (a === 'again') return newGame(Math.floor(Math.random() * 1e6));
  else if (a === 'look') lookingAtBoard = true;
  else if (a === 'tab') dlg.tab = k;
  else if (a === 'bg+') dlg.bgive[k] = (dlg.bgive[k] || 0) + tradeRate(state, me, k);
  else if (a === 'bg-') {
    dlg.bgive[k] = Math.max(0, (dlg.bgive[k] || 0) - tradeRate(state, me, k));
    // 出す組が減ったら、もらう枚数も多すぎないよう後ろから減らす
    let lots = RES_KEYS.reduce((x, r) => x + (dlg.bgive[r] || 0) / tradeRate(state, me, r), 0);
    for (const r of [...RES_KEYS].reverse()) while ((dlg.bget[r] || 0) > 0 && RES_KEYS.reduce((x, q) => x + (dlg.bget[q] || 0), 0) > lots) dlg.bget[r]--;
  } else if (a === 'bw+') adj(dlg.bget, 1);
  else if (a === 'bw-') adj(dlg.bget, -1);
  else if (a === 'bclear') dlg.bgive = {}, (dlg.bget = {});
  else if (a === 'to') {
    dlg.to = pid;
  }
  else if (a === 'bankTrade') {
    const ev = act({ type: 'bankTradeMulti', player: me, gives: dlg.bgive, gets: dlg.bget });
    if (ev) {
      addLog(`${who}：銀行・宿場で ${cardsText(ev.gives)} を ${cardsText(ev.gets)} に交換した`);
      dlg.bgive = {};
      dlg.bget = {};
    }
  } else if (a === 'offer') {
    const clean = (c) => Object.fromEntries(Object.entries(c).filter(([, n]) => n > 0));
    const ev = act({ type: 'offerTrade', player: me, to: dlg.to, give: clean(dlg.give2), get: clean(dlg.get2) });
    if (ev) {
      addLog(`${who}：${pname(state.players[dlg.to])}に交換を持ちかけた（${cardsText(ev.give)} → ${cardsText(ev.get)}）`);
      dlg = null;
    }
  } else if (a === 'use') useScroll(k);
  else if (a === 'hpick') dlg.picks.push(k);
  else if (a === 'hclear') dlg.picks = [];
  else if (a === 'harvest') {
    const ev = act({ type: 'playScroll', player: me, scroll: 'harvest', res: dlg.picks[0], res2: dlg.picks[1] });
    if (ev) addLog(`${who}：巻物「豊作」→ ${ev.res.map(RN).join('・')}をもらった`);
    dlg = null;
  } else if (a === 'mpick') {
    const ev = act({ type: 'playScroll', player: me, scroll: 'monopoly', res: k });
    if (ev) addLog(`${who}：巻物「買い占め」→ ${RN(k)}を${ev.total}枚集めた`);
    dlg = null;
  }
  render();
});

function useScroll(k) {
  const me = state.turn;
  const who = pname(state.players[me]);
  if (k === 'harvest') return (dlg = { kind: 'harvest', picks: [] });
  if (k === 'monopoly') return (dlg = { kind: 'monopoly' });
  dlg = null;
  mode = null;
  const ev = act({ type: 'playScroll', player: me, scroll: k });
  if (!ev) return;
  if (k === 'knight') addLog(`${who}：巻物「用心棒」→ 山賊を動かします`);
  if (k === 'roadwork') addLog(`${who}：巻物「山道普請」→ 山道を無料で置きます`);
}

// ---- 操作 ----
function act(action) {
  const r = applyAction(state, action);
  if (r.error) {
    addLog(`✗ ${r.error}`);
    return null;
  }
  state = r.state;
  pieces.setState(state);
  extraEvents(r.events);
  return r.events[0];
}

// ボーナス点の移り変わりと勝ちを知らせる
function extraEvents(events) {
  for (const ev of events) {
    if (ev.type === 'bonus') {
      const name = ev.kind === 'road' ? '最長の山道' : '最強の用心棒団';
      const size = ev.kind === 'road' ? `（${ev.length}本）` : `（${ev.count}人）`;
      if (ev.to != null) addLog(`★ ${pname(state.players[ev.to])}が「${name}」${size}を手に入れた（＋2点）${ev.from != null ? `　${pname(state.players[ev.from])}から移った` : ''}`);
      else addLog(`★「${name}」はだれのものでもなくなった（${pname(state.players[ev.from])} −2点）`);
    }
    if (ev.type === 'win') {
      addLog(`🏆 ${pname(state.players[ev.player])}が${ev.points}点で勝ちました！`);
      mode = null;
      dlg = null;
      pieces.celebrate?.(ev.player);
    }
  }
}

// スマホ（指で操作する画面）では、押した場所をいったん選ぶだけにして、「ここに建てる」で確定する
let pendingPick = null;
let lastSpotKey = '';
const needConfirm = () => matchMedia('(pointer: coarse)').matches || window.innerWidth <= 900;
const samePick = (a, b) => a && b && a.kind === b.kind && a.id === b.id;
const CONFIRM_TEXT = { house: 'ここに家を建てる', road: 'ここに山道を置く', manor: 'この家を屋敷にする', hex: 'ここへ山賊を動かす' };
function renderConfirm() {
  const box = $('confirm');
  if (!pendingPick) return (box.style.display = 'none');
  $('cfYes').textContent = CONFIRM_TEXT[pendingPick.kind] || '確定する';
  box.style.display = 'flex';
  // 「サイコロ・手番を終える」の欄の上に重ねる（親指の届く所）
  const r = $('actions').getBoundingClientRect();
  Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, minHeight: `${r.height}px` });
}
$('cfYes').onclick = () => {
  const p = pendingPick;
  pendingPick = null;
  if (p) doPick(p);
};
$('cfNo').onclick = () => {
  pendingPick = null;
  pieces.selectSpot(null);
  render();
};

view.onPick = (pick) => {
  if (busy || !pick || cpuActing()) return;
  if (needConfirm() && !samePick(pendingPick, pick)) {
    pendingPick = pick;
    return render();
  }
  pendingPick = null;
  doPick(pick);
};

function doPick(pick) {
  if (busy || !pick || cpuActing()) return;
  const me = state.turn;
  const who = pname(state.players[me]);
  let ev = null;
  if (pick.kind === 'house') ev = act({ type: 'placeHouse', player: me, vertex: pick.id });
  if (pick.kind === 'road') ev = act({ type: 'placeRoad', player: me, edge: pick.id });
  if (pick.kind === 'manor') ev = act({ type: 'upgrade', player: me, vertex: pick.id });
  if (pick.kind === 'hex') {
    ev = act({ type: 'moveRobber', player: me, hex: pick.id, rand: Math.random() });
    if (ev) {
      const t = TERRAINS[state.board.hexes[pick.id].terrain].name;
      let line = `${who}：山賊を${t}${state.board.hexes[pick.id].number ? `（${state.board.hexes[pick.id].number}）` : ''}へ動かした`;
      if (ev.stolen) line += ` → ${pname(state.players[ev.stolen.from])}から${RN(ev.stolen.res)}をもらった`;
      else if (!ev.victims.length) line += '（もらえる相手はいない）';
      addLog(line);
    }
    return render();
  }
  if (!ev) return render();
  if (ev.free) {
    addLog(`${who}：山道普請で山道を置いた`);
    return render();
  }

  let gains = {};
  if (ev.kind === 'house' && ev.setup && ev.payouts.length) {
    pieces.showProduction({ total: null, blocked: [], payouts: ev.payouts });
    addLog(`${who}：家を建てた → ${ev.payouts.map((p) => RESOURCES[p.res].name).join('・')}を1枚ずつもらった`);
    gains = { [me]: Object.fromEntries(ev.payouts.map((p) => [p.res, true])) };
  } else addLog(`${who}：${BUILD_NAMES[ev.kind]}を${ev.kind === 'manor' ? '建てた（家を建て替え）' : ev.kind === 'road' ? '置いた' : '建てた'}`);
  if (ev.setupDone) addLog(`最初の配置が終わりました。1番の${pname(state.players[state.turn])}からサイコロを振ります。`);

  // 続けて同じ物を建てられるなら選んだままにする
  if (mode && buildBlock(mode)) mode = null;
  if (mode === 'house' || mode === 'manor') mode = null;
  render(gains);
  if (Object.keys(gains).length) setTimeout(() => render(), 900);
}
view.onPickHover = (obj) => pieces.setHoverSpot(obj);

async function doRoll(fromCpu = false, cpuDice = null) {
  if (busy || state.phase !== 'roll') return;
  if (cpuActing() && !fromCpu) return;
  const dice = cpuDice || rollDice();
  const r = applyAction(state, { type: 'roll', player: state.turn, dice });
  if (r.error) return addLog(`✗ ${r.error}`);
  busy = true;
  render();
  $('result').textContent = '…';
  await pieces.rollDice(dice);
  const ev = r.events[0];
  state = r.state;
  rollHistory.push({ player: ev.player, dice, total: ev.total });
  $('result').textContent = `${dice[0]} + ${dice[1]} = ${ev.total}`;
  pieces.showProduction(ev);

  const who = pname(state.players[ev.player]);
  if (ev.total === 7) {
    const d = ev.discards ? Object.keys(ev.discards).map((pid) => pname(state.players[pid])).join('、') : '';
    addLog(`${who}：7 … 山賊が出た！${d ? `（捨てる：${d}）` : ''}`);
    discardSel = {};
  }
  else {
    const per = {};
    for (const p of ev.payouts) {
      per[p.player] ??= {};
      per[p.player][p.res] = (per[p.player][p.res] || 0) + p.amount;
    }
    // 自分がもらった物だけ中身を書き、ほかの人は名前だけ（手札は見せない）
    const parts = Object.entries(per).map(([pid, m]) => (Number(pid) === viewer() || debugMode ? `${pname(state.players[pid])} ${Object.entries(m).map(([k, n]) => `${RESOURCES[k].name}+${n}`).join(' ')}` : pname(state.players[pid])));
    let line = `${who}：${ev.total} → ${parts.length ? `${parts.join('、')}に配られた` : 'だれも資源なし'}`;
    if (ev.blocked.length) line += '（山賊のマスは止まった）';
    if (ev.shortage.length) line += `（銀行が足りず ${ev.shortage.map((k) => RESOURCES[k].name).join('・')} は配られなかった）`;
    addLog(line);
  }

  await new Promise((res) => setTimeout(res, 500));
  busy = false;
  const gains = {};
  for (const p of ev.payouts) (gains[p.player] ??= {})[p.res] = true;
  render(gains);
  setTimeout(() => render(), 900);
}

function doEnd() {
  if (busy || cpuActing()) return;
  const r = applyAction(state, { type: 'endTurn', player: state.turn });
  if (r.error) return addLog(`✗ ${r.error}`);
  state = r.state;
  extraEvents(r.events);
  mode = null;
  dlg = null;
  $('result').textContent = '―';
  render();
}

function chooseBuild(kind) {
  mode = mode === kind ? null : kind;
  render();
}

function buyScroll() {
  const me = state.turn;
  const ev = act({ type: 'buyScroll', player: me });
  if (ev) addLog(`${pname(state.players[me])}：巻物を1枚引いた（「${SCROLLS[ev.card].name}」・山札の残り${state.deck.length}枚）`);
  render();
}

view.onHover = (h, x, y) => {
  const tip = $('tip');
  if (!h || view.pickables.length) {
    tip.style.display = 'none';
    return;
  }
  const t = TERRAINS[h.terrain];
  const res = t.res ? RESOURCES[t.res].name : '資源なし';
  const num = h.number ? `　数字 ${h.number}　出やすさ ${'●'.repeat(pips(h.number))}` : '　山賊のすみか';
  tip.textContent = `${t.name}（${res}）${num}`;
  tip.style.display = 'block';
  tip.style.left = `${x + 14}px`;
  tip.style.top = `${y + 14}px`;
};

// 建設ボタンに必要な資源を書く
// 「木1 粘1」のように、何が何枚いるかを文字で書く
const costChips = (kind) => Object.entries(COSTS[kind])
  .map(([k, n]) => `<span class="c" data-k="${k}" data-n="${n}" style="background:${RESOURCES[k].color}" title="${RESOURCES[k].name}${n}枚">${RESOURCES[k].name[0]}${n}</span>`)
  .join('');
for (const kind of ['road', 'house', 'manor']) {
  const cost = costChips(kind);
  $(`b_${kind}`).innerHTML = `<b>${BUILD_NAMES[kind]}</b><span class="cs">${cost}</span>`;
  $(`b_${kind}`).onclick = () => chooseBuild(kind);
}

$('btnNew').onclick = () => !busy && newGame(Math.floor(Math.random() * 1e6));
$('btnTop').onclick = () => view.topView();
$('btnObl').onclick = () => view.obliqueView();
$('b_scroll').innerHTML = `<b>巻物</b><span class="cs">${costChips('scroll')}</span>`;
$('b_scroll').onclick = buyScroll;
$('b_trade').onclick = () => {
  mode = null;
  dlg = { kind: 'trade', tab: 'bank', bgive: {}, bget: {}, to: null, give2: {}, get2: {} };
  render();
};
$('b_myScrolls').onclick = () => {
  mode = null;
  dlg = { kind: 'scrolls' };
  render();
};
$('btnRoll').onclick = doRoll;
$('btnEnd').onclick = doEnd;
// キーボード：スペースでサイコロ、Enterで手番を終える、Escで建設の取りやめ
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !dlg) {
    e.preventDefault();
    doRoll();
  }
  if (e.target.closest && e.target.closest('#dlg')) return;
  if (e.code === 'Enter' && state.phase === 'main' && !state.offer && !dlg) doEnd();
  if (e.code === 'Escape' && dlg) {
    dlg = null;
    render();
  } else if (e.code === 'Escape' && mode) chooseBuild(mode);
});

const debugMode = new URLSearchParams(location.search).has('debug');
// 確認用：URLに ?debug=1 を付けると「資源を配る」ボタンが出る（手番の人に各資源3枚を銀行から渡す）
if (new URLSearchParams(location.search).has('debug')) {
  const b = document.createElement('button');
  b.textContent = '確認用：資源と巻物を配る';
  b.onclick = () => {
    const me = state.turn;
    const players = state.players.map((p) => ({ ...p, hand: { ...p.hand }, scrolls: { ...p.scrolls } }));
    for (const k of ['knight', 'roadwork', 'harvest', 'monopoly']) players[me].scrolls[k] += 1; // 巻物も1枚ずつ
    const bank = { ...state.bank };
    for (const k of RES_KEYS) {
      const n = Math.min(3, bank[k]);
      bank[k] -= n;
      players[me].hand[k] += n;
    }
    state = { ...state, players, bank };
    addLog('（確認用）資源と巻物を配りました');
    render();
  };
  $('mbtns').appendChild(b);
}

// =====================================================================
// CPU：動く番がCPUなら、少し待ってから1手ずつ進める
// =====================================================================
function scheduleCpu() {
  if (cpuTimer || busy || !cpuActing() || dlg?.kind === 'order') return;
  const g = gameNo;
  cpuTimer = setTimeout(() => {
    cpuTimer = null;
    if (g !== gameNo || busy || !cpuActing() || dlg?.kind === 'order') return;
    cpuStep();
  }, cpuDelay);
}

function cpuStep() {
  const p = actor();
  if (state.phase === 'roll' || cpuTurnKey !== `${state.turn}`) {
    if (cpuTurnKey !== `${state.turn}`) cpuMoves = 0;
    cpuTurnKey = `${state.turn}`;
  }
  let a = decide(state, p);
  if (a && state.phase === 'main' && a.type !== 'respondTrade' && ++cpuMoves > 40) a = { type: 'endTurn', player: p };
  if (!a) return;
  if (a.type === 'roll') return doRoll(true, a.dice);
  const r = applyAction(state, a);
  if (r.error) {
    // 考え違いで置けなかったときは、手番を終えて先に進める
    console.warn('CPU', a, r.error);
    if (state.phase === 'main' && state.turn === p) {
      const e = applyAction(state, { type: 'endTurn', player: p });
      if (!e.error) state = e.state;
    }
    return render();
  }
  const who = pname(state.players[p]);
  const before = state;
  state = r.state;
  pieces.setState(state);
  const ev = r.events[0];
  let gains = {};
  const line = describeCpu(ev, who, before);
  if (ev.type === 'build' && ev.setup && ev.payouts?.length) {
    pieces.showProduction({ total: null, blocked: [], payouts: ev.payouts });
    gains = { [p]: Object.fromEntries(ev.payouts.map((x) => [x.res, true])) };
  }
  if (line) addLog(line);
  if (ev.setupDone) addLog('最初の配置が終わりました。1番手からサイコロを振ります。');
  extraEvents(r.events);
  if (ev.type === 'endTurn') $('result').textContent = '―';
  render(gains);
  if (Object.keys(gains).length) setTimeout(() => render(), 900);
}

// CPUの動きを「できごと」に書く（ほかの人に見えない情報は伏せる）
function describeCpu(ev, who, before) {
  const P = (i) => pname(state.players[i]);
  const seen = (i) => i === viewer();
  switch (ev.type) {
    case 'build':
      if (ev.kind === 'house' && ev.setup && ev.payouts?.length) return `${who}：家を建てた（接しているマスの資源をもらった）`;
      if (ev.free) return `${who}：山道普請で山道を置いた`;
      return `${who}：${BUILD_NAMES[ev.kind]}を${ev.kind === 'manor' ? '建てた（家を建て替え）' : ev.kind === 'road' ? '置いた' : '建てた'}`;
    case 'bankTrade':
      return `${who}：${ev.rate === 4 ? '銀行' : '宿場'}で${RN(ev.give)}${ev.rate}枚を${RN(ev.get)}1枚に交換した`;
    case 'bankTradeMulti':
      return `${who}：銀行・宿場で ${cardsText(ev.gives)} を ${cardsText(ev.gets)} に交換した`;
    case 'buyScroll':
      return `${who}：巻物を1枚引いた（山札の残り${state.deck.length}枚）`;
    case 'playScroll':
      if (ev.scroll === 'knight') return `${who}：巻物「用心棒」→ 山賊を動かします`;
      if (ev.scroll === 'roadwork') return `${who}：巻物「山道普請」→ 山道を無料で置きます`;
      if (ev.scroll === 'harvest') return `${who}：巻物「豊作」→ 資源を2枚もらった`;
      if (ev.scroll === 'monopoly') {
        const mine = before.players[viewer()].hand[ev.res];
        return `${who}：巻物「買い占め」→ みんなから${RN(ev.res)}を集めた${mine ? `（あなたは${mine}枚渡した）` : ''}`;
      }
      return '';
    case 'robber': {
      const h = state.board.hexes[ev.hex];
      let line = `${who}：山賊を${TERRAINS[h.terrain].name}${h.number ? `（${h.number}）` : ''}へ動かした`;
      if (ev.stolen) line += ` → ${P(ev.stolen.from)}から${seen(ev.stolen.from) && ev.stolen.res ? RN(ev.stolen.res) : '1枚'}もらった`;
      return line;
    }
    case 'steal':
      return `${who}：${P(ev.victim)}から${seen(ev.victim) && ev.res ? RN(ev.res) : '1枚'}もらった`;
    case 'discard':
      return `${who}：${Object.values(ev.cards).reduce((a, n) => a + n, 0)}枚捨てた`;
    case 'tradeAccepted':
      return `${who}：交換を受けた（${cardsText(ev.give)} ⇄ ${cardsText(ev.get)}）`;
    case 'tradeDeclined':
      return `${who}：交換を断った`;
    case 'endTurn':
      return '';
  }
  return '';
}

// CPUの速さ
{
  const b = document.createElement('button');
  const speeds = [[700, 'ふつう'], [250, 'はやい'], [1300, 'ゆっくり']];
  let i = 0;
  b.textContent = `CPUの速さ：${speeds[0][1]}`;
  b.onclick = () => {
    i = (i + 1) % speeds.length;
    cpuDelay = speeds[i][0];
    b.textContent = `CPUの速さ：${speeds[i][1]}`;
  };
  $('mbtns').appendChild(b);
}

// 全画面（Android の Chrome などで使える。iPhone の Safari は対応していないので出さない）
{
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  const standalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
  if (req && !standalone) {
    const b = document.createElement('button');
    const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
    const label = () => (b.textContent = isFull() ? '全画面をやめる' : '全画面');
    label();
    b.onclick = async () => {
      try {
        if (isFull()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        else {
          await req.call(el, { navigationUI: 'hide' });
          // スマホは縦向きのまま固定しておく（対応していない機種では何もしない）
          screen.orientation?.lock?.('portrait').catch(() => {});
        }
      } catch {}
    };
    document.addEventListener('fullscreenchange', () => { label(); setTimeout(() => state && fitBoard(), 300); });
    document.addEventListener('webkitfullscreenchange', label);
    $('mbtns').appendChild(b);
  }
}

// 出目の記録（ボタンと、サイコロの結果の数字を押しても開く）
{
  const b = document.createElement('button');
  b.textContent = '出目の記録';
  const open = () => {
    if (!state) return;
    dlg = { kind: 'dice' };
    renderDialog();
  };
  b.onclick = open;
  $('mbtns').appendChild(b);
  $('result').style.cursor = 'pointer';
  $('result').title = '出目の記録を見る';
  $('result').addEventListener('click', open);
}

// メニュー：開け閉め。中のボタンを押したら閉じる（CPUの速さだけは何度も押せるよう開いたまま）
function closeMenu() {
  $('menu').classList.remove('open');
  $('btnMenu').setAttribute('aria-expanded', 'false');
}
{
  const b = document.createElement('button');
  b.textContent = 'できごとの記録';
  b.onclick = openLog;
  $('mbtns').appendChild(b);
  const c = document.createElement('button');
  c.textContent = '建てる物の早見表';
  c.onclick = openCosts;
  $('mbtns').appendChild(c);
  // 建てるボタンを長押し（0.5秒）すると早見表。長押しのあとの「押した」は取り消す
  for (const id of ['b_road', 'b_house', 'b_manor', 'b_scroll']) {
    const el = $(id);
    let timer = null;
    let fired = false;
    const parent = el.parentElement; // 押せないボタンでも長押しできるよう、欄で受ける
    parent.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') !== el) return;
      fired = false;
      timer = setTimeout(() => { fired = true; openCosts(); }, 500);
    });
    const stop = () => clearTimeout(timer);
    parent.addEventListener('pointerup', stop);
    parent.addEventListener('pointerleave', stop);
    parent.addEventListener('pointercancel', stop);
    el.addEventListener('click', (e) => { if (fired) { e.stopImmediatePropagation(); fired = false; } }, true);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  $('btnMenu').onclick = (e) => {
    e.stopPropagation();
    const open = !$('menu').classList.contains('open');
    $('menu').classList.toggle('open', open);
    $('btnMenu').setAttribute('aria-expanded', String(open));
  };
  $('mbtns').addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (t && !t.textContent.startsWith('CPUの速さ')) closeMenu();
  });
  // メニューの外（盤面など）を押したら閉じる
  document.addEventListener('pointerdown', (e) => {
    if ($('menu').classList.contains('open') && !e.target.closest('#menu, #btnMenu')) closeMenu();
  });
}

// メニュー：ホーム画面へ戻る（途中のゲームは残るので「続きから」で戻れる）
{
  const b = document.createElement('button');
  b.textContent = 'ホーム画面へ';
  b.onclick = () => { saveGame(); location.href = './'; };
  $('mbtns').prepend(b);
}

// ===== ホーム画面 =====
// アドレスに盤面番号（?seed=）が無いときに出す。後ろでは谷をゆっくり回して見せる
function savedInfo() {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!d || !d.state || d.state.phase === 'over' || !d.seed) return null;
    return d;
  } catch { return null; }
}
const homeOpt = { humans: 1, target: 10 };
function homeHtml() {
  const d = savedInfo();
  let cont = '';
  if (d) {
    const sc = d.state.players.map((p) => p.name).join('・');
    const when = d.at ? new Date(d.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    cont = `<button class="big go" id="hContinue">続きから遊ぶ<small>${sc}／${d.state.target}点${when ? `／${when}` : ''}</small></button>`;
  }
  const opt = (key, val, label) => `<button class="opt${homeOpt[key] === val ? ' on' : ''}" data-k="${key}" data-v="${val}">${label}</button>`;
  return `<div class="hbox">
    <div class="ttl">山里ひらき<span>（仮）</span></div>
    <div class="lead">山奥の谷に山道を通し、家を建て、屋敷へ育てる。先に${homeOpt.target}点で勝ち。</div>
    ${cont}
    <button class="big${d ? '' : ' go'}" id="hNew">新しく遊ぶ<small>新しい谷をつくって始める</small></button>
    <div class="opts">
      <div class="ol">遊ぶ人</div>
      <div class="og">${opt('humans', 1, 'ひとり（CPU3人）')}${opt('humans', 2, '2人＋CPU2')}${opt('humans', 3, '3人＋CPU1')}${opt('humans', 4, '4人')}</div>
      <div class="ol">勝ち点</div>
      <div class="og">${opt('target', 10, '10点（ふつう）')}${opt('target', 8, '8点（短め）')}</div>
      <div class="note">2人以上は、1台を順番に回して遊びます。</div>
    </div>
    <a class="big learn" href="./learn.html">練習する<small>遊び方・セオリー・戦術を学ぶ</small></a>
    <div class="foot"><a href="./credits.html" target="_blank">クレジット</a></div>
  </div>`;
}
function showHome() {
  document.body.classList.add('home');
  view.setBoard(generateBoard(Math.floor(Math.random() * 1e6)));
  const el = $('home');
  const draw = () => {
    el.innerHTML = homeHtml();
    const d = savedInfo();
    if (d) $('hContinue').onclick = () => { location.href = `./${d.search && d.search.includes('seed=') ? d.search : `?seed=${d.seed}`}`; };
    $('hNew').onclick = () => {
      if (savedInfo() && !confirm('途中のゲームは消えます。新しく始めますか？')) return;
      const seed = Math.floor(Math.random() * 1e6) + 1;
      const extra = (homeOpt.humans !== 1 ? `&humans=${homeOpt.humans}` : '') + (homeOpt.target !== 10 ? `&target=${homeOpt.target}` : '');
      try { localStorage.removeItem(SAVE_KEY); } catch {}
      location.href = `./?seed=${seed}${extra}`;
    };
    el.querySelectorAll('.opt').forEach((b) => { b.onclick = () => { homeOpt[b.dataset.k] = Number(b.dataset.v); draw(); }; });
  };
  draw();
  const spin = () => { if (!document.body.classList.contains('home')) return; view.orbit.tAz += 0.0012; requestAnimationFrame(spin); };
  requestAnimationFrame(spin);
}

const q = Number(new URLSearchParams(location.search).get('seed'));
if (Number.isFinite(q) && q > 0) {
  if (!loadSaved(q)) newGame(q);
} else {
  showHome();
}
window.__started = true;
