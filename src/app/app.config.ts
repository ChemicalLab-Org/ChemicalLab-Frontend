import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { TitleStrategy, provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';

import { routes } from './app.routes';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { institutionContextInterceptor } from './core/interceptors/institution-context.interceptor';
import { AuthService } from './core/services/auth.service';
import { ChemicalLabTitleStrategy } from './core/routing/chemicallab-title.strategy';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // Título de pestaña propio: "Pantalla | ChemicalLab", o "ChemicalLab" si la ruta no declara título.
    { provide: TitleStrategy, useClass: ChemicalLabTitleStrategy },
    provideHttpClient(withInterceptors([authInterceptor, institutionContextInterceptor])),
    // Antes de mostrar la app se valida contra el backend la sesión que hubiera en
    // sessionStorage. Si el token expiró, el backend se reinició con otra clave, la cuenta
    // quedó inactiva o el servidor no responde, la sesión local se limpia y los guards llevan
    // al login. Si no hay sesión guardada, resuelve de inmediato. Nunca bloquea el arranque.
    provideAppInitializer(() => inject(AuthService).verifySession()),
  ],
};
