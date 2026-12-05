import { TeacherScopeComponent } from '../../../shared/components/teacher-scope/teacher-scope.component';
import { TeacherScopeService, sectionGroup } from '../../../core/services/teacher-scope.service';
import { groupLabel } from '../../../shared/pipes/grade-label.pipe';
import { WhiteboardViewContext, activeSectionBoardContext } from '../../../core/services/whiteboard-view-context';
import { PaginationComponent } from '../../../shared/components/pagination/pagination.component';
import { Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { TeacherWhiteboardService } from '../../../core/services/teacher-whiteboard.service';
import { UserManagementService } from '../../../core/services/user-management.service';
import {
  SidebarComponent,
  SidebarNavItem,
} from '../../../shared/components/sidebar/sidebar.component';
import { TEACHER_NAV_ITEMS } from '../../../shared/components/sidebar/teacher-nav';
import {
  ApiError,
  WhiteboardSessionCreateRequest,
  WhiteboardSessionResponse,
  WhiteboardSessionStatus,
} from '../../../shared/models';
import {
  WHITEBOARD_TITLE_PATTERN,
  normalizeWhiteboardTitle,
  sanitizeWhiteboardTitleInput,
} from '../../../shared/utils/institutional-input.util';

/**
 * Sección real del docente (grado + sección) derivada de sus estudiantes registrados. La clave
 * `key` («grado|sección») identifica la opción en el formulario; `label` es el texto visible («3° A»).
 * Se reutiliza el mismo enfoque que la asignación de evaluaciones para no permitir crear sesiones en
 * secciones donde el docente no tiene alumnos.
 */
interface SectionOption {
  readonly key: string;
  readonly grade: string;
  readonly section: string;
  readonly label: string;
}

@Component({
  selector: 'app-teacher-whiteboards',
  standalone: true,
  imports: [PaginationComponent,ReactiveFormsModule, SidebarComponent, TeacherScopeComponent],
  providers: [{ provide: WhiteboardViewContext, useFactory: activeSectionBoardContext }, TeacherWhiteboardService],
  styleUrls: ['./teacher-whiteboards.component.scss'],
  template: `
    <div class="layout">
      <app-sidebar
        [navItems]="navItems"
        [userName]="userName()"
        [userRole]="userRole"
        [userInitials]="userInitials()"
        (onLogout)="handleLogout()"
      />

      <main class="main">
        <app-teacher-scope (changed)="reloadScope()" />
        <header class="page-header">
          <div>
            <h1 class="page-title">Pizarra interactiva</h1>
            <p class="page-description">
              Crea sesiones en vivo, dibuja y explica conceptos químicos con tu clase.
            </p>
          </div>
          <button type="button" class="btn btn-primary" (click)="openCreate()">
            <span class="material-icons">add</span>
            Crear sesión
          </button>
        </header>

        @if (successMessage()) {
          <div class="alert alert-success page-alert">
            <span class="material-icons">check_circle</span>
            {{ successMessage() }}
          </div>
        }

        <app-pagination [page]="page()" [totalPages]="totalPages()" [total]="total()" [loading]="loading()" (pageChange)="changePage($event)" />
        @if (loading()) {
          <div class="loading-state">
            <div class="loading-state__spinner"></div>
            <div class="loading-state__label">Cargando sesiones…</div>
          </div>
        } @else if (error()) {
          <div class="error-state">
            <div class="error-state__icon"><span class="material-icons">error_outline</span></div>
            <h2 class="error-state__title">No se pudieron cargar las sesiones</h2>
            <p class="error-state__desc">{{ error() }}</p>
            <button type="button" class="btn btn-secondary" (click)="loadSessions()">Reintentar</button>
          </div>
        } @else if (sessions().length === 0) {
          <div class="empty-state">
            <div class="empty-state__icon"><span class="material-icons">draw</span></div>
            <h2 class="empty-state__title">Aún no tienes sesiones de pizarra</h2>
            <p class="empty-state__desc">
              Crea tu primera sesión para empezar a dibujar en vivo con tu grado y sección.
            </p>
            <button type="button" class="btn btn-primary" (click)="openCreate()">
              <span class="material-icons">add</span>
              Crear sesión
            </button>
          </div>
        } @else {
          <section class="section-grid">
            @for (s of sessions(); track s.id) {
              <article
                class="card session-card"
                [class.session-card--active]="s.status === 'ACTIVE'"
                [class.session-card--paused]="s.status === 'PAUSED'"
                [class.session-card--closed]="s.status === 'CLOSED'"
              >
                <div class="session-card__top">
                  <h3 class="session-card__name">{{ s.name }}</h3>
                  <span class="badge" [class]="statusBadgeClass(s.status)">
                    <span class="status-dot"></span>{{ statusLabel(s.status) }}
                  </span>
                </div>

                @if (s.description) {
                  <p class="session-card__desc">{{ s.description }}</p>
                }

                <div class="session-card__meta">
                  <span class="meta-chip">
                    <span class="material-icons">school</span>{{ boardGroup(s) }}
                  </span>
                  <span class="meta-chip">
                    <span class="material-icons">group</span>{{ s.participantCount }}
                  </span>
                </div>

                <dl class="session-card__dates">
                  <div>
                    <dt>Creada</dt>
                    <dd>{{ formatDate(s.createdAt) }}</dd>
                  </div>
                  @if (s.status === 'CLOSED' && s.closedAt) {
                    <div>
                      <dt>Finalizada</dt>
                      <dd>{{ formatDate(s.closedAt) }}</dd>
                    </div>
                  }
                </dl>

                <div class="session-card__actions">
                  @if (s.status === 'CLOSED') {
                    <button type="button" class="btn btn-secondary btn-sm" title="Ver registro de la sesión" (click)="openSession(s)">
                      <span class="material-icons">history</span>
                      Ver registro
                    </button>
                  } @else {
                    <button type="button" class="btn btn-primary btn-sm" title="Entrar a la sesión" (click)="openSession(s)">
                      <span class="material-icons">login</span>
                      Entrar
                    </button>
                    @if (s.status === 'ACTIVE') {
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        [disabled]="actionBusyId() === s.id"
                        title="Pausar sesión"
                        (click)="pause(s)"
                      >
                        <span class="material-icons">pause</span>
                        Pausar
                      </button>
                    } @else {
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        [disabled]="actionBusyId() === s.id"
                        title="Reanudar sesión"
                        (click)="resume(s)"
                      >
                        <span class="material-icons">play_arrow</span>
                        Reanudar
                      </button>
                    }
                  }
                </div>
              </article>
            }
          </section>
        }
      </main>
    </div>

    @if (formOpen()) {
      <div class="modal-overlay" (click)="closeForm()">
        <div class="modal modal--form" (click)="$event.stopPropagation()">
          <header class="modal__header">
            <h2 class="modal__title">Crear sesión de pizarra</h2>
            <button type="button" class="modal__close" aria-label="Cerrar" (click)="closeForm()">
              <span class="material-icons">close</span>
            </button>
          </header>

          <form [formGroup]="form" (ngSubmit)="submit()" class="modal__body">
            <div class="form-group form-group--full">
              <label class="form-label" for="wb-name">Nombre de la sesión</label>
              <input
                id="wb-name"
                class="input"
                formControlName="name"
                placeholder="ej. Enlace iónico 3 B"
                maxlength="150"
                (input)="onTitleInput($event)"
                [class.input-error]="isInvalid('name')"
              />
              @if (isInvalid('name')) {
                <span class="form-error">Usa solo letras, números y espacios (máx. 150).</span>
              }
            </div>

            @if (institutional) {
              <p class="form-hint">Sección: {{ scope.currentName() || '—' }}</p>
            } @else {
            <div class="form-group form-group--full">
              <label class="form-label" for="wb-section">Sección</label>
              <select
                id="wb-section"
                class="select"
                formControlName="sectionKey"
                [attr.disabled]="sectionOptions().length === 0 ? '' : null"
                [class.input-error]="isInvalid('sectionKey')"
              >
                @for (option of sectionOptions(); track option.key) {
                  <option [value]="option.key">{{ option.label }}</option>
                }
              </select>
              @if (sectionOptions().length === 0) {
                <span class="form-hint">
                  Aún no tienes secciones con estudiantes registrados. Registra estudiantes para poder
                  crear una sesión.
                </span>
              } @else {
                <span class="form-hint">Solo puedes crear sesiones para tus secciones con alumnos.</span>
              }
            </div>
            }

            <div class="form-group form-group--full">
              <label class="form-label" for="wb-desc">Descripción (opcional)</label>
              <textarea
                id="wb-desc"
                class="textarea"
                formControlName="description"
                rows="3"
                placeholder="Breve descripción de lo que explicarás en la sesión."
                [class.input-error]="isInvalid('description')"
              ></textarea>
              @if (isInvalid('description')) {
                <span class="form-error">La descripción no puede superar 1000 caracteres.</span>
              }
            </div>

            @if (formError()) {
              <div class="alert alert-danger modal__note">
                <span class="material-icons">error_outline</span>
                {{ formError() }}
              </div>
            }

            <div class="modal__actions">
              <button type="button" class="btn btn-secondary" (click)="closeForm()" [disabled]="saving()">
                Cancelar
              </button>
              <button
                type="submit"
                class="btn btn-primary"
                [disabled]="saving() || !form.controls['name'].value?.trim() || (!institutional && sectionOptions().length === 0)"
              >
                {{ saving() ? 'Creando…' : 'Crear y entrar' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
})
export class TeacherWhiteboardsComponent {
  private readonly authService = inject(AuthService);
  private readonly whiteboardService = inject(TeacherWhiteboardService);
  private readonly userManagementService = inject(UserManagementService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  readonly navItems: readonly SidebarNavItem[] = TEACHER_NAV_ITEMS;
  readonly scope = inject(TeacherScopeService);
  /** Instalación institucional: la pizarra se crea y se lista para la sección activa del selector. */
  readonly institutional = this.scope.teacherMode;
  readonly userRole = 'Docente';

  /** Secciones reales del docente (derivadas de sus estudiantes), fuente del selector de creación. */
  private readonly studentSectionOptions = signal<SectionOption[]>([]);
  readonly sectionOptions = computed<SectionOption[]>(() => this.studentSectionOptions());

  readonly sessions = signal<WhiteboardSessionResponse[]>([]);
  readonly loading = signal<boolean>(false);
  readonly page=signal(0);readonly totalPages=signal(0);readonly total=signal(0);
  private requestVersion=0;
  readonly error = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  readonly actionBusyId = signal<number | null>(null);

  readonly formOpen = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly formError = signal<string | null>(null);

  readonly form: FormGroup = this.fb.group({
    name: [
      '',
      [
        Validators.required,
        Validators.maxLength(150),
        Validators.pattern(WHITEBOARD_TITLE_PATTERN),
      ],
    ],
    sectionKey: ['', [Validators.required]],
    description: ['', [Validators.maxLength(1000)]],
  });

  private readonly currentUser = this.authService.currentUser;
  readonly userName = computed<string>(() => this.currentUser()?.username ?? 'Docente');
  readonly userInitials = computed<string>(() => buildInitials(this.userName()));

  constructor() {
    this.loadSessions();
    if (!this.institutional) this.loadSectionOptions();
  }

  /** Grado y sección de la pizarra; en la instalación institucional, los de la sección activa ("2.º · A"). */
  boardGroup(board: { grade: string; section: string }): string {
    const active = this.institutional ? this.scope.current() : null;
    const group = active ? sectionGroup(active) : board;
    return groupLabel(group.grade, group.section, ' · ');
  }

  /** Carga las secciones reales del docente desde sus estudiantes registrados (dedup + orden). */
  private loadSectionOptions(): void {
    const teacherId = this.currentUser()?.userId ?? null;
    if (teacherId === null) {
      return;
    }
    this.userManagementService.studentSummary(teacherId).subscribe({
      next: (students) => this.studentSectionOptions.set(buildSectionOptions(students.groups)),
      error: () => this.studentSectionOptions.set([]),
    });
  }

  reloadScope(): void {
    if (!this.institutional) this.loadSectionOptions();
    this.changePage(0);
  }
  changePage(page:number):void {this.page.set(page);this.loadSessions();}
  loadSessions(): void {
    this.loading.set(true);
    this.error.set(null);
    const request=++this.requestVersion;
    this.whiteboardService.listSessions(this.page()).subscribe({
      next: (sessions) => {
        if(request!==this.requestVersion)return;
        this.sessions.set(sessions.content);this.totalPages.set(sessions.totalPages);this.total.set(sessions.totalElements);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        if(request!==this.requestVersion)return;
        this.error.set(this.extractError(err, 'Ocurrió un error al cargar las sesiones.'));
        this.loading.set(false);
      },
    });
  }

  openSession(session: WhiteboardSessionResponse): void {
    void this.router.navigate(['/teacher/whiteboards', session.id]);
  }

  pause(session: WhiteboardSessionResponse): void {
    this.actionBusyId.set(session.id);
    this.whiteboardService.pauseSession(session.id).subscribe({
      next: (updated) => this.onQuickActionDone(updated, 'Sesión pausada.'),
      error: (err: unknown) => this.onQuickActionError(err, 'No se pudo pausar la sesión.'),
    });
  }

  resume(session: WhiteboardSessionResponse): void {
    this.actionBusyId.set(session.id);
    this.whiteboardService.resumeSession(session.id).subscribe({
      next: (updated) => this.onQuickActionDone(updated, 'Sesión reanudada.'),
      error: (err: unknown) => this.onQuickActionError(err, 'No se pudo reanudar la sesión.'),
    });
  }

  openCreate(): void {
    this.formError.set(null);
    this.form.reset({
      name: '',
      sectionKey: this.institutional ? 'active' : this.sectionOptions()[0]?.key ?? '',
      description: '',
    });
    this.formOpen.set(true);
  }

  closeForm(): void {
    this.formOpen.set(false);
    this.formError.set(null);
  }

  onTitleInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const sanitized = sanitizeWhiteboardTitleInput(input.value);
    if (sanitized === input.value) {
      return;
    }
    input.value = sanitized;
    this.form.controls['name'].setValue(sanitized);
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const raw = this.form.getRawValue();
    // Solo se permite crear sesiones para una sección real del docente (con alumnos registrados).
    const active = this.institutional ? this.scope.current() : null;
    if (this.institutional && !active) {
      this.formError.set('Elige una sección en el selector de arriba para crear la sesión.');
      return;
    }
    const selected = active ? sectionGroup(active)
      : this.sectionOptions().find((option) => option.key === raw.sectionKey);
    if (!selected) {
      this.formError.set('Selecciona una de tus secciones con estudiantes registrados.');
      return;
    }

    this.saving.set(true);
    this.formError.set(null);
    const description = (raw.description ?? '').trim();
    // El backend sigue recibiendo grade y section por separado, como espera el endpoint de creación.
    const request: WhiteboardSessionCreateRequest = {
      name: normalizeWhiteboardTitle(raw.name),
      grade: selected.grade,
      section: selected.section,
      ...(description !== '' ? { description } : {}),
    };

    this.whiteboardService.createSession(request).subscribe({
      next: (session) => {
        this.saving.set(false);
        this.formOpen.set(false);
        // Preferencia: entrar directo al editor de la sesión recién creada.
        void this.router.navigate(['/teacher/whiteboards', session.id]);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.formError.set(this.extractError(err, 'No se pudo crear la sesión.'));
      },
    });
  }

  handleLogout(): void {
    this.authService.logout();
    void this.router.navigateByUrl('/auth/login');
  }

  isInvalid(controlName: string): boolean {
    const control = this.form.controls[controlName];
    return control.invalid && (control.touched || control.dirty);
  }

  statusLabel(status: WhiteboardSessionStatus): string {
    switch (status) {
      case 'ACTIVE':
        return 'Activa';
      case 'PAUSED':
        return 'Pausada';
      case 'CLOSED':
        return 'Finalizada';
    }
  }

  statusBadgeClass(status: WhiteboardSessionStatus): string {
    switch (status) {
      case 'ACTIVE':
        return 'badge-success';
      case 'PAUSED':
        return 'badge-warning';
      case 'CLOSED':
        return 'badge-neutral';
    }
  }

  formatDate(iso: string | null): string {
    if (iso === null) {
      return '—';
    }
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return '—';
    }
    return date.toLocaleString('es', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private onQuickActionDone(updated: WhiteboardSessionResponse, message: string): void {
    this.actionBusyId.set(null);
    this.sessions.update((list) => list.map((s) => (s.id === updated.id ? updated : s)));
    this.flashSuccess(message);
  }

  private onQuickActionError(err: unknown, fallback: string): void {
    this.actionBusyId.set(null);
    this.error.set(this.extractError(err, fallback));
  }

  private flashSuccess(message: string): void {
    this.successMessage.set(message);
    setTimeout(() => this.successMessage.set(null), 4000);
  }

  private extractError(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      const apiError = err.error as ApiError | null;
      if (apiError?.message) {
        return apiError.message;
      }
      if (err.status === 0) {
        return 'No se pudo conectar con el servidor.';
      }
    }
    return fallback;
  }
}

function buildInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((p) => p.length > 0);
  if (parts.length === 0) {
    return '??';
  }
  if (parts.length === 1) {
    return parts[0].substring(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/**
 * Deriva las secciones reales de una lista de estudiantes: deduplica por grado+sección, normaliza la
 * sección a mayúscula y ordena por grado ascendente y sección alfabética. Mismo criterio que la
 * asignación de evaluaciones, para no ofrecer secciones sin alumnos. Los grados provienen de
 * estudiantes reales (el backend solo admite 1° a 5°), por lo que nunca aparece 6°.
 */
function buildSectionOptions(
  students: readonly { grade: string; section: string }[]
): SectionOption[] {
  const sections = new Map<string, SectionOption>();
  for (const student of students) {
    const grade = student.grade.trim();
    const section = student.section.trim().toUpperCase();
    if (grade.length === 0 || section.length === 0) {
      continue;
    }
    const key = `${grade}|${section}`;
    sections.set(key, { key, grade, section, label: groupLabel(grade, section) });
  }
  return [...sections.values()].sort(
    (a, b) => Number(a.grade) - Number(b.grade) || a.section.localeCompare(b.section, 'es')
  );
}
