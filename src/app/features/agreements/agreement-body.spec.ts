import { describe, expect, it } from 'vitest';
import { parseAgreementBody } from './agreement-body';

describe('lectura del texto publicado de un acuerdo', () => {
  const parse = (body: string, title = 'Aviso de privacidad') => parseAgreementBody(body, title, 'p');

  it('reconoce apartados, párrafos, listas y negritas', () => {
    const blocks = parse('## Quién decide\n\nTexto con **énfasis** y más.\n\n- Primero\n- Segundo\n\n### Detalle\n\n1. Uno\n2. Dos');
    expect(blocks.map(block => block.type)).toEqual(['heading', 'paragraph', 'list', 'heading', 'list']);
    expect(blocks[0]).toMatchObject({ level: 2, id: 'p-1', text: 'Quién decide' });
    expect(blocks[3]).toMatchObject({ level: 3, id: 'p-2' });
    expect(blocks[1]).toMatchObject({ parts: [{ text: 'Texto con ', strong: false }, { text: 'énfasis', strong: true }, { text: ' y más.', strong: false }] });
    expect(blocks[2]).toMatchObject({ ordered: false });
    expect(blocks[4]).toMatchObject({ ordered: true });
  });

  it('omite el título principal si repite el del documento, pero conserva otros', () => {
    expect(parse('# Aviso de privacidad\n\nTexto.').map(block => block.type)).toEqual(['paragraph']);
    expect(parse('# Otro título\n\nTexto.')[0]).toMatchObject({ type: 'heading', text: 'Otro título' });
  });

  it('no interpreta HTML: lo deja como texto', () => {
    const [block] = parse('<script>alert(1)</script> y <b>negrita</b>');
    expect(block).toMatchObject({ type: 'paragraph', parts: [{ text: '<script>alert(1)</script> y <b>negrita</b>', strong: false }] });
  });

  it('un texto sin formato sigue siendo legible como párrafos', () => {
    const blocks = parse('Primer párrafo.\nSegunda línea del mismo.\n\nSegundo párrafo.');
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ parts: [{ text: 'Primer párrafo.\nSegunda línea del mismo.' }] });
  });
});
