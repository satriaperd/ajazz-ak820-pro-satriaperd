import { SCREEN_SIDE } from '../protocol/packets.ts';

export type Fit = 'cover' | 'contain';
export type MediaProblem = 'type' | 'size' | 'unreadable';

export class MediaError extends Error {
  readonly problem: MediaProblem;
  constructor(problem: MediaProblem, cause?: unknown) {
    super(`Could not read the image: ${problem}`, { cause });
    this.name = 'MediaError';
    this.problem = problem;
  }
}

export interface DecodedFrame {
  /** 128×128 picture, already scaled and flattened on black. */
  image: ImageData;
  durationMs: number;
}

export const ACCEPTED_TYPES = ['image/gif', 'image/png', 'image/jpeg', 'image/webp'];
const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Guards memory on huge animations; about 64 KB is kept per frame. */
export const MAX_SOURCE_FRAMES = 1500;

/** Decodes with the browser's own decoder, so no image library is needed. */
export async function decodeImage(file: File, fit: Fit): Promise<DecodedFrame[]> {
  if (!ACCEPTED_TYPES.includes(file.type)) throw new MediaError('type');
  if (file.size > MAX_FILE_BYTES) throw new MediaError('size');

  const canvas = new OffscreenCanvas(SCREEN_SIDE, SCREEN_SIDE);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new MediaError('unreadable');
  context.imageSmoothingQuality = 'high';

  let decoder: ImageDecoder | undefined;
  try {
    decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
    await decoder.tracks.ready;
    await decoder.completed;
    const count = Math.min(decoder.tracks.selectedTrack?.frameCount ?? 0, MAX_SOURCE_FRAMES);
    if (count === 0) throw new MediaError('unreadable');

    const frames: DecodedFrame[] = [];
    for (let frameIndex = 0; frameIndex < count; frameIndex++) {
      const { image } = await decoder.decode({ frameIndex });
      const { displayWidth: w, displayHeight: h } = image;
      const scale = (fit === 'cover' ? Math.max : Math.min)(SCREEN_SIDE / w, SCREEN_SIDE / h);
      context.fillStyle = '#000';
      context.fillRect(0, 0, SCREEN_SIDE, SCREEN_SIDE);
      context.drawImage(
        image,
        (SCREEN_SIDE - w * scale) / 2,
        (SCREEN_SIDE - h * scale) / 2,
        w * scale,
        h * scale,
      );
      frames.push({
        image: context.getImageData(0, 0, SCREEN_SIDE, SCREEN_SIDE),
        durationMs: (image.duration ?? 0) / 1000,
      });
      image.close();
    }
    return frames;
  } catch (cause) {
    throw cause instanceof MediaError ? cause : new MediaError('unreadable', cause);
  } finally {
    decoder?.close();
  }
}
