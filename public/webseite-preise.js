// Etappe 2E-4: Startskript der eigenen Seite /webseite-preise (nur Betreiber, nur mit PANEL_DATENKERN_ENABLED=true).
// Die Rolle kommt vom Server und steuert nur die Anzeige (D43). Jede Änderung prüft der Server selbst.
// Kein Inline-Skript, kein Inline-Stil: die Seite läuft unter der strengen CSP des Panels (script-src/style-src 'self').
import {createDatenkernClient,mountDatenkernUi} from '/datenkern-ui.mjs';

const status=document.getElementById('dk-start'),root=document.getElementById('dk-root');
const client=createDatenkernClient(window.fetch.bind(window));
try{
  const {rolle}=await client.get('/rolle');
  mountDatenkernUi(root,{client,role:rolle==='betreiber'?'betreiber':'mitarbeiter'});
  status.hidden=true;
}catch(error){
  // Fehler bleiben sichtbar (z. B. 503 mit Grund vom Server). Nichts wurde geändert.
  status.textContent=(error instanceof Error&&error.message?error.message:'Webseite & Preise konnte nicht geladen werden.')+' Nichts geändert.';
}
