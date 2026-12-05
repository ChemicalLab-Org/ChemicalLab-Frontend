import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassChoice } from '../../features/institutional-evaluations/catalog-api';
import { institutionContextInterceptor } from '../interceptors/institution-context.interceptor';
import { AuthService } from './auth.service';
import { InstitutionContextService, SchoolState } from './institution-context.service';
import { SessionCleanupService } from './session-cleanup.service';

const choiceUrl = '/api/institutions/evaluation-catalog/NEW/v1/classes';
const key = 'chemicallab.context.teacher.48';
const legacy = 'chemicallab.teacher.section.48';
const section = (institutionId: number, institutionName: string, classId: number, className: string): ClassChoice =>
  ({ institutionId, institutionName, classId, className, teacher: true, student: false });
const andinoA = section(1, 'Colegio Andino', 11, '3.º A');
const andinoB = section(1, 'Colegio Andino', 12, '3.º B');
const pacificoA = section(2, 'Colegio Pacífico', 21, '3.º A');
const pacificoB = section(2, 'Colegio Pacífico', 22, '3.º B');

describe('El contexto institucional Colegio → Sección', () => {
  let http: HttpTestingController;
  let context: InstitutionContextService;
  let states: Subject<SchoolState[]>;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([institutionContextInterceptor])), provideHttpClientTesting(),
        { provide: AuthService, useValue: { isAuthenticated: () => true } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    context = TestBed.inject(InstitutionContextService);
  });

  afterEach(() => {
    localStorage.clear();
    try { http.verify(); } finally { TestBed.resetTestingModule(); }
  });

  function start(withStates = true): void {
    states = new Subject<SchoolState[]>();
    context.start({ role: 'teacher', storageKey: key, legacyKeys: [legacy], schools: withStates ? () => states : undefined });
  }

  function answer(items: ClassChoice[], known?: SchoolState[]): void {
    http.expectOne(request => request.url === choiceUrl).flush({ items, nextAfter: null });
    if (known) {
      states.next(known);
      states.complete();
    }
  }

  const active = (institutionId: number, name: string): SchoolState => ({ institutionId, name, status: 'ACTIVE' });

  it('sin colegios no elige sección y lo informa como vacío', () => {
    start();
    answer([], []);
    expect(context.loaded()).toBe(true);
    expect(context.schools()).toEqual([]);
    expect(context.section()).toBeNull();
  });

  it('con un colegio y una sección la fija y la recuerda por cuenta', () => {
    start();
    answer([andinoA], [active(1, 'Colegio Andino')]);
    expect(context.school()?.name).toBe('Colegio Andino');
    expect(context.section()).toEqual(andinoA);
    expect(localStorage.getItem(key)).toBe('1:11');
  });

  it('con varios colegios restaura la preferencia antigua y cambia de colegio limpiando el contexto anterior', () => {
    localStorage.setItem(legacy, '2:22');
    start();
    answer([andinoA, andinoB, pacificoA, pacificoB], [active(1, 'Colegio Andino'), active(2, 'Colegio Pacífico')]);
    expect(context.schools().map(item => item.name)).toEqual(['Colegio Andino', 'Colegio Pacífico']);
    expect(context.section()).toEqual(pacificoB);

    const cleanup = vi.fn();
    context.registerCleanup(cleanup);
    const before = context.generation();
    expect(context.selectSchool(1)).toBe(true);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(context.generation()).toBe(before + 1);
    expect(context.section()).toEqual(andinoA);
    expect(localStorage.getItem(key)).toBe('1:11');

    // Al volver al otro colegio se recupera la última sección usada en él.
    context.selectSection(12);
    context.selectSchool(2);
    expect(context.section()).toEqual(pacificoB);
  });

  it('descarta la respuesta tardía de una consulta pedida antes del cambio de sección', () => {
    start();
    answer([andinoA, andinoB], [active(1, 'Colegio Andino')]);
    const late = new Subject<string>();
    const received: string[] = [];
    late.pipe(context.current()).subscribe(value => received.push(value));
    const tag = context.tag();

    context.selectSection(12);
    late.next('estudiantes de 3.º A');
    expect(received).toEqual([]);
    expect(context.isCurrent(tag)).toBe(false);
    expect(context.isCurrent(context.tag())).toBe(true);
  });

  it('conserva un borrador: si la persona no confirma, el cambio no ocurre', () => {
    start();
    answer([andinoA, andinoB, pacificoA], [active(1, 'Colegio Andino'), active(2, 'Colegio Pacífico')]);
    const cleanup = vi.fn();
    context.registerCleanup(cleanup);
    const release = context.registerLeaveGuard(() => false);
    const generation = context.generation();

    expect(context.selectSection(12)).toBe(false);
    expect(context.selectSchool(2)).toBe(false);
    expect(context.section()).toEqual(andinoA);
    expect(context.generation()).toBe(generation);
    expect(cleanup).not.toHaveBeenCalled();

    release();
    expect(context.selectSection(12)).toBe(true);
    expect(context.section()).toEqual(andinoB);
  });

  it('ante un 403 de la sección activa revalida y retira la sección revocada', () => {
    start();
    answer([andinoA, andinoB, pacificoA], [active(1, 'Colegio Andino'), active(2, 'Colegio Pacífico')]);
    TestBed.inject(HttpClient).get('/api/institutions/1/classes/11/roster/v1').subscribe({ error: () => undefined });
    http.expectOne('/api/institutions/1/classes/11/roster/v1').flush(null, { status: 403, statusText: 'Forbidden' });

    // Un 403 de otra sección no dispara la revalidación.
    TestBed.inject(HttpClient).get('/api/institutions/2/classes/21/roster/v1').subscribe({ error: () => undefined });
    http.expectOne('/api/institutions/2/classes/21/roster/v1').flush(null, { status: 403, statusText: 'Forbidden' });

    answer([andinoB, pacificoA]);
    expect(context.revoked()).toContain('Ya no tienes acceso a 3.º A');
    expect(context.section()).toEqual(andinoB);
    expect(localStorage.getItem(key)).toBe('1:12');
  });

  it('muestra un colegio suspendido con su estado y sin ofrecer sus secciones', () => {
    start();
    answer([andinoA, pacificoA], [active(1, 'Colegio Andino'), { institutionId: 2, name: 'Colegio Pacífico', status: 'SUSPENDED' },
      { institutionId: 3, name: 'Colegio Sierra', status: 'EXPIRED' }]);
    expect(context.section()).toEqual(andinoA);
    expect(context.selectSchool(2)).toBe(true);
    expect(context.section()).toBeNull();
    expect(context.school()?.sections).toEqual([]);
    expect(context.schoolNotice()).toContain('está suspendido');
    context.selectSchool(3);
    expect(context.schoolNotice()).toContain('no tiene una vigencia activa');
  });

  it('mantiene la sección si la revalidación falla y permite reintentar', () => {
    start(false);
    answer([andinoA]);
    context.refresh();
    http.expectOne(request => request.url === choiceUrl).flush(null, { status: 503, statusText: 'Unavailable' });
    expect(context.error()).toContain('Inténtalo de nuevo');
    expect(context.section()).toEqual(andinoA);
  });

  it('al cerrar sesión olvida colegios, sección y limpiezas pendientes', () => {
    start();
    answer([andinoA], [active(1, 'Colegio Andino')]);
    const cleanup = vi.fn();
    context.registerCleanup(cleanup);
    TestBed.inject(SessionCleanupService).runAll();
    expect(cleanup).toHaveBeenCalled();
    expect(context.active).toBe(false);
    expect(context.schools()).toEqual([]);
    expect(context.section()).toBeNull();
  });
});
