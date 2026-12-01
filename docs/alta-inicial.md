# Primer ingreso y documentos de uso

El acceso inicial ya no utiliza un panel general de acuerdos. Las rutas antiguas conservan redirecciones para los enlaces guardados; los registros y controles del backend permanecen vigentes.

## Recorrido

1. La cuenta temporal entra en `/auth/completar-acceso`. El formulario muestra la contraseña actual, la nueva, su confirmación y una casilla desmarcada para los términos personales obligatorios vigentes.
2. Los enlaces abren el texto de la versión correspondiente en un diálogo nativo, sin abandonar el formulario. Escape cierra el diálogo y devuelve el foco. El aviso se consulta por separado: no se registra un consentimiento ni una constancia automática al aceptar términos.
3. El cliente primero cambia la contraseña y adopta la nueva sesión. Después registra las aceptaciones personales mediante los endpoints existentes, con UUID por versión y sujeto. No acepta contratos institucionales, finalidades opcionales ni autorizaciones familiares.
4. Si falla el segundo paso, la contraseña ya guardada se conserva. Se puede reintentar con el mismo UUID; al recargar, la misma ruta consulta el estado y no fuerza otro cambio de contraseña. Un conflicto de versión vuelve a cargar el catálogo y exige marcar de nuevo la casilla.
5. Una cuenta existente con condiciones pendientes ve únicamente la aceptación breve. Si ya está al día, continúa al panel sin volver a aceptar. Una renovación posterior se determina por el estado que entrega el servidor.

La comprobación de condiciones falla cerrada ante errores de servicio. Se conserva la compatibilidad 404 previa con instalaciones antiguas sin el endpoint. Cuando el módulo responde deshabilitado, el cambio de contraseña continúa sin una casilla artificial. La interfaz no atribuye capacidad ni representación a una cuenta que no tenga facultad para actuar.

## Gestión institucional y decisiones opcionales

El administrador abre **Administración institucional → selecciona su colegio → Contrato y autorizaciones del colegio**. El contrato sigue requiriendo la representación verificada por el backend. La aceptación actualiza el panel. El historial se carga bajo demanda y las decisiones se limitan al colegio seleccionado. Las revisiones de representación y participación familiar se encuentran en `/administracion-institucional/autorizaciones`.

La consulta y retirada de finalidades opcionales sigue disponible en `/mi-cuenta/autorizaciones`, accesible desde el aviso de privacidad al iniciar sesión. No forma parte del alta obligatoria. No se borran versiones, huellas, decisiones ni sus evidencias.

Los docentes y alumnos de una instalación institucional entran en el recorrido académico institucional en lugar del dashboard heredado. Se preservan los destinos anteriores de las instalaciones legacy y el panel de plataforma.

## Documentos públicos

El login incluye enlaces compactos a ayuda, términos y privacidad. `/terminos` y `/privacidad` abren directamente el documento actual de su tipo cuando hay uno publicado. `/acuerdos` presenta el catálogo en tarjetas; no incluye un enlace redundante a sí mismo. Si hay varias series de un tipo, se muestran para su selección; si falta un texto, se informa en lugar de inventar contenido.

La consulta conserva la fecha, la versión y la huella del documento. Los textos de ensayo pertenecen exclusivamente al catálogo ficticio local; esta mejora visual no aprueba ni publica los textos legales definitivos del producto.

## Alcance

Cambio de Angular; no requiere SQL, migraciones ni un nuevo JAR. Los valores predeterminados de acuerdos y suscripciones del producto siguen sin modificarse. La verificación local usa PostgreSQL y backend reales con datos de prueba y no realiza cobros reales.
