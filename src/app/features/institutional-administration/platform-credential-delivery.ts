import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, finalize } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { SCHOOL_API } from './platform.models';

export interface IssuedCredential { institutionId: number; username: string; temporaryPassword: string }
interface DeliveryReceipt { operationId: string; recovery: boolean; support?: boolean }

@Injectable()
export class PlatformCredentialDelivery {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly key = 'chemicallab.school.delivery.' + this.auth.currentUser()?.userId;
  private readonly endpoint = SCHOOL_API + '/credential-delivery';
  private receipt: DeliveryReceipt | null = this.read();

  readonly pending = signal(false);
  readonly issued = signal<IssuedCredential | null>(null);
  readonly busy = signal(false);
  readonly unchecked = signal(false);
  readonly error = signal('');
  readonly blocked = computed(() => this.busy() || this.pending() || this.unchecked() || this.issued() !== null);

  restore(): void {
    if (this.receipt) this.check();
  }

  issue(receipt: DeliveryReceipt, request: Observable<IssuedCredential>, receive: (value: IssuedCredential) => void): void {
    if (this.blocked()) return;
    this.error.set('');
    this.save(receipt);
    this.call(request, value => {
      this.issued.set(value);
      receive(value);
    }, failure => {
      this.error.set(failure.error?.message || 'No se pudo confirmar la emisión. Revisa los datos y vuelve a intentarlo.');
      if (failure.status === 0 || failure.status === 408 || failure.status >= 500) this.check();
      else this.save(null);
    });
  }

  check(): void {
    const receipt = this.receipt;
    if (!receipt || this.busy()) return;
    this.call(this.http.post<void>(this.endpoint + '/status', receipt), () => {
      this.error.set('');
      this.unchecked.set(false);
      this.pending.set(true);
    }, failure => this.unavailable(failure));
  }

  recover(receive: (value: IssuedCredential) => void): void {
    if (!this.pending() || !this.receipt || this.busy()) return;
    this.call(this.http.post<IssuedCredential>(this.endpoint, this.receipt), value => {
      this.pending.set(false);
      this.issued.set(value);
      receive(value);
    }, failure => {
      this.unavailable(failure);
      if (!this.unchecked()) this.error.set('Las credenciales de esta emisión ya no están disponibles.');
    });
  }

  hideIssued(): void {
    if (!this.issued()) return;
    this.issued.set(null);
    this.pending.set(true);
  }

  clear(): void {
    if (this.busy()) return;
    this.save(null);
    this.pending.set(false);
    this.unchecked.set(false);
    this.issued.set(null);
    this.error.set('');
  }

  private unavailable(failure: HttpErrorResponse): void {
    this.pending.set(false);
    if ([400, 403, 404, 409].includes(failure.status)) {
      this.unchecked.set(false);
      this.save(null);
    } else {
      this.unchecked.set(true);
    }
  }

  private call<T>(request: Observable<T>, success: (value: T) => void, error: (failure: HttpErrorResponse) => void): void {
    this.busy.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.busy.set(false))).subscribe({
      next: value => { this.busy.set(false); success(value); },
      error: failure => {
        // Let the current request finalize before checking a response that may have been lost.
        queueMicrotask(() => {
          if (!this.destroyRef.destroyed) error(failure);
        });
      },
    });
  }

  private save(receipt: DeliveryReceipt | null): void {
    this.receipt = receipt;
    try {
      if (receipt) sessionStorage.setItem(this.key, JSON.stringify(receipt));
      else sessionStorage.removeItem(this.key);
    } catch { /* In-memory retry is still available. */ }
  }

  private read(): DeliveryReceipt | null {
    try {
      const value = JSON.parse(sessionStorage.getItem(this.key) ?? 'null');
      return value && typeof value.recovery === 'boolean' && typeof value.operationId === 'string'
        && (value.support === undefined || typeof value.support === 'boolean')
        && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.operationId) ? value : null;
    } catch { return null; }
  }
}
