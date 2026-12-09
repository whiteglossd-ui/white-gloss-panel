export async function miraAudioSchema(env){
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS mira_audio_consent(id INTEGER PRIMARY KEY CHECK(id=1),from_at TEXT)').run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS mira_audio_transcripts(
    message_id TEXT PRIMARY KEY, state TEXT NOT NULL, updated_at TEXT NOT NULL,
    transcript TEXT, summary TEXT, order_id TEXT)`).run();
}
export async function transcribePendingWhatsApp(env){
  if(env.WHATSAPP_REVIEW_MODE==='true')return {skipped:true};
  const consent=await env.DB.prepare('SELECT from_at FROM mira_audio_consent WHERE id=1').first();
  if(!consent?.from_at)return {skipped:true};
  const {voiceAccess,transcribeAudio,AUDIO_LIMIT}=await import('../ki-assistent.mjs');
  try{await voiceAccess(env,false,true);}catch{return {skipped:true};}
  const {readWhatsAppOriginal}=await import('../whatsapp.mjs');
  const {results}=await env.DB.prepare(`SELECT m.id,m.conversation_key FROM whatsapp_messages m JOIN whatsapp_settings w
      ON w.id=1 AND w.phone_number_id=m.phone_number_id AND w.verified_at IS NOT NULL
    WHERE m.synthetic=0 AND m.inbox_incoming=1 AND m.message_type='audio' AND m.received_at>=?
      AND NOT EXISTS(SELECT 1 FROM mira_audio_transcripts t WHERE t.message_id=m.id)
    ORDER BY m.received_at,m.id LIMIT 2`).bind(consent.from_at).all();
  let processed=0;
  for(const item of results){
    const stamp=new Date().toISOString();
    const claim=await env.DB.prepare(`INSERT OR IGNORE INTO mira_audio_transcripts
      SELECT ?,'running',?,NULL,NULL,NULL WHERE EXISTS(SELECT 1 FROM mira_audio_consent WHERE id=1 AND from_at=?)`)
      .bind(item.id,stamp,consent.from_at).run();
    if(!claim.meta.changes)continue;
    try{
      const source=await readWhatsAppOriginal(env,item.id,false,{maxBytes:AUDIO_LIMIT});
      const opted=await env.DB.prepare('SELECT from_at FROM mira_audio_consent WHERE id=1').first();
      if(opted?.from_at!==consent.from_at)throw Error('Freigabe geändert');
      const result=await transcribeAudio(env,{type:source.mime,bytes:source.bytes},false,true);
      // A reference is made only for an unambiguous active order already connected by the customer's verified phone key.
      const linked=(await env.DB.prepare(`SELECT DISTINCT o.id FROM customer_orders l JOIN customers c ON c.id=l.customer_id
        JOIN orders o ON o.id=l.order_id WHERE o.synthetic=0 AND c.synthetic=0 AND json_extract(c.data,'$.phoneKey')=?
        AND o.status IN ('Angenommen','Termin verbindlich','In Arbeit') AND json_extract(o.data,'$.trash.deletedAt') IS NULL
        AND COALESCE(json_extract(o.data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized') LIMIT 2`).bind(item.conversation_key).all()).results;
      const summary=(result.text.match(/[^\n.!?]+[.!?]?/g)??[result.text]).slice(0,2).join(' ').trim().slice(0,350);
      const saved=await env.DB.prepare(`UPDATE mira_audio_transcripts SET state='done',transcript=?,summary=?,order_id=?,updated_at=?
        WHERE message_id=? AND state='running' AND EXISTS(SELECT 1 FROM mira_audio_consent WHERE id=1 AND from_at=?)`)
        .bind(result.text,summary,linked.length===1?linked[0].id:null,new Date().toISOString(),item.id,consent.from_at).run();
      processed+=Number(saved.meta.changes>0);
    }catch{
      // Do not repeatedly upload an audio clip after an ambiguous provider result.
      await env.DB.prepare("UPDATE mira_audio_transcripts SET state='review' WHERE message_id=? AND state='running'").bind(item.id).run();
    }
  }
  return {processed};
}
