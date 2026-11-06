// Progreso guardado: localStorage (siempre) + cuenta de Claude (cuando se abre como artifact).
const KEY = 'contaRunner.v1';

function blank() {
  return {
    v: 1,
    updatedAt: 0,
    best: { overall: 0, byMode: {} },
    bestCombo: 0,
    totalGames: 0,
    history: [],        // últimas 20 partidas
    q: {},              // por pregunta: { s: vistas, r: aciertos, w: errores, k: aciertos seguidos }
    streak: { count: 0, lastDay: '' },
    muted: false,
  };
}

function sanitize(p) {
  const b = blank();
  if (!p || typeof p !== 'object') return b;
  return {
    ...b,
    ...p,
    best: { ...b.best, ...(p.best || {}), byMode: { ...((p.best && p.best.byMode) || {}) } },
    streak: { ...b.streak, ...(p.streak || {}) },
    history: Array.isArray(p.history) ? p.history.slice(-20) : [],
    q: p.q && typeof p.q === 'object' ? p.q : {},
  };
}

function readLocal() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitize(JSON.parse(raw)) : null;
  } catch (e) { return null; }
}
function writeLocal(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* sin espacio o bloqueado */ }
}

export const store = {
  data: readLocal() || blank(),
  cloud: 'none',          // 'none' | 'connecting' | 'ok' | 'error'
  onChange: null,
  _ref: null,
  _writing: false,
  _dirty: false,
  _timer: null,

  save({ flush = false } = {}) {
    this.data.updatedAt = Date.now();
    writeLocal(this.data);
    if (!this._ref) return;
    this._dirty = true;
    if (flush) { this._flush(); return; }
    if (!this._timer) this._timer = setTimeout(() => { this._timer = null; this._flush(); }, 4000);
  },

  async _flush() {
    if (!this._ref || !this._dirty) return;
    if (this._writing) return;            // se vuelve a llamar al terminar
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
    this.onChange && this.onChange();
  },

  // Se conecta al guardado en la cuenta de Claude si la página corre como artifact.
  async connectCloud() {
    try {
      if (!window.claude || typeof window.claude.use !== 'function') return;
      this.cloud = 'connecting';
      this.onChange && this.onChange();
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      if (!db || !user) { this.cloud = 'none'; this.onChange && this.onChange(); return; }
      const uid = await user.id();
      if (!uid) { this.cloud = 'none'; this.onChange && this.onChange(); return; }
      const ref = db.doc('data/users/' + uid + '/progress');
      const snap = await Promise.race([
        ref.get(),
        new Promise((_, rej) => setTimeout(() => rej({ code: 'timeout' }), 10000)),
      ]);
      this._ref = ref;
      const remote = snap.exists ? sanitize(snap.data()) : null;
      if (remote && remote.updatedAt > this.data.updatedAt) {
        this.data = remote;
        writeLocal(this.data);
        this.cloud = 'ok';
      } else if (this.data.updatedAt > 0) {
        this._dirty = true;
        await this._flush();
      } else {
        this.cloud = 'ok';
      }
    } catch (e) {
      this.cloud = 'error';
    }
    this.onChange && this.onChange();
  },
};

window.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') store._flush();
});

// ---- helpers de progreso ----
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

export function recordAnswer(id, ok) {
  const q = store.data.q;
  const e = q[id] || (q[id] = { s: 0, r: 0, w: 0, k: 0 });
  e.s++;
  if (ok) { e.r++; e.k++; } else { e.w++; e.k = 0; }
  store.save();
}

export function needsReview(id) {
  const e = store.data.q[id];
  return !!e && e.w > 0 && e.k < 3;
}
