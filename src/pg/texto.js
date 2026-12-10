// Corrección de respuestas escritas en Inglés.
// Tolerante: mayúsculas, espacios de más, puntuación final, comas y tipo de apóstrofe.
// Estricta: todo lo demás (contracciones solo si figuran en `aceptadas`, ni una palabra de más o de menos).

export function normalizeEn(s) {
  return String(s || '')
    .normalize('NFKC')
    .replace(/[\p{Cf}\uFFFC]/gu, '')    // caracteres invisibles que meten algunos teclados o al pegar
    .replace(/[\u2018\u2019\u02BC\u00B4`\u2032]/g, "'")
    .toLowerCase()
    .replace(/,/g, ' ')
    .replace(/[.!?]+(?=\s|$)/g, ' ')   // punto, ! o ? al final de la respuesta o de una oración
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^| )l(?= |'|$)/g, '$1i');   // una "l" suelta es una "I": se ven iguales en pantalla
}

export function checkWritten(user, respuesta, aceptadas = []) {
  const u = normalizeEn(user);
  if (!u) return false;
  return [respuesta, ...aceptadas].some((a) => normalizeEn(a) === u);
}
