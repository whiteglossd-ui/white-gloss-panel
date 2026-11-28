import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {keyboardState,chatHosts} from '../public/mobile-keyboard.js';

test('on-screen keyboard is detected only while typing on a phone without pinch zoom',()=>{
  const base={innerHeight:844,viewportHeight:500,scale:1,typing:true,narrow:true};
  assert.equal(keyboardState(base),true);
  assert.equal(keyboardState({...base,typing:false}),false,'no focused field');
  assert.equal(keyboardState({...base,narrow:false}),false,'desktop width');
  assert.equal(keyboardState({...base,scale:2}),false,'pinch zoom shrinks the visual viewport too');
  assert.equal(keyboardState({...base,viewportHeight:780}),false,'address bar change stays below threshold');
});

test('keyboard layout hides the dock and pins chats to the visible area',()=>{
  const css=readFileSync('public/chat.css','utf8');
  assert.match(css,/html\.kb-open \.mobile-dock\{display:none\}/);
  assert.match(css,/\.kb-chat-host\{position:fixed;[^}]*top:var\(--vv-top,0px\);height:var\(--vv-height,100dvh\)!important/);
  for(const host of ['.wa-chat','.messages-panel-thread','.chat-page .chat-shell'])assert.ok(chatHosts.includes(host),host);
  assert.match(readFileSync('public/app.js','utf8'),/installMobileKeyboard\(\);/);
  assert.match(readFileSync('public/kunde-chat.js','utf8'),/installMobileKeyboard\(\);/);
});
