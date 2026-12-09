export const SYSTEM_FOLDERS = [
  {id:'belege', parent:'root', name:'Belege'},
  {id:'rechnungen', parent:'root', name:'Rechnungen'},
  {id:'fotos', parent:'root', name:'Fotos'},
  {id:'behoerdenpost', parent:'root', name:'Behördenpost'},
  {id:'versicherung', parent:'root', name:'Versicherung'},
  {id:'auto-pdf', parent:'root', name:'Automatische PDFs'},
  {id:'auftragsbestaetigungen', parent:'auto-pdf', name:'Auftragsbestätigungen'},
  {id:'annahmeprotokolle', parent:'auto-pdf', name:'Annahmeprotokolle'},
  {id:'rueckgabeprotokolle', parent:'auto-pdf', name:'Rückgabeprotokolle'}
];
export const autoFolderOf = doc => {
  const category = doc.category || '';
  if(category==='Behördenpost')return 'behoerdenpost';
  if (doc.source === 'order' && doc.kind === 'Auftragsbestätigung') return 'auftragsbestaetigungen';
  if (doc.source === 'order' && doc.kind === 'Annahmeprotokoll') return 'annahmeprotokolle';
  if (doc.source === 'order' && doc.kind === 'Rückgabeprotokoll') return 'rueckgabeprotokolle';
  if (doc.kind === 'Rechnung' || category === 'Rechnung') return 'rechnungen';
  if (doc.source === 'accounting' || doc.kind === 'Zahlungsbeleg' || ['Quittung', 'Zahlungsbeleg'].includes(category)) return 'belege';
  if (doc.kind === 'Foto' && ['order', 'business'].includes(doc.source)) return 'fotos';
  return '';
};

const folderNames = new Map(SYSTEM_FOLDERS.map(folder => [folder.id, folder]));
export function catalogLocation(doc) {
  const folder = doc.url && folderNames.get(autoFolderOf(doc));
  if (!folder) return {id:'all', path:'Alle Dokumente'};
  const parent = folderNames.get(folder.parent);
  return {id:folder.id, path:parent ? parent.name + ' / ' + folder.name : folder.name};
}
