# Textos de la ficha de tienda / Store listing copy

Edge Add-ons y Firefox Add-ons. Una sección por idioma.

---

## Español (es)

### Descripción

Dev Toolbox reúne en un panel lateral las herramientas que un desarrollador web
usa a diario, sin salir del navegador y sin enviar datos a ningún servidor. Todo
el procesamiento ocurre en local.

**Inspección de la pestaña activa**
• Page Inspector — rendimiento, accesibilidad, seguridad y stack tecnológico detectado de la página actual.
• SEO Audit — auditoría SEO on-page, social (Open Graph / Twitter Cards), técnica (robots.txt, sitemap, cabeceras) y de rastreadores de IA.
• Network Monitor — captura las solicitudes de red de la pestaña activa: método, estado, tiempos, cabeceras, tamaños y cuerpo de respuesta.

**Datos y formatos**
• JSON & TypeScript — valida, formatea y genera interfaces TypeScript desde JSON.
• Encoders — Base64, URL y entidades HTML en ambos sentidos.
• Tiempo & UUID — conversión de timestamps, zonas horarias y generación de UUID.
• Text & JSON Diff — compara dos textos o dos JSON línea por línea.
• Regex Playground — prueba patrones con grupos, banderas y reemplazos en vivo.
• URL Toolbox — descompone y edita URLs y sus parámetros de consulta.

**Seguridad**
• JWT Inspector — decodifica cabecera y payload de un JWT y muestra su expiración.
• Hash Generator — genera hashes SHA con la API Web Crypto del navegador.

**Productividad**
• Snippets — biblioteca local de fragmentos de código.

Además: menú contextual para enviar el texto seleccionado a la herramienta
adecuada, interfaz en español e inglés y modo claro/oscuro.

Privacidad: Dev Toolbox no modifica las páginas que visitas, no inyecta contenido
y no recopila ni transmite tu actividad de navegación. Los permisos amplios se
usan únicamente sobre la pestaña que eliges al abrir una herramienta de inspección.

### Propósito único

Panel lateral con utilidades de desarrollo web: codificadores/decodificadores,
hashing, decodificación de JWT, ayudas de JSON/regex/diff/URL, más inspección de
solo lectura de la pestaña actual (metadatos de la página, tráfico de red,
almacenamiento y señales de SEO/seguridad). Todo se ejecuta en local; no modifica
las páginas.

### Search terms (7)

```
herramientas desarrollador
formato JSON
decodificar JWT
monitor de red
auditoría SEO
Base64 y URL
probar regex
```

### Justificación de permisos

- storage — Guarda los ajustes del usuario, su historial de entradas, la biblioteca de snippets y la última herramienta abierta en storage.local para que persistan entre sesiones, y pasa brevemente el texto seleccionado desde el menú contextual a la herramienta correspondiente. Todo se queda en el dispositivo.
- sidePanel — Toda la interfaz es un panel lateral. El botón de la barra y la acción del menú contextual llaman a sidePanel.open() para mostrar las herramientas junto a la página.
- activeTab — Las herramientas de inspección (Page Inspector, Network, SEO) actúan solo sobre la pestaña que el usuario elige explícitamente con el panel abierto, resuelta con tabs.query({active:true,currentWindow:true}). activeTab limita el acceso a esa pestaña en vez de conceder acceso permanente amplio.
- scripting — Page Inspector y SEO ejecutan un único content script de solo lectura (scripting.executeScript) en la pestaña actual, bajo acción del usuario, para recoger datos del DOM: meta etiquetas, encabezados, enlaces, marcadores de frameworks/librerías y claves de localStorage. Solo lee; nunca modifica la página.
- contextMenus — Añade un único elemento, "Abrir selección en Dev Toolbox", sobre selecciones de texto, para enviar un token, URL o fragmento JSON resaltado directamente a la herramienta adecuada.
- webRequest — Network Monitor observa metadatos de peticiones/respuestas (método, URL, estado, tiempos, cabeceras, tamaños) de la pestaña inspeccionada y los muestra en una lista tipo DevTools. Solo observa: no bloquea ni modifica y no usa webRequestBlocking.
- cookies — La herramienta de SEO/seguridad llama a cookies.getAll para la URL analizada y reporta los atributos de las cookies (Secure, HttpOnly, SameSite, sesión vs persistente). Solo lectura; se muestra al usuario y no se transmite.
- debugger — Network Monitor puede adjuntar el DevTools Protocol (dominio Network) a la pestaña inspeccionada para obtener los cuerpos de respuesta, que webRequest no proporciona. Solo se usa mientras el usuario tiene la captura de red activa en esa pestaña y se desadjunta al detenerla.
- Permiso de host (`<all_urls>`) — Necesario porque el desarrollador puede estar probando cualquier sitio —localhost, staging o cualquier dominio de producción— desconocido de antemano. El acceso de host se usa solo en la pestaña a la que el usuario apunta las herramientas: leer su DOM, observar su tráfico de red y obtener el robots.txt, sitemap.xml y llms.txt de esa página para el informe de SEO. No se inyecta ni modifica nada y no se recopilan datos de navegación en segundo plano.
- ¿Código remoto? No — Todo el código ejecutable va empaquetado. La extensión no carga scripts externos, no usa eval ni new Function y nunca ejecuta código alojado remotamente. Las únicas peticiones salientes descargan recursos de texto (el HTML de una página, robots.txt, sitemap) para analizarlos en local.

---

## English (en)

### Description

Dev Toolbox brings the everyday web-development tools into a browser side panel —
no context switch, no data sent to any server. Everything runs locally.

**Active-tab inspection**
• Page Inspector — performance, accessibility, security and the detected tech stack of the current page.
• SEO Audit — on-page, social (Open Graph / Twitter Cards), technical (robots.txt, sitemap, headers) and AI-crawler SEO checks.
• Network Monitor — captures the active tab's network requests: method, status, timing, headers, sizes and response body.

**Data & formats**
• JSON & TypeScript — validate, format and generate TypeScript interfaces from JSON.
• Encoders — Base64, URL and HTML entities, both directions.
• Time & UUID — timestamp conversion, time zones and UUID generation.
• Text & JSON Diff — compare two texts or two JSON documents line by line.
• Regex Playground — test patterns with groups, flags and live replacements.
• URL Toolbox — break down and edit URLs and their query parameters.

**Security**
• JWT Inspector — decode a JWT's header and payload and show its expiration.
• Hash Generator — generate SHA hashes with the browser's Web Crypto API.

**Productivity**
• Snippets — a local code-snippet library.

Also: a context-menu action to send selected text to the right tool, an interface
in English and Spanish, and light/dark mode.

Privacy: Dev Toolbox does not modify the pages you visit, injects no content, and
does not collect or transmit your browsing activity. The broad permissions are
used only on the tab you choose when you open an inspection tool.

### Single purpose

A side-panel utility for web developers. It bundles local tools — Base64/URL
encoders, hashing, JWT decoding, JSON/regex/diff/UUID/time helpers, code
snippets — and read-only inspectors for the tab the developer chooses: page
metadata, network traffic, cookies, and SEO/security signals. All processing
happens locally in the browser; the extension does not modify pages.

### Search terms (7)

```
developer tools
json formatter
jwt decoder
network inspector
seo audit
base64 and url
regex tester
```

### Permission justification

- storage — Stores the user's own settings, input history, saved snippets and the last open tool in storage.local so they persist between sessions, and briefly passes a selected text string from the context menu to the matching tool. All data stays on the device.
- sidePanel — The entire user interface is a side panel. The toolbar button and the context-menu action call sidePanel.open() to display the tools next to the current page.
- activeTab — The inspection tools (Page Inspector, Network, SEO) operate only on the tab the user explicitly targets while the panel is open, resolved via tabs.query({active:true,currentWindow:true}). activeTab limits access to that user-invoked tab instead of granting broad standing access.
- scripting — Page Inspector and the SEO tool run a single read-only scripting.executeScript in the current tab, on user action, to collect DOM information: meta tags, headings, links, framework/library markers and localStorage keys. It only reads data; it never alters the page.
- contextMenus — Adds one menu item, "Open selection in Dev Toolbox", shown on text selections, so the user can send a highlighted token, URL or JSON snippet directly into the relevant tool.
- webRequest — Network Monitor observes request/response metadata (method, URL, status, timing, headers, sizes) for the tab being inspected and shows it in a DevTools-style list. Observation only — it does not block or modify requests and does not use webRequestBlocking.
- cookies — The SEO/security tool calls cookies.getAll for the URL being analyzed to report cookie attributes (Secure, HttpOnly, SameSite, session vs persistent). Read-only; results are shown to the user and not transmitted.
- debugger — Network Monitor can attach the DevTools Protocol (Network domain) to the inspected tab to obtain response bodies, which webRequest cannot provide. It is used only while the user has network capture running on that tab and is detached when capture stops.
- Host permission (`<all_urls>`) — Required because the developer may be testing any site — localhost, staging or any production domain — not known in advance. Host access is used only for the tab the user actively points the tools at: reading that page's DOM, observing its network traffic, and fetching that page's own robots.txt, sitemap.xml and llms.txt for the SEO report. Nothing is injected or modified, and no browsing data is collected in the background.
- Remote code? No — All executable code is bundled in the package. The extension loads no external scripts, uses no eval or new Function, and never runs remotely-hosted code. The only outbound requests fetch plain text resources (a page's HTML, robots.txt, sitemap) for local analysis.
