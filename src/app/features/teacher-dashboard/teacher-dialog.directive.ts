import { Directive, ElementRef, afterNextRender, inject } from '@angular/core';

@Directive({ selector: 'dialog[appTeacherDialog]' })
export class TeacherDialogDirective {
  constructor() {
    const dialog = inject<ElementRef<HTMLDialogElement>>(ElementRef).nativeElement;
    afterNextRender(() => {
      if (dialog.isConnected && !dialog.open) dialog.showModal();
    });
  }
}
