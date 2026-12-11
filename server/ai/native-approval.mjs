import {stageMiraApproval,confirmMiraApproval,cancelMiraApproval} from './approvals.mjs';
import {nativePanelSummary,previewMiraNativeAction} from './orchestrator.mjs';

const affirmative=/^ja(?:\s*,?\s*mach das)?[.!]?$/iu;
const negative=/^(?:nein|stopp|abbrechen)[.!]?$/iu;

export function createNativeApprovals(env,{session,valid,notify,now=Date.now,preview=previewMiraNativeAction}){
  let pending=null,busy=false,closed=false,generation=0,history=[];
  async function clear(){
    generation++;history=[];
    const action=pending;pending=null;
    if(!action)return;
    clearTimeout(action.timer);
    notify({type:'approval-done',id:action.id});
    await cancelMiraApproval(env,session,action.synthetic,action.id);
  }
  async function decide(context,id,approved){
    const action=pending;
    if(closed||busy||!action||action.id!==id)return null;
    if(action.expiresAt<=now()||action.synthetic!==context.synthetic||action.orderId!==context.orderId||!approved){
      await clear();return {reply:'Die Freigabe wurde abgebrochen.'};
    }
    busy=true;
    try{
      if(!await valid()||closed||pending!==action)return null;
      pending=null;clearTimeout(action.timer);notify({type:'approval-done',id});
      const result=await confirmMiraApproval(env,session,action.synthetic,id);
      return {reply:action.tool==='invoice.supplement.issue'?'Nachtragsrechnung '+result.number+' wurde ausgestellt. Es wurde keine E-Mail versendet.':(result.reply??(['mail.send','whatsapp.send'].includes(action.tool)?'Die Nachricht wurde dem Versanddienst übergeben.':'Aktion ausgeführt.'))};
    }catch{
      return {reply:'Ich kann die Ausführung nicht bestätigen. Bitte zuerst den Anbieterstatus prüfen.'};
    }finally{busy=false;}
  }
  return {
    async propose(transcript,context){
      if(closed||busy||!await valid()||closed||busy)return null;
      const version=generation;
      if(pending)return {reply:'Es wartet bereits eine Aktion auf deine Freigabe.'};
      busy=true;
      try{
        const result=await preview(env,transcript,context.orderId,context.synthetic);
        if(closed||version!==generation)return null;
        if(!result){
          const summary=await nativePanelSummary(env,transcript,context);
          if(closed||version!==generation)return null;
          if(summary)return summary;
          const {localKiAction}=await import('../../src/ki-assistent-actions.mjs');
          // These existing panel flows need the selected message or other UI context.
          // Ask the browser to present the action, never drop or restart the microphone session.
          if(localKiAction(transcript)){
            notify({type:'panel-command',text:transcript});
            return {reply:'Ich zeige das Ergebnis im Panel.'};
          }
          const {planCommand}=await import('../ki-assistent.mjs');
          const planned=await planCommand(env,{text:transcript,orderId:context.orderId,confirmed:true,history,page:context.page},context.synthetic,session);
          if(closed||version!==generation||!await valid()||closed||version!==generation)return null;
          const question=planned.plan.action==='unclear'?planned.plan.question:'';
          history=question?[...history,{user:transcript,answer:question}].slice(-4):[];
          notify({type:'panel-command',text:transcript,result:planned});
          return {reply:question||(planned.plan.action==='crm_answer'?planned.plan.reply:'Der Vorschlag steht im Panel. Es wurde nichts versendet.')};
        }
        const tool=result.tool??'invoice.supplement.issue';
        const staged=await stageMiraApproval(env,session,context.synthetic,tool,result.input,null,result.summary);
        if(closed||version!==generation){await cancelMiraApproval(env,session,context.synthetic,staged.id);return null;}
        const action={...staged,tool,orderId:context.orderId,synthetic:context.synthetic,ready:false,summary:result.summary,timer:null};
        pending=action;
        action.timer=setTimeout(()=>void clear().catch(()=>{}),Math.max(1,staged.expiresAt-now()));
        notify({type:'approval',id:staged.id,summary:result.summary,details:result.details,expiresAt:staged.expiresAt});
        return {reply:result.summary+' Möchtest du das freigeben?',approval:true};
      }catch(error){return {reply:error?.status<500?error.message:'Die Freigabe konnte nicht vorbereitet werden.'};}
      finally{busy=false;}
    },
    async arm(id,context){
      if(closed||busy||pending||!await valid()||closed||busy||pending)return null;
      const version=generation;
      busy=true;
      try{
        const row=await env.DB.prepare(`SELECT tool,input,expires_at FROM mira_approvals WHERE id=? AND session_hash=? AND synthetic=?
          AND state='pending' AND canceled_at IS NULL AND expires_at>?`).bind(id,session,Number(context.synthetic),now()).first();
        if(closed||version!==generation)return null;
        if(!row)return {reply:'Diese Freigabe ist nicht mehr verfügbar.'};
        const input=JSON.parse(row.input);
        if(input.orderId&&input.orderId!==context.orderId)return {reply:'Bitte zuerst den zugehörigen Auftrag öffnen.'};
        const action={id,tool:row.tool,orderId:context.orderId,synthetic:context.synthetic,expiresAt:row.expires_at,ready:false,timer:null};
        pending=action;
        action.timer=setTimeout(()=>void clear().catch(()=>{}),Math.max(1,row.expires_at-now()));
        return {reply:'Prüfe die sichtbare Zusammenfassung im Panel. Sage anschließend Ja oder Nein.'};
      }finally{busy=false;}
    },
    presented(){if(pending)pending.ready=true;},
    hasPending(){return !!pending;},
    async transcript(text,context){
      if(!pending)return null;
      if(negative.test(text))return decide(context,pending.id,false);
      if(affirmative.test(text)&&pending.ready)return decide(context,pending.id,true);
      if(affirmative.test(text))return {reply:'Bitte warte auf die Zusammenfassung und bestätige anschließend.'};
      return {reply:'Keine Freigabe erkannt. Sage „Ja“ oder „Nein“.'};
    },
    click(id,context){return decide(context,id,true);},
    contextChanged(){void clear().catch(()=>{});},
    close(){closed=true;void clear().catch(()=>{});}
  };
}
