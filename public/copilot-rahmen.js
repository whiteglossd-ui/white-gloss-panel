// Lade-/Fehlerzustand für den eingebetteten Copilot. Die Zieladresse steht fest
// im HTML; hier wird keine fremde URL aus Parametern übernommen.
const rahmen=document.getElementById('cp-iframe');
const status=document.getElementById('cp-status');
const hinweis=document.getElementById('cp-hinweis');
// Vor der Antwort zeigt der Rahmen die eigene leere Seite, die lesbar ist. Sobald
// die fremde Copilot-Seite da ist, sperrt der Browser den Zugriff (null). Das gilt
// auch, wenn „load“ schon vorbei ist oder an einer hängenden Datei wartet.
const seiteDa=()=>rahmen.contentDocument===null;
let zeit=0;
const geladen=()=>{
  clearTimeout(zeit);
  status.textContent='Copilot geladen.';
  status.hidden=true;
  hinweis.hidden=true;
};
rahmen.addEventListener('load',geladen);
if(seiteDa())geladen();
else zeit=setTimeout(()=>{
  if(seiteDa())return geladen();
  status.textContent='Copilot lädt noch oder ist nicht erreichbar.';
  hinweis.hidden=false;
},12000);
