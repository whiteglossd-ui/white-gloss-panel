import {group,id,string} from './shared.mjs';
import {need} from '../../../src/domain.mjs';
import {runMiraTool} from '../../ai/tool-registry.mjs';
const skill=group('cloud_documents');
async function fileName(env,id,synthetic){
  const file=await env.DB.prepare('SELECT name FROM cloud_files WHERE id=? AND synthetic=? AND deleted_at IS NULL').bind(id,Number(synthetic)).first();
  need(file,'Cloud-Datei nicht verfügbar.',404);return file.name;
}
export const cloud=[
  skill('search_cloud_documents','read',{query:string(160)},(env,input,synthetic)=>runMiraTool(env,'cloud.search',input,{role:'owner',synthetic})),
  skill('move_or_tag_document','write',{fileId:id,folderId:string(60),name:string(),tag:string(80)},async(env,input,scope)=>{
    need(input.folderId||input.name||input.tag,'Bitte Zielordner, Namen oder Schlagwort auswählen.');
    return {tool:'cloud.file.organize',input,summary:'Dokument ändern',details:[await fileName(env,input.fileId,scope),input.folderId,input.name,input.tag].filter(Boolean)};
  },['fileId']),
  skill('extract_deadlines_and_create_reminders','write',{fileId:id},async(env,input,scope)=>{
    const {documentDeadlines}=await import('./document-deadlines.mjs');
    const {file,days}=await documentDeadlines(env,input.fileId,scope);
    return {tool:'cloud.deadlines.save',input:{fileId:file.id,sha256:file.sha256,days:days.join(',')},summary:'Dokumentfristen in den Tagesplan übernehmen',details:[file.name,...days]};
  })
];
