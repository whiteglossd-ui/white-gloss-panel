import {need} from '../src/domain.mjs';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};

// Called after authorization. Mobile Safari uses byte ranges for playback.
export async function servePrivateFile(bucket,request,row,disposition){
  const size=Number(row.size);
  const encodedName=encodeURIComponent(row.name.toWellFormed()).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
  const base={
    ...headers,'Content-Type':row.mime,'Accept-Ranges':'bytes',
    'Content-Disposition':disposition+"; filename*=UTF-8''"+encodedName,
    'Content-Security-Policy':"sandbox; default-src 'none'; img-src 'self'; media-src 'self'"
  };
  const range=/^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range')??'');
  let start=0,end=size-1,status=200;
  if(range&&(range[1]||range[2])){
    start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]));
    end=range[1]&&range[2]?Math.min(Number(range[2]),size-1):size-1;
    if(!(start<=end&&start<size))return new Response(null,{status:416,headers:{...base,'Content-Range':'bytes */'+size}});
    status=206;
  }
  let body;
  if(bucket.stream)body=await bucket.stream(row.id,start,end);
  else{
    const object=await bucket.get(row.id);
    body=object?.body.slice(start,end+1);
  }
  need(body,'Datei nicht gefunden.',404);
  return new Response(body,{status,headers:{...base,'Content-Length':String(end-start+1),...(status===206?{'Content-Range':`bytes ${start}-${end}/${size}`}:{})}});
}
