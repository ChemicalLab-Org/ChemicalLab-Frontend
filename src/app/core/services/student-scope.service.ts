import { Injectable, Injector, computed, inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { toObservable } from '@angular/core/rxjs-interop';
import { Observable, catchError, filter, map, of, switchMap, take, throwError } from 'rxjs';
import { ClassChoice, InstitutionalCatalogApi } from '../../features/institutional-evaluations/catalog-api';
import { AuthService } from './auth.service';
import { ExamSessionService } from './exam-session.service';
import { InstitutionContextService } from './institution-context.service';

/** Mensaje para un estudiante institucional que no tiene ninguna matrícula vigente. */
export const NO_ENROLLMENT_MESSAGE =
  'No tienes una matrícula activa en ninguna sección. Consulta con tu docente o con la administración de tu colegio.';

/**
 * Colegio y sección activos del panel del estudiante.
 * <p>
 * En una instalación institucional las pantallas originales del estudiante conservan su diseño y sus servicios;
 * estos consultan aquí la sección elegida en el selector Colegio → Sección y llaman a los endpoints institucionales.
 */
@Injectable({ providedIn: 'root' })
export class StudentScopeService {
  private readonly auth = inject(AuthService);
  private readonly exam = inject(ExamSessionService);
  readonly context = inject(InstitutionContextService);
  /** Estado del contexto: resuelto (con o sin sección) o con error de consulta. */
  private readonly state$ = toObservable(computed(() => ({
    settled: this.context.loaded() || !!this.context.error(),
    section: this.context.section(),
    error: this.context.error(),
  })));
  private releaseGuard: (() => void) | null = null;

  get institutional(): boolean {
    return !!this.auth.currentUser()?.institutionalInstallation;
  }

  /**
   * Pantallas del estudiante en una instalación institucional: la cuenta ESTUDIANTE siempre; una cuenta
   * INSTITUCIONAL, mientras tenga abierto el panel del estudiante.
   */
  get studentMode(): boolean {
    if (!this.institutional) return false;
    return this.auth.currentRole() === 'ESTUDIANTE' || this.context.role === 'student';
  }

  /** Activa (o revalida) el contexto del estudiante de la cuenta actual. */
  start(): void {
    const userId = this.auth.currentUser()?.userId;
    this.context.start({ role: 'student', storageKey: `chemicallab.context.student.${userId}` });
    // Durante un intento en curso no se cambia de colegio ni de sección.
    this.releaseGuard ??= this.context.registerLeaveGuard(() => !this.exam.isActive());
  }

  current(): ClassChoice | null {
    return this.context.section();
  }

  /**
   * Ejecuta la consulta con la sección activa: si aún no hay una, espera a que el selector la resuelva. Sin
   * matrícula vigente falla con un mensaje claro. Las respuestas que llegan tras cambiar de sección se descartan.
   */
  run<T>(request: (scope: ClassChoice) => Observable<T>): Observable<T> {
    if (!this.context.active || this.context.role !== 'student') this.start();
    return this.state$.pipe(
      filter(state => state.settled),
      take(1),
      switchMap(({ section, error }) => {
        if (!section) return throwError(() => ({ status: error ? 0 : 403, error: { message: error || NO_ENROLLMENT_MESSAGE } }));
        const tag = this.context.tag();
        return request(section).pipe(this.context.current(tag));
      }),
    );
  }
}

/** Abre las pantallas del estudiante a la cuenta ESTUDIANTE o a la INSTITUCIONAL matriculada en alguna sección. */
export const studentAccessGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const forbidden = inject(Router).parseUrl('/forbidden');
  const role = auth.currentRole();
  if (role === 'ESTUDIANTE') return true;
  if (!auth.currentUser()?.institutionalInstallation || role !== 'INSTITUCIONAL') return forbidden;
  return inject(InstitutionalCatalogApi).teacherSchools().pipe(
    map(roles => roles.student ? true : forbidden),
    catchError(() => of(forbidden)),
  );
};

/**
 * Antes de abrir una pantalla del estudiante institucional espera a que el selector resuelva colegio y sección,
 * para que sus primeras consultas ya usen la sección activa. Sin ninguna matrícula vigente lleva al Inicio,
 * que muestra el aviso en lugar de una pantalla vacía.
 */
export const studentSectionReady: CanActivateFn = route => {
  const scope = inject(StudentScopeService);
  if (!scope.institutional) return true;
  const router = inject(Router);
  scope.start();
  const settled = computed(() => scope.context.loaded() || !!scope.context.error());
  return toObservable(settled, { injector: inject(Injector) }).pipe(filter(Boolean), take(1), map(() => {
    const home = route.routeConfig?.path === 'student-dashboard';
    const enrolled = scope.context.schools().some(school => school.sections.length > 0);
    return home || enrolled || scope.context.error() ? true : router.parseUrl('/student-dashboard');
  }));
};
