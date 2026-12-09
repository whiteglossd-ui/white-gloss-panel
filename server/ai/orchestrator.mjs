import {runMiraTool} from './tool-registry.mjs';

// Matches only a bounded status intent. Do not treat quoted text, mixed
// requests or a command with additional instructions as a local action.
const currentStatus=/^(?:bitte )?(?:status|auftragsstatus|wie ist der status)(?: bitte)?[.!?]?$/iu;
const explicitStatus=/^(?:bitte )?(?:status|auftragsstatus) (?:von |für )?(WG-\d{6,12})(?: bitte)?[.!?]?$/iu;

export async function localMiraPlan(env,command,orderId,synthetic){
  const explicit=explicitStatus.exec(command);
  if(!explicit&&!currentStatus.test(command))return null;
  const result=await runMiraTool(env,'order.status',explicit?{number:explicit[1].toUpperCase()}:{id:orderId}, {role:'owner',synthetic});
  return {ok:true,local:true,plan:{action:'order_status',customer:'',subject:'',message:'',view:'',reply:result.reply,question:''},candidates:[],notice:'',...result};
}
