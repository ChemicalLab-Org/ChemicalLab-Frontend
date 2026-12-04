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
    expect(page.textContent).toContain('cobros están deshabilitados');
    http.verify();
  });

  it('abre la primera página del gestor y reinicia el cursor al filtrar por creador', () => {
    const { view, http, school } = setup(true, false);
    http.expectOne(school + '/summary').flush({});
    http.expectOne(school + '/permissions').flush({ users: true, roles: false, academic: false, library: false });
    expect(view.nav().map(item => item.label)).toEqual(['Inicio', 'Usuarios', 'Docentes', 'Alumnos']);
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
});
