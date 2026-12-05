import { SchoolAccount, SchoolAccountFormComponent, generateTemporaryPassword } from './school-account-form.component';
import { PlatformCredentialContentComponent } from './platform-recovery.component';
import { AgreementReviewsComponent } from '../agreements/agreement-reviews.component';
import { InstitutionalSubscriptionsComponent } from '../institutional-subscriptions/institutional-subscriptions.component';
import { auditAction } from './school-history';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { PlatformDialogComponent } from './platform-dialog.component';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, Subject, finalize, takeUntil } from 'rxjs';
import { environment } from '../../../environments/environment';

import { SidebarComponent, SidebarNavItem } from '../../shared/components/sidebar/sidebar.component';
import { AuthService } from '../../core/services/auth.service';
import { buildInitials } from '../../shared/utils/display-format.util';
import { PlatformSchoolComponent } from './platform-school.component';
import { PLATFORM_NAV_ITEMS } from '../../shared/components/sidebar/platform-nav';

type View = 'summary' | 'PERIODS' | 'CLASSES' | 'MEMBERS' | 'ENROLLMENTS' | 'TEACHING' |
  'FACULTIES' | 'activity' | 'audit';
type Lookup = 'PERIODS' | 'CLASSES' | 'MEMBERS' | 'ACADEMIC_MEMBERS' | 'RESOURCES';
type Value = string | number | boolean | null;
type Row = { id: number; name?: string } & Record<string, Value | undefined>;
interface Page { items: Row[]; nextAfter: number | null }
interface Access { adopted: boolean; enabled: boolean; platform: boolean }
interface Permissions { users: boolean; academic: boolean; roles: boolean; library: boolean }
interface SchoolStatus {
  administrative: 'ENABLED' | 'PENDING' | 'SUSPENDED';
  term: 'TRIAL' | 'PAID' | 'COURTESY' | 'NONE';
  verified: boolean;
  accepted: boolean;
  paymentsEnabled: boolean;
}
interface Credentials { username: string; temporaryPassword: string }

const limaDateTime = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima',
});
const limaDateInput = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima',
});

@Component({
  selector: 'app-institutional-administration',
  imports: [SchoolAccountFormComponent, PlatformCredentialContentComponent, AgreementReviewsComponent, InstitutionalSubscriptionsComponent, PlatformDialogComponent, FormsModule, RouterLink, SidebarComponent, PlatformSchoolComponent],
  templateUrl: './institutional-administration.component.html',
  host: { '[class.platform-active]': 'access()?.platform' },
  styleUrls: ['../admin-dashboard/admin-dashboard.component.scss', './institutional-administration.component.scss'],
})
export class InstitutionalAdministrationComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly userName = computed(() => this.auth.currentUser()?.username ?? '');
  readonly initials = computed(() => buildInitials(this.userName()));
  readonly status = signal<SchoolStatus | null>(null);
  readonly selected = signal('summary');
  readonly principal = computed(() => this.scopes().items.find(s => s.id === this.schoolId())?.['principal'] === true);
  readonly schoolId = signal<number | null>(null);
  get institution(): number | null { return this.schoolId(); }
  readonly nav = computed<readonly SidebarNavItem[]>(() => {
    if (this.access()?.platform) return PLATFORM_NAV_ITEMS;
    const entries: SidebarNavItem[] = this.sections.filter(item => this.showSection(item.key)).map(item => ({
      label: item.label, icon: item.icon, route: item.action, action: item.action,
      selected: this.selected() === item.action, disabled: this.writing(),
    }));
    if (this.principal()) entries.push({
      label: 'Suscripción', icon: 'calendar_month', route: 'subscription', action: 'subscription', selected: this.selected() === 'subscription',
    });
    return entries;
  });
  readonly heading = computed(() => this.selected() === 'subscription' ? 'Suscripción' : this.sections.find(item => item.action === this.selected())?.label);
  readonly buildInitials = buildInitials;
  readonly metricIcons = ['groups', 'school', 'assignment', 'menu_book', 'dashboard'];
  readonly terms = { TRIAL: 'Prueba vigente', PAID: 'Período pagado vigente', COURTESY: 'Cortesía vigente', NONE: 'Sin vigencia comercial' };
  mine = false;
  editedMember: Row | null = null;

  readonly deliveryPending = signal(false);
  pendingRequest: { url: string; body: Credentials & { displayName: string; operationId: string } } | null = null;
  private creationId: string | null = null;

  private get deliveryKey(): string {
    return 'chemicallab.member.delivery.' + this.auth.currentUser()?.userId + '.' + this.institution;
  }

  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reload = new Subject<void>();
  private readonly scopeChange = new Subject<void>();
  private readonly root = environment.apiUrl;

  readonly sections: ReadonlyArray<{ key: View; action: string; label: string; icon: string }> = [
    { key: 'summary', action: 'summary', label: 'Inicio', icon: 'dashboard' },
    { key: 'MEMBERS', action: 'MEMBERS', label: 'Usuarios', icon: 'manage_accounts' },
    { key: 'PERIODS', action: 'PERIODS', label: 'Períodos', icon: 'calendar_month' },
    { key: 'CLASSES', action: 'CLASSES', label: 'Secciones', icon: 'class' },
    { key: 'ENROLLMENTS', action: 'ENROLLMENTS', label: 'Matrículas', icon: 'group_add' },
    { key: 'TEACHING', action: 'TEACHING', label: 'Asignaciones docentes', icon: 'assignment_ind' },
    { key: 'FACULTIES', action: 'FACULTIES', label: 'Biblioteca', icon: 'menu_book' },
    { key: 'activity', action: 'activity', label: 'Actividad académica', icon: 'insights' },
    { key: 'audit', action: 'audit', label: 'Historial administrativo', icon: 'history' },
  ];
  readonly roleNames: Record<string, string> = {
    ADMIN_INSTITUCION: 'Administrador institucional', ESTUDIANTE: 'Alumno', DOCENTE: 'Docente', GESTOR_USUARIOS: 'Gestor de usuarios', COORDINADOR_ACADEMICO: 'Coordinador académico',
  };
  readonly permissions = signal<Permissions | null>(null);
  readonly faculties = ['EDIT_DRAFT', 'PUBLISH', 'ASSIGN'];
  readonly classGrades = [1, 2, 3, 4, 5];
  readonly classSections = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  classSection = '';
  episodeClassId = '';
  earlierEnd = false;
  readonly copyStatus = signal('');
  readonly columns: Record<View, ReadonlyArray<[string, string]>> = {
    summary: [['members', 'Miembros vigentes'], ['classes', 'Clases vigentes'], ['evaluations', 'Evaluaciones'],
      ['contents', 'Contenidos'], ['boards', 'Pizarras']],
    PERIODS: [['name', 'Período'], ['valid_from', 'Inicio'], ['valid_until', 'Fin'], ['open', 'Abierto']],
    CLASSES: [['name', 'Clase'], ['code', 'Código'], ['period', 'Período'], ['active', 'Abierta']],
    MEMBERS: [['name', 'Nombre'], ['username', 'Usuario'], ['state', 'Estado'], ['roles', 'Roles vigentes']],
    ENROLLMENTS: [['class_name', 'Clase'], ['membership_id', 'Alumno #'], ['valid_until', 'Fin previsto'], ['ended_at', 'Baja']],
    TEACHING: [['class_name', 'Clase'], ['membership_id', 'Docente #'], ['faculty', 'Función'], ['valid_until', 'Fin previsto'], ['ended_at', 'Baja']],
    FACULTIES: [['resource_id', 'Recurso #'], ['membership_id', 'Miembro #'], ['faculty', 'Facultad'],
      ['valid_until', 'Fin previsto'], ['revoked_at', 'Revocación']],
    activity: [['source', 'Módulo'], ['action', 'Acción'], ['actor_membership_id', 'Actor #'],
      ['class_id', 'Clase #'], ['target_id', 'Recurso #'], ['created_at', 'Fecha']],
    audit: [['action', 'Acción'], ['actor_name', 'Realizado por'], ['created_at', 'Fecha'], ['detail', 'Detalle']],
  };
  readonly access = signal<Access | null>(null);
  readonly scopes = signal<Page>({ items: [], nextAfter: null });
  readonly page = signal<Page>({ items: [], nextAfter: null });
  readonly choices = signal<Partial<Record<Lookup, Page>>>({});
  readonly totals = signal<Record<string, Value>>({});
  readonly error = signal('');
  readonly credentials = signal<Credentials | null>(null);
  readonly writing = signal(false);
  readonly busy = signal(false);
  roleFilter = '';
  readonly route = inject(ActivatedRoute);
  private requestedModule: string | undefined = this.route.snapshot.data['schoolModule'];
  private readonly requestedSchool = Number(this.route.snapshot.queryParamMap.get('institucion') || this.route.snapshot.queryParamMap.get('colegio'));
  platform = false;
  view: View = 'summary';
  library = 'EVALUATIONS';
  filterMember: number | null = null;
  editing = false;

  private get scopeUrl(): string { return `${this.root}/institutions/${this.institution}/administration/v1`; }

  loadStatus(): void {
    if (!this.principal()) return;
    this.http.get<SchoolStatus>(this.scopeUrl + '/school-status')
      .pipe(takeUntil(this.scopeChange), takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: result => {
        this.status.set(result);
        if (this.selected() === 'summary') this.resetRecords();
        this.loadSchoolOperations();
      }, error: failure => this.report(failure) });
  }

  ngOnInit(): void {
    this.http.get<Access>(`${this.root}/institution-administration/v1/access`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: access => {
          this.access.set(access);
          if (access.enabled) this.mode(access.platform);
        },
        error: failure => this.report(failure),
      });
  }

  mode(platform: boolean): void {
    this.platform = platform;
    this.scopes.set({ items: [], nextAfter: null });
    this.changeScope(null);
    if (!platform) this.loadScopes();
  }

  loadScopes(after = 0): void {
    const url = `${this.root}/institution-administration/v1/institutions`;
    this.read(this.http.get<Page>(url, { params: { after } }), result => {
      this.append(this.scopes, result, after);
      if (this.requestedSchool) {
        if (result.items.some(school => school.id === this.requestedSchool)) this.changeScope(this.requestedSchool);
        else if (result.nextAfter) this.loadScopes(result.nextAfter);
      } else if (!this.platform && !after && result.items.length === 1 && result.nextAfter === null) {
        this.changeScope(result.items[0].id);
      }
    });
  }

  changeScope(id: number | null): void {
    this.scopeChange.next();
    this.schoolId.set(id);
    this.pendingRequest = null;
    this.credentials.set(null);
    this.creationId = id === null ? null : sessionStorage.getItem(this.deliveryKey);
    this.deliveryPending.set(!!this.creationId);
    this.status.set(null);
    this.permissions.set(null);
    this.changeView('summary');
    this.loadStatus();
    if (id && this.principal()) this.openRequestedModule();
    if (id !== null && !this.principal()) this.loadSchoolOperations();
  }

  private loadSchoolOperations(): void {
    if (this.schoolActive()) {
      this.http.get<Permissions>(this.scopeUrl + '/permissions')
        .pipe(takeUntil(this.scopeChange), takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: permissions => { this.permissions.set(permissions); this.openRequestedModule(); }, error: failure => this.report(failure) });
    }
  }

  showSection(view: View): boolean {
    const permissions = this.permissions();
    if (view === 'summary') return true;
    if (!permissions) return false;
    if (view === 'activity' || view === 'audit') return permissions.roles;
    if (view === 'FACULTIES') return permissions.library;
    return view === 'MEMBERS' ? permissions.users : permissions.academic;
  }

  canManageMember(row: Row): boolean {
    return row['can_manage'] === true;
  }

  canOpenModule(action: string): boolean {
    return action === 'subscription' && this.principal();
  }

  private openRequestedModule(): void {
    if (this.requestedModule && this.canOpenModule(this.requestedModule)) {
      this.changeView(this.requestedModule);
      this.requestedModule = undefined;
    }
  }

  recoverMember(row: Row): void {
    if (window.confirm('Se cerrarán las sesiones de esta cuenta y se emitirá una contraseña temporal.')) {
      this.startDelivery(this.scopeUrl + '/members/' + row.id + '/temporary-password', {
        username: '', displayName: '', temporaryPassword: generateTemporaryPassword(), operationId: crypto.randomUUID(),
      });
    }
  }

  changeView(action: string): void {
    const module = this.canOpenModule(action);
    const section = this.sections.find(item => item.action === (module ? 'summary' : action));
    if (!section || !this.showSection(section.key) || this.writing()) return;
    this.reload.next();
    this.selected.set(action);
    this.copyStatus.set('');
    this.view = section.key;
    this.roleFilter = '';
    this.mine = false;
    this.editedMember = null;
    this.editing = false;
    this.filterMember = null;
    this.error.set('');
    this.credentials.set(null);
    this.resetRecords();
  }

  changeLibrary(library: string): void {
    this.library = library;
    this.changeView('FACULTIES');
  }

  resetRecords(): void {
    this.page.set({ items: [], nextAfter: null });
    this.totals.set({});
    this.choices.set({});
    if (this.institution !== null && !this.platform && this.schoolActive() && !this.canOpenModule(this.selected())) this.loadRecords();
  }

  loadRecords(after = 0): void {
    let params = new HttpParams();
    const view = this.view;
    if (view === 'summary') {
      this.read(this.http.get<Record<string, Value>>(`${this.scopeUrl}/summary`), result => this.totals.set(result), true);
      return;
    }
    let url = `${this.scopeUrl}/records/${view}`;
    if (view === 'activity' || view === 'audit') {
      url = `${this.scopeUrl}/${view}`;
      params = params.set('before', after);
      if (this.filterMember !== null) params = params.set('member', this.filterMember);
    } else {
      params = params.set('after', after);
      if (view === 'MEMBERS') {
        url = this.scopeUrl + '/users';
        if (this.roleFilter) params = params.set('role', this.roleFilter);
        if (this.mine) params = params.set('mine', true);
      }
      if (view === 'FACULTIES') params = params.set('library', this.library);
    }
    this.read(this.http.get<Page>(url, { params }), result => this.append(this.page, result, after), true);
  }

  filterCreated(mine: boolean): void {
    this.mine = mine;
    this.reload.next();
    this.resetRecords();
  }

  showForm(member: Row | null = null): void {
    this.editedMember = member;
    this.error.set('');
    this.editing = !this.editing;
    if (!this.editing || this.platform) return;
    if (this.view === 'CLASSES') {
      this.classSection = '';
      this.lookup('PERIODS');
    }
    if (this.view === 'TEACHING' || this.view === 'ENROLLMENTS') {
      this.episodeClassId = '';
      this.earlierEnd = false;
      this.lookup('CLASSES');
      this.lookup('ACADEMIC_MEMBERS');
    }
    if (this.view === 'FACULTIES') {
      this.lookup('RESOURCES');
      this.lookup('MEMBERS');
    }
  }

  lookup(section: Lookup, after = 0): void {
    if (!after && this.choices()[section]) return;
    let params = new HttpParams().set('after', after);
    const url = section === 'ACADEMIC_MEMBERS' ? '/eligible-members' : '/records/' + section;
    if (section === 'ACADEMIC_MEMBERS') params = params.set('role', this.view === 'TEACHING' ? 'DOCENTE' : 'ESTUDIANTE');
    if (section === 'RESOURCES') params = params.set('library', this.library);
    this.read(this.http.get<Page>(this.scopeUrl + url, { params }), result => {
      if (section === 'CLASSES') result = { ...result, items: result.items.filter(row => row['effective'] === true) };
      this.choices.update(current => ({ ...current, [section]: this.merge(current[section], result, after) }));
    });
  }

  submit(event: SubmitEvent): void {
    event.preventDefault();
    if (this.writing()) return;
    const form = new FormData(event.currentTarget as HTMLFormElement);
    const value = (field: string) => String(form.get(field) ?? '');
    const iso = (field: string) => new Date(value(field)).toISOString();
    let suffix = '';
    let body: object;
    switch (this.view) {
      case 'PERIODS':
        suffix = '/periods';
        body = { name: value('name'), from: iso('from'), until: iso('until') };
        break;
      case 'CLASSES':
        suffix = '/classes';
        body = { grade: Number(value('grade')), section: value('section') === 'custom' ? value('customSection') : value('section'),
          periodId: Number(value('PERIODS')) };
        break;
      case 'MEMBERS':
        if (this.editedMember) {
          this.write(this.http.patch(this.scopeUrl + '/members/' + this.editedMember.id,
            { displayName: value('displayName') }), () => this.editing = false);
          return;
        }
        return;
      case 'ENROLLMENTS':
      case 'TEACHING':
        suffix = this.view === 'TEACHING' ? '/teaching' : '/enrollments';
        body = { classId: Number(value('CLASSES')), membershipId: Number(value('ACADEMIC_MEMBERS')),
          ...(this.earlierEnd ? { until: new Date(value('until') + '-05:00').toISOString() } : {}),
          ...(this.view === 'TEACHING' ? { faculty: value('faculty') } : {}) };
        break;
      case 'FACULTIES':
        suffix = `/library/${this.library}/faculties`;
        body = { resourceId: Number(value('RESOURCES')), membershipId: Number(value('MEMBERS')),
          faculty: value('faculty'), until: iso('until') };
        break;
      default: return;
    }
    const url = this.scopeUrl + suffix;
    this.write(this.http.post<Credentials | { id: number }>(url, body), result => {
      if ('temporaryPassword' in result) this.credentials.set(result);
      this.editing = false;
    });
  }

  createAccount(account: SchoolAccount): void {
    if (this.writing() || this.deliveryPending()) return;
    const { role, ...member } = account;
    const operationId = crypto.randomUUID();
    this.creationId = operationId;
    sessionStorage.setItem(this.deliveryKey, operationId);
    this.startDelivery(this.scopeUrl + (role === 'ESTUDIANTE' ? '/students' : '/teachers'), { ...member, operationId });
  }

  private startDelivery(url: string, body: Credentials & { displayName: string; operationId: string }): void {
    this.pendingRequest = { url, body };
    this.deliveryPending.set(true);
    this.sendDelivery();
  }

  private sendDelivery(): void {
    const pending = this.pendingRequest;
    if (!pending || this.writing()) return;
    this.writing.set(true);
    this.error.set('');
    this.http.post<{ username: string }>(pending.url, pending.body)
      .pipe(takeUntil(this.scopeChange), takeUntilDestroyed(this.destroyRef), finalize(() => this.writing.set(false)))
      .subscribe({
        next: result => {
          this.editing = false;
          this.credentials.set({ username: result.username, temporaryPassword: pending.body.temporaryPassword });
          this.reload.next();
          this.resetRecords();
        },
        error: failure => {
          if (failure.status === 0 || failure.status === 408 || failure.status >= 500) {
            this.editing = false;
            this.error.set('No se pudo confirmar la entrega. Recupera las credenciales para reintentar.');
          } else {
            this.completeDelivery();
            this.report(failure);
          }
        },
      });
  }

  hideDelivery(): void { this.credentials.set(null); }

  completeDelivery(): void {
    this.credentials.set(null);
    this.pendingRequest = null;
    this.creationId = null;
    this.deliveryPending.set(false);
    sessionStorage.removeItem(this.deliveryKey);
  }

  resumeDelivery(): void {
    if (this.pendingRequest) {
      this.sendDelivery();
    } else if (this.creationId) {
      this.startDelivery(this.scopeUrl + '/deliveries/' + encodeURIComponent(this.creationId) + '/temporary-password', {
        username: '', displayName: '', temporaryPassword: generateTemporaryPassword(), operationId: crypto.randomUUID(),
      });
    }
  }

  applyMemberFilter(): void {
    this.reload.next();
    this.page.set({ items: [], nextAfter: null });
    this.loadRecords();
  }

  schoolActive(): boolean {
    return this.scopes().items.find(row => row.id === this.institution)?.['active'] === true
      && (!this.principal() || this.status()?.accepted === true);
  }

  logout(all = false): void {
    this.auth.logout(all);
    void this.router.navigateByUrl('/auth/login');
  }

  institutionName(): string | undefined {
    return this.scopes().items.find(row => row.id === this.institution)?.name;
  }

  memberState(id: number, state: string): void {
    if (state === 'END' && !window.confirm('¿Dar de baja esta pertenencia y finalizar sus asignaciones?')) return;
    this.write(this.http.patch(`${this.scopeUrl}/members/${id}/state/${state}`, {}));
  }

  close(id: number): void {
    const resource = { PERIODS: 'periods', CLASSES: 'classes', ENROLLMENTS: 'enrollments', TEACHING: 'teaching' };
    if (this.view === 'FACULTIES') {
      this.write(this.http.delete(`${this.scopeUrl}/library/${this.library}/faculties/${id}`));
    } else if (this.view in resource) {
      const name = resource[this.view as keyof typeof resource];
      const action = this.view === 'PERIODS' || this.view === 'CLASSES' ? 'close' : 'end';
      this.write(this.http.patch(`${this.scopeUrl}/${name}/${id}/${action}`, {}));
    }
  }

  cell(row: Row, key: string): Value {
    if (this.view === 'audit' && key === 'action') return auditAction(String(row[key]), this.roleNames);
    const periodDate = this.view === 'PERIODS' && (key === 'valid_from' || key === 'valid_until');
    const episodeDate = ['ENROLLMENTS', 'TEACHING'].includes(this.view) && ['valid_until', 'ended_at'].includes(key);
    if ((key === 'created_at' || periodDate || episodeDate) && row[key]) return this.dateInLima(String(row[key]));
    if (key === 'roles') return String(row[key] ?? '').split(',').map(role => this.roleNames[role] ?? role).join(', ') || '—';
    if (key === 'state') return row[key] === 'ACTIVE' ? 'Activo' : 'Suspendido';
    return this.display(row[key]);
  }

  dateInLima(instant: string): string { return limaDateTime.format(new Date(instant)); }

  episodeClose(): string | null {
    const end = this.choices().CLASSES?.items.find(row => String(row.id) === this.episodeClassId)?.['period_end'];
    return typeof end === 'string' ? end : null;
  }

  maxEpisodeEnd(instant: string): string { return limaDateInput.format(new Date(instant)).replace(' ', 'T'); }

  async copySectionCode(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      this.copyStatus.set('Código ' + code + ' copiado.');
    } catch {
      this.copyStatus.set('Selecciona el código y cópialo manualmente.');
    }
  }

  display(value: Value | undefined): Value {
    if (typeof value === 'boolean') return value ? 'Sí' : 'No';
    return value ?? '—';
  }

  lookups(): Lookup[] {
    switch (this.view) {
      case 'CLASSES': return ['PERIODS'];
      case 'TEACHING':
      case 'ENROLLMENTS': return ['CLASSES', 'ACADEMIC_MEMBERS'];
      case 'FACULTIES': return ['RESOURCES', 'MEMBERS'];
      default: return [];
    }
  }

  lookupLabel(lookup: Lookup): string {
    if (lookup === 'ACADEMIC_MEMBERS') return this.view === 'TEACHING' ? 'Docente' : 'Alumno';
    return { PERIODS: 'Período', CLASSES: 'Clase', MEMBERS: 'Miembro', RESOURCES: 'Recurso' }[lookup];
  }

  private merge(current: Page | undefined, result: Page, after: number): Page {
    return { items: after ? [...(current?.items ?? []), ...result.items] : result.items, nextAfter: result.nextAfter };
  }

  private append(destination: typeof this.page, result: Page, after: number): void {
    destination.update(current => this.merge(current, result, after));
  }

  private read<T>(request: Observable<T>, apply: (result: T) => void, showBusy = false): void {
    if (showBusy) this.busy.set(true);
    request.pipe(takeUntil(this.reload), takeUntilDestroyed(this.destroyRef),
        finalize(() => { if (showBusy) this.busy.set(false); }))
      .subscribe({ next: apply, error: failure => this.report(failure) });
  }

  private write<T>(request: Observable<T>, apply?: (result: T) => void): void {
    if (this.writing()) return;
    this.writing.set(true);
    this.error.set('');
    this.credentials.set(null);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.writing.set(false)))
      .subscribe({
        next: result => {
          apply?.(result);
          this.reload.next();
          this.resetRecords();
        },
        error: failure => this.report(failure),
      });
  }

  private report(failure: HttpErrorResponse): void {
    this.error.set(failure.error?.message ?? 'No se pudo completar la operación.');
    if (failure.status === 403 && this.schoolActive()) {
      this.page.set({ items: [], nextAfter: null });
      this.totals.set({});
      this.choices.set({});
      this.credentials.set(null);
      this.editing = false;
    }
  }
}
