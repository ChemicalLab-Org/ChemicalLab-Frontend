import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ClassChoice } from '../../features/institutional-evaluations/catalog-api';
import { InstitutionalStudentConceptsAdapter } from './institutional-student-concepts.adapter';
import { StudentScopeService } from './student-scope.service';

const scope: ClassChoice = {
  institutionId: 7, institutionName: 'Colegio', classId: 9, className: 'Química · 2.º A', student: true, teacher: false,
};
const base = '/api/institutions/7/classes/9/contents/NEW/v1';

describe('InstitutionalStudentConceptsAdapter', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), {
        provide: StudentScopeService,
        useValue: { run: <T>(request: (value: ClassChoice) => Observable<T>) => request(scope) },
      }],
    });
    return { adapter: TestBed.inject(InstitutionalStudentConceptsAdapter), http: TestBed.inject(HttpTestingController) };
  }

  it('presents the contents delivered to the active section as assigned concepts with their materials', () => {
    const { adapter, http } = setup();
    let result: unknown[] = [];
    adapter.list().subscribe(items => result = items);
    http.expectOne(`${base}/assigned?after=0`).flush({
      items: [
        { deliveryId: 3, contentId: 11, revisionId: 21, number: 1, title: 'Óxidos', category: 'Óxidos' },
        { deliveryId: 5, contentId: 11, revisionId: 22, number: 2, title: 'Óxidos v2', category: 'Óxidos' },
      ],
      nextAfter: null,
    });
    http.expectOne(`${base}/assigned/5/contents/11/revisions/22`).flush({
      contentId: 11, revisionId: 22, number: 2, version: 1, status: 'PUBLISHED', materialCount: 2,
      text: {
        title: 'Óxidos básicos', category: 'Óxidos', summary: 'Resumen', explanation: null, formationSteps: ['Paso'],
        keyPoints: [], examples: [], suggestedActivity: null, links: [{ title: 'Video', url: 'https://example.org' }],
      },
      file: { id: 4, name: 'guia.pdf', title: 'Guía', mime: 'application/pdf', size: 10, preview: false },
    });
    expect(result).toEqual([expect.objectContaining({
      id: 11, title: 'Óxidos básicos', summary: 'Resumen', formationSteps: ['Paso'],
      materials: [
        expect.objectContaining({ materialId: 4, type: 'FILE', originalFileName: 'guia.pdf' }),
        expect.objectContaining({ materialId: -1, type: 'LINK', url: 'https://example.org' }),
      ],
    })]);

    adapter.download(11, 4).subscribe();
    http.expectOne(`${base}/assigned/5/contents/11/revisions/22/files/4?preview=false`).flush(new Blob());
    http.verify();
  });
});
