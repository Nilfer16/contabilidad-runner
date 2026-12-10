// 🎡 Preguntados: ruleta + 7 categorías. Sin vidas: siempre se muestra la respuesta y la explicación.
import { BANKS, ASIENTOS, NATS, VARIACIONES, CLASIFS } from './items.js';
import { checkWritten } from './texto.js';
import { buildCatalog, gradeEntry, sameSet } from './match.js';
import { evaluate, parseAmount } from './calc.js';
import { store, ctx, sub, setSubject, recordAnswer, recordItem, needsReview, touchStreak, deckOf } from '../storage.js';
import { drawFromDeck, deckLeft, deckKey } from '../deck.js';
import { theoryLink } from '../theory/theory.js';
import { SUBJECTS } from '../questions.js';
import { audio, sfx, buzz, unlockAudio } from '../audio.js';
import { $, el, fmtNum, confetti } from '../ui.js';

const CATALOG = buildCatalog(ASIENTOS);
const RECENT_N = 10;

// ---------- regla de la ruleta: nunca más de 2 veces seguidas la misma categoría ----------
export function nextCat(history, rnd = Math.random, cats = BANKS[ctx.subject].CATS) {
  const n = history.length;
  const banned = n >= 2 && history[n - 1] === history[n - 2] ? history[n - 1] : null;
  const opts = cats.map((c) => c.id).filter((id) => id !== banned);
  return opts[Math.floor(rnd() * opts.length)];
}

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmtMoney = (n) => '$ ' + fmtNum(n);
const sideName = (l) => (l === 'D' ? 'Debe' : 'Haber');

export function initPreguntados({ show, missedItem }) {
  const hist = { conta: [], ingles: [] };
  const B = () => BANKS[ctx.subject];
  const catOf = (it) => BANKS[it.subj].CAT_BY_ID[it.cat];
  const S = {
    get spinHist() { return hist[ctx.subject]; },        // categorías que salieron en la ruleta
    set spinHist(v) { hist[ctx.subject] = v; },
    mode: 'wheel',       // wheel | cat | review | tema | mix
    tema: null,
    cat: null,
    item: null,
    session: new Set(),  // lo que ya salió en esta partida (materia:id)
    spinning: false,
    angle: 0,
    queue: [],           // repaso, práctica de un tema y repaso mixto
  };

  // ---------- estado por categoría ----------
  function catData(cat, subject) {
    const c = sub(subject).pg.cats;
    if (!c[cat]) c[cat] = { recent: [], k: 0, medal: false, right: 0, total: 0 };
    return c[cat];
  }
  function catState(cat, subject) {
    const d = catData(cat, subject);
    const pct = d.recent.length ? Math.round((100 * d.recent.reduce((s, x) => s + x, 0)) / d.recent.length) : 0;
    return { recent: d.recent.slice(), medal: !!d.medal, total: d.total, right: d.right, pct, k: d.k };
  }
  function medalCount(subject = ctx.subject) { return BANKS[subject].CATS.filter((c) => catData(c.id, subject).medal).length; }

  // ítems que vuelven: los errados hasta acertarlos 3 veces seguidas (sin repetir los de dos categorías)
  const tracked = (it) => !it.untracked;
  function reviewItems(subject = ctx.subject) {
    return [...BANKS[subject].ITEM_BY_ID.values()].filter((it) => tracked(it) && needsReview(it.id, subject));
  }
  function reviewIds(subject = ctx.subject) { return reviewItems(subject).map((it) => it.id); }
  function reviewCount(subject = ctx.subject) { return reviewItems(subject).length; }

  function record(it, ok) {
    if (typeof it.id === 'number') recordAnswer(it.id, ok, it.subj); else recordItem(it.id, ok, it.subj);
  }
  function recordCat(cat, ok, subject) {
    const d = catData(cat, subject);
    d.recent.push(ok ? 1 : 0);
    if (d.recent.length > RECENT_N) d.recent = d.recent.slice(-RECENT_N);
    d.total++; if (ok) d.right++;
    d.k = ok ? d.k + 1 : 0;
    let newMedal = false;
    if (d.k >= 3 && !d.medal) { d.medal = true; newMedal = true; }
    const pgd = sub(subject).pg;
    pgd.answered = (pgd.answered || 0) + 1;
    touchStreak(subject);
    store.save();
    return newMedal;
  }

  // ---------- mazos ----------
  // un mazo por pool: categoría, tema o repaso mixto
  const poolIds = (subject, filter) => [...BANKS[subject].ITEM_BY_ID.values()].filter(filter).map((it) => String(it.id));
  function draw(subject, name, items) {
    const byId = new Map(items.map((it) => [String(it.id), it]));
    const seenNow = new Set([...S.session].filter((k) => k.startsWith(subject + ':')).map((k) => k.slice(subject.length + 1)));
    const id = drawFromDeck(deckOf(name, subject), [...byId.keys()], {
      failed: (i) => tracked(byId.get(i)) && needsReview(byId.get(i).id, subject),
      weight: (i) => (byId.get(i).prioridad === 'tomada' ? 1.4 : 1),
      session: seenNow,
    });
    store.save();
    return byId.get(id);
  }
  const temaItems = (tema) => [...BANKS.ingles.ITEM_BY_ID.values()].filter((it) => it.temaName === tema);
  // texto "Paraphrasing: 34 sin ver"
  function leftText(it) {
    if (S.mode === 'tema') return `${S.tema}: ${deckLeft(deckOf(deckKey('pg', 'tema', S.tema), 'ingles'), temaItems(S.tema).map((x) => x.id))} sin ver`;
    if (S.mode !== 'wheel' && S.mode !== 'cat') return null;
    const ids = BANKS[it.subj].itemsOf(it.cat).map((x) => x.id);
    return `${catOf(it).name}: ${deckLeft(deckOf(deckKey('pg', 'cat', it.cat), it.subj), ids)} sin ver`;
  }
  function newSession() { S.session = new Set(); }

  // ---------- ruleta ----------
  const wheel = $('wheel');
  const wctx = wheel.getContext('2d');
  const seg = () => (Math.PI * 2) / B().CATS.length;
  function drawWheel() {
    const CATS = B().CATS, SEG = seg();
    const W = wheel.width, R = W / 2 - 8;
    wctx.clearRect(0, 0, W, W);
    wctx.save();
    wctx.translate(W / 2, W / 2);
    wctx.rotate(S.angle - Math.PI / 2);
    CATS.forEach((c, i) => {
      wctx.beginPath();
      wctx.moveTo(0, 0);
      wctx.arc(0, 0, R, i * SEG, (i + 1) * SEG);
      wctx.closePath();
      wctx.fillStyle = c.color;
      wctx.fill();
      wctx.lineWidth = 6; wctx.strokeStyle = '#0b1720'; wctx.stroke();
      wctx.save();
      wctx.rotate((i + 0.5) * SEG);
      wctx.textAlign = 'center'; wctx.textBaseline = 'middle';
      wctx.font = '64px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
      wctx.translate(R * 0.68, 0);
      wctx.rotate(Math.PI / 2);
      wctx.fillText(c.icon, 0, 0);
      wctx.restore();
    });
    wctx.beginPath(); wctx.arc(0, 0, R, 0, Math.PI * 2); wctx.lineWidth = 10; wctx.strokeStyle = '#fff'; wctx.stroke();
    wctx.restore();
  }
  // índice de la categoría bajo el puntero (arriba)
  function catUnderPointer(angle) {
    const t = ((-angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return Math.floor(t / seg()) % B().CATS.length;
  }

  function spin() {
    if (S.spinning) return;
    unlockAudio();
    const CATS = B().CATS, SEG = seg();
    const target = nextCat(S.spinHist);
    const idx = CATS.findIndex((c) => c.id === target);
    const theta = (idx + 0.2 + Math.random() * 0.6) * SEG;      // dentro del gajo, lejos de los bordes
    const TAU = Math.PI * 2;
    const base = ((-theta - S.angle) % TAU + TAU) % TAU;
    const total = base + TAU * (4 + Math.floor(Math.random() * 2));
    const from = S.angle, dur = 3200, t0 = performance.now();
    let lastSeg = catUnderPointer(from);
    S.spinning = true;
    $('wheelResult').textContent = 'Girando…';
    $('btnSpin').disabled = true; $('btnPickCat').disabled = true;
    (function frame(now) {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      S.angle = from + total * e;
      drawWheel();
      const sgi = catUnderPointer(S.angle);
      if (sgi !== lastSeg) { lastSeg = sgi; sfx.tick(); }
      if (p < 1) { requestAnimationFrame(frame); return; }
      S.angle %= TAU;
      S.spinning = false;
      const got = CATS[catUnderPointer(S.angle)];
      S.spinHist.push(got.id);
      if (S.spinHist.length > 20) S.spinHist.shift();
      sfx.land(); buzz(30);
      const r = $('wheelResult');
      r.textContent = `${got.icon} ${got.name}`;
      r.style.color = got.color;
      setTimeout(() => {
        $('btnSpin').disabled = false; $('btnPickCat').disabled = false;
        S.mode = 'wheel';
        startCat(got.id);
      }, 750);
    })(t0);
  }
  $('btnSpin').addEventListener('click', spin);
  $('wheelHub').addEventListener('click', spin);
  wheel.addEventListener('click', spin);
  $('btnPickCat').addEventListener('click', () => { renderPick(); show('pgpick'); });

  function catRow(c, onClick) {
    const st = catState(c.id);
    const b = el('button', 'pg-cat');
    b.style.setProperty('--cc', c.color);
    b.innerHTML = '<span class="pc-icon"></span><span class="pc-body"><span class="pc-name"></span><span class="pc-track"><span class="pc-fill"></span></span><span class="pc-sub"></span></span><span class="pc-medal"></span>';
    b.querySelector('.pc-icon').textContent = c.icon;
    b.querySelector('.pc-name').textContent = c.name;
    b.querySelector('.pc-fill').style.width = st.pct + '%';
    const n = B().itemsOf(c.id).length;
    b.querySelector('.pc-sub').textContent = st.total ? `Dominio ${st.pct}% (últimas ${st.recent.length}) · ${n} ítems` : `${n} ítems · sin jugar`;
    b.querySelector('.pc-medal').textContent = st.medal ? '🏅' : '';
    if (onClick) b.addEventListener('click', onClick); else b.tabIndex = -1;
    return b;
  }
  function renderWheelScreen() {
    const box = $('pgCats');
    box.innerHTML = '';
    for (const c of B().CATS) box.appendChild(catRow(c, null));
    $('pgMute').textContent = audio.muted ? '🔇' : '🔊';
    drawWheel();
  }
  function renderPick() {
    const box = $('pgPickList');
    box.innerHTML = '';
    for (const c of B().CATS) box.appendChild(catRow(c, () => { S.mode = 'cat'; startCat(c.id); }));
  }

  function open() {
    S.mode = 'wheel';
    renderWheelScreen();
    const r = $('wheelResult');
    r.textContent = 'Tocá la ruleta para girar'; r.style.color = '';
    show('pg');
  }
  function openReview() {
    S.mode = 'review';
    S.queue = shuffle(reviewItems());
    nextQueued();
  }
  // practicar un solo tema de Inglés (desde Estadísticas): con su propio mazo
  function openTema(tema) {
    setSubject('ingles');
    S.mode = 'tema';
    S.tema = tema;
    newSession();
    S.queue = temaItems(tema).map(() => ({ subj: 'ingles', temaName: tema, draw: 'tema' }));
    nextQueued();
  }
  // repaso mixto: 20 preguntas de las dos materias, primero lo que está pendiente
  const MIX_N = 20;
  function openMix() {
    S.mode = 'mix';
    const pend = { conta: shuffle(reviewItems('conta')), ingles: shuffle(reviewItems('ingles')) };
    S.queue = shuffle(Array.from({ length: MIX_N }, (_, i) => {
      const s = i % 2 ? 'ingles' : 'conta';        // mitad y mitad
      return pend[s].shift() || { subj: s, draw: 'mix' };
    }));
    nextQueued();
  }
  // un lugar de la cola puede ser un ítem fijo o un "sacar del mazo"
  function resolve(slot) {
    if (!slot.draw) return slot;
    if (slot.draw === 'tema') return draw('ingles', deckKey('pg', 'tema', slot.temaName), temaItems(slot.temaName));
    return draw(slot.subj, deckKey('pg', 'mix'), [...BANKS[slot.subj].ITEM_BY_ID.values()].filter(tracked));
  }
  function nextQueued() {
    while (S.queue.length) {
      const it = resolve(S.queue.shift());
      if (S.mode === 'review' && !needsReview(it.id, it.subj)) continue;
      S.cat = it.cat;
      return presentItem(it);
    }
    const box = $('pgqInner');
    box.innerHTML = '';
    box.appendChild(topbar(null));
    const title = { review: '¡Repaso terminado! 🎉', tema: '¡Tema practicado! 🎉', mix: '¡Repaso mixto terminado! 🎉' };
    box.appendChild(el('h2', null, title[S.mode]));
    if (S.mode === 'review') box.appendChild(el('p', 'howto', 'No te quedan preguntas en esta tanda.'));
    if (S.mode !== 'review') {
      const again = el('button', 'btn btn-primary', 'Otra ronda');
      again.addEventListener('click', () => (S.mode === 'mix' ? openMix() : openTema(S.tema)));
      box.appendChild(again);
    }
    const back = el('button', 'btn btn-ghost', S.mode === 'mix' ? 'Volver a las materias' : 'Volver');
    back.addEventListener('click', leave);
    box.appendChild(back);
    show('pgq');
  }
  function leave() {
    if (S.mode === 'mix') show('subjects');
    else if (S.mode === 'tema') show('stats');
    else if (S.mode === 'review') show('home');
    else if (S.mode === 'cat') { renderPick(); show('pgpick'); }
    else open();
  }

  function startCat(cat) {
    S.cat = cat;
    presentItem(draw(ctx.subject, deckKey('pg', 'cat', cat), B().itemsOf(cat)));
  }

  // ---------- pantalla de pregunta ----------
  function topbar(it) {
    const t = el('div', 'topbar');
    const label = { review: '‹ Inicio', cat: '‹ Categorías', wheel: '‹ Ruleta', tema: '‹ Estadísticas', mix: '‹ Materias' };
    const back = el('button', 'back', label[S.mode]);
    back.addEventListener('click', leave);
    t.appendChild(back);
    if (it) {
      const c = catOf(it);
      const badge = el('span', 'cat-badge', `${c.icon} ${c.name}`);
      badge.style.background = c.color; badge.style.color = c.ink;
      t.appendChild(badge);
      if (S.mode === 'mix') t.appendChild(el('span', 'pg-src', `${SUBJECTS[it.subj].icon} ${SUBJECTS[it.subj].name} · quedan ${S.queue.length}`));
    }
    return t;
  }
  function metaChips(it) {
    const m = el('div', 'pg-meta');
    if (it.confirm) m.appendChild(el('span', 'chip chip-confirm', 'A confirmar con la profe'));
    if (it.chip) {
      const map = { tomada: ['chip-tomada', 'EXAMEN'], clase: ['chip-clase', 'CLASE'], puede: ['chip-puede', 'PUEDE SALIR'] };
      const p = String(it.chip).toLowerCase();
      const k = p.includes('tomad') || p.includes('examen') ? 'tomada' : p.includes('clase') ? 'clase' : p.includes('puede') ? 'puede' : null;
      if (k) m.appendChild(el('span', 'chip ' + map[k][0], map[k][1]));
    }
    if (it.fuente) m.appendChild(el('span', 'pg-src', it.fuente));
    else if (it.tema) m.appendChild(el('span', 'pg-src', it.tema));
    if (S.mode === 'review') m.appendChild(el('span', 'chip chip-review', 'REPASO'));
    return m;
  }
  function promptCard(text, question) {
    const c = el('div', 'pg-card');
    c.appendChild(el('div', 'pg-prompt', text));
    if (question) c.appendChild(el('div', 'pg-question', question));
    return c;
  }

  let current = null; // { it, box, done }
  function presentItem(it) {
    S.session.add(it.subj + ':' + it.id);
    S.item = it;
    const box = $('pgqInner');
    box.innerHTML = '';
    box.appendChild(topbar(it));
    box.appendChild(metaChips(it));
    const left = leftText(it);
    if (left) box.appendChild(el('div', 'pg-left', left));
    current = { it, box, done: false };
    const kinds = { write: renderWrite, mc: renderMC, haber: renderHaber, monto: renderMonto, calc: renderCalc, entry: renderEntry, variacion: renderVariacion, match: renderMatch };
    kinds[it.kind](it, box);
    show('pgq');
    $('pgq').scrollTop = 0;
  }

  // ---------- resultado común ----------
  function finish(ok, parts) {
    if (current.done) return;
    current.done = true;
    const it = current.it;
    if (tracked(it)) record(it, ok);
    const newMedal = recordCat(it.cat, ok, it.subj);
    if (ok) { sfx.correct(); buzz(25); } else { sfx.wrong(); buzz([60, 40, 60]); }
    const fb = el('div', 'pg-feedback ' + (ok ? 'ok' : 'bad'));
    fb.appendChild(el('div', 'fb-title', ok ? '✅ ¡Correcto!' : '❌ No era así'));
    for (const p of parts || []) if (p) fb.appendChild(p);
    if (it.nota) fb.appendChild(expBlock('Nota', it.nota));
    if (it.subj === 'ingles') fb.appendChild(theoryLink(it.temaName, it.unidad));
    if (newMedal) {
      const c = catOf(it);
      fb.appendChild(el('div', 'fb-medal', `🏅 ¡Medalla en ${c.name}! 3 seguidas bien.`));
      setTimeout(() => { sfx.medal(); confetti(); }, 350);
    }
    const row = el('div', 'menu-row');
    if (S.mode === 'wheel') {
      const b = el('button', 'btn btn-primary', '🎡 Girar de nuevo');
      b.addEventListener('click', () => { open(); setTimeout(spin, 250); });
      const b2 = el('button', 'btn btn-light', 'Otra igual');
      b2.addEventListener('click', () => startCat(it.cat));
      row.append(b, b2);
    } else if (S.mode === 'cat') {
      const b = el('button', 'btn btn-primary', 'Siguiente ›');
      b.addEventListener('click', () => startCat(it.cat));
      row.append(b);
    } else {
      const b = el('button', 'btn btn-primary', S.queue.length ? 'Siguiente ›' : 'Terminar');
      b.addEventListener('click', nextQueued);
      row.append(b);
    }
    fb.appendChild(row);
    current.box.appendChild(fb);
    current.box.querySelectorAll('.pg-actions').forEach((a) => a.classList.add('hidden'));
    setTimeout(() => fb.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }
  function expBlock(title, text) {
    const d = el('div', 'wexp');
    d.appendChild(el('b', null, title));
    d.appendChild(document.createTextNode(text));
    return d;
  }
  function answerBlock(text) {
    const d = el('div', 'wrow good-row');
    d.appendChild(el('small', null, 'Respuesta correcta'));
    d.appendChild(document.createTextNode(text));
    return d;
  }

  // ---------- opción múltiple ----------
  function renderOptions(box, options, correct, onDone) {
    const order = shuffle(options.map((_, i) => i));
    const list = el('div', 'pg-options');
    const letters = ['A', 'B', 'C', 'D'];
    order.forEach((oi, pos) => {
      const b = el('button', 'pg-opt');
      b.appendChild(el('b', null, letters[pos]));
      b.appendChild(el('span', null, options[oi]));
      b.addEventListener('click', () => {
        if (current.done) return;
        const ok = oi === correct;
        list.querySelectorAll('.pg-opt').forEach((x) => { x.disabled = true; });
        b.classList.add(ok ? 'ok' : 'bad');
        list.children[order.indexOf(correct)].classList.add('ok');
        onDone(ok, options[oi]);
      });
      list.appendChild(b);
    });
    box.appendChild(list);
  }
  function renderMC(it, box) {
    box.appendChild(promptCard(it.prompt, it.question));
    renderOptions(box, it.options, it.correct, (ok) => {
      finish(ok, [ok ? null : answerBlock(it.answerText || it.options[it.correct]), it.explanation ? expBlock('Explicación', it.explanation) : null]);
    });
  }
  function renderHaber(it, box) {
    const b = it.build();
    box.appendChild(promptCard(it.prompt, b.question));
    renderOptions(box, b.options, b.correct, (ok) => {
      finish(ok, [answerBlock(b.options[b.correct]), asientoTable(it.asiento), it.asiento.explicacion ? expBlock('Explicación', it.asiento.explicacion) : null]);
    });
  }

  // ---------- Inglés: escribir la respuesta ----------
  function wordChips(palabras) {
    const w = el('div', 'en-words');
    for (const p of palabras) w.appendChild(el('span', null, p));
    return w;
  }
  function renderWrite(it, box) {
    const card = promptCard(it.prompt);
    if (it.palabras) card.appendChild(wordChips(it.palabras));
    box.appendChild(card);
    const hint = it.tipo === 'completar' || it.tipo === 'transformar' ? 'Escribí solo lo que va en el hueco (___).' : 'Escribí la oración completa.';
    const zone = el('div');
    const input = el('textarea', 'en-input');
    input.rows = it.tipo === 'completar' ? 1 : 2;
    input.placeholder = 'Tu respuesta';
    input.autocomplete = 'off'; input.spellcheck = false;
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('lang', 'en');
    input.addEventListener('focus', () => keepVisible(zone));
    const acts = el('div', 'pg-actions');
    const go = el('button', 'btn btn-primary', 'Comprobar');
    const opts = el('button', 'btn btn-light', 'Ver opciones');
    const submit = () => {
      if (current.done) return;
      const mine = input.value.trim();
      if (!mine) { input.classList.add('shake'); setTimeout(() => input.classList.remove('shake'), 400); input.focus(); return; }
      const ok = checkWritten(mine, it.answerText, it.aceptadas);
      input.disabled = true; input.classList.add(ok ? 'ok' : 'bad'); input.blur();
      const parts = [];
      if (ok) parts.push(answerBlock(it.answerText));
      else {
        const cmp = el('div', 'en-compare');
        const m = el('div', 'wrow bad-row'); m.append(el('small', null, 'Tu respuesta'), document.createTextNode(mine));
        cmp.append(m, answerBlock(it.answerText));
        parts.push(cmp);
      }
      if (it.aceptadas.length) parts.push(el('div', 'fb-line en-also', 'También vale: ' + it.aceptadas.join(' · ')));
      parts.push(expBlock('Explicación', it.explanation));
      finish(ok, parts);
    };
    go.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    opts.addEventListener('click', () => {
      if (current.done) return;
      zone.innerHTML = '';
      renderOptions(zone, it.options, it.correct, (ok) => {
        finish(ok, [answerBlock(it.answerText), expBlock('Explicación', it.explanation)]);
      });
    });
    acts.append(go, opts);
    zone.append(el('p', 'en-hint', hint), input, acts);
    box.appendChild(zone);
  }

  // ---------- tabla de asiento ----------
  function asientoTable(a, blankIdx = -1, blankInput = null) {
    const t = el('div', 'as-table');
    const head = el('div', 'as-row as-head');
    head.append(el('span', 'as-acc', 'Cuenta'), el('span', 'as-d', 'Debe'), el('span', 'as-h', 'Haber'));
    t.appendChild(head);
    const lines = a.lineas.slice().sort((x, y) => (x.lado === y.lado ? 0 : x.lado === 'D' ? -1 : 1));
    for (const l of lines) {
      const r = el('div', 'as-row' + (l.lado === 'H' ? ' as-cr' : ''));
      const acc = el('span', 'as-acc');
      acc.appendChild(el('span', null, (l.lado === 'H' ? 'a ' : '') + l.cuenta));
      acc.appendChild(el('span', 'as-nat', l.naturaleza));
      const d = el('span', 'as-d'), h = el('span', 'as-h');
      const target = l.lado === 'D' ? d : h;
      if (a.lineas.indexOf(l) === blankIdx && blankInput) target.appendChild(blankInput);
      else target.textContent = fmtMoney(l.monto);
      r.append(acc, d, h);
      t.appendChild(r);
    }
    if (a.variacion || (a.clasificacion && a.clasificacion.length)) {
      const v = el('div', 'as-foot');
      v.textContent = `${a.variacion ? 'Variación ' + VARIACIONES[a.variacion].toLowerCase() + ' (' + a.variacion + ')' : ''}${a.clasificacion && a.clasificacion.length ? ' · ' + a.clasificacion.join(', ') : ' · sin ingreso ni egreso'}`;
      t.appendChild(v);
    }
    return t;
  }

  function calcInfo(c) {
    if (!c) return null;
    return expBlock('Cálculo', `${c.formula} = ${fmtNum(c.resultado)}${c.pista ? '\n' + c.pista : ''}`);
  }

  // ---------- campo numérico + calculadora ----------
  function amountInput(placeholder = 'Monto') {
    const i = el('input', 'pg-amount');
    i.type = 'text'; i.inputMode = 'decimal'; i.autocomplete = 'off'; i.placeholder = placeholder;
    i.addEventListener('focus', () => { lastAmount = i; keepVisible(i); });
    return i;
  }
  function calcButton(label = '🧮 Calculadora') {
    const b = el('button', 'btn btn-light small', label);
    b.addEventListener('click', () => openCalc());
    return b;
  }
  function pistaButton(getHints) {
    const b = el('button', 'btn btn-light small', '💡 Pista');
    const area = el('div', 'pg-hints');
    let n = 0;
    b.addEventListener('click', () => {
      const hints = getHints();
      if (n >= hints.length) return;
      area.appendChild(el('div', 'pg-hint', hints[n++]));
      if (n >= hints.length) b.disabled = true;
    });
    return { b, area };
  }

  function renderMonto(it, box) {
    const a = it.asiento;
    box.appendChild(promptCard(a.enunciado, 'Completá el monto que falta.'));
    const inp = amountInput('?');
    box.appendChild(asientoTable(a, it.blank, inp));
    const acts = el('div', 'pg-actions');
    const row = el('div', 'menu-row');
    const tools = [];
    if (it.calculo) tools.push(calcButton());
    const ph = pistaButton(() => [it.calculo && it.calculo.pista ? 'Pista: ' + it.calculo.pista : 'Fijate que el Debe y el Haber tienen que sumar lo mismo.']);
    tools.push(ph.b);
    row.append(...tools);
    acts.append(row, ph.area);
    const go = el('button', 'btn btn-primary', 'Comprobar');
    go.addEventListener('click', () => {
      const v = parseAmount(inp.value);
      if (!Number.isFinite(v)) { inp.classList.add('shake'); setTimeout(() => inp.classList.remove('shake'), 400); return; }
      const ok = Math.abs(v - it.answer) <= 1;
      inp.disabled = true; inp.classList.add(ok ? 'ok' : 'bad');
      finish(ok, [answerBlock(fmtMoney(it.answer)), calcInfo(it.calculo), a.explicacion ? expBlock('Explicación', a.explicacion) : null]);
    });
    acts.appendChild(go);
    box.appendChild(acts);
  }

  function renderCalc(it, box) {
    box.appendChild(promptCard(it.prompt, it.question));
    const wrap = el('div', 'pg-calc-answer');
    const inp = amountInput('Tu resultado');
    wrap.append(el('span', 'pg-peso', '$'), inp);
    box.appendChild(wrap);
    const acts = el('div', 'pg-actions');
    const row = el('div', 'menu-row');
    const ph = pistaButton(() => (it.pista ? ['Pista: ' + it.pista, 'Fórmula: ' + it.formula] : ['Leé bien qué datos da el enunciado y usá la calculadora.']));
    row.append(calcButton(), ph.b);
    acts.append(row, ph.area);
    const go = el('button', 'btn btn-primary', 'Comprobar');
    go.addEventListener('click', () => {
      const v = parseAmount(inp.value);
      if (!Number.isFinite(v)) { inp.classList.add('shake'); setTimeout(() => inp.classList.remove('shake'), 400); return; }
      const ok = Math.abs(v - it.answer) <= 1;
      inp.disabled = true; inp.classList.add(ok ? 'ok' : 'bad');
      const parts = [answerBlock(it.answerText || fmtMoney(it.answer))];
      if (it.formula) parts.push(expBlock('Paso a paso', `${it.formula} = ${fmtNum(it.answer)}${it.pista ? '\n(' + it.pista + ')' : ''}`));
      if (it.explanation) parts.push(expBlock('Explicación', it.explanation));
      finish(ok, parts);
    });
    acts.appendChild(go);
    box.appendChild(acts);
  }

  // ---------- ✍️ editor de asientos ----------
  function renderEntry(it, box) {
    const a = it.asiento;
    box.appendChild(promptCard(a.enunciado, it.cat === 'devenga' ? 'Escribí el asiento de devengamiento.' : 'Armá el asiento.'));
    const rowsBox = el('div', 'ae-rows');
    const rows = [];
    function addRow(lado = 'D') {
      const r = { lado, nat: null };
      const d = el('div', 'ae-row');
      const top = el('div', 'ae-top');
      const tog = el('div', 'ae-side');
      const bD = el('button', 'ae-sbtn', 'Debe'), bH = el('button', 'ae-sbtn', 'Haber');
      const setSide = (s) => { r.lado = s; bD.classList.toggle('on', s === 'D'); bH.classList.toggle('on', s === 'H'); d.classList.toggle('cr', s === 'H'); totals(); };
      bD.addEventListener('click', () => setSide('D')); bH.addEventListener('click', () => setSide('H'));
      tog.append(bD, bH);
      const acc = el('textarea', 'ae-acc');
      acc.rows = 1; acc.placeholder = 'Nombre de la cuenta'; acc.autocomplete = 'off'; acc.spellcheck = false;
      const grow = () => { acc.style.height = 'auto'; acc.style.height = acc.scrollHeight + 'px'; };
      acc.addEventListener('input', grow);
      acc.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); amt.focus(); } });
      acc.setAttribute('autocapitalize', 'sentences');
      acc.addEventListener('focus', () => keepVisible(d));
      top.append(tog);
      const chips = el('div', 'ae-nats');
      for (const n of NATS) {
        const c = el('button', 'ae-nat', n);
        c.dataset.n = n;
        c.addEventListener('click', () => {
          r.nat = r.nat === n ? null : n;
          chips.querySelectorAll('.ae-nat').forEach((x) => x.classList.toggle('on', x.dataset.n === r.nat));
        });
        chips.appendChild(c);
      }
      const amt = amountInput('Monto $');
      amt.addEventListener('input', totals);
      amt.addEventListener('focus', () => keepVisible(d));
      const res = el('div', 'ae-res hidden');
      d.append(top, acc, chips, amt, res);
      r.el = d; r.acc = acc; r.amt = amt; r.res = res; r.chips = chips; r.setSide = setSide;
      setSide(lado);
      rows.push(r);
      rowsBox.appendChild(d);
      totals();
      return r;
    }
    const tot = el('div', 'ae-tot');
    function totals() {
      let D = 0, H = 0;
      for (const r of rows) { const v = parseAmount(r.amt.value); if (Number.isFinite(v)) { if (r.lado === 'D') D += v; else H += v; } }
      tot.innerHTML = '';
      const bal = Math.abs(D - H) < 0.005 && D > 0;
      tot.append(el('span', null, `Debe ${fmtMoney(D)}`), el('span', null, `Haber ${fmtMoney(H)}`), el('span', 'ae-bal ' + (bal ? 'ok' : ''), bal ? '✔ Balancea' : '≠'));
    }
    box.appendChild(rowsBox);
    addRow('D'); addRow('H');
    const rb = el('div', 'ae-rowbtns');
    const plus = el('button', 'btn btn-light small', '+ fila');
    const minus = el('button', 'btn btn-light small', '− fila');
    plus.addEventListener('click', () => { const r = addRow(rows.length % 2 ? 'H' : 'D'); r.acc.focus(); });
    minus.addEventListener('click', () => { if (rows.length <= 1) return; const r = rows.pop(); r.el.remove(); totals(); });
    rb.append(plus, minus);
    box.append(rb, tot);

    // variación y clasificación
    const vc = el('div', 'ae-vc');
    vc.appendChild(el('div', 'ae-lbl', 'Variación patrimonial'));
    const vSel = el('div', 'seg pg-seg');
    let varSel = null;
    for (const [k, name] of Object.entries(VARIACIONES)) {
      const b = el('button', null, `${k} · ${name}`);
      b.addEventListener('click', () => { varSel = k; vSel.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
      vSel.appendChild(b);
    }
    vc.appendChild(vSel);
    vc.appendChild(el('div', 'ae-lbl', 'Clasificación (podés marcar varias o ninguna)'));
    const cSel = el('div', 'seg pg-seg multi');
    const clas = new Set();
    for (const [k, name] of Object.entries(CLASIFS)) {
      const b = el('button', null, `${k} · ${name}`);
      b.addEventListener('click', () => { if (clas.has(k)) clas.delete(k); else clas.add(k); b.classList.toggle('on', clas.has(k)); });
      cSel.appendChild(b);
    }
    vc.appendChild(cSel);
    box.appendChild(vc);

    const acts = el('div', 'pg-actions');
    const tools = el('div', 'menu-row');
    const ph = pistaButton(() => {
      const nd = a.lineas.filter((l) => l.lado === 'D').length, nh = a.lineas.length - nd;
      const h = [`Tiene ${a.lineas.length} renglones: ${nd} al Debe y ${nh} al Haber.`];
      if (a.calculo && a.calculo.pista) h.push('Para el monto: ' + a.calculo.pista);
      const first = a.lineas[0];
      h.push(`El primer renglón es «${first.cuenta}» (${first.naturaleza}) al ${sideName(first.lado)}.`);
      return h;
    });
    if (a.calculo) tools.appendChild(calcButton());
    tools.appendChild(ph.b);
    acts.append(tools, ph.area);
    const go = el('button', 'btn btn-primary', 'Corregir');
    go.addEventListener('click', () => {
      const user = rows.map((r) => ({ lado: r.lado, cuenta: r.acc.value, nat: r.nat, monto: parseAmount(r.amt.value) }))
        .filter((u) => u.cuenta.trim() || Number.isFinite(u.monto) || u.nat);
      const g = gradeEntry(a, user, CATALOG);
      const varOk = varSel === a.variacion;
      const clasOk = sameSet([...clas], a.clasificacion || []);
      // pintar renglones
      let ui = 0;
      for (const r of rows) {
        const u = user[ui];
        const filled = r.acc.value.trim() || Number.isFinite(parseAmount(r.amt.value)) || r.nat;
        r.acc.disabled = true; r.amt.disabled = true;
        r.el.querySelectorAll('button').forEach((x) => { x.disabled = true; });
        if (!filled) { r.el.classList.add('empty'); continue; }
        const gr = g.lines[ui++];
        r.el.classList.add(gr.ok ? 'ok' : 'bad');
        r.res.classList.remove('hidden');
        if (gr.ok) r.res.textContent = gr.nameExact ? '✔ Bien' : `✔ Bien · nombre oficial: «${gr.exp.cuenta}»`;
        else r.res.textContent = '✘ ' + gr.reason;
        void u;
      }
      vSel.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      cSel.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      vSel.classList.add(varOk ? 'ok' : 'bad');
      cSel.classList.add(clasOk ? 'ok' : 'bad');
      plus.disabled = true; minus.disabled = true;
      const ok = g.allOk && varOk && clasOk;
      const parts = [];
      if (!g.allOk) {
        const msg = g.missing.length ? `Te ${g.missing.length === 1 ? 'faltó 1 renglón' : `faltaron ${g.missing.length} renglones`}.` : 'Revisá los renglones en rojo.';
        parts.push(el('div', 'fb-line', msg));
      }
      if (!varOk) parts.push(el('div', 'fb-line', `Variación: es ${a.variacion} (${VARIACIONES[a.variacion].toLowerCase()}).`));
      if (!clasOk) parts.push(el('div', 'fb-line', `Clasificación: ${a.clasificacion.length ? a.clasificacion.join(', ') : 'ninguna (no hay ingreso ni egreso)'}.`));
      const h = el('div', 'fb-sub', 'Asiento correcto');
      parts.push(h, asientoTable(a), calcInfo(a.calculo), a.explicacion ? expBlock('Explicación', a.explicacion) : null);
      finish(ok, parts);
    });
    acts.appendChild(go);
    box.appendChild(acts);
    current.rows = rows;
  }

  // ---------- 🔄 variación ----------
  function renderVariacion(it, box) {
    const a = it.asiento;
    box.appendChild(promptCard(a.enunciado, '¿Qué variación patrimonial es? ¿Hay ingresos o egresos?'));
    const t = el('div', 'as-table');
    const lines = a.lineas.slice().sort((x, y) => (x.lado === y.lado ? 0 : x.lado === 'D' ? -1 : 1));
    for (const l of lines) {
      const r = el('div', 'as-row' + (l.lado === 'H' ? ' as-cr' : ''));
      const acc = el('span', 'as-acc');
      acc.append(el('span', null, (l.lado === 'H' ? 'a ' : '') + l.cuenta), el('span', 'as-nat', l.naturaleza));
      const d = el('span', 'as-d', l.lado === 'D' ? fmtMoney(l.monto) : ''), h = el('span', 'as-h', l.lado === 'H' ? fmtMoney(l.monto) : '');
      r.append(acc, d, h);
      t.appendChild(r);
    }
    box.appendChild(t);
    const vSel = el('div', 'seg pg-seg');
    let varSel = null;
    for (const [k, name] of Object.entries(VARIACIONES)) {
      const b = el('button', null, `${k} · ${name}`);
      b.addEventListener('click', () => { varSel = k; vSel.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
      vSel.appendChild(b);
    }
    const cSel = el('div', 'seg pg-seg multi');
    const clas = new Set();
    for (const [k, name] of Object.entries(CLASIFS)) {
      const b = el('button', null, `${k} · ${name}`);
      b.addEventListener('click', () => { if (clas.has(k)) clas.delete(k); else clas.add(k); b.classList.toggle('on', clas.has(k)); });
      cSel.appendChild(b);
    }
    box.append(el('div', 'ae-lbl', 'Variación'), vSel, el('div', 'ae-lbl', 'Clasificación (varias o ninguna)'), cSel);
    const acts = el('div', 'pg-actions');
    const go = el('button', 'btn btn-primary', 'Comprobar');
    go.addEventListener('click', () => {
      if (!varSel) { vSel.classList.add('shake'); setTimeout(() => vSel.classList.remove('shake'), 400); return; }
      const varOk = varSel === a.variacion;
      const clasOk = sameSet([...clas], a.clasificacion || []);
      box.querySelectorAll('.pg-seg button').forEach((x) => { x.disabled = true; });
      vSel.classList.add(varOk ? 'ok' : 'bad'); cSel.classList.add(clasOk ? 'ok' : 'bad');
      const ans = `${a.variacion} · ${VARIACIONES[a.variacion]} — ${a.clasificacion.length ? a.clasificacion.map((c) => `${c} (${CLASIFS[c].toLowerCase()})`).join(', ') : 'sin ingresos ni egresos'}`;
      finish(varOk && clasOk, [answerBlock(ans), expBlock('Para acordarte', 'E.E / I.E = hay un resultado (pérdida o ganancia). E.F / I.F = se mueve plata (sale o entra). El CMV es E.E.'), a.explicacion ? expBlock('Explicación', a.explicacion) : null]);
    });
    acts.appendChild(go);
    box.appendChild(acts);
  }

  // ---------- 📖 unir con flechas ----------
  function renderMatch(it, box) {
    const { pairs } = it.build();
    box.appendChild(promptCard('Uní cada concepto con su definición.', 'Tocá un concepto y después su definición.'));
    const area = el('div', 'mt-area');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'mt-svg');
    const L = el('div', 'mt-col'), Rr = el('div', 'mt-col right');
    const colors = ['#0DDC62', '#2F7BFF', '#FF8A1F', '#A14BFF'];
    const firstTry = new Map(pairs.map((p) => [p.id, true]));
    let sel = null, matched = 0, mistakes = 0;
    const termBtns = pairs.map((p) => { const b = el('button', 'mt-item', p.term); b.dataset.id = p.id; L.appendChild(b); return b; });
    const defOrder = shuffle(pairs.slice());
    const defBtns = defOrder.map((p) => { const b = el('button', 'mt-item def', p.def); b.dataset.id = p.id; Rr.appendChild(b); return b; });
    area.append(L, Rr, svg);
    box.appendChild(area);
    const status = el('div', 'mt-status', '0 de 4 unidas');
    box.appendChild(status);
    function line(a, b, color) {
      const ar = area.getBoundingClientRect(), r1 = a.getBoundingClientRect(), r2 = b.getBoundingClientRect();
      const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      ln.setAttribute('x1', r1.right - ar.left); ln.setAttribute('y1', r1.top + r1.height / 2 - ar.top);
      ln.setAttribute('x2', r2.left - ar.left); ln.setAttribute('y2', r2.top + r2.height / 2 - ar.top);
      ln.setAttribute('stroke', color); ln.setAttribute('stroke-width', '4'); ln.setAttribute('stroke-linecap', 'round');
      svg.appendChild(ln);
    }
    function redraw() {
      svg.innerHTML = '';
      termBtns.forEach((tb) => {
        if (!tb.classList.contains('done')) return;
        const db = defBtns.find((x) => x.dataset.id === tb.dataset.id);
        line(tb, db, tb.style.borderColor);
      });
    }
    window.addEventListener('resize', redraw);
    termBtns.forEach((b) => b.addEventListener('click', () => {
      if (b.classList.contains('done') || current.done) return;
      termBtns.forEach((x) => x.classList.toggle('sel', x === b));
      sel = b; sfx.lane();
    }));
    defBtns.forEach((b) => b.addEventListener('click', () => {
      if (!sel || b.classList.contains('done') || current.done) return;
      if (b.dataset.id === sel.dataset.id) {
        const color = colors[matched % colors.length];
        for (const x of [sel, b]) { x.classList.remove('sel'); x.classList.add('done'); x.style.borderColor = color; x.style.boxShadow = 'inset 6px 0 0 ' + color; }
        matched++; sel = null; sfx.tick();
        redraw();
        status.textContent = `${matched} de 4 unidas${mistakes ? ` · ${mistakes} ${mistakes === 1 ? 'error' : 'errores'}` : ''}`;
        if (matched === pairs.length) {
          for (const p of pairs) recordAnswer(p.id, firstTry.get(p.id), it.subj);
          finish(mistakes === 0, [mistakes ? el('div', 'fb-line', `Tuviste ${mistakes} ${mistakes === 1 ? 'error' : 'errores'} al unir.`) : null,
            ...pairs.map((p) => expBlock(p.term, p.def))]);
        }
      } else {
        mistakes++;
        firstTry.set(sel.dataset.id, false);
        b.classList.add('shake'); sfx.wrong(); buzz(40);
        setTimeout(() => b.classList.remove('shake'), 400);
        status.textContent = `${matched} de 4 unidas · ${mistakes} ${mistakes === 1 ? 'error' : 'errores'}`;
      }
    }));
  }

  // ---------- teclado del celular: que no tape el renglón activo ----------
  function keepVisible(node) {
    const go = () => { try { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* nada */ } };
    setTimeout(go, 300);
    if (window.visualViewport) {
      const vv = window.visualViewport;
      const once = () => { go(); vv.removeEventListener('resize', once); };
      vv.addEventListener('resize', once);
    }
  }

  // ---------- 🧮 calculadora ----------
  let lastAmount = null;
  let expr = '';
  const KEYS = ['C', '(', ')', '⌫', '7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', ',', '%', '+'];
  const keysBox = $('calcKeys');
  for (const k of KEYS) {
    const b = el('button', 'ck' + ('÷×−+%()'.includes(k) ? ' op' : '') + (k === 'C' || k === '⌫' ? ' fn' : ''), k);
    b.addEventListener('click', () => press(k));
    keysBox.appendChild(b);
  }
  function calcValue() { try { return evaluate(expr); } catch (e) { return null; } }
  function renderCalcDisplay() {
    $('calcExpr').textContent = expr || ' ';
    const v = expr ? calcValue() : 0;
    $('calcRes').textContent = v == null ? '…' : fmtNum(v);
    $('calcUse').disabled = v == null || !expr || !lastAmount || lastAmount.disabled;
  }
  function press(k) {
    if (k === 'C') expr = '';
    else if (k === '⌫') expr = expr.slice(0, -1);
    else expr += k;
    sfx.tick();
    renderCalcDisplay();
  }
  function openCalc() {
    $('calc').classList.remove('hidden');
    if (!lastAmount && current && current.box) lastAmount = current.box.querySelector('.pg-amount:not([disabled])');
    renderCalcDisplay();
  }
  function closeCalc() { $('calc').classList.add('hidden'); }
  $('calcClose').addEventListener('click', closeCalc);
  $('calc').addEventListener('click', (e) => { if (e.target.id === 'calc') closeCalc(); });
  $('calcUse').addEventListener('click', () => {
    const v = calcValue();
    if (v == null || !lastAmount) return;
    lastAmount.value = fmtNum(v);
    lastAmount.dispatchEvent(new Event('input'));
    closeCalc();
    keepVisible(lastAmount);
  });
  window.addEventListener('keydown', (e) => {
    if ($('calc').classList.contains('hidden')) return;
    const map = { '*': '×', x: '×', '/': '÷', '-': '−', '.': ',', ',': ',', '+': '+', '(': '(', ')': ')', '%': '%' };
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (map[e.key]) press(map[e.key]);
    else if (e.key === 'Backspace') press('⌫');
    else if (e.key === 'Delete') press('C');
    else if (e.key === 'Enter' || e.key === '=') { if (!$('calcUse').disabled) $('calcUse').click(); }
    else if (e.key === 'Escape') closeCalc();
    else return;
    e.preventDefault();
  });

  $('pgMute').addEventListener('click', () => {
    audio.muted = !audio.muted;
    store.data.muted = audio.muted; store.save();
    for (const id of ['pgMute', 'btnMute', 'btnMuteHud']) { const b = $(id); if (b) b.textContent = audio.muted ? '🔇' : '🔊'; }
  });

  // descripción corta de un ítem (para estadísticas: "lo que más erraste")
  function describe(id) {
    const it = B().ITEM_BY_ID.get(String(id));
    if (!it) return null;
    const c = catOf(it);
    let a = '';
    if (it.asiento) a = it.asiento.lineas.map((l) => `${l.lado === 'H' ? 'a ' : ''}${l.cuenta} ${fmtMoney(l.monto)}`).join(' · ');
    else if (it.kind === 'calc') a = it.answerText || fmtMoney(it.answer);
    else if (it.options) a = it.answerText || it.options[it.correct];
    return { q: `${c.icon} ${it.question ? it.question + ' — ' : ''}${it.prompt}`, a };
  }

  // al cambiar de materia
  function reset() {
    newSession();
    S.angle = 0;
    S.queue = [];
  }
  drawWheel();
  void missedItem;

  return {
    open, openReview, openMix, openTema, reset, newSession, reviewCount, reviewIds, medalCount, catState, describe,
    get CATS() { return B().CATS; },
    // ganchos para las pruebas
    nextCat, spin, presentItem, startCat, CATALOG, state: S,
    get BANK() { return B().BANK; },
    get ITEM_BY_ID() { return B().ITEM_BY_ID; },
    openCalc, press, calcText: () => $('calcRes').textContent,
    setMode: (m) => { S.mode = m; },
  };
}
