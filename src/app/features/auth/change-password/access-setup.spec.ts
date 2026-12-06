import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/services/auth.service';
import { authInterceptor } from '../../../core/interceptors/auth.interceptor';
import { AgreementDocument, AgreementItem, AgreementOverview } from '../../../core/services/agreements.service';
import { ChangePasswordComponent } from './change-password.component';

describe('initial access with personal terms', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let router: Router;
  let fixture: ComponentFixture<ChangePasswordComponent>;
  const routeData = { onboarding: true };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = (id: string) => `h.${btoa(JSON.stringify({ exp: expires, jti: id, cv: 0 }))}.s`;
  const document = (id: number, kind: AgreementDocument['kind'] = 'TERMS', version = 1): AgreementDocument => ({
    id, code: kind.toLowerCase(), kind, version, title: kind === 'TERMS' ? 'Condiciones de la cuenta' : 'Documento de ensayo',
    sha256: 'a'.repeat(64), changeSummary: 'Versión para la prueba', publishedAt: '2026-11-30T12:00:00Z',
    institutionId: null, institutionName: null, required: kind === 'TERMS',
  });
  const term = (id = 1, version = 1): AgreementItem => ({ document: document(id, 'TERMS', version), subjectId: 1, decisionAuthority: 'SELF', currentAction: null });
  const state = (blocked = true, item = term()): AgreementOverview => ({ enabled: true, globalBlocked: blocked, items: [
    { ...item, currentAction: blocked ? null : 'ACCEPT' },
    { document: document(2, 'NOTICE'), subjectId: 1, decisionAuthority: 'SELF', currentAction: null },
    { document: { ...document(3, 'INSTITUTIONAL'), institutionId: 10, institutionName: 'School A', required: true }, subjectId: null, decisionAuthority: 'INSTITUTION', currentAction: null },
    { document: document(4, 'CONSENT'), subjectId: 2, decisionAuthority: 'GUARDIAN', currentAction: null },
  ] });

  beforeEach(() => {
    sessionStorage.clear(); localStorage.clear(); routeData.onboarding = true;
    TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(),
      provideRouter([]), { provide: ActivatedRoute, useValue: { snapshot: { data: routeData } } }] });
    http = TestBed.inject(HttpTestingController); auth = TestBed.inject(AuthService); router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  });
  afterEach(() => { fixture?.destroy(); http.verify(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });

  async function start(temporary = true, overview = state()) {
    auth.login({ usernameOrEmail: 'local-account', password: 'temporary-phrase' }).subscribe();
    http.expectOne('/api/auth/login').flush({ token: token('before'), tokenType: 'Bearer', userId: 1,
      username: 'local-account', role: 'DOCENTE', active: true, temporaryPassword: temporary, institutionalInstallation: true });
    fixture = TestBed.createComponent(ChangePasswordComponent);
    fixture.detectChanges();
    http.expectOne('/api/agreements/account').flush(overview);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }
  function password() {
    fixture.componentInstance.form.setValue({ currentPassword: 'temporary-phrase', newPassword: 'A new personal phrase 2026', confirmPassword: 'A new personal phrase 2026' });
    fixture.detectChanges();
  }
  function check() {
    (fixture.nativeElement.querySelector('#accept-access-terms') as HTMLInputElement).click(); fixture.detectChanges();
  }
  function changed() {
    const request = http.expectOne('/api/auth/change-temporary-password');
    expect(request.request.body).toEqual({ currentPassword: 'temporary-phrase', newPassword: 'A new personal phrase 2026', confirmPassword: 'A new personal phrase 2026' });
    request.flush({ token: token('after'), tokenType: 'Bearer', temporaryPassword: false });
  }
  function decision(id = 1) { return http.expectOne(`/api/agreements/account/versions/${id}/decisions`); }
  function accepted() { http.expectOne('/api/agreements/account').flush(state(false)); fixture.detectChanges(); }

  it('requires an unchecked personal checkbox before changing the password, without accepting notices, school contracts or consents', async () => {
    await start(); password();
    expect(fixture.nativeElement.querySelector('#accept-access-terms').checked).toBe(false);
    expect(fixture.nativeElement.querySelector('button[type=submit]').disabled).toBe(true);
    expect(fixture.nativeElement.textContent).not.toContain('School A');
    fixture.componentInstance.onSubmit(); http.expectNone('/api/auth/change-temporary-password');
    check(); fixture.componentInstance.onSubmit(); changed();
    const request = decision();
    expect(request.request.headers.get('Authorization')).toBe('Bearer ' + token('after'));
    expect(request.request.body).toEqual({ subjectId: 1, action: 'ACCEPT', requestId: expect.any(String) });
    request.flush({ id: 100 }); accepted();
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/dashboard']);
    http.expectNone('/api/agreements/account/versions/2/decisions');
    http.expectNone('/api/agreements/account/versions/3/decisions');
    http.expectNone('/api/agreements/account/versions/4/decisions');
  });

  it('requires independent personal and institutional confirmations and resumes after a version conflict', async () => {
    const schoolState: AgreementOverview = { ...state(), institutionalPending: true };
    await start(true, schoolState); password();
    const schoolCheckbox = () => fixture.nativeElement.querySelector('#accept-school-terms') as HTMLInputElement;
    expect(schoolCheckbox().checked).toBe(false);
    check();
    fixture.componentInstance.onSubmit();
    http.expectNone('/api/auth/change-temporary-password');
    schoolCheckbox().click(); fixture.detectChanges();
    fixture.componentInstance.onSubmit(); changed();
    const personal = decision();
    expect(personal.request.body.subjectId).toBe(1);
    personal.flush({ id: 301 });
    const school = decision(3);
    expect(school.request.body.subjectId).toBeNull();
    school.flush({ message: 'Versión actualizada' }, { status: 409, statusText: 'Conflict' });
    const current = { ...state(false), institutionalPending: true };
    current.items[2] = { ...current.items[2], document: { ...current.items[2].document, id: 6, version: 2 } };
    http.expectOne('/api/agreements/account').flush(current);
    fixture.detectChanges();
    expect(schoolCheckbox().checked).toBe(false);
    expect(fixture.nativeElement.querySelector('#currentPassword')).toBeNull();
    schoolCheckbox().click(); fixture.detectChanges();
    fixture.componentInstance.onSubmit();
    http.expectNone('/api/auth/change-temporary-password');
    const confirmed = decision(6);
    expect(confirmed.request.body.requestId).not.toBe(school.request.body.requestId);
    confirmed.flush({ id: 302 });
    http.expectOne('/api/agreements/account').flush({ ...current, institutionalPending: false });
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/dashboard']);
  });

  it('retries a failed acceptance using the same UUID and new session without changing the saved password again', async () => {
    await start(); password(); check(); fixture.componentInstance.onSubmit(); changed();
    const first = decision(); const key = first.request.body.requestId;
    first.flush({}, { status: 503, statusText: 'Unavailable' }); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#currentPassword')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Tu contraseña ya está guardada');
    expect(router.navigate).not.toHaveBeenCalled();
    fixture.componentInstance.onSubmit();
    const retry = decision(); expect(retry.request.body.requestId).toBe(key);
    http.expectNone('/api/auth/change-temporary-password'); retry.flush({ id: 100 }); accepted();
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/dashboard']);
  });

  it('shows terms alone for an existing account and does not force a password reset', async () => {
    await start(false);
    expect(fixture.nativeElement.querySelector('#currentPassword')).toBeNull();
    check(); fixture.componentInstance.onSubmit();
    http.expectNone('/api/auth/change-temporary-password'); decision().flush({ id: 101 }); accepted();
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/dashboard']);
  });

  it('requires a new explicit check when the document version changes during acceptance', async () => {
    await start(false); check(); fixture.componentInstance.onSubmit();
    const old = decision(); const oldKey = old.request.body.requestId;
    old.flush({ message: 'Version changed' }, { status: 409, statusText: 'Conflict' });
    http.expectOne('/api/agreements/account').flush(state(true, term(5, 2))); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#accept-access-terms').checked).toBe(false);
    fixture.componentInstance.onSubmit(); http.expectNone('/api/agreements/account/versions/5/decisions');
    check(); fixture.componentInstance.onSubmit(); const current = decision(5);
    expect(current.request.body.requestId).not.toBe(oldKey); current.flush({ id: 102 });
    http.expectOne('/api/agreements/account').flush(state(false, term(5, 2))); fixture.detectChanges();
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/dashboard']);
  });

  it('resumes directly at the panel when acceptance was already persisted before a refresh', async () => {
    await start(false, state(false));
    expect(fixture.nativeElement.querySelector('#accept-access-terms')).toBeNull();
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/dashboard']);
    http.expectNone('/api/auth/change-temporary-password');
  });

  it('does not manufacture authority for an account awaiting representation verification', async () => {
    const overview = state(); overview.items[0].decisionAuthority = null;
    await start(false, overview);
    expect(fixture.nativeElement.querySelector('#accept-access-terms')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Tu colegio debe completar la verificación');
    fixture.componentInstance.onSubmit(); http.expectNone('/api/agreements/account/versions/1/decisions');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('keeps the password form and checkbox unchanged while reading the pinned terms in a dialog', async () => {
    await start(); password();
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    dialog.showModal = vi.fn(); dialog.close = vi.fn();
    const link = [...fixture.nativeElement.querySelectorAll('button')].find((node: any) => node.textContent.trim() === 'los términos de uso') as HTMLButtonElement;
    link.click();
    http.expectOne('/api/agreements/account/versions/1').flush({ document: document(1), body: 'Complete text for this exact version.' }); fixture.detectChanges();
    expect(dialog.showModal).toHaveBeenCalledOnce();
    expect(dialog.textContent).toContain('Complete text for this exact version.');
    expect(fixture.componentInstance.form.getRawValue().newPassword).toBe('A new personal phrase 2026');
    expect(fixture.nativeElement.querySelector('#accept-access-terms').checked).toBe(false);
    http.expectNone('/api/agreements/account/versions/1/decisions');
  });

  it('accepts with the single checkbox without opening or finishing any document, and links the privacy notice rather than the family one', async () => {
    const family = { document: { ...document(5, 'NOTICE'), code: 'informacion-y-autorizaciones-familiares', title: 'Información familiar' }, subjectId: 1, decisionAuthority: 'SELF' as const, currentAction: null };
    const privacy = { document: { ...document(6, 'NOTICE'), code: 'aviso-de-privacidad', title: 'Aviso de privacidad' }, subjectId: 1, decisionAuthority: 'SELF' as const, currentAction: null };
    const overview = state(); overview.items = [overview.items[0], family, privacy];
    await start(true, overview); password();
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    dialog.showModal = vi.fn(); dialog.close = vi.fn();
    const noticeLink = [...fixture.nativeElement.querySelectorAll('button')].find((node: any) => node.textContent.trim() === 'aviso de privacidad') as HTMLButtonElement;
    noticeLink.click();
    http.expectOne('/api/agreements/account/versions/6').flush({ document: privacy.document, body: '## Uno\n\nTexto.\n\n## Dos\n\nTexto.' }); fixture.detectChanges();
    expect(dialog.querySelector('[role=progressbar]')).not.toBeNull();
    expect(dialog.querySelector('nav[aria-label="Índice del documento"]')).not.toBeNull();
    expect(dialog.querySelector('.document-body')!.getAttribute('tabindex')).toBe('0');
    expect(fixture.componentInstance.accessTerms()!.canContinue()).toBe(false);
    check();
    expect(fixture.componentInstance.accessTerms()!.canContinue()).toBe(true);
  });

  it('keeps the current session and permits correction after an invalid current password', async () => {
    await start(); password(); check(); fixture.componentInstance.onSubmit();
    http.expectOne('/api/auth/change-temporary-password').flush({ code: 'CURRENT_PASSWORD_INVALID' }, { status: 400, statusText: 'Bad Request' }); fixture.detectChanges();
    expect(auth.getToken()).toBe(token('before'));
    expect(fixture.nativeElement.querySelector('#currentPassword')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#accept-access-terms').checked).toBe(true);
    http.expectNone('/api/agreements/account/versions/1/decisions');
  });

  it('fails closed when the overview cannot be loaded and permits an explicit retry', async () => {
    auth.login({ usernameOrEmail: 'local-account', password: 'temporary-phrase' }).subscribe();
    http.expectOne('/api/auth/login').flush({ token: token('before'), tokenType: 'Bearer', userId: 1, role: 'DOCENTE', active: true, temporaryPassword: true });
    fixture = TestBed.createComponent(ChangePasswordComponent); fixture.detectChanges();
    http.expectOne('/api/agreements/account').flush({}, { status: 503, statusText: 'Unavailable' }); await fixture.whenStable(); password();
    expect(fixture.nativeElement.querySelector('button[type=submit]').disabled).toBe(true);
    fixture.componentInstance.onSubmit(); http.expectNone('/api/auth/change-temporary-password');
    fixture.componentInstance.accessTerms()!.load(); http.expectOne('/api/agreements/account').flush(state()); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#accept-access-terms').checked).toBe(false);
  });

  it('preserves ordinary password changes when the agreements module is disabled', async () => {
    routeData.onboarding = false;
    await start(false, { enabled: false, globalBlocked: false, items: [] }); password();
    expect(fixture.nativeElement.querySelector('#accept-access-terms')).toBeNull();
    fixture.componentInstance.onSubmit(); changed();
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/dashboard']);
    http.expectNone('/api/agreements/account/versions/1/decisions');
  });
});
