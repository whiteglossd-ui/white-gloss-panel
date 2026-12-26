import {COMPANY} from '../src/company.mjs';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync,rmSync,readdirSync} from 'node:fs';
rmSync('dist',{recursive:true,force:true});mkdirSync('dist/server',{recursive:true});mkdirSync('dist/client',{recursive:true});mkdirSync('dist/.openai',{recursive:true});
await import('./build-pdf.mjs');
await import('./build-runtime.mjs');
const company=readFileSync('src/company.mjs','utf8').replace(/export /g,'');
const websiteBaseline=readFileSync('src/website-baseline.mjs','utf8').replace(/export /g,'');
const catalogReference=readFileSync('src/catalog-reference.mjs','utf8').replace(/export /g,'');
const websiteCatalog=readFileSync('src/website-catalog.mjs','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');
const calendar=readFileSync('src/calendar.mjs','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');
const migration=readFileSync('src/migration.mjs','utf8').replace(/export /g,'');const assessment=readFileSync('src/assessment.mjs','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');const catalog=readFileSync('src/catalog.mjs','utf8').replace(/export /g,'');const handover=readFileSync('src/handover.mjs','utf8').replace(/export /g,'');const domain=readFileSync('src/domain.mjs','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');const websiteIntake=readFileSync('src/website-intake.mjs','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');const recordCompat=readFileSync('src/record-compat.mjs','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');const schema=readFileSync('src/schema.mjs','utf8').replace(/export /g,'');const customers=readFileSync('src/customers.mjs','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');const worker=readFileSync('src/worker.mjs','utf8').replace(/^import .*;\r?\n/gm,'');
const protokoll=readFileSync('src/protokoll.mjs','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');
const orderTrash=readFileSync('src/order-trash.mjs','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');
const orderBilling=readFileSync('src/order-billing.mjs','utf8').replace(/export /g,'');
writeFileSync('dist/server/index.js',company+'\n'+catalog+'\n'+websiteBaseline+'\n'+assessment+'\n'+handover+'\n'+protokoll+'\n'+orderBilling+'\n'+domain.replace(/^\{billedTotalCents,paidCents\};\r?\n/m,'')+'\n'+catalogReference+'\n'+websiteCatalog+'\n'+websiteIntake+'\n'+customers+'\n'+calendar+'\n'+schema+'\n'+migration+'\n'+orderTrash+'\n'+recordCompat+'\n'+worker);
// Every file in public/ belongs to the client (pages, scripts, styles, manifest and icons).
for(const f of readdirSync('public'))copyFileSync('public/'+f,'dist/client/'+f);
writeFileSync('dist/client/cockpit-brand.mjs','export const cockpitBrand=Object.freeze('+JSON.stringify({name:COMPANY.name})+');');
copyFileSync('node_modules/pdfjs-dist/build/pdf.mjs','dist/client/pdf.mjs');
copyFileSync('node_modules/pdfjs-dist/build/pdf.worker.mjs','dist/client/pdf.worker.mjs');
copyFileSync('src/catalog.mjs','dist/client/catalog.mjs');copyFileSync('src/domain.mjs','dist/client/domain.mjs');copyFileSync('src/assessment.mjs','dist/client/assessment.mjs');copyFileSync('src/handover.mjs','dist/client/handover.mjs');copyFileSync('src/protokoll.mjs','dist/client/protokoll.mjs');copyFileSync('src/anfrage-angaben.mjs','dist/client/anfrage-angaben.mjs');
copyFileSync('src/order-billing.mjs','dist/client/order-billing.mjs');
// Etappe 2E-4: Oberfläche „Webseite & Preise“ nur für den Browser (Seite /webseite-preise). Das Server-Bündel bleibt ohne Datenkern.
copyFileSync('src/datenkern-ui.mjs','dist/client/datenkern-ui.mjs');
copyFileSync('src/datenkern-ui.css','dist/client/datenkern-ui.css');
// Geteilte Arbeitsliste: Server (Zähler) und Client (Übersicht) rechnen mit derselben Funktion.
copyFileSync('src/action-center.mjs','dist/client/action-center.mjs');
copyFileSync('src/ki-assistent-actions.mjs','dist/client/ki-assistent-actions.js');
copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');console.log('Build abgeschlossen. Kein Server gestartet.');
