import './style.css';
import './pg/pg.css';
import { createGame, readSecondsFor } from './game.js';
import { ALL, RUNNER_QS, SUBJECTS, subject, Deck, dealOptions, chipFor, reviewList } from './questions.js';
import { store, ctx, sub, setSubject, SUBJECT_IDS, touchStreak, currentStreak, recordAnswer, resetDecks } from './storage.js';
import { initTheory, openTheory, theoryLink } from './theory/theory.js';
import { initExam } from './exam/exam.js';
import { audio, unlockAudio, sfx, buzz } from './audio.js';
import { initPreguntados } from './pg/preguntados.js';
import { $, fmtInt, confetti } from './ui.js';

const MAX_LIVES = 3;
const SCREENS = ['subjects', 'home', 'runmenu', 'modsel', 'settings', 'over', 'stats', 'review', 'pg', 'pgpick', 'pgq', 'examlist', 'exam'];

// ---------- estado de partida del Runner ----------
const R = {
  playing: false,
  mode: 'normal',
  modules: [],
  deck: null,
  q: null,
  deal: null,
  lives: MAX_LIVES,
  right: 0,
  wrong: 0,
  streak: 0,
  bestStreak: 0,
  missed: [],
  waitingWrong: false,
  qTiming: null,
};

let exam = null;

// ---------- navegación ----------
export function show(id) {
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
  game.setVisible(id === null || ['subjects', 'home', 'runmenu', 'modsel', 'settings', 'over', 'stats', 'review'].includes(id));
  const el = id && $(id);
  if (el) el.scrollTop = 0;
  if (id === 'subjects') renderSubjects();
  if (id === 'home') renderHome();
  if (id === 'runmenu') renderRunMenu();
  if (id === 'settings') renderSettings();
  if (id === 'stats') renderStats();
  if (id === 'review') renderReview();
  if (id !== 'exam' && exam) exam.pause();
}
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

// ---------- juego 3D ----------
const game = createGame($('scene'), {
  nextQuestion() {
    if (!R.playing) return null;
    const q = R.deck.next();
    if (!q) { endGame(); return null; }
    R.q = q;
    R.deal = dealOptions(q);
    showQuestion(q, R.deal);
    const text = q.pregunta + (q.palabras ? q.palabras.join(' ') : '') + R.deal.lanes.join('');
    return { ...R.deal, readSeconds: readSecondsFor(text, store.data.readFactor || 1) };
  },
  questionShown(info, t) { R.qTiming = t; },
  portal(lane) { return answer(lane); },
  laneChanged(l) { markLane(l); },
});
window.__game = game;
window.__run = R;
window.__qs = ALL;
window.__runnerQs = RUNNER_QS;
window.__deal = dealOptions;
window.__store = store;
window.__subjects = SUBJECTS;
window.__readSeconds = readSecondsFor;

function setPlayUI(on) {
  for (const s of ['hud', 'qcard', 'answers']) $(s).classList.toggle('hidden', !on);
}

function renderLives() {
  let h = '';
  for (let i = 0; i < MAX_LIVES; i++) h += `<span class="${i < R.lives ? '' : 'off'}">❤️</span>`;
  $('lives').innerHTML = h;
}
function updateHud() {
  $('score').textContent = R.right;
  const c = $('combo');
  c.textContent = '🔥 ' + R.streak;
  c.classList.toggle('hot', R.streak >= 3);
  renderLives();
}

function showQuestion(q, deal) {
  const chip = chipFor(q);
  const chipEl = $('qchip');
  chipEl.textContent = chip.text;
  chipEl.className = 'chip ' + chip.cls;
  $('qtema').textContent = `${subject().group} ${q.modulo} · ${q.tema}`;
  $('qtext').textContent = q.pregunta;
  showWords(q.palabras);
  $('qleft').textContent = `${subject().modes[R.mode].name}: ${R.deck.left} sin ver`;
  const card = $('qcard');
  card.classList.remove('enter'); void card.offsetWidth; card.classList.add('enter');
  document.querySelectorAll('.ans').forEach((el, i) => {
    el.classList.remove('ok');
    el.querySelector('.ans-text').textContent = deal.lanes[i];
  });
  markLane(game.S.lane);
  requestAnimationFrame(layoutViewport);
}

// palabras desordenadas (preguntas de "ordenar")
function showWords(palabras) {
  const w = $('qwords');
  w.innerHTML = '';
  w.classList.toggle('hidden', !palabras);
  for (const p of palabras || []) { const s = document.createElement('span'); s.textContent = p; w.appendChild(s); }
}

function markLane(l) {
  document.querySelectorAll('.ans').forEach((el, i) => el.classList.toggle('cur', i === l));
}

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
    R.streak++;
    R.bestStreak = Math.max(R.bestStreak, R.streak);
    R.deck.answered(q);
    sfx.correct();
    flash('good');
    popup(R.streak >= 3 ? `¡Bien! 🔥 ${R.streak} seguidas` : '¡Bien!');
    document.querySelectorAll('.ans')[lane].classList.add('ok');
    updateHud();
  } else {
    R.wrong++;
    R.streak = 0;
    R.missed.push({ id: q.id, mine: R.deal.lanes[lane] });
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
  if (ctx.subject === 'ingles') $('wrongExp').appendChild(theoryLink(q.tema, q.modulo));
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

// ---------- empezar / terminar ----------
function startGame(mode, modules = []) {
  unlockAudio();
  const deck = new Deck(mode, modules);
  if (!deck.size) return;
  Object.assign(R, {
    playing: true, mode, modules, deck, q: null, deal: null, qTiming: null,
    lives: MAX_LIVES, right: 0, wrong: 0, streak: 0, bestStreak: 0, missed: [], waitingWrong: false,
  });
  touchStreak();
  store.save();
  show(null);
  game.setVisible(true);
  setPlayUI(true);
  $('qtext').textContent = '¡Preparate!';
  showWords(null);
  $('qchip').textContent = subject().modes[mode].name.toUpperCase();
  $('qchip').className = 'chip chip-poco';
  $('qtema').textContent = '';
  $('qleft').textContent = '';
  document.querySelectorAll('.ans-text').forEach((e) => (e.textContent = ''));
  updateHud();
  requestAnimationFrame(layoutViewport);
  game.start();
  if (sub().totalGames < 3) {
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

  const d = sub(), rn = d.runner;
  const prevHits = rn.bestHits, prevStreak = rn.bestStreak;
  const key = modeKey();
  const prevMode = rn.byMode[key] || { hits: 0, streak: 0 };
  const recHits = R.right > prevHits;
  const recStreak = R.bestStreak > prevStreak;
  rn.bestHits = Math.max(prevHits, R.right);
  rn.bestStreak = Math.max(prevStreak, R.bestStreak);
  rn.byMode[key] = { hits: Math.max(prevMode.hits, R.right), streak: Math.max(prevMode.streak, R.bestStreak) };
  d.totalGames++;
  d.history.push({ t: Date.now(), h: R.right, w: R.wrong, st: R.bestStreak, m: R.mode });
  d.history = d.history.slice(-20);
  store.save({ flush: true });

  const total = R.right + R.wrong;
  $('finalScore').textContent = R.right;
  $('finalPct').textContent = total ? `${Math.round((R.right / total) * 100)}% de aciertos` : '';
  $('finalWrong').textContent = R.wrong;
  $('finalCombo').textContent = R.bestStreak;
  $('finalTotal').textContent = total;
  const isRecord = recHits || recStreak;
  $('newRecord').classList.toggle('hidden', !isRecord);
  $('newRecord').textContent = recHits && recStreak ? '¡NUEVOS RÉCORDS!' : '¡NUEVO RÉCORD!';
  const parts = [];
  parts.push(recHits ? `Más aciertos: ${R.right} (antes ${prevHits})` : `Récord de aciertos: ${rn.bestHits}`);
  parts.push(recStreak ? `Mejor racha: ${R.bestStreak} (antes ${prevStreak})` : `Mejor racha: ${rn.bestStreak}`);
  $('finalBest').textContent = parts.join(' · ');
  const list = $('missedList');
  list.innerHTML = '';
  $('missedTitle').textContent = R.missed.length ? `Para repasar (${R.missed.length})` : 'Para repasar';
  if (!R.missed.length) list.innerHTML = '<p class="empty">¡No erraste ninguna! 🎉</p>';
  for (const m of R.missed) list.appendChild(missedItem(subject().byId.get(m.id), `Elegiste: ${m.mine}`));
  show('over');
  if (isRecord) { sfx.record(); confetti(); }
}

export function missedItem(q, extra, answerText) {
  const el = document.createElement('div');
  el.className = 'mi-item';
  const a = document.createElement('div'); a.className = 'mq'; a.textContent = q.pregunta || q.enunciado;
  const b = document.createElement('div'); b.className = 'ma'; b.textContent = answerText || q.opciones[0];
  el.append(a, b);
  if (extra) { const c = document.createElement('div'); c.className = 'mx'; c.textContent = extra; el.append(c); }
  return el;
}

// ---------- materias ----------
function examDays(id) {
  const [y, m, d] = String(store.data.exams[id] || '').split('-').map(Number);
  if (!y) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d) - today) / 86400000);
}
function countdownText(id) {
  const days = examDays(id);
  if (days == null) return '📅 Poné la fecha del examen en Ajustes';
  return days > 1 ? `📅 Faltan ${days} días para el examen` : days === 1 ? '📅 ¡El examen es mañana!' : days === 0 ? '📅 ¡Hoy es el examen! Éxitos' : '🎓 ¡Examen rendido!';
}
// errores pendientes de una materia (Runner y Preguntados, sin contar dos veces)
function pendingCount(id) {
  return new Set([...reviewList(id).map((q) => q.id), ...pg.reviewIds(id)]).size;
}
function renderSubjects() {
  for (const id of SUBJECT_IDS) {
    $('subjExam-' + id).textContent = countdownText(id);
    const st = currentStreak(id), n = pendingCount(id);
    $('subjStat-' + id).textContent = [st ? `🔥 ${st} ${st === 1 ? 'día' : 'días'}` : 'Sin racha', n ? `${n} para repasar` : 'sin errores pendientes'].join(' · ');
  }
  const total = SUBJECT_IDS.reduce((t, id) => t + pendingCount(id), 0);
  $('mixInfo').textContent = total ? `Las dos materias juntas · ${total} errores pendientes` : 'Preguntas de las dos materias juntas';
  renderCloud();
}
function chooseSubject(id) {
  setSubject(id);
  pg.reset();
  show('home');
}
document.querySelectorAll('[data-subj]').forEach((b) => b.addEventListener('click', () => { unlockAudio(); chooseSubject(b.dataset.subj); }));
$('goMix').addEventListener('click', () => { unlockAudio(); pg.reset(); pg.openMix(); });

// ---------- inicio de la materia ----------
function renderHome() {
  const m = subject(), d = sub();
  $('homeLogo').textContent = m.icon;
  $('homeTitle').textContent = m.name;
  $('countdown').textContent = countdownText(m.id);
  const st = currentStreak();
  $('streak').textContent = st > 0 ? `🔥 ${st} ${st === 1 ? 'día' : 'días'} seguidos` : '🔥 Jugá hoy y empezá tu racha';
  $('homeRunnerStat').textContent = d.totalGames ? `Récord: ${d.runner.bestHits} aciertos · racha ${d.runner.bestStreak}` : 'Todavía no jugaste';
  $('pgDesc').textContent = m.pgDesc;
  $('enExtra').classList.toggle('hidden', m.id !== 'ingles');
  const medals = pg.medalCount();
  $('homePgStat').textContent = d.pg.answered ? `${d.pg.answered} respuestas · ${medals} 🏅` : 'Todavía no jugaste';
  const n = pendingCount(m.id);
  $('homeReview').textContent = n ? `${n} para repasar` : 'No tenés errores pendientes';
  $('goReview').disabled = !n;
  renderCloud();
}
$('goRunner').addEventListener('click', () => { unlockAudio(); show('runmenu'); });
$('goPg').addEventListener('click', () => { unlockAudio(); pg.newSession(); pg.open(); });
$('goTheory').addEventListener('click', () => openTheory());
$('goExam').addEventListener('click', () => exam.openList());
$('goReview').addEventListener('click', () => show('review'));
$('btnStats').addEventListener('click', () => show('stats'));

let settingsFrom = 'subjects';
const openSettings = (from) => { settingsFrom = from; show('settings'); };
$('btnSettings').addEventListener('click', () => openSettings('home'));
$('btnSettingsTop').addEventListener('click', () => openSettings('subjects'));
$('setBack').addEventListener('click', () => show(settingsFrom));

function renderReview() {
  const a = reviewList().length, b = pg.reviewCount();
  $('revRunnerN').textContent = a ? `${a} ${a === 1 ? 'pregunta' : 'preguntas'}` : 'Nada para repasar';
  const detail = ctx.subject === 'conta' ? ' (asientos, cálculos, teoría…)' : '';
  $('revPgN').textContent = b ? `${b} ${b === 1 ? 'ítem' : 'ítems'}${detail}` : 'Nada para repasar';
  $('revRunner').disabled = !a;
  $('revPg').disabled = !b;
}
$('revRunner').addEventListener('click', () => startGame('repaso'));
$('revPg').addEventListener('click', () => pg.openReview());

// ---------- menú del Runner ----------
const MODE_ICONS = { normal: '🏃', modulo: '📚', tomadas: '⭐', repaso: '🔁', analice: '🔍' };
function renderRunMenu() {
  const d = sub();
  $('menuBest').textContent = d.runner.bestHits;
  $('menuCombo').textContent = d.runner.bestStreak;
  $('menuGames').textContent = d.totalGames;
  const box = $('modes');
  box.innerHTML = '';
  const nReview = reviewList().length;
  for (const [k, m] of Object.entries(subject().modes)) {
    const b = document.createElement('button');
    b.className = 'mode-btn' + (k === 'normal' ? ' main' : '');
    b.dataset.mode = k;
    let desc = m.desc;
    if (k === 'repaso') desc = nReview ? `${nReview} ${nReview === 1 ? 'pregunta' : 'preguntas'} para repasar` : 'Todavía no tenés errores para repasar';
    const best = k === 'modulo' ? null : d.runner.byMode[k];
    b.innerHTML = `<span class="mi">${MODE_ICONS[k]}</span><span class="mt"><span class="mn"></span><span class="md"></span></span>${best && best.hits ? `<span class="mb">🏆 ${best.hits}</span>` : ''}`;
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
}

function renderCloud() {
  const map = {
    ok: '☁️ Tu progreso se guarda en tu cuenta de Claude.',
    connecting: '☁️ Conectando con tu cuenta de Claude…',
    error: '💾 Guardado en este dispositivo (no se pudo conectar con tu cuenta; se reintenta al guardar).',
    none: '💾 Tu progreso se guarda en este dispositivo.',
  };
  $('cloud').textContent = $('cloudTop').textContent = map[store.cloud] || map.none;
}
store.listeners.push(() => {
  audio.muted = !!store.data.muted;
  renderMute();
  if (!$('subjects').classList.contains('hidden')) renderSubjects();
  else if (!$('home').classList.contains('hidden')) renderHome();
  else renderCloud();
});

// ---------- sonido ----------
function renderMute() {
  const m = audio.muted;
  $('btnMute').textContent = m ? '🔇 Sin sonido (tocá para activar)' : '🔊 Sonido activado';
  $('btnMuteHud').textContent = m ? '🔇' : '🔊';
  $('pgMute').textContent = m ? '🔇' : '🔊';
}
export function toggleMute() {
  audio.muted = !audio.muted;
  store.data.muted = audio.muted;
  store.save();
  unlockAudio();
  renderMute();
}
$('btnMute').addEventListener('click', toggleMute);
$('btnMuteHud').addEventListener('click', toggleMute);
$('pgMute').addEventListener('click', toggleMute);

// ---------- ajustes ----------
function renderSettings() {
  const f = store.data.readFactor || 1;
  document.querySelectorAll('#readFactor button').forEach((b) => b.classList.toggle('on', Number(b.dataset.f) === f));
  const len = (q) => (q.pregunta + q.opciones.join('')).length;
  const sorted = subject().runner.slice().sort((x, y) => len(x) - len(y));
  const short = sorted[0], long = sorted[sorted.length - 1];
  const sec = (q) => Math.round(readSecondsFor(q.pregunta + q.opciones.join(''), f));
  for (const id of SUBJECT_IDS) $('exam-' + id).value = store.data.exams[id] || '';
  $('deckMsg').textContent = '';
  $('readExample').textContent = `Con ×${String(f).replace('.', ',')}: una pregunta corta te da ${sec(short)} s y una larga, ${sec(long)} s.`;
  renderMute();
}
document.querySelectorAll('#readFactor button').forEach((b) => b.addEventListener('click', () => {
  store.data.readFactor = Number(b.dataset.f);
  store.save();
  renderSettings();
}));

for (const id of SUBJECT_IDS) {
  $('exam-' + id).addEventListener('change', (e) => {
    store.data.exams[id] = e.target.value;
    store.save();
  });
}

$('btnResetDeck').addEventListener('click', () => {
  resetDecks('ingles');
  pg.reset();
  $('deckMsg').textContent = '✔ Listo: el mazo de Inglés empieza de nuevo. Tus estadísticas quedan igual.';
});

// ---------- elegir módulos / unidades ----------
const selBySubject = { conta: new Set(), ingles: new Set() };
let selMods = selBySubject.conta;
function openModSel() {
  const m = subject();
  selMods = selBySubject[m.id];
  $('modTitle').textContent = m.id === 'conta' ? 'Elegí los módulos' : 'Elegí las unidades';
  const g = $('modgrid');
  g.innerHTML = '';
  for (const [n, name] of Object.entries(m.groups)) {
    const num = Number(n);
    const cnt = m.runner.filter((q) => q.modulo === num).length;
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

$('btnAgain').addEventListener('click', () => startGame(R.mode, R.modules));
$('btnMenu').addEventListener('click', () => show('runmenu'));

// ---------- estadísticas ----------
function renderStats() {
  const m = subject(), d = sub(), rn = d.runner;
  const hb = $('histBars');
  hb.innerHTML = '';
  const hist = d.history;
  const max = Math.max(1, ...hist.map((h) => h.h));
  if (!hist.length) hb.innerHTML = '<p class="empty" style="margin:auto">Jugá una partida del Runner para ver tu historial</p>';
  hist.forEach((h, i) => {
    const b = document.createElement('div');
    b.className = 'bar' + (i === hist.length - 1 ? ' last' : '');
    b.style.height = Math.max(3, (h.h / max) * 100) + '%';
    const lbl = document.createElement('span'); lbl.textContent = h.h; b.appendChild(lbl);
    hb.appendChild(b);
  });
  $('histLegend').innerHTML = hist.length ? '<span>Más vieja</span><span>Última</span>' : '';

  const mbest = $('modeBest');
  mbest.innerHTML = '';
  const rows = [
    ['Runner · más aciertos en una partida', rn.bestHits],
    ['Runner · mejor racha', rn.bestStreak],
    ['Runner · partidas jugadas', d.totalGames],
    ['Preguntados · respuestas', d.pg.answered],
    ['Preguntados · medallas', pg.medalCount() + ' de ' + pg.CATS.length],
  ];
  for (const [k, md] of Object.entries(m.modes)) {
    if (k === 'modulo') {
      for (const kk of Object.keys(rn.byMode).filter((x) => x.startsWith('modulo:'))) rows.push([`${m.group} ${kk.slice(7).replace(/-/g, ', ')}`, rn.byMode[kk].hits + ' aciertos']);
    } else if (rn.byMode[k]) rows.push([md.name, rn.byMode[k].hits + ' aciertos']);
  }
  if (rn.legacyBest) rows.push(['Récord de puntos (versión anterior)', fmtInt(rn.legacyBest)]);
  for (const [label, val] of rows) {
    const r = document.createElement('div');
    r.className = 'row';
    r.innerHTML = '<span></span><b></b>';
    r.querySelector('span').textContent = label;
    r.querySelector('b').textContent = typeof val === 'number' ? fmtInt(val) : val;
    mbest.appendChild(r);
  }

  const pgb = $('pgBars');
  pgb.innerHTML = '';
  for (const c of pg.CATS) {
    const st = pg.catState(c.id);
    const pct = st.recent.length ? Math.round((st.recent.reduce((a, b) => a + b, 0) / st.recent.length) * 100) : 0;
    pgb.appendChild(barRow(`${c.icon} ${c.name}${st.medal ? ' 🏅' : ''}`, st.recent.length ? `${pct}% · ${st.total} resp.` : 'sin jugar', pct));
  }

  // por módulo (Contabilidad, en orden) o por unidad y tema (Inglés, de peor a mejor)
  const english = m.id === 'ingles';
  const tally = (list) => {
    let r = 0, w = 0;
    for (const q of list) { const e = d.q[q.id]; if (e) { r += e.r; w += e.w; } }
    return { r, w, tot: r + w, pct: r + w ? Math.round((r / (r + w)) * 100) : 0 };
  };
  const worstFirst = (a, b) => (a.tot ? 0 : 1) - (b.tot ? 0 : 1) || a.pct - b.pct || b.w - a.w;
  const info = (t) => (t.tot ? `${t.pct}% · ✔ ${t.r} · ✘ ${t.w}` : 'sin jugar');

  $('groupTitle').textContent = english ? 'Por unidad · de peor a mejor' : 'Aciertos por módulo (preguntas)';
  const mb = $('modBars');
  mb.innerHTML = '';
  const groups = Object.entries(m.groups).map(([n, name]) => ({ n, name, ...tally(m.all.filter((q) => q.modulo === Number(n))) }));
  if (english) groups.sort(worstFirst);
  for (const g of groups) mb.appendChild(barRow(`${english ? 'Unit ' : ''}${g.n}. ${g.name}`, info(g), g.pct));

  $('themeSec').classList.toggle('hidden', !english);
  const th = $('themeBars');
  th.innerHTML = '';
  if (english) {
    const temas = [...new Set(m.all.map((q) => q.tema))].map((tema) => ({ tema, ...tally(m.all.filter((q) => q.tema === tema)) }));
    temas.sort(worstFirst);
    for (const t of temas) {
      const row = barRow(t.tema, info(t), t.pct);
      const b = document.createElement('button');
      b.className = 'btn btn-light small practice';
      b.dataset.tema = t.tema;
      b.textContent = 'Practicar este tema';
      b.addEventListener('click', () => { unlockAudio(); pg.openTema(t.tema); });
      row.appendChild(b);
      th.appendChild(row);
    }
  }

  const tm = $('topMissed');
  tm.innerHTML = '';
  const worst = [
    ...Object.entries(d.q).map(([id, e]) => ({ id: Number(id), e })),
    ...Object.entries(d.pg.items).map(([id, e]) => ({ id, e })),
  ].filter((x) => x.e.w > 0).sort((a, b) => b.e.w - a.e.w || a.e.k - b.e.k).slice(0, 10);
  if (!worst.length) tm.innerHTML = '<p class="empty">Todavía no erraste ninguna.</p>';
  for (const { id, e } of worst) {
    const extra = `Errada ${e.w} ${e.w === 1 ? 'vez' : 'veces'} · acertada ${e.r}` + (e.k >= 3 ? ' · ✅ ya la dominás' : '');
    if (typeof id === 'number') { const q = m.byId.get(id); if (q) tm.appendChild(missedItem(q, extra)); }
    else { const it = pg.describe(id); if (it) tm.appendChild(missedItem({ pregunta: it.q }, extra, it.a)); }
  }
}
function barRow(label, right, pct) {
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = `<div class="lbl"><span></span><span></span></div><div class="track"><div class="fill" style="width:${pct}%;background:${pct >= 70 ? 'var(--acc)' : pct >= 40 ? '#ffd23f' : 'var(--bad)'}"></div></div>`;
  const sp = row.querySelectorAll('.lbl span');
  sp[0].textContent = label; sp[1].textContent = right;
  return row;
}

// ---------- controles del Runner ----------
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
}, { passive: true });
window.addEventListener('touchend', (e) => {
  if (!touch) return;
  const t = [...e.changedTouches].find((x) => x.identifier === touch.id);
  if (t && !touch.used) {
    const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      game.setLane(Math.min(2, Math.floor((t.clientX / window.innerWidth) * 3)));
      sfx.lane();
    }
  }
  touch = null;
});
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
  else if (k === 'Escape' || k === 'p' || k === 'P') $('btnPause').click();
});

// ---------- barra de tiempo de lectura ----------
(function tick() {
  requestAnimationFrame(tick);
  if (!R.playing || !R.qTiming) return;
  const left = game.timeToPortal();
  const fill = $('qtimerFill');
  if (left == null) { fill.style.transform = 'scaleX(0)'; return; }
  const f = Math.max(0, Math.min(1, left / R.qTiming.T));
  fill.style.transform = `scaleX(${f})`;
  fill.style.background = f < 0.25 ? '#ff8a1f' : 'var(--acc)';
})();

// ---------- Preguntados ----------
const pg = initPreguntados({ show, missedItem });
window.__pg = pg;

// ---------- teoría y examen modelo (Inglés) ----------
initTheory();
exam = initExam({ show });
window.__exam = exam;

// ---------- inicio ----------
audio.muted = !!store.data.muted;
show('subjects');
store.connectCloud();

try {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && window.self === window.top) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
} catch (e) { /* no disponible */ }
