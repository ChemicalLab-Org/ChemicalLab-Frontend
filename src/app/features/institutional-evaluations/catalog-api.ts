import { HttpClient } from '@angular/common/http';
import { Directive, DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { InstitutionContextService } from '../../core/services/institution-context.service';

export interface Page<T> { items: T[]; nextAfter: number | null; }
export interface ClassSummary { students: number; createdEvaluations: number; openEvaluations: number }
export interface ClassChoice {
  institutionId: number;
  institutionName: string;
  classId: number;
  className: string;
  student: boolean;
  teacher: boolean;
}
export interface RevisionKey { evaluationId: number; revisionId: number; }
export interface DeliveryKey extends RevisionKey { deliveryId: number; }
export interface DeliveryRow extends DeliveryKey {
  title: string;
  startsAt: string;
  dueAt: string | null;
  windowOpen: boolean;
  remainingAttempts: number;
  activeAttempt: boolean;
  /** Entrega retirada o evaluación archivada: sin intentos nuevos; el intento en curso sigue hasta su plazo. */
  withdrawn?: boolean;
}
export interface RevisionRow extends RevisionKey {
  revisionNumber: number;
  version: number;
  status: 'DRAFT' | 'PUBLISHED';
  title: string;
  canEdit: boolean;
  canPublish: boolean;
  canAssign: boolean;
  canCreateSuccessor: boolean;
  /** Archivada: no admite cambios ni asignaciones nuevas. Ausente en servidores anteriores. */
  archived?: boolean;
  canArchive?: boolean;
  /** Creada en la sección consultada o entregada en ella. Ausente en servidores anteriores (se asume que sí). */
  inClass?: boolean;
}
/** Entrega de una evaluación en la sección, con su estado de retiro. */
export interface ClassDelivery extends DeliveryKey {
  revisionNumber: number;
  title: string;
  startsAt: string;
  dueAt: string | null;
  recipients: number;
  attempts: number;
  withdrawn: boolean;
  archived: boolean;
  canWithdraw: boolean;
}
/** Resumen por evaluación de los resultados de la sección. */
export interface ResultOverview {
  evaluationId: number;
  title: string;
  deliveries: number;
  recipients: number;
  attempts: number;
  pendingReview: number;
  graded: number;
  average: number | null;
  averagePercentage: number | null;
  approved: number;
  failed: number;
  archived: boolean;
}
export interface ClosureReceipt { operationId: string; kind: 'ARCHIVE' | 'WITHDRAW'; evaluationId: number; deliveryId: number | null; }
export interface EnrollmentRow { enrollmentId: number; student: string; }
export interface RosterStudent { enrollmentId: number; displayName: string; username: string; }
export interface TeacherRoles {
  teacher: boolean;
  student: boolean;
  schoolAdministrator: boolean;
  teacherSchools: number;
  teacherSchoolName: string | null;
  /** Colegios con rol docente y su estado (activo, suspendido o sin vigencia). */
  schools?: { institutionId: number; name: string; status: 'ACTIVE' | 'SUSPENDED' | 'EXPIRED' }[];
}
export interface ReviewSummary {
  attempts: number;
  graded: number;
  average: number | null;
  averagePercentage: number | null;
  highest: number | null;
  lowest: number | null;
  approved: number;
  failed: number;
}
export interface AttemptRow extends DeliveryKey {
  attemptId: number;
  title: string;
  status: string;
  attemptNumber: number;
  student: string | null;
  gradeClosed: boolean;
}
export interface DraftQuestion {
  id: number;
  question_text: string;
  question_type: 'OPEN_TEXT' | 'MULTIPLE_CHOICE';
  points: number;
  order_index: number;
  required: boolean;
  active?: boolean;
  expected_answer?: string;
  explanation?: string;
}
export interface DraftOption {
  id: number;
  question_id: number;
  option_text: string;
  order_index: number;
  correct: boolean;
  active?: boolean;
}
export interface DraftPayload {
  resource: {
    title: string;
    max_attempts: number;
    question_display_mode: 'ALL_AT_ONCE' | 'ONE_BY_ONE';
    topic?: string;
    description?: string;
    instructions?: string;
    time_limit_minutes?: number | null;
    randomize_questions?: boolean;
    allow_chemical_calculator?: boolean;
    allow_periodic_table?: boolean;
    track_tab_exit?: boolean;
  };
  questions: DraftQuestion[];
  options: DraftOption[];
}
export interface Draft extends RevisionKey { version: number; payload: DraftPayload; }
export interface RevisionReceipt extends RevisionKey { version: number; status: RevisionRow['status']; }
export interface Publication {
  title: string;
  instructions: string | null;
  questionDisplayMode: 'ALL_AT_ONCE' | 'ONE_BY_ONE';
  questions: {
    id: number;
    questionText: string;
    questionType: 'OPEN_TEXT' | 'MULTIPLE_CHOICE';
    required: boolean;
    options: { id: number; optionText: string }[];
  }[];
}
export interface Answer { revisionId: number; questionId: number; selectedOptionId?: number; answerText?: string; }
export interface AttemptReceipt { attemptId: number; attemptNumber: number; status: string; gradeClosed: boolean; }
export interface Attempt extends Omit<AttemptReceipt, 'gradeClosed'> {
  deadline: string | null;
  currentQuestionIndex: number;
  questionOrder: number[];
  answers: Answer[];
}
export interface Review {
  status: string;
  finalScore: number | null;
  gradeClosed: boolean;
  overallFeedback?: string | null;
  adjustments?: { id: number; amount: number; reason: string; active: boolean }[];
  openAnswers: {
    answerId: number;
    questionText: string;
    expectedAnswer: string | null;
    answerText: string | null;
    maxPoints: number;
    reviewed: boolean;
    pointsAwarded: number | null;
    teacherFeedback: string | null;
  }[];
}
export interface Correction {
  finalScore: number;
  overallFeedback: string | null;
  answers: {
    questionId: number;
    questionText: string;
    answerText: string | null;
    correctOptionText: string | null;
    explanation: string | null;
    teacherFeedback: string | null;
    pointsAwarded: number | null;
  }[];
}

@Injectable({ providedIn: 'root' })
export class InstitutionalCatalogApi {
  private readonly http = inject(HttpClient);
  private readonly root = `${environment.apiUrl}/institutions`;

  choices(after = 0): Observable<Page<ClassChoice>> {
    return this.page(`${this.root}/evaluation-catalog/NEW/v1/classes`, after);
  }

  teacherSchools(): Observable<TeacherRoles> {
    return this.http.get<TeacherRoles>(`${environment.apiUrl}/institution-administration/v1/roles`);
  }

  rosterSummary(scope: ClassChoice): Observable<ClassSummary> {
    return this.http.get<ClassSummary>(`${this.base(scope)}/roster/v1`);
  }

  addStudent(scope: ClassChoice, command: object): Observable<{ membershipId: number; username: string }> {
    return this.http.post<{ membershipId: number; username: string }>(`${this.base(scope)}/roster/v1/students`, command);
  }

  rosterStudents(scope: ClassChoice, after = 0): Observable<Page<RosterStudent>> {
    return this.page(`${this.base(scope)}/roster/v1/students`, after);
  }

  usernameAvailability(scope: ClassChoice, username: string): Observable<{ available: boolean }> {
    return this.http.post<{ available: boolean }>(`${this.base(scope)}/roster/v1/username-availability`, { username });
  }

  resetRosterPassword(scope: ClassChoice, enrollmentId: number, command: { operationId: string; temporaryPassword: string }) {
    return this.http.post<{ membershipId: number; username: string }>(
      `${this.base(scope)}/roster/v1/students/${enrollmentId}/temporary-password`, command,
    );
  }

  reviewSummary(scope: ClassChoice, evaluationId: number): Observable<ReviewSummary> {
    return this.read<ReviewSummary>(`${this.base(scope)}/evaluation-catalog/NEW/v1/evaluations/${evaluationId}/review-summary`);
  }

  classDeliveries(scope: ClassChoice, after = 0): Observable<Page<ClassDelivery>> {
    return this.catalog<ClassDelivery>(scope, 'deliveries', after);
  }

  resultsOverview(scope: ClassChoice, after = 0): Observable<Page<ResultOverview>> {
    return this.catalog<ResultOverview>(scope, 'results-overview', after);
  }

  archive(scope: ClassChoice, evaluationId: number): Observable<ClosureReceipt> {
    return this.command<ClosureReceipt>('POST', `${this.authoring(scope)}/${evaluationId}/archive`);
  }

  attemptsLimit(scope: ClassChoice, evaluationId: number, maxAttempts: number): Observable<{ maxAttempts: number }> {
    return this.command('PUT', `${this.authoring(scope)}/${evaluationId}/attempts-limit`, { maxAttempts });
  }

  withdraw(scope: ClassChoice, delivery: DeliveryKey): Observable<ClosureReceipt> {
    return this.command<ClosureReceipt>('POST', `${this.assigning(scope, delivery)}/${delivery.deliveryId}/withdraw`);
  }

  catalog<T>(scope: ClassChoice, suffix: string, after = 0): Observable<Page<T>> {
    return this.page(`${this.base(scope)}/evaluation-catalog/NEW/v1/${suffix}`, after);
  }

  authoring(scope: ClassChoice, revision?: RevisionKey): string {
    const root = `${this.base(scope)}/evaluation-authoring/NEW/v1/evaluations`;
    return revision ? `${root}/${revision.evaluationId}/revisions/${revision.revisionId}` : root;
  }

  assigning(scope: ClassChoice, revision: RevisionKey): string {
    return `${this.base(scope)}/evaluation-assignments/NEW/v1/evaluations/${revision.evaluationId}/revisions/${revision.revisionId}/deliveries`;
  }

  execution(scope: ClassChoice, delivery: DeliveryKey): string {
    return `${this.base(scope)}/evaluation-execution/NEW/v1/evaluations/${delivery.evaluationId}/deliveries/${delivery.deliveryId}/revisions/${delivery.revisionId}`;
  }

  read<T>(url: string): Observable<T> {
    return this.http.get<T>(url);
  }

  command<T>(method: 'POST' | 'PUT', url: string, fields: object = {}): Observable<T> {
    const body = { ...fields, operationId: crypto.randomUUID() };
    return this.http.request<T>(method, url, { body });
  }

  private base(scope: ClassChoice): string {
    return `${this.root}/${scope.institutionId}/classes/${scope.classId}`;
  }

  private page<T>(url: string, after: number): Observable<Page<T>> {
    return this.http.get<Page<T>>(url, { params: { after } });
  }
}

@Directive()
export abstract class EvaluationView {
  protected readonly api = inject(InstitutionalCatalogApi);
  protected readonly institutionContext = inject(InstitutionContextService);
  private readonly destroyRef = inject(DestroyRef);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly retry = signal<(() => void) | null>(null);

  /**
   * Ejecuta una consulta o un comando de la vista. {@code optional} marca una consulta complementaria
   * (por ejemplo, de un contrato que el servidor puede no tener instalado): su 404 se ignora sin vaciar la vista.
   */
  protected run<T>(request: Observable<T>, accept: (value: T) => void, forbidden?: string, conflict?: string,
                   optional = false): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.retry.set(null);
    // Respuesta etiquetada con el colegio, la sección y la generación vigentes al pedirla.
    const tag = this.institutionContext.tag();
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (value) => {
        this.busy.set(false);
        if (this.institutionContext.isCurrent(tag)) accept(value);
      },
      error: (failure: { status?: number; error?: { code?: string } }) => {
        this.busy.set(false);
        if (!this.institutionContext.isCurrent(tag)) return;
        if (failure.status === 403) {
          if (failure.error?.code === 'ACADEMIC_AUTHORIZATION_REQUIRED' || failure.error?.code === 'AGREEMENTS_REQUIRED') {
            this.error.set('Este colegio tiene una condición de acceso pendiente. Contacta con su administrador. Puedes seleccionar otro colegio disponible.');
          } else {
            this.error.set(forbidden ?? 'El permiso, el estado o la ventana académica ya no permiten esta operación.');
          }
          if (!forbidden) this.clearRestricted();
        } else if (failure.status === 404) {
          if (optional) return;
          this.error.set('El recorrido institucional no está habilitado en este entorno.');
          this.clearRestricted();
        } else if (failure.status === 409) {
          this.error.set(conflict ?? 'El estado cambió. Vuelve a consultar antes de repetir la operación.');
        } else if (failure.status === 400 || failure.status === 413) {
          this.error.set('Revisa los datos y los límites del formulario.');
        } else if (failure.status !== 401) {
          this.error.set('No se pudo confirmar la operación. Puedes repetir la misma solicitud.');
          this.retry.set(() => this.run(request, accept, forbidden, conflict, optional));
        }
      },
    });
  }

  protected clearRestricted(): void {}
}
