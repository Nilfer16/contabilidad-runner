// Pruebas de la v4 en 390×844: mazo sin repetición, teoría, examen modelo y sin conexión.
// Uso: node tests/v4.mjs [url]
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
const APP = process.argv[2] || 'http://localhost:4173/';
mkdirSync('shots', { recursive: true });
const out = (n) => `shots/v4-${n}.png`;
const EXAMS = JSON.parse(readFileSync(new URL('../src/data/examenes_ingles.json', import.meta.url))).examenes;
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errors = [];
let offline = false;

// progreso como lo guarda la versión publicada hoy (v3, sin mazos ni exámenes)
const blankSub = () => ({ runner: { bestHits: 0, bestStreak: 0, byMode: {}, legacyBest: 0, legacyByMode: {} }, totalGames: 0, history: [], q: {}, pg: { items: {}, cats: {}, answered: 0 }, streak: { count: 0, lastDay: '' } });
const V3 = { v: 3, updatedAt: 9, muted: true, readFactor: 1, exams: { conta: '2026-12-09', ingles: '2026-12-17' }, subjects: { conta: blankSub(), ingles: blankSub() } };
Object.assign(V3.subjects.conta, { totalGames: 7, q: { 1: { s: 2, r: 0, w: 2, k: 0 } }, streak: { count: 4, lastDay: '2026-12-09' } });
V3.subjects.conta.runner.bestHits = 22;
Object.assign(V3.subjects.ingles, { totalGames: 3, q: { 12: { s: 1, r: 0, w: 1, k: 0 } }, history: [{ t: 1, h: 9, w: 3, st: 5, m: 'normal' }] });
V3.subjects.ingles.runner.bestHits = 14;
V3.subjects.ingles.pg.answered = 31;

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
await ctx.addInitScript(`try{ if(!localStorage.getItem('sembrado')){ localStorage.setItem('contaRunner.v1', ${JSON.stringify(JSON.stringify(V3))}); localStorage.setItem('sembrado','1'); } }catch(e){}`);
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !offline && !/fonts\.g/.test(m.text())) errors.push(m.text()); });
const data = () => page.evaluate(() => window.__store.data);
const noSideScroll = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return e.scrollWidth <= e.clientWidth + 1; }, sel);

await page.goto(APP);
await page.waitForTimeout(1200);
let d = await data();
const antes = d.subjects;
ok(antes.conta.runner.bestHits === 22 && antes.conta.totalGames === 7 && antes.conta.streak.count === 4 && antes.ingles.runner.bestHits === 14 && antes.ingles.pg.answered === 31 && antes.ingles.q['12'].w === 1 && antes.ingles.history.length === 1, 'progreso v3 intacto en las dos materias');
ok(antes.ingles.decks && antes.ingles.tests.history.length === 0, 'se agregan mazos y exámenes vacíos');
await page.click('[data-subj="conta"]');
ok(!(await page.isVisible('#goTheory')) && !(await page.isVisible('#goExam')), 'Contabilidad no muestra Teoría ni Examen');
await page.click('#home .back');
await page.click('[data-subj="ingles"]');
ok((await page.isVisible('#goTheory')) && (await page.isVisible('#goExam')), 'Inglés tiene Teoría y Examen modelo');
await page.screenshot({ path: out('01-inicio') });

// ---------- mazo ----------
await page.click('#goPg');
await page.click('#btnPickCat');
await page.click('.pg-cat:visible >> text=Paraphrasing');
const left = async () => page.textContent('#pgqInner .pg-left');
ok((await left()) === 'Paraphrasing: 125 sin ver', `contador: ${await left()}`);
const first = [await page.evaluate(() => window.__pg.state.item.id)];
await page.screenshot({ path: out('02-mazo') });
for (let i = 0; i < 20; i++) {
  await page.click('button:text-is("Ver opciones")');
  await page.click('.pg-opt >> nth=0');
  await page.click('.pg-feedback button:text-is("Siguiente ›")');
  first.push(await page.evaluate(() => window.__pg.state.item.id));
}
ok(new Set(first).size === 21 && (await left()) === 'Paraphrasing: 105 sin ver', `21 preguntas sin repetir (${await left()})`);
await page.reload();
await page.waitForTimeout(1000);
await page.click('[data-subj="ingles"]');
await page.click('#goPg');
await page.click('#btnPickCat');
await page.click('.pg-cat:visible >> text=Paraphrasing');
const rest = await page.evaluate((seen) => {
  const got = [window.__pg.state.item.id];
  for (let i = 0; i < 104; i++) { window.__pg.startCat('rewrite'); got.push(window.__pg.state.item.id); }
  return { total: new Set([...seen, ...got]).size, repeated: got.filter((x) => seen.includes(x)).length, left: document.querySelector('#pgqInner .pg-left').textContent };
}, first);
ok(rest.repeated === 0 && rest.total === 126 && rest.left === 'Paraphrasing: 0 sin ver', `el mazo sigue al volver a entrar: salen las 126 sin repetir (${rest.left})`);
const again = await page.evaluate(() => { const prev = window.__pg.state.item.id; window.__pg.startCat('rewrite'); return { same: window.__pg.state.item.id === prev, left: document.querySelector('#pgqInner .pg-left').textContent }; });
ok(!again.same && again.left === 'Paraphrasing: 125 sin ver', 'al terminarse se mezcla de nuevo, sin repetir la última');
await page.click('#pgqInner .back');
await page.click('#pgpick .back');
await page.click('#pg .back');
await page.click('#btnSettings');
await page.click('#btnResetDeck');
d = await data();
ok(!Object.keys(d.subjects.ingles.decks).length && d.subjects.ingles.pg.answered > 31 && d.subjects.ingles.q['12'], 'reiniciar el mazo no toca estadísticas');
await page.screenshot({ path: out('03-ajustes') });
await page.click('#setBack');

// Runner con mazo
await page.click('#goRunner');
await page.click('.mode-btn[data-mode="normal"]');
await page.waitForFunction(() => window.__game.S.phase === 'question', null, { timeout: 30000 });
ok((await page.textContent('#qleft')) === 'Partida normal: 314 sin ver', `Runner: ${await page.textContent('#qleft')}`);
// "Ver teoría" desde la pantalla de error del Runner
const lane = await page.evaluate(() => window.__run.deal.correctLane);
const cur = await page.evaluate(() => window.__game.S.lane);
const target = (lane + 1) % 3;
for (let i = 0; i < Math.abs(target - cur); i++) await page.keyboard.press(target > cur ? 'ArrowRight' : 'ArrowLeft');
await page.waitForSelector('#wrong:not(.hidden)', { timeout: 70000 });
await page.click('#wrong .theory-link');
ok(await page.isVisible('#theory'), 'Runner: "Ver teoría" abre la teoría');
await page.click('#thBack');
ok((await page.isVisible('#wrong')) && (await page.evaluate(() => window.__run.lives)) === 2, 'al volver sigue la misma pantalla de error');
await page.click('#btnWrongGo');
await page.click('#btnPause');
await page.click('#btnQuit');
await page.click('#btnMenu');
await page.click('#runmenu .back');

// ---------- teoría ----------
await page.click('#goTheory');
const th = await page.evaluate(() => ({ links: document.querySelectorAll('.th-link').length, tables: document.querySelectorAll('#thGram table').length, raw: /\*\*|~~/.test(document.getElementById('thGram').textContent) }));
ok(th.links > 40 && th.tables === 49 && !th.raw, `gramática: índice de ${th.links} secciones y ${th.tables} tablas`);
await page.screenshot({ path: out('04-teoria') });
await page.click('.th-link:text-is("La pasiva")');
const top = await page.evaluate(() => [...document.querySelectorAll('#thGram h3')].find((h) => h.textContent === 'La pasiva').getBoundingClientRect().top);
ok(top > 40 && top < 160, 'el índice lleva a la sección');
await page.screenshot({ path: out('05-teoria-tabla') });
const wide = await page.evaluate(() => ({ page: document.getElementById('thBody').scrollWidth <= 391, boxes: [...document.querySelectorAll('.th-table')].every((b) => b.getBoundingClientRect().right <= 390 && getComputedStyle(b).overflowX === 'auto') }));
ok(wide.page && wide.boxes, 'las tablas hacen scroll adentro y no ensanchan la pantalla');
await page.click('#theory [data-tab="speak"]');
ok((await page.locator('.sp-q').count()) === 6 && (await page.locator('#thSpeak .fotos img').count()) === 2, 'speaking: fotos y 6 preguntas');
await page.screenshot({ path: out('06-speaking') });
for (const [name, label] of [['Playa y montaña', 'playa'], ['Ciudad y lago', 'ciudad'], ['Biblioteca y recital', 'biblioteca']]) {
  await page.click(`.sp-tabs button:text-is("${name}")`);
  const good = await page.evaluate(() => [...document.querySelectorAll('#thSpeak .fotos img')].every((i) => i.complete && i.naturalWidth > 0));
  ok(good, `fotos de ${label} cargan`);
}
await page.click('.sp-q summary >> nth=0');
ok(await page.isVisible('.sp-q .sp-ans >> nth=0'), 'la respuesta se despliega');
await page.locator('#sp-practica').scrollIntoViewIfNeeded();
await page.screenshot({ path: out('07-practica') });
ok(await noSideScroll('#thBody'), 'speaking sin scroll horizontal');
await page.locator('#sp-machete').scrollIntoViewIfNeeded();
ok(await page.isVisible('#thSpeak .cheat'), 'está el machete');
await page.click('#thBack');
// "Ver teoría" desde el Preguntados
await page.click('#goPg');
await page.evaluate(() => { window.__pg.state.mode = 'cat'; window.__pg.presentItem(window.__pg.BANK.find((i) => i.temaName === 'Third conditional' && i.kind === 'mc')); });
await page.click('.pg-opt >> nth=0');
await page.click('.pg-feedback .theory-link');
const t3 = await page.evaluate(() => [...document.querySelectorAll('#thGram h3')].find((h) => h.textContent === 'Third conditional').getBoundingClientRect().top);
ok(t3 > 40 && t3 < 160, '"Ver teoría" abre la sección del tema');
await page.click('#thBack');
ok(await page.isVisible('.pg-feedback'), 'al volver queda la explicación');
await page.click('#pgqInner .back');
await page.click('#pgpick .back');
await page.click('#pg .back');

// ---------- examen modelo completo, con errores a propósito ----------
await page.click('#goExam');
ok((await page.locator('.ex-card').count()) === 4, 'lista con los 4 exámenes');
await page.screenshot({ path: out('08-lista') });
await page.click('.ex-card[data-exam="examen_1"]');
const ex = EXAMS[0];
await page.fill('.ex-name', 'Prueba');
await page.click('.ex-timer button');
await page.waitForTimeout(2200);
await page.click('.ex-timer button');
ok(/0:0[2-3]/.test(await page.textContent('.ex-timer b')), 'cronómetro anda y se pausa');
const item = (key) => `.ex-item[data-key="${key}"]`;
const sx = Object.fromEntries(ex.secciones.map((s, i) => [s.tipo, i]));
const R = ex.secciones[sx.reading];
// reading A: 1 mal de 5
for (let i = 0; i < R.tf.length; i++) {
  const val = i === 0 ? !R.tf[i].respuesta : R.tf[i].respuesta;
  await page.click(`${item(`${sx.reading}.tf.${i}`)} button:text-is("${val ? 'T' : 'F'}")`);
}
for (let i = 0; i < R.preguntas.length; i++) await page.fill(`${item(`${sx.reading}.q.${i}`)} textarea`, i === 4 ? 'I do not know' : R.preguntas[i].modelo);
await page.screenshot({ path: out('09-hoja') });
// verbos: un blanco mal en un ítem de 2 blancos y otro ítem entero mal
const V = ex.secciones[sx.verbos];
const two = V.items.findIndex((it) => it.blancos.length === 2);
const other = V.items.findIndex((it, i) => i !== two && it.blancos.length === 1);
for (let i = 0; i < V.items.length; i++) {
  const inputs = page.locator(`${item(`${sx.verbos}.v.${i}`)} input`);
  for (let j = 0; j < V.items[i].blancos.length; j++) {
    const wrong = (i === two && j === 0) || i === other;
    await inputs.nth(j).fill(wrong ? 'leaved' : V.items[i].blancos[j].respuesta);
  }
}
// opción: 2 mal
const O = ex.secciones[sx.opcion];
for (let i = 0; i < O.items.length; i++) {
  const c = i < 2 ? (O.items[i].correcta + 1) % 3 : O.items[i].correcta;
  await page.click(`${item(`${sx.opcion}.o.${i}`)} .ex-options button >> nth=${c}`);
}
// rewrite y reported: 1 mal en cada una; una con mayúsculas y punto
for (const tipo of ['reescribir', 'reported']) {
  const S = ex.secciones[sx[tipo]];
  for (let i = 0; i < S.items.length; i++) {
    const t = i === 0 ? 'wrong answer' : i === 1 ? `  ${S.items[i].respuesta.toUpperCase()}.` : S.items[i].respuesta;
    await page.fill(`${item(`${sx[tipo]}.r.${i}`)} textarea`, t);
  }
}
ok(await page.evaluate(() => [...document.querySelectorAll('.ex-line')].every((t) => t.scrollHeight <= t.clientHeight + 1)), 'rewrite: las respuestas largas se ven enteras');
await page.locator(item(`${sx.reescribir}.r.0`)).scrollIntoViewIfNeeded();
await page.screenshot({ path: out('10-rewrite') });
// writing
const W = ex.secciones[sx.writing];
await page.fill('.ex-essay', 'Hello world');
ok((await page.textContent('.ex-count')).startsWith('2 palabras') && !(await page.isVisible('.ex-count.ok')), 'contador de palabras (fuera de rango)');
const texto = Array(165).fill('word').join(' ');
await page.fill('.ex-essay', texto);
ok(await page.isVisible('.ex-count.ok'), 'contador en verde con 165 palabras');
await page.click(`.ex-essay >> xpath=.. >> button:text-is("${W.opciones[1].titulo}")`);
await page.click(`.ex-essay >> xpath=.. >> button:text-is("${W.opciones[0].titulo}")`);
// speaking
await page.locator('.ex-speaking').scrollIntoViewIfNeeded();
await page.click('.ex-speaking .ex-timer button');
await page.waitForTimeout(1300);
ok((await page.textContent('.ex-speaking .ex-timer b')) !== '2:00', 'speaking: cronómetro de 2 minutos');
await page.click('.ex-speaking .ex-timer button');
await page.click('.ex-speaking summary');
await page.click('.ex-speaking .ex-check >> nth=0');
await page.screenshot({ path: out('11-speaking') });
ok(await noSideScroll('#exam'), 'examen sin scroll horizontal');
// el borrador sobrevive a recargar la página
await page.reload();
await page.waitForTimeout(1000);
await page.click('[data-subj="ingles"]');
await page.click('#goExam');
ok((await page.textContent('.ex-card[data-exam="examen_1"]')).includes('En curso'), 'queda "En curso"');
await page.click('.ex-card[data-exam="examen_1"]');
ok((await page.inputValue('.ex-essay')) === texto && (await page.inputValue(`${item(`${sx.reported}.r.2`)} textarea`)) === ex.secciones[sx.reported].items[2].respuesta, 'las respuestas siguen ahí después de recargar');

await page.click('.ex-submit');
ok(await page.isVisible('.ex-scores'), 'entregar corrige');
ok((await page.textContent('.ex-scores')).includes('falta autoevaluar'), 'pide autoevaluar reading B y writing');
// reading B: 3 bien, 1 a medias, 1 mal
const marks = ['Bien', 'Bien', 'Bien', 'A medias', 'Mal'];
for (let i = 0; i < 5; i++) await page.click(`${item(`${sx.reading}.q.${i}`)} .ex-self button:text-is("${marks[i]}")`);
ok((await page.locator('.ex-mine mark').count()) >= 4, 'reading: las claves se marcan en verde');
// writing: 2 + 2 + 1 + 1 + 2 = 8
const crit = { contenido: 2, parrafos: 2, tiempos: 1, conectores: 1, gramatica: 2 };
for (const [c, v] of Object.entries(crit)) await page.click(`.ex-rubric[data-c="${c}"] button:text-is("${v}")`);
const table = await page.textContent('.ex-scores >> nth=0');
console.log('   ' + table.replace(/(\/ \d+)/g, '$1 | '));
ok(table.includes('Reading15 / 20') && table.includes('Verbos8,5 / 10') && table.includes('Opción8 / 10') && table.includes('Rewrite8 / 10') && table.includes('Reported8 / 10') && table.includes('Writing8 / 10'), 'puntaje por sección');
ok(table.includes('Total: 55,5 / 70 · nota 7,9'), 'total 55,5 / 70 = nota 7,9');
await page.screenshot({ path: out('12-resultado') });
await page.locator(item(`${sx.reading}.q.0`)).scrollIntoViewIfNeeded();
await page.screenshot({ path: out('13-correccion') });
d = await data();
const h = d.subjects.ingles.tests.history;
ok(h.length === 1 && h[0].total === 55.5 && h[0].sec.verbos === 8.5 && !h[0].pending, 'el intento queda guardado');
ok(Object.keys(d.subjects.conta.tests.history).length === 0, 'Contabilidad no recibe exámenes');

// rehacer lo que erré: 1 tf + 2 preguntas + 2 verbos + 2 opción + 1 + 1 = 9
await page.click('.ex-redo');
ok((await page.locator('.ex-item').count()) === 9 && !(await page.isVisible('.ex-essay')), `rehacer muestra solo lo errado (${await page.locator('.ex-item').count()} ítems)`);
await page.screenshot({ path: out('14-rehacer') });
await page.click(`${item(`${sx.reading}.tf.0`)} button:text-is("${R.tf[0].respuesta ? 'T' : 'F'}")`);
await page.click('.ex-submit');
ok((await page.textContent('.ex-submit')).includes('sin contestar'), 'avisa si quedan sin contestar');
await page.click('.ex-submit');
ok((await page.textContent('.ex-scores >> nth=0')).includes('Rehechas bien: 1 de 9'), 'corrige la vuelta de práctica');
d = await data();
ok(d.subjects.ingles.tests.history.length === 1, 'la práctica no se suma al historial');
await page.click('#exam .back');
const card = await page.textContent('.ex-card[data-exam="examen_1"]');
ok(card.includes('Mejor puntaje: 55,5 / 70 · nota 7,9') && !card.includes('En curso'), 'la lista muestra el mejor puntaje');
ok((await page.locator('.ex-attempt').count()) === 1, 'historial de intentos');
await page.screenshot({ path: out('15-historial') });

// los otros 3 exámenes abren y muestran todas sus partes
for (const e of EXAMS.slice(1)) {
  await page.click(`.ex-card[data-exam="${e.id}"]`);
  const n = e.secciones.reduce((t, s) => t + (s.tipo === 'reading' ? s.tf.length + s.preguntas.length : s.items ? s.items.length : 0), 0);
  ok((await page.locator('.ex-item').count()) === n && (await page.locator('.ex-sec').count()) === e.secciones.length, `${e.id}: ${e.secciones.length} secciones y ${n} ítems`);
  await page.click('#exam .back');
}
await page.click('#examlist .back');

// ---------- sin conexión ----------
await page.reload();
await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 });
offline = true;
await ctx.setOffline(true);
await page.reload();
await page.waitForTimeout(1500);
await page.click('[data-subj="ingles"]');
await page.click('#goTheory');
ok((await page.locator('#thGram table').count()) === 49, 'sin conexión: gramática');
await page.click('#theory [data-tab="speak"]');
ok(await page.evaluate(() => [...document.querySelectorAll('#thSpeak .fotos img')].every((i) => i.complete && i.naturalWidth > 0)), 'sin conexión: speaking con fotos');
await page.click('#thBack');
await page.click('#goExam');
await page.click('.ex-card[data-exam="examen_2"]');
await page.locator('.ex-speaking').scrollIntoViewIfNeeded();
ok(await page.evaluate(() => [...document.querySelectorAll('#exam .fotos img')].every((i) => i.complete && i.naturalWidth > 0)), 'sin conexión: examen con sus fotos');
await page.click('.ex-submit');
await page.click('.ex-submit');
ok((await page.textContent('.ex-scores >> nth=0')).includes('Total: 0 / 70'), 'sin conexión: entrega y corrige');
await ctx.setOffline(false);

ok(errors.length === 0, 'sin errores en la consola' + (errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''));
await browser.close();
