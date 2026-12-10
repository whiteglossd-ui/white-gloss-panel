import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin} from './harness.mjs';

for(const [width,height] of [[390,844],[768,1024],[1440,900],[1920,1080]]){
  test('Mira im Seitenkontext und kompakte Listen '+width,async t=>{
    const f=await browserFixture(t,{viewport:{width,height}}),p=f.page,order=await f.seedOrder();
    const id=crypto.randomUUID(),at=new Date().toISOString();
    await f.env.DB.prepare('INSERT INTO customers(id,data,search,synthetic,created_at,updated_at) VALUES(?,?,?,0,?,?)')
      .bind(id,JSON.stringify({name:'Prüfkunde',email:'sehr.lange.adresse.zur.layoutpruefung@example.invalid'}),'prüfkunde',at,at).run();
    await p.goto(origin+'/#customers');
    const email=p.locator('.customer-identity span').filter({hasText:'layoutpruefung'});
    await email.waitFor();
    assert.ok(await email.evaluate(el=>{
      const s=getComputedStyle(el),b=el.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect();
      return s.whiteSpace==='nowrap'&&s.textOverflow==='ellipsis'&&b.width<=parent.width+1&&b.right<=innerWidth;
    }));
    await p.goto(origin+'/#orders');
    assert.equal(await p.locator('.toolbar').getByRole('button',{name:'Alle',exact:true}).count(),1);
    const rows=await p.locator('.order-groups,.order-filters').evaluateAll(groups=>groups.map(group=>new Set(Array.from(group.children,c=>Math.round(c.getBoundingClientRect().top))).size));
    assert.deepEqual(rows,[1,1]);
    const positions=await p.locator('.order-directory tbody tr').first().evaluate(tr=>{
      const cols=tr.querySelectorAll('td'),rect=n=>n.getBoundingClientRect();
      return {name:rect(cols[0]).top,info:rect(cols[1]).top,status:rect(cols[2]).top,
        amount:rect(cols[4]).right,card:rect(tr).right,remaining:rect(cols[3]).height};
    });
    assert.ok(positions.name<positions.info&&positions.info<positions.status&&positions.amount<=positions.card+1,JSON.stringify(positions));
    await p.goto(origin+'/#auftrag='+order.id);
    await p.locator('.order-tabs').waitFor();
    await p.getByRole('button',{name:'Mira-Chat öffnen'}).filter({visible:true}).first().click();
    const dialog=p.locator('.ki-dialog');
    assert.equal(await dialog.locator('input[type=checkbox][data-ki-speak]').count(),1);
    if(width>=1024){const box=await dialog.boundingBox();assert.equal(Math.round(box.width),420);assert.equal(Math.round(box.x+box.width),width);assert.equal(await dialog.evaluate(el=>el.matches(':modal')),false);}
    assert.deepEqual(await dialog.locator('[data-ki-example]').allTextContents(),['Angebot & Termin vorschlagen','Kunden-Update entwerfen','Rechnung vorbereiten']);
    let resume;
    const pending=new Promise(resolve=>{resume=resolve;});
    await p.route('**/api/ki-assistent/plan*',async route=>{await pending;await route.fallback();},{times:1});
    await dialog.getByRole('button',{name:'Angebot & Termin vorschlagen',exact:true}).click();
    try{
      assert.deepEqual(await dialog.getByRole('list',{name:'Schritt-Vorschau'}).locator('li').allTextContents(),['Automatisch · Auftrag lesen','Automatisch · Leistungen und Preise prüfen','Automatisch · Kalender prüfen']);
    }finally{resume();}
    await p.waitForFunction(()=>!document.querySelector('[data-ki-run]').disabled);
    await dialog.getByRole('button',{name:'Rechnung vorbereiten',exact:true}).click();
    await dialog.getByRole('button',{name:'Ausführen',exact:true}).waitFor();
    assert.equal(JSON.parse((await f.env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(order.id).first()).data).invoiceDraft,undefined);
    await dialog.getByRole('button',{name:'Ausführen',exact:true}).click();
    await dialog.getByText('Rechnungsentwurf '+order.wg+' gespeichert.',{exact:true}).first().waitFor();
    assert.ok(JSON.parse((await f.env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(order.id).first()).data).invoiceDraft);
  });
}
