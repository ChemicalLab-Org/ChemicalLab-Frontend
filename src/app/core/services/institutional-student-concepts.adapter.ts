import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, catchError, expand, forkJoin, map, of, reduce, switchMap } from 'rxjs';
import { ClassChoice, Page } from '../../features/institutional-evaluations/catalog-api';
import { ContentDetail, ContentText, Delivery, InstitutionalContentApi } from '../../features/institutional-evaluations/content-api';
import { ConceptMaterialResponse, StudentConceptContentResponse } from '../../shared/models';
import { QueryPage } from '../../shared/models/query-page.models';
import { StudentScopeService } from './student-scope.service';

/**
 * Contenidos conceptuales del estudiante institucional con la forma que espera la pantalla original.
 * <p>
 * Cada contenido entregado a la sección activa se presenta como un concepto asignado (la revisión entregada); el
 * archivo de la revisión y sus enlaces son sus materiales.
 */
@Injectable({ providedIn: 'root' })
export class InstitutionalStudentConceptsAdapter {
  private readonly api = inject(InstitutionalContentApi);
  private readonly scope = inject(StudentScopeService);
  /** Entrega vigente de cada contenido en la sección consultada por última vez. */
  private deliveries = new Map<number, Delivery>();

  list(): Observable<StudentConceptContentResponse[]> {
    return this.scope.run(scope => this.assigned(scope).pipe(switchMap(rows => {
      if (!rows.length) return of([]);
      return forkJoin(rows.map(row => this.api.detail(scope, row, row.deliveryId).pipe(
        map(detail => concept(row, detail)),
        catchError(() => of(concept(row, null))),
      )));
    })));
  }

  get(id: number): Observable<StudentConceptContentResponse> {
    return this.scope.run(scope => this.delivery(scope, id).pipe(
      switchMap(row => this.api.detail(scope, row, row.deliveryId).pipe(map(detail => concept(row, detail))))));
  }

  materials(id: number, page = 0): Observable<QueryPage<ConceptMaterialResponse>> {
    return this.get(id).pipe(map(item => ({
      content: item.materials, number: page, size: Math.max(item.materials.length, 1),
      totalElements: item.materials.length, totalPages: item.materials.length ? 1 : 0,
    })));
  }

  download(id: number, materialId: number): Observable<Blob> {
    return this.scope.run(scope => this.delivery(scope, id).pipe(
      switchMap(row => this.api.download(scope, row, materialId, false, row.deliveryId))));
  }

  /** Contenidos entregados a la sección: si un contenido se entregó varias veces, vale la entrega más reciente. */
  private assigned(scope: ClassChoice): Observable<Delivery[]> {
    return all(after => this.api.assigned(scope, after)).pipe(map(rows => {
      const latest = new Map<number, Delivery>();
      for (const row of rows) {
        const known = latest.get(row.contentId);
        if (!known || row.deliveryId > known.deliveryId) latest.set(row.contentId, row);
      }
      this.deliveries = latest;
      return [...latest.values()].sort((a, b) => b.deliveryId - a.deliveryId);
    }));
  }

  private delivery(scope: ClassChoice, id: number): Observable<Delivery> {
    const known = this.deliveries.get(id);
    if (known) return of(known);
    return this.assigned(scope).pipe(map(() => {
      const row = this.deliveries.get(id);
      if (!row) throw { status: 404, error: { message: 'El contenido ya no está disponible en esta sección.' } };
      return row;
    }));
  }
}

function all<T>(page: (after: number) => Observable<Page<T>>): Observable<T[]> {
  return page(0).pipe(
    expand(result => result.nextAfter === null ? EMPTY : page(result.nextAfter)),
    reduce((items, result) => items.concat(result.items), [] as T[]),
  );
}

function concept(row: Delivery, detail: ContentDetail | null): StudentConceptContentResponse {
  const text: Partial<ContentText> = detail?.text ?? {};
  return {
    id: row.contentId,
    title: text.title ?? row.title,
    category: text.category ?? row.category,
    summary: text.summary ?? null,
    explanation: text.explanation ?? null,
    formationSteps: text.formationSteps ?? [],
    keyPoints: text.keyPoints ?? [],
    examples: text.examples ?? [],
    suggestedActivity: text.suggestedActivity ?? null,
    materials: detail ? [
      ...(detail.file ? [fileMaterial(detail.file)] : []),
      ...detail.text.links.map((link, index) => linkMaterial(link, index)),
    ] : [],
  };
}

function fileMaterial(file: NonNullable<ContentDetail['file']>): ConceptMaterialResponse {
  return {
    materialId: file.id, type: 'FILE', title: file.title, originalFileName: file.name, contentType: file.mime,
    fileSize: file.size, url: null, previewAvailable: file.preview, downloadUrl: null,
  };
}

/** Los enlaces viven en el texto de la revisión: se identifican con índices negativos. */
function linkMaterial(link: ContentText['links'][number], index: number): ConceptMaterialResponse {
  return {
    materialId: -index - 1, type: 'LINK', title: link.title, originalFileName: null, contentType: null,
    fileSize: null, url: link.url, previewAvailable: false, downloadUrl: null,
  };
}
