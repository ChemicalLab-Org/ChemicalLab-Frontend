import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Route, Router, Routes, TitleStrategy, provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { routes } from '../../app.routes';
import { APP_TITLE, ChemicalLabTitleStrategy, composeTitle } from './chemicallab-title.strategy';

@Component({ template: '' })
class Blank {}

/** Rutas que no se muestran: solo redirigen a otra que sí tiene título. */
function visible(list: Routes, prefix = ''): { path: string; route: Route }[] {
  return list.flatMap((route) => {
    const path = [prefix, route.path].filter(Boolean).join('/');
    const own = route.redirectTo === undefined ? [{ path, route }] : [];
    return [...own, ...visible(route.children ?? [], path)];
  });
}

describe('título de pestaña', () => {
  it('compone «Pantalla | ChemicalLab» y vuelve a «ChemicalLab» sin título', () => {
    expect(composeTitle('Privacidad')).toBe('Privacidad | ChemicalLab');
    expect(composeTitle('Privacidad | ChemicalLab')).toBe('Privacidad | ChemicalLab');
    expect(composeTitle(undefined)).toBe(APP_TITLE);
    expect(composeTitle('   ')).toBe(APP_TITLE);
    expect(composeTitle('ChemicalLab')).toBe(APP_TITLE);
  });

  it('toda ruta que muestra una pantalla declara un título explícito, sin repetir la marca', () => {
    const missing = visible(routes).filter(({ route }) => typeof route.title !== 'string' || !route.title.trim()).map(({ path }) => path);
    expect(missing).toEqual([]);
    const branded = visible(routes).filter(({ route }) => String(route.title).includes('ChemicalLab')).map(({ path }) => path);
    expect(branded, 'la estrategia añade la marca; el título de la ruta no debe incluirla').toEqual([]);
  });

  it('la ruta con carga diferida de privacidad y el panel del colegio tienen títulos distintos', () => {
    const byPath = new Map(visible(routes).map(({ path, route }) => [path, route.title]));
    expect(byPath.get('privacidad')).toBe('Privacidad');
    expect(byPath.get('administracion-institucional')).toBe('Administración del colegio');
    expect(byPath.get('privacidad')).not.toBe(byPath.get('administracion-institucional'));
  });

  describe('navegación', () => {
    function setup(list: Routes) {
      TestBed.configureTestingModule({
        providers: [provideRouter(list), { provide: TitleStrategy, useClass: ChemicalLabTitleStrategy }],
      });
      return { router: TestBed.inject(Router), title: TestBed.inject(Title) };
    }

    it('una ruta sin título no hereda el de la pantalla anterior', async () => {
      const { router, title } = setup([
        { path: 'privacidad', title: 'Privacidad', component: Blank },
        { path: 'colegio', component: Blank },
      ]);
      await router.navigateByUrl('/privacidad');
      expect(title.getTitle()).toBe('Privacidad | ChemicalLab');
      await router.navigateByUrl('/colegio');
      expect(title.getTitle()).toBe('ChemicalLab');
    });

    it('usa el título de la ruta hija más profunda y admite títulos calculados', async () => {
      const { router, title } = setup([
        { path: 'a', title: 'Padre', children: [{ path: 'b', title: () => 'Hija', component: Blank }] },
        { path: 'c', title: 'Padre', children: [{ path: '', component: Blank }] },
      ]);
      await router.navigateByUrl('/a/b');
      expect(title.getTitle()).toBe('Hija | ChemicalLab');
      await router.navigateByUrl('/c');
      expect(title.getTitle()).toBe('Padre | ChemicalLab');
    });
  });
});
