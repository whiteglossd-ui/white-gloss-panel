import {writeFileSync} from 'node:fs';
import {WEBSITE_BASELINE} from '../src/website-baseline.mjs';
import {packages,extras,websiteServicePrices} from '../src/catalog.mjs';
const document={...WEBSITE_BASELINE,catalog:{packages:packages.map(({id,name,priceCents,duration,scopeSummary})=>({id,name,priceCents,duration,scopeSummary})),extras:extras.map(({id,name,priceCents,requestable,retired})=>({id,name,priceCents,requestable:requestable!==false,retired:retired===true})),websiteServicePrices}};
writeFileSync(new URL('../docs/website-baseline.json',import.meta.url),JSON.stringify(document,null,2)+'\n');
console.log('docs/website-baseline.json geschrieben. Keine Verbindung, kein Server.');
