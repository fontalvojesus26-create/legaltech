# Operación y recuperación · 777 Legaltech

Guía para preparar el lanzamiento. Los tiempos indicados son objetivos iniciales para el ensayo, no garantías contractuales.

## Antes de activar producción

- Identificar versión, proyecto, responsable y entorno en el acta de cambio. Conservar el paquete estático anterior, su huella y el manifiesto correspondiente. Separar qué se modifica en el alojamiento, qué en PostgreSQL y qué en Storage.
- Probar en un entorno aislado y con expedientes ficticios el ingreso con doble factor, el aislamiento entre dos firmas, la carga y descarga de archivos, la bitácora, y el recorrido desde la apertura hasta la revisión del término.
- Revisar alertas de disponibilidad, autenticación, errores de descarga, fallos de respaldo y vencimientos operativos. No enviar a monitoreo documentos, tokens, radicados, identificaciones ni correos de clientes. Definir quién responde y cómo se deja trazabilidad.
- El día del cambio, registrar prueba corta antes y después: portada y segundo factor, visibilidad esperada, descarga de documento sintético y constancia de cierre. Una anomalía de reserva detiene el despliegue.

## Dos copias, una sola recuperación comprobada

Supabase advierte que el respaldo de la base de datos no incluye el contenido de los objetos de Storage, solo su información en la base. Por eso, recuperar únicamente PostgreSQL no recupera el expediente completo. [Documentación oficial de respaldos](https://supabase.com/docs/guides/platform/backups).

1. Generar o verificar un respaldo de PostgreSQL con hora de corte e identificar qué componentes quedan fuera.
2. Inventariar objetos privados para el mismo corte: contenedor, ruta, tamaño, huella SHA-256 y versión cuando aplique. Guardar los binarios en una copia cifrada y restringida, con cuentas y permisos separados del portal. No guardar claves en GitHub ni en la bitácora.
3. Registrar un corte coherente. Si hubo cargas o retiros durante la copia, reconciliar los cambios antes de aprobarla; el inventario y la base deben referirse a los mismos objetos.
4. Restaurar ambos conjuntos en un entorno aislado. En un ensayo comercial previo, usar únicamente información ficticia. Comparar huellas, comprobar que no falten objetos, repetir la descarga con un usuario autorizado y verificar el acceso por firma y rol.
5. Medir antigüedad máxima de los datos que se perderían (RPO inicial: 24 horas) y tiempo real de recuperación (RTO inicial: 4 horas). Ajustar objetivos después del ensayo y registrar capacidad, frecuencia y cobertura por proveedor. No certificar tiempos sin mediciones.

## Si el cambio falla

- **Solo interfaz:** volver al paquete previo si la base conserva compatibilidad, y repetir las comprobaciones por rol.
- **Cambio de base:** no improvisar una migración inversa. Suspender nuevas escrituras según el incidente y aplicar el procedimiento probado, verificando qué información posterior al corte quedaría pendiente.
- **Incidente de reserva o faltantes:** limitar acceso, preservar evidencias sin difundir contenido, identificar alcance y responsables, y seguir el procedimiento de respuesta de la firma. No restaurar ni reabrir antes de comprobar seguridad e integridad.
- La reapertura exige revisión de roles y firmas, documentos, bitácora y evidencia de datos recuperados; anotar quién verificó y en qué versión.

## Preparar una instalación de Supabase aislada para aceptación

Desde la raíz del repositorio, `node tools/qa/create-native-workdir.mjs` genera un directorio nuevo con PostgreSQL 17, migraciones de ensayo, registro público desactivado y sin vinculación a un proyecto remoto. No ejecuta migraciones. En un equipo compatible con el [entorno nativo experimental de Supabase](https://supabase.com/docs/guides/local-development/docker-and-native-runtimes) que pueda descargar los servicios oficiales, ejecuta:

```sh
trial=$(node tools/qa/create-native-workdir.mjs)
cd "$trial"
supabase start --runtime native --stack legaltech-qa-native \
  --exclude realtime,functions,studio,mail,analytics,pooler --eager
```

Ejecuta estas pruebas solo dentro de ese directorio y contra la URL local que devuelve el CLI. No uses `supabase link`, `--remote` ni configuración o credenciales de producción. La comprobación debe usar cuentas y archivos ficticios. No imprimas ni guardes las claves locales en el repositorio. El camino nativo no queda certificado hasta completar inicio, doble factor, permisos y manejo de objetos. Si la estación no permite ejecutarlo, usa un entorno aislado compatible, no la base de producción.

## Verificar el objeto después de la restauración

El comando `node tools/qa/verify-native-restore.mjs /ruta/privada/fixture.json` verifica dos instalaciones QA locales en puertos distintos. Antes de ejecutarlo, crea sendas cuentas ficticias con autenticador TOTP verificado y un abogado asignado al expediente ficticio. Guarda el mismo documento y sus metadatos en el original y recupéralos en el destino. La ruta debe terminar exactamente en `qa-restoration.pdf` y el identificador y la huella de referencia se registran antes del respaldo.

El JSON reúne `documentId`, `sha256` y las secciones `source` y `restored`. Cada sección contiene `origin` (127.0.0.1 con su puerto local), `apiKey` (solo publicable), `email` (@example.invalid), `password` y `totpSecret` de esa cuenta ficticia. Mantén este archivo temporal fuera de Git con permisos restringidos. El verificador no crea la copia, no restaura por sí solo y no conecta a Supabase alojado. La prueba automatizada de este verificador usa respuestas simuladas y no reemplaza su ejecución contra dos instalaciones reales de QA.
