import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  AttemptEventSummaryResponse,
  AttemptResponse,
  RegisterAttemptEventRequest,
  StartEvaluationAttemptRequest,
  StudentAttemptResultDetailResponse,
  StudentEvaluationDetailResponse,
  StudentEvaluationResponse,
  StudentResultSummaryResponse,
  SubmitEvaluationAnswerRequest,
  SubmitEvaluationAttemptRequest,
} from '../../shared/models';
import { InstitutionalStudentEvaluationsAdapter } from './institutional-student-evaluations.adapter';
import { StudentScopeService } from './student-scope.service';

/**
 * Servicio para las evaluaciones del estudiante.
 * Consume los endpoints del backend bajo /api/evaluations/student. El token JWT lo
 * agrega el authInterceptor, por lo que aquí no se manipula el token. El estudiante
 * (y su grado/sección) se resuelve en el backend a partir del usuario autenticado:
 * el frontend nunca envía grade ni section.
 */
@Injectable({ providedIn: 'root' })
export class StudentEvaluationsService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/evaluations/student`;
  /** En una instalación institucional las mismas operaciones van a la sección activa del selector. */
  private readonly scope = inject(StudentScopeService);
  private readonly institutional = inject(InstitutionalStudentEvaluationsAdapter);

  /** Lista las evaluaciones publicadas y asignadas a la sección del estudiante. */
  listStudentEvaluations(): Observable<StudentEvaluationResponse[]> {
    if (this.scope.studentMode) return this.institutional.list();
    return this.http.get<StudentEvaluationResponse[]>(this.baseUrl);
  }

  /** Obtiene el detalle de una evaluación asignada (preguntas y alternativas). */
  getStudentEvaluation(evaluationId: number): Observable<StudentEvaluationDetailResponse> {
    if (this.scope.studentMode) return this.institutional.get(evaluationId);
    return this.http.get<StudentEvaluationDetailResponse>(`${this.baseUrl}/${evaluationId}`);
  }

  /** Inicia un nuevo intento para la evaluación indicada. */
  startAttempt(
    evaluationId: number,
    request: StartEvaluationAttemptRequest = {}
  ): Observable<AttemptResponse> {
    if (this.scope.studentMode) return this.institutional.start(evaluationId);
    return this.http.post<AttemptResponse>(
      `${this.baseUrl}/${evaluationId}/attempts`,
      request
    );
  }

  /** Obtiene un intento (en progreso o ya enviado) propio del estudiante. */
  getAttempt(attemptId: number): Observable<AttemptResponse> {
    if (this.scope.studentMode) return this.institutional.attempt(attemptId);
    return this.http.get<AttemptResponse>(`${this.baseUrl}/attempts/${attemptId}`);
  }

  /** Guarda o actualiza la respuesta a una pregunta dentro de un intento. */
  saveAnswer(
    attemptId: number,
    request: SubmitEvaluationAnswerRequest
  ): Observable<AttemptResponse> {
    if (this.scope.studentMode) return this.institutional.save(attemptId, request);
    return this.http.post<AttemptResponse>(
      `${this.baseUrl}/attempts/${attemptId}/answers`,
      request
    );
  }

  /** Envía un intento. Tras esto el intento queda calificado (GRADED) y no admite cambios. */
  submitAttempt(
    attemptId: number,
    request: SubmitEvaluationAttemptRequest = {}
  ): Observable<AttemptResponse> {
    if (this.scope.studentMode) return this.institutional.submit(attemptId, request);
    return this.http.post<AttemptResponse>(
      `${this.baseUrl}/attempts/${attemptId}/submit`,
      request
    );
  }

  /**
   * Finaliza el intento porque el estudiante decide salir de la evaluación. El backend lo
   * califica con lo guardado y lo deja cerrado (no retomable, cuenta como usado).
   */
  exitAttempt(attemptId: number): Observable<AttemptResponse> {
    if (this.scope.studentMode) return this.institutional.exit(attemptId);
    return this.http.post<AttemptResponse>(
      `${this.baseUrl}/attempts/${attemptId}/exit`,
      {}
    );
  }

  /**
   * Reporta una incidencia de foco (salida/retorno de pestaña o ventana) del intento.
   * El backend solo la registra si la evaluación tiene activada la detección de salida
   * de pestaña; en caso contrario responde con error y el frontend lo ignora.
   */
  registerAttemptEvent(
    attemptId: number,
    request: RegisterAttemptEventRequest
  ): Observable<AttemptEventSummaryResponse> {
    if (this.scope.studentMode) return this.institutional.event(attemptId, request);
    return this.http.post<AttemptEventSummaryResponse>(
      `${this.baseUrl}/attempts/${attemptId}/events`,
      request
    );
  }

  /** Lista las calificaciones de los intentos terminales del estudiante autenticado. */
  listStudentResults(): Observable<StudentResultSummaryResponse[]> {
    if (this.scope.studentMode) return this.institutional.results();
    return this.http.get<StudentResultSummaryResponse[]>(`${this.baseUrl}/results`);
  }

  /** Obtiene el detalle del resultado de un intento propio. */
  getStudentAttemptResult(
    attemptId: number
  ): Observable<StudentAttemptResultDetailResponse> {
    if (this.scope.studentMode) return this.institutional.result(attemptId);
    return this.http.get<StudentAttemptResultDetailResponse>(
      `${this.baseUrl}/attempts/${attemptId}/result`
    );
  }
}
