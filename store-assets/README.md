# store-assets

Recursos gráficos para las fichas de Edge Add-ons y Firefox Add-ons.

| Archivo | Tamaño | Campo de la tienda |
|---|---|---|
| `logo-300.png` | 300×300 | Extension logo |
| `promo-small-440x280.png` | 440×280 | Small promotional tile |
| `promo-large-1400x560.png` | 1400×560 | Large promotional tile |
| `logo-300.svg` | vectorial | fuente editable del logo |

Faltan las **capturas de pantalla** (1280×800, hasta 6): tienen que ser del panel
real. `pnpm dev`, abre el side panel y captura Inspector / SEO / Network / JSON.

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
