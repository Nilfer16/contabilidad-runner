// Parser chico de Markdown, solo con lo que usa resumen_gramatica.md:
// títulos, tablas, listas, citas, párrafos y **negrita**, *cursiva*, ~~tachado~~, `código`.

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const slug = (s) => 't-' + String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/~~(.+?)~~/g, '<s>$1</s>');
}

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const isSep = (line) => /^\s*\|?\s*:?-{3,}/.test(line);
const blockStart = /^(#{1,4} |\||- |\d+\. |>)/;

// Devuelve { html, headings: [{ level, text, id }] }
export function renderMarkdown(src) {
  const lines = String(src).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const headings = [];
  const used = new Set();
  let i = 0;
  const take = (test, map) => {
    const got = [];
    while (i < lines.length && test(lines[i])) got.push(map(lines[i++]));
    return got;
  };
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const h = /^(#{1,4}) (.*)$/.exec(line);
    if (h) {
      const level = h[1].length, text = h[2].trim();
      let id = slug(text);
      while (used.has(id)) id += '-2';
      used.add(id);
      headings.push({ level, text, id });
      out.push(`<h${level} id="${id}">${inline(text)}</h${level}>`);
      i++;
    } else if (line.startsWith('|')) {
      const rows = take((l) => l.startsWith('|'), (l) => l);
      const head = rows.length > 1 && isSep(rows[1]) ? cells(rows.shift()) : null;
      if (head) rows.shift();
      const th = head ? `<thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>` : '';
      const tb = rows.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('');
      out.push(`<div class="th-table"><table>${th}<tbody>${tb}</tbody></table></div>`);
    } else if (/^- /.test(line)) {
      out.push(`<ul>${take((l) => /^- /.test(l), (l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`);
    } else if (/^\d+\. /.test(line)) {
      out.push(`<ol>${take((l) => /^\d+\. /.test(l), (l) => `<li>${inline(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>`);
    } else if (line.startsWith('>')) {
      const parts = take((l) => l.startsWith('>'), (l) => l.replace(/^>\s?/, ''));
      out.push(`<blockquote>${parts.join('\n').split(/\n\s*\n/).filter((p) => p.trim()).map((p) => `<p>${inline(p)}</p>`).join('')}</blockquote>`);
    } else {
      const parts = [lines[i++]];
      parts.push(...take((l) => l.trim() && !blockStart.test(l), (l) => l));
      out.push(`<p>${inline(parts.join(' '))}</p>`);
    }
  }
  return { html: out.join('\n'), headings };
}
