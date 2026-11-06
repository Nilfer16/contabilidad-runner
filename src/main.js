import './style.css';
import { createGame } from './game.js';
import { ALL, MODULOS, MODES, Deck, dealOptions, chipFor, reviewList, BY_ID } from './questions.js';
import { store, touchStreak, currentStreak, recordAnswer } from './storage.js';
import { audio, unlockAudio, sfx, buzz } from './audio.js';

const $ = (id) => document.getElementById(id);
const EXAM = new Date(2026, 11, 9); // 9/12/2026
const MAX_LIVES = 3;

// ---------- estado de partida ----------
const R = {
  playing: false,
  mode: 'normal',
  modules: [],
  deck: null,
  q: null,
  deal: null,
  lives: MAX_LIVES,
  score: 0,
  combo: 0,
  bestCombo: 0,
  right: 0,
  wrong: 0,
  coins: 0,
  missed: [],          // [{ id, mine }]
  waitingWrong: false,
};

export function multiplierFor(combo) {
  if (combo >= 10) return 4;
  if (combo >= 6) return 3;
  if (combo >= 3) return 2;
  return 1;
}

// ---------- juego 3D ----------
const game = createGame($('scene'), {
  nextQuestion() {
    if (!R.playing) return null;
    const q = R.deck.next();
    if (!q) { endGame(); return null; }
    R.q = q;
    R.deal = dealOptions(q);
    showQuestion(q, R.deal);
    return R.deal;
  },
  questionShown(info, t) { R.qTiming = t; },
  portal(lane) { return answer(lane); },
  coin() {
    R.coins++;
    R.score += 10;
    sfx.coin();
    updateHud();
  },
  hit() {
    sfx.hit();
    buzz(120);
    flash('bad');
    popup('¡Auch! −1 ❤', 'small bad');
    loseLife();
  },
  jumped() { sfx.jump(); },
  laneChanged(l) { markLane(l); },
});
window.__game = game;
window.__run = R;
window.__qs = ALL;
window.__deal = dealOptions;
window.__store = store;

// ---------- interfaz ----------
function show(id) {
  for (const s of ['menu', 'modsel', 'over', 'stats']) $(s).classList.toggle('hidden', s !== id);
}
function setPlayUI(on) {
  for (const s of ['hud', 'qcard', 'answers']) $(s).classList.toggle('hidden', !on);
}

function renderLives() {
  let h = '';
  for (let i = 0; i < MAX_LIVES; i++) h += `<span class="${i < R.lives ? '' : 'off'}">❤️</span>`;
  $('lives').innerHTML = h;
}
function updateHud() {
  $('score').textContent = R.score.toLocaleString('es-AR');
  const m = multiplierFor(R.combo);
  const c = $('combo');
  c.textContent = 'x' + m;
  c.classList.toggle('hot', m > 1);
  renderLives();
}

function showQuestion(q, deal) {
  const chip = chipFor(q);
  const chipEl = $('qchip');
  chipEl.textContent = chip.text;
  chipEl.className = 'chip ' + chip.cls;
  $('qtema').textContent = `Módulo ${q.modulo} · ${q.tema}`;
  $('qtext').textContent = q.pregunta;
  const card = $('qcard');
  card.classList.remove('enter'); void card.offsetWidth; card.classList.add('enter');
  document.querySelectorAll('.ans').forEach((el, i) => {
    el.classList.remove('ok');
    el.querySelector('.ans-text').textContent = deal.lanes[i];
  });
  markLane(game.S.lane);
  requestAnimationFrame(layoutViewport);
}

function markLane(l) {
  document.querySelectorAll('.ans').forEach((el, i) => el.classList.toggle('cur', i === l));
}

// la cámara se centra en el espacio libre entre la tarjeta y las respuestas
function layoutViewport() {
  const top = $('qcard').getBoundingClientRect().bottom;
  const bottom = window.innerHeight - $('answers').getBoundingClientRect().top;
  game.setViewport(Math.max(0, top), Math.max(0, bottom));
}
window.addEventListener('resize', () => R.playing && layoutViewport());

function popup(text, cls = '') {
  const el = document.createElement('div');
  el.className = 'popup ' + cls;
  el.textContent = text;
  $('popups').appendChild(el);
  setTimeout(() => el.remove(), 1000);
}
function flash(kind) {
  const f = $('flash');
  f.className = ''; void f.offsetWidth; f.className = kind;
}

// ---------- respuestas ----------
function answer(lane) {
  const q = R.q;
  const ok = lane === R.deal.correctLane;
  recordAnswer(q.id, ok);
  if (ok) {
    R.right++;
    R.combo++;
    R.bestCombo = Math.max(R.bestCombo, R.combo);
    const mult = multiplierFor(R.combo);
    const bonus = q.prioridad === 'tomada' ? 50 : 0;
    const pts = 100 * mult + bonus;
    R.score += pts;
    R.deck.answered(q);
    sfx.correct();
    flash('good');
    popup(`+${pts}` + (mult > 1 ? `  x${mult}` : ''));
    if (bonus) setTimeout(() => popup('+50 EXAMEN', 'small'), 250);
    document.querySelectorAll('.ans')[lane].classList.add('ok');
    updateHud();
  } else {
    R.wrong++;
    R.combo = 0;
    R.missed.push({ id: q.id, mine: R.deal.lanes[lane] });
    R.deck.missed(q);
    sfx.wrong();
    buzz([80, 60, 80]);
    flash('bad');
    R.lives--;
    updateHud();
    openWrong(q, R.deal.lanes[lane]);
  }
  return ok;
}

function openWrong(q, mine) {
  game.setPaused(true);
  R.waitingWrong = true;
  $('wrongQ').textContent = q.pregunta;
  $('wrongMine').textContent = mine;
  $('wrongOk').textContent = q.opciones[0];
  $('wrongExp').innerHTML = '<b>Explicación</b>';
  $('wrongExp').appendChild(document.createTextNode(q.explicacion));
  $('wrongLives').textContent = R.lives > 0 ? '❤️'.repeat(R.lives) : '';
  $('btnWrongGo').textContent = R.lives > 0 ? 'Seguir' : 'Ver resultados';
  $('wrong').classList.remove('hidden');
}
$('btnWrongGo').addEventListener('click', () => {
  $('wrong').classList.add('hidden');
  R.waitingWrong = false;
  if (R.lives <= 0) { endGame(); return; }
  game.setPaused(false);
});

function loseLife() {
  if (R.lives <= 0) return;
  R.lives--;
  updateHud();
  if (R.lives <= 0 && !R.waitingWrong) setTimeout(endGame, 500);
}

// ---------- empezar / terminar ----------
function startGame(mode, modules = []) {
  unlockAudio();
  const deck = new Deck(mode, modules);
  if (!deck.size) return;
  Object.assign(R, {
    playing: true, mode, modules, deck, q: null, deal: null,
    lives: MAX_LIVES, score: 0, combo: 0, bestCombo: 0, right: 0, wrong: 0, coins: 0, missed: [], waitingWrong: false,
  });
  touchStreak();
  store.save();
  show(null);
  setPlayUI(true);
  $('qtext').textContent = '¡Preparate!';
  $('qchip').textContent = MODES[mode].name.toUpperCase();
  $('qchip').className = 'chip chip-poco';
  $('qtema').textContent = '';
  document.querySelectorAll('.ans-text').forEach((e) => (e.textContent = ''));
  updateHud();
  requestAnimationFrame(layoutViewport);
  game.start();
  if (store.data.totalGames < 3) {
    $('hint').classList.remove('hidden');
    setTimeout(() => $('hint').classList.add('hidden'), 4500);
  }
  try { if (matchMedia('(pointer: coarse)').matches && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); } catch (e) { /* no permitido */ }
}

function modeKey() {
  return R.mode === 'modulo' ? 'modulo:' + R.modules.slice().sort((a, b) => a - b).join('-') : R.mode;
}

function endGame() {
  if (!R.playing) return;
  R.playing = false;
  game.stop();
  setPlayUI(false);
  $('wrong').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('hint').classList.add('hidden');

  const d = store.data;
  const prevBest = d.best.overall;
  const key = modeKey();
  const prevMode = d.best.byMode[key] || 0;
  const isRecord = R.score > prevBest && R.score > 0;
  d.best.overall = Math.max(prevBest, R.score);
  d.best.byMode[key] = Math.max(prevMode, R.score);
  d.bestCombo = Math.max(d.bestCombo, R.bestCombo);
  d.totalGames++;
  d.history.push({ t: Date.now(), s: R.score, r: R.right, w: R.wrong, c: R.bestCombo, m: R.mode });
  d.history = d.history.slice(-20);
  store.save({ flush: true });

  $('finalScore').textContent = R.score.toLocaleString('es-AR');
  $('finalRight').textContent = R.right;
  $('finalWrong').textContent = R.wrong;
  $('finalCombo').textContent = R.bestCombo;
  $('newRecord').classList.toggle('hidden', !isRecord);
  $('finalBest').textContent = isRecord
    ? `Récord anterior: ${prevBest.toLocaleString('es-AR')}`
    : `Récord: ${d.best.overall.toLocaleString('es-AR')}` + (R.score > prevMode && R.mode !== 'normal' ? ' · ¡récord en este modo!' : '');
  const list = $('missedList');
  list.innerHTML = '';
  $('missedTitle').textContent = R.missed.length ? `Para repasar (${R.missed.length})` : 'Para repasar';
  if (!R.missed.length) list.innerHTML = '<p class="empty">¡No erraste ninguna! 🎉</p>';
  for (const m of R.missed) {
    const q = BY_ID.get(m.id);
    list.appendChild(missedItem(q, `Elegiste: ${m.mine}`));
  }
  show('over');
  $('over').scrollTop = 0;
  if (isRecord) { sfx.record(); confetti(); }
}

function missedItem(q, extra) {
  const el = document.createElement('div');
  el.className = 'mi-item';
  const a = document.createElement('div'); a.className = 'mq'; a.textContent = q.pregunta;
  const b = document.createElement('div'); b.className = 'ma'; b.textContent = q.opciones[0];
  el.append(a, b);
  if (extra) { const c = document.createElement('div'); c.className = 'mx'; c.textContent = extra; el.append(c); }
  return el;
}

// ---------- menú ----------
const MODE_ICONS = { normal: '🏃', modulo: '📚', tomadas: '⭐', repaso: '🔁', analice: '🔍' };
function renderMenu() {
  const d = store.data;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((EXAM - today) / 86400000);
  $('countdown').textContent = days > 1 ? `📅 Faltan ${days} días para el examen` : days === 1 ? '📅 ¡El examen es mañana!' : days === 0 ? '📅 ¡Hoy es el examen! Éxitos' : '🎓 ¡Examen rendido!';
  const st = currentStreak();
  $('streak').textContent = st > 0 ? `🔥 ${st} ${st === 1 ? 'día' : 'días'} seguidos` : '🔥 Jugá hoy y empezá tu racha';
  $('menuBest').textContent = d.best.overall.toLocaleString('es-AR');
  $('menuCombo').textContent = d.bestCombo;
  $('menuGames').textContent = d.totalGames;
  const box = $('modes');
  box.innerHTML = '';
  const nReview = reviewList().length;
  for (const [k, m] of Object.entries(MODES)) {
    const b = document.createElement('button');
    b.className = 'mode-btn' + (k === 'normal' ? ' main' : '');
    b.dataset.mode = k;
    let desc = m.desc;
    if (k === 'repaso') desc = nReview ? `${nReview} ${nReview === 1 ? 'pregunta' : 'preguntas'} para repasar` : 'Todavía no tenés errores para repasar';
    const best = k === 'modulo' ? 0 : d.best.byMode[k] || 0;
    b.innerHTML = `<span class="mi">${MODE_ICONS[k]}</span><span class="mt"><span class="mn"></span><span class="md"></span></span>${best ? `<span class="mb">🏆 ${best.toLocaleString('es-AR')}</span>` : ''}`;
    b.querySelector('.mn').textContent = m.name;
    b.querySelector('.md').textContent = desc;
    if (k === 'repaso' && !nReview) b.disabled = true;
    b.addEventListener('click', () => {
      unlockAudio();
      if (k === 'modulo') openModSel();
      else startGame(k);
    });
    box.appendChild(b);
  }
  renderMute();
  renderCloud();
}

function renderCloud() {
  const map = {
    ok: '☁️ Tu progreso se guarda en tu cuenta de Claude.',
    connecting: '☁️ Conectando con tu cuenta de Claude…',
    error: '💾 Guardado en este dispositivo (no se pudo conectar con tu cuenta; se reintenta al guardar).',
    none: '💾 Tu progreso se guarda en este dispositivo.',
  };
  $('cloud').textContent = map[store.cloud] || map.none;
}
store.onChange = () => {
  audio.muted = !!store.data.muted;
  if (!$('menu').classList.contains('hidden')) renderMenu();
  else renderCloud();
};

function renderMute() {
  const m = audio.muted;
  $('btnMute').textContent = m ? '🔇 Sin sonido' : '🔊 Sonido';
  $('btnMuteHud').textContent = m ? '🔇' : '🔊';
}
function toggleMute() {
  audio.muted = !audio.muted;
  store.data.muted = audio.muted;
  store.save();
  unlockAudio();
  renderMute();
}
$('btnMute').addEventListener('click', toggleMute);
$('btnMuteHud').addEventListener('click', toggleMute);

// ---------- elegir módulos ----------
const selMods = new Set();
function openModSel() {
  const g = $('modgrid');
  g.innerHTML = '';
  for (const [n, name] of Object.entries(MODULOS)) {
    const num = Number(n);
    const cnt = ALL.filter((q) => q.modulo === num).length;
    const b = document.createElement('button');
    b.className = selMods.has(num) ? 'on' : '';
    b.innerHTML = `<span class="num">${n}</span><span class="nm"></span><span class="cnt">${cnt} preg.</span>`;
    b.querySelector('.nm').textContent = name;
    b.addEventListener('click', () => {
      selMods.has(num) ? selMods.delete(num) : selMods.add(num);
      b.classList.toggle('on', selMods.has(num));
      $('btnModGo').disabled = !selMods.size;
    });
    g.appendChild(b);
  }
  $('btnModGo').disabled = !selMods.size;
  show('modsel');
}
$('btnModGo').addEventListener('click', () => startGame('modulo', [...selMods]));
$('btnModBack').addEventListener('click', () => { show('menu'); renderMenu(); });

// ---------- pausa ----------
$('btnPause').addEventListener('click', () => {
  if (!R.playing || R.waitingWrong) return;
  game.setPaused(true);
  $('pause').classList.remove('hidden');
});
$('btnResume').addEventListener('click', () => { $('pause').classList.add('hidden'); game.setPaused(false); });
$('btnQuit').addEventListener('click', () => { $('pause').classList.add('hidden'); endGame(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && R.playing && !R.waitingWrong && !game.S.paused) {
    game.setPaused(true);
    $('pause').classList.remove('hidden');
  }
});

// ---------- fin de partida ----------
$('btnAgain').addEventListener('click', () => startGame(R.mode, R.modules));
$('btnMenu').addEventListener('click', () => { show('menu'); renderMenu(); });

// ---------- estadísticas ----------
function renderStats() {
  const d = store.data;
  const hb = $('histBars');
  hb.innerHTML = '';
  const hist = d.history;
  if (!hist.length) hb.innerHTML = '<p class="empty" style="margin:auto">Jugá una partida para ver tu historial</p>';
  const max = Math.max(1, ...hist.map((h) => h.s));
  hist.forEach((h, i) => {
    const b = document.createElement('div');
    b.className = 'bar' + (i === hist.length - 1 ? ' last' : '');
    b.style.height = Math.max(3, (h.s / max) * 100) + '%';
    b.title = `${h.s} pts · ${h.r}✓ ${h.w}✗`;
    hb.appendChild(b);
  });
  if (hist.length) {
    const leg = document.createElement('div');
    leg.className = 'bars-legend';
    leg.innerHTML = `<span>Más vieja</span><span>Mejor: ${max.toLocaleString('es-AR')}</span><span>Última</span>`;
    hb.after(leg);
  }
  // por módulo
  const mb = $('modBars');
  mb.innerHTML = '';
  for (const [n, name] of Object.entries(MODULOS)) {
    let r = 0, w = 0;
    for (const q of ALL) if (q.modulo === Number(n)) { const e = d.q[q.id]; if (e) { r += e.r; w += e.w; } }
    const tot = r + w;
    const pct = tot ? Math.round((r / tot) * 100) : 0;
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<div class="lbl"><span></span><span>${tot ? pct + '% · ' + tot + ' resp.' : 'sin jugar'}</span></div><div class="track"><div class="fill" style="width:${pct}%;background:${pct >= 70 ? 'var(--acc)' : pct >= 40 ? '#ffd23f' : 'var(--bad)'}"></div></div>`;
    row.querySelector('.lbl span').textContent = `${n}. ${name}`;
    mb.appendChild(row);
  }
  // récords por modo
  const mbest = $('modeBest');
  mbest.innerHTML = '';
  const rows = [['General', d.best.overall], ['Mejor combo', d.bestCombo], ['Partidas jugadas', d.totalGames]];
  for (const [k, m] of Object.entries(MODES)) {
    if (k === 'modulo') {
      const keys = Object.keys(d.best.byMode).filter((x) => x.startsWith('modulo:'));
      for (const kk of keys) rows.push([`Módulos ${kk.slice(7).replace(/-/g, ', ')}`, d.best.byMode[kk]]);
    } else rows.push([m.name, d.best.byMode[k] || 0]);
  }
  for (const [label, val] of rows) {
    const r = document.createElement('div');
    r.className = 'row';
    r.innerHTML = '<span></span><b></b>';
    r.querySelector('span').textContent = label;
    r.querySelector('b').textContent = Number(val).toLocaleString('es-AR');
    mbest.appendChild(r);
  }
  // más erradas
  const tm = $('topMissed');
  tm.innerHTML = '';
  const worst = Object.entries(d.q)
    .filter(([, e]) => e.w > 0)
    .sort((a, b) => b[1].w - a[1].w || a[1].k - b[1].k)
    .slice(0, 10);
  if (!worst.length) tm.innerHTML = '<p class="empty">Todavía no erraste ninguna.</p>';
  for (const [id, e] of worst) {
    const q = BY_ID.get(Number(id));
    if (!q) continue;
    tm.appendChild(missedItem(q, `Errada ${e.w} ${e.w === 1 ? 'vez' : 'veces'} · acertada ${e.r}` + (e.k >= 3 ? ' · ✅ ya la dominás' : '')));
  }
}
$('btnStats').addEventListener('click', () => {
  document.querySelectorAll('.bars-legend').forEach((e) => e.remove());
  renderStats();
  show('stats');
  $('stats').scrollTop = 0;
});
$('btnStatsBack').addEventListener('click', () => { show('menu'); renderMenu(); });

// ---------- controles ----------
let touch = null;
const SWIPE = 28;
function isUI(t) { return t.closest && t.closest('button, .screen, .overlay'); }
window.addEventListener('touchstart', (e) => {
  if (!R.playing || isUI(e.target)) return;
  const t = e.changedTouches[0];
  touch = { x: t.clientX, y: t.clientY, used: false, id: t.identifier };
}, { passive: true });
window.addEventListener('touchmove', (e) => {
  if (!touch || touch.used) return;
  const t = [...e.changedTouches].find((x) => x.identifier === touch.id);
  if (!t) return;
  const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
  if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) { touch.used = true; game.moveLane(dx > 0 ? 1 : -1); sfx.lane(); }
  else if (dy < -SWIPE && Math.abs(dy) > Math.abs(dx)) { touch.used = true; game.jump(); }
}, { passive: true });
window.addEventListener('touchend', (e) => {
  if (!touch) return;
  const t = [...e.changedTouches].find((x) => x.identifier === touch.id);
  if (t && !touch.used) {
    const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      // toque: tercio izquierdo / centro / derecho
      const lane = Math.min(2, Math.floor((t.clientX / window.innerWidth) * 3));
      game.setLane(lane);
      sfx.lane();
    }
  }
  touch = null;
});
// mouse (compu): clic en tercios
window.addEventListener('mousedown', (e) => {
  if (!R.playing || isUI(e.target) || e.button !== 0) return;
  if (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) return;
  game.setLane(Math.min(2, Math.floor((e.clientX / window.innerWidth) * 3)));
});
window.addEventListener('keydown', (e) => {
  if (R.waitingWrong && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); $('btnWrongGo').click(); return; }
  if (!R.playing) return;
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { game.moveLane(-1); sfx.lane(); e.preventDefault(); }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { game.moveLane(1); sfx.lane(); e.preventDefault(); }
  else if (k === 'ArrowUp' || k === 'w' || k === 'W' || k === ' ') { game.jump(); e.preventDefault(); }
  else if (k === 'Escape' || k === 'p' || k === 'P') $('btnPause').click();
});

// ---------- temporizador de lectura en la tarjeta ----------
(function tick() {
  requestAnimationFrame(tick);
  if (!R.playing || !R.qTiming) return;
  const left = game.timeToPortal();
  const fill = $('qtimerFill');
  if (left == null) { fill.style.transform = 'scaleX(0)'; return; }
  const f = Math.max(0, Math.min(1, left / R.qTiming.T));
  fill.style.transform = `scaleX(${f})`;
  fill.style.background = f < 0.3 ? '#ff8a1f' : 'var(--acc)';
})();

// ---------- confeti ----------
function confetti() {
  const c = $('confetti');
  const ctx = c.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  ctx.scale(dpr, dpr);
  const colors = ['#0ddc62', '#ffd23f', '#2f7bff', '#ff8a1f', '#a14bff', '#ff4757', '#ffffff'];
  const P = Array.from({ length: 160 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 80, y: innerHeight * 0.3,
    vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 14 - 4,
    r: Math.random() * 6, s: 6 + Math.random() * 6, c: colors[Math.floor(Math.random() * colors.length)],
  }));
  let frames = 0;
  (function step() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of P) {
      p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += 0.2;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    }
    if (++frames < 200) requestAnimationFrame(step);
    else ctx.clearRect(0, 0, innerWidth, innerHeight);
  })();
}

// ---------- inicio ----------
audio.muted = !!store.data.muted;
renderMenu();
store.connectCloud();

// PWA (solo cuando está publicada como app; dentro de Claude no aplica)
try {
  if ('serviceWorker' in navigator && location.protocol === 'https:' && window.self === window.top) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
} catch (e) { /* no disponible */ }
