// 📝 Examen modelo de Inglés: se resuelve como el examen en papel.
import data from '../data/examenes_ingles.json';
import { store, sub, touchStreak } from '../storage.js';
import { parDeFotos } from '../theory/fotos.js';
import { $, el, confetti } from '../ui.js';
import { sfx } from '../audio.js';
import { gradeItems, scoreExam, blankCount, countWords, fmtScore, rubricKey, selfKey, CRITERIOS, PASOS_SPEAKING } from './score.js';
import './exam.css';

export const EXAMENES = data.examenes;
const SECTION_NAME = { reading: 'Reading', verbos: 'Verbos', opcion: 'Opción', reescribir: 'Rewrite', reported: 'Reported', writing: 'Writing' };

const tests = () => sub('ingles').tests;
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const shortTitle = (ex) => ex.titulo.replace(/\s*\(.*\)$/, '');
const fecha = (t) => new Date(t).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ' + new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

function button(cls, label, onClick) {
  const b = el('button', cls, label);
  b.type = 'button';
  if (onClick) b.addEventListener('click', onClick);
  return b;
}
function field(tag, cls, value, onInput) {
  const f = el(tag, cls);
  f.value = value || '';
  f.autocomplete = 'off'; f.spellcheck = false;
  f.setAttribute('autocorrect', 'off');
  f.setAttribute('autocapitalize', 'off');
  f.setAttribute('lang', 'en');
  f.addEventListener('input', () => onInput(f.value));
  return f;
}

// el renglón de rewrite crece con lo que se escribe (iPhone no lo hace solo)
function autoGrow(f) {
  const fit = () => { f.style.height = 'auto'; f.style.height = f.scrollHeight + 2 + 'px'; };
  f.addEventListener('input', fit);
  requestAnimationFrame(fit);
}

export function initExam({ show }) {
  // V = lo que se está viendo: { exam, draft, only (rehacer), done }
  let V = null;
  let clock = null;        // cronómetro del examen
  let speakClock = null;   // cronómetro de 2 minutos del speaking

  function stopClocks() {
    clearInterval(clock); clock = null;
    clearInterval(speakClock); speakClock = null;
  }
  function pause() {
    if (!clock && !speakClock) return;
    stopClocks();
    store.save();
    const b = $('examInner').querySelector('.ex-timer button');
    if (b) b.textContent = '▶ Seguir';
  }
  const save = () => { if (!V.only) store.save(); };   // "rehacer" no se guarda
  const set = (key, value) => { V.draft.ans[key] = value; save(); };

  // ---------- elegir examen ----------
  function bestOf(id) {
    const mine = tests().history.filter((h) => h.exam === id);
    return mine.length ? mine.reduce((b, h) => (h.total > b.total ? h : b)) : null;
  }
  function renderList() {
    const box = $('examCards');
    box.innerHTML = '';
    for (const ex of EXAMENES) {
      const b = button('ex-card', null, () => open(ex.id));
      b.dataset.exam = ex.id;
      const best = bestOf(ex.id);
      const d = tests().drafts[ex.id];
      b.appendChild(el('b', null, ex.titulo));
      b.appendChild(el('span', null, best ? `Mejor puntaje: ${fmtScore(best.total)} / 70 · nota ${fmtScore(best.nota)}` : 'Sin intentos'));
      if (d && !d.submitted) b.appendChild(el('em', null, 'En curso: seguís donde lo dejaste'));
      else if (d && d.submitted) b.appendChild(el('em', null, 'Falta que te autoevalúes'));
      box.appendChild(b);
    }
    const h = $('examHistory');
    h.innerHTML = '';
    const list = tests().history.slice().reverse();
    if (!list.length) h.appendChild(el('p', 'howto', 'Todavía no entregaste ningún examen.'));
    for (const a of list) {
      const ex = EXAMENES.find((x) => x.id === a.exam);
      const row = el('div', 'ex-attempt');
      row.appendChild(el('b', null, `${fecha(a.t)} · ${ex ? shortTitle(ex) : a.exam}`));
      row.appendChild(el('span', null, Object.entries(a.sec).map(([k, v]) => `${SECTION_NAME[k]} ${fmtScore(v)}`).join(' · ')));
      row.appendChild(el('strong', null, `${fmtScore(a.total)} / 70 · nota ${fmtScore(a.nota)}${a.pending ? ' (falta autoevaluar)' : ''}`));
      h.appendChild(row);
    }
  }
  function openList() {
    stopClocks();
    renderList();
    show('examlist');
  }

  // ---------- abrir ----------
  const newDraft = () => ({ ans: {}, secs: 0, submitted: false, t: 0 });
  function open(id) {
    const exam = EXAMENES.find((x) => x.id === id);
    let draft = tests().drafts[id];
    if (draft && draft.submitted && !scoreExam(exam, draft.ans).pending) draft = null;
    if (!draft) draft = tests().drafts[id] = newDraft();
    draft.ans = draft.ans || {};
    V = { exam, draft, only: null, done: !!draft.submitted };
    render();
    show('exam');
    $('exam').scrollTop = 0;
  }
  function restart() {
    stopClocks();
    tests().drafts[V.exam.id] = newDraft();
    store.save();
    open(V.exam.id);
  }
  function redo() {
    const wrong = new Set(scoreExam(V.exam, V.draft.ans).items.filter((it) => !it.ok && it.tipo !== 'w').map((it) => it.key));
    const from = V.draft;
    V = { exam: V.exam, draft: newDraft(), only: wrong, done: false, original: from };
    render();
    $('exam').scrollTop = 0;
  }
  function leave() {
    stopClocks();
    // un examen entregado y ya autoevaluado no queda como borrador
    const d = tests().drafts[V.exam.id];
    if (d && d.submitted && !scoreExam(V.exam, d.ans).pending) delete tests().drafts[V.exam.id];
    store.save({ flush: true });
    openList();
  }

  // ---------- entregar ----------
  function submit() {
    stopClocks();
    V.done = true;
    if (!V.only) {
      V.draft.submitted = true;
      V.draft.t = Date.now();
      record();
      touchStreak('ingles');
      store.save({ flush: true });
    }
    render();
    $('exam').scrollTop = 0;
    const r = scoreExam(V.exam, V.draft.ans);
    if (!V.only && r.total >= 56) { sfx.record(); confetti(); }
  }
  // guarda o actualiza el intento en el historial
  function record() {
    const r = scoreExam(V.exam, V.draft.ans);
    const entry = { t: V.draft.t, exam: V.exam.id, sec: Object.fromEntries(r.sections.map((s) => [s.tipo, s.score])), total: r.total, nota: r.nota, pending: r.pending, secs: V.draft.secs };
    const h = tests().history;
    const i = h.findIndex((x) => x.t === entry.t && x.exam === entry.exam);
    if (i >= 0) h[i] = entry; else h.push(entry);
    if (h.length > 60) h.splice(0, h.length - 60);
  }
  // autoevaluación (reading B y writing): actualiza puntajes sin redibujar la hoja
  function selfAssess(key, value, group) {
    V.draft.ans[key] = value;
    group.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === value));
    if (!V.only) { record(); store.save(); }
    paintScores();
  }

  // ---------- puntajes ----------
  function scoreTable() {
    const box = el('div', 'ex-scores');
    box.dataset.scores = '1';
    return box;
  }
  function paintScores() {
    const r = scoreExam(V.exam, V.draft.ans);
    const items = V.only ? r.items.filter((it) => V.only.has(it.key)) : r.items;
    for (const box of $('examInner').querySelectorAll('[data-scores]')) {
      box.innerHTML = '';
      if (V.only) {
        const pend = items.filter((it) => it.pending).length;
        box.appendChild(el('div', 'ex-total', `Rehechas bien: ${items.filter((it) => it.ok).length} de ${items.length}${pend ? ` · falta autoevaluar ${pend}` : ''}`));
        continue;
      }
      for (const s of r.sections) {
        const row = el('div', 'ex-row');
        row.append(el('span', null, SECTION_NAME[s.tipo] + (s.pending ? ' (falta autoevaluar)' : '')), el('b', null, `${fmtScore(s.score)} / ${s.max}`));
        box.appendChild(row);
      }
      box.appendChild(el('div', 'ex-total', `Total: ${fmtScore(r.total)} / ${r.max} · nota ${fmtScore(r.nota)}`));
      if (r.pending) box.appendChild(el('div', 'ex-pending', `Marcá cómo te fue en ${r.pending === 1 ? 'la respuesta que falta' : `las ${r.pending} que faltan`} (reading B y writing) para tener el total.`));
    }
    const head = $('examInner').querySelector('.ex-score');
    if (head) head.textContent = V.done && !V.only ? `Score: ${fmtScore(r.total)} / ${r.max}` : `Score: ___ / ${r.max}`;
  }

  // ---------- la hoja ----------
  function render() {
    const { exam, draft, only, done } = V;
    const A = draft.ans;
    const grades = new Map(gradeItems(exam, A).map((it) => [it.key, it]));
    const want = (key) => !only || only.has(key);
    const root = $('examInner');
    root.innerHTML = '';

    const top = el('div', 'topbar');
    top.appendChild(button('back', '‹ Exámenes', leave));
    if (!done) {
      const timer = el('div', 'ex-timer');
      const label = el('b', null, mmss(draft.secs));
      const b = button(null, draft.secs ? '▶ Seguir' : '▶ Cronómetro', () => {
        if (clock) { clearInterval(clock); clock = null; b.textContent = '▶ Seguir'; save(); return; }
        b.textContent = '⏸ Pausa';
        clock = setInterval(() => {
          draft.secs++;
          label.textContent = mmss(draft.secs);
          if (draft.secs % 10 === 0) save();
        }, 1000);
      });
      timer.append(label, b);
      top.appendChild(timer);
    }
    root.appendChild(top);

    if (done) root.appendChild(scoreTable());

    const paper = el('div', 'paper' + (done ? ' done' : ''));
    paper.appendChild(el('div', 'ex-head', 'ENGLISH INTEGRATIVE TEST – Gateway to the World B1+'));
    paper.appendChild(el('div', 'ex-sub', exam.titulo));
    const who = el('div', 'ex-who');
    const name = el('label', null, 'Name: ');
    const nameInput = field('input', 'ex-name', tests().name, (v) => { tests().name = v; store.save(); });
    nameInput.setAttribute('autocapitalize', 'words');
    name.appendChild(nameInput);
    who.append(name, el('span', 'ex-score'));
    paper.appendChild(who);
    if (only) paper.appendChild(el('p', 'ex-note', 'Solo lo que erraste. Esta vuelta es de práctica: no se guarda en el historial.'));

    exam.secciones.forEach((sec, s) => {
      if (only && !gradeKeys(sec, s).some((k) => only.has(k))) return;
      const box = el('section', 'ex-sec ex-' + sec.tipo);
      box.appendChild(el('h3', null, sec.titulo));
      if (sec.puntos) box.appendChild(el('div', 'ex-points', `(${sec.puntos} points)`));
      SECTIONS[sec.tipo](box, sec, s, { A, grades, want, done });
      paper.appendChild(box);
    });
    root.appendChild(paper);

    if (!done) {
      const btn = button('btn btn-primary btn-big ex-submit', 'Entregar', () => {
        const n = blankCount(exam, A, only);
        if (n && !btn.dataset.sure) {
          btn.dataset.sure = '1';
          btn.textContent = `Te ${n === 1 ? 'falta 1' : `faltan ${n}`} sin contestar. Tocá otra vez para entregar`;
          return;
        }
        submit();
      });
      root.appendChild(btn);
      if (!only && Object.keys(A).length) {
        const again = button('btn btn-ghost', 'Empezar de nuevo', () => {
          if (!again.dataset.sure) { again.dataset.sure = '1'; again.textContent = 'Se borran estas respuestas. Tocá otra vez'; return; }
          restart();
        });
        root.appendChild(again);
      }
    } else {
      root.appendChild(scoreTable());
      const wrong = scoreExam(exam, A).items.filter((it) => (!only || only.has(it.key)) && !it.ok && it.tipo !== 'w');
      if (wrong.length) root.appendChild(button('btn btn-primary ex-redo', 'Rehacer lo que erré', redo));
      root.appendChild(button('btn btn-ghost', only ? 'Volver a los exámenes' : 'Hacer este examen de nuevo', only ? leave : restart));
    }
    paintScores();
  }

  function gradeKeys(sec, s) {
    if (sec.tipo === 'reading') return [...sec.tf.map((_, i) => `${s}.tf.${i}`), ...sec.preguntas.map((_, i) => `${s}.q.${i}`)];
    const t = { verbos: 'v', opcion: 'o', reescribir: 'r', reported: 'r' }[sec.tipo];
    return t ? sec.items.map((_, i) => `${s}.${t}.${i}`) : [];
  }

  // corrección debajo de un ítem
  function correction(ok, mine, right, explicacion) {
    const d = el('div', 'ex-fix ' + (ok ? 'ok' : 'bad'));
    d.appendChild(el('div', 'ex-mark', ok ? '✔ Bien' : '✘ Mal'));
    const m = el('div'); m.append(el('small', null, 'Tu respuesta: '), document.createTextNode(mine || '(en blanco)'));
    const r = el('div'); r.append(el('small', null, 'Correcta: '), document.createTextNode(right));
    d.append(m, r);
    if (explicacion) d.appendChild(el('div', 'ex-exp', explicacion));
    return d;
  }

  const SECTIONS = {
    reading(box, sec, s, { A, grades, want, done }) {
      const txt = el('details', 'ex-text');
      txt.open = true;
      txt.appendChild(el('summary', null, `📖 ${sec.texto_titulo} `));
      const body = el('div', 'ex-textbody');
      for (const p of sec.texto.split(/\n+/)) body.appendChild(el('p', null, p));
      txt.appendChild(body);
      box.appendChild(txt);

      if (sec.tf.some((_, i) => want(`${s}.tf.${i}`))) box.appendChild(el('h4', null, 'A. True (T) or False (F)?'));
      sec.tf.forEach((it, i) => {
        const key = `${s}.tf.${i}`;
        if (!want(key)) return;
        const item = el('div', 'ex-item');
        item.dataset.key = key;
        item.appendChild(el('p', null, `${i + 1}. ${it.enunciado}`));
        const row = el('div', 'ex-tf');
        for (const [label, val] of [['T', true], ['F', false]]) {
          const b = button(A[key] === val ? 'on' : null, label, () => {
            set(key, val);
            row.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
          });
          b.disabled = done;
          row.appendChild(b);
        }
        item.appendChild(row);
        if (done) item.appendChild(correction(grades.get(key).ok, A[key] === undefined ? '' : A[key] ? 'True' : 'False', it.respuesta ? 'True' : 'False'));
        box.appendChild(item);
      });

      if (sec.preguntas.some((_, i) => want(`${s}.q.${i}`))) box.appendChild(el('h4', null, 'B. Answer the questions.'));
      sec.preguntas.forEach((it, i) => {
        const key = `${s}.q.${i}`;
        if (!want(key)) return;
        const item = el('div', 'ex-item');
        item.dataset.key = key;
        item.appendChild(el('p', null, `${i + 1}. ${it.pregunta}`));
        if (!done) {
          const f = field('textarea', 'ex-area', A[key], (v) => set(key, v));
          f.rows = 3;
          item.appendChild(f);
        } else {
          item.appendChild(highlight(A[key], it.claves));
          const model = el('div', 'ex-model');
          model.append(el('small', null, 'Modelo'), document.createTextNode(it.modelo));
          item.appendChild(model);
          if (String(A[key] || '').trim()) {
            const group = el('div', 'ex-self');
            for (const [label, v] of [['Bien', 1], ['A medias', 0.5], ['Mal', 0]]) {
              const b = button(A[selfKey(s, i)] === v ? 'on' : null, label, () => selfAssess(selfKey(s, i), v, group));
              b.dataset.v = v;
              group.appendChild(b);
            }
            item.appendChild(group);
          } else {
            item.appendChild(el('div', 'ex-note', 'En blanco: 0 puntos.'));
          }
        }
        box.appendChild(item);
      });
    },

    verbos(box, sec, s, { A, grades, want, done }) {
      sec.items.forEach((it, i) => {
        const key = `${s}.v.${i}`;
        if (!want(key)) return;
        const item = el('div', 'ex-item');
        item.dataset.key = key;
        const p = el('p', 'ex-blanks');
        p.appendChild(document.createTextNode(`${i + 1}. `));
        it.enunciado.split('___').forEach((part, j, all) => {
          p.appendChild(document.createTextNode(part));
          if (j === all.length - 1) return;
          const k = `${key}.${j}`;
          const f = field('input', 'ex-blank', A[k], (v) => set(k, v));
          f.disabled = done;
          f.setAttribute('aria-label', `Blanco ${j + 1}`);
          if (done) f.classList.add(grades.get(key).blanks[j] ? 'ok' : 'bad');
          p.appendChild(f);
        });
        item.appendChild(p);
        if (done) {
          const mine = it.blancos.map((_, j) => String(A[`${key}.${j}`] || '').trim() || '—').join(' / ');
          item.appendChild(correction(grades.get(key).ok, mine, it.blancos.map((b) => b.respuesta).join(' / '), it.explicacion));
        }
        box.appendChild(item);
      });
    },

    opcion(box, sec, s, { A, grades, want, done }) {
      sec.items.forEach((it, i) => {
        const key = `${s}.o.${i}`;
        if (!want(key)) return;
        const item = el('div', 'ex-item');
        item.dataset.key = key;
        item.appendChild(el('p', null, `${i + 1}. ${it.enunciado}`));
        const list = el('div', 'ex-options');
        it.opciones.forEach((o, j) => {
          const b = button(A[key] === j ? 'on' : null, `${'ABC'[j]}) ${o}`, () => {
            set(key, j);
            list.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
          });
          b.disabled = done;
          list.appendChild(b);
        });
        item.appendChild(list);
        if (done) item.appendChild(correction(grades.get(key).ok, A[key] === undefined ? '' : it.opciones[A[key]], it.opciones[it.correcta], it.explicacion));
        box.appendChild(item);
      });
    },

    reescribir(box, sec, s, { A, grades, want, done }) {
      sec.items.forEach((it, i) => {
        const key = `${s}.r.${i}`;
        if (!want(key)) return;
        const item = el('div', 'ex-item');
        item.dataset.key = key;
        const p = el('p', null, `${i + 1}. ${it.original}`);
        if (it.palabra) p.appendChild(el('b', 'ex-word', it.palabra.toUpperCase()));
        item.appendChild(p);
        const line = el('div', 'ex-rewrite');
        line.appendChild(el('span', 'ex-start', it.inicio));
        const f = field('textarea', 'ex-line', A[key], (v) => set(key, v));
        f.rows = 1;
        autoGrow(f);
        f.disabled = done;
        f.setAttribute('aria-label', `Seguí después de: ${it.inicio}`);
        f.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
        if (done) f.classList.add(grades.get(key).ok ? 'ok' : 'bad');
        line.appendChild(f);
        item.appendChild(line);
        if (done) item.appendChild(correction(grades.get(key).ok, A[key] ? `${it.inicio} ${A[key].trim()}` : '', `${it.inicio} ${it.respuesta}`, it.explicacion));
        box.appendChild(item);
      });
    },
    reported(...args) { SECTIONS.reescribir(...args); },

    writing(box, sec, s, { A, done }) {
      const optKey = `${s}.w.opt`, textKey = `${s}.w.text`;
      const picker = el('div', 'ex-options');
      const detail = el('div');
      const paint = () => {
        const n = A[optKey] || 0;
        picker.querySelectorAll('button').forEach((x, j) => x.classList.toggle('on', j === n));
        const o = sec.opciones[n];
        detail.innerHTML = '';
        detail.appendChild(el('p', null, o.consigna));
        const ul = el('ul');
        for (const x of o.incluir) ul.appendChild(el('li', null, x));
        detail.appendChild(ul);
        paintChecks();
      };
      sec.opciones.forEach((o, j) => {
        const b = button(null, o.titulo, () => { set(optKey, j); paint(); });
        b.disabled = done;
        picker.appendChild(b);
      });

      const counter = el('div', 'ex-count');
      const count = (v) => {
        const n = countWords(v);
        counter.textContent = `${n} palabras (entre ${sec.palabras_min} y ${sec.palabras_max})`;
        counter.classList.toggle('ok', n >= sec.palabras_min && n <= sec.palabras_max);
      };
      const area = field('textarea', 'ex-area ex-essay', A[textKey], (v) => { set(textKey, v); count(v); });
      area.rows = 12;
      area.disabled = done;
      area.setAttribute('autocapitalize', 'sentences');

      // checklist: qué recordar y qué puntos incluir
      const checks = el('div', 'ex-checks');
      function paintChecks() {
        const n = A[optKey] || 0;
        checks.innerHTML = '';
        checks.appendChild(el('b', null, 'Remember:'));
        const ul = el('ul');
        for (const x of sec.recordar) ul.appendChild(el('li', null, x));
        checks.appendChild(ul);
        checks.appendChild(el('b', null, 'Puntos a incluir:'));
        sec.opciones[n].incluir.forEach((x, j) => checks.appendChild(check(`${s}.w.chk.${n}.${j}`, x, A)));
      }
      box.append(picker, detail, area, counter, checks);
      paint();
      count(A[textKey]);

      if (done) {
        const model = el('div', 'ex-model');
        model.append(el('small', null, 'Modelo'));
        for (const p of sec.modelo.split(/\n\n+/)) model.appendChild(el('p', null, p));
        box.appendChild(model);
        if (String(A[textKey] || '').trim()) {
          box.appendChild(el('h4', null, 'Autoevaluación (0 a 2 cada criterio)'));
          for (const [c, label] of CRITERIOS) {
            const row = el('div', 'ex-rubric');
            row.dataset.c = c;
            row.appendChild(el('span', null, label));
            const group = el('div', 'ex-self');
            for (const v of [0, 1, 2]) {
              const b = button(A[rubricKey(s, c)] === v ? 'on' : null, String(v), () => selfAssess(rubricKey(s, c), v, group));
              b.dataset.v = v;
              group.appendChild(b);
            }
            row.appendChild(group);
            box.appendChild(row);
          }
        } else {
          box.appendChild(el('div', 'ex-note', 'Writing en blanco: 0 puntos.'));
        }
      }
    },

    speaking(box, sec, s, { A }) {
      box.appendChild(parDeFotos(sec.imagenes));
      const ol = el('ol');
      for (const q of sec.preguntas) ol.appendChild(el('li', null, q));
      box.appendChild(ol);
      const timer = el('div', 'ex-timer big');
      let left = 120;
      const label = el('b', null, mmss(left));
      const b = button(null, '▶ 2 minutos', () => {
        if (speakClock) { clearInterval(speakClock); speakClock = null; b.textContent = '▶ Seguir'; return; }
        if (!left) left = 120;
        label.textContent = mmss(left);
        b.textContent = '⏸ Pausa';
        speakClock = setInterval(() => {
          left--;
          label.textContent = mmss(left);
          if (left <= 0) { clearInterval(speakClock); speakClock = null; b.textContent = '↻ Otra vez'; sfx.medal(); }
        }, 1000);
      });
      timer.append(label, b);
      box.appendChild(timer);
      const d = el('details', 'ex-reveal');
      d.append(el('summary', null, 'Ver modelo'), el('div', 'ex-model', sec.modelo));
      box.appendChild(d);
      const checks = el('div', 'ex-checks');
      checks.appendChild(el('b', null, 'Checklist (no suma puntos):'));
      PASOS_SPEAKING.forEach((p, j) => checks.appendChild(check(`${s}.sp.${j}`, p, A)));
      box.appendChild(checks);
    },
  };

  function check(key, label, A) {
    const l = el('label', 'ex-check');
    const c = el('input');
    c.type = 'checkbox';
    c.checked = !!A[key];
    c.addEventListener('change', () => set(key, c.checked));
    l.append(c, el('span', null, label));
    return l;
  }

  // mi respuesta de reading con las palabras clave en verde (como ayuda para autoevaluarse)
  function highlight(mine, claves) {
    const d = el('div', 'ex-mine');
    d.appendChild(el('small', null, 'Tu respuesta'));
    const s = String(mine || '').trim();
    const p = el('div');
    if (!s) p.textContent = '(en blanco)';
    else {
      const esc = claves.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      s.split(new RegExp(`(${esc.join('|')})`, 'gi')).forEach((part, i) => p.appendChild(i % 2 ? el('mark', null, part) : document.createTextNode(part)));
    }
    d.appendChild(p);
    const found = claves.filter((c) => s.toLowerCase().includes(c.toLowerCase()));
    d.appendChild(el('div', 'ex-keys', `Claves: ${claves.map((c) => (found.includes(c) ? '✔ ' : '· ') + c).join('   ')}`));
    return d;
  }

  return { openList, open, pause, EXAMENES, get view() { return V; } };
}
