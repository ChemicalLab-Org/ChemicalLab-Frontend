import { Component, inject } from '@angular/core';
import { AuthService } from '../core/services/auth.service';

/**
 * Avisos globales de sesión (p. ej. sesión cerrada en otro dispositivo).
 * <p>
 * Las acciones de cuenta (Privacidad, Cambiar contraseña, Cerrar sesión y Cerrar todas las sesiones)
 * viven en el menú lateral de cada panel; aquí solo se muestra el aviso.
 */
@Component({
  selector: 'app-session-controls',
  template: `
    @if (auth.sessionNotice(); as notice) {
      <p role="status">{{ notice }}</p>
    }
  `,
  styles: `
    p { position: fixed; z-index: 30; inset: auto 1rem 1rem auto; margin: 0; padding: .8rem 1rem;
      max-width: min(24rem, calc(100vw - 2rem)); border: 1px solid #9caebc; border-radius: .5rem;
      background: white; color: #16334a; box-shadow: 0 4px 18px #16334a26; }
  `,
})
export class SessionControlsComponent {
  readonly auth = inject(AuthService);
}
