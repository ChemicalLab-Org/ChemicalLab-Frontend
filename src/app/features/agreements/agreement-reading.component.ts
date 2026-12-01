import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { AgreementText } from '../../core/services/agreements.service';

@Component({
  selector: 'app-agreement-reading',
  imports: [DatePipe],
  template: `
    <p class="document-meta">Actualizado el {{ text().document.publishedAt | date:'dd/MM/yyyy' }} · Versión {{ text().document.version }}</p>
    <p class="document-summary">{{ text().document.changeSummary }}</p>
    <div class="body">
      @for (block of blocks(); track $index) {
        @if (block.startsWith('## ')) { <h3>{{ block.slice(3) }}</h3> }
        @else { <p>{{ block }}</p> }
      }
    </div>
    <details>
      <summary>Información de la versión</summary>
      <p>Huella SHA-256 del texto</p>
      <code>{{ text().document.sha256 }}</code>
    </details>
  `,
  styles: `
    :host { display: block; }
    .document-meta { color: var(--color-neutral-500); font-size: .8125rem; margin: 0 0 1.25rem; }
    .document-summary { color: var(--color-neutral-600); line-height: 1.6; }
    .body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.85; margin-block: 1.5rem 2rem; font-size: .9375rem; }
    .body h3 { margin-block: 1.5rem .5rem; line-height: 1.4; }
    .body p { margin: 0 0 1rem; }
    details { border-top: 1px solid var(--color-neutral-200); padding-top: 1rem; color: var(--color-neutral-500); font-size: .75rem; }
    code { overflow-wrap: anywhere; display: block; margin-top: .5rem; }
    summary { cursor: pointer; width: fit-content; }
    summary:focus-visible { outline: 2px solid var(--color-primary-600); outline-offset: 4px; }
  `,
})
export class AgreementReadingComponent {
  readonly text = input.required<AgreementText>();
  readonly blocks = computed(() => this.text().body.split(/\r?\n\s*\r?\n/).filter(Boolean));
}
