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

export function validarDatos() {
  const url = new URL('../src/data/asientos_contabilidad.json', import.meta.url);
  const data = JSON.parse(readFileSync(url, 'utf8'));
  return { total: data.asientos.length, errores: validarAsientos(data) };
}

export function validarPlugin() {
  return {
    name: 'validar-asientos',
    buildStart() {
      const { total, errores } = validarDatos();
      if (errores.length) {
        console.warn(`\n⚠️  Validación de asientos: ${errores.length} problema(s)`);
        for (const e of errores) console.warn('   - ' + e);
      } else {
        console.log(`✔ Validación: los ${total} asientos balancean.`);
      }
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { total, errores } = validarDatos();
  if (errores.length) { console.error(errores.join('\n')); process.exit(1); }
  console.log(`✔ Los ${total} asientos balancean.`);
}
