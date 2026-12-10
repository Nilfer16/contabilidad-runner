// Los dibujos del speaking, incrustados en la app (funcionan sin conexión).
import playa from '../data/speaking_imagenes/playa.svg?inline';
import montana from '../data/speaking_imagenes/montana.svg?inline';
import ciudad from '../data/speaking_imagenes/ciudad.svg?inline';
import lago from '../data/speaking_imagenes/lago.svg?inline';
import biblioteca from '../data/speaking_imagenes/biblioteca.svg?inline';
import recital from '../data/speaking_imagenes/recital.svg?inline';
import { el } from '../ui.js';

export const FOTOS = { playa, montana, ciudad, lago, biblioteca, recital };

// "Picture 1" y "Picture 2" lado a lado
export function parDeFotos(nombres) {
  const box = el('div', 'fotos');
  nombres.forEach((n, i) => {
    const key = String(n).replace(/\.svg$/, '');
    const fig = el('figure');
    const img = el('img');
    img.src = FOTOS[key];
    img.alt = `Picture ${i + 1}: ${key}`;
    fig.append(img, el('figcaption', null, `Picture ${i + 1}`));
    box.appendChild(fig);
  });
  return box;
}
