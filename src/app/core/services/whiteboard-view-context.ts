import { Injectable, inject } from '@angular/core';
import { InstitutionContextService } from './institution-context.service';
import { StudentScopeService } from './student-scope.service';
import { TeacherScopeService } from './teacher-scope.service';
import { environment } from '../../../environments/environment';

export const boardCapabilityUrl = `${environment.apiUrl}/institutions/whiteboards/v1/capability`;

/** Provided by the selected class view and discarded with its descendants. */
@Injectable()
export class WhiteboardViewContext {
  private scope: { institutionId: number; classId: number } | null = null;

  select(scope: { institutionId: number; classId: number }): void {
    if (this.scope) throw new Error('Whiteboard scope is already selected.');
    this.scope = { institutionId: scope.institutionId, classId: scope.classId };
  }

  get path(): string {
    if (!this.scope) throw new Error('Missing whiteboard scope.');
    return `/institutions/${this.scope.institutionId}/classes/${this.scope.classId}/whiteboards/v1`;
  }

  connectHeader(id: number, role: 'teacher' | 'student'): string {
    if (!this.scope) throw new Error('Missing whiteboard scope.');
    return `${this.scope.institutionId}/${this.scope.classId}/${id}/${role}`;
  }

  command(): { headers: Record<string, string> } {
    return { headers: { 'Idempotency-Key': crypto.randomUUID() } };
  }
}

/**
 * Contexto de pizarra de las pantallas originales (docente o estudiante) en una instalación institucional: cada
 * llamada usa la sección elegida en ese momento en el selector Colegio → Sección.
 */
@Injectable()
export class ActiveSectionWhiteboardContext extends WhiteboardViewContext {
  private readonly context = inject(InstitutionContextService);

  override get path(): string {
    const scope = this.context.section();
    return `/institutions/${scope?.institutionId ?? 0}/classes/${scope?.classId ?? 0}/whiteboards/v1`;
  }

  override connectHeader(id: number, role: 'teacher' | 'student'): string {
    const scope = this.context.section();
    return `${scope?.institutionId ?? 0}/${scope?.classId ?? 0}/${id}/${role}`;
  }
}

/** Fuera de una instalación institucional se conserva el contexto heredado (o ninguno: rutas heredadas). */
export function activeSectionBoardContext(): WhiteboardViewContext | null {
  return inject(TeacherScopeService).teacherMode ? new ActiveSectionWhiteboardContext()
    : inject(WhiteboardViewContext, { optional: true, skipSelf: true });
}

/**
 * Pantallas del estudiante: dentro de una vista que ya eligió su sección se usa ese contexto; en el panel
 * institucional del estudiante, la sección activa; fuera de él, las rutas heredadas.
 */
export function studentBoardContext(): WhiteboardViewContext | null {
  const parent = inject(WhiteboardViewContext, { optional: true, skipSelf: true });
  if (parent) return parent;
  return inject(StudentScopeService).studentMode ? new ActiveSectionWhiteboardContext() : null;
}
