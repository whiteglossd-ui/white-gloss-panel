// Lade-/Fehlerzustand für den eingebetteten Copilot. Die Zieladresse steht fest
// im HTML; hier wird keine fremde URL aus Parametern übernommen.
const rahmen=document.getElementById('cp-iframe');
const status=document.getElementById('cp-status');
const hinweis=document.getElementById('cp-hinweis');
let geladen=false;
const zeit=setTimeout(()=>{
  if(geladen)return;
  status.textContent='Copilot lädt noch oder ist nicht erreichbar.';
  hinweis.hidden=false;
},12000);
rahmen.addEventListener('load',()=>{
  geladen=true;
  clearTimeout(zeit);
  status.textContent='Copilot geladen.';
  status.hidden=true;
  hinweis.hidden=true;
});
rahmen.addEventListener('error',()=>{
  clearTimeout(zeit);
  status.textContent='Copilot konnte nicht geladen werden.';
  hinweis.hidden=false;
});
