// Runs in its own worker thread: PDF parsing must neither block the panel nor
// leak the rendering stubs below into the main process. Only text is returned.
import {parentPort, workerData} from 'node:worker_threads';

// Text extraction never renders. pdf.js only needs these names to exist.
for (const name of ['DOMMatrix', 'ImageData', 'Path2D']) globalThis[name] ??= class {};
const base = new URL('../dist/runtime/pdfjs/', import.meta.url);
const pdfjs = await import(new URL('pdf.mjs', base).href);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', base).href;

const {bytes, maxChars, maxPages, invoice} = workerData;
const task = pdfjs.getDocument({data:bytes, isEvalSupported:false, disableFontFace:true, useSystemFonts:false, verbosity:0, stopAtErrors:false});
try {
  const doc = await task.promise;
  const attachments=invoice?Object.entries(await doc.getAttachments()??{}).filter(([key,item])=>[key,item.filename].some(name=>/^(?:factur-x|zugferd-invoice|xrechnung)\.xml$/i.test(name??''))&&item.content?.byteLength<=512*1024).slice(0,2).map(([,item])=>item.content):[];
  let text = '';
  let fullyReadable=doc.numPages<=maxPages;
  for (let number = 1; number <= Math.min(doc.numPages, maxPages) && text.length < maxChars; number++) {
    const page = await doc.getPage(number);
    const content = await page.getTextContent();
    const line=content.items.map(item => (item.str ?? '') + (item.hasEOL ? '\n' : ' ')).join('');
    if(invoice&&line.trim().length<80)fullyReadable=false;
    text += line + '\n';
    page.cleanup();
  }
  parentPort.postMessage({text:text.replace(/[ \t]+/g, ' ').slice(0, maxChars),...(invoice?{attachments,fullyReadable:fullyReadable&&text.length<maxChars}:{})});
} catch {
  parentPort.postMessage({error:'unreadable'});
} finally {
  await task.destroy();
}
