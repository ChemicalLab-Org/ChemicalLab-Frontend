import { HttpClient } from '@angular/common/http';
import { Component, inject, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, switchMap, timer } from 'rxjs';
import { ADMINISTRATIVE_LABELS, AdministrativeStatus, SCHOOL_API } from './platform.models';

export interface CourtesySchool {
  id: number;
  name: string;
  administrativeStatus: AdministrativeStatus;
}

@Component({
  selector: 'app-courtesy-school-picker',
  styleUrl: './platform-management.scss',
  template: `
    <div class="management school-picker">
      <label for="courtesy-school">Colegio verificado</label>
      <input id="courtesy-school" type="text" role="combobox" aria-autocomplete="list" aria-required="true"
        [attr.aria-expanded]="expanded()" [attr.aria-controls]="expanded() ? 'courtesy-school-options' : null"
        [attr.aria-activedescendant]="activeOption() ? 'courtesy-school-' + activeOption()!.id : null"
        autocomplete="off" maxlength="120" [value]="query()" (input)="search($any($event.target).value)"
        (focus)="focus()" (blur)="expanded.set(false)" (keydown)="keydown($event)" />
      @if (expanded()) {
        <div class="school-picker__popup">
          <ul id="courtesy-school-options" role="listbox" aria-label="Colegios elegibles" [attr.aria-busy]="loading()">
            @for (school of options(); track school.id; let index = $index) {
              <li role="option" [id]="'courtesy-school-' + school.id" [class.active]="index === active()"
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
export class CourtesySchoolPickerComponent {
  private readonly http = inject(HttpClient);
  private readonly queries = new Subject<string>();
  readonly changed = output<CourtesySchool | null>();
  readonly labels = ADMINISTRATIVE_LABELS;
  readonly query = signal('');
  readonly options = signal<CourtesySchool[]>([]);
  readonly selected = signal<CourtesySchool | null>(null);
  readonly active = signal(-1);
  readonly expanded = signal(true);
  readonly loading = signal(false);
  readonly failed = signal(false);

  constructor() {
    this.queries.pipe(
      // Switch immediately so an older response cannot repopulate the list during the debounce.
      switchMap(search => (search ? timer(220) : of(0)).pipe(
        switchMap(() => this.http.get<CourtesySchool[]>(SCHOOL_API + '/courtesy-options', { params: { search } })),
        map(options => ({ options, failed: false })),
        catchError(() => of({ options: [], failed: true })),
      )),
      takeUntilDestroyed(),
    ).subscribe(result => {
      this.options.set(result.options);
      this.loading.set(false);
      this.failed.set(result.failed);
    });
    this.load('');
  }

  search(value: string): void {
    this.query.set(value);
    if (this.selected()) {
      this.selected.set(null);
      this.changed.emit(null);
    }
    this.expanded.set(true);
    this.load(value.trim());
  }

  focus(): void {
    this.expanded.set(true);
    if (this.failed()) this.load(this.query().trim());
  }

  activeOption(): CourtesySchool | undefined {
    return this.expanded() ? this.options()[this.active()] : undefined;
  }

  keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.expanded()) {
      event.preventDefault();
      this.expanded.set(false);
      this.active.set(-1);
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
