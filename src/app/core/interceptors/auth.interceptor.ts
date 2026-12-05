import { AuthRetryService, authRetryKey } from '../services/auth-retry.service';
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { TeacherScopeEvents } from '../services/teacher-scope-events.service';
import { environment } from '../../../environments/environment';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const retry = inject(AuthRetryService);
  const teacherScopes = inject(TeacherScopeEvents);
  if (!req.url.startsWith(`${environment.apiUrl}/`)) return next(req);
  const path = req.url.slice(environment.apiUrl.length).split('?')[0];
  const retryKey = authRetryKey(req.method, path, req.body);
  const context = retry.context();
  if (retryKey && retry.remaining(retryKey) > 0) return throwError(() => retry.error(retryKey));
  const isLogin = path === '/auth/login';
  const isSessionCheck = path === '/auth/me';
  const isLogout = path === '/auth/logout' || path === '/auth/logout-all';
  const isPublicAgreement = (req.method === 'GET' || req.method === 'HEAD')
    && (path === '/agreements/public' || path.startsWith('/agreements/public/'));
  const token = auth.getToken();
  const outgoing = !isLogin && !isPublicAgreement && token && !req.headers.has('Authorization')
    ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  return next(outgoing).pipe(catchError((error: unknown) => {
    if (retryKey && error instanceof HttpErrorResponse
      && (error.status === 429 || (error.status === 503 && error.error?.code === 'AUTH_LIMITS_UNAVAILABLE'))) {
      return throwError(() => retry.start(retryKey, error, context));
    }
    // Login/logout own their errors. Ignore late errors from replaced/revoked tokens.
    if (!isLogin && !isLogout && !isSessionCheck && !isPublicAgreement && token && token === auth.getToken()
      && error instanceof HttpErrorResponse) {
      const section = /^\/institutions\/(\d+)\/classes\/(\d+)\//.exec(path);
      if (section && error.status === 403) teacherScopes.notify(section[1], section[2]);
      if (error.status === 401) {
        auth.clearLocalSession();
        if (!router.url.startsWith('/auth/login')) void router.navigateByUrl('/auth/login');
      } else if (error.status === 403 && error.error?.code === 'PASSWORD_CHANGE_REQUIRED') {
        if (auth.requirePasswordChange() && !router.url.startsWith('/auth/completar-acceso')) {
          void router.navigateByUrl('/auth/completar-acceso');
        }
      } else if (error.status === 403 && error.error?.code === 'AGREEMENTS_REQUIRED'
        && error.error?.institutionId == null
        && !router.url.startsWith('/auth/completar-acceso')
        && !router.url.startsWith('/auth/change-password')) {
        void router.navigateByUrl('/auth/completar-acceso');
      }
    }
    return throwError(() => error);
  }));
};
