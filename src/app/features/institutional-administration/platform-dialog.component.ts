import { AfterViewInit, Component, ElementRef, Injector, OnDestroy, afterNextRender, effect, inject, input, output, signal, viewChild } from '@angular/core';

@Component({
  selector: 'app-platform-dialog',
  styleUrls: ['../teacher/passwords/teacher-passwords.component.scss', './platform-dialog.scss'],
  template: `
    <dialog #dialog class="modal modal--form" aria-labelledby="platform-modal-title"
      (cancel)="$event.preventDefault(); requestClose()">
      <header class="modal__header">
        <h2 #heading tabindex="-1" id="platform-modal-title" class="modal__title">
          {{ discarding() ? '¿Descartar los cambios?' : title() }}
        </h2>
        <button type="button" class="modal__close" aria-label="Cerrar diálogo" (click)="requestClose()" [disabled]="saving()">
          <span class="material-icons" aria-hidden="true">close</span>
        </button>
      </header>
      <div class="modal__body" [hidden]="discarding()"><ng-content /></div>
      @if (discarding()) {
        <div class="modal__body">
          <p>Los datos ingresados se perderán si cierras este formulario.</p>
          <div class="modal__actions">
            <button type="button" class="btn btn-secondary" (click)="keepEditing()">Seguir editando</button>
            <button type="button" class="btn btn-danger" (click)="closed.emit()">Descartar cambios</button>
          </div>
        </div>
      }
    </dialog>
  `,
})
export class PlatformDialogComponent implements AfterViewInit, OnDestroy {
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('heading');

  readonly title = input.required<string>();
  readonly dirty = input<() => boolean>(() => false);
  readonly saving = input(false);
  readonly origin = input<HTMLElement | null>(null);
  readonly closed = output<void>();
  readonly discarding = signal(false);

  private opener: HTMLElement | null = null;
  private editingFocus: HTMLElement | null = null;

  constructor() {
    effect(() => {
      this.title();
      afterNextRender(() => {
        const dialog = this.dialog().nativeElement;
        if (dialog.open && !dialog.contains(document.activeElement)) this.heading().nativeElement.focus();
      }, { injector: this.injector });
    });
  }

  ngAfterViewInit(): void {
    this.opener = this.origin() ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    this.dialog().nativeElement.showModal();
    this.heading().nativeElement.focus();
  }

  ngOnDestroy(): void {
    const opener = this.opener;
    queueMicrotask(() => {
      const active = document.activeElement;
      if (opener?.isConnected && !active?.closest('dialog[open]')) opener.focus();
    });
  }

  requestClose(): void {
    if (this.saving()) return;
    if (this.discarding()) {
      this.keepEditing();
      return;
    }
    if (!this.dirty()()) {
      this.closed.emit();
      return;
    }
    this.editingFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.discarding.set(true);
    this.focusAfterRender(this.heading().nativeElement);
  }

  keepEditing(): void {
    this.discarding.set(false);
    this.focusAfterRender(this.editingFocus ?? this.heading().nativeElement);
  }

  private focusAfterRender(element: HTMLElement): void {
    afterNextRender(() => { if (element.isConnected) element.focus(); }, { injector: this.injector });
  }
}
