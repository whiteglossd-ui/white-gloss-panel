import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {crc32,deflateSync} from 'node:zlib';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
const pdf=Buffer.from('%PDF-1.7\nsynthetic assistant receipt\n%%EOF');
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
function providerResult(result){return {id:'resp_synthetic',status:'completed',model:'synthetic-vision',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]};}
async function fixture(t,adapter){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body,options){files.set(id,{body:new Uint8Array(body),httpMetadata:options?.httpMetadata??{}});},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')},ASSISTANT_ADAPTERS:adapter};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const customerRaw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(customerRaw),'customer@example.invalid',Date.now()+3600000,Date.now()).run();
  const as=(path,role='owner',init={})=>app.fetch(new Request(origin+path,{...init,headers:{origin,cookie:'__Host-wg-session='+(role==='owner'?raw:customerRaw),...init.headers}}));
  const call=(path,body,role='owner')=>as(path,role,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {env,app,as,call,files};
}
async function settings(f,options={}){const response=await f.call('/api/assistant/settings',{apiKey:'synthetic-assistant-secret',model:'synthetic-vision',dataApproved:true,...options});assert.equal(response.status,200,await response.text());assert.equal((await f.call('/api/assistant/check',{})).status,200);}
async function receipt(f){const id=randomUUID(),at=new Date().toISOString();await f.files.set(id,{body:pdf,httpMetadata:{contentType:'application/pdf'}});await f.env.DB.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').bind(id,0,'Lieferant.pdf','application/pdf',sha256(pdf),pdf.length,at,'PANEL').run();return id;}

test('assistant credentials stay encrypted and connection check sends no customer content',async t=>{
  const checks=[],analyses=[];const f=await fixture(t,{async check(config){checks.push(config);},async analyze(){analyses.push(true);}});
  await f.call('/api/assistant/settings',{apiKey:'synthetic-assistant-secret',model:'synthetic-vision',dataApproved:true});
  const stored=await f.env.DB.prepare('SELECT * FROM assistant_settings WHERE id=1').first();assert.equal(stored.api_key.includes('synthetic-assistant-secret'),false);
  const view=await (await f.call('/api/assistant')).json();assert.equal(JSON.stringify(view).includes('synthetic-assistant-secret'),false);assert.equal(view.settings.verifiedAt,null);
  assert.equal((await f.call('/api/assistant/check',{})).status,200);assert.equal(checks.length,1);assert.equal(analyses.length,0);
  assert.equal((await f.call('/api/assistant',undefined,'customer')).status,403);
});

test('receipt analysis is an immutable suggestion and never classifies or posts the receipt',async t=>{
  const requests=[];const f=await fixture(t,{async check(){},async analyze(config,payload){requests.push({config,payload});return providerResult({category:'CLEANING_SUPPLIES',paymentPath:'UNKNOWN',amountMinor:11900,documentDate:'2026-10-17',partner:'Synthetischer Lieferant',note:'Bitte Zahlungsweg prüfen.',confidence:0.82,warnings:['Mehrwertsteuer nicht separat geprüft']});}});
  await settings(f);const id=await receipt(f),requestId=randomUUID(),input={requestId,kind:'receipt',sourceId:id,confirmed:true};
  const response=await f.call('/api/assistant/analyze',input),raw=await response.text();assert.equal(response.status,200,raw);const first=JSON.parse(raw);assert.equal(first.suggestion.result.amountMinor,11900);assert.equal(first.suggestion.result.category,'CLEANING_SUPPLIES');
  assert.match(requests[0].payload.input[0].content[0].file_data,/^data:application\/pdf;base64,/);assert.equal(requests[0].payload.store,false);assert.equal(requests[0].payload.text.format.type,'json_schema');
  const duplicate=await (await f.call('/api/assistant/analyze',input)).json();assert.equal(duplicate.duplicate,true);assert.equal(requests.length,1);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_classifications').first()).n,0);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_events').first()).n,0);
  const listed=await (await f.call('/api/assistant?source='+id)).json();assert.equal(listed.suggestions.length,1);assert.equal(listed.suggestions[0].id,first.suggestion.id);
});

test('text correction requires explicit data release and does not alter an order',async t=>{
  const f=await fixture(t,{async check(){},async analyze(){return providerResult({correctedText:'Guten Tag, bitte schicken Sie uns Fotos.',changes:['Rechtschreibung korrigiert'],note:'Nur Formulierung angepasst.'});}});
  const id=randomUUID(),data={id,wg:'WG-1',version:1,status:'Preise prüfen',synthetic:false,source:{name:'Testkunde'},notes:[],payments:[]};await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(id,data.wg,data.status,JSON.stringify(data),new Date().toISOString(),'test','fixture').run();const auditBefore=(await f.env.DB.prepare('SELECT COUNT(*) n FROM audit').first()).n;
  assert.equal((await f.call('/api/assistant/analyze',{requestId:randomUUID(),kind:'text',text:'Guten Tag bite schicken sie uns Fotos.',confirmed:true})).status,409);
  await settings(f);assert.equal((await f.call('/api/assistant/analyze',{requestId:randomUUID(),kind:'text',text:'Guten Tag bite schicken sie uns Fotos.'})).status,400);
  const result=await (await f.call('/api/assistant/analyze',{requestId:randomUUID(),kind:'text',text:'Guten Tag bite schicken sie uns Fotos.',confirmed:true})).json();assert.equal(result.suggestion.result.correctedText,'Guten Tag, bitte schicken Sie uns Fotos.');
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM audit').first()).n,auditBefore);assert.deepEqual(JSON.parse((await f.env.DB.prepare('SELECT data FROM orders').first()).data),data);
});

test('Gemini structured output receive the required correction fields and empty corrections fail closed',async t=>{
  const f=await fixture(t,{async check(){}}),calls=[];
  await f.call('/api/assistant/settings',{provider:'gemini',apiKey:'synthetic-assistant-secret',model:'gemini-3.1-flash-lite',dataApproved:true});
  await f.call('/api/assistant/check',{});
  t.mock.method(globalThis,'fetch',async(_url,options)=>{calls.push(JSON.parse(options.body));return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({correctedText:'Das Auto ist sauber.',changes:['Satzanfang korrigiert'],note:''})}]}}]});});
  const request={requestId:randomUUID(),kind:'text',text:'das Auto ist sauber.',confirmed:true};
  const response=await f.call('/api/assistant/analyze',request);assert.equal(response.status,200);
  assert.equal((await response.json()).suggestion.result.correctedText,'Das Auto ist sauber.');
  const instruction=JSON.stringify(calls[0].generationConfig.responseJsonSchema);
  for(const field of ['correctedText','changes','note','required'])assert.ok(instruction.includes('"'+field+'"'),field+' is missing from provider contract');
  t.mock.method(globalThis,'fetch',async()=>Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"korrigierter_text":"Das Auto ist sauber."}'}]}}]}));
  assert.equal((await f.call('/api/assistant/analyze',{...request,requestId:randomUUID()})).status,502);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM assistant_suggestions').first()).n,1);
});

test('vehicle analysis is limited to an owned image and validates provider output',async t=>{
  let fail=false;const f=await fixture(t,{async check(){},async analyze(){return fail?{id:'resp_bad',status:'completed',output:[{type:'message',content:[{type:'refusal',refusal:'Nicht möglich'}]}]}:providerResult({conditionSummary:'Leichte oberflächliche Spuren sichtbar.',findings:[{area:'Tür',observation:'Feine Spuren im reflektierten Licht',severity:'leicht',calculationHint:'Vor Ort Lack und Tiefe prüfen'}],uncertainties:['Foto zeigt nur einen Ausschnitt'],calculationNote:'Kein Festpreis aus dem Foto ableiten.'});}});
  await settings(f);const orderId=randomUUID(),assetId=randomUUID(),data={id:orderId,wg:'WG-2',version:1,status:'Preise prüfen',synthetic:false,source:{name:'Testkunde'},notes:[],payments:[]},image=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(100,1),Buffer.from([0xff,0xd9])]);await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(orderId,data.wg,data.status,JSON.stringify(data),new Date().toISOString(),'test','fixture').run();await f.env.DB.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').bind(assetId,orderId,'booking','image/jpeg',sha256(image),image.length,new Date().toISOString()).run();await f.files.set(assetId,{body:image,httpMetadata:{contentType:'image/jpeg'}});
  assert.equal((await f.call('/api/assistant/analyze',{requestId:randomUUID(),kind:'vehicle',sourceId:randomUUID(),confirmed:true})).status,404);
  const response=await f.call('/api/assistant/analyze',{requestId:randomUUID(),kind:'vehicle',sourceId:assetId,confirmed:true}),raw=await response.text();assert.equal(response.status,200,raw);const result=JSON.parse(raw);assert.equal(result.suggestion.result.findings[0].area,'Tür');assert.equal(result.suggestion.sourceHash,sha256(image));
  fail=true;
  const cached=await f.call('/api/assistant/analyze',{requestId:randomUUID(),kind:'vehicle',sourceId:assetId,confirmed:true});
  assert.equal((await cached.json()).duplicate,true);
  const nextId=randomUUID();await f.env.DB.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').bind(nextId,orderId,'booking','image/jpeg',sha256(image),image.length,new Date().toISOString()).run();f.files.set(nextId,{body:image,httpMetadata:{contentType:'image/jpeg'}});
  assert.equal((await f.call('/api/assistant/analyze',{requestId:randomUUID(),kind:'vehicle',sourceId:nextId,confirmed:true})).status,502);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM assistant_suggestions').first()).n,1);
});

test('assistant can use another provider and rejects an unsafe address',async t=>{
  const checks=[];const f=await fixture(t,{async check(config){checks.push(config);}});
  assert.equal((await f.call('/api/assistant/settings',{provider:'compatible',baseUrl:'http://ki.example',apiKey:'synthetic-assistant-secret',model:'other-model',dataApproved:true})).status,400);
  assert.equal((await f.call('/api/assistant/settings',{provider:'compatible',baseUrl:'https://user:secret@ki.example',apiKey:'synthetic-assistant-secret',model:'other-model',dataApproved:true})).status,400);
  assert.equal((await f.call('/api/assistant/settings',{provider:'openai',baseUrl:'https://ki.example',apiKey:'synthetic-assistant-secret',model:'gpt-6-astra',dataApproved:true})).status,400);
  const saved=await f.call('/api/assistant/settings',{provider:'xai',model:'grok-4',apiKey:'synthetic-assistant-secret',dataApproved:true});
  assert.equal(saved.status,200);
  const view=await (await f.call('/api/assistant')).json();
  assert.equal(view.settings.provider,'xai');assert.equal(view.settings.baseUrl,'');
  assert.equal(JSON.stringify(view).includes('synthetic-assistant-secret'),false);
  assert.ok(view.settings.providers.some(item=>item.id==='compatible'));
  assert.deepEqual(view.settings.providers.find(item=>item.id==='xai').models,['grok-4','grok-3']);
  assert.deepEqual(view.settings.providers.find(item=>item.id==='gemini').models,['gemini-3.1-flash-lite','gemini-2.5-flash','gemini-3.8-flash','gemini-2.5-flash-lite']);
  assert.equal((await f.call('/api/assistant/check',{})).status,200);
  assert.equal(checks[0].provider,'xai');assert.equal(checks[0].base,'https://api.x.ai/v1');assert.equal(checks[0].mode,'chat');
});

test('gemini reads one pdf receipt and other chat providers still refuse it',async()=>{
  const {completeAssistant,GEMINI_FLASH}=await import('../server/assistant.mjs');
  const file='data:application/pdf;base64,'+Buffer.from('%PDF-1.7 synthetic').toString('base64');
  const schema={type:'object',properties:{category:{type:'string',enum:['UNCLEAR','RENT']},amountMinor:{type:['integer','null']}},required:['category','amountMinor']};
  const payload={model:'gemini-3.8-flash',input:[{role:'user',content:[{type:'input_file',filename:'beleg.pdf',file_data:file},{type:'input_text',text:'Lies den Beleg'}]}],text:{format:{type:'json_schema',schema}}};
  const calls=[];
  const original=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify({responseId:'native_1',candidates:[{finishReason:'STOP',content:{parts:[{text:'{"ok":true}'}]}}]}),{status:200});};
  try{
    const data=await completeAssistant({},{provider:'gemini',model:GEMINI_FLASH,apiKey:'gemini-test-key'},payload);
    assert.equal(data.status,'completed');
    assert.equal(data.output[0].content[0].text,'{"ok":true}');
    assert.equal(calls.length,1);
    assert.equal(calls[0].url,'https://generativelanguage.googleapis.com/v1beta/models/'+GEMINI_FLASH+':generateContent');
    assert.equal(calls[0].url.includes('key='),false);
    assert.equal(calls[0].options.headers['x-goog-api-key'],'gemini-test-key');
    assert.equal(calls[0].options.headers.Authorization,undefined);
    const body=JSON.parse(calls[0].options.body);
    assert.equal(body.contents[0].parts[0].inlineData.mimeType,'application/pdf');
    assert.equal(body.contents[0].parts[0].inlineData.data.startsWith('data:'),false);
    assert.deepEqual(body.generationConfig.responseJsonSchema,schema);
    assert.equal(body.generationConfig.thinkingConfig.thinkingLevel,'minimal');
    await assert.rejects(()=>completeAssistant({},{provider:'xai',mode:'chat',base:'https://api.x.ai/v1',apiKey:'x'},payload),/Nur Gemini/);
  }finally{globalThis.fetch=original;}
});

test('request preview is owner-only and only confirmed review sends scoped evidence, then appears in briefing',async t=>{
  const calls=[];
  const f=await fixture(t,{async check(){},async analyze(config,payload){
    calls.push(payload);
    return providerResult({observations:['Feine Spuren an der Tür'],missing:['Foto vom Kofferraum fehlt'],uncertainties:['Licht ist schwach'],packageId:'premium',reason:'Innen und außen gewünscht.',draft:'Hallo, kannst du mir noch ein Foto vom Kofferraum schicken?'});
  }});
  await settings(f);
  const id=randomUUID(),other=randomUUID(),photo=randomUUID(),legacy=randomUUID(),at=new Date().toISOString();
  const data={id,wg:'WG-000010',version:1,status:'Preise prüfen',synthetic:false,source:{
    name:'Nicht übertragen',email:'private@example.invalid',phone:'privater Anrufkontakt',address:'private Abholadresse',
    vehicle:'BMW',package:'premium',note:'Innen und außen',
    extras:['Geruchsbehandlung mit Ozon','motor',' Historische Sonderleistung ','', {email:'private@example.invalid'}],
    extraIds:['ozon','felgen','ozon',null],raw:{internal:'private Rohdaten'},catalogQuote:{amountCents:99900}
  },notes:[],payments:[]};
  const seed=f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)');
  await seed.bind(id,data.wg,data.status,JSON.stringify(data),at,'test','fixture').run();
  await seed.bind(other,'WG-000011',data.status,JSON.stringify({...data,id:other}),at,'test','fixture').run();
  const image=Buffer.from('synthetic image');
  for(const [assetId,kind] of [[photo,'booking'],[legacy,'photo']]){
    await f.env.DB.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').bind(assetId,id,kind,'image/jpeg',sha256(image),image.length,at).run();
    f.files.set(assetId,{body:image});
  }
  const path='/api/request-review?order='+id;
  assert.equal((await f.call(path,undefined,'customer')).status,403);
  const initial=await (await f.call(path)).json();
  assert.equal(initial.checklist.photoCount,2);assert.deepEqual(initial.photos,[photo,legacy]);assert.equal(initial.review,null);assert.equal(calls.length,0);
  assert.equal((await f.call(path,{provider:'openai'})).status,400);
  assert.equal((await f.call(path,{provider:'gemini',revision:initial.provider.revision,confirmed:true})).status,409);
  const approved={provider:'openai',revision:initial.provider.revision,confirmed:true};
  assert.equal((await f.call(path,{...approved,revision:'outdated'})).status,409);
  assert.equal((await f.as(path,'owner',{method:'POST',headers:{origin:'https://other.example.invalid','Content-Type':'application/json'},body:JSON.stringify(approved)})).status,403);
  await f.env.DB.prepare('UPDATE assistant_settings SET data_approved=0 WHERE id=1').run();
  assert.equal((await f.call(path,approved)).status,409);
  const {verified_at}=await f.env.DB.prepare('SELECT verified_at FROM assistant_settings WHERE id=1').first();
  await f.env.DB.prepare('UPDATE assistant_settings SET data_approved=1,verified_at=NULL WHERE id=1').run();
  assert.equal((await f.call(path,approved)).status,409);
  await f.env.DB.prepare('UPDATE assistant_settings SET verified_at=? WHERE id=1').bind(verified_at).run();
  assert.equal(calls.length,0);
  const result=await f.call(path,approved);assert.equal(result.status,200,await result.clone().text());
  const {review}=await result.json();assert.equal(review.photosAnalyzed,2);assert.equal(review.packageId,'premium');
  assert.equal(calls.length,1);assert.equal(calls[0].store,false);
  assert.ok(calls[0].input[0].content.some(part=>part.type==='input_image'&&part.detail==='high'));
  const evidence=JSON.parse(calls[0].input[0].content[0].text.split('\n').at(-1));
  assert.deepEqual(evidence.inquiry,{vehicle:'BMW',requestedPackage:'White-Gloss Signature',note:'Innen und außen',
    extras:['Geruchsbehandlung mit Ozon','Motorraumreinigung','Historische Sonderleistung','Felgenreinigung und Versiegelung'],
    extraIds:['ozon','felgen']});
  assert.doesNotMatch(JSON.stringify(calls[0]),/private@example.invalid|Nicht übertragen|privater Anrufkontakt|private Abholadresse|private Rohdaten|99900/);
  const brief=await (await f.call('/api/request-review/briefing')).json();
  assert.deepEqual(brief.items.find(item=>item.orderId===id),{orderId:id,wg:data.wg,vehicle:'BMW',next:'Foto vom Kofferraum fehlt',draftReady:true});
  assert.equal((await f.env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(id).first()).data,JSON.stringify(data));
  await f.env.DB.prepare('UPDATE orders SET version=2 WHERE id=?').bind(id).run();
  assert.equal((await (await f.call(path)).json()).review,null);
});

test('only inquiry gallery originals are shown, counted in briefing and sent after approval',async t=>{
  const calls=[];
  const f=await fixture(t,{async check(){},async analyze(_config,payload){
    calls.push(payload);
    return providerResult({observations:['Fahrzeug sichtbar'],missing:[],uncertainties:[],packageId:'',reason:'',draft:'Danke für die Fotos.'});
  }});
  await settings(f);
  const at=new Date().toISOString();
  async function seedOrder(wg,synthetic,source){
    // All records are invented. The non-test lane is exercised only against the in-memory provider.
    const data={id:randomUUID(),wg,version:1,status:'Preise prüfen',synthetic,source,notes:[],payments:[]};
    await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)')
      .bind(data.id,wg,data.status,JSON.stringify(data),at,'test','fixture',Number(synthetic)).run();
    return data.id;
  }
  const id=await seedOrder('WG-000020',false,{email:'customer@example.invalid',vehicle:'Testwagen',extraIds:['ozon']});
  const other=await seedOrder('WG-000021',false,{vehicle:'Testwagen B',extras:['Historische Zusatzleistung']});
  const synthetic=await seedOrder('WG-TEST',true,{vehicle:'Testwagen C',extras:['Lederpflege']});
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64');
  const workPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNg+M8AAAICAQB7CYF4AAAAAElFTkSuQmCC','base64');
  async function upload(order,stage,role,body=png){
    const response=await f.as('/api/order-media/'+order+'?stage='+stage,role,{method:'POST',headers:{'Content-Type':'image/png'},body});
    assert.equal(response.status,200,await response.clone().text());
    return (await response.json()).id;
  }
  const inquiry=await upload(id,'inquiry','customer');
  const work=await upload(id,'work','owner',workPng);
  const foreign=await upload(other,'inquiry','owner');
  await upload(synthetic,'return','owner',workPng);
  const preview=await f.as('/api/order-media/'+id+'/'+inquiry+'?preview=true','customer',{method:'POST',headers:{'Content-Type':'image/png'},body:png});
  assert.equal(preview.status,200,await preview.text());
  const orphan=randomUUID();
  await f.env.DB.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').bind(orphan,id,'gallery','image/png',sha256(png),png.length,at).run();
  f.files.set(orphan,{body:png});
  const path='/api/request-review?order='+id;
  const initial=await (await f.call(path)).json();
  assert.deepEqual(initial.photos,[inquiry]);
  assert.equal(initial.checklist.photoCount,1);
  assert.deepEqual(initial.checklist.missing,[]);
  assert.deepEqual((await (await f.call(path.replace(id,other))).json()).photos,[foreign]);
  const briefPath='/api/request-review/briefing';
  assert.equal((await f.call(briefPath,undefined,'customer')).status,403);
  const brief=await (await f.call(briefPath)).json();
  assert.deepEqual(brief.items.find(item=>item.orderId===id),{orderId:id,wg:'WG-000020',vehicle:'Testwagen',next:'Anfrage und Fotos prüfen',draftReady:false});
  assert.equal(brief.items.some(item=>item.orderId===synthetic),false);
  const testBrief=await (await f.call(briefPath+'?test=true')).json();
  assert.deepEqual(testBrief.items.map(({orderId,next})=>[orderId,next]),[[synthetic,'Fahrzeugfotos nachfragen']]);
  const approved={provider:initial.provider.id,revision:initial.provider.revision,confirmed:true};
  assert.equal((await f.call('/api/request-review?test=true&order='+synthetic,approved)).status,409);
  assert.equal((await f.call(path,approved,'customer')).status,403);
  assert.equal(calls.length,0);

  const reads=[];
  let moveDuringRead=false;
  const get=f.env.BUCKET.get.bind(f.env.BUCKET);
  t.mock.method(f.env.BUCKET,'get',async assetId=>{
    reads.push(assetId);
    if(moveDuringRead&&assetId===inquiry)await f.env.DB.prepare("UPDATE order_media SET stage='work' WHERE asset_id=?").bind(assetId).run();
    return get(assetId);
  });
  const result=await f.call(path,approved);
  assert.equal(result.status,200,await result.clone().text());
  assert.equal((await result.json()).review.photosAnalyzed,1);
  assert.notEqual(work,inquiry);
  assert.deepEqual(reads,[inquiry]);
  const content=calls[0].input[0].content;
  assert.deepEqual(content.slice(1).map(part=>part.image_url),['data:image/png;base64,'+png.toString('base64')]);
  assert.deepEqual(JSON.parse(content[0].text.split('\n').at(-1)).inquiry,
    {vehicle:'Testwagen',extras:['Geruchsbehandlung mit Ozon'],extraIds:['ozon']});
  moveDuringRead=true;
  assert.equal((await f.call(path,approved)).status,409);
  assert.equal(calls.length,1);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM jobs').first()).n,0);
});

test('request review transfers large originals unchanged within the provider photo budget',async t=>{
  const calls=[];
  const f=await fixture(t,{async check(){},async analyze(config,payload){
    const images=payload.input[0].content.filter(part=>part.type==='input_image');
    calls.push({provider:config.provider,store:payload.store,details:images.map(part=>part.detail),
      hashes:images.map(part=>sha256(Buffer.from(part.image_url.split(',')[1],'base64')))});
    return providerResult({observations:[],missing:[],uncertainties:[],packageId:'',reason:'',draft:''});
  }});
  function syntheticPng(width,height,compact=false){
    const chunk=(type,data)=>{
      const buffer=Buffer.alloc(data.length+12);
      buffer.writeUInt32BE(data.length);buffer.write(type,4);data.copy(buffer,8);
      buffer.writeUInt32BE(crc32(buffer.subarray(4,-4)),buffer.length-4);
      return buffer;
    };
    const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);
    header[8]=compact?1:8;header[9]=compact?0:2;
    const rowBytes=compact?Math.ceil(width/8):width*3;
    return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
      chunk('IDAT',deflateSync(Buffer.alloc(height*(rowBytes+1)),{level:compact?6:0})),chunk('IEND',Buffer.alloc(0))]);
  }
  const large=syntheticPng(2500,1700),small=syntheticPng(1,1),oversizedDimensions=syntheticPng(8000,6000,true);
  assert.ok(large.length>12000000&&large.length<14000000);
  const id=randomUUID(),at='2026-12-03T13:00:00Z';
  const data={id,wg:'WG-000030',version:1,status:'Preise prüfen',synthetic:false,source:{vehicle:'Testwagen'},notes:[],payments:[]};
  await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)')
    .bind(id,data.wg,data.status,JSON.stringify(data),at,'test','fixture').run();
  const ids=[],images=[null,large,large,large,small,oversizedDimensions,small];
  for(const [index,bytes] of images.entries()){
    const assetId=randomUUID();ids.push(assetId);
    await f.env.DB.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)')
      .bind(assetId,id,'booking','image/png',bytes?sha256(bytes):'',bytes?.length??20000001,new Date(Date.parse(at)-index*1000).toISOString()).run();
    if(bytes)f.files.set(assetId,{body:bytes});
  }
  const reads=[],get=f.env.BUCKET.get.bind(f.env.BUCKET);
  t.mock.method(f.env.BUCKET,'get',async assetId=>{reads.push(assetId);return get(assetId);});
  const path='/api/request-review?order='+id;
  for(const [provider,model,maxBytesPerPhoto,maxTotalBytes,indexes,details] of [
    ['openai','gpt-6-astra',20000000,32000000,[1,2,4,5],['original','original','original','high']],
    ['xai','grok-4',20000000,24000000,[1,4,5,6],['high','high','high','high']],
    ['gemini','gemini-2.5-flash',14000000,14000000,[1,4,5,6],['high','high','high','high']],
    ['mistral','pixtral-large-latest',9000000,14000000,[4,5,6],['high','high','high']],
    ['compatible','custom-vision',8000000,8000000,[4,5,6],['high','high','high']]
  ]){
    await settings(f,{provider,model,...(provider==='compatible'?{baseUrl:'https://ki.example.invalid'}:{})});
    const initial=await (await f.call(path)).json();
    assert.deepEqual(initial.provider.photoLimits,{maxPhotos:4,maxBytesPerPhoto,maxTotalBytes});
    reads.length=0;
    const response=await f.call(path,{provider,revision:initial.provider.revision,confirmed:true});
    assert.equal(response.status,200,await response.clone().text());
    assert.equal((await response.json()).review.photosAnalyzed,indexes.length);
    assert.deepEqual(reads,indexes.map(index=>ids[index]));
    assert.deepEqual(calls.at(-1),{provider,store:false,details,hashes:indexes.map(index=>sha256(images[index]))});
  }
});

test('original detail reads JPEG and WebP dimensions and falls back on unreadable headers',async()=>{
  const {requestPhotoDetail}=await import('../server/request-review-images.mjs');
  const config={provider:'openai',model:'gpt-6-astra'};
  const jpegHeader=Buffer.from('ffd8ffc0000b0806a409c401011100ffd9','hex');
  const webpHeader=Buffer.from('524946461600000057454250565038580a00000000000000c30900a30600','hex');
  for(const [bytes,mime] of [[jpegHeader,'image/jpeg'],[webpHeader,'image/webp']]){
    assert.equal(requestPhotoDetail(config,bytes,mime),'original');
    assert.equal(requestPhotoDetail(config,bytes.subarray(0,8),mime),'high');
  }
});

test('managed Gemini key migration preserves a previous encrypted key and is idempotent',async t=>{
  const {migrateGeminiKey,assistantCredentials,GEMINI_FLASH}=await import('../server/assistant.mjs');
  const f=await fixture(t,{async check(){}});
  await settings(f);
  const old=await f.env.DB.prepare('SELECT * FROM assistant_settings').first();
  delete f.env.ASSISTANT_ADAPTERS;
  await assert.rejects(assistantCredentials(f.env),/Gemini-Schlüssel/);
  f.env.GEMINI_API_KEY='mock-managed-gemini';
  await migrateGeminiKey(f.env);
  const first=await f.env.DB.prepare('SELECT * FROM assistant_settings').first();
  assert.equal(first.data_approved,old.data_approved);
  assert.equal(first.verified_at,null);
  assert.ok(!first.api_key.includes(f.env.GEMINI_API_KEY));
  assert.equal((await f.env.DB.prepare("SELECT encrypted_key FROM assistant_legacy_credentials WHERE provider='openai'").first()).encrypted_key,old.api_key);
  await migrateGeminiKey(f.env);
  assert.deepEqual(await f.env.DB.prepare('SELECT * FROM assistant_settings').first(),first);
  const {apiKey,config}=await assistantCredentials(f.env,'vision');
  assert.equal(apiKey,'mock-managed-gemini');
  assert.equal(config.provider,'gemini');
  assert.equal(config.model,GEMINI_FLASH);
});

test('Gemini image compression converts a large PNG to bounded JPEG and keeps original bytes',async()=>{
  const {PNG,jpeg}=await import('../dist/runtime/ai-images.mjs');
  const {compressGeminiPhoto}=await import('../server/ai/image-compression.mjs');
  const photo=PNG.sync.write({width:2000,height:1000,data:Buffer.alloc(2000*1000*4,160)});
  const before=sha256(photo),compressed=await compressGeminiPhoto(photo,'image/png');
  const {width,height}=jpeg.decode(compressed);
  assert.deepEqual([width,height],[1600,800]);
  assert.equal(sha256(photo),before);
});
