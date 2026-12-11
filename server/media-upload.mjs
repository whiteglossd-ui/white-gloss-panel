import {need} from '../src/domain.mjs';

export const MEDIA_BYTES=100_000_000;
const office='application/vnd.openxmlformats-officedocument.';
const types=new Map(Object.entries({
 'video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm','video/3gpp':'3gp',
 'application/pdf':'pdf','text/plain':'txt','application/msword':'doc','application/vnd.ms-excel':'xls',
 [office+'wordprocessingml.document']:'docx',[office+'spreadsheetml.sheet']:'xlsx'
}));
export const mediaExtension=mime=>types.get(mime);
export function validateDocument(bytes,mime){
 const ext=types.get(mime);
 need(ext,'Erlaubt sind Fotos, Videos, PDF-, Word-, Excel- und Textdateien.',415);
 const b=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const starts=prefix=>b.subarray(0,prefix.length).toString('latin1')===prefix;
 let valid=false;
 switch(ext){
  case 'pdf':valid=starts('%PDF-');break;
  case 'txt':valid=b.length>0&&!b.includes(0);break;
  case 'doc':case 'xls':valid=starts('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1');break;
  case 'xlsx':case 'docx':valid=starts('PK\x03\x04')&&b.includes('[Content_Types].xml')&&b.includes(ext==='docx'?'word/document.xml':'xl/workbook.xml');break;
  case 'webm':valid=starts('\x1a\x45\xdf\xa3');break;
  default:valid=b.length>12&&b.toString('latin1',4,8)==='ftyp';
 }
 need(valid,'Dateiinhalt passt nicht zum Dateityp.',415);
}

export async function mediaBody(request){
 const size=Number(request.headers.get('content-length'));
 need(!size||size<=MEDIA_BYTES,'Maximal 100 MB je Datei.',413);
 const reader=request.body?.getReader();need(reader,'Datei fehlt.');
 let total=0;const chunks=[];
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;need(total<=MEDIA_BYTES,'Maximal 100 MB je Datei.',413);chunks.push(value);
  }
 }catch(error){await reader.cancel();throw error;}finally{reader.releaseLock();}
 need(total>0,'Die Datei ist leer.');
 return chunks.length===1?Buffer.from(chunks[0].buffer,chunks[0].byteOffset,total):Buffer.concat(chunks,total);
}
