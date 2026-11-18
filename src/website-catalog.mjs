import {COMPANY} from './company.mjs';
import {extras, packages, websiteServicePrices} from './catalog.mjs';

const STATUSES = ['active', 'inactive', 'archived'];
const PAGE_STATUSES = ['draft', 'published', 'hidden'];
function fail(message){throw Object.assign(new Error(message), {status: 400});}
function need(ok, message){if(!ok)fail(message);}
function clip(value, max, label, {required = false} = {}){
  need(typeof value === 'string', `${label} fehlt.`);
  const text = value.trim();
  need(!required || text.length > 0, `${label} ist ein Pflichtfeld.`);
  need(text.length <= max, `${label} ist zu lang.`);
  return text;
}
function lines(value, maxItems, maxLength, label){
  need(Array.isArray(value), `${label} sind ungültig.`);
  need(value.length <= maxItems, `${label} sind zu viele.`);
  return value.map((item, index) => clip(item, maxLength, `${label} ${index + 1}`)).filter(Boolean);
}
function cents(value, label, {allowNull = false} = {}){
  if(allowNull && (value === null || value === ''))return null;
  need(Number.isSafeInteger(value) && value >= 0 && value <= 10000000, `${label} muss zwischen 0 und 100.000 Euro in ganzen Cent liegen.`);
  return value;
}
function slug(value, label){
  const text = clip(value, 80, label, {required: true}).toLowerCase();
  need(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(text), `${label} darf nur Kleinbuchstaben, Zahlen und Bindestriche enthalten.`);
  return text;
}
function unique(items, key, label){
  const seen = new Set();
  for(const item of items){
    need(!seen.has(item[key]), `${label} „${item[key]}“ ist doppelt.`);
    seen.add(item[key]);
  }
}

function serviceFromCatalog(item, index, kind){
  const summary = item.scopeSummary ?? item.hint ?? '';
  const status = item.retired ? 'archived' : item.requestable === false ? 'inactive' : 'active';
  return {
    id: item.id,
    name: item.name,
    shortTitle: item.name,
    summary,
    description: summary,
    priceCents: item.priceCents,
    internalCents: null,
    vehicleCategory: 'alle',
    scope: summary,
    steps: [...(item.items ?? [])],
    extras: [],
    duration: item.duration ?? '',
    image: '',
    gallery: [],
    icon: '',
    sort: index,
    category: kind === 'package' ? 'Paket' : 'Zusatzleistung',
    status,
    featured: item.id === 'premium',
    pageId: kind === 'package' ? item.id : '',
    href: kind === 'package' ? `/leistungen/${item.id}` : '/leistungen',
    slug: item.id,
    seoTitle: item.name,
    seoDescription: summary.slice(0, 160),
    socialImage: '',
    cta: 'Unverbindlich anfragen',
  };
}
function pageFromPackage(item){
  return {
    id: item.id,
    serviceId: item.id,
    title: item.name,
    headline: item.name,
    subheadline: item.scopeSummary ?? '',
    intro: item.scopeSummary ?? '',
    description: (item.items ?? []).join('\n'),
    benefits: [],
    steps: [...(item.items ?? [])],
    showPrices: true,
    faqs: [],
    images: [],
    beforeAfter: [],
    reviews: [],
    cta: 'Unverbindlich anfragen',
    showForm: true,
    seoTitle: item.name,
    seoDescription: (item.scopeSummary ?? '').slice(0, 160),
    slug: item.id,
    links: [`/leistungen/${item.id}`],
    socialImage: '',
    status: 'published',
  };
}

export function seedWebsiteDocument(){
  return {
    services: [
      ...packages.map((item, index) => serviceFromCatalog(item, index, 'package')),
      ...extras.map((item, index) => serviceFromCatalog(item, packages.length + index, 'extra')),
    ],
    pages: packages.map(pageFromPackage),
    card: {
      name: COMPANY.name,
      logo: '',
      image: '',
      phone: COMPANY.phone,
      email: COMPANY.email,
      street: COMPANY.street,
      city: COMPANY.city,
      country: COMPANY.country,
      website: COMPANY.website,
      hours: '',
      instagram: '',
      facebook: '',
      whatsapp: COMPANY.whatsapp,
      description: '',
      cta: 'Unverbindlich anfragen',
      imprint: '/impressum',
      privacy: '/datenschutz',
    },
    settings: {
      contactPhone: COMPANY.phone,
      contactEmail: COMPANY.email,
      address: `${COMPANY.street}, ${COMPANY.city}`,
      hours: '',
      instagram: '',
      facebook: '',
      navigationNote: '',
    },
  };
}

function faq(item, index){
  need(item && typeof item === 'object' && !Array.isArray(item), `FAQ ${index + 1} ist ungültig.`);
  return {question: clip(item.question ?? '', 180, `FAQ-Frage ${index + 1}`, {required: true}), answer: clip(item.answer ?? '', 1200, `FAQ-Antwort ${index + 1}`, {required: true})};
}
function pair(item, index, label){
  need(item && typeof item === 'object' && !Array.isArray(item), `${label} ${index + 1} ist ungültig.`);
  return {before: clip(item.before ?? '', 400, `${label} vorher`), after: clip(item.after ?? '', 400, `${label} nachher`), caption: clip(item.caption ?? '', 180, `${label} Bildtext`)};
}
function review(item, index){
  need(item && typeof item === 'object' && !Array.isArray(item), `Bewertung ${index + 1} ist ungültig.`);
  return {quote: clip(item.quote ?? '', 600, `Bewertung ${index + 1}`, {required: true}), name: clip(item.name ?? '', 120, `Name zur Bewertung ${index + 1}`)};
}

function service(item, index){
  need(item && typeof item === 'object' && !Array.isArray(item), `Leistung ${index + 1} ist ungültig.`);
  const id = slug(String(item.id ?? item.slug ?? ''), `Kennung der Leistung ${index + 1}`);
  const status = item.status;
  need(STATUSES.includes(status), `Status der Leistung ${item.name ?? id} ist ungültig.`);
  return {
    id,
    name: clip(item.name ?? '', 120, 'Name der Leistung', {required: true}),
    shortTitle: clip(item.shortTitle ?? '', 120, 'Kurztitel'),
    summary: clip(item.summary ?? '', 400, 'Kurze Beschreibung'),
    description: clip(item.description ?? '', 4000, 'Ausführliche Beschreibung'),
    priceCents: cents(item.priceCents, 'Preis'),
    internalCents: cents(item.internalCents, 'Interner Preis', {allowNull: true}),
    vehicleCategory: clip(item.vehicleCategory ?? 'alle', 80, 'Fahrzeugkategorie'),
    scope: clip(item.scope ?? '', 1200, 'Leistungsumfang'),
    steps: lines(item.steps ?? [], 40, 240, 'Arbeitsschritte'),
    extras: lines(item.extras ?? [], 40, 160, 'Zusatzleistungen'),
    duration: clip(item.duration ?? '', 80, 'Dauer'),
    image: clip(item.image ?? '', 400, 'Vorschaubild'),
    gallery: lines(item.gallery ?? [], 24, 400, 'Galerie'),
    icon: clip(item.icon ?? '', 80, 'Icon'),
    sort: needSort(item.sort),
    category: clip(item.category ?? '', 80, 'Kategorie'),
    status,
    featured: item.featured === true,
    pageId: clip(item.pageId ?? '', 80, 'Landingpage'),
    href: clip(item.href ?? '', 200, 'Interne Verlinkung'),
    slug: slug(String(item.slug ?? id), 'URL der Leistung'),
    seoTitle: clip(item.seoTitle ?? '', 180, 'SEO-Titel'),
    seoDescription: clip(item.seoDescription ?? '', 320, 'Meta-Beschreibung'),
    socialImage: clip(item.socialImage ?? '', 400, 'Social-Media-Bild'),
    cta: clip(item.cta ?? '', 80, 'Handlungsaufforderung'),
  };
}
function needSort(value){
  need(Number.isSafeInteger(value) && value >= 0 && value <= 10000, 'Sortierung muss eine ganze Zahl ab 0 sein.');
  return value;
}
function page(item, index){
  need(item && typeof item === 'object' && !Array.isArray(item), `Landingpage ${index + 1} ist ungültig.`);
  const id = slug(String(item.id ?? item.slug ?? ''), `Kennung der Landingpage ${index + 1}`);
  need(PAGE_STATUSES.includes(item.status), `Sichtbarkeit der Landingpage ${item.title ?? id} ist ungültig.`);
  need(Array.isArray(item.faqs) && item.faqs.length <= 30, 'Es sind zu viele FAQs.');
  need(Array.isArray(item.beforeAfter) && item.beforeAfter.length <= 12, 'Es sind zu viele Vorher-Nachher-Bilder.');
  need(Array.isArray(item.reviews) && item.reviews.length <= 12, 'Es sind zu viele Bewertungen.');
  return {
    id,
    serviceId: clip(item.serviceId ?? '', 80, 'Zugehörige Leistung'),
    title: clip(item.title ?? '', 160, 'Seitentitel', {required: true}),
    headline: clip(item.headline ?? '', 180, 'Überschrift'),
    subheadline: clip(item.subheadline ?? '', 240, 'Unterüberschrift'),
    intro: clip(item.intro ?? '', 1200, 'Einleitung'),
    description: clip(item.description ?? '', 6000, 'Leistungsbeschreibung'),
    benefits: lines(item.benefits ?? [], 20, 240, 'Vorteile'),
    steps: lines(item.steps ?? [], 20, 240, 'Ablauf'),
    showPrices: item.showPrices !== false,
    faqs: item.faqs.map(faq),
    images: lines(item.images ?? [], 24, 400, 'Bilder'),
    beforeAfter: item.beforeAfter.map(pair),
    reviews: item.reviews.map(review),
    cta: clip(item.cta ?? '', 80, 'Handlungsaufforderung der Seite'),
    showForm: item.showForm !== false,
    seoTitle: clip(item.seoTitle ?? '', 180, 'SEO-Titel der Seite'),
    seoDescription: clip(item.seoDescription ?? '', 320, 'Meta-Beschreibung der Seite'),
    slug: slug(String(item.slug ?? id), 'URL der Landingpage'),
    links: lines(item.links ?? [], 20, 200, 'Interne Links'),
    socialImage: clip(item.socialImage ?? '', 400, 'Social-Media-Bild der Seite'),
    status: item.status,
  };
}
function card(item){
  need(item && typeof item === 'object' && !Array.isArray(item), 'Visitenkarte fehlt.');
  return {
    name: clip(item.name ?? '', 160, 'Name auf der Visitenkarte', {required: true}),
    logo: clip(item.logo ?? '', 400, 'Logo'),
    image: clip(item.image ?? '', 400, 'Profilbild'),
    phone: clip(item.phone ?? '', 40, 'Telefon'),
    email: clip(item.email ?? '', 180, 'E-Mail'),
    street: clip(item.street ?? '', 180, 'Straße'),
    city: clip(item.city ?? '', 120, 'Ort'),
    country: clip(item.country ?? '', 80, 'Land'),
    website: clip(item.website ?? '', 200, 'Website'),
    hours: clip(item.hours ?? '', 400, 'Öffnungszeiten'),
    instagram: clip(item.instagram ?? '', 200, 'Instagram'),
    facebook: clip(item.facebook ?? '', 200, 'Facebook'),
    whatsapp: clip(item.whatsapp ?? '', 40, 'WhatsApp'),
    description: clip(item.description ?? '', 1200, 'Beschreibung der Visitenkarte'),
    cta: clip(item.cta ?? '', 80, 'Handlungsaufforderung der Visitenkarte'),
    imprint: clip(item.imprint ?? '', 200, 'Impressum'),
    privacy: clip(item.privacy ?? '', 200, 'Datenschutz'),
  };
}
function settings(item){
  need(item && typeof item === 'object' && !Array.isArray(item), 'Website-Einstellungen fehlen.');
  return {
    contactPhone: clip(item.contactPhone ?? '', 40, 'Kontakttelefon'),
    contactEmail: clip(item.contactEmail ?? '', 180, 'Kontakt-E-Mail'),
    address: clip(item.address ?? '', 240, 'Adresse'),
    hours: clip(item.hours ?? '', 400, 'Öffnungszeiten der Website'),
    instagram: clip(item.instagram ?? '', 200, 'Instagram der Website'),
    facebook: clip(item.facebook ?? '', 200, 'Facebook der Website'),
    navigationNote: clip(item.navigationNote ?? '', 400, 'Hinweis zur Navigation'),
  };
}

export function normalizeWebsiteDocument(input){
  need(input && typeof input === 'object' && !Array.isArray(input), 'Website-Inhalt fehlt.');
  need(Array.isArray(input.services) && input.services.length > 0 && input.services.length <= 80, 'Es braucht mindestens eine und höchstens 80 Leistungen.');
  need(Array.isArray(input.pages) && input.pages.length <= 80, 'Es sind zu viele Landingpages.');
  const document = {
    services: input.services.map(service),
    pages: input.pages.map(page),
    card: card(input.card),
    settings: settings(input.settings),
  };
  unique(document.services, 'id', 'Leistungskennung');
  unique(document.services, 'slug', 'Leistungs-URL');
  unique(document.pages, 'id', 'Seitenkennung');
  unique(document.pages, 'slug', 'Seiten-URL');
  for(const item of document.services)if(item.pageId)need(document.pages.some(entry => entry.id === item.pageId), `Landingpage „${item.pageId}“ gibt es nicht.`);
  for(const item of document.pages)if(item.serviceId)need(document.services.some(entry => entry.id === item.serviceId), `Leistung „${item.serviceId}“ gibt es für die Seite nicht.`);
  return document;
}

function visibleService(item){
  const {internalCents: _internal, ...rest} = item;
  return rest;
}
export function publicWebsiteDocument(document){
  const source = normalizeWebsiteDocument(document);
  return {
    services: source.services.filter(item => item.status === 'active').map(visibleService).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'de')),
    pages: source.pages.filter(item => item.status === 'published'),
    card: source.card,
    settings: source.settings,
  };
}

export function duplicateWebsiteService(document, serviceId){
  const source = normalizeWebsiteDocument(document);
  const item = source.services.find(entry => entry.id === serviceId);
  need(item, 'Leistung wurde nicht gefunden.');
  let slugText = `kopie-${item.slug}`.slice(0, 80);
  let n = 2;
  while(source.services.some(entry => entry.id === slugText || entry.slug === slugText)){
    slugText = `kopie-${n}-${item.slug}`.slice(0, 80);
    n += 1;
  }
  source.services.push({...structuredClone(item), id: slugText, slug: slugText, name: `Kopie: ${item.name}`.slice(0, 120), status: 'inactive', featured: false, sort: item.sort + 1});
  return source;
}
export function removeWebsiteService(document, serviceId){
  const source = normalizeWebsiteDocument(document);
  need(source.services.some(entry => entry.id === serviceId), 'Leistung wurde nicht gefunden.');
  need(source.services.length > 1, 'Die letzte Leistung kann nicht gelöscht werden.');
  source.services = source.services.filter(entry => entry.id !== serviceId);
  for(const pageItem of source.pages)if(pageItem.serviceId === serviceId)pageItem.serviceId = '';
  return source;
}

function draftFrom(current, input){
  return input.document ? normalizeWebsiteDocument(input.document) : current.draft;
}
export function nextWebsiteDocument(current, input){
  need(input && typeof input === 'object', 'Aktion fehlt.');
  if(input.action === 'save')return {draft: draftFrom(current, input), published: current.published, publish: false};
  if(input.action === 'publish'){
    const draft = draftFrom(current, input);
    return {draft, published: structuredClone(draft), publish: true};
  }
  if(input.action === 'discard')return {draft: structuredClone(current.published), published: current.published, publish: false};
  if(input.action === 'restore'){
    const item = current.history.find(entry => entry.version === input.historyVersion);
    need(item, 'Diese Fassung gibt es nicht.');
    return {draft: normalizeWebsiteDocument(item.published), published: current.published, publish: false};
  }
  if(input.action === 'duplicate')return {draft: duplicateWebsiteService(draftFrom(current, input), input.serviceId), published: current.published, publish: false};
  if(input.action === 'remove'){
    need(input.confirm === input.serviceId, 'Zum Löschen muss die Leistung ausdrücklich bestätigt werden.');
    return {draft: removeWebsiteService(draftFrom(current, input), input.serviceId), published: current.published, publish: false};
  }
  fail('Unbekannte Website-Aktion.');
}

export function operationalPriceOverrides(published, existing = {}){
  const next = {...existing};
  for(const service of published.services){
    if(!Object.hasOwn(websiteServicePrices, service.id) || service.status !== 'active')continue;
    if(service.priceCents === websiteServicePrices[service.id])delete next[service.id];
    else next[service.id] = service.priceCents;
  }
  return next;
}
