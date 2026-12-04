import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DestroyRef } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-role-redirect',
  standalone: true,
  template: `@if (failed) { <p role="alert">No se pudieron comprobar tus permisos.</p>
    <button type="button" (click)="ngOnInit()">Reintentar</button> }`,
})
export class RoleRedirectComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  failed = false;

  ngOnInit(): void {
    this.failed = false;
    const role = this.authService.currentRole();
    if (this.authService.requiresPasswordChange()) {
      void this.router.navigateByUrl('/auth/completar-acceso');
      return;
    }
    if (this.authService.currentUser()?.institutionalInstallation) {
      if (role === 'DOCENTE') {
        void this.router.navigateByUrl('/teacher-dashboard');
        return;
      }
      if (role === 'ESTUDIANTE') {
        void this.router.navigateByUrl('/evaluaciones-institucionales');
        return;
      }
      if (role === 'ADMINISTRADOR' || role === 'INSTITUCIONAL') {
        this.http.get<{ schoolAdministrator: boolean; teacher: boolean; student: boolean }>(
          `${environment.apiUrl}/institution-administration/v1/roles`,
        ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: roles => {
            const destination = role === 'ADMINISTRADOR' || roles.schoolAdministrator ? '/administracion-institucional' :
              roles.teacher ? '/teacher-dashboard' : roles.student ? '/evaluaciones-institucionales' : '/forbidden';
            void this.router.navigateByUrl(destination);
          },
          error: () => { this.failed = true; },
        });
        return;
      }
    }
    switch (role) {
      case 'ESTUDIANTE':
        this.router.navigate(['/student-dashboard']);
        break;
      case 'DOCENTE':
        this.router.navigate(['/teacher-dashboard']);
        break;
      case 'ADMINISTRADOR':
        this.router.navigate(['/admin-dashboard']);
        break;
      default:
        this.router.navigate(['/auth/login']);
    }
  }
}
