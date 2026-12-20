// LAZY (only QuickSheet uses it). Reads the text in a picture on the device: the picture is never uploaded or kept.
const DIR = new URL('reader7/', document.baseURI).href;   // put there by scripts/copy-reader.mjs

/** The few parts of tesseract.js used here. */
interface Reader { setParameters(p: Record<string, string>): Promise<unknown>; recognize(c: HTMLCanvasElement): Promise<{ data: { text: string } }>; terminate(): Promise<unknown> }
interface Lib { createWorker(lang: string, mode: number, o: Record<string, unknown>): Promise<Reader> }

export class NotAPicture extends Error {}

/** Redrawn upright, at a size that reads well, in grey, with light text on dark turned round (dark-mode screenshots). */
async function prepare(file: Blob): Promise<HTMLCanvasElement> {
  let pic: ImageBitmap;
  try { pic = await createImageBitmap(file); } catch { throw new NotAPicture(); }
  const long = Math.max(pic.width, pic.height), k = long > 2400 ? 2400 / long : pic.width < 700 ? Math.min(3, 1400 / pic.width, 2400 / long) : 1;
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(pic.width * k)); c.height = Math.max(1, Math.round(pic.height * k));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, c.width, c.height); pic.close();
  const img = g.getImageData(0, 0, c.width, c.height), d = img.data; let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] = d[i + 1] = d[i + 2] = Math.round(d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11);
  if (sum / (d.length / 4) < 110) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i];
  g.putImageData(img, 0, 0);
  return c;
}

/** The text, or an error: NotAPicture when the file can't be opened, anything else when the reader couldn't be loaded. */
export async function readPicture(file: Blob, signal: AbortSignal, onStep: (step: 'loading' | 'reading') => void): Promise<string> {
  const pic = await prepare(file);
  onStep('loading');
  const { createWorker } = (await import(/* @vite-ignore */ DIR + 'tesseract.esm.min.js') as { default: Lib }).default;
  signal.throwIfAborted();
  let stop = () => {};
  const stopped = new Promise<never>((_, no) => { stop = () => no(signal.reason ?? new Error('stopped')); });
  stopped.catch(() => {});
  signal.addEventListener('abort', stop);
  // A file that can't be fetched rejects through errorHandler only, so it has to end the wait too
  const worker = createWorker('eng', 1, {
    workerPath: DIR + 'worker.min.js', corePath: DIR + 'tesseract-core-simd-lstm.wasm.js', langPath: DIR.replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none',
    errorHandler: () => stop(),
  });
  worker.catch(() => {});
  try {
    const w = await Promise.race([worker, stopped]);
    onStep('reading');
    await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });   // 6: one block, so a label and its amount stay on one line
    return (await Promise.race([w.recognize(pic), stopped])).data.text;
  } finally {
    signal.removeEventListener('abort', stop);
    worker.then(w => w.terminate(), () => {});
  }
}
