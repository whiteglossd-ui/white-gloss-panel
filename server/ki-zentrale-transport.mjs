// Ausgehende Verbindung zu n8n: nur HTTPS, keine Weiterleitung, keine Adressen im eigenen Netz, kleine Antworten.
// Die geprüfte IP-Adresse ist dieselbe, mit der verbunden wird (kein zweiter DNS-Abruf dazwischen).
import {request} from 'node:https';
import {lookup} from 'node:dns';
import {BlockList,isIP} from 'node:net';
import {AppError,need} from '../src/domain.mjs';

const gesperrt=new BlockList();
for(const [netz,bits] of /** @type {[string,number][]} */([['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',4],['240.0.0.0',4]]))gesperrt.addSubnet(netz,bits,'ipv4');
for(const [netz,bits] of /** @type {[string,number][]} */([['::',127],['fc00::',7],['fe80::',10],['ff00::',8],['64:ff9b::',96]]))gesperrt.addSubnet(netz,bits,'ipv6');
export function oeffentlicheIp(ip){
  const art=isIP(ip);if(!art)return false;
  const alt=/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if(alt)return oeffentlicheIp(alt[1]);
  return !gesperrt.check(ip,art===4?'ipv4':'ipv6');
}
/** Prüft eine von Lars eingegebene Adresse und gibt sie bereinigt zurück. */
export function pruefeAdresse(value,was){
  let url;try{url=new URL(String(value??'').trim());}catch{throw new AppError(was+': Bitte die ganze Adresse mit https:// einfügen.');}
  need(url.protocol==='https:',was+': Die Adresse muss mit https:// beginnen.');
  need(!url.username&&!url.password,was+': Bitte ohne Benutzername und Passwort.');
  const host=url.hostname.replace(/^\[|\]$/g,'');
  need(isIP(host)?oeffentlicheIp(host):host.includes('.')&&!/\.(?:local|internal|localhost|lan|home)$/i.test(host),was+': Diese Adresse ist aus dem Internet nicht erreichbar.');
  need(url.href.length<=500,was+': Die Adresse ist zu lang.');
  url.hash='';return url.href;
}
const geprueft=(host,options,callback)=>lookup(host,{...options,all:true},(error,/** @type {any} */ liste)=>{
  if(error)return callback(error);
  if(!liste.length||liste.some(item=>!oeffentlicheIp(item.address)))return callback(new Error('Adresse gesperrt'));
  if(options.all)return callback(null,liste);
  callback(null,liste[0].address,liste[0].family);
});
/** @returns {Promise<{status:number,text:string}>} */
export function sendeHttps(adresse,{text,headers={},timeoutMs=10000}){
  return new Promise((resolve,reject)=>{
    const url=new URL(pruefeAdresse(adresse,'Webhook-Adresse'));
    const anfrage=request(url,{method:'POST',lookup:geprueft,headers:{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(text),'User-Agent':'White-Gloss-Panel',...headers},signal:AbortSignal.timeout(timeoutMs)},antwort=>{
      const teile=[];let groesse=0;
      antwort.on('data',teil=>{groesse+=teil.length;if(groesse>65536)antwort.destroy(new Error('Antwort zu groß'));else teile.push(teil);});
      antwort.on('error',reject);
      antwort.on('end',()=>resolve({status:antwort.statusCode??0,text:Buffer.concat(teile).toString('utf8')}));
    });
    anfrage.on('error',reject);anfrage.end(text);
  });
}
