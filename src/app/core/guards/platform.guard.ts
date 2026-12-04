import { inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { environment } from '../../../environments/environment';

export const platformGuard: CanActivateFn = () => {
  const http = inject(HttpClient);
  const router = inject(Router);
  const denied = router.createUrlTree(['/forbidden']);
  return http.get<{ platform: boolean }>(environment.apiUrl + '/institution-administration/v1/access').pipe(
    map(result => result.platform || denied),
    catchError(() => of(denied)),
  );
};
