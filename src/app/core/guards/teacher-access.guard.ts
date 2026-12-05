import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { InstitutionalCatalogApi } from '../../features/institutional-evaluations/catalog-api';
import { AuthService } from '../services/auth.service';

export const teacherAccessGuard: CanActivateFn = route => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const forbidden = router.parseUrl('/forbidden');
  const installed = auth.currentUser()?.institutionalInstallation;
  if (route.data['teacherSection'] && !installed) return forbidden;
  const role = auth.currentRole();
  if (!installed) return role === 'DOCENTE' ? true : forbidden;
  if (role !== 'DOCENTE' && role !== 'INSTITUCIONAL') return forbidden;
  return inject(InstitutionalCatalogApi).teacherSchools().pipe(
    map(roles => roles.teacher ? true : forbidden),
    catchError(() => of(forbidden)),
  );
};
