// Native camera/file chooser; no camera stream, OCR provider or persistent device cache.
export const RECEIPT_MAX_BYTES=12*1024*1024;
export async function uploadReceiptFile(file,{synthetic=false}={}){
  if(!file||!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Bitte PDF, JPEG, PNG oder WebP auswählen.');
  if(!file.size)throw Error('Die Belegdatei ist leer.');
  if(file.size>RECEIPT_MAX_BYTES)throw Error('Beleg darf höchstens 12 MiB groß sein.');
  const response=await fetch('/api/accounting/document?name='+encodeURIComponent(file.name)+(synthetic?'&test=true':''),{method:'POST',headers:{'Content-Type':file.type},body:file,credentials:'same-origin'});
  const data=await response.json().catch(()=>({error:'Upload konnte nicht bestätigt werden. Bitte zuerst die Belegablage prüfen.'}));
  if(!response.ok)throw Error(data.error??'Beleg konnte nicht gespeichert werden.');
  if(!data.id)throw Error('Upload konnte nicht bestätigt werden. Bitte zuerst die Belegablage prüfen.');
  return data;
}
let activeCapture=null;
export function openReceiptCapture({synthetic=false,onSaved=()=>{},onStatus=()=>{}}={}){
  if(activeCapture)return activeCapture;
  const input=document.createElement('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';input.setAttribute('capture','environment');input.hidden=true;input.dataset.receiptCamera='';document.body.append(input);
  let finish,fail,uploading=false,focusTimer;
  const promise=new Promise((resolve,reject)=>{finish=resolve;fail=reject;});activeCapture=promise;
  const clean=()=>{clearTimeout(focusTimer);window.removeEventListener('focus',returned);input.remove();if(activeCapture===promise)activeCapture=null;};
  const cancel=()=>{if(uploading)return;clean();finish(null);};
  const returned=()=>{clearTimeout(focusTimer);focusTimer=setTimeout(()=>{if(!input.files?.length)cancel();},1000);};
  input.addEventListener('cancel',cancel,{once:true});window.addEventListener('focus',returned);
  input.addEventListener('change',async()=>{
    if(uploading)return;const file=input.files?.[0];if(!file){cancel();return;}uploading=true;clearTimeout(focusTimer);
    try{onStatus('Beleg wird gespeichert …');const saved=await uploadReceiptFile(file,{synthetic});clean();onStatus('Beleg gespeichert.');onSaved(saved);finish(saved);}
    catch(error){clean();onStatus(error.message,true);fail(error);}
  });
  try{input.click();}catch(error){clean();fail(error);}
  return promise;
}
