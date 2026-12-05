import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import {
  EMPTY, MonoTypeOperatorFunction, Observable, Subscription, catchError, defaultIfEmpty, expand, filter, forkJoin, map, of, reduce,
} from 'rxjs';
import { environment } from '../../../environments/environment';
import type { ClassChoice, Page } from '../../features/institutional-evaluations/catalog-api';
import { AuthService } from './auth.service';
import { SessionCleanupService } from './session-cleanup.service';

export type SchoolStatus = 'ACTIVE' | 'SUSPENDED' | 'EXPIRED';
export interface SchoolState { institutionId: number; name: string; status: SchoolStatus; }
export interface ContextSchool extends SchoolState { sections: ClassChoice[]; }
/** Identidad de una respuesta: colegio, sección y generación del contexto que la pidió. */
export interface ContextTag { institutionId: number; classId: number; generation: number; }

export interface InstitutionContextConfig {
  /** Rol que se mira en cada sección del catálogo. */
  readonly role: 'teacher' | 'student';
  /** Clave de la preferencia persistida, ya calculada para la cuenta actual. */
  readonly storageKey: string;
  /** Claves antiguas que se leen una vez si no hay preferencia nueva. */
  readonly legacyKeys?: readonly string[];
  /** Estados de los colegios del rol, incluidos los suspendidos o sin vigencia. */
  readonly schools?: () => Observable<SchoolState[]>;
}

type Guard = () => boolean;
type Cleanup = () => void;

/**
 * Contexto institucional activo (colegio → sección) del panel abierto.
 * <p>
 * Es independiente del rol: el panel lo configura con {@link start}. Recuerda la preferencia por cuenta,
 * la vuelve a validar al recuperar el foco o ante un 403 del servidor y, al cambiar, pide confirmación si
 * hay cambios sin guardar, ejecuta las limpiezas registradas (conexiones, blobs) y avanza la generación
 * para que las respuestas tardías de la consulta anterior se descarten.
 */
@Injectable({ providedIn: 'root' })
export class InstitutionContextService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private config: InstitutionContextConfig | null = null;
  private loadingRequest: Subscription | null = null;
  private pendingRefresh = false;
  private readonly guards = new Set<Guard>();
  private readonly cleanups = new Set<Cleanup>();

  readonly schools = signal<ContextSchool[]>([]);
  readonly institutionId = signal<number | null>(null);
  readonly section = signal<ClassChoice | null>(null);
  readonly generation = signal(0);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly error = signal('');
  readonly revoked = signal('');
  readonly school = computed(() => this.schools().find(item => item.institutionId === this.institutionId()) ?? null);
  /** Mensaje de estado del colegio elegido cuando no está operativo. */
  readonly schoolNotice = computed(() => {
    const school = this.school();
    if (!school || school.status === 'ACTIVE') return '';
    return school.status === 'SUSPENDED'
      ? `${school.name} está suspendido. Mientras dure la suspensión no se pueden usar sus secciones. Consulta con la administración del colegio.`
      : `${school.name} no tiene una vigencia activa. Sus secciones volverán a estar disponibles cuando el colegio renueve el acceso.`;
  });

  /**
   * Activa el contexto para la cuenta y el rol dados. Si ya estaba activo con la misma configuración
   * (por ejemplo, al pasar de una herramienta a otra del mismo panel) conserva la selección y solo revalida.
   */
  constructor() {
    // Al cerrar sesión (manual, por expiración o desde otra pestaña) no queda contexto ni datos de colegio en memoria.
    inject(SessionCleanupService).register(() => this.stop());
  }

  start(config: InstitutionContextConfig): void {
    if (this.config && this.config.storageKey === config.storageKey && this.config.role === config.role) {
      this.refresh();
      return;
    }
    this.stop();
    this.config = config;
    this.refresh();
  }

  /** Olvida el contexto y su estado. Lo llama el panel al destruirse o al cerrar sesión. */
  stop(): void {
    this.loadingRequest?.unsubscribe();
    this.loadingRequest = null;
    this.runCleanups();
    this.config = null;
    this.pendingRefresh = false;
    this.schools.set([]);
    this.institutionId.set(null);
    this.section.set(null);
    this.generation.update(value => value + 1);
    this.loading.set(false);
    this.loaded.set(false);
    this.error.set('');
    this.revoked.set('');
  }

  get active(): boolean { return this.config !== null; }

  /** Panel que configuró el contexto (docente o estudiante), o null si no hay uno activo. */
  get role(): InstitutionContextConfig['role'] | null { return this.config?.role ?? null; }

  /** Vuelve a consultar colegios y secciones. Conserva la selección si sigue siendo válida. */
  refresh(): void {
    const config = this.config;
    if (!config) return;
    if (this.loading()) {
      this.pendingRefresh = true;
      return;
    }
    this.loading.set(true);
    this.error.set('');
    const sections = this.choices(0).pipe(
      expand(page => page.nextAfter === null ? EMPTY : this.choices(page.nextAfter)),
      reduce((items, page) => items.concat(page.items.filter(item => config.role === 'teacher' ? item.teacher : item.student)),
        [] as ClassChoice[]),
    );
    const states = config.schools
      ? config.schools().pipe(catchError(() => of(null)), defaultIfEmpty(null)) : of(null);
    this.loadingRequest = forkJoin({ sections, states }).subscribe({
      next: ({ sections: items, states: known }) => {
        if (this.config !== config) return;
        this.apply(config, items, known);
        this.finish();
      },
      error: () => {
        if (this.config !== config) return;
        this.error.set('No se pudieron consultar tus colegios y secciones. Inténtalo de nuevo.');
        this.finish();
      },
    });
  }

  /** Un 403 del servidor dentro del contexto activo obliga a revalidar permisos. */
  notifyForbidden(institutionId: number, classId: number): void {
    const current = this.section();
    if (current && current.institutionId === institutionId && current.classId === classId) this.refresh();
  }

  selectSchool(institutionId: number): boolean {
    if (institutionId === this.institutionId()) return true;
    const school = this.schools().find(item => item.institutionId === institutionId);
    if (!school || !this.canLeave()) return false;
    this.revoked.set('');
    this.change(school, this.preferred(school));
    return true;
  }

  selectSection(classId: number): boolean {
    const school = this.school();
    const target = school?.sections.find(item => item.classId === classId);
    if (!school || !target) return false;
    if (target.classId === this.section()?.classId) return true;
    if (!this.canLeave()) return false;
    this.revoked.set('');
    this.change(school, target);
    return true;
  }

  /** Registra una comprobación de cambios sin guardar. Devuelve la función que la retira. */
  registerLeaveGuard(guard: Guard): () => void {
    this.guards.add(guard);
    return () => this.guards.delete(guard);
  }

  /** Registra una limpieza que se ejecuta antes de cambiar de contexto (sockets, blobs). */
  registerCleanup(cleanup: Cleanup): () => void {
    this.cleanups.add(cleanup);
    return () => this.cleanups.delete(cleanup);
  }

  canLeave(): boolean {
    return [...this.guards].every(guard => guard());
  }

  tag(): ContextTag | null {
    const section = this.section();
    return section ? { institutionId: section.institutionId, classId: section.classId, generation: this.generation() } : null;
  }

  isCurrent(tag: ContextTag | null): boolean {
    if (!this.config) return true;
    const current = this.tag();
    return !!tag && !!current && tag.generation === current.generation
      && tag.institutionId === current.institutionId && tag.classId === current.classId;
  }

  /** Descarta las emisiones que llegan después de un cambio de colegio o sección. */
  current<T>(tag = this.tag()): MonoTypeOperatorFunction<T> {
    return source => source.pipe(filter(() => this.isCurrent(tag)));
  }

  /** Secciones visibles para la cuenta en todos sus colegios, con el rol que tiene en cada una. */
  private choices(after: number): Observable<Page<ClassChoice>> {
    return this.http.get<Page<ClassChoice>>(`${environment.apiUrl}/institutions/evaluation-catalog/NEW/v1/classes`, { params: { after } });
  }

  private apply(config: InstitutionContextConfig, items: ClassChoice[], known: SchoolState[] | null): void {
    const schools = new Map<number, ContextSchool>();
    for (const state of known ?? []) schools.set(state.institutionId, { ...state, sections: [] });
    for (const item of items) {
      const school = schools.get(item.institutionId)
        ?? { institutionId: item.institutionId, name: item.institutionName, status: 'ACTIVE' as SchoolStatus, sections: [] };
      // Un colegio suspendido o sin vigencia se muestra con su estado, pero sus secciones no se ofrecen.
      if (school.status === 'ACTIVE') school.sections.push(item);
      schools.set(item.institutionId, school);
    }
    const list = [...schools.values()].sort((a, b) => a.name.localeCompare(b.name, 'es') || a.institutionId - b.institutionId);
    this.schools.set(list);
    this.loaded.set(true);

    const current = this.section();
    const still = current && list.find(s => s.institutionId === current.institutionId)
      ?.sections.find(s => s.classId === current.classId);
    if (current && still) {
      if (still.className !== current.className) this.section.set(still);
      return;
    }
    if (current) {
      this.revoked.set(`Ya no tienes acceso a ${current.className}. Se retiró su contenido.`);
      for (const key of [config.storageKey, ...(config.legacyKeys ?? [])]) localStorage.removeItem(key);
      const school = list.find(s => s.institutionId === current.institutionId) ?? null;
      // Si en el colegio queda una sola sección se abre; con varias, la persona elige.
      this.change(school, school?.sections.length === 1 ? school.sections[0] : null);
      return;
    }
    const remembered = this.remembered();
    const usable = list.filter(s => s.sections.length);
    const school = usable.find(s => s.institutionId === remembered?.institutionId) ?? usable[0] ?? list[0] ?? null;
    this.change(school, school ? this.preferred(school) : null);
  }

  /** Sección recordada del colegio (la última usada en él) o, si no hay, la primera. */
  private preferred(school: ContextSchool): ClassChoice | null {
    const remembered = this.remembered();
    const last = remembered?.institutionId === school.institutionId ? remembered.classId : this.bySchool()[school.institutionId];
    return school.sections.find(item => item.classId === last) ?? school.sections[0] ?? null;
  }

  private bySchool(): Record<number, number> {
    const key = this.config?.storageKey;
    if (!key) return {};
    try {
      const value = JSON.parse(localStorage.getItem(`${key}:by-school`) ?? '{}');
      return value && typeof value === 'object' ? value as Record<number, number> : {};
    } catch {
      return {};
    }
  }

  private remembered(): { institutionId: number; classId: number } | null {
    const config = this.config;
    if (!config) return null;
    const raw = [config.storageKey, ...(config.legacyKeys ?? [])].map(key => localStorage.getItem(key)).find(value => !!value);
    const match = raw?.match(/^(\d+):(\d+)$/);
    return match ? { institutionId: Number(match[1]), classId: Number(match[2]) } : null;
  }

  private change(school: ContextSchool | null, section: ClassChoice | null): void {
    const previous = this.section();
    const same = previous && section && previous.institutionId === section.institutionId && previous.classId === section.classId;
    if (same && this.institutionId() === school?.institutionId) return;
    this.runCleanups();
    this.generation.update(value => value + 1);
    this.institutionId.set(school?.institutionId ?? null);
    this.section.set(section);
    const key = this.config?.storageKey;
    if (key && section && this.auth.isAuthenticated()) {
      localStorage.setItem(key, `${section.institutionId}:${section.classId}`);
      localStorage.setItem(`${key}:by-school`, JSON.stringify({ ...this.bySchool(), [section.institutionId]: section.classId }));
    }
  }

  private runCleanups(): void {
    for (const cleanup of [...this.cleanups]) {
      try { cleanup(); } catch { /* Una limpieza fallida no impide liberar las demás. */ }
    }
  }

  private finish(): void {
    this.loading.set(false);
    this.loadingRequest = null;
    if (this.pendingRefresh) {
      this.pendingRefresh = false;
      this.refresh();
    }
  }
}

/** Fuente de estados para el panel docente: colegios donde la cuenta tiene el rol DOCENTE. */
export function teacherSchoolStates(catalog: { teacherSchools(): Observable<{ schools?: SchoolState[] }> }): () => Observable<SchoolState[]> {
  return () => catalog.teacherSchools().pipe(map(roles => roles.schools ?? []));
}
