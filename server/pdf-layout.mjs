// Gemeinsames Dark-Luxury-Layout für alle im Panel erzeugten PDFs
// (Auftragsbestätigung, Annahme- und Rückgabeprotokoll).
// Kopf: tiefes Schwarz #0A0A0A mit Wortmarke und Slogan. Inhalt: heller,
// druckfreundlicher Hintergrund mit Haarlinien, dunklen Akzentbalken und Tabellen.
// Fuß: Firmendaten auf jeder Seite. Alle Texte bleiben in Noto Sans und
// innerhalb des Textbereichs x 42–554.
import {readFile} from 'node:fs/promises';
import {COMPANY} from '../src/company.mjs';

export const BRAND=Object.freeze({wordmark:'WHITE GLOSS',sub:'DETAILING',slogan:'No compromise, only Resultat',location:'Loßburg'});
const W=595.28,H=841.89,L=42,R=554,TEXT=510,BOTTOM=104;

let logoBytes;
// Offizielles Logo (transparent, Schriftzug silber/weiß) für den dunklen Kopf.
export async function embedLogo(doc){logoBytes??=await readFile(new URL('../dist/pdf/logo.png',import.meta.url));return doc.embedPng(logoBytes);}
export function pdfLayout({doc,font,rgb,ops,documentName,reference,company,synthetic,testNotice,logo=null,slogan=!logo,wordmark=null}){
  const ink=rgb(0.039,0.039,0.039),text=rgb(0.1,0.11,0.13),muted=rgb(0.37,0.4,0.44),silver=rgb(0.725,0.757,0.796),rule=rgb(0.85,0.87,0.89),soft=rgb(0.955,0.96,0.965),white=rgb(1,1,1),red=rgb(0.65,0.08,0.08);
  const firm={...COMPANY,...(company??{})};
  /** @type {any} */ let page;let y=0;
  const width=(value,size)=>font.widthOfTextAtSize(value,size);
  const tracked=(value,{x,y:at,size,color,spacing})=>{page.pushOperators(ops.setCharacterSpacing(spacing));page.drawText(value,{x,y:at,font,size,color});page.pushOperators(ops.setCharacterSpacing(0));};
  const trackedWidth=(value,size,spacing)=>width(value,size)+spacing*Math.max(0,[...value].length-1);
  const right=(value,at,size,color)=>page.drawText(value,{x:R-width(value,size),y:at,font,size,color});
  const header=first=>{
    const band=first?(logo?128:108):54;
    page.drawRectangle({x:0,y:H-band,width:W,height:band,color:ink});
    page.drawRectangle({x:0,y:H-band-1.6,width:W,height:1.6,color:silver});
    if(first){
      if(logo){const h=band-26,w=logo.width*h/logo.height;page.drawImage(logo,{x:L,y:H-band+13,width:w,height:h});if(slogan)page.drawText(BRAND.slogan,{x:L,y:H-band+8,font,size:7.5,color:silver});}
      else if(wordmark){page.drawText(wordmark,{x:L,y:H-57,size:Math.min(18,290/Math.max(1,width(wordmark,1))),font,color:white});}
      else{
        tracked(BRAND.wordmark,{x:L,y:H-50,size:22,color:white,spacing:3.2});
        tracked(BRAND.sub,{x:L+1,y:H-67,size:8.5,color:silver,spacing:5.2});
        page.drawRectangle({x:L+1,y:H-79,width:28,height:0.8,color:silver});
        page.drawText(BRAND.slogan,{x:L,y:H-93,font,size:8.5,color:silver});
      }
      const label=documentName.toUpperCase(),labelSize=7.5,spacing=1.8;
      const mid=H-band/2;
      tracked(label,{x:R-trackedWidth(label,labelSize,spacing),y:mid+14,size:labelSize,color:silver,spacing});
      right(reference,mid-5,13,white);
      const site=(firm.website??'').replace(/^https?:\/\//,'');if(site)right(site,mid-27,8.5,silver);
      y=H-band-40;
    }else{
      tracked(wordmark||BRAND.wordmark,{x:L,y:H-33,size:13,color:white,spacing:2.4});
      right(documentName+' · '+reference,H-32,8.5,silver);
      y=H-band-34;
    }
  };
  const newPage=()=>{page=doc.addPage([W,H]);header(doc.getPageCount()===1);};
  const ensure=height=>{if(y-height<BOTTOM)newPage();};
  // Unveränderter Zeilenumbruch der bisherigen PDFs, nur mit wählbarer Breite.
  const wrap=(value,size,limit=TEXT)=>{
    const out=[];
    for(const block of String(value??'—').replace(/\r/g,'').split('\n')){
      let line='';for(const char of block){if(width(line+char,size)>limit&&line){const split=line.lastIndexOf(' '),draw=split>0?line.slice(0,split):line;out.push(draw);line=split>0?line.slice(split+1):'';}line+=char;}
      out.push(line);
    }
    return out;
  };
  // Kurze Absätze (bis ca. 12 Zeilen) bleiben zusammen auf einer Seite.
  const paragraph=(value,size=10,color=text,{x=L,limit=TEXT}={})=>{const lines=wrap(value,size,limit-(x-L));if(lines.length*(size+6)<=200)ensure(lines.length*(size+6));for(const line of lines){ensure(size+6);page.drawText(line,{x,y,font,size,color});y-=size+6;}};
  const title=(value,note)=>{paragraph(value,21,ink);y+=2;page.drawRectangle({x:L,y,width:36,height:2,color:ink});y-=16;for(const line of [note].flat().filter(Boolean))paragraph(line,9,muted);y-=4;};
  const heading=value=>{ensure(84);y-=16;page.drawRectangle({x:L,y:y-3,width:3.2,height:15,color:ink});page.drawText(value,{x:L+12,y,font,size:12,color:ink});page.drawRectangle({x:L,y:y-9,width:R-L,height:0.6,color:rule});y-=27;};
  const hairline=()=>{page.drawRectangle({x:L,y:y+3,width:R-L,height:0.5,color:rule});};
  // Zweispaltige Tabellenzeile: Bezeichnung links, Wert rechts, Haarlinie darunter.
  const LABEL=150,VALUE=L+158;
  const field=(label,value)=>{
    const shown=value===null||value===undefined||value===''?'—':String(value),labels=wrap(label,8.5,LABEL),values=wrap(shown,10,R-VALUE-2);
    ensure(Math.min(Math.max(labels.length*14,values.length*16),3*16)+8);
    const top=y,start=page;labels.forEach((line,i)=>page.drawText(line,{x:L,y:top-i*14,font,size:8.5,color:muted}));
    for(const line of values){ensure(16);page.drawText(line,{x:VALUE,y,font,size:10,color:text});y-=16;}
    if(page===start)y=Math.min(y,top-labels.length*14);y-=4;hairline();y-=8;
  };
  const tableHead=(left,amount)=>{ensure(48);page.drawRectangle({x:L,y:y-7,width:R-L,height:22,color:ink});page.drawText(left,{x:L+10,y,font,size:8.5,color:white});page.drawText(amount,{x:R-10-width(amount,8.5),y,font,size:8.5,color:white});y-=30;};
  const amountRow=(label,amount,description)=>{
    const lines=wrap(label,10,TEXT-150);ensure(lines.length*16+8);const top=y;
    page.drawText(amount,{x:R-10-width(amount,10),y:top,font,size:10,color:text});
    for(const line of lines){ensure(16);page.drawText(line,{x:L+10,y,font,size:10,color:text});y-=16;}
    if(description)paragraph(description,8.5,muted,{x:L+10,limit:TEXT-150});
    y-=2;hairline();y-=10;
  };
  const totalRow=(label,amount)=>{ensure(40);page.drawRectangle({x:L,y:y-10,width:R-L,height:28,color:ink});page.drawText(label,{x:L+10,y,font,size:10.5,color:white});page.drawText(amount,{x:R-10-width(amount,12),y,font,size:12,color:white});y-=32;};
  const callout=(value,color=red)=>{const lines=wrap(value,9.5,TEXT-16);ensure(lines.length*15+12);const h=lines.length*15+10;page.drawRectangle({x:L,y:y-h+15,width:R-L,height:h,color:soft});page.drawRectangle({x:L,y:y-h+15,width:2.4,height:h,color});for(const line of lines){page.drawText(line,{x:L+12,y:y-2,font,size:9.5,color});y-=15;}y-=12;};
  const signatureBox=async(label,image)=>{
    ensure(150);y-=10;paragraph(label,10,ink);y-=2;const boxH=96,boxW=300;
    page.drawRectangle({x:L,y:y-boxH+10,width:boxW,height:boxH,color:soft,borderColor:rule,borderWidth:0.6});
    if(image){const scale=Math.min((boxW-24)/image.width,(boxH-20)/image.height);page.drawImage(image,{x:L+12,y:y-boxH+20,width:image.width*scale,height:image.height*scale});}
    page.drawRectangle({x:L+12,y:y-boxH+18,width:boxW-24,height:0.6,color:silver});y-=boxH+8;
  };
  const photo=(image,maxW,maxH)=>{y-=6;const scale=Math.min(maxW/image.width,maxH/image.height),h=image.height*scale,w=image.width*scale;page.drawRectangle({x:L-3,y:y-h-3,width:w+6,height:h+6,color:soft,borderColor:rule,borderWidth:0.6});page.drawImage(image,{x:L,y:y-h,width:w,height:h});y-=h+14;return h;};
  const finish=()=>{
    const pages=doc.getPages(),site=(firm.website??'').replace(/^https?:\/\//,'');
    const columns=[
      [firm.name,firm.owner],
      ['Standort',firm.name===COMPANY.name?BRAND.location:firm.serviceLocation||firm.city],
      [[firm.phone,firm.email].filter(Boolean).join(' · '),site],
    ];
    pages.forEach((item,index)=>{
      item.drawRectangle({x:L,y:80,width:R-L,height:0.6,color:rule});
      columns.forEach((lines,c)=>lines.filter(Boolean).forEach((line,i)=>item.drawText(line,{x:[L,L+168,L+330][c],y:66-i*11,font,size:7.5,color:i===0&&c===0?ink:muted})));
      const count=(index+1)+' / '+pages.length;
      item.drawText(documentName+' · '+reference,{x:L,y:30,font,size:7.5,color:muted});
      item.drawText(count,{x:R-width(count,7.5),y:30,font,size:7.5,color:muted});
      if(synthetic)item.drawText(testNotice,{x:L,y:16,font,size:8,color:red});
      item.drawRectangle({x:0,y:0,width:W,height:5,color:ink});
    });
  };
  return {newPage,ensure,paragraph,title,heading,field,tableHead,amountRow,totalRow,callout,signatureBox,photo,finish,colors:{ink,text,muted,red},get y(){return y;},set y(value){y=value;}};
}
