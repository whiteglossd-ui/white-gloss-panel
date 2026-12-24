// Fahrzeugpass im Kundenportal: Autos, Aufträge, Garantie, Pflege, Einwilligung für Fotos und eigene Daten.
// Der Server liefert nur, was zur angemeldeten E-Mail-Adresse gehört.
import {esc} from './chat-ui.js';
const tag=value=>{const [jahr,monat,tagZahl]=String(value).slice(0,10).split('-');return tagZahl+'.'+monat+'.'+jahr;};
const KNOPF='portal-secondary-action';
function autoHTML(auto){
  return `<section class="portal-card"><div class="portal-card-heading"><h2>${esc(auto.name)}</h2>${auto.kennzeichen?`<span>${esc(auto.kennzeichen)}</span>`:''}</div>
    ${auto.naechstes.length?`<h3>Nächste Schritte</h3><ul class="portal-pass-list">${auto.naechstes.map(item=>`<li><strong>${esc(tag(item.tag))}</strong> ${esc(item.text)}</li>`).join('')}</ul>`:''}
    <h3>Aufträge</h3><ul class="portal-pass-list">${auto.auftraege.map(item=>`<li><strong>${esc([item.nummer,item.paket].filter(Boolean).join(' · '))}</strong><br>${esc([item.status,item.termin?'Termin '+tag(item.termin):'',item.zustand?'Zustand bei der Anfrage: '+item.zustand:'',item.fotos?item.fotos+' Fotos':'',item.dokumente?item.dokumente+' Dokumente':''].filter(Boolean).join(' · '))}<br><button type="button" class="${KNOPF}" data-order="${esc(item.id)}">Auftrag, Fotos und Dokumente</button></li>`).join('')}</ul>
    ${auto.garantien.map(item=>`<h3>Garantie ${esc(item.paket)}</h3><p>${esc(item.text)}</p><dl class="portal-facts"><div><dt>Gilt</dt><dd>${esc(tag(item.beginn))} bis ${esc(tag(item.ende))}</dd></div><div><dt>Jährliche Kontrolle</dt><dd>${esc(item.kontrollen.map(tag).join(', '))}</dd></div></dl>`).join('')}</section>`;
}
export function mountKundenpass(root,{api,previewId,toast}){
  if(!root)return;
  const gesperrt=previewId?' disabled':'',vorschau=previewId?'?vorschau='+encodeURIComponent(previewId):'';
  const zeichne=pass=>{
    const offen=art=>pass.anfragen.some(item=>item.art===art&&item.status==='offen');
    root.innerHTML=`${pass.autos.map(autoHTML).join('')||'<section class="portal-card"><h2>Noch kein Auto</h2><p>Sobald du einen Auftrag hast, steht dein Auto hier.</p></section>'}
    ${pass.autos.length?`<section class="portal-card"><h2>So bleibt dein Auto lange schön</h2><ul class="portal-pass-list">${pass.pflege.map(text=>`<li>${esc(text)}</li>`).join('')}</ul></section>
    <section class="portal-card"><h2>Fotos zeigen</h2><p>${esc(pass.einwilligung.wortlaut)}</p><p><strong>${pass.einwilligung.erteilt?'Du hast zugestimmt'+(pass.einwilligung.seit?' (seit '+esc(tag(pass.einwilligung.seit))+')':'')+'.':'Du hast nicht zugestimmt. Das hat keine Nachteile für dich.'}</strong></p><button type="button" class="${KNOPF}" data-pass="einwilligung" data-wert="${pass.einwilligung.erteilt?'':'1'}"${gesperrt}>${pass.einwilligung.erteilt?'Zustimmung widerrufen':'Ich stimme zu'}</button></section>
    <section class="portal-card"><h2>Deine Daten</h2><p>Du kannst deine Daten herunterladen, eine vollständige Auskunft anfordern oder die Löschung wünschen. Rechnungen müssen wir gesetzlich aufbewahren.</p><div class="portal-pass-actions"><a class="${KNOPF}" href="/api/portal/daten/export${esc(vorschau)}" download="meine-daten-white-gloss.json">Daten herunterladen</a><button type="button" class="${KNOPF}" data-pass="auskunft"${offen('auskunft')?' disabled':gesperrt}>${offen('auskunft')?'Auskunft angefordert':'Auskunft anfordern'}</button><button type="button" class="${KNOPF}" data-pass="loeschung"${offen('loeschung')?' disabled':gesperrt}>${offen('loeschung')?'Löschung gewünscht':'Löschung wünschen'}</button></div></section>`:''}`;
  };
  const lade=async()=>{try{const pass=await api('fahrzeugpass'+vorschau);if(root.isConnected)zeichne(pass);}catch(error){if(root.isConnected)root.innerHTML=`<section class="portal-card"><h2>Fahrzeugpass</h2><p role="alert">${esc(error.message)}</p></section>`;}};
  root.addEventListener('click',async event=>{
    const button=event.target.closest('[data-pass]');if(!button||button.disabled)return;
    const art=button.dataset.pass;
    if(art==='loeschung'&&button.dataset.sicher!=='ja'){button.dataset.sicher='ja';button.textContent='Wirklich wünschen? Noch einmal tippen';return;}
    button.disabled=true;
    try{zeichne(await api(art==='einwilligung'?'einwilligung':'daten/anfrage',art==='einwilligung'?{erteilt:button.dataset.wert==='1'}:{art}));toast(art==='einwilligung'?'Gespeichert.':'Dein Wunsch ist angekommen. Wir melden uns bei dir.');}
    catch(error){button.disabled=false;toast(error.message);}
  });
  root.innerHTML='<section class="portal-card"><p>Wird geladen …</p></section>';return lade();
}
