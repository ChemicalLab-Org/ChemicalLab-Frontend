import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Billing, InstitutionalSubscriptionsComponent, Invoice } from './institutional-subscriptions.component';

const root = '/api/institutions/1/subscription/v1';
const base: Billing = {
  mode: 'MERCADO_PAGO_TEST', paymentsEnabled: true, institutionId: 1, name: 'Colegio Fleming', state: 'TRIAL', detail: 'TRIAL',
  plan: { version: 1, name: 'ChemicalLab Institucional', currency: 'PEN', monthlyAmount: 99, activeUsers: 200, storageBytes: 2_000_000_000 },
  paymentPrepared: false, trialStart: '2026-11-20T20:30:00Z', trialEnd: '2099-12-20T20:30:00Z', firstChargeAt: null,
  nextCharge: null, nextAmount: null, currency: 'PEN', paymentMethod: null, lastRejection: null, authorization: null,
  paidUntil: null, courtesyUntil: null, canPrepare: true, canCancel: false, canChangeMethod: false, methodChange: null,
  checkoutUrl: null, activeUsers: 12, usedBytes: 150_000_000, administrativeActive: true, administrativeStatus: 'ENABLED',
};
const invoice: Invoice = {
  id: 7, date: '2027-01-20T20:30:00Z', periodStart: '2027-01-20T20:30:00Z', periodEnd: '2027-02-20T20:30:00Z', amount: 99,
  currency: 'PEN', status: 'APPROVED', paidAt: '2027-01-20T21:00:00Z', reference: 'PAY-1', rejectionCategory: null,
  brand: 'visa', lastFour: '1361',
};

async function render(billing: Partial<Billing>, items: Invoice[] = [], nextBefore: number | null = null) {
  await TestBed.configureTestingModule({
    imports: [InstitutionalSubscriptionsComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } }],
  }).compileComponents();
  const fixture = TestBed.createComponent(InstitutionalSubscriptionsComponent);
  fixture.componentRef.setInput('institutionId', 1);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne(root + '/billing').flush({ ...base, ...billing });
  http.expectOne(root + '/invoices').flush({ items, nextBefore });
  fixture.detectChanges();
  return { fixture, http, view: fixture.componentInstance, page: fixture.nativeElement as HTMLElement };
}

describe('panel de suscripción del colegio', () => {
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute('open', ''); });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute('open'); });
  });

  it('en prueba sin pago: explica que no se cobra hasta el fin de la prueba y prepara el pago con confirmación', async () => {
    const { fixture, http, view, page } = await render({});
    expect(page.querySelector('[data-testid="state-badge"]')?.textContent).toContain('En prueba');
    expect(page.textContent).toContain('Colegio Fleming');
    expect(page.textContent).toContain('Modo de pruebas');
    expect(page.textContent).toContain('No se cobrará nada hasta el 20/12/2099');
    expect(page.textContent).toContain('Hasta 200 usuarios activos');
    expect(page.querySelector('[role="progressbar"][aria-label="Avance de la prueba"]')).not.toBeNull();
    expect(page.textContent).toContain('Aún no hay facturas');
    const prepare = [...page.querySelectorAll('button')].find(b => b.textContent?.includes('Preparar pago'))!;
    prepare.click();
    fixture.detectChanges();
    expect(page.querySelector('dialog')?.textContent).toContain('No se cobrará nada hasta el');
    view.confirm();
    const checkout = http.expectOne(root + '/checkout');
    expect(checkout.request.body).toEqual({ confirmed: true });
    checkout.flush({});
    // Un enlace que no es el checkout oficial de Mercado Pago nunca se abre.
    http.expectOne(root + '/billing').flush({ ...base, checkoutUrl: 'https://example.org/subscriptions/checkout' });
    http.expectOne(root + '/invoices').flush({ items: [], nextBefore: null });
    fixture.detectChanges();
    expect(page.textContent).toContain('Estamos preparando el enlace de Mercado Pago');
    expect(page.querySelector('a[href*="example.org"]')).toBeNull();
    http.verify();
  });

  it('con pago preparado: muestra la fecha del primer cobro y la autorización sin tarjeta', async () => {
    const { page, http } = await render({ state: 'PAYMENT_PREPARED', detail: 'PAYMENT_PREPARED', paymentPrepared: true,
      firstChargeAt: '2099-12-20T20:30:00Z', nextCharge: '2099-12-20T20:30:00Z', authorization: 'authorized', canPrepare: false,
      canCancel: true, canChangeMethod: true });
    expect(page.querySelector('[data-testid="state-badge"]')?.textContent).toContain('Pago preparado');
    expect(page.textContent).toContain('Pago preparado: se cobrará el 20/12/2099');
    expect(page.textContent).toContain('Autorizado en Mercado Pago');
    expect(page.textContent).toContain('Cambiar método de pago');
    expect(page.textContent).not.toContain('Preparar pago');
    http.verify();
  });

  it('activo: próximo cobro, medio enmascarado, facturas con estado y paginación', async () => {
    const { page, http, fixture } = await render({ state: 'ACTIVE', detail: 'PAID', trialEnd: '2026-12-01T20:30:00Z',
      nextCharge: '2027-02-20T20:30:00Z', nextAmount: 99, paidUntil: '2027-02-20T20:30:00Z',
      paymentMethod: { brand: 'visa', lastFour: '1361' }, authorization: 'authorized', canPrepare: false, canCancel: true,
      mode: 'MERCADO_PAGO_LIVE' }, [invoice], 7);
    expect(page.querySelector('[data-testid="state-badge"]')?.textContent).toContain('Activo');
    expect(page.textContent).toContain('Próximo cobro');
    expect(page.textContent).toContain('20/02/2027');
    expect(page.querySelector('[data-testid="payment-method"]')?.textContent).toBe('Visa •••• 1361');
    expect(page.textContent).toContain('Pagado');
    expect(page.textContent).toContain('PAY-1');
    // En LIVE nunca aparece la cinta de pruebas.
    expect(page.textContent).not.toContain('Modo de pruebas');
    [...page.querySelectorAll('button')].find(b => b.textContent?.includes('Cargar anteriores'))!.click();
    http.expectOne(root + '/invoices?before=7').flush({ items: [{ ...invoice, id: 6, reference: 'PAY-0' }], nextBefore: null });
    fixture.detectChanges();
    expect(page.textContent).toContain('PAY-0');
    expect(page.textContent).not.toContain('Cargar anteriores');
    http.verify();
  });

  it('pago rechazado: aviso con la categoría y la acción de cambiar el método', async () => {
    const { page, http } = await render({ state: 'PAYMENT_FAILED', detail: 'AUTHORIZED_UNPAID', trialEnd: '2026-12-01T20:30:00Z',
      lastRejection: 'INSUFFICIENT_FUNDS', authorization: 'authorized', canPrepare: false, canChangeMethod: true,
      nextCharge: '2099-12-20T20:30:00Z' },
      [{ ...invoice, status: 'REJECTED', paidAt: null, rejectionCategory: 'INSUFFICIENT_FUNDS' }]);
    expect(page.querySelector('[data-testid="state-badge"]')?.textContent).toContain('Pago fallido');
    expect(page.querySelector('.alert-danger')?.textContent).toContain('Fondos insuficientes');
    expect(page.querySelector('.alert-danger button')?.textContent).toContain('Cambiar método de pago');
    expect(page.textContent).toContain('Rechazado');
    http.verify();
  });

  it('cancelación solicitada: conserva lo pagado y no ofrece cobros', async () => {
    const { page, http } = await render({ state: 'CANCELLATION_REQUESTED', detail: 'CANCELLED_PAID', trialEnd: '2026-12-01T20:30:00Z',
      paidUntil: '2027-02-20T20:30:00Z', canPrepare: false, canCancel: false }, [invoice]);
    expect(page.querySelector('[data-testid="state-badge"]')?.textContent).toContain('Cancelación solicitada');
    expect(page.textContent).toContain('Conservas el acceso pagado hasta el 20/02/2027');
    expect(page.textContent).not.toContain('Cancelar renovación');
    http.verify();
  });

  it('cancelar renovación pide confirmación y aclara que conserva lo pagado', async () => {
    const { page, http, view, fixture } = await render({ state: 'ACTIVE', detail: 'PAID', trialEnd: '2026-12-01T20:30:00Z',
      paidUntil: '2027-02-20T20:30:00Z', nextCharge: '2027-02-20T20:30:00Z', canPrepare: false, canCancel: true });
    [...page.querySelectorAll('button')].find(b => b.textContent?.includes('Cancelar renovación'))!.click();
    fixture.detectChanges();
    expect(page.querySelector('dialog')?.textContent).toContain('Conservas todo lo ya pagado');
    view.confirm();
    const cancel = http.expectOne(root + '/cancel-renewal');
    expect(cancel.request.body).toEqual({});
    cancel.flush({});
    http.expectOne(root + '/billing').flush({ ...base, state: 'CANCELLATION_REQUESTED', paidUntil: '2027-02-20T20:30:00Z', canPrepare: false });
    http.expectOne(root + '/invoices').flush({ items: [], nextBefore: null });
    fixture.detectChanges();
    expect(page.textContent).toContain('Renovación cancelada');
    http.verify();
  });

  it('cobros deshabilitados en el entorno: sin cinta de pruebas y con aviso', async () => {
    const { page, http } = await render({ mode: 'DISABLED', paymentsEnabled: false, canPrepare: false });
    expect(page.textContent).toContain('Los cobros están deshabilitados en este entorno');
    expect(page.textContent).not.toContain('Modo de pruebas');
    http.verify();
  });
});
