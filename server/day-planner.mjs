import {randomUUID} from 'node:crypto';
import {need} from '../src/domain.mjs';

const root='/api/day-planner';
const categories=new Set(['work','bad-seven','private']);
const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const dayMs=86400000;
export function isPlannerDay(day){
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
  const date=new Date(day+'T00:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().slice(0,10)===day;
}
const clean=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
const response=value=>Response.json(value,{headers:{'Cache-Control':'no-store'}});

export async function dayPlannerSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS day_planner_entries(
    id TEXT PRIMARY KEY, synthetic INTEGER NOT NULL, day TEXT NOT NULL, category TEXT NOT NULL,
    kind TEXT NOT NULL, title TEXT NOT NULL, start TEXT, end TEXT, note TEXT NOT NULL, order_id TEXT, end_day TEXT
  )`).run();
  const columns=(await env.DB.prepare('PRAGMA table_info(day_planner_entries)').all()).results;
  if(!columns.some(column=>column.name==='end_day'))await env.DB.prepare('ALTER TABLE day_planner_entries ADD COLUMN end_day TEXT').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS day_planner_day ON day_planner_entries(synthetic,day,start)').run();
}
export async function handleDayPlanner(env,request,isOwner){
  need(isOwner,'Nur für den Betreiber.',403);
  const url=new URL(request.url),path=url.pathname,synthetic=url.searchParams.get('test')==='true'?1:0;
  if(path===root&&request.method==='GET'){
    const from=url.searchParams.get('from'),to=url.searchParams.get('to');
    need(isPlannerDay(from)&&isPlannerDay(to)&&to>=from&&Date.parse(to)-Date.parse(from)<=42*dayMs,'Kalenderzeitraum ist ungültig.');
    const entries=(await env.DB.prepare(`SELECT p.id,p.day,COALESCE(p.end_day,p.day) endDay,p.category,p.kind,p.title,p.start,p.end,p.note,o.id orderId,o.wg
      FROM day_planner_entries p LEFT JOIN orders o ON o.id=p.order_id AND o.synthetic=p.synthetic AND json_extract(o.data,'$.trash.deletedAt') IS NULL
      WHERE p.synthetic=? AND p.day<=? AND COALESCE(p.end_day,p.day)>=? ORDER BY p.day,p.start,p.id`).bind(synthetic,to,from).all()).results;
    const due=url.searchParams.get('due')==='true'&&from===to;
    const tasks=(await env.DB.prepare(`SELECT t.id,t.title,t.body note,t.due_date day,t.due_time start,
      t.done,t.important,t.remind,t.task_type type,o.id orderId,o.wg
      FROM mail_tasks t LEFT JOIN orders o ON o.id=t.order_id AND o.synthetic=t.synthetic AND json_extract(o.data,'$.trash.deletedAt') IS NULL
      WHERE t.synthetic=? AND ((t.due_date BETWEEN ? AND ?) OR (?=1 AND t.done=0 AND t.due_date<?))
      ORDER BY t.due_date,t.due_time,t.id ${due?'LIMIT 150':''}`).bind(synthetic,from,to,Number(due),from).all()).results;
    const undated=(await env.DB.prepare('SELECT count(*) n FROM mail_tasks WHERE synthetic=? AND done=0 AND due_date IS NULL').bind(synthetic).first()).n;
    return response({entries,tasks,undated});
  }
  need(request.method==='POST'&&(path===root||path===root+'/delete'),'Ungültige Kalenderaktion.',405);
  need(request.headers.get('origin')===env.PANEL_ORIGIN&&request.headers.get('content-type')?.startsWith('application/json'),'Ungültiger Ursprung.',403);
  need(Number(request.headers.get('content-length')??0)<=32000,'Anfrage zu groß.',413);
  const raw=await request.text();need(raw.length<=32000,'Anfrage zu groß.',413);
  let input;try{input=JSON.parse(raw);}catch{input=null;}
  need(input&&typeof input==='object'&&!Array.isArray(input),'Kalendereintrag ist ungültig.');
  const id=input.id||randomUUID();
  need(typeof id==='string'&&uuid.test(id),'Kalendereintrag ist ungültig.');
  if(path.endsWith('/delete')){
    need(input.id,'Kalendereintrag fehlt.');
    const result=await env.DB.prepare('DELETE FROM day_planner_entries WHERE id=? AND synthetic=?').bind(id,synthetic).run();
    need(result.meta.changes,'Kalendereintrag nicht gefunden.',404);
    return response({ok:true,id});
  }
  const {day,category,kind}=input,title=clean(input.title,200),note=clean(input.note,4000);
  const endDay=input.endDay===''||input.endDay==null?day:input.endDay;
  const start=input.start||null,end=input.end||null,orderId=input.orderId||null;
  need(isPlannerDay(day)&&categories.has(category)&&['event','note'].includes(kind)&&title,'Datum, Kategorie, Typ und Titel prüfen.');
  need(isPlannerDay(endDay)&&endDay>=day,'Das Enddatum darf nicht vor dem Startdatum liegen.');
  need((!start||(typeof start==='string'&&clock.test(start)))&&(!end||(typeof end==='string'&&clock.test(end))),'Uhrzeit ist ungültig.');
  need(endDay!==day||!end||(start&&end>start),'Die Endzeit muss am gleichen Tag nach der Startzeit liegen.');
  if(orderId){
    need(category==='work'&&typeof orderId==='string'&&uuid.test(orderId),'Aufträge lassen sich nur unter Arbeit verknüpfen.');
    need(await env.DB.prepare("SELECT id FROM orders WHERE id=? AND synthetic=? AND json_extract(data,'$.trash.deletedAt') IS NULL").bind(orderId,synthetic).first(),'Auftrag nicht gefunden.',404);
  }
  if(input.id){
    const result=await env.DB.prepare('UPDATE day_planner_entries SET day=?,end_day=?,category=?,kind=?,title=?,start=?,end=?,note=?,order_id=? WHERE id=? AND synthetic=?').bind(day,endDay,category,kind,title,start,end,note,orderId,id,synthetic).run();
    need(result.meta.changes,'Kalendereintrag nicht gefunden.',404);
  }else await env.DB.prepare('INSERT INTO day_planner_entries(id,synthetic,day,end_day,category,kind,title,start,end,note,order_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(id,synthetic,day,endDay,category,kind,title,start,end,note,orderId).run();
  return response({ok:true,id});
}
