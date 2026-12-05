import { Component, OnInit, computed, input, signal } from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TeacherDialogDirective } from '../teacher-dashboard/teacher-dialog.directive';
import { AttemptReceipt, AttemptRow, ClassChoice, EvaluationView, Page, ResultOverview, Review, ReviewSummary } from './catalog-api';

@Component({
  selector: 'app-institutional-teacher-results',
  imports: [FormsModule, NgTemplateOutlet, DecimalPipe, TeacherDialogDirective],
  templateUrl: './institutional-teacher-results.component.html',
  styleUrls: ['./institutional-evaluations.scss', '../teacher-dashboard/teacher-workspace.scss'],
})
export class InstitutionalTeacherResultsComponent extends EvaluationView implements OnInit {
  readonly scope = input.required<ClassChoice>();
  readonly attempts = signal<Page<AttemptRow> | null>(null);
  readonly search = signal('');
  readonly status = signal('');
  readonly selectedAttempt = signal<AttemptRow | null>(null);
  readonly review = signal<Review | null>(null);
  readonly summarySelection = signal<{ evaluationId: number; title: string } | null>(null);
  readonly summary = signal<ReviewSummary | null>(null);
  readonly overview = signal<Page<ResultOverview> | null>(null);
  gradeFields: Record<number, { score: number | null; feedback: string }> = {};
  overallFeedback = '';
  adjustmentAmount: number | null = null;
  adjustmentReason = '';

  readonly groups = computed(() => {
    const term = this.search().trim().toLocaleLowerCase();
    const groups = new Map<number, { title: string; attempts: AttemptRow[] }>();
    for (const row of this.attempts()?.items ?? []) {
      if ((this.status() === 'closed' && !row.gradeClosed) ||
          (this.status() === 'pending' && row.gradeClosed) ||
          (term && !`${row.title} ${row.student ?? ''}`.toLocaleLowerCase().includes(term))) continue;
      const group = groups.get(row.evaluationId);
      if (group) group.attempts.push(row);
      else groups.set(row.evaluationId, { title: row.title, attempts: [row] });
    }
    return [...groups.entries()];
  });

  ngOnInit(): void { this.load(); }

  load(after = 0): void {
    this.run(this.api.catalog<AttemptRow>(this.scope(), 'reviewable-attempts', after), page => {
      this.attempts.set(after ? { ...page, items: [...(this.attempts()?.items ?? []), ...page.items] } : page);
      if (!after) this.loadOverview();
    });
  }

  /** Resumen institucional por evaluación de la sección; se omite si el servidor no lo ofrece. */
  loadOverview(after = 0): void {
    this.run(this.api.resultsOverview(this.scope(), after), page => this.overview.set(after
      ? { ...page, items: [...(this.overview()?.items ?? []), ...page.items] } : page), undefined, undefined, true);
  }

  openSummary(evaluationId: number, title: string): void {
    this.summarySelection.set({ evaluationId, title });
    this.summary.set(null);
    this.run(this.api.reviewSummary(this.scope(), evaluationId), summary => this.summary.set(summary),
      'El resumen ya no está disponible para esta sección.');
  }

  closeSummary(): void {
    if (this.busy()) return;
    this.summarySelection.set(null);
    this.summary.set(null);
    this.error.set('');
    this.retry.set(null);
  }

  openReview(row: AttemptRow): void {
    this.resetReview();
    this.selectedAttempt.set(row);
    this.loadReview(row);
  }

  dismiss(): void {
    if (this.busy()) return;
    if (this.hasPendingEdits() && !globalThis.confirm('¿Cerrar la revisión y descartar los cambios sin guardar?')) return;
    this.resetReview();
  }

  hasPendingEdits(): boolean {
    return this.busy() || this.adjustmentAmount !== null || !!this.adjustmentReason ||
      this.overallFeedback !== (this.review()?.overallFeedback ?? '') || !!this.review()?.openAnswers.some(answer => {
      const fields = this.gradeFields[answer.answerId];
      return fields.score !== answer.pointsAwarded || fields.feedback !== (answer.teacherFeedback ?? '');
    });
  }

  grade(row: AttemptRow, id: number): void {
    const fields = this.gradeFields[id];
    this.run(this.api.command<AttemptReceipt>('POST', this.reviewUrl(row) + '/answers/' + id,
      { score: fields.score, feedback: fields.feedback }), () => this.loadReview(row, id));
  }

  closeGrade(row: AttemptRow): void {
    this.run(this.api.command<AttemptReceipt>('POST', this.reviewUrl(row) + '/close'), () => this.loadReview(row));
  }

  saveFeedback(row: AttemptRow): void {
    this.run(this.api.command('POST', this.reviewUrl(row) + '/feedback',
      { overallFeedback: this.overallFeedback.trim() || null }), () => this.loadReview(row, 'feedback'));
  }

  addAdjustment(row: AttemptRow): void {
    if (!this.adjustmentAmount || !this.adjustmentReason.trim()) return;
    this.run(this.api.command('POST', this.reviewUrl(row) + '/adjustments',
      { amount: this.adjustmentAmount, reason: this.adjustmentReason.trim() }), () => {
      this.adjustmentAmount = null;
      this.adjustmentReason = '';
      this.loadReview(row);
    });
  }

  voidAdjustment(row: AttemptRow, id: number): void {
    if (!globalThis.confirm('¿Anular este ajuste de nota?')) return;
    this.run(this.api.command('POST', this.reviewUrl(row) + `/adjustments/${id}/void`), () => this.loadReview(row));
  }

  statusLabel(row: AttemptRow): string {
    if (row.gradeClosed) return 'Calificación cerrada';
    if (row.status === 'GRADED') return 'Por cerrar';
    return 'Por revisar';
  }

  protected override clearRestricted(): void {
    this.resetReview();
    this.summarySelection.set(null);
    this.summary.set(null);
    this.attempts.set(null);
  }

  private loadReview(row: AttemptRow, saved?: number | 'feedback'): void {
    this.run(this.api.read<Review>(this.reviewUrl(row)), review => {
      const previous = this.review();
      const fields = this.gradeFields;
      this.gradeFields = Object.fromEntries(review.openAnswers.map(answer => {
        const before = previous?.openAnswers.find(item => item.answerId === answer.answerId);
        const current = fields[answer.answerId];
        const modified = before && current &&
          (current.score !== before.pointsAwarded || current.feedback !== (before.teacherFeedback ?? ''));
        return [answer.answerId, !review.gradeClosed && answer.answerId !== saved && modified
          ? current : { score: answer.pointsAwarded, feedback: answer.teacherFeedback ?? '' }];
      }));
      if (review.gradeClosed || saved === 'feedback' || this.overallFeedback === (previous?.overallFeedback ?? '')) {
        this.overallFeedback = review.overallFeedback ?? '';
      }
      this.review.set(review);
      this.attempts.update(page => page && ({
        ...page,
        items: page.items.map(item => item.attemptId === row.attemptId
          ? { ...item, status: review.status, gradeClosed: review.gradeClosed } : item),
      }));
    });
  }

  private reviewUrl(row: AttemptRow): string {
    return this.api.execution(this.scope(), row) + `/attempts/${row.attemptId}/review`;
  }

  private resetReview(): void {
    this.selectedAttempt.set(null);
    this.review.set(null);
    this.gradeFields = {};
    this.overallFeedback = '';
    this.adjustmentAmount = null;
    this.adjustmentReason = '';
  }
}
