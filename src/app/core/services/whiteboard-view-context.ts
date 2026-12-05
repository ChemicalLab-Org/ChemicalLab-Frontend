import { Injectable, inject } from '@angular/core';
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
 * Contexto de pizarra de las pantallas docentes originales en una instalación institucional: cada llamada usa la
 * sección elegida en ese momento en el selector Colegio → Sección.
 */
@Injectable()
export class ActiveSectionWhiteboardContext extends WhiteboardViewContext {
  private readonly teacherScope = inject(TeacherScopeService);

  override get path(): string {
    const scope = this.teacherScope.current();
    return `/institutions/${scope?.institutionId ?? 0}/classes/${scope?.classId ?? 0}/whiteboards/v1`;
  }

  override connectHeader(id: number, role: 'teacher' | 'student'): string {
    const scope = this.teacherScope.current();
    return `${scope?.institutionId ?? 0}/${scope?.classId ?? 0}/${id}/${role}`;
  }
}

/** Fuera de una instalación institucional se conserva el contexto heredado (o ninguno: rutas heredadas). */
export function activeSectionBoardContext(): WhiteboardViewContext | null {
  return inject(TeacherScopeService).teacherMode ? new ActiveSectionWhiteboardContext()
    : inject(WhiteboardViewContext, { optional: true, skipSelf: true });
}
