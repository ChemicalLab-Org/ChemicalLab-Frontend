# Despliegue del frontend de ChemicalLab

Frontend Angular del laboratorio químico digital. Se publica como **sitio estático gratuito de Render** junto con el backend en Render (Ohio) y la base en Neon. La guía completa del sistema, con el orden de arranque, está en `ChemicalLab-Backend/docs/despliegue-render-neon.md`. El backend tiene su propio `render.yaml`.

## Configuración `render`

`npm run build:render` ejecuta dos pasos:

1. `scripts/entorno-render.mjs` lee `CHEMICALLAB_API_ORIGIN`, el origen https del backend sin ruta (por ejemplo `https://chemicallab-api.onrender.com`). Escribe `src/environments/environment.render.ts` con `apiUrl` `<origen>/api`, `wsUrl` `<origen>/ws` y `wakeServerOnLogin: true`. Rechaza orígenes sin https o con ruta.
2. `ng build --configuration render`. Es la misma configuración optimizada que `colegio`, con ese archivo de entorno.

La salida queda en `dist/chemical-lab-frontend/browser`.

## Despertar el backend al iniciar sesión

El backend gratuito de Render se suspende tras 15 minutos sin tráfico y tarda alrededor de un minuto en volver. Con `wakeServerOnLogin: true`, al abrir la página de inicio de sesión `ServerWakeService` envía **una sola** petición `GET /api/health`. La envía sin token ni interceptores y con un plazo de 2 minutos. Así el backend arranca mientras la persona escribe su contraseña. No hay pings periódicos: el servicio vuelve a dormir cuando termina la clase y se cierran las pizarras. En los demás entornos el indicador es `false` y no se envía nada.

## Despliegue en Render (Blueprint)

1. En Render, **New → Blueprint** y conecta este repositorio. `render.yaml` usa la rama `main`.
2. Render pide `CHEMICALLAB_API_ORIGIN`: el origen del backend desplegado, sin `/api` ni barra final.
3. El Blueprint configura:
   - la construcción `npm ci && npm run build:render`;
   - la publicación de `dist/chemical-lab-frontend/browser`;
   - la reescritura de `/*` a `/index.html` para las rutas de Angular;
   - las cabeceras:
     - `Cache-Control: public, max-age=31536000, immutable` para los JS y CSS, cuyo nombre lleva hash;
     - `no-cache` para `index.html`;
     - `X-Content-Type-Options: nosniff`.
4. Cuando el sitio esté publicado, copia su origen, por ejemplo `https://chemicallab-web.onrender.com`. Ponlo en `APP_CORS_ALLOWED_ORIGINS` del backend.

Si cambia el origen del backend, actualiza `CHEMICALLAB_API_ORIGIN` y lanza **Manual Deploy**. La URL queda fijada en el build.

## Build local

```powershell
npm ci
$env:CHEMICALLAB_API_ORIGIN = 'https://chemicallab-api.onrender.com'
npm run build:render
```

`npm run build` sigue generando la configuración de producción con `environment.prod.ts`. `vercel.json` se conserva por si se vuelve a publicar en Vercel, con el mismo directorio de salida y el rewrite a `index.html`.
