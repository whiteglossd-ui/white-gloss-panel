import {createHash,randomBytes} from 'node:crypto';
import {McpError} from './mcp-auth.mjs';

const key='dotHandoffPilot';
const ttl=15*60*1000;
const ticketPattern=/^[a-f0-9]{32}$/u;
const digest=value=>createHash('sha256').update(value).digest('hex');
const demo={synthetic:true,reference:'DOT-DEMO-001',vehicle:'VW Golf (fiktiv)',service:'Classic',status:'Preis prüfen'};

// Deliberately never receives an order ID or reads the orders/customer tables.
export async function makeDotHandoffPilotDraft(env){
  const token=randomBytes(16).toString('hex');
  const value=JSON.stringify({hash:digest(token),expiresAt:Date.now()+ttl});
  await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key,value).run();
  return {to:'',subject:'White-Gloss · Dot-Paneltest · '+token,text:'Interner Panel-Test. Keine Kundendaten. Die Testreferenz steht im Betreff.'};
}

export async function readDotHandoffPilot(env,token){
  const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
  const ticket=row?JSON.parse(row.value):null;
  if(!ticketPattern.test(token)||!ticket||!Number.isSafeInteger(ticket.expiresAt)||ticket.expiresAt<=Date.now()||ticket.hash!==digest(token)){
    throw new McpError('Testübergabe nicht verfügbar oder abgelaufen.');
  }
  return {...demo};
}
