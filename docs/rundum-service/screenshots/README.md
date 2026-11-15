# Tatsächliche Panel-Bildnachweise

Quelle: [erfolgreicher GitHub-CI-Lauf 43667921311](https://github.com/White-Gloss/white-gloss-panel/actions/runs/43667921311), Browserjob 132671348250, Quellstand `10972fce488c960662e1d7fcd6e88bdbe57b8c96`. 136/136 Browserfälle bestanden. Dieser Bildlauf hat nicht veröffentlicht. Derselbe Panel-Tree wurde später als `14262776` veröffentlicht; [gesonderter Releasebeleg](../externe-veroeffentlichung.md).

Alle Ansichten verwenden synthetische Testkonten. Mobilgrößen sind Viewport-Emulationen. Die Bilder wurden aus dem tatsächlichen CI-Protokoll dekodiert, anhand SHA256 geprüft und visuell geöffnet. JPEGs sind kompakte Prüfbilder; vollständige PNGs liegen im CI-Artefakt. Der Galerie-Test verwendet ein minimales Test-PNG und kein Kundenfahrzeugfoto. Die sichtbaren Angebotsdaten sind Testdaten.

| Ansicht | Mobil | Desktop |
|---|---|---|
| Passwort festlegen | [320 px](passwort-mobil.jpg) | [1440 px](passwort-desktop.jpg) |
| Geschützte Galerie | [320 px](fotos-mobil.jpg) | [1440 px](fotos-desktop.jpg) |

[Absichtlich erneut verwendeter Link, 390 px](link-bereits-verwendet.png): Die verständliche Abweisung wurde nach erfolgreicher Einrichtung ausgelöst und ist das erwartete Ergebnis.

Die native HTTPS-Prüfung lief ausschließlich im freigegebenen echten GitHub-CI. `Secure`, `HttpOnly` und `SameSite=Strict` sowie tatsächlich eintreffendes gültiges Cookie wurden geprüft; kein Anmeldecookie wurde aus dem Speicher in eine Anfrage injiziert. [Dateinachweise](manifest.json).
