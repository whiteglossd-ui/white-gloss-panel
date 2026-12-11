// Firmen-Cloud 3.0: Dual-Pill Fotos | Dateien, echte Foto-Thumbnails, kompakte Dateizeilen mit ⋯-Menü & 1-Klick-Lightbox.
import {esc} from './chat-ui.js';
import {openReceiptPreview, canPreviewDocument} from './receipt-preview.js';
import {mountDocumentLibrary, contextLink, downloadUrl} from './document-library.js';

const day = new Intl.DateTimeFormat('de-DE', {day:'2-digit', month:'2-digit', year:'numeric', timeZone:'Europe/Berlin'});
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
  trash:'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14', plus:'M12 5v14M5 12h14', folderPlus:'M3 6h6l2 2h10v11H3zM12 11v6M9 14h6',
  search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M21 21l-5-5',
  spark:'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z',
  grid:'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  list:'M4 6h16M4 12h16M4 18h16'
};
const svg = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const snippet = text => esc(text || '').replace(/\u0002/g, '<mark>').replace(/\u0003/g, '</mark>');
const orderIdFromContext = hash => {
  const m = /^#auftrag=([a-f0-9-]{36})$/i.exec(String(hash ?? ''));
  return m ? m[1] : null;
};
const fileBadge = (item) => {
  const mime = String(item.mime || '').toLowerCase();
  const text = String((item.kind || '') + ' ' + (item.name || '')).toLowerCase();
  if (mime.startsWith('image/')) return ['image', 'BILD'];
  if (/rechnung|invoice/.test(text)) return ['invoice', 'RECH'];
  if (/vertrag|protokoll|bestätigung|angebot/.test(text)) return ['contract', 'DOK'];
  if (mime === 'application/pdf') return ['pdf', 'PDF'];
  return ['file', 'DATEI'];
};
const formatDay = value => {
  const stamp = Date.parse(value || '');
  return Number.isFinite(stamp) ? day.format(new Date(stamp)) : '';
};

import {uploadMedia} from './media-upload.js';
export function mountCloud(root, {api, synthetic, toast = () => {}, upload = defaultUpload, initialFolder = 'root'}) {
  const suffix = synthetic ? 'test=true' : '';
  const q = path => path + (suffix ? (path.includes('?') ? '&' : '?') + suffix : '');
  const startPhotos = initialFolder === 'fotos';
  const startAll = initialFolder === 'all';
  root.innerHTML = `<div class="cloud-v3-shell">
    <header class="cloud-v3-head">
      <h1 id="cloud-title">Cloud</h1>
      <details class="cloud-capacity"><summary class="cloud-storage-chip"><span data-cloud-storage-summary>Speicher</span></summary><div class="cloud-storage" data-cloud-storage aria-live="polite"></div></details>
    </header>
    <div class="cloud-dual-pill" role="tablist" aria-label="Cloud-Ansichten">
      <button type="button" role="tab" data-cloud-tab="photos" aria-selected="${startPhotos ? 'true' : 'false'}">Fotos</button>
      <button type="button" role="tab" data-cloud-tab="folders" aria-selected="${!startPhotos && !startAll ? 'true' : 'false'}">Dateien</button>
      <button type="button" role="tab" data-cloud-tab="all" aria-selected="${startAll ? 'true' : 'false'}">Alle Dokumente</button>
    </div>
    <section data-cloud-panel="folders" ${startAll ? 'hidden' : ''}>
      <div class="cloud-v3-controls" data-cloud-controls>
        <div class="cloud-v3-sort">
          <label class="sr-only" for="cloud-sort">Sortierung</label>
          <select id="cloud-sort" data-cloud-sort aria-label="Sortierung">
            <option value="newest">↓ Neueste zuerst</option>
            <option value="name">↓ Name A–Z</option>
            <option value="size">↓ Größe</option>
          </select>
        </div>
        <div class="cloud-v3-view-toggle" role="group" aria-label="Ansicht">
          <button type="button" data-cloud-layout="grid" aria-pressed="${startPhotos ? 'true' : 'false'}" aria-label="Rasteransicht" title="Rasteransicht">${svg('grid')}</button>
          <button type="button" data-cloud-layout="list" aria-pressed="${startPhotos ? 'false' : 'true'}" aria-label="Listenansicht" title="Listenansicht">${svg('list')}</button>
        </div>
      </div>
      <form class="cloud-v3-ai-bar" data-cloud-search role="search">
        <span class="cloud-ai-spark" aria-hidden="true">${svg('spark')}</span>
        <label class="sr-only" for="cloud-q">Fotos &amp; Dokumente durchsuchen</label>
        <input id="cloud-q" type="search" maxlength="200" placeholder="Fotos &amp; Dokumente durchsuchen…" autocomplete="off" enterkeyhint="search">
        <div class="cloud-v3-ai-actions" data-cloud-toolbar>
          <button type="submit" class="cloud-icon-btn" aria-label="Suchen" title="Suchen">${svg('search')}</button>
          <button type="button" class="smallbtn" data-cloud-ai hidden>KI</button>
          <label class="cloud-upload-round" title="Dateien oder Fotos hochladen" aria-label="Dateien oder Fotos hochladen">${svg('plus')}<input type="file" multiple data-cloud-file></label><div class="cloud-capture"><label>Foto<input class="sr-only" type="file" accept="image/*" capture="environment" data-cloud-capture></label><label>Video<input class="sr-only" type="file" accept="video/*" capture="environment" data-cloud-capture></label></div>
          <button type="button" class="cloud-icon-btn" data-cloud-new aria-label="Neuer Ordner" title="Neuer Ordner">${svg('folderPlus')}</button>
          <button type="button" class="cloud-icon-btn" aria-label="Papierkorb" title="Papierkorb" data-cloud-open="trash">${svg('trash')}<span class="cloud-trash-count" data-cloud-trash-count hidden></span></button>
        </div>
      </form>
      <nav class="cloud-path" data-cloud-path aria-label="Ordnerpfad"></nav>
      <p data-cloud-status class="hint" role="status"></p>
      <div data-cloud-body class="cloud-body"></div>
    </section>
    <section data-cloud-panel="all" ${startAll ? '' : 'hidden'}><div class="document-library" data-cloud-library></div></section>
    <dialog class="modal cloud-dialog" data-cloud-dialog><form method="dialog" data-cloud-dialog-form><div class="modalhead"><h2 data-cloud-dialog-title></h2></div>
      <div class="modalbody"><div data-cloud-dialog-body></div><div class="cloud-dialog-actions"><button type="button" class="smallbtn" data-cloud-dialog-cancel>Abbrechen</button><button type="submit" class="primary" data-cloud-dialog-ok>OK</button></div></div></form></dialog>
  </div>`;

  const find = selector => root.querySelector(selector);
  const body = find('[data-cloud-body]'), status = find('[data-cloud-status]'), pathNav = find('[data-cloud-path]');
  const toolbar = find('[data-cloud-toolbar]'), search = find('#cloud-q'), aiButton = find('[data-cloud-ai]');
  const sortSelect = find('[data-cloud-sort]'), dialog = find('[data-cloud-dialog]');

  let current = startPhotos ? 'fotos' : (startAll ? 'root' : initialFolder);
  let activeTab = startPhotos ? 'photos' : (startAll ? 'all' : 'folders');
  let layout = startPhotos ? 'grid' : 'list';
  let sortMode = 'newest';
  let activeAlbum = null;
  let view = null, items = new Map(), sequence = 0, libraryRefresh = null, mode = 'folder', autoItems = [], galleryEntries = [];
  let aiReady = false, aiSearchEnabled = false;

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
      const box = find('[data-cloud-storage]'), summary = find('[data-cloud-storage-summary]');
      if (!info.disk) {
        const short = formatBytes(info.cloud.bytes) || '0 KB';
        if (summary) summary.innerHTML = `Speicher · <strong>${esc(short)}</strong>`;
        box.textContent = `Cloud: ${short} in ${info.cloud.files} Dateien`;
        return;
      }
      const used = info.disk.total - info.disk.free, share = Math.min(100, Math.round(used / info.disk.total * 100));
      if (summary) summary.innerHTML = `Speicher · <strong>${esc(formatBytes(info.disk.free))} frei</strong>`;
      box.innerHTML = `<span>Server: ${esc(formatBytes(info.disk.free))} frei von ${esc(formatBytes(info.disk.total))} · Cloud ${esc(formatBytes(info.cloud.bytes) || '0 KB')}</span>
        <meter class="cloud-meter" min="0" max="100" low="70" high="85" optimum="10" value="${share}" aria-label="${share} Prozent belegt">${share} %</meter>
        ${share >= 70 ? '<strong class="cloud-warn">Speicher wird knapp. Bitte VPS erweitern oder externen Speicher anschließen.</strong>' : ''}`;
    } catch { /* Storage info is optional. */ }
  }
  async function loadSettings() {
    if (synthetic) return;
    try {
      const s = await api('cloud/settings');
      aiReady = Boolean(s.providerConfigured && s.providerVerified && s.dataApproved);
      aiSearchEnabled = Boolean(s.aiSearch);
      aiButton.hidden = !aiReady;
    } catch { aiReady = false; aiSearchEnabled = false; aiButton.hidden = true; }
  }

  function sortItems(list) {
    const copy = [...list];
    if (sortMode === 'name') return copy.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'de'));
    if (sortMode === 'size') return copy.sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0));
    return copy.sort((a, b) => (Date.parse(b.deletedAt || b.at || '') || 0) - (Date.parse(a.deletedAt || a.at || '') || 0));
  }

  function crumbs(path) {
    if (activeTab === 'photos' && activeAlbum) {
      pathNav.hidden = false;
      pathNav.innerHTML = `<button type="button" class="linkbtn" data-cloud-album-back>‹ Alle Alben</button><span aria-hidden="true">›</span><strong aria-current="page">${esc(activeAlbum)}</strong>`;
      return;
    }
    pathNav.hidden = path.length < 2;
    pathNav.innerHTML = path.map((p, i) => i === path.length - 1 ? `<strong aria-current="page">${esc(p.name)}</strong>`
      : `<button type="button" class="linkbtn" data-cloud-open="${esc(p.id)}">${esc(p.name)}</button><span aria-hidden="true">›</span>`).join('');
  }
  const ocrHint = file => /^(?:image\/(?:jpeg|png|webp)|application\/pdf)$/.test(file.mime || '') && file.textStatus === 'pending' ? 'Text wird gelesen' : '';
  const meta = (...parts) => parts.filter(Boolean).map(esc).join(' · ');

  function registerEntry(entry) {
    const index = galleryEntries.length;
    galleryEntries.push(entry);
    return index;
  }

  function buildFileMenu(file, {down, trash, orderId}) {
    if (trash) {
      return `<div class="cloud-actions"><button type="button" class="smallbtn" data-cloud-act="restore" data-kind="file" data-id="${esc(file.id)}">Wiederherstellen</button><button type="button" class="smallbtn danger" data-cloud-act="delete" data-kind="file" data-id="${esc(file.id)}">Endgültig löschen</button></div>`;
    }
    return `<details class="cloud-row-menu"><summary aria-label="Aktionen für ${esc(file.name)}">⋯</summary><div class="cloud-menu">
      <a class="button" href="${esc(down)}" download="${esc(file.name)}">Herunterladen</a>
      ${orderId ? `<a class="button" href="#auftrag=${encodeURIComponent(orderId)}">Zum Auftrag</a>` : ''}
      <button type="button" data-cloud-act="rename" data-kind="file" data-id="${esc(file.id)}">Umbenennen</button>
      <button type="button" data-cloud-act="move" data-kind="file" data-id="${esc(file.id)}">Verschieben</button>
      <button type="button" class="danger-item" data-cloud-act="trash" data-kind="file" data-id="${esc(file.id)}">Löschen</button>
    </div></details>`;
  }

  function buildDocMenu(doc, url) {
    const ctx = contextLink(doc);
    return `<details class="cloud-row-menu"><summary aria-label="Aktionen für ${esc(doc.name)}">⋯</summary><div class="cloud-menu">
      ${url ? `<a class="button" href="${esc(url)}" download="${esc(doc.name)}">Herunterladen</a>` : ''}
      ${ctx ? ctx.replace('<a ', '<a class="button" ') : ''}
    </div></details>`;
  }

  function fileRow(file, {trash = false, location = ''} = {}) {
    items.set('f:' + file.id, file);
    const href = q('/api/cloud/file/' + file.id), down = q('/api/cloud/file/' + file.id + '?download=1');
    const isImage = String(file.mime || '').startsWith('image/');
    const [badgeKind, badgeLabel] = fileBadge(file);
    const entryIndex = registerEntry({
      url: href, mime: file.mime, name: file.name, orderId: null,
      fileId: file.id, canTrash: !trash
    });
    const thumb = isImage
      ? `<span class="cloud-file-thumb" data-kind="image"><img loading="lazy" src="${esc(href)}" alt=""></span>`
      : `<span class="cloud-file-thumb" data-kind="${badgeKind}">${badgeLabel}</span>`;
    const sub = meta(location, formatBytes(file.size), formatDay(file.deletedAt || file.at), ocrHint(file));
    return `<li class="cloud-file-row cloud-row" data-cloud-file="${esc(file.id)}">
      <button type="button" class="cloud-file-main" data-cloud-preview-index="${entryIndex}">
        ${thumb}
        <span class="cloud-file-text cloud-info"><strong>${esc(file.name)}</strong><p>${sub || 'Datei'}</p>${file.snippet ? `<span class="cloud-snippet">${snippet(file.snippet)}</span>` : ''}</span>
      </button>
      ${buildFileMenu(file, {down, trash, orderId: null})}
    </li>`;
  }

  function docRow(doc, location = '') {
    const url = downloadUrl(doc.url);
    const isImage = String(doc.mime || '').startsWith('image/');
    const [badgeKind, badgeLabel] = fileBadge(doc);
    const orderId = orderIdFromContext(doc.contextUrl);
    const entryIndex = url ? registerEntry({
      url, mime: doc.mime, name: doc.name, orderId
    }) : -1;
    const thumb = isImage && url
      ? `<span class="cloud-file-thumb" data-kind="image"><img loading="lazy" src="${esc(url)}" alt=""></span>`
      : `<span class="cloud-file-thumb" data-kind="${badgeKind}">${badgeLabel}</span>`;
    const sub = meta(doc.wg, doc.kind, location, formatBytes(doc.size), formatDay(doc.at));
    return `<li class="cloud-file-row cloud-row" data-cloud-doc="${esc(doc.id)}">
      <button type="button" class="cloud-file-main" ${entryIndex >= 0 ? `data-cloud-preview-index="${entryIndex}"` : 'disabled'}>
        ${thumb}
        <span class="cloud-file-text cloud-info"><strong>${esc(doc.name)}</strong><p>${sub || 'Dokument'}</p>${doc.snippet ? `<span class="cloud-snippet">${snippet(doc.snippet)}</span>` : ''}</span>
      </button>
      ${buildDocMenu(doc, url)}
    </li>`;
  }

  function photoTile(item) {
    const entryIndex = registerEntry({
      url: item.url, mime: item.mime, name: item.name, orderId: item.orderId ?? null,
      fileId: item.fileId ?? null, canTrash: Boolean(item.fileId && !item.trash)
    });
    const isImage = String(item.mime || '').startsWith('image/');
    const [badgeKind, badgeLabel] = fileBadge(item);
    const thumb = isImage
      ? `<img loading="lazy" src="${esc(item.url)}" alt="${esc(item.name)}">`
      : `<span class="cloud-file-thumb" data-kind="${badgeKind}">${badgeLabel}</span>`;
    const menu = item.fileId
      ? buildFileMenu(item.raw, {down: item.down, trash: false, orderId: item.orderId})
      : buildDocMenu(item.raw, item.url);
    return `<article class="cloud-photo-tile">
      <button type="button" class="cloud-photo-trigger" data-cloud-preview-index="${entryIndex}">
        <div class="cloud-photo-thumb">${thumb}</div>
        <div class="cloud-photo-caption"><strong>${esc(item.name)}</strong><small>${meta(item.wg, formatBytes(item.size), formatDay(item.at))}</small></div>
      </button>
      ${menu}
    </article>`;
  }

  function folderTile(folder, trash = false) {
    items.set('d:' + folder.id, folder);
    if (trash) return `<li class="cloud-file-row"><div class="cloud-file-main">${svg('folder')}<span class="cloud-file-text"><strong>${esc(folder.name)}</strong><small>Ordner mit Inhalt</small></span></div><div class="cloud-actions">
      <button type="button" class="smallbtn" data-cloud-act="restore" data-kind="folder" data-id="${esc(folder.id)}">Wiederherstellen</button><button type="button" class="smallbtn danger" data-cloud-act="delete" data-kind="folder" data-id="${esc(folder.id)}">Endgültig löschen</button></div></li>`;
    const menu = folder.fixed ? '' : `<details class="cloud-row-menu"><summary aria-label="Aktionen für ${esc(folder.name)}">⋯</summary><div class="cloud-menu">
      <button type="button" data-cloud-act="rename" data-kind="folder" data-id="${esc(folder.id)}">Umbenennen</button>
      <button type="button" data-cloud-act="move" data-kind="folder" data-id="${esc(folder.id)}">Verschieben</button>
      <button type="button" class="danger-item" data-cloud-act="trash" data-kind="folder" data-id="${esc(folder.id)}">Löschen</button></div></details>`;
    return `<li class="cloud-tile"><button type="button" class="cloud-folder" data-cloud-open="${esc(folder.id)}">${svg('folder')}<span>${esc(folder.name)}</span></button>${menu}</li>`;
  }

  function collectMediaItems() {
    const list = [];
    for (const f of sortItems(view.files ?? [])) {
      items.set('f:' + f.id, f);
      const href = q('/api/cloud/file/' + f.id);
      list.push({
        id: 'f:' + f.id, fileId: f.id, raw: f, name: f.name, mime: f.mime, size: f.size, at: f.at,
        url: href, down: q('/api/cloud/file/' + f.id + '?download=1'), wg: '', album: 'Eigene Uploads', orderId: null
      });
    }
    for (const d of sortItems(view.auto?.items ?? [])) {
      const url = downloadUrl(d.url);
      if (!url) continue;
      list.push({
        id: 'a:' + d.id, fileId: null, raw: d, name: d.name, mime: d.mime, size: d.size, at: d.at,
        url, down: url, wg: d.wg || '', album: d.wg || d.kind || 'Auftragsfotos', orderId: orderIdFromContext(d.contextUrl)
      });
    }
    return sortItems(list);
  }

  function renderPhotosView() {
    const allMedia = collectMediaItems();
    const photosOnly = allMedia.filter(item => String(item.mime || '').startsWith('image/'));
    const source = photosOnly.length ? photosOnly : allMedia;
    const albums = new Map();
    for (const item of source) {
      const key = item.album || 'Allgemein';
      if (!albums.has(key)) albums.set(key, []);
      albums.get(key).push(item);
    }
    const visible = activeAlbum ? (albums.get(activeAlbum) ?? []) : source;
    const foldersHtml = !activeAlbum && view.folders.length
      ? `<ul class="cloud-grid" aria-label="Ordner">${view.folders.map(f => folderTile(f, false)).join('')}</ul>`
      : '';
    const albumsHtml = !activeAlbum && albums.size > 1
      ? `<h2 class="cloud-sub">Alben</h2><div class="cloud-albums-grid">${[...albums.entries()].map(([name, list]) => {
          const cover = list.find(x => String(x.mime || '').startsWith('image/'));
          return `<button type="button" class="cloud-album-card" data-cloud-album="${esc(name)}">
            <div class="cloud-album-cover">${cover ? `<img loading="lazy" src="${esc(cover.url)}" alt="">` : svg('image')}<span class="cloud-album-count">${list.length}</span></div>
            <div class="cloud-album-meta"><strong>${esc(name)}</strong><small>${list.length} ${list.length === 1 ? 'Foto' : 'Fotos'}</small></div>
          </button>`;
        }).join('')}</div>`
      : '';
    const gridHtml = visible.length
      ? `<h2 class="cloud-sub">${activeAlbum ? esc(activeAlbum) : 'Alle Fotos'} <small>(${visible.length})</small></h2>${
          layout === 'list'
            ? `<ul class="cloud-file-list">${visible.map(item => item.fileId ? fileRow(item.raw) : docRow(item.raw)).join('')}</ul>`
            : `<div class="cloud-photo-grid">${visible.map(photoTile).join('')}</div>`
        }`
      : (!foldersHtml ? '<p class="cloud-empty">Noch keine Fotos vorhanden. Tippe oben auf +, um Fotos hochzuladen.</p>' : '');
    const more = (view.auto && view.auto.offset + (view.auto.items?.length ?? 0) < view.auto.total)
      ? `<button type="button" class="smallbtn" data-cloud-more-auto>Weitere Fotos laden</button>` : '';
    body.innerHTML = foldersHtml + albumsHtml + gridHtml + more;
  }

  function render() {
    items = new Map();
    galleryEntries = [];
    const trash = Boolean(view.folder?.trash);
    crumbs(view.path);
    for (const btn of root.querySelectorAll('[data-cloud-layout]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.cloudLayout === layout));
    }
    const trashBtn = find('[data-cloud-open="trash"]');
    if (trashBtn) trashBtn.setAttribute('aria-pressed', String(trash));
    const trashCountEl = find('[data-cloud-trash-count]');
    if (trashCountEl && Number.isFinite(view.trashCount)) {
      trashCountEl.hidden = view.trashCount <= 0;
      trashCountEl.textContent = view.trashCount > 99 ? '99+' : String(view.trashCount);
    }

    if (activeTab === 'photos' && !trash) {
      renderPhotosView();
      return;
    }

    const sortedFiles = sortItems(view.files ?? []);
    autoItems = sortItems(view.auto?.items ?? []);
    const folders = view.folders.length ? `<ul class="cloud-grid" aria-label="Ordner">${view.folders.map(f => folderTile(f, trash)).join('')}</ul>` : '';

    let filesHtml = '';
    if (sortedFiles.length) {
      if (layout === 'grid' && !trash) {
        const tiles = sortedFiles.map(f => {
          items.set('f:' + f.id, f);
          return photoTile({id:'f:'+f.id, fileId:f.id, raw:f, name:f.name, mime:f.mime, size:f.size, at:f.at, url:q('/api/cloud/file/'+f.id), down:q('/api/cloud/file/'+f.id+'?download=1'), wg:''});
        }).join('');
        filesHtml = `<h2 class="cloud-sub">Eigene Dateien</h2><div class="cloud-photo-grid">${tiles}</div>`;
      } else {
        filesHtml = `<h2 class="cloud-sub">${trash ? 'Dateien' : 'Eigene Dateien'}</h2><ul class="cloud-file-list">${sortedFiles.map(f => fileRow(f, {trash})).join('')}</ul>`;
      }
      if (!trash && view.filesTotal > view.files.length) {
        filesHtml += `<button type="button" class="smallbtn" data-cloud-more-files>Weitere Dateien laden (${view.filesTotal - view.files.length})</button>`;
      }
    }

    let autoHtml = '';
    if (view.auto) {
      if (autoItems.length) {
        if (layout === 'grid' && !trash) {
          const tiles = autoItems.map(d => {
            const url = downloadUrl(d.url);
            return url ? photoTile({id:'a:'+d.id, fileId:null, raw:d, name:d.name, mime:d.mime, size:d.size, at:d.at, url, down:url, wg:d.wg||'', orderId:orderIdFromContext(d.contextUrl)}) : '';
          }).join('');
          autoHtml = `<h2 class="cloud-sub">Aus dem Panel <small>(${view.auto.total})</small></h2><div class="cloud-photo-grid">${tiles}</div>`;
        } else {
          autoHtml = `<h2 class="cloud-sub">Aus dem Panel <small>(${view.auto.total})</small></h2><ul class="cloud-file-list">${autoItems.map(d => docRow(d)).join('')}</ul>`;
        }
      } else {
        autoHtml = `<h2 class="cloud-sub">Aus dem Panel <small>(0)</small></h2><p class="hint">Noch keine Dokumente.</p>`;
      }
      if (view.auto.offset + (view.auto.items?.length ?? 0) < view.auto.total) {
        autoHtml += `<button type="button" class="smallbtn" data-cloud-more-auto>Weitere laden</button>`;
      }
    }

    const empty = !folders && !filesHtml && !view.auto
      ? `<p class="cloud-empty">${trash ? 'Der Papierkorb ist leer. Gelöschtes bleibt hier 30 Tage.' : 'Dieser Ordner ist leer. Dateien hierher ziehen oder oben auf + tippen.'}</p>` : '';
    body.innerHTML = folders + filesHtml + autoHtml + empty + (trash && (view.files.length || view.folders.length) ? '<p class="hint">Gelöschtes wird nach 30 Tagen automatisch endgültig entfernt.</p>' : '');
  }

  async function open(id, {keepStatus = false} = {}) {
    const request = ++sequence;
    mode = 'folder';
    if (!keepStatus) status.textContent = 'Wird geladen …';
    try {
      const result = await api(q('cloud/folder?id=' + encodeURIComponent(id) + '&sort=' + encodeURIComponent(sortMode)));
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
    const offset = view.auto.offset + view.auto.items.length;
    const next = await api(q('cloud/folder?id=' + encodeURIComponent(current) + '&offset=' + offset + '&sort=' + encodeURIComponent(sortMode)));
    view.auto = {...next.auto, offset:0, items:[...view.auto.items, ...next.auto.items]};
    render();
  }
  async function moreFiles() {
    const next = await api(q('cloud/folder?id=' + encodeURIComponent(current) + '&fileOffset=' + view.files.length + '&sort=' + encodeURIComponent(sortMode)));
    view.files = [...view.files, ...next.files]; view.filesTotal = next.filesTotal;
    render();
  }
  function showResults(results, label) {
    mode = 'search'; items = new Map(); galleryEntries = [];
    pathNav.hidden = false;
    pathNav.innerHTML = `<button type="button" class="linkbtn" data-cloud-open="${esc(current)}">‹ Zurück</button>`;
    const sorted = sortItems(results);
    const rows = sorted.map(r => r.type === 'file' ? fileRow(r, {location:r.location}) : docRow(r, r.location));
    status.textContent = label + (results.length ? ` · ${results.length} Treffer` : ' · keine Treffer');
    body.innerHTML = rows.length ? `<ul class="cloud-file-list">${rows.join('')}</ul>` : '<p class="cloud-empty">Nichts gefunden. Andere Begriffe probieren.</p>';
  }
  async function runSearch(ai = false) {
    const text = search.value.trim();
    if (!text) { void open(current); return; }
    const request = ++sequence;
    status.textContent = ai ? 'KI sucht …' : 'Suche läuft …';
    try {
      if (ai && !aiSearchEnabled && aiReady && !synthetic) {
        await api('cloud/settings', {aiSearch: true});
        aiSearchEnabled = true;
      }
      const result = ai ? await api(q('cloud/ai-search'), {q:text}) : await api(q('cloud/search?q=' + encodeURIComponent(text)));
      if (request !== sequence) return;
      if (!ai && !result.results.length && aiReady && !synthetic) {
        status.textContent = 'Keine direkten Treffer · KI durchsucht Inhalte …';
        if (!aiSearchEnabled) {
          await api('cloud/settings', {aiSearch: true});
          aiSearchEnabled = true;
        }
        const aiResult = await api(q('cloud/ai-search'), {q:text});
        if (request !== sequence) return;
        showResults(aiResult.results, 'KI-Suche: ' + aiResult.keywords.join(', '));
        return;
      }
      showResults(result.results, ai ? 'KI-Suche: ' + result.keywords.join(', ') : 'Suche nach „' + text + '“');
    } catch (error) { if (request === sequence) status.textContent = error.message; }
  }

  async function uploadFiles(list) {
    const files = [...list];
    if (!files.length) return;
    const target = activeTab === 'photos' ? 'fotos' : (current === 'trash' ? 'root' : current);
    let done = 0;
    for (const file of files) {
      status.textContent = `Lade hoch: ${file.name} (${done + 1} von ${files.length}) …`;
      try { await upload(q('/api/cloud/upload/' + encodeURIComponent(target)), file,percent=>{status.textContent=`${file.name} · ${percent} % (${done+1} von ${files.length})`;}); done++; }
      catch (error) { toast(`${file.name}: ${error.message}`, {error:true}); }
    }
    status.textContent = done ? `${done} ${done === 1 ? 'Datei' : 'Dateien'} hochgeladen.` : '';
    void loadStorage();
    if (mode === 'folder') await open(target, {keepStatus:true});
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
      if (mode === 'search') await runSearch(); else await open(current, {keepStatus:true});
    } catch (error) { toast(error.message, {error:true}); }
  }

  function openLightbox(index, opener) {
    const previewable = galleryEntries.map((entry, idx) => ({...entry, _idx: idx})).filter(entry => canPreviewDocument(entry.mime));
    const clicked = galleryEntries[index];
    if (!clicked) return;
    const start = previewable.findIndex(e => e._idx === index);
    if (start < 0) {
      status.textContent = 'Für dieses Dateiformat ist keine Vorschau verfügbar. Nutze das Menü zum Herunterladen.';
      return;
    }
    const itemsList = previewable.map(entry => ({
      url: entry.url,
      mime: entry.mime,
      name: entry.name,
      orderId: entry.orderId ?? null,
      onDelete: entry.canTrash && entry.fileId ? async () => {
        await api(q('cloud/files/' + entry.fileId), {action: 'trash'});
        toast('In den Papierkorb gelegt.');
        void open(current, {keepStatus: true});
        return true;
      } : null
    }));
    try {
      openReceiptPreview({url: itemsList[start].url, mime: itemsList[start].mime, name: itemsList[start].name, items: itemsList, index: start, opener, sourceRoot: root, fullscreen: true});
    } catch (error) {
      status.textContent = error.message;
    }
  }

  root.addEventListener('click', event => {
    const target = event.target.closest('button,a');
    if (!target || !root.contains(target)) return;
    if (target.dataset.cloudAlbum) { activeAlbum = target.dataset.cloudAlbum; render(); return; }
    if ('cloudAlbumBack' in target.dataset) { activeAlbum = null; render(); return; }
    if (target.dataset.cloudLayout) { layout = target.dataset.cloudLayout; if (view) render(); return; }
    if (target.dataset.cloudOpen) {
      search.value = '';
      activeAlbum = null;
      if (target.dataset.cloudOpen === 'trash' && activeTab === 'photos') {
        activeTab = 'folders';
        for (const tab of root.querySelectorAll('[data-cloud-tab]')) tab.setAttribute('aria-selected', String(tab.dataset.cloudTab === 'folders'));
      }
      void open(target.dataset.cloudOpen);
      return;
    }
    if (target.dataset.cloudAct) { void act(target); return; }
    if (target.matches('[data-cloud-new]')) {
      void askName('Neuer Ordner').then(async name => {
        if (!name) return;
        const parent = activeTab === 'photos' ? 'fotos' : (current === 'trash' ? 'root' : current);
        try { await api(q('cloud/folders'), {parentId:parent, name}); await open(parent, {keepStatus:true}); toast('Ordner angelegt.'); }
        catch (error) { toast(error.message, {error:true}); }
      });
      return;
    }
    if (target.matches('[data-cloud-more-files]')) { void moreFiles().catch(error => toast(error.message, {error:true})); return; }
    if (target.matches('[data-cloud-more-auto]')) { void moreAuto().catch(error => toast(error.message, {error:true})); return; }
    if (target.dataset.cloudPreviewIndex !== undefined) {
      openLightbox(Number(target.dataset.cloudPreviewIndex), target);
      return;
    }
    if (target.matches('[data-cloud-ai]')) { void runSearch(true); return; }
    if (target.dataset.cloudTab) {
      activeTab = target.dataset.cloudTab;
      activeAlbum = null;
      for (const tab of root.querySelectorAll('[data-cloud-tab]')) tab.setAttribute('aria-selected', String(tab === target));
      const all = activeTab === 'all';
      find('[data-cloud-panel="folders"]').hidden = all;
      find('[data-cloud-panel="all"]').hidden = !all;
      if (all) {
        if (!libraryRefresh) libraryRefresh = mountDocumentLibrary(find('[data-cloud-library]'), {api, synthetic, toast});
      } else if (activeTab === 'photos') {
        layout = 'grid';
        void open('fotos');
      } else {
        layout = 'list';
        void open(current === 'fotos' ? 'root' : current);
      }
    }
  });
  sortSelect.addEventListener('change', () => {
    sortMode = sortSelect.value;
    if (!view || mode !== 'folder') return;
    if (view.filesTotal > view.files.length || (view.auto && view.auto.total > (view.auto.items?.length ?? 0))) {
      void open(current, {keepStatus: true});
    } else {
      render();
    }
  });
  find('[data-cloud-search]').addEventListener('submit', event => { event.preventDefault(); void runSearch(false); });
  for(const field of root.querySelectorAll('[data-cloud-file],[data-cloud-capture]'))field.addEventListener('change', event => { const input = event.target; void uploadFiles(input.files).finally(() => { input.value = ''; }); });
  // Desktop: drop files anywhere on the cloud to upload into the open folder.
  root.addEventListener('dragover', event => { if (mode === 'folder' && !view?.folder?.trash && event.dataTransfer?.types?.includes('Files')) { event.preventDefault(); root.classList.add('cloud-drop'); } });
  root.addEventListener('dragleave', event => { if (!root.contains(event.relatedTarget)) root.classList.remove('cloud-drop'); });
  root.addEventListener('drop', event => { root.classList.remove('cloud-drop'); if (!event.dataTransfer?.files?.length || mode !== 'folder' || view?.folder?.trash) return; event.preventDefault(); void uploadFiles(event.dataTransfer.files); });

  if (startAll) {
    libraryRefresh = mountDocumentLibrary(find('[data-cloud-library]'), {api, synthetic, toast});
  } else {
    void open(current);
  }
  void loadStorage(); void loadSettings();
  return canRender => {
    if (!root.isConnected || !canRender() || dialog.open) return Promise.resolve(false);
    if (libraryRefresh && !find('[data-cloud-panel="all"]').hidden) return libraryRefresh(canRender);
    if (mode === 'folder' && !root.querySelector('details[open]')) return open(current, {keepStatus:true}).then(() => true);
    return Promise.resolve(true);
  };
}

async function defaultUpload(path,file,progress){
  return uploadMedia(path,file,progress,{'X-File-Name':encodeURIComponent(file.name)});
}
