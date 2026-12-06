import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgreementText } from '../../core/services/agreements.service';
import { AgreementReadingComponent } from './agreement-reading.component';

const text = (body: string): AgreementText => ({
  body,
  document: { id: 1, code: 'aviso-de-privacidad', version: 3, kind: 'NOTICE', title: 'Aviso de privacidad', sha256: 'a'.repeat(64),
    changeSummary: 'Resumen del cambio', publishedAt: '2026-11-30T12:00:00Z', institutionId: null, institutionName: null, required: false },
});

describe('lectura cómoda de un acuerdo', () => {
  let fixture: ComponentFixture<AgreementReadingComponent>;
  beforeEach(() => { TestBed.configureTestingModule({}); });
  afterEach(() => { fixture?.destroy(); vi.restoreAllMocks(); });

  function show(body: string) {
    fixture = TestBed.createComponent(AgreementReadingComponent);
    fixture.componentRef.setInput('text', text(body));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('ofrece un índice con un enlace por apartado y un título enfocable por cada uno', () => {
    const root = show('## Uno\n\nTexto.\n\n## Dos\n\nMás texto.\n\n## Tres\n\nFin.');
    const links = [...root.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Índice del documento"] a')];
    expect(links.map(link => link.textContent?.trim())).toEqual(['Uno', 'Dos', 'Tres']);
    for (const link of links) {
      const target = root.querySelector(`[id="${link.getAttribute('href')!.slice(1)}"]`) as HTMLElement;
      expect(target.tagName).toBe('H2');
      expect(target.getAttribute('tabindex')).toBe('-1');
    }
  });

  it('al activar un enlace del índice se desplaza, mueve el foco al apartado y no cambia la URL', () => {
    const root = show('## Uno\n\nTexto.\n\n## Dos\n\nMás texto.');
    const target = root.querySelectorAll<HTMLElement>('h2')[1];
    target.scrollIntoView = vi.fn();
    const focus = vi.spyOn(target, 'focus');
    const link = root.querySelectorAll<HTMLAnchorElement>('nav a')[1];
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('no muestra índice cuando el documento tiene un solo apartado o ninguno', () => {
    expect(show('Texto sin apartados.').querySelector('nav')).toBeNull();
    fixture.destroy();
    expect(show('## Único\n\nTexto.').querySelector('nav')).toBeNull();
  });

  it('expone el avance como barra de progreso accesible y solo informativa', () => {
    const root = show('## Uno\n\nTexto.\n\n## Dos\n\nTexto.');
    const bar = root.querySelector('[role=progressbar]')!;
    expect(bar.getAttribute('aria-label')).toBe('Avance de lectura');
    expect(bar.getAttribute('aria-valuemin')).toBe('0');
    expect(bar.getAttribute('aria-valuemax')).toBe('100');
    expect(Number(bar.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(0);
    expect(bar.getAttribute('aria-valuetext')).toMatch(/% leído$/);
    expect(root.querySelector('button, input')).toBeNull();
  });

  it('muestra la versión y la fecha, y trata el texto publicado como texto', () => {
    const root = show('Hola <img src=x onerror=alert(1)> mundo');
    expect(root.textContent).toContain('Versión 3');
    expect(root.textContent).toContain('Hola <img src=x onerror=alert(1)> mundo');
    expect(root.querySelector('img')).toBeNull();
  });
});
