import {build} from 'esbuild';
import {mkdir,copyFile} from 'node:fs/promises';

await mkdir('dist/runtime',{recursive:true});
await build({
  absWorkingDir:process.cwd(),
  entryPoints:{live:'./scripts/runtime-live.mjs',mailbox:'./scripts/runtime-mailbox.mjs',push:'./scripts/runtime-push.mjs',exceljs:'./scripts/runtime-exceljs.mjs',xml:'./scripts/runtime-xml.mjs','ai-images':'./scripts/runtime-ai-images.mjs'},
  outdir:'dist/runtime',outExtension:{'.js':'.mjs'},tsconfigRaw:{},bundle:true,
  platform:'node',target:'node22',format:'esm',minify:true,legalComments:'linked',
  // unzipper lädt den S3-Zugriff nur bei Bedarf. Das Panel nutzt ihn nicht.
  external:['@aws-sdk/client-s3'],
  banner:{js:"import {createRequire as __wgCreateRequire} from 'node:module';const require=__wgCreateRequire(import.meta.url);"}
});
await build({entryPoints:['node_modules/jszip/dist/jszip.min.js'],outfile:'dist/client/preview-zip.js',platform:'browser',format:'esm',bundle:true,minify:true,legalComments:'inline'});
await build({entryPoints:['./scripts/runtime-girocode.mjs'],outfile:'dist/client/girocode-renderer.js',platform:'browser',format:'esm',bundle:true,minify:true,legalComments:'inline'});
// pdf.js stays unbundled: its fake worker imports pdf.worker.mjs next to it. Used only for PDF text in the cloud search.
await mkdir('dist/runtime/pdfjs',{recursive:true});
for(const name of ['pdf.mjs','pdf.worker.mjs'])await copyFile('node_modules/pdfjs-dist/legacy/build/'+name,'dist/runtime/pdfjs/'+name);
// Tesseract (WASM) reads text in photos/scans for the cloud search. Fully offline:
// engine and German language data ship with the release, nothing is downloaded at runtime.
await mkdir('dist/runtime/ocr',{recursive:true});
await copyFile('node_modules/tesseract.js-core/tesseract-core-simd-lstm.js','dist/runtime/ocr/tesseract-core.cjs');
await copyFile('node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm','dist/runtime/ocr/tesseract-core.wasm');
await copyFile('node_modules/@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz','dist/runtime/ocr/deu.traineddata.gz');
await copyFile('node_modules/@jsquash/webp/codec/dec/webp_dec.wasm','dist/runtime/ai-webp.wasm');
console.log('Laufzeitbibliotheken paketiert. Kein Server gestartet.');
