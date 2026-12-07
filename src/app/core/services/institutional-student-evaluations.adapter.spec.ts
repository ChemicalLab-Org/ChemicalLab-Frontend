import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ClassChoice } from '../../features/institutional-evaluations/catalog-api';
import { AttemptResponse, StudentEvaluationResponse } from '../../shared/models';
import { InstitutionalStudentEvaluationsAdapter } from './institutional-student-evaluations.adapter';
import { StudentScopeService } from './student-scope.service';

const scope: ClassChoice = {
  institutionId: 7, institutionName: 'Colegio', classId: 9, className: 'Química · 2.º A', student: true, teacher: false,
};
const catalog = '/api/institutions/7/classes/9/evaluation-catalog/NEW/v1';
const execution = '/api/institutions/7/classes/9/evaluation-execution/NEW/v1/evaluations/3/deliveries/5/revisions/8';
const delivery = {
  deliveryId: 5, evaluationId: 3, revisionId: 8, title: 'Óxidos', startsAt: '2026-12-01T13:00:00Z',
  dueAt: '2099-12-01T13:00:00Z', windowOpen: true, remainingAttempts: 1, activeAttempt: false,
};
const content = {
  title: 'Óxidos básicos', description: 'Repaso', instructions: 'Lee con calma', topic: 'Óxidos', timeLimitMinutes: 20,
  allowChemicalCalculator: true, allowPeriodicTable: false, trackTabExit: true, questionDisplayMode: 'ALL_AT_ONCE',
  randomizeQuestions: false, questions: [
    { id: 17, questionText: 'Explica', questionType: 'OPEN_TEXT', points: 2, orderIndex: 0, required: true, options: [] },
    { id: 18, questionText: 'Elige', questionType: 'MULTIPLE_CHOICE', points: 1, orderIndex: 1, required: true,
      options: [{ id: 32, optionText: 'B', orderIndex: 1 }, { id: 31, optionText: 'A', orderIndex: 0 }] },
  ],
};
const own = {
  attemptId: 40, status: 'IN_PROGRESS', attemptNumber: 1, startedAt: '2026-12-05T15:00:00Z',
  deadline: '2099-12-05T15:20:00Z', questionOrder: [17, 18], currentQuestionIndex: 0,
  answers: [{ revisionId: 8, questionId: 18, selectedOptionId: 31, answerText: null }],
};

describe('InstitutionalStudentEvaluationsAdapter', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), {
        provide: StudentScopeService,
        useValue: { run: <T>(request: (value: ClassChoice) => Observable<T>) => request(scope) },
      }],
    });
    return { adapter: TestBed.inject(InstitutionalStudentEvaluationsAdapter), http: TestBed.inject(HttpTestingController) };
  }

  function listWith(http: HttpTestingController, adapter: InstitutionalStudentEvaluationsAdapter, attempts: object[],
                    row: object = delivery) {
    let list: StudentEvaluationResponse[] = [];
    adapter.list().subscribe(value => list = value);
    http.expectOne(`${catalog}/own-deliveries?after=0`).flush({ items: [row], nextAfter: null });
    http.expectOne(`${catalog}/own-deliveries/5/attempts?after=0`).flush({ items: attempts, nextAfter: null });
    http.expectOne(execution).flush(content);
    return list;
  }

  it('presents each delivery of the section as an original evaluation card', () => {
    const { adapter, http } = setup();
    const [card] = listWith(http, adapter, []);
    expect(card).toEqual(expect.objectContaining({
      id: 3, title: 'Óxidos básicos', topic: 'Óxidos', timeLimitMinutes: 20, maxAttempts: 1, attemptsUsed: 0,
      questionCount: 2, accessState: 'AVAILABLE', canStart: true, attemptStatus: null, inProgressAttemptId: null,
      allowChemicalCalculator: true, trackTabExit: true, assignmentId: 5,
    }));
    http.verify();
  });

  it('starts, saves and exits through the institutional own-attempt contract', () => {
    const { adapter, http } = setup();
    listWith(http, adapter, []);

    let started: AttemptResponse | null = null;
    adapter.start(3).subscribe(value => started = value);
    http.expectOne(`${catalog}/own-deliveries?after=0`).flush({ items: [delivery], nextAfter: null });
    http.expectOne(`${catalog}/own-deliveries/5/attempts?after=0`).flush({ items: [], nextAfter: null });
    const start = http.expectOne(`${execution}/own-attempts`);
    expect(start.request.method).toBe('POST');
    expect(start.request.body.operationId).toBeTruthy();
    start.flush({ attemptId: 40, status: 'IN_PROGRESS', attemptNumber: 1, startedAt: own.startedAt, submittedAt: null });
    http.expectOne(`${execution}/own-attempts/40`).flush(own);
    expect(started).toEqual(expect.objectContaining({
      id: 40, evaluationId: 3, status: 'IN_PROGRESS', answerDeadlineAt: own.deadline, questionOrder: [17, 18],
      answers: [expect.objectContaining({ questionId: 18, questionType: 'MULTIPLE_CHOICE', selectedOptionId: 31 })],
    }));

    adapter.save(40, { questionId: 17, answerText: 'Base + agua' }).subscribe();
    const text = http.expectOne(`${execution}/own-attempts/40/answers`);
    expect(text.request.body.answer).toEqual({ revisionId: 8, questionId: 17, answerText: 'Base + agua' });
    text.flush({});
    http.expectOne(`${execution}/own-attempts/40`).flush(own);

    adapter.save(40, { questionId: 18, selectedOptionId: 32 }).subscribe();
    const choice = http.expectOne(`${execution}/own-attempts/40/answers`);
    expect(choice.request.body.answer).toEqual({ revisionId: 8, questionId: 18, selectedOptionId: 32 });
    choice.flush({});
    http.expectOne(`${execution}/own-attempts/40`).flush(own);

    let exited: AttemptResponse | null = null;
    adapter.exit(40).subscribe(value => exited = value);
    http.expectOne(`${execution}/own-attempts/40/exit`).flush({
      attemptId: 40, status: 'PENDING_MANUAL_REVIEW', attemptNumber: 1, startedAt: own.startedAt, submittedAt: '2026-12-05T15:05:00Z',
    });
    http.expectOne(`${execution}/own-attempts/40`).flush({ ...own, status: 'PENDING_MANUAL_REVIEW' });
    expect(exited).toEqual(expect.objectContaining({ status: 'PENDING_MANUAL_REVIEW', submittedAt: '2026-12-05T15:05:00Z' }));
    http.verify();
  });

  it('records the attempt incidents on the institutional attempt for the teacher traceability', () => {
    const { adapter, http } = setup();
    listWith(http, adapter, [{ attemptId: 40, evaluationId: 3, revisionId: 8, deliveryId: 5, title: 'Óxidos',
      status: 'IN_PROGRESS', attemptNumber: 1, student: null, gradeClosed: false }]);
    let summary: unknown = null;
    adapter.event(40, { eventType: 'TOOL_OPENED', tool: 'PERIODIC_TABLE', source: 'BUTTON' }).subscribe(value => summary = value);
    const event = http.expectOne(`${execution}/own-attempts/40/events`);
    expect(event.request.method).toBe('POST');
    expect(event.request.body).toEqual({ eventType: 'TOOL_OPENED', tool: 'PERIODIC_TABLE', source: 'BUTTON' });
    event.flush({ attemptId: 40, recorded: true, totalEvents: 2, tabExitCount: 0 });
    expect(summary).toEqual(expect.objectContaining({ recorded: true }));
    http.verify();
  });

  it('keeps the group review locked while the correction is not published', () => {
    const { adapter, http } = setup();
    let results: unknown[] = [];
    adapter.results().subscribe(value => results = value);
    http.expectOne(`${catalog}/own-deliveries?after=0`).flush({ items: [{ ...delivery, remainingAttempts: 0 }], nextAfter: null });
    http.expectOne(`${catalog}/own-deliveries/5/attempts?after=0`).flush({ items: [
      { attemptId: 40, evaluationId: 3, revisionId: 8, deliveryId: 5, title: 'Óxidos', status: 'GRADED', attemptNumber: 1,
        student: null, gradeClosed: true },
    ], nextAfter: null });
    http.expectOne(`${execution}/own-attempts/40/correction`).flush({}, { status: 403, statusText: 'Forbidden' });
    expect(results).toEqual([expect.objectContaining({
      attemptId: 40, reviewLocked: true, reviewAvailable: false, finalScore: null, reviewAvailableAt: delivery.dueAt,
    })]);
    http.verify();
  });
  it.each(['PENDING_MANUAL_REVIEW', 'GRADED'])('waits for the teacher, not the group, while the own %s grade is open', status => {
    const { adapter, http } = setup();
    let results: unknown[] = [];
    adapter.results().subscribe(value => results = value);
    http.expectOne(`${catalog}/own-deliveries?after=0`).flush({ items: [{ ...delivery, remainingAttempts: 0 }], nextAfter: null });
    http.expectOne(`${catalog}/own-deliveries/5/attempts?after=0`).flush({ items: [
      { attemptId: 40, evaluationId: 3, revisionId: 8, deliveryId: 5, title: 'Óxidos', status, attemptNumber: 1,
        student: null, gradeClosed: false },
    ], nextAfter: null });
    http.match(`${execution}/own-attempts/40/correction`).forEach(r => r.flush({}, { status: 403, statusText: 'Forbidden' }));
    expect(results).toEqual([expect.objectContaining({ reviewLocked: false, gradeClosed: false, finalScore: null })]);
    http.verify();
  });
  it('shows the published correction with the chosen option and the final grade', () => {
    const { adapter, http } = setup();
    let detail: any = null;
    adapter.result(40).subscribe(value => detail = value);
    http.expectOne(`${catalog}/own-deliveries?after=0`).flush({ items: [{ ...delivery, windowOpen: false }], nextAfter: null });
    http.expectOne(`${catalog}/own-deliveries/5/attempts?after=0`).flush({ items: [
      { attemptId: 40, evaluationId: 3, revisionId: 8, deliveryId: 5, title: 'Óxidos', status: 'GRADED', attemptNumber: 1,
        student: null, gradeClosed: false },
    ], nextAfter: null });
    http.expectOne(`${execution}/own-attempts/40/correction`).flush({
      score: 3, maxScore: 3, finalScore: 18.5, overallFeedback: 'Bien', answers: [
        { questionId: 18, questionText: 'Elige', questionType: 'MULTIPLE_CHOICE', selectedOptionId: 31, selectedOptionText: 'A',
          answerText: null, correct: true, points: 1, pointsAwarded: 1, teacherFeedback: null, correctOptionText: 'A', explanation: null },
      ],
    });
    expect(detail).toEqual(expect.objectContaining({
      reviewAvailable: true, reviewLocked: false, gradeClosed: true, finalScore: 18.5, percentage: 92.5, overallFeedback: 'Bien',
      answers: [expect.objectContaining({ selectedOptionText: 'A', correct: true, points: 1, pointsAwarded: 1, reviewed: true })],
    }));
    http.verify();
  });
  it('closes an archived or withdrawn evaluation for new attempts but keeps the one in progress', () => {
    const { adapter, http } = setup();
    const graded = { attemptId: 40, evaluationId: 3, revisionId: 8, deliveryId: 5, title: 'Óxidos', status: 'GRADED',
      attemptNumber: 1, student: null, gradeClosed: false };
    const [closed] = listWith(http, adapter, [graded], { ...delivery, withdrawn: true });
    expect(closed).toEqual(expect.objectContaining({
      accessState: 'UNAVAILABLE', canStart: false, maxAttempts: 1, attemptsUsed: 1, inProgressAttemptId: null,
    }));
    const running = { ...graded, status: 'IN_PROGRESS' };
    const [active] = listWith(http, adapter, [running], { ...delivery, withdrawn: true, activeAttempt: true });
    expect(active).toEqual(expect.objectContaining({ accessState: 'AVAILABLE', canStart: false, inProgressAttemptId: 40 }));
    http.verify();
  });
});
