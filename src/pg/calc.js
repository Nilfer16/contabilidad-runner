// Parser seguro de expresiones aritméticas (sin eval).
// Admite: números con coma o punto decimal, + − × ÷ * / ( ) y % (porcentaje: 4% = 0,04).

export function tokenize(src) {
  const s = String(src).replace(/×/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/\s+/g, '');
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[0-9.,]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.,]/.test(s[j])) j++;
      const raw = s.slice(i, j);
      out.push({ t: 'num', v: parseNumberToken(raw) });
      i = j;
    } else if ('+-*/()%'.includes(c)) {
      out.push({ t: c });
      i++;
    } else {
      throw new Error('Carácter no válido: ' + c);
    }
  }
  return out;
}

// En la calculadora la coma es el decimal. Un punto también se toma como decimal.
function parseNumberToken(raw) {
  const r = raw.replace(',', '.');
  if ((r.match(/\./g) || []).length > 1) throw new Error('Número mal escrito');
  if (r === '.') throw new Error('Número mal escrito');
  return parseFloat(r);
}

export function evaluate(src) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const eat = (t) => { if (!toks[p] || toks[p].t !== t) throw new Error('Se esperaba ' + t); p++; };
  function expr() {
    let v = term();
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = toks[p++].t;
      const r = term();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  function term() {
    let v = factor();
    while (peek() && (peek().t === '*' || peek().t === '/')) {
      const op = toks[p++].t;
      const r = factor();
      if (op === '/' && r === 0) throw new Error('División por cero');
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }
  function factor() {
    const t = peek();
    if (t && (t.t === '-' || t.t === '+')) { p++; const v = factor(); return t.t === '-' ? -v : v; }
    return postfix();
  }
  function postfix() {
    let v = primary();
    while (peek() && peek().t === '%') { p++; v = v / 100; }
    return v;
  }
  function primary() {
    const t = peek();
    if (!t) throw new Error('Falta un número');
    if (t.t === 'num') { p++; return t.v; }
    if (t.t === '(') { p++; const v = expr(); eat(')'); return v; }
    throw new Error('Expresión incompleta');
  }
  if (!toks.length) throw new Error('Vacía');
  const v = expr();
  if (p !== toks.length) throw new Error('Sobra algo en la cuenta');
  if (!Number.isFinite(v)) throw new Error('Resultado inválido');
  return v;
}

export function tryEval(src) {
  try { return evaluate(src); } catch (e) { return null; }
}

// Respuesta escrita por el usuario en un campo de monto: "1.848", "762,67", "$ 5.040", "1848".
export function parseAmount(raw) {
  let s = String(raw || '').trim().replace(/\$/g, '').replace(/\s+/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^-?\d*\.?\d+$/.test(s)) return NaN;
  return parseFloat(s);
}
