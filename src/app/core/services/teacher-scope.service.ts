import { Injectable, inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { Observable, filter, switchMap, take } from 'rxjs';
import { ClassChoice, InstitutionalCatalogApi } from '../../features/institutional-evaluations/catalog-api';
import { AuthService } from './auth.service';
import { InstitutionContextService, teacherSchoolStates } from './institution-context.service';

/**
 * Colegio y sección activos del panel docente para los servicios de las pantallas originales.
 * <p>
 * En una instalación institucional las pantallas docentes conservan su diseño y sus servicios; estos
 * consultan aquí la sección elegida en el selector Colegio → Sección y llaman a los endpoints institucionales.
 */
@Injectable({ providedIn: 'root' })
export class TeacherScopeService {
  private readonly auth = inject(AuthService);
  private readonly catalog = inject(InstitutionalCatalogApi);
  readonly context = inject(InstitutionContextService);
  private readonly section$ = toObservable(this.context.section);

  get institutional(): boolean {
    return !!this.auth.currentUser()?.institutionalInstallation;
  }

  /** Activa (o revalida) el contexto docente de la cuenta actual. */
  start(): void {
    const userId = this.auth.currentUser()?.userId;
    this.context.start({
      role: 'teacher',
      storageKey: `chemicallab.context.teacher.${userId}`,
      legacyKeys: [`chemicallab.teacher.section.${userId}`],
      schools: teacherSchoolStates(this.catalog),
    });
  }

  /** Sección activa en este momento, si ya hay una elegida. */
  current(): ClassChoice | null {
    return this.context.section();
  }

  /**
   * Ejecuta la consulta con la sección activa: si aún no hay una, espera a que el selector la resuelva.
   * Las respuestas que llegan después de cambiar de colegio o sección se descartan.
   */
  run<T>(request: (scope: ClassChoice) => Observable<T>): Observable<T> {
    if (!this.context.active) this.start();
    return this.section$.pipe(
      filter((scope): scope is ClassChoice => !!scope),
      take(1),
      switchMap(scope => {
        const tag = this.context.tag();
        return request(scope).pipe(this.context.current(tag));
      }),
    );
  }
}
