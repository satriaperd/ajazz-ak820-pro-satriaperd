/** Draws the keyboard's home screen on a canvas. layout.ts says which tile goes where. */
import { type HomeScreen, homeTiles } from './layout.ts';
import { FONTS } from './tiles.ts';
import atlasUrl from './tiles.png';

/** The picture with every tile, loaded once. */
let atlas: Promise<HTMLImageElement> | undefined;
const loadAtlas = () => (atlas ??= (async () => {
  const image = new Image();
  image.src = atlasUrl;
  await image.decode();
  return image;
})());

/** Draws on a 128×128 canvas. Rejects when the picture with the tiles can't be loaded. */
export async function drawHome(canvas: HTMLCanvasElement, screen: () => HomeScreen | null) {
  const image = await loadAtlas();
  const context = canvas.getContext('2d')!;
  // Read after the wait, so a slow first load can't draw old settings over new ones.
  const now = screen();
  context.fillStyle = '#000';
  context.fillRect(0, 0, 128, 128);
  if (!now) return;
  for (const [font, tile, x, y] of homeTiles(now)) {
    const { y: top, w, h } = FONTS[font];
    // Neighbouring tiles overlap by design (the month's tile is wider than its text), and black adds nothing.
    context.globalCompositeOperation = 'lighten';
    context.drawImage(image, tile * w, top, w, h, x, y, w, h);
  }
  context.globalCompositeOperation = 'source-over';
}
