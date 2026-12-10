import {createHash} from 'node:crypto';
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
const orderTrash=readFileSync('src/order-trash.mjs','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');
const orderBilling=readFileSync('src/order-billing.mjs','utf8').replace(/export /g,'');
writeFileSync('dist/server/index.js',company+'\n'+catalog+'\n'+websiteBaseline+'\n'+assessment+'\n'+handover+'\n'+orderBilling+'\n'+domain.replace(/^\{billedTotalCents,paidCents\};\r?\n/m,'')+'\n'+catalogReference+'\n'+websiteCatalog+'\n'+websiteIntake+'\n'+customers+'\n'+calendar+'\n'+schema+'\n'+migration+'\n'+orderTrash+'\n'+recordCompat+'\n'+worker);
// Every file in public/ belongs to the client (pages, scripts, styles, manifest and icons).
for(const f of readdirSync('public'))copyFileSync('public/'+f,'dist/client/'+f);
writeFileSync('dist/client/cockpit-brand.mjs','export const cockpitBrand=Object.freeze('+JSON.stringify({name:COMPANY.name})+');');
copyFileSync('node_modules/pdfjs-dist/build/pdf.mjs','dist/client/pdf.mjs');
copyFileSync('node_modules/pdfjs-dist/build/pdf.worker.mjs','dist/client/pdf.worker.mjs');
copyFileSync('src/catalog.mjs','dist/client/catalog.mjs');copyFileSync('src/assessment.mjs','dist/client/assessment.mjs');copyFileSync('src/handover.mjs','dist/client/handover.mjs');
copyFileSync('src/order-billing.mjs','dist/client/order-billing.mjs');
copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');console.log('Build abgeschlossen. Kein Server gestartet.');

// A changed client file publishes a byte-different worker and a new offline shell.
const clientHash=createHash('sha256');
for(const name of readdirSync('dist/client').sort()){
  clientHash.update(name+'\0').update(readFileSync('dist/client/'+name));
}
const workerPath='dist/client/sw.js';
writeFileSync(workerPath,readFileSync(workerPath,'utf8').replace('wg-vor-ort-v10','wg-vor-ort-'+clientHash.digest('hex').slice(0,20)));
