import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../services/auth.service';

export const teacherAccessGuard: CanActivateFn = route => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const forbidden = router.parseUrl('/forbidden');
  const installed = auth.currentUser()?.institutionalInstallation;
  if (route.data['teacherSection'] && !installed) return forbidden;
  if (auth.currentRole() === 'DOCENTE') return true;
  if (!installed || auth.currentRole() !== 'INSTITUCIONAL') return forbidden;
  return inject(HttpClient).get<{ teacher: boolean }>(`${environment.apiUrl}/institution-administration/v1/roles`).pipe(
    map(roles => roles.teacher ? true : forbidden),
    catchError(() => of(forbidden)),
  );
};
