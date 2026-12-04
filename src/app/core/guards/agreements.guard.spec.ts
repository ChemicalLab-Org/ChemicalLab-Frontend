import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Observable } from 'rxjs';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../services/auth.service';
import { agreementsGuard, passwordChangeEntryGuard } from './agreements.guard';

describe('resumable initial-access routing', () => {
  let http: HttpTestingController;
  let temporary: boolean;
  let valid: boolean;
  beforeEach(() => {
    temporary = false; valid = true;
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: AuthService, useValue: { hasValidSession: () => valid, requiresPasswordChange: () => temporary } }] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  const guard = (institutionalPendingAllowed = false) => TestBed.runInInjectionContext(() =>
    agreementsGuard({ data: { institutionalPendingAllowed } } as never, {} as never));
  const path = (tree: UrlTree) => TestBed.inject(Router).serializeUrl(tree);
  it('uses the resumable route for temporary accounts before requesting any agreements', () => {
    temporary = true; expect(path(guard() as UrlTree)).toBe('/auth/completar-acceso'); http.expectNone('/api/agreements/account');
  });
  it.each([true, false])('routes an existing account with globalBlocked=%s', blocked => {
    let result: unknown; (guard() as Observable<unknown>).subscribe(value => result = value);
    http.expectOne('/api/agreements/account').flush({ enabled: true, globalBlocked: blocked, items: [] });
    expect(blocked ? path(result as UrlTree) : result).toBe(blocked ? '/auth/completar-acceso' : true);
  });
  it.each([[false, false], [true, true], [true, false]])(
    'checks pending institutional terms with school route=%s and global block=%s', (schoolRoute, globalBlocked) => {
      let result: unknown;
      (guard(schoolRoute) as Observable<unknown>).subscribe(value => result = value);
      http.expectOne('/api/agreements/account').flush({ enabled: true, globalBlocked, institutionalPending: true, items: [] });
      if (schoolRoute && !globalBlocked) expect(result).toBe(true);
      else expect(path(result as UrlTree)).toBe('/auth/completar-acceso');
    });
  it('does not route to an academic page if conditions cannot be checked', () => {
    let result: unknown; (guard() as Observable<unknown>).subscribe(value => result = value);
    http.expectOne('/api/agreements/account').flush({}, { status: 503, statusText: 'Unavailable' });
    expect(path(result as UrlTree)).toBe('/auth/completar-acceso');
  });
  it('keeps an old password-change link resumable for temporary credentials', () => {
    temporary = true;
    expect(path(TestBed.runInInjectionContext(() => passwordChangeEntryGuard({} as never, {} as never)) as UrlTree)).toBe('/auth/completar-acceso');
    temporary = false;
    expect(TestBed.runInInjectionContext(() => passwordChangeEntryGuard({} as never, {} as never))).toBe(true);
  });
  it('requires login for a missing or expired session', () => {
    valid = false; expect(path(guard() as UrlTree)).toBe('/auth/login'); http.expectNone('/api/agreements/account');
  });
});
