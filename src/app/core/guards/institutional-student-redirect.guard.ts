import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { InstitutionalCatalogApi } from '../../features/institutional-evaluations/catalog-api';
import { AuthService } from '../services/auth.service';

/**
 * Las rutas institucionales anteriores (evaluaciones, contenidos y pizarras) llevan al estudiante a la pantalla
 * equivalente de su panel original ({@code data.studentRoute}). Las demás cuentas siguen en la ruta pedida.
 */
export const institutionalStudentRedirect: CanActivateFn = route => {
  const auth = inject(AuthService);
  const target = inject(Router).parseUrl(route.data['studentRoute'] ?? '/student-dashboard');
  const role = auth.currentRole();
  if (role === 'ESTUDIANTE') return target;
  if (role !== 'INSTITUCIONAL' || !auth.currentUser()?.institutionalInstallation) return true;
  return inject(InstitutionalCatalogApi).teacherSchools().pipe(
    map(roles => roles.student && !roles.teacher && !roles.schoolAdministrator ? target : true),
    catchError(() => of(true)),
  );
};
