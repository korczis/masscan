// A colour of the theme as canvas libraries read it: they know rgb(), the theme is in oklch().
const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
export function color(name) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();
  if (!value) throw new Error(`the theme has no colour ${name}`);
  pen.fillStyle = value;
  pen.fillRect(0, 0, 1, 1);
  return `rgb(${pen.getImageData(0, 0, 1, 1).data.slice(0, 3).join(', ')})`;
}
