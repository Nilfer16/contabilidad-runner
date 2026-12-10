import bank from './data/preguntas_contabilidad.json';
import englishBase from './data/preguntas_ingles.json';
import englishExtra from './data/preguntas_ingles_extra.json';
import { ctx, store, needsReview, deckOf } from './storage.js';
import { drawFromDeck, deckLeft, deckKey } from './deck.js';

const english = [...englishBase, ...englishExtra];

// ---------- Contabilidad ----------
export const ALL = bank.preguntas;
export const MODULOS = bank.modulos;
export const BY_ID = new Map(ALL.map((q) => [q.id, q]));

// Preguntas que necesitan calculadora: no van en el Runner, pasan al Preguntados (categoría Calculá).
export const CALC_IDS = [176, 206, 207, 211, 212, 213];
export const RUNNER_QS = ALL.filter((q) => !CALC_IDS.includes(q.id));

// ---------- Inglés ----------
// El archivo no se modifica: acá solo se acomodan los campos a la forma que usa el juego
// (la correcta queda primera en `opciones`; después cada juego las vuelve a mezclar).
export const EN = english.map((q) => ({
  id: q.id,
  pregunta: q.pregunta,
  opciones: [q.opciones[q.correcta], ...q.opciones.filter((_, i) => i !== q.correcta)],
  explicacion: q.explicacion,
  prioridad: q.prioridad === 'puede_salir' ? 'puede' : q.prioridad,
  tema: q.tema,
  modulo: q.unidad,
  tipo: q.tipo,
  palabras: q.palabras || null,
  respuesta: q.respuesta,
  aceptadas: q.aceptadas || [],
  confianza: q.confianza,
  modelos: [],
}));
export const UNIDADES = Object.fromEntries(english.map((q) => [q.unidad, q.unidad_nombre]));

// ---------- materias ----------
const CONTA_MODES = {
  normal:  { name: 'Partida normal',        desc: 'Todo mezclado, con más peso a lo que se tomó' },
  modulo:  { name: 'Por módulo',            desc: 'Elegí uno o varios módulos' },
  tomadas: { name: 'Solo lo que se tomó',   desc: 'Preguntas de examen y de clase' },
  repaso:  { name: 'Repaso de errores',     desc: 'Lo que más erraste, hasta acertarlo 3 veces seguidas' },
  analice: { name: 'Analice la cuenta',     desc: 'Solo el módulo 9' },
};
const EN_MODES = {
  normal:  CONTA_MODES.normal,
  modulo:  { name: 'Por unidad',            desc: 'Elegí una o varias unidades' },
  tomadas: CONTA_MODES.tomadas,
  repaso:  CONTA_MODES.repaso,
};

export const SUBJECTS = {
  conta: {
    id: 'conta', name: 'Contabilidad', icon: '📒',
    all: ALL, runner: RUNNER_QS, byId: BY_ID,
    groups: MODULOS, group: 'Módulo', groupsPlural: 'módulos',
    modes: CONTA_MODES,
    pgDesc: 'Girá la ruleta: asientos, cálculos, teoría y más',
  },
  ingles: {
    id: 'ingles', name: 'Inglés', icon: '🔤',
    all: EN, runner: EN, byId: new Map(EN.map((q) => [q.id, q])),
    groups: UNIDADES, group: 'Unit', groupsPlural: 'unidades',
    modes: EN_MODES,
    pgDesc: 'Girá la ruleta: tenses, modals, paraphrasing, find the mistake y más',
  },
};
export const subject = (id = ctx.subject) => SUBJECTS[id];

const PRIO_W = { tomada: 3, clase: 3, puede: 1.5, poco: 0.7 };

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function reviewList(id = ctx.subject) {
  return SUBJECTS[id].runner.filter((q) => needsReview(q.id, id));
}

export function poolFor(mode, modules) {
  const list = subject().runner;
  switch (mode) {
    case 'modulo':  return list.filter((q) => modules.includes(q.modulo));
    case 'tomadas': return list.filter((q) => q.prioridad === 'tomada' || q.prioridad === 'clase');
    case 'repaso':  return reviewList();
    case 'analice': return list.filter((q) => q.modulo === 9);
    default:        return list.slice();
  }
}

// Reparte preguntas de un modo con un mazo guardado: salen todas antes de repetir una.
export class Deck {
  constructor(mode, modules = []) {
    this.mode = mode;
    this.modules = modules;
    this.subject = ctx.subject;
    this.pool = poolFor(mode, modules);
    this.key = mode === 'modulo' ? deckKey('run', mode, modules.slice().sort((a, b) => a - b).join('-')) : deckKey('run', mode);
    this.session = new Set();   // lo que ya salió en esta partida
    this.queue = [];            // preguntas forzadas (para las pruebas)
  }

  get size() { return this.pool.length; }
  get left() { return deckLeft(deckOf(this.key, this.subject), this.pool.map((q) => q.id)); }

  next() {
    if (this.queue.length) return this.queue.shift();
    if (!this.pool.length) return null;
    const byId = new Map(this.pool.map((q) => [String(q.id), q]));
    const weighted = this.mode === 'normal';
    const id = drawFromDeck(deckOf(this.key, this.subject), [...byId.keys()], {
      failed: (i) => needsReview(byId.get(i).id, this.subject),
      weight: (i) => (weighted ? PRIO_W[byId.get(i).prioridad] || 1 : 1),
      session: this.session,
    });
    store.save();
    return byId.get(id);
  }

  // en repaso, lo que ya se acertó 3 veces seguidas sale del pool
  answered(q) {
    if (this.mode === 'repaso' && !needsReview(q.id, this.subject)) this.pool = this.pool.filter((x) => x !== q);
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
      if (!m.length) return { text: 'EXAMEN', cls: 'chip-tomada' };
      const label = m.length > 1 ? 'modelos ' + m.join(', ') : 'modelo ' + m[0];
      return { text: 'EXAMEN · ' + label, cls: 'chip-tomada' };
    }
    case 'clase': return { text: 'CLASE', cls: 'chip-clase' };
    case 'puede': return { text: 'PUEDE SALIR', cls: 'chip-puede' };
    default:      return { text: 'POCO PROBABLE', cls: 'chip-poco' };
  }
}
