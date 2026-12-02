import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {browserFixture,origin} from './harness.mjs';

for(const width of [390,1440])test(`day planner on home: saved appointments, notes and tasks at ${width}px`,async t=>{
  const {page,env,errors}=await browserFixture(t,{viewport:{width,height:900}});
  await page.goto(origin+'/#overview');
  const planner=page.locator('#day-planner-root'),timeline=planner.locator('.schedule-day');
  await planner.getByRole('heading',{name:'Das steht heute an'}).waitFor();
  assert.ok(await planner.evaluate(el=>el.querySelector('.schedule-day').getBoundingClientRect().top>=el.querySelector('.schedule-month').getBoundingClientRect().bottom-1));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));

  await timeline.getByRole('button',{name:'+ Eintrag',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Neuer Kalendereintrag'});
  await dialog.locator('select[name=category]').selectOption('bad-seven');
  await dialog.getByLabel('Titel',{exact:true}).fill('Bad Seven Planung');
  await dialog.getByLabel('Von',{exact:true}).fill('09:00');
  await dialog.getByLabel('Bis',{exact:true}).fill('10:30');
  await dialog.getByRole('textbox',{name:'Notiz',exact:true}).fill('Ausrüstung einpacken');
  await dialog.getByRole('button',{name:'Speichern',exact:true}).click();
  await timeline.getByText('Ausrüstung einpacken',{exact:true}).waitFor();
  assert.equal(await planner.locator('.schedule-grid .planner-bad-seven').count(),1);

  await timeline.getByRole('button',{name:'+ Aufgabe',exact:true}).click();
  const task=page.getByRole('dialog',{name:'Neue Aufgabe'});
  await task.getByLabel('Titel',{exact:true}).fill('Fahrzeug vorbereiten');
  await task.getByLabel('Uhrzeit',{exact:true}).fill('12:15');
  await task.getByRole('button',{name:'Speichern',exact:true}).click();
  await timeline.getByText('Fahrzeug vorbereiten',{exact:true}).waitFor();
  assert.equal((await env.DB.prepare("SELECT count(*) n FROM mail_tasks WHERE title='Fahrzeug vorbereiten'").first()).n,1);
  assert.match(await timeline.locator('.schedule-day-list').innerText(),/09:00[\s\S]*12:15/);
  assert.match(await planner.locator('.planner-briefing').innerText(),/1 offene Aufgabe/);

  await mkdir('test-results',{recursive:true});
  await planner.locator('.planner-briefing').scrollIntoViewIfNeeded();
  await page.screenshot({path:`test-results/day-planner-${width}.png`});

  await timeline.getByRole('button',{name:/Fahrzeug vorbereiten/}).click();
  await page.getByRole('dialog',{name:'Aufgabe',exact:true}).getByRole('button',{name:'Erledigt markieren'}).click();
  await timeline.getByText(/Aufgabe · Erledigt/).waitFor();
  await planner.getByRole('button',{name:'Gesehen'}).click();
  await page.reload();
  await planner.locator('.planner-briefing-seen').waitFor();
  await timeline.getByText('Bad Seven Planung',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
});
