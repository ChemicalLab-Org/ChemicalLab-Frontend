import { Component, DestroyRef, ElementRef, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, distinctUntilChanged, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { ClassChoice, ClassSummary, InstitutionalCatalogApi } from '../institutional-evaluations/catalog-api';
import { InstitutionContextService, teacherSchoolStates } from '../../core/services/institution-context.service';
import { InstitutionContextSelectorComponent } from '../../shared/components/institution-context-selector/institution-context-selector.component';
import { InstitutionalTeacherComponent } from '../institutional-evaluations/institutional-teacher.component';
import { InstitutionalTeacherResultsComponent } from '../institutional-evaluations/institutional-teacher-results.component';
import { InstitutionalContentsScopeComponent } from '../institutional-evaluations/institutional-contents-scope.component';
import { InstitutionalWhiteboardsScopeComponent } from '../institutional-evaluations/institutional-whiteboards-scope.component';
import { ContentChoice } from '../institutional-evaluations/content-api';
import { TeacherScopeEvents } from '../../core/services/teacher-scope-events.service';
import { TeacherClassRosterComponent } from './teacher-class-roster.component';
import { PeriodicTableComponent } from '../periodic-table/periodic-table.component';
import { CompoundsComponent } from '../compounds/compounds.component';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { UserManagementService } from '../../core/services/user-management.service';
import { SidebarComponent, SidebarNavItem } from '../../shared/components/sidebar/sidebar.component';
import { INSTITUTIONAL_TEACHER_ROUTES, TEACHER_NAV_ITEMS } from '../../shared/components/sidebar/teacher-nav';
import { AuthResponse } from '../../shared/models';
import { buildInitials, firstNameAndLastName } from '../../shared/utils/display-format.util';

interface MetricCard {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly icon: string;
}

interface ShortcutCard {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly icon: string;
  readonly tone: 'mint' | 'blue' | 'green' | 'amber';
  readonly cta: string;
  /** Ruta a la que navega el acceso rápido. Si no se define, el card no navega. */
  readonly route?: string;
}

@Component({
  selector: 'app-teacher-dashboard',
  standalone: true,
  imports: [SidebarComponent, InstitutionalTeacherComponent, InstitutionalTeacherResultsComponent, InstitutionalContentsScopeComponent,
    InstitutionalWhiteboardsScopeComponent, TeacherClassRosterComponent, PeriodicTableComponent, CompoundsComponent,
    InstitutionContextSelectorComponent],
  styleUrls: ['./teacher-dashboard.component.scss'],
  template: `
    <div class="layout" [class.layout--institutional]="institutional">
      <app-sidebar
        [navItems]="navItems()"
        [userName]="userName()"
        [userRole]="userRole"
        [userInitials]="userInitials()"
        [accountActions]="institutional"
        (onLogout)="handleLogout()" (onLogoutAll)="handleLogout(true)"
      />

      <main class="main">
        @if (institutional) { <app-institution-context-selector /> }
        @if (section === 'periodic-table') {
          <app-periodic-table [embedded]="true" />
        } @else if (section === 'compounds') {
          <app-compounds [embedded]="true" />
        } @else if (section && institutional) {
          @for (view of scopedView(); track view.key) {
            @let group = view.scope;
            <section class="course-module">
              @switch (section) {
                @case ('students') { <app-teacher-class-roster [scope]="group" /> }
                @case ('passwords') { <app-teacher-class-roster [scope]="group" [resetPasswords]="true" /> }
                @case ('contents') {
                  @defer { <app-institutional-contents-scope [scope]="contentScope(group)" [teacher]="true" /> }
                }
                @case ('boards') {
                  @defer { <app-institutional-whiteboards-scope [scope]="group" [teacher]="true" /> }
                }
                @case ('evaluations') {
                  @defer { <app-institutional-teacher [scope]="group" /> }
                }
                @case ('results') {
                  @defer { <app-institutional-teacher-results [scope]="group" /> }
                }
              }
            </section>
          }
        } @else {
        <header class="main__header">
          <div>
            <h1 class="main__title">
              Hola, profesor(a) {{ firstName() }} <span class="main__wave">👋</span>
            </h1>
            <p class="main__subtitle">
              @if (institutional && scope(); as current) { Aquí tienes el resumen de {{ current.className }} · {{ current.institutionName }}. }
              @else { Aquí tienes el resumen de tu clase. }
            </p>
          </div>
          <div class="role-chip">
            <span class="role-chip__dot"></span>
            Docente
          </div>
        </header>

        <section class="metrics-grid">
          @if (metricError()) { <p role="alert">{{ metricError() }}</p> }
          @for (m of metrics(); track m.id) {
            <div class="metric">
              <div class="metric__icon">
                <span class="material-icons">{{ m.icon }}</span>
              </div>
              <div class="metric__body">
                <div class="metric__label">{{ m.label }}</div>
                <div class="metric__value">{{ m.value }}</div>
              </div>
            </div>
          }
        </section>

        <section class="shortcuts">
          <div class="shortcuts__header">Accesos rápidos</div>
          <div class="shortcuts-grid">
            @for (s of visibleShortcuts(); track s.id) {
              <article
                class="card"
                [attr.data-tone]="s.tone"
                [attr.role]="s.route ? 'button' : null"
                [attr.tabindex]="s.route ? 0 : null"
                (click)="onShortcut(s)"
                (keydown.enter)="onShortcut(s)"
              >
                <div class="card__icon" [attr.data-tone]="s.tone">
                  <span class="material-icons">{{ s.icon }}</span>
                </div>
                <h3 class="card__title">{{ s.title }}</h3>
                <p class="card__desc">{{ s.description }}</p>
                <div class="card__cta">
                  {{ s.cta }}
                  <span class="material-icons card__cta-arrow">arrow_forward</span>
                </div>
              </article>
            }
          </div>
        </section>
        }
      </main>
    </div>
  `,
})
export class TeacherDashboardComponent {
  private readonly authService = inject(AuthService);
  private readonly userManagementService = inject(UserManagementService);
  private readonly router = inject(Router);

  private readonly catalog = inject(InstitutionalCatalogApi);
  private readonly context = inject(InstitutionContextService);
  private readonly events = inject(TeacherScopeEvents);
  private readonly destroyRef = inject(DestroyRef);
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  readonly section = inject(ActivatedRoute).snapshot.data['teacherSection'] as string | undefined;
  readonly institutional = !!this.authService.currentUser()?.institutionalInstallation;
  readonly scope = this.context.section;
  /** Una sola vista por colegio, sección y generación: al cambiar de contexto la anterior se destruye entera. */
  readonly scopedView = computed(() => {
    const scope = this.scope();
    return scope ? [{ scope, key: `${scope.institutionId}:${scope.classId}:${this.context.generation()}` }] : [];
  });
  readonly metricError = signal('');
  readonly navItems = computed<readonly SidebarNavItem[]>(() => {
    if (!this.institutional) return TEACHER_NAV_ITEMS;
    return TEACHER_NAV_ITEMS.map(item => ({
      ...item, route: INSTITUTIONAL_TEACHER_ROUTES[item.route] ?? item.route,
      disabled: item.route.startsWith('/teacher/') && !this.scope(),
    }));
  });
  readonly visibleShortcuts = computed(() => !this.institutional ? this.shortcuts :
    this.shortcuts.filter(item => !!this.scope() || item.id === 'compounds')
      .map(item => ({ ...item, route: item.route && (INSTITUTIONAL_TEACHER_ROUTES[item.route] ?? item.route) })));


  readonly userRole = 'Docente';

  private readonly storedUser = signal<AuthResponse | null>(this.readStoredUser());

  readonly userName = computed<string>(() =>
    firstNameAndLastName(this.storedUser(), this.storedUser()?.username ?? 'Docente')
  );

  readonly firstName = computed<string>(() => firstNameAndLastName(this.storedUser(), 'Docente'));

  readonly userInitials = computed<string>(() => buildInitials(this.userName()));

  private readonly classSummary = signal<ClassSummary | null>(null);
  /** Intentos enviados que esperan revisión docente en la sección (null si el servidor no ofrece el resumen). */
  private readonly pendingReview = signal<number | null>(null);
  private readonly studentCount = signal<number | null>(null);

  readonly metrics = computed<MetricCard[]>(() => {
    const summary = this.classSummary();
    const count = summary?.students ?? this.studentCount();
    if (count === null) return [];
    const students = { id: 'students', label: 'Estudiantes matriculados', value: count, icon: 'group' };
    const pending = this.pendingReview();
    return summary ? [
      students,
      { id: 'created', label: 'Evaluaciones creadas', value: summary.createdEvaluations, icon: 'grading' },
      { id: 'active', label: 'Evaluaciones abiertas', value: summary.openEvaluations, icon: 'pending_actions' },
      ...(pending === null ? [] : [{ id: 'review', label: 'Intentos por revisar', value: pending, icon: 'rate_review' }]),
    ] : [students];
  });

  readonly shortcuts: readonly ShortcutCard[] = [
    {
      id: 'students',
      title: 'Mis estudiantes',
      description: 'Registra y gestiona tus estudiantes.',
      icon: 'group',
      tone: 'mint',
      cta: 'Ir a estudiantes',
      route: '/teacher/students',
    },
    {
      id: 'concepts',
      title: 'Gestionar contenidos',
      description: 'Crea y asigna contenidos conceptuales.',
      icon: 'library_books',
      tone: 'green',
      cta: 'Gestionar contenidos',
      route: '/teacher/concepts',
    },
    {
      id: 'evaluations',
      title: 'Gestionar evaluaciones',
      description: 'Crea, publica y asigna evaluaciones.',
      icon: 'grading',
      tone: 'blue',
      cta: 'Gestionar evaluaciones',
      route: '/teacher/evaluations',
    },
    {
      id: 'results',
      title: 'Ver resultados',
      description: 'Revisa el desempeño de tus estudiantes.',
      icon: 'bar_chart',
      tone: 'green',
      cta: 'Ver resultados',
      route: '/teacher/results',
    },
    {
      id: 'whiteboards',
      title: 'Pizarra interactiva',
      description: 'Dibuja y explica conceptos en vivo con tu clase.',
      icon: 'draw',
      tone: 'blue',
      cta: 'Abrir pizarra',
      route: '/teacher/whiteboards',
    },
    {
      id: 'compounds',
      title: 'Formación de compuestos',
      description: 'Forma y explica compuestos químicos en clase.',
      icon: 'biotech',
      tone: 'mint',
      cta: 'Abrir módulo',
      route: '/compounds',
    },
    {
      id: 'passwords',
      title: 'Restablecer contraseñas',
      description: 'Genera contraseñas temporales.',
      icon: 'lock_reset',
      tone: 'amber',
      cta: 'Gestionar contraseñas',
      route: '/teacher/passwords',
    },
  ];

  constructor() {
    if (!this.institutional) {
      this.loadStudentCount();
      return;
    }
    const userId = this.authService.currentUser()?.userId;
    this.context.start({
      role: 'teacher',
      storageKey: `chemicallab.context.teacher.${userId}`,
      legacyKeys: [`chemicallab.teacher.section.${userId}`],
      schools: teacherSchoolStates(this.catalog),
    });
    const release = this.context.registerLeaveGuard(() => this.canLeaveSection());
    this.destroyRef.onDestroy(release);
    toObservable(this.scope).pipe(
      distinctUntilChanged((a, b) => a?.institutionId === b?.institutionId && a?.classId === b?.classId),
      tap(() => { this.classSummary.set(null); this.pendingReview.set(null); this.metricError.set(''); }),
      switchMap(scope => scope && !this.section ? forkJoin({
        summary: this.catalog.rosterSummary(scope),
        pending: this.catalog.resultsOverview(scope).pipe(
          map(page => page.items.reduce((total, row) => total + row.pendingReview, 0)),
          catchError(() => of(null)),
        ),
      }).pipe(
        this.context.current(),
        catchError(() => { this.metricError.set('No se pudo cargar el resumen de la sección.'); return EMPTY; }),
      ) : EMPTY),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({ summary, pending }) => {
      this.classSummary.set(summary);
      this.pendingReview.set(pending);
    });
    this.events.permissionsChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(key => {
      const scope = this.scope();
      if (scope && key === `${scope.institutionId}:${scope.classId}`) this.context.refresh();
    });
  }

  onShortcut(shortcut: ShortcutCard): void {
    if (shortcut.route) {
      void this.router.navigateByUrl(shortcut.route);
    }
  }

  handleLogout(all = false): void {
    this.context.stop();
    this.authService.logout(all);
    void this.router.navigateByUrl('/auth/login');
  }

  @HostListener('window:focus')
  onFocus(): void {
    if (this.institutional) this.context.refresh();
  }

  canLeaveSection(): boolean {
    if (!this.authService.isAuthenticated()) return true;
    const workspace = this.element.nativeElement.querySelector('.course-module');
    const changes = workspace?.querySelector(
      'form.ng-dirty, [data-unsaved="true"], app-teacher-whiteboard-editor, app-teacher-class-roster code',
    );
    const pendingFile = Array.from(workspace?.querySelectorAll<HTMLInputElement>('input[type=file]') ?? [])
      .some(input => !!input.files?.length);
    return (!changes && !pendingFile) || globalThis.confirm('¿Quieres salir de la sección? Guarda primero los cambios que quieras conservar.');
  }

  contentScope(scope: ClassChoice): ContentChoice { return { ...scope, canCreate: scope.teacher }; }

  private loadStudentCount(): void {
    const teacherUserId = this.authService.currentUser()?.userId;
    if (teacherUserId === undefined) return;
    this.userManagementService.studentSummary(teacherUserId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: students => this.studentCount.set(students.total),
      error: () => this.metricError.set('No se pudo cargar el número de estudiantes.'),
    });
  }

  private readStoredUser(): AuthResponse | null {
    if (typeof sessionStorage === 'undefined') {
      return null;
    }
    const raw = sessionStorage.getItem('auth_user');
    if (raw === null) {
      return null;
    }
    try {
      return JSON.parse(raw) as AuthResponse;
    } catch {
      return null;
    }
  }
}

