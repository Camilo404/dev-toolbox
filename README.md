# Dev Toolbox

Extensión local-first para Chrome, Edge y Firefox con herramientas cotidianas de desarrollo web y backend.

## Funciones

- JSON: validar, formatear, minificar y convertir a TypeScript.
- JWT: decodificar header/payload y revisar claims temporales.
- Base64, URL y entidades HTML.
- Conversión de timestamps y generación de UUID v4.
- Comparación de texto y JSON con normalización.
- Playground de expresiones regulares con grupos y reemplazos.
- Análisis, edición y limpieza de URLs.
- Hashes SHA-256, SHA-384 y SHA-512 mediante Web Crypto.
- Biblioteca local de snippets con importación/exportación.
- Inspector bajo demanda con hallazgos y protección de valores sensibles.
- Monitor de red por pestaña con filtros, cabeceras, payload, copia como cURL y exportación HAR.
- Entrada inteligente, paleta `Ctrl+K` y menú contextual para texto seleccionado.

## Desarrollo

```bash
pnpm dev
pnpm compile
pnpm test
pnpm build
```

La extensión procesa y almacena la información localmente. No incluye cuentas, telemetría ni servicios remotos.

El monitor de red utiliza `webRequest` y acceso a `<all_urls>` para observar únicamente la pestaña cuya captura activa el usuario. Las solicitudes se mantienen en memoria, con un máximo de 1.000 por pestaña, y no se persisten.
