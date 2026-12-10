// Validación de datos: avisa si algún asiento no balancea (Debe ≠ Haber) o tiene campos raros.
// Corre sola al iniciar `npm run dev` y `npm run build` (plugin de Vite) y también con `node scripts/validar.js`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const NATS = new Set(['A+', 'A−', 'P+', 'P−', 'PN+', 'PN−', 'RP+', 'RP−', 'RN+', 'RN−', 'AVA+', 'AVA−', 'AVP+', 'AVP−']);

export function validarAsientos(data) {
  const errores = [];
  for (const a of data.asientos) {
    let d = 0, h = 0;
    for (const l of a.lineas) {
      if (l.lado === 'D') d += l.monto; else if (l.lado === 'H') h += l.monto;
      else errores.push(`${a.id}: lado inválido "${l.lado}"`);
      if (!NATS.has(l.naturaleza)) errores.push(`${a.id}: naturaleza desconocida "${l.naturaleza}" en ${l.cuenta}`);
    }
    if (Math.abs(d - h) > 0.005) errores.push(`${a.id}: NO BALANCEA (Debe ${d} ≠ Haber ${h})`);
    if (!['VP', 'VM', 'VO'].includes(a.variacion)) errores.push(`${a.id}: variación inválida "${a.variacion}"`);
  }
  return errores;
}

export function validarIngles(data) {
  const errores = [];
  if (data.length !== 315) errores.push(`inglés: se esperaban 315 preguntas y hay ${data.length}`);
  const par = data.filter((q) => q.tipo === 'transformar').length;
  if (par !== 126) errores.push(`inglés: se esperaban 126 de paraphrasing y hay ${par}`);
  if (new Set(data.map((q) => q.id)).size !== data.length) errores.push('inglés: hay ids repetidos');
  for (const q of data) {
    if (!Array.isArray(q.opciones) || q.opciones.length !== 3) errores.push(`inglés ${q.id}: no tiene 3 opciones`);
    else if (q.opciones[q.correcta] !== q.respuesta) errores.push(`inglés ${q.id}: la respuesta no coincide con la opción correcta`);
  }
  return errores;
}

const leer = (nombre) => JSON.parse(readFileSync(new URL('../src/data/' + nombre, import.meta.url), 'utf8'));

export function validarDatos() {
  const data = leer('asientos_contabilidad.json');
  const en = [...leer('preguntas_ingles.json'), ...leer('preguntas_ingles_extra.json')];
  return { total: data.asientos.length, ingles: en.length, errores: [...validarAsientos(data), ...validarIngles(en)] };
}

export function validarPlugin() {
  return {
    name: 'validar-asientos',
    buildStart() {
      const { total, ingles, errores } = validarDatos();
      if (errores.length) {
        console.warn(`\n⚠️  Validación de datos: ${errores.length} problema(s)`);
        for (const e of errores) console.warn('   - ' + e);
      } else {
        console.log(`✔ Validación: los ${total} asientos balancean y las ${ingles} preguntas de inglés están bien armadas.`);
      }
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { total, ingles, errores } = validarDatos();
  if (errores.length) { console.error(errores.join('\n')); process.exit(1); }
  console.log(`✔ Los ${total} asientos balancean y las ${ingles} preguntas de inglés están bien armadas.`);
}
