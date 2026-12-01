// A line's colour, as GTFS writes it: six hex digits in capitals, with no "#".

/** The colour as six capital hex digits, or null when the value is not a colour. */
export function lineColour(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const hex = value.trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(hex) ? hex.toUpperCase() : null;
}

/** Black or white, whichever reads better on the colour: for the line's name on its badge. */
export function textColourOn(color: string): '000000' | 'FFFFFF' {
  const part = (at: number) => parseInt(color.slice(at, at + 2), 16);
  // How bright the eye takes the colour to be, 0 to 255.
  const brightness = 0.299 * part(0) + 0.587 * part(2) + 0.114 * part(4);
  return brightness > 150 ? '000000' : 'FFFFFF';
}
