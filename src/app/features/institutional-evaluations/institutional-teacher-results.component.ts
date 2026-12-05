import { Component, OnInit, computed, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TeacherDialogDirective } from '../teacher-dashboard/teacher-dialog.directive';
import { AttemptReceipt, AttemptRow, ClassChoice, EvaluationView, Page, Review } from './catalog-api';

@Component({
  selector: 'app-institutional-teacher-results',
  imports: [FormsModule, NgTemplateOutlet, TeacherDialogDirective],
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
  gradeFields: Record<number, { score: number | null; feedback: string }> = {};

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
    this.run(this.api.catalog<AttemptRow>(this.scope(), 'reviewable-attempts', after), page => this.attempts.set(after
      ? { ...page, items: [...(this.attempts()?.items ?? []), ...page.items] } : page));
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
    return this.busy() || !!this.review()?.openAnswers.some(answer => {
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

  statusLabel(row: AttemptRow): string {
    if (row.gradeClosed) return 'Calificación cerrada';
    if (row.status === 'GRADED') return 'Por cerrar';
    return 'Por revisar';
  }

  protected override clearRestricted(): void {
    this.resetReview();
    this.attempts.set(null);
  }

  private loadReview(row: AttemptRow, savedAnswer?: number): void {
    this.run(this.api.read<Review>(this.reviewUrl(row)), review => {
      const previous = this.review();
      const fields = this.gradeFields;
      this.gradeFields = Object.fromEntries(review.openAnswers.map(answer => {
        const before = previous?.openAnswers.find(item => item.answerId === answer.answerId);
        const current = fields[answer.answerId];
        const modified = before && current &&
          (current.score !== before.pointsAwarded || current.feedback !== (before.teacherFeedback ?? ''));
        return [answer.answerId, !review.gradeClosed && answer.answerId !== savedAnswer && modified
          ? current : { score: answer.pointsAwarded, feedback: answer.teacherFeedback ?? '' }];
      }));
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
  }
}
