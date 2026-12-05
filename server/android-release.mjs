const channel='/android/version.json';
const versionCode=2;
const apk='White-Gloss-Panel-Android-Test-0.4.1.apk';
const download='/android/releases/'+apk;

/** Publishes only the signed Android release, never the rest of the asset store. */
export async function androidRelease(request,url,assets){
  if(url.pathname!==channel&&url.pathname!==download)return null;
  if(request.method!=='GET'&&request.method!=='HEAD')return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  if(url.pathname===channel){
    const body=JSON.stringify({versionCode,apkUrl:new URL(download,url.origin).href});
    return new Response(request.method==='HEAD'?null:body,{headers:{'Content-Type':'application/json; charset=utf-8'}});
  }
  // The download maps to a fixed file, with neither session headers nor any user-supplied path.
  const asset=await assets.fetch(new Request(new URL('/'+apk,url.origin)));
  if(asset.status!==200){await asset.body?.cancel();return new Response(null,{status:404});}
  const headers={'Content-Type':'application/vnd.android.package-archive','Content-Disposition':`attachment; filename="${apk}"`};
  if(request.method==='HEAD'){await asset.body?.cancel();return new Response(null,{headers});}
  return new Response(asset.body,{headers});
}
