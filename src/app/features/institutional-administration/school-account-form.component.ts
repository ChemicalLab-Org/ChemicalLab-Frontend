import { Component, input, output } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable, catchError, map, of, switchMap, timer } from 'rxjs';
import { PASSWORD_GUIDANCE, passwordPolicyValidator } from '../../shared/utils/password-policy';

export type SchoolAccountRole = 'DOCENTE' | 'ESTUDIANTE';
export interface SchoolAccount {
  displayName: string;
  username: string;
  temporaryPassword: string;
  role: SchoolAccountRole;
  email?: string;
}

export function generateTemporaryPassword(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('');
}

@Component({
  selector: 'app-school-account-form',
  imports: [ReactiveFormsModule],
  styleUrl: './school-account-form.scss',
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()">
      <fieldset class="form-grid" [disabled]="saving()">
        @if (!teacherRoster()) {
        <div class="form-group">
          <label class="form-label" for="accountRole">Tipo de cuenta</label>
          <select class="select" id="accountRole" formControlName="role">
            <option value="DOCENTE">Docente</option><option value="ESTUDIANTE">Alumno</option>
          </select>
        </div>
        }
        <div class="form-group">
          <label class="form-label" for="displayName">Nombre completo</label>
          <input class="input" id="displayName" formControlName="displayName" maxlength="200" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="username">Nombre de usuario</label>
          <input class="input" id="username" formControlName="username" autocomplete="off" autocapitalize="off"
            spellcheck="false" aria-describedby="username-hint" required />
          <small id="username-hint" class="form-hint">De 3 a 64 caracteres. Puedes usar letras, números, puntos, guiones y guiones bajos.</small>
          <button type="button" class="btn btn-secondary" (click)="suggest()">
            {{ teacherRoster() ? 'Generar usuario' : 'Sugerir usuario' }}
          </button>
          @if (checkUsername() && !form.controls.username.pristine) {
            @if (form.controls.username.pending) { <small role="status">Comprobando disponibilidad…</small> }
            @else if (form.controls.username.hasError('usernameTaken')) {
              <small class="form-error" role="alert">Ese nombre de usuario ya está ocupado.</small>
            } @else if (form.controls.username.hasError('usernameCheckFailed')) {
              <small class="form-error" role="alert">No se pudo comprobar el usuario.</small>
              <button type="button" class="btn btn-secondary btn-sm" (click)="form.controls.username.updateValueAndValidity()">
                Reintentar comprobación
              </button>
            } @else if (form.controls.username.valid) { <small role="status">Usuario disponible.</small> }
          }
        </div>
        @if (teacherRoster()) {
          <div class="form-group">
            <label class="form-label" for="student-email">Correo (opcional)</label>
            <input class="input" id="student-email" type="email" formControlName="email" autocomplete="off" maxlength="254" />
          </div>
        }
        <div class="form-group">
          <label class="form-label" for="temporaryPassword">Contraseña temporal</label>
          <input class="input" id="temporaryPassword" type="password" formControlName="temporaryPassword"
            autocomplete="new-password" aria-describedby="password-hint" required />
          <small id="password-hint" class="form-hint">{{ guidance }}</small>
          <button type="button" class="btn btn-secondary" (click)="generate()">Generar contraseña</button>
        </div>
      </fieldset>
      <p class="alert alert-info">La persona deberá cambiar su contraseña al ingresar por primera vez.</p>
      @if (error()) { <p class="alert alert-danger" role="alert">{{ error() }}</p> }
      @if (form.invalid && submitted) { <p role="alert">Revisa el nombre, el usuario y la contraseña temporal.</p> }
      <div class="modal__actions">
        <button type="button" class="btn btn-secondary" (click)="cancelled.emit()" [disabled]="saving()">Cancelar</button>
        <button type="submit" class="btn btn-primary" [disabled]="saving() || form.pending">
          {{ saving() ? 'Guardando…' : teacherRoster() ? 'Crear cuenta y matricular' : 'Crear cuenta' }}
        </button>
      </div>
    </form>
  `,
})
export class SchoolAccountFormComponent {
  readonly initialRole = input<SchoolAccountRole>('DOCENTE');
  readonly teacherRoster = input(false);
  readonly checkUsername = input<((username: string) => Observable<{ available: boolean }>) | undefined>();
  readonly saving = input(false);
  readonly error = input('');
  readonly cancelled = output<void>();
  readonly saved = output<SchoolAccount>();
  readonly guidance = PASSWORD_GUIDANCE;
  submitted = false;
  readonly form = new FormGroup({
    role: new FormControl<SchoolAccountRole>('DOCENTE', { nonNullable: true }),
    displayName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/u)] }),
    username: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/^[\p{L}0-9][\p{L}\p{M}0-9._-]{2,63}$/u)] }),
    temporaryPassword: new FormControl('', { nonNullable: true, validators: [Validators.required, passwordPolicyValidator] }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.email, Validators.maxLength(254)] }),
  });

  ngOnInit(): void {
    this.form.controls.role.setValue(this.initialRole());
    const check = this.checkUsername();
    if (check) this.form.controls.username.setAsyncValidators(control => {
      const username = control.value as string;
      return timer(300).pipe(
        switchMap(() => check(username)),
        map(result => result.available ? null : { usernameTaken: true }),
        catchError(() => of({ usernameCheckFailed: true })),
      );
    });
  }

  suggest(): void {
    const name = this.form.controls.displayName.value.trim().split(/\s+/u).join('.')
      .replace(/[^\p{L}\p{M}0-9.]/gu, '').replace(/^[^\p{L}0-9]+/u, '');
    this.form.controls.username.markAsDirty();
    this.form.controls.username.setValue(Array.from(name || (this.form.controls.role.value === 'DOCENTE' ? 'Docente' : 'Alumno'))
      .slice(0, 54).join('') + '.' + crypto.randomUUID().slice(0, 8));
  }

  generate(): void {
    this.form.controls.temporaryPassword.markAsDirty();
    this.form.controls.temporaryPassword.setValue(generateTemporaryPassword());
  }

  submit(): void {
    this.submitted = true;
    if (!this.form.valid || this.saving()) return;
    const { email, ...account } = this.form.getRawValue();
    this.saved.emit(this.teacherRoster() ? { ...account, email } : account);
  }
}
