// Runs in its own worker thread: reads text in a photo/scan with Tesseract (WASM).
// Fully offline; engine and German language data come from dist/runtime/ocr/.
// The WASM memory is released when the thread ends, so the caller always terminates it.
import {parentPort, workerData} from 'node:worker_threads';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';

// Phone photos are often stored sideways with an EXIF orientation tag (1-8).
// Tesseract turns the image upright when it gets that value.
function orientation(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  for (let at = 2; at + 4 < b.length && b[at] === 0xff;) {
    const marker = b[at + 1], size = b.readUInt16BE(at + 2);
    if (marker === 0xe1 && b.toString('ascii', at + 4, at + 8) === 'Exif') {
      const tiff = at + 10, big = b.toString('ascii', tiff, tiff + 2) === 'MM';
      const u16 = i => big ? b.readUInt16BE(i) : b.readUInt16LE(i), u32 = i => big ? b.readUInt32BE(i) : b.readUInt32LE(i);
      const ifd = tiff + u32(tiff + 4), count = u16(ifd);
      for (let i = 0; i < count; i++) {
        const entry = ifd + 2 + i * 12;
        if (u16(entry) === 0x0112) { const value = u16(entry + 8); return value >= 1 && value <= 8 ? value : 1; }
      }
      return 1;
    }
    if (marker === 0xda) return 1;
    at += 2 + size;
  }
  return 1;
}

const base = new URL('../dist/runtime/ocr/', import.meta.url);
const {maxChars} = workerData, bytes = Buffer.from(workerData.bytes);
let api;
try {
  const Core = createRequire(import.meta.url)(new URL('tesseract-core.cjs', base).pathname);
  const [wasmBinary, language] = await Promise.all([readFile(new URL('tesseract-core.wasm', base)), readFile(new URL('deu.traineddata.gz', base))]);
  const tess = await Core({wasmBinary, print:() => {}, printErr:() => {}});
  tess.FS.writeFile('/deu.traineddata', gunzipSync(language));
  api = new tess.TessBaseAPI();
  // 1 = LSTM engine, the only one in this build.
  if (api.Init('/', 'deu', 1)) throw Error('init');
  api.SetVariable('tessedit_pageseg_mode', '3');
  tess.FS.writeFile('/input', bytes);
  let turn = 1; try { turn = orientation(bytes); } catch { turn = 1; }
  if (api.SetImageFile(turn, 0) === 1) throw Error('image');
  const text = api.GetUTF8Text() ?? '';
  parentPort.postMessage({text:text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, maxChars)});
} catch {
  parentPort.postMessage({error:'unreadable'});
} finally {
  try { api?.End(); } catch { /* thread ends anyway */ }
}
