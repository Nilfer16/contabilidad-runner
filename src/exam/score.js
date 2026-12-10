// Corrección y puntaje del examen modelo (sin pantalla, para poder probarlo).
// `a` son las respuestas: { clave: valor }. La clave es "seccion.tipo.item(.blanco)".
import { checkWritten } from '../pg/texto.js';

export const CRITERIOS = [
  ['contenido', 'Contenido (todos los puntos)'],
  ['parrafos', 'Párrafos'],
  ['tiempos', 'Tiempos verbales variados'],
  ['conectores', 'Conectores'],
  ['gramatica', 'Gramática y ortografía'],
];
export const PASOS_SPEAKING = ['Describí', 'Ambiente', 'Especulé', 'Comparé', 'Opiné', 'Terminé con una pregunta'];

const text = (a, k) => String(a[k] || '').trim();
export const rubricKey = (s, c) => `${s}.wc.${c}`;
export const selfKey = (s, i) => `${s}.qs.${i}`;

// Cada ítem corregible: { key, sec, tipo, max, score, ok, pending }
export function gradeItems(exam, a) {
  const items = [];
  exam.secciones.forEach((sec, s) => {
    const P = sec.puntos || 0;
    if (sec.tipo === 'reading') {
      sec.tf.forEach((it, i) => {
        const key = `${s}.tf.${i}`, max = P / 2 / sec.tf.length, ok = a[key] === it.respuesta;
        items.push({ key, sec: s, tipo: 'tf', i, max, score: ok ? max : 0, ok });
      });
      sec.preguntas.forEach((it, i) => {
        const key = `${s}.q.${i}`, max = P / 2 / sec.preguntas.length;
        const empty = !text(a, key);
        const self = empty ? 0 : a[selfKey(s, i)];           // 1 bien · 0,5 a medias · 0 mal
        const pending = self === undefined;
        items.push({ key, sec: s, tipo: 'q', i, max, score: pending ? 0 : max * self, ok: self === 1, pending });
      });
    } else if (sec.tipo === 'verbos') {
      sec.items.forEach((it, i) => {
        const max = P / sec.items.length;
        const blanks = it.blancos.map((b, j) => checkWritten(a[`${s}.v.${i}.${j}`], b.respuesta, b.aceptadas));
        const right = blanks.filter(Boolean).length;
        items.push({ key: `${s}.v.${i}`, sec: s, tipo: 'v', i, max, score: (max * right) / blanks.length, ok: right === blanks.length, blanks });
      });
    } else if (sec.tipo === 'opcion') {
      sec.items.forEach((it, i) => {
        const key = `${s}.o.${i}`, max = P / sec.items.length, ok = a[key] === it.correcta;
        items.push({ key, sec: s, tipo: 'o', i, max, score: ok ? max : 0, ok });
      });
    } else if (sec.tipo === 'reescribir' || sec.tipo === 'reported') {
      sec.items.forEach((it, i) => {
        const key = `${s}.r.${i}`, max = P / sec.items.length, ok = checkWritten(a[key], it.respuesta, it.aceptadas);
        items.push({ key, sec: s, tipo: 'r', i, max, score: ok ? max : 0, ok });
      });
    } else if (sec.tipo === 'writing') {
      const empty = !text(a, `${s}.w.text`);
      const vals = CRITERIOS.map(([c]) => (empty ? 0 : a[rubricKey(s, c)]));
      const pending = vals.some((v) => v === undefined);
      const score = vals.reduce((t, v) => t + (v || 0), 0);
      items.push({ key: `${s}.w.text`, sec: s, tipo: 'w', i: 0, max: P, score, ok: !pending && score === P, pending });
    }
  });
  return items;
}

const round = (x) => Math.round(x * 100) / 100;

// Puntaje por sección y total (el speaking no suma).
export function scoreExam(exam, a) {
  const items = gradeItems(exam, a);
  const sections = [];
  exam.secciones.forEach((sec, s) => {
    if (!sec.puntos) return;
    const mine = items.filter((it) => it.sec === s);
    sections.push({
      s, tipo: sec.tipo,
      score: round(mine.reduce((t, it) => t + it.score, 0)),
      max: sec.puntos,
      pending: mine.filter((it) => it.pending).length,
    });
  });
  const total = round(sections.reduce((t, x) => t + x.score, 0));
  const max = sections.reduce((t, x) => t + x.max, 0);
  return { items, sections, total, max, nota: Math.round((total / max) * 100) / 10, pending: sections.reduce((t, x) => t + x.pending, 0) };
}

// cuántas respuestas quedan en blanco antes de entregar
export function blankCount(exam, a, only) {
  let n = 0;
  const want = (key) => !only || only.has(key);
  exam.secciones.forEach((sec, s) => {
    const count = (key, empty) => { if (want(key) && empty) n++; };
    if (sec.tipo === 'reading') {
      sec.tf.forEach((_, i) => count(`${s}.tf.${i}`, a[`${s}.tf.${i}`] === undefined));
      sec.preguntas.forEach((_, i) => count(`${s}.q.${i}`, !text(a, `${s}.q.${i}`)));
    } else if (sec.tipo === 'verbos') {
      sec.items.forEach((it, i) => count(`${s}.v.${i}`, it.blancos.some((_, j) => !text(a, `${s}.v.${i}.${j}`))));
    } else if (sec.tipo === 'opcion') {
      sec.items.forEach((_, i) => count(`${s}.o.${i}`, a[`${s}.o.${i}`] === undefined));
    } else if (sec.tipo === 'reescribir' || sec.tipo === 'reported') {
      sec.items.forEach((_, i) => count(`${s}.r.${i}`, !text(a, `${s}.r.${i}`)));
    } else if (sec.tipo === 'writing') {
      count(`${s}.w.text`, !text(a, `${s}.w.text`));
    }
  });
  return n;
}

export const countWords = (t) => String(t || '').split(/\s+/).filter((w) => /[A-Za-z0-9À-ÿ]/.test(w)).length;

export const fmtScore = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
