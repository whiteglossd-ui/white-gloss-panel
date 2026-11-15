const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export function rundumRequestHTML(source){
 if(source?.requestKind!=='rundum-service')return '';
 const services=Array.isArray(source.requestedServices)?source.requestedServices:[];
 return `<section class="formsection sectiongap" aria-label="Rundum-Service-Anfrage"><div class="eyebrow">UNVERBINDLICHE ANFRAGE</div><h3>Rundum-Service</h3><dl class="pairs"><div><dt>Gewünschte Leistungen</dt><dd>${services.map(esc).join(' · ')||'Beratung'}</dd></div><div><dt>Fahrzeug</dt><dd>${esc([source.vehicleMake,source.vehicleModel].filter(Boolean).join(' ')||source.vehicle)}</dd></div><div><dt>Hol- und Bringservice</dt><dd>${source.pickupRequested?'Gewünscht · Umfang und Kosten vorher abstimmen':'Nicht gewünscht'}</dd></div><div><dt>Wunschtermin</dt><dd>${esc(source.desiredDate||'Noch offen')} · nicht bestätigt</dd></div></dl><p class="hint">Individuelles Angebot nach Begutachtung und Abstimmung mit den Partnerbetrieben. Noch kein vereinbarter Preis; Arbeiten erst nach Kundenfreigabe.</p></section>`;
}
