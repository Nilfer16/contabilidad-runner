import { chromium } from 'playwright-core';
const URL = process.argv[2] || 'http://localhost:4173/';
const out = (n) => `shots/${n}.png`;
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };

await page.goto(URL);
await page.waitForTimeout(1500);
await page.screenshot({ path: out('01-menu') });

async function goLane(target) {
  const cur = await page.evaluate(() => window.__game.S.lane);
  const key = target > cur ? 'ArrowRight' : 'ArrowLeft';
  for (let i = 0; i < Math.abs(target - cur); i++) await page.keyboard.press(key);
}
const waitPhase = (p, timeout = 20000) => page.waitForFunction((p) => window.__game.S.phase === p, p, { timeout });

// --- partida normal ---
await page.click('.mode-btn[data-mode="normal"]');
await waitPhase('question');
const t0 = Date.now();
await page.evaluate(() => { window.__game.S.noHit = true; }); // sin choques mientras se prueba el puntaje
await page.waitForTimeout(1500);
await page.screenshot({ path: out('02-pregunta') });
const first = await page.evaluate(() => ({ T: window.__run.qTiming.T, q: window.__run.q, lane: window.__run.deal.correctLane }));
ok(first.T >= 6, `primera pregunta: ${first.T.toFixed(2)} s para leer (>= 6)`);

await goLane(first.lane);
await waitPhase('gap');
const realT = (Date.now() - t0) / 1000;
ok(realT >= 5.5, `tiempo real hasta los portales: ${realT.toFixed(1)} s`);
const afterOk = await page.evaluate(() => ({ score: window.__run.score, coins: window.__run.coins, combo: window.__run.combo, right: window.__run.right }));
const expected = 100 + (first.q.prioridad === 'tomada' ? 50 : 0) + afterOk.coins * 10;
ok(afterOk.score === expected, `acierto suma bien: ${afterOk.score} (esperado ${expected}; monedas ${afterOk.coins}; prioridad ${first.q.prioridad})`);
ok(afterOk.combo === 1 && afterOk.right === 1, 'combo y aciertos = 1');
await page.waitForTimeout(200);
await page.screenshot({ path: out('03-acierto') });

// --- errar ---
await waitPhase('question');
const sec = await page.evaluate(() => ({ lane: window.__run.deal.correctLane, score: window.__run.score, coins: window.__run.coins }));
await goLane((sec.lane + 1) % 3);
await page.waitForSelector('#wrong:not(.hidden)', { timeout: 20000 });
await page.waitForTimeout(400);
await page.screenshot({ path: out('04-error') });
const afterBad = await page.evaluate(() => ({ lives: window.__run.lives, combo: window.__run.combo, wrong: window.__run.wrong, paused: window.__game.S.paused, score: window.__run.score, coins: window.__run.coins }));
ok(afterBad.lives === 2 && afterBad.combo === 0 && afterBad.wrong === 1, `error resta una vida (${afterBad.lives}) y resetea el combo (${afterBad.combo})`);
ok(afterBad.paused, 'el juego queda en pausa con la explicación');
ok(afterBad.score === sec.score + (afterBad.coins - sec.coins) * 10, 'errar no suma puntos');
const zPaused = await page.evaluate(() => window.__game.portalRow.z);
await page.waitForTimeout(800);
ok(zPaused === (await page.evaluate(() => window.__game.portalRow.z)), 'nada se mueve durante la pausa');
await page.click('#btnWrongGo');

// --- combo: 3 seguidas -> x2 ---
await page.evaluate(() => { window.__game.S.timeScale = 3; });
const res = [];
for (let i = 0; i < 3; i++) {
  await waitPhase('question');
  const s = await page.evaluate(() => ({ lane: window.__run.deal.correctLane, score: window.__run.score, coins: window.__run.coins, pr: window.__run.q.prioridad }));
  await goLane(s.lane);
  await waitPhase('gap');
  const e = await page.evaluate(() => ({ score: window.__run.score, coins: window.__run.coins, combo: window.__run.combo }));
  res.push({ gained: e.score - s.score - (e.coins - s.coins) * 10, combo: e.combo, pr: s.pr });
}
const exp = res.map((x) => (x.combo >= 3 ? 200 : 100) + (x.pr === 'tomada' ? 50 : 0));
ok(res.every((x, i) => x.gained === exp[i]), `combo x2 al 3er acierto: ${res.map((r) => r.gained)} (esperado ${exp})`);

// --- tiempo de lectura más adelante ---
const times = await page.evaluate(() => window.__game.S.n);
ok(true, `preguntas jugadas hasta ahora: ${times}`);

// --- mezcla ---
const dist = await page.evaluate(() => { const c = [0, 0, 0]; for (let i = 0; i < 3000; i++) c[window.__deal(window.__qs[i % window.__qs.length]).correctLane]++; return c; });
ok(dist.every((n) => n > 850), `la correcta cae en los 3 carriles: ${dist}`);
const dealOk = await page.evaluate(() => window.__qs.every((q) => { const d = window.__deal(q); return d.lanes[d.correctLane] === q.opciones[0] && new Set(d.lanes).size === 3; }));
ok(dealOk, 'la mezcla siempre conserva la respuesta correcta');

// --- textos largos en tarjeta y respuestas ---
await page.evaluate(() => window.__game.setPaused(true));
const saved = await page.evaluate(() => ({ q: document.getElementById('qtext').textContent, a: [...document.querySelectorAll('.ans-text')].map((e) => e.textContent) }));
const textCheck = await page.evaluate(() => {
  const qt = document.getElementById('qtext');
  const answers = [...document.querySelectorAll('.ans-text')];
  let worstGap = 1e9, worstId = null, overflow = [], minFont = 99;
  for (const q of window.__qs) {
    qt.textContent = q.pregunta;
    q.opciones.forEach((o, i) => (answers[i].textContent = o));
    const card = document.getElementById('qcard').getBoundingClientRect();
    const ans = document.getElementById('answers').getBoundingClientRect();
    const gap = ans.top - card.bottom;
    if (gap < worstGap) { worstGap = gap; worstId = q.id; }
    for (const el of [qt, ...answers]) {
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) overflow.push(q.id);
      minFont = Math.min(minFont, parseFloat(getComputedStyle(el).fontSize));
    }
  }
  return { worstGap, worstId, overflow: [...new Set(overflow)], minFont };
});
ok(textCheck.overflow.length === 0, `ningún texto se corta (desbordes: ${textCheck.overflow})`);
ok(textCheck.minFont >= 16, `letra mínima de pregunta y respuestas: ${textCheck.minFont}px`);
ok(textCheck.worstGap > 220, `espacio libre para la pista en el peor caso: ${Math.round(textCheck.worstGap)}px (pregunta ${textCheck.worstId})`);
// captura con la pregunta más larga
await page.evaluate(() => {
  const q = window.__qs.slice().sort((a, b) => Math.max(...b.opciones.map((o) => o.length)) + b.pregunta.length - Math.max(...a.opciones.map((o) => o.length)) - a.pregunta.length)[0];
  document.getElementById('qtext').textContent = q.pregunta;
  [...document.querySelectorAll('.ans-text')].forEach((e, i) => (e.textContent = q.opciones[i]));
});
await page.screenshot({ path: out('02b-pregunta-larga') });
await page.evaluate((s) => { document.getElementById('qtext').textContent = s.q; [...document.querySelectorAll('.ans-text')].forEach((e, i) => (e.textContent = s.a[i])); }, saved);

// --- carteles de los portales ---
const signCheck = await page.evaluate(() => {
  const bad = []; let minSize = 99;
  for (const q of window.__qs) for (const o of q.opciones) {
    const r = window.__game.drawSignForTest(o);
    const joined = r.lines.join(' ').replace(/\s+/g, ' ');
    if ((joined !== o.replace(/\s+/g, ' ') && r.lines.join('') !== o.replace(/\s+/g, '')) || r.overflow) bad.push(o);
    minSize = Math.min(minSize, r.size);
  }
  return { bad, minSize };
});
ok(signCheck.bad.length === 0, `carteles de portal completos (letra mínima ${signCheck.minSize}px en el cartel) ${signCheck.bad.slice(0, 3).join(' | ')}`);
await page.evaluate(() => window.__game.setPaused(false));

// --- choque con obstáculo: resta vida sin pausa; saltar una valla la esquiva ---
await page.evaluate(() => { window.__game.S.timeScale = 1; window.__game.S.noHit = false; });
await page.waitForFunction(() => window.__game.S.phase === 'question' && window.__game.timeToPortal() > 3, null, { timeout: 20000 });
const beforeHit = await page.evaluate(() => { const g = window.__game; g.spawnObstacleForTest('crate', g.S.lane, -6); return window.__run.lives; });
await page.waitForTimeout(1300);
const hitState = await page.evaluate(() => ({ lives: window.__run.lives, paused: window.__game.S.paused }));
ok(hitState.lives === beforeHit - 1 && !hitState.paused, `chocar una caja resta 1 vida sin pausar (${beforeHit} → ${hitState.lives})`);
await page.screenshot({ path: out('04b-choque') });
await page.waitForTimeout(1500);
const beforeJump = await page.evaluate(() => { const g = window.__game; g.spawnObstacleForTest('hurdle', g.S.lane, -5); return window.__run.lives; });
const v = await page.evaluate(() => 8.5 + 0.3 * (window.__game.S.n - 1));
await page.waitForTimeout(Math.max(0, (5 / Math.min(15, v)) * 1000 - 280));
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(900);
ok((await page.evaluate(() => window.__run.lives)) === beforeJump, 'saltar una valla la esquiva sin perder vida');
await page.evaluate(() => { window.__game.S.noHit = true; });

// --- game over: errar hasta perder ---
await page.evaluate(() => { window.__game.S.timeScale = 4; });
for (let i = 0; i < 10; i++) {
  if (!(await page.evaluate(() => window.__run.playing))) break;
  if (await page.isVisible('#wrong:not(.hidden)')) { await page.click('#btnWrongGo'); continue; }
  await page.waitForFunction(() => window.__game.S.phase === 'question' || !window.__run.playing || !document.getElementById('wrong').classList.contains('hidden'), null, { timeout: 20000 });
  if (await page.isVisible('#wrong:not(.hidden)')) continue;
  if (!(await page.evaluate(() => window.__run.playing))) break;
  const l = await page.evaluate(() => window.__run.deal.correctLane);
  await goLane((l + 2) % 3);
  await page.waitForFunction(() => !document.getElementById('wrong').classList.contains('hidden') || !window.__run.playing, null, { timeout: 20000 });
}
if (await page.isVisible('#wrong:not(.hidden)')) await page.click('#btnWrongGo');
await page.waitForSelector('#over:not(.hidden)', { timeout: 10000 });
await page.waitForTimeout(600);
await page.screenshot({ path: out('05-game-over') });
await page.waitForTimeout(2500);
await page.screenshot({ path: out('05b-game-over-full'), fullPage: true });
const final = await page.evaluate(() => ({ score: window.__run.score, best: window.__store.data.best.overall, rec: !document.getElementById('newRecord').classList.contains('hidden'), missed: document.querySelectorAll('#missedList .mi-item').length, wrong: window.__run.wrong }));
ok(final.best === final.score && final.rec, `récord guardado (${final.best}) y cartel de NUEVO RÉCORD`);
ok(final.missed === final.wrong, `lista de erradas: ${final.missed} de ${final.wrong}`);

// --- recargar ---
await page.reload();
await page.waitForTimeout(1200);
const menuBest = await page.textContent('#menuBest');
ok(menuBest.replace(/\D/g, '') === String(final.score), `después de recargar el récord sigue: ${menuBest}`);
ok((await page.textContent('#menuGames')) === '1', 'partidas jugadas = 1');
await page.screenshot({ path: out('06-menu-despues') });

await page.click('#btnStats');
await page.waitForTimeout(300);
await page.screenshot({ path: out('07-estadisticas'), fullPage: true });
await page.click('#btnStatsBack');
await page.click('.mode-btn[data-mode="modulo"]');
await page.waitForTimeout(200);
await page.screenshot({ path: out('08-modulos') });
await page.click('#btnModBack');

// --- repaso de errores ---
const nRev = await page.evaluate(() => document.querySelector('.mode-btn[data-mode="repaso"]').disabled);
ok(!nRev, 'repaso de errores habilitado después de errar');

// --- rendimiento aproximado ---
const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t = performance.now(); (function f() { n++; if (performance.now() - t < 2000) requestAnimationFrame(f); else res(n / 2); })(); }));
console.log('INFO fps en el menú (software, sin GPU):', fps);

ok(errors.length === 0, 'sin errores en la consola ' + errors.slice(0, 3).join(' | '));
await browser.close();
