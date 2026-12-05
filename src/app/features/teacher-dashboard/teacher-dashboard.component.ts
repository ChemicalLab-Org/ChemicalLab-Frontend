import { Component, DestroyRef, ElementRef, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, expand, map, of, reduce, switchMap, tap } from 'rxjs';
import { ClassChoice, ClassSummary, InstitutionalCatalogApi } from '../institutional-evaluations/catalog-api';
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
    InstitutionalWhiteboardsScopeComponent, TeacherClassRosterComponent, PeriodicTableComponent, CompoundsComponent],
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
        @if (institutional) {
          <header class="class-context" aria-label="Colegio y sección">
            @if (schoolName(); as school) {
              <div class="context-field"><span>Colegio</span><strong>{{ school }}</strong></div>
            }
            @if (classes().length > 1) {
              <label class="context-field">Sección
                <select class="select" #selectedClass (change)="selectFromControl(selectedClass)">
                  @if (!scope()) { <option value="" selected disabled>Selecciona una sección</option> }
                  @for (item of classes(); track item.classId) {
                    <option [value]="item.classId" [selected]="item.classId === scope()?.classId">{{ item.className }}</option>
                  }
                </select>
              </label>
            } @else if (scope(); as selected) {
              <div class="context-field"><span>Sección</span><strong>{{ selected.className }}</strong></div>
            }
            @if (loading() && !scope()) { <p class="context-message" role="status">Cargando secciones…</p> }
            @if (scopeError()) {
              <div class="context-message" role="alert">
                {{ scopeError() }}
                @if (canRetry()) { <button class="btn btn-secondary btn-sm" type="button" (click)="refresh()">Reintentar</button> }
              </div>
            }
            @if (revoked()) { <p class="context-message alert alert-warning" role="alert">{{ revoked() }}</p> }
            @if (!loading() && !scopeError() && !classes().length) {
              <p class="context-message">Todavía no tienes secciones asignadas. Solicita una asignación a la administración de tu colegio.</p>
            }
          </header>
        }
        @if (section === 'periodic-table') {
          <app-periodic-table [embedded]="true" />
        } @else if (section === 'compounds') {
          <app-compounds [embedded]="true" />
        } @else if (section && institutional) {
          @for (group of scopedView(); track group.institutionId + ':' + group.classId) {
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
            <p class="main__subtitle">Aquí tienes el resumen de tu clase.</p>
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
  private readonly events = inject(TeacherScopeEvents);
  private readonly destroyRef = inject(DestroyRef);
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly choose = new Subject<ClassChoice | null>();
  readonly section = inject(ActivatedRoute).snapshot.data['teacherSection'] as string | undefined;
  readonly institutional = !!this.authService.currentUser()?.institutionalInstallation;
  readonly scope = signal<ClassChoice | null>(null);
  readonly scopedView = computed(() => this.scope() ? [this.scope()!] : []);
  readonly classes = signal<ClassChoice[]>([]);
  readonly scopeError = signal('');
  readonly schoolName = signal('');
  readonly canRetry = signal(false);
  readonly revoked = signal('');
  readonly loading = signal(false);
  private checkAgain = false;
  readonly metricError = signal('');
  private readonly routes = INSTITUTIONAL_TEACHER_ROUTES;
  readonly navItems = computed<readonly SidebarNavItem[]>(() => {
    if (!this.institutional) return TEACHER_NAV_ITEMS;
    return TEACHER_NAV_ITEMS.map(item => ({
      ...item, route: this.routes[item.route] ?? item.route,
      disabled: item.route.startsWith('/teacher/') && !this.scope(),
    }));
  });
  readonly visibleShortcuts = computed(() => !this.institutional ? this.shortcuts :
    this.shortcuts.filter(item => !!this.scope() || item.id === 'compounds')
      .map(item => ({ ...item, route: item.route && (this.routes[item.route] ?? item.route) })));


  readonly userRole = 'Docente';

  private readonly storedUser = signal<AuthResponse | null>(this.readStoredUser());

  readonly userName = computed<string>(() =>
    firstNameAndLastName(this.storedUser(), this.storedUser()?.username ?? 'Docente')
  );

  readonly firstName = computed<string>(() => firstNameAndLastName(this.storedUser(), 'Docente'));

  readonly userInitials = computed<string>(() => buildInitials(this.userName()));

  private readonly classSummary = signal<ClassSummary | null>(null);
  private readonly studentCount = signal<number | null>(null);

  readonly metrics = computed<MetricCard[]>(() => {
    const summary = this.classSummary();
    const count = summary?.students ?? this.studentCount();
    if (count === null) return [];
    const students = { id: 'students', label: 'Estudiantes matriculados', value: count, icon: 'group' };
    return summary ? [
      students,
      { id: 'created', label: 'Evaluaciones creadas', value: summary.createdEvaluations, icon: 'grading' },
      { id: 'active', label: 'Evaluaciones abiertas', value: summary.openEvaluations, icon: 'pending_actions' },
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
    this.choose.pipe(tap(() => { this.classSummary.set(null); this.metricError.set(''); }),
      switchMap(scope => scope && !this.section ? this.catalog.rosterSummary(scope).pipe(
        catchError(() => { this.metricError.set('No se pudo cargar el resumen de la sección.'); return EMPTY; }),
      ) : EMPTY), takeUntilDestroyed(this.destroyRef)).subscribe(summary => this.classSummary.set(summary));
    this.events.permissionsChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(key => {
      const scope = this.scope();
      if (scope && key === this.scopeKey(scope)) this.refresh(true);
    });
    this.refresh();
  }

  onShortcut(shortcut: ShortcutCard): void {
    if (shortcut.route) {
      void this.router.navigateByUrl(shortcut.route);
    }
  }

  handleLogout(all = false): void {
    this.authService.logout(all);
    void this.router.navigateByUrl('/auth/login');
  }

  private get preference(): string { return `chemicallab.teacher.section.${this.authService.currentUser()?.userId}`; }

  @HostListener('window:focus')
  onFocus(): void {
    if (this.institutional) this.refresh();
  }

  refresh(permissionChanged = false): void {
    if (this.loading()) {
      this.checkAgain ||= permissionChanged;
      return;
    }
    this.scopeError.set('');
    this.canRetry.set(false);
    this.loading.set(true);
    this.catalog.teacherSchools().pipe(
      switchMap(roles => {
        const choices = roles.teacherSchools > 1 ? of([] as ClassChoice[]) : this.catalog.choices().pipe(
          expand(page => page.nextAfter === null ? EMPTY : this.catalog.choices(page.nextAfter)),
          reduce((items, page) => items.concat(page.items.filter(item => item.teacher)), [] as ClassChoice[]),
        );
        return choices.pipe(map(items => ({ roles, items })));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: ({ roles, items }) => {
        if (roles.teacherSchools > 1 || new Set(items.map(item => item.institutionId)).size > 1) {
          this.applyChoices([], '');
          this.scopeError.set('Esta cuenta tiene asignaciones en más de un colegio. Consulta con administración para revisar el acceso.');
        } else {
          this.applyChoices(items, roles.teacherSchoolName ?? items[0]?.institutionName ?? '');
        }
        this.finishRefresh();
      },
      error: () => {
        this.scopeError.set('No se pudieron consultar tus secciones. Inténtalo de nuevo.');
        this.canRetry.set(true);
        this.finishRefresh();
      },
    });
  }

  private finishRefresh(): void {
    this.loading.set(false);
    if (this.checkAgain) {
      this.checkAgain = false;
      this.refresh();
    }
  }

  private applyChoices(choices: ClassChoice[], school: string): void {
    this.schoolName.set(school);
    this.classes.set(choices);
    const current = this.scope();
    const remembered = localStorage.getItem(this.preference);
    const selected = choices.find(item => this.scopeKey(item) === (current ? this.scopeKey(current) : remembered));
    if (current && !selected) {
      this.revoked.set(`Ya no tienes acceso a ${current.className}. Se retiró su contenido.`);
      localStorage.removeItem(this.preference);
    }
    this.setScope(selected ?? (choices.length === 1 || !this.revoked() ? choices[0] : null) ?? null);
  }

  selectFromControl(control: HTMLSelectElement): void {
    const target = this.classes().find(item => item.classId === Number(control.value));
    if (!target || target.classId === this.scope()?.classId) return;
    if (!this.canLeaveSection()) {
      control.value = String(this.scope()?.classId ?? '');
      return;
    }
    this.revoked.set('');
    this.setScope(target);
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

  private setScope(scope: ClassChoice | null): void {
    const previous = this.scope();
    this.scope.set(scope);
    if (previous && scope && this.scopeKey(previous) === this.scopeKey(scope)) return;
    if (scope) localStorage.setItem(this.preference, this.scopeKey(scope));
    this.choose.next(scope);
  }

  private scopeKey(scope: ClassChoice): string { return `${scope.institutionId}:${scope.classId}`; }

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

