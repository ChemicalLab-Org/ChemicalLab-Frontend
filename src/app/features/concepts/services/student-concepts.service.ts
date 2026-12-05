import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { StudentConceptContentResponse } from '../../../shared/models';
import { InstitutionalStudentConceptsAdapter } from '../../../core/services/institutional-student-concepts.adapter';
import { StudentScopeService } from '../../../core/services/student-scope.service';

@Injectable({ providedIn: 'root' })
export class StudentConceptsService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/concepts/student`;
  private readonly scope = inject(StudentScopeService);
  private readonly institutional = inject(InstitutionalStudentConceptsAdapter);

  listAssignedConcepts(): Observable<StudentConceptContentResponse[]> {
    if (this.scope.studentMode) return this.institutional.list();
    return this.http.get<StudentConceptContentResponse[]>(this.baseUrl);
  }

  getAssignedConcept(conceptId: number): Observable<StudentConceptContentResponse> {
    if (this.scope.studentMode) return this.institutional.get(conceptId);
    return this.http.get<StudentConceptContentResponse>(`${this.baseUrl}/${conceptId}`);
  }
}
