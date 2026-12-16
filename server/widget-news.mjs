const {SaxesParser}=await import(new URL('../dist/runtime/xml.mjs',import.meta.url).href);

const MAX_BYTES=524288,FRESH=30*60000,RETRY=5*60000,ITEMS=8;
const cache=new WeakMap();
const clean=(value,max)=>value.replace(/\s+/g,' ').trim().slice(0,max);

export function parseFeed(xml){
  const items=[];let item=null,field='',text='',failure=null;
  const parser=new SaxesParser();
  parser.on('error',error=>{failure??=error;});
  parser.on('opentag',tag=>{
    if(tag.name==='item'||tag.name==='entry'){item={title:'',url:'',publishedAt:''};return;}
    if(!item)return;
    if(tag.name==='link'&&tag.attributes.href&&(tag.attributes.rel??'alternate')==='alternate')item.url||=String(tag.attributes.href);
    if(['title','link','pubDate','published','updated'].includes(tag.name)){field=tag.name;text='';}
  });
  const collect=value=>{if(field)text+=value;};
  parser.on('text',collect);parser.on('cdata',collect);
  parser.on('closetag',tag=>{
    if(!item)return;
    if(tag.name==='item'||tag.name==='entry'){items.push(item);item=null;return;}
    if(tag.name!==field)return;
    if(field==='title')item.title=clean(text,180);
    else if(field==='link')item.url||=text.trim();
    else item.publishedAt||=text.trim();
    field='';
  });
  parser.write(xml).close();
  if(failure)throw failure;
  return items.flatMap(entry=>{
    let url;try{url=new URL(entry.url);}catch{return [];}
    if(!entry.title||url.protocol!=='https:'||url.username||url.password||url.href.length>500)return [];
    const time=Date.parse(entry.publishedAt);
    return [{title:entry.title,url:url.href,publishedAt:Number.isFinite(time)?new Date(time).toISOString():null}];
  }).slice(0,ITEMS);
}
async function load(url){
  const response=await fetch(url.href,{redirect:'error',signal:AbortSignal.timeout(4000),headers:{Accept:'application/rss+xml, application/atom+xml, application/xml, text/xml'}});
  if(!response.ok||!response.body)throw Error('news_unavailable');
  const chunks=[];let size=0;
  for await(const chunk of response.body){size+=chunk.byteLength;if(size>MAX_BYTES)throw Error('news_too_large');chunks.push(chunk);}
  return parseFeed(Buffer.concat(chunks).toString('utf8'));
}
// The feed address comes only from the server configuration, never from a caller.
export async function readWidgetNews(env,now=Date.now()){
  let url;try{url=new URL(env.PANEL_WIDGET_NEWS_URL);}catch{return {configured:false,available:false,source:null,items:[]};}
  if(url.protocol!=='https:'||url.username||url.password)return {configured:false,available:false,source:null,items:[]};
  let entry=cache.get(env);
  if(!entry||entry.url!==url.href)entry={url:url.href,items:null,next:0};
  if(entry.next<=now){
    try{entry={url:url.href,items:await load(url),next:now+FRESH};}
    // Keep the last good headlines; a news outage must not hide the panel data.
    catch{entry={...entry,next:now+RETRY};console.warn(JSON.stringify({component:'widget',event:'news_failed'}));}
    cache.set(env,entry);
  }
  return {configured:true,available:entry.items!==null,source:url.hostname,items:entry.items??[]};
}
