import {esc} from './chat-ui.js';
import {openReceiptPreview, validateDocumentUrl, canPreviewDocument} from './receipt-preview.js';
import {bindOrganization, categoryOptions, organizationRow} from './document-organization.js';

const sources = {
  order: 'Auftrag',
  accounting: 'Buchhaltung',
  chat: 'Panelchat',
  whatsapp: 'WhatsApp',
  mail: 'E-Mail',
  business: 'Firmenkunden',
  export: 'Buchhaltungsexport'
};
const day = new Intl.DateTimeFormat('de-DE', {dateStyle:'medium', timeZone:'Europe/Berlin'});
const size = new Intl.NumberFormat('de-DE', {maximumFractionDigits:1});
const pageSize = 50;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function downloadUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('/api/')) return '';
  try {
    const url = new URL(value, window.location.href);
    if (url.pathname === '/api/books/download' && !url.hash && url.searchParams.size === 1 && uuid.test(url.searchParams.get('id'))) {
      return url.pathname + url.search;
    }
    const allowed = validateDocumentUrl(value);
    return allowed.pathname + allowed.search;
  } catch { return ''; }
}

export function contextLink(doc) {
  const hash = doc.contextUrl;
  if (typeof hash !== 'string') return '';
  const labels = {auftrag:'Auftrag öffnen', chat:'Panelchat öffnen', mail:'E-Mail öffnen', whatsapp:'WhatsApp öffnen'};
  const match = /^#(auftrag|chat|mail|whatsapp)=([a-zA-Z0-9+%-]+)$/.exec(hash);
  let label;
  if (match && (match[1] === 'whatsapp' ? /^(?:\+|%2B)?\d{6,30}$/i.test(match[2]) : uuid.test(match[2]))) label = labels[match[1]];
  if (label && match[1] === 'auftrag') {
    const documentTabs = {Angebot:'price', Auftragsbestätigung:'price', Annahmeprotokoll:'intake', Rückgabeprotokoll:'return', Rechnung:'payment', Zahlungsbeleg:'payment'};
    const tab = doc.id?.includes(':history:') ? 'notes' : (documentTabs[doc.kind] || 'notes');
    return `<a data-document-context data-order="${esc(match[2])}" data-order-tab="${tab}" href="${esc(hash)}">${label}</a>`;
  }
  if (hash === '#finance-receipts') label = 'Belegablage öffnen';
  if (hash === '#business') label = 'Firmenkunden öffnen';
  if (hash === '/buchhaltung') label = 'Buchhaltung öffnen';
  return label ? `<a data-document-context href="${esc(hash)}">${label}</a>` : '';
}

function documentRow(doc, index) {
  const stamp = Date.parse(doc.at);
  const bytes = Number(doc.size);
  const fileSize = bytes > 0 ? (bytes >= 1024 * 1024 ? size.format(bytes / (1024 * 1024)) + ' MB' : size.format(bytes / 1024) + ' KB') : '';
  const details = [sources[doc.source], doc.kind, doc.wg, Number.isFinite(stamp) ? day.format(new Date(stamp)) : '', fileSize].filter(Boolean);
  const url = downloadUrl(doc.url);
  const preview = url && canPreviewDocument(doc.mime) ? `<button type="button" class="document-preview-title" data-document-preview="${index}"><strong>${esc(doc.name)}</strong></button>` : '';
  const download = url ? `<a data-document-download href="${esc(url)}" download="${esc(doc.name)}">Herunterladen</a>` : '';
  return `<li class="document-library-row" data-document-id="${esc(doc.id)}">
    <div class="document-library-info">${preview||'<strong>'+esc(doc.name)+'</strong>'}<p>${esc(details.join(' · '))}</p>${doc.location?`<p>Ablage · <a href="#cloud-folder=${encodeURIComponent(doc.location.id)}">${esc(doc.location.path)}</a></p>`:''}${organizationRow(doc)}</div>
    ${download||contextLink(doc)?`<details class="cloud-more"><summary aria-label="Weitere Aktionen für ${esc(doc.name)}">⋯</summary><div class="cloud-menu">${download}${contextLink(doc)}</div></details>`:''}
  </li>`;
}

export function mountDocumentLibrary(root, {api, synthetic, toast, queue=''}) {
  root.innerHTML = `<header class="document-library-header"><div data-organization-controls></div></header>
    <div class="document-library-controls">
      <label>Dokumente suchen<input type="search" data-document-search maxlength="160" placeholder="Dateiname oder Auftragsnummer" autocomplete="off"></label>
      <label>Herkunft<select data-document-source><option value="">Alle Quellen</option>${Object.entries(sources).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></label>
    </div>
    <p data-document-status class="hint" role="status"></p>
    <button type="button" data-document-retry hidden>Erneut laden</button>
    <ul class="document-library-list" aria-label="Dokumente"></ul>
    <nav class="document-library-pages" aria-label="Dokumentseiten" hidden><button type="button" class="smallbtn" data-document-prev>Zurück</button><button type="button" class="smallbtn" data-document-next>Weiter</button></nav>`;
  const find = selector => root.querySelector(selector);
  const search = find('[data-document-search]'), source = find('[data-document-source]');
  const list = find('.document-library-list'), status = find('[data-document-status]');
  const pager = find('.document-library-pages'), prev = find('[data-document-prev]'), next = find('[data-document-next]');
  const retry = find('[data-document-retry]'), controls = find('[data-organization-controls]');
  let offset = 0, total = 0, documents = [], sequence = 0, timer, loading = false, lastSetupHtml;

  function setPageButtons() {
    pager.hidden = total <= pageSize;
    prev.disabled = loading || offset === 0;
    next.disabled = loading || offset + pageSize >= total;
  }
  async function load(background = false, canRender = () => true) {
    if (!root.isConnected) return true;
    if (background && (loading || !canRender())) return false;
    clearTimeout(timer);
    const request = ++sequence;
    loading = true;
    if (!background) {
      documents = [];
      list.replaceChildren();
      status.textContent = 'Dokumente werden geladen …';
      setPageButtons();
    }
    retry.hidden = true;
    const params = new URLSearchParams({limit:String(pageSize), offset:String(offset)});
    if (queue) params.set('queue',queue);
    if (synthetic) params.set('test', 'true');
    if (search.value.trim()) params.set('q', search.value.trim());
    if (source.value) params.set('source', source.value);
    try {
      const result = await api('documents?' + params);
      if (request !== sequence || !root.isConnected) return true;
      if (background && !canRender()) return false;
      total = result.total;
      if (offset > 0 && offset >= total) {
        offset = Math.max(0, Math.floor((total - 1) / pageSize) * pageSize);
        return load(false);
      }
      documents = result.documents;
      list.innerHTML = documents.map(documentRow).join('');
      const setupHtml=result.organization?categoryOptions(result.organization.categories)+(queue?'':'<a class="smallbtn" href="#settings-zuordnung">Zuordnungseinstellungen</a>'):'';
      if(setupHtml!==lastSetupHtml){controls.innerHTML=setupHtml;lastSetupHtml=setupHtml;}
      status.textContent = total ? `${offset + 1}–${offset + documents.length} von ${total} ${total === 1 ? 'Dokument' : 'Dokumenten'}` : (search.value || source.value ? 'Keine Dokumente für diese Auswahl gefunden.' : queue==='review'?'Keine Zuordnungen zu überprüfen.':queue==='ai'?'Noch keine KI-Zuordnungen.':'Noch keine Dokumente vorhanden.');
      return true;
    } catch (error) {
      if (request !== sequence || !root.isConnected) return true;
      status.textContent = error.message || 'Dokumente konnten nicht geladen werden.';
      retry.hidden = false;
      return false;
    } finally {
      if (request === sequence) { loading = false; setPageButtons(); }
    }
  }
  function filter(debounce) {
    sequence++;
    offset = 0;
    clearTimeout(timer);
    if (debounce) {
      loading = true;
      setPageButtons();
      timer = setTimeout(()=>void load(), 220);
    } else void load();
  }
  search.addEventListener('input', ()=>filter(true));
  search.addEventListener('keydown', event=>{ if (event.key === 'Enter') filter(false); });
  source.addEventListener('change', ()=>filter(false));
  prev.addEventListener('click', ()=>{ offset = Math.max(0, offset - pageSize); void load(); });
  next.addEventListener('click', ()=>{ offset += pageSize; void load(); });
  retry.addEventListener('click', ()=>void load());
  list.addEventListener('click', event=>{
    const opener = event.target.closest('[data-document-preview]');
    if (!opener) return;
    const doc = documents[Number(opener.dataset.documentPreview)];
    if (!doc) return;
    try { openReceiptPreview({url:doc.url, mime:doc.mime, name:doc.name, opener, sourceRoot:root,gallery:[...list.querySelectorAll('[data-document-preview]')]}); }
    catch (error) { status.textContent = error.message; }
  });
  bindOrganization(root, {synthetic, refresh:()=>load(), toast});
  void load();
  return canRender => load(true, canRender);
}
