# 777 Legaltech

Código fuente del portal jurídico v0.45. Incluye la aplicación, el historial de migraciones de Supabase, las funciones del servidor y las pruebas.

## Compilar y probar

Requiere Node.js 22.16 o superior.

```sh
npm run build:portal
npm test
```

`npm run start:portal` sirve el portal en `http://127.0.0.1:7777`. Para usar el modo local con SQLite, ejecuta `npm run migrate` y luego `npm start`.

## Configurar el portal conectado

Copia `public/public-config.example.json` a `public/public-config.json` y completa la URL, la referencia del proyecto Supabase autorizado y su clave publicable. Activa `productionReady` cuando el proyecto tenga configurados el esquema, los permisos y las dos capas de acceso. La configuración queda en el archivo local ignorado por Git. `.env.example` enumera las variables del servidor local.

Los expedientes, documentos judiciales y credenciales de servicio se administran en Supabase. Las migraciones incluidas documentan el despliegue existente. Para instalar la aplicación en otro proyecto, revisa las referencias del entorno y las migraciones que dependen de datos del piloto antes de ejecutarlas.

- [Arquitectura](docs/ARQUITECTURA.md)
- [Permisos](docs/PERMISOS.md)
- [Portal en dos capas](docs/PORTAL_EN_DOS_CAPAS.md)
