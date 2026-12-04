# Acuerdos y privacidad en Angular

El flujo vigente se describe en [Primer ingreso y documentos de uso](alta-inicial.md). La aceptación personal forma parte de `/auth/completar-acceso`; el panel general anterior fue retirado. El login enlaza directamente a términos, privacidad y ayuda.

El backend conserva la verificación de acceso y las evidencias por versión. Las condiciones personales pendientes llevan al acceso breve. Las condiciones de un colegio no impiden seleccionar otro colegio autorizado. Los contratos y las revisiones familiares se gestionan desde administración institucional; las finalidades opcionales mantienen su consulta y retirada independiente.

Las cuentas de estudiante que usan los resultados individuales previos a la instalación institucional pueden abrir **Mis resultados** desde los controles de sesión. Se aplican las reglas existentes de visibilidad académica y contraseña temporal.

En una copia local, ejecuta `npm ci` y `npm run build:colegio`. Usa el iniciador de PostgreSQL desechable del backend con `-Administration -Agreements`. Para comprobar el primer ingreso se necesita una cuenta con contraseña temporal, no una cuenta del fixture que ya tenga contraseña permanente.

```text
node node_modules/@angular/cli/bin/ng.js test --watch=false --include 'src/app/features/auth/change-password/access-setup.spec.ts' --include 'src/app/features/agreements/document-pages.spec.ts' --include 'src/app/core/guards/agreements.guard.spec.ts'
```

Las pruebas verifican la aceptación inicial, los reintentos después del cambio de contraseña, los conflictos de versión, la consulta de documentos, el contrato por colegio y la retirada opcional. El recorrido manual de navegador se realiza con el backend real y los textos ficticios. El corredor histórico `tools/agreements-browser-journey.mjs` se conserva como evidencia de la interfaz anterior y no constituye la prueba vigente del alta simplificada. La publicación de textos definitivos y las facultades de revisión siguen gestionándose en el backend.
