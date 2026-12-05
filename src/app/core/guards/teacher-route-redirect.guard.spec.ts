import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, GuardResult, provideRouter, RouterStateSnapshot } from '@angular/router';
import { firstValueFrom, isObservable, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InstitutionalCatalogApi } from '../../features/institutional-evaluations/catalog-api';
import { AuthService } from '../services/auth.service';
import { ExamSessionService } from '../services/exam-session.service';
import { teacherRouteRedirect } from './teacher-route-redirect.guard';

describe('Acceso a las herramientas del panel docente', () => {
  const roles = vi.fn();
  let exam: ExamSessionService;

  beforeEach(() => {
    roles.mockReset().mockReturnValue(of({ teacher: true, schoolAdministrator: false, student: false }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: {
          currentUser: () => ({ institutionalInstallation: true }),
          currentRole: () => 'INSTITUCIONAL',
        } },
        { provide: InstitutionalCatalogApi, useValue: { teacherSchools: roles } },
      ],
    });
    exam = TestBed.inject(ExamSessionService);
  });

  async function redirect(path: string): Promise<GuardResult> {
    const route = { routeConfig: { path }, queryParams: {}, fragment: null } as ActivatedRouteSnapshot;
    const state = { url: '/' + path } as RouterStateSnapshot;
    const result = TestBed.runInInjectionContext(() => teacherRouteRedirect(route, state));
    return isObservable(result) ? firstValueFrom(result) : result;
  }

  it.each([
    ['periodic-table', '/docencia/tabla-periodica'],
    ['compounds', '/docencia/formacion-compuestos'],
    ['teacher/concepts', '/docencia/contenidos'],
    ['teacher/passwords', '/docencia/contrasenas'],
  ])('abre %s dentro del menú docente', async (path, expected) => {
    expect(String(await redirect(path))).toBe(expected);
  });

  it('conserva la ruta común para una cuenta de alumno', async () => {
    roles.mockReturnValue(of({ teacher: false, schoolAdministrator: false, student: true }));
    expect(await redirect('periodic-table')).toBe(true);
    expect(await redirect('concepts')).toBe(true);
  });

  it('conserva la herramienta del intento activo', async () => {
    exam.start({ attemptId: 9, evaluationId: 5, allowPeriodicTable: true, allowChemicalCalculator: true });
    expect(await redirect('compounds')).toBe(true);
    expect(roles).not.toHaveBeenCalled();
  });
});
