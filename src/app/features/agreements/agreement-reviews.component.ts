import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AgreementsService, ReviewEntry, ReviewPermissions } from '../../core/services/agreements.service';

@Component({
  selector: 'app-agreement-reviews',
  imports: [DatePipe, FormsModule, RouterLink],
  templateUrl: './agreement-reviews.html',
  styleUrl: './agreements.scss',
})
export class AgreementReviewsComponent {
  private readonly agreements = inject(AgreementsService);
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  protected readonly members = signal<{ id: number; name: string }[]>([]);
  protected readonly nextMember = signal<number | null>(null);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly permissions = signal<ReviewPermissions | null>(null);
  protected readonly entries = signal<ReviewEntry[] | null>(null);
  protected readonly busy = signal(false);
  protected readonly status = signal('');
  protected readonly error = signal('');
  protected institution: number | null = null;
  protected membership: number | null = null;
  protected result = '';
  protected basis = '';
  protected reference = '';
  protected until = '';
  private pending: { key: string; id: string } | null = null;

  protected readonly results: Record<string, string> = {
    PENDING: 'Pendiente', VERIFIED: 'Verificada', DENIED: 'Rechazada', REVOKED: 'Revocada',
    WITHDRAWN: 'Retirada', NOT_REQUIRED: 'No exigible con el fundamento verificado',
  };
  protected readonly bases: Record<string, string> = {
    PARENT_OR_GUARDIAN: 'Patria potestad o tutela', CAPABLE_ADOLESCENT: 'Adolescente con capacidad verificada',
    INSTITUTION: 'Representación institucional',
  };

  readonly institutionId = input<number | null>(null);

  ngOnInit() {
    this.agreements.reviewPermissions().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (permissions) => {
        this.permissions.set(permissions);
        const linkedSchool = Number(this.route.snapshot.queryParamMap.get('colegio'));
        if (this.institutionId() !== null) {
          this.institution = permissions.schools.some(s => s.id === this.institutionId()) ? this.institutionId() : null;
        } else if (permissions.platform && linkedSchool > 0) this.institution = linkedSchool;
        else if (permissions.schools.length === 1) this.institution = permissions.schools[0].id;
        this.schoolChanged();
      },
      error: () => this.error.set('No se pudieron consultar tus facultades de revisión.'),
    });
  }

  protected changeScope() {
    this.result = this.basis = this.reference = this.until = '';
    this.pending = null;
    this.entries.set(null);
    this.error.set('');
    this.status.set('');
  }

  protected schoolChanged() {
    this.membership = null;
    this.members.set([]);
    this.nextMember.set(null);
    this.changeScope();
    this.loadMembers();
  }

  protected loadMembers(after = 0) {
    const school = this.institution;
    if (!school) return;
    this.http.get<{ id: number; name: string }[]>(environment.apiUrl + '/agreements/review/families/' + school,
      { params: { after } }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: rows => {
        if (school !== this.institution) return;
        this.members.update(previous => [...(after ? previous : []), ...rows.slice(0, 20)]);
        this.nextMember.set(rows.length > 20 ? rows[19].id : null);
      },
      error: failure => this.showFailure(failure),
    });
  }

  protected load(before?: number) {
    if (!this.institution || !this.membership) return;
    this.busy.set(true);
    this.error.set('');
    this.agreements.reviewHistory('families', this.institution, this.membership, undefined, before)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (rows) => {
          this.entries.update((current) => before ? [...(current ?? []), ...rows] : rows);
          this.hasMore.set(rows.length === 30);
          this.busy.set(false);
        },
        error: (error: HttpErrorResponse) => this.showFailure(error),
      });
  }

  protected readonly hasMore = signal(false);

  protected save() {
    if (!this.institution || !this.membership) return;
    const validUntil = this.result === 'VERIFIED' && this.until ? new Date(this.until).toISOString() : null;
    const input = {
      result: this.result,
      evidenceReference: this.reference.trim(),
      validUntil,
      basis: this.result === 'VERIFIED' ? this.basis : null,
    };
    const key = JSON.stringify([this.institution, this.membership, input]);
    const requestId = this.pending?.key === key ? this.pending.id : crypto.randomUUID();
    this.pending = { key, id: requestId };
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    this.agreements.recordReview('families', this.institution, this.membership, { ...input, requestId })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          this.pending = null;
          this.status.set('La revisión quedó registrada.');
          this.load();
        },
        error: (error: HttpErrorResponse) => this.showFailure(error),
      });
  }

  private showFailure(error: HttpErrorResponse) {
    this.busy.set(false);
    this.error.set(error.error?.message ?? 'No se pudo completar la operación.');
  }
}
