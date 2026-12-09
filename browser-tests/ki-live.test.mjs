import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {digest} from '../server/auth.mjs';
import {browserFixture,owner} from './harness.mjs';

for(const width of [390,1440])test('Mira hears, speaks and yields the floor at '+width,async t=>{
  // AudioWorklet fetches modules in its own browser scope. Serve the production
  // module over the harness's real CI-only TLS connection.
  const {page,env,context,origin,errors}=await browserFixture(t,{identity:null,httpsTransport:true,viewport:{width,height:850},mobile:width<500});
  const session=randomBytes(32).toString('hex');
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(session),owner,Date.now()+3600000,Date.now()).run();
  await context.addCookies([{name:'__Host-wg-session',value:session,url:origin,secure:true,httpOnly:true,sameSite:'Lax'}]);
  const diagnostics=[];
  page.on('console',message=>{if(message.type()==='error')diagnostics.push(message.text().slice(0,200));});
  page.on('requestfailed',req=>diagnostics.push(new URL(req.url()).pathname+' '+req.failure()?.errorText));
  page.setDefaultTimeout(12000);
  await page.route('**/api/ki-assistent',route=>route.fulfill({json:{ok:true,ai:{live:'gemini',ready:true,speech:true},voice:{ready:false}}}));
  // Exercise the real AudioContext, resampler, worklet and playback scheduler.
  // Only the microphone source and the remote provider are synthetic.
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      window.miraTestStage='Mikrofon angefordert';
      const ctx=new AudioContext(),dest=ctx.createMediaStreamDestination(),osc=ctx.createOscillator(),gain=ctx.createGain();
      gain.gain.value=0.07;osc.connect(gain);gain.connect(dest);osc.start();await ctx.resume();
      window.miraTestStage='Mikrofon geöffnet';
      window.miraTestTrack=dest.stream.getAudioTracks()[0];return dest.stream;
    };
  });
  let ws,pcmFrames=0;
  await page.routeWebSocket('**/api/ki-assistent/live',socket=>{
    ws=socket;socket.onMessage(frame=>{if(Buffer.isBuffer(frame)&&frame.length===1440)pcmFrames++;});
    setTimeout(()=>socket.send(JSON.stringify({type:'ready'})),100);
  });
  await page.goto(origin+'/');
  await page.locator('[data-ki-mobile]:visible').first().click();
  const talk=page.locator('[data-ki-talk]'),status=page.locator('[data-ki-status]');
  await page.getByText('Mit Mira sprechen · Gemini',{exact:true}).click();
  try{await status.filter({hasText:'Mira hört zu'}).waitFor();}
  catch(error){t.diagnostic(JSON.stringify({phase:await status.textContent(),mic:await page.evaluate(()=>window.miraTestStage||'vor Mikrofon'),websocket:Boolean(ws),diagnostics,errors}));throw error;}
  await new Promise((resolve,reject)=>{
    const limit=Date.now()+6000;
    const poll=()=>pcmFrames?resolve():Date.now()>limit?reject(Error('Mikrofon liefert kein PCM')):setTimeout(poll,40);poll();
  });
  ws.send(Buffer.alloc(96000));await status.filter({hasText:'Mira spricht'}).waitFor();
  ws.send(JSON.stringify({type:'interrupted'}));await status.filter({hasText:'Ich höre zu'}).waitFor();
  await talk.click();await status.filter({hasText:'Gespräch beendet'}).waitFor();
  assert.equal(await page.evaluate(()=>window.miraTestTrack.readyState),'ended');
  assert.equal(await talk.getAttribute('aria-pressed'),'false');
  assert.deepEqual(errors,[]);
});

test('Mira invoice draft logs an action, supports Undo and shows no legacy panel',async t=>{
  const {page,env,seedOrder,errors,origin}=await browserFixture(t,{viewport:{width:390,height:850}});
  const order=await seedOrder({status:'Erledigt'});
  await page.goto(origin+'/#auftrag='+order.id);
  await page.getByRole('button',{name:'Mira-Chat öffnen',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Mira'});
  await dialog.getByLabel('Was soll Mira für dich tun?').fill('Füg bei der Rechnung spontan noch Ozonbehandlung für 65 Euro hinzu');
  await dialog.getByRole('button',{name:'An Mira',exact:true}).click();
  await dialog.getByRole('button',{name:'Zusatzposition im Entwurf speichern'}).click();
  await dialog.getByText('Zusatzposition im Entwurf gespeichert.',{exact:false}).waitFor();
  await dialog.getByText('Mira-Aktionslog',{exact:true}).click();
  const log=dialog.locator('[data-mira-actions]');
  await log.getByRole('button',{name:'Rückgängig',exact:true}).click();
  await log.getByText(/rückgängig gemacht/).waitFor();
  const row=await env.DB.prepare("SELECT json_extract(data,'$.invoiceDraft') draft,json_extract(data,'$.invoice') invoice FROM orders WHERE id=?").bind(order.id).first();
  assert.equal(row.draft,null);assert.equal(row.invoice,null);
  assert.equal(await dialog.locator('[data-dot-shortcut]').count(),0);
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.deepEqual(errors,[]);
});

test('Mira scales a large synthetic batch picture before the Vision request',async t=>{
  const {page,origin,errors}=await browserFixture(t,{viewport:{width:390,height:850}});
  const sizes=[];
  await page.route('**/api/ki-assistent/image-analysis?*',async route=>{
    const data=route.request().postDataBuffer();
    sizes.push(data.length);
    assert.equal(route.request().headers()['content-type'],'image/jpeg');
    assert.equal(route.request().headers()['x-mira-confirmed'],'true');
    assert.equal(data[0],255);assert.equal(data[1],216);
    assert.ok(data.length<=450000);
    await route.fulfill({json:{kind:'vehicle',fields:{summary:'Synthetische Sichtprüfung'}}});
  });
  await page.goto(origin+'/');
  await page.getByRole('button',{name:'Mira-Chat öffnen',exact:true}).click();
  await page.getByText('Datei und Kamera',{exact:true}).click();
  const encoded=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=2800;canvas.height=1900;
    const context=canvas.getContext('2d');const image=context.createImageData(canvas.width,canvas.height);
    for(let i=0;i<image.data.length;i+=4){image.data[i]=(i*17+(i>>6))&255;image.data[i+1]=(i*7+(i>>13))&255;image.data[i+2]=i>>11;image.data[i+3]=255;}
    context.putImageData(image,0,0);return canvas.toDataURL('image/png').split(',')[1];
  });
  const image=Buffer.from(encoded,'base64');
  await page.locator('[data-mira-vision-photos]').setInputFiles(Array.from({length:5},(_,i)=>({name:'Test-'+i+'.png',mimeType:'image/png',buffer:image})));
  await page.getByRole('button',{name:'Komprimierte Bilder an KI senden',exact:true}).click();
  await page.getByText(/5 Bilder geprüft/).waitFor();
  assert.equal(sizes.length,5);
  assert.deepEqual(errors,[]);
});
