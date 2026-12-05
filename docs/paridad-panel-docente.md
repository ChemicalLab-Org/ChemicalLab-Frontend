# Paridad del panel docente institucional

Comparación entre el panel docente de la línea base (Frontend `4964165`, PR #76; Backend `337ca33`, PR #53) y el panel
docente institucional de la rama `feature/recuperar-panel-docente` (Frontend #92, Backend #93).

Estados:

- **Funciona**: la función de la línea base existe en el panel institucional y se comprobó.
- **Funciona (adaptada)**: existe con un cambio que exige el modelo institucional; se indica cuál.
- **Parcial**: existe una parte; se indica qué falta y por qué.
- **No aplica**: la función no corresponde al panel docente institucional; se indica dónde vive ahora.

Prioridad de lo pendiente: **P1** impide dictar una clase; **P2** el resto.

La evidencia remite a las pruebas automáticas (nombre del archivo) y al recorrido en navegador del 4 y 5 de diciembre de 2026
con datos ficticios: un docente con dos colegios activos y dos secciones en cada uno, un tercer colegio suspendido y un docente
ajeno (`backend/tools/panel-docente-demo.sql`). La verificación de endpoints está en `backend/tools/verify-panel-docente-runtime.mjs`.

## Contexto Colegio → Sección (transversal)

| Función | Estado | Evidencia |
| --- | --- | --- |
| Un colegio y una sección: valores fijos, sin listas | Funciona | `institution-context.service.spec.ts` (un colegio); recorrido con cuenta de una sección |
| Varios colegios o secciones: listas desplegables en la cabecera | Funciona | `teacher-dashboard.component.spec.ts` (varios colegios); recorrido 1440 y 390 px |
| Preferencia recordada por cuenta, también la última sección de cada colegio | Funciona | spec del servicio (preferencia antigua y por colegio); recarga y URL directa en el recorrido |
| Revalidación al recuperar el foco y ante un 403 de la sección activa | Funciona | spec del servicio (403 con interceptor); spec del panel (revocación) |
| Al cambiar: se vacían datos, se cierran pizarra y conexión STOMP, se liberan blobs | Funciona | spec del servicio (limpiezas); recorrido: cambio de sección con pizarra abierta, el editor se cierra |
| Respuestas tardías descartadas (colegio + sección + generación del contexto) | Funciona | spec del servicio (respuesta tardía); `EvaluationView.run` etiqueta cada consulta |
| Confirmación si hay cambios sin guardar | Funciona | spec del servicio (borrador conservado); recorrido: confirmación al salir con la pizarra abierta |
| Colegio suspendido o sin vigencia con estado claro | Funciona | spec del servicio y del panel; recorrido con Colegio Sierra suspendido |
| Servicio y componente reutilizables, sin dependencia del rol docente | Funciona | `InstitutionContextService` se configura con rol y clave; `InstitutionContextSelectorComponent` no conoce al docente |

## Inicio

| Función | Estado | Evidencia |
| --- | --- | --- |
| Saludo y resumen | Funciona (adaptada) | Indica sección y colegio del contexto activo |
| Estudiantes matriculados, evaluaciones creadas y abiertas | Funciona | spec del panel; recorrido (los valores cambian con el colegio) |
| Intentos por revisar | Funciona | Nueva métrica a partir del resumen de resultados; se oculta si el servidor no la ofrece |
| Accesos rápidos a cada herramienta | Funciona | Recorrido; sin sección elegida solo queda Formación de compuestos |

## Mis estudiantes

| Función | Estado | Evidencia |
| --- | --- | --- |
| Listado y búsqueda de la matrícula | Funciona | Recorrido 1440/390 en Andino A y Pacífico B |
| Alta de estudiante con usuario comprobado y contraseña temporal | Funciona | Comprobado en el PR #92 anterior; sin cambios en esta entrega |
| Editar o suspender cuentas | No aplica | En el modelo institucional lo gestiona Administración del colegio |

## Tabla periódica y Formación de compuestos

| Función | Estado | Evidencia |
| --- | --- | --- |
| Herramientas dentro del panel, con el mismo menú y contexto | Funciona | URL directa `/docencia/tabla-periodica` y `/docencia/formacion-compuestos` a 1440 y 390 px |

## Contenidos conceptuales

| Función | Estado | Evidencia |
| --- | --- | --- |
| Crear, editar y publicar (pasos, puntos clave, ejemplos, actividad, enlaces) | Funciona | Sin cambios en esta entrega; `institutional-contents-scope.component.spec.ts` |
| Materiales: archivo y enlaces | Funciona (adaptada) | Un archivo por revisión más enlaces: es el contrato de contenidos institucional |
| Asignar a la sección | Funciona | Recorrido; comprobación 9 del script |
| Retirar una asignación | Funciona | Lista «Asignaciones de la sección» con Retirar; comprobación 9 (idempotente, auditada, 403 en otra sección o docente ajeno) |
| Archivar | Funciona | Botón Archivar y filtro «Archivados»; comprobación 10 (el estudiante deja de verlo, el autor sigue leyéndolo) |
| Volver a asignar tras retirar | Funciona (adaptada) | Requiere una revisión siguiente: la base admite una entrega por revisión y sección |

## Pizarra interactiva

| Función | Estado | Evidencia |
| --- | --- | --- |
| Crear, abrir en vivo, pausar, reanudar, finalizar con captura | Funciona | Recorrido: pizarra creada y conectada por STOMP en Andino B |
| Participantes y permiso de interacción | Funciona | Reutiliza el editor de la línea base mediante `WhiteboardViewContext` |
| Historial de pizarras finalizadas | Funciona | Sin cambios en esta entrega |
| Cierre limpio al cambiar de sección o colegio | Funciona | Limpieza registrada en el contexto: cierra el editor y desconecta |

## Evaluaciones

| Función | Estado | Evidencia |
| --- | --- | --- |
| Crear borrador; título, tema, descripción, instrucciones | Funciona | Recorrido: «Enlaces químicos (prueba)» |
| Intentos máximos, tiempo límite, presentación, orden aleatorio | Funciona | Intentos máximos editable también en el borrador |
| Calculadora química y tabla periódica permitidas | Funciona | Recorrido |
| Registrar salidas de pestaña | Funciona | Casilla nueva; comprobación 3 (se guarda y se publica) |
| Preguntas abiertas y de alternativas, puntos, explicación | Funciona | Recorrido |
| Desactivar una pregunta publicada | Funciona (adaptada) | Se quita en el borrador o en una revisión sucesora; lo publicado no se modifica |
| Publicar | Funciona | Recorrido |
| Asignar a la sección | Funciona (adaptada) | «Seleccionar toda la sección» marca la matrícula cargada; inicio y vencimiento obligatorios porque el servidor fija el plazo de cada intento (T05) |
| Retirar una asignación | Funciona | Tabla «Asignaciones de la sección» con Retirar; comprobaciones 4–6 |
| Archivar | Funciona | Botón Archivar, estado y filtro «Archivadas»; comprobación 7 |
| Volver a asignar tras retirar | Funciona (adaptada) | Requiere una revisión sucesora (una entrega por revisión y sección) |

Reglas del retiro y del archivado: quien no inició deja de ver la evaluación y no puede iniciar; un intento en curso conserva el plazo
fijado por el servidor y puede guardarse y enviarse (T05); asignar, iniciar, retirar y archivar se serializan con el bloqueo del recurso (T10).
El bloqueo de revisión del estudiante hasta el cierre grupal no cambia.

## Resultados

| Función | Estado | Evidencia |
| --- | --- | --- |
| Intentos por evaluación con búsqueda y filtro por estado de calificación | Funciona | Recorrido Andino A |
| Filtro por sección | No aplica | Lo reemplaza el selector de contexto: cada vista es de una sola sección |
| Orden por puntaje o fecha | Parcial (P2) | Se agrupa por evaluación e intento; falta ordenar por puntaje o fecha |
| Resumen institucional por evaluación (estudiantes, intentos, por revisar, promedio, aprobados) | Funciona | Tabla «Resumen de la sección»; comprobación 8 (solo cuenta la sección consultada, 403 a docente ajeno) |
| Resumen detallado de una evaluación | Funciona | Botón Detalle |
| Corrección de respuestas abiertas, ajustes, comentario general, cierre de nota | Funciona | Sin cambios en esta entrega |
| Trazabilidad del intento (tiempos, salidas de pestaña, herramientas) | Parcial (P2) | La configuración se guarda, pero la ejecución institucional del estudiante aún no registra esos eventos; depende del panel del estudiante (fuera de alcance de esta sesión) |

## Restablecer contraseñas

| Función | Estado | Evidencia |
| --- | --- | --- |
| Contraseña temporal para un estudiante de la sección | Funciona | Recorrido; comprobación 2 (segundo colegio y rechazo de otra sección o docente ajeno) |

## Pendiente

1. **P2** Ordenar los intentos de Resultados por puntaje o fecha.
2. **P2** Trazabilidad del intento: requiere que la ejecución del estudiante registre eventos (sesión del panel del estudiante).
