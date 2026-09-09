// Estimación del ancho en píxeles del texto tal y como Google lo pinta en la
// SERP. No es un render exacto: aproxima el ancho medio por clase de carácter
// para la familia Arial. Sirve como orientación, que es justo como Google
// decide el truncado del título y la descripción (por píxeles, no por número
// de caracteres).

const NARROW = new Set("iíIïl|!.,:;'\"`ftjr()[]{} ·".split(''));
const WIDE = new Set('mwMW@%—–'.split(''));

function charEm(char: string): number {
  if (char === ' ') return 0.26;
  if (NARROW.has(char)) return 0.28;
  if (WIDE.has(char)) return 0.83;
  if (/\p{Script=Han}|\p{Extended_Pictographic}/u.test(char)) return 1.0;
  if (/[A-ZÁÉÍÓÚÑÜ]/.test(char)) return 0.67;
  if (/[0-9]/.test(char)) return 0.55;
  return 0.5;
}

export function measureTextPx(text: string, fontSizePx: number): number {
  let em = 0;
  for (const char of text.trim()) em += charEm(char);
  return Math.round(em * fontSizePx);
}

// Google renderiza el título en ~20px y la descripción en ~14px (Arial).
export const SERP_TITLE_FONT_PX = 20;
export const SERP_DESC_FONT_PX = 14;
// Anchos por encima de los cuales el texto se trunca con «…».
export const SERP_TITLE_MAX_PX = 600;
export const SERP_DESC_MAX_PX = 920;
export const SERP_DESC_MOBILE_MAX_PX = 680;
// Por debajo de esto el título/descripción desaprovecha espacio de la SERP.
export const SERP_TITLE_MIN_PX = 200;
export const SERP_DESC_MIN_PX = 400;

export const titleWidthPx = (title: string): number => measureTextPx(title, SERP_TITLE_FONT_PX);
export const descriptionWidthPx = (description: string): number => measureTextPx(description, SERP_DESC_FONT_PX);

/** Trunca el texto al ancho de píxeles dado, añadiendo «…» como hace Google. */
export function truncateToPx(text: string, maxPx: number, fontSizePx: number): string {
  const clean = text.trim();
  if (measureTextPx(clean, fontSizePx) <= maxPx) return clean;
  const words = clean.split(/\s+/);
  let out = '';
  for (const word of words) {
    const next = out ? `${out} ${word}` : word;
    if (measureTextPx(`${next} …`, fontSizePx) > maxPx) break;
    out = next;
  }
  if (out) return `${out} …`;
  // Ninguna palabra completa cabe (p. ej. una sola palabra larga):
  // truncar por caracteres para no devolver solo « …».
  let charOut = '';
  for (const char of clean) {
    const next = charOut + char;
    if (measureTextPx(`${next} …`, fontSizePx) > maxPx) break;
    charOut = next;
  }
  charOut = charOut.trimEnd();
  if (!charOut) return '…';
  return `${charOut} …`;
}
