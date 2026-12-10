import test from 'node:test';
import {checkChatReply} from './whatsapp-reply-flow.mjs';

for(const viewport of [{width:900,height:900},{width:1280,height:850},{width:1440,height:900},{width:1920,height:1080}])
  test(`Panelchat und WhatsApp bei ${viewport.width}×${viewport.height}`,t=>checkChatReply(t,viewport));
