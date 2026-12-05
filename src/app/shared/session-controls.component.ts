import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/services/auth.service';

@Component({
  selector: 'app-session-controls',
  imports: [RouterLink],
  template: `
    @if (auth.isAuthenticated() && needsControls()) {
      <nav aria-label="Seguridad de la cuenta">
        @if (!isSetup()) {
          <a routerLink="/privacidad">Privacidad</a>
        @if (auth.currentUser()?.role === 'ESTUDIANTE' && !auth.currentUser()?.institutionalInstallation && !auth.requiresPasswordChange()) {
          <a routerLink="/evaluations/results">Mis resultados</a>
        }
        <a routerLink="/auth/change-password">Cambiar contraseña</a>
        }
        <button type="button" (click)="logout(false)">Cerrar sesión</button>
        <button type="button" (click)="logout(true)">Cerrar todas las sesiones</button>
      </nav>
    }
    @if (auth.sessionNotice(); as notice) {
      <p role="status">{{ notice }}</p>
    }
  `,
  styles: `
    :host { display: block; background: #f8fafc; color: #16334a; }
    nav { display: flex; flex-wrap: wrap; justify-content: center; gap: 1rem; padding: 1rem; }
    a, button { font: inherit; color: inherit; background: white; border: 1px solid #9caebc;
      border-radius: .4rem; padding: .6rem .9rem; cursor: pointer; }
    p { position: fixed; z-index: 30; inset: auto 1rem 1rem auto; margin: 0; padding: .8rem 1rem;
      max-width: min(24rem, calc(100vw - 2rem)); border: 1px solid #9caebc; border-radius: .5rem;
      background: white; box-shadow: 0 4px 18px #16334a26; }
  `,
})
export class SessionControlsComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  needsControls(): boolean {
    if (this.auth.requiresPasswordChange() || this.router.currentNavigation()
        || !this.router.lastSuccessfulNavigation()) return false;
    const route = this.router.routerState.snapshot.root.firstChild;
    if (!route) return false;
    const placement = route.data['accountControls'];
    if (placement === 'teacher') return !this.auth.currentUser()?.institutionalInstallation;
    return placement !== 'sidebar' && placement !== 'hidden';
  }

  isSetup(): boolean {
    return this.auth.requiresPasswordChange() || this.router.url.startsWith('/auth/completar-acceso') || this.router.url.startsWith('/auth/change-password');
  }
  logout(all: boolean): void {
    this.auth.logout(all);
    void this.router.navigateByUrl('/auth/login');
  }
}
