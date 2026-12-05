import {createHash,randomUUID} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {servePrivateFile} from './private-file.mjs';

const LIMIT=5*1024*1024;
const formats={
  'image/jpeg':buffer=>buffer[0]===255&&buffer[1]===216&&buffer[2]===255,
  'image/png':buffer=>buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),
  'application/pdf':buffer=>buffer.toString('ascii',0,5)==='%PDF-'
};

export async function readReplyUpload(request){
  need(request.headers.get('origin')===new URL(request.url).origin,'Ungültiger Ursprung.',403);
  need(Number(request.headers.get('content-length')??0)<=LIMIT+32768,'Anhang zu groß. Maximal 5 MB.',413);
  const form=await request.formData().catch(()=>{throw new AppError('Anhang konnte nicht gelesen werden.',400);});
  const file=form.get('file'),metadata=form.get('reply');
  need(file&&typeof file!=='string'&&form.getAll('file').length===1&&typeof metadata==='string'&&metadata.length<12000,'Datei oder Nachricht fehlt.');
  need(file.size>0&&file.size<=LIMIT,'Anhang muss zwischen 1 Byte und 5 MB groß sein.',413);
  const bytes=Buffer.from(await file.arrayBuffer()),mime=file.type.toLowerCase();
  need(Object.hasOwn(formats,mime)&&formats[mime](bytes),'Bitte ein JPEG, PNG oder PDF auswählen.',415);
  const name=file.name.replace(/[\x00-\x1f\x7f/\\]/g,'_').trim().slice(0,180)||'Anhang';
  let input;
  try{input=JSON.parse(metadata);}catch{throw new AppError('Ungültige Nachricht.',400);}
  need(input&&typeof input==='object'&&!Array.isArray(input),'Ungültige Nachricht.');
  return {input,file:{name,mime,bytes,sha256:createHash('sha256').update(bytes).digest('hex')}};
}

export async function stageReplyUpload(env,config,file){
  const form=new FormData();
  form.set('messaging_product','whatsapp');form.set('type',file.mime);
  form.set('file',new Blob([file.bytes],{type:file.mime}),file.name);
  let result;
  try{
    if(env.WHATSAPP_ADAPTERS?.uploadMedia)result=await env.WHATSAPP_ADAPTERS.uploadMedia(config,form);
    else{
      const response=await fetch(`https://graph.facebook.com/${config.graphVersion}/${config.phoneNumberId}/media`,{method:'POST',headers:{Authorization:'Bearer '+config.accessToken},body:form,redirect:'error',signal:AbortSignal.timeout(45000)});
      if(response.ok)result=await response.json();
    }
  }catch{/* No customer message has been submitted at this stage. */}
  need(/^\d{1,40}$/.test(result?.id??''),'Meta konnte den Anhang nicht übernehmen.',502);
  const id=randomUUID();
  try{await env.BUCKET.put(id,file.bytes,{httpMetadata:{contentType:file.mime}});}
  catch{throw new AppError('Anhang konnte nicht gespeichert werden.',503);}
  return {id,mediaId:result.id};
}

export async function outgoingFile(env,request,requestId){
  const row=await env.DB.prepare('SELECT blob_id AS id,name,mime,size FROM whatsapp_reply_files WHERE request_id=?').bind(requestId).first();
  need(row,'Anhang nicht gefunden.',404);
  return servePrivateFile(env.BUCKET,request,row,'attachment');
}
