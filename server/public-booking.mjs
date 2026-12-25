import {publicWebsiteSnapshot} from '../src/website-catalog.mjs';
import {industryTerms} from '../src/company.mjs';
import {packageMinutes,websiteServicePrices} from '../src/catalog.mjs';
import {readServicePrices,settings} from '../src/worker.mjs';

/** Einziger Buchungsweg ist der Konfigurator der Webseite (Lars, 25.12.2026). Alte Links auf /book führen dorthin. */
export const KONFIGURATOR='https://white-gloss.de/konfigurator';
export function formerBooking(request){
  const {pathname}=new URL(request.url);
  if(pathname==='/book'&&['GET','HEAD'].includes(request.method))return new Response(null,{status:302,headers:{Location:KONFIGURATOR,'Cache-Control':'no-store'}});
  return Response.json({error:'Anfragen laufen jetzt über den Konfigurator: '+KONFIGURATOR},{status:410,headers:{'Cache-Control':'no-store'}});
}

/** Leistungen mit geltenden Preisen, für die Bildanalyse der Assistenz. */
export async function bookingCatalog(env){
  const snapshot=await publicWebsiteSnapshot(env),config=await settings(env),{prices}=await readServicePrices(env);
  const profile=config.miraSkills?.profile??'automotive',brand=snapshot.settings;
  // Texte kommen aus der übertragenen Katalogfassung. Deren Preise sind eingefroren, deshalb gilt für feste Leistungen der aktuelle Preis.
  const services=snapshot.services.map(s=>({id:s.id,name:s.name,summary:s.summary,price:prices[s.catalogId]??websiteServicePrices[s.catalogId]??s.priceCents,from:s.priceFrom,
    duration:s.duration,minutes:packageMinutes[s.catalogId]??null,addons:s.addons??[]}));
  return {brand:{name:brand.name,logo:brand.logo,color:brand.brandColor,website:brand.website,privacy:brand.privacyPath,imprint:brand.imprintPath},
    profile,terms:industryTerms(profile),services};
}
