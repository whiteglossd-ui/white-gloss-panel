---
name: awesome-design-md
disable-model-invocation: true
description: Holt eine DESIGN.md (Farben, Typografie, Komponenten) einer bekannten Marke aus VoltAgent/awesome-design-md als Stilvorlage. Nutze bei Designwünschen wie "im Stil von Apple/Linear/BMW".
---

# Awesome DESIGN.md

Quelle: https://github.com/VoltAgent/awesome-design-md (MIT). 134 Marken, je `design-md/<marke>/DESIGN.md`.

1. **Nur eine Marke laden:** `curl -s https://raw.githubusercontent.com/VoltAgent/awesome-design-md/main/design-md/<marke>/DESIGN.md`. Nie das ganze Repo.
2. **Marke unklar:** Verzeichnis per `gh api repos/VoltAgent/awesome-design-md/contents/design-md --jq '.[].name'` listen, dann nachfragen.
3. **Anwenden:** Farben, Typografie, Abstände als Orientierung übernehmen. Keine Logos, Markennamen oder Texte kopieren.
4. **White-Gloss-Regeln gelten weiter:** dunkles Luxus-Design, mobil zuerst, siehe Skill `luxury-webdesign`.
