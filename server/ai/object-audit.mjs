import {need} from '../../src/domain.mjs';
import {hash} from '../qonto.mjs';

export async function miraObjectSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS mira_object_actions(
    id TEXT PRIMARY KEY, tool TEXT NOT NULL, target TEXT NOT NULL,
    synthetic INTEGER NOT NULL CHECK(synthetic IN (0,1)), fingerprint TEXT NOT NULL,
    before_state TEXT NOT NULL, after_state TEXT NOT NULL, created_at TEXT NOT NULL, undone_at TEXT)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS mira_dismissed_drafts(
    kind TEXT NOT NULL,target TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(kind,target))`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS mira_object_scope ON mira_object_actions(synthetic,created_at DESC)').run();
}
export async function priorMiraObject(env,id,tool,target,synthetic,input){
  const row=await env.DB.prepare('SELECT * FROM mira_object_actions WHERE id=?').bind(id).first();
  if(!row)return false;
  need(row.tool===tool&&row.target===target&&row.synthetic===Number(synthetic)&&row.fingerprint===hash(input),
    'Diese Mira-Aktion gehört zu einem anderen Vorgang.',409);
  return true;
}
export function miraObjectLog(env,tool,target,synthetic,input,before,after,at){
  return env.DB.prepare(`INSERT INTO mira_object_actions
    SELECT ?,?,?,?,?,?,?,?,NULL WHERE changes()=1`).bind(input.requestId,tool,target,Number(synthetic),hash(input),JSON.stringify(before),JSON.stringify(after),at);
}
export function miraObjectUndone(env,id,at){
  return env.DB.prepare('UPDATE mira_object_actions SET undone_at=? WHERE id=? AND undone_at IS NULL AND changes()=1').bind(at,id);
}
