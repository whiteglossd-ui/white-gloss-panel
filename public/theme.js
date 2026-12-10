// Tag/Nacht-Schalter. Läuft im <head> vor den Stylesheets, damit die gewählte Anzeige ohne Aufblitzen erscheint.
// Ohne Wahl bestimmt das Gerät die Anzeige (prefers-color-scheme); die Wahl wird im Browser gemerkt.
(function () {
  var KEY = 'wg-theme', root = document.documentElement, COLORS = {dark: '#090a0e', light: '#f2f3f5'};
  function saved() { try { var v = localStorage.getItem(KEY); return v === 'dark' || v === 'light' ? v : null; } catch (e) { return null; } }
  function deviceLight() { try { return window.matchMedia('(prefers-color-scheme: light)').matches; } catch (e) { return false; } }
  function shown() { return root.dataset.theme || (deviceLight() ? 'light' : 'dark'); }
  function paint() {
    var explicit = root.dataset.theme, label = shown() === 'dark' ? 'Zu Tag wechseln' : 'Zu Nacht wechseln', i, el;
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (i = 0; i < metas.length; i++) {
      el = metas[i];
      if (!el.dataset.auto) el.dataset.auto = el.content;
      el.content = explicit ? COLORS[explicit] : el.dataset.auto;
    }
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    for (i = 0; i < buttons.length; i++) { buttons[i].setAttribute('aria-label', label); buttons[i].setAttribute('title', label); }
  }
  var start = saved();
  if (start) root.dataset.theme = start;
  document.addEventListener('click', function (event) {
    var target = event.target, button = target && target.closest ? target.closest('[data-theme-toggle]') : null;
    if (!button) return;
    var next = shown() === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, next); } catch (e) { /* Auswahl gilt dann nur für diese Sitzung. */ }
    root.dataset.theme = next;
    paint();
  });
  try { window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', paint); } catch (e) { /* älterer Browser */ }
  if (document.body) paint(); else document.addEventListener('DOMContentLoaded', paint);
  // Das Panel zeichnet seine Leisten neu; die Beschriftung der Schalter folgt der Anzeige.
  try { new window.MutationObserver(paint).observe(root, {childList: true, subtree: true}); } catch (e) { /* ohne Beobachter: Beschriftung bleibt allgemein */ }
})();

// Pro sichtbarer Arbeitsfläche erhält eine Aktion die primäre Hervorhebung.
(function(){
  if(!window.IntersectionObserver||!window.MutationObserver)return;
  const selector='button.primary,a.primary',visible=new Set(),tracked=new Set();
  let frame=0;
  function refresh(){
    frame=0;
    const modal=document.querySelector('dialog:modal:last-of-type')||document.querySelector('[aria-modal="true"]:not([hidden])');
    const actions=Array.from(visible).filter(el=>el.isConnected&&(!modal||modal.contains(el))&&!el.disabled);
    actions.sort((a,b)=>a.compareDocumentPosition(b)&window.Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
    for(const el of visible)el.toggleAttribute('data-secondary-action',el!==actions[0]);
  }
  function schedule(){if(!frame)frame=window.requestAnimationFrame(refresh);}
  const observer=new window.IntersectionObserver(entries=>{
    for(const entry of entries){if(entry.isIntersecting)visible.add(entry.target);else visible.delete(entry.target);}
    schedule();
  });
  function scan(){
    const current=new Set(document.querySelectorAll(selector));
    for(const el of tracked)if(!current.has(el)){observer.unobserve(el);tracked.delete(el);visible.delete(el);}
    for(const el of current)if(!tracked.has(el)){tracked.add(el);observer.observe(el);}
    schedule();
  }
  new window.MutationObserver(changes=>{
    if(changes.some(change=>change.type==='attributes'||[...change.addedNodes,...change.removedNodes].some(n=>n.nodeType===1&&(n.matches(selector)||n.querySelector(selector)))))scan();
  }).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden','disabled']});
  scan();
})();
