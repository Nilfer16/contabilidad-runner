// Progreso guardado: localStorage (siempre) + cuenta de Claude (cuando se abre como artifact).
// v1 = versión con puntos y monedas. v2 = puntaje por aciertos + Preguntados. Se migra sin perder nada.
const KEY = 'contaRunner.v1';   // se mantiene la misma clave para no perder datos
const VERSION = 2;

export function blank() {
  return {
    v: VERSION,
    updatedAt: 0,
    runner: {
      bestHits: 0,          // más aciertos en una partida
      bestStreak: 0,        // mejor racha de aciertos seguidos
      byMode: {},           // { modo: { hits, streak } }
      legacyBest: 0,        // récord de puntos de la versión anterior
      legacyByMode: {},
    },
    totalGames: 0,
    history: [],            // últimas 20 partidas del Runner: { t, h, w, st, m }
    q: {},                  // preguntas: { id: { s, r, w, k } }  (compartido con el Preguntados)
    pg: {
      items: {},            // ítems del Preguntados (asientos, cálculos…): { id: { s, r, w, k } }
      cats: {},             // { cat: { recent: [1,0,…], k, medal, right, total } }
      answered: 0,
    },
    streak: { count: 0, lastDay: '' },
    muted: false,
    readFactor: 1,
  };
}

// Convierte cualquier versión vieja al formato actual.
export function migrate(p) {
  const b = blank();
  if (!p || typeof p !== 'object') return b;
  if (!p.v || p.v < 2) {
    const hist = Array.isArray(p.history) ? p.history.slice(-20) : [];
    const runner = { ...b.runner };
    runner.legacyBest = (p.best && p.best.overall) || 0;
    runner.legacyByMode = { ...((p.best && p.best.byMode) || {}) };
    runner.bestStreak = p.bestCombo || 0;
    runner.bestHits = hist.reduce((m, h) => Math.max(m, h.r || 0), 0);
    for (const h of hist) {
      const k = h.m || 'normal';
      const cur = runner.byMode[k] || { hits: 0, streak: 0 };
      runner.byMode[k] = { hits: Math.max(cur.hits, h.r || 0), streak: Math.max(cur.streak, h.c || 0) };
    }
    return {
      ...b,
      updatedAt: p.updatedAt || 0,
      runner,
      totalGames: p.totalGames || 0,
      history: hist.map((h) => ({ t: h.t, h: h.r || 0, w: h.w || 0, st: h.c || 0, m: h.m || 'normal', old: h.s })),
      q: p.q && typeof p.q === 'object' ? p.q : {},
      streak: { ...b.streak, ...(p.streak || {}) },
      muted: !!p.muted,
    };
  }
  return {
    ...b,
    ...p,
    runner: { ...b.runner, ...(p.runner || {}), byMode: { ...((p.runner && p.runner.byMode) || {}) } },
    pg: { ...b.pg, ...(p.pg || {}), items: { ...((p.pg && p.pg.items) || {}) }, cats: { ...((p.pg && p.pg.cats) || {}) } },
    streak: { ...b.streak, ...(p.streak || {}) },
    history: Array.isArray(p.history) ? p.history.slice(-20) : [],
    q: p.q && typeof p.q === 'object' ? p.q : {},
    readFactor: [1, 1.5, 2].includes(p.readFactor) ? p.readFactor : 1,
  };
}

function readLocal() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? migrate(JSON.parse(raw)) : null;
  } catch (e) { return null; }
}
function writeLocal(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* sin espacio o bloqueado */ }
}

export const store = {
  data: readLocal() || blank(),
  cloud: 'none',          // 'none' | 'connecting' | 'ok' | 'error'
  listeners: [],
  _ref: null,
  _writing: false,
  _dirty: false,
  _timer: null,

  changed() { for (const f of this.listeners) { try { f(); } catch (e) { /* nada */ } } },

  save({ flush = false } = {}) {
    this.data.updatedAt = Date.now();
    writeLocal(this.data);
    if (!this._ref) return;
    this._dirty = true;
    if (flush) { this._flush(); return; }
    if (!this._timer) this._timer = setTimeout(() => { this._timer = null; this._flush(); }, 4000);
  },

  async _flush() {
    if (!this._ref || !this._dirty || this._writing) return;
    this._writing = true;
    this._dirty = false;
    try {
      await this._ref.set(JSON.parse(JSON.stringify(this.data)));
      this.cloud = 'ok';
    } catch (e) {
      this.cloud = 'error';
      if (e && e.code === 'unavailable') this._dirty = true;
    } finally {
      this._writing = false;
      if (this._dirty) setTimeout(() => this._flush(), 1500);
    }
    this.changed();
  },

  async connectCloud() {
    try {
      if (!window.claude || typeof window.claude.use !== 'function') return;
      this.cloud = 'connecting';
      this.changed();
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      if (!db || !user) { this.cloud = 'none'; this.changed(); return; }
      const uid = await user.id();
      if (!uid) { this.cloud = 'none'; this.changed(); return; }
      const ref = db.doc('data/users/' + uid + '/progress');
      const snap = await Promise.race([
        ref.get(),
        new Promise((_, rej) => setTimeout(() => rej({ code: 'timeout' }), 10000)),
      ]);
      this._ref = ref;
      const remote = snap.exists ? migrate(snap.data()) : null;
      if (remote && remote.updatedAt > this.data.updatedAt) {
        this.data = remote;
        writeLocal(this.data);
        this.cloud = 'ok';
        if (!snap.data().v || snap.data().v < VERSION) { this._dirty = true; this._flush(); }
      } else if (this.data.updatedAt > 0) {
        this._dirty = true;
        await this._flush();
      } else {
        this.cloud = 'ok';
      }
    } catch (e) {
      this.cloud = 'error';
    }
    this.changed();
  },
};

// guarda ya la versión migrada para que quede en el formato nuevo
if (store.data.updatedAt) writeLocal(store.data);

window.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') store._flush();
});

// ---- helpers ----
export function dayKey(d = new Date()) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

export function touchStreak() {
  const s = store.data.streak;
  const today = dayKey();
  if (s.lastDay === today) return;
  const y = new Date(); y.setDate(y.getDate() - 1);
  s.count = s.lastDay === dayKey(y) ? s.count + 1 : 1;
  s.lastDay = today;
}

export function currentStreak() {
  const s = store.data.streak;
  const y = new Date(); y.setDate(y.getDate() - 1);
  return s.lastDay === dayKey() || s.lastDay === dayKey(y) ? s.count : 0;
}

function bump(map, id, ok) {
  const e = map[id] || (map[id] = { s: 0, r: 0, w: 0, k: 0 });
  e.s++;
  if (ok) { e.r++; e.k++; } else { e.w++; e.k = 0; }
  return e;
}

// Preguntas de opción múltiple (ids numéricos del archivo de preguntas): compartidas por los dos juegos.
export function recordAnswer(id, ok) {
  bump(store.data.q, id, ok);
  store.save();
}
// Ítems propios del Preguntados (asientos, cálculos, clasificaciones…)
export function recordItem(id, ok) {
  bump(store.data.pg.items, id, ok);
  store.save();
}

export function statOf(id) {
  return typeof id === 'number' ? store.data.q[id] : store.data.pg.items[id];
}

export function needsReview(id) {
  const e = statOf(id);
  return !!e && e.w > 0 && e.k < 3;
}
