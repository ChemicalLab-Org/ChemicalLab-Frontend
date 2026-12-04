import { HttpClient } from '@angular/common/http';
import { Component, ElementRef, inject, input, OnInit, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, switchMap, timer } from 'rxjs';
import { ADMINISTRATIVE_LABELS, AdministrativeStatus, SCHOOL_API, USER_SUPPORT_API } from './platform.models';

export interface CourtesySchool {
  id: number;
  name: string;
  administrativeStatus: AdministrativeStatus;
}

@Component({
  selector: 'app-courtesy-school-picker',
  styleUrl: './platform-management.scss',
  host: { '(document:pointerdown)': 'closeOutside($event)', '(focusout)': 'closeOnBlur($event)' },
  template: `
    <div class="management school-picker">
      <label class="form-label" [for]="inputId()">{{ support() ? 'Colegio' : 'Colegio verificado' }}</label>
      <div class="school-picker__control">
        <input #searchInput [id]="inputId()" class="input" type="text" role="combobox" aria-autocomplete="list" aria-required="true"
          [attr.aria-expanded]="expanded()" [attr.aria-controls]="expanded() ? inputId() + '-options' : null"
          [attr.aria-activedescendant]="activeOption() ? optionId(activeOption()!.id) : null"
          placeholder="Buscar y seleccionar un colegio" autocomplete="off" maxlength="120"
          [value]="query()" (input)="search($any($event.target).value)" (keydown)="keydown($event)" />
        <button class="btn btn-ghost school-picker__toggle" type="button" tabindex="-1"
          [attr.aria-label]="expanded() ? 'Cerrar lista de colegios' : 'Abrir lista de colegios'"
          (click)="toggle()">
          <span class="material-icons" aria-hidden="true">{{ expanded() ? 'expand_less' : 'expand_more' }}</span>
        </button>
      </div>
      @if (expanded()) {
        <div class="school-picker__popup">
          <ul [id]="inputId() + '-options'" role="listbox" aria-label="Colegios elegibles" [attr.aria-busy]="loading()">
            @for (school of options(); track school.id; let index = $index) {
              <li role="option" [id]="optionId(school.id)" [class.active]="index === active()"
                [attr.aria-selected]="selected()?.id === school.id" (pointerdown)="$event.preventDefault()"
                (click)="choose(school)">
                {{ school.name }} <span class="muted">· {{ labels[school.administrativeStatus] }}</span>
              </li>
            }
          </ul>
          @if (loading()) { <p role="status">Buscando colegios…</p> }
          @else if (failed()) {
            <p role="status">No se pudo consultar colegios. Vuelve a escribir para reintentar.</p>
          } @else if (!options().length) { <p role="status">No se encontraron colegios elegibles.</p> }
        </div>
      }
    </div>
  `,
})
export class CourtesySchoolPickerComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly searchInput = viewChild.required<ElementRef<HTMLInputElement>>('searchInput');
  private readonly queries = new Subject<string>();
  readonly changed = output<CourtesySchool | null>();
  readonly support = input(false);
  readonly labels = ADMINISTRATIVE_LABELS;
  readonly query = signal('');
  readonly options = signal<CourtesySchool[]>([]);
  readonly selected = signal<CourtesySchool | null>(null);
  readonly active = signal(-1);
  readonly expanded = signal(false);
  readonly loading = signal(false);
  readonly failed = signal(false);

  constructor() {
    this.queries.pipe(
      // Switch immediately so an older response cannot repopulate the list during the debounce.
      switchMap(search => (search ? timer(220) : of(0)).pipe(
        switchMap(() => this.http.get<CourtesySchool[]>(this.support() ? USER_SUPPORT_API + '/schools'
          : SCHOOL_API + '/courtesy-options', { params: { search } })),
        map(options => ({ options, failed: false })),
        catchError(() => of({ options: [], failed: true })),
      )),
      takeUntilDestroyed(),
    ).subscribe(result => {
      this.options.set(result.options);
      this.loading.set(false);
      this.failed.set(result.failed);
    });
  }

  ngOnInit(): void { this.load(''); }

  inputId(): string { return this.support() ? 'support-school' : 'courtesy-school'; }

  optionId(id: number): string { return this.inputId() + '-' + id; }

  search(value: string): void {
    this.query.set(value);
    if (this.selected()) {
      this.selected.set(null);
      this.changed.emit(null);
    }
    this.expanded.set(true);
    this.load(value.trim());
  }

  toggle(): void {
    if (this.expanded()) this.close();
    else {
      this.expanded.set(true);
      if (this.failed()) this.load(this.query().trim());
    }
    this.searchInput().nativeElement.focus();
  }

  closeOutside(event: PointerEvent): void {
    if (event.target instanceof Node && !this.host.nativeElement.contains(event.target)) this.close();
  }

  closeOnBlur(event: FocusEvent): void {
    if (!(event.relatedTarget instanceof Node) || !this.host.nativeElement.contains(event.relatedTarget)) this.close();
  }

  private close(): void {
    this.expanded.set(false);
    this.active.set(-1);
  }

  activeOption(): CourtesySchool | undefined {
    return this.expanded() ? this.options()[this.active()] : undefined;
  }

  keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.expanded()) {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.expanded.set(true);
      const count = this.options().length;
      if (!count) return;
      const current = this.active();
      const next = event.key === 'ArrowDown' ? (current + 1) % count : current <= 0 ? count - 1 : current - 1;
      this.active.set(next);
      const id = this.options()[next].id;
      queueMicrotask(() => document.getElementById(this.optionId(id))?.scrollIntoView?.({ block: 'nearest' }));
      return;
    }
    if (event.key === 'Enter' && this.expanded()) {
      event.preventDefault();
      const active = this.activeOption();
      if (active) this.choose(active);
    }
  }

  choose(school: CourtesySchool): void {
    this.selected.set(school);
    this.query.set(school.name);
    this.expanded.set(false);
    this.active.set(-1);
    this.changed.emit(school);
  }

  private load(query: string): void {
    this.options.set([]);
    this.active.set(-1);
    this.loading.set(true);
    this.failed.set(false);
    this.queries.next(query);
  }
}
