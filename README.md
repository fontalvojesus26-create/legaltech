# 777 Legaltech

Código fuente del portal jurídico v0.45. Incluye la aplicación, el historial de migraciones de Supabase, las funciones del servidor y las pruebas.

## Compilar y probar

Requiere Node.js 22.16 o superior.

```sh
npm run build:portal
npm test
```

`npm test` reconstruye el portal antes de ejecutar la suite. `dist/` es generado y se reemplaza en cada compilación; no guardes archivos manuales allí.

`npm run start:portal` sirve el portal en `http://127.0.0.1:7777`. Para usar el modo local con SQLite, ejecuta `npm run migrate` y luego `npm start`.

## Configurar el portal conectado

Copia `public/public-config.example.json` a `public/public-config.json` y completa la URL, la referencia del proyecto Supabase autorizado y su clave publicable. Activa `productionReady` cuando el proyecto tenga configurados el esquema, los permisos y las dos capas de acceso. La configuración queda en el archivo local ignorado por Git. `.env.example` enumera las variables del servidor local.

Los expedientes, documentos judiciales y credenciales de servicio se administran en Supabase. Las migraciones incluidas documentan el despliegue existente. Para instalar la aplicación en otro proyecto, revisa las referencias del entorno y las migraciones que dependen de datos del piloto antes de ejecutarlas.

- [Arquitectura](docs/ARQUITECTURA.md)
- [Permisos](docs/PERMISOS.md)
- [Portal en dos capas](docs/PORTAL_EN_DOS_CAPAS.md)

## Compilar contra un entorno aislado

Prepara un proyecto de Supabase distinto de producción, con datos ficticios y las dos capas de acceso verificadas. Guarda su configuración pública fuera del repositorio con `url`, `projectRef`, `publishableKey`, `portalGateRequired: true` y `productionReady: true`. Ese último campo habilita la conexión en la interfaz; no certifica que el entorno sea apto para producción.

```sh
LEGALTECH_STAGING_PROJECT_REF=<referencia-de-pruebas> \
LEGALTECH_PUBLIC_CONFIG_FILE=<ruta-a-configuracion-publica> \
npm run build:portal
```

El compilador exige que la URL y la referencia coincidan con el proyecto de pruebas y fija ese origen en las cabeceras y el cliente. Solo los campos públicos previstos se copian a `dist/`. Mantén el SQL generado en `build/` fuera del alojamiento estático. No apliques a un proyecto nuevo las migraciones históricas sin revisar primero sus dependencias de datos.
