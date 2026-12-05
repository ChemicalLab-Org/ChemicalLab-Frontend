import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, catchError, expand, forkJoin, map, of, reduce, switchMap } from 'rxjs';
import {
  AttemptRow, ClassChoice, InstitutionalCatalogApi, Page, Review,
} from '../../features/institutional-evaluations/catalog-api';
import {
  AttemptStatus, AttemptTraceabilityResponse, CreateAdjustmentRequest, ManualGradeRequest, TeacherAttemptResultDetailResponse,
  TeacherAttemptReviewResponse, TeacherEvaluationResultsResponse, TeacherStudentResultResponse, UpdateAttemptFeedbackRequest,
} from '../../shared/models';
import { TeacherScopeService, sectionGroup } from './teacher-scope.service';

/** La nota institucional se expresa en la escala vigesimal del colegio. */
const SCALE = 20;

/** Trazabilidad del intento institucional tal como la entrega el servidor. */
type Trace = Pick<AttemptTraceabilityResponse, 'startedAt' | 'submittedAt' | 'timeUsedSeconds' | 'trackTabExit'
  | 'totalEvents' | 'tabExitCount' | 'tabReturnCount' | 'exitAttemptCount' | 'toolsUsed' | 'events'> & {
  readonly status: string; readonly page: number; readonly size: number; readonly totalElements: number;
  readonly totalPages: number;
};

/**
 * Resultados y revisión de intentos del docente institucional con la forma de las pantallas originales.
 * Los intentos de la sección se leen del catálogo institucional; cada revisión, de su entrega.
 */
@Injectable({ providedIn: 'root' })
export class InstitutionalResultsAdapter {
  private readonly api = inject(InstitutionalCatalogApi);
  private readonly scope = inject(TeacherScopeService);
  private known = new Map<number, AttemptRow>();

  results(evaluationId: number): Observable<TeacherEvaluationResultsResponse> {
    return this.scope.run(scope => forkJoin({
      summary: this.api.reviewSummary(scope, evaluationId),
      attempts: this.attempts(scope),
    }).pipe(switchMap(({ summary, attempts }) => {
      const rows = attempts.filter(row => row.evaluationId === evaluationId);
      const reviews = rows.length ? forkJoin(rows.map(row => this.read(scope, row).pipe(catchError(() => of(null)))))
        : of([] as (Review | null)[]);
      return reviews.pipe(map(found => ({
        evaluationId,
        title: rows[0]?.title ?? '',
        topic: null,
        maxScore: SCALE,
        totalAttempts: summary.attempts,
        averageScore: summary.average,
        averagePercentage: summary.averagePercentage,
        highestScore: summary.highest,
        lowestScore: summary.lowest,
        approvedCount: summary.approved,
        failedCount: summary.failed,
        results: rows.map((row, index) => result(scope, row, found[index])),
      })));
    })));
  }

  attempt(attemptId: number): Observable<TeacherAttemptResultDetailResponse> {
    return this.scope.run(scope => this.row(scope, attemptId).pipe(switchMap(row => this.read(scope, row).pipe(map(review => {
      const base = result(scope, row, review);
      return {
        ...base, evaluationId: row.evaluationId, evaluationTitle: row.title, startedAt: null,
        answers: review.openAnswers.map(answer => ({
          questionId: answer.answerId, questionText: answer.questionText, questionType: 'OPEN_TEXT' as const,
          selectedOptionId: null, selectedOptionText: null, correctOptionId: null, correctOptionText: null,
          answerText: answer.answerText, correct: null, points: answer.maxPoints, pointsAwarded: answer.pointsAwarded,
          reviewed: answer.reviewed, teacherFeedback: answer.teacherFeedback, explanation: answer.expectedAnswer,
        })),
      };
    })))));
  }

  /** Trazabilidad registrada por el servidor para el intento institucional, con la forma de la pantalla original. */
  traceability(attemptId: number, page = 0): Observable<AttemptTraceabilityResponse> {
    return this.scope.run(scope => this.row(scope, attemptId).pipe(switchMap(row =>
      this.api.read<Trace>(this.api.execution(scope, row) + `/attempts/${attemptId}/events?page=${page}&size=25`).pipe(map(trace => ({
        attemptId, evaluationId: row.evaluationId, evaluationTitle: row.title, studentId: 0, studentCode: '',
        studentName: row.student ?? 'Estudiante', finalStatus: status(trace.status), startedAt: trace.startedAt,
        submittedAt: trace.submittedAt, timeUsedSeconds: trace.timeUsedSeconds, trackTabExit: trace.trackTabExit,
        totalEvents: trace.totalEvents, tabExitCount: trace.tabExitCount, tabReturnCount: trace.tabReturnCount,
        exitAttemptCount: trace.exitAttemptCount, toolsUsed: trace.toolsUsed, events: trace.events,
        eventsPage: { content: trace.events, number: trace.page, size: trace.size, totalElements: trace.totalElements,
          totalPages: trace.totalPages },
      }))))));
  }

  review(attemptId: number): Observable<TeacherAttemptReviewResponse> {
    return this.scope.run(scope => this.row(scope, attemptId).pipe(
      switchMap(row => this.read(scope, row).pipe(map(review => toReview(scope, row, review))))));
  }

  grade(attemptId: number, answerId: number, request: ManualGradeRequest): Observable<TeacherAttemptReviewResponse> {
    return this.write(attemptId, `/answers/${answerId}`, { score: request.score, feedback: request.feedback ?? null });
  }

  complete(attemptId: number): Observable<TeacherAttemptReviewResponse> {
    return this.write(attemptId, '/complete');
  }

  addAdjustment(attemptId: number, request: CreateAdjustmentRequest): Observable<TeacherAttemptReviewResponse> {
    return this.write(attemptId, '/adjustments', { amount: request.amount, reason: request.reason });
  }

  removeAdjustment(attemptId: number, adjustmentId: number): Observable<TeacherAttemptReviewResponse> {
    return this.write(attemptId, `/adjustments/${adjustmentId}/void`);
  }

  feedback(attemptId: number, request: UpdateAttemptFeedbackRequest): Observable<TeacherAttemptReviewResponse> {
    return this.write(attemptId, '/feedback', { overallFeedback: request.overallFeedback?.trim() || null });
  }

  close(attemptId: number): Observable<TeacherAttemptReviewResponse> {
    return this.write(attemptId, '/close');
  }

  private write(attemptId: number, suffix: string, body: object = {}): Observable<TeacherAttemptReviewResponse> {
    return this.scope.run(scope => this.row(scope, attemptId).pipe(switchMap(row =>
      this.api.command('POST', this.url(scope, row) + suffix, body).pipe(
        switchMap(() => this.read(scope, row)), map(review => toReview(scope, row, review))))));
  }

  private read(scope: ClassChoice, row: AttemptRow): Observable<Review> {
    return this.api.read<Review>(this.url(scope, row));
  }

  private url(scope: ClassChoice, row: AttemptRow): string {
    return this.api.execution(scope, row) + `/attempts/${row.attemptId}/review`;
  }

  private row(scope: ClassChoice, attemptId: number): Observable<AttemptRow> {
    const known = this.known.get(attemptId);
    if (known) return of(known);
    return this.attempts(scope).pipe(map(() => {
      const row = this.known.get(attemptId);
      if (!row) throw { status: 404, error: { message: 'El intento ya no está disponible en esta sección.' } };
      return row;
    }));
  }

  private attempts(scope: ClassChoice): Observable<AttemptRow[]> {
    return all(after => this.api.catalog<AttemptRow>(scope, 'reviewable-attempts', after)).pipe(map(rows => {
      this.known = new Map(rows.map(row => [row.attemptId, row]));
      return rows;
    }));
  }
}

function all<T>(page: (after: number) => Observable<Page<T>>): Observable<T[]> {
  return page(0).pipe(
    expand(result => result.nextAfter === null ? EMPTY : page(result.nextAfter)),
    reduce((items, result) => items.concat(result.items), [] as T[]),
  );
}

function status(value: string): AttemptStatus {
  return value === 'GRADED' || value === 'IN_PROGRESS' || value === 'PENDING_MANUAL_REVIEW' ? value : 'SUBMITTED';
}

function result(scope: ClassChoice, row: AttemptRow, review: Review | null): TeacherStudentResultResponse {
  const score = review?.finalScore ?? null;
  const closed = review?.gradeClosed ?? row.gradeClosed;
  return {
    attemptId: row.attemptId, studentId: 0, studentCode: '', studentName: row.student ?? 'Estudiante',
    ...sectionGroup(scope), attemptNumber: row.attemptNumber, status: status(review?.status ?? row.status),
    score, maxScore: SCALE, percentage: score === null ? null : Math.round(score / SCALE * 1000) / 10,
    finalScore: closed ? score : null, gradeClosed: closed, submittedAt: null, gradedAt: null, tabExitCount: 0,
  };
}

function toReview(scope: ClassChoice, row: AttemptRow, review: Review): TeacherAttemptReviewResponse {
  const adjustments = (review.adjustments ?? []).filter(item => item.active);
  const total = adjustments.reduce((sum, item) => sum + item.amount, 0);
  const final = review.finalScore;
  return {
    attemptId: row.attemptId, evaluationId: row.evaluationId, evaluationTitle: row.title, studentId: 0, studentCode: '',
    studentName: row.student ?? 'Estudiante', ...sectionGroup(scope), attemptNumber: row.attemptNumber,
    status: status(review.status), score: final, maxScore: SCALE, baseScore: final === null ? null : final - total,
    adjustmentsTotal: total, finalScore: final, overallFeedback: review.overallFeedback ?? null,
    gradeClosed: review.gradeClosed, gradeClosedAt: null, submittedAt: null, gradedAt: null,
    pendingOpenCount: review.openAnswers.filter(answer => !answer.reviewed).length,
    openAnswers: review.openAnswers.map(answer => ({
      answerId: answer.answerId, questionId: answer.answerId, questionText: answer.questionText, maxPoints: answer.maxPoints,
      expectedAnswer: answer.expectedAnswer, answerText: answer.answerText, reviewed: answer.reviewed,
      awardedScore: answer.pointsAwarded, teacherFeedback: answer.teacherFeedback,
    })),
    adjustments: adjustments.map(item => ({
      id: item.id, amount: item.amount, type: item.amount >= 0 ? 'BONUS' as const : 'PENALTY' as const, reason: item.reason,
      createdByName: null, createdAt: null,
    })),
  };
}
