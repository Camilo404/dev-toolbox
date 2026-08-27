# Despliegue en el Chrome Web Store

El repo publica automáticamente en el Chrome Web Store mediante el workflow
[`.github/workflows/release.yml`](../.github/workflows/release.yml), que usa el
comando `wxt submit` (basado en `publish-browser-extension`).

## Cómo se dispara

- **Release oficial:** empujar un tag `vX.Y.Z` cuyo número coincida con
  `version` de `package.json`. El workflow compila, testea, genera el zip y lo
  envía a revisión en el Chrome Web Store.
- **Prueba manual:** pestaña *Actions → Release → Run workflow*. Deja
  `dry_run` marcado para sólo validar credenciales sin subir nada.

## Publicar una versión nueva

```bash
# 1. Sube la versión (crea también el commit y el tag)
npm version patch      # o minor / major

# 2. Empuja el commit y el tag
git push --follow-tags
```

El push del tag lanza el workflow. El progreso de revisión se sigue en el
[dashboard del Chrome Web Store](https://chrome.google.com/webstore/devconsole).

## Publicar en local (opcional)

```bash
cp .env.submit.example .env.submit   # y rellena los valores
pnpm submit:dry                      # valida credenciales
pnpm submit                          # sube y envía a revisión
```

## Secrets que hay que configurar en GitHub

En *Settings → Secrets and variables → Actions → New repository secret*:

| Secret | Qué es |
|---|---|
| `CHROME_EXTENSION_ID` | ID de la extensión (32 letras). Aparece en la URL del item en el developer dashboard. |
| `CHROME_CLIENT_ID` | Client ID de OAuth de Google Cloud. |
| `CHROME_CLIENT_SECRET` | Client secret de ese cliente OAuth. |
| `CHROME_REFRESH_TOKEN` | Refresh token generado con ese client ID/secret. |

### Cómo obtener las credenciales de Google

1. **Crea el item una primera vez a mano.** El primer sube-zip hay que hacerlo
   desde el dashboard del Chrome Web Store (pagar los $5 de alta de cuenta de
   desarrollador si no está hecho). Anota el **Extension ID**.
2. En [Google Cloud Console](https://console.cloud.google.com/):
   - Crea un proyecto (o reutiliza uno).
   - *APIs & Services → Library →* habilita **Chrome Web Store API**.
   - *APIs & Services → OAuth consent screen →* tipo *External*, publícalo (o
     añade tu cuenta como *test user*). Scope necesario:
     `https://www.googleapis.com/auth/chromewebstore`.
   - *APIs & Services → Credentials → Create credentials → OAuth client ID →*
     tipo **Desktop app**. Guarda **Client ID** y **Client secret**.
3. **Genera el refresh token** (una sola vez). La forma más simple:

   ```bash
   pnpm submit:init
   ```

   El asistente de `wxt submit init` abre el navegador, pides el consentimiento
   con tu cuenta de desarrollador y te devuelve el `CHROME_REFRESH_TOKEN`.
   Alternativa manual: <https://github.com/aklinker1/publish-browser-extension/blob/main/docs/generating-keys.md>

4. Copia los cuatro valores a los GitHub Secrets de la tabla de arriba.

## Notas

- El flujo `client_id / client_secret / refresh_token` es la **API v1.1**, que
  Google marca como *deprecated* pero sigue funcionando. Cuando quieras migrar a
  la **API v2** (cuenta de servicio), el workflow sólo necesita cambiar los
  `env:` del paso *Submit* por
  `CHROME_API_VERSION=v2`, `CHROME_PUBLISHER_ID`,
  `CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL` y `CHROME_SERVICE_ACCOUNT_PRIVATE_KEY`.
- La primera revisión de una extensión con permisos amplios
  (`<all_urls>`, `debugger`, `webRequest`, `cookies`) suele tardar más y puede
  pedir justificación de permisos en la ficha de la tienda.
