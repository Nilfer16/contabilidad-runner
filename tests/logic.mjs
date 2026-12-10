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
const EN = JSON.parse(fs.readFileSync(new URL('../src/data/preguntas_ingles.json', import.meta.url)));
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

console.log(fails ? `\n${fails} FALLAS` : '\nTODO OK');
process.exitCode = fails ? 1 : 0;
