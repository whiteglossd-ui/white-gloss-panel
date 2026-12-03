const MB=1000000,maxPhotos=4;
const budgets={openai:[20,32],xai:[20,24],gemini:[14,14],mistral:[9,14]};

export function requestPhotoLimits(provider){
  // Gemini's 20 MB inline limit also has to fit base64 and the rest of the request.
  // Keep the existing budget for providers or proxies with unverified limits.
  const [perPhoto,total]=budgets[provider]??[8,8];
  return {maxPhotos,maxBytesPerPhoto:perPhoto*MB,maxTotalBytes:total*MB};
}

function dimensions(bytes,mime){
  if(mime==='image/png'&&bytes.length>=24&&bytes.readBigUInt64BE(0)===0x89504e470d0a1a0an&&bytes.toString('ascii',12,16)==='IHDR'){
    return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
  }
  if(mime==='image/jpeg'&&bytes.length>=4&&bytes.readUInt16BE(0)===0xffd8){
    for(let offset=2;offset+3<bytes.length;){
      if(bytes[offset++]!==0xff)break;
      while(bytes[offset]===0xff)offset++;
      const marker=bytes[offset++];
      if(marker===0xda||marker===0xd9||offset+2>bytes.length)break;
      const length=bytes.readUInt16BE(offset);
      if(length<2||offset+length>bytes.length)break;
      if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)&&length>=8){
        return [bytes.readUInt16BE(offset+5),bytes.readUInt16BE(offset+3)];
      }
      offset+=length;
    }
  }
  if(mime==='image/webp'&&bytes.length>=25&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'){
    const type=bytes.toString('ascii',12,16);
    if(type==='VP8X'&&bytes.length>=30)return [1+bytes.readUIntLE(24,3),1+bytes.readUIntLE(27,3)];
    if(type==='VP8L'&&bytes[20]===0x2f){
      const size=bytes.readUInt32LE(21);
      return [1+(size&0x3fff),1+((size>>>14)&0x3fff)];
    }
    if(type==='VP8 '&&bytes.length>=30&&bytes.readUIntBE(23,3)===0x9d012a){
      return [bytes.readUInt16LE(26)&0x3fff,bytes.readUInt16LE(28)&0x3fff];
    }
  }
  return [0,0];
}

export function requestPhotoDetail(config,bytes,mime){
  if(config.provider!=='openai'||config.model!=='gpt-6-astra')return 'high';
  const [width,height]=dimensions(bytes,mime);
  // Original detail rejects inputs above 30,000 32x32 patches. Keep the
  // original file intact and let the model's high-detail mode resize if needed.
  return width>0&&height>0&&Math.ceil(width/32)*Math.ceil(height/32)<=30000?'original':'high';
}
