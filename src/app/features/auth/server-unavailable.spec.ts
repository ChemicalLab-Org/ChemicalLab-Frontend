import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { authInterceptor } from '../../core/interceptors/auth.interceptor';
import { AgreementOverview } from '../../core/services/agreements.service';
import { SERVER_UNAVAILABLE_MESSAGE, SERVER_UNAVAILABLE_TITLE, isServerUnavailable } from '../../shared/utils/server-availability';
import { LoginComponent } from './login/login.component';
import { ChangePasswordComponent } from './change-password/change-password.component';
import { HttpErrorResponse } from '@angular/common/http';

const WRONG_PASSWORD = /incorrect|inválid|invalid|no coincide|expirado/i;
const unavailable = [
  { status: 500, body: { status: 500, message: 'No se pudo guardar la operación.' } },
  { status: 503, body: { status: 503, code: 'AUDIT_UNAVAILABLE', message: 'No se pudo confirmar la operación. Inténtalo de nuevo.' } },
  { status: 503, body: { status: 503, code: 'AUTH_LIMITS_UNAVAILABLE', message: 'La autenticación no está disponible temporalmente.' } },
  { status: 502, body: null },
  { status: 504, body: null },
];

describe('servidor arrancando o saturado en el acceso', () => {
  it('reconoce los fallos del servidor y no las respuestas de validación', () => {
    for (const status of [0, 500, 502, 503, 504]) expect(isServerUnavailable(new HttpErrorResponse({ status }))).toBe(true);
    for (const status of [400, 401, 403, 404, 409, 429]) expect(isServerUnavailable(new HttpErrorResponse({ status }))).toBe(false);
    expect(isServerUnavailable(new Error('x'))).toBe(false);
  });

  describe('inicio de sesión', () => {
    let http: HttpTestingController;
    let fixture: ComponentFixture<LoginComponent>;
    beforeEach(() => {
      sessionStorage.clear(); localStorage.clear();
      TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(), provideRouter([])] });
      http = TestBed.inject(HttpTestingController);
      vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      fixture = TestBed.createComponent(LoginComponent);
      fixture.detectChanges();
    });
    afterEach(() => { fixture.destroy(); http.verify(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });
    const alert = () => fixture.nativeElement.querySelector('[role=alert]') as HTMLElement | null;
    function submit() {
      fixture.componentInstance.form.setValue({ usernameOrEmail: `cuenta-${Math.random()}`, password: 'frase-ficticia' });
      fixture.componentInstance.onSubmit();
      return http.expectOne('/api/auth/login');
    }

    for (const { status, body } of unavailable) {
      it(`muestra el mensaje de servidor ocupado ante ${status}${body?.code ? ' ' + body.code : ''}, sin sugerir contraseña incorrecta`, () => {
        submit().flush(body, { status, statusText: 'Error', headers: { 'Retry-After': '30' } });
        fixture.detectChanges();
        expect(alert()?.textContent).toContain(SERVER_UNAVAILABLE_MESSAGE);
        expect(alert()?.textContent).toContain(SERVER_UNAVAILABLE_TITLE);
        expect(alert()?.textContent).not.toMatch(WRONG_PASSWORD);
        expect(alert()?.textContent).not.toContain('No pudimos iniciar sesión');
        expect(alert()?.textContent).not.toContain('Error del servidor, intenta nuevamente');
      });
    }

    it('una conexión que no llegó a completarse (arranque en frío) usa el mismo mensaje', () => {
      submit().error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
      fixture.detectChanges();
      expect(alert()?.textContent).toContain(SERVER_UNAVAILABLE_MESSAGE);
    });

    it('un 401 sigue indicando credenciales incorrectas y se limpia el aviso de servidor al corregir el usuario', () => {
      submit().flush({ code: 'LOGIN_INVALID' }, { status: 401, statusText: 'Unauthorized' });
      fixture.detectChanges();
      expect(alert()?.textContent).toContain('Usuario o contraseña incorrectos');
      expect(alert()?.textContent).not.toContain(SERVER_UNAVAILABLE_MESSAGE);
      submit().flush(null, { status: 503, statusText: 'Unavailable' });
      fixture.detectChanges();
      expect(alert()?.textContent).toContain(SERVER_UNAVAILABLE_MESSAGE);
      fixture.componentInstance.form.get('usernameOrEmail')!.setValue('otra-cuenta');
      fixture.detectChanges();
      expect(alert()).toBeNull();
    });
  });

  describe('configura tu cuenta', () => {
    let http: HttpTestingController;
    let auth: AuthService;
    let fixture: ComponentFixture<ChangePasswordComponent>;
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = `h.${btoa(JSON.stringify({ exp, jti: 'a', cv: 0 }))}.s`;
    const overview: AgreementOverview = { enabled: true, globalBlocked: true, items: [{
      document: { id: 1, code: 'terms', kind: 'TERMS', version: 1, title: 'Condiciones', sha256: 'a'.repeat(64), changeSummary: 'x',
        publishedAt: '2026-11-30T12:00:00Z', institutionId: null, institutionName: null, required: true },
      subjectId: 1, decisionAuthority: 'SELF', currentAction: null }] };
    beforeEach(async () => {
      sessionStorage.clear(); localStorage.clear();
      TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(),
        provideRouter([]), { provide: ActivatedRoute, useValue: { snapshot: { data: { onboarding: true } } } }] });
      http = TestBed.inject(HttpTestingController); auth = TestBed.inject(AuthService);
      vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      auth.login({ usernameOrEmail: 'cuenta', password: 'temporal' }).subscribe();
      http.expectOne('/api/auth/login').flush({ token, tokenType: 'Bearer', userId: 1, username: 'cuenta', role: 'DOCENTE', active: true,
        temporaryPassword: true, institutionalInstallation: true });
      fixture = TestBed.createComponent(ChangePasswordComponent);
      fixture.detectChanges();
      http.expectOne('/api/agreements/account').flush(overview);
      await fixture.whenStable(); fixture.detectChanges();
    });
    afterEach(() => { fixture.destroy(); http.verify(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });
    const alert = () => fixture.nativeElement.querySelector('[role=alert]') as HTMLElement | null;
    function submit() {
      fixture.componentInstance.form.setValue({ currentPassword: 'temporal', newPassword: 'Una frase personal nueva 2026', confirmPassword: 'Una frase personal nueva 2026' });
      (fixture.nativeElement.querySelector('#accept-access-terms') as HTMLInputElement).click(); fixture.detectChanges();
      fixture.componentInstance.onSubmit();
      return http.expectOne('/api/auth/change-temporary-password');
    }

    for (const { status, body } of unavailable) {
      it(`muestra el mensaje de servidor ocupado ante ${status}${body?.code ? ' ' + body.code : ''}, y no «No se pudo guardar la contraseña»`, () => {
        submit().flush(body, { status, statusText: 'Error', headers: { 'Retry-After': '30' } });
        fixture.detectChanges();
        expect(alert()?.textContent).toContain(SERVER_UNAVAILABLE_MESSAGE);
        expect(alert()?.textContent).toContain(SERVER_UNAVAILABLE_TITLE);
        expect(alert()?.textContent).not.toContain('No se pudo guardar la contraseña');
        expect(alert()?.textContent).not.toContain('No se pudo confirmar el registro');
        expect(alert()?.textContent).not.toMatch(WRONG_PASSWORD);
      });
    }

    it('una contraseña actual incorrecta (400) conserva su mensaje propio', () => {
      submit().flush({ code: 'CURRENT_PASSWORD_INVALID', message: 'x' }, { status: 400, statusText: 'Bad Request' });
      fixture.detectChanges();
      expect(alert()?.textContent).toContain('La contraseña actual es incorrecta');
      expect(alert()?.textContent).not.toContain(SERVER_UNAVAILABLE_MESSAGE);
    });
  });
});
