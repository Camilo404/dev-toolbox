# Plan: captura de cuerpos de respuesta en Network Monitor

## Resumen

El monitor actual usa `webRequest`, que permite observar metadatos, cabeceras y parte del cuerpo de la solicitud, pero en Chromium no entrega el cuerpo de la respuesta. Para Chrome y Edge se propone añadir una captura avanzada basada en `chrome.debugger` y Chrome DevTools Protocol (CDP). Al terminar una solicitud, el background ejecutará `Network.getResponseBody` y asociará el resultado con la fila correspondiente.

La captura existente con `webRequest` seguirá siendo el modo base y el fallback. La implementación avanzada será local, temporal, limitada por tamaño y activa únicamente mientras Network esté abierto y grabando.

## Objetivos

- Mostrar una pestaña **Response** en el detalle de cada solicitud compatible.
- Capturar respuestas JSON, texto, HTML, XML y otros formatos textuales.
- Representar contenido binario como Base64 sin intentar renderizarlo automáticamente.
- Conservar bodies únicamente en memoria.
- Limitar el consumo de memoria por respuesta, pestaña y sesión.
- Desconectar el debugger al detener la grabación, salir de Network, cambiar de pestaña o cerrar la pestaña.
- Mantener la funcionalidad actual cuando CDP no esté disponible o falle.
- No enviar cuerpos, cabeceras ni metadatos a servicios remotos.

## Fuera de alcance inicial

- Modificar o bloquear respuestas.
- Reescribir solicitudes mediante el dominio `Fetch`.
- Throttling, emulación de red o desactivación de caché.
- Reproducción exacta de streams, SSE, WebTransport o descargas.
- Persistencia de cuerpos en `browser.storage`.
- Renderizado activo de HTML dentro de la extensión.
- Paridad total con el panel Network nativo.

## Decisión de producto y permisos

`chrome.debugger` exige el permiso obligatorio `debugger`. Chrome no permite incluirlo en `optional_permissions`. Añadirlo a una actualización puede desactivar temporalmente la extensión hasta que el usuario acepte el nuevo permiso, y Chrome muestra un indicador visible mientras una pestaña está siendo depurada.

Antes de implementar se debe elegir una de estas distribuciones:

1. **Extensión principal con `debugger`**: experiencia integrada y menor complejidad técnica, a cambio de un permiso sensible para todos los usuarios de Chromium.
2. **Variante avanzada o companion**: la extensión principal conserva permisos mínimos y la edición avanzada incluye CDP. Reduce el alcance del permiso, pero aumenta mantenimiento, publicación y comunicación entre extensiones.
3. **Panel propio dentro de DevTools**: usa `chrome.devtools.network` y `request.getContent()` sin controlar CDP desde el side panel. Es conceptualmente más limpio, pero obliga a abrir DevTools y cambia el flujo actual del producto.

Recomendación inicial: implementar un spike con la opción 1 para validar el comportamiento en una instalación local. Antes de publicar, reevaluar la opción 2 si el warning de instalación resulta desproporcionado para el resto de Dev Toolbox.

## Compatibilidad por navegador

### Chrome y Edge

- Backend: `chrome.debugger`.
- Protocolo: CDP, dominio `Network`.
- Captura: `Network.enable`, eventos de red y `Network.getResponseBody` después de `Network.loadingFinished`.
- Manifest: permiso `debugger` solo en artefactos Chromium.

### Firefox

- `chrome.debugger` no es una solución portable.
- Firefox dispone de `webRequest.filterResponseData()`, pero intercepta el stream y requiere permisos adicionales como `webRequestBlocking`; en Manifest V3 también puede requerir `webRequestFilterResponse`.
- La primera entrega mantendrá el fallback sin response body en Firefox.
- La captura mediante `filterResponseData()` debe evaluarse como una fase independiente, con pruebas específicas para asegurar que cada chunk se reenvía y que ninguna respuesta queda bloqueada.

### Páginas no compatibles

No se intentará adjuntar el debugger a páginas internas o protegidas, entre ellas `chrome://`, `edge://`, `about:`, Chrome Web Store y páginas de otras extensiones. La interfaz debe explicar la causa sin mostrar mensajes internos de la API.

## Arquitectura propuesta

```text
NetworkTool (side panel)
    │ start / stop / snapshot / get-body
    ▼
background.ts
    ├── NetworkCaptureController
    │     ├── WebRequestCapture (fallback y cabeceras actuales)
    │     └── CdpCapture (Chrome/Edge)
    │           ├── attach(tabId)
    │           ├── Network.enable
    │           ├── requestWillBeSent
    │           ├── responseReceived
    │           ├── loadingFinished → getResponseBody
    │           └── detach(tabId)
    └── NetworkStore en memoria
          └── solicitudes + bodies + presupuesto de memoria
```

El side panel no debe llamar directamente a `chrome.debugger`. La sesión CDP, el ciclo de vida y el almacenamiento temporal pertenecen al background para sobrevivir a renders y cambios internos de React.

## Modelo de datos

Ampliar `NetworkRequest` con campos opcionales para no romper el fallback:

```ts
type NetworkBodyState =
  | 'not-requested'
  | 'loading'
  | 'available'
  | 'omitted'
  | 'unavailable'
  | 'error';

interface NetworkResponseBody {
  state: NetworkBodyState;
  text?: string;
  base64Encoded?: boolean;
  mimeType?: string;
  charset?: string;
  originalSize?: number;
  capturedSize?: number;
  truncated?: boolean;
  reason?: string;
}
```

Campos adicionales sugeridos en `NetworkRequest`:

- `cdpRequestId?: string` para correlacionar eventos CDP.
- `protocol?: string` para HTTP/1.1, HTTP/2 o HTTP/3.
- `mimeType?: string`.
- `resourceSize?: number` con el valor real de `loadingFinished.encodedDataLength`.
- `responseBody?: NetworkResponseBody`.

No debe incluirse el body completo en cada evento `network:update`, porque reenviar repetidamente strings grandes aumenta memoria y serialización. Usar eventos separados y recuperación bajo demanda cuando sea posible.

## Protocolo de mensajes

Extender `NetworkMessage` con mensajes explícitos:

```ts
type NetworkMessage =
  | { type: 'network:start'; tabId: number; captureBodies: boolean }
  | { type: 'network:stop'; tabId: number }
  | { type: 'network:body-state'; tabId: number; requestId: string; body: NetworkResponseBody }
  | { type: 'network:get-body'; tabId: number; requestId: string }
  | { type: 'network:body-result'; tabId: number; requestId: string; body: NetworkResponseBody }
  | { type: 'network:capabilities' };
```

`network:capabilities` debe informar al UI si CDP está soportado, si el permiso forma parte del build y si existe otra sesión de depuración que impida adjuntarse.

## Ciclo de captura CDP

1. Network se abre y solicita iniciar la grabación.
2. El background valida URL, navegador y estado de la pestaña.
3. `CdpCapture.attach(tabId)` ejecuta `chrome.debugger.attach({ tabId }, protocolVersion)`.
4. Ejecuta `Network.enable` con presupuestos de buffer conservadores.
5. `Network.requestWillBeSent` crea o enriquece la solicitud.
6. `Network.responseReceived` añade estado, headers, MIME, protocolo, IP y timing.
7. `Network.loadingFinished` registra el tamaño real y solicita el body inmediatamente.
8. `Network.getResponseBody` devuelve `{ body, base64Encoded }`.
9. El background aplica límites y guarda el resultado en memoria.
10. Envía al side panel solo el estado actualizado; el contenido se recupera al abrir Response, salvo que se decida precargar bodies pequeños.
11. `Network.loadingFailed` marca la solicitud como error y no intenta obtener body.
12. Al detener, cambiar de pestaña, cerrar Network o recibir `chrome.debugger.onDetach`, se limpia la sesión y se llama a `detach` cuando corresponda.

## Correlación con las solicitudes existentes

CDP y `webRequest` usan identificadores diferentes. Hay dos estrategias:

- **Preferida**: en modo avanzado, CDP se convierte en la fuente principal de solicitudes y `webRequest` queda como fallback. Evita una correlación frágil.
- **Alternativa**: correlacionar por `tabId + método + URL + ventana temporal`. Puede fallar con solicitudes concurrentes idénticas y no debe usarse para asociar bodies sensibles.

Por seguridad y exactitud, el modo CDP debe crear sus propios registros usando `cdpRequestId`. El store puede normalizar ambas fuentes al mismo `NetworkRequest`, pero no debe fusionarlas por heurísticas ambiguas.

## Límites y manejo de memoria

Valores iniciales propuestos, configurados como constantes y cubiertos por tests:

- Máximo 1.000 solicitudes por pestaña, conservando el límite actual.
- Máximo 2 MiB por body textual o Base64.
- Máximo 25 MiB de bodies acumulados por pestaña.
- Máximo 50 MiB global para todas las pestañas capturadas.
- Si se supera un límite, conservar metadatos y marcar `state: 'omitted'` con una razón legible.
- Evitar duplicar el mismo string en el store y en múltiples estados de React.
- Liberar bodies al limpiar la tabla, cerrar la pestaña o detener/salir de Network, según la política de UX elegida.

Se recomienda conservar la lista al pulsar Detener y liberarla únicamente al limpiar o cerrar Network. El debugger sí debe desconectarse inmediatamente al detener.

## Seguridad y privacidad

- Mostrar una explicación antes de habilitar la primera captura avanzada.
- Indicar visualmente cuándo Chrome está adjunto mediante debugger.
- Nunca persistir bodies por defecto.
- Nunca registrar bodies en consola.
- Excluir cabeceras sensibles de logs de diagnóstico.
- No ejecutar HTML, SVG o JavaScript capturado; mostrarlo únicamente como texto escapado.
- No convertir automáticamente contenido Base64 en URLs ejecutables.
- Añadir una opción para ocultar valores de `authorization`, `cookie`, `set-cookie`, tokens y campos sensibles en exportaciones/cURL.
- Advertir que respuestas JSON pueden contener secretos, datos personales o credenciales.
- HAR debe incluir body solo mediante una acción explícita y claramente etiquetada.
- Al ocurrir una excepción, asegurar `detach` dentro de una ruta de limpieza idempotente.

## Experiencia de usuario

### Controles

- Mantener inicio automático para la captura base.
- Añadir un control claramente diferenciado: **Capturar responses**.
- En builds sin CDP, mostrar el control deshabilitado con explicación de compatibilidad.
- Mostrar estados: conectando, activo, pausado, desconectado por Chrome y ocupado por otro debugger.

### Pestaña Response

- `application/json` y variantes `+json`: parsear y mostrar JSON formateado; ofrecer vista Raw.
- Texto, HTML, XML, CSS y JavaScript: visor monoespaciado con búsqueda y copia.
- Base64/binario: mostrar tipo, tamaño y estado; permitir copiar Base64, sin renderizado automático en la primera versión.
- Body truncado: banner con tamaño original, tamaño capturado y motivo.
- Body no disponible: mensaje específico, por ejemplo caché, redirect, stream, límite excedido o sesión desconectada.

### Exportación

- Añadir dos opciones: **HAR sin bodies** y **HAR con bodies**.
- La segunda debe advertir que puede contener información sensible y aumentar mucho el archivo.
- En HAR, escribir contenido textual en `response.content.text` y establecer `encoding: 'base64'` cuando aplique.

## Organización de código sugerida

```text
shared/
  networkTypes.ts
  networkLimits.ts
  networkHar.ts
  networkRedaction.ts
entrypoints/background/
  network/
    NetworkCaptureController.ts
    NetworkStore.ts
    WebRequestCapture.ts
    CdpCapture.ts
entrypoints/sidepanel/tools/network/
  NetworkTool.tsx
  NetworkTable.tsx
  NetworkDetails.tsx
  ResponseViewer.tsx
```

No es obligatorio hacer toda la reorganización en el primer commit. Sí conviene extraer el estado del background antes de añadir CDP para evitar que `background.ts` concentre listeners, correlación, memoria y lógica de permisos.

## Fases de implementación

### Fase 0: spike técnico

- Crear una rama o cambio local experimental con permiso `debugger` en Chromium.
- Adjuntar a una pestaña, ejecutar `Network.enable` y recuperar el body de una llamada JSON.
- Validar Chrome y Edge.
- Probar REST, GraphQL, respuestas comprimidas, caché, redirects, errores, 204, archivos grandes y navegación.
- Confirmar comportamiento al abrir DevTools mientras la extensión está adjunta.
- Documentar los mensajes exactos de error y el indicador que muestra el navegador.

Resultado esperado: decisión explícita de continuar con side panel + CDP o migrar la función avanzada a un panel DevTools.

### Fase 1: extracción y modelo

- Extraer `NetworkStore` y los tipos de body.
- Mantener intacto el comportamiento de `webRequest`.
- Añadir límites de memoria y pruebas unitarias.
- Añadir protocolo de mensajes con respuestas tipadas.

### Fase 2: captura CDP en Chromium

- Añadir permiso `debugger` únicamente al manifest Chromium.
- Implementar attach, enable, listeners, getResponseBody y detach.
- Tratar `onDetach` y condiciones de carrera de navegación.
- Garantizar que start/stop sean idempotentes.
- Hacer fallback automático a metadatos si attach falla.

### Fase 3: interfaz Response

- Añadir estados de captura avanzada.
- Crear visor JSON/Raw/Base64.
- Añadir búsqueda y copia.
- Mostrar límites y causas de omisión.
- Evitar transferir bodies grandes hasta que el usuario seleccione una solicitud.

### Fase 4: HAR, privacidad y endurecimiento

- Exportación opcional con bodies.
- Redacción de cabeceras y campos sensibles.
- Pruebas de memoria, limpieza y desconexión.
- Validación manual en páginas con alto volumen de solicitudes.
- Revisar warning de permisos antes de distribuir.

### Fase 5: Firefox opcional

- Prototipar `filterResponseData()` en un capturador separado.
- Reenviar cada chunk sin modificación.
- Aplicar los mismos límites de memoria.
- Probar scripts cacheados, streams y service workers.
- Habilitar solo después de confirmar que una excepción nunca bloquea la respuesta de la página.

## Estrategia de pruebas

### Unitarias

- Presupuesto de memoria por body, pestaña y global.
- Evicción de solicitudes antiguas.
- Clasificación MIME texto/binario.
- Base64 y cálculo de tamaño.
- Body truncado u omitido.
- Redacción de cabeceras y JSON sensible.
- HAR con texto, Base64 y sin body.
- Reducer/store ante eventos fuera de orden.

### Integración con APIs simuladas

- Attach exitoso y fallido.
- `Network.enable` fallido después de attach debe provocar detach.
- `loadingFinished` seguido de body disponible.
- `getResponseBody` rechazado o body expulsado de caché.
- `onDetach` durante una captura.
- Cambio rápido de pestaña y múltiples start/stop.
- Background reiniciado por Manifest V3.

### Manuales

- Chrome y Edge actuales.
- Firefox para confirmar que el fallback sigue funcionando.
- API JSON, GraphQL, HTML, imagen, PDF, streaming y respuestas vacías.
- Peticiones simultáneas con URL y método idénticos.
- Recarga normal y recarga sin caché.
- Apertura/cierre de DevTools durante la captura.
- Cierre del side panel, pestaña y navegador.
- Exportación con información sensible conocida.

## Criterios de aceptación

- Una respuesta JSON normal aparece en Response después de completarse.
- Texto y Base64 se distinguen correctamente.
- Ningún body se guarda en storage ni se envía a red.
- Solicitudes mayores al límite no degradan ni bloquean el side panel.
- Detener o salir de Network desconecta el debugger.
- Cambiar de pestaña no deja sesiones adjuntas en la pestaña anterior.
- Un fallo de CDP conserva el monitor actual y muestra un error accionable.
- La tabla, filtros, orden, cURL y HAR sin bodies continúan funcionando.
- Chromium y Firefox siguen compilando desde el mismo repositorio.
- `pnpm compile`, `pnpm test`, `pnpm build` y `pnpm build:firefox` finalizan correctamente.

## Riesgos principales

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Permiso `debugger` obligatorio y sensible | Alto | Spike, explicación clara y evaluar variante separada |
| Conflicto con otra sesión de depuración | Alto | Detectar attach/onDetach, fallback y mensaje accionable |
| Bodies grandes duplicados entre procesos | Alto | Límites, store único y recuperación bajo demanda |
| Datos sensibles en UI/HAR | Alto | Memoria temporal, redacción y exportación explícita |
| Eventos CDP fuera de orden | Medio | Store tolerante y pruebas con secuencias desordenadas |
| Diferencias Chromium/Firefox | Medio | Adaptadores separados y manifests por navegador |
| Reinicio del service worker MV3 | Medio | Reconciliar estado y mostrar sesión desconectada |
| Contenido no textual inseguro | Medio | No ejecutar ni renderizar activamente en la primera versión |

## Referencias oficiales

- [Chrome Debugger API](https://developer.chrome.com/docs/extensions/reference/api/debugger)
- [Chrome DevTools Protocol: Network](https://chromedevtools.github.io/devtools-protocol/tot/Network/)
- [Chrome DevTools Network API](https://developer.chrome.com/docs/extensions/reference/api/devtools/network)
- [Chrome Permissions API](https://developer.chrome.com/docs/extensions/reference/api/permissions)
- [Chrome permission warning guidelines](https://developer.chrome.com/docs/extensions/develop/concepts/permission-warnings)
- [Firefox `webRequest.filterResponseData()`](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/webRequest/filterResponseData)
