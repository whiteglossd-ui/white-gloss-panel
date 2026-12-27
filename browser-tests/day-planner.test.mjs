import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {browserFixture,origin} from './harness.mjs';

for(const width of [390,1440])test(`overview opens the day planner and summarizes saved appointments and tasks at ${width}px`,async t=>{
  const {page,env,errors}=await browserFixture(t,{viewport:{width,height:900}});
  await page.goto(origin+'/#overview');
  const menu=page.locator('.action-center .context-actions');
  await menu.locator('summary').click();
  await menu.getByRole('button',{name:'Planung öffnen'}).click();
  const planner=page.locator('#day-planner-root'),timeline=planner.locator('.schedule-day'),briefing=page.locator('#overview-work');
  await timeline.waitFor();
  assert.ok(await planner.evaluate(el=>el.querySelector('.schedule-day').getBoundingClientRect().top>=el.querySelector('.schedule-month').getBoundingClientRect().bottom-1));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));

  await timeline.getByRole('button',{name:'+ Eintrag',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Neuer Kalendereintrag'});
  await dialog.locator('select[name=category]').selectOption('bad-seven');
  await dialog.getByLabel('Titel',{exact:true}).fill('Bad Seven Planung');
  const startDay=await dialog.locator('[name=day]').inputValue();
  const after=new Date(startDay+'T12:00:00Z');after.setUTCDate(after.getUTCDate()+1);
  const endDay=after.toISOString().slice(0,10);
  await dialog.locator('[name=endDay]').fill(endDay);
  await dialog.getByLabel('Von',{exact:true}).fill('09:00');
  await dialog.getByLabel('Bis',{exact:true}).fill('10:30');
  await dialog.getByRole('textbox',{name:'Notiz',exact:true}).fill('Ausrüstung einpacken');
  await dialog.getByRole('button',{name:'Speichern',exact:true}).click();
  await timeline.getByText('Ausrüstung einpacken',{exact:true}).waitFor();
  assert.equal(await planner.locator('.schedule-grid .planner-bad-seven').count(),2);
  await planner.locator(`.schedule-date[data-day="${endDay}"]`).click();
  await timeline.getByText('Bis 10:30',{exact:true}).waitFor();
  await timeline.getByRole('button',{name:/Bad Seven Planung/}).click();
  const edit=page.getByRole('dialog',{name:'Eintrag bearbeiten'});
  assert.equal(await edit.locator('[name=day]').inputValue(),startDay);
  assert.equal(await edit.locator('[name=endDay]').inputValue(),endDay);
  await edit.getByRole('button',{name:'Schließen',exact:true}).last().click();
  await planner.locator(`.schedule-date[data-day="${startDay}"]`).click();
  await timeline.getByText('09:00',{exact:true}).waitFor();

  await timeline.getByRole('button',{name:'+ Aufgabe',exact:true}).click();
  const task=page.getByRole('dialog',{name:'Neue Aufgabe'});
  await task.getByLabel('Titel',{exact:true}).fill('Fahrzeug vorbereiten');
  await task.getByLabel('Uhrzeit',{exact:true}).fill('12:15');
  await task.getByRole('button',{name:'Speichern',exact:true}).click();
  await timeline.getByText('Fahrzeug vorbereiten',{exact:true}).waitFor();
  assert.equal((await env.DB.prepare("SELECT count(*) n FROM mail_tasks WHERE title='Fahrzeug vorbereiten'").first()).n,1);
  assert.match(await timeline.locator('.schedule-day-list').innerText(),/09:00[\s\S]*12:15/);
  // Der Kalender ist ein Hauptbereich: zurück geht es über die Leiste (Handy) oder das Menü (PC).
  await page.locator('.mobile-dock [data-view="overview"]:visible,.sidebar [data-view="overview"]:visible').first().click();
  await briefing.getByText('Fahrzeug vorbereiten').waitFor();
  assert.equal(await page.locator('.schedule-calendar').count(),0);
  assert.match(await briefing.innerText(),/12:15[\s\S]*Fahrzeug vorbereiten/);

  await mkdir('test-results',{recursive:true});
  await briefing.scrollIntoViewIfNeeded();
  await page.screenshot({path:`test-results/day-planner-${width}.png`});

  await briefing.getByRole('button',{name:/Bad Seven Planung/}).click();
  await timeline.getByRole('button',{name:/Fahrzeug vorbereiten/}).click();
  await page.getByRole('dialog',{name:'Aufgabe',exact:true}).getByRole('button',{name:'Erledigt markieren'}).click();
  await timeline.getByText(/Aufgabe · Erledigt/).waitFor();
  // Der Kalender ist ein Hauptbereich: zurück geht es über die Leiste (Handy) oder das Menü (PC).
  await page.locator('.mobile-dock [data-view="overview"]:visible,.sidebar [data-view="overview"]:visible').first().click();
  await page.reload();
  await briefing.getByRole('button',{name:/Bad Seven Planung/}).waitFor();
  assert.equal(await briefing.getByRole('button',{name:/Fahrzeug vorbereiten/}).count(),0);
  await briefing.getByRole('button',{name:/Bad Seven Planung/}).click();
  await timeline.getByText('Bad Seven Planung',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
});

for(const viewport of [{width:390,height:844},{width:1024,height:768},{width:1536,height:674}])test(`the whole month fits on the screen at ${viewport.width}×${viewport.height}`,async t=>{
  const {page,errors}=await browserFixture(t,{viewport});
  await page.goto(origin+'/#calendar');
  await page.locator('.schedule-cell').first().waitFor();
  const last=await page.evaluate(()=>{
    const cells=[...document.querySelectorAll('.schedule-cell')],dock=document.querySelector('.mobile-dock')?.getBoundingClientRect();
    return {bottom:cells.at(-1).getBoundingClientRect().bottom,limit:dock?.height?dock.top:innerHeight};
  });
  await mkdir('test-results',{recursive:true});
  await page.screenshot({path:`test-results/calendar-month-${viewport.width}.png`});
  assert.ok(last.bottom<=last.limit+1,JSON.stringify(last));
  assert.deepEqual(errors,[]);
});
