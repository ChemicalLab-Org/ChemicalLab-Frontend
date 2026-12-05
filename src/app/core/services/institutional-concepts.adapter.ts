import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, catchError, expand, forkJoin, map, of, reduce, switchMap } from 'rxjs';
import { ClassChoice, Page } from '../../features/institutional-evaluations/catalog-api';
import {
  ClassContentDelivery, ContentDetail, ContentRow, ContentText, InstitutionalContentApi, Receipt, RevisionKey,
} from '../../features/institutional-evaluations/content-api';
import {
  AssignConceptContentRequest, ConceptAssignmentResponse, ConceptContentResponse, ConceptMaterialResponse,
  CreateConceptContentRequest, CreateMaterialLinkRequest,
} from '../../shared/models';
import { QueryPage } from '../../shared/models/query-page.models';
import { AuthService } from './auth.service';
import { TeacherScopeService, sectionGroup } from './teacher-scope.service';

/** Categorías sugeridas del catálogo (mismas que ofrece el servidor a los docentes). */
const DEFAULT_CATEGORIES = [
  'Óxidos', 'Hidróxidos', 'Ácidos', 'Sales binarias', 'Oxisales', 'Nomenclatura inorgánica', 'Enlace químico',
  'Reacciones químicas', 'Tabla periódica', 'Valencia y número de oxidación', 'Laboratorio y seguridad',
  'Repaso de evaluación', 'Clase introductoria', 'Actividad práctica',
];

type Editable = RevisionKey & { version: number };

/**
 * Contenidos conceptuales del docente institucional con la forma que esperan las pantallas originales.
 * <p>
 * Cada contenido de la biblioteca de la sección se presenta como un concepto (su revisión más reciente); sus
 * entregas en la sección son sus asignaciones; el archivo de la revisión y sus enlaces son sus materiales.
 * Editar un contenido publicado crea primero su revisión sucesora en borrador, como exige el servidor.
 */
@Injectable({ providedIn: 'root' })
export class InstitutionalConceptsAdapter {
  private readonly api = inject(InstitutionalContentApi);
  private readonly scope = inject(TeacherScopeService);
  private readonly auth = inject(AuthService);
  private latest = new Map<number, ContentRow>();

  categories(): Observable<string[]> {
    return of(DEFAULT_CATEGORIES);
  }

  list(): Observable<ConceptContentResponse[]> {
    return this.scope.run(scope => forkJoin({
      rows: all(after => this.api.library(scope, after)),
      deliveries: this.deliveries(scope),
    }).pipe(switchMap(({ rows, deliveries }) => {
      this.latest = latestRevisions(rows);
      // La biblioteca incluye lo publicado de otras secciones del colegio: la pantalla solo muestra la sección activa.
      const visible = [...this.latest.values()].filter(row => row.inClass !== false).sort((a, b) => b.contentId - a.contentId);
      if (!visible.length) return of([]);
      // La fila del catálogo solo trae título y categoría: "Editar" en la lista necesita el texto completo de la revisión.
      return forkJoin(visible.map(row => this.api.detail(scope, row).pipe(
        catchError(() => of(undefined)),
        map(detail => this.concept(scope, row, deliveries, detail)))));
    })));
  }

  get(id: number): Observable<ConceptContentResponse> {
    return this.scope.run(scope => this.row(scope, id).pipe(
      switchMap(row => forkJoin({ detail: this.api.detail(scope, row), deliveries: this.deliveries(scope) }).pipe(
        map(({ detail, deliveries }) => this.concept(scope, row, deliveries, detail)))),
    ));
  }

  create(request: CreateConceptContentRequest): Observable<ConceptContentResponse> {
    return this.scope.run(scope => this.api.command(scope, text(request, [])).pipe(
      map(receipt => this.fromReceipt(scope, receipt, request))));
  }

  update(id: number, request: CreateConceptContentRequest): Observable<ConceptContentResponse> {
    return this.scope.run(scope => this.draft(scope, id).pipe(
      switchMap(detail => this.api.edit(scope, detail, text(request, detail.text.links))),
      map(receipt => this.fromReceipt(scope, receipt, request))));
  }

  publish(id: number): Observable<ConceptContentResponse> {
    return this.scope.run(scope => this.row(scope, id).pipe(
      switchMap(row => this.api.transition(scope, row, 'publish')),
      switchMap(() => this.get(id))));
  }

  archive(id: number): Observable<ConceptContentResponse> {
    return this.scope.run(scope => this.api.archive(scope, id).pipe(switchMap(() => this.get(id))));
  }

  assign(id: number, _request: AssignConceptContentRequest): Observable<ConceptAssignmentResponse> {
    return this.scope.run(scope => this.row(scope, id).pipe(
      switchMap(row => this.api.transition(scope, published(row), 'assign')),
      map(receipt => ({
        id: receipt.deliveryId ?? 0, ...sectionGroup(scope), active: true, assignedAt: new Date().toISOString(),
      }))));
  }

  withdraw(_id: number, deliveryId: number): Observable<ConceptAssignmentResponse> {
    return this.scope.run(scope => this.api.withdraw(scope, deliveryId).pipe(map(() => ({
      id: deliveryId, ...sectionGroup(scope), active: false, assignedAt: '',
    }))));
  }

  materials(id: number, page = 0): Observable<QueryPage<ConceptMaterialResponse>> {
    return this.get(id).pipe(map(concept => ({
      content: concept.materials, number: page, size: Math.max(concept.materials.length, 1),
      totalElements: concept.materials.length, totalPages: concept.materials.length ? 1 : 0,
    })));
  }

  upload(id: number, file: File, title?: string): Observable<ConceptMaterialResponse> {
    return this.scope.run(scope => this.draft(scope, id).pipe(
      switchMap(detail => this.api.upload(scope, detail, file, title ?? '')),
      map(receipt => fileMaterial(receipt.file!))));
  }

  addLink(id: number, request: CreateMaterialLinkRequest): Observable<ConceptMaterialResponse> {
    return this.scope.run(scope => this.draft(scope, id).pipe(
      switchMap(detail => {
        const links = [...detail.text.links, { title: request.title ?? null, url: request.url }];
        return this.api.edit(scope, detail, { ...detail.text, links }).pipe(map(() => linkMaterial(links.at(-1)!, links.length - 1)));
      })));
  }

  remove(id: number, materialId: number): Observable<void> {
    return this.scope.run(scope => this.draft(scope, id).pipe(
      switchMap(detail => materialId >= 0
        ? this.api.transition(scope, detail, 'remove-file')
        : this.api.edit(scope, detail, { ...detail.text, links: detail.text.links.filter((_, i) => i !== -materialId - 1) })),
      map(() => undefined)));
  }

  download(id: number, materialId: number): Observable<Blob> {
    return this.scope.run(scope => this.row(scope, id).pipe(
      switchMap(row => this.api.download(scope, row, materialId, false))));
  }

  private deliveries(scope: ClassChoice): Observable<ClassContentDelivery[]> {
    return all(after => this.api.deliveries(scope, after)).pipe(catchError(() => of([])));
  }

  /** Revisión más reciente del contenido; consulta de nuevo la biblioteca si aún no se conoce. */
  private row(scope: ClassChoice, id: number): Observable<ContentRow> {
    return all(after => this.api.library(scope, after)).pipe(map(rows => {
      this.latest = latestRevisions(rows);
      const row = this.latest.get(id);
      if (!row) throw { status: 404, error: { message: 'El contenido ya no está disponible en esta sección.' } };
      return row;
    }));
  }

  /** Detalle de la revisión editable: si la más reciente está publicada, crea antes su sucesora en borrador. */
  private draft(scope: ClassChoice, id: number): Observable<ContentDetail> {
    return this.row(scope, id).pipe(
      switchMap(row => row.status === 'DRAFT' ? of(row as Editable)
        : this.api.transition(scope, row, 'successor').pipe(map(receipt => receipt as Editable))),
      switchMap(key => this.api.detail(scope, key)));
  }

  private concept(scope: ClassChoice, row: ContentRow, deliveries: ClassContentDelivery[],
                  detail?: ContentDetail): ConceptContentResponse {
    const user = this.auth.currentUser();
    const body = detail?.text;
    const materials = detail ? [
      ...(detail.file ? [fileMaterial(detail.file)] : []),
      ...detail.text.links.map((link, i) => linkMaterial(link, i)),
    ] : [];
    return {
      id: row.contentId,
      title: body?.title ?? row.title,
      category: body?.category ?? row.category,
      summary: body?.summary ?? null,
      explanation: body?.explanation ?? null,
      formationSteps: body?.formationSteps ?? [],
      keyPoints: body?.keyPoints ?? [],
      examples: body?.examples ?? [],
      suggestedActivity: body?.suggestedActivity ?? null,
      status: row.archived ? 'ARCHIVED' : row.status,
      active: !row.archived,
      createdByTeacherId: user?.userId ?? 0,
      createdByTeacherName: [user?.names, user?.lastNames].filter(Boolean).join(' ') || (user?.username ?? ''),
      assignments: deliveries.filter(d => d.contentId === row.contentId).map(d => ({
        id: d.deliveryId, ...sectionGroup(scope), active: !d.withdrawn, assignedAt: d.assignedAt,
      })),
      materials,
      createdAt: '',
      updatedAt: '',
    };
  }

  private fromReceipt(scope: ClassChoice, receipt: Receipt, request: CreateConceptContentRequest): ConceptContentResponse {
    const row: ContentRow = {
      contentId: receipt.contentId, revisionId: receipt.revisionId, number: receipt.number, version: receipt.version,
      status: receipt.status, title: request.title, category: request.category, canEdit: true, canPublish: true,
      canAssign: false, assigned: false,
    };
    this.latest.set(row.contentId, row);
    return this.concept(scope, row, []);
  }
}

function all<T>(page: (after: number) => Observable<Page<T>>): Observable<T[]> {
  return page(0).pipe(
    expand(result => result.nextAfter === null ? EMPTY : page(result.nextAfter)),
    reduce((items, result) => items.concat(result.items), [] as T[]),
  );
}

function latestRevisions(rows: ContentRow[]): Map<number, ContentRow> {
  const latest = new Map<number, ContentRow>();
  for (const row of rows) {
    const known = latest.get(row.contentId);
    if (!known || row.number > known.number) latest.set(row.contentId, row);
  }
  return latest;
}

/** Asignar exige una revisión publicada: la sucesora en borrador no se asigna. */
function published(row: ContentRow): ContentRow {
  if (row.status !== 'PUBLISHED') throw { status: 409, error: { message: 'Publica el contenido antes de asignarlo.' } };
  return row;
}

function text(request: CreateConceptContentRequest, links: ContentText['links']): ContentText {
  return {
    title: request.title, category: request.category, summary: request.summary ?? null,
    explanation: request.explanation ?? null, formationSteps: request.formationSteps, keyPoints: request.keyPoints,
    examples: request.examples, suggestedActivity: request.suggestedActivity ?? null, links,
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

