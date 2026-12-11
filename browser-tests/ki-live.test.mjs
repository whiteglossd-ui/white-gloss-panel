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
  ws.send(JSON.stringify({type:'panel-command',text:'Wie geht es mit der Anfrage weiter?',result:{plan:{action:'crm_answer',
    reply:'Prüfe zuerst die Anfrage.',question:''},candidates:[],notice:''}}));
  await status.filter({hasText:'Prüfe zuerst die Anfrage.'}).waitFor();
  assert.equal(await page.evaluate(()=>window.miraTestTrack.readyState),'live');
  const sentBefore=pcmFrames;
  await new Promise((resolve,reject)=>{
    const limit=Date.now()+6000;
    const poll=()=>pcmFrames>sentBefore?resolve():Date.now()>limit?reject(Error('Panelaktion hat die native Sitzung beendet.')):setTimeout(poll,40);poll();
  });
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
  await dialog.locator('.mira-approval-card').getByRole('button',{name:'Ausführen',exact:true}).click();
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

test('Mira reviews a registration PDF in the selected order before saving to the vehicle record',async t=>{
  const {page,env,seedOrder,origin,errors}=await browserFixture(t,{viewport:{width:390,height:850}});
  const {saveCustomer}=await import('../src/customers.mjs');
  const customer=await saveCustomer(env,{customer:{name:'Mira Aktenprüfung'}},false);
  const order=await seedOrder({source:{name:'Mira Aktenprüfung',vehicle:'',plate:''}});
  await env.DB.prepare('INSERT INTO customer_orders(order_id,customer_id) VALUES(?,?)').bind(order.id,customer.id).run();
  await page.route('**/api/ki-assistent/image-analysis?kind=registration',async route=>{
    assert.equal(route.request().headers()['content-type'],'application/pdf');
    assert.equal(route.request().postDataBuffer().subarray(0,5).toString(),'%PDF-');
    await route.fulfill({json:{kind:'registration',fields:{summary:'Teil I',holderName:'Halter Test',
      plate:'BB WG 67',manufacturer:'VW',model:'Golf',vin:'WVWZZZ1KZ6W000001',firstRegistered:'2024-02-29'}}});
  });
  await page.goto(origin+'/#auftrag='+order.id);
  await page.getByRole('button',{name:'Mira-Chat öffnen',exact:true}).click();
  await page.getByText('Datei und Kamera',{exact:true}).click();
  await page.locator('[data-mira-vision-kind]').selectOption('registration');
  await page.locator('[data-mira-vision-photos]').setInputFiles({name:'Teil-I-Test.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.6')});
  await page.getByRole('button',{name:'Komprimierte Bilder an KI senden',exact:true}).click();
  const apply=page.getByRole('button',{name:'Geprüfte Daten am Auftrag übernehmen',exact:true});
  await apply.waitFor();
  assert.equal(await page.getByLabel('Marke',{exact:true}).inputValue(),'VW');
  assert.equal((await env.DB.prepare('SELECT vehicle_id FROM customer_orders WHERE order_id=?').bind(order.id).first()).vehicle_id,null);
  await page.getByLabel('Halter',{exact:true}).fill('Halter korrigiert');
  await apply.click();
  await page.locator('.mira-approval-card').getByRole('button',{name:'Ausführen',exact:true}).click();
  await page.getByText('Fahrzeugschein am Auftrag gespeichert.',{exact:true}).waitFor();
  const vehicle=await env.DB.prepare("SELECT v.data FROM customer_orders c JOIN vehicles v ON v.id=c.vehicle_id WHERE c.order_id=?").bind(order.id).first();
  assert.equal(JSON.parse(vehicle.data).holderName,'Halter korrigiert');
  assert.deepEqual(errors,[]);
});

test('Mira calendar proposal reserves a slot only after clicking the displayed approval',async t=>{
  const {page,env,seedOrder,origin,errors}=await browserFixture(t,{viewport:{width:1440,height:850}});
  const order=await seedOrder({appointment:null});
  await page.goto(origin+'/#auftrag='+order.id);
  await page.getByRole('button',{name:'Mira-Chat öffnen',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Mira'});
  await dialog.getByLabel('Was soll Mira für dich tun?').fill('Termin buchen: 2090-10-17 11:00, 60 Minuten');
  await dialog.getByRole('button',{name:'An Mira',exact:true}).click();
  const confirm=dialog.getByRole('button',{name:'Termin freigeben',exact:true});
  await confirm.waitFor();
  assert.equal(await env.DB.prepare('SELECT * FROM appointments WHERE order_id=?').bind(order.id).first(),null);
  await confirm.click();
  await dialog.getByText('Termin im Panel gespeichert. Es wurde keine Nachricht versendet.',{exact:true}).waitFor();
  assert.equal((await env.DB.prepare('SELECT start FROM appointments WHERE order_id=?').bind(order.id).first()).start,'2090-10-17T09:00:00.000Z');
  await dialog.getByRole('button',{name:'Rückgängig',exact:true}).click();
  await dialog.getByText('Aktion rückgängig gemacht.').waitFor();
  assert.equal(await env.DB.prepare('SELECT * FROM appointments WHERE order_id=?').bind(order.id).first(),null);
  assert.deepEqual(errors,[]);
});

test('Mira stores and undoes an approved task draft from the panel',async t=>{
  const {page,env,origin,errors}=await browserFixture(t,{viewport:{width:390,height:850}});
  await page.goto(origin+'/');
  await page.getByRole('button',{name:'Mira-Chat öffnen',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Mira'});
  await dialog.getByLabel('Was soll Mira für dich tun?').fill('Aufgabenentwurf: Frist aus Browser-Test prüfen');
  await dialog.getByRole('button',{name:'An Mira',exact:true}).click();
  const approve=dialog.getByRole('button',{name:'Aufgabenentwurf speichern',exact:true});
  await approve.waitFor();
  const stored=()=>env.DB.prepare("SELECT id FROM mail_tasks WHERE title='Frist aus Browser-Test prüfen'").first();
  assert.equal(await stored(),null);
  await approve.click();
  await dialog.getByText('Aufgabe gespeichert.',{exact:false}).waitFor();
  assert.ok(await stored());
  await dialog.getByRole('button',{name:'Rückgängig',exact:true}).click();
  await dialog.getByText('Aktion rückgängig gemacht.',{exact:true}).waitFor();
  assert.equal(await stored(),null);
  assert.deepEqual(errors,[]);
});

for(const viewport of [{width:390,height:844},{width:1440,height:900}])test('Proaktiven Entwurf im Tagescockpit bearbeiten und verwerfen bei '+viewport.width,async t=>{
  const {page,env,origin}=await browserFixture(t,{viewport});
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('miraSkills',?)").bind(JSON.stringify({automation:{autoDraft:true}})).run();
  const id='1435893c-e9cb-4e1f-ba93-66f449739df2';
  await env.DB.prepare('INSERT INTO mira_proposals(id,identity,kind,source,thread,synthetic,recipient,title,body,details,created) VALUES(?,?,?,?,?,0,?,?,?,?,?)')
    .bind(id,id,'lead',id,id,'kontakt@example.invalid','Antwort auf Terminanfrage','Gerne vereinbaren wir einen Termin.','[]',Date.now()).run();
  await page.goto(origin+'/');
  await page.locator('#today-proposals summary').click();
  const card=page.locator('#today-proposals article').filter({hasText:'Antwort auf Terminanfrage'});
  await card.getByRole('button',{name:'Öffnen →'}).click();
  await card.getByLabel('Nachrichtenentwurf').fill('Neuer Vorschlag');
  const fits=await card.evaluate(el=>{const r=el.getBoundingClientRect();return [...el.querySelectorAll('button,textarea')].every(item=>{const b=item.getBoundingClientRect();return b.left>=r.left-1&&b.right<=r.right+1;});});assert.ok(fits);
  await card.getByRole('button',{name:'Verwerfen'}).click();await card.waitFor({state:'detached'});
  assert.equal((await env.DB.prepare('SELECT state FROM mira_proposals WHERE id=?').bind(id).first()).state,'discarded');
});
