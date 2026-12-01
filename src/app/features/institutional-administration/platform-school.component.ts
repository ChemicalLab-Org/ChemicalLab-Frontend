import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { AdministrativeStatus, ADMINISTRATIVE_LABELS, CommercialTerm, PLATFORM_API, SCHOOL_API, TERM_LABELS } from './platform.models';
import { IssuedCredential, PlatformCredentialDelivery } from './platform-credential-delivery';
import { PlatformDeliveryComponent, PlatformRecoveryFormComponent } from './platform-recovery.component';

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
interface Administrator { membershipId: number; name: string; username: string; principal: boolean }
interface SchoolDocument { id: string; filename: string; createdAt: string; size: number }
interface Detail { school: School; administrators: Administrator[]; teachers: number; students: number; documents: SchoolDocument[] }
type SchoolAction = 'verify' | 'designate' | 'recover' | 'state' | 'rename' | 'upload';

export const VERIFICATION_LABEL = 'He verificado la solicitud del colegio y la facultad de la persona designada para representarlo.';

@Component({
  selector: 'app-platform-school',
  imports: [DatePipe, FormsModule, RouterLink, PlatformDeliveryComponent, PlatformRecoveryFormComponent],
  providers: [PlatformCredentialDelivery],
  templateUrl: './platform-school.html',
  styleUrls: ['../admin-dashboard/admin-dashboard.component.scss', './platform-management.scss'],
})
export class PlatformSchoolComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly delivery = inject(PlatformCredentialDelivery);
  readonly platformApi = PLATFORM_API;
  readonly administrativeLabels = ADMINISTRATIVE_LABELS;

  readonly terms = TERM_LABELS;
  readonly verificationLabel = VERIFICATION_LABEL;
  readonly schools = signal<School[]>([]);
  readonly next = signal<number | null>(null);
  readonly detail = signal<Detail | null>(null);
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

  ngOnInit(): void {
    this.delivery.restore();
    const school = Number(this.route.snapshot.queryParamMap.get('ficha'));
    if (Number.isSafeInteger(school) && school > 0) this.open(school);
    else this.load();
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
    this.run(this.http.get<Detail>(SCHOOL_API + '/' + school), detail => {
      this.detail.set(detail);
      this.creating.set(false);
    });
  }

  back(): void {
    if (this.route.snapshot.queryParamMap.has('ficha')) {
      void this.router.navigate([], { relativeTo: this.route, queryParams: { ficha: null },
        queryParamsHandling: 'merge', replaceUrl: true });
    }
    this.detail.set(null);
    this.creating.set(false);
    this.action.set(null);
    this.resetForm();
    this.load();
  }

  create(): void {
    this.resetForm();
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
      result => this.showIssued(result));
  }

  showAction(action: SchoolAction): void {
    this.resetForm();
    if (action === 'rename') this.name = this.detail()?.school.name ?? '';
    this.action.set(action);
  }

  cancel(): void {
    this.action.set(null);
    this.resetForm();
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

  showIssued(result: IssuedCredential): void {
    this.pending = null;
    this.action.set(null);
    this.creating.set(false);
    this.open(result.institutionId);
  }

  private save(request: Observable<unknown>, school: number, message: string): void {
    this.run(request, () => {
      this.pending = null;
      this.action.set(null);
      this.open(school);
      this.notice.set(message);
    });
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
    this.error.set('');
  }

  private run<T>(request: Observable<T>, success: (value: T) => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: value => { this.busy.set(false); success(value); },
      error: (failure: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(failure.error?.message || 'No se pudo confirmar la operación. Vuelve a intentarlo.');
      },
    });
  }
}
