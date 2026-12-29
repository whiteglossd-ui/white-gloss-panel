export function mailboxPolicySchema(env){
  env.DB.sql.exec(`CREATE TABLE IF NOT EXISTS mailbox_automation_policy(
    account_id INTEGER PRIMARY KEY, ai_sort INTEGER NOT NULL CHECK(ai_sort IN (0,1)),
    receipt_scan INTEGER NOT NULL CHECK(receipt_scan IN (0,1)),
    private_mode INTEGER NOT NULL CHECK(private_mode IN (0,1)))`);
}

// No row means the mailbox predates individual settings. Preserve its behavior.
export const permitsMailSort="COALESCE((SELECT ai_sort=1 AND private_mode=0 FROM mailbox_automation_policy WHERE account_id=m.account_id),1)";
export const permitsMailReceipts="COALESCE((SELECT receipt_scan=1 AND private_mode=0 FROM mailbox_automation_policy WHERE account_id=m.account_id),1)";
export const publicMailDocument="COALESCE((SELECT private_mode=0 FROM mailbox_automation_policy WHERE account_id=m.account_id),1)";
export async function mailAccountIsPrivate(env,accountId){
  return Boolean(await env.DB.prepare('SELECT 1 FROM mailbox_automation_policy WHERE account_id=? AND private_mode=1').bind(accountId).first());
}
export const permitsReceiptAutomation=`NOT EXISTS(
  SELECT 1 FROM mail_attachments ma JOIN mail_messages m ON m.id=ma.message_id
  WHERE (ma.document_id=d.id OR EXISTS(SELECT 1 FROM receipt_auto_imports intake WHERE intake.document_key='mail:'||ma.id AND intake.document_id=d.id)
    OR EXISTS(SELECT 1 FROM receipt_hunter_imports h WHERE h.source='mail' AND h.source_id=ma.id AND h.document_id=d.id))
    AND NOT (${permitsMailReceipts}))
  AND NOT EXISTS(SELECT 1 FROM receipt_hunter_imports h WHERE h.source='cloud' AND h.document_id=d.id
    AND NOT EXISTS(SELECT 1 FROM cloud_files f WHERE f.id=h.source_id AND f.synthetic=0 AND f.deleted_at IS NULL))`;
