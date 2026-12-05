import { Component, DestroyRef, inject, output } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, filter, skip } from 'rxjs';
import { ExamSessionService } from '../../../core/services/exam-session.service';
import { NO_ENROLLMENT_MESSAGE, StudentScopeService } from '../../../core/services/student-scope.service';
import { InstitutionContextSelectorComponent } from '../institution-context-selector/institution-context-selector.component';

/**
 * Selector Colegio → Sección sobre las pantallas originales del estudiante. Solo se muestra en una instalación
 * institucional y nunca durante un intento en curso; avisa con {@link changed} cuando el estudiante elige otra
 * sección para que la pantalla recargue.
 */
@Component({
  selector: 'app-student-scope',
  standalone: true,
  imports: [InstitutionContextSelectorComponent],
  template: `@if (scope.institutional && !exam.active()) {
    <app-institution-context-selector [emptyMessage]="emptyMessage" />
  }`,
})
export class StudentScopeComponent {
  readonly scope = inject(StudentScopeService);
  readonly exam = inject(ExamSessionService);
  readonly emptyMessage = NO_ENROLLMENT_MESSAGE;
  readonly changed = output<void>();

  constructor() {
    if (!this.scope.institutional) return;
    this.scope.start();
    toObservable(this.scope.context.section).pipe(
      filter(Boolean),
      distinctUntilChanged((a, b) => a.institutionId === b.institutionId && a.classId === b.classId),
      skip(1),
      takeUntilDestroyed(inject(DestroyRef)),
    ).subscribe(() => this.changed.emit());
  }
}
