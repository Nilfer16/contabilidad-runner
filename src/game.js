import * as THREE from 'three';

export const LANE_X = [-1.6, 0, 1.6];
export const LANE_COLORS = ['#2F7BFF', '#FF8A1F', '#A14BFF'];
export const LANE_LETTERS = ['A', 'B', 'C'];

const SKY = 0x8fd3ff;
const TRACK_LEN = 170;
const RECYCLE_Z = 10;

// ---- tiempos de lectura ----
export function speedFor(n) { return Math.min(15, 8.5 + 0.3 * n); }          // unidades/seg
export function readTimeFor(n) { return Math.max(4.2, 6.6 - 0.12 * n); }     // segundos hasta los portales

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function wrapLines(ctx, text, maxW) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (ctx.measureText(test).width <= maxW || !cur) cur = test;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  // una palabra sola más ancha que el cartel: se parte por letras (nunca se corta con "…")
  const out = [];
  for (const l of lines) {
    if (ctx.measureText(l).width <= maxW) { out.push(l); continue; }
    let piece = '';
    for (const ch of l) {
      if (ctx.measureText(piece + ch).width > maxW && piece) { out.push(piece); piece = ch; }
      else piece += ch;
    }
    if (piece) out.push(piece);
  }
  return out;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Dibuja el cartel de un portal. Devuelve las líneas usadas (para los tests).
function drawSign(ctx, W, H, lane, text) {
  ctx.clearRect(0, 0, W, H);
  roundRect(ctx, 6, 6, W - 12, H - 12, 36);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = LANE_COLORS[lane];
  ctx.stroke();
  // letra
  ctx.fillStyle = LANE_COLORS[lane];
  ctx.beginPath(); ctx.arc(W / 2, 62, 44, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '800 60px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(LANE_LETTERS[lane], W / 2, 64);
  // texto: achica la letra hasta que entre completo
  const top = 118, bottom = H - 22, maxW = W - 56;
  let size = 52, lines = [];
  for (; size >= 22; size -= 2) {
    ctx.font = `700 ${size}px Inter, system-ui, sans-serif`;
    lines = wrapLines(ctx, text, maxW);
    if (lines.length * size * 1.15 <= bottom - top) break;
  }
  size = Math.max(22, size);
  ctx.font = `700 ${size}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = '#14202b';
  const lh = size * 1.15;
  const y0 = top + (bottom - top - lines.length * lh) / 2 + lh / 2;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, y0 + i * lh));
  const overflow = lines.length * lh > bottom - top + 1 || lines.some((l) => ctx.measureText(l).width > maxW + 1);
  return { lines, size, overflow };
}

export function createGame(canvas, cb) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: (window.devicePixelRatio || 1) < 2, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 45, 95);

  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 140);
  const camBase = new THREE.Vector3(0, 5.0, 7.6);
  const camLook = new THREE.Vector3(0, 0.2, -7);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x5c8a3a, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(4, 10, 6);
  scene.add(sun);

  const M = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });

  // ---------- suelo, pasto y pista ----------
  const grassTex = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#6cc04a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#62b543'; g.fillRect(0, 0, w, h / 2);
    for (let i = 0; i < 40; i++) { g.fillStyle = i % 2 ? '#78cc55' : '#5aa83c'; g.fillRect(Math.random() * w, Math.random() * h, 4, 8); }
  });
  grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping;
  grassTex.repeat.set(12, TRACK_LEN / 8);
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(90, TRACK_LEN), new THREE.MeshLambertMaterial({ map: grassTex }));
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(0, -0.02, -TRACK_LEN / 2 + 15);
  scene.add(grass);

  const trackTex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#8a6a4a'; g.fillRect(0, 0, w, h);          // balasto
    g.fillStyle = '#a8794c'; g.fillRect(8, 24, w - 16, 80);   // tablón
    g.fillStyle = '#bb8a58'; g.fillRect(8, 24, w - 16, 18);
    g.fillStyle = '#8f6238'; g.fillRect(8, 92, w - 16, 12);
  });
  trackTex.wrapS = trackTex.wrapT = THREE.RepeatWrapping;
  trackTex.repeat.set(3, TRACK_LEN / 1.6);
  const track = new THREE.Mesh(new THREE.PlaneGeometry(4.8, TRACK_LEN), new THREE.MeshLambertMaterial({ map: trackTex }));
  track.rotation.x = -Math.PI / 2;
  track.position.set(0, 0, -TRACK_LEN / 2 + 15);
  scene.add(track);

  // bordes de la pista
  const edgeMat = M(0x6b7d8c);
  for (const x of [-2.55, 2.55]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.25, TRACK_LEN), edgeMat);
    e.position.set(x, 0.12, -TRACK_LEN / 2 + 15);
    scene.add(e);
  }
  // rieles: 2 por carril
  const railMat = M(0xc9d3dc);
  const railGeo = new THREE.BoxGeometry(0.08, 0.1, TRACK_LEN);
  for (const lx of LANE_X) for (const off of [-0.45, 0.45]) {
    const r = new THREE.Mesh(railGeo, railMat);
    r.position.set(lx + off, 0.06, -TRACK_LEN / 2 + 15);
    scene.add(r);
  }

  // ---------- árboles (reciclados) ----------
  const trunkGeo = new THREE.CylinderGeometry(0.15, 0.2, 1, 5);
  const crownGeo = new THREE.ConeGeometry(1, 2.2, 6);
  const roundGeo = new THREE.IcosahedronGeometry(1, 0);
  const trunkMat = M(0x8b5a2b);
  const greens = [M(0x2f9e44), M(0x3fb950), M(0x228b3c), M(0x55c25a)];
  const trees = [];
  for (let i = 0; i < 34; i++) {
    const t = new THREE.Group();
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 0.5;
    const pine = i % 3 !== 0;
    const crown = new THREE.Mesh(pine ? crownGeo : roundGeo, greens[i % 4]);
    crown.position.y = pine ? 1.9 : 1.8;
    t.add(trunk, crown);
    const side = i % 2 ? 1 : -1;
    t.position.set(side * (4 + Math.random() * 9), 0, 12 - (i / 34) * 120);
    const s = 0.8 + Math.random() * 0.8;
    t.scale.set(s, s, s);
    t.rotation.y = Math.random() * 6;
    scene.add(t);
    trees.push(t);
  }
  // nubes fijas
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, fog: false });
  for (let i = 0; i < 7; i++) {
    const c = new THREE.Group();
    for (let j = 0; j < 3; j++) {
      const b = new THREE.Mesh(roundGeo, cloudMat);
      b.position.set(j * 1.6 - 1.6, Math.random() * 0.5, 0);
      b.scale.setScalar(1.2 + Math.random() * 0.6);
      c.add(b);
    }
    c.position.set(-40 + i * 13 + Math.random() * 4, 16 + Math.random() * 7, -110);
    scene.add(c);
  }

  // ---------- personaje ----------
  const player = new THREE.Group();
  const skin = M(0xf2c29b), shirt = M(0x0ddc62), pants = M(0x26324a), shoe = M(0xffffff), cap = M(0xff4d6d);
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.7, 0.36), shirt); torso.position.y = 1.05;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.42), skin); head.position.y = 1.66;
  const capM = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.48), cap); capM.position.y = 1.92;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.05, 0.26), cap); visor.position.set(0, 1.86, -0.3);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.2), M(0x2f7bff)); pack.position.set(0, 1.1, 0.27);
  const limb = (geo, mat, x, y) => { const piv = new THREE.Group(); piv.position.set(x, y, 0); const m = new THREE.Mesh(geo, mat); m.position.y = -geo.parameters.height / 2; piv.add(m); return piv; };
  const legGeo = new THREE.BoxGeometry(0.22, 0.7, 0.24);
  const armGeo = new THREE.BoxGeometry(0.16, 0.6, 0.18);
  const legL = limb(legGeo, pants, -0.16, 0.72), legR = limb(legGeo, pants, 0.16, 0.72);
  const armL = limb(armGeo, skin, -0.42, 1.36), armR = limb(armGeo, skin, 0.42, 1.36);
  for (const leg of [legL, legR]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.32), shoe); s.position.set(0, -0.68, -0.04); leg.add(s); }
  player.add(torso, head, capM, visor, pack, legL, legR, armL, armR);
  scene.add(player);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 12), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02;
  scene.add(shadow);

  // ---------- portales ----------
  const SIGN_W = 512, SIGN_H = 360;
  const portals = LANE_X.map((x, lane) => {
    const g = new THREE.Group();
    const col = new THREE.Color(LANE_COLORS[lane]);
    const frameMat = M(col);
    const postGeo = new THREE.BoxGeometry(0.16, 2.3, 0.2);
    const pL = new THREE.Mesh(postGeo, frameMat); pL.position.set(-0.66, 1.15, 0);
    const pR = new THREE.Mesh(postGeo, frameMat); pR.position.set(0.66, 1.15, 0);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.22, 0.22), frameMat); beam.position.y = 2.3;
    const fieldMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
    const field = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 2.2), fieldMat); field.position.y = 1.1;
    const c = document.createElement('canvas'); c.width = SIGN_W; c.height = SIGN_H;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5 * SIGN_H / SIGN_W), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    sign.position.y = 3.05;
    g.add(pL, pR, beam, field, sign);
    g.position.set(x, 0, -200);
    g.visible = false;
    scene.add(g);
    return { g, field, fieldMat, baseColor: col.clone(), canvas: c, ctx: c.getContext('2d'), tex, lines: [] };
  });
  const portalRow = { z: -200, active: false, done: false };

  // ---------- obstáculos (reciclados) ----------
  const stripeTex = canvasTex(128, 32, (g, w, h) => {
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#ff3b3b'; g.beginPath(); g.moveTo(i * 16, h); g.lineTo(i * 16 + 16, 0); g.lineTo(i * 16 + 32, 0); g.lineTo(i * 16 + 16, h); g.fill(); }
  });
  const hurdleBarMat = new THREE.MeshLambertMaterial({ map: stripeTex });
  const hurdlePostMat = M(0x3a3f47);
  const crateMat = M(0xf0a43a), crateDark = M(0xb86e1c);
  const obstacles = [];
  function makeHurdle() {
    const g = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.28, 0.12), hurdleBarMat); bar.position.y = 0.66;
    const bar2 = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.12, 0.1), hurdleBarMat); bar2.position.y = 0.3;
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 0.1), hurdlePostMat); p1.position.set(-0.62, 0.4, 0);
    const p2 = p1.clone(); p2.position.x = 0.62;
    g.add(bar, bar2, p1, p2);
    return g;
  }
  function makeCrate() {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.7, 0.9), crateMat); b.position.y = 0.85;
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.16, 0.94), crateDark); s1.position.y = 0.3;
    const s2 = s1.clone(); s2.position.y = 1.4;
    const x1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.74, 0.94), crateDark); x1.position.set(-0.5, 0.85, 0);
    const x2 = x1.clone(); x2.position.x = 0.5;
    g.add(b, s1, s2, x1, x2);
    return g;
  }
  for (let i = 0; i < 8; i++) {
    for (const type of ['hurdle', 'crate']) {
      const g = type === 'hurdle' ? makeHurdle() : makeCrate();
      g.visible = false;
      scene.add(g);
      obstacles.push({ g, type, active: false, lane: 0, z: 0, grow: 0 });
    }
  }

  // ---------- monedas ----------
  const coinGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12);
  coinGeo.rotateX(Math.PI / 2);
  const coinMat = new THREE.MeshLambertMaterial({ color: 0xffd23f, emissive: 0x6b4d00 });
  const coins = [];
  for (let i = 0; i < 36; i++) {
    const m = new THREE.Mesh(coinGeo, coinMat);
    m.visible = false;
    scene.add(m);
    coins.push({ m, active: false, lane: 0, z: 0 });
  }

  // ---------- partículas ----------
  const partGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  const parts = [];
  for (let i = 0; i < 36; i++) {
    const m = new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ color: 0x0ddc62 }));
    m.visible = false;
    scene.add(m);
    parts.push({ m, life: 0, v: new THREE.Vector3() });
  }
  function burst(x, y, z, color, n = 24) {
    let made = 0;
    for (const p of parts) {
      if (p.life > 0) continue;
      p.life = 0.8;
      p.m.material.color.set(color);
      p.m.position.set(x + (Math.random() - 0.5) * 0.8, y + Math.random() * 1.5, z);
      p.v.set((Math.random() - 0.5) * 6, 2 + Math.random() * 5, (Math.random() - 0.2) * 4);
      p.m.visible = true;
      if (++made >= n) break;
    }
  }

  // ---------- estado ----------
  const S = {
    running: false,
    paused: false,
    phase: 'idle',         // 'gap' | 'question' | 'idle'
    gapTimer: 0,
    n: 0,                  // preguntas lanzadas
    lane: 1,
    x: 0,
    y: 0, vy: 0,
    runT: 0,
    invul: 0,
    info: null,
    timeScale: 1,
    questionStart: 0,
    clock: 0,
  };

  function resetWorld() {
    for (const o of obstacles) { o.active = false; o.g.visible = false; }
    for (const c of coins) { c.active = false; c.m.visible = false; }
    for (const p of portals) p.g.visible = false;
    portalRow.active = false; portalRow.z = -200;
    S.lane = 1; S.x = 0; S.y = 0; S.vy = 0; S.invul = 0;
  }

  function spawnObstacle(type, lane, z) {
    const o = obstacles.find((x) => !x.active && x.type === type);
    if (!o) return;
    o.active = true; o.lane = lane; o.z = z; o.grow = 0;
    o.g.position.set(LANE_X[lane], 0, z);
    o.g.scale.setScalar(0.01);
    o.g.visible = true;
  }
  function spawnCoins(lane, z0, count, lift = 0) {
    let k = 0;
    for (const c of coins) {
      if (c.active) continue;
      c.active = true; c.lane = lane; c.z = z0 - k * 2.2; c.lift = lift;
      c.m.position.set(LANE_X[lane], 0.8 + lift, c.z);
      c.m.visible = true;
      if (++k >= count) break;
    }
  }

  function spawnQuestion() {
    const info = cb.nextQuestion();
    if (!info) { S.phase = 'idle'; return; }
    S.info = info;
    const v = speedFor(S.n), T = readTimeFor(S.n);
    const D = v * T;
    S.n++;
    S.phase = 'question';
    S.questionStart = S.clock;
    portalRow.z = -D; portalRow.active = true; portalRow.done = false;
    portals.forEach((p, lane) => {
      const r = drawSign(p.ctx, SIGN_W, SIGN_H, lane, info.lanes[lane]);
      p.lines = r.lines; p.fontSize = r.size;
      p.tex.needsUpdate = true;
      p.fieldMat.color.copy(p.baseColor); p.fieldMat.opacity = 0.35;
      p.g.visible = true;
      p.g.position.z = portalRow.z;
    });
    // obstáculos: solo en la primera parte del camino, nunca cerca de los portales
    const zoneFar = -D + 16, zoneNear = -Math.max(18, D * 0.42);
    const rows = S.n <= 2 ? 1 : S.n <= 8 ? 2 : 3;
    const spacing = (zoneNear - zoneFar) / Math.max(1, rows);
    for (let r = 0; r < rows; r++) {
      const z = zoneFar + spacing * (r + 0.5);
      if (z > -14) continue;
      const blocked = S.n > 5 && Math.random() < 0.35 ? 2 : 1;
      const lanes = [0, 1, 2].sort(() => Math.random() - 0.5).slice(0, blocked);
      for (const l of lanes) spawnObstacle(Math.random() < 0.55 ? 'hurdle' : 'crate', l, z);
      const free = [0, 1, 2].filter((l) => !lanes.includes(l));
      const cl = free[Math.floor(Math.random() * free.length)];
      spawnCoins(cl, z + 6, 3);
    }
    // monedas en el tramo tranquilo antes de los portales
    spawnCoins(Math.floor(Math.random() * 3), -D + 12, 4);
    cb.questionShown && cb.questionShown(info, { v, T, D });
  }

  function evaluatePortal() {
    portalRow.done = true;
    const lane = Math.max(0, Math.min(2, Math.round((S.x - LANE_X[0]) / (LANE_X[1] - LANE_X[0]))));
    const ok = cb.portal(lane);
    const p = portals[lane];
    if (ok) {
      p.fieldMat.color.set(0x0ddc62); p.fieldMat.opacity = 0.7;
      burst(LANE_X[lane], 0.5, 0.4, 0x0ddc62, 26);
      burst(LANE_X[lane], 1, 0.4, 0xffd23f, 10);
    } else {
      p.fieldMat.color.set(0xff3b3b); p.fieldMat.opacity = 0.7;
    }
    S.phase = 'gap';
    S.gapTimer = 0.9;
  }

  // ---------- controles ----------
  function moveLane(dir) {
    if (!S.running || S.paused) return;
    const nl = Math.max(0, Math.min(2, S.lane + dir));
    if (nl !== S.lane) { S.lane = nl; cb.laneChanged && cb.laneChanged(nl); }
  }
  function setLane(l) {
    if (!S.running || S.paused) return;
    if (l !== S.lane) { S.lane = l; cb.laneChanged && cb.laneChanged(l); }
  }
  function jump() {
    if (!S.running || S.paused || S.y > 0.01) return;
    S.vy = 9.2;
    cb.jumped && cb.jumped();
  }

  // ---------- tamaño ----------
  let viewTop = 0, viewBottom = 0;
  function resize() {
    const W = window.innerWidth, H = window.innerHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.fov = W / H < 0.7 ? 68 : 55;
    const free = H - viewTop - viewBottom;
    const center = viewTop + free / 2;
    camera.setViewOffset(W, H, 0, H / 2 - center, W, H);
    camera.updateProjectionMatrix();
  }
  function setViewport(top, bottom) { viewTop = top; viewBottom = bottom; resize(); }
  window.addEventListener('resize', resize);
  resize();

  // ---------- bucle ----------
  let last = performance.now();
  const tmp = new THREE.Vector3();
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    dt *= S.timeScale;
    if (S.running && !S.paused) update(dt);
    else idle(dt);
    camera.position.set(camBase.x + S.x * 0.45, camBase.y + S.y * 0.25, camBase.z);
    tmp.set(camLook.x + S.x * 0.35, camLook.y, camLook.z);
    camera.lookAt(tmp);
    renderer.render(scene, camera);
  }

  function idle(dt) {
    S.runT += dt * 0.4;
    torso.position.y = 1.05 + Math.sin(S.runT * 4) * 0.01;
  }

  function update(dt) {
    S.clock += dt;
    const v = speedFor(Math.max(0, S.n - 1));
    const dz = v * dt;

    trackTex.offset.y += dz / 1.6 * 1;      // tablones hacia la cámara
    grassTex.offset.y += dz / 8;
    for (const t of trees) {
      t.position.z += dz;
      if (t.position.z > RECYCLE_Z + 4) t.position.z -= 124;
    }

    // personaje
    S.x += (LANE_X[S.lane] - S.x) * Math.min(1, dt * 14);
    if (S.y > 0 || S.vy > 0) {
      S.vy -= 28 * dt;
      S.y = Math.max(0, S.y + S.vy * dt);
      if (S.y === 0) S.vy = 0;
    }
    S.runT += dt * v * 1.2;
    const sw = S.y > 0 ? 0.6 : Math.sin(S.runT) * 0.8;
    legL.rotation.x = sw; legR.rotation.x = -sw;
    armL.rotation.x = -sw * 0.8; armR.rotation.x = sw * 0.8;
    player.position.set(S.x, S.y + (S.y > 0 ? 0 : Math.abs(Math.sin(S.runT)) * 0.06), 0);
    player.rotation.z = (S.x - LANE_X[S.lane]) * 0.15;
    shadow.position.x = S.x;
    shadow.scale.setScalar(1 - Math.min(0.5, S.y * 0.3));
    if (S.invul > 0) { S.invul -= dt; player.visible = Math.floor(S.invul * 12) % 2 === 0 || S.invul <= 0; }

    // obstáculos
    for (const o of obstacles) {
      if (!o.active) continue;
      o.z += dz;
      if (o.grow < 1) { o.grow = Math.min(1, o.grow + dt * 4); o.g.scale.setScalar(o.grow); }
      o.g.position.z = o.z;
      if (o.z > RECYCLE_Z) { o.active = false; o.g.visible = false; continue; }
      if (!o.hit && !S.noHit && S.invul <= 0 && Math.abs(o.z) < 0.45 && Math.abs(LANE_X[o.lane] - S.x) < 0.85) {
        const clear = o.type === 'hurdle' && S.y > 0.62;
        if (!clear) {
          o.hit = true;
          S.invul = 1.3;
          cb.hit && cb.hit();
        }
      }
      if (o.z > 1) o.hit = false;
    }
    // monedas
    for (const c of coins) {
      if (!c.active) continue;
      c.z += dz;
      c.m.position.z = c.z;
      c.m.rotation.y += dt * 4;
      if (c.z > RECYCLE_Z) { c.active = false; c.m.visible = false; continue; }
      if (Math.abs(c.z) < 0.6 && Math.abs(LANE_X[c.lane] - S.x) < 0.7) {
        c.active = false; c.m.visible = false;
        cb.coin && cb.coin();
      }
    }
    // portales
    if (portalRow.active) {
      portalRow.z += dz;
      for (const p of portals) p.g.position.z = portalRow.z;
      if (!portalRow.done && portalRow.z >= 0) evaluatePortal();
      if (portalRow.z > RECYCLE_Z) { portalRow.active = false; for (const p of portals) p.g.visible = false; }
    }
    // partículas
    for (const p of parts) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.v.y -= 14 * dt;
      p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += dt * 8;
      if (p.life <= 0) p.m.visible = false;
    }
    // fase
    if (S.phase === 'gap') {
      S.gapTimer -= dt;
      if (S.gapTimer <= 0 && !S.paused) spawnQuestion();
    }
  }
  requestAnimationFrame(frame);

  return {
    S,
    portals,
    portalRow,
    start() {
      resetWorld();
      S.n = 0; S.clock = 0;
      S.running = true; S.paused = false;
      S.phase = 'gap'; S.gapTimer = 0.4;
    },
    stop() { S.running = false; S.phase = 'idle'; },
    setPaused(p) { S.paused = p; last = performance.now(); },
    moveLane, setLane, jump, setViewport,
    spawnObstacleForTest(type, lane, z) { spawnObstacle(type, lane, z); },
    drawSignForTest(text) {
      const c = document.createElement('canvas'); c.width = SIGN_W; c.height = SIGN_H;
      return drawSign(c.getContext('2d'), SIGN_W, SIGN_H, 0, text);
    },
    // tiempo que falta hasta los portales (seg)
    timeToPortal() { return portalRow.active && !portalRow.done ? -portalRow.z / speedFor(Math.max(0, S.n - 1)) : null; },
  };
}
