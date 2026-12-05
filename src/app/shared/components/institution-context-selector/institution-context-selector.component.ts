import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { InstitutionContextService, SchoolStatus } from '../../../core/services/institution-context.service';

/**
 * Selector Colegio → Sección del contexto institucional activo.
 * <p>
 * No depende del rol: muestra lo que el {@link InstitutionContextService} ya resolvió. Con un único colegio
 * o una única sección el valor se muestra fijo; con varios, como lista desplegable.
 */
@Component({
  selector: 'app-institution-context-selector',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./institution-context-selector.component.scss'],
  template: `
    <header class="class-context" aria-label="Colegio y sección">
      @let schools = context.schools();
      @let school = context.school();
      @if (schools.length > 1) {
        <label class="context-field">Colegio
          <select class="select" #schoolControl (change)="pickSchool(schoolControl)" data-testid="context-school">
            @if (!school) { <option value="" selected disabled>Selecciona un colegio</option> }
            @for (item of schools; track item.institutionId) {
              <option [value]="item.institutionId" [selected]="item.institutionId === school?.institutionId">
                {{ item.name }}{{ suffix(item.status) }}
              </option>
            }
          </select>
        </label>
      } @else if (school) {
        <div class="context-field"><span>Colegio</span>
          <strong>{{ school.name }}
            @if (school.status !== 'ACTIVE') { <span class="badge badge-warning">{{ label(school.status) }}</span> }
          </strong>
        </div>
      }
      @if (school && school.sections.length > 1) {
        <label class="context-field">Sección
          <select class="select" #sectionControl (change)="pickSection(sectionControl)" data-testid="context-section">
            @if (!context.section()) { <option value="" selected disabled>Selecciona una sección</option> }
            @for (item of school.sections; track item.classId) {
              <option [value]="item.classId" [selected]="item.classId === context.section()?.classId">{{ item.className }}</option>
            }
          </select>
        </label>
      } @else if (context.section(); as selected) {
        <div class="context-field"><span>Sección</span><strong>{{ selected.className }}</strong></div>
      }

      @if (context.loading() && !context.loaded()) { <p class="context-message" role="status">Cargando colegios y secciones…</p> }
      @if (context.error()) {
        <div class="context-message" role="alert">
          {{ context.error() }}
          <button class="btn btn-secondary btn-sm" type="button" (click)="context.refresh()">Reintentar</button>
        </div>
      }
      @if (context.revoked()) { <p class="context-message alert alert-warning" role="alert">{{ context.revoked() }}</p> }
      @if (context.schoolNotice()) { <p class="context-message alert alert-warning" role="alert">{{ context.schoolNotice() }}</p> }
      @if (context.loaded() && !context.error() && (!schools.length || (school?.status === 'ACTIVE' && !school?.sections?.length))) {
        <p class="context-message">{{ anySection() ? 'No tienes secciones asignadas en este colegio.' : emptyMessage() }}</p>
      }
    </header>
  `,
})
export class InstitutionContextSelectorComponent {
  readonly context = inject(InstitutionContextService);
  /** Aviso cuando la cuenta no tiene ninguna sección en el rol del panel. */
  readonly emptyMessage = input('Todavía no tienes secciones asignadas. Solicita una asignación a la administración de tu colegio.');

  anySection(): boolean {
    return this.context.schools().some(item => item.sections.length > 0);
  }

  pickSchool(control: HTMLSelectElement): void {
    if (!this.context.selectSchool(Number(control.value))) control.value = String(this.context.institutionId() ?? '');
  }

  pickSection(control: HTMLSelectElement): void {
    if (!this.context.selectSection(Number(control.value))) control.value = String(this.context.section()?.classId ?? '');
  }

  suffix(status: SchoolStatus): string {
    return status === 'ACTIVE' ? '' : ` (${this.label(status).toLowerCase()})`;
  }

  label(status: SchoolStatus): string {
    return status === 'SUSPENDED' ? 'Suspendido' : status === 'EXPIRED' ? 'Sin vigencia' : 'Activo';
  }
}
