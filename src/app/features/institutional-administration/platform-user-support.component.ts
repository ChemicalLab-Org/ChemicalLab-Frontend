import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Subject, catchError, map, of, switchMap } from 'rxjs';
import { CourtesySchool, CourtesySchoolPickerComponent } from './courtesy-school-picker.component';
import { MEMBER_ROLE_LABELS, MemberRole, USER_SUPPORT_API } from './platform.models';
import { IssuedCredential, PlatformCredentialDelivery } from './platform-credential-delivery';
import { PlatformDialogComponent } from './platform-dialog.component';
import { PlatformCredentialContentComponent, PlatformDeliveryComponent } from './platform-recovery.component';

export interface PlatformUser {
  id: number; institution_id: number; school: string; name: string; username: string; roles: string;
  account_active: boolean; membership_active: boolean; membership_current: boolean; can_recover: boolean;
  principal: boolean; can_manage: boolean;
}

export type SupportAction = 'create' | 'edit' | 'state';
interface Section { id: number; code: string; name: string }

@Component({
  selector: 'app-platform-user-support',
  imports: [FormsModule, CourtesySchoolPickerComponent, PlatformDialogComponent,
    PlatformCredentialContentComponent, PlatformDeliveryComponent],
  styleUrl: './platform-management.scss',
  templateUrl: './platform-user-support.html',
})
export class PlatformUserSupportComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sectionSchool = new Subject<number | null>();
  readonly delivery = inject(PlatformCredentialDelivery);
  readonly action = input.required<SupportAction>();
  readonly user = input<PlatformUser>();
  readonly origin = input<HTMLElement | null>(null);
  readonly closed = output<void>();
  readonly saved = output<void>();
  readonly school = signal<CourtesySchool | null>(null);
  readonly sections = signal<Section[]>([]);
  readonly sectionsLoading = signal(false);
  readonly sectionsFailed = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly labels = MEMBER_ROLE_LABELS;
  readonly options: MemberRole[] = ['GESTOR_USUARIOS', 'COORDINADOR_ACADEMICO', 'DOCENTE', 'ESTUDIANTE'];

  name = '';
  username = '';
  email = '';
  role: MemberRole | null = null;
  roles = new Set<MemberRole>();
  section: number | null = null;
  reason = '';
  confirmed = false;
  private initialRoles = '';
  private attempt: { key: string; id: string } | null = null;

  ngOnInit(): void {
    const user = this.user();
    if (user) {
      this.name = user.name;
      this.roles = new Set(user.roles ? user.roles.split(', ') as MemberRole[] : []);
      this.initialRoles = this.roleKey();
    }
    this.sectionSchool.pipe(
      switchMap(school => school === null ? of({ items: [], failed: false }) :
        this.http.get<Section[]>(USER_SUPPORT_API + '/schools/' + school + '/sections').pipe(
          map(items => ({ items, failed: false })),
          catchError(() => of({ items: [], failed: true })),
        )),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(result => {
      this.sections.set(result.items);
      this.sectionsFailed.set(result.failed);
      this.sectionsLoading.set(false);
    });
    if (this.canEditRoles()) this.loadSections();
  }

  readonly dirty = () => !this.delivery.issued() && !this.delivery.pending() && Boolean(
    this.name !== (this.user()?.name ?? '') || this.username || this.email || this.role || this.school() || this.section
      || this.reason || this.confirmed || this.roleKey() !== this.initialRoles,
  );

  title(): string {
    if (this.delivery.issued()) return 'Credenciales temporales';
    if (this.action() === 'create') return 'Crear usuario';
    if (this.action() === 'edit') return 'Editar usuario';
    return this.user()?.membership_active ? 'Suspender pertenencia' : 'Reactivar pertenencia';
  }

  canEditRoles(): boolean {
    const user = this.user();
    return Boolean(this.action() === 'edit' && user?.membership_active && user.account_active
      && !user.principal && !this.roles.has('ADMIN_INSTITUCION'));
  }

  canAssignSection(): boolean {
    if (this.action() === 'create') return this.role === 'DOCENTE' || this.role === 'ESTUDIANTE';
    return this.canEditRoles() && this.roles.has('DOCENTE') !== this.roles.has('ESTUDIANTE');
  }

  selectSchool(school: CourtesySchool | null): void {
    this.school.set(school);
    this.section = null;
    this.loadSections();
  }

  setRole(role: MemberRole, checked: boolean): void {
    if (checked) this.roles.add(role);
    else this.roles.delete(role);
    if (!this.canAssignSection()) this.section = null;
  }

  loadSections(): void {
    const school = this.school()?.id ?? this.user()?.institution_id ?? null;
    this.sectionsLoading.set(school !== null);
    this.sectionsFailed.set(false);
    this.sections.set([]);
    this.sectionSchool.next(school);
  }

  ready(): boolean {
    if (this.saving() || this.delivery.blocked() || !this.reason.trim()) return false;
    if (this.action() === 'create') return Boolean(this.school() && this.role && this.name.trim());
    if (this.action() === 'state') return this.confirmed;
    return Boolean(this.name.trim() && (!this.canEditRoles() || this.roles.size > 0 || !this.initialRoles));
  }

  submit(): void {
    if (!this.ready()) return;
    this.error.set('');
    const user = this.user();
    const school = this.school()?.id ?? user?.institution_id;
    const reason = this.reason.trim();
    const endpoint = USER_SUPPORT_API + '/schools/' + school + '/members';
    if (this.action() === 'create') {
      const body = { username: this.username, displayName: this.name.trim(), email: this.email.trim() || null,
        role: this.role, sectionId: this.section, reason };
      const operationId = this.operation([endpoint, body]);
      this.delivery.issue({ operationId, recovery: false, support: true },
        this.http.post<IssuedCredential>(endpoint, { ...body, operationId }), () => this.saved.emit());
      return;
    }
    if (!user) return;
    const state = this.action() === 'state';
    const body = state ? { reason, confirmed: this.confirmed, active: !user.membership_active } : {
      reason, displayName: this.name.trim(), roles: this.roleKey() === this.initialRoles ? null : [...this.roles].sort(),
      sectionId: this.section,
    };
    const url = endpoint + '/' + user.id + (state ? '/state' : '');
    this.saving.set(true);
    this.http.patch<void>(url, { ...body, operationId: this.operation([url, body]) })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => { this.saving.set(false); this.saved.emit(); this.closed.emit(); },
        error: (failure: HttpErrorResponse) => {
          this.saving.set(false);
          this.error.set(failure.error?.message || 'No se pudo guardar el cambio. Vuelve a intentarlo.');
        },
      });
  }

  close(): void {
    this.delivery.hideIssued();
    this.delivery.error.set('');
    this.closed.emit();
  }

  complete(): void {
    this.delivery.clear();
    this.closed.emit();
  }

  private roleKey(): string { return [...this.roles].sort().join(','); }

  private operation(value: unknown): string {
    const key = JSON.stringify(value);
    if (this.attempt?.key !== key) this.attempt = { key, id: crypto.randomUUID() };
    return this.attempt.id;
  }
}
