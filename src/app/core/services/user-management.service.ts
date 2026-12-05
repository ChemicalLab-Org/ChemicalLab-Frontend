import { QueryPage } from '../../shared/models/query-page.models';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EMPTY, Observable, expand, map, reduce } from 'rxjs';
import { ClassChoice, InstitutionalCatalogApi, RosterStudent } from '../../features/institutional-evaluations/catalog-api';
import { TeacherScopeService } from './teacher-scope.service';
import { environment } from '../../../environments/environment';
import {
  CreateStudentRequest,
  CreateTeacherRequest,
  PasswordChangeResponse,
  ResetPasswordRequest,
  StudentResponse,
  TeacherResponse,
  UpdateStudentRequest,
} from '../../shared/models';

/**
 * Servicio para la gestión de usuarios (docentes y estudiantes).
 * Consume los endpoints existentes del backend. El token JWT lo agrega el authInterceptor,
 * por lo que aquí no se manipula el token.
 */
@Injectable({ providedIn: 'root' })
export class UserManagementService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/users`;
  private readonly scope = inject(TeacherScopeService);
  private readonly roster = inject(InstitutionalCatalogApi);

  // ===========================================================================
  // DOCENTES (rol ADMINISTRADOR)
  // ===========================================================================

  /** Lista todos los docentes registrados en el sistema. */
  listTeachers(page=0,search='',status='all'): Observable<QueryPage<TeacherResponse>> {
    return this.http.get<QueryPage<TeacherResponse>>(`${this.baseUrl}/teachers`,{params:{page,size:25,search,status}});
  }

  /** Registra un nuevo docente. */
  createTeacher(request: CreateTeacherRequest): Observable<TeacherResponse> {
    return this.http.post<TeacherResponse>(`${this.baseUrl}/teachers`, request);
  }

  /** Desactiva un docente (no lo elimina). Recibe el userId del docente. */
  deactivateTeacher(teacherUserId: number): Observable<TeacherResponse> {
    return this.http.patch<TeacherResponse>(
      `${this.baseUrl}/teachers/${teacherUserId}/deactivate`,
      {}
    );
  }

  /** Restablece la contraseña temporal de un docente (acción del administrador). */
  resetTeacherPassword(
    teacherUserId: number,
    request: ResetPasswordRequest
  ): Observable<PasswordChangeResponse> {
    return this.http.patch<PasswordChangeResponse>(
      `${this.baseUrl}/teachers/${teacherUserId}/reset-password`,
      request
    );
  }

  // ===========================================================================
  // ESTUDIANTES (rol DOCENTE)
  // ===========================================================================

  /** Lista los estudiantes asociados a un docente. */
  listStudentsByTeacher(teacherUserId:number,page=0,search='',grade='',section='',status='all'):Observable<QueryPage<StudentResponse>> {
    if (this.scope.institutional) return this.scope.run(scope => this.sectionStudents(scope).pipe(map(all => {
      const term = search.trim().toLowerCase();
      const rows = all.filter(s => (!term || `${s.names} ${s.lastNames} ${s.studentCode}`.toLowerCase().includes(term))
        && (!grade || s.grade === grade) && (!section || s.section === section) && status !== 'inactive');
      const size = 25;
      return { content: rows.slice(page * size, page * size + size), number: page, size, totalElements: rows.length,
        totalPages: Math.ceil(rows.length / size) };
    })));
    return this.http.get<QueryPage<StudentResponse>>(`${this.baseUrl}/teachers/${teacherUserId}/students`,{params:{page,size:25,search,grade,section,status}});
  }
  studentSummary(teacherUserId:number):Observable<{total:number;active:number;groups:{grade:string;section:string}[]}> {
    if (this.scope.institutional) return this.scope.run(scope => this.roster.rosterSummary(scope).pipe(
      map(summary => ({ total: summary.students, active: summary.students, groups: [sectionGroup(scope)] }))));
    return this.http.get<{total:number;active:number;groups:{grade:string;section:string}[]}>(`${this.baseUrl}/teachers/${teacherUserId}/students/summary`);
  }

  /** Registra un nuevo estudiante para el docente indicado. */
  createStudent(
    teacherUserId: number,
    request: CreateStudentRequest
  ): Observable<StudentResponse> {
    if (this.scope.institutional) return this.scope.run(scope => {
      const displayName = `${request.names} ${request.lastNames}`.trim();
      const username = request.studentCode || generatedUsername(request.names, request.lastNames);
      return this.roster.addStudent(scope, {
        operationId: crypto.randomUUID(), username, displayName, temporaryPassword: request.temporaryPassword,
      }).pipe(map(receipt => toStudent(scope, { enrollmentId: receipt.membershipId, displayName, username: receipt.username })));
    });
    return this.http.post<StudentResponse>(
      `${this.baseUrl}/teachers/${teacherUserId}/students`,
      request
    );
  }

  /** Actualiza los datos de un estudiante existente. */
  updateStudent(
    teacherUserId: number,
    studentId: number,
    request: UpdateStudentRequest
  ): Observable<StudentResponse> {
    return this.http.put<StudentResponse>(
      `${this.baseUrl}/teachers/${teacherUserId}/students/${studentId}`,
      request
    );
  }

  /** Desactiva un estudiante (no lo elimina). */
  deactivateStudent(
    teacherUserId: number,
    studentId: number
  ): Observable<StudentResponse> {
    return this.http.patch<StudentResponse>(
      `${this.baseUrl}/teachers/${teacherUserId}/students/${studentId}/deactivate`,
      {}
    );
  }

  /** Restablece la contraseña temporal de un estudiante propio (acción del docente). */
  resetStudentPassword(
    teacherUserId: number,
    studentId: number,
    request: ResetPasswordRequest
  ): Observable<PasswordChangeResponse> {
    if (this.scope.institutional) return this.scope.run(scope => this.roster.resetRosterPassword(scope, studentId, {
      operationId: crypto.randomUUID(), temporaryPassword: request.newTemporaryPassword,
    }).pipe(map(() => ({ message: 'Contraseña temporal restablecida.', temporaryPassword: true }))));
    return this.http.patch<PasswordChangeResponse>(
      `${this.baseUrl}/teachers/${teacherUserId}/students/${studentId}/reset-password`,
      request
    );
  }

  /** Matrícula completa de la sección activa (el roster institucional pagina por cursor). */
  private sectionStudents(scope: ClassChoice): Observable<StudentResponse[]> {
    return this.roster.rosterStudents(scope).pipe(
      expand(page => page.nextAfter === null ? EMPTY : this.roster.rosterStudents(scope, page.nextAfter)),
      reduce((rows, page) => rows.concat(page.items.map(item => toStudent(scope, item))), [] as StudentResponse[]),
    );
  }
}

/** Grado y letra de la sección institucional ("3.° B", "3B"); si no se reconocen, el nombre completo. */
function sectionGroup(scope: ClassChoice): { grade: string; section: string } {
  const match = /^\s*(\d+)\D*?([A-Za-zÑñ])\s*$/.exec(scope.className);
  return match ? { grade: match[1], section: match[2].toUpperCase() } : { grade: scope.className, section: '' };
}

function toStudent(scope: ClassChoice, item: RosterStudent): StudentResponse {
  const [names, ...rest] = item.displayName.trim().split(/\s+/);
  const group = sectionGroup(scope);
  return {
    id: item.enrollmentId, userId: item.enrollmentId, studentCode: item.username, username: item.username,
    names: names ?? item.username, lastNames: rest.join(' '), grade: group.grade, section: group.section,
    active: true, temporaryPassword: false, teacherId: 0,
  };
}

function generatedUsername(names: string, lastNames: string): string {
  const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ')[0] ?? '';
  const suffix = Math.floor(100 + Math.random() * 900);
  return `${plain(names) || 'estudiante'}.${plain(lastNames) || 'alumno'}${suffix}`;
}
