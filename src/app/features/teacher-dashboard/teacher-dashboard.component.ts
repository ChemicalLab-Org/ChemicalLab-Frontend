import { Component, DestroyRef, ElementRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, expand, reduce, switchMap, tap } from 'rxjs';
import { ClassChoice, ClassSummary, InstitutionalCatalogApi } from '../institutional-evaluations/catalog-api';
import { InstitutionalTeacherComponent } from '../institutional-evaluations/institutional-teacher.component';
import { InstitutionalContentsScopeComponent } from '../institutional-evaluations/institutional-contents-scope.component';
import { InstitutionalWhiteboardsScopeComponent } from '../institutional-evaluations/institutional-whiteboards-scope.component';
import { ContentChoice, InstitutionalContentApi } from '../institutional-evaluations/content-api';
import { TeacherClassRosterComponent } from './teacher-class-roster.component';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { UserManagementService } from '../../core/services/user-management.service';
import { SidebarComponent, SidebarNavItem } from '../../shared/components/sidebar/sidebar.component';
import { TEACHER_NAV_ITEMS } from '../../shared/components/sidebar/teacher-nav';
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
  imports: [SidebarComponent, InstitutionalTeacherComponent, InstitutionalContentsScopeComponent,
    InstitutionalWhiteboardsScopeComponent, TeacherClassRosterComponent],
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
          <div class="class-context">
            @if (scope(); as selected) { <p>{{ selected.institutionName }}</p> }
            @if (classes().length > 1) {
              <label>Sección
                <select #selectedClass (change)="selectFromControl(selectedClass)">
                  @for (item of classes(); track item.classId) {
                    <option [value]="item.classId" [selected]="item.classId === scope()?.classId">{{ item.className }}</option>
                  }
                </select>
              </label>
            } @else if (scope(); as selected) { <p>{{ selected.className }}</p> }
            @if (loading()) { <p role="status">Cargando secciones…</p> }
            @if (scopeError()) {
              <p role="alert">{{ scopeError() }}</p>
            }
            @if (!loading()) {
              <button type="button" (click)="refresh()">Actualizar secciones</button>
            }
            @if (!loading() && !scopeError() && !scope()) {
              <p>Todavía no tienes secciones asignadas. Consulta con la administración de tu colegio.</p>
            }
          </div>
        }
        @if (section && institutional) {
          @for (group of scopedView(); track group.institutionId + ':' + group.classId) {
            <section class="course-module">
              @switch (section) {
                @case ('students') { <app-teacher-class-roster [scope]="group" /> }
                @case ('contents') {
                  @defer { <app-institutional-contents-scope [scope]="contentScope(group)" [teacher]="true" /> }
                }
                @case ('boards') {
                  @defer { <app-institutional-whiteboards-scope [scope]="group" [teacher]="true" /> }
                }
                @default {
                  @defer {
                    <app-institutional-teacher [scope]="group" [initialTab]="section === 'results' ? 'attempts' : 'revisions'" />
                  }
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

  private readonly contents = inject(InstitutionalContentApi);
  private readonly catalog = inject(InstitutionalCatalogApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly choose = new Subject<ClassChoice | null>();
  readonly section = inject(ActivatedRoute).snapshot.data['teacherSection'] as string | undefined;
  readonly institutional = !!this.authService.currentUser()?.institutionalInstallation;
  readonly scope = signal<ClassChoice | null>(null);
  readonly scopedView = computed(() => this.scope() ? [this.scope()!] : []);
  readonly classes = signal<ClassChoice[]>([]);
  readonly scopeError = signal('');
  readonly loading = signal(false);
  readonly metricError = signal('');
  private readonly routes: Record<string, string> = {
    '/teacher/students': '/docencia/estudiantes', '/teacher/concepts': '/docencia/contenidos',
    '/teacher/evaluations': '/docencia/evaluaciones', '/teacher/results': '/docencia/resultados',
    '/teacher/whiteboards': '/docencia/pizarras',
  };
  readonly navItems = computed<readonly SidebarNavItem[]>(() => {
    if (!this.institutional) return TEACHER_NAV_ITEMS;
    return TEACHER_NAV_ITEMS.filter(item => item.route !== '/teacher/passwords').map(item => ({
      ...item, route: this.routes[item.route] ?? item.route,
      label: item.route === '/teacher/concepts' ? 'Contenidos' : item.route === '/teacher/whiteboards' ? 'Pizarras' : item.label,
      disabled: !!this.routes[item.route] && !this.scope(),
    }));
  });
  readonly visibleShortcuts = computed(() => !this.institutional ? this.shortcuts :
    this.shortcuts.filter(item => item.id !== 'passwords' && (!!this.scope() || item.id === 'compounds'))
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

  refresh(): void {
    if (this.loading() || !this.canLeaveSection()) return;
    this.setScope(null);
    this.classes.set([]);
    this.scopeError.set('');
    this.loading.set(true);
    const choicesFor = (after = 0) => this.section === 'contents' ? this.contents.choices(after) : this.catalog.choices(after);
    this.catalog.teacherSchools().pipe(
      switchMap(({ teacherSchools }) => {
        if (teacherSchools > 1) {
          this.loading.set(false);
          this.scopeError.set('Esta cuenta tiene asignaciones en más de un colegio. Consulta con administración para revisar el acceso.');
          return EMPTY;
        }
        return choicesFor().pipe(
          expand(page => page.nextAfter === null ? EMPTY : choicesFor(page.nextAfter)),
          reduce((items, page) => items.concat(page.items.filter(item => item.teacher)), [] as ClassChoice[]),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: choices => {
        this.loading.set(false);
        const institutions = new Set(choices.map(item => item.institutionId));
        if (institutions.size > 1) {
          this.scopeError.set('Esta cuenta tiene asignaciones en más de un colegio. Consulta con administración para revisar el acceso.');
          return;
        }
        this.classes.set(choices);
        const remembered = localStorage.getItem(this.preference);
        this.setScope(choices.find(item => `${item.institutionId}:${item.classId}` === remembered) ?? choices[0] ?? null);
      },
      error: () => {
        this.loading.set(false);
        this.scopeError.set('No se pudieron consultar tus secciones. Inténtalo de nuevo.');
      },
    });
  }

  selectFromControl(control: HTMLSelectElement): void {
    const target = this.classes().find(item => item.classId === Number(control.value));
    if (!target || target.classId === this.scope()?.classId) return;
    if (!this.canLeaveSection()) {
      control.value = String(this.scope()?.classId ?? '');
      return;
    }
    this.setScope(target);
  }

  canLeaveSection(): boolean {
    if (!this.authService.isAuthenticated()) return true;
    const workspace = this.element.nativeElement.querySelector('.course-module');
    const changes = workspace?.querySelector('form.ng-dirty, app-teacher-whiteboard-editor, app-teacher-class-roster code');
    const pendingFile = Array.from(workspace?.querySelectorAll<HTMLInputElement>('input[type=file]') ?? [])
      .some(input => !!input.files?.length);
    return (!changes && !pendingFile) || globalThis.confirm('¿Quieres salir de la sección? Guarda primero los cambios que quieras conservar.');
  }

  contentScope(scope: ClassChoice): ContentChoice { return scope as ContentChoice; }

  private setScope(scope: ClassChoice | null): void {
    this.scope.set(scope);
    if (scope) localStorage.setItem(this.preference, `${scope.institutionId}:${scope.classId}`);
    this.choose.next(scope);
  }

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

