import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EMPTY, Observable, catchError, expand, forkJoin, map, of, reduce, switchMap, throwError } from 'rxjs';
import {
  AttemptRow, ClassChoice, DeliveryRow, InstitutionalCatalogApi, Page,
} from '../../features/institutional-evaluations/catalog-api';
import {
  AttemptEventSummaryResponse, AttemptResponse, AttemptStatus, EvaluationAccessState, QuestionDisplayMode, QuestionType,
  RegisterAttemptEventRequest, StudentAnswerResultResponse, StudentAttemptResultDetailResponse,
  StudentEvaluationDetailResponse, StudentEvaluationResponse, StudentResultSummaryResponse, SubmitEvaluationAnswerRequest,
  SubmitEvaluationAttemptRequest,
} from '../../shared/models';
import { StudentScopeService } from './student-scope.service';

/** Contenido publicado de una entrega abierta, sin corrección (lo que el servidor entrega al estudiante). */
interface DeliveryContent {
  title: string;
  description: string | null;
  instructions: string | null;
  topic: string | null;
  timeLimitMinutes: number | null;
  allowChemicalCalculator: boolean;
  allowPeriodicTable: boolean;
  trackTabExit: boolean;
  questionDisplayMode: QuestionDisplayMode;
  randomizeQuestions: boolean;
  questions: {
    id: number;
    questionText: string;
    questionType: QuestionType;
    points: number;
    orderIndex: number;
    required: boolean;
    options: { id: number; optionText: string; orderIndex: number }[];
  }[];
}

/** Intento propio tal como lo devuelve el recorrido institucional. */
interface OwnAttempt {
  attemptId: number;
  status: string;
  attemptNumber: number;
  startedAt: string | null;
  deadline: string | null;
  questionOrder: number[];
  currentQuestionIndex: number;
  answers: { revisionId: number; questionId: number; selectedOptionId: number | null; answerText: string | null }[];
}

interface Receipt { attemptId: number; status: string; attemptNumber: number; startedAt: string | null; submittedAt: string | null; }

/** Corrección del intento propio, disponible solo cuando la política académica la publica. */
interface Correction {
  score: number | null;
  maxScore: number | null;
  finalScore: number | null;
  overallFeedback: string | null;
  answers: {
    questionId: number;
    questionText: string;
    questionType: QuestionType;
    selectedOptionId: number | null;
    selectedOptionText?: string | null;
    answerText: string | null;
    correct: boolean | null;
    points?: number | null;
    pointsAwarded: number | null;
    teacherFeedback: string | null;
    correctOptionText: string | null;
    explanation: string | null;
  }[];
}

/** Una entrega de la sección para el estudiante, con sus intentos propios. */
interface Entry { delivery: DeliveryRow; attempts: AttemptRow[]; }

/** La nota institucional se expresa en la escala vigesimal del colegio. */
const SCALE = 20;

const LOCKED_MESSAGE = 'Tu evaluación ya está calificada. Verás tu nota y las respuestas cuando todo el grupo termine ' +
  'sus intentos o venza el plazo, y no queden calificaciones del grupo por cerrar.';

/**
 * Evaluaciones, intentos y resultados del estudiante institucional con la forma que esperan las pantallas originales.
 * <p>
 * Cada evaluación de la sección activa se presenta con su entrega vigente (la del intento en curso, o la que tiene
 * la ventana abierta). Las reglas de ventanas, intentos, concurrencia y publicación de la corrección las aplica el
 * servidor: aquí solo se traducen sus respuestas; cualquier rechazo llega a la pantalla tal cual.
 */
@Injectable({ providedIn: 'root' })
export class InstitutionalStudentEvaluationsAdapter {
  private readonly api = inject(InstitutionalCatalogApi);
  private readonly http = inject(HttpClient);
  private readonly scope = inject(StudentScopeService);
  /** Instantánea de las entregas de la sección consultada por última vez (identificada por colegio y sección). */
  private snapshotKey = '';
  private entries: Entry[] = [];
  private readonly homes = new Map<number, DeliveryRow>();
  private readonly contents = new Map<number, DeliveryContent>();

  list(): Observable<StudentEvaluationResponse[]> {
    return this.scope.run(scope => this.snapshot(scope).pipe(switchMap(entries => {
      const groups = byEvaluation(entries);
      if (!groups.length) return of([]);
      return forkJoin(groups.map(group => {
        const main = primary(group);
        return this.content(scope, main.delivery).pipe(map(content => summary(group, main, content)));
      }));
    })));
  }

  get(evaluationId: number): Observable<StudentEvaluationDetailResponse> {
    return this.scope.run(scope => this.group(scope, evaluationId).pipe(switchMap(group => {
      const main = primary(group);
      return this.content(scope, main.delivery).pipe(map(content => detail(main.delivery, content)));
    })));
  }

  start(evaluationId: number): Observable<AttemptResponse> {
    return this.scope.run(scope => this.group(scope, evaluationId, true).pipe(switchMap(group => {
      const target = startable(group);
      if (!target) return throwError(() => ({ status: 409, error: { message: 'Esta evaluación no admite un intento nuevo en este momento.' } }));
      return this.api.command<Receipt>('POST', this.api.execution(scope, target) + '/own-attempts').pipe(
        switchMap(receipt => {
          this.homes.set(receipt.attemptId, target);
          return this.read(scope, target, receipt.attemptId);
        }));
    })));
  }

  attempt(attemptId: number): Observable<AttemptResponse> {
    return this.scope.run(scope => this.home(scope, attemptId).pipe(switchMap(delivery => this.read(scope, delivery, attemptId))));
  }

  save(attemptId: number, request: SubmitEvaluationAnswerRequest): Observable<AttemptResponse> {
    return this.scope.run(scope => this.home(scope, attemptId).pipe(switchMap(delivery => {
      const answer = this.answer(delivery, request);
      return this.api.command<Receipt>('POST', this.own(scope, delivery, attemptId) + '/answers', { answer }).pipe(
        switchMap(() => this.read(scope, delivery, attemptId)));
    })));
  }

  submit(attemptId: number, request: SubmitEvaluationAttemptRequest): Observable<AttemptResponse> {
    return this.scope.run(scope => this.home(scope, attemptId).pipe(switchMap(delivery => {
      const answers = (request.answers ?? []).map(item => this.answer(delivery, item));
      return this.api.command<Receipt>('POST', this.own(scope, delivery, attemptId) + '/submit', { answers }).pipe(
        switchMap(receipt => this.read(scope, delivery, attemptId, receipt)));
    })));
  }

  /** Salir del intento lo cierra con las respuestas ya guardadas (no se puede retomar). */
  exit(attemptId: number): Observable<AttemptResponse> {
    return this.scope.run(scope => this.home(scope, attemptId).pipe(switchMap(delivery =>
      this.api.command<Receipt>('POST', this.own(scope, delivery, attemptId) + '/exit').pipe(
        switchMap(receipt => this.read(scope, delivery, attemptId, receipt))))));
  }

  /** Incidencia del intento en curso (foco, intento de salida o herramienta) para la trazabilidad del docente. */
  event(attemptId: number, request: RegisterAttemptEventRequest): Observable<AttemptEventSummaryResponse> {
    return this.scope.run(scope => this.home(scope, attemptId).pipe(switchMap(delivery =>
      this.http.post<AttemptEventSummaryResponse>(this.own(scope, delivery, attemptId) + '/events', request))));
  }

  results(): Observable<StudentResultSummaryResponse[]> {
    return this.scope.run(scope => this.snapshot(scope).pipe(switchMap(entries => {
      const rows = entries.flatMap(entry => entry.attempts.filter(row => row.status !== 'IN_PROGRESS')
        .map(row => ({ entry, row })));
      if (!rows.length) return of([]);
      return forkJoin(rows.map(({ entry, row }) => this.correction(scope, entry.delivery, row.attemptId).pipe(
        map(correction => resultSummary(entries, entry, row, correction)))));
    }), map(items => items.sort((a, b) => b.attemptId - a.attemptId))));
  }

  result(attemptId: number): Observable<StudentAttemptResultDetailResponse> {
    return this.scope.run(scope => this.home(scope, attemptId, true).pipe(switchMap(delivery => {
      const entry = this.entries.find(item => item.delivery.deliveryId === delivery.deliveryId);
      const row = entry?.attempts.find(item => item.attemptId === attemptId);
      if (!entry || !row) return throwError(() => ({ status: 404 }));
      return this.correction(scope, delivery, attemptId).pipe(
        map(correction => resultDetail(this.entries, entry, row, correction)));
    })));
  }

  /** Entregas de la sección con sus intentos propios. */
  private snapshot(scope: ClassChoice): Observable<Entry[]> {
    return all(after => this.api.catalog<DeliveryRow>(scope, 'own-deliveries', after)).pipe(
      switchMap(rows => rows.length ? forkJoin(rows.map(delivery =>
        all(after => this.api.catalog<AttemptRow>(scope, `own-deliveries/${delivery.deliveryId}/attempts`, after))
          .pipe(map(attempts => ({ delivery, attempts }))))) : of([] as Entry[])),
      map(entries => {
        const key = scopeKey(scope);
        if (key !== this.snapshotKey) {
          this.homes.clear();
          this.contents.clear();
          this.snapshotKey = key;
        }
        this.entries = entries;
        for (const entry of entries) for (const row of entry.attempts) this.homes.set(row.attemptId, entry.delivery);
        return entries;
      }));
  }

  private group(scope: ClassChoice, evaluationId: number, fresh = false): Observable<Entry[]> {
    const cached = this.snapshotKey === scopeKey(scope) && !fresh
      ? this.entries.filter(entry => entry.delivery.evaluationId === evaluationId) : [];
    const source = cached.length ? of(this.entries) : this.snapshot(scope);
    return source.pipe(map(entries => {
      const group = entries.filter(entry => entry.delivery.evaluationId === evaluationId);
      if (!group.length) throw { status: 404, error: { message: 'La evaluación ya no está disponible en esta sección.' } };
      return group;
    }));
  }

  private home(scope: ClassChoice, attemptId: number, fresh = false): Observable<DeliveryRow> {
    const known = this.snapshotKey === scopeKey(scope) && !fresh ? this.homes.get(attemptId) : undefined;
    if (known) return of(known);
    return this.snapshot(scope).pipe(map(() => {
      const delivery = this.homes.get(attemptId);
      if (!delivery) throw { status: 404, error: { message: 'El intento ya no está disponible en esta sección.' } };
      return delivery;
    }));
  }

  /** El contenido solo se publica con la ventana abierta; después se conserva el último conocido. */
  private content(scope: ClassChoice, delivery: DeliveryRow): Observable<DeliveryContent | null> {
    const cached = this.contents.get(delivery.deliveryId) ?? null;
    if (!delivery.windowOpen) return of(cached);
    return this.api.read<DeliveryContent>(this.api.execution(scope, delivery)).pipe(
      map(content => {
        this.contents.set(delivery.deliveryId, content);
        return content;
      }),
      catchError(() => of(cached)));
  }

  private read(scope: ClassChoice, delivery: DeliveryRow, attemptId: number, receipt?: Receipt): Observable<AttemptResponse> {
    return this.api.read<OwnAttempt>(this.own(scope, delivery, attemptId)).pipe(
      map(own => attemptView(delivery, own, this.contents.get(delivery.deliveryId) ?? null, receipt)));
  }

  /** Corrección publicada del intento; null mientras la política académica no la libera. */
  private correction(scope: ClassChoice, delivery: DeliveryRow, attemptId: number): Observable<Correction | null> {
    return this.api.read<Correction>(this.own(scope, delivery, attemptId) + '/correction').pipe(
      catchError(error => error?.status === 403 || error?.status === 404 ? of(null) : throwError(() => error)));
  }

  private own(scope: ClassChoice, delivery: DeliveryRow, attemptId: number): string {
    return this.api.execution(scope, delivery) + `/own-attempts/${attemptId}`;
  }

  /** Respuesta en el formato institucional: alternativa en las de opción múltiple, texto en las abiertas. */
  private answer(delivery: DeliveryRow, request: SubmitEvaluationAnswerRequest) {
    const type = this.contents.get(delivery.deliveryId)?.questions.find(q => q.id === request.questionId)?.questionType
      ?? (request.answerText !== undefined ? 'OPEN_TEXT' : 'MULTIPLE_CHOICE');
    const key = { revisionId: delivery.revisionId, questionId: request.questionId };
    if (type === 'OPEN_TEXT') return { ...key, answerText: request.answerText ?? '' };
    return request.selectedOptionId == null ? key : { ...key, selectedOptionId: request.selectedOptionId };
  }
}

function all<T>(page: (after: number) => Observable<Page<T>>): Observable<T[]> {
  return page(0).pipe(
    expand(result => result.nextAfter === null ? EMPTY : page(result.nextAfter)),
    reduce((items, result) => items.concat(result.items), [] as T[]),
  );
}

function scopeKey(scope: ClassChoice): string {
  return `${scope.institutionId}:${scope.classId}`;
}

function byEvaluation(entries: Entry[]): Entry[][] {
  const groups = new Map<number, Entry[]>();
  for (const entry of entries) groups.set(entry.delivery.evaluationId, [...(groups.get(entry.delivery.evaluationId) ?? []), entry]);
  return [...groups.values()].sort((a, b) => primary(b).delivery.deliveryId - primary(a).delivery.deliveryId);
}

/** Entrega que representa a la evaluación: la del intento en curso, la abierta con intentos o la más reciente. */
function primary(group: Entry[]): Entry {
  const recent = [...group].sort((a, b) => b.delivery.deliveryId - a.delivery.deliveryId);
  const open = startable(recent);
  return recent.find(entry => entry.attempts.some(row => row.status === 'IN_PROGRESS'))
    ?? recent.find(entry => entry.delivery === open)
    ?? recent.find(entry => entry.delivery.windowOpen)
    ?? recent[0];
}

function startable(group: (Entry | DeliveryRow)[]): DeliveryRow | null {
  const deliveries = group.map(item => 'delivery' in item ? item.delivery : item)
    .sort((a, b) => b.deliveryId - a.deliveryId);
  return deliveries.find(delivery => delivery.windowOpen && !delivery.withdrawn && delivery.remainingAttempts > 0
    && !delivery.activeAttempt) ?? null;
}

/** Intentos que aún puede usar: ninguno si la evaluación se archivó o la entrega se retiró. */
function remaining(delivery: DeliveryRow): number {
  return delivery.withdrawn ? 0 : delivery.remainingAttempts;
}

function status(value: string): AttemptStatus {
  return value === 'GRADED' || value === 'IN_PROGRESS' || value === 'PENDING_MANUAL_REVIEW' ? value : 'SUBMITTED';
}

function accessState(delivery: DeliveryRow): EvaluationAccessState {
  const now = Date.now();
  // Archivada o retirada: cerrada para el alumno, salvo para terminar el intento que ya tenía en curso (T05).
  if (delivery.withdrawn && !delivery.activeAttempt) return 'UNAVAILABLE';
  if (delivery.windowOpen) return 'AVAILABLE';
  if (delivery.dueAt && Date.parse(delivery.dueAt) <= now) return 'EXPIRED';
  if (Date.parse(delivery.startsAt) > now) return 'SCHEDULED';
  return 'UNAVAILABLE';
}

function attempts(group: Entry[]): AttemptRow[] {
  return group.flatMap(entry => entry.attempts).sort((a, b) => b.attemptNumber - a.attemptNumber);
}

function configuration(delivery: DeliveryRow, content: DeliveryContent | null) {
  return {
    id: delivery.evaluationId,
    title: content?.title ?? delivery.title,
    description: content?.description ?? null,
    instructions: content?.instructions ?? null,
    topic: content?.topic ?? null,
    timeLimitMinutes: content?.timeLimitMinutes ?? null,
    allowChemicalCalculator: content?.allowChemicalCalculator ?? false,
    allowPeriodicTable: content?.allowPeriodicTable ?? false,
    trackTabExit: content?.trackTabExit ?? false,
    questionDisplayMode: content?.questionDisplayMode ?? 'ALL_AT_ONCE' as QuestionDisplayMode,
    randomizeQuestions: content?.randomizeQuestions ?? false,
    assignmentId: delivery.deliveryId,
    startAt: delivery.startsAt,
    dueAt: delivery.dueAt,
    accessState: accessState(delivery),
    serverNow: new Date().toISOString(),
  };
}

function summary(group: Entry[], main: Entry, content: DeliveryContent | null): StudentEvaluationResponse {
  const own = attempts(group);
  const active = own.find(row => row.status === 'IN_PROGRESS') ?? null;
  return {
    ...configuration(main.delivery, content),
    questionCount: content?.questions.length ?? 0,
    maxAttempts: own.length + remaining(main.delivery),
    attemptStatus: own[0] ? status(own[0].status) : null,
    attemptsUsed: own.length,
    canStart: !active && !!startable(group),
    inProgressAttemptId: active?.attemptId ?? null,
  };
}

function detail(delivery: DeliveryRow, content: DeliveryContent | null): StudentEvaluationDetailResponse {
  return {
    ...configuration(delivery, content),
    questions: (content?.questions ?? []).map(question => ({
      id: question.id, questionText: question.questionText, questionType: question.questionType, points: question.points,
      orderIndex: question.orderIndex, required: question.required,
      options: [...question.options].sort((a, b) => a.orderIndex - b.orderIndex),
    })),
    questionsVisible: !!content,
  };
}

function attemptView(delivery: DeliveryRow, own: OwnAttempt, content: DeliveryContent | null, receipt?: Receipt): AttemptResponse {
  const types = new Map(content?.questions.map(question => [question.id, question.questionType]) ?? []);
  const deadline = own.deadline;
  return {
    id: own.attemptId,
    evaluationId: delivery.evaluationId,
    assignmentId: delivery.deliveryId,
    status: status(own.status),
    attemptNumber: own.attemptNumber,
    startedAt: own.startedAt ?? receipt?.startedAt ?? '',
    submittedAt: receipt?.submittedAt ?? null,
    questionOrder: own.questionOrder,
    currentQuestionIndex: own.currentQuestionIndex,
    allowChemicalCalculator: content?.allowChemicalCalculator ?? false,
    allowPeriodicTable: content?.allowPeriodicTable ?? false,
    answers: own.answers.map(answer => ({
      id: answer.questionId,
      questionId: answer.questionId,
      questionType: types.get(answer.questionId)
        ?? (answer.answerText !== null && answer.selectedOptionId === null ? 'OPEN_TEXT' : 'MULTIPLE_CHOICE'),
      selectedOptionId: answer.selectedOptionId,
      answerText: answer.answerText,
      answeredAt: '',
    })),
    score: null,
    maxScore: null,
    canAnswer: own.status === 'IN_PROGRESS' && (!deadline || Date.parse(deadline) > Date.now()),
    answerDeadlineAt: deadline,
    correctionVisible: false,
    serverNow: new Date().toISOString(),
  };
}

/** Estado de la revisión: sin corrección publicada, la nota y las respuestas quedan bloqueadas. */
function review(entries: Entry[], entry: Entry, row: AttemptRow, correction: Correction | null) {
  const group = entries.filter(item => item.delivery.evaluationId === entry.delivery.evaluationId);
  const own = attempts(group);
  // Pendiente del docente mientras su propia calificación siga abierta; si ya está cerrada, solo falta el grupo.
  const pending = !correction && (row.status === 'PENDING_MANUAL_REVIEW' || !row.gradeClosed);
  const locked = !correction && !pending;
  const dues = group.map(item => item.delivery.dueAt).filter((value): value is string => !!value).sort();
  const score = correction?.finalScore ?? null;
  return {
    attemptId: row.attemptId,
    evaluationId: row.evaluationId,
    evaluationTitle: row.title,
    topic: null,
    attemptNumber: row.attemptNumber,
    status: status(row.status),
    score: correction?.score ?? null,
    maxScore: correction?.maxScore ?? null,
    percentage: score === null ? null : Math.round(Number(score) / SCALE * 1000) / 10,
    finalScore: score === null ? null : Number(score),
    gradeClosed: !!correction,
    submittedAt: null,
    canViewDetailedFeedback: !!correction,
    reviewAvailable: !!correction,
    reviewLocked: locked,
    reviewUnlockReason: (correction ? (group.some(item => item.delivery.withdrawn || item.delivery.windowOpen) ? 'ALL_ASSIGNED_STUDENTS_FINISHED' : 'DEADLINE_REACHED')
      : dues.length ? 'LOCKED_WAITING_FOR_GROUP' : 'NO_DEADLINE') as
      StudentResultSummaryResponse['reviewUnlockReason'],
    reviewAvailableAt: dues.at(-1) ?? null,
    assignedStudentsCount: 0,
    finishedStudentsCount: 0,
    pendingStudentsCount: 0,
    attemptsUsed: own.length,
    maxAttempts: own.length + remaining(entry.delivery),
  };
}

function resultSummary(entries: Entry[], entry: Entry, row: AttemptRow, correction: Correction | null): StudentResultSummaryResponse {
  return review(entries, entry, row, correction);
}

function resultDetail(entries: Entry[], entry: Entry, row: AttemptRow, correction: Correction | null): StudentAttemptResultDetailResponse {
  const { attemptsUsed: _used, maxAttempts: _max, ...base } = review(entries, entry, row, correction);
  return {
    ...base,
    overallFeedback: correction?.overallFeedback ?? null,
    answers: (correction?.answers ?? []).map((answer): StudentAnswerResultResponse => ({
      questionId: answer.questionId,
      questionText: answer.questionText,
      questionType: answer.questionType,
      selectedOptionText: answer.selectedOptionText ?? null,
      answerText: answer.answerText,
      correct: answer.correct,
      points: answer.points ?? 0,
      pointsAwarded: answer.pointsAwarded,
      reviewed: answer.questionType !== 'OPEN_TEXT' || answer.pointsAwarded !== null,
      teacherFeedback: answer.teacherFeedback,
      correctOptionText: answer.correctOptionText,
      explanation: answer.explanation,
    })),
    reviewMessage: base.reviewLocked ? LOCKED_MESSAGE : null,
  };
}
