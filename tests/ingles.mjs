// Pruebas de Inglés, migración desde la v2 y modo sin conexión (390×844). Uso: node tests/ingles.mjs [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const APP = process.argv[2] || 'http://localhost:4173/';
mkdirSync('shots', { recursive: true });
const out = (n) => `shots/en-${n}.png`;
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errors = [];
let offline = false;

async function newContext(seed) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  if (seed) await ctx.addInitScript(`try{ if(!localStorage.getItem('sembrado')){ localStorage.setItem('contaRunner.v1', ${JSON.stringify(JSON.stringify(seed))}); localStorage.setItem('sembrado','1'); } }catch(e){}`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !offline && !/fonts\.g/.test(m.text())) errors.push(m.text()); });
  return { ctx, page };
}

// datos como los guarda la versión publicada hoy (v2)
const V2 = {
  v: 2, updatedAt: 5,
  runner: { bestHits: 31, bestStreak: 17, byMode: { normal: { hits: 31, streak: 17 } }, legacyBest: 2350, legacyByMode: {} },
  totalGames: 12, history: [{ t: 1, h: 31, w: 3, st: 17, m: 'normal' }, { t: 2, h: 8, w: 3, st: 4, m: 'tomadas' }],
  q: { 1: { s: 4, r: 1, w: 3, k: 0 }, 55: { s: 2, r: 2, w: 0, k: 2 } },
  pg: { items: { 'a:m3-nd': { s: 2, r: 0, w: 2, k: 0 } }, cats: { asiento: { recent: [1, 0, 1], k: 1, medal: true, right: 2, total: 3 } }, answered: 40 },
  streak: { count: 6, lastDay: '2026-12-09' }, muted: true, readFactor: 1.5,
};

const { ctx, page } = await newContext(V2);
await page.goto(APP);
await page.waitForTimeout(1200);
let d = await page.evaluate(() => window.__store.data);
const c = d.subjects.conta;
ok(d.v === 3 && c.runner.bestHits === 31 && c.runner.bestStreak === 17 && c.runner.legacyBest === 2350, 'migración v2: récords en Contabilidad');
ok(c.totalGames === 12 && c.history.length === 2, 'migración v2: historial intacto');
ok(c.q['1'].w === 3 && c.pg.items['a:m3-nd'].w === 2, 'migración v2: errores a repasar intactos');
ok(c.pg.answered === 40 && c.pg.cats.asiento.medal === true, 'migración v2: Preguntados y medallas intactos');
ok(c.streak.count === 6 && c.streak.lastDay === '2026-12-09', 'migración v2: racha intacta');
ok(d.muted === true && d.readFactor === 1.5, 'migración v2: ajustes intactos');
ok(d.exams.ingles === '2026-12-17' && d.exams.conta === '2026-12-09', 'fechas de examen por defecto');
const bk = await page.evaluate(() => JSON.parse(localStorage.getItem('contaRunner.backup')));
ok(bk.v === 2 && bk.runner.bestHits === 31, 'migración v2: copia de respaldo guardada');
await page.reload();
await page.waitForTimeout(900);
const again = await page.evaluate(() => window.__store.data.subjects.conta);
ok(JSON.stringify(again) === JSON.stringify(c), 'la migración no se repite ni cambia nada al recargar');
const contaAntes = JSON.stringify(again);
await page.screenshot({ path: out('01-materias') });

// ---------- banco ----------
const porUnidad = await page.evaluate(() => {
  const o = {}; for (const q of window.__subjects.ingles.all) o[q.modulo] = (o[q.modulo] || 0) + 1; return o;
});
const total = Object.values(porUnidad).reduce((a, b) => a + b, 0);
console.log('   preguntas por unidad:', JSON.stringify(porUnidad), '→ total', total);
ok(total === 315 && Object.keys(porUnidad).length === 10, '315 preguntas, 10 unidades');
ok((await page.textContent('#subjExam-ingles')).includes('Faltan'), `cuenta regresiva de Inglés: ${await page.textContent('#subjExam-ingles')}`);

await page.click('[data-subj="ingles"]');
ok((await page.textContent('#homeTitle')) === 'Inglés', 'inicio de Inglés');
ok((await page.textContent('#homeRunnerStat')) === 'Todavía no jugaste' && (await page.textContent('#homeReview')).startsWith('No tenés'), 'Inglés no hereda récords ni errores de Contabilidad');
await page.screenshot({ path: out('02-inicio') });

// ---------- fecha editable ----------
await page.click('#btnSettings');
await page.fill('#exam-ingles', '2026-12-20');
await page.dispatchEvent('#exam-ingles', 'change');
await page.screenshot({ path: out('03-ajustes') });
await page.click('#setBack');
ok((await page.textContent('#countdown')).includes('10 días'), `fecha de Inglés editable: ${await page.textContent('#countdown')}`);

// ---------- Runner ----------
await page.evaluate(() => { window.__store.data.readFactor = 1; });
await page.click('#goRunner');
ok((await page.locator('#modes .mode-btn').count()) === 4, 'Runner de Inglés: 4 modos');
await page.click('.mode-btn[data-mode="normal"]');
const waitPhase = (p) => page.waitForFunction((p) => window.__game.S.phase === p, p, { timeout: 70000 });
async function goLane(t) {
  const cur = await page.evaluate(() => window.__game.S.lane);
  for (let i = 0; i < Math.abs(t - cur); i++) await page.keyboard.press(t > cur ? 'ArrowRight' : 'ArrowLeft');
}
await waitPhase('question');
const r1 = await page.evaluate(() => ({ tema: document.getElementById('qtema').textContent, T: window.__run.qTiming.T, len: (window.__run.q.pregunta + (window.__run.q.palabras || []).join(' ') + window.__run.deal.lanes.join('')).length, lane: window.__run.deal.correctLane }));
ok(r1.tema.startsWith('Unit '), `Runner: ${r1.tema}`);
ok(Math.abs(r1.T - Math.min(28, Math.max(8, 6 + r1.len / 12))) < 0.01, `tiempo de lectura según largo: ${r1.len} caracteres → ${r1.T.toFixed(1)} s`);
// la próxima pregunta: una de "ordenar"
await page.evaluate(() => { window.__run.deck.queue.unshift(window.__subjects.ingles.all.find((q) => q.id === 74)); });
await goLane(r1.lane);
await waitPhase('gap');
await waitPhase('question');
ok((await page.locator('#qwords span').count()) === 7, 'ordenar: se muestran las 7 palabras arriba');
await page.waitForTimeout(1200);
await page.screenshot({ path: out('04-runner-ordenar') });
const fits = await page.evaluate(() => {
  const q = document.getElementById('qcard').getBoundingClientRect(), a = document.getElementById('answers').getBoundingClientRect();
  return a.top - q.bottom;
});
ok(fits > 120, `Runner: entre la pregunta y las respuestas quedan ${Math.round(fits)} px de pista`);
const lane = await page.evaluate(() => window.__run.deal.correctLane);
await goLane((lane + 1) % 3);
await page.waitForSelector('#wrong:not(.hidden)', { timeout: 70000 });
ok((await page.evaluate(() => window.__run.lives)) === 2, 'solo se pierde una vida al elegir mal');
await page.screenshot({ path: out('05-runner-error') });
await page.click('#btnWrongGo');
await page.click('#btnPause');
await page.click('#btnQuit');
d = await page.evaluate(() => window.__store.data);
ok(d.subjects.ingles.totalGames === 1 && d.subjects.ingles.q['74'].w === 1, 'la partida y el error quedan en Inglés');
ok(JSON.stringify(d.subjects.conta) === contaAntes, 'Contabilidad no cambió');

// ---------- Preguntados ----------
await page.evaluate(() => window.__pg.open());
const cats = await page.evaluate(() => window.__pg.CATS.map((c) => c.name));
ok(cats.length === 6, 'ruleta de Inglés: ' + cats.join(' · '));
const porCat = await page.evaluate(() => Object.fromEntries(window.__pg.CATS.map((c) => [c.id, window.__pg.BANK.filter((i) => i.cat === c.id).length])));
console.log('   ítems por categoría:', JSON.stringify(porCat));
ok(porCat.tenses + porCat.modals + porCat.passive + porCat.clauses === 315, 'las 315 entran en una categoría de tema');
ok(porCat.rewrite === 126 && porCat.mistake === 25, 'Paraphrasing = 126 (transformar), Find the mistake = 25 (error + ordenar)');
const run = await page.evaluate(() => {
  const h = []; let max = 1, r = 1;
  for (let i = 0; i < 5000; i++) { const c = window.__pg.nextCat(h); h.push(c); if (i && c === h[i - 1]) { r++; max = Math.max(max, r); } else r = 1; }
  return max;
});
ok(run <= 2, `ruleta: máximo ${run} seguidas`);
await page.screenshot({ path: out('06-ruleta') });
await page.click('#btnSpin');
await page.waitForSelector('#pgq:not(.hidden)', { timeout: 8000 });
ok(true, 'girar abre una pregunta de Inglés');

const present = (id, cat) => page.evaluate(({ id, cat }) => {
  window.__pg.setMode('cat');
  window.__pg.presentItem(window.__pg.BANK.find((i) => i.id === id && (!cat || i.cat === cat)));
}, { id, cat });
async function write(id, text) {
  await present(id);
  await page.fill('.en-input', text);
  await page.click('button:text-is("Comprobar")');
  return page.isVisible('.pg-feedback.ok');
}
// todas las de escribir, con la respuesta del archivo, por la interfaz
const written = await page.evaluate(() => {
  const res = { n: 0, bad: [] };
  window.__pg.setMode('cat');
  const done = new Set();
  for (const it of window.__pg.BANK.filter((i) => i.kind === 'write')) {
    if (done.has(it.id)) continue; done.add(it.id);
    window.__pg.presentItem(it);
    document.querySelector('.en-input').value = '  ' + it.answerText.toUpperCase() + ' ';
    [...document.querySelectorAll('#pgqInner button')].find((b) => b.textContent === 'Comprobar').click();
    res.n++;
    if (!document.querySelector('.pg-feedback.ok')) res.bad.push(it.id);
  }
  return res;
});
ok(written.n === 179 && !written.bad.length, `las ${written.n} de escribir se corrigen bien (mayúsculas y espacios de más) ${written.bad.join(',')}`);
ok(await write(10, 'doesn’t work'), 'apóstrofe del celular (’) vale');
ok(!(await write(30, 'leaved')), '"leaved" es error');
ok((await page.locator('.en-compare .wrow').count()) === 2, 'al errar: mi respuesta y la correcta lado a lado');
const side = await page.evaluate(() => { const [a, b] = document.querySelectorAll('.en-compare .wrow'); return Math.abs(a.getBoundingClientRect().top - b.getBoundingClientRect().top) < 2; });
ok(side, 'las dos cajas están una al lado de la otra');
ok((await page.textContent('.pg-feedback .wexp')).length > 20, 'muestra la explicación');
await page.screenshot({ path: out('07-escrita-mal') });
await present(74);
ok((await page.locator('#pgq .en-words span').count()) === 7, 'ordenar: palabras visibles en el Preguntados');
await page.screenshot({ path: out('08-ordenar') });
await page.click('button:text-is("Ver opciones")');
ok((await page.locator('.pg-opt').count()) === 3 && !(await page.isVisible('.en-input')), '"Ver opciones" la convierte en opción múltiple');
await page.click('.pg-opt:has-text("I will be working at 6 pm tomorrow")');
ok(await page.isVisible('.pg-feedback.ok'), 'elegir la opción correcta cuenta como acierto');
await present(1);
ok((await page.locator('.pg-opt').count()) === 3, 'las de "opcion" se responden eligiendo');
await page.screenshot({ path: out('09-opcion') });

// ---------- estadísticas ----------
await page.evaluate(() => window.__pg.open());
await page.click('#pg .back');
await page.click('#btnStats');
const temas = await page.evaluate(() => [...document.querySelectorAll('#themeBars .row')].map((r) => r.querySelectorAll('.lbl span')[1].textContent));
const unidades = await page.locator('#modBars .row').count();
ok(unidades === 10 && temas.length === 33, `estadísticas: ${unidades} unidades y ${temas.length} temas`);
const pcts = temas.filter((t) => t !== 'sin jugar').map((t) => parseInt(t, 10));
ok(pcts.every((p, i) => !i || pcts[i - 1] <= p) && temas.every((t, i) => (t === 'sin jugar') === (i >= pcts.length)), 'temas ordenados de peor a mejor (sin jugar al final)');
await page.locator('#themeSec').scrollIntoViewIfNeeded();
await page.screenshot({ path: out('10-estadisticas') });
const tema = await page.getAttribute('#themeBars .practice >> nth=0', 'data-tema');
await page.click('#themeBars .practice >> nth=0');
const inTema = await page.evaluate(() => [window.__pg.state.item.temaName, ...window.__pg.state.queue.map((i) => i.temaName)]);
ok(inTema.every((t) => t === tema), `"Practicar este tema" arma una tanda solo de "${tema}" (${inTema.length} preguntas)`);

// ---------- repaso mixto ----------
await page.evaluate(() => window.__pg.openMix());
const mix = await page.evaluate(() => [window.__pg.state.item.subj, ...window.__pg.state.queue.map((i) => i.subj)]);
ok(mix.length === 20 && mix.filter((s) => s === 'conta').length === 10, `repaso mixto: ${mix.length} preguntas, ${mix.filter((s) => s === 'conta').length} de Contabilidad y ${mix.filter((s) => s === 'ingles').length} de Inglés`);
await page.screenshot({ path: out('11-mixto') });
const before = await page.evaluate(() => ({ c: window.__store.data.subjects.conta.pg.answered, e: window.__store.data.subjects.ingles.pg.answered }));
const subj = await page.evaluate(() => {
  const it = window.__pg.BANK.find((i) => i.kind === 'mc');
  const other = window.__pg.ITEM_BY_ID && it;
  return other ? window.__pg.state.item.subj : null;
});
// responder la primera (la que sea) y ver que se anota en su materia
if (await page.locator('.pg-opt').count()) await page.click('.pg-opt >> nth=0');
else if (await page.locator('.en-input').count()) { await page.fill('.en-input', 'x'); await page.click('button:text-is("Comprobar")'); }
else if (await page.locator('.pg-amount').count() && await page.locator('button:text-is("Comprobar")').count()) { await page.fill('.pg-amount', '1'); await page.click('button:text-is("Comprobar")'); }
else if (await page.locator('button:text-is("Corregir")').count()) await page.click('button:text-is("Corregir")');
else { await page.click('.pg-seg button >> nth=0'); await page.click('button:text-is("Comprobar")'); }
const after = await page.evaluate(() => ({ c: window.__store.data.subjects.conta.pg.answered, e: window.__store.data.subjects.ingles.pg.answered }));
ok(subj === 'conta' ? after.c === before.c + 1 && after.e === before.e : after.e === before.e + 1 && after.c === before.c, `en el mixto cada respuesta se anota en su materia (era de ${subj})`);
const overflow = await page.evaluate(() => document.getElementById('pgq').scrollWidth <= 390);
ok(overflow, 'sin scroll horizontal a 390 px');

// ---------- sin conexión ----------
await page.reload();
await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 });
const cacheKeys = await page.evaluate(() => caches.keys());
ok(cacheKeys.includes('conta-runner-v4'), 'caché nueva: ' + cacheKeys.join(','));
offline = true;
await ctx.setOffline(true);
await page.reload();
await page.waitForTimeout(1500);
ok((await page.isVisible('#subjects')) && (await page.evaluate(() => window.__subjects.ingles.all.length)) === 315, 'sin conexión: la app abre con las 315 de Inglés');
for (const s of ['conta', 'ingles']) {
  await page.click(`[data-subj="${s}"]`);
  await page.click('#goPg');
  await page.click('#btnSpin');
  await page.waitForSelector('#pgq:not(.hidden)', { timeout: 8000 });
  ok(true, `sin conexión: Preguntados de ${s}`);
  await page.evaluate(() => window.__pg.open());
  await page.click('#pg .back');
  await page.click('#goRunner');
  await page.click('.mode-btn[data-mode="normal"]');
  await page.waitForFunction(() => window.__game.S.phase === 'question', null, { timeout: 20000 });
  ok((await page.textContent('#qtext')).length > 3, `sin conexión: Runner de ${s}`);
  await page.click('#btnPause');
  await page.click('#btnQuit');
  await page.click('#btnMenu');
  await page.click('#runmenu .back');
  await page.click('#home .back');
}
await ctx.setOffline(false);

// ---------- progreso guardado en la cuenta de Claude (formato anterior) ----------
{
  const cloud = await newContext(null);
  await cloud.ctx.addInitScript(`
    window.__doc = ${JSON.stringify(V2)};
    const ref = { get: async () => ({ exists: true, data: () => window.__doc }), set: async (d) => { window.__doc = d; } };
    window.claude = { use: async (n) => (n === 'db' ? { doc: () => ref } : { id: async () => 'u1' }) };
  `);
  await cloud.page.goto(APP);
  await cloud.page.waitForTimeout(1500);
  const r = await cloud.page.evaluate(() => ({ local: window.__store.data, doc: window.__doc }));
  ok(r.local.subjects.conta.runner.bestHits === 31 && r.local.subjects.conta.history.length === 2, 'nube: baja el progreso viejo bajo Contabilidad');
  ok(r.doc.v === 3 && r.doc.subjects.conta.totalGames === 12 && r.doc.subjects.conta.q['1'].w === 3, 'nube: lo vuelve a subir en el formato nuevo sin perder nada');
  await cloud.ctx.close();
}

ok(errors.length === 0, 'sin errores en la consola' + (errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''));
await browser.close();
