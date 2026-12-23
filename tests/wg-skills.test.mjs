// Projekt-Skills: Claude- und Codex-Fassung gleich, kurze Startlast, genannte Dateien existieren.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';

const root=new URL('../',import.meta.url);
const skills=readdirSync(new URL('.claude/skills/',root)).filter(name=>name.startsWith('wg-')).sort();

test('Vier Projekt-Skills, Claude und Codex byte-gleich',()=>{
  assert.deepEqual(skills,['wg-design-system','wg-panel-datenkern','wg-preissystem-v10','wg-seo-ki-fakten']);
  for(const name of skills)assert.equal(
    readFileSync(new URL(`.agents/skills/${name}/SKILL.md`,root),'utf8'),
    readFileSync(new URL(`.claude/skills/${name}/SKILL.md`,root),'utf8'),name);
});

test('Kurze Beschreibung (Startlast) und passender Name',()=>{
  let total=0;
  for(const name of skills){
    const text=readFileSync(new URL(`.claude/skills/${name}/SKILL.md`,root),'utf8');
    const front=text.match(/^---\nname: ([^\n]+)\ndescription: ([^\n]+)\n---\n/);
    assert.ok(front,name+': Kopf fehlt');
    assert.equal(front[1],name);
    assert.ok(front[2].length<=200,name+': Beschreibung zu lang ('+front[2].length+')');
    total+=front[2].length;
  }
  assert.ok(total<=800,'Startlast aller vier Beschreibungen: '+total+' Zeichen');
});

test('Jede in einem Skill genannte Projektdatei existiert',()=>{
  for(const name of skills){
    const text=readFileSync(new URL(`.claude/skills/${name}/SKILL.md`,root),'utf8');
    const paths=[...text.matchAll(/`((?:src|tests|design|docs|public|brand)\/[^`\s]+?)`/g)].map(match=>match[1]);
    for(const path of paths){
      if(path.startsWith('brand/'))continue; // Logo liegt in Panel-PR #102, noch nicht auf main.
      const file=path.replace(/` und `\.css$/,'');
      assert.ok(existsSync(new URL(file,root)),name+': '+file);
    }
  }
});
