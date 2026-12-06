/** Fragmento de línea: texto normal o en negrita (`**texto**`). Nunca HTML: la plantilla lo pinta como texto. */
export interface InlinePart { text: string; strong: boolean }

export type BodyBlock =
  | { type: 'heading'; level: 2 | 3; id: string; text: string }
  | { type: 'paragraph'; parts: InlinePart[] }
  | { type: 'list'; ordered: boolean; items: InlinePart[][] };

const HEADING = /^(#{1,3})\s+(.*\S)\s*$/;
const BULLET = /^\s*[-*]\s+(.*\S)\s*$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*\S)\s*$/;

export function inlineParts(line: string): InlinePart[] {
  const parts: InlinePart[] = [];
  line.split(/\*\*(.+?)\*\*/g).forEach((chunk, index) => {
    if (chunk) parts.push({ text: chunk, strong: index % 2 === 1 });
  });
  return parts;
}

/**
 * Convierte el texto publicado de un documento en bloques. Reconoce títulos (`#`, `##`, `###`), listas con viñeta
 * o numeradas, negritas y párrafos. Un `#` igual al título del documento se omite porque la pantalla ya lo muestra.
 */
export function parseAgreementBody(body: string, documentTitle: string, idPrefix: string): BodyBlock[] {
  const blocks: BodyBlock[] = [];
  // Un objeto y no variables sueltas: `flush` las reasigna y TypeScript no seguiría su estrechamiento.
  const open: { paragraph: string[]; list: { ordered: boolean; items: InlinePart[][] } | null } = { paragraph: [], list: null };
  let sections = 0;
  const flush = () => {
    if (open.paragraph.length) blocks.push({ type: 'paragraph', parts: inlineParts(open.paragraph.join('\n')) });
    if (open.list) blocks.push({ type: 'list', ...open.list });
    open.paragraph = [];
    open.list = null;
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line.trim()) { flush(); continue; }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      const text = heading[2].replace(/\*\*/g, '');
      if (heading[1].length === 1 && text.toLowerCase() === documentTitle.trim().toLowerCase()) continue;
      blocks.push({ type: 'heading', level: heading[1].length === 3 ? 3 : 2, id: `${idPrefix}-${++sections}`, text });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const item = bullet ?? numbered;
    if (item) {
      const ordered = numbered !== null;
      if (open.paragraph.length || (open.list && open.list.ordered !== ordered)) flush();
      open.list ??= { ordered, items: [] };
      open.list.items.push(inlineParts(item[1]));
      continue;
    }
    if (open.list) flush();
    open.paragraph.push(line);
  }
  flush();
  return blocks;
}
