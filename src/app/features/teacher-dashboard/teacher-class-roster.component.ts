import { Component, OnInit, computed, input, signal, viewChild } from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ClassChoice, EvaluationView, Page, RosterStudent } from '../institutional-evaluations/catalog-api';
import { SchoolAccount, SchoolAccountFormComponent, generateTemporaryPassword } from '../institutional-administration/school-account-form.component';
import { PlatformCredentialContentComponent } from '../institutional-administration/platform-recovery.component';
import { PASSWORD_GUIDANCE, passwordPolicyValidator } from '../../shared/utils/password-policy';
import { TeacherDialogDirective } from './teacher-dialog.directive';

@Component({
  selector: 'app-teacher-class-roster',
  imports: [FormsModule, ReactiveFormsModule, TeacherDialogDirective, SchoolAccountFormComponent,
    PlatformCredentialContentComponent],
  template: `
    <div class="teacher-workspace">
      <header class="page-header">
        <div><h1 class="page-title">{{ resetPasswords() ? 'Restablecer contraseñas' : 'Mis estudiantes' }}</h1>
          <p class="page-description">{{ resetPasswords()
            ? 'Busca un estudiante matriculado en tu sección y asígnale una nueva contraseña temporal.'
            : 'Consulta la matrícula de tu sección y registra nuevos estudiantes.' }}</p></div>
        @if (!resetPasswords()) {
          <button class="btn btn-primary" type="button" [disabled]="busy()" (click)="creating.set(true)">
            <span class="material-icons" aria-hidden="true">person_add</span> Nuevo estudiante
          </button>
        }
      </header>
      @if (!creating() && !resetTarget() && error()) { <p class="alert alert-danger" role="alert">{{ error() }}</p> }
      @if (!creating() && !resetTarget() && retry(); as repeat) {
        <button class="btn btn-secondary" type="button" (click)="repeat()">Reintentar</button>
      }
      @if (busy() && !roster()) { <p role="status">Cargando estudiantes…</p> }
      @if (roster(); as page) {
        <div class="workspace-filters">
          <label class="form-group">Buscar estudiante
            <input class="input" type="search" [ngModel]="search()" (ngModelChange)="search.set($event)" placeholder="Nombre o usuario">
          </label>
        </div>
        @if (filtered().length) {
          <div class="card table-container">
            <table class="table">
              <thead><tr><th scope="col">Nombre completo</th><th scope="col">Usuario</th><th scope="col">Estado</th>
                @if (resetPasswords()) { <th scope="col">Acción</th> }
              </tr></thead>
              <tbody>
                @for (entry of filtered(); track entry.enrollmentId) {
                  <tr><td>{{ entry.displayName }}</td><td>{{ entry.username }}</td>
                    <td><span class="badge badge-success">Matriculado</span></td>
                    @if (resetPasswords()) {
                      <td><button class="btn btn-secondary btn-sm" type="button" [disabled]="busy()" (click)="openReset(entry)">
                        <span class="material-icons" aria-hidden="true">lock_reset</span> Restablecer contraseña
                      </button></td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <div class="empty-state">
            <span class="material-icons empty-state__icon" aria-hidden="true">group</span>
            <p class="empty-state__title">{{ search() ? 'No hay coincidencias entre los estudiantes cargados.'
              : 'Todavía no hay estudiantes matriculados en esta sección.' }}</p>
          </div>
        }
        @if (page.nextAfter !== null) {
          <button class="btn btn-secondary" type="button" [disabled]="busy()" (click)="load(page.nextAfter)">Más estudiantes</button>
        }
      }
      @if (creating() || resetTarget() || credential()) {
        <dialog appTeacherDialog class="workspace-dialog" aria-labelledby="student-dialog-title"
          [attr.data-unsaved]="busy() || resetForm.dirty || !!accountForm()?.form?.dirty"
          (cancel)="$event.preventDefault(); closeForm()">
          <header><h2 id="student-dialog-title">{{ credential() ? 'Credenciales temporales'
            : resetTarget() ? 'Restablecer contraseña' : 'Registrar estudiante' }}</h2>
            <button type="button" class="btn btn-ghost" aria-label="Cerrar" (click)="closeForm()" [disabled]="busy()">
              <span class="material-icons" aria-hidden="true">close</span>
            </button>
          </header>
          @if (credential(); as issued) {
            <app-platform-credential-content [credential]="issued" [copyPassword]="true" (completed)="closeForm()" />
          } @else if (resetTarget(); as target) {
            <p><strong>{{ target.displayName }}</strong> · {{ target.username }}</p>
            <p class="workspace-meta">{{ scope().className }}</p>
            <form [formGroup]="resetForm" (ngSubmit)="reset(target)">
              <fieldset [disabled]="busy()">
                <label>Nueva contraseña temporal
                  <input class="input" type="password" formControlName="password" autocomplete="new-password"
                    aria-describedby="reset-password-hint" required>
                </label>
                <p class="workspace-meta" id="reset-password-hint">{{ passwordGuidance }}</p>
                <label>Confirmar contraseña
                  <input class="input" type="password" formControlName="confirmation" autocomplete="new-password" required>
                </label>
                <button type="button" class="btn btn-secondary" (click)="generateResetPassword()">Generar contraseña</button>
              </fieldset>
              @if (resetForm.controls.confirmation.dirty && passwordMismatch()) {
                <p class="alert alert-danger" role="alert">La confirmación debe coincidir con la nueva contraseña.</p>
              }
              <p class="alert alert-info">Se cerrarán las sesiones anteriores. El estudiante deberá cambiar la contraseña al ingresar.</p>
              @if (error()) { <p class="alert alert-danger" role="alert">{{ error() }}</p> }
              <footer>
                <button class="btn btn-secondary" type="button" (click)="closeForm()" [disabled]="busy()">Cancelar</button>
                @if (retry(); as repeat) {
                  <button class="btn btn-secondary" type="button" (click)="repeat()" [disabled]="busy()">Reintentar</button>
                }
                <button class="btn btn-primary" type="submit" [disabled]="busy() || resetForm.invalid || passwordMismatch()">
                  Restablecer contraseña
                </button>
              </footer>
            </form>
          } @else {
            <p class="workspace-meta">Sección {{ scope().className }}</p>
            <app-school-account-form initialRole="ESTUDIANTE" [teacherRoster]="true" [saving]="busy()"
              [checkUsername]="checkUsername" [error]="error()" (saved)="create($event)" (cancelled)="closeForm()" />
            @if (retry(); as repeat) {
              <button class="btn btn-secondary" type="button" [disabled]="busy()" (click)="repeat()">Reintentar</button>
            }
          }
        </dialog>
      }
    </div>
  `,
  styleUrl: './teacher-workspace.scss',
})
export class TeacherClassRosterComponent extends EvaluationView implements OnInit {
  readonly scope = input.required<ClassChoice>();
  readonly resetPasswords = input(false);
  readonly roster = signal<Page<RosterStudent> | null>(null);
  readonly creating = signal(false);
  readonly resetTarget = signal<RosterStudent | null>(null);
  readonly accountForm = viewChild(SchoolAccountFormComponent);
  readonly passwordGuidance = PASSWORD_GUIDANCE;
  readonly resetForm = new FormGroup({
    password: new FormControl('', { nonNullable: true, validators: [passwordPolicyValidator] }),
    confirmation: new FormControl('', { nonNullable: true }),
  });
  readonly checkUsername = (username: string) => this.api.usernameAvailability(this.scope(), username);
  readonly search = signal('');
  readonly filtered = computed(() => {
    const search = this.search().trim().toLocaleLowerCase();
    return (this.roster()?.items ?? []).filter(entry =>
      `${entry.displayName} ${entry.username}`.toLocaleLowerCase().includes(search),
    );
  });
  readonly credential = signal<{ username: string; temporaryPassword: string } | null>(null);
  private submitted: { fingerprint: string; operationId: string } | null = null;

  ngOnInit(): void { this.load(); }

  load(after = 0): void {
    this.run(this.api.rosterStudents(this.scope(), after), page => this.roster.set(after
      ? { ...page, items: [...(this.roster()?.items ?? []), ...page.items] } : page));
  }

  closeForm(): void {
    if (this.busy()) return;
    if ((this.accountForm()?.form.dirty || this.resetForm.dirty) &&
      !globalThis.confirm('¿Descartar los datos sin guardar?')) return;
    this.creating.set(false);
    this.resetTarget.set(null);
    this.resetForm.reset();
    this.credential.set(null);
    this.error.set('');
    this.retry.set(null);
    this.submitted = null;
  }

  create(account: SchoolAccount): void {
    if (this.busy()) return;
    const { username, temporaryPassword } = account;
    const student = { username, displayName: account.displayName.trim(), email: account.email?.trim() || null, temporaryPassword };
    const request = { ...student, operationId: this.operationId(JSON.stringify(student)) };
    this.run(this.api.addStudent(this.scope(), request), receipt => {
      this.credential.set({ username: receipt.username, temporaryPassword });
      this.creating.set(false);
      this.submitted = null;
      this.load();
    }, undefined, 'Ese nombre de usuario ya está ocupado. Elige otro o genera uno nuevo.');
  }

  openReset(student: RosterStudent): void {
    this.error.set('');
    this.retry.set(null);
    this.resetForm.reset();
    this.resetTarget.set(student);
  }

  passwordMismatch(): boolean {
    return this.resetForm.controls.password.value !== this.resetForm.controls.confirmation.value;
  }

  generateResetPassword(): void {
    const password = generateTemporaryPassword();
    this.resetForm.setValue({ password, confirmation: password });
    this.resetForm.markAsDirty();
  }

  reset(student: RosterStudent): void {
    if (this.busy() || this.resetForm.invalid || this.passwordMismatch()) return;
    const temporaryPassword = this.resetForm.controls.password.value;
    const operationId = this.operationId(JSON.stringify([student.enrollmentId, temporaryPassword]));
    this.run(this.api.resetRosterPassword(this.scope(), student.enrollmentId, { operationId, temporaryPassword }), receipt => {
      this.resetTarget.set(null);
      this.resetForm.reset();
      this.submitted = null;
      this.credential.set({ username: receipt.username, temporaryPassword });
    }, 'El estudiante debe tener una matrícula vigente en esta sección y una cuenta que el docente pueda gestionar.');
  }

  private operationId(fingerprint: string): string {
    if (this.submitted?.fingerprint !== fingerprint) this.submitted = { fingerprint, operationId: crypto.randomUUID() };
    return this.submitted.operationId;
  }

  protected override clearRestricted(): void {
    this.roster.set(null);
    this.credential.set(null);
    this.resetTarget.set(null);
    this.resetForm.reset();
    this.submitted = null;
  }
}
