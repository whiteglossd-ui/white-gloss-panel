// Tesseract (WASM) with German language data from dist/runtime/ocr/. Offline only.
// Used inside worker threads; the WASM memory is released when the thread ends.
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';

const base = new URL('../dist/runtime/ocr/', import.meta.url);
export const tidy = text => String(text ?? '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

export async function createOcr() {
  const Core = createRequire(import.meta.url)(new URL('tesseract-core.cjs', base).pathname);
  const [wasmBinary, language] = await Promise.all([readFile(new URL('tesseract-core.wasm', base)), readFile(new URL('deu.traineddata.gz', base))]);
  const tess = await Core({wasmBinary, print:() => {}, printErr:() => {}});
  tess.FS.writeFile('/deu.traineddata', gunzipSync(language));
  const api = new tess.TessBaseAPI();
  // 1 = LSTM engine, the only one in this build.
  if (api.Init('/', 'deu', 1)) throw Error('init');
  api.SetVariable('tessedit_pageseg_mode', '3');
  return {
    // bytes: JPEG/PNG/WebP/PNM file; turn: EXIF orientation 1-8.
    read(bytes, turn = 1) {
      tess.FS.writeFile('/input', bytes);
      try {
        if (api.SetImageFile(turn, 0) === 1) throw Error('image');
        return tidy(api.GetUTF8Text());
      } finally { api.Clear(); tess.FS.unlink('/input'); }
    },
    end() { try { api.End(); } catch { /* thread ends anyway */ } }
  };
}
