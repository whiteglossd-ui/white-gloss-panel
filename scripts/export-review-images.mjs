// Export only these exact screenshots of synthetic browser fixtures from this run.
// Existing full PNG evidence and the normal artifact upload remain available.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {isPanelGitHubBrowserJob} from './github-browser-ci.mjs';

if(!isPanelGitHubBrowserJob())throw Error('Bildnachweise ausschließlich aus dem echten Panel-Linux-GitHub-Prüflauf ausgeben.');
const files=[
 'mira-freigaben-390.jpg',
 'mira-freigaben-1440.jpg',
 'mira-kompakt-390.jpg',
 'mira-kompakt-1440.jpg',
 'review-rundum-320-password.jpg',
 'review-rundum-1440-password.jpg',
 'review-rundum-320-protected-photo.jpg',
 'review-rundum-1440-protected-photo.jpg',
 'AUTH002-receipt-setup-webkit-390.png',
 'review-communication-owner-320.jpg',
 'review-communication-customer-320.jpg',
 'review-communication-owner-1440.jpg',
 'review-communication-customer-1440.jpg',
 'review-kundenstart-320-request.jpg',
 'review-kundenstart-390-request.jpg',
 'review-kundenstart-1440-request.jpg',
 'review-kundenstart-1440-password.jpg',
 'review-assistenz-quickentry-320.jpg',
 'review-assistenz-quickentry-1440.jpg',
 'review-assistenz-mail-320.jpg',
 'review-assistenz-mail-1440.jpg',
 'review-assistenz-calendar-320.jpg',
 'review-assistenz-calendar-1440.jpg',
 'review-assistenz-receipt-320.jpg',
 'review-assistenz-reminders-320.jpg',
 'review-assistenz-camera-320.jpg',
 'review-assistenz-review-320.jpg'
];
for(const name of files){
 let bytes;
 try{bytes=await readFile(resolve('test-results',name));}
 catch(error){if(error.code==='ENOENT'){console.log('REVIEW_IMAGE_MISSING:'+name);continue;}throw error;}
 if(bytes.length>300000)throw Error('Kompakter Prüfnachweis überschreitet die feste Ausgabegrenze: '+name);
 const mime=name.endsWith('.png')?'image/png':'image/jpeg';
 const valid=mime==='image/png'?bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.subarray(-8,-4).toString('ascii')==='IEND':bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217;
 if(!valid)throw Error('Ausgewählter Prüfnachweis ist kein vollständiges Bild des erwarteten Formats: '+name);
 console.log('WG_REVIEW_IMAGE:'+JSON.stringify({name,mime,scope:'synthetic-browser-fixture',sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,data:bytes.toString('base64')}));
}
