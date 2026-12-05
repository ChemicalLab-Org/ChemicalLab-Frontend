import { Component, OnInit, computed, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TeacherDialogDirective } from '../teacher-dashboard/teacher-dialog.directive';
import { InstitutionalTeacherResultsComponent } from './institutional-teacher-results.component';
import {
  ClassChoice, Draft, DraftOption, DraftPayload, DraftQuestion,
  EnrollmentRow, EvaluationView, Page, RevisionReceipt, RevisionRow,
} from './catalog-api';

@Component({
  selector: 'app-institutional-teacher',
  imports: [FormsModule, NgTemplateOutlet, TeacherDialogDirective, InstitutionalTeacherResultsComponent],
  templateUrl: './institutional-teacher.component.html',
  styleUrls: ['./institutional-evaluations.scss', '../teacher-dashboard/teacher-workspace.scss'],
})
export class InstitutionalTeacherComponent extends EvaluationView implements OnInit {
  readonly scope = input.required<ClassChoice>();
  readonly showReviewTab = input(false);
  readonly tab = signal<'revisions' | 'attempts'>('revisions');
  readonly revisions = signal<Page<RevisionRow> | null>(null);
  readonly creating = signal(false);
  readonly search = signal('');
  readonly status = signal('');
  readonly filtered = computed(() => (this.revisions()?.items ?? []).filter(row =>
    (!this.status() || row.status === this.status()) &&
    row.title.toLocaleLowerCase().includes(this.search().trim().toLocaleLowerCase()),
  ));
  readonly draft = signal<Draft | null>(null);
  readonly assignment = signal<RevisionRow | null>(null);
  readonly enrollments = signal<Page<EnrollmentRow> | null>(null);
  readonly recipients = signal<Set<number>>(new Set());
  readonly message = signal('');
  newTitle = '';
  newMaximum = 1;
  startsAt = '';
  dueAt = '';
  private savedDraft = '';

  ngOnInit(): void { this.loadRevisions(); }

  switchTab(tab: 'revisions' | 'attempts'): void {
    if (tab === this.tab() || this.busy()) return;
    if (this.hasPendingEdits() && !globalThis.confirm('¿Descartar los cambios sin guardar?')) return;
    this.closeDialog();
    this.tab.set(tab);
  }

  loadRevisions(after = 0): void {
    this.run(this.api.catalog<RevisionRow>(this.scope(), 'revisions', after), page => this.revisions.set(after
      ? { ...page, items: [...(this.revisions()?.items ?? []), ...page.items] } : page));
  }

  create(): void {
    const payload: DraftPayload = {
      resource: { title: this.newTitle.trim(), max_attempts: this.newMaximum, question_display_mode: 'ALL_AT_ONCE' },
      questions: [],
      options: [],
    };
    this.run(this.api.command<RevisionReceipt>('POST', this.api.authoring(this.scope()), { payload }), receipt => {
      this.newTitle = '';
      this.newMaximum = 1;
      this.creating.set(false);
      this.setDraft({ ...receipt, payload });
      this.message.set('Borrador creado.');
      this.loadRevisions();
    });
  }

  openDraft(row: RevisionRow): void {
    this.resetDetails();
    this.run(this.api.read<Draft>(this.api.authoring(this.scope(), row)), draft => this.setDraft(draft));
  }

  addQuestion(draft: Draft, type: DraftQuestion['question_type']): void {
    const id = Math.max(0, ...draft.payload.questions.map(question => question.id)) + 1;
    draft.payload.questions.push({
      id, question_text: '', question_type: type, points: 1, order_index: draft.payload.questions.length,
      required: true, active: true,
    });
    if (type === 'MULTIPLE_CHOICE') {
      this.addOption(draft, id);
      this.addOption(draft, id);
    }
  }

  removeQuestion(draft: Draft, id: number): void {
    draft.payload.questions = draft.payload.questions.filter(question => question.id !== id);
    draft.payload.questions.forEach((question, index) => question.order_index = index);
    draft.payload.options = draft.payload.options.filter(option => option.question_id !== id);
  }

  options(draft: Draft, id: number): DraftOption[] {
    return draft.payload.options.filter(option => option.question_id === id);
  }

  addOption(draft: Draft, questionId: number): void {
    const id = Math.max(0, ...draft.payload.options.map(option => option.id)) + 1;
    const options = this.options(draft, questionId);
    draft.payload.options.push({ id, question_id: questionId, option_text: '', order_index: options.length,
      correct: options.length === 0, active: true });
  }

  markCorrect(draft: Draft, questionId: number, id: number): void {
    this.options(draft, questionId).forEach(option => option.correct = option.id === id);
  }

  removeOption(draft: Draft, questionId: number, id: number): void {
    draft.payload.options = draft.payload.options.filter(option => option.id !== id);
    this.options(draft, questionId).forEach((option, index) => option.order_index = index);
  }

  saveDraft(draft: Draft): void {
    const payload = structuredClone(draft.payload);
    this.run(this.api.command<RevisionReceipt>('PUT', this.api.authoring(this.scope(), draft),
      { expectedVersion: draft.version, payload }), receipt => {
      this.setDraft({ ...receipt, payload });
      this.message.set('Borrador guardado.');
      this.loadRevisions();
    });
  }

  publish(row: RevisionRow): void {
    this.resetDetails();
    this.run(this.api.command<RevisionReceipt>('POST', this.api.authoring(this.scope(), row) + '/publish',
      { expectedVersion: row.version }), () => {
      this.message.set('Revisión publicada.');
      this.loadRevisions();
    });
  }

  createSuccessor(row: RevisionRow): void {
    this.resetDetails();
    this.run(this.api.command<RevisionReceipt>('POST', this.api.authoring(this.scope(), row) + '/successor',
      { expectedVersion: row.version }), receipt => {
      this.run(this.api.read<Draft>(this.api.authoring(this.scope(), receipt)), draft => {
        this.setDraft(draft);
        this.message.set('Nueva revisión creada.');
        this.loadRevisions();
      });
    });
  }

  openAssignment(row: RevisionRow): void {
    this.resetDetails();
    this.assignment.set(row);
    this.loadEnrollments();
  }

  loadEnrollments(after = 0): void {
    this.run(this.api.catalog<EnrollmentRow>(this.scope(), 'enrollments', after), page => this.enrollments.set(after
      ? { ...page, items: [...(this.enrollments()?.items ?? []), ...page.items] } : page));
  }

  selectRecipient(id: number, checked: boolean): void {
    this.recipients.update(current => {
      const selected = new Set(current);
      if (checked && selected.size < 100) selected.add(id);
      if (!checked) selected.delete(id);
      return selected;
    });
  }

  assign(row: RevisionRow): void {
    const startsAt = new Date(this.startsAt);
    const dueAt = new Date(this.dueAt);
    if (!Number.isFinite(startsAt.valueOf()) || !Number.isFinite(dueAt.valueOf()) || startsAt >= dueAt) {
      this.error.set('El vencimiento debe ser posterior al comienzo.');
      return;
    }
    this.run(this.api.command<{ deliveryId: number }>('POST', this.api.assigning(this.scope(), row), {
      expectedRevisionVersion: row.version, startsAt: startsAt.toISOString(), dueAt: dueAt.toISOString(),
      enrollmentIds: [...this.recipients()],
    }), receipt => {
      this.resetDetails();
      this.message.set(`Entrega ${receipt.deliveryId} creada. Evaluación ${row.evaluationId}.`);
      this.loadRevisions();
    });
  }

  dismiss(): void {
    if (this.busy()) return;
    if (this.hasPendingEdits() && !globalThis.confirm('¿Cerrar y descartar los cambios sin guardar?')) return;
    this.closeDialog();
  }

  hasPendingEdits(): boolean {
    return this.busy() || !!this.newTitle || this.newMaximum !== 1 || !!this.startsAt || !!this.dueAt ||
      !!this.recipients().size || (!!this.draft() && JSON.stringify(this.draft()?.payload) !== this.savedDraft);
  }

  private setDraft(draft: Draft): void {
    this.savedDraft = JSON.stringify(draft.payload);
    this.draft.set(draft);
  }

  protected override clearRestricted(): void {
    this.resetDetails();
    this.revisions.set(null);
  }

  private closeDialog(): void {
    this.resetDetails();
    this.error.set('');
    this.retry.set(null);
  }

  private resetDetails(): void {
    this.creating.set(false);
    this.newTitle = '';
    this.newMaximum = 1;
    this.savedDraft = '';
    this.draft.set(null);
    this.assignment.set(null);
    this.enrollments.set(null);
    this.recipients.set(new Set());
    this.startsAt = '';
    this.dueAt = '';
    this.message.set('');
  }
}
