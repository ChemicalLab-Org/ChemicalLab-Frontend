import { Component, DestroyRef, inject, output } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, filter, skip } from 'rxjs';
import { TeacherScopeService } from '../../../core/services/teacher-scope.service';
import { InstitutionContextSelectorComponent } from '../institution-context-selector/institution-context-selector.component';

/**
 * Selector Colegio → Sección sobre las pantallas docentes originales. Solo se muestra en una instalación
 * institucional; avisa con {@link changed} cuando el docente elige otra sección para que la pantalla recargue.
 */
@Component({
  selector: 'app-teacher-scope',
  standalone: true,
  imports: [InstitutionContextSelectorComponent],
  template: `@if (scope.institutional) { <app-institution-context-selector /> }`,
})
export class TeacherScopeComponent {
  readonly scope = inject(TeacherScopeService);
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
