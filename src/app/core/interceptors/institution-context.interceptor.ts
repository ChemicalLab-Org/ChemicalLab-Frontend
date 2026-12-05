import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';
import { InstitutionContextService } from '../services/institution-context.service';

const SCOPED = /\/institutions\/(\d+)\/classes\/(\d+)(?:\/|$|\?)/;

/**
 * Un 403 en una ruta de colegio y sección indica que el permiso pudo cambiar (rol retirado, colegio
 * suspendido): el contexto vuelve a consultar sus colegios y retira la sección si ya no corresponde.
 */
export const institutionContextInterceptor: HttpInterceptorFn = (req, next) => {
  const scope = SCOPED.exec(req.url);
  if (!scope) return next(req);
  const context = inject(InstitutionContextService);
  return next(req).pipe(tap({
    error: (failure: unknown) => {
      if (failure instanceof HttpErrorResponse && failure.status === 403) {
        context.notifyForbidden(Number(scope[1]), Number(scope[2]));
      }
    },
  }));
};
