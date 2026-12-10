// Pruebas de lógica (sin navegador): corrección de asientos y calculadora.
import fs from 'fs';
import { buildCatalog, gradeEntry, accountMatches, normalize } from '../src/pg/match.js';
import { evaluate, parseAmount } from '../src/pg/calc.js';
const A = JSON.parse(fs.readFileSync(new URL('../src/data/asientos_contabilidad.json', import.meta.url))).asientos;
const cat = buildCatalog(A);
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// 1) los 28 asientos escritos perfecto dan bien (y en orden inverso también)
let good = 0;
for (const a of A) {
  const lines = a.lineas.map((l) => ({ lado: l.lado, cuenta: l.cuenta, nat: l.naturaleza, monto: l.monto }));
  const g1 = gradeEntry(a, lines, cat), g2 = gradeEntry(a, lines.slice().reverse(), cat);
  if (g1.allOk && g2.allOk) good++; else console.log('  no da bien:', a.id, JSON.stringify(g1.lines));
}
ok(good === A.length, `asientos perfectos correctos: ${good}/${A.length}`);

// 2) nombres con errores
const must = [
  ['deudores x venta', 'Deudores por ventas'], ['Deudores x ventas', 'Deudores por ventas'], ['DEUDORES POR VENTAS', 'Deudores por ventas'],
  ['deudores por vntas', 'Deudores por ventas'], ['deudores por venta', 'Deudores por ventas'],
  ['documentos a cobrar', 'Documentos a cobrar'], ['doc a cobrar', 'Documentos a cobrar'], ['obligaciones a cobrar', 'Documentos a cobrar'],
  ['intereses a devengar', 'Intereses (−) a devengar'], ['intereses a devengar', 'Intereses (+) a devengar'],
  ['Intereses negativos a devengar', 'Intereses (−) a devengar'], ['int. (+) a devengar', 'Intereses (+) a devengar'],
  ['banco cta cte', 'Banco c/c'], ['Banco', 'Banco c/c'], ['valores a depocitar', 'Valores a depositar'], ['cmv', 'CMV'],
  ['costo de mercaderias vendidas', 'CMV'], ['mercaderia', 'Mercaderías'], ['gastos de organizacion', 'Gastos de organización'],
];
for (const [u, c] of must) ok(accountMatches(u, c, cat).ok, `"${u}" = ${c}`);
const mustNot = [
  ['Proveedores', 'Documentos a pagar'], ['Acreedores varios', 'Documentos a pagar'], ['Proveedores', 'Acreedores varios'],
  ['Documentos a pagar', 'Documentos a cobrar'], ['Deudores varios', 'Deudores por ventas'], ['Intereses (+) devengados', 'Intereses (+) a devengar'],
  ['Intereses positivos a devengar', 'Intereses (−) a devengar'], ['Seguros devengados', 'Seguros (−) a devengar'], ['Caja', 'Banco c/c'], ['Ventas', 'Venta de bienes'],
];
for (const [u, c] of mustNot) ok(!accountMatches(u, c, cat).ok, `"${u}" ≠ ${c}`);

// 3) "intereses a devengar" con distintas naturalezas en m2-0409 (va AVP+)
const m2 = A.find((a) => a.id === 'm2-0409');
const base = m2.lineas.map((l) => ({ lado: l.lado, cuenta: l.cuenta, nat: l.naturaleza, monto: l.monto }));
const withNat = (nat) => base.map((l) => (l.cuenta.startsWith('Intereses') ? { ...l, cuenta: 'intereses a devengar', nat } : l));
ok(gradeEntry(m2, withNat('AVP+'), cat).allOk, 'm2-0409 con "intereses a devengar" AVP+ → bien');
ok(!gradeEntry(m2, withNat('AVA+'), cat).allOk, 'm2-0409 con "intereses a devengar" AVA+ → mal');
// "Proveedores" en lugar de "Documentos a pagar" (m3-1009)
const m3 = A.find((a) => a.id === 'm3-1009');
const prov = m3.lineas.map((l) => ({ lado: l.lado, cuenta: l.cuenta === 'Documentos a pagar' ? 'Proveedores' : l.cuenta, nat: l.naturaleza, monto: l.monto }));
const gp = gradeEntry(m3, prov, cat);
ok(!gp.allOk && gp.lines.filter((x) => !x.ok).length === 1, 'm3-1009 con "Proveedores" en vez de "Documentos a pagar" → esa línea mal');
// monto con redondeo
const cc = A.find((a) => a.id === 'm2-cierre-compra');
ok(gradeEntry(cc, cc.lineas.map((l) => ({ lado: l.lado, cuenta: l.cuenta, nat: l.naturaleza, monto: 763 })), cat).allOk, 'm2-cierre-compra: 763 en vez de 762,67 se acepta (±1)');
ok(!gradeEntry(cc, cc.lineas.map((l) => ({ lado: l.lado, cuenta: l.cuenta, nat: l.naturaleza, monto: 880 })), cat).allOk, 'm2-cierre-compra: 880 se rechaza');
// renglón de más
ok(!gradeEntry(m2, [...base, { lado: 'D', cuenta: 'Caja', nat: 'A+', monto: 1 }], cat).allOk, 'un renglón de más → mal');

// 4) calculadora
const cases = [['22000*0,04*2', 1760], ['(18000-7000)*0,03*1,5', 495], ['1760*26/60', 762.6666667], ['6400*31/60', 3306.6666667], ['22000×4%×2', 1760], ['-(2+3)*2', -10], ['100÷8', 12.5]];
for (const [e, r] of cases) { const v = evaluate(e); ok(Math.abs(v - r) < 1e-6, `${e} = ${v}`); }
let threw = 0; for (const e of ['2+', '(3', '1/0', '2..3', 'alert(1)']) { try { evaluate(e); } catch { threw++; } }
ok(threw === 5, 'expresiones inválidas no se evalúan');
const fmt = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
ok(fmt.format(Math.round(1760 * 26 / 60 * 100) / 100) === '762,67' && fmt.format(1234.56) === '1.234,56' && fmt.format(200000) === '200.000', 'formato argentino: 762,67 · 1.234,56 · 200.000');
for (const [s, v] of [['1.848', 1848], ['762,67', 762.67], ['$ 5.040', 5040], ['80000', 80000], ['3306.67', 3306.67]]) ok(parseAmount(s) === v, `respuesta "${s}" = ${v}`);

// ---------- Inglés: corrección de lo escrito ----------
const { checkWritten } = await import('../src/pg/texto.js');
const leer = (n) => JSON.parse(fs.readFileSync(new URL('../src/data/' + n, import.meta.url)));
const EN = [...leer('preguntas_ingles.json'), ...leer('preguntas_ingles_extra.json')];
let n = 0, badEn = [];
for (const q of EN) for (const a of [q.respuesta, ...q.aceptadas]) { n++; if (!checkWritten(a, q.respuesta, q.aceptadas)) badEn.push(q.id); }
ok(!badEn.length, `inglés: las ${n} respuestas y variantes del archivo se aceptan`);
// ninguna opción incorrecta pasa como escrita
const colada = [];
for (const q of EN) q.opciones.forEach((o, i) => { if (i !== q.correcta && checkWritten(o, q.respuesta, q.aceptadas)) colada.push(`${q.id}:${o}`); });
ok(!colada.length, 'inglés: ninguna opción incorrecta se acepta ' + colada.join(' '));
const w = (id, txt) => { const q = EN.find((x) => x.id === id); return checkWritten(txt, q.respuesta, q.aceptadas); };
ok(w(16, '  i WANT a   new phone  '), 'mayúsculas y espacios de más');
ok(w(16, 'I want a new phone!'), 'puntuación final distinta');
ok(w(10, 'doesn’t work') && w(10, 'does not work'), 'apóstrofe tipográfico y variante aceptada');
ok(w(70, "When I get home I'll call you"), 'sin la coma');
ok(w(176, "She can't be at home I saw her at the gym"), 'sin los puntos');
ok(!w(30, 'leaved'), '"leaved" es error');
ok(!w(12, 'geting'), 'error de ortografía gramatical es error');
ok(!w(14, 'do not like') && !w(37, 'I did not use to like vegetables'), 'contracción no listada no vale');
ok(!w(30, 'had left') && !w(110, 'built in 1990'), 'ni una palabra de más ni de menos');
ok(!w(30, ''), 'vacío es error');
ok(w(60, 'time I have seen the sea\u200B') && w(60, '\u200Etime I have seen the sea\uFFFC'), 'caracteres invisibles no cuentan');
ok(w(60, 'time l have seen the sea') && w(60, "time l've seen the sea"), 'una "l" suelta vale como "I"');
ok(!w(60, 'time I have seen the seal'), 'una letra de más sigue siendo error');

// ---------- mazo sin repetición ----------
const { drawFromDeck, deckLeft, deckKey } = await import('../src/deck.js');
{
  const ids = Array.from({ length: 34 }, (_, i) => String(i));
  const deck = {};
  let vueltas = true, seguidas = false, prev = null;
  for (let v = 0; v < 50; v++) {
    const round = new Set();
    for (let i = 0; i < ids.length; i++) {
      const id = drawFromDeck(deck, ids, {});
      if (id === prev) seguidas = true;
      prev = id; round.add(id);
    }
    if (round.size !== ids.length) vueltas = false;
  }
  ok(vueltas, 'mazo: en cada vuelta salen las 34 antes de repetir');
  ok(!seguidas, 'mazo: nunca la misma dos veces seguidas, ni al volver a mezclar');
  // partida que cruza el final del mazo: lo errado no se repite en la misma partida
  let repetidas = 0;
  for (let v = 0; v < 300; v++) {
    const d = { seen: ids.slice(0, 30), last: '29' };
    const session = new Set();
    const got = [];
    for (let i = 0; i < 12; i++) got.push(drawFromDeck(d, ids, { session, failed: (x) => x === got[0] }));
    if (new Set(got).size !== got.length) repetidas++;
  }
  ok(repetidas === 0, 'mazo: en una misma partida no se repite aunque se vuelva a mezclar');
  let antes = 0;
  for (let v = 0; v < 2000; v++) {
    const d = {};
    const orden = ids.map(() => drawFromDeck(d, ids, { failed: (x) => x === '7' }));
    antes += orden.indexOf('7');
  }
  ok(antes / 2000 < 10, `mazo: la errada sale antes (puesto medio ${(antes / 2000 + 1).toFixed(1)} de 34)`);
  ok(deckLeft({ seen: ['1', '2'] }, [1, 2, 3, 4]) === 2, 'mazo: cuenta las que faltan ver');
  ok(drawFromDeck({}, ['a']) === 'a' && drawFromDeck({ seen: ['a'], last: 'a' }, ['a']) === 'a', 'mazo de una sola carta no se traba');
  ok(/^[a-z0-9_-]+$/.test(deckKey('pg', 'tema', 'so / such')) && /^[a-z0-9_-]+$/.test(deckKey('pg', 'tema', 'Deducción')), 'mazo: nombres seguros para guardar');
}

// ---------- examen modelo ----------
const { scoreExam, countWords } = await import('../src/exam/score.js');
const EXAMS = leer('examenes_ingles.json').examenes;
function perfecto(ex) {
  const a = {};
  ex.secciones.forEach((sec, s) => {
    if (sec.tipo === 'reading') {
      sec.tf.forEach((it, i) => { a[`${s}.tf.${i}`] = it.respuesta; });
      sec.preguntas.forEach((it, i) => { a[`${s}.q.${i}`] = it.modelo; a[`${s}.qs.${i}`] = 1; });
    }
    if (sec.tipo === 'verbos') sec.items.forEach((it, i) => it.blancos.forEach((b, j) => { a[`${s}.v.${i}.${j}`] = b.respuesta; }));
    if (sec.tipo === 'opcion') sec.items.forEach((it, i) => { a[`${s}.o.${i}`] = it.correcta; });
    if (sec.tipo === 'reescribir' || sec.tipo === 'reported') sec.items.forEach((it, i) => { a[`${s}.r.${i}`] = it.respuesta; });
    if (sec.tipo === 'writing') { a[`${s}.w.text`] = sec.modelo; for (const c of ['contenido', 'parrafos', 'tiempos', 'conectores', 'gramatica']) a[`${s}.wc.${c}`] = 2; }
  });
  return a;
}
for (const ex of EXAMS) {
  const full = scoreExam(ex, perfecto(ex)), empty = scoreExam(ex, {});
  ok(full.total === 70 && full.nota === 10 && !full.pending && empty.total === 0, `${ex.id}: todo bien = 70/70 (nota 10), en blanco = 0`);
  const w = ex.secciones.find((x) => x.tipo === 'writing');
  const n = countWords(w.modelo);
  console.log(`   ${ex.id}: el writing modelo tiene ${n} palabras`);
  const flojas = [];
  ex.secciones.forEach((sec) => (sec.items || []).forEach((it) => (it.blancos || [it]).forEach((b) => {
    for (const x of b.aceptadas || []) if (!checkWritten(x, b.respuesta, b.aceptadas)) flojas.push(x);
  })));
  ok(!flojas.length, `${ex.id}: todas las variantes aceptadas pasan`);
}

console.log(fails ? `\n${fails} FALLAS` : '\nTODO OK');
process.exitCode = fails ? 1 : 0;
