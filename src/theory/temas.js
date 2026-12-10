// A qué sección de resumen_gramatica.md lleva "Ver teoría" según el tema de la pregunta.
export const TEMA_SECCION = {
  'Present simple vs continuous': 'Present simple vs present continuous',
  'State verbs': 'State verbs: no van en continuous',
  'Adverbios de frecuencia': 'Present simple vs present continuous',
  'Past simple vs continuous': 'Past simple vs past continuous',
  'Past perfect': 'Past perfect',
  'used to / would': 'used to, would y be used to',
  'be used to': 'used to, would y be used to',
  'Present perfect': 'Present perfect simple',
  'for, since, just, already, yet': 'Present perfect simple',
  'Present perfect continuous': 'Present perfect continuous',
  'will / going to': 'Los futuros',
  'Presente con valor de futuro': 'Los futuros',
  'Future continuous': 'Los futuros',
  'Future perfect': 'Los futuros',
  'Modales de obligación': 'Obligación, permiso y consejo',
  'Consejo': 'Obligación, permiso y consejo',
  'Condicionales 0-1-2': 'Condicionales 0, 1 y 2',
  'unless': 'Condicionales 0, 1 y 2',
  'Voz pasiva': 'La pasiva',
  'Have something done': 'Have something done',
  'Gerundio e infinitivo': 'Gerundio (-ing) vs infinitivo (to + verbo)',
  'Relative clauses': 'Relative clauses',
  'Quantifiers': 'Quantifiers',
  'Reported speech: afirmaciones': 'Reported speech: los 4 tipos',
  'Say vs tell': 'Say vs tell',
  'Reported speech: preguntas': 'Preguntas',
  'Reported speech: órdenes y pedidos': 'Órdenes y pedidos',
  'Reported speech: sugerencias': 'Suggestions (sugerencias)',
  'Deducción': 'Modales de deducción (adivinar con lógica)',
  'Third conditional': 'Third conditional',
  'some-, any-, no-, every-': 'Some-, any-, no-, every-',
  'so / such': 'So y such',
  'I wish / If only': 'I wish / If only',
};

// si el tema no está en la lista, se abre la parte de la unidad
export const UNIDAD_SECCION = (u) => {
  const par = Math.floor((Number(u || 1) - 1) / 2);
  return [
    'Units 1 y 2 – Presentes y pasados',
    'Units 3 y 4 – Present perfect y futuros',
    'Units 5 y 6 – Modales, condicionales, pasiva y gerundios',
    'Units 7 y 8 – Relative clauses, quantifiers y reported speech',
    'Units 9 y 10 – Deducción, third conditional, pronombres y deseos',
  ][par];
};

export const seccionDe = (tema, unidad) => TEMA_SECCION[tema] || UNIDAD_SECCION(unidad);
