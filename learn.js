// 練習画面：ミニゲームのステージを順にクリアしながら覚える。読み物は「ルール帳」としていつでも開ける
//   #           … ステージの地図
//   #play/harvest … ステージを遊ぶ（id で指定）
//   #rule       … ルール帳の目次 ／ #rule/1-3 … ルール帳の1ページ
import { STAGES } from './learn_games.js?v=a6d8fd88';
import { CHAPTERS } from './learn_rules.js?v=a6d8fd88';

const $ = (id) => document.getElementById(id);
const main = $('main');

// ===== 記録（この端末に残す） =====
const STAR_KEY = 'yamazato-practice';
let stars = {};
try { stars = JSON.parse(localStorage.getItem(STAR_KEY) || '{}') || {}; } catch {}
const saveStars = () => { try { localStorage.setItem(STAR_KEY, JSON.stringify(stars)); } catch {} };
const totalStars = () => STAGES.reduce((s, st) => s + (stars[st.id] || 0), 0);
const unlocked = (i) => i === 0 || stars.__all || (stars[STAGES[i].id] || 0) > 0 || (stars[STAGES[i - 1].id] || 0) > 0;

// ===== 効果音（小さな電子音。右上のボタンで消せる） =====
let muted = false;
try { muted = localStorage.getItem('yamazato-mute') === '1'; } catch {}
let actx = null;
function beep(notes) {
  if (muted) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    let t = actx.currentTime;
    for (const [f, d, type = 'triangle'] of notes) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d);
      t += d * 0.8;
    }
  } catch {}
}
const SFX = {
  ok: () => beep([[660, 0.09], [990, 0.16]]),
  ng: () => beep([[220, 0.18, 'square']]),
  tick: () => beep([[520, 0.05]]),
  clear: () => beep([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.3]]),
};
function drawMute() { $('mute').textContent = muted ? '音：オフ' : '音：オン'; }
$('mute').onclick = () => { muted = !muted; try { localStorage.setItem('yamazato-mute', muted ? '1' : '0'); } catch {} drawMute(); };
drawMute();
window.__setMuted = (m) => { muted = m; drawMute(); };

// ===== 画面の切りかえで、前の画面の時計を止める =====
let timers = [];
const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

const sensei = (html, cls = '') => `<div class="sensei ${cls}"><div class="face">村長</div><div class="bubble">${html}</div></div>`;
const starRow = (n, max = 3) => Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('');

// ===== 地図 =====
function showMap() {
  document.body.className = 'map';
  $('title').textContent = '練習の山道';
  $('pg').textContent = `★ ${totalStars()} / ${STAGES.length * 3}`;
  const firstOpen = STAGES.findIndex((s) => !(stars[s.id] > 0));
  let h = sensei(totalStars() === 0
    ? 'よう来た！ 村をひらく前に、ここで腕だめしじゃ。<br>1つ1〜2分のミニゲームを、上から順にクリアしていくのじゃ。'
    : firstOpen < 0 ? 'ぜんぶクリアしたな！ あとは本番で腕をみがくのじゃ。' : `つぎは「${STAGES[firstOpen].t}」じゃ。★3つを目指してみよ。`);
  h += '<div class="path">';
  STAGES.forEach((s, i) => {
    const open = unlocked(i);
    const st = stars[s.id] || 0;
    const cur = open && i === firstOpen;
    h += `<a class="node ${open ? '' : 'lock'} ${cur ? 'cur' : ''}" ${open ? `href="#play/${s.id}"` : ''}>
      <span class="mark">${open ? s.mark : '鍵'}</span>
      <span class="txt"><b>${i + 1}. ${s.t}</b><small>${open ? s.sub : '前のステージをクリアするとひらく'}</small></span>
      <span class="st">${starRow(st)}</span></a>`;
  });
  const allClear = STAGES.every((s) => stars[s.id] > 0);
  h += `<a class="node final ${allClear ? 'cur' : ''}" href="#" data-match><span class="mark">戦</span><span class="txt"><b>本番：CPUと練習試合</b><small>8点で勝ち・約20〜30分</small></span><span class="st">→</span></a>`;
  h += '</div>';
  h += `<div class="mapfoot"><a href="#rule" class="rulebtn">ルール帳を読む<small>ルール・セオリー・戦術をくわしく</small></a>
    ${stars.__all ? '' : '<button id="openAll">ルールを知っている人：全部のステージをひらく</button>'}</div>`;
  main.innerHTML = h;
  bindMatch();
  if ($('openAll')) $('openAll').onclick = () => { stars.__all = 1; saveStars(); showMap(); };
  window.scrollTo(0, 0);
}

// CPUと8点の練習試合。途中のゲームがあれば消えるので確かめる
function bindMatch() {
  document.querySelectorAll('[data-match]').forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      try {
        const d = JSON.parse(localStorage.getItem('yamazato-save') || 'null');
        if (d && d.state && d.state.phase !== 'over' && !confirm('途中のゲームは消えます。練習試合を始めますか？')) return;
        localStorage.removeItem('yamazato-save');
      } catch {}
      location.href = `./?seed=${Math.floor(Math.random() * 1e6) + 1}&target=8`;
    };
  });
}

// ===== ステージ：はじめの説明 → ゲーム → 結果 =====
function showIntro(i) {
  const s = STAGES[i];
  document.body.className = 'play';
  $('title').textContent = `${i + 1}. ${s.t}`;
  $('pg').textContent = `最高 ${'★'.repeat(stars[s.id] || 0) || '―'}`;
  main.innerHTML = `<div class="intro-card"><div class="bigmark">${s.mark}</div><h2>${s.t}</h2>${sensei(s.intro)}<button class="go big" id="start">はじめる</button><a class="back" href="#">地図へ戻る</a></div>`;
  $('start').onclick = () => play(i);
  window.scrollTo(0, 0);
}

function play(i) {
  clearTimers();
  const s = STAGES[i];
  document.body.className = 'play';
  $('title').textContent = `${i + 1}. ${s.t}`;
  $('pg').textContent = `最高 ${'★'.repeat(stars[s.id] || 0) || '―'}`;
  main.innerHTML = `<div class="hud"><span id="hudL"></span><span id="hudR"></span></div><div class="say" id="say"></div><div class="area" id="area"></div><div class="pop" id="pop"></div>`;
  const ui = {
    area: $('area'),
    $: (id) => document.getElementById(id),
    later,
    status(left, ok = null, combo = null, hearts = null) {
      $('hudL').textContent = left;
      $('hudR').innerHTML = [ok != null ? `正解 ${ok}` : '', combo >= 2 ? `<b class="combo">${combo}連続</b>` : '', hearts != null ? `<b class="hearts">${'♥'.repeat(Math.max(0, hearts))}<s>${'♥'.repeat(3 - Math.max(0, hearts))}</s></b>` : ''].filter(Boolean).join('　');
    },
    say(html) { const el = $('say'); el.innerHTML = html; el.classList.toggle('empty', !html); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); },
    pop(text, cls) { const p = $('pop'); p.textContent = text; p.className = `pop show ${cls}`; later(() => { p.className = 'pop'; }, 900); },
    good(text) { SFX.ok(); ui.pop(text, 'good'); },
    bad(text) { SFX.ng(); ui.pop(text, 'bad'); const a = $('area'); a.classList.remove('shake'); void a.offsetWidth; a.classList.add('shake'); },
    tick() { SFX.tick(); },
    finish(n, note) { result(i, n, note); },
  };
  ui.say('');
  s.run(ui);
  window.scrollTo(0, 0);
}

function result(i, n, note) {
  clearTimers();
  const s = STAGES[i];
  const best = Math.max(stars[s.id] || 0, n);
  const newBest = n > (stars[s.id] || 0);
  stars[s.id] = best;
  saveStars();
  const nx = STAGES[i + 1];
  if (n > 0) SFX.clear(); else SFX.ng();
  const msg = n === 3 ? 'おみごと！ 文句なしじゃ。' : n === 2 ? 'なかなかやるのう。★3つも狙えるぞ。' : n === 1 ? 'クリアじゃ。もう一度やれば★が増えるかもしれんぞ。' : 'おしい！ もう一度やってみよ。';
  main.innerHTML = `<div class="result-card ${n > 0 ? 'win' : 'lose'}">
    <div class="rt">${n > 0 ? 'クリア！' : 'もう一歩…'}</div>
    <div class="bigstars">${starRow(n)}</div>
    ${note ? `<div class="note">${note}${newBest && n > 0 ? '　<b>自己ベスト！</b>' : ''}</div>` : ''}
    ${sensei(msg)}
    <div class="learned"><div class="lh">覚えたこと</div>${s.learn}</div>
    <div class="btns">
      <button id="again">もう一度</button>
      ${n > 0 && nx ? `<a class="go" href="#play/${nx.id}">次へ：${nx.t}</a>` : ''}
      ${n > 0 && !nx ? '<a class="go" href="#" data-match>本番：CPUと練習試合</a>' : ''}
    </div>
    <a class="back" href="#">地図へ戻る</a>
  </div>${n > 0 ? confetti() : ''}`;
  $('again').onclick = () => play(i);
  bindMatch();
  $('pg').textContent = `最高 ${'★'.repeat(best) || '―'}`;
  window.scrollTo(0, 0);
}
function confetti() {
  const colors = ['#c23b2a', '#2c5aa0', '#e0a526', '#5a8a3c', '#a07cc0'];
  return `<div class="confetti">${Array.from({ length: 28 }, (_, k) => `<i style="left:${(k * 37) % 100}%;background:${colors[k % 5]};animation-delay:${(k % 7) * 0.08}s;animation-duration:${1.4 + (k % 5) * 0.25}s"></i>`).join('')}</div>`;
}

// ===== ルール帳（読み物） =====
const lid = (c, l) => `${c + 1}-${l + 1}`;
const flat = CHAPTERS.flatMap((c, ci) => c.lessons.map((l, li) => ({ c, ci, l, li })));
function showRuleToc() {
  document.body.className = 'rule';
  $('title').textContent = 'ルール帳';
  $('pg').textContent = '';
  let h = '<a class="back top" href="#">← 練習の山道へ</a>';
  CHAPTERS.forEach((c, ci) => {
    h += `<div class="chap"><h2><span class="no">第${ci + 1}章</span>${c.t}</h2><div class="desc">${c.sub}</div><ol>`;
    c.lessons.forEach((l, li) => { h += `<li><a href="#rule/${lid(ci, li)}">${ci + 1}-${li + 1}　${l.t}</a></li>`; });
    h += '</ol></div>';
  });
  main.innerHTML = h;
  window.scrollTo(0, 0);
}
function showRule(idx) {
  const { c, ci, l, li } = flat[idx];
  document.body.className = 'rule';
  $('title').textContent = `ルール帳：${c.t}`;
  $('pg').textContent = `${li + 1} / ${c.lessons.length}`;
  const body = typeof l.body === 'function' ? l.body() : l.body;
  let h = `<div class="crumb">${ci + 1}-${li + 1}</div><h2 class="lt">${l.t}</h2><div class="point">${l.point}</div><div class="body">${body}</div>`;
  if (l.quiz) h += `<div class="quiz"><div class="qh">ためしに</div><div class="qq">${l.quiz.q}</div><div class="chs">${l.quiz.c.map((t, i) => `<button data-i="${i}">${t}</button>`).join('')}</div><div class="ex" id="ex"></div></div>`;
  const prev = flat[idx - 1], nx = flat[idx + 1];
  h += `<div class="rnav">${prev ? `<a href="#rule/${lid(prev.ci, prev.li)}">← 前へ</a>` : '<a href="#rule">目次</a>'}<a href="#rule">目次</a>${nx ? `<a class="go" href="#rule/${lid(nx.ci, nx.li)}">次へ →</a>` : '<a class="go" href="#">山道へ戻る</a>'}</div>`;
  main.innerHTML = h;
  if (l.quiz) {
    const q = l.quiz;
    const btns = [...main.querySelectorAll('.quiz button')];
    btns.forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.i);
        btns.forEach((x) => { x.disabled = true; });
        btns[q.a].classList.add('ok');
        if (i !== q.a) b.classList.add('ng');
        (i === q.a ? SFX.ok : SFX.ng)();
        $('ex').innerHTML = `${i === q.a ? '<b class="r">正解！</b>' : `<b class="w">おしい。</b>正解は「${q.c[q.a]}」。`} ${q.ex}`;
        $('ex').classList.add('show');
      };
    });
  }
  window.scrollTo(0, 0);
}

function route() {
  clearTimers();
  const hsh = decodeURIComponent(location.hash);
  let m;
  if ((m = hsh.match(/^#play\/(\w+)$/))) {
    const i = STAGES.findIndex((s) => s.id === m[1]);
    if (i >= 0 && unlocked(i)) return showIntro(i);
  }
  if ((m = hsh.match(/^#rule\/(\d+)-(\d+)$/))) {
    const idx = flat.findIndex((x) => x.ci === Number(m[1]) - 1 && x.li === Number(m[2]) - 1);
    if (idx >= 0) return showRule(idx);
  }
  if (hsh === '#rule') return showRuleToc();
  showMap();
}
window.addEventListener('hashchange', route);
route();
window.__learn = { STAGES, stars, play: (id) => play(STAGES.findIndex((s) => s.id === id)) };
