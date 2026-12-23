# Abgleich der offenen Panel-PRs mit `main`

Stand 23.12.2026. Geprüft mit `compare/<Kopf>...main` auf GitHub: „0 zurück“ heißt, jeder Commit des PR liegt schon in `main`. Nichts wurde geschlossen.

| PR | Inhalt | Ergebnis |
|---|---|---|
| #105 bis #122 | Etappen 2B bis 7K (Datenkern, Rechte, Editor, Fassung, Einladungslink, Sicherheit) | **Überholt.** Alle 18 liegen vollständig in `main` und sind seit #126 live. Können geschlossen werden. |
| #102 | Korrigiertes Logo, App-Symbole und PDF-Kopf mit richtigem Slogan | **Nötig.** War nicht in `main`. Ist jetzt in #128 übernommen. |
| #127 | Bildergalerie und erste Anordnung | **Ersetzt durch #128.** Die Bildergalerie ist übernommen, die Anordnung wurde neu gebaut. Nicht mergen. |
| #128 | Panel als einfache App | **Aktuell.** Wird als einziger gemergt. |

Nicht Teil dieses Auftrags und nicht geprüft: #1, #2, #65, #70, #82, #94, #96, #97, #98, #99, #103.
