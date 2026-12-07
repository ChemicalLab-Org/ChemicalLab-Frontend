import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, catchError, expand, forkJoin, map, of, reduce, switchMap } from 'rxjs';
import {
  ClassChoice, ClassDelivery, Draft, DraftOption, DraftPayload, DraftQuestion, EnrollmentRow, InstitutionalCatalogApi, Page,
  RevisionReceipt, RevisionRow,
} from '../../features/institutional-evaluations/catalog-api';
import {
  AssignEvaluationRequest, CreateEvaluationRequest, CreateQuestionRequest, EvaluationAssignmentResponse,
  EvaluationDetailResponse, EvaluationResponse, QuestionResponse,
} from '../../shared/models';
import { TeacherScopeService, sectionGroup } from './teacher-scope.service';

/** Destinatarios por entrega que admite el servidor. */
const RECIPIENTS_PER_DELIVERY = 100;
/** Sin cierre indicado, la entrega institucional (que exige uno) queda abierta 30 días. */
const DEFAULT_WINDOW_DAYS = 30;

/**
 * Evaluaciones del docente institucional con la forma que esperan las pantallas originales.
 * <p>
 * Cada evaluación de la sección se presenta con su revisión más reciente. Los cambios de datos y preguntas se
 * aplican sobre el borrador de esa revisión; si está publicada, se crea su sucesora ya con el cambio en una sola
 * operación, de modo que un rechazo no deja borradores sueltos. Los intentos máximos son de la evaluación, no de una
 * revisión: se cambian aparte y rigen de inmediato también para lo ya entregado. Asignar crea una entrega para todos los estudiantes matriculados en la sección activa.
 */
@Injectable({ providedIn: 'root' })
export class InstitutionalEvaluationsAdapter {
  private readonly api = inject(InstitutionalCatalogApi);
  private readonly scope = inject(TeacherScopeService);

  list(): Observable<EvaluationResponse[]> {
    return this.scope.run(scope => forkJoin({ rows: this.revisions(scope), deliveries: this.deliveries(scope) }).pipe(
      switchMap(({ rows, deliveries }) => {
        // El catálogo lista todo lo que el docente puede gestionar en el colegio: la pantalla solo muestra la sección activa.
        const latest = [...latestRevisions(rows).values()].filter(row => row.inClass !== false)
          .sort((a, b) => b.evaluationId - a.evaluationId);
        if (!latest.length) return of([]);
        return forkJoin(latest.map(row => this.draft(scope, row).pipe(catchError(() => of(null)), map(draft =>
          summary(row, draft?.payload ?? null, deliveries.filter(d => d.evaluationId === row.evaluationId))))));
      })));
  }

  get(id: number): Observable<EvaluationDetailResponse> {
    return this.scope.run(scope => this.row(scope, id).pipe(
      switchMap(row => forkJoin({ draft: this.draft(scope, row), deliveries: this.deliveries(scope) }).pipe(
        map(({ draft, deliveries }) => detail(scope, row, draft.payload,
          deliveries.filter(d => d.evaluationId === id)))))));
  }

  create(request: CreateEvaluationRequest): Observable<EvaluationResponse> {
    const payload: DraftPayload = { resource: resource(request), questions: [], options: [] };
    return this.scope.run(scope => this.api.command<RevisionReceipt>('POST', this.api.authoring(scope), { payload }).pipe(
      map(receipt => summary(asRow(receipt), payload, []))));
  }

  update(id: number, request: CreateEvaluationRequest): Observable<EvaluationResponse> {
    return this.scope.run(scope => this.row(scope, id).pipe(
      switchMap(row => this.draft(scope, row).pipe(switchMap(draft => {
        const payload = { ...draft.payload, resource: { ...draft.payload.resource, ...resource(request) } };
        if (!onlyAttemptsDiffer(draft.payload.resource, payload.resource)) return this.store(scope, row, draft, payload);
        const result = { row, payload };
        return draft.payload.resource.max_attempts === request.maxAttempts ? of(result)
          : this.api.attemptsLimit(scope, id, request.maxAttempts).pipe(map(() => result));
      }))),
      map(({ row, payload }) => summary(row, payload, []))));
  }

  addQuestion(id: number, request: CreateQuestionRequest): Observable<QuestionResponse> {
    let created = 0;
    return this.edit(id, payload => {
      created = Math.max(0, ...payload.questions.map(q => q.id)) + 1;
      return withQuestion(payload, created, request);
    }).pipe(map(({ payload }) => question(payload, payload.questions.find(q => q.id === created)!)));
  }

  updateQuestion(id: number, questionId: number, request: CreateQuestionRequest): Observable<QuestionResponse> {
    return this.edit(id, payload => withQuestion({
      ...payload,
      questions: payload.questions.filter(q => q.id !== questionId),
      options: payload.options.filter(o => o.question_id !== questionId),
    }, questionId, request)).pipe(map(({ payload }) => question(payload, payload.questions.find(q => q.id === questionId)!)));
  }

  deactivateQuestion(id: number, questionId: number): Observable<QuestionResponse> {
    let removed: QuestionResponse | null = null;
    return this.edit(id, payload => {
      const target = payload.questions.find(q => q.id === questionId);
      if (target) removed = question(payload, target);
      const questions = payload.questions.filter(q => q.id !== questionId)
        .sort((a, b) => a.order_index - b.order_index).map((q, index) => ({ ...q, order_index: index }));
      return { ...payload, questions, options: payload.options.filter(o => o.question_id !== questionId) };
    }).pipe(map(() => removed!));
  }

  publish(id: number): Observable<EvaluationDetailResponse> {
    return this.scope.run(scope => this.row(scope, id).pipe(
      switchMap(row => row.status === 'PUBLISHED' ? of(null) : this.api.command<RevisionReceipt>(
        'POST', this.api.authoring(scope, row) + '/publish', { expectedVersion: row.version })),
      switchMap(() => this.get(id))));
  }

  archive(id: number): Observable<EvaluationResponse> {
    return this.scope.run(scope => this.api.archive(scope, id).pipe(
      switchMap(() => this.get(id)), map(detail => ({ ...detail, questionCount: detail.questions.length,
        assignmentCount: detail.assignments.length }))));
  }

  assign(id: number, request: AssignEvaluationRequest): Observable<EvaluationAssignmentResponse> {
    const startsAt = request.startAt ? limaTime(request.startAt) : new Date();
    const dueAt = request.dueAt ? limaTime(request.dueAt)
      : new Date(startsAt.getTime() + DEFAULT_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    return this.scope.run(scope => forkJoin({ rows: this.revisions(scope), students: this.enrollments(scope) }).pipe(
      switchMap(({ rows, students }) => {
        const row = latestPublished(rows, id);
        if (!row) throw { status: 409, error: { message: 'Publica la evaluación antes de asignarla.' } };
        if (!students.length) throw { status: 409, error: { message: 'La sección aún no tiene estudiantes matriculados.' } };
        const groups: number[][] = [];
        for (let i = 0; i < students.length; i += RECIPIENTS_PER_DELIVERY) {
          groups.push(students.slice(i, i + RECIPIENTS_PER_DELIVERY).map(s => s.enrollmentId));
        }
        return forkJoin(groups.map(enrollmentIds => this.api.command<{ deliveryId: number }>(
          'POST', this.api.assigning(scope, row), {
            expectedRevisionVersion: row.version, startsAt: startsAt.toISOString(), dueAt: dueAt.toISOString(), enrollmentIds,
          })));
      }),
      map(receipts => ({
        id: receipts[0].deliveryId, ...sectionGroup(scope), startAt: startsAt.toISOString(), dueAt: dueAt.toISOString(),
        active: true, assignedAt: new Date().toISOString(),
      }))));
  }

  withdraw(id: number, deliveryId: number): Observable<EvaluationAssignmentResponse> {
    return this.scope.run(scope => this.deliveries(scope).pipe(
      switchMap(deliveries => {
        const delivery = deliveries.find(d => d.evaluationId === id && d.deliveryId === deliveryId);
        if (!delivery) throw { status: 404, error: { message: 'La asignación ya no está disponible.' } };
        return this.api.withdraw(scope, delivery).pipe(map(() => assignment(scope, { ...delivery, withdrawn: true })));
      })));
  }

  /** Aplica un cambio al contenido más reciente de la evaluación y lo guarda. */
  private edit(id: number, change: (payload: DraftPayload) => DraftPayload):
      Observable<{ row: RevisionRow; payload: DraftPayload }> {
    return this.scope.run(scope => this.row(scope, id).pipe(
      switchMap(row => this.draft(scope, row).pipe(
        switchMap(draft => this.store(scope, row, draft, change(structuredClone(draft.payload))))))));
  }

  /** Guarda en el borrador o, si la revisión está publicada, crea su sucesora con ese mismo contenido. */
  private store(scope: ClassChoice, row: RevisionRow, draft: Draft, payload: DraftPayload):
      Observable<{ row: RevisionRow; payload: DraftPayload }> {
    const path = this.api.authoring(scope, row);
    const body = { expectedVersion: draft.version, payload };
    return (row.status === 'DRAFT' ? this.api.command<RevisionReceipt>('PUT', path, body)
      : this.api.command<RevisionReceipt>('POST', path + '/successor', body)).pipe(map(receipt => ({ row: asRow(receipt), payload })));
  }

  private draft(scope: ClassChoice, key: { evaluationId: number; revisionId: number }): Observable<Draft> {
    return this.api.read<Draft>(this.api.authoring(scope, key) + '/content');
  }

  private row(scope: ClassChoice, id: number): Observable<RevisionRow> {
    return this.revisions(scope).pipe(map(rows => {
      const row = latestRevisions(rows).get(id);
      if (!row) throw { status: 404, error: { message: 'La evaluación ya no está disponible en esta sección.' } };
      return row;
    }));
  }

  private revisions(scope: ClassChoice): Observable<RevisionRow[]> {
    return all(after => this.api.catalog<RevisionRow>(scope, 'revisions', after));
  }

  private deliveries(scope: ClassChoice): Observable<ClassDelivery[]> {
    return all(after => this.api.classDeliveries(scope, after)).pipe(catchError(() => of([])));
  }

  private enrollments(scope: ClassChoice): Observable<EnrollmentRow[]> {
    return all(after => this.api.catalog<EnrollmentRow>(scope, 'enrollments', after));
  }
}

function all<T>(page: (after: number) => Observable<Page<T>>): Observable<T[]> {
  return page(0).pipe(
    expand(result => result.nextAfter === null ? EMPTY : page(result.nextAfter)),
    reduce((items, result) => items.concat(result.items), [] as T[]),
  );
}

function latestRevisions(rows: RevisionRow[]): Map<number, RevisionRow> {
  const latest = new Map<number, RevisionRow>();
  for (const row of rows) {
    const known = latest.get(row.evaluationId);
    if (!known || row.revisionNumber > known.revisionNumber) latest.set(row.evaluationId, row);
  }
  return latest;
}

function latestPublished(rows: RevisionRow[], id: number): RevisionRow | null {
  return rows.filter(row => row.evaluationId === id && row.status === 'PUBLISHED' && !row.archived)
    .sort((a, b) => b.revisionNumber - a.revisionNumber)[0] ?? null;
}

function asRow(receipt: RevisionReceipt): RevisionRow {
  return {
    evaluationId: receipt.evaluationId, revisionId: receipt.revisionId, revisionNumber: 0, version: receipt.version,
    status: receipt.status, title: '', canEdit: true, canPublish: true, canAssign: false, canCreateSuccessor: false,
  };
}

/** Las fechas del formulario original son hora local de Lima (UTC−5, sin horario de verano). */
function limaTime(value: string): Date {
  return new Date(value.length === 16 ? `${value}:00-05:00` : value);
}

function resource(request: CreateEvaluationRequest): DraftPayload['resource'] {
  return {
    title: request.title,
    description: request.description ?? '',
    instructions: request.instructions ?? '',
    topic: request.topic ?? '',
    max_attempts: request.maxAttempts,
    time_limit_minutes: request.timeLimitMinutes ?? null,
    allow_chemical_calculator: request.allowChemicalCalculator ?? false,
    allow_periodic_table: request.allowPeriodicTable ?? false,
    track_tab_exit: request.trackTabExit ?? false,
    question_display_mode: request.questionDisplayMode ?? 'ALL_AT_ONCE',
    randomize_questions: request.randomizeQuestions ?? false,
  };
}

/** Vacío, nulo y ausente son el mismo valor en el formulario. */
function onlyAttemptsDiffer(current: DraftPayload['resource'], next: DraftPayload['resource']): boolean {
  return (Object.keys(next) as (keyof DraftPayload['resource'])[])
    .every(key => key === 'max_attempts' || (current[key] || null) === (next[key] || null));
}

function withQuestion(payload: DraftPayload, id: number, request: CreateQuestionRequest): DraftPayload {
  const order = request.orderIndex ?? payload.questions.length;
  const created: DraftQuestion = {
    id, question_text: request.questionText, question_type: request.questionType, points: request.points,
    order_index: order, required: request.required ?? true, active: true,
    expected_answer: request.expectedAnswer ?? undefined, explanation: request.explanation ?? undefined,
  };
  let next = Math.max(0, ...payload.options.map(o => o.id));
  const options: DraftOption[] = request.questionType === 'MULTIPLE_CHOICE'
    ? (request.options ?? []).map((option, index) => ({
      id: ++next, question_id: id, option_text: option.optionText, order_index: option.orderIndex ?? index,
      correct: option.correct, active: true,
    })) : [];
  return {
    ...payload,
    questions: [...payload.questions, created].sort((a, b) => a.order_index - b.order_index || a.id - b.id),
    options: [...payload.options, ...options],
  };
}

function question(payload: DraftPayload, item: DraftQuestion): QuestionResponse {
  return {
    id: item.id, questionText: item.question_text, questionType: item.question_type, points: item.points,
    orderIndex: item.order_index, explanation: item.explanation ?? null, expectedAnswer: item.expected_answer ?? null,
    required: item.required,
    options: payload.options.filter(o => o.question_id === item.id && o.active !== false)
      .sort((a, b) => a.order_index - b.order_index)
      .map(o => ({ id: o.id, optionText: o.option_text, correct: o.correct, orderIndex: o.order_index })),
  };
}

function assignment(scope: ClassChoice, delivery: ClassDelivery): EvaluationAssignmentResponse {
  return {
    id: delivery.deliveryId, ...sectionGroup(scope), startAt: delivery.startsAt, dueAt: delivery.dueAt,
    active: !delivery.withdrawn, assignedAt: delivery.startsAt,
  };
}

function summary(row: RevisionRow, payload: DraftPayload | null, deliveries: ClassDelivery[]): EvaluationResponse {
  const base = fields(row, payload);
  return {
    ...base,
    questionCount: payload?.questions.filter(q => q.active !== false).length ?? 0,
    assignmentCount: deliveries.filter(d => !d.withdrawn).length,
    lastDueAt: lastDueAt(deliveries),
  };
}

function detail(scope: ClassChoice, row: RevisionRow, payload: DraftPayload, deliveries: ClassDelivery[]): EvaluationDetailResponse {
  return {
    ...fields(row, payload),
    questions: payload.questions.filter(q => q.active !== false).sort((a, b) => a.order_index - b.order_index)
      .map(q => question(payload, q)),
    assignments: deliveries.map(d => assignment(scope, d)),
    lastDueAt: lastDueAt(deliveries),
  };
}

function lastDueAt(deliveries: ClassDelivery[]): string | null {
  const open = deliveries.filter(d => !d.withdrawn);
  if (!open.length || open.some(d => !d.dueAt)) return null;
  return open.map(d => d.dueAt!).reduce((last, due) => Date.parse(due) > Date.parse(last) ? due : last);
}

function fields(row: RevisionRow, payload: DraftPayload | null) {
  const r = payload?.resource;
  return {
    id: row.evaluationId,
    title: r?.title ?? row.title,
    description: r?.description || null,
    instructions: r?.instructions || null,
    topic: r?.topic || null,
    status: row.archived ? 'ARCHIVED' as const : row.status,
    maxAttempts: r?.max_attempts ?? 1,
    timeLimitMinutes: r?.time_limit_minutes ?? null,
    allowChemicalCalculator: r?.allow_chemical_calculator ?? false,
    allowPeriodicTable: r?.allow_periodic_table ?? false,
    trackTabExit: r?.track_tab_exit ?? false,
    questionDisplayMode: r?.question_display_mode ?? 'ALL_AT_ONCE',
    randomizeQuestions: r?.randomize_questions ?? false,
    active: !row.archived,
    createdAt: '',
    updatedAt: '',
  };
}
