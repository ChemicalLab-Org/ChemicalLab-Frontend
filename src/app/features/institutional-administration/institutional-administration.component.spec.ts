import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { InstitutionalAdministrationComponent } from './institutional-administration.component';

describe('Administración del colegio', () => {
  function setup(active: boolean, principal: boolean) {
    TestBed.configureTestingModule({
      imports: [InstitutionalAdministrationComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const fixture = TestBed.createComponent(InstitutionalAdministrationComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const base = '/api/institution-administration/v1';
    http.expectOne(base + '/access').flush({ enabled: true, adopted: true, platform: false });
    http.expectOne(base + '/institutions?after=0').flush({
      items: [{ id: 7, name: 'Colegio del Río', active, principal }], nextAfter: null,
    });
    return { fixture, http, view: fixture.componentInstance, school: '/api/institutions/7/administration/v1' };
  }

  it('muestra el colegio pendiente y los pasos del principal sin pedir permisos operativos', () => {
    const { fixture, http, school } = setup(false, true);
    http.expectOne(school + '/school-status').flush({
      administrative: 'PENDING', verified: false, accepted: false, term: 'NONE', paymentsEnabled: false,
    });
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('select')).toBeNull();
    expect(page.textContent).toContain('Colegio del Río');
    expect(page.textContent).toContain('Verificación pendiente');
    expect(page.textContent).toContain('Suscripción');
    expect(page.textContent).not.toContain('cobros están deshabilitados');
    http.verify();
  });

  it('abre la primera página del gestor y reinicia el cursor al filtrar por creador', () => {
    const { view, http, school } = setup(true, false);
    http.expectOne(school + '/summary').flush({});
    http.expectOne(school + '/permissions').flush({ users: true, roles: false, academic: false, library: false });
    expect(view.nav().map(item => item.label)).toEqual(['Inicio', 'Usuarios']);
    view.changeView('MEMBERS');
    const old = http.expectOne(school + '/users?after=0');
    view.filterCreated(true);
    expect(old.cancelled).toBe(true);
    http.expectOne(school + '/users?after=0&mine=true').flush({ items: [{ id: 8 }], nextAfter: 8 });
    view.loadRecords(8);
    http.expectOne(school + '/users?after=8&mine=true').flush({ items: [{ id: 9 }], nextAfter: null });
    expect(view.page().items.map(row => row.id)).toEqual([8, 9]);
    http.verify();
  });

  it('muestra el inicio y el fin guardados del período en hora de Lima', () => {
    const { fixture, view, http, school } = setup(true, false);
    http.expectOne(school + '/summary').flush({});
    http.expectOne(school + '/permissions').flush({ users: false, roles: false, academic: true, library: false });
    view.changeView('PERIODS');
    http.expectOne(school + '/records/PERIODS?after=0').flush({
      items: [{ id: 1, name: 'Período de prueba', valid_from: '2026-12-01T13:00:00Z',
        valid_until: '2026-12-31T23:00:00Z', open: true }],
      nextAfter: null,
    });
    fixture.detectChanges();
    const cells = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr td'),
      cell => cell.textContent?.replace(/\u00a0/g, ' ').trim());
    expect(cells.slice(1, 3)).toEqual(['1 dic. 2026, 8:00 a. m.', '31 dic. 2026, 6:00 p. m.']);
    http.verify();
  });

  it('permite corregir un usuario ocupado y repite la misma alta si se pierde la respuesta', () => {
    const { view, http, school } = setup(true, false);
    http.expectOne(school + '/summary').flush({});
    http.expectOne(school + '/permissions').flush({ users: true, roles: false, academic: false, library: false });
    view.changeView('MEMBERS');
    http.expectOne(school + '/users?after=0').flush({ items: [], nextAfter: null });
    view.showForm();
    const account = { role: 'DOCENTE' as const, displayName: 'María', username: 'María',
      temporaryPassword: 'Temporal para esta prueba' };
    view.createAccount(account);
    http.expectOne(school + '/teachers').flush({ message: 'Ese nombre de usuario ya existe.' },
      { status: 409, statusText: 'Conflict' });
    expect(view.editing).toBe(true);
    expect(view.error()).toContain('ya existe');
    expect(view.deliveryPending()).toBe(false);

    view.createAccount({ ...account, username: 'MarÍa.2' });
    const interrupted = http.expectOne(school + '/teachers');
    interrupted.error(new ProgressEvent('error'));
    expect(view.deliveryPending()).toBe(true);
    view.resumeDelivery();
    const retry = http.expectOne(school + '/teachers');
    expect(retry.request.body).toEqual(interrupted.request.body);
    retry.flush({ membershipId: 11, username: 'MarÍa.2' });
    http.expectOne(school + '/users?after=0').flush({ items: [], nextAfter: null });
    expect(view.credentials()).toEqual({ username: 'MarÍa.2', temporaryPassword: account.temporaryPassword });
    view.completeDelivery();
    expect(view.deliveryPending()).toBe(false);
    http.verify();
  });
});
