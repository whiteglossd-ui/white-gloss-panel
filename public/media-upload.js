import {fileMime} from './file-content.js';

export const pickerTypes='image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.txt';
export function uploadType(file){
 const type=file.type?.split(';')[0].toLowerCase();
 return !type||type==='application/octet-stream'?fileMime(file.name):type;
}
export function checkUpload(file){
 if(file.size>100_000_000)throw Error('Eine Datei darf höchstens 100 MB groß sein.');
 if(file.size===0)throw Error('Die Datei ist leer.');
}
export async function uploadMedia(path,file,progress,headers={}){
 checkUpload(file);
 const fields={'Content-Type':uploadType(file),...headers};
 progress(0);
 // Kleine Dateien passen in einen Schritt. Für größere meldet der Browser die gesendeten Bytes.
 if(file.size<256000||!window.XMLHttpRequest){
  const response=await fetch(path,{method:'POST',credentials:'same-origin',headers:fields,body:file});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error||'Datei konnte nicht hochgeladen werden.');
  progress(100);return data;
 }
 return new Promise((resolve,reject)=>{
  const xhr=new window.XMLHttpRequest();xhr.open('POST',path);
  for(const [name,value] of Object.entries(fields))xhr.setRequestHeader(name,value);
  xhr.upload.onprogress=e=>{if(e.lengthComputable)progress(Math.round(100*e.loaded/e.total));};
  xhr.onerror=()=>reject(Error('Verbindung beim Hochladen unterbrochen.'));
  xhr.onabort=()=>reject(Error('Hochladen abgebrochen.'));
  xhr.onload=()=>{
   let data;try{data=JSON.parse(xhr.responseText);}catch{reject(Error(xhr.status===413?'Datei zu groß.':'Ungültige Antwort beim Hochladen.'));return;}
   if(xhr.status>=200&&xhr.status<300){progress(100);resolve(data);}
   else reject(Error(data.error||'Datei konnte nicht hochgeladen werden.'));
  };
  xhr.send(file);
 });
}
