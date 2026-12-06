import { HttpErrorResponse } from '@angular/common/http';

/**
 * Mensaje único cuando el servidor no pudo atender una operación de acceso por una causa ajena a las credenciales:
 * arranque en frío del plan gratuito, base de datos lenta o auditoría obligatoria sin confirmar. No sugiere que la
 * contraseña sea incorrecta ni que haya que cambiarla.
 */
export const SERVER_UNAVAILABLE_TITLE = 'El servidor no está disponible';
export const SERVER_UNAVAILABLE_MESSAGE = 'El servidor está arrancando o saturado; reintenta en unos segundos.';

/** 500/503 del servidor, 502/504 del proxy del hosting y 0 cuando la conexión no llegó a completarse (arranque en frío). */
export function isServerUnavailable(error: unknown): boolean {
  return error instanceof HttpErrorResponse && [0, 500, 502, 503, 504].includes(error.status);
}
