import { Component, effect, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { buildInitials } from '../../shared/utils/display-format.util';
import { IssuedCredential, PlatformCredentialDelivery } from './platform-credential-delivery';
import { PlatformDialogComponent } from './platform-dialog.component';

@Component({
  selector: 'app-platform-credential-content',
  styleUrl: './platform-management.scss',
  template: `
    <p>Entrega las credenciales solo a la persona titular. Deberá cambiar la contraseña al ingresar.</p>
    <dl class="facts"><dt>Usuario</dt><dd><code>{{ credential().username }}</code></dd>
      <dt>Contraseña temporal</dt><dd><code>{{ credential().temporaryPassword }}</code></dd></dl>
    @if (copyStatus()) { <p role="status">{{ copyStatus() }}</p> }
    <div class="actions end">
      <button type="button" class="btn btn-secondary" (click)="copy(credential().username, 'Usuario')">Copiar usuario</button>
      @if (copyPassword()) {
        <button type="button" class="btn btn-secondary" (click)="copy(credential().temporaryPassword, 'Contraseña')">Copiar contraseña</button>
      }
      <button type="button" class="btn btn-primary" (click)="completed.emit()">Completar entrega</button>
    </div>
  `,
})
export class PlatformCredentialContentComponent {
  readonly credential = input.required<Pick<IssuedCredential, 'username' | 'temporaryPassword'>>();
  readonly copyPassword = input(false);
  readonly completed = output<void>();
  readonly copyStatus = signal('');

  async copy(value: string, label: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      this.copyStatus.set(label === 'Usuario' ? 'Usuario copiado.' : 'Contraseña copiada.');
    } catch {
      this.copyStatus.set('No se pudo copiar. Selecciona el valor y cópialo manualmente.');
    }
  }
}

@Component({
  selector: 'app-platform-delivery',
  imports: [PlatformDialogComponent, PlatformCredentialContentComponent],
  styleUrl: './platform-management.scss',
  template: `
    @if (delivery.error()) { <p class="alert alert-danger" role="alert">{{ delivery.error() }}</p> }
    @if (delivery.issued(); as credential) {
      @if (!inline()) {
        <app-platform-dialog title="Credenciales temporales" [origin]="credentialOrigin" (closed)="delivery.hideIssued()">
          <app-platform-credential-content [credential]="credential" (completed)="delivery.clear()" />
        </app-platform-dialog>
      }
    } @else {
      @if (delivery.pending()) {
        <div class="alert alert-info delivery-notice">
          <p role="status">Hay credenciales temporales pendientes de entrega en esta pestaña.</p>
          <div class="actions">
            <button #recoverButton type="button" class="btn btn-primary" (click)="recover()" [disabled]="delivery.busy()">Recuperar credenciales</button>
            <button type="button" class="btn btn-secondary" (click)="delivery.clear()" [disabled]="delivery.busy()">Descartar entrega</button>
          </div>
        </div>
      } @else if (delivery.unchecked()) {
        <div class="alert alert-danger delivery-notice">
          <p role="status">No se pudo comprobar la última emisión.</p>
          <div class="actions">
            <button type="button" class="btn btn-secondary" (click)="delivery.check()" [disabled]="delivery.busy()">Volver a comprobar</button>
            <button type="button" class="btn btn-secondary" (click)="delivery.clear()" [disabled]="delivery.busy()">Descartar aviso</button>
          </div>
        </div>
      }
    }
  `,
})
export class PlatformDeliveryComponent {
  readonly delivery = inject(PlatformCredentialDelivery);
  readonly origin = input<HTMLElement | null>(null);
  readonly inline = input(false);
  readonly recovered = output<IssuedCredential>();
  private readonly recoverButton = viewChild<ElementRef<HTMLButtonElement>>('recoverButton');
  private recoverOrigin: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const button = this.recoverButton()?.nativeElement;
      if (button && this.recoverOrigin && !this.recoverOrigin.isConnected) button.focus();
    });
  }

  get credentialOrigin(): HTMLElement | null { return this.recoverOrigin ?? this.origin(); }

  recover(): void {
    this.recoverOrigin = this.recoverButton()?.nativeElement ?? null;
    this.delivery.recover(value => this.recovered.emit(value));
  }
}

@Component({
  selector: 'app-platform-recovery-form',
  imports: [FormsModule, PlatformDialogComponent, PlatformDeliveryComponent, PlatformCredentialContentComponent],
  styleUrls: ['../teacher/passwords/teacher-passwords.component.scss', './platform-management.scss'],
  template: `
    <app-platform-dialog [title]="delivery.issued() ? 'Credenciales temporales' : 'Restablecer acceso'"
      [origin]="origin()" [dirty]="recoveryDirty"
      [saving]="delivery.busy()" (closed)="close()">
      @if (delivery.issued(); as credential) {
        <app-platform-credential-content [credential]="credential" (completed)="complete()" />
      } @else {
        <form #form="ngForm" (ngSubmit)="submit()">
          <div class="student-card">
            <div class="student-card__avatar" aria-hidden="true">{{ initials(account()) }}</div>
            <div class="student-card__info">
              <div class="student-card__name">{{ account() }}</div>
              <div class="student-card__meta">{{ username() }}</div>
              <div class="student-card__meta">{{ school() }}</div>
            </div>
          </div>
          <app-platform-delivery [inline]="true" (recovered)="recovered.emit($event)" />
          @if (!delivery.pending() && !delivery.unchecked()) {
            <div class="form-group">
              <label class="form-label" for="recovery-reason">Motivo</label>
              <textarea id="recovery-reason" class="textarea" name="reason" [(ngModel)]="reason" required maxlength="500"></textarea>
            </div>
            <label class="choice"><input type="checkbox" name="confirmed" [(ngModel)]="confirmed" />He verificado la solicitud de recuperación.</label>
            <div class="alert alert-info modal__note">
              <span class="material-icons" aria-hidden="true">info</span>
              Se cerrarán las sesiones de esta cuenta. La persona deberá cambiar la contraseña temporal al ingresar.
            </div>
            <div class="modal__actions">
              <button type="button" class="btn btn-secondary" (click)="dialog().requestClose()" [disabled]="delivery.busy()">Cancelar</button>
              <button type="submit" class="btn btn-primary" [disabled]="form.invalid || !confirmed || !reason.trim() || delivery.blocked()">
                {{ delivery.busy() ? 'Restableciendo…' : 'Confirmar restablecimiento' }}
              </button>
            </div>
          }
        </form>
      }
    </app-platform-dialog>
  `,
})
export class PlatformRecoveryFormComponent {
  private readonly http = inject(HttpClient);
  protected readonly initials = buildInitials;
  protected readonly dialog = viewChild.required(PlatformDialogComponent);

  readonly delivery = inject(PlatformCredentialDelivery);
  readonly endpoint = input.required<string>();
  readonly account = input.required<string>();
  readonly username = input('');
  readonly school = input.required<string>();
  readonly origin = input<HTMLElement | null>(null);
  readonly cancelled = output<void>();
  readonly recovered = output<IssuedCredential>();
  reason = '';
  confirmed = false;
  private attempt: { key: string; id: string } | null = null;

  readonly recoveryDirty = () => !this.delivery.issued() && !this.delivery.pending()
    && (this.reason.length > 0 || this.confirmed);

  submit(): void {
    const reason = this.reason.trim();
    if (!reason || !this.confirmed || this.delivery.blocked()) return;
    const key = JSON.stringify([this.endpoint(), reason]);
    if (this.attempt?.key !== key) this.attempt = { key, id: crypto.randomUUID() };
    const operationId = this.attempt.id;
    this.delivery.issue({ operationId, recovery: true }, this.http.post<IssuedCredential>(this.endpoint(),
      { operationId, reason, confirmed: true }), value => this.recovered.emit(value));
  }

  close(): void {
    this.delivery.hideIssued();
    this.cancelled.emit();
  }

  complete(): void {
    this.delivery.clear();
    this.cancelled.emit();
  }
}
