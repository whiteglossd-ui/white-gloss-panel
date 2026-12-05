// One ordered writer per message. Only unsaved keystrokes are retained in the current tab.
export function replyAutosave({api,synthetic,changed}){
  const entries=new Map();
  const key=id=>'wg-inline-reply-'+Number(synthetic)+'-'+id;
  function persist(e){
    try{
      if(e.dirty)globalThis.sessionStorage.setItem(key(e.id),JSON.stringify({text:e.text,base:e.base,attempt:e.attempt}));
      else globalThis.sessionStorage.removeItem(key(e.id));
    }catch{/* Server saving remains available. */}
  }
  function load(id,draft){
    let e=entries.get(id);
    if(e?.dirty)return;
    e={id,text:draft?.text??'',base:draft?.version??null,draftId:draft?.id??null,dirty:false};
    entries.set(id,e);
    let pending;
    try{pending=JSON.parse(globalThis.sessionStorage.getItem(key(id)));}catch{/* No pending reply. */}
    if(typeof pending?.text!=='string')return;
    if(pending.text===e.text){persist(e);return;}
    e.text=pending.text;e.dirty=true;
    if(e.base!==pending.base&&e.base!==pending.attempt){e.conflict=true;e.remote=draft;}
    else schedule(e);
  }
  function schedule(e){
    clearTimeout(e.timer);
    if(!e.conflict)e.timer=setTimeout(()=>{void flush(e.id).catch(()=>{});},350);
  }
  async function flush(id){
    const e=entries.get(id);if(!e)return null;
    clearTimeout(e.timer);
    if(e.writing)return e.writing;
    e.writing=(async()=>{
      while(e.dirty){
        if(e.conflict)throw Error('Der Entwurf wurde in einem anderen Fenster geändert.');
        const value=e.text,version=crypto.randomUUID();e.attempt=version;persist(e);
        const result=await api('/reply-draft',{messageId:id,text:value,before:e.base,version});
        if(result.conflict){
          if((result.draft?.text??'')!==value){e.conflict=true;e.remote=result.draft;throw Error('Entwurf in einem anderen Fenster geändert.');}
        }
        e.draftId=result.draft?.id??null;e.base=result.draft?.version??null;e.dirty=e.text!==value;e.attempt=null;e.error='';persist(e);
      }
      return e.draftId;
    })();
    try{return await e.writing;}catch(error){e.error=error.message;throw error;}
    finally{e.writing=null;changed(id);}
  }
  return {load,flush,get:id=>entries.get(id)?.text??'',state:id=>entries.get(id),
    edit(id,value){const e=entries.get(id);if(!e)return;e.text=value;e.dirty=true;e.error='';persist(e);schedule(e);},
    resolve(id,keep){const e=entries.get(id);if(!e?.conflict)return;e.base=e.remote?.version??null;e.draftId=e.remote?.id??null;
      if(!keep)e.text=e.remote?.text??'';e.conflict=false;e.dirty=keep;e.error='';persist(e);if(keep)schedule(e);},
    delete(id){const e=entries.get(id);if(e){clearTimeout(e.timer);e.dirty=false;persist(e);entries.delete(id);}}
  };
}
