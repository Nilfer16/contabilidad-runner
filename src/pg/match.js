// Corrección de asientos: nombres de cuentas con tolerancia a abreviaturas y errores de tipeo.

// Equivalencias que dice el resumen ("Ojo con los nombres": Obligaciones a cobrar = Documentos a cobrar…)
export const EXTRA_ALIASES = {
  'Documentos a cobrar': ['Obligaciones a cobrar'],
  'Documentos a pagar': ['Obligaciones a pagar'],
};

// Cuentas que no aparecen en los asientos pero que se confunden fácil (para no aceptar una por otra).
export const OTHER_ACCOUNTS = [
  'Proveedores', 'Acreedores varios', 'Deudores varios', 'Capital social', 'Socio cuenta aporte',
  'Socio cuenta particular', 'Acciones en circulación', 'Anticipos a proveedores', 'Documentos a pagar',
  'Documentos a cobrar', 'Deudores por ventas', 'Valores a depositar', 'Rodados', 'Instalaciones',
  'Previsión para incobrables', 'Resultado del ejercicio', 'Compras', 'Sueldos', 'Gastos de administración',
];

const WORD = {
  x: 'por', p: 'por',
  doc: 'documentos', docs: 'documentos', dto: 'documentos', dtos: 'documentos', doctos: 'documentos', documento: 'documentos',
  alq: 'alquileres', alquiler: 'alquileres',
  int: 'intereses', interes: 'intereses',
  vtas: 'ventas', vta: 'ventas',
  gtos: 'gastos', gs: 'gastos',
  deud: 'deudores', prov: 'proveedores', merc: 'mercaderias', mercaderia: 'mercaderias',
  neg: 'neg', negativo: 'neg', negativos: 'neg', perdido: 'neg', perdidos: 'neg',
  pos: 'pos', positivo: 'pos', positivos: 'pos', ganado: 'pos', ganados: 'pos',
};

export function normalize(s) {
  let t = String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  t = t.replace(/\(\s*[-−–]\s*\)/g, ' neg ').replace(/\(\s*\+\s*\)/g, ' pos ');
  t = t.replace(/\bc\s*\/\s*c\b/g, ' cc ').replace(/\bcta\.?\s*cte\.?/g, ' cc ').replace(/\bcuenta corriente\b/g, ' cc ');
  t = t.replace(/\bcosto de (la )?mercaderias? vendidas?\b/g, ' cmv ');
  t = t.replace(/[^a-z0-9ñ ]+/g, ' ');
  const words = t.split(/\s+/).filter(Boolean).map((w) => WORD[w] || w).filter((w) => w !== 'cc');
  return words.join(' ');
}

const hasSign = (n) => /\b(neg|pos)\b/.test(n);
const stripSign = (n) => n.replace(/\b(neg|pos)\b/g, ' ').replace(/\s+/g, ' ').trim();

export function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

// errores de tipeo permitidos según el largo del nombre
export function allowedEdits(len) {
  if (len <= 4) return 0;
  if (len <= 9) return 1;
  return 2;
}

// Arma el catálogo de cuentas conocidas: { canon, names: [normalizados] }
export function buildCatalog(asientos) {
  const map = new Map();
  const add = (canon, name) => {
    if (!map.has(canon)) map.set(canon, new Set());
    map.get(canon).add(normalize(name));
  };
  for (const a of asientos) for (const l of a.lineas) {
    add(l.cuenta, l.cuenta);
    for (const al of l.alias || []) add(l.cuenta, al);
    for (const al of EXTRA_ALIASES[l.cuenta] || []) add(l.cuenta, al);
  }
  for (const o of OTHER_ACCOUNTS) {
    // si ya existe con otro nombre equivalente, no duplicar
    const n = normalize(o);
    const owner = [...map.entries()].find(([, set]) => set.has(n));
    if (!owner) add(o, o);
  }
  for (const [canon, al] of Object.entries(EXTRA_ALIASES)) for (const a of al) add(canon, a);
  return [...map.entries()].map(([canon, set]) => ({ canon, names: [...set] }));
}

function distTo(userN, names, ignoreSign) {
  let best = Infinity, bestName = null;
  for (const raw of names) {
    const n = ignoreSign ? stripSign(raw) : raw;
    const d = lev(userN, n);
    if (d < best) { best = d; bestName = raw; }
  }
  return { d: best, name: bestName };
}

// ¿El nombre escrito corresponde a la cuenta `canon`?
// Devuelve { ok, exact } . exact = lo escribió igual que el nombre oficial o un alias.
export function accountMatches(user, canon, catalog) {
  const u = normalize(user);
  if (!u) return { ok: false };
  const ignoreSign = !hasSign(u);
  const uu = ignoreSign ? u : u;
  const target = catalog.find((c) => c.canon === canon) || { canon, names: [normalize(canon)] };
  const t = distTo(uu, target.names, ignoreSign);
  const maxLen = Math.max(...target.names.map((n) => (ignoreSign ? stripSign(n) : n).length));
  if (t.d > allowedEdits(Math.min(maxLen, u.length + 2))) return { ok: false };
  // otra cuenta conocida que se parezca más → no es esta
  for (const c of catalog) {
    if (c.canon === canon) continue;
    const o = distTo(uu, c.names, ignoreSign);
    if (o.d < t.d) return { ok: false, closer: c.canon };
  }
  const exactOfficial = normalize(canon) === u || (ignoreSign && stripSign(normalize(canon)) === u && false);
  return { ok: true, exact: t.d === 0, official: exactOfficial };
}

// Corrige un asiento. userLines: [{ lado, cuenta, nat, monto }]
// Devuelve { lines: [{ ok, reason, official }], missing: [lineas esperadas sin match], allOk }
export function gradeEntry(item, userLines, catalog, tol = 1) {
  const exp = item.lineas.map((l, i) => ({ ...l, i, used: false }));
  const res = userLines.map(() => null);
  const clean = (u) => ({ ...u, cuenta: String(u.cuenta || '').trim() });
  const U = userLines.map(clean);
  const amountOk = (u, e) => Number.isFinite(u.monto) && Math.abs(u.monto - e.monto) <= tol;
  // 1) coincidencias completas
  U.forEach((u, ui) => {
    for (const e of exp) {
      if (e.used) continue;
      const m = accountMatches(u.cuenta, e.cuenta, catalog);
      if (m.ok && u.lado === e.lado && u.nat === e.naturaleza && amountOk(u, e)) {
        e.used = true;
        res[ui] = { ok: true, exp: e, nameExact: normalize(u.cuenta) === normalize(e.cuenta) };
        return;
      }
    }
  });
  // 2) explicar las que fallan
  U.forEach((u, ui) => {
    if (res[ui]) return;
    if (!u.cuenta) { res[ui] = { ok: false, reason: 'Falta el nombre de la cuenta' }; return; }
    const cands = exp.filter((e) => accountMatches(u.cuenta, e.cuenta, catalog).ok);
    if (!cands.length) {
      res[ui] = { ok: false, reason: 'Esa cuenta no va en este asiento' };
      return;
    }
    const e = cands.find((x) => !x.used) || cands[0];
    const why = [];
    if (u.lado !== e.lado) why.push(`va al ${e.lado === 'D' ? 'Debe' : 'Haber'}`);
    if (u.nat !== e.naturaleza) why.push(u.nat ? 'la naturaleza no es esa' : 'falta la naturaleza');
    if (!amountOk(u, e)) why.push(Number.isFinite(u.monto) ? 'el monto no es ese' : 'falta el monto');
    if (!why.length && e.used) why.push('esa cuenta ya está en otro renglón');
    res[ui] = { ok: false, reason: why.join(' · ') };
  });
  const missing = exp.filter((e) => !e.used);
  return { lines: res, missing, allOk: res.every((r) => r.ok) && !missing.length && U.length === exp.length };
}

export function sameSet(a, b) {
  const A = new Set(a), B = new Set(b);
  if (A.size !== B.size) return false;
  for (const x of A) if (!B.has(x)) return false;
  return true;
}
