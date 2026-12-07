import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/services/auth.service';
import { TeacherEvaluationsComponent } from './teacher-evaluations.component';

describe('Intentos máximos al editar una evaluación', () => {
  function edit(lastDueAt: string | null | undefined): string {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: AuthService, useValue: { currentUser: signal({ username: 'ficticio' }), currentRole: signal('DOCENTE'), getToken: () => null, logout: vi.fn() } },
    ] });
    const fixture = TestBed.createComponent(TeacherEvaluationsComponent);
    fixture.detectChanges();
    fixture.componentInstance.openEdit({ id: 1, title: 'Ficticia', maxAttempts: 1, lastDueAt } as any);
    fixture.detectChanges();
    return fixture.nativeElement.textContent;
  }
  const at = (minutes: number) => new Date(Date.now() + minutes * 60000).toISOString();

  it('avisa de que el plazo venció y qué hacer', () => {
    const text = edit(at(-1));
    expect(text).toContain('El plazo de esta evaluación ya venció'); expect(text).toContain('crea una evaluación nueva');
  });
  it('con el plazo vigente explica el efecto inmediato y que la corrección puede ocultarse', () => {
    const text = edit(at(60));
    expect(text).toContain('Se aplica de inmediato'); expect(text).toContain('la corrección puede volver a ocultarse');
    expect(text).not.toContain('ya venció');
  });
  it('no cambia la pantalla del motor heredado', () => {
    expect(edit(undefined)).not.toMatch(/Se aplica de inmediato|ya venció/);
  });
});
