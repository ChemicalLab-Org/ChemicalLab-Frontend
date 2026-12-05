import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { Observable, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { TeacherScopeService } from '../../core/services/teacher-scope.service';
import { UserManagementService } from '../../core/services/user-management.service';
import { ClassChoice, InstitutionalCatalogApi } from '../institutional-evaluations/catalog-api';
import { TeacherDashboardComponent } from './teacher-dashboard.component';

const active: ClassChoice = { institutionId: 1, institutionName: 'Colegio A', classId: 7,
  className: 'Química · 2.º A · Y4F7S8', teacher: true, student: false };

function render(institutional: boolean) {
  const rosterSummary = vi.fn(() => of({ students: 17, createdEvaluations: 2, openEvaluations: 1 }));
  const studentSummary = vi.fn(() => of({ total: 5, active: 5, groups: [] }));
  TestBed.configureTestingModule({
    imports: [TeacherDashboardComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { data: {} } } },
      { provide: AuthService, useValue: { currentUser: () => ({ userId: 48, institutionalInstallation: institutional }), logout: vi.fn() } },
      { provide: InstitutionalCatalogApi, useValue: { rosterSummary } },
      { provide: UserManagementService, useValue: { studentSummary } },
      { provide: TeacherScopeService, useValue: {
        institutional,
        current: signal(institutional ? active : null),
        currentName: () => (institutional ? 'Química · 2.º A' : ''),
        run: <T>(request: (scope: ClassChoice) => Observable<T>) => request(active),
        context: { refresh: vi.fn(), stop: vi.fn() },
      } },
    ],
  });
  // El selector de sección y el menú lateral se prueban por separado.
  TestBed.overrideComponent(TeacherDashboardComponent, { set: { imports: [], schemas: [CUSTOM_ELEMENTS_SCHEMA] } });
  const fixture = TestBed.createComponent(TeacherDashboardComponent);
  fixture.detectChanges();
  return { fixture, rosterSummary, studentSummary, text: () => fixture.nativeElement.textContent as string };
}

describe('Inicio del docente', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('resume la sección activa sin su código y sin selectores propios de sección', () => {
    const { fixture, rosterSummary, studentSummary, text } = render(true);
    expect(rosterSummary).toHaveBeenCalledWith(active);
    expect(studentSummary).not.toHaveBeenCalled();
    expect(text()).toContain('Aquí tienes el resumen de Química · 2.º A · Colegio A.');
    expect(text()).not.toContain('Y4F7S8');
    const values = Array.from(fixture.nativeElement.querySelectorAll('.metric__value') as NodeListOf<HTMLElement>)
      .map(value => value.textContent?.trim());
    expect(values).toEqual(['17', '2', '1']);
    expect(fixture.nativeElement.querySelectorAll('select')).toHaveLength(0);
    expect(text()).toContain('Accesos rápidos');
  });

  it('fuera de la instalación institucional cuenta los estudiantes del docente', () => {
    const { fixture, rosterSummary, studentSummary } = render(false);
    expect(studentSummary).toHaveBeenCalledWith(48);
    expect(rosterSummary).not.toHaveBeenCalled();
    expect((fixture.nativeElement.querySelector('.metric__value') as HTMLElement).textContent?.trim()).toBe('5');
  });
});
