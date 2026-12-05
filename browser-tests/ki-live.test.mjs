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
  await page.locator('.ki-fab:visible,[data-ki-mobile]:visible').first().click();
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
