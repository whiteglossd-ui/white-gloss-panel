// Firmen-Cloud: folders like a file explorer, works with touch and mouse.
import {esc} from './chat-ui.js';
import {openReceiptPreview, canPreviewDocument} from './receipt-preview.js';
import {mountDocumentLibrary, contextLink, downloadUrl} from './document-library.js';

const day = new Intl.DateTimeFormat('de-DE', {dateStyle:'medium', timeZone:'Europe/Berlin'});
const number = new Intl.NumberFormat('de-DE', {maximumFractionDigits:1});
export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!(value > 0)) return '';
  if (value >= 1024 ** 3) return number.format(value / 1024 ** 3) + ' GB';
  if (value >= 1024 ** 2) return number.format(value / 1024 ** 2) + ' MB';
  return number.format(Math.max(value / 1024, 0.1)) + ' KB';
}
const paths = {
  folder:'M3 6h6l2 2h10v11H3z', file:'M6 3h8l4 4v14H6zM14 3v5h4', pdf:'M6 3h8l4 4v14H6zM14 3v5h4M9 13h6M9 17h4',
  image:'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01', lock:'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  trash:'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14', upload:'M12 16V4M7 9l5-5 5 5M4 20h16', plus:'M12 5v14M5 12h14', search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M21 21l-5-5'
};
const svg = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const fileIcon = mime => svg(mime === 'application/pdf' ? 'pdf' : mime?.startsWith('image/') ? 'image' : 'file');
// Search hits arrive with control characters around the match; everything else is escaped.
const snippet = text => esc(text || '').replace(/\u0002/g, '<mark>').replace(/\u0003/g, '</mark>');

export function mountCloud(root, {api, synthetic, toast = () => {}, upload = defaultUpload, initialFolder = 'root'}) {
  const suffix = synthetic ? 'test=true' : '';
  const q = path => path + (suffix ? (path.includes('?') ? '&' : '?') + suffix : '');
  root.innerHTML = `<header class="cloud-header"><div><h1 id="cloud-title">Cloud</h1></div>
      <details class="cloud-capacity"><summary>Speicher</summary><div class="cloud-storage" data-cloud-storage aria-live="polite"></div></details></header>
    <div class="cloud-tabs" role="tablist"><button type="button" role="tab" data-cloud-tab="photos" aria-selected="false">Fotos</button><button type="button" role="tab" data-cloud-tab="files" aria-selected="false">Dateien</button><button type="button" role="tab" data-cloud-tab="folders" aria-selected="true">Ordner</button><button type="button" role="tab" data-cloud-tab="all" aria-selected="false">Alle Dokumente</button></div>
    <section data-cloud-panel="folders">
      <form class="cloud-search" data-cloud-search role="search"><label class="sr-only" for="cloud-q">In der Cloud suchen</label>
        <input id="cloud-q" type="search" maxlength="200" placeholder="Fotos &amp; Dokumente durchsuchen …" autocomplete="off" enterkeyhint="search">
        <button type="submit" class="smallbtn" aria-label="Cloud durchsuchen" title="Suchen">${svg('search')}</button><button type="button" class="smallbtn" data-cloud-ai hidden>KI-Suche</button></form>
      <div class="cloud-toolbar" data-cloud-toolbar>
        <label class="button smallbtn cloud-upload">${svg('upload')}Hochladen<input type="file" multiple data-cloud-file hidden></label>
        <button type="button" class="smallbtn" data-cloud-new>${svg('plus')}Neuer Ordner</button>
        <button type="button" class="smallbtn" aria-label="Papierkorb" title="Papierkorb" data-cloud-open="trash">${svg('trash')}</button>
      </div>
      <div class="cloud-view-tools"><select data-cloud-sort aria-label="Sortierung"><option value="recent">Neueste zuerst</option><option value="name">Name A–Z</option><option value="size">Größe</option></select><button type="button" data-cloud-layout aria-pressed="false">Raster</button></div>
      <nav class="cloud-path" data-cloud-path aria-label="Ordnerpfad"></nav>
      <p data-cloud-status class="hint" role="status"></p>
      <div data-cloud-body class="cloud-body"></div>
      <details class="cloud-settings" data-cloud-settings hidden><summary>Sucheinstellungen</summary><div data-cloud-settings-body></div></details>
    </section>
    <section data-cloud-panel="all" hidden><div class="document-library" data-cloud-library></div></section>
    <dialog class="modal cloud-dialog" data-cloud-dialog><form method="dialog" data-cloud-dialog-form><div class="modalhead"><h2 data-cloud-dialog-title></h2></div>
      <div class="modalbody"><div data-cloud-dialog-body></div><div class="cloud-dialog-actions"><button type="button" class="smallbtn" data-cloud-dialog-cancel>Abbrechen</button><button type="submit" data-cloud-dialog-ok>OK</button></div></div></form></dialog>`;
  const find = selector => root.querySelector(selector);
  const body = find('[data-cloud-body]'), status = find('[data-cloud-status]'), pathNav = find('[data-cloud-path]');
  const toolbar = find('[data-cloud-toolbar]'), search = find('#cloud-q'), aiButton = find('[data-cloud-ai]');
  const settingsBox = find('[data-cloud-settings]'), dialog = find('[data-cloud-dialog]');
  let current = 'root', view = null, items = new Map(), sequence = 0, libraryRefresh = null, mode = 'folder', autoItems = [];

  let sort='recent', gallery=false;
  const folderUrl=id=>'cloud/folder?id='+encodeURIComponent(id)+'&sort='+sort;
  function setGallery(value){
    gallery=value; body.classList.toggle('cloud-gallery',value);
    find('[data-cloud-layout]').setAttribute('aria-pressed',String(value));
  }
  function entry(name,mime,url,key,info){
    const thumb=url&&['image/jpeg','image/webp','image/png'].includes(mime)
      ? `<img class="cloud-thumb" src="${esc(url)}" alt="" loading="lazy">` : fileIcon(mime);
    const label=thumb+`<span class="cloud-info"><strong>${esc(name)}</strong><small>${info}</small></span>`;
    return url?`<button class="cloud-entry" data-cloud-preview="${esc(key)}" data-url="${esc(url)}" aria-label="Ansehen: ${esc(name)}">${label}</button>`:`<div class="cloud-entry">${label}</div>`;
  }
  let mediaKind='',mediaItems=[];
  async function loadMedia(append=false){
    const ticket=++sequence,offset=append?mediaItems.length:0;
    mode='media';current='root';pathNav.hidden=true;toolbar.hidden=false;
    try{
      const data=await api(q('cloud/media?'+new URLSearchParams({kind:mediaKind,sort,offset:String(offset),q:search.value.trim()})));
      if(ticket!==sequence||!root.isConnected)return;
      mediaItems=append?[...mediaItems,...data.items]:data.items;
      items=new Map();autoItems=mediaItems;
      const rows=mediaItems.map((doc,i)=>doc.source==='cloud'?fileRow(doc):docRow(doc,i));
      const albums=new Map();
      if(mediaKind==='photos'&&gallery)mediaItems.forEach((doc,index)=>{
        const id=doc.albumId;
        if(!albums.has(id))albums.set(id,{doc,rows:[]});
        albums.get(id).rows.push(rows[index]);
      });
      const albumName=doc=>doc.albumName||({root:'Cloud',chat:'Panelchat',whatsapp:'WhatsApp',mail:'E-Mail',business:'Firmenkunden'}[doc.albumId])||'Fotos';
      const listing=albums.size?[...albums.values()].map(({doc,rows:albumRows})=>{
        const url=doc.source==='cloud'?q('/api/cloud/file/'+doc.id):downloadUrl(doc.url);
        return `<section class="cloud-album"><h2>${url?`<img src="${esc(url)}" alt="" loading="lazy">`:''}${esc(albumName(doc))} <small>${Number(doc.albumCount)}</small></h2><ul class="cloud-list">${albumRows.join('')}</ul></section>`;
      }).join(''):`<ul class="cloud-list">${rows.join('')}</ul>`;
      body.innerHTML=(rows.length?listing:'<p class="cloud-empty">Keine passenden Dateien.</p>')+
        (mediaItems.length<data.total?'<button type="button" data-cloud-next-media>Weitere laden</button>':'');
      status.textContent=data.total+' '+(data.total===1?'Datei':'Dateien');
    }catch(error){if(ticket===sequence)status.textContent=error.message;}
  }
  function ask({title, html, ok = 'OK', read = () => true}) {
    return new Promise(resolve => {
      find('[data-cloud-dialog-title]').textContent = title;
      find('[data-cloud-dialog-body]').innerHTML = html;
      find('[data-cloud-dialog-ok]').textContent = ok;
      const form = find('[data-cloud-dialog-form]'), cancel = find('[data-cloud-dialog-cancel]');
      const finish = value => { form.removeEventListener('submit', submit); cancel.removeEventListener('click', abort); dialog.removeEventListener('cancel', abort); if (dialog.open) dialog.close(); resolve(value); };
      const submit = event => { event.preventDefault(); finish(read(dialog)); };
      const abort = event => { event?.preventDefault(); finish(null); };
      form.addEventListener('submit', submit); cancel.addEventListener('click', abort); dialog.addEventListener('cancel', abort);
      if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
      dialog.querySelector('input,select')?.focus();
    });
  }
  const askName = (title, value = '') => ask({title, ok:'Speichern',
    html:`<label>Name<input data-cloud-name maxlength="180" required value="${esc(value)}" autocomplete="off"></label>`,
    read:d => d.querySelector('[data-cloud-name]').value.trim() || null});

  async function loadStorage() {
    try {
      const info = await api('cloud/storage');
      const box = find('[data-cloud-storage]');
      if (!info.disk) { box.textContent = `Cloud: ${formatBytes(info.cloud.bytes) || '0 KB'} in ${info.cloud.files} Dateien`; return; }
      const used = info.disk.total - info.disk.free, share = Math.min(100, Math.round(used / info.disk.total * 100));
      box.innerHTML = `<span>Server: ${esc(formatBytes(info.disk.free))} frei von ${esc(formatBytes(info.disk.total))} · Cloud ${esc(formatBytes(info.cloud.bytes) || '0 KB')}</span>
        <meter class="cloud-meter" min="0" max="100" low="70" high="85" optimum="10" value="${share}" aria-label="${share} Prozent belegt">${share} %</meter>
        ${share >= 70 ? '<strong class="cloud-warn">Speicher wird knapp. Bitte VPS erweitern oder externen Speicher anschließen.</strong>' : ''}`;
    } catch { /* Storage info is optional. */ }
  }
  async function loadSettings() {
    if (synthetic) return;
    try {
      const s = await api('cloud/settings');
      aiButton.hidden = !s.aiSearch;
      settingsBox.hidden = false;
      const ready = s.providerConfigured && s.providerVerified && s.dataApproved;
      find('[data-cloud-settings-body]').innerHTML = `<p class="hint"><strong>Nur deine Suchfrage</strong> geht an deinen KI-Anbieter, keine Dokumentinhalte. Kosten nur bei Nutzung.</p>
        ${ready ? '' : '<p class="hint"><a href="#settings-ki">KI verbinden und freigeben</a></p>'}
        <label class="cloud-switch"><input type="checkbox" data-cloud-ai-toggle ${s.aiSearch ? 'checked' : ''}> KI-Suche einschalten</label>`;
    } catch { settingsBox.hidden = true; }
  }

  function crumbs(path) {
    pathNav.hidden = path.length < 2;
    pathNav.innerHTML = path.map((p, i) => i === path.length - 1 ? `<strong aria-current="page">${esc(p.name)}</strong>`
      : `<button type="button" class="linkbtn" data-cloud-open="${esc(p.id)}">${esc(p.name)}</button><span aria-hidden="true">›</span>`).join('');
  }
  // Photos and scanned PDFs are read in the background run (every 15 minutes).
  const ocrHint = file => /^(?:image\/(?:jpeg|png|webp)|application\/pdf)$/.test(file.mime || '') && file.textStatus === 'pending' ? 'Text wird gelesen' : '';
  const meta = (...parts) => parts.filter(Boolean).map(esc).join(' · ');
  function fileRow(file, {trash = false, location = ''} = {}) {
    items.set('f:' + file.id, file);
    const href = q('/api/cloud/file/' + file.id), down = q('/api/cloud/file/' + file.id + '?download=1');
    const when = Date.parse(file.deletedAt || file.at);
    const actions = trash
      ? `<button type="button" class="smallbtn" data-cloud-act="restore" data-kind="file" data-id="${esc(file.id)}">Wiederherstellen</button><button type="button" class="smallbtn danger" data-cloud-act="delete" data-kind="file" data-id="${esc(file.id)}">Endgültig löschen</button>`
      : `<details class="cloud-more"><summary class="smallbtn" aria-label="Weitere Aktionen für ${esc(file.name)}">⋯</summary><div class="cloud-menu"><a href="${esc(down)}" download="${esc(file.name)}">Herunterladen</a>
          <button type="button" data-cloud-act="rename" data-kind="file" data-id="${esc(file.id)}">Umbenennen</button>
          <button type="button" data-cloud-act="move" data-kind="file" data-id="${esc(file.id)}">Verschieben</button>
          <button type="button" data-cloud-act="trash" data-kind="file" data-id="${esc(file.id)}">Löschen</button></div></details>`;
    const preview=!trash&&(file.preview||(file.mime!=='application/pdf'&&canPreviewDocument(file.mime)));
    const info=meta(location,formatBytes(file.size),Number.isFinite(when)?day.format(new Date(when)):'',ocrHint(file));
    return `<li class="cloud-row" data-cloud-file="${esc(file.id)}">${entry(file.name,file.mime,preview?href:'','f:'+file.id,info)}${file.snippet?`<p class="cloud-snippet">${snippet(file.snippet)}</p>`:''}<div class="cloud-actions">${actions}</div></li>`;
  }
  function docRow(doc,index,location=''){
    const url=downloadUrl(doc.url),when=Date.parse(doc.at);
    const info=meta(location,doc.kind,doc.wg,formatBytes(doc.size),Number.isFinite(when)?day.format(new Date(when)):'');
    const actions=(url?`<a href="${esc(url)}" download="${esc(doc.name)}">Herunterladen</a>`:'')+contextLink(doc);
    return `<li class="cloud-row" data-cloud-doc="${esc(doc.id)}">${entry(doc.name,doc.mime,canPreviewDocument(doc.mime)?url:'','a:'+index,info)}${doc.snippet?`<p class="cloud-snippet">${snippet(doc.snippet)}</p>`:''}${actions?`<details class="cloud-more"><summary aria-label="Weitere Aktionen für ${esc(doc.name)}">⋯</summary><div class="cloud-menu">${actions}</div></details>`:''}</li>`;
  }
  function folderTile(folder, trash = false) {
    items.set('d:' + folder.id, folder);
    if (trash) return `<li class="cloud-row">${svg('folder')}<div class="cloud-info"><strong>${esc(folder.name)}</strong><p>Ordner mit Inhalt</p></div><div class="cloud-actions">
      <button type="button" class="smallbtn" data-cloud-act="restore" data-kind="folder" data-id="${esc(folder.id)}">Wiederherstellen</button><button type="button" class="smallbtn danger" data-cloud-act="delete" data-kind="folder" data-id="${esc(folder.id)}">Endgültig löschen</button></div></li>`;
    const menu = folder.fixed ? '' : `<details class="cloud-more"><summary class="smallbtn" aria-label="Weitere Aktionen für ${esc(folder.name)}">⋯</summary><div class="cloud-menu">
      <button type="button" data-cloud-act="rename" data-kind="folder" data-id="${esc(folder.id)}">Umbenennen</button>
      <button type="button" data-cloud-act="move" data-kind="folder" data-id="${esc(folder.id)}">Verschieben</button>
      <button type="button" data-cloud-act="trash" data-kind="folder" data-id="${esc(folder.id)}">Löschen</button></div></details>`;
    return `<li class="cloud-tile"><button type="button" class="cloud-folder" data-cloud-open="${esc(folder.id)}">${svg('folder')}<span>${esc(folder.name)}</span></button>${menu}</li>`;
  }

  function render() {
    items = new Map();
    const trash = view.folder.trash;
    crumbs(view.path);
    toolbar.hidden = trash;
    const folders = view.folders.length ? `<ul class="cloud-grid" aria-label="Ordner">${view.folders.map(f => folderTile(f, trash)).join('')}</ul>` : '';
    const files = view.files.length ? `<h2 class="cloud-sub">${trash ? 'Dateien' : 'Eigene Dateien'}</h2><ul class="cloud-list">${view.files.map(f => fileRow(f, {trash})).join('')}</ul>${!trash && view.filesTotal > view.files.length ? `<button type="button" class="smallbtn" data-cloud-more-files>Weitere Dateien laden (${view.filesTotal - view.files.length})</button>` : ''}` : '';
    autoItems = view.auto?.items ?? [];
    const auto = view.auto ? `<h2 class="cloud-sub">Automatisch aus dem Panel <small>(${view.auto.total})</small></h2>${autoItems.length ? `<ul class="cloud-list">${autoItems.map((d, i) => docRow(d, i)).join('')}</ul>` : '<p class="hint">Noch keine Dokumente.</p>'}
      ${view.auto.offset + autoItems.length < view.auto.total ? `<button type="button" class="smallbtn" data-cloud-more-auto>Weitere laden</button>` : ''}` : '';
    const empty = !folders && !files && !view.auto ? `<p class="cloud-empty">${trash ? 'Der Papierkorb ist leer. Gelöschtes bleibt hier 30 Tage.' : 'Dieser Ordner ist leer. Dateien hierher ziehen oder „Hochladen“ tippen.'}</p>` : '';
    body.innerHTML = folders + files + auto + empty + (trash && (view.files.length || view.folders.length) ? '<p class="hint">Gelöschtes wird nach 30 Tagen automatisch endgültig entfernt.</p>' : '');
  }
  async function open(id, {keepStatus = false} = {}) {
    const request = ++sequence;
    mode = 'folder';
    if (!keepStatus) status.textContent = 'Wird geladen …';
    try {
      const result = await api(q(folderUrl(id)));
      if (request !== sequence || !root.isConnected) return;
      current = id; view = result; render();
      if (!keepStatus) status.textContent = '';
    } catch (error) {
      if (request !== sequence) return;
      status.textContent = error.message || 'Ordner konnte nicht geladen werden.';
      if (error.status === 404 && id !== 'root') void open('root', {keepStatus:true});
    }
  }
  async function moreAuto() {
    const ticket=sequence,offset = view.auto.offset + view.auto.items.length;
    const next = await api(q(folderUrl(current) + '&offset=' + offset));
    if(ticket!==sequence)return;
    view.auto = {...next.auto, offset:0, items:[...view.auto.items, ...next.auto.items]};
    render();
  }
  async function moreFiles() {
    const ticket=sequence;
    const next = await api(q(folderUrl(current) + '&fileOffset=' + view.files.length));
    if(ticket!==sequence)return;
    view.files = [...view.files, ...next.files]; view.filesTotal = next.filesTotal;
    render();
  }
  function showResults(results, label) {
    mode = 'search'; items = new Map();
    pathNav.innerHTML = `<button type="button" class="linkbtn" data-cloud-open="${esc(current)}">‹ Zurück zum Ordner</button>`;
    toolbar.hidden = true;
    autoItems = [];
    const rows = results.map(r => r.type === 'file' ? fileRow(r, {location:r.location}) : (autoItems.push(r), docRow(r, autoItems.length - 1, r.location)));
    status.textContent = label + (results.length ? ` · ${results.length} Treffer` : ' · keine Treffer');
    body.innerHTML = rows.length ? `<ul class="cloud-list">${rows.join('')}</ul>` : '<p class="cloud-empty">Nichts gefunden. Andere Wörter oder die KI-Suche probieren.</p>';
  }
  async function runSearch(ai = false) {
    const text = search.value.trim();
    if (!text) { void open(current); return; }
    const request = ++sequence;
    status.textContent = ai ? 'KI sucht …' : 'Suche läuft …';
    try {
      const result = ai ? await api(q('cloud/ai-search'), {q:text}) : await api(q('cloud/search?q=' + encodeURIComponent(text)));
      if (request !== sequence) return;
      showResults(result.results, ai ? 'KI-Suche: ' + result.keywords.join(', ') : 'Suche nach „' + text + '“');
    } catch (error) { if (request === sequence) status.textContent = error.message; }
  }

  async function uploadFiles(list) {
    const files = [...list];
    if (!files.length) return;
    const target = current;
    let done = 0;
    for (const file of files) {
      status.textContent = `Lade hoch: ${file.name} (${done + 1} von ${files.length}) …`;
      try { await upload(q('/api/cloud/upload/' + encodeURIComponent(target)), file); done++; }
      catch (error) { toast(`${file.name}: ${error.message}`, {error:true}); }
    }
    status.textContent = done ? `${done} ${done === 1 ? 'Datei' : 'Dateien'} hochgeladen.` : '';
    void loadStorage();
    if(mode==='media')await loadMedia();
    else if (current === target && mode === 'folder') await open(target, {keepStatus:true});
  }

  async function act(button) {
    const {cloudAct:action, kind, id} = button.dataset;
    const item = items.get((kind === 'file' ? 'f:' : 'd:') + id);
    button.closest('details')?.removeAttribute('open');
    const path = (kind === 'file' ? 'cloud/files/' : 'cloud/folders/') + id;
    let payload = {action};
    if (action === 'rename') {
      const name = await askName(kind === 'file' ? 'Datei umbenennen' : 'Ordner umbenennen', item?.name);
      if (!name) return; payload.name = name;
    } else if (action === 'move') {
      const {folders} = await api(q('cloud/tree'));
      const choices = folders.filter(f => kind !== 'folder' || f.id !== id);
      const target = await ask({title:'Verschieben nach', ok:'Verschieben',
        html:`<label>Zielordner<select data-cloud-target>${choices.map(f => `<option value="${esc(f.id)}">${esc(f.path)}</option>`).join('')}</select></label>`,
        read:d => d.querySelector('[data-cloud-target]').value});
      if (!target) return; payload = {action, [kind === 'file' ? 'folderId' : 'parentId']:target};
    } else if (action === 'delete') {
      const sure = await ask({title:'Endgültig löschen?', ok:'Endgültig löschen', html:`<p>„${esc(item?.name ?? '')}“ wird unwiderruflich gelöscht.</p>`});
      if (!sure) return;
    }
    try {
      await api(q(path), payload);
      toast({rename:'Umbenannt.', move:'Verschoben.', trash:'In den Papierkorb gelegt.', restore:'Wiederhergestellt.', delete:'Endgültig gelöscht.'}[action]);
      if (action === 'delete') void loadStorage();
      if(mode==='media')await loadMedia();else if (mode === 'search') await runSearch(); else await open(current, {keepStatus:true});
    } catch (error) { toast(error.message, {error:true}); }
  }

  root.addEventListener('click', event => {
    const target = event.target.closest('button,a');
    if (!target || !root.contains(target)) return;
    if(target.matches('[data-cloud-next-media]')){void loadMedia(true);return;}
    if(target.matches('[data-cloud-layout]')){setGallery(!gallery);if(mode==='media')void loadMedia();return;}
    if (target.dataset.cloudOpen) { mediaKind='';setGallery(target.dataset.cloudOpen==='fotos');for(const tab of root.querySelectorAll('[data-cloud-tab]'))tab.setAttribute('aria-selected',String(tab.dataset.cloudTab==='folders'));search.value = ''; void open(target.dataset.cloudOpen); return; }
    if (target.dataset.cloudAct) { void act(target); return; }
    if (target.matches('[data-cloud-new]')) {
      void askName('Neuer Ordner').then(async name => {
        if (!name) return;
        try { await api(q('cloud/folders'), {parentId:current, name}); await open(current, {keepStatus:true}); toast('Ordner angelegt.'); }
        catch (error) { toast(error.message, {error:true}); }
      });
      return;
    }
    if (target.matches('[data-cloud-more-files]')) { void moreFiles().catch(error => toast(error.message, {error:true})); return; }
    if (target.matches('[data-cloud-more-auto]')) { void moreAuto().catch(error => toast(error.message, {error:true})); return; }
    if (target.dataset.cloudPreview) {
      const key = target.dataset.cloudPreview, item = key.startsWith('a:') ? autoItems[Number(key.slice(2))] : items.get(key);
      if (!item) return;
      const row=target.closest('li'),actions=[];
      const jump=row?.querySelector('[data-document-context]'),remove=row?.querySelector('[data-cloud-act="trash"]');
      if(jump)actions.push({label:jump.textContent,run:()=>jump.click()});
      if(remove)actions.push({label:'In den Papierkorb',run:()=>remove.click()});
      try { openReceiptPreview({actions,url:target.dataset.url, mime:item.mime, name:item.name, opener:target, sourceRoot:root, fullscreen:true, gallery:[...body.querySelectorAll('[data-cloud-preview]')]}); }
      catch (error) { status.textContent = error.message; }
      return;
    }
    if (target.matches('[data-cloud-ai]')) { void runSearch(true); return; }
    if (target.dataset.cloudTab) {
      const all = target.dataset.cloudTab === 'all';
      for (const tab of root.querySelectorAll('[data-cloud-tab]')) tab.setAttribute('aria-selected', String(tab === target));
      find('[data-cloud-panel="folders"]').hidden = all;
      find('[data-cloud-panel="all"]').hidden = !all;
      if(!all){
        const photos=target.dataset.cloudTab==='photos';
        setGallery(photos); search.value=''; mediaKind=photos?'photos':target.dataset.cloudTab==='files'?'files':'';
        if(mediaKind)void loadMedia();else void open('root');
      }
      if (all && !libraryRefresh) libraryRefresh = mountDocumentLibrary(find('[data-cloud-library]'), {api, synthetic, toast});
    }
  });
  find('[data-cloud-search]').addEventListener('submit', event => { event.preventDefault(); if(mode==='media')void loadMedia();else void runSearch(false); });
  find('[data-cloud-file]').addEventListener('change', event => { const input = event.target; void uploadFiles(input.files).finally(() => { input.value = ''; }); });
  root.addEventListener('change', async event => {
    if(event.target.matches('[data-cloud-sort]')){sort=event.target.value;if(mode==='media')void loadMedia();else void open(current);return;}
    if (!event.target.matches('[data-cloud-ai-toggle]')) return;
    try { await api('cloud/settings', {aiSearch:event.target.checked}); toast(event.target.checked ? 'KI-Suche eingeschaltet.' : 'KI-Suche ausgeschaltet.'); }
    catch (error) { event.target.checked = !event.target.checked; toast(error.message, {error:true}); }
    void loadSettings();
  });
  // Desktop: drop files anywhere on the cloud to upload into the open folder.
  root.addEventListener('dragover', event => { if (mode === 'folder' && !view?.folder.trash && event.dataTransfer?.types?.includes('Files')) { event.preventDefault(); root.classList.add('cloud-drop'); } });
  root.addEventListener('dragleave', event => { if (!root.contains(event.relatedTarget)) root.classList.remove('cloud-drop'); });
  root.addEventListener('drop', event => { root.classList.remove('cloud-drop'); if (!event.dataTransfer?.files?.length || mode !== 'folder' || view?.folder.trash) return; event.preventDefault(); void uploadFiles(event.dataTransfer.files); });

  void open(initialFolder==='all'?'root':initialFolder);
  if(initialFolder==='all')find('[data-cloud-tab="all"]').click();
  void loadStorage(); void loadSettings();
  return canRender => {
    if (!root.isConnected || !canRender() || dialog.open) return Promise.resolve(false);
    if (libraryRefresh && !find('[data-cloud-panel="all"]').hidden) return libraryRefresh(canRender);
    if(mode==='media'&&!root.querySelector('details[open]')&&!body.contains(document.activeElement)&&!document.querySelector('.receipt-preview[open]'))return loadMedia().then(()=>true);
    if (mode === 'folder' && !root.querySelector('details[open]')) return open(current, {keepStatus:true}).then(() => true);
    return Promise.resolve(true);
  };
}

async function defaultUpload(path, file) {
  const response = await fetch(path, {method:'POST', credentials:'same-origin', body:file,
    headers:{'Content-Type':file.type || 'application/octet-stream', 'X-File-Name':encodeURIComponent(file.name)}});
  const data = await response.json().catch(() => ({error:response.status === 413 ? 'Datei ist zu groß (max. 50 MB).' : 'Hochladen fehlgeschlagen.'}));
  if (!response.ok) throw Object.assign(Error(data.error ?? 'Hochladen fehlgeschlagen.'), {status:response.status});
  return data;
}
