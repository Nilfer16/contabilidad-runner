// 📘 Teoría de Inglés: gramática (resumen_gramatica.md) y speaking (resumen_speaking.html).
// Es una capa que se abre encima de cualquier pantalla y al volver deja todo como estaba.
import gramatica from '../data/resumen_gramatica.md?raw';
import speaking from './speaking.js';
import { renderMarkdown, slug } from './md.js';
import { seccionDe } from './temas.js';
import { parDeFotos } from './fotos.js';
import { $, el } from '../ui.js';
import './theory.css';

let built = false;

function buildGrammar() {
  const { html, headings } = renderMarkdown(gramatica);
  const box = $('thGram');
  box.innerHTML = '';
  const index = el('details', 'th-index');
  index.id = 'thIndex';
  index.open = true;
  index.appendChild(el('summary', null, 'Índice'));
  for (const h of headings) {
    if (h.level < 2 || h.level > 3) continue;
    const b = el('button', 'th-link l' + h.level, h.text);
    b.addEventListener('click', () => jump(h.id));
    index.appendChild(b);
  }
  const doc = el('div', 'th-doc');
  doc.innerHTML = html;
  box.append(index, doc);
}

function buildSpeaking() {
  const box = $('thSpeak');
  box.innerHTML = '';
  box.appendChild(el('h1', null, 'Speaking: cómo comparar dos fotos'));
  const intro = el('p', 'lead');
  intro.innerHTML = speaking.intro;
  box.appendChild(intro);
  const part = (id, html) => {
    const s = el('section', 'sp-' + id);
    s.id = 'sp-' + id;
    s.innerHTML = html;
    box.appendChild(s);
    return s;
  };
  const nav = el('div', 'sp-nav');
  for (const [id, label] of [['formula', 'La fórmula'], ['frases', 'Frases por paso'], ['charla', 'Charlar'], ['practica', 'Practicar'], ['machete', 'Machete']]) {
    const b = el('button', null, label);
    b.addEventListener('click', () => jump('sp-' + id));
    nav.appendChild(b);
  }
  box.appendChild(nav);
  part('formula', speaking.formula);
  part('frases', speaking.frases);
  part('charla', speaking.charla);

  // práctica con los 3 pares de fotos
  const pr = part('practica', '');
  pr.appendChild(el('h2', null, speaking.practicaTitulo));
  const lead = el('p', 'lead'); lead.innerHTML = speaking.practicaIntro; pr.appendChild(lead);
  const tabs = el('div', 'sp-tabs');
  const set = el('div');
  const showSet = (par) => {
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.id === par.id));
    set.innerHTML = '';
    set.appendChild(parDeFotos(par.fotos));
    for (const [k, q, a] of par.preguntas) {
      const card = el('div', 'sp-q');
      card.append(el('span', 'sp-tag s' + k, speaking.pasos[k]), el('strong', null, q));
      card.appendChild(reveal('Ver ejemplo', a));
      set.appendChild(card);
    }
    set.appendChild(reveal('Ver la respuesta completa, todo junto', par.completa));
    const cierre = el('p', 'es'); cierre.innerHTML = speaking.practicaCierre; set.appendChild(cierre);
  };
  for (const par of speaking.pares) {
    const b = el('button', null, par.nombre);
    b.dataset.id = par.id;
    b.addEventListener('click', () => showSet(par));
    tabs.appendChild(b);
  }
  pr.append(tabs, set);
  showSet(speaking.pares[0]);

  part('machete', speaking.machete);
  // tablas que en el celular se apilan: cada celda necesita saber su columna
  for (const t of box.querySelectorAll('table.stack')) {
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent);
    for (const tr of t.querySelectorAll('tbody tr')) [...tr.children].forEach((td, i) => { td.dataset.l = heads[i] || ''; });
  }
}

function reveal(label, text) {
  const d = el('details', 'sp-reveal');
  d.append(el('summary', null, label), el('div', 'sp-ans', text));
  return d;
}

function jump(id) {
  const t = document.getElementById(id);
  if (t) t.scrollIntoView({ block: 'start' });
}

function setTab(tab) {
  $('thGram').classList.toggle('hidden', tab !== 'gram');
  $('thSpeak').classList.toggle('hidden', tab !== 'speak');
  document.querySelectorAll('#theory [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  $('thBody').scrollTop = 0;
}

// seccion: título de una sección de la gramática (para "Ver teoría")
export function openTheory(seccion) {
  if (!built) { buildGrammar(); buildSpeaking(); built = true; }
  $('theory').classList.remove('hidden');
  setTab('gram');
  $('thIndex').open = !seccion;
  if (seccion) {
    jump(slug(seccion));
  }
}

export function closeTheory() {
  $('theory').classList.add('hidden');
}

// link "Ver teoría" para poner debajo de una explicación
export function theoryLink(tema, unidad) {
  const b = el('button', 'theory-link', '📘 Ver teoría');
  b.type = 'button';
  b.addEventListener('click', () => openTheory(seccionDe(tema, unidad)));
  return b;
}

export function initTheory() {
  $('thBack').addEventListener('click', closeTheory);
  document.querySelectorAll('#theory [data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
}
