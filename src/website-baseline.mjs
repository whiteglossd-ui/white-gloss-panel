// Read-only baseline taken before the panel became the website editor.
// Live Postgres tables cms_items, cms_revisions and cms_media are not in this
// workspace. This object is the published source stand: site.ts on
// 2026-11-18 plus the panel catalog checked on 2026-11-15.
export const WEBSITE_BASELINE={
  exportedAt:'2026-11-18',
  note:'Lesender Auszug. cms_items, cms_revisions und cms_media waren hier nicht erreichbar. Die Ersteinrichtung nutzt den veröffentlichten Quellstand und src/catalog.mjs. Bestehende Aufträge bleiben unberührt.',
  sources:{website:'White-Gloss/glanz-buchung-meister src/data/site.ts',panelCatalog:'src/catalog.mjs',panelPrices:'service_prices default {}'},
  contact:{
    name:'White Gloss',legalName:'White-Gloss Detailing',owner:'Lars Hägele',phone:'0152 33540284',email:'info@white-gloss.de',street:'Arnistal 27',postalCode:'72160',city:'Horb am Neckar',serviceLocation:'Loßburg',country:'Deutschland',website:'https://white-gloss.de',hoursLabel:'Mo–Fr 09:00–17:00 Uhr',whatsapp:'https://api.whatsapp.com/send?phone=4915233540284',instagram:'https://www.instagram.com/white_gloss.detailing',facebook:'',logo:'',profileImage:'/media/hero.webp',description:'Fahrzeugaufbereitung in Horb am Neckar.',ctaText:'Unverbindlich anfragen',imprintPath:'/impressum',privacyPath:'/datenschutz',seoTitle:'White Gloss · Fahrzeugaufbereitung in Horb am Neckar',metaDescription:'Fahrzeugaufbereitung in Horb am Neckar.',socialImage:'/media/hero.webp'
  },
  pages:[
    {slug:'fahrzeugaufbereitung',nav:'Fahrzeugaufbereitung',title:'Fahrzeugaufbereitung in Horb am Neckar',metaTitle:'Autoaufbereitung: Leistungen in Horb | White Gloss',teaser:'Handwäsche, Innenraumreinigung und Lackpflege passend zu Ihrem Fahrzeug.',image:'/media/hero.webp',linkedCatalogId:'basis'},
    {slug:'innenraumreinigung',nav:'Innenraumreinigung',title:'Innenraumreinigung & Fahrzeuginnenpflege in Horb',metaTitle:'Innenraumreinigung Auto Horb | White Gloss',teaser:'Basisreinigung des Innenraums; textile Tiefenreinigung im Paket White-Gloss Signature.',image:'/media/leder.webp',linkedCatalogId:null},
    {slug:'lackkorrektur',nav:'Lackkorrektur',title:'Lackkorrektur & Politur in Horb am Neckar',metaTitle:'Lackkorrektur & Auto polieren in Horb | White Gloss',teaser:'Lackpolitur zur Reduzierung feiner Kratzer und für gleichmäßigen Glanz.',image:'/media/lack.webp',linkedCatalogId:'premium'},
    {slug:'keramikversiegelung',nav:'Keramikversiegelung',title:'Keramikversiegelung & Langzeitschutz in Horb',metaTitle:'Keramikversiegelung Auto Horb | White Gloss',teaser:'Lackkorrektur und anschließende Keramikversiegelung.',image:'/media/keramik.webp',linkedCatalogId:'keramik'},
    {slug:'lederpflege',nav:'Lederpflege',title:'Lederpflege & Lederreinigung im Auto in Horb',metaTitle:'Auto-Lederpflege Horb am Neckar | White Gloss',teaser:'Gründliche Reinigung und materialgerechte Pflege für Autoleder.',image:'/media/leder.webp',linkedCatalogId:'leder'},
    {slug:'smart-repair',nav:'Dellenentfernung',title:'Dellenentfernung & Smart Repair',metaTitle:'Dellenentfernung & Hagelschaden Horb | White Gloss',teaser:'Lackschadenfreie Dellenentfernung, sofern technisch möglich.',image:'/media/dellen.webp',linkedCatalogId:null},
    {slug:'leasingrueckgabe',nav:'Leasingaufbereitung',title:'Aufbereitung vor der Leasingrückgabe in Horb',metaTitle:'Leasingrückgabe-Aufbereitung Horb | White Gloss',teaser:'Gezielte Aufbereitung vor der Leasingrückgabe.',image:'/media/hero.webp',linkedCatalogId:null},
    {slug:'lederreparatur',nav:'Lederreparatur',title:'Lederreparatur im Auto',metaTitle:'Lederreparatur Horb: Brandloch & Riss | White Gloss',teaser:'Reparatur von Brandlöchern und Rissen nach Materialprüfung.',image:'/media/leder.webp',linkedCatalogId:'leder-repair'},
    {slug:'geruchsneutralisation',nav:'Geruchsbehandlung mit Ozon',title:'Geruchsneutralisation mit Ozon',metaTitle:'Geruchsneutralisation Auto Ozon Horb | White Gloss',teaser:'Geruchsursache behandeln und bei Bedarf mit Ozon nacharbeiten.',image:'/media/atelier.webp',linkedCatalogId:'ozon'},
    {slug:'scheinwerferaufbereitung',nav:'Scheinwerferaufbereitung',title:'Scheinwerferaufbereitung: Hinweise zur Zulässigkeit',metaTitle:'Scheinwerferaufbereitung: Zulässigkeit | White Gloss',teaser:'Die Scheinwerferaufbereitung ist bis zur Klärung des Verfahrens und seiner Zulässigkeit ausgesetzt.',image:'/media/finish.webp',linkedCatalogId:'scheinwerfer'}
  ]
};
