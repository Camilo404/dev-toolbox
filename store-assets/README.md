# store-assets

Recursos gráficos para las fichas de Edge Add-ons y Firefox Add-ons.

| Archivo | Tamaño | Campo de la tienda |
|---|---|---|
| `logo-300.png` | 300×300 | Extension logo |
| `promo-small-440x280.png` | 440×280 | Small promotional tile |
| `promo-large-1400x560.png` | 1400×560 | Large promotional tile |
| `logo-300.svg` | vectorial | fuente editable del logo |
| `screenshots/*.png` | 1280×800 | Screenshots (hasta 6) |

## Screenshots

`pnpm screenshots` compila la extensión, la abre con Playwright y genera
`screenshots/01..06-*.png` (JSON, JWT, Codificadores, URL, Hash, Tiempo & UUID),
en tema oscuro y español, con datos de ejemplo. Editar los casos en
`scripts/screenshots.mjs`. Necesita `pnpm exec playwright install chromium` una vez.

## Regenerar los PNG

Las fuentes están en `_src/*.html`. Con Chrome instalado:

```bash
cd store-assets
CHROME="/c/Program Files/Google/Chrome/Application/chrome.exe"
"$CHROME" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=300,300   --screenshot="$PWD/logo-300.png"              "$PWD/_src/logo.html"
"$CHROME" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=440,280   --screenshot="$PWD/promo-small-440x280.png"   "$PWD/_src/small.html"
"$CHROME" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=1400,560  --screenshot="$PWD/promo-large-1400x560.png"  "$PWD/_src/large.html"
```

O abre `listing.html` en el navegador y usa los botones de descarga.
