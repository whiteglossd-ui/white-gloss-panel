import {readFile} from 'node:fs/promises';

let runtime,webp;
const maxPixels=24_000_000;
const bounded=(width,height)=>Number.isInteger(width)&&width>0&&height>0&&width*height<=maxPixels;
function webpDimensions(bytes){
  if(bytes.length<30||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP')return [];
  switch(bytes.toString('ascii',12,16)){
    case 'VP8X':return [1+bytes.readUIntLE(24,3),1+bytes.readUIntLE(27,3)];
    case 'VP8 ':return [bytes.readUInt16LE(26)&16383,bytes.readUInt16LE(28)&16383];
    case 'VP8L':{const bits=bytes.readUInt32LE(21);return [1+(bits&16383),1+((bits>>>14)&16383)];}
    default:return [];
  }
}

// Work exclusively from a copy of the archived bytes, never replace the original.
export async function compressGeminiPhoto(bytes,mime){
  const {jpeg,PNG,decodeWebp,initWebp}=await (runtime??=import(new URL('../../dist/runtime/ai-images.mjs',import.meta.url).href));
  let image;
  if(mime==='image/jpeg'){
    image=jpeg.decode(bytes,{useTArray:true,maxResolutionInMP:maxPixels/1_000_000,maxMemoryUsageInMB:180});
  }else if(mime==='image/png'){
    if(bytes.length<24||!bounded(bytes.readUInt32BE(16),bytes.readUInt32BE(20)))throw Error('Das Foto ist zu groß oder ungültig.');
    image=PNG.sync.read(bytes);
  }else{
    if(!bounded(...webpDimensions(bytes)))throw Error('Das Foto ist zu groß oder ungültig.');
    webp??=(async()=>initWebp(await globalThis.WebAssembly.compile(await readFile(new URL('../../dist/runtime/ai-webp.wasm',import.meta.url)))) )();
    await webp;
    image=await decodeWebp(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length));
  }
  if(!bounded(image.width,image.height))throw Error('Das Foto ist zu groß oder ungültig.');
  if(mime==='image/jpeg'&&Math.max(image.width,image.height)<=1600&&bytes.length<=500_000)return bytes;
  const scale=Math.min(1,1600/Math.max(image.width,image.height)),width=Math.max(1,Math.round(image.width*scale)),height=Math.max(1,Math.round(image.height*scale));
  const data=Buffer.alloc(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const src=(Math.min(image.height-1,Math.floor((y+.5)/scale))*image.width+Math.min(image.width-1,Math.floor((x+.5)/scale)))*4,dst=(y*width+x)*4;
    const alpha=image.data[src+3]/255;
    for(let c=0;c<3;c++)data[dst+c]=Math.round(image.data[src+c]*alpha+255*(1-alpha));
    data[dst+3]=255;
  }
  return Buffer.from(jpeg.encode({data,width,height},80).data);
}
