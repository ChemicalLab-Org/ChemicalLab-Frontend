import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';

export const APP_TITLE = 'ChemicalLab';
const SUFFIX = ` | ${APP_TITLE}`;

/**
 * Título de pestaña de toda la aplicación. Cada ruta declara solo el nombre de su pantalla ("Privacidad") y la
 * estrategia lo compone como "Privacidad | ChemicalLab". Sin título explícito, la pestaña vuelve a "ChemicalLab":
 * nunca hereda el de la pantalla anterior (el defecto del TitleStrategy de Angular es no tocar el título).
 */
@Injectable({ providedIn: 'root' })
export class ChemicalLabTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.title.setTitle(composeTitle(this.buildTitle(snapshot)));
  }
}

export function composeTitle(pageTitle: string | undefined | null): string {
  const page = (pageTitle ?? '').trim();
  if (!page || page === APP_TITLE) return APP_TITLE;
  // Admite el formato anterior "Pantalla | ChemicalLab" sin duplicar la marca.
  return page.endsWith(SUFFIX) ? page : page + SUFFIX;
}
