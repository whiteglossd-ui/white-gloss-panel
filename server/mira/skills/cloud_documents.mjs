import {group,id,string} from './shared.mjs';
import {need} from '../../../src/domain.mjs';
import {runMiraTool} from '../../ai/tool-registry.mjs';
const skill=group('cloud_documents');
export const cloud=[
  skill('search_cloud_documents','read',{query:string(160)},(env,input,synthetic)=>runMiraTool(env,'cloud.search',input,{role:'owner',synthetic})),
  skill('move_or_tag_document','write',{fileId:id,folderId:string(60),name:string()},async(_env,input)=>{
    need(input.folderId||input.name,'Bitte Zielordner oder Namen auswählen.');
    return {tool:'cloud.file.organize',input,summary:'Dokument ändern',details:[input.fileId,input.folderId,input.name].filter(Boolean)};
  },['fileId']),
  skill('extract_deadlines_and_create_reminders','write',{fileId:id},async(_env,input)=>({tool:'authority.file.register',input,summary:'Dokument auf Behördenfristen prüfen und Erinnerungen anlegen',details:[input.fileId]}))
];
