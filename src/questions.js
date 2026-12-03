import bank from './data/preguntas_contabilidad.json';
import { store, needsReview } from './storage.js';

export const ALL = bank.preguntas;
export const MODULOS = bank.modulos;
export const BY_ID = new Map(ALL.map((q) => [q.id, q]));

// Preguntas que necesitan calculadora: no van en el Runner, pasan al Preguntados (categoría Calculá).
export const CALC_IDS = [176, 206, 207, 211, 212, 213];
export const RUNNER_QS = ALL.filter((q) => !CALC_IDS.includes(q.id));

export const MODES = {
  normal:  { name: 'Partida normal',        desc: 'Todo mezclado, con más peso a lo que se tomó' },
  modulo:  { name: 'Por módulo',            desc: 'Elegí uno o varios módulos' },
  tomadas: { name: 'Solo lo que se tomó',   desc: 'Preguntas de examen y de clase' },
  repaso:  { name: 'Repaso de errores',     desc: 'Lo que más erraste, hasta acertarlo 3 veces seguidas' },
  analice: { name: 'Analice la cuenta',     desc: 'Solo el módulo 9' },
};

const PRIO_W = { tomada: 3, clase: 3, puede: 1.5, poco: 0.7 };

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Orden ponderado sin repetición (Efraimidis–Spirakis).
function weightedOrder(list, wfn) {
  return list
    .map((q) => ({ q, k: Math.pow(Math.random(), 1 / Math.max(0.01, wfn(q))) }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.q);
}

export function reviewList() {
  return RUNNER_QS.filter((q) => needsReview(q.id));
}

export function poolFor(mode, modules) {
  switch (mode) {
    case 'modulo':  return RUNNER_QS.filter((q) => modules.includes(q.modulo));
    case 'tomadas': return RUNNER_QS.filter((q) => q.prioridad === 'tomada' || q.prioridad === 'clase');
    case 'repaso':  return reviewList();
    case 'analice': return RUNNER_QS.filter((q) => q.modulo === 9);
    default:        return RUNNER_QS.slice();
  }
}

// Reparte preguntas de un modo: no repite hasta pasar por todas.
export class Deck {
  constructor(mode, modules = []) {
    this.mode = mode;
    this.modules = modules;
    this.pool = poolFor(mode, modules);
    this.queue = [];
    this.reinsert = [];   // [{ q, at }] repaso: la errada vuelve a salir pronto
    this.count = 0;
    this.last = null;
  }

  get size() { return this.pool.length; }

  refill() {
    let order;
    if (this.mode === 'normal') {
      order = weightedOrder(this.pool, (q) => PRIO_W[q.prioridad] * (needsReview(q.id) ? 2 : 1));
    } else if (this.mode === 'repaso') {
      order = weightedOrder(this.pool, (q) => {
        const e = store.data.q[q.id] || { w: 1, k: 0 };
        return 1 + e.w * 2 + (3 - e.k);
      });
    } else {
      order = shuffle(this.pool.slice());
    }
    if (order.length > 1 && order[0] === this.last) order.push(order.shift());
    this.queue = order;
  }

  next() {
    this.count++;
    const due = this.reinsert.findIndex((r) => r.at <= this.count);
    if (due >= 0) {
      const { q } = this.reinsert.splice(due, 1)[0];
      if (needsReview(q.id)) return (this.last = q);
    }
    if (!this.queue.length) this.refill();
    return (this.last = this.queue.shift());
  }

  // En repaso, una pregunta errada vuelve a aparecer en 3–5 preguntas.
  missed(q) {
    if (this.mode !== 'repaso') return;
    this.reinsert.push({ q, at: this.count + 3 + Math.floor(Math.random() * 3) });
  }

  answered(q) {
    if (this.mode !== 'repaso') return;
    // si ya se acertó 3 veces seguidas, sale del repaso
    if (!needsReview(q.id)) this.pool = this.pool.filter((x) => x !== q);
    if (needsReview(q.id)) this.reinsert.push({ q, at: this.count + 5 + Math.floor(Math.random() * 4) });
  }
}

// Mezcla las opciones: devuelve los textos por carril y el carril correcto.
export function dealOptions(q) {
  const idx = shuffle([0, 1, 2]);
  return { lanes: idx.map((i) => q.opciones[i]), correctLane: idx.indexOf(0) };
}

export function chipFor(q) {
  switch (q.prioridad) {
    case 'tomada': {
      const m = q.modelos || [];
      const label = m.length > 1 ? 'modelos ' + m.join(', ') : 'modelo ' + (m[0] || '?');
      return { text: 'EXAMEN · ' + label, cls: 'chip-tomada' };
    }
    case 'clase': return { text: 'CLASE', cls: 'chip-clase' };
    case 'puede': return { text: 'PUEDE SALIR', cls: 'chip-puede' };
    default:      return { text: 'POCO PROBABLE', cls: 'chip-poco' };
  }
}
