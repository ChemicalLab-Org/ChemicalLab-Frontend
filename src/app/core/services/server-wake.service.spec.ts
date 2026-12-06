import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { environment } from '../../../environments/environment';
import { ServerWakeService } from './server-wake.service';

describe('ServerWakeService', () => {
  const flags = environment as { wakeServerOnLogin?: boolean };
  const original = flags.wakeServerOnLogin;

  function setup(enabled: boolean) {
    flags.wakeServerOnLogin = enabled;
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    return { wake: TestBed.inject(ServerWakeService), http: TestBed.inject(HttpTestingController) };
  }

  afterEach(() => {
    flags.wakeServerOnLogin = original;
    TestBed.resetTestingModule();
  });

  it('envía una única petición de salud sin credenciales por carga de página', () => {
    const { wake, http } = setup(true);
    wake.wakeOnce();
    wake.wakeOnce();
    const request = http.expectOne(`${environment.apiUrl}/health`);
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ status: 'UP' });
    http.verify();
  });

  it('no hace nada si la configuración no lo habilita', () => {
    const { wake, http } = setup(false);
    wake.wakeOnce();
    http.expectNone(`${environment.apiUrl}/health`);
    http.verify();
  });

  it('ignora el error si el servidor todavía no responde', () => {
    const { wake, http } = setup(true);
    wake.wakeOnce();
    http.expectOne(`${environment.apiUrl}/health`).flush('starting', { status: 503, statusText: 'Service Unavailable' });
    http.verify();
  });
});
