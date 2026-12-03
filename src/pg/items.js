// Banco de ítems del Preguntados, armado SOLO a partir de los dos archivos de datos.
import asientosData from '../data/asientos_contabilidad.json';
import { ALL, CALC_IDS, BY_ID } from '../questions.js';
import { parseAmount } from './calc.js';

export const ASIENTOS = asientosData.asientos;
export const ASIENTO_BY_ID = new Map(ASIENTOS.map((a) => [a.id, a]));

export const CATS = [
  { id: 'asiento', icon: '✍️', name: 'Armá el asiento', color: '#0DDC62', ink: '#04220f' },
  { id: 'calcula', icon: '🧮', name: 'Calculá', color: '#2F7BFF', ink: '#ffffff' },
  { id: 'teoria', icon: '📚', name: 'Teoría', color: '#FF8A1F', ink: '#2b1500' },
  { id: 'defini', icon: '📖', name: 'Definí', color: '#A14BFF', ink: '#ffffff' },
  { id: 'clasifica', icon: '🏷️', name: 'Clasificá la cuenta', color: '#FFD23F', ink: '#3b2c00' },
  { id: 'variacion', icon: '🔄', name: 'Variación patrimonial', color: '#FF4D6D', ink: '#ffffff' },
  { id: 'devenga', icon: '📅', name: 'Devengá', color: '#14C8C8', ink: '#032b2b' },
];
export const CAT_BY_ID = Object.fromEntries(CATS.map((c) => [c.id, c]));

export const NATS = ['A+', 'A−', 'P+', 'P−', 'PN+', 'PN−', 'RP+', 'RP−', 'RN+', 'RN−', 'AVA+', 'AVA−', 'AVP+', 'AVP−'];
export const NAT_NAMES = { A: 'Activo', P: 'Pasivo', PN: 'Patrimonio neto', RP: 'Resultado positivo', RN: 'Resultado negativo', AVA: 'Ajuste de valuación del activo', AVP: 'Ajuste de valuación del pasivo' };
// Saldo según la naturaleza (resumen: activo y R− deudor; pasivo, PN y R+ acreedor; los ajustes funcionan al revés que la cuenta que regularizan)
export const SALDO = { A: 'Deudor', RN: 'Deudor', AVP: 'Deudor', P: 'Acreedor', PN: 'Acreedor', RP: 'Acreedor', AVA: 'Acreedor' };
export const VARIACIONES = { VP: 'Permutativa', VM: 'Modificativa', VO: 'De origen' };
export const CLASIFS = { 'E.E': 'Egreso económico', 'E.F': 'Egreso financiero', 'I.E': 'Ingreso económico', 'I.F': 'Ingreso financiero' };
export const baseNat = (n) => n.replace(/[+−-]$/, '');

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (arr, n) => shuffle(arr.slice()).slice(0, n);
const isDevenga = (a) => a.id.includes('cierre') || ['profe-seguro-anual', 'profe-alquiler', 'profe-patentes'].includes(a.id);

// ---------- preguntas de opción múltiple del archivo de preguntas ----------
const DEF_RE = /^(¿\s*Qué (es|son)\b|Principio de\b)/i;
const TEORIA_QS = ALL.filter((q) => !CALC_IDS.includes(q.id) && q.modulo !== 9 && !DEF_RE.test(q.pregunta));
const DEF_QS = ALL.filter((q) => !CALC_IDS.includes(q.id) && DEF_RE.test(q.pregunta));
const M9_QS = ALL.filter((q) => q.modulo === 9 && !CALC_IDS.includes(q.id));

function mcFromPregunta(q, cat) {
  return {
    id: q.id, cat, kind: 'mc',
    prompt: q.pregunta,
    options: q.opciones.slice(), correct: 0,
    chip: q.prioridad, modelos: q.modelos, tema: `Módulo ${q.modulo} · ${q.tema}`,
    explanation: q.explicacion,
    answerText: q.opciones[0],
  };
}

// término para "unir con flechas": "¿Qué es un ente?" → "Ente"; "Principio de ente:" → "Principio de ente"
export function termOf(q) {
  let t = q.pregunta.replace(/^¿\s*Qué (es|son)\s+/i, '').replace(/^(un|una|el|la|los|las)\s+/i, '').replace(/[?:…]+\s*$/g, '').trim();
  t = t.replace(/\s*\(.*\)$/, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// ---------- asientos ----------
function asientoItem(a, cat) {
  return {
    id: `${cat === 'devenga' ? 'd' : 'a'}:${a.id}`, cat, kind: 'entry', asiento: a,
    prompt: a.enunciado, fuente: a.fuente, confirm: a.confianza === 'confirmar_con_profe', nota: a.nota,
  };
}

function haberItem(a) {
  const inEntry = new Set(a.lineas.map((l) => l.cuenta));
  const hab = a.lineas.filter((l) => l.lado === 'H');
  if (!hab.length) return null;
  return {
    id: `h:${a.id}`, cat: 'asiento', kind: 'haber', asiento: a,
    prompt: a.enunciado, fuente: a.fuente, confirm: a.confianza === 'confirmar_con_profe', nota: a.nota,
    build() {
      const right = hab[Math.floor(Math.random() * hab.length)].cuenta;
      const others = [...new Set(ASIENTOS.flatMap((x) => x.lineas.map((l) => l.cuenta)))].filter((c) => !inEntry.has(c));
      const options = shuffle([right, ...pick(others, 2)]);
      return { options, correct: options.indexOf(right), question: '¿Qué cuenta va al Haber?' };
    },
  };
}

function montoItem(a) {
  // el renglón a completar: el que sale del cálculo, o el primero
  let idx = a.calculo ? a.lineas.findIndex((l) => Math.abs(l.monto - a.calculo.resultado) < 0.01) : -1;
  if (idx < 0) idx = 0;
  return {
    id: `m:${a.id}`, cat: 'asiento', kind: 'monto', asiento: a, blank: idx,
    prompt: a.enunciado, fuente: a.fuente, confirm: a.confianza === 'confirmar_con_profe', nota: a.nota,
    answer: a.lineas[idx].monto, calculo: a.calculo,
  };
}

function calcFromAsiento(a) {
  if (!a.calculo) return null;
  const l = a.lineas.find((x) => Math.abs(x.monto - a.calculo.resultado) < 0.01);
  if (!l) return null;
  return {
    id: `c:${a.id}`, cat: 'calcula', kind: 'calc',
    prompt: a.enunciado,
    question: `¿Cuál es el importe de «${l.cuenta}» (va al ${l.lado === 'D' ? 'Debe' : 'Haber'})?`,
    answer: a.calculo.resultado, formula: a.calculo.formula, pista: a.calculo.pista,
    explanation: a.explicacion, fuente: a.fuente, confirm: a.confianza === 'confirmar_con_profe', nota: a.nota,
  };
}

function calcFromPregunta(q) {
  return {
    id: q.id, cat: 'calcula', kind: 'calc',
    prompt: q.pregunta, question: 'Escribí el resultado.',
    answer: parseAmount(q.opciones[0]), answerText: q.opciones[0],
    formula: null, pista: null, explanation: q.explicacion,
    chip: q.prioridad, modelos: q.modelos, tema: `Módulo ${q.modulo} · ${q.tema}`,
  };
}

function natItems(a) {
  return a.lineas.map((l, i) => {
    const b = baseNat(l.naturaleza);
    const wrong = pick(Object.keys(NAT_NAMES).filter((k) => k !== b), 2);
    const opts = shuffle([b, ...wrong]);
    return {
      id: `n:${a.id}:${i}`, cat: 'clasifica', kind: 'mc',
      prompt: `En este asiento: «${a.enunciado}»`,
      question: `¿Cómo se clasifica por su naturaleza la cuenta «${l.cuenta}» (va al ${l.lado === 'D' ? 'Debe' : 'Haber'})?`,
      options: opts.map((k) => NAT_NAMES[k]), correct: opts.indexOf(b),
      answerText: `${NAT_NAMES[b]} (${l.naturaleza}) · saldo ${SALDO[b].toLowerCase()}`,
      explanation: `En el asiento «${a.fuente}» la cuenta «${l.cuenta}» es ${l.naturaleza}: ${NAT_NAMES[b].toLowerCase()} que ${l.naturaleza.endsWith('+') ? 'aumenta' : 'disminuye'}. Saldo ${SALDO[b].toLowerCase()}.`,
      fuente: a.fuente, confirm: a.confianza === 'confirmar_con_profe', nota: a.nota,
    };
  });
}

function saldoItems(a) {
  return a.lineas.map((l, i) => {
    const b = baseNat(l.naturaleza);
    const opts = ['Deudor', 'Acreedor'];
    return {
      id: `s:${a.id}:${i}`, cat: 'clasifica', kind: 'mc',
      prompt: `En este asiento: «${a.enunciado}»`,
      question: `La cuenta «${l.cuenta}» es ${NAT_NAMES[b].toLowerCase()}. ¿Qué saldo tiene?`,
      options: opts, correct: opts.indexOf(SALDO[b]),
      answerText: SALDO[b],
      explanation: 'Activo y resultado negativo: saldo deudor. Pasivo, PN y resultado positivo: saldo acreedor. Las cuentas de ajuste de valuación funcionan al revés que la cuenta que regularizan (AVP deudor, AVA acreedor).',
      fuente: a.fuente, confirm: a.confianza === 'confirmar_con_profe', nota: a.nota,
    };
  });
}

function variacionItem(a) {
  return {
    id: `v:${a.id}`, cat: 'variacion', kind: 'variacion', asiento: a,
    prompt: a.enunciado, fuente: a.fuente, confirm: a.confianza === 'confirmar_con_profe', nota: a.nota,
  };
}

function unirItem() {
  // se arma al momento con 4 definiciones cortas
  return {
    id: 'u:defini', cat: 'defini', kind: 'match', untracked: true,
    build() {
      const pool = DEF_QS.filter((q) => q.opciones[0].length <= 60);
      const chosen = [];
      const terms = new Set();
      for (const q of shuffle(pool.slice())) {
        const t = termOf(q).toLowerCase();
        if (terms.has(t)) continue;
        terms.add(t); chosen.push(q);
        if (chosen.length === 4) break;
      }
      return { pairs: chosen.map((q) => ({ id: q.id, term: termOf(q), def: q.opciones[0], q })) };
    },
  };
}

// ---------- banco completo ----------
export function buildBank() {
  const bank = [];
  for (const a of ASIENTOS) {
    bank.push(asientoItem(a, 'asiento'));
    const h = haberItem(a); if (h) bank.push(h);
    bank.push(montoItem(a));
    const c = calcFromAsiento(a); if (c) bank.push(c);
    bank.push(...natItems(a), ...saldoItems(a));
    bank.push(variacionItem(a));
    if (isDevenga(a)) bank.push(asientoItem(a, 'devenga'));
  }
  for (const id of CALC_IDS) bank.push(calcFromPregunta(BY_ID.get(id)));
  for (const q of TEORIA_QS) bank.push(mcFromPregunta(q, 'teoria'));
  for (const q of DEF_QS) bank.push(mcFromPregunta(q, 'defini'));
  bank.push(unirItem());
  for (const q of M9_QS) bank.push(mcFromPregunta(q, 'clasifica'));
  return bank;
}

export const BANK = buildBank();
export const ITEM_BY_ID = new Map(BANK.map((it) => [String(it.id), it]));
export function itemsOf(cat) { return BANK.filter((it) => it.cat === cat); }
