import {randomUUID} from 'node:crypto';

// TEMP triggers belong to this connection. Their scalar callback makes no SQL
// writes, so existing changes(), total_changes() and last_insert_rowid() guards
// keep their exact semantics. Rollbacks may cause a harmless extra re-read.
const tableGroups={
  state:['orders','customer_orders','jobs','settings','service_prices','website_inbox','website_import_runs','dk_releases'],
  customers:['customers','vehicles'],
  media:['assets','booking_photo_sources','order_media','order_media_history'],
  portal:['portal_requests','portal_change_requests','portal_withdrawals','portal_withdrawal_reviews'],
  chat:['chat_threads','chat_messages','chat_attachments'],
  whatsapp:['whatsapp_messages','whatsapp_attachment_files','whatsapp_outgoing','whatsapp_delivery_events','whatsapp_suggestions','whatsapp_decisions','whatsapp_document_sources','whatsapp_document_imports','whatsapp_media_assignments','whatsapp_unread'],
  mail:['mail_messages','mail_attachments','mail_message_state','mail_notes','mail_tasks','mail_drafts','mail_folders','mail_thread_links','mailbox_accounts','mail_ai_classifications','mail_order_links'],
  finance:['book_match_reversals','document_organization','document_organization_settings','document_organization_run','book_exports','accounting_documents','accounting_events','accounting_classifications','accounting_cash_entries','accounting_bank_events','accounting_bank_revisions','accounting_bank_attachment_jobs','book_entries','book_matches','book_resolutions','book_periods','accounting_ai_reviews','accounting_bank_classifications','accounting_profile'],
  calendar:['calendar_sources','calendar_cached_events','day_planner_entries'],
  cloud:['cloud_folders','cloud_files','cloud_settings'],
  business:['business_portal_access','business_vehicle_requests','business_completed_vehicles','business_vehicle_photos'],
  website:['website_catalog_meta','website_services','website_pages','website_settings','website_publications','website_catalog_preparation'],
  settings:['whatsapp_settings','assistant_settings','agent_assignment_drafts','agent_assignment_decisions','push_settings','push_subscriptions']
};
const updateConditions={
  chat_threads:'WHEN OLD.owner_read_id IS NOT NEW.owner_read_id OR OLD.closed IS NOT NEW.closed OR OLD.last_at IS NOT NEW.last_at',
  settings:'WHEN OLD.value IS NOT NEW.value'
};
export function trackPanelRevisions(sql){
  const epoch=randomUUID(),groups=Object.fromEntries(Object.keys(tableGroups).map(key=>[key,0]));
  sql.function('panel_data_changed',group=>{groups[group]++;return null;});
  const tables=new Set(sql.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row=>row.name));
  for(const [group,names] of Object.entries(tableGroups)){
    for(const table of names.filter(name=>tables.has(name))){
      for(const operation of ['INSERT','UPDATE','DELETE']){
        const condition=operation==='UPDATE'?(updateConditions[table]??''):'';
        sql.exec(`CREATE TEMP TRIGGER IF NOT EXISTS panel_${table}_${operation} AFTER ${operation} ON main.${table}
          ${condition} BEGIN SELECT panel_data_changed('${group}'); END`);
      }
    }
  }
  // Other connections (e.g. scheduled maintenance) do not share TEMP triggers.
  const external=sql.prepare('PRAGMA data_version');
  return ()=>({epoch:epoch+'-'+external.get().data_version,groups:{...groups}});
}
