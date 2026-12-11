import {mountReceiptPicker} from './receipt-picker.js';
import {attachReceiptAssistant} from './assistant.js';
import {uploadReceiptFile} from './receipt-capture.js';
import {esc,invoiceRows,ledgerStatus,receiptReview,receiptDone} from './finance-data.js';
import {overviewView,ledgerView,receiptView,receiptCard,invoiceView} from './finance-views.js';
import {bankDetail,receiptDetail,invoiceDetail,receiptURL} from './finance-details.js';
import {mountFinancePreview} from './finance-preview.js';
import {mountFinanceClose} from './finance-close.js';
import {openReceiptPreview,canPreviewDocument} from './receipt-preview.js';

const routes={finance:'overview','finance-bank':'ledger','finance-income':'ledger','finance-expenses':'ledger',
  'finance-receipts':'receipts','finance-ai':'receipts','finance-review':'receipts','finance-friday':'receipts',
  'finance-invoices':'invoices','finance-advisor':'closing'};
export const financeSection=view=>routes[view]??null;
const tabs=[['finance','Übersicht'],['finance-bank','Umsätze'],['finance-receipts','Belege'],['finance-invoices','Rechnungen']];
export function financeMarkup(view){
  const active=financeSection(view);
  return `<div class="finance-workspace" id="finance-workspace">
    <header class="fz-header"><h1>Finanzen</h1><div class="fz-header-actions"><button type="button" class="fz-subtle" data-finance-scan>+ Beleg scannen</button><button type="button" class="fz-subtle" data-view="finance-advisor" ${active==='closing'?'aria-current="page"':''}>Monatsabschluss</button></div></header>
    <nav class="finance-top-nav fz-tabs" aria-label="Finanzregister">${tabs.map(([id,label])=>
      `<button type="button" data-view="${id}" ${routes[id]===active?'aria-current="page"':''}>${label}${id==='finance-receipts'?'<span data-finance-badge class="fz-count" hidden></span>':''}</button>`).join('')}</nav>
    <p data-finance-status class="fz-message" role="status" aria-live="polite"></p>
    <div data-finance-automatch hidden></div>
    <div class="fz-split"><section data-finance-list aria-label="${active==='ledger'?'Umsatzliste':active==='receipts'?'Belegliste':'Finanzbereich'}"></section>
    <aside data-finance-side class="fz-side" aria-label="Details" hidden></aside></div>
    <dialog data-finance-sheet class="fz-sheet" aria-label="Details"></dialog>
    <dialog data-finance-capture class="fz-sheet" aria-label="Beleg scannen"></dialog></div>`;
}
const query=(path,values)=>path+(values?'?'+new URLSearchParams(values):'');
const moneyInput=value=>{
  const v=String(value??'').trim();
  if(!v)return null;
  if(!/^\d{1,8}(?:[.,]\d{1,2})?$/.test(v))throw Error('Bitte einen Betrag wie 49,90 eingeben.');
  const [whole,fraction='']=v.split(/[.,]/);return Number(whole)*100+Number(fraction.padEnd(2,'0'));
};
const savedText='Gespeichert.';
let jumpFilter=null,jumpAmount=null,jumpReceipt=null;
export function focusFinanceReceipt(id){jumpReceipt=id;}
export function mountFinanceWorkspace(root,{view,api,synthetic,standalone=true,orders,toast,navigate}){
  const section=financeSection(view),list=root.querySelector('[data-finance-list]'),side=root.querySelector('[data-finance-side]');
  const sheet=root.querySelector('[data-finance-sheet]'),capture=root.querySelector('[data-finance-capture]');
  const badge=root.querySelector('[data-finance-badge]'),status=root.querySelector('[data-finance-status]'),autoBanner=root.querySelector('[data-finance-automatch]');
  const narrow=window.matchMedia?.('(max-width: 760px)')??{matches:false},invoices=invoiceRows(orders);
  let thumbs=null,lastAutoLinked=[];
  let selected=null,opener=null,busy=false,serial=0,previewAbort=null,loaded=null,limit=10;
  let filter=jumpFilter??({'finance-income':'credit','finance-expenses':'debit'})[view]??'all',receiptFolder='review',hideInternal=true;
  let searchAmount=jumpAmount,receiptToOpen=section==='receipts'?jumpReceipt:null;jumpFilter=null;jumpAmount=null;jumpReceipt=null;
  const renderAutoBanner=()=>{
    if(!autoBanner)return;
    if(!lastAutoLinked.length){autoBanner.hidden=true;autoBanner.replaceChildren();return;}
    const label=lastAutoLinked.length===1?(lastAutoLinked[0].partner||lastAutoLinked[0].label||'Beleg'):`${lastAutoLinked.length} Belege`;
    autoBanner.hidden=false;
    autoBanner.innerHTML=`<div class="fz-auto-match-banner" role="status"><div><strong>Automatisch zugeordnet</strong><small>${esc(label)}</small></div><div class="fz-auto-match-actions"><button type="button" class="fz-undo-btn" data-finance-undo>Rückgängig</button></div></div>`;
  };
  const openFinanceLightbox=(docId,trigger)=>{
    if(!loaded)return;
    const docs=loaded.docs.filter(d=>canPreviewDocument(d.mime));
    const idx=docs.findIndex(d=>d.id===docId);
    if(idx<0)return;
    const items=docs.map(d=>({url:d.url??receiptURL(d.id,synthetic),mime:d.mime,name:d.filename}));
    openReceiptPreview({...items[idx],items,index:idx,opener:trigger,sourceRoot:root,fullscreen:true});
  };
  const report=(message,error=false)=>{
    const target=error&&(capture.open||sheet.open)?(capture.open?capture.querySelector('[data-capture-status]'):sheet.querySelector('[data-detail-status]'))??status:status;
    target.textContent=message;target.classList.toggle('error',error);
  };
  const scoped=path=>query(path,synthetic?{test:'true'}:null);
  const closeDetails=()=>{
    selected=null;previewAbort?.abort();side.hidden=true;side.replaceChildren();
    if(sheet.open)sheet.close();
    sheet.replaceChildren();if(opener?.isConnected)opener.focus();
    for(const button of list.querySelectorAll('[aria-expanded="true"]'))button.setAttribute('aria-expanded','false');
  };
  sheet.addEventListener('close',()=>{if(selected&&narrow.matches&&!sheet.open)closeDetails();});
  const media=()=>{if(selected)drawDetail();};narrow.addEventListener?.('change',media);
  const unmount=new window.MutationObserver(()=>{if(!root.isConnected){unmount.disconnect();previewAbort?.abort();thumbs?.abort();narrow.removeEventListener?.('change',media);}});
  unmount.observe(document.getElementById('app'),{childList:true});
  if(section==='closing'){mountFinanceClose(list,{api,toast,synthetic});return;}
  function drawDetail(edit=false,focus=false){
    if(!selected)return;
    previewAbort?.abort();previewAbort=new window.AbortController();
    const [kind,key]=selected;
    const entity=kind==='bank'?loaded?.bank.find(item=>item.revisionId===key):kind==='receipt'?loaded?.docs.find(doc=>doc.id===key):invoices.find(item=>item.key===key);
    if(!entity){closeDetails();return;}
    const source=kind==='bank'?bankDetail(entity,{proposal:loaded.proposals.get(key),docs:loaded.docs.filter(doc=>!doc.archived)}):
      kind==='receipt'?receiptDetail(entity,{supplier:loaded.supplier.get(key),edit}):invoiceDetail(entity,synthetic);
    const panel=narrow.matches?sheet:side;
    if(panel===sheet){side.hidden=true;side.replaceChildren();if(!sheet.open)sheet.showModal();}
    else if(sheet.open){sheet.close();sheet.replaceChildren();}
    panel.hidden=false;panel.dataset.miraEntityType=kind;panel.dataset.miraEntityId=String(key);panel.classList.toggle('accounting-document',kind==='receipt');panel.innerHTML=`<header class="fz-detail-head"><h2>${esc(source.title)}</h2>${kind==='receipt'?'<button type="button" class="smallbtn" data-ki-mobile aria-label="Mira zum Beleg öffnen">Mira</button>':''}<button class="fz-icon" type="button" data-finance-close aria-label="Details schließen"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
      <p data-detail-status role="status"></p><div class="fz-detail-grid"><div class="fz-detail-fields">${source.html}</div>${source.preview||source.remote?'<div class="fz-original" data-finance-original aria-label="Originalvorschau"></div>':''}</div>`;
    if(kind==='bank')mountReceiptPicker(panel,loaded.docs.filter(doc=>!doc.archived),entity);
    if(source.preview){
      const d=source.preview,origBox=panel.querySelector('[data-finance-original]');
      origBox.dataset.financeOriginalDoc=d.id||'';
      origBox.style.cursor='zoom-in';
      origBox.title='Klicken für Vollbild-Vorschau';
      mountFinancePreview(origBox,{url:d.url??receiptURL(d.id,synthetic),mime:d.mime,name:d.filename,signal:previewAbort.signal});
    }
    else if(source.remote){
      const target=panel.querySelector('[data-finance-original]'),signal=previewAbort.signal;
      target.textContent='Originale werden geladen …';
      api('accounting/qonto-overview/transaction/'+key).then(data=>{
        if(signal.aborted)return;
        target.innerHTML=data.items.map(d=>`<p><button class="fz-subtle" type="button" data-remote-attachment="${esc(d.id)}">${esc(d.name)}</button></p>`).join('')||'Kein Original verfügbar.';
        const preview=document.createElement('div');target.append(preview);
        const show=doc=>{
          const mime=/\.png$/i.test(doc.name)?'image/png':/\.jpe?g$/i.test(doc.name)?'image/jpeg':'application/pdf';
          const url='/api/accounting/qonto-overview/transaction/'+key+'/attachment/'+encodeURIComponent(doc.id);
          const link=document.createElement('a');link.textContent='Original öffnen';link.href=url;link.target='_blank';link.rel='noreferrer';
          const content=document.createElement('div');
          content.style.cursor='zoom-in';content.title='Klicken für Vollbild-Vorschau';
          content.addEventListener('click',event=>{if(!event.target.closest('a,button'))openReceiptPreview({url:url+'?preview=true',mime,name:doc.name,opener:content,sourceRoot:root,fullscreen:true});},{signal});
          preview.replaceChildren(content,link);
          mountFinancePreview(content,{url:url+'?preview=true',mime,name:doc.name,signal});
        };
        target.addEventListener('click',event=>{const doc=data.items.find(d=>d.id===event.target.closest('button')?.dataset.remoteAttachment);if(doc)show(doc);},{signal});
        if(data.items[0])show(data.items[0]);
      }).catch(()=>{if(!signal.aborted)target.textContent='Original derzeit in Qonto öffnen.';});
    }
    if(kind==='receipt'&&!entity.archived)attachReceiptAssistant(panel.querySelector('[data-fz-assistant]'),entity,{synthetic});
    if(focus)panel.querySelector('[data-finance-close]').focus();
  }
  function draw(){
    if(!loaded)return;
    thumbs?.abort();thumbs=new window.AbortController();
    const {docs,bank,proposals,matches,supplier,overview,linked,loadedReview,loadedDocs,missing}=loaded;
    const review=docs.filter(d=>receiptReview(d,linked.has(d.id))),done=docs.filter(d=>receiptDone(d,linked.has(d.id)));
    const shown=receiptFolder==='review'?[...review,...docs.filter(d=>d.folder==='pending'&&!linked.has(d.id))]:done;
    badge.hidden=!review.length;badge.textContent=review.length?String(review.length):'';
    const key=selected?.[1];
    if(section==='overview')list.innerHTML=overviewView({data:overview,reviewCount:review.length,
      missing,
      late:invoices.filter(i=>i.state==='late').length,known:loadedReview&&loadedDocs&&Number.isSafeInteger(overview?.balance)});
    if(section==='ledger')list.innerHTML=ledgerView({items:bank,proposals,filter,hideInternal,selected:key,searchAmount});
    if(section==='receipts'){
      list.innerHTML=receiptView({docs:shown.slice(0,limit),reviewCount:review.length,folder:receiptFolder,matches,supplier,selected:key,more:shown.length>limit,receiptStatus:loaded.receiptStatus,synthetic});
      for(const node of list.querySelectorAll('[data-finance-thumb]')){
        const doc=shown.find(d=>d.id===node.dataset.financeThumb);
        mountFinancePreview(node,{url:doc.url??receiptURL(doc.id,synthetic),mime:doc.mime,name:doc.filename,signal:thumbs.signal,thumbnail:true});
      }
    }
    if(section==='invoices')list.innerHTML=invoiceView({invoices,filter,selected:key});
    if(selected)drawDetail();
  }
  async function load(canRender=()=>true){
    const token=++serial;
    const none=Promise.resolve(null);
    const settled=await Promise.allSettled([
      standalone?api(query('accounting',{exceptions:'true',...(section==='receipts'?{archive:'true'}:{}),...(synthetic?{test:'true'}:{})})):none,
      standalone&&!synthetic?api('finance/ledger'):none,standalone&&!synthetic?api('accounting/bank/review'):none,
      standalone&&!synthetic&&section==='receipts'?api('accounting/qonto-supplier-intake'):none,
      section==='overview'&&standalone?api(scoped('finance/overview')):none,
      standalone&&!synthetic&&section==='receipts'?api('finance/receipt-status'):none
    ]);
    if(token!==serial||!root.isConnected||!canRender())return false;
    const [documents,ledger,review,imports,overview,receiptStatus]=settled.map(r=>r.status==='fulfilled'?r.value:null);
    const docs=[...(documents?.documents??[]),...(documents?.archive??[]).map(doc=>({...doc,folder:'done',archived:true,...(doc.cloudFileId?{url:'/api/cloud/file/'+encodeURIComponent(doc.cloudFileId)+(synthetic?'?test=true':'')}: {})}))],bank=ledger?.items??[],proposals=new Map((review?.items??[]).map(row=>[row.revisionId,row]));
    const hits=new Map();for(const proposal of proposals.values())for(const doc of proposal.documents){if(!hits.has(doc.id))hits.set(doc.id,[]);hits.get(doc.id).push(proposal);}
    const matches=new Map([...hits].filter(([,rows])=>rows.length===1&&rows[0].documents.length===1).map(([id,[row]])=>[id,row]));
    const supplier=new Map((imports?.documents??[]).map(doc=>[doc.id,doc]));
    loaded={docs,bank,proposals,matches,supplier,overview,receiptStatus,linked:new Set(bank.map(item=>item.classification?.documentId).filter(Boolean)),
      missing:review?.missingCount??bank.filter(item=>ledgerStatus(item,proposals.has(item.revisionId))[0]==='danger').length,loadedDocs:Boolean(documents),loadedReview:synthetic||Boolean(ledger&&review)};
    if(receiptToOpen){
      const doc=loaded.docs.find(row=>row.id===receiptToOpen);
      receiptToOpen=null;
      if(doc){selected=['receipt',doc.id];receiptFolder=receiptDone(doc,loaded.linked.has(doc.id))?'done':'review';}
    }
    draw();
    if(settled.slice(0,3).some(r=>r.status==='rejected'))report('Ein Teil der Finanzdaten ist gerade nicht verfügbar.',true);
    return true;
  }
  function showScan(revisionId=0){
    capture.innerHTML=`<header class="fz-detail-head"><h2>Beleg scannen</h2><button type="button" class="fz-icon" data-finance-capture-close aria-label="Scan schließen"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
      <div class="fz-detail-fields"><p>PDF oder Foto auswählen. Pro Datei sind bis zu 100 MB möglich.</p><div class="fz-detail-actions">
      <label class="fz-file">Datei auswählen<input type="file" data-finance-file="${revisionId}" accept="application/pdf,image/jpeg,image/png,image/webp" ${revisionId?'':'multiple'}></label>
      <label class="fz-file">Beleg fotografieren<input type="file" data-finance-file="${revisionId}" accept="image/jpeg,image/png,image/webp" capture="environment"></label></div><p data-capture-status role="status"></p></div>`;
    capture.showModal();capture.querySelector('[data-finance-capture-close]').focus();
  }
  function action(task,button,after=true){
    if(busy)return;busy=true;if(button)button.disabled=true;
    void (async()=>{try{const message=await task();if(after)await load();report(message??savedText);}
      catch(error){report(error.message,true);}
      finally{busy=false;if(button?.isConnected)button.disabled=false;}})();
  }
  function selectedBank(){return selected?.[0]==='bank'?loaded?.bank.find(item=>item.revisionId===selected[1]):null;}
  function bankPayload(item,fields){return {revisionId:item.revisionId,version:item.classification?.version??0,...fields};}
  root.addEventListener('click',event=>{
    const thumb=event.target.closest('[data-finance-thumb]');
    if(thumb&&loaded){
      event.preventDefault();event.stopPropagation();
      openFinanceLightbox(thumb.dataset.financeThumb,thumb);
      return;
    }
    const origBox=event.target.closest('[data-finance-original]');
    if(origBox&&origBox.dataset.financeOriginalDoc&&!event.target.closest('a,button')){
      openFinanceLightbox(origBox.dataset.financeOriginalDoc,origBox);
      return;
    }
    const button=event.target.closest('button');if(!button)return;
    const d=button.dataset;
    if('financeUndo' in d&&lastAutoLinked.length){
      action(async()=>{
        await api('accounting/bank/undo',{items:lastAutoLinked.map(({revisionId,documentId})=>({revisionId,documentId}))});
        lastAutoLinked=[];renderAutoBanner();
        return 'Automatische Zuordnung rückgängig gemacht.';
      },button);
      return;
    }
    if(d.financeUndoSingle&&!synthetic){
      action(async()=>{
        await api('accounting/bank/undo',{revisionId:Number(d.financeUndoSingle),documentId:d.docId||null});
        lastAutoLinked=lastAutoLinked.filter(item=>item.revisionId!==Number(d.financeUndoSingle));
        renderAutoBanner();
        return 'Automatische Zuordnung rückgängig gemacht.';
      },button);
      return;
    }
    if('financeClose' in d){closeDetails();return;}
    if('financeCaptureClose' in d){if(!busy)capture.close();return;}
    if('financeScan' in d&&standalone){showScan(Number(d.financeScan)||0);return;}
    if('financeCreate' in d){
      capture.innerHTML=`<header class="fz-detail-head"><h2>Rechnung erstellen</h2><button type="button" class="fz-icon" data-finance-capture-close aria-label="Schließen"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
        <div class="fz-detail-fields"><p>Wähle den Auftrag, den du abrechnen möchtest.</p>${orders.filter(o=>o.offer&&!['paid','unpaid'].includes(o.invoice?.status)).map(o=>
          `<button type="button" class="fz-row" data-finance-order-action="invoiceDraft" data-finance-order-id="${encodeURIComponent(o.id)}"><strong>${esc(o.source.name||o.wg)}</strong><small>${esc(o.wg)}</small></button>`).join('')||'<a class="button" href="#orders">Zu den Aufträgen</a>'}</div>`;
      capture.showModal();return;
    }
    if(d.financeTrend){list.querySelector('.fz-trend-value').textContent=d.financeTrend;return;}
    if('clearAmount' in d){searchAmount=null;draw();return;}
    if(d.financeFindQonto){
      const doc=loaded?.docs.find(row=>row.id===d.financeFindQonto);
      jumpAmount=doc?.classification?.amountMinor??doc?.aiReview?.amountMinor??null;jumpFilter='debit';
      navigate('finance-bank');return;
    }
    if(d.financeJump){jumpFilter=d.financeJump==='finance-bank'?'missing':d.financeJump==='finance-invoices'?'late':null;navigate(d.financeJump);return;}
    if(d.ledgerFilter||d.invoiceFilter||d.receiptFilter){closeDetails();filter=d.ledgerFilter||d.invoiceFilter||filter;receiptFolder=d.receiptFilter||receiptFolder;limit=10;draw();return;}
    if('financeMore' in d){limit+=10;draw();return;}
    if(d.financeLedger||d.financeReceipt||d.financeInvoice){
      opener=button;selected=d.financeLedger?['bank',Number(d.financeLedger)]:d.financeReceipt?['receipt',d.financeReceipt]:['invoice',d.financeInvoice];
      for(const el of list.querySelectorAll('[aria-expanded="true"]'))el.setAttribute('aria-expanded','false');if(button.hasAttribute('aria-expanded'))button.setAttribute('aria-expanded','true');
      drawDetail('financeEdit' in d,true);return;
    }
    if(busy||!loaded)return;
    if(d.financeCheck&&!synthetic){
      const doc=loaded.docs.find(row=>row.id===d.financeCheck),card=button.closest('[data-receipt-id]');
      if(!doc||!card)return;
      const feedback=card.querySelector('[data-receipt-feedback]');
      button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='KI prüft …';feedback.hidden=true;
      void (async()=>{try{
        const {review,matches,autoLinked,checkedAt}=await api('finance/receipt-check',{documentId:doc.id});
        if(!card.isConnected)return;
        if(autoLinked?.length){
          lastAutoLinked=autoLinked;renderAutoBanner();
          await load();
          report('Beleg geprüft und automatisch zugeordnet.');
          return;
        }
        doc.aiReview=review;
        doc.folder=review.status==='READY'?(review.payment==='cash'?'cash':'invoices'):'review';
        const count=loaded.docs.filter(row=>receiptReview(row,loaded.linked.has(row.id))).length;
        badge.hidden=!count;badge.textContent=count?String(count):'';
        list.querySelector('[data-receipt-filter="review"]').textContent='Zu klären ('+count+')';
        const stamp=list.querySelector('[data-receipt-run]');
        if(stamp&&checkedAt){loaded.receiptStatus.lastRun=checkedAt;stamp.textContent=new Date(checkedAt).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'}); }
        if(matches?.length===1)loaded.matches.set(doc.id,matches[0]);else loaded.matches.delete(doc.id);
        const template=document.createElement('template');
        template.innerHTML=receiptCard(doc,{folder:receiptFolder,matches:loaded.matches,supplier:loaded.supplier,selected:selected?.[1],synthetic});
        const replacement=template.content.firstElementChild;
        card.replaceWith(replacement);
        mountFinancePreview(replacement.querySelector('[data-finance-thumb]'),{url:receiptURL(doc.id,false),mime:doc.mime,name:doc.filename,signal:thumbs.signal,thumbnail:true});
        const info=replacement.querySelector('[data-receipt-feedback]');info.textContent='KI-Prüfung abgeschlossen.';info.hidden=false;
        replacement.querySelector('[data-finance-check]')?.focus();
      }catch(error){feedback.textContent=error.message;feedback.hidden=false;}
      finally{button.disabled=false;button.removeAttribute('aria-busy');button.textContent='Neu prüfen';}})();
      return;
    }
    if(d.financeAdopt&&!synthetic)action(async()=>{
      const doc=loaded.docs.find(row=>row.id===d.financeAdopt),r=doc.aiReview;
      await api('accounting/classify',{documentId:doc.id,version:doc.classification?.version??0,category:'OTHER_EXPENSE',paymentPath:r.alreadyPaid?'UNKNOWN':'UNPAID',amountMinor:r.amountMinor,documentDate:r.documentDate,partner:r.partner,note:''});
      return 'Eingangsrechnung übernommen.';
    },button);
    if('financeReceiptRefresh' in d)action(async()=> 'Belege aktualisiert.',button);
    if('ledgerRefresh' in d&&!synthetic)action(async()=>{await api('accounting/bank/sync',{});return 'Umsätze aktualisiert.';},button);
    if('financeHunt' in d&&!synthetic)action(async()=>{
      const targetRev=d.financeHunt?Number(d.financeHunt):null;
      const r=await api('accounting/bank/hunt',targetRev?{revisionId:targetRev}:{});
      if(r.skipped)return 'Bitte zuerst die Qonto-Verbindung prüfen.';
      if(r.autoLinked?.length){
        lastAutoLinked=r.autoLinked;renderAutoBanner();
        return `${r.autoLinked.length} ${r.autoLinked.length===1?'Beleg':'Belege'} automatisch zugeordnet.`;
      }
      if(targetRev){
        setTimeout(()=>{const panel=narrow.matches?sheet:side;panel.querySelector('[data-pick-receipt]')?.click();},60);
        return r.imported?`${r.imported} Belege gefunden – bitte im Auswahldialog zuordnen.`:'Kein eindeutiger Treffer – Belegauswahl geöffnet.';
      }
      return r.imported+' neue Belege gefunden.';
    },button);
    if('financeTriage' in d||d.financeTriageDoc||d.financeIgnore)action(async()=>{
      const doc=d.financeTriageDoc||d.financeIgnore,summary=await api(scoped('finance/triage'),{...(doc?{documentId:doc}:{}),...(d.financeIgnore?{ignore:true}:d.financeTriageDoc?{authorityConfirmed:true}:{})});
      if(doc){if(!summary.authority&&!summary.ignored)throw Error('Das Original konnte nicht verifiziert werden.');return summary.authority?'In Cloud › Behörden abgelegt.':'Beleg ignoriert. Original bleibt erhalten.';}
      return summary.checked+' Originale geprüft, '+(summary.authority+summary.decoration+summary.invoice)+' aussortiert.';
    },button);
    const bank=selectedBank();
    if('financeInspectAttachment' in d&&bank)action(async()=>{const r=await api('accounting/bank/attachment-inspection',{revisionId:bank.revisionId});return r.message;},button,false);
    if('financeNoReceipt' in d&&bank)action(async()=>{await api('finance/receipt-decision',{revisionId:bank.revisionId,required:bank.receipt_decision==='RECEIPT_NOT_REQUIRED'});},button);
    if(d.financeMatch||d.financeLedgerMatch)action(async()=>{
      const id=d.financeMatch||d.financeLedgerMatch,row=d.financeMatch?loaded.matches.get(id):loaded.proposals.get(bank?.revisionId);
      if(!row)return 'Dieser Vorschlag ist nicht mehr verfügbar.';
      const result=await api('accounting/bank/review',{revisionId:row.revisionId,version:row.version,category:'OPERATING_EXPENSE',documentId:id,...('financeAttach' in d?{attach:true}:{})});
      return result.attachment?(result.attachment.status==='ACCEPTED'?'Beleg an Qonto übergeben.':'Beleg verknüpft. Übergabe an Qonto bitte prüfen.'):'Beleg verknüpft.';
    },button);
    if(d.financeProposed&&bank){
      const doc=loaded.docs.find(d=>d.id===button.dataset.financeProposed),panel=narrow.matches?sheet:side;
      if(doc){let original=panel.querySelector('[data-finance-original]');if(!original){original=document.createElement('div');original.className='fz-original';original.dataset.financeOriginal='';panel.querySelector('.fz-detail-grid').append(original);}
        previewAbort.abort();previewAbort=new window.AbortController();original.replaceChildren();mountFinancePreview(original,{url:receiptURL(doc.id,false),mime:doc.mime,name:doc.filename,signal:previewAbort.signal});}
    }
    if('financeShare' in d&&selected?.[0]==='receipt')action(async()=>{
      const doc=loaded.docs.find(doc=>doc.id===selected[1]);await api('accounting/advisor-share',{documentId:doc.id,shared:!doc.advisorShared});
    },button);
  });
  root.addEventListener('change',event=>{
    const input=event.target;
    if(input.matches('[data-finance-internal]')){hideInternal=input.checked;closeDetails();draw();return;}
    if(!input.matches('[data-finance-file]')||!input.files.length)return;
    const files=[...input.files],bank=loaded?.bank.find(item=>item.revisionId===Number(input.dataset.financeFile));
    action(async()=>{try{
      for(const file of files){const {id}=await uploadReceiptFile(file,{synthetic});
        if(bank)await api('accounting/bank/classify',bankPayload(bank,{category:bank.classification?.category==='UNCLEAR'||!bank.classification?'OPERATING_EXPENSE':bank.classification.category,documentId:id,note:bank.classification?.note??''}));}
      capture.close();return bank?'Beleg hochgeladen und im Panel verknüpft.':'Beleg gespeichert.';
    }catch(error){input.value='';throw error;}},input);
  });
  root.addEventListener('submit',event=>{
    const form=event.target;if(!form.matches('[data-finance-bank-form],[data-finance-receipt-form],[data-finance-supplier-form]'))return;
    event.preventDefault();event.stopPropagation();
    const fields=Object.fromEntries(new FormData(form)),bank=selectedBank(),doc=loaded?.docs.find(d=>selected?.[0]==='receipt'&&d.id===selected[1]);
    action(async()=>{
      if(bank)await api('accounting/bank/classify',bankPayload(bank,fields));
      else if(doc&&form.matches('[data-finance-supplier-form]')){
        await api('accounting/qonto-supplier-intake',{documentId:doc.id,invoiceNumber:fields.invoiceNumber,confirmedUnpaid:fields.unpaid==='on'});
        return 'Original zur Prüfung an Qonto übergeben.';
      }else if(doc){const {amount,...values}=fields;
        await api('accounting/classify',{...values,amountMinor:moneyInput(amount),documentId:doc.id,version:doc.classification?.version??0});}
    },event.submitter);
  });
  list.textContent='Finanzdaten werden geladen …';
  void load();
  return canRender=>root.isConnected&&!busy&&!selected&&!capture.open?load(canRender):false;
}
