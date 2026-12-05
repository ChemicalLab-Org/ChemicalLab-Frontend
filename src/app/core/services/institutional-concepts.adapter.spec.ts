import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ConceptContentResponse } from '../../shared/models/concept.models';
import { ClassChoice } from '../../features/institutional-evaluations/catalog-api';
import { InstitutionalConceptsAdapter } from './institutional-concepts.adapter';
import { TeacherScopeService } from './teacher-scope.service';

const scope: ClassChoice = {
  institutionId: 7, institutionName: 'Colegio', classId: 9, className: 'Química · 2.º A', student: false, teacher: true,
};
const base = '/api/institutions/7/classes/9/contents/NEW/v1';
const text = {
  title: 'Óxidos básicos', category: 'Óxidos', summary: 'Resumen', explanation: 'Explicación',
  formationSteps: ['Metal + oxígeno'], keyPoints: ['Punto'], examples: ['Na2O'], suggestedActivity: 'Actividad',
  links: [{ title: 'Video', url: 'https://example.org' }],
};

describe('InstitutionalConceptsAdapter', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), {
        provide: TeacherScopeService,
        useValue: { run: <T>(request: (value: ClassChoice) => Observable<T>) => request(scope) },
      }],
    });
    return { adapter: TestBed.inject(InstitutionalConceptsAdapter), http: TestBed.inject(HttpTestingController) };
  }

  it('lists the section contents with their full text so that editing starts from the saved data', () => {
    const { adapter, http } = setup();
    let items: ConceptContentResponse[] = [];
    adapter.list().subscribe(result => items = result);
    http.expectOne(`${base}/library?after=0`).flush({
      items: [
        { contentId: 3, revisionId: 30, number: 1, version: 2, status: 'PUBLISHED', title: 'Óxidos básicos', category: 'Óxidos',
          canEdit: false, canPublish: true, canAssign: true, assigned: true, inClass: true },
        { contentId: 4, revisionId: 40, number: 1, version: 1, status: 'PUBLISHED', title: 'De otra sección', category: 'Sales',
          canEdit: false, canPublish: false, canAssign: true, assigned: false, inClass: false },
      ],
      nextAfter: null,
    });
    http.expectOne(`${base}/deliveries?after=0`).flush({ items: [], nextAfter: null });
    http.expectOne(`${base}/library/3/revisions/30`).flush({
      contentId: 3, revisionId: 30, number: 1, version: 2, status: 'PUBLISHED', text, materialCount: 2,
      file: { id: 8, name: 'guia.pdf', title: 'Guía', mime: 'application/pdf', size: 10, preview: false },
    });
    http.verify();
    expect(items).toEqual([expect.objectContaining({
      id: 3, title: 'Óxidos básicos', summary: 'Resumen', explanation: 'Explicación', formationSteps: ['Metal + oxígeno'],
      keyPoints: ['Punto'], examples: ['Na2O'], suggestedActivity: 'Actividad',
      materials: [expect.objectContaining({ materialId: 8 }), expect.objectContaining({ materialId: -1, url: 'https://example.org' })],
    })]);
  });
});
