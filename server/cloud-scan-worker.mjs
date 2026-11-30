// Runs in its own worker thread: reads text in scanned PDFs (pages that are only a picture).
// pdf.js decodes the page images (JPEG, CCITT, JBIG2, Flate) without rendering; Tesseract reads them.
// Text is sent page by page, so a timeout still keeps the pages read so far.
import {parentPort, workerData} from 'node:worker_threads';
import {createOcr} from './ocr-engine.mjs';

for (const name of ['DOMMatrix', 'ImageData', 'Path2D']) globalThis[name] ??= class {};
const base = new URL('../dist/runtime/pdfjs/', import.meta.url);
const pdfjs = await import(new URL('pdf.mjs', base).href);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', base).href;
const {OPS} = pdfjs;

const {maxPages, maxPixels, minPixels} = workerData;
// Decoded pdf.js image → PNM file that Tesseract reads directly.
function pnm(image) {
  const {width:w, height:h, kind, data} = image;
  if (!data || !w || !h || w * h > maxPixels || w * h < minPixels) return null;
  if (kind === 1) {
    // 1 bit per pixel, rows padded to whole bytes. pdf.js: 1 = white, PBM: 1 = black.
    const row = Math.ceil(w / 8), bits = Buffer.from(data.buffer, data.byteOffset, row * h);
    for (let i = 0; i < bits.length; i++) bits[i] = ~bits[i] & 0xff;
    return Buffer.concat([Buffer.from(`P4\n${w} ${h}\n`), bits]);
  }
  if (kind === 2) return Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), Buffer.from(data.buffer, data.byteOffset, w * h * 3)]);
  if (kind === 3) {
    const rgb = Buffer.allocUnsafe(w * h * 3);
    for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) { rgb[j] = data[i]; rgb[j + 1] = data[i + 1]; rgb[j + 2] = data[i + 2]; }
    return Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), rgb]);
  }
  return null;
}
const object = (page, id) => new Promise(resolve => (id.startsWith('g_') ? page.commonObjs : page.objs).get(id, resolve));

const task = pdfjs.getDocument({data:workerData.bytes, isEvalSupported:false, disableFontFace:true, useSystemFonts:false,
  verbosity:0, stopAtErrors:false, isOffscreenCanvasSupported:false, isImageDecoderSupported:false,
  // Oversized pictures are skipped before decoding, so a tiny but huge-pixel scan cannot exhaust memory.
  maxImageSize:maxPixels});
let ocr;
try {
  const doc = await task.promise;
  ocr = await createOcr();
  for (let number = 1; number <= Math.min(doc.numPages, maxPages); number++) {
    const page = await doc.getPage(number);
    const ops = await page.getOperatorList();
    // The largest picture on the page is the scan; small ones are logos or stamps.
    let best = null;
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      const image = fn === OPS.paintImageXObject ? await object(page, ops.argsArray[i][0]) : fn === OPS.paintInlineImageXObject ? ops.argsArray[i][0] : null;
      if (image?.width && (!best || image.width * image.height > best.width * best.height)) best = image;
    }
    const file = best && pnm(best);
    parentPort.postMessage({page:number, text:file ? ocr.read(file) : ''});
    page.cleanup();
  }
  parentPort.postMessage({done:true});
} catch {
  parentPort.postMessage({error:'unreadable'});
} finally {
  ocr?.end();
  await task.destroy();
}
