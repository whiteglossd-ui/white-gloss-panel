// Runs in its own worker thread: PDF parsing must neither block the panel nor
// leak the rendering stubs below into the main process. Only text is returned.
import {parentPort, workerData} from 'node:worker_threads';

// Text extraction never renders. pdf.js only needs these names to exist.
for (const name of ['DOMMatrix', 'ImageData', 'Path2D']) globalThis[name] ??= class {};
const base = new URL('../dist/runtime/pdfjs/', import.meta.url);
const pdfjs = await import(new URL('pdf.mjs', base).href);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', base).href;

const {bytes, maxChars, maxPages} = workerData;
const task = pdfjs.getDocument({data:bytes, isEvalSupported:false, disableFontFace:true, useSystemFonts:false, verbosity:0, stopAtErrors:false});
try {
  const doc = await task.promise;
  let text = '';
  for (let number = 1; number <= Math.min(doc.numPages, maxPages) && text.length < maxChars; number++) {
    const page = await doc.getPage(number);
    const content = await page.getTextContent();
    text += content.items.map(item => (item.str ?? '') + (item.hasEOL ? '\n' : ' ')).join('') + '\n';
    page.cleanup();
  }
  parentPort.postMessage({text:text.replace(/[ \t]+/g, ' ').slice(0, maxChars)});
} catch {
  parentPort.postMessage({error:'unreadable'});
} finally {
  await task.destroy();
}
