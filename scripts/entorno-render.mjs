// Genera src/environments/environment.render.ts a partir de CHEMICALLAB_API_ORIGIN antes de `ng build --configuration render`.
//   CHEMICALLAB_API_ORIGIN=https://chemicallab-api.onrender.com node scripts/entorno-render.mjs
// Falla si falta la variable o no es un origen https sin ruta: así no se publica un sitio que apunte a otro backend.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const raw = process.env.CHEMICALLAB_API_ORIGIN?.trim();
if (!raw) {
  console.error('Define CHEMICALLAB_API_ORIGIN con el origen del backend, por ejemplo https://chemicallab-api.onrender.com');
  process.exit(1);
}
let origin;
try {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error();
  origin = url.origin;
} catch {
  console.error(`CHEMICALLAB_API_ORIGIN debe ser un origen https sin ruta ni barra final: ${raw}`);
  process.exit(1);
}
const target = fileURLToPath(new URL('../src/environments/environment.render.ts', import.meta.url));
writeFileSync(target, `// Generado por scripts/entorno-render.mjs para el despliegue en Render. No editar a mano.
export const environment = {
  production: true,
  apiUrl: '${origin}/api',
  wsUrl: '${origin}/ws',
  // El backend gratuito se suspende tras 15 min sin tráfico: una única petición al abrir el acceso lo despierta.
  wakeServerOnLogin: true
};
`);
console.log(`environment.render.ts → ${origin}`);
