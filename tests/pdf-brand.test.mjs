import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from '../dist/pdf/library.mjs';
import {acceptanceDocument} from '../server/acceptance-document.mjs';
import {protocolDocument} from '../server/protocol-document.mjs';
import {BRAND} from '../server/pdf-layout.mjs';
import {COMPANY} from '../src/company.mjs';

test('panel PDFs carry the dark White Gloss header with the official logo and company footer on every page',async t=>{
  const pages=[],addPage=PDFDocument.prototype.addPage;
  t.mock.method(PDFDocument.prototype,'addPage',function(...args){
    const page=addPage.apply(this,args),entry={texts:[],rects:[],images:[]},drawText=page.drawText,drawRectangle=page.drawRectangle,drawImage=page.drawImage;pages.push(entry);
    page.drawImage=function(image,options){entry.images.push({image,...options});return drawImage.call(this,image,options);};
    page.drawText=function(value,options){entry.texts.push({value,...options});return drawText.call(this,value,options);};
    page.drawRectangle=function(options){entry.rects.push(options);return drawRectangle.call(this,options);};
    return page;
  });
  const long='TEST · '+'Ausführliche Leistung mit Beschreibung. '.repeat(60);
  const order={wg:'WG-BRAND-TEST',synthetic:true,source:{name:'TEST',vehicle:'TEST'},offer:{lines:[{title:'TEST · Politur',amountCents:12345,description:long}],totalCents:12345},acceptance:{at:'2026-11-11T10:00:00Z',mode:'online'}};
  for(const run of [()=>acceptanceDocument({},order),()=>protocolDocument({},{...order,intake:{business:COMPANY,condition:long,savedAt:'2026-11-11T10:00:00Z'}},'intake')]){
    pages.length=0;await run();
    assert.ok(pages.length>=2,'long content flows onto a follow-up page');
    const first=pages[0].texts.map(row=>row.value);
    assert.ok(first.includes(COMPANY.street+' · '+COMPANY.city+' · '+COMPANY.phone+' · '+COMPANY.email),'the legal business address stays on the first page as before');
    assert.ok(pages.every(page=>!page.texts.some(row=>row.y<90&&row.value.includes(COMPANY.street))),'the footer names only the Loßburg location, without a street address');
    const logo=pages[0].images[0];
    assert.ok(logo&&logo.y>=841.89-128&&logo.x>=42&&logo.x+logo.width<=554,'first page header shows the official logo inside the black band');
    assert.ok(!first.includes(BRAND.slogan),'the logo already carries its slogan, so no second slogan line is printed');
    assert.ok(pages.slice(1).every(page=>page.texts.some(row=>row.value===BRAND.wordmark)),'follow-up pages show the wordmark');
    for(const page of pages){
      const header=page.rects.find(rect=>rect.y+rect.height>=841&&rect.width>=595);
      assert.ok(header,'every page starts with a full-width header band');
      for(const key of ['r','g','b'])assert.ok(Math.abs(header.color[key==='r'?'red':key==='g'?'green':'blue']-10/255)<0.002,'header is #0A0A0A');
      const text=page.texts.map(row=>row.value).join('\n');
      for(const value of [COMPANY.name,COMPANY.owner,COMPANY.phone+' · '+COMPANY.email,'white-gloss.de','Standort','Loßburg'])assert.ok(text.includes(value),value+' in footer');
      for(const row of page.texts)assert.ok(row.x>=42&&row.x+row.font.widthOfTextAtSize(row.value,row.size)<=554,'text stays in the printable area: '+row.value);
    }
  }
});
