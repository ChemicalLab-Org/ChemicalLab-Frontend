import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class TeacherScopeEvents {
  private readonly changes = new Subject<string>();
  readonly permissionsChanged = this.changes.asObservable();

  notify(institutionId: number | string, classId: number | string): void {
    this.changes.next(`${institutionId}:${classId}`);
  }
}
