import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';

export interface School {
  id: number;
  name: string;
  active: boolean;
  verified: boolean;
  has_principal: boolean;
  representation_verified: boolean;
  contract_accepted: boolean;
  term: 'TRIAL' | 'PAID' | 'COURTESY' | 'NONE';
  trial_start: string | null;
  trial_end: string | null;
}
interface Administrator { membershipId: number; name: string; username: string; principal: boolean }
interface SchoolDocument { id: string; filename: string; createdAt: string; size: number }
interface Detail { school: School; administrators: Administrator[]; teachers: number; students: number; documents: SchoolDocument[] }
interface Issued { institutionId: number; username: string; temporaryPassword: string }
interface Delivery { operationId: string; recovery: boolean }
type SchoolAction = 'verify' | 'designate' | 'recover' | 'state' | 'rename' | 'upload';

export const PLATFORM_API = environment.apiUrl + '/platform';
export const SCHOOL_API = PLATFORM_API + '/schools/v1';
export const TERM_LABELS: Record<School['term'], string> = {
  TRIAL: 'Prueba inicial', PAID: 'Período pagado', COURTESY: 'Cortesía', NONE: 'Sin vigencia',
};
export const VERIFICATION_LABEL = 'He verificado la solicitud del colegio y la facultad de la persona designada para representarlo.';

@Component({
  selector: 'app-platform-school',
  imports: [DatePipe, FormsModule, RouterLink],
  templateUrl: './platform-school.html',
  styleUrls: ['../admin-dashboard/admin-dashboard.component.scss', './platform-management.scss'],
})
export class PlatformSchoolComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly deliveryKey = 'chemicallab.school.delivery.' + this.auth.currentUser()?.userId;

  readonly terms = TERM_LABELS;
  readonly verificationLabel = VERIFICATION_LABEL;
  readonly schools = signal<School[]>([]);
  readonly next = signal<number | null>(null);
  readonly detail = signal<Detail | null>(null);
  readonly creating = signal(false);
  readonly action = signal<SchoolAction | null>(null);
  readonly issued = signal<Issued | null>(null);
  readonly pendingDelivery = signal<Delivery | null>(this.readDelivery());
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
  reason = '';
  selected: number | null = null;
  file: File | null = null;
  private query = '';
  private pending: { fingerprint: string; operationId: string } | null = null;

  ngOnInit(): void { this.load(); }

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
    this.remember({ operationId, recovery: false });
    this.run(this.http.post<Issued>(SCHOOL_API, body), result => {
      this.creating.set(false);
      this.showIssued(result);
    });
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
      case 'recover': {
        const payload = { confirmed: this.confirmed, reason: this.reason.trim() };
        const operationId = this.operation(action + ':' + school.id, payload);
        this.remember({ operationId, recovery: true });
        this.run(this.http.post<Issued>(path + '/principal/recovery', { ...payload, operationId }), result => {
          this.action.set(null);
          this.showIssued(result);
        });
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

  deliver(): void {
    const receipt = this.pendingDelivery();
    if (receipt) this.run(this.http.post<Issued>(SCHOOL_API + '/credential-delivery', receipt), result => this.showIssued(result));
  }

  dismissIssued(): void {
    this.issued.set(null);
    this.pendingDelivery.set(null);
    try { sessionStorage.removeItem(this.deliveryKey); } catch { /* Storage may be unavailable. */ }
  }

  private remember(receipt: Delivery): void {
    this.pendingDelivery.set(receipt);
    try { sessionStorage.setItem(this.deliveryKey, JSON.stringify(receipt)); } catch { /* A retry is still possible in this view. */ }
  }

  private readDelivery(): Delivery | null {
    try {
      const raw = sessionStorage.getItem(this.deliveryKey);
      return raw ? JSON.parse(raw) as Delivery : null;
    } catch { return null; }
  }

  private showIssued(result: Issued): void {
    this.pending = null;
    this.issued.set(result);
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
    this.reason = '';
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
