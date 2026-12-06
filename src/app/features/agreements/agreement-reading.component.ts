import { DatePipe } from '@angular/common';
import { AfterViewInit, Component, ElementRef, OnDestroy, computed, inject, input, signal } from '@angular/core';
import { AgreementText } from '../../core/services/agreements.service';
import { parseAgreementBody } from './agreement-body';

let nextReader = 0;

/** Ancho del contenedor desde el que el índice pasa a una columna lateral fija (52 rem a 16 px). */
const WIDE_PX = 832;

/**
 * Lectura cómoda de un documento de acuerdos: columna de texto de ancho limitado, índice por apartados, barra de
 * avance y teclado completo. El avance es solo informativo: no condiciona ninguna aceptación.
 */
@Component({
  selector: 'app-agreement-reading',
  imports: [DatePipe],
  template: `
    <div class="progress" role="progressbar" aria-label="Avance de lectura"
      aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="percent()" [attr.aria-valuetext]="percent() + ' % leído'">
      <span class="progress__track" aria-hidden="true"><span class="progress__bar" [style.width.%]="percent()"></span></span>
      <span class="progress__label" aria-hidden="true">{{ percent() }} % leído</span>
    </div>
    <div class="layout" [class.layout--wide]="wide()">
      @if (sections().length > 1) {
        <details class="toc" [attr.open]="wide() ? '' : null">
          <summary [attr.tabindex]="wide() ? -1 : null">Índice del documento</summary>
          <nav aria-label="Índice del documento">
            <ol>
              @for (section of sections(); track section.id) {
                <li><a [href]="'#' + section.id" (click)="go(section.id, $event)">{{ section.text }}</a></li>
              }
            </ol>
          </nav>
        </details>
      }
      <div class="text">
        <p class="document-meta">Actualizado el {{ text().document.publishedAt | date:'dd/MM/yyyy' }} · Versión {{ text().document.version }}</p>
        @if (text().document.changeSummary) { <p class="document-summary">{{ text().document.changeSummary }}</p> }
        <div class="body">
          @for (block of blocks(); track $index) {
            @switch (block.type) {
              @case ('heading') {
                @if (block.level === 2) { <h2 [id]="block.id" tabindex="-1">{{ block.text }}</h2> }
                @else { <h3 [id]="block.id" tabindex="-1">{{ block.text }}</h3> }
              }
              @case ('list') {
                @if (block.ordered) {
                  <ol class="list">@for (item of block.items; track $index) { <li>@for (part of item; track $index) { @if (part.strong) { <strong>{{ part.text }}</strong> } @else { {{ part.text }} } }</li> }</ol>
                } @else {
                  <ul class="list">@for (item of block.items; track $index) { <li>@for (part of item; track $index) { @if (part.strong) { <strong>{{ part.text }}</strong> } @else { {{ part.text }} } }</li> }</ul>
                }
              }
              @default {
                <p>@for (part of block.parts; track $index) { @if (part.strong) { <strong>{{ part.text }}</strong> } @else { {{ part.text }} } }</p>
              }
            }
          }
        </div>
      </div>
    </div>
  `,
  styleUrl: './agreement-reading.component.scss',
})
export class AgreementReadingComponent implements AfterViewInit, OnDestroy {
  readonly text = input.required<AgreementText>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly prefix = `lectura-${++nextReader}`;
  /** Contenedor con desplazamiento propio (p. ej. el cuerpo de un diálogo); `null` si se desplaza la ventana. */
  private scroller: HTMLElement | null = null;
  private resize?: ResizeObserver;
  private frame = 0;
  private readonly onScroll = () => {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.measure(); });
  };

  readonly percent = signal(0);
  readonly wide = signal(false);
  readonly blocks = computed(() => parseAgreementBody(this.text().body, this.text().document.title, this.prefix));
  readonly sections = computed(() => this.blocks().flatMap(block => block.type === 'heading' && block.level === 2 ? [block] : []));

  ngAfterViewInit(): void {
    this.scroller = scrollParent(this.host.nativeElement);
    (this.scroller ?? window).addEventListener('scroll', this.onScroll, { passive: true });
    window.addEventListener('resize', this.onScroll, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      this.resize = new ResizeObserver(this.onScroll);
      this.resize.observe(this.host.nativeElement);
    }
    this.measure();
  }

  ngOnDestroy(): void {
    (this.scroller ?? window).removeEventListener('scroll', this.onScroll);
    window.removeEventListener('resize', this.onScroll);
    this.resize?.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
  }

  go(id: string, event: Event): void {
    event.preventDefault();
    const target = this.host.nativeElement.querySelector<HTMLElement>(`[id="${id}"]`);
    if (!target) return;
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  }

  private measure(): void {
    const element = this.host.nativeElement;
    this.wide.set(element.clientWidth >= WIDE_PX);
    const box = element.getBoundingClientRect();
    const view = this.scroller
      ? { top: this.scroller.getBoundingClientRect().top, height: this.scroller.clientHeight }
      : { top: 0, height: window.innerHeight };
    const scrollable = box.height - view.height;
    if (scrollable <= 0) { this.percent.set(100); return; }
    this.percent.set(Math.round(Math.min(1, Math.max(0, (view.top - box.top) / scrollable)) * 100));
  }
}

function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return parent;
  }
  return null;
}
