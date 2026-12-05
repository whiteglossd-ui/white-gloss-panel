// A single visible operator tab checks a small revision snapshot. Slow requests
// finish before the next check. The previous snapshot survives network failures.
export function startPanelRefresh({initial,read,apply}){
  let previous=initial,timer=null,running=false,again=false,stopped=false,delay=15000;
  const pending=new Set(['counts']);
  const visible=()=>!document.hidden&&navigator.onLine!==false&&!stopped;
  const schedule=ms=>{
    clearTimeout(timer);
    if(visible()){timer=setTimeout(poll,ms);timer.unref?.();}
  };
  async function poll(){
    if(!visible())return;
    if(running){again=true;return;}
    running=true;
    try{
      const next=await read();
      if(!visible())return;
      const groups=Object.keys(next.groups).filter(key=>!previous||previous.epoch!==next.epoch||previous.groups[key]!==next.groups[key]);
      previous=next;
      if(groups.length){
        for(const key of groups)pending.add(key);
        window.dispatchEvent(new window.CustomEvent('wg-panel-change',{detail:{groups}}));
      }
      if(pending.size){
        const batch=[...pending];
        for(const key of batch)pending.delete(key);
        try{for(const key of await apply(batch))pending.add(key);}
        catch(error){for(const key of batch)pending.add(key);throw error;}
      }
      delay=15000;
    }catch{delay=Math.min(delay*2,60000);}
    finally{running=false;schedule(again?0:delay);again=false;}
  }
  function wake(){if(running)again=true;else schedule(0);}
  function push(event){if(event.data?.type==='wg-incoming-message')wake();}
  document.addEventListener('visibilitychange',wake);
  window.addEventListener('focus',wake);
  window.addEventListener('online',wake);
  window.addEventListener('pageshow',wake);
  navigator.serviceWorker?.addEventListener?.('message',push);
  wake();
  return {
    areaChanged(){pending.add('counts');wake();},
    stop(){stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',wake);window.removeEventListener('focus',wake);window.removeEventListener('online',wake);window.removeEventListener('pageshow',wake);navigator.serviceWorker?.removeEventListener?.('message',push);}
  };
}
