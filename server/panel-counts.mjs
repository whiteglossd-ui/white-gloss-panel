// Einzige Zählerquelle des Panels. Startseite „Heute“, Glocke, untere Leiste, Postfach-Abzeichen und
// Browser-Tab-Titel lesen ausschließlich diese Zahlen. Die Antwort enthält nur Zahlen, keine Kundendaten.
// Lesen löst keinen Anbieterzugriff, keine Nachricht und keine Statusänderung aus.
import {buildActionCenter} from '../src/action-center.mjs';
import {setting} from '../src/worker.mjs';
import {need,CLOSED_STATES} from '../src/domain.mjs';
import {smartMailActionCount} from './mail-categories.mjs';
import {folderCounts} from './mailbox-center.mjs';
import {unreadCount} from './chat.mjs';
import {whatsappUnreadCount} from './whatsapp.mjs';
import {overviewWork} from './overview-work.mjs';
import {radar} from './finance-workspace.mjs';

// Rechnung überfällig, Abrechnen offen und fällige Mahnstufe sind Zahlungen. Alles andere in der
// Arbeitsliste (Auftragsschritte, Kundenwünsche, Widerrufe, Zustell- und Kanzlei-Hinweise) gehört zu den Aufträgen.
// Wartet nur der Kunde (Stufe „waiting“), ist das keine eigene Arbeit und zählt nicht mit.
const PAYMENT_KINDS=new Set(['invoice-overdue','invoice-missing','dunning']);
const READ_KEY='notificationsReadAt';
// Abgeschlossene Aufträge: gleiche Regel wie public/chef-cockpit.mjs, damit Zahl und Heute-Liste übereinstimmen.
const FINISHED_STATES=new Set([...CLOSED_STATES,'Bezahlt','Erledigt']);

async function areaOrders(env,synthetic){
  const rows=(await env.DB.prepare("SELECT id,wg,status,data FROM orders WHERE synthetic=? AND json_extract(data,'$.trash.deletedAt') IS NULL ORDER BY updated_at DESC LIMIT 3000").bind(synthetic?1:0).all()).results;
  return rows.map(row=>({...JSON.parse(row.data),id:row.id,wg:row.wg,status:row.status}));
}

// Gleiche Auswahl wie /api/portal-admin/requests: offene Kundenwünsche beider Tabellen, neueste 100.
async function openRequests(env,synthetic){
  const select=(table,kind)=>env.DB.prepare(`SELECT r.id,r.order_id orderId,r.created_at createdAt,${kind} kind FROM ${table} r JOIN orders o ON o.id=r.order_id
    WHERE r.status='offen' AND o.synthetic=? AND json_extract(o.data,'$.trash.deletedAt') IS NULL ORDER BY r.created_at DESC LIMIT 100`).bind(synthetic?1:0).all();
  const [regular,changes]=await Promise.all([select('portal_requests','r.kind'),select('portal_change_requests',"'details'")]);
  return [...regular.results,...changes.results].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).slice(0,100)
    .map(row=>({id:row.id,orderId:row.orderId,kind:row.kind,status:'offen',synthetic:Boolean(synthetic),createdAt:row.createdAt}));
}

// Sechste Quelle „Aufgaben, Termine, Bank-Warnung“. Sie zählt genau das, was die Heute-Liste als Zeile zeigt:
//  - offene Aufgaben, die heute oder früher fällig sind (erledigte, künftige und undatierte nicht),
//  - Kalendertermine, die heute stattfinden, auch mehrtägige (Notizen nicht). Termine, die schon als „Termin heute“
//    eines Auftrags zählen, und Termine abgeschlossener Aufträge werden nicht doppelt gezählt,
//  - die Bank-Warnung „Abgelehnte Zahlungen“, einmal, solange eine abgelehnte Zahlung der letzten 24 Stunden ungeprüft ist.
// Das Lesen löst keinen Bankabruf aus, es liest nur bereits gespeicherte Daten. Externe Google-Kalender zählen nicht.
async function plannerWork(env,{synthetic,today,plan,orders}){
  const area=synthetic?1:0;
  const tasks=(await env.DB.prepare('SELECT COUNT(*) n FROM mail_tasks WHERE synthetic=? AND done=0 AND due_date IS NOT NULL AND due_date<=?').bind(area,today).first()).n;
  const rows=(await env.DB.prepare(`SELECT o.id orderId FROM day_planner_entries p
    LEFT JOIN orders o ON o.id=p.order_id AND o.synthetic=p.synthetic AND json_extract(o.data,'$.trash.deletedAt') IS NULL
    WHERE p.synthetic=? AND p.kind='event' AND p.day<=? AND COALESCE(p.end_day,p.day)>=?`).bind(area,today,today).all()).results;
  const booked=new Set(plan.items.filter(item=>item.kind==='appointment-today').map(item=>item.orderId));
  const finished=new Set(orders.filter(order=>FINISHED_STATES.has(order.status)).map(order=>order.id));
  const events=rows.filter(row=>!booked.has(row.orderId)&&!finished.has(row.orderId)).length;
  const bank=synthetic?0:Number((await radar(env)).alerts.length>0);
  return Number(tasks)+events+bank;
}

// Nur die eine Einstellung lesen: Die übrigen Einstellungen enthalten Zugangsdaten und werden hier nicht gebraucht.
async function readMark(env){
  const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(READ_KEY).first();
  return row?Number(JSON.parse(row.value))||0:0;
}

export async function panelCounts(env,{synthetic=false,now=new Date()}={}){
  const area=synthetic?1:0;
  const [orders,requests,finance,mail,chat,whatsapp,config,mailFolders]=await Promise.all([
    areaOrders(env,synthetic),openRequests(env,synthetic),synthetic?null:overviewWork(env,now),
    smartMailActionCount(env,area),unreadCount(env,synthetic),whatsappUnreadCount(env,synthetic),readMark(env),folderCounts(env,area)]);
  const plan=buildActionCenter(orders,now,{synthetic,portalRequests:requests,finance});
  const planner=await plannerWork(env,{synthetic,today:plan.today,plan,orders});
  let steps=0,payments=0;
  for(const item of plan.items){
    if(item.level==='waiting')continue;
    if(PAYMENT_KINDS.has(item.kind))payments++;else steps++;
  }
  return {orders:steps,mail,chat,whatsapp,payments,planner,total:steps+mail+chat+whatsapp+payments+planner,readAt:config,mailUnread:mailFolders.Unread.total};
}

// Gelesen-Status der Benachrichtigungen liegt auf dem Server, damit Handy und Rechner dasselbe zeigen.
export async function markNotificationsRead(env,now=Date.now()){
  await setting(env,READ_KEY,now);
  return {readAt:now};
}

const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});

export async function handlePanelCounts(env,request,isOwner){
  const url=new URL(request.url);
  if(url.pathname!=='/api/panel/counts'&&url.pathname!=='/api/panel/notifications-read')return null;
  need(isOwner,'Nur für den Betreiber.',403);
  if(url.pathname==='/api/panel/counts'){
    need(request.method==='GET','Nur GET erlaubt.',405);
    return json(await panelCounts(env,{synthetic:url.searchParams.get('test')==='true'}));
  }
  need(request.method==='POST','Nur POST erlaubt.',405);
  need(request.headers.get('origin')===url.origin,'Ungültiger Ursprung.',403);
  return json(await markNotificationsRead(env));
}
