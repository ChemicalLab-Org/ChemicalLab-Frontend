import { Pipe, PipeTransform } from '@angular/core';

/** Grado para mostrar: "2" → "2.º"; vacío si la sección no indica grado; otros textos sin cambios. */
export function gradeLabel(grade: string | number | null | undefined): string {
  const value = grade === null || grade === undefined ? '' : String(grade).trim();
  return /^\d+$/.test(value) ? `${value}.º` : value;
}

/** Grado y sección juntos ("2.º A"); solo la sección si no hay grado. */
export function groupLabel(grade: string | number | null | undefined, section: string | null | undefined, separator = ' '): string {
  return [gradeLabel(grade), section ?? ''].filter(Boolean).join(separator);
}

@Pipe({ name: 'gradeLabel' })
export class GradeLabelPipe implements PipeTransform {
  transform(grade: string | number | null | undefined): string {
    return gradeLabel(grade);
  }
}
