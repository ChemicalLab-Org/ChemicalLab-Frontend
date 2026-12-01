import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  AgreementAction, AgreementDecision, AgreementItem, AgreementOverview, AgreementsService, AgreementText,
} from '../../core/services/agreements.service';
import { AgreementReadingComponent } from './agreement-reading.component';

@Component({
  selector: 'app-institutional-agreements',
  imports: [RouterLink, DatePipe, AgreementReadingComponent],
  templateUrl: './institutional-agreements.html',
  styleUrl: './agreements.scss',
})
export class InstitutionalAgreementsComponent {
  private readonly agreements = inject(AgreementsService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly overview = signal<AgreementOverview | null>(null);
  protected readonly history = signal<AgreementDecision[]>([]);
  protected readonly nextBefore = signal<number | null>(null);
  protected readonly historyLoading = signal(false);
  protected readonly historyError = signal(false);
  private readonly historyRequested = signal(false);
  protected readonly selected = signal<AgreementItem | null>(null);
  protected readonly text = signal<AgreementText | null>(null);
  protected readonly checked = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly status = signal('');
  private readonly requests = new Map<AgreementAction, string>();
  readonly institutionId = input<number | null>(null);
  readonly changed = output<void>();
  protected readonly personal = inject(ActivatedRoute).snapshot.data['personalConsents'] === true;
  protected readonly items = computed(() => this.overview()?.items.filter(item =>
    this.personal ? item.document.kind === 'CONSENT' && item.decisionAuthority !== null
      : (item.document.kind === 'INSTITUTIONAL' || item.document.kind === 'CONSENT')
        && item.document.institutionId === this.institutionId()
        && (item.document.kind === 'INSTITUTIONAL' || item.decisionAuthority !== null || item.currentAction !== null)) ?? []);

  protected readonly actions: Record<AgreementAction, string> = {
    ACCEPT: 'Aceptación', ACKNOWLEDGE: 'Constancia de lectura', GRANT: 'Autorización',
    DECLINE: 'Rechazo', WITHDRAW: 'Retirada',
  };
  constructor() {
    this.loadOverview();
  }

  protected loadOverview() {
    this.error.set('');
    this.agreements.overview().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: overview => this.overview.set(overview),
      error: () => this.error.set('No se pudieron consultar los acuerdos de la cuenta.'),
    });
  }

  protected loadHistory(before?: number) {
    this.historyRequested.set(true);
    this.historyLoading.set(true);
    this.historyError.set(false);
    this.agreements.history(before).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (page) => {
        this.history.update((current) => before === undefined ? page.decisions : [...current, ...page.decisions]);
        this.nextBefore.set(page.nextBefore);
        this.historyLoading.set(false);
      },
      error: () => {
        this.historyError.set(true);
        this.historyLoading.set(false);
      },
    });
  }

  protected open(item: AgreementItem) {
    this.checked.set(false);
    this.error.set('');
    this.status.set('');
    this.text.set(null);
    this.requests.clear();
    this.selected.set(this.selected() === item ? null : item);
    if (!this.selected()) return;
    this.agreements.text(item.document.id, false).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (text) => { if (this.selected() === item) this.text.set(text); },
      error: () => {
        if (this.selected() !== item) return;
        this.selected.set(null);
        this.error.set('No se pudo abrir esta versión del documento.');
      },
    });
  }

  protected submit(item: AgreementItem, action: AgreementAction) {
    if (this.saving() || this.selected() !== item || !this.items().includes(item) || !this.text() || !item.decisionAuthority) return;
    if ((action === 'ACCEPT' || action === 'ACKNOWLEDGE' || action === 'GRANT') && !this.checked()) return;
    const requestId = this.requests.get(action) ?? crypto.randomUUID();
    this.requests.set(action, requestId);
    this.error.set('');
    this.status.set('');
    this.saving.set(true);
    this.agreements.submit(item, action, requestId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.selected.set(null);
        this.text.set(null);
        this.status.set('Tu decisión quedó registrada.');
        this.loadOverview();
        this.changed.emit();
        if (this.historyRequested()) this.loadHistory();

      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        if (error.status === 409 || error.status === 403) {
          this.selected.set(null);
          this.loadOverview();
        }
        this.error.set(error.error?.message ?? 'No se pudo confirmar el registro. Puedes intentarlo otra vez.');
      },
    });
  }
}
