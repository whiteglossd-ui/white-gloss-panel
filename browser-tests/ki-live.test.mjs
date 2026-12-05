import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin} from './harness.mjs';

for(const width of [390,1440])test('Mira hears, speaks and yields the floor at '+width,async t=>{
  const {page,env,errors}=await browserFixture(t,{viewport:{width,height:850},mobile:width<500});
  env.STANDALONE_AUTH='true';
  page.setDefaultTimeout(12000);
  await page.route('**/api/ki-assistent',route=>route.fulfill({json:{ok:true,ai:{live:'gemini',ready:true,speech:true},voice:{ready:false}}}));
  // Exercise the real AudioContext, resampler, worklet and playback scheduler.
  // Only the microphone source and the remote provider are synthetic.
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      const ctx=new AudioContext(),dest=ctx.createMediaStreamDestination(),osc=ctx.createOscillator(),gain=ctx.createGain();
      gain.gain.value=0.07;osc.connect(gain);gain.connect(dest);osc.start();await ctx.resume();
      window.miraTestTrack=dest.stream.getAudioTracks()[0];return dest.stream;
    };
  });
  let ws,pcmFrames=0;
  await page.routeWebSocket('**/api/ki-assistent/live',socket=>{
    ws=socket;socket.onMessage(frame=>{if(Buffer.isBuffer(frame)&&frame.length===1440)pcmFrames++;});
    socket.send(JSON.stringify({type:'ready'}));
  });
  await page.goto(origin+'/');
  await page.locator('.ki-fab:visible,[data-ki-mobile]:visible').first().click();
  const talk=page.locator('[data-ki-talk]'),status=page.locator('[data-ki-status]');
  await page.getByText('Mit Mira sprechen · Gemini',{exact:true}).click();
  await status.filter({hasText:'Mira hört zu'}).waitFor();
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
