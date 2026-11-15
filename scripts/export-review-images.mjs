// Export only four exact screenshots of synthetic browser fixtures from this run.
// Existing full PNG evidence and the normal artifact upload remain available.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';

if(process.platform!=='linux'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_OS!=='Linux'||process.env.GITHUB_REPOSITORY!=='White-Gloss/white-gloss-panel')throw Error('Bildnachweise ausschließlich aus dem echten Panel-Linux-GitHub-Prüflauf ausgeben.');
const files=[
 'review-rundum-320-password.jpg',
 'review-rundum-1440-password.jpg',
 'review-rundum-320-protected-photo.jpg',
 'review-rundum-1440-protected-photo.jpg'
];
for(const name of files){
 let bytes;
 try{bytes=await readFile(resolve('test-results',name));}
 catch(error){if(error.code==='ENOENT'){console.log('REVIEW_IMAGE_MISSING:'+name);continue;}throw error;}
 if(bytes.length>300000)throw Error('Kompakter Prüfnachweis überschreitet die feste Ausgabegrenze: '+name);
 if(bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('Ausgewählter Prüfnachweis ist kein vollständiges JPEG: '+name);
 console.log('WG_REVIEW_IMAGE:'+JSON.stringify({name,mime:'image/jpeg',scope:'synthetic-browser-fixture',sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,data:bytes.toString('base64')}));
}
