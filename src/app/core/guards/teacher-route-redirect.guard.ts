import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { InstitutionalCatalogApi } from '../../features/institutional-evaluations/catalog-api';
import { INSTITUTIONAL_TEACHER_ROUTES } from '../../shared/components/sidebar/teacher-nav';
import { AuthService } from '../services/auth.service';
import { ExamSessionService } from '../services/exam-session.service';

export const teacherRouteRedirect: CanActivateFn = route => {
  const auth = inject(AuthService);
  const path = '/' + route.routeConfig?.path;
  const destination = INSTITUTIONAL_TEACHER_ROUTES[path];
  if (!destination || !auth.currentUser()?.institutionalInstallation) return true;
  const tool = path === '/periodic-table' || path === '/compounds';
  if (tool && inject(ExamSessionService).isActive()) return true;

  const router = inject(Router);
  const redirect = router.parseUrl(destination);
  redirect.queryParams = route.queryParams;
  redirect.fragment = route.fragment;
  if (!tool) return redirect;
  if (auth.currentRole() === 'DOCENTE') return redirect;
  if (auth.currentRole() !== 'INSTITUCIONAL') return true;

  return inject(InstitutionalCatalogApi).teacherSchools().pipe(
    map(roles => roles.teacher && !roles.schoolAdministrator && !roles.student ? redirect : true),
    catchError(() => of(true)),
  );
};
