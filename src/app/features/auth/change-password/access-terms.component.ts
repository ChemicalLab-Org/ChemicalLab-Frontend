import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, concatMap, defer, finalize, from, of, switchMap, tap, throwError, toArray } from 'rxjs';
import { AgreementDocument, AgreementItem, AgreementOverview, AgreementsService, AgreementText } from '../../../core/services/agreements.service';
import { AuthService } from '../../../core/services/auth.service';
import { FAMILY_NOTICE_CODE, PRIVACY_NOTICE_CODE } from '../../agreements/agreement-codes';
import { AgreementReadingComponent } from '../../agreements/agreement-reading.component';

@Component({
  selector: 'app-access-terms',
  imports: [AgreementReadingComponent],
  templateUrl: './access-terms.html',
  styleUrl: './access-terms.scss',
})
export class AccessTermsComponent {
  private readonly agreements = inject(AgreementsService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly subject = this.auth.currentUser()?.userId;
  private readonly requests = new Map<string, string>();
  private previousFocus: HTMLElement | null = null;
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('documentDialog');

  readonly loaded = output<AgreementOverview>();
  readonly state = signal<AgreementOverview | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly checked = signal(false);
  readonly institutionalChecked = signal(false);
  readonly saving = signal(false);
  readonly reading = signal<AgreementDocument | null>(null);
  readonly text = signal<AgreementText | null>(null);
  readonly readingError = signal('');

  constructor() { this.load(); }

  pending(): AgreementItem[] {
    return this.state()?.items.filter(item => item.document.kind === 'TERMS' && item.document.required
      && item.document.institutionId === null && item.currentAction !== 'ACCEPT') ?? [];
  }

  institutional(): AgreementItem[] {
    if (!this.state()?.institutionalPending) return [];
    return this.state()!.items.filter(item => item.document.kind === 'INSTITUTIONAL'
      && item.document.required && item.decisionAuthority === 'INSTITUTION' && item.currentAction !== 'ACCEPT');
  }

  canAccept(): boolean {
    const pending = this.pending();
    return pending.length > 0 && pending.every(item => item.subjectId === this.subject
      && (item.decisionAuthority === 'SELF' || item.decisionAuthority === 'REVIEWED_SELF'));
  }

  canContinue(): boolean {
    return !this.loading() && !this.error() && !this.saving() && this.state() !== null
      && (!this.state()!.globalBlocked || (this.canAccept() && this.checked()))
      && (!this.state()!.institutionalPending || (this.institutional().length > 0 && this.institutionalChecked()));
  }

  notice(): AgreementDocument | undefined {
    const notices = this.state()?.items.filter(item => item.document.kind === 'NOTICE' && item.document.institutionId === null) ?? [];
    // El aviso de privacidad, no el familiar: ambos son de tipo NOTICE.
    return (notices.find(item => item.document.code === PRIVACY_NOTICE_CODE)
      ?? notices.find(item => item.document.code !== FAMILY_NOTICE_CODE))?.document;
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.checked.set(false);
    this.institutionalChecked.set(false);
    this.requests.clear();
    this.agreements.overview().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: state => this.receive(state),
      error: (error: HttpErrorResponse) => {
        if (error.status === 404) this.receive({ enabled: false, globalBlocked: false, items: [] });
        else { this.loading.set(false); this.error.set('No pudimos consultar las condiciones de acceso. Vuelve a intentarlo.'); }
      },
    });
  }

  private receive(state: AgreementOverview): void {
    this.state.set(state);
    this.loading.set(false);
    this.loaded.emit(state);
  }

  complete(): Observable<AgreementOverview> {
    return defer(() => {
      if (!this.canContinue() || this.auth.currentUser()?.userId !== this.subject) {
        return throwError(() => new Error('Revisa las condiciones de acceso antes de continuar.'));
      }
      if (!this.state()!.globalBlocked && !this.state()!.institutionalPending) return of(this.state()!);
      const token = this.auth.getToken();
      const pending = [...(this.state()!.globalBlocked ? this.pending() : []), ...this.institutional()];
      this.saving.set(true);
      return from(pending).pipe(
        concatMap(item => {
          if (this.auth.getToken() !== token) return throwError(() => new Error('La sesión cambió. Inicia sesión de nuevo.'));
          const key = `${item.document.id}:${item.subjectId}`;
          const request = this.requests.get(key) ?? crypto.randomUUID();
          this.requests.set(key, request);
          return this.agreements.submit(item, 'ACCEPT', request);
        }),
        toArray(),
        switchMap(() => this.agreements.overview()),
        tap({
          next: state => {
            this.receive(state);
            if (state.globalBlocked || state.institutionalPending) {
              this.checked.set(false);
              this.institutionalChecked.set(false);
              throw new Error('Las condiciones se actualizaron. Revísalas antes de continuar.');
            }
          },
          error: (error: unknown) => {
            if (error instanceof HttpErrorResponse && (error.status === 409 || error.status === 403)) this.load();
          },
        }),
        finalize(() => this.saving.set(false)),
      );
    });
  }

  open(document: AgreementDocument, event: Event): void {
    event.preventDefault();
    this.previousFocus = globalThis.document.activeElement as HTMLElement | null;
    this.reading.set(document);
    this.text.set(null);
    this.readingError.set('');
    this.dialog()?.nativeElement.showModal();
    this.agreements.text(document.id, false).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: text => { if (this.reading()?.id === document.id) this.text.set(text); },
      error: () => { if (this.reading()?.id === document.id) this.readingError.set('No pudimos abrir el documento. Cierra esta ventana y vuelve a intentarlo.'); },
    });
  }

  close(): void {
    this.dialog()?.nativeElement.close();
    this.reading.set(null);
    this.previousFocus?.focus();
  }
}
