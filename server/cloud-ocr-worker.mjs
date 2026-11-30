// Runs in its own worker thread: reads text in a photo/scan with Tesseract (WASM).
// Fully offline (see ocr-engine.mjs). The caller always terminates the thread.
import {parentPort, workerData} from 'node:worker_threads';
import {createOcr} from './ocr-engine.mjs';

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

const {maxChars} = workerData, bytes = Buffer.from(workerData.bytes);
let ocr;
try {
  ocr = await createOcr();
  let turn = 1; try { turn = orientation(bytes); } catch { turn = 1; }
  parentPort.postMessage({text:ocr.read(bytes, turn).slice(0, maxChars)});
} catch {
  parentPort.postMessage({error:'unreadable'});
} finally {
  ocr?.end();
}
