import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { EMPTY, Observable, expand, reduce } from 'rxjs';
import { SidebarComponent } from '../../shared/components/sidebar/sidebar.component';
import { PLATFORM_NAV_ITEMS } from '../../shared/components/sidebar/platform-nav';
import { AuthService } from '../../core/services/auth.service';
import { buildInitials } from '../../shared/utils/display-format.util';
import { ACCESS_WARNINGS, ADMINISTRATIVE_LABELS, AdministrativeStatus, CommercialTerm, PLATFORM_API, TERM_LABELS, USER_SUPPORT_API, memberRoleLabel } from './platform.models';
import { CourtesySchool, CourtesySchoolPickerComponent } from './courtesy-school-picker.component';
import { PlatformCredentialDelivery } from './platform-credential-delivery';
import { PlatformDeliveryComponent, PlatformRecoveryFormComponent } from './platform-recovery.component';
import { PlatformDialogComponent } from './platform-dialog.component';
import { PlatformUser, PlatformUserSupportComponent, SupportAction } from './platform-user-support.component';

type Status = 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'WITHDRAWN';
type Action = 'GRANT' | 'EXTEND' | 'WITHDRAW';
interface Courtesy {
  id: number; grantId: string; institutionId: number; school: string; status: Status;
  startsAt: string; endsAt: string; reason: string;
}
interface History { action: Action; startsAt: string; endsAt: string; reason: string; recordedAt: string }
interface UserPage { items: PlatformUser[]; nextAfter: number | null }

interface CourtesyResult {
  current: Courtesy;
  access: { name: string; administrativeStatus: AdministrativeStatus; term: CommercialTerm };
}

const LIMA = 'America/Lima';
const OFFSET = '-05:00';
const MINUTES = 60_000;

@Component({
  selector: 'app-platform-tools',
  imports: [DatePipe, FormsModule, RouterLink, SidebarComponent, CourtesySchoolPickerComponent,
    PlatformDeliveryComponent, PlatformRecoveryFormComponent, PlatformDialogComponent, PlatformUserSupportComponent],
  providers: [PlatformCredentialDelivery],
  templateUrl: './platform-tools.html',
  styleUrls: ['../admin-dashboard/admin-dashboard.component.scss', './platform-management.scss'],
})
export class PlatformToolsComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  readonly delivery = inject(PlatformCredentialDelivery);

  readonly nav = PLATFORM_NAV_ITEMS;
  readonly userName = computed(() => this.auth.currentUser()?.username ?? '');
  readonly initials = computed(() => buildInitials(this.userName()));
  readonly usersModule = this.route.snapshot.data['module'] === 'users';
  readonly courtesies = signal<Courtesy[]>([]);
  readonly users = signal<PlatformUser[]>([]);
  readonly next = signal<number | null>(null);
  readonly detail = signal<Courtesy | null>(null);
  readonly history = signal<History[]>([]);
  readonly school = signal<CourtesySchool | null>(null);
  readonly savedCourtesy = signal<CourtesyResult | null>(null);
  readonly userRecovery = signal<PlatformUser | null>(null);
  readonly userSupport = signal<{ action: SupportAction; user?: PlatformUser } | null>(null);
  readonly supportEnabled = signal(false);
  readonly userNotice = signal('');
  readonly usersLoaded = signal(false);
  readonly administrativeLabels = ADMINISTRATIVE_LABELS;
  readonly terms = TERM_LABELS;
  readonly accessWarnings = ACCESS_WARNINGS;
  readonly action = signal<Action | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly formError = signal('');
  opener: HTMLElement | null = null;
  initialStarts = '';
  initialEnds = '';
  readonly actions = { GRANT: 'Concedida', EXTEND: 'Ampliada', WITHDRAW: 'Retirada' };
  readonly statuses: Record<Status, string> = { ACTIVE: 'Activa', SCHEDULED: 'Programada', EXPIRED: 'Vencida', WITHDRAWN: 'Retirada' };
  readonly filterOptions: Status[] = ['ACTIVE', 'SCHEDULED', 'EXPIRED', 'WITHDRAWN'];

  search = this.route.snapshot.queryParamMap.get('colegio') ?? '';
  schoolFilter = '';
  statusFilter = '';
  starts = '';
  ends = '';
  reason = '';
  private filters = new HttpParams();
  private userPages = 0;
  private pending: { fingerprint: string; id: string } | null = null;

  readonly courtesyDirty = () => Boolean(this.reason || this.school()
    || this.starts !== this.initialStarts || this.ends !== this.initialEnds);

  ngOnInit(): void {
    if (this.usersModule) {
      this.delivery.restore();
      this.http.get<{ enabled: boolean }>(USER_SUPPORT_API).pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: result => this.supportEnabled.set(result.enabled), error: () => this.supportEnabled.set(false) });
    }
    this.find();
  }

  find(): void {
    this.filters = new HttpParams().set('search', this.search.trim());
    if (this.usersModule) {
      this.usersLoaded.set(false);
      this.users.set([]);
      this.next.set(null);
      this.userPages = 0;
      this.userNotice.set('');
      this.filters = this.filters.set('school', this.schoolFilter.trim());
    }
    else if (this.statusFilter) this.filters = this.filters.set('status', this.statusFilter);
    this.load();
  }

  load(cursor?: number): void {
    if (this.usersModule) {
      this.run(this.fetchUsers(cursor), page => {
        this.usersLoaded.set(true);
        this.userPages = cursor ? this.userPages + 1 : 1;
        this.users.update(rows => cursor ? [...rows, ...page.items] : page.items);
        this.next.set(page.nextAfter);
      });
    } else {
      const params = cursor ? this.filters.set('before', cursor) : this.filters;
      this.run(this.http.get<{ items: Courtesy[]; nextBefore: number | null }>(PLATFORM_API + '/courtesies/v1', { params }), page => {
        this.courtesies.update(rows => cursor ? [...rows, ...page.items] : page.items);
        this.next.set(page.nextBefore);
      });
    }
  }

  open(row: Courtesy): void {
    this.detail.set(row);
    this.history.set([]);
    this.run(this.http.get<History[]>(this.courtesyUrl(row.institutionId) + '/' + row.grantId),
      history => this.history.set(history));
  }

  close(): void {
    this.detail.set(null);
    this.action.set(null);
    this.savedCourtesy.set(null);
    this.load();
  }

  prepare(action: Action, event: Event): void {
    this.opener = event.currentTarget as HTMLElement;
    this.action.set(action);
    this.formError.set('');
    this.reason = '';
    if (action === 'GRANT') {
      this.starts = this.limaTime(new Date());
      this.resetEnd();
      this.school.set(null);
    } else {
      this.ends = this.limaTime(new Date(this.detail()!.endsAt));
    }
    this.initialStarts = this.starts;
    this.initialEnds = this.ends;
  }

  openRecovery(user: PlatformUser, event: Event): void {
    this.opener = event.currentTarget as HTMLElement;
    this.delivery.error.set('');
    this.userRecovery.set(user);
  }

  closeRecovery(): void {
    this.delivery.error.set('');
    this.userRecovery.set(null);
  }

  openSupport(action: SupportAction, event: Event, user?: PlatformUser): void {
    this.opener = event.currentTarget as HTMLElement;
    this.userNotice.set('');
    this.userSupport.set({ action, user });
  }

  canChangeMembership(user: PlatformUser): boolean {
    return user.membership_current && !user.principal && !user.roles.split(', ').includes('ADMIN_INSTITUCION');
  }

  refreshUsers(): void {
    const pages = this.userPages || 1;
    this.userNotice.set('El cambio se guardó.');
    this.run(this.fetchUsers().pipe(
      expand((page, i) => i + 1 < pages && page.nextAfter !== null ? this.fetchUsers(page.nextAfter) : EMPTY),
      reduce((result, page) => ({ rows: [...result.rows, ...page.items], next: page.nextAfter, count: result.count + 1 }),
        { rows: [] as PlatformUser[], next: null as number | null, count: 0 }),
    ), result => {
      this.usersLoaded.set(true);
      this.users.set(result.rows);
      this.next.set(result.next);
      this.userPages = result.count;
    });
  }

  private fetchUsers(cursor?: number): Observable<UserPage> {
    const params = cursor ? this.filters.set('after', cursor) : this.filters;
    return this.http.get<UserPage>(PLATFORM_API + '/users/v1', { params });
  }

  resetEnd(): void {
    if (!this.starts) { this.ends = ''; return; }
    const [year, month, day] = this.starts.slice(0, 10).split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const nextMonth = new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
    this.ends = nextMonth + this.starts.slice(10);
  }

  recoveryEndpoint(user: PlatformUser): string {
    return PLATFORM_API + '/users/v1/' + user.id + '/recovery';
  }

  save(): void {
    const action = this.action();
    if (!action) return;
    const detail = this.detail();
    const school = action === 'GRANT' ? this.school()?.id : detail?.institutionId;
    if (!school) return;
    const payload = {
      action, grantId: action === 'GRANT' ? null : detail?.grantId,
      startsAt: action === 'GRANT' ? this.starts + ':00' + OFFSET : null,
      endsAt: action === 'WITHDRAW' ? null : this.ends + ':00' + OFFSET,
      reason: this.reason.trim(),
    };
    const fingerprint = JSON.stringify([school, payload]);
    if (this.pending?.fingerprint !== fingerprint) this.pending = { fingerprint, id: crypto.randomUUID() };
    this.run(this.http.post<CourtesyResult>(PLATFORM_API + '/courtesies/v1/' + school,
      { ...payload, operationId: this.pending.id }), saved => {
      this.pending = null;
      this.action.set(null);
      this.savedCourtesy.set(saved);
      if (action === 'GRANT') this.load();
      else this.open(saved.current);
    }, this.formError);
  }

  duration(start: string, end: string): string {
    const minutes = Math.round((Date.parse(end) - Date.parse(start)) / MINUTES);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor(minutes % 1440 / 60);
    const rest = minutes % 60;
    return [days ? days + ' d' : '', hours ? hours + ' h' : '', rest ? rest + ' min' : ''].filter(Boolean).join(' ');
  }

  roles(user: PlatformUser): string {
    return user.roles ? user.roles.split(', ').map(role => user.principal && role === 'ADMIN_INSTITUCION'
      ? 'Administrador principal' : memberRoleLabel(role)).join(', ') : 'Sin funciones vigentes';
  }

  logout(all = false): void {
    this.auth.logout(all);
    void this.router.navigateByUrl('/auth/login');
  }

  private limaTime(date: Date): string {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: LIMA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).format(date).replace(' ', 'T');
  }

  private courtesyUrl(school: number): string { return PLATFORM_API + '/institutions/' + school + '/subscription/v1/courtesies'; }

  private run<T>(request: Observable<T>, success: (value: T) => void, error = this.error): void {
    if (this.loading()) return;
    this.loading.set(true);
    error.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: value => { this.loading.set(false); success(value); },
      error: (failure: HttpErrorResponse) => {
        this.loading.set(false);
        error.set(failure.error?.message || 'No se pudo completar la consulta. Vuelve a intentarlo.');
      },
    });
  }
}
