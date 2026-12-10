// Genera src/theory/speaking.js a partir de src/data/resumen_speaking.html, sin retocar los textos.
// Uso: node scripts/armar_speaking.js   (solo hace falta si cambia el HTML)
import { readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../src/data/resumen_speaking.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function section(id) {
  const m = new RegExp(`<section class="band" id="${id}">([\\s\\S]*?)</section>`).exec(html);
  if (!m) throw new Error('No está la sección ' + id);
  return m[1].trim();
}
const between = (a, b) => {
  const i = html.indexOf(a), j = html.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error('No encontré ' + a);
  return html.slice(i, j);
};

// los datos de la práctica están en el <script> del HTML
const code = between('const N={', 'const tabs=');
const { N, SETS } = runInNewContext(`${code}; ({ N, SETS });`, Object.create(null), { timeout: 1000 });
const PHOTO = { beach: 'playa', snow: 'montana', city: 'ciudad', lake: 'lago', library: 'biblioteca', concert: 'recital' };
const practica = section('practica');
const data = {
  intro: /<header class="band hero">[\s\S]*?<p>([\s\S]*?)<\/p>/.exec(html)[1],
  formula: section('formula'),
  frases: section('frases'),
  charla: section('charla'),
  machete: section('machete'),
  practicaTitulo: /<h2>([\s\S]*?)<\/h2>/.exec(practica)[1],
  practicaIntro: /<p class="lead">([\s\S]*?)<\/p>/.exec(practica)[1],
  practicaCierre: /<p class="yt">([\s\S]*?)<\/p>/.exec(html)[1],
  pasos: N,
  pares: SETS.map((s) => ({ id: s.id, nombre: s.name, fotos: [PHOTO[s.a], PHOTO[s.b]], preguntas: s.q, completa: s.full })),
};

writeFileSync(new URL('../src/theory/speaking.js', import.meta.url),
  `// Generado por scripts/armar_speaking.js desde src/data/resumen_speaking.html. No editar a mano.\nexport default ${JSON.stringify(data, null, 1)};\n`);
console.log(`✔ speaking.js: ${data.pares.length} pares de fotos, ${data.pares.reduce((n, p) => n + p.preguntas.length, 0)} preguntas.`);
