import {need} from '../src/domain.mjs';

const root='https://gmail.googleapis.com/gmail/v1/users/me/';
const messageIdPattern=/^[a-f0-9]{1,32}$/i;
const historyIdPattern=/^\d{1,32}$/;
const maxBytes=25*1024*1024;
const validId=value=>typeof value==='string'&&messageIdPattern.test(value);
const validCursor=value=>typeof value==='string'&&historyIdPattern.test(value);

export function gmailHistorySchema(env){
  env.DB.sql.exec(`CREATE TABLE IF NOT EXISTS mailbox_gmail_history(
    account_id INTEGER PRIMARY KEY, history_id TEXT, bootstrap_id TEXT, page_token TEXT)`);
}

export const isGmailLocator=validity=>typeof validity==='string'&&validity.startsWith('gmail:')&&validId(validity.slice(6));

async function gmailGet(accessToken,path,params={},missingAllowed=false){
  const url=new URL(path,root);url.search=new URLSearchParams(params).toString();
  const response=await fetch(url.href,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+accessToken}});
  if(missingAllowed&&response.status===404){await response.body?.cancel();return null;}
  need(response.ok,'Gmail-Lesezugriff fehlgeschlagen (HTTP '+response.status+').',502);
  const data=await response.json().catch(()=>null);
  need(data&&typeof data==='object'&&!Array.isArray(data),'Gmail hat keine lesbare Antwort geliefert.',502);
  return data;
}

export async function gmailProfile(accessToken,email){
  const profile=await gmailGet(accessToken,'profile',{fields:'emailAddress,historyId'});
  need(validCursor(profile.historyId)&&String(profile.emailAddress).toLowerCase()===email,'Gmail-Profil oder Verlaufsstand stimmt nicht mit dem Postfach überein.',502);
  return profile;
}

export async function gmailMessage(accessToken,id){
  need(validId(id),'Gmail-Nachrichtenkennung ist ungültig.',502);
  const message=await gmailGet(accessToken,'messages/'+id,{format:'raw',fields:'id,raw,sizeEstimate,labelIds'},true);
  if(!message)return null;
  need(message.id===id&&Array.isArray(message.labelIds),'Gmail-Nachricht nicht bestätigt.',502);
  if(Number(message.sizeEstimate)>maxBytes||typeof message.raw==='string'&&message.raw.length>Math.ceil(maxBytes/3)*4)return null;
  need(typeof message.raw==='string'&&/^[a-zA-Z0-9_-]+={0,2}$/.test(message.raw),'Gmail-Nachricht konnte nicht als Original gelesen werden.',502);
  return {bytes:Buffer.from(message.raw,'base64url'),inbox:message.labelIds.includes('INBOX')};
}

function pageToken(page){
  const token=page.nextPageToken;
  need(token===undefined||typeof token==='string'&&token.length>0&&token.length<=4000,'Gmail-Seitenkennung ist ungültig.',502);
  return token??null;
}

// Store only the page actually processed. If anything fails, re-read that page
// with the same stable Gmail message identifiers on the next run.
export async function syncGmailHistory(env,{row,accessToken,append}){
  const db=env.DB.sql;
  let state=db.prepare('SELECT history_id,bootstrap_id,page_token FROM mailbox_gmail_history WHERE account_id=?').get(row.id);
  need(state,'Gmail-Delta-Abruf ist für dieses Konto nicht eingerichtet.',409);
  const checkpoint=(historyId,bootstrapId,token)=>{
    const changed=db.prepare(`UPDATE mailbox_gmail_history SET history_id=?,bootstrap_id=?,page_token=?
      WHERE account_id=? AND history_id IS ? AND bootstrap_id IS ? AND page_token IS ?
      AND EXISTS(SELECT 1 FROM mailbox_accounts WHERE id=? AND updated_at=?)`)
      .run(historyId,bootstrapId,token,row.id,state.history_id,state.bootstrap_id,state.page_token,row.id,row.updated_at);
    need(changed.changes===1,'Gmail-Postfach wurde inzwischen geändert. Abruf wird später fortgesetzt.',409);
    state={history_id:historyId,bootstrap_id:bootstrapId,page_token:token};
  };
  const tally={checked:0,imported:0,skipped:0};
  let items=[],next=null,newHistory=null;
  if(state.history_id){
    const page=await gmailGet(accessToken,'history',{startHistoryId:state.history_id,maxResults:'50',labelId:'INBOX',...(state.page_token?{pageToken:state.page_token}:{})},true);
    if(page){
      next=pageToken(page);
      need(validCursor(page.historyId),'Gmail hat keinen gültigen Verlaufsstand geliefert.',502);
      items=(page.history??[]).flatMap(entry=>[...(entry.messagesAdded??[]),...(entry.labelsAdded??[]).filter(label=>label.labelIds?.includes('INBOX'))].map(change=>change.message));
      newHistory=next?state.history_id:page.historyId;
    }else{
      // Gmail expires history cursors. Rebuild from its inbox without dropping
      // local history, and only advance after the full paginated scan.
      checkpoint(null,null,null);
    }
  }
  if(!state.history_id){
    if(!state.bootstrap_id){
      const profile=await gmailProfile(accessToken,row.email);
      checkpoint(null,profile.historyId,null);
    }
    const page=await gmailGet(accessToken,'messages',{labelIds:'INBOX',maxResults:'50',fields:'messages(id),nextPageToken',...(state.page_token?{pageToken:state.page_token}:{})});
    next=pageToken(page);items=page.messages??[];newHistory=next?null:state.bootstrap_id;
  }
  const ids=new Set(items.map(item=>item?.id));
  need([...ids].every(validId)&&ids.size<=1000,'Gmail-Nachrichtenliste ist ungültig oder zu groß.',502);
  for(const id of ids){
    tally.checked++;
    const result=await append(id,()=>gmailMessage(accessToken,id));
    if(result)tally.imported++;else tally.skipped++;
  }
  checkpoint(newHistory,newHistory?null:state.bootstrap_id,next);
  return {...tally,more:Boolean(next)};
}
