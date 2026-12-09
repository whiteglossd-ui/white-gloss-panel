import {stageMiraApproval,confirmMiraApproval,cancelMiraApproval} from './approvals.mjs';
import {nativePanelSummary,previewMiraNativeAction} from './orchestrator.mjs';

const affirmative=/^ja(?:\s*,?\s*mach das)?[.!]?$/iu;
const negative=/^(?:nein|stopp|abbrechen)[.!]?$/iu;

export function createNativeApprovals(env,{session,valid,notify,now=Date.now,preview=previewMiraNativeAction}){
  let pending=null,busy=false,closed=false,generation=0;
  async function clear(){
    generation++;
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
      return {reply:action.tool==='invoice.supplement.issue'?'Nachtragsrechnung '+result.number+' wurde ausgestellt. Es wurde keine E-Mail versendet.':(result.reply??'Die Nachricht wurde dem Versanddienst übergeben.')};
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
          return closed||version!==generation?null:summary;
        }
        const tool=result.tool??'invoice.supplement.issue';
        const staged=await stageMiraApproval(env,session,context.synthetic,tool,result.input);
        if(closed||version!==generation){await cancelMiraApproval(env,session,context.synthetic,staged.id);return null;}
        const action={...staged,tool,orderId:context.orderId,synthetic:context.synthetic,ready:false,summary:result.summary,timer:null};
        pending=action;
        action.timer=setTimeout(()=>void clear().catch(()=>{}),Math.max(1,staged.expiresAt-now()));
        notify({type:'approval',id:staged.id,summary:result.summary,details:result.details,expiresAt:staged.expiresAt});
        return {reply:result.summary+' Möchtest du das freigeben?',approval:true};
      }catch(error){return {reply:error?.status<500?error.message:'Die Freigabe konnte nicht vorbereitet werden.'};}
      finally{busy=false;}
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
