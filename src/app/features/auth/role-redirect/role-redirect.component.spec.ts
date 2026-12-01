import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/services/auth.service';
import { RoleRedirectComponent } from './role-redirect.component';
import { UserRole } from '../../../shared/models';

describe('landing after initial access', () => {
  let role: UserRole;
  let native: boolean;
  let temporary: boolean;
  let router: Router;
  beforeEach(() => {
    role = 'DOCENTE'; native = true; temporary = false;
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthService, useValue: {
      currentRole: () => role, currentUser: () => ({ institutionalInstallation: native }), requiresPasswordChange: () => temporary,
    } }] });
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true); vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  });
  it.each(['DOCENTE', 'ESTUDIANTE'] as const)('opens the native academic route for an institutional %s', async value => {
    role = value; const fixture = TestBed.createComponent(RoleRedirectComponent); await fixture.whenStable();
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/evaluaciones-institucionales');
    expect(router.navigate).not.toHaveBeenCalled(); fixture.destroy();
  });
  it.each([{ role: 'DOCENTE', path: '/teacher-dashboard' }, { role: 'ESTUDIANTE', path: '/student-dashboard' }] as const)(
    'preserves the ordinary $role landing in a legacy installation', async value => {
      role = value.role; native = false; const fixture = TestBed.createComponent(RoleRedirectComponent); await fixture.whenStable();
      expect(router.navigate).toHaveBeenCalledExactlyOnceWith([value.path]); fixture.destroy();
    });
  it.each(['DOCENTE', 'ESTUDIANTE', 'INSTITUCIONAL'] as const)('requires initial setup first for temporary %s', async value => {
    role = value; temporary = true; const fixture = TestBed.createComponent(RoleRedirectComponent); await fixture.whenStable();
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/auth/completar-acceso'); fixture.destroy();
  });
  it('preserves the platform administration landing', async () => {
    role = 'ADMINISTRADOR'; const fixture = TestBed.createComponent(RoleRedirectComponent); await fixture.whenStable();
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/administracion-institucional'); fixture.destroy();
  });
});
