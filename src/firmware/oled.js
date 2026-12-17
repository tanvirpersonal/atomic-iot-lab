/** Draws the 128x64 screen contents on a canvas, at any scale. */
export function drawOled(canvas, items) {
  const scale = canvas.width / 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#04070c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#8fe9ff';
  ctx.textBaseline = 'top';
  for (const { text, x, y, size } of items) {
    ctx.font = `${8 * size * scale}px monospace`;
    [...text].forEach((char, i) => ctx.fillText(char, (x + i * 6 * size) * scale, y * scale, 6 * size * scale));
  }
}
