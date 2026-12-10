// Pruebas de la v2 en un celular de 390×844 (Edge + Playwright). Uso: node tests/run.mjs [url]
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
const APP = process.argv[2] || 'http://localhost:4173/';
mkdirSync('shots', { recursive: true });
const out = (n) => `shots/${n}.png`;
const ASIENTOS = JSON.parse(readFileSync(new URL('../src/data/asientos_contabilidad.json', import.meta.url), 'utf8')).asientos;

const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errors = [];

async function newPage(initScript) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  if (initScript) await ctx.addInitScript(initScript);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push(m.text()); });
  return page;
}

// =====================================================================
// 1) MIGRACIÓN: datos viejos (v1) sobreviven a la actualización
// =====================================================================
const V1 = {
  v: 1, updatedAt: 1, best: { overall: 2350, byMode: { normal: 2350, tomadas: 900 } }, bestCombo: 9, totalGames: 4,
  history: [
    { t: 1, s: 800, r: 6, w: 3, c: 4, m: 'normal' }, { t: 2, s: 2350, r: 14, w: 3, c: 9, m: 'normal' },
    { t: 3, s: 900, r: 7, w: 3, c: 5, m: 'tomadas' }, { t: 4, s: 300, r: 2, w: 3, c: 2, m: 'normal' },
  ],
  q: { 12: { s: 3, r: 1, w: 2, k: 0 }, 40: { s: 2, r: 2, w: 0, k: 2 } },
  streak: { count: 3, lastDay: '2026-12-02' }, muted: false,
};
{
  const page = await newPage(`try{ if(!sessionStorage.getItem('seeded')){ localStorage.setItem('contaRunner.v1', ${JSON.stringify(JSON.stringify(V1))}); sessionStorage.setItem('seeded','1'); } }catch(e){}`);
  await page.goto(APP);
  await page.waitForTimeout(1200);
  const all = await page.evaluate(() => window.__store.data);
  const d = all.subjects.conta;
  ok(all.v === 3, 'migración: los datos pasan a la versión 3');
  ok(d.runner.bestHits === 14 && d.runner.bestStreak === 9, `migración: récord de aciertos ${d.runner.bestHits} (14) y mejor racha ${d.runner.bestStreak} (9)`);
  ok(d.runner.legacyBest === 2350, 'migración: el récord viejo de puntos (2350) se conserva');
  ok(d.totalGames === 4 && d.history.length === 4 && d.history[1].h === 14, 'migración: historial de 4 partidas intacto');
  ok(d.q[12] && d.q[12].w === 2 && d.q[40].r === 2, 'migración: estadísticas por pregunta intactas');
  ok(d.runner.byMode.tomadas && d.runner.byMode.tomadas.hits === 7, 'migración: récord por modo (tomadas = 7)');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('contaRunner.v1')));
  ok(saved.v === 3 && saved.subjects.conta.history.length === 4, 'migración: queda guardado en el formato nuevo, sin borrar nada');
  const bk = await page.evaluate(() => JSON.parse(localStorage.getItem('contaRunner.backup') || 'null'));
  ok(bk && bk.v === 1 && bk.history.length === 4, 'migración: queda una copia de respaldo de los datos viejos');
  ok(all.subjects.ingles.totalGames === 0 && !Object.keys(all.subjects.ingles.q).length, 'migración: Inglés arranca vacío');
  await page.screenshot({ path: out('00-materias') });
  await page.click('[data-subj="conta"]');
  const home = await page.textContent('#homeRunnerStat');
  ok(home.includes('14') && home.includes('9'), `inicio muestra los récords migrados: "${home}"`);
  await page.screenshot({ path: out('01-inicio-migrado') });
  await page.click('#btnStats');
  await page.waitForTimeout(300);
  await page.screenshot({ path: out('02-estadisticas'), fullPage: false });
  await page.context().close();
}

// =====================================================================
// 2) RUNNER
// =====================================================================
const page = await newPage();
await page.goto(APP);
await page.waitForTimeout(1200);
await page.click('[data-subj="conta"]');
await page.screenshot({ path: out('03-inicio') });

// tiempo de lectura según el largo
const rs = await page.evaluate(() => {
  const qs = window.__runnerQs.slice().map((q) => ({ id: q.id, len: (q.pregunta + q.opciones.join('')).length, text: q.pregunta + q.opciones.join('') }));
  qs.sort((a, b) => a.len - b.len);
  const pick = [qs[0], qs[Math.floor(qs.length / 2)], qs[qs.length - 1]];
  return pick.map((p) => ({ id: p.id, len: p.len, s: window.__readSeconds(p.text, 1), s15: window.__readSeconds(p.text, 1.5), s2: window.__readSeconds(p.text, 2) }));
});
for (const r of rs) console.log(`   pregunta ${r.id}: ${r.len} caracteres → ${r.s.toFixed(1)} s (×1,5: ${r.s15.toFixed(1)} s · ×2: ${r.s2.toFixed(1)} s)`);
ok(rs[0].s < rs[1].s && rs[1].s < rs[2].s, 'una pregunta larga da más tiempo que una corta');
ok(rs.every((r) => Math.abs(r.s - Math.min(28, Math.max(8, 6 + r.len / 12))) < 1e-9), 'fórmula clamp(6 + caracteres/12, 8, 28)');
const movedOut = await page.evaluate(() => [176, 206, 207, 211, 212, 213].filter((id) => window.__runnerQs.some((q) => q.id === id)));
ok(movedOut.length === 0, 'las preguntas de cálculo 176, 206, 207, 211, 212, 213 ya no están en el Runner');
const kept = await page.evaluate(() => [214, 215, 25].filter((id) => window.__runnerQs.some((q) => q.id === id)));
ok(kept.length === 3, '214, 215 y 25 siguen en el Runner');

async function goLane(target) {
  const cur = await page.evaluate(() => window.__game.S.lane);
  const key = target > cur ? 'ArrowRight' : 'ArrowLeft';
  for (let i = 0; i < Math.abs(target - cur); i++) await page.keyboard.press(key);
}
const waitPhase = (p, timeout = 70000) => page.waitForFunction((p) => window.__game.S.phase === p, p, { timeout });

await page.click('#goRunner');
await page.waitForTimeout(300);
await page.screenshot({ path: out('04-runner-menu') });
await page.click('.mode-btn[data-mode="normal"]');
await waitPhase('question');
const noObs = await page.evaluate(() => {
  const g = window.__game;
  let names = [];
  g.scene && g.scene.traverse && g.scene.traverse((o) => names.push(o.name || ''));
  return { hasObsApi: 'spawnObstacleForTest' in g || 'obstacles' in g || 'coins' in g, coinsField: 'coins' in window.__run, scoreField: 'score' in window.__run, jump: 'jump' in g };
});
ok(!noObs.hasObsApi && !noObs.coinsField && !noObs.jump, 'Runner sin obstáculos, sin monedas y sin salto');
const first = await page.evaluate(() => ({ T: window.__run.qTiming.T, lane: window.__run.deal.correctLane, text: window.__run.q.pregunta + window.__run.deal.lanes.join(''), f: window.__store.data.readFactor }));
const expT = Math.min(28, Math.max(8, 6 + first.text.length / 12)) * (first.f || 1);
ok(Math.abs(first.T - expT) < 0.01, `pregunta en juego: ${first.text.length} caracteres → ${first.T.toFixed(1)} s hasta los portales (esperado ${expT.toFixed(1)})`);
await page.waitForTimeout(1500);
await page.screenshot({ path: out('05-runner-pregunta') });
const t0 = Date.now();
await goLane(first.lane);
await waitPhase('gap');
const realT = (Date.now() - t0) / 1000 + 1.5;
ok(realT >= first.T - 1, `tiempo real de lectura ${realT.toFixed(1)} s (no se recorta)`);
const afterOk = await page.evaluate(() => ({ right: window.__run.right, lives: window.__run.lives, streak: window.__run.streak, score: document.getElementById('score').textContent }));
ok(afterOk.right === 1 && afterOk.lives === 3 && afterOk.score === '1', `acierto: puntaje = aciertos (${afterOk.score}), vidas siguen en 3`);
await page.waitForTimeout(300);
await page.screenshot({ path: out('06-runner-acierto') });

await waitPhase('question');
const sec = await page.evaluate(() => window.__run.deal.correctLane);
await goLane((sec + 1) % 3);
await page.waitForSelector('#wrong:not(.hidden)', { timeout: 70000 });
await page.waitForTimeout(400);
await page.screenshot({ path: out('07-runner-error') });
const afterBad = await page.evaluate(() => ({ lives: window.__run.lives, wrong: window.__run.wrong, paused: window.__game.S.paused, right: window.__run.right }));
ok(afterBad.lives === 2 && afterBad.wrong === 1 && afterBad.right === 1, `responder mal resta una vida (${afterBad.lives})`);
ok(afterBad.paused, 'pausa con explicación al errar');
await page.click('#btnWrongGo');
// en el tramo libre no se pierde nada
await waitPhase('question');
const lv = await page.evaluate(() => window.__run.lives);
ok(lv === 2, 'entre preguntas no se pierden vidas (no hay obstáculos)');
await page.click('#btnPause');
await page.waitForTimeout(200);
await page.click('#btnQuit');
await page.waitForTimeout(500);
await page.screenshot({ path: out('08-runner-fin') });
const rec = await page.evaluate(() => window.__store.data.subjects.conta.runner);
ok(rec.bestHits >= 1, `récord de aciertos guardado: ${rec.bestHits}`);

// =====================================================================
// 3) CALCULADORA
// =====================================================================
await page.evaluate(() => window.__pg.open());
await page.waitForTimeout(300);
await page.evaluate(() => window.__pg.openCalc());
const calcCases = [
  ['22000×0,04×2', '1.760'],
  ['(18000−7000)×0,03×1,5', '495'],
  ['1760×26÷60', '762,67'],
  ['6400×31÷60', '3.306,67'],
];
for (const [expr, want] of calcCases) {
  await page.click('.ck:text-is("C")');
  for (const ch of expr) await page.click(`.ck:text-is("${ch}")`);
  const got = await page.textContent('#calcRes');
  ok(got === want, `calculadora (teclas en pantalla) ${expr} = ${got} (esperado ${want})`);
}
await page.screenshot({ path: out('09-calculadora') });
// con el teclado de la compu
await page.keyboard.press('Delete');
await page.keyboard.type('1760*26/60');
ok((await page.textContent('#calcRes')) === '762,67', 'calculadora con teclado físico: 1760*26/60 = 762,67');
await page.keyboard.press('Escape');

// =====================================================================
// 4) RULETA: nunca más de 2 veces seguidas la misma categoría
// =====================================================================
const sim = await page.evaluate(() => {
  const h = []; let maxRun = 1, run = 1;
  for (let i = 0; i < 20000; i++) {
    const c = window.__pg.nextCat(h); h.push(c);
    if (i && c === h[i - 1]) { run++; maxRun = Math.max(maxRun, run); } else run = 1;
  }
  const counts = {}; for (const c of h) counts[c] = (counts[c] || 0) + 1;
  return { maxRun, counts };
});
ok(sim.maxRun <= 2, `ruleta: 20.000 giros simulados, máximo seguidas = ${sim.maxRun}`);
console.log('   reparto:', JSON.stringify(sim.counts));
// giros reales con animación (forzando la historia a 2 iguales)
let realOk = true;
for (let i = 0; i < 4; i++) {
  await page.evaluate(() => { const S = window.__pg.state; S.spinHist = ['asiento', 'asiento']; window.__pg.open(); });
  await page.click('#btnSpin');
  if (i === 0) { await page.waitForTimeout(1200); await page.screenshot({ path: out('10-ruleta-girando') }); }
  await page.waitForSelector('#pgq:not(.hidden)', { timeout: 8000 });
  const last = await page.evaluate(() => window.__pg.state.spinHist.slice(-1)[0]);
  if (last === 'asiento') realOk = false;
}
ok(realOk, 'ruleta real: después de 2 «Armá el asiento» seguidos no sale un tercero');
await page.evaluate(() => window.__pg.open());
await page.waitForTimeout(300);
await page.screenshot({ path: out('11-ruleta') });

// =====================================================================
// 5) ARMÁ EL ASIENTO: los 28 bien escritos → correctos
// =====================================================================
async function fillEntry(itemId, lines, variacion, clas) {
  await page.evaluate((id) => { window.__pg.setMode('cat'); window.__pg.presentItem(window.__pg.ITEM_BY_ID.get(id)); }, itemId);
  return page.evaluate(async ({ lines, variacion, clas }) => {
    const fmt = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
    const box = document.getElementById('pgqInner');
    const btn = (txt) => [...box.querySelectorAll('button')].find((b) => b.textContent.trim() === txt);
    while (box.querySelectorAll('.ae-row').length < lines.length) btn('+ fila').click();
    const rows = box.querySelectorAll('.ae-row');
    lines.forEach((l, i) => {
      const r = rows[i];
      r.querySelectorAll('.ae-sbtn')[l.lado === 'D' ? 0 : 1].click();
      const acc = r.querySelector('.ae-acc'); acc.value = l.cuenta; acc.dispatchEvent(new Event('input'));
      r.querySelector(`.ae-nat[data-n="${l.naturaleza}"]`).click();
      const amt = r.querySelector('.pg-amount'); amt.value = typeof l.monto === 'string' ? l.monto : fmt.format(l.monto); amt.dispatchEvent(new Event('input'));
    });
    const segs = box.querySelectorAll('.pg-seg');
    [...segs[0].querySelectorAll('button')].find((b) => b.textContent.startsWith(variacion)).click();
    for (const c of clas) [...segs[1].querySelectorAll('button')].find((b) => b.textContent.startsWith(c)).click();
    btn('Corregir').click();
    const fb = box.querySelector('.pg-feedback');
    return {
      ok: fb && fb.classList.contains('ok'),
      rows: [...box.querySelectorAll('.ae-row')].map((r) => (r.querySelector('.ae-res') || {}).textContent),
    };
  }, { lines, variacion, clas });
}
let allGood = 0;
for (const a of ASIENTOS) {
  const lines = a.lineas.slice().reverse(); // en otro orden a propósito
  const r = await fillEntry('a:' + a.id, lines, a.variacion, a.clasificacion);
  if (r.ok) allGood++; else console.log('   ✘', a.id, r.rows);
}
ok(allGood === ASIENTOS.length, `los ${ASIENTOS.length} asientos escritos bien (en cualquier orden) dan correcto: ${allGood}/${ASIENTOS.length}`);
await page.waitForTimeout(200);
await page.screenshot({ path: out('12-asiento-corregido') });

// nombres mal escritos (con tolerancia)
const A = (id) => ASIENTOS.find((x) => x.id === id);
function withName(id, from, to) {
  const a = A(id);
  return a.lineas.map((l) => (l.cuenta === from ? { ...l, cuenta: to } : l));
}
for (const name of ['deudores por venta', 'Deudores x ventas', 'DEUDORES POR VENTAS', 'deudores por vntas']) {
  const r = await fillEntry('a:m3-nd', withName('m3-nd', 'Deudores por ventas', name), A('m3-nd').variacion, A('m3-nd').clasificacion);
  ok(r.ok, `"${name}" se acepta como Deudores por ventas → ${r.rows.join(' | ')}`);
}
for (const name of ['documentos a cobrar', 'doc a cobrar']) {
  const r = await fillEntry('a:m2-1209', withName('m2-1209', 'Documentos a cobrar', name), A('m2-1209').variacion, A('m2-1209').clasificacion);
  ok(r.ok, `"${name}" se acepta como Documentos a cobrar`);
}
{
  const r = await fillEntry('a:m3-1009', withName('m3-1009', 'Documentos a pagar', 'Proveedores'), A('m3-1009').variacion, A('m3-1009').clasificacion);
  ok(!r.ok, `"Proveedores" en lugar de "Documentos a pagar" → incorrecto (${r.rows.filter((x) => x && x.startsWith('✘')).join(' | ')})`);
  const r2 = await fillEntry('a:m3-1009', withName('m3-1009', 'Documentos a pagar', 'Acreedores varios'), A('m3-1009').variacion, A('m3-1009').clasificacion);
  ok(!r2.ok, '"Acreedores varios" en lugar de "Documentos a pagar" → incorrecto');
  await page.screenshot({ path: out('13-asiento-proveedores-mal') });
}
// monto con tolerancia ±1 y monto mal
{
  const a = A('m3-cierre-sep-int');
  const r = await fillEntry('a:' + a.id, a.lineas.map((l) => ({ ...l, monto: l.monto + 0.6 })), a.variacion, a.clasificacion);
  ok(r.ok, 'monto con diferencia de redondeo (±1) se acepta');
  const r2 = await fillEntry('a:' + a.id, a.lineas.map((l) => ({ ...l, monto: l.monto + 50 })), a.variacion, a.clasificacion);
  ok(!r2.ok, 'monto equivocado → incorrecto');
}

// editor vacío a 390 px (captura)
await page.evaluate(() => { window.__pg.setMode('wheel'); window.__pg.presentItem(window.__pg.ITEM_BY_ID.get('a:profe-alquiler')); });
await page.fill('.ae-row >> nth=0 >> .ae-acc', 'Alquileres (−) a devengar');
await page.click('.ae-row >> nth=0 >> .ae-nat[data-n="A+"]');
await page.fill('.ae-row >> nth=0 >> .pg-amount', '8.000');
await page.waitForTimeout(400);
await page.screenshot({ path: out('14-editor-asiento') });
const noTrunc = await page.evaluate(() => [...document.querySelectorAll('#pgq *')].filter((e) => getComputedStyle(e).textOverflow === 'ellipsis').length);
ok(noTrunc === 0, 'ningún texto se corta con "…"');
const minFont = await page.evaluate(() => {
  const els = [...document.querySelectorAll('#pgq .pg-prompt, #pgq .ae-acc, #pgq .ae-nat, #pgq .pg-amount, #pgq .pg-opt, #pgq .btn')];
  return Math.min(...els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
});
ok(minFont >= 16, `tamaño de letra mínimo en el editor: ${minFont}px (≥ 16)`);
const overflowX = await page.evaluate(() => document.getElementById('pgq').scrollWidth <= 390);
ok(overflowX, 'el editor entra en 390 px sin scroll horizontal');

// =====================================================================
// 6) OTRAS CATEGORÍAS (una de cada una)
// =====================================================================
const counts = await page.evaluate(() => {
  const c = {}; for (const it of window.__pg.BANK) c[it.cat] = (c[it.cat] || 0) + 1; return c;
});
console.log('   ítems por categoría:', JSON.stringify(counts));
ok(Object.keys(counts).length === 7 && Object.values(counts).every((n) => n > 0), 'las 7 categorías tienen ítems');

// Calculá
await page.evaluate(() => { window.__pg.setMode('cat'); window.__pg.presentItem(window.__pg.ITEM_BY_ID.get('c:m3-cierre-sep-int')); });
await page.screenshot({ path: out('15-calcula') });
const calcItem = await page.evaluate(() => window.__pg.ITEM_BY_ID.get('c:m3-cierre-sep-int').answer);
await page.fill('.pg-amount', String(Math.round(calcItem)).replace('.', ','));
await page.click('button:text-is("Comprobar")');
ok(await page.isVisible('.pg-feedback.ok'), `Calculá: ${calcItem} (redondeado) se acepta`);
await page.screenshot({ path: out('16-calcula-resuelto'), fullPage: false });
for (const id of [176, 206, 207, 211, 212, 213]) {
  const has = await page.evaluate((id) => window.__pg.ITEM_BY_ID.get(String(id))?.cat, id);
  ok(has === 'calcula', `pregunta ${id} está en Calculá`);
}
// Teoría (multiple choice)
await page.evaluate(() => { window.__pg.startCat('teoria'); });
await page.waitForTimeout(100);
await page.screenshot({ path: out('17-teoria') });
await page.click('.pg-opt >> nth=0');
ok(await page.isVisible('.pg-feedback'), 'Teoría: siempre muestra respuesta y explicación');
// Definí: unir con flechas
await page.evaluate(() => window.__pg.presentItem(window.__pg.ITEM_BY_ID.get('u:defini')));
const pairs = await page.evaluate(() => [...document.querySelectorAll('.mt-col:not(.right) .mt-item')].map((b) => b.dataset.id));
for (const id of pairs) {
  await page.click(`.mt-col:not(.right) .mt-item[data-id="${id}"]`);
  await page.click(`.mt-col.right .mt-item[data-id="${id}"]`);
  if (id === pairs[1]) await page.screenshot({ path: out('18-unir-flechas') });
}
ok(await page.isVisible('.pg-feedback.ok'), 'Definí: unir con flechas completo y correcto');
// Clasificá
await page.evaluate(() => window.__pg.startCat('clasifica'));
await page.screenshot({ path: out('19-clasifica') });
// Variación
await page.evaluate(() => window.__pg.presentItem(window.__pg.ITEM_BY_ID.get('v:m3-0509')));
await page.click('.pg-seg >> nth=0 >> button:has-text("VM")');
await page.click('.pg-seg >> nth=1 >> button:has-text("E.E")');
await page.click('.pg-seg >> nth=1 >> button:has-text("E.F")');
await page.click('button:text-is("Comprobar")');
ok(await page.isVisible('.pg-feedback.ok'), 'Variación: VM + E.E + E.F correcto en m3-0509');
await page.screenshot({ path: out('20-variacion') });
// Devengá
await page.evaluate(() => window.__pg.startCat('devenga'));
const dv = await page.evaluate(() => window.__pg.state.item.id);
ok(dv.startsWith('d:'), `Devengá muestra un asiento de devengamiento (${dv})`);
await page.screenshot({ path: out('21-devenga') });
// A confirmar con la profe
await page.evaluate(() => window.__pg.presentItem(window.__pg.ITEM_BY_ID.get('a:profe-dev-venta')));
ok(await page.isVisible('.chip-confirm'), 'chip gris "A confirmar con la profe" visible');
await page.screenshot({ path: out('22-a-confirmar') });

// repaso: lo errado vuelve
const rv = await page.evaluate(() => window.__pg.reviewCount());
ok(rv > 0, `repaso del Preguntados: ${rv} ítems errados pendientes`);
await page.evaluate(() => window.__pg.open());
await page.waitForTimeout(200);
await page.screenshot({ path: out('23-ruleta-dominio') });

// persistencia tras recargar
const before = await page.evaluate(() => JSON.stringify(window.__store.data.subjects.conta.pg.cats));
await page.reload();
await page.waitForTimeout(1000);
const after = await page.evaluate(() => JSON.stringify(window.__store.data.subjects.conta.pg.cats));
ok(before === after && after.length > 5, 'el progreso del Preguntados queda guardado al recargar');

ok(errors.length === 0, 'sin errores en la consola' + (errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''));
await browser.close();
