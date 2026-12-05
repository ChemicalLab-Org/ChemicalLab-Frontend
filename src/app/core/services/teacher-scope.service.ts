import { Injectable, Injector, computed, inject } from '@angular/core';
import { CanActivateFn } from '@angular/router';
import { toObservable } from '@angular/core/rxjs-interop';
import { Observable, defer, filter, map, of, switchMap, take } from 'rxjs';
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

  /** Pantallas docentes en una instalación institucional (los servicios compartidos con el alumno no cambian). */
  get teacherMode(): boolean {
    return this.institutional && this.auth.currentRole() !== 'ESTUDIANTE';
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

  /** Nombre de la sección activa sin el código institucional ("Química · 2.º A"). */
  currentName(): string {
    const scope = this.context.section();
    return scope ? sectionName(scope.className) : '';
  }

  /**
   * Ejecuta la consulta con la sección activa: si aún no hay una, espera a que el selector la resuelva.
   * Las respuestas que llegan después de cambiar de colegio o sección se descartan.
   */
  run<T>(request: (scope: ClassChoice) => Observable<T>): Observable<T> {
    if (!this.context.active) this.start();
    // La sección se lee al suscribirse: la copia observable de la señal puede ir un ciclo por detrás del selector.
    return defer(() => {
      const now = this.context.section();
      return now ? of(now) : this.section$.pipe(filter((scope): scope is ClassChoice => !!scope), take(1));
    }).pipe(
      switchMap(scope => {
        const tag = this.context.tag();
        return request(scope).pipe(this.context.current(tag));
      }),
    );
  }
}

const ORDINAL_WORDS: Record<string, string> = {
  primer: '1', primero: '1', primera: '1', segundo: '2', segunda: '2', tercer: '3', tercero: '3', tercera: '3',
  cuarto: '4', cuarta: '4', quinto: '5', quinta: '5', sexto: '6', sexta: '6',
};
/** "2.º A", "2° A", "2do A", "2A": número, marca ordinal opcional y una sola letra. */
const NUMERIC_GROUP = /(?:^|[^\p{L}\d])(\d{1,2})\s*(?:\.?\s*[º°ª]|(?:er|ro|do|to|vo|no|mo)(?![\p{L}]))?\.?\s*([A-Za-zÑñ])(?![\p{L}\d])/u;
/** "Segundo A", "Primer B". */
const WORD_GROUP = /(?:^|[^\p{L}])(primer[oa]?|segund[oa]|tercer[oa]?|cuart[oa]|quint[oa]|sext[oa])\s+([A-Za-zÑñ])(?![\p{L}\d])/iu;

/**
 * Nombre de la sección sin el código institucional: el catálogo envía "nombre · código"
 * (p. ej. "Química · 2.º A · Y4F7S8") y el código nunca forma parte del grado ni de la sección.
 */
export function sectionName(className: string): string {
  const parts = className.split('·').map(part => part.trim()).filter(Boolean);
  if (parts.length > 1 && !/\s/.test(parts[parts.length - 1])) parts.pop();
  return parts.join(' · ');
}

/**
 * Grado y letra de la sección institucional, buscados dentro de su nombre e ignorando el curso y el código:
 * "Química · 2.º A" → { grade: "2", section: "A" }. Si no se reconocen: grado vacío y el nombre como sección.
 */
export function sectionGroup(scope: ClassChoice): { grade: string; section: string } {
  const name = sectionName(scope.className);
  for (const part of name.split('·').map(segment => segment.trim())) {
    const numeric = NUMERIC_GROUP.exec(part);
    if (numeric) return { grade: String(Number(numeric[1])), section: numeric[2].toUpperCase() };
    const word = WORD_GROUP.exec(part);
    if (word) return { grade: ORDINAL_WORDS[word[1].toLowerCase()], section: word[2].toUpperCase() };
  }
  return { grade: '', section: name };
}

/**
 * Antes de abrir una pantalla docente institucional espera a que el selector resuelva colegio y sección,
 * para que sus primeras consultas ya usen la sección activa.
 */
export const teacherSectionReady: CanActivateFn = () => {
  const scope = inject(TeacherScopeService);
  if (!scope.teacherMode) return true;
  if (!scope.context.active) scope.start();
  const settled = computed(() => scope.context.loaded() || !!scope.context.error());
  return toObservable(settled, { injector: inject(Injector) }).pipe(filter(Boolean), take(1), map(() => true));
};
