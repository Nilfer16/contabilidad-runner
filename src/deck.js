// Mazo sin repetición: salen todas las preguntas de un pool antes de repetir una.
// El estado de cada mazo es { seen: [ids que ya salieron en esta vuelta], last: último id } y se guarda por materia.

const FAILED_BOOST = 6;   // lo errado sale antes

// nombre de mazo seguro para usar como clave guardada
export function deckKey(...parts) {
  return parts.join('_').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9-]+/g, '_').toLowerCase();
}

export function deckLeft(deck, ids) {
  const seen = new Set((deck && deck.seen) || []);
  return ids.reduce((n, id) => n + (seen.has(String(id)) ? 0 : 1), 0);
}

// Saca un id del pool y lo marca como visto.
//   failed(id)  → true si está errada (vuelve antes)
//   weight(id)  → peso extra (por ejemplo, lo que se tomó en examen)
//   session     → ids que ya salieron en esta partida: no se repiten mientras queden otras
export function drawFromDeck(deck, ids, { failed = () => false, weight = () => 1, session = new Set(), rnd = Math.random } = {}) {
  const pool = ids.map(String);
  if (!pool.length) return null;
  const inPool = new Set(pool);
  let seen = new Set(deck.seen || []);
  let unseen = pool.filter((id) => !seen.has(id));
  if (!unseen.length) {                     // se terminó el mazo: se mezcla de nuevo
    seen = new Set([...seen].filter((id) => !inPool.has(id)));
    unseen = pool;
  }
  const notLast = (id) => id !== deck.last;
  const fresh = (id) => notLast(id) && !session.has(id);
  const options = [unseen.filter(fresh), unseen.filter(notLast), pool.filter(notLast), pool];
  const cand = options.find((list) => list.length);
  const weights = cand.map((id) => Math.max(0.01, weight(id)) * (failed(id) ? FAILED_BOOST : 1));
  let r = rnd() * weights.reduce((a, b) => a + b, 0);
  let pick = cand[cand.length - 1];
  for (let i = 0; i < cand.length; i++) {
    r -= weights[i];
    if (r <= 0) { pick = cand[i]; break; }
  }
  seen.add(pick);
  deck.seen = [...seen];
  deck.last = pick;
  session.add(pick);
  return pick;
}
