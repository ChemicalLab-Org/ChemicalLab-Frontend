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
  ['teacher-dashboard', undefined, 'Panel docente'],
  ['docencia/tabla-periodica', 'periodic-table', 'Tabla periódica'],
  ['docencia/formacion-compuestos', 'compounds', 'Formación de compuestos'],
].map(([path, teacherSection, title]) => ({
  path, title, loadComponent: teacherDashboard, data: { teacherSection },
  canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  canDeactivate: [(component: TeacherDashboardComponent) => component.canLeaveSection()],
}));

export const routes: Routes = [
  { path: '', redirectTo: 'auth/login', pathMatch: 'full' },

  { path: 'auth/login', title: 'Iniciar sesión', component: LoginComponent },
  {
    path: 'soporte',
    title: 'Ayuda y soporte',
    canActivate: [examActiveGuard],
    loadComponent: () => import('./features/support/support.component')
      .then((module) => module.SupportComponent),
  },
  { path: 'acuerdos', title: 'Acuerdos de uso', loadComponent: agreementDocuments },
  { path: 'acuerdos/:id', title: 'Acuerdo de uso', loadComponent: agreementDocuments },
  { path: 'terminos', title: 'Términos de uso', loadComponent: agreementDocuments, data: { kind: 'TERMS' } },
  { path: 'privacidad', title: 'Privacidad', loadComponent: agreementDocuments, data: { kind: 'NOTICE', code: 'aviso-de-privacidad' } },
  {
    path: 'familias',
    title: 'Información y autorizaciones para familias',
    loadComponent: agreementDocuments,
    data: { kind: 'NOTICE', code: 'informacion-y-autorizaciones-familiares' },
  },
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
    title: 'Acuerdo de tu cuenta',
    canActivate: [authGuard],
    loadComponent: agreementDocuments,
    data: { private: true },
  },
  {
    path: 'mi-cuenta/autorizaciones',
    title: 'Autorizaciones',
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
    title: 'Completa tu acceso',
  },
  {
    path: 'auth/change-password',
    title: 'Cambia tu contraseña',
    loadComponent: accessSetup,
    canActivate: [authGuard, passwordChangeEntryGuard],
  },
  { path: 'auth/access-denied', title: 'Acceso denegado', component: AccessDeniedComponent },
  { path: 'forbidden', title: 'Acceso denegado', component: AccessDeniedComponent },
  { path: 'not-found', title: 'Página no encontrada', component: NotFoundComponent },

  {
    path: 'dashboard',
    title: 'Inicio',
    component: RoleRedirectComponent,
    data: { institutionalPendingAllowed: true },
    canActivate: [authGuard, agreementsGuard],
  },

  {
    path: 'student-dashboard',
    title: 'Panel del estudiante',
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
    title: 'Estudiantes',
    loadComponent: () => import('./features/teacher/students/teacher-students.component').then(m => m.TeacherStudentsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
    data: { roles: ['DOCENTE'] },
  },
  {
    path: 'teacher/passwords',
    title: 'Contraseñas de estudiantes',
    loadComponent: () => import('./features/teacher/passwords/teacher-passwords.component').then(m => m.TeacherPasswordsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
    data: { roles: ['DOCENTE'] },
  },
  {
    path: 'teacher/concepts',
    title: 'Contenidos',
    loadComponent: () => import('./features/teacher/concepts/teacher-concepts.component').then(m => m.TeacherConceptsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
    data: { roles: ['DOCENTE'] },
  },
  {
    path: 'teacher/evaluations',
    title: 'Evaluaciones',
    loadComponent: () => import('./features/teacher/evaluations/teacher-evaluations.component').then(m => m.TeacherEvaluationsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    path: 'teacher/results',
    title: 'Resultados',
    loadComponent: () => import('./features/teacher/evaluations/teacher-results.component').then(m => m.TeacherResultsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    // Carga diferida: el editor en vivo arrastra la dependencia WebSocket/STOMP, que se
    // mantiene fuera del bundle inicial y solo se descarga al abrir el módulo de pizarra.
    path: 'teacher/whiteboards',
    title: 'Pizarras',
    loadComponent: () =>
      import('./features/teacher/whiteboards/teacher-whiteboards.component').then(
        (m) => m.TeacherWhiteboardsComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    path: 'teacher/whiteboards/:id',
    title: 'Pizarra',
    loadComponent: () =>
      import('./features/teacher/whiteboards/teacher-whiteboard-editor.component').then(
        (m) => m.TeacherWhiteboardEditorComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    path: 'teacher/results/:evaluationId',
    title: 'Resultados de la evaluación',
    loadComponent: () => import('./features/teacher/evaluations/teacher-evaluation-results.component').then(m => m.TeacherEvaluationResultsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    path: 'teacher/evaluations/:evaluationId/results',
    title: 'Resultados de la evaluación',
    loadComponent: () => import('./features/teacher/evaluations/teacher-evaluation-results.component').then(m => m.TeacherEvaluationResultsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, teacherAccessGuard, teacherSectionReady],
  },
  {
    path: 'admin-dashboard',
    title: 'Panel del administrador',
    component: AdminDashboardComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    path: 'admin/teachers',
    title: 'Docentes',
    component: TeacherManagementComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    path: 'admin/users',
    title: 'Usuarios',
    component: AdminUsersComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    path: 'admin/academic-supervision',
    title: 'Supervisión académica',
    component: AcademicSupervisionComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    path: 'admin/system-status',
    title: 'Estado del sistema',
    component: SystemStatusComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, platformGuard],
  },
  {
    path: 'admin/logs',
    title: 'Registro de actividad',
    component: AdminLogsComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, platformGuard],
  },
  {
    path: 'admin/usage-metrics',
    title: 'Métricas de uso',
    component: UsageMetricsComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    // Carga diferida: mantiene el registro de uso por estudiante fuera del bundle inicial;
    // solo se descarga cuando el administrador abre el módulo.
    path: 'admin/student-usage-records',
    title: 'Registro de uso por estudiante',
    loadComponent: () =>
      import('./features/admin/student-usage/student-usage-records.component').then(
        (m) => m.StudentUsageRecordsComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard],
    data: { roles: ['ADMINISTRADOR'] },
  },
  {
    path: 'periodic-table',
    title: 'Tabla periódica',
    component: PeriodicTableComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard, examActiveGuard, teacherRouteRedirect],
    data: { roles: ['ESTUDIANTE', 'DOCENTE', 'ADMINISTRADOR'] },
  },
  {
    path: 'compounds',
    title: 'Formación de compuestos',
    component: CompoundsComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, roleGuard, examActiveGuard, teacherRouteRedirect],
    data: { roles: ['ESTUDIANTE', 'DOCENTE', 'ADMINISTRADOR'] },
  },
  {
    path: 'concepts',
    title: 'Contenidos',
    component: ConceptsComponent,
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, examActiveGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },
  {
    path: 'evaluations',
    title: 'Evaluaciones',
    loadComponent: () => import('./features/student/evaluations/student-evaluations.component').then(m => m.StudentEvaluationsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },
  {
    // Carga diferida: la pantalla de resultados/revisión se abre bajo demanda, lo que la
    // mantiene fuera del bundle inicial (dentro del presupuesto de 1 MB).
    path: 'evaluations/results',
    title: 'Resultados',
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
    title: 'Pizarras',
    loadComponent: () =>
      import('./features/student/whiteboards/student-whiteboards.component').then(
        (m) => m.StudentWhiteboardsComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, examActiveGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },
  {
    path: 'student/whiteboards/:id',
    title: 'Pizarra',
    loadComponent: () =>
      import('./features/student/whiteboards/student-whiteboard-viewer.component').then(
        (m) => m.StudentWhiteboardViewerComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, examActiveGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },
  {
    path: 'student/whiteboards/:id/registro',
    title: 'Registro de la pizarra',
    loadComponent: () =>
      import('./features/student/whiteboards/student-whiteboard-record.component').then(
        (m) => m.StudentWhiteboardRecordComponent
      ),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, studentAccessGuard, examActiveGuard, studentSectionReady],
    data: { roles: ['ESTUDIANTE'] },
  },

  {
    path: 'administracion-institucional/condiciones',
    title: 'Condiciones institucionales',
    data: { institutionalPendingAllowed: true },
    loadComponent: () => import('./features/agreements/institutional-agreements.component')
      .then(module => module.InstitutionalAgreementsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard],
  },
  {
    path: 'suscripcion-institucional',
    title: 'Suscripción del colegio',
    data: { schoolModule: 'subscription', institutionalPendingAllowed: true },
    loadComponent: () => import('./features/institutional-administration/institutional-administration.component')
      .then(m => m.InstitutionalAdministrationComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard],
  },
  {
    path: 'plataforma/cortesias',
    title: 'Cortesías',
    loadComponent: () => import('./features/institutional-administration/platform-tools.component').then(m => m.PlatformToolsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, platformGuard],
    data: { module: 'courtesies' },
  },
  {
    path: 'plataforma/usuarios',
    title: 'Usuarios de la plataforma',
    loadComponent: () => import('./features/institutional-administration/platform-tools.component').then(m => m.PlatformToolsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, platformGuard],
    data: { module: 'users' },
  },
  {
    path: 'administracion-institucional',
    title: 'Administración del colegio',
    data: { institutionalPendingAllowed: true },
    loadComponent: () => import('./features/institutional-administration/institutional-administration.component')
      .then(m => m.InstitutionalAdministrationComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard],
  },
  {
    path: 'evaluaciones-institucionales',
    title: 'Evaluaciones institucionales',
    loadComponent: () => import('./features/institutional-evaluations/institutional-evaluations.component')
      .then(m => m.InstitutionalEvaluationsComponent),
    canDeactivate: [(component: InstitutionalEvaluationsComponent) => !inject(AuthService).isAuthenticated() || component.canLeaveAttempt()],
    // El estudiante usa las pantallas originales de su panel: las rutas institucionales lo llevan a su equivalente.
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, institutionalStudentRedirect],
    data: { studentRoute: '/evaluations' },
  },
  {
    path: 'contenidos-institucionales',
    title: 'Contenidos institucionales',
    loadComponent: () => import('./features/institutional-evaluations/institutional-evaluations.component')
      .then(m => m.InstitutionalEvaluationsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, institutionalStudentRedirect],
    data: { section: 'contents', studentRoute: '/concepts' },
  },
  {
    path: 'pizarras-institucionales',
    title: 'Pizarras institucionales',
    loadComponent: () => import('./features/institutional-evaluations/institutional-evaluations.component')
      .then(m => m.InstitutionalEvaluationsComponent),
    canActivate: [authGuard, temporaryPasswordGuard, agreementsGuard, examActiveGuard, institutionalStudentRedirect],
    data: { section: 'boards', studentRoute: '/student/whiteboards' },
  },
  { path: '**', title: 'Página no encontrada', component: NotFoundComponent },
];
