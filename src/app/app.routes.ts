import { platformGuard } from './core/guards/platform.guard';
import { inject } from '@angular/core';
import { AuthService } from './core/services/auth.service';
import { Routes } from '@angular/router';
import { agreementsGuard, passwordChangeEntryGuard } from './core/guards/agreements.guard';
import { institutionalStudentRedirect } from './core/guards/institutional-student-redirect.guard';
import { authGuard, temporaryPasswordGuard, roleGuard, examActiveGuard } from './core/guards';
import { LoginComponent } from './features/auth/login/login.component';
import { AccessDeniedComponent } from './features/auth/access-denied/access-denied.component';
import { RoleRedirectComponent } from './features/auth/role-redirect/role-redirect.component';
import { StudentDashboardComponent } from './features/student-dashboard/student-dashboard.component';
import type { InstitutionalEvaluationsComponent } from './features/institutional-evaluations/institutional-evaluations.component';
import type { TeacherDashboardComponent } from './features/teacher-dashboard/teacher-dashboard.component';
import { teacherAccessGuard } from './core/guards/teacher-access.guard';
import { teacherRouteRedirect } from './core/guards/teacher-route-redirect.guard';
import { teacherSectionReady } from './core/services/teacher-scope.service';
import { studentAccessGuard, studentSectionReady } from './core/services/student-scope.service';
import { AdminDashboardComponent } from './features/admin-dashboard/admin-dashboard.component';
import { TeacherManagementComponent } from './features/admin/teachers/teacher-management.component';
import { AdminUsersComponent } from './features/admin/users/admin-users.component';
import { SystemStatusComponent } from './features/admin/system-status/system-status.component';
import { AdminLogsComponent } from './features/admin/logs/admin-logs.component';
import { UsageMetricsComponent } from './features/admin/usage-metrics/usage-metrics.component';
import { AcademicSupervisionComponent } from './features/admin/academic-supervision/academic-supervision.component';
import { PeriodicTableComponent } from './features/periodic-table/periodic-table.component';
import { CompoundsComponent } from './features/compounds/compounds.component';
import { ConceptsComponent } from './features/concepts/concepts.component';
import { NotFoundComponent } from './features/not-found/not-found.component';

const agreementDocuments = () => import('./features/agreements/agreement-documents.component')
  .then((module) => module.AgreementDocumentsComponent);
const accessSetup = () => import('./features/auth/change-password/change-password.component')
  .then(module => module.ChangePasswordComponent);

const teacherDashboard = () => import('./features/teacher-dashboard/teacher-dashboard.component')
  .then(module => module.TeacherDashboardComponent);
const teacherRoutes: Routes = [
  ['teacher-dashboard', undefined],
  ['docencia/tabla-periodica', 'periodic-table'],
  ['docencia/formacion-compuestos', 'compounds'],
].map(([path, teacherSection]) => ({
  path, loadComponent: teacherDashboard, data: { teacherSection },
  canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  canDeactivate: [(component: TeacherDashboardComponent) => component.canLeaveSection()],
}));

export const routes: Routes = [
  { path: '', redirectTo: 'auth/login', pathMatch: 'full' },

  { path: 'auth/login', component: LoginComponent },
  {
    path: 'soporte',
    title: 'Ayuda y soporte | ChemicalLab',
    canActivate: [examActiveGuard],
    loadComponent: () => import('./features/support/support.component')
      .then((module) => module.SupportComponent),
  },
  { path: 'acuerdos', loadComponent: agreementDocuments },
  { path: 'acuerdos/:id', loadComponent: agreementDocuments },
  { path: 'terminos', title: 'Términos de uso | ChemicalLab', loadComponent: agreementDocuments, data: { kind: 'TERMS' } },
  { path: 'privacidad', title: 'Privacidad | ChemicalLab', loadComponent: agreementDocuments, data: { kind: 'NOTICE' } },
  {
    path: 'mi-cuenta/acuerdos',
    redirectTo: 'auth/completar-acceso',
    pathMatch: 'full',
  },
  {
    path: 'mi-cuenta/acuerdos/revisiones',
    redirectTo: 'administracion-institucional',
    pathMatch: 'full',
  },
  {
    path: 'administracion-institucional/autorizaciones',
    redirectTo: 'administracion-institucional',
    pathMatch: 'full',
  },
  {
    path: 'mi-cuenta/acuerdos/:id',
    canActivate: [authGuard],
    loadComponent: agreementDocuments,
    data: { private: true },
  },
  {
    path: 'mi-cuenta/autorizaciones',
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard],
    data: { personalConsents: true },
    loadComponent: () => import('./features/agreements/institutional-agreements.component')
      .then(module => module.InstitutionalAgreementsComponent),
  },
  {
    path: 'auth/completar-acceso',
    loadComponent: accessSetup,
    canActivate: [authGuard],
    data: { onboarding: true },
    title: 'Completa tu acceso | ChemicalLab',
  },
  {
    path: 'auth/change-password',
    loadComponent: accessSetup,
    canActivate: [authGuard, passwordChangeEntryGuard],
  },
  { path: 'auth/access-denied', component: AccessDeniedComponent },
  { path: 'forbidden', component: AccessDeniedComponent },
  { path: 'not-found', component: NotFoundComponent },

  {
    path: 'dashboard',
    component: RoleRedirectComponent,
    data: { institutionalPendingAllowed: true },
    canActivate: [authGuard, agreementsGuard],
  },

  {
    path: 'student-dashboard',
    component: StudentDashboardComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, examActiveGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },
  ...teacherRoutes,
  // Rutas institucionales anteriores: las pantallas docentes originales atienden también al panel institucional.
  { path: 'docencia/estudiantes', redirectTo: 'teacher/students', pathMatch: 'full' },
  { path: 'docencia/contrasenas', redirectTo: 'teacher/passwords', pathMatch: 'full' },
  { path: 'docencia/contenidos', redirectTo: 'teacher/concepts', pathMatch: 'full' },
  { path: 'docencia/pizarras', redirectTo: 'teacher/whiteboards', pathMatch: 'full' },
  { path: 'docencia/evaluaciones', redirectTo: 'teacher/evaluations', pathMatch: 'full' },
  { path: 'docencia/resultados', redirectTo: 'teacher/results', pathMatch: 'full' },
  {
    path: 'teacher/students',
    loadComponent: () => import('./features/teacher/students/teacher-students.component').then(m => m.TeacherStudentsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
    data: { roles: ['DOCENTE'] },
  },
  {
    path: 'teacher/passwords',
    loadComponent: () => import('./features/teacher/passwords/teacher-passwords.component').then(m => m.TeacherPasswordsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
    data: { roles: ['DOCENTE'] },
  },
  {
    path: 'teacher/concepts',
    loadComponent: () => import('./features/teacher/concepts/teacher-concepts.component').then(m => m.TeacherConceptsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
    data: { roles: ['DOCENTE'] },
  },
  {
    path: 'teacher/evaluations',
    loadComponent: () => import('./features/teacher/evaluations/teacher-evaluations.component').then(m => m.TeacherEvaluationsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    path: 'teacher/results',
    loadComponent: () => import('./features/teacher/evaluations/teacher-results.component').then(m => m.TeacherResultsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    // Carga diferida: el editor en vivo arrastra la dependencia WebSocket/STOMP, que se
    // mantiene fuera del bundle inicial y solo se descarga al abrir el módulo de pizarra.
    path: 'teacher/whiteboards',
    loadComponent: () =>
      import('./features/teacher/whiteboards/teacher-whiteboards.component').then(
        (m) => m.TeacherWhiteboardsComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    path: 'teacher/whiteboards/:id',
    loadComponent: () =>
      import('./features/teacher/whiteboards/teacher-whiteboard-editor.component').then(
        (m) => m.TeacherWhiteboardEditorComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    path: 'teacher/results/:evaluationId',
    loadComponent: () => import('./features/teacher/evaluations/teacher-evaluation-results.component').then(m => m.TeacherEvaluationResultsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    path: 'teacher/evaluations/:evaluationId/results',
    loadComponent: () => import('./features/teacher/evaluations/teacher-evaluation-results.component').then(m => m.TeacherEvaluationResultsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    path: 'admin-dashboard',
    component: AdminDashboardComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    path: 'admin/teachers',
    component: TeacherManagementComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    path: 'admin/users',
    component: AdminUsersComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    path: 'admin/academic-supervision',
    component: AcademicSupervisionComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    path: 'admin/system-status',
    component: SystemStatusComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, platformGuard],
  },
  {
    path: 'admin/logs',
    component: AdminLogsComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, platformGuard],
  },
  {
    path: 'admin/usage-metrics',
    component: UsageMetricsComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    // Carga diferida: mantiene el registro de uso por estudiante fuera del bundle inicial;
    // solo se descarga cuando el administrador abre el módulo.
    path: 'admin/student-usage-records',
    loadComponent: () =>
      import('./features/admin/student-usage/student-usage-records.component').then(
        (m) => m.StudentUsageRecordsComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    path: 'periodic-table',
    component: PeriodicTableComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard, examActiveGuard, teacherRouteRedirect],
    data: { roles: ['ESTUDIANTE', 'DOCENTE', 'ADMINISTRADOR'] },
  },
  {
    path: 'compounds',
    component: CompoundsComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard, examActiveGuard, teacherRouteRedirect],
    data: { roles: ['ESTUDIANTE', 'DOCENTE', 'ADMINISTRADOR'] },
  },
  {
    path: 'concepts',
    component: ConceptsComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, examActiveGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },
  {
    path: 'evaluations',
    loadComponent: () => import('./features/student/evaluations/student-evaluations.component').then(m => m.StudentEvaluationsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },
  {
    // Carga diferida: la pantalla de resultados/revisión se abre bajo demanda, lo que la
    // mantiene fuera del bundle inicial (dentro del presupuesto de 1 MB).
    path: 'evaluations/results',
    loadComponent: () =>
      import('./features/student/evaluations/student-results.component').then(
        (m) => m.StudentResultsComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, studentAccessGuard, examActiveGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },
  {
    // Carga diferida: el visor en vivo arrastra la dependencia WebSocket/STOMP, que se mantiene
    // fuera del bundle inicial (igual que el editor docente). Las tres pantallas del estudiante
    // se cargan bajo demanda al abrir el módulo de pizarra.
    path: 'student/whiteboards',
    loadComponent: () =>
      import('./features/student/whiteboards/student-whiteboards.component').then(
        (m) => m.StudentWhiteboardsComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, examActiveGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },
  {
    path: 'student/whiteboards/:id',
    loadComponent: () =>
      import('./features/student/whiteboards/student-whiteboard-viewer.component').then(
        (m) => m.StudentWhiteboardViewerComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, examActiveGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },
  {
    path: 'student/whiteboards/:id/registro',
    loadComponent: () =>
      import('./features/student/whiteboards/student-whiteboard-record.component').then(
        (m) => m.StudentWhiteboardRecordComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, examActiveGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },

  {
    path: 'administracion-institucional/condiciones',
    title: 'Condiciones institucionales | ChemicalLab',
    data: { institutionalPendingAllowed: true },
    loadComponent: () => import('./features/agreements/institutional-agreements.component')
      .then(module => module.InstitutionalAgreementsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard],
  },
  {
    path: 'suscripcion-institucional',
    data: { schoolModule: 'subscription', institutionalPendingAllowed: true },
    loadComponent: () => import('./features/institutional-administration/institutional-administration.component')
      .then(m => m.InstitutionalAdministrationComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard],
  },
  {
    path: 'plataforma/cortesias',
    loadComponent: () => import('./features/institutional-administration/platform-tools.component').then(m => m.PlatformToolsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, platformGuard],
    data: { module: 'courtesies' },
  },
  {
    path: 'plataforma/usuarios',
    loadComponent: () => import('./features/institutional-administration/platform-tools.component').then(m => m.PlatformToolsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, platformGuard],
    data: { module: 'users' },
  },
  {
    path: 'administracion-institucional',
    data: { institutionalPendingAllowed: true },
    loadComponent: () => import('./features/institutional-administration/institutional-administration.component')
      .then(m => m.InstitutionalAdministrationComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard],
  },
  {
    path: 'evaluaciones-institucionales',
    loadComponent: () => import('./features/institutional-evaluations/institutional-evaluations.component')
      .then(m => m.InstitutionalEvaluationsComponent),
    canDeactivate: [(component: InstitutionalEvaluationsComponent) => !inject(AuthService).isAuthenticated() || component.canLeaveAttempt()],
    // El estudiante usa las pantallas originales de su panel: las rutas institucionales lo llevan a su equivalente.
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, institutionalStudentRedirect],
    data: { studentRoute: '/evaluations' },
  },
  {
    path: 'contenidos-institucionales',
    loadComponent: () => import('./features/institutional-evaluations/institutional-evaluations.component')
      .then(m => m.InstitutionalEvaluationsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, institutionalStudentRedirect],
    data: { section: 'contents', studentRoute: '/concepts' },
  },
  {
    path: 'pizarras-institucionales',
    loadComponent: () => import('./features/institutional-evaluations/institutional-evaluations.component')
      .then(m => m.InstitutionalEvaluationsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, institutionalStudentRedirect],
    data: { section: 'boards', studentRoute: '/student/whiteboards' },
  },
  { path: '**', component: NotFoundComponent },
];
