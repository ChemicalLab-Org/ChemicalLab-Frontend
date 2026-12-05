import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { InstitutionalConceptsAdapter } from './institutional-concepts.adapter';
import { InstitutionalStudentConceptsAdapter } from './institutional-student-concepts.adapter';
import { StudentScopeService } from './student-scope.service';
import { TeacherScopeService } from './teacher-scope.service';
import { environment } from '../../../environments/environment';
import {
  QueryPage,
  ConceptMaterialResponse,
  CreateMaterialLinkRequest,
} from '../../shared/models';

/**
 * Servicio de los materiales de apoyo de los contenidos conceptuales.
 *
 * - La gestión (subir/reemplazar archivo, agregar enlace, retirar material) la usa el
 *   docente y vive bajo `/api/concepts/teacher/{conceptId}/materials`.
 * - La descarga/visualización de archivos (`/api/concepts/{conceptId}/materials/{id}/download`)
 *   la usan tanto el docente como el estudiante: el backend valida el acceso por rol.
 *
 * El token JWT lo agrega el `authInterceptor`; aquí no se manipula. Para la descarga se
 * pide el archivo como `blob` autenticado y el componente limita la vista previa a imágenes PNG/JPG y usa un elemento img.
 */
@Injectable({ providedIn: 'root' })
export class ConceptMaterialsService {
  private readonly http = inject(HttpClient);
  private readonly scope = inject(TeacherScopeService);
  private readonly institutional = inject(InstitutionalConceptsAdapter);
  private readonly studentScope = inject(StudentScopeService);
  private readonly studentContents = inject(InstitutionalStudentConceptsAdapter);
  private readonly baseUrl = `${environment.apiUrl}/concepts`;

  listMaterials(conceptId:number,page=0):Observable<QueryPage<ConceptMaterialResponse>> {
    if (this.studentScope.studentMode) return this.studentContents.materials(conceptId, page);
    if (this.scope.teacherMode) return this.institutional.materials(conceptId, page);
    return this.http.get<QueryPage<ConceptMaterialResponse>>(`${this.baseUrl}/${conceptId}/materials`,{params:{page,size:25}});
  }

  /** Sube o reemplaza el archivo de apoyo de un contenido del docente. */
  uploadFile(
    conceptId: number,
    file: File,
    title?: string
  ): Observable<ConceptMaterialResponse> {
    if (this.scope.teacherMode) return this.institutional.upload(conceptId, file, title);
    const formData = new FormData();
    formData.append('file', file);
    if (title && title.trim().length > 0) {
      formData.append('title', title.trim());
    }
    return this.http.post<ConceptMaterialResponse>(
      `${this.baseUrl}/teacher/${conceptId}/materials/file`,
      formData
    );
  }

  /** Agrega un enlace externo de apoyo a un contenido del docente. */
  addLink(
    conceptId: number,
    request: CreateMaterialLinkRequest
  ): Observable<ConceptMaterialResponse> {
    if (this.scope.teacherMode) return this.institutional.addLink(conceptId, request);
    return this.http.post<ConceptMaterialResponse>(
      `${this.baseUrl}/teacher/${conceptId}/materials/link`,
      request
    );
  }

  /** Retira un material (archivo o enlace) de un contenido del docente. */
  deleteMaterial(conceptId: number, materialId: number): Observable<void> {
    if (this.scope.teacherMode) return this.institutional.remove(conceptId, materialId);
    return this.http.delete<void>(
      `${this.baseUrl}/teacher/${conceptId}/materials/${materialId}`
    );
  }

  /**
   * Descarga el archivo de un material como blob autenticado. Se usa tanto para
   * previsualizar imágenes validadas; PDF/PPT/PPTX se descargan como adjuntos.
   */
  downloadMaterial(conceptId: number, materialId: number): Observable<Blob> {
    if (this.studentScope.studentMode) return this.studentContents.download(conceptId, materialId);
    if (this.scope.teacherMode) return this.institutional.download(conceptId, materialId);
    return this.http.get(
      `${this.baseUrl}/${conceptId}/materials/${materialId}/download`,
      { responseType: 'blob' }
    );
  }
}
