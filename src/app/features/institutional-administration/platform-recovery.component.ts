import { Component, inject, input, output } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { IssuedCredential, PlatformCredentialDelivery } from './platform-credential-delivery';

@Component({
  selector: 'app-platform-delivery',
  styleUrl: './platform-management.scss',
  template: `
    @if (delivery.error()) { <p class="feedback feedback--error" role="alert">{{ delivery.error() }}</p> }
    @if (delivery.issued(); as credential) {
      <div class="feedback" aria-label="Entrega protegida de credenciales">
        <h2>Credenciales temporales</h2>
        <p>Entrega estas credenciales solo a la persona titular. Deberá cambiar la contraseña al ingresar.</p>
        <dl><dt>Usuario</dt><dd>{{ credential.username }}</dd><dt>Contraseña temporal</dt><dd><code>{{ credential.temporaryPassword }}</code></dd></dl>
        <button type="button" class="control" (click)="delivery.clear()">Completar entrega</button>
      </div>
    } @else if (delivery.pending()) {
      <div class="feedback">
        <p role="status">Hay credenciales temporales pendientes de entrega en esta pestaña. Puedes volver a mostrarlas.</p>
        <button type="button" class="control primary" (click)="delivery.recover(emit)" [disabled]="delivery.busy()">Recuperar credenciales</button>
        <button type="button" class="control" (click)="delivery.clear()" [disabled]="delivery.busy()">Descartar entrega</button>
      </div>
    } @else if (delivery.unchecked()) {
      <div class="feedback feedback--error">
        <p role="status">No se pudo comprobar la última emisión.</p>
        <button type="button" class="control" (click)="delivery.check()" [disabled]="delivery.busy()">Volver a comprobar</button>
        <button type="button" class="control" (click)="delivery.clear()" [disabled]="delivery.busy()">Descartar aviso</button>
      </div>
    }
  `,
})
export class PlatformDeliveryComponent {
  readonly delivery = inject(PlatformCredentialDelivery);
  readonly recovered = output<IssuedCredential>();
  readonly emit = (value: IssuedCredential) => this.recovered.emit(value);
}

@Component({
  selector: 'app-platform-recovery-form',
  imports: [FormsModule],
  styleUrl: './platform-management.scss',
  template: `
    <form #form="ngForm" class="management sheet fields" (ngSubmit)="submit()">
      <h3>Restablecer acceso</h3>
      <p>{{ account() }}</p>
      <label>Motivo <textarea name="reason" [(ngModel)]="reason" required maxlength="500"></textarea></label>
      <label class="choice"><input type="checkbox" name="confirmed" [(ngModel)]="confirmed" />He verificado la solicitud de recuperación.</label>
      <p>Se cerrarán las sesiones de esta cuenta. La persona deberá cambiar la contraseña temporal al ingresar.</p>
      <div class="actions">
        <button type="submit" class="control primary" [disabled]="form.invalid || !confirmed || !reason.trim() || delivery.blocked()">Confirmar restablecimiento</button>
        <button type="button" class="control" (click)="cancelled.emit()" [disabled]="delivery.busy()">Cancelar</button>
      </div>
    </form>
  `,
})
export class PlatformRecoveryFormComponent {
  private readonly http = inject(HttpClient);
  readonly delivery = inject(PlatformCredentialDelivery);
  readonly endpoint = input.required<string>();
  readonly account = input.required<string>();
  readonly cancelled = output<void>();
  readonly recovered = output<IssuedCredential>();
  reason = '';
  confirmed = false;
  private attempt: { key: string; id: string } | null = null;

  submit(): void {
    const reason = this.reason.trim();
    if (!reason || !this.confirmed || this.delivery.blocked()) return;
    const key = JSON.stringify([this.endpoint(), reason]);
    if (this.attempt?.key !== key) this.attempt = { key, id: crypto.randomUUID() };
    const operationId = this.attempt.id;
    this.delivery.issue({ operationId, recovery: true }, this.http.post<IssuedCredential>(this.endpoint(),
      { operationId, reason, confirmed: true }), value => this.recovered.emit(value));
  }
}
