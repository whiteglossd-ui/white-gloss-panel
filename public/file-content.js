// Display private attachments locally. Office XML is read as data and rendered as text nodes.
const office='application/vnd.openxmlformats-officedocument.';
const formats=new Map(Object.entries({
  txt:'text/plain',csv:'text/csv',ics:'text/calendar',json:'application/json',zip:'application/zip',
  docx:office+'wordprocessingml.document',xlsx:office+'spreadsheetml.sheet',pptx:office+'presentationml.presentation',
  odt:'application/vnd.oasis.opendocument.text',ods:'application/vnd.oasis.opendocument.spreadsheet',
  odp:'application/vnd.oasis.opendocument.presentation',doc:'application/msword',xls:'application/vnd.ms-excel',ppt:'application/vnd.ms-powerpoint',
  pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',
  heic:'image/heic',heif:'image/heif',avif:'image/avif',mp4:'video/mp4',mov:'video/quicktime','3gp':'video/3gpp',webm:'video/webm',mp3:'audio/mpeg',ogg:'audio/ogg',wav:'audio/wav'
}));
export function fileMime(name){return formats.get(String(name).split('.').pop().toLowerCase())||'application/octet-stream';}
export const otherPreviewType=mime=>[...formats.values(),'application/octet-stream','audio/mp4','audio/aac','audio/amr','video/3gpp'].includes(mime);
const limit=100_000_000,outputLimit=5*1024*1024;
async function readFile(url,signal){
  const res=await fetch(url,{credentials:'same-origin',cache:'no-store',signal,redirect:'error'});
  if(!res.ok)throw Error('Datei ist nicht verfügbar.');
  if(Number(res.headers.get('content-length'))>limit)throw Error('Datei ist zu groß für die Inhaltsvorschau (100 MB).');
  const reader=res.body.getReader(),chunks=[];let size=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
      if(size>limit){await reader.cancel();throw Error('Datei ist zu groß für die Inhaltsvorschau (100 MB).');}chunks.push(value);}
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return {bytes,charset:/charset=["']?([\w-]+)/i.exec(res.headers.get('content-type')||'')?.[1]||'utf-8'};
}
const nodes=(el,tag)=>Array.from(el.getElementsByTagNameNS('*',tag));
async function archiveText(bytes,mime,signal){
  const {default:Zip}=await import('/preview-zip.js');
  const zip=await Zip.loadAsync(bytes),names=Object.keys(zip.files).filter(n=>!zip.files[n].dir);
  if(names.length>10000)throw Error('Das Archiv enthält zu viele Einträge.');
  if(mime==='application/zip')return names.join('\n')||'Leeres Archiv';
  let remaining=outputLimit;
  async function xml(path){
    signal.throwIfAborted();const entry=zip.file(path);if(!entry)throw Error('Dokumentteil fehlt.');
    const text=await new Promise((resolve,reject)=>{
      const stream=entry.internalStream('uint8array'),chunks=[];let size=0;
      stream.on('data',chunk=>{
        remaining-=chunk.length;size+=chunk.length;
        if(remaining<0||signal.aborted){stream.pause();reject(Error('Inhaltsvorschau abgebrochen oder zu umfangreich.'));return;}
        chunks.push(chunk);
      }).on('error',reject).on('end',()=>{
        const result=new Uint8Array(size);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}
        resolve(new TextDecoder().decode(result));
      }).resume();
    });
    if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('Dokumentstruktur wird nicht unterstützt.');
    const parsed=new window.DOMParser().parseFromString(text,'application/xml');
    if(nodes(parsed,'parsererror').length)throw Error('Dokument konnte nicht gelesen werden.');
    return parsed;
  }
  if(mime===formats.get('docx'))return nodes(await xml('word/document.xml'),'p').map(p=>nodes(p,'t').map(t=>t.textContent).join('')).join('\n');
  if(mime===formats.get('xlsx')){
    const strings=zip.file('xl/sharedStrings.xml')?nodes(await xml('xl/sharedStrings.xml'),'si').map(i=>nodes(i,'t').map(v=>v.textContent).join('')):[];
    const workbook=await xml('xl/workbook.xml'),rels=await xml('xl/_rels/workbook.xml.rels');
    const targets=new Map(nodes(rels,'Relationship').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
    const lines=[];let remainingChars=500001;
    function append(value){const part=value.slice(0,remainingChars);lines.push(part);remainingChars-=part.length;}
    for(const sheet of nodes(workbook,'sheet')){
      const target=targets.get(sheet.getAttribute('r:id'));if(!target)continue;
      const path=target.startsWith('/')?target.slice(1):'xl/'+target;if(!/^xl\/worksheets\/[\w.-]+\.xml$/.test(path))continue;
      append((sheet.getAttribute('name')||'')+'\n');
      for(const row of nodes(await xml(path),'row')){
        for(const cell of nodes(row,'c')){
          const type=cell.getAttribute('t'),value=nodes(cell,'v')[0]?.textContent??'';
          append((cell.getAttribute('r')||'')+'  ');
          append(type==='s'?strings[Number(value)]??'':type==='inlineStr'?nodes(cell,'t').map(t=>t.textContent).join(''):value);
          append('    ');if(!remainingChars)return lines.join('');
        }
        append('\n');
      }
    }
    return lines.join('');
  }
  if(mime===formats.get('pptx')){
    const slides=names.filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    const lines=[];for(const [i,path] of slides.entries())lines.push('Folie '+(i+1),...nodes(await xml(path),'p').map(p=>nodes(p,'t').map(t=>t.textContent).join('')));
    return lines.join('\n');
  }
  return nodes(await xml('content.xml'),'p').map(p=>p.textContent).join('\n');
}
export async function renderFileContent({url,mime,name,content,status,signal}){
  const {bytes,charset}=await readFile(url,signal);
  if(mime==='application/octet-stream')mime=fileMime(name);
  let result;
  if(mime.startsWith('text/')||mime==='application/json'){
    result=new TextDecoder(charset).decode(bytes.subarray(0,2_000_004));
    if(mime==='text/calendar')result=result.replace(/\r?\n[ \t]/g,'').split(/\r?\n/).filter(l=>/^(SUMMARY|DTSTART|DTEND|LOCATION|DESCRIPTION)(?:;[^:]*)?:/.test(l)).map(l=>l.replace(/\\n/gi,'\n').replace(/\\([,;\\])/g,'$1')).join('\n')||result;
  }else if(mime===formats.get('zip')||mime.startsWith(office)||mime.startsWith('application/vnd.oasis.')){
    result=await archiveText(bytes,mime,signal);
  }else{
    const prefix=bytes.subarray(0,256*1024),decoder=new TextDecoder('windows-1252');
    const ascii=decoder.decode(prefix).match(/[\p{L}\p{N}\p{P} ]{6,}/gu)??[],wide=new TextDecoder('utf-16le').decode(prefix).match(/[A-Za-z0-9ÄÖÜäöüß,.:;!?() /-]{6,}/g)??[];
    result='Textauszug · '+bytes.length+' Bytes\n'+[...ascii,...wide].slice(0,300).join('\n');
    if(!ascii.length&&!wide.length)result='Binäransicht · '+bytes.length+' Bytes\n'+[...prefix.slice(0,256)].map(v=>v.toString(16).padStart(2,'0')).join(' ');
  }
  if(signal.aborted)return;
  const pre=content.ownerDocument.createElement('pre');pre.className='file-content-text';pre.textContent=result.slice(0,500000)||'Kein darstellbarer Text.';content.append(pre);
  status.textContent=result.length>500000?'Auszug · Die ersten 500.000 Zeichen werden angezeigt.':'';
}
