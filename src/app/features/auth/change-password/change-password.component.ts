import { AuthRetryService, authRetryKey } from '../../../core/services/auth-retry.service';
import { passwordPolicyValidator, PASSWORD_GUIDANCE } from "../../../shared/utils/password-policy";
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, EMPTY, finalize, of, switchMap, throwError } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { AgreementOverview } from '../../../core/services/agreements.service';
import { SERVER_UNAVAILABLE_MESSAGE, SERVER_UNAVAILABLE_TITLE, isServerUnavailable } from '../../../shared/utils/server-availability';
import { AccessTermsComponent } from './access-terms.component';

type PasswordStrength = 'weak' | 'medium' | 'strong' | null;

@Component({
  selector: 'app-change-password',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, AccessTermsComponent],
  styleUrl: './change-password.component.scss',
  template: `
    <div class="reset">
      <aside class="reset__brand">
        <div class="brand-decor" aria-hidden="true">
          <span class="brand-decor__bubble brand-decor__bubble--lg"></span>
          <span class="brand-decor__bubble brand-decor__bubble--md"></span>
          <span class="brand-decor__bubble brand-decor__bubble--sm"></span>
          <span class="brand-decor__ring"></span>
        </div>

        <header class="brand-logo">
          <div class="brand-logo__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 3h6v5l4 9a2 2 0 0 1-1.8 2.9H5.8A2 2 0 0 1 4 17l4-9V3z" />
              <path d="M9 3h6" />
            </svg>
          </div>
          <div>
            <p class="brand-logo__title">ChemicalLab</p>
            <p class="brand-logo__sub">Laboratorio digital</p>
          </div>
        </header>

        <div class="brand-body">
          <span class="brand-pill">
            <span class="brand-pill__dot" aria-hidden="true"></span>
            {{ initialSetup ? (passwordStage() ? 'Tu primer acceso' : 'Condiciones de acceso') : 'Seguridad de la cuenta' }}
          </span>
          <h2 class="brand-body__headline">{{ initialSetup ? 'Tu espacio para aprender' : 'Protege tu cuenta' }}</h2>
          <p class="brand-body__desc">
            {{ initialSetup ? 'Completa este paso para comenzar a usar ChemicalLab con tu propia cuenta.' : 'Usa una contraseña propia. Este cambio cerrará tus otras sesiones y mantendrá abierta una nueva sesión en este navegador.' }}
          </p>
        </div>

        <footer class="brand-footer">
          <span>© 2026 ChemicalLab</span>
          <span class="brand-footer__links">
            <a routerLink="/privacidad" target="_blank" rel="noopener">Privacidad</a>
          </span>
        </footer>
      </aside>

      <section class="reset__form-wrap">
        <div class="reset__form">
          <div class="reset__heading">
            <h1>{{ initialSetup ? (passwordStage() ? 'Configura tu cuenta' : 'Antes de comenzar') : 'Cambia tu contraseña' }}</h1>
            <p>{{ passwordStage() ? (initialSetup ? 'Elige una contraseña personal y revisa las condiciones de acceso.' : 'Al cambiarla se cerrarán tus otras sesiones.') : 'Revisa las condiciones de acceso para continuar a tu espacio.' }}</p>
          </div>

          @if (errorMessage(); as msg) {
            <div class="alert" role="alert">
              <span class="alert__icon" aria-hidden="true">!</span>
              <div>
                <p class="alert__title">{{ alertTitle() }}</p>
                <p class="alert__msg">{{ msg }}</p>
              </div>
            </div>
          }

          <form [formGroup]="form" (ngSubmit)="onSubmit()" novalidate>
            @if (passwordStage()) {
            <!-- Contraseña temporal -->
            <div class="field">
              <label class="field__label" for="currentPassword">Contraseña actual</label>
              <div class="field__control">
                <span class="field__icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V8a4 4 0 1 1 8 0v3" />
                  </svg>
                </span>
                <input
                  id="currentPassword"
                  class="field__input field__input--with-action"
                  [type]="showCurrent() ? 'text' : 'password'"
                  placeholder="Tu contraseña actual"
                  autocomplete="current-password"
                  formControlName="currentPassword"
                />
                <button
                  type="button"
                  class="field__action"
                  (click)="toggle('current')"
                  [attr.aria-label]="showCurrent() ? 'Ocultar contraseña' : 'Mostrar contraseña'"
                >
                  @if (showCurrent()) {
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M2 2l20 20" />
                      <path d="M6.7 6.7C4.6 8.1 3 10 2 12c2 4 6 7 10 7 2 0 3.8-.6 5.3-1.6" />
                      <path d="M14.1 14.1A3 3 0 0 1 9.9 9.9" />
                      <path d="M22 12c-1-2-2.6-3.9-4.7-5.3" />
                    </svg>
                  } @else {
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  }
                </button>
              </div>
            </div>

            <!-- Nueva contraseña -->
            <div class="field">
              <label class="field__label" for="newPassword">Nueva contraseña</label>
              <div class="field__control">
                <span class="field__icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V8a4 4 0 1 1 8 0v3" />
                  </svg>
                </span>
                <input
                  id="newPassword"
                  class="field__input field__input--with-action"
                  [type]="showNew() ? 'text' : 'password'"
                  placeholder="Crea una nueva contraseña"
                  autocomplete="new-password"
                  formControlName="newPassword"
                />
                <button
                  type="button"
                  class="field__action"
                  (click)="toggle('new')"
                  [attr.aria-label]="showNew() ? 'Ocultar contraseña' : 'Mostrar contraseña'"
                >
                  @if (showNew()) {
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M2 2l20 20" />
                      <path d="M6.7 6.7C4.6 8.1 3 10 2 12c2 4 6 7 10 7 2 0 3.8-.6 5.3-1.6" />
                      <path d="M14.1 14.1A3 3 0 0 1 9.9 9.9" />
                      <path d="M22 12c-1-2-2.6-3.9-4.7-5.3" />
                    </svg>
                  } @else {
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  }
                </button>
              </div>

              <!-- Indicador de fortaleza -->
              <div class="strength">
                <div class="strength__bars" [attr.data-level]="passwordStrength() ?? 'empty'">
                  <span class="strength__bar"></span>
                  <span class="strength__bar"></span>
                  <span class="strength__bar"></span>
                </div>
                <span class="strength__label" [attr.data-level]="passwordStrength() ?? 'empty'">
                  {{ strengthLabel() }}
                </span>
              </div>
            </div>

            <!-- Confirmar -->
            <div class="field">
              <label class="field__label" for="confirmPassword">Confirmar nueva contraseña</label>
              <div class="field__control">
                <span class="field__icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V8a4 4 0 1 1 8 0v3" />
                  </svg>
                </span>
                <input
                  id="confirmPassword"
                  class="field__input field__input--with-action"
                  [class.is-error]="showMismatch()"
                  [type]="showConfirm() ? 'text' : 'password'"
                  placeholder="Repítela para confirmar"
                  autocomplete="new-password"
                  formControlName="confirmPassword"
                />
                <button
                  type="button"
                  class="field__action"
                  (click)="toggle('confirm')"
                  [attr.aria-label]="showConfirm() ? 'Ocultar contraseña' : 'Mostrar contraseña'"
                >
                  @if (showConfirm()) {
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M2 2l20 20" />
                      <path d="M6.7 6.7C4.6 8.1 3 10 2 12c2 4 6 7 10 7 2 0 3.8-.6 5.3-1.6" />
                      <path d="M14.1 14.1A3 3 0 0 1 9.9 9.9" />
                      <path d="M22 12c-1-2-2.6-3.9-4.7-5.3" />
                    </svg>
                  } @else {
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  }
                </button>
              </div>

              @if (showMismatch()) {
                <div class="field__error">
                  <span class="field__error-icon" aria-hidden="true">!</span>
                  Las contraseñas no coinciden
                </div>
              } @else if (showMatch()) {
                <div class="field__ok">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M5 12l5 5L20 7" />
                  </svg>
                  Las contraseñas coinciden
                </div>
              }
            </div>

            <!-- Texto de ayuda -->
            <div class="hint">
              <span class="hint__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 2 4 5v6c0 5 3.5 9 8 11 4.5-2 8-6 8-11V5l-8-3z" />
                </svg>
              </span>
              <span>{{ passwordGuidance }}</span>
            </div>
            }

            @if (passwordSaved()) {
              <p class="setup-saved" role="status">Tu contraseña ya está guardada. Solo falta completar la aceptación para continuar.</p>
            }
            <app-access-terms (loaded)="onTermsLoaded($event)" />

            @if (retryRemaining() > 0) {
              <p role="status" aria-live="polite">Espera {{ retryRemaining() }} segundos para volver a intentarlo.</p>
            }
            <button
              type="submit"
              class="btn-primary"
              [disabled]="isLoading() || (passwordStage() && form.invalid) || !accessTerms()?.canContinue() || retryRemaining() > 0"
            >
              @if (isLoading()) {
                <span>Guardando…</span>
              } @else {
                <span>{{ initialSetup ? (passwordStage() ? 'Guardar y comenzar' : 'Aceptar y continuar') : 'Guardar y continuar' }}</span>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M5 12h14" />
                  <path d="m13 6 6 6-6 6" />
                </svg>
              }
            </button>
          </form>
          <nav class="setup-links" aria-label="Ayuda e información">
            <a routerLink="/soporte" target="_blank" rel="noopener">Ayuda y soporte</a>
            <a routerLink="/privacidad" target="_blank" rel="noopener">Privacidad</a>
          </nav>
          @if (initialSetup) {
            <button type="button" class="btn btn-secondary" [disabled]="isLoading()" (click)="leaveSetup()">Cerrar sesión</button>
          }
        </div>
      </section>
    </div>
  `,
})
export class ChangePasswordComponent implements OnInit {
  readonly passwordGuidance = PASSWORD_GUIDANCE;
  readonly retry = inject(AuthRetryService);
  readonly retryRemaining = computed(() => this.retry.remaining(authRetryKey('PATCH', '/auth/change-temporary-password')));
  private readonly fb = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  readonly initialSetup = this.route.snapshot.data['onboarding'] === true || this.authService.requiresPasswordChange();
  readonly passwordStage = signal(this.route.snapshot.data['onboarding'] !== true || this.authService.requiresPasswordChange());
  readonly passwordSaved = signal(false);
  readonly accessTerms = viewChild(AccessTermsComponent);

  readonly form: FormGroup = this.fb.nonNullable.group(
    {
      currentPassword: ['', [Validators.required]],
      newPassword: ['', [Validators.required, passwordPolicyValidator]],
      confirmPassword: ['', [Validators.required]],
    },
    { validators: [passwordsMatchValidator] },
  );

  readonly showCurrent = signal<boolean>(false);
  readonly showNew = signal<boolean>(false);
  readonly showConfirm = signal<boolean>(false);
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  /** El fallo fue del servidor (500/502/503/504/sin respuesta): la contraseña no es la causa. */
  readonly serverUnavailable = signal<boolean>(false);
  readonly alertTitle = computed(() => this.serverUnavailable() ? SERVER_UNAVAILABLE_TITLE
    : this.passwordStage() ? 'No se pudo guardar la contraseña' : 'No se pudo completar el acceso');
  readonly passwordStrength = signal<PasswordStrength>(null);

  protected leaveSetup(): void {
    this.authService.logout();
    void this.router.navigateByUrl('/auth/login');
  }

  private readonly newValue = signal<string>('');
  private readonly confirmValue = signal<string>('');
  private readonly confirmTouched = signal<boolean>(false);

  readonly strengthLabel = computed<string>(() => {
    const s = this.passwordStrength();
    if (s === 'weak') return 'Longitud insuficiente';
    if (s === 'medium') return 'Longitud válida';
    if (s === 'strong') return 'Frase extensa';
    return 'Empieza a escribir…';
  });

  readonly showMismatch = computed<boolean>(() => {
    const newVal = this.newValue();
    const confirmVal = this.confirmValue();
    return (
      this.confirmTouched() &&
      newVal.length > 0 &&
      confirmVal.length > 0 &&
      newVal !== confirmVal
    );
  });

  readonly showMatch = computed<boolean>(() => {
    const newVal = this.newValue();
    const confirmVal = this.confirmValue();
    return confirmVal.length > 0 && newVal === confirmVal;
  });

  ngOnInit(): void {
    this.form
      .get('newPassword')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value: string) => {
        const v = value ?? '';
        this.newValue.set(v);
        this.passwordStrength.set(this.computeStrength(v));
      });

    this.form
      .get('confirmPassword')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value: string) => {
        const v = value ?? '';
        this.confirmValue.set(v);
        if (v.length > 0) {
          this.confirmTouched.set(true);
        }
      });
  }

  toggle(field: 'current' | 'new' | 'confirm'): void {
    if (field === 'current') this.showCurrent.update((v) => !v);
    if (field === 'new') this.showNew.update((v) => !v);
    if (field === 'confirm') this.showConfirm.update((v) => !v);
  }

  onSubmit(): void {
    this.confirmTouched.set(true);

    const terms = this.accessTerms();
    if ((this.passwordStage() && this.form.invalid) || !terms?.canContinue() || this.isLoading() || this.retryRemaining() > 0) {
      this.form.markAllAsTouched();
      return;
    }

    this.errorMessage.set(null);
    this.serverUnavailable.set(false);
    this.isLoading.set(true);

    const { currentPassword, newPassword, confirmPassword } =
      this.form.getRawValue() as {
        currentPassword: string;
        newPassword: string;
        confirmPassword: string;
      };

    const password = this.passwordStage()
      ? this.authService.changePassword({ currentPassword, newPassword, confirmPassword }).pipe(
        switchMap(response => {
          if (this.authService.getToken() !== response.token) return throwError(() => new Error('La sesión cambió. Inicia sesión de nuevo.'));
          this.passwordStage.set(false);
          this.passwordSaved.set(true);
          this.form.reset();
          return of(null);
        }),
      ) : of(null);
    password
      .pipe(
        switchMap(() => terms.complete()),
        catchError((error: unknown) => {
          this.handleError(error);
          return EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.isLoading.set(false)),
      )
      .subscribe(() => {
        this.isLoading.set(false);
        void this.router.navigate(['/dashboard']);
      });
  }

  onTermsLoaded(state: AgreementOverview): void {
    if (this.route.snapshot.data['onboarding'] === true && !this.passwordStage() && !this.isLoading() && !state.globalBlocked && !state.institutionalPending) {
      void this.router.navigate(['/dashboard']);
    }
  }

  private computeStrength(value: string): PasswordStrength {
    const length = Array.from(value).length;
    if (length === 0) return null;
    if (length < 15) return 'weak';
    return length >= 20 ? 'strong' : 'medium';
  }

  private handleError(error: unknown): void {
    this.isLoading.set(false);
    if (isServerUnavailable(error)) {
      this.serverUnavailable.set(true);
      this.errorMessage.set(SERVER_UNAVAILABLE_MESSAGE);
      return;
    }
    if (error instanceof HttpErrorResponse) {
      if (error.status === 429) {
        this.errorMessage.set(error.error.message);
        return;
      }
      if (error.status === 400 && error.error?.code === 'CURRENT_PASSWORD_INVALID') {
        this.errorMessage.set('La contraseña actual es incorrecta. Corrígela e inténtalo de nuevo.');
        return;
      }
      if (error.status === 400) {
        this.errorMessage.set(
          (error.error?.message ?? Object.values(error.error?.details ?? {}).join(' ')) || 'Revisa los datos de la contraseña.',
        );
        return;
      }
      if (error.status === 401) {
        this.errorMessage.set('Tu sesión ha expirado, vuelve a iniciar sesión');
        return;
      }
    }
    this.errorMessage.set(error instanceof Error && !(error instanceof HttpErrorResponse)
      ? error.message : 'No se pudo confirmar el registro. Puedes volver a intentarlo.');
  }
}

function passwordsMatchValidator(
  group: AbstractControl,
): ValidationErrors | null {
  const newPassword = group.get('newPassword')?.value as string | undefined;
  const confirmPassword = group.get('confirmPassword')?.value as
    | string
    | undefined;
  if (
    typeof newPassword !== 'string' ||
    typeof confirmPassword !== 'string' ||
    confirmPassword.length === 0
  ) {
    return null;
  }
  return newPassword === confirmPassword ? null : { passwordMismatch: true };
}
