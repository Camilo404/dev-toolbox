# Despliegue en Edge Add-ons y Firefox Add-ons

El repo publica automáticamente en **Edge Add-ons** y **Firefox Add-ons (AMO)**
mediante el workflow [`.github/workflows/release.yml`](../.github/workflows/release.yml),
que usa `wxt submit` (basado en `publish-browser-extension`).

Chrome Web Store queda descartado por ahora.

## Cómo se dispara

- **Release oficial:** empujar un tag `vX.Y.Z` cuyo número coincida con
  `version` de `package.json`. El workflow compila, testea, genera los zips y los
  envía a revisión en ambas tiendas.
- **Prueba manual:** pestaña *Actions → Release → Run workflow*. Deja
  `dry_run` marcado para sólo validar credenciales sin subir nada.

## Publicar una versión nueva

```bash
npm version patch          # bump + commit + tag  (o minor / major)
git push --follow-tags     # el push del tag lanza el workflow
```

## Zips que genera `pnpm zip:all`

| Archivo | Para |
|---|---|
| `.output/dev-toolbox-<ver>-edge.zip` | subir a Edge |
| `.output/dev-toolbox-<ver>-firefox.zip` | subir a AMO |
| `.output/dev-toolbox-<ver>-sources.zip` | código fuente que AMO exige para revisar |

## Publicar en local (opcional)

```bash
cp .env.submit.example .env.submit   # y rellena los valores
pnpm submit:dry                      # valida credenciales
pnpm submit                          # sube y envía a revisión (Edge + Firefox)
pnpm submit -- --edge                # sólo Edge
pnpm submit -- --firefox             # sólo Firefox
```

---

## Edge Add-ons

### Primer envío (a mano)

1. Cuenta de desarrollador en el
   [Microsoft Partner Center](https://partner.microsoft.com/dashboard/microsoftedge)
   (el programa de extensiones de Edge es **gratis**).
2. *Edge program → New extension →* sube `.output/dev-toolbox-<ver>-edge.zip`,
   rellena la ficha y publícala una vez.
3. Anota el **Product ID** (aparece en la URL del producto).

### Credenciales para la API (envíos siguientes)

- Partner Center → *Publish API* → **Create API credentials**.
- Te da un **Client ID** y una **API key**.

### Secrets en GitHub

| Secret | Valor |
|---|---|
| `EDGE_PRODUCT_ID` | Product ID del paso anterior |
| `EDGE_CLIENT_ID` | Client ID de la Publish API |
| `EDGE_API_KEY` | API key de la Publish API |

---

## Firefox Add-ons (AMO)

### ID de la extensión

Ya está fijado en [`wxt.config.ts`](../wxt.config.ts):

```
browser_specific_settings.gecko.id = "{c109fb1f-502d-42cc-af3e-e6f5ae902df6}"
```

No lo cambies después del primer envío.

### Primer envío (a mano)

1. Cuenta en [addons.mozilla.org](https://addons.mozilla.org/developers/) (**gratis**).
2. *Submit a New Add-on →* sube `.output/dev-toolbox-<ver>-firefox.zip`.
3. Cuando pida el código fuente (lo pedirá, porque el bundle está minificado),
   sube `.output/dev-toolbox-<ver>-sources.zip`.

### Credenciales para la API

- <https://addons.mozilla.org/developers/addon/api/key/> → genera una credencial.
- Te da un **JWT issuer** (`user:xxxxx:xxx`) y un **JWT secret**.

### Secrets en GitHub

| Secret | Valor |
|---|---|
| `FIREFOX_EXTENSION_ID` | `{c109fb1f-502d-42cc-af3e-e6f5ae902df6}` |
| `FIREFOX_JWT_ISSUER` | JWT issuer |
| `FIREFOX_JWT_SECRET` | JWT secret |

---

## Notas

- La primera revisión de una extensión con permisos amplios
  (`<all_urls>`, `debugger`, `webRequest`, `cookies`) suele tardar más y puede
  pedir justificación de permisos. En Firefox el `debugger` ya se excluye del
  manifest (ver `wxt.config.ts`).
- AMO revisa el código fuente: el `sources.zip` debe permitir reproducir el
  build (`pnpm install` + `pnpm zip:firefox`). El `README`/`package.json` ya lo
  documentan.
