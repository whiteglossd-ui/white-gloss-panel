import {need} from '../../src/domain.mjs';

export const TOOL_RISK=Object.freeze({automatic:1,confirmation:2,protected:3});

export function authorizeMiraTool(tool,{role,synthetic,approval}){
  need(role==='owner','Nur für den Betreiber vorgesehen.',403);
  need(tool.risk!==TOOL_RISK.protected,'Diese Aktion kann Mira nicht ausführen.',403);
  need(!synthetic||tool.synthetic,'Diese Aktion ist im Testbereich nicht verfügbar.',409);
  if(tool.risk===TOOL_RISK.confirmation)need(approval===true,'Bitte die Aktion ausdrücklich bestätigen.',409);
}
