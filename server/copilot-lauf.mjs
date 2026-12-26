// Ein Lauf ist eine Nachricht von Lars mit allen Schritten. Er ist die Live-Anzeige („welche KI arbeitet“),
// die Liste der Unterchats und die Abrechnung je Aufgabe. Einträge werden nie gelöscht.
import {randomUUID} from 'node:crypto';
import {jetzt} from './ki-zentrale-speicher.mjs';

const lauf=row=>row?{id:row.id,status:row.status,schritte:JSON.parse(row.schritte),dollar:row.mikro/1e6,zeit:row.erstellt_am,geaendert:row.geaendert_am}:null;
export async function letzterLauf(env,projekt){return lauf(await env.DB.prepare('SELECT * FROM cp_laeufe WHERE projekt=? ORDER BY erstellt_am DESC,rowid DESC LIMIT 1').bind(projekt).first());}
/** Nach einem Neustart läuft nichts mehr. Das muss man sehen, statt ewig zu warten. */
export async function brecheLaeufeAb(env){await env.DB.prepare("UPDATE cp_laeufe SET status='abgebrochen',geaendert_am=? WHERE status='laeuft'").bind(jetzt()).run();}

export async function starteLauf(env,projekt){
  const id=randomUUID(),at=jetzt(),schritte=[];let mikro=0;
  await env.DB.prepare("INSERT INTO cp_laeufe(id,projekt,status,schritte,mikro,erstellt_am,geaendert_am) VALUES(?,?,'laeuft','[]',0,?,?)").bind(id,projekt,at,at).run();
  const speichere=(status='laeuft')=>env.DB.prepare('UPDATE cp_laeufe SET status=?,schritte=?,mikro=?,geaendert_am=? WHERE id=?').bind(status,JSON.stringify(schritte),mikro,jetzt(),id).run();
  return {
    id,schritte,get mikro(){return mikro;},
    /** Neuer Schritt, sichtbar als „läuft“. `art`: modell, werkzeug, agent oder pruefung. */
    async beginne(art,titel,modell=''){const s={nr:schritte.length+1,art,titel:String(titel).slice(0,120),modell,status:'laeuft',dollar:0,ergebnis:''};schritte.push(s);await speichere();return s;},
    async beende(s,{status='fertig',modell=s.modell,dollar=0,ergebnis=''}={}){mikro+=Math.round(dollar*1e6);Object.assign(s,{status,modell,dollar,ergebnis:String(ergebnis).slice(0,1500)});await speichere();},
    async schliesse(status){for(const s of schritte)if(s.status==='laeuft')s.status='fehler';await speichere(status);}
  };
}
