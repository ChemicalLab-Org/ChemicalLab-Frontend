import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Observable, finalize } from 'rxjs';
import { environment } from '../../../environments/environment';

interface Representative { membershipId: number; accountId: number; name: string; documentId: number | null; documentTitle: string | null }
interface Courtesy {
  id: number; grantId: string; actorId: number; action: 'GRANT' | 'EXTEND' | 'WITHDRAW';
  startsAt: string; endsAt: string; reason: string; recordedAt: string;
}

@Component({
  selector: 'app-platform-school',
  imports: [DatePipe, FormsModule],
  styleUrl: './institutional-administration.component.scss',
  template: `
    <section>
      <h2>{{ schoolName() }}</h2>
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (notice()) { <p role="status">{{ notice() }}</p> }
      <form #verification="ngForm" class="entry" (ngSubmit)="verify()">
        <h3>Verificación del colegio y prueba inicial</h3>
        <label>Referencia de la verificación del colegio
          <input name="schoolReference" [(ngModel)]="schoolReference" required pattern="[A-Z0-9][A-Z0-9_\-]{5,63}">
        </label>
        <button type="submit" [disabled]="verification.invalid || busy()">Confirmar verificación</button>
      </form>
      <form #authority="ngForm" class="entry" (ngSubmit)="represent()">
        <h3>Facultades de representación</h3>
        @if (representatives().length) {
          <label>Representante
            <select name="candidate" [(ngModel)]="candidate" required>
              @for (item of representatives(); track item.membershipId + ':' + item.documentId) {
                <option [ngValue]="item">{{ item.name }} · {{ item.documentTitle || 'Sin contrato disponible' }}</option>
              }
            </select>
          </label>
          <label>Facultad
            <select name="kind" [(ngModel)]="kind">
              <option value="director">Aceptar el contrato del colegio</option>
              <option value="commercial">Gestionar la suscripción</option>
            </select>
          </label>
          <label>Referencia de la revisión manual
            <input name="authorityReference" [(ngModel)]="authorityReference" required pattern="[A-Z0-9][A-Z0-9_\-]{5,63}">
          </label>
          <label>Vigente hasta <input type="datetime-local" name="validUntil" [(ngModel)]="validUntil" required></label>
          <button type="submit" [disabled]="authority.invalid || busy() || (kind === 'director' && !candidate?.documentId)">
            Registrar verificación
          </button>
        } @else { <p>Crea el primer administrador para consultar las cuentas disponibles.</p> }
      </form>
      <form #courtesy="ngForm" class="entry" (ngSubmit)="saveCourtesy()">
        <h3>Conceder acceso de cortesía</h3>
        <label>Operación
          <select name="action" [(ngModel)]="action">
            <option value="GRANT">Conceder</option>
            <option value="EXTEND">Ampliar</option>
            <option value="WITHDRAW">Retirar</option>
          </select>
        </label>
        @if (action === 'GRANT') {
          <label>Inicio <input type="datetime-local" name="starts" [(ngModel)]="starts" required></label>
        } @else {
          <label>Cortesía
            <select name="target" [(ngModel)]="target" required>
              @for (row of modifiable(); track row.grantId) {
                <option [value]="row.grantId">{{ row.reason }} · hasta {{ row.endsAt | date:'dd/MM/yyyy HH:mm':'-0500' }}</option>
              }
            </select>
          </label>
        }
        @if (action !== 'WITHDRAW') {
          <label>Vencimiento {{ action === 'GRANT' ? '(un mes calendario si se deja vacío)' : '' }}
            <input type="datetime-local" name="ends" [(ngModel)]="ends" [required]="action === 'EXTEND'">
          </label>
        }
        <label>Motivo <textarea name="reason" [(ngModel)]="reason" maxlength="500" required></textarea></label>
        <button type="submit" [disabled]="courtesy.invalid || busy() || !reason.trim()">Confirmar cortesía</button>
      </form>
      <h3>Historial de cortesías</h3>
      <ul>
        @for (row of history(); track row.id) {
          <li>{{ actions[row.action] }} · {{ row.startsAt | date:'dd/MM/yyyy HH:mm':'-0500' }}
            a {{ row.endsAt | date:'dd/MM/yyyy HH:mm':'-0500' }} · {{ row.reason }} · Cuenta {{ row.actorId }}
            · {{ row.recordedAt | date:'dd/MM/yyyy HH:mm':'-0500' }}</li>
        } @empty { <li>Todavía no hay cortesías registradas.</li> }
      </ul>
      @if (more()) { <button type="button" (click)="loadHistory(history().at(-1)?.id)">Ver historial anterior</button> }
    </section>
  `,
})
export class PlatformSchoolComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  readonly school = input.required<number>();
  readonly schoolName = input.required<string>();
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly representatives = signal<Representative[]>([]);
  readonly history = signal<Courtesy[]>([]);
  readonly more = signal(false);
  readonly actions = { GRANT: 'Concedida', EXTEND: 'Ampliada', WITHDRAW: 'Retirada' };
  candidate: Representative | null = null;
  kind = 'director';
  schoolReference = '';
  authorityReference = '';
  validUntil = '';
  action: Courtesy['action'] = 'GRANT';
  target = '';
  starts = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  ends = '';
  reason = '';
  private pending: { fingerprint: string; id: string } | null = null;
  private get base(): string { return `${environment.apiUrl}/platform/institutions/${this.school()}/subscription/v1`; }

  ngOnInit(): void {
    this.http.get<Representative[]>(`${environment.apiUrl}/platform/institutions/v1/${this.school()}/representation`)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: rows => { this.representatives.set(rows); this.candidate = rows.length === 1 ? rows[0] : null; },
        error: failure => this.report(failure),
      });
    this.loadHistory();
  }

  loadHistory(before?: number): void {
    this.http.get<Courtesy[]>(`${this.base}/courtesies`, { params: before ? { before } : {} })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: rows => {
          this.more.set(rows.length > 20);
          this.history.update(previous => [...(before ? previous : []), ...rows.slice(0, 20)]);
        },
        error: failure => this.report(failure),
      });
  }

  modifiable(): Courtesy[] {
    const seen = new Set<string>();
    return this.history().filter(row => {
      if (seen.has(row.grantId)) return false;
      seen.add(row.grantId);
      return row.action !== 'WITHDRAW' && Date.parse(row.endsAt) > Date.now();
    });
  }

  verify(): void {
    this.submit(this.http.post(`${this.base}/verify`, { evidenceReference: this.schoolReference }), 'Colegio verificado.');
  }

  represent(): void {
    const candidate = this.candidate;
    if (!candidate) return;
    const common = { evidenceReference: this.authorityReference, validUntil: new Date(this.validUntil).toISOString() };
    if (this.kind === 'commercial') {
      this.submit(this.http.post(`${this.base}/authority`, { ...common, accountId: candidate.accountId }), 'Facultad comercial registrada.');
    } else if (candidate.documentId) {
      this.submit(this.http.post(`${environment.apiUrl}/agreements/review/directors/${this.school()}/${candidate.membershipId}`,
        { ...common, documentId: candidate.documentId, result: 'VERIFIED', requestId: this.operation(common) }),
        'Representación verificada. El director puede aceptar el contrato desde su cuenta.');
    }
  }

  saveCourtesy(): void {
    const command = {
      action: this.action, grantId: this.action === 'GRANT' ? null : this.target,
      startsAt: this.action === 'GRANT' ? new Date(this.starts).toISOString() : null,
      endsAt: this.action !== 'WITHDRAW' && this.ends ? new Date(this.ends).toISOString() : null,
      reason: this.reason.trim(),
    };
    this.submit(this.http.post(`${this.base}/courtesies`, { ...command, operationId: this.operation(command) }),
      'Cortesía registrada.', () => { this.reason = ''; this.loadHistory(); });
  }

  private operation(payload: object): string {
    const fingerprint = JSON.stringify(payload);
    if (this.pending?.fingerprint !== fingerprint) this.pending = { fingerprint, id: crypto.randomUUID() };
    return this.pending.id;
  }

  private submit(request: Observable<unknown>, message: string, onSuccess?: () => void): void {
    if (this.busy()) return;
    this.error.set('');
    this.notice.set('');
    this.busy.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.busy.set(false))).subscribe({
      next: () => { this.pending = null; this.notice.set(message); onSuccess?.(); },
      error: failure => this.report(failure),
    });
  }

  private report(failure: HttpErrorResponse): void {
    this.error.set(failure.error?.message || 'No se pudo confirmar la operación. Revisa el estado y vuelve a intentarlo.');
  }
}
