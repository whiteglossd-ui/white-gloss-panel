import test from 'node:test';
import assert from 'node:assert/strict';
import {nodeResponseHeaders} from '../server/http-headers.mjs';

test('production response headers preserve two separate secure cookies without a server',()=>{
 const response=new Response('{}',{headers:{'content-type':'application/json','cache-control':'no-store'}});
 const session='__Host-wg-session=synthetic-session; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400';
 const setup='__Host-wg-setup=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
 response.headers.append('set-cookie',session);response.headers.append('set-cookie',setup);
 const headers=nodeResponseHeaders(response);assert.deepEqual(headers['set-cookie'],[session,setup]);assert.equal(headers['content-type'],'application/json');assert.equal(headers['cache-control'],'no-store');
 assert.deepEqual(nodeResponseHeaders(new Response(null)),{});
});
