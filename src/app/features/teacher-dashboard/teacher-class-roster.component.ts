import { Component, OnInit, input, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { ClassChoice, EnrollmentRow, EvaluationView, Page } from '../institutional-evaluations/catalog-api';

@Component({
  selector: 'app-teacher-class-roster',
  imports: [FormsModule],
  template: `
    <h2>Estudiantes</h2>
    @if (error()) { <p role="alert">{{ error() }}</p> }
    @if (retry(); as repeat) { <button type="button" (click)="repeat()">Reintentar</button> }
    @if (credential(); as issued) {
      <p role="status">Cuenta creada para {{ issued.username }}. Contraseña temporal <code>{{ issued.temporaryPassword }}</code></p>
      <button type="button" (click)="credential.set(null)">Ocultar</button>
    }
    <form #student="ngForm" (ngSubmit)="create(student)">
      <fieldset [disabled]="busy()">
        <legend>Matricular un estudiante nuevo</legend>
        <label>Nombre completo <input name="displayName" [(ngModel)]="displayName" maxlength="200" required></label>
        <label>Usuario <input name="username" [(ngModel)]="username" pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,63}" required></label>
        <label>Correo (opcional) <input name="email" type="email" email [(ngModel)]="email" maxlength="254"></label>
        <button type="submit" [disabled]="student.invalid">Crear cuenta y matricular</button>
      </fieldset>
    </form>
    @if (roster(); as page) {
      <ul>
        @for (entry of page.items; track entry.enrollmentId) {
          <li>{{ entry.student }}</li>
        } @empty { <li>Todavía no hay estudiantes matriculados en esta sección.</li> }
      </ul>
      @if (page.nextAfter !== null) {
        <button type="button" [disabled]="busy()" (click)="load(page.nextAfter)">Más estudiantes</button>
      }
    }
  `,
  styleUrl: '../institutional-evaluations/institutional-evaluations.scss',
})
export class TeacherClassRosterComponent extends EvaluationView implements OnInit {
  readonly scope = input.required<ClassChoice>();
  readonly roster = signal<Page<EnrollmentRow> | null>(null);
  readonly credential = signal<{ username: string; temporaryPassword: string } | null>(null);
  displayName = '';
  username = '';
  email = '';
  private submitted: { fingerprint: string; operationId: string; temporaryPassword: string } | null = null;

  ngOnInit(): void { this.load(); }

  load(after = 0): void {
    this.run(this.api.catalog<EnrollmentRow>(this.scope(), 'enrollments', after), page => this.roster.set(page));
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
