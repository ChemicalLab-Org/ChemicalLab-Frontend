import { Injectable, inject } from '@angular/core';
import { HttpBackend, HttpClient } from '@angular/common/http';
import { catchError, EMPTY, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';

/**
 * Despierta el backend alojado con suspensión por inactividad (Render gratuito) cuando alguien abre el acceso.
 *
 * Envía una sola petición a /api/health por carga de la página, sin reintentos ni sondeo periódico: el
 * servidor arranca mientras la persona escribe sus credenciales y vuelve a dormirse tras el periodo de
 * inactividad del proveedor. Solo se activa con `wakeServerOnLogin` (configuración `render`).
 */
@Injectable({ providedIn: 'root' })
export class ServerWakeService {
  // HttpBackend evita los interceptores: la petición no lleva credenciales ni dispara flujos de sesión.
  private readonly http = new HttpClient(inject(HttpBackend));
  private requested = false;

  wakeOnce(): void {
    if (this.requested || !wakeEnabled()) {
      return;
    }
    this.requested = true;
    this.http.get(`${environment.apiUrl}/health`).pipe(
      timeout(120_000),
      catchError(() => EMPTY),
    ).subscribe();
  }
}

function wakeEnabled(): boolean {
  return (environment as { wakeServerOnLogin?: boolean }).wakeServerOnLogin === true;
}
