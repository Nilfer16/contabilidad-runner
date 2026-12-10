# Contabilidad Runner

Juego para estudiar dos materias: Contabilidad (curso de ingreso a Economía, UNLaM) e Inglés (Gateway to the World B1+, Units 1–10). Cada una con Runner y Preguntados, y progreso separado. Inglés tiene además Teoría y Examen modelo.

- Jugar: https://nilfer16.github.io/contabilidad-runner/
- Datos: `src/data/` (preguntas, exámenes, resúmenes y dibujos del speaking)
- Si cambia `resumen_speaking.html`: `node scripts/armar_speaking.js`
- Desarrollo: `npm install` · `npm run dev` · `npm run build`
- Pruebas: `node tests/logic.mjs` y, con `npm run preview` abierto, `node tests/run.mjs`, `node tests/ingles.mjs` y `node tests/v4.mjs`
