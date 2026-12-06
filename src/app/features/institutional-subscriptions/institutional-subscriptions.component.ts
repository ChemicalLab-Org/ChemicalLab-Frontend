import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Observable, Subject, Subscription, finalize, takeUntil, timer } from 'rxjs';
import { environment } from '../../../environments/environment';
import { PlatformDialogComponent } from '../institutional-administration/platform-dialog.component';

interface School { id: number; name: string }
interface Options { enabled: boolean; schools: School[]; nextAfter: number | null }
interface Plan {
  version: number; name: string; currency: string; monthlyAmount: number; activeUsers: number; storageBytes: number;
}
export type BillingState = 'TRIAL' | 'PAYMENT_PREPARED' | 'ACTIVE' | 'PAYMENT_FAILED' | 'CANCELLATION_REQUESTED' | 'EXPIRED';
export interface Billing {
  mode: 'DISABLED' | 'LOCAL_TEST' | 'MERCADO_PAGO_TEST' | 'MERCADO_PAGO_LIVE';
  paymentsEnabled: boolean;
  institutionId: number;
  name: string;
  plan: Plan;
  state: BillingState;
  detail: string;
  paymentPrepared: boolean;
  trialStart: string | null;
  trialEnd: string | null;
  firstChargeAt: string | null;
  nextCharge: string | null;
  nextAmount: number | null;
  currency: string;
  paymentMethod: { brand: string; lastFour: string | null } | null;
  lastRejection: string | null;
  authorization: string | null;
  paidUntil: string | null;
  courtesyUntil: string | null;
  canPrepare: boolean;
  canCancel: boolean;
  canChangeMethod: boolean;
  methodChange: { status: string | null; requestedAt: string; firstChargeAt: string; checkoutUrl: string | null; cancelRequested: boolean } | null;
  checkoutUrl: string | null;
  activeUsers: number;
  usedBytes: number;
  administrativeActive: boolean;
  administrativeStatus: 'ENABLED' | 'PENDING' | 'SUSPENDED';
}
export interface Invoice {
  id: number; date: string; periodStart: string; periodEnd: string; amount: number; currency: string;
  status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'REFUNDED'; paidAt: string | null; reference: string;
  rejectionCategory: string | null; brand: string | null; lastFour: string | null;
}
interface InvoicePage { items: Invoice[]; nextBefore: number | null }
type Confirmation = 'prepare' | 'method' | 'cancel' | 'discard-method';

const DAY = 86_400_000;
const LIMA = '-0500';
const RETURN_KEY = 'chemicallab.subscription.checkout';

@Component({
  selector: 'app-institutional-subscriptions',
  imports: [DatePipe, DecimalPipe, FormsModule, PlatformDialogComponent],
  templateUrl: './institutional-subscriptions.component.html',
  styleUrl: './institutional-subscriptions.component.scss',
})
export class InstitutionalSubscriptionsComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly selectionChange = new Subject<void>();
  private readonly api = environment.apiUrl;
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  private readonly initialSchool = Number(this.query.get('institucion'));
  private polling: Subscription | null = null;

  readonly institutionId = input<number | null>(null);
  readonly options = signal<Options | null>(null);
  readonly billing = signal<Billing | null>(null);
  readonly invoices = signal<Invoice[]>([]);
  readonly nextInvoices = signal<number | null>(null);
  readonly invoicesLoaded = signal(false);
  readonly loading = signal(false);
  readonly writing = signal(false);
  readonly verifying = signal(false);
  readonly issue = signal('');
  readonly message = signal('');
  readonly confirmation = signal<Confirmation | null>(null);
  readonly lima = LIMA;
  school: number | null = null;

  readonly stateLabels: Record<BillingState, string> = {
    TRIAL: 'En prueba', PAYMENT_PREPARED: 'Pago preparado', ACTIVE: 'Activo', PAYMENT_FAILED: 'Pago fallido',
    CANCELLATION_REQUESTED: 'Cancelación solicitada', EXPIRED: 'Vencido',
  };
  readonly stateBadges: Record<BillingState, string> = {
    TRIAL: 'badge-info', PAYMENT_PREPARED: 'badge-primary', ACTIVE: 'badge-success', PAYMENT_FAILED: 'badge-danger',
    CANCELLATION_REQUESTED: 'badge-warning', EXPIRED: 'badge-danger',
  };
  readonly invoiceLabels: Record<Invoice['status'], string> = {
    APPROVED: 'Pagado', PENDING: 'Pendiente', REJECTED: 'Rechazado', REFUNDED: 'Reembolsado',
  };
  readonly invoiceBadges: Record<Invoice['status'], string> = {
    APPROVED: 'badge-success', PENDING: 'badge-warning', REJECTED: 'badge-danger', REFUNDED: 'badge-neutral',
  };
  readonly rejectionLabels: Record<string, string> = {
    INSUFFICIENT_FUNDS: 'Fondos insuficientes', CARD_DATA: 'Datos de la tarjeta incorrectos',
    ISSUER_DECLINED: 'El banco emisor no autorizó el cobro', SECURITY: 'Rechazado por seguridad', OTHER: 'Cobro no aprobado',
  };
  readonly brands: Record<string, string> = {
    visa: 'Visa', master: 'Mastercard', amex: 'American Express', diners: 'Diners Club', debvisa: 'Visa Débito',
    debmaster: 'Mastercard Débito', account_money: 'Dinero en cuenta de Mercado Pago', yape: 'Yape',
  };

  /** Días restantes y avance de la prueba (calendario, con el fin de la prueba excluido). */
  readonly trial = computed(() => {
    const value = this.billing();
    if (!value?.trialStart || !value.trialEnd || value.state !== 'TRIAL' && value.state !== 'PAYMENT_PREPARED') return null;
    const start = Date.parse(value.trialStart);
    const end = Date.parse(value.trialEnd);
    const now = Date.now();
    if (now >= end) return null;
    const total = Math.max(1, end - start);
    return { days: Math.max(1, Math.ceil((end - now) / DAY)), progress: Math.min(100, Math.round((now - start) / total * 100)) };
  });
  readonly testMode = computed(() => {
    const value = this.billing();
    return !!value && value.paymentsEnabled && (value.mode === 'LOCAL_TEST' || value.mode === 'MERCADO_PAGO_TEST');
  });
  readonly paymentsOff = computed(() => {
    const value = this.billing();
    return !!value && (value.mode === 'DISABLED' || !value.paymentsEnabled);
  });
  readonly trialEnding = computed(() => {
    const trial = this.trial();
    const value = this.billing();
    return !!trial && !!value && value.state === 'TRIAL' && trial.days <= 7;
  });

  ngOnInit(): void {
    const school = this.institutionId();
    if (school !== null) this.select(school);
    else this.loadSchools();
  }

  loadSchools(after = 0): void {
    this.issue.set('');
    this.http.get<Options>(`${this.api}/subscriptions/v1/institutions`, { params: { after } })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: options => {
          this.options.set({ ...options, schools: after ? [...(this.options()?.schools ?? []), ...options.schools] : options.schools });
          if (this.school === null && options.schools.some(school => school.id === this.initialSchool)) this.select(this.initialSchool);
          else if (!after && this.school === null && options.schools.length === 1 && options.nextAfter === null) this.select(options.schools[0].id);
        },
        error: failure => this.report(failure),
      });
  }

  select(id: number | null): void {
    this.selectionChange.next();
    this.stopPolling();
    this.school = id;
    this.billing.set(null);
    this.invoices.set([]);
    this.nextInvoices.set(null);
    this.invoicesLoaded.set(false);
    this.confirmation.set(null);
    this.message.set('');
    this.issue.set('');
    if (id === null) return;
    this.reload();
    if (this.returnedFromCheckout(id)) this.startVerifying();
  }

  reload(): void {
    if (this.school === null || this.loading()) return;
    this.issue.set('');
    this.loading.set(true);
    this.read(this.http.get<Billing>(`${this.url()}/billing`), value => {
      this.billing.set(value);
      this.loadInvoices();
    }, () => this.loading.set(false));
  }

  loadInvoices(before?: number): void {
    this.read(this.http.get<InvoicePage>(`${this.url()}/invoices`, { params: before ? { before } : {} }), page => {
      this.invoices.set(before ? [...this.invoices(), ...page.items] : page.items);
      this.nextInvoices.set(page.nextBefore);
      this.invoicesLoaded.set(true);
    });
  }

  ask(action: Confirmation): void {
    this.message.set('');
    this.confirmation.set(action);
  }

  confirm(): void {
    const action = this.confirmation();
    if (!action || this.school === null || this.writing()) return;
    this.issue.set('');
    this.message.set('');
    this.writing.set(true);
    const request: Record<Confirmation, Observable<unknown>> = {
      prepare: this.http.post(`${this.url()}/checkout`, { confirmed: true }),
      method: this.http.post(`${this.url()}/payment-method`, { confirmed: true }),
      cancel: this.http.post(`${this.url()}/cancel-renewal`, {}),
      'discard-method': this.http.post(`${this.url()}/payment-method/cancel`, {}),
    };
    this.read(request[action], () => {
      this.confirmation.set(null);
      this.read(this.http.get<Billing>(`${this.url()}/billing`), value => {
        this.billing.set(value);
        if (action === 'prepare' || action === 'method') {
          const target = action === 'prepare' ? this.checkoutAddress(value, value.checkoutUrl) : this.checkoutAddress(value, value.methodChange?.checkoutUrl);
          if (target) this.openCheckout(target);
          else this.message.set('Solicitud registrada. Estamos preparando el enlace de Mercado Pago; actualiza el estado en unos segundos.');
        } else {
          this.message.set(action === 'cancel' ? 'Renovación cancelada. Conservas el acceso ya pagado hasta el fin de su período.'
            : 'Se descartó el cambio de método de pago. El método actual sigue vigente.');
        }
        this.loadInvoices();
      }, () => this.writing.set(false));
    }, () => { if (this.confirmation() === null) return; this.writing.set(false); });
  }

  /** Solo se abre el checkout hospedado oficial (o el simulador local en pruebas locales). */
  checkoutAddress(value: Billing, address: string | null | undefined): string | null {
    if (!address) return null;
    try {
      const url = new URL(address);
      if (url.username || url.password || url.hash) return null;
      if (value.mode === 'LOCAL_TEST') return url.protocol === 'http:' && url.hostname === '127.0.0.1' ? url.href : null;
      return url.origin === 'https://www.mercadopago.com.pe' && url.pathname === '/subscriptions/checkout' ? url.href : null;
    } catch { return null; }
  }

  rememberCheckout(): void {
    if (this.school === null) return;
    try { sessionStorage.setItem(RETURN_KEY, JSON.stringify({ school: this.school, at: Date.now() })); } catch { /* sin almacenamiento */ }
  }

  methodLabel(brand: string | null | undefined, lastFour: string | null | undefined): string {
    if (!brand) return '';
    const name = this.brands[brand] ?? brand.charAt(0).toUpperCase() + brand.slice(1);
    return lastFour ? `${name} •••• ${lastFour}` : name;
  }

  confirmationTitle(action: Confirmation): string {
    return { prepare: 'Preparar el pago', method: 'Cambiar método de pago', cancel: 'Cancelar la renovación',
      'discard-method': 'Descartar el cambio de método' }[action];
  }

  private openCheckout(target: string): void {
    this.rememberCheckout();
    window.location.assign(target);
  }

  private returnedFromCheckout(school: number): boolean {
    let mark: { school?: number; at?: number } | null = null;
    try {
      mark = JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? 'null');
      sessionStorage.removeItem(RETURN_KEY);
    } catch { mark = null; }
    const recent = !!mark && mark.school === school && typeof mark.at === 'number' && Date.now() - mark.at < 30 * 60_000;
    return recent || this.query.has('preapproval_id');
  }

  /** Tras volver de Mercado Pago, consulta hasta que la autorización quede observada (máximo 2 minutos). */
  private startVerifying(): void {
    this.verifying.set(true);
    this.polling = timer(3000, 3000).pipe(takeUntil(this.selectionChange), takeUntilDestroyed(this.destroyRef)).subscribe(tick => {
      this.http.get<Billing>(`${this.url()}/billing`).pipe(takeUntil(this.selectionChange)).subscribe({
        next: value => {
          this.billing.set(value);
          const settled = value.authorization === 'authorized' && !value.methodChange || value.authorization === 'cancelled'
            || value.state === 'PAYMENT_PREPARED' || value.state === 'ACTIVE' && !value.methodChange;
          if (settled || tick >= 40) {
            this.stopPolling();
            this.loadInvoices();
            this.message.set(settled ? 'Autorización confirmada por Mercado Pago.'
              : 'Mercado Pago aún no confirma la autorización. Actualiza el estado en unos minutos.');
          }
        },
        error: () => { if (tick >= 40) this.stopPolling(); },
      });
    });
  }

  private stopPolling(): void {
    this.polling?.unsubscribe();
    this.polling = null;
    this.verifying.set(false);
  }

  private url(): string { return `${this.api}/institutions/${this.school}/subscription/v1`; }

  private read<T>(source: Observable<T>, next: (value: T) => void, finish = () => {}): void {
    source.pipe(takeUntil(this.selectionChange), takeUntilDestroyed(this.destroyRef), finalize(finish))
      .subscribe({ next, error: failure => this.report(failure) });
  }

  private report(failure: HttpErrorResponse): void {
    const reason = typeof failure.error?.message === 'string' && failure.status === 409 ? failure.error.message : '';
    this.issue.set(failure.status === 403 ? 'Esta acción requiere la representación comercial vigente del colegio.'
      : failure.status === 404 ? 'La suscripción solicitada no está disponible para esta cuenta.'
      : failure.status === 409 ? reason || 'La operación no está disponible en el estado actual de la suscripción.'
      : 'No se pudo consultar o actualizar la suscripción. Vuelve a intentarlo.');
  }
}
