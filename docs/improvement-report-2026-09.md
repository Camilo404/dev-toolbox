# Dev Toolbox — Informe de mejora (orquestación multi-agente)

**Fecha:** 2026-09-09
**Método:** revisión + implementación con agentes `opencode` (modelo `opencode-go/muse-spark-1.3-contributor`) coordinados vía Orca orchestration (run `run_9cacf3511c06`).
**Estado final:** `pnpm compile` ✅ · `pnpm test` 39 archivos / 464 tests ✅ · `pnpm build` (chrome-mv3) ✅ · `pnpm build:firefox` ✅
**Working tree:** 77 archivos modificados (+5804 / −1199), 32 nuevos. Sin commitear.

---

## Fase 1 — Revisión (4 agentes en paralelo, solo lectura)

| Área | Reporte | Resultado |
|---|---|---|
| Converters & texto | `scratchpad/reviews/R1-converters.md` | 2 P0, 27 P1 |
| Network toolbox | `scratchpad/reviews/R2-network.md` | 5 P0, ~20 P1 |
| Auditoría web | `scratchpad/reviews/R3-audits.md` | 0 P0, 17 P1, 10 capacidades nuevas |
| App shell / infra | `scratchpad/reviews/R4-shell.md` | 0 P0, 14 P1, brechas de CI/tests |

## Fase 2 — Plan

Consolidado en `scratchpad/plan/PLAN.md`. 4 olas, particionadas por propiedad exclusiva de archivos para permitir paralelismo sin colisiones en un worktree único.

## Fase 3 — Implementación (6 agentes, 4 olas)

### Ola A — Núcleo compartido (1 agente)
- `formatBytes` → GB/TB/PB; `formatDuration`.
- Nuevos: `shared/hooks.ts` (`useDebouncedValue`, `usePrefersDark`), `shared/download.ts` (`downloadBlob` — corrige descargas rotas en Firefox), `shared/network/requestBody.ts`.
- `transforms.ts`: `encode/decodeBase64Url` exportados y tolerantes a whitespace; `sortJson` determinista; quoting de palabras reservadas TS; `splitLines`, `classifyTimestamp`.
- `storage.ts`: `saveState` no lanza (devuelve boolean); framework `migrateState()` con pasos por versión; `cloneDefaultState` único.
- `i18n.tsx`: fallback runtime (nunca renderiza `"undefined"`); tipo de clave = `es & en`; test de paridad.
- `tools.ts`: `getTool` seguro; claves i18n tipadas; campos muertos eliminados de `ToolDefinition`.
- `useAppState.ts`: `lastError` de persistencia; `documentElement.lang` sincronizado; buffer de updates pre-hydrate.
- `ui.tsx`: `ErrorBoundary`; `CopyButton` con `aria-live`; `matchMedia` con guard.
- App shells: `ErrorBoundary` en ambos `main.tsx`; **fix de remount** del tool activo en cada navegación (key sólo por `active`); botón móvil localizado; `openTool` del popup con try/catch + `getLastFocused`; `ToolSection`/`ToolCard` hoisteados.

### Ola B1 — Background + captura de red (1 agente)
- **Router `onMessage` único y validado**: check de `sender`, allowlist `http(s)` para probes (rechaza `file:`/`chrome:`/`data:`), errores tipados.
- Códigos de error estables (no strings en español) → la UI los localiza.
- **P0-4**: persistencia de metadata en `chrome.storage.session` + `epoch`/`wasRestarted` → la captura sobrevive a la suspensión del service worker.
- Arranque de captura no-fatal (warning en vez de throw si CDP falla).
- Legs de redirect preservados; ExtraInfo (cookies / `Set-Cookie` como array); gating de webRequest por `cdpTabs`; `isCapturableUrl`; reparación de requests `pending` en detach.
- Bodies binarios → flag, no string falso.
- SEO probe: bots IA contra grupo `*` (scope full/partial); `inspectSitemapIndex` (cuenta sólo `<url><loc>`, soporta `.xml.gz`); decodificación por charset; longitud de cadena de redirects.
- `api.ts`: retry con backoff + timeout + errores codificados.
- `useNetworkCapture.ts`: `bodiesOptIn` persistido (default metadata-only), batching por rAF, reconexión con backoff, `CaptureLostNotice`.

### Ola B2 — Converters (1 agente, 9 componentes)
- **P0-1** RegexTool: debounce + cap de texto (50k) + try/catch + cap de reemplazo → sin ReDoS.
- **P0-2** HashTool: encoder base64 por chunks + estado `pending` → sin congelar con archivos grandes.
- Descargas vía `downloadBlob` (Json, Snippets).
- Pasada de a11y: `id`/`htmlFor` en todos los labels, `role="group"` + `aria-pressed` en segmented controls, `aria-live` en resultados.
- JWT: sin `trim()` por tecla; evalúa `nbf`/`iat` ("aún no válido").
- URL: allowlist explícita de trackers + confirm de 2 pasos.
- JSON: cap de profundidad; parse de stats debounced.
- Diff: `splitLines` compartido (fix bypass `\r`); acumulador mutable.
- Snippets: dedupe de tags, confirm inline (no `window.confirm`), import parcial con reporte.
- **Nuevo:** UUID v7 + decoder; Hex codec + Base64↔Base64URL en Encoders.

### Ola C1 — Network UI + `shared/network` (1 agente)
- **P0-3**: `sanitizeRequestsForExport` en export HAR masivo + `set-cookie`/`x-auth-token`/… en `SENSITIVE_HEADERS` (fuente única) + export de bodies secuencial con presupuesto y progreso.
- Guards de body binario/placeholder en codegen, HAR y detalle.
- **Nuevo codegen PowerShell** (`Invoke-WebRequest`); `sanitizeHeaderValue` (strip CRLF); merge de headers duplicados.
- HAR 1.2 fidelity: `pageTimings`/`timings` completos, `normalizeHttpVersion`, `byteLength` real, cookies parseadas.
- Filtros: `TYPE_ALIASES` (`xhr`→`fetch`), `parseSize` con `k/m/g`, `statusClass`.
- Tabla virtualizada (`@tanstack/react-virtual`) con `role="grid"` + navegación por flechas.
- Drawer con Escape + focus-trap + return-focus; toggle de máscara de headers; badge "sin auth" en cURL redactado.
- `CodeBlock` con cap de resaltado; `CopyTextButton` con fallback.
- **Nuevo:** import de HAR (`harImport.ts`); chips de status class; waterfall de timings desglosado.

### Ola C2 — Auditoría web + `shared/*` (1 agente)
- Bug `sec-csp`: report-only sin enforcement ya no reporta `passed`.
- `colorPicker`: `Math.floor` → `Math.round` (sesgo de muestreo de −0.5px).
- `visualA11y`: contraste con alpha real vía `compositeOver`; muestras no medibles → `info` explícito.
- SEO: validación del valor de `twitter:card`; `stripTrackingParams`; `hreflang` con URL absoluta + reciprocidad; regla nueva de headings vacíos/duplicados; `RICH_RESULT_SCHEMA` separado de `AI_USEFUL_SCHEMA`.
- `pageAudit`: reglas nuevas `sec-coop-coep` y `a11y-autofocus` (señales antes muertas); INP en `render-timing`.
- `designInspector`: `resolveToPx` para rem/em/%; `buildDesignCss` con color/shadow/letter-spacing.
- `siteStorage`: patrón de claves sensibles con límites de palabra; bytes desde datos crudos pre-máscara; truncación reportada.
- `browserPages`: `explainInjectionError` + `isStoreListingUrl` (usado por los 6 tools).
- `color.ts`: `parseHue` con `turn/rad/grad`; **parsing de `oklch()`/`oklab()`/`lab()`**.
- **Nuevo:** censo read-only de IndexedDB + CacheStorage (solo nombres); auto-fix de contraste sugerido; export MD/JSON en todos los auditores.
- i18n: chrome ES-only de SeoTool/InspectorTool pasado por `useLocalized`.

### Ola D — CI, config, cierre (1 agente)
- **`.github/workflows/ci.yml`**: `install → compile → test → build` en `pull_request`/`push` (lint/format no bloqueantes por ahora).
- eslint (flat) + prettier + scripts `lint`/`format`/`format:check`. Baseline de lint: 12 avisos (8 errores react-hooks v7 sobre código de olas previas, 4 no-unused-vars) — documentado para limpiar y luego hacer bloqueante.
- `vitest.config.ts`: proyectos node/jsdom + cobertura v8 con thresholds (≈47-49%, con nota para subir).
- `scripts/screenshots.mjs`: seed `version: 2` → `3` + `colorHistory`/`colorPalette`.
- Fuente única de versión: `shared/version.ts` (`APP_VERSION`) — elimina el drift `0.1.1` vs `0.1.2` en HAR/export.
- `wxt.config.ts`: comentario de justificación por permiso + `minimum_chrome_version`; `extraHeaders` en `extraInfoSpec` (para `Set-Cookie`).
- **Split del bundle**: los 16 tools ahora con `React.lazy` → chunk de entrada del sidepanel **403.89 kB → 14.9 kB** (chunks por tool bajo demanda).

---

## Trabajo restante (fuera de alcance de esta orquestación)

- **C2 N2/N3/N9/N10**: broken-link scan, verificación favicon/manifest, hints de performance estilo Lighthouse, deep-links entre suites — requieren añadir sondas nuevas en el background probe.
- **N8**: extraer el "chrome" de auditoría triplicado (Score / CategoryScore / FindingCard) a `shared/ui.tsx` y los helpers de página a un `shared/collectors.ts`.
- Limpiar los 12 avisos de lint del baseline y volver bloqueantes los pasos `lint`/`format` en CI.
- Subir progresivamente los thresholds de cobertura.
- Evaluar mover `<all_urls>`/`cookies`/`debugger` a `optional_permissions`.
