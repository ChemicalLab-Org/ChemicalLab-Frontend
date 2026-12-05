import { Component, OnInit, computed, input, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { ClassChoice, EvaluationView, Page, RosterStudent } from '../institutional-evaluations/catalog-api';
import { TeacherDialogDirective } from './teacher-dialog.directive';

@Component({
  selector: 'app-teacher-class-roster',
  imports: [FormsModule, TeacherDialogDirective],
  template: `
    <div class="teacher-workspace">
      <header class="page-header">
        <div><h1 class="page-title">Mis estudiantes</h1>
          <p class="page-description">Consulta la matrícula de tu sección y registra nuevos estudiantes.</p></div>
        <button class="btn btn-primary" type="button" [disabled]="busy()" (click)="creating.set(true)">
          <span class="material-icons" aria-hidden="true">person_add</span> Nuevo estudiante
        </button>
      </header>
      @if (!creating() && error()) { <p class="alert alert-danger" role="alert">{{ error() }}</p> }
      @if (!creating() && retry(); as repeat) {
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
              <thead><tr><th scope="col">Nombre completo</th><th scope="col">Usuario</th><th scope="col">Estado</th></tr></thead>
              <tbody>
                @for (entry of filtered(); track entry.enrollmentId) {
                  <tr><td>{{ entry.displayName }}</td><td>{{ entry.username }}</td>
                    <td><span class="badge badge-success">Matriculado</span></td></tr>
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
      @if (creating() || credential()) {
        <dialog appTeacherDialog class="workspace-dialog" aria-labelledby="student-dialog-title"
          [attr.data-unsaved]="!!displayName || !!username || !!email || busy()"
          (cancel)="$event.preventDefault(); closeForm()">
          <header><h2 id="student-dialog-title">{{ credential() ? 'Cuenta creada' : 'Registrar estudiante' }}</h2>
            <button type="button" class="btn btn-ghost" aria-label="Cerrar" (click)="closeForm()" [disabled]="busy()">
              <span class="material-icons" aria-hidden="true">close</span>
            </button>
          </header>
          @if (credential(); as issued) {
            <p role="status">Cuenta creada para {{ issued.username }}.</p>
            <p>Contraseña temporal <code>{{ issued.temporaryPassword }}</code></p>
            <footer><button type="button" class="btn btn-primary" (click)="closeForm()">Listo</button></footer>
          } @else {
            <p class="workspace-meta">Sección {{ scope().className }}</p>
            <form #student="ngForm" (ngSubmit)="create(student)">
              <label>Nombre completo
                <input class="input" name="displayName" [(ngModel)]="displayName" maxlength="200" required>
              </label>
              <label>Usuario
                <input class="input" name="username" [(ngModel)]="username" pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,63}" required>
              </label>
              <label>Correo (opcional)
                <input class="input" name="email" type="email" email [(ngModel)]="email" maxlength="254">
              </label>
              @if (error()) { <p class="alert alert-danger" role="alert">{{ error() }}</p> }
              <footer>
                <button class="btn btn-secondary" type="button" (click)="closeForm()" [disabled]="busy()">Cancelar</button>
                @if (retry(); as repeat) {
                  <button class="btn btn-secondary" type="button" (click)="repeat()" [disabled]="busy()">Reintentar</button>
                }
                <button class="btn btn-primary" type="submit" [disabled]="busy() || student.invalid || !displayName.trim()">
                  Crear cuenta y matricular
                </button>
              </footer>
            </form>
          }
        </dialog>
      }
    </div>
  `,
  styleUrl: './teacher-workspace.scss',
})
export class TeacherClassRosterComponent extends EvaluationView implements OnInit {
  readonly scope = input.required<ClassChoice>();
  readonly roster = signal<Page<RosterStudent> | null>(null);
  readonly creating = signal(false);
  readonly search = signal('');
  readonly filtered = computed(() => {
    const search = this.search().trim().toLocaleLowerCase();
    return (this.roster()?.items ?? []).filter(entry =>
      `${entry.displayName} ${entry.username}`.toLocaleLowerCase().includes(search),
    );
  });
  readonly credential = signal<{ username: string; temporaryPassword: string } | null>(null);
  displayName = '';
  username = '';
  email = '';
  private submitted: { fingerprint: string; operationId: string; temporaryPassword: string } | null = null;

  ngOnInit(): void { this.load(); }

  load(after = 0): void {
    this.run(this.api.rosterStudents(this.scope(), after), page => this.roster.set(after
      ? { ...page, items: [...(this.roster()?.items ?? []), ...page.items] } : page));
  }

  closeForm(): void {
    if (this.busy()) return;
    if (this.creating() && (this.displayName || this.username || this.email) &&
      !globalThis.confirm('¿Descartar los datos del nuevo estudiante?')) return;
    this.creating.set(false);
    this.credential.set(null);
    this.error.set('');
    this.retry.set(null);
    this.displayName = '';
    this.username = '';
    this.email = '';
    this.submitted = null;
  }

  create(form: NgForm): void {
    if (form.invalid || this.busy()) return;
    const student = { username: this.username.trim(), displayName: this.displayName.trim(),
      email: this.email?.trim() || null };
    const fingerprint = JSON.stringify(student);
    if (this.submitted?.fingerprint !== fingerprint) {
      this.submitted = { fingerprint, operationId: crypto.randomUUID(),
        temporaryPassword: Array.from(crypto.getRandomValues(new Uint8Array(18)),
          byte => byte.toString(16).padStart(2, '0')).join('') };
    }
    const request = { ...student, operationId: this.submitted.operationId, temporaryPassword: this.submitted.temporaryPassword };
    this.run(this.api.addStudent(this.scope(), request), () => {
      this.credential.set({ username: request.username, temporaryPassword: request.temporaryPassword });
      this.creating.set(false);
      this.submitted = null;
      form.resetForm({ displayName: '', username: '', email: '' });
      this.load();
    });
  }

  protected override clearRestricted(): void {
    this.roster.set(null);
    this.credential.set(null);
  }
}
