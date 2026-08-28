# store-assets

Recursos para las fichas de Edge Add-ons y Firefox Add-ons, separados por idioma.

```
store-assets/
├── logo-300.png / .svg          300×300, sin texto → sirve para es y en
├── listing-text.md              textos de la ficha (es + en)
├── es/
│   ├── promo-small-440x280.png
│   ├── promo-large-1400x560.png
│   └── screenshots/01..06-*.png
└── en/
    ├── promo-small-440x280.png
    ├── promo-large-1400x560.png
    └── screenshots/01..06-*.png
```

| Archivo | Tamaño | Campo de la tienda |
|---|---|---|
| `logo-300.png` | 300×300 | Extension logo |
| `<locale>/promo-small-440x280.png` | 440×280 | Small promotional tile |
| `<locale>/promo-large-1400x560.png` | 1400×560 | Large promotional tile |
| `<locale>/screenshots/*.png` | 1280×800 | Screenshots (hasta 6) |

## Regenerar

```bash
pnpm promo-tiles     # logo + tiles es/en  (Playwright, headless)
pnpm screenshots     # build + capturas es/en del panel real
```

- `scripts/promo-tiles.mjs` — SVG → PNG al tamaño exacto. Texto por idioma en `COPY`.
- `scripts/screenshots.mjs` — abre la extensión cargada, fija tema oscuro e idioma,
  siembra cada herramienta (JSON, JWT, Encoders, URL, Hash, Time & UUID) con datos
  de ejemplo y captura. Casos en `SHOTS`. Necesita `pnpm exec playwright install chromium` una vez.
- Las extensiones MV3 no arrancan bien en headless, así que `screenshots` abre una
  ventana de Chromium un momento. Es normal.
