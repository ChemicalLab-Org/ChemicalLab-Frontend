import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, Subject, catchError, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import { AdministrativeStatus, ADMINISTRATIVE_LABELS, CommercialTerm, PLATFORM_API, SCHOOL_API, TERM_LABELS, memberRoleLabel } from './platform.models';
import { buildInitials } from '../../shared/utils/display-format.util';
import { IssuedCredential, PlatformCredentialDelivery } from './platform-credential-delivery';
import { PlatformDeliveryComponent, PlatformRecoveryFormComponent } from './platform-recovery.component';
import { PlatformDialogComponent } from './platform-dialog.component';

export interface School {
  id: number;
  name: string;
  active: boolean;
  verified: boolean;
  has_principal: boolean;
  representation_verified: boolean;
  contract_accepted: boolean;
  administrative_status: AdministrativeStatus;
  term: CommercialTerm;
  courtesy_until: string | null;
  next_courtesy_start: string | null;
  trial_start: string | null;
  trial_end: string | null;
}
interface Administrator { membershipId: number; name: string; username: string; principal: boolean; roles?: string[]; canDesignate?: boolean }
interface SchoolDocument { id: string; filename: string; createdAt: string; size: number }
interface Detail { school: School; administrators: Administrator[]; teachers: number; students: number; documents: SchoolDocument[] }
type SchoolAction = 'verify' | 'designate' | 'recover' | 'state' | 'rename' | 'upload';

export const VERIFICATION_LABEL = 'He verificado la solicitud del colegio y la facultad de la persona designada para representarlo.';

@Component({
  selector: 'app-platform-school',
  imports: [DatePipe, FormsModule, RouterLink, PlatformDeliveryComponent, PlatformRecoveryFormComponent, PlatformDialogComponent],
  providers: [PlatformCredentialDelivery],
  templateUrl: './platform-school.html',
  styleUrls: ['../admin-dashboard/admin-dashboard.component.scss', './platform-management.scss'],
  host: { '(window:focus)': 'refreshOnFocus()', '(document:visibilitychange)': 'refreshOnFocus()' },
})
export class PlatformSchoolComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly delivery = inject(PlatformCredentialDelivery);
  readonly platformApi = PLATFORM_API;
  readonly administrativeLabels = ADMINISTRATIVE_LABELS;
  readonly personInitials = buildInitials;
  readonly memberRoleLabel = memberRoleLabel;
  readonly canDesignate = (person: Administrator) => !person.principal && person.canDesignate !== false;

  readonly terms = TERM_LABELS;
  readonly verificationLabel = VERIFICATION_LABEL;
  readonly schools = signal<School[]>([]);
  readonly next = signal<number | null>(null);
  readonly detail = signal<Detail | null>(null);
  readonly selectedSchool = signal<number | null>(null);
  readonly detailLoading = signal(false);
  readonly detailError = signal('');
  readonly formError = signal('');
  readonly recoveryTarget = signal<Administrator | null>(null);
  opener: HTMLElement | null = null;
  private readonly detailRequests = new Subject<number | null>();
  private lastDetailRequest = 0;
  readonly creating = signal(false);
  readonly action = signal<SchoolAction | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  search = '';
  name = '';
  username = '';
  displayName = '';
  email = '';
  confirmed = false;
  expiry = '';
  selected: number | null = null;
  file: File | null = null;
  private query = '';
  private pending: { fingerprint: string; operationId: string } | null = null;

  readonly registrationDirty = () => !this.delivery.pending()
    && Boolean(this.name || this.username || this.displayName || this.email || this.confirmed || this.file);
  readonly editDirty = () => this.action() === 'rename' ? this.name !== this.detail()?.school.name
    : Boolean(this.confirmed || this.expiry || this.selected || this.file);

  ngOnInit(): void {
    this.delivery.restore();
    this.detailRequests.pipe(
      switchMap(school => school === null ? of(null) : this.http.get<Detail>(SCHOOL_API + '/' + school).pipe(
        map(detail => ({ detail, error: '' })),
        catchError(() => of({ detail: null, error: 'No se pudo cargar la ficha del colegio.' })),
      )),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(result => {
      this.detailLoading.set(false);
      if (result?.detail) this.detail.set(result.detail);
      this.detailError.set(result?.error ?? '');
    });
    this.route.queryParamMap.pipe(
      map(params => {
        const school = Number(params.get('ficha'));
        return Number.isSafeInteger(school) && school > 0 ? school : null;
      }),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(school => {
      this.selectedSchool.set(school);
      this.detail.set(null);
      this.detailError.set('');
      this.cancel();
      if (school !== null) this.refresh(true);
      else { this.detailRequests.next(null); this.load(); }
    });
  }

  refreshOnFocus(): void {
    if (document.visibilityState === 'visible' && !this.action() && !this.creating() && !this.busy()
      && !this.detailError() && Date.now() - this.lastDetailRequest >= 750) this.refresh();
  }

  refresh(force = false): void {
    const school = this.selectedSchool();
    if (school === null || (!force && this.detailLoading())) return;
    this.lastDetailRequest = Date.now();
    this.detailLoading.set(true);
    this.detailError.set('');
    this.detailRequests.next(school);
  }

  find(): void {
    this.query = this.search.trim();
    this.load();
  }

  load(after = 0): void {
    this.run(this.http.get<{ items: School[]; nextAfter: number | null }>(SCHOOL_API,
      { params: { search: this.query, after } }), page => {
      this.schools.update(rows => after ? [...rows, ...page.items] : page.items);
      this.next.set(page.nextAfter);
    });
  }

  open(school: number): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { ficha: school }, queryParamsHandling: 'merge' });
  }

  back(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { ficha: null }, queryParamsHandling: 'merge' });
  }

  create(event: Event): void {
    this.resetForm();
    this.opener = event.currentTarget as HTMLElement;
    this.creating.set(true);
  }

  register(): void {
    const values = { name: this.name.trim(), username: this.username.trim(), displayName: this.displayName.trim(),
      email: this.email.trim() || null, verified: this.confirmed };
    const operationId = this.operation('registration', values, this.file);
    const body = new FormData();
    body.append('command', new Blob([JSON.stringify({ ...values, operationId })], { type: 'application/json' }));
    if (this.file) body.append('attachment', this.file);
    this.delivery.issue({ operationId, recovery: false }, this.http.post<IssuedCredential>(SCHOOL_API, body),
      () => { this.cancel(); this.refreshAfterDelivery(); });
  }

  showAction(action: SchoolAction, event: Event, target: Administrator | null = null): void {
    this.resetForm();
    this.opener = event.currentTarget as HTMLElement;
    if (action === 'rename') this.name = this.detail()?.school.name ?? '';
    this.recoveryTarget.set(target);
    this.action.set(action);
  }

  cancel(): void {
    this.creating.set(false);
    this.action.set(null);
    this.recoveryTarget.set(null);
    this.resetForm();
    this.delivery.error.set('');
  }

  refreshAfterDelivery(): void {
    this.pending = null;
    if (this.selectedSchool() === null) this.load();
    else this.refresh(true);
  }

  update(): void {
    const school = this.detail()?.school;
    const action = this.action();
    if (!school || !action) return;
    const path = SCHOOL_API + '/' + school.id;
    switch (action) {
      case 'rename':
        this.save(this.http.patch(path, { name: this.name.trim() }), school.id, 'Datos del colegio actualizados.');
        break;
      case 'state':
        this.save(this.http.patch(PLATFORM_API + '/institutions/v1/' + school.id + '/state', { active: !school.active }),
          school.id, school.active ? 'Colegio suspendido.' : 'Colegio habilitado.');
        break;
      case 'designate':
        this.save(this.http.put(path + '/principal', { membershipId: this.selected }), school.id, 'Administrador principal designado.');
        break;
      case 'verify': {
        const payload = { confirmed: this.confirmed, validUntil: this.expiry ? this.expiry + ':00-05:00' : null };
        this.save(this.http.post(path + '/verification', { ...payload, operationId: this.operation(action, payload) }),
          school.id, 'Verificación registrada.');
        break;
      }
      case 'upload': {
        if (!this.file) return;
        const body = new FormData();
        body.append('attachment', this.file);
        body.append('operationId', this.operation(action + ':' + school.id, {}, this.file));
        this.save(this.http.post(path + '/documents', body),school.id,'PDF privado guardado.');
        break;
      }
    }
  }

  selectFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.file = input.files?.[0] ?? null;
  }

  download(document: SchoolDocument): void {
    const school = this.detail()?.school;
    if (!school) return;
    this.run(this.http.get(SCHOOL_API + '/' + school.id + '/documents/' + document.id, { responseType: 'blob' }), blob => {
      const url = URL.createObjectURL(blob);
      const anchor = globalThis.document.createElement('a');
      anchor.href = url;
      anchor.download = document.filename;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  private save(request: Observable<unknown>, school: number, message: string): void {
    this.run(request, () => {
      this.pending = null;
      this.cancel();
      if (this.selectedSchool() === school) this.refresh(true);
      this.notice.set(message);
    }, this.formError);
  }

  private operation(kind: string, values: object, file: File | null = null): string {
    const fingerprint = JSON.stringify([kind, values, file?.name, file?.size, file?.lastModified]);
    if (this.pending?.fingerprint !== fingerprint) this.pending = { fingerprint, operationId: crypto.randomUUID() };
    return this.pending.operationId;
  }

  private resetForm(): void {
    this.name = '';
    this.username = '';
    this.displayName = '';
    this.email = '';
    this.confirmed = false;
    this.expiry = '';
    this.file = null;
    this.selected = null;
    this.notice.set('');
    this.formError.set('');
  }

  private run<T>(request: Observable<T>, success: (value: T) => void, error = this.error): void {
    if (this.busy()) return;
    this.busy.set(true);
    error.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: value => { this.busy.set(false); success(value); },
      error: (failure: HttpErrorResponse) => {
        this.busy.set(false);
        error.set(failure.error?.message || 'No se pudo confirmar la operación. Vuelve a intentarlo.');
      },
    });
  }
}
