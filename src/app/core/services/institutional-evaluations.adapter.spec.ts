import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ClassChoice } from '../../features/institutional-evaluations/catalog-api';
import { InstitutionalEvaluationsAdapter } from './institutional-evaluations.adapter';
import { TeacherScopeService } from './teacher-scope.service';

const scope: ClassChoice = {
  institutionId: 7, institutionName: 'Colegio', classId: 9, className: 'Química · 2.º A', student: false, teacher: true,
};
const base = '/api/institutions/7/classes/9';
const row = (evaluationId: number, revisionId: number, extra: object = {}) => ({
  evaluationId, revisionId, revisionNumber: 1, version: 1, status: 'DRAFT', title: `E${evaluationId}`,
  canEdit: true, canPublish: true, canAssign: false, canCreateSuccessor: false, ...extra,
});
const payload = (title: string) => ({
  resource: {
    title, description: 'Descripción', instructions: 'Instrucciones', topic: 'Óxidos', max_attempts: 2,
    time_limit_minutes: 30, allow_chemical_calculator: true, allow_periodic_table: false, track_tab_exit: true,
    question_display_mode: 'ALL_AT_ONCE', randomize_questions: false,
  },
  questions: [{ id: 1, question_text: '¿Qué es un óxido?', question_type: 'OPEN_ENDED', points: 4, order_index: 0, required: true, active: true }],
  options: [],
});

describe('InstitutionalEvaluationsAdapter', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), {
        provide: TeacherScopeService,
        useValue: { run: <T>(request: (value: ClassChoice) => Observable<T>) => request(scope) },
      }],
    });
    return { adapter: TestBed.inject(InstitutionalEvaluationsAdapter), http: TestBed.inject(HttpTestingController) };
  }

  it('lists only the evaluations created in or delivered to the active section', () => {
    const { adapter, http } = setup();
    let titles: string[] = [];
    adapter.list().subscribe(items => titles = items.map(item => item.title));
    http.expectOne(`${base}/evaluation-catalog/NEW/v1/revisions?after=0`).flush({
      items: [row(1, 11, { inClass: true }), row(2, 12, { inClass: false }), row(3, 13)], nextAfter: null,
    });
    http.expectOne(`${base}/evaluation-catalog/NEW/v1/deliveries?after=0`).flush({ items: [], nextAfter: null });
    http.expectOne(`${base}/evaluation-authoring/NEW/v1/evaluations/3/revisions/13/content`)
      .flush({ evaluationId: 3, revisionId: 13, version: 1, payload: payload('Tres') });
    http.expectOne(`${base}/evaluation-authoring/NEW/v1/evaluations/1/revisions/11/content`)
      .flush({ evaluationId: 1, revisionId: 11, version: 1, payload: payload('Uno') });
    http.verify();
    expect(titles).toEqual(['Tres', 'Uno']);
  });

  const request = (extra: object = {}) => ({
    title: 'Uno', description: 'Descripción', instructions: 'Instrucciones', topic: 'Óxidos', maxAttempts: 2, timeLimitMinutes: 30,
    allowChemicalCalculator: true, allowPeriodicTable: false, trackTabExit: true, questionDisplayMode: 'ALL_AT_ONCE' as const,
    randomizeQuestions: false, ...extra,
  });
  const evaluation = `${base}/evaluation-authoring/NEW/v1/evaluations/1`;
  function open(http: HttpTestingController, status: string) {
    http.expectOne(`${base}/evaluation-catalog/NEW/v1/revisions?after=0`).flush({ items: [row(1, 11, { status, version: 4 })], nextAfter: null });
    http.expectOne(`${evaluation}/revisions/11/content`).flush({ evaluationId: 1, revisionId: 11, version: 4, payload: payload('Uno') });
  }

  for (const status of ['DRAFT', 'PUBLISHED']) {
    it(`changes only the attempt limit without touching revisions (${status})`, () => {
      const { adapter, http } = setup();
      let max = 0, message = '';
      adapter.update(1, request({ maxAttempts: 3 })).subscribe(item => max = item.maxAttempts);
      open(http, status);
      const sent = http.expectOne(`${evaluation}/attempts-limit`);
      expect(sent.request.method).toBe('PUT'); expect(sent.request.body.maxAttempts).toBe(3);
      sent.flush({ maxAttempts: 3 }); http.verify(); expect(max).toBe(3);

      adapter.update(1, request({ maxAttempts: 1 })).subscribe({ error: error => message = error.error.message });
      open(http, status);
      http.expectOne(`${evaluation}/attempts-limit`).flush({ message: 'Ya se usaron 2 intentos.' }, { status: 409, statusText: 'Conflict' });
      http.verify(); expect(message).toBe('Ya se usaron 2 intentos.');
    });
  }

  it('creates the successor already edited, so a rejected change leaves no draft behind', () => {
    const { adapter, http } = setup();
    let failed = false;
    adapter.update(1, request({ title: 'Otro', maxAttempts: 3 })).subscribe({ error: () => failed = true });
    open(http, 'PUBLISHED');
    const sent = http.expectOne(`${evaluation}/revisions/11/successor`);
    expect(sent.request.body).toMatchObject({ expectedVersion: 4, payload: { resource: { title: 'Otro', max_attempts: 3 } } });
    sent.flush({}, { status: 409, statusText: 'Conflict' }); http.verify(); expect(failed).toBe(true);
  });

  it('saves nothing when nothing changed and treats empty and null as equal', () => {
    const { adapter, http } = setup();
    let done = false;
    adapter.update(1, request({ topic: undefined })).subscribe(() => done = true);
    http.expectOne(`${base}/evaluation-catalog/NEW/v1/revisions?after=0`).flush({ items: [row(1, 11, { status: 'PUBLISHED' })], nextAfter: null });
    const content = payload('Uno');
    http.expectOne(`${evaluation}/revisions/11/content`).flush({ evaluationId: 1, revisionId: 11, version: 1,
      payload: { ...content, resource: { ...content.resource, topic: null } } });
    http.verify(); expect(done).toBe(true);
  });
});
