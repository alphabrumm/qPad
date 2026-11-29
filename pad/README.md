# QPad – SQL-IDE für iPad

QPad ist die touch-taugliche Variante der [SQL-IDE](https://github.com/martin-pabst/SQL-IDE) von Martin Pabst.
Alles läuft lokal im Browser – **kein Login, keine Serverlogik, keine Datenbank auf dem Server**.

## Was ist anders als im Original?

| | Original (sql-ide.de) | QPad |
|---|---|---|
| Editor | Monaco (nicht für Touch gebaut) | CodeMirror 6, native iOS-Textauswahl, keine Autokorrektur |
| Eingabe | Tastatur | zusätzliche Symbolleiste (`; , ( ) * = < > ' %` und SQL-Schlüsselwörter) |
| Speichern | Server mit Login | automatisch lokal (IndexedDB) + **Projektdatei herunterladen** |
| Compiler, Fehlermeldungen, Vervollständigung | ✓ | ✓ – unveränderter Code aus `src/client/compiler` |
| MySQL-Dump-Import | ✓ | ✓ (.sql, .zip, .sqlite) |
| Server | PHP/Java-Backend + Datenbank | **nur statischer Webserver** |

## Ablauf im Unterricht

1. Schüler/innen öffnen die Seite im Safari (optional: *Teilen → Zum Home-Bildschirm*).
2. **Datenbank → Vorlage laden** oder eine Projektdatei der Lehrkraft öffnen.
3. SQL schreiben, **▶ Ausführen** (führt die grün markierte Anweisung aus) oder **Alle**.
4. Am Ende der Stunde **⬇ Herunterladen** → Datei `Name.sqlprojekt.json` landet in *Dateien → Downloads*
   (oder *Projekt → Teilen …* direkt nach Teams/AirDrop/OneDrive).
5. Nächste Stunde: **☰ → Projekt öffnen → Projektdatei öffnen**.

Zwischendurch wird alles automatisch im Browser gesichert; ein versehentliches Neuladen verliert nichts.
**Rückgängig** gibt es für den Text (↶ ↷) und für Datenänderungen (*↶ Daten*, *Datenbank zurücksetzen*).

### Für Lehrkräfte
* Aufgabenblätter als Projekt vorbereiten (Datenbank + Skript mit Aufgaben), herunterladen, an die Klasse verteilen.
* Direktlinks: `https://server/sql/?vorlage=chinook.sqLite` oder `https://server/sql/?projekt=aufgaben/blatt3.sqlprojekt.json`
  (Datei liegt dann im selben Webordner).
* Eigene Vorlagen: Datei in `vorlagen/` legen und in `vorlagen/vorlagen.json` eintragen
  (`.sqlite`, MySQL-`.sql` oder `.zip`).

## Layout (wie JPad)

* **Quer** (iPad quer, Laptop – ab 900 px und breiter als hoch): Tabellen | Editor mit Ergebnis | Lernpfad nebeneinander.
  Der Lernpfad hat zwei Breiten (38 % / 50 %) und „volle Breite“; der Knopf im Editor-Kopf blendet ihn aus und wieder ein.
  Projekte mit Lernpfad starten mit zugeklappten Tabellen und breitem Lernpfad.
* **Hochkant** (iPad hoch, Handy): eine Ansicht, unten die Reiter **Lernpfad · Code · Tabellen**.
  Wechselt man bei offener Bildschirmtastatur zu Lernpfad oder Tabellen, bleibt die Tastatur offen (der Editor wird „geparkt“).
  Ein Tipp auf einen Spaltennamen oder „Inhalt“ springt zurück zum Code.
* **Hinweis „Dreh dein iPad hochkant“**: geht im Querformat die Bildschirmtastatur auf, einmal pro Sitzung (abschaltbar für 4 Wochen).

## Themes (wie JPad)

☰ → Darstellung, unter Hell/Dunkel/System: **Standard, Blockwelt** (pixelig und kantig: Gras-, Erde-, Stein- und Holztexturen als selbst erzeugte 16×16-Pixelbilder, 3D-Knöpfe, Pixelschrift; Texturen in `public/tiles/`, erzeugt mit `vorlagen-quellen/erzeuge_tiles.py`),
**Hund, Schaf** (Farbwelten der JPad-Lernpfade), **Flach** (Weiß/Blau, dunkel Navy), **Hacker** (Neon-Grün) und **Pink**.
Alle folgen Hell/Dunkel/System; Flach/Hacker/Pink mit spitzen Ecken, feinen Linien und Chakra Petch/Share Tech Mono
(Google Fonts, offline Ersatzschriften). Gemerkt in `qpad.skin`, gesetzt vor dem ersten Zeichnen (kein Aufblitzen).

## Lernpfade

* Ein Lernpfad ist eine HTML-Seite, die im Projekt mitreist (Feld `lernpfadHtml` der Projektdatei, Bilder als data-URIs).
  Er läuft in einem abgeschotteten iframe; sein localStorage (z. B. Häkchen) wird per postMessage je Projekt gemerkt.
* **☰ → Lernpfad einbetten**: HTML-Datei oder ZIP (index.html mit Unterordnern wie `img/`). **Lernpfad entfernen** ebenso im Menü.
* **Per Link**: `…/?lernpfad=<Adresse>` – HTML, ZIP oder Projektdatei (`.sqlprojekt.json` mit eingebettetem Lernpfad).
  Kombinierbar mit `&projekt=<Projektdatei>` oder `&vorlage=<Datenbank>`, `&neu` erzwingt eine frische Kopie.
  Beim ersten Aufruf entsteht ein neues Projekt, derselbe Link öffnet danach dieses Projekt mit dem Stand des Schülers.
* Ein Lernpfad kann seine Datenbank selbst nennen: `<meta name="qpad-vorlage" content="pausenkiosk.sqLite">`
  (Dateiname aus `vorlagen/` oder Adresse relativ zum Lernpfad). Sie wird beim Öffnen per Link geladen bzw. beim Einbetten angeboten.
* **„In QPad einfügen“**: Knöpfe im Lernpfad schicken `parent.postMessage({ type: "qpad-insert", sql: "…" }, "*")`;
  QPad hängt die Anweisung ans Ende des geöffneten Skripts und setzt den Cursor hinein (hochkant: Wechsel zum Code).
* **Lernpfad-Editor PathFinder** (☰ → „Lernpfad-Editor (PathFinder)“): öffnet `editor/index.html?in=qpad` im Lernpfad-Bereich.
  PathFinder liegt als Git-Submodul unter `vendor/pathfinder` (`git submodule update --init`; neuer Stand:
  `git -C vendor/pathfinder pull origin main` und committen) und wird beim Bauen nach `dist/pathfinder/` kopiert.
  QPad-Bausteine in `public/editor/qpad-plugin.js`: **SQL-Aufgabe** (QPad vergleicht das Ergebnis jeder ausgeführten
  SELECT-Anweisung mit der Musterabfrage, Spaltennamen egal, Reihenfolge wahlweise) und **Datenbank laden**;
  SQL-Code-Bausteine bekommen „In QPad einfügen“. Export „für QPad“ bzw. „In dieses QPad-Projekt übernehmen“
  macht daraus den Lernpfad des Projekts; im normalen Browser stellt sich die Datei auf Selbstkontrolle um.
* **Lernpfad-Schnittstelle** (postMessage an `parent`): `{type:"qpad", action:"hello"}` → `qpad-hello`;
  `action:"insert", sql`; `action:"query", req, sql` (nur lesend) → `{type:"qpad-query", req, columns, values | error}`;
  `action:"script", req` → `{type:"qpad-script", req, text, statement, database}`; `action:"vorlage", name`.
  QPad meldet jede ausgeführte SELECT-Anweisung mit `{type:"qpad-executed", sql, columns, values}`.
  Nur für den Editor: `pf-editor-ready` (→ `pf-open` mit dem PathFinder-Dokument), `pf-editor-close`, `qpad-set-lernpfad`.
* **Demo** (`learn/demo/Lernpfad-Pausenkiosk.html`, auch als ZIP): „Der Pausenkiosk“ mit der Vorlage
  `pausenkiosk.sqLite` (Tabellen `Schueler`, `Produkt`, `Kauf`). Öffnet sich beim allerersten Start,
  später über **☰ → Demo laden**. Quelle der Datenbank: `vorlagen-quellen/pausenkiosk.sql`
  (erzeugt mit `erzeuge_pausenkiosk.py`, in QPad importiert und als .sqlite exportiert).

## QPad als probe-App (probe, Lernpfade, Challenges, Prüfungen)

probe (probe.pandapy.de) bindet QPad als **probe-App mit eigener Adresse** ein (Protokoll „probe-app“, PathFinder `docs/PROBE-APPS.md`):
probe öffnet `…/?probeapp=1` links neben einem Lernpfad bzw. bildschirmfüllend in einer Prüfung. Code: `src/probeapp.ts`.

* **Steckbrief** `public/probe-app.json` (Name, Ereignisse, Vorlagen, Prüfungen, Design, **Demo-Lernpfad**). probe lädt ihn von der App
  (deshalb muss die Datei per CORS abrufbar sein – GitHub Pages erlaubt das); eine Kopie liegt in probe unter `apps/qpad.json`
  (nach Änderungen dorthin kopieren).
* **Ohne eigenen Speicher**: keine Projektliste, keine Projektdateien, keine Lernpfade im Menü – probe hält den Stand
  (Vorlage, Skripte, ausgeführte Datenänderungen, letzte Abfrage mit Prüfwerten des Ergebnisses; beim Laden wird die Vorlage geöffnet
  und die Datenänderungen werden wiederholt).
* **Ereignisse**: `abfrage`, `where`, `sortiert`, `gruppiert`, `aggregat`, `like`, `join`, `eingefuegt`, `geaendert`, `geloescht`, `tabelle-angelegt`.
* **Vorlage** einer App-Aufgabe: erste Zeile `Datenbank: pausenkiosk` (Vorlagen aus `vorlagen/`, `leer`), danach SQL für den Editor –
  oder eine Datenbankdatei als data:-URL. Jede Aufgabe bekommt ein eigenes Skript (Reiter mit ihrem Titel).
* **Prüfung** (mit ` && ` verbunden, Teilpunkte = Anteil erfüllter Bedingungen): eine SELECT-Abfrage (die zuletzt ausgeführte Abfrage
  liefert dasselbe Ergebnis; Spaltennamen und -reihenfolge egal, Zeilenreihenfolge nur mit `order by`), `daten: SELECT …` (liefert
  mindestens einen Datensatz), `daten: SELECT … => Wert` (erster Wert gleich), `muss: Wort` (Wort in der zuletzt ausgeführten Anweisung).
* **Prüfungsmodus** (`exam`): keine Ereignisse, kein „gelöst“, keine Prüfung auf dem Schülergerät; bewertet wird bei der Lehrkraft
  mit `check` am schreibgeschützt geladenen Stand.

## Vervollständigung

Nach `from ` bzw. `join ` (getippt, über die Symbolleiste oder per Vervollständigung) öffnet sich sofort die Liste
der Tabellen der Datenbank.

## Server-Anforderungen

Nur ein **HTTP(S)-Server, der statische Dateien ausliefert**. Kein SQL-Server, kein PHP, keine Datenbank.

* **HTTPS** empfohlen: nur dann funktionieren Offline-Modus (Service Worker) und „Zum Home-Bildschirm" zuverlässig.
* MIME-Typ für `.wasm` muss `application/wasm` sein (bei aktuellen nginx-Versionen Standard, bei Apache ggf. ergänzen).
* Gesamtgröße: ca. 1,2 MB App + 4,5 MB Beispieldatenbanken.

Apache (`.htaccess`, falls nötig):
```
AddType application/wasm .wasm
AddType application/manifest+json .webmanifest
```
nginx (`mime.types`): `application/wasm wasm;`

## Bauen

```
./setup-deps.sh          # holt CodeMirror/Lezer-Quellen (git) und sql.js (GitHub-Release) nach ../../deps
node build.mjs           # erzeugt dist/ (benötigt esbuild; Pfad per ESBUILD=… anpassbar)
```
`dist/` komplett auf den Webserver kopieren – fertig.

### Veröffentlichen auf qpad.pandapy.de (wie JPad)

1. Push auf `main` → GitHub Pages (alphabrumm.github.io/qPad) zum Testen; der Lauf legt das Paket auch als Artefakt „q-pad-webspace“ ab.
2. Testen.
3. „Go“: Tag `live-JJJJ-MM-TT-n` auf den getesteten Commit **oder** `git push origin main:live`. Der Workflow
   `qpad-webspace.yml` holt das unveränderte Paket aus dem Pages-Lauf dieses Commits und überträgt es per FTP(S)
   (nur geänderte Dateien). Benötigt die Secrets `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD`, `FTP_DIR`.

## Dateien

* `src/main.ts` – Oberfläche, Ausführen, Projekte, Dialoge
* `src/editor.ts` – CodeMirror-Editor, Fehleranzeige, Semikolon-Engel
* `src/compile.ts`, `src/module.ts` – Anbindung des Original-Compilers ohne Monaco
* `src/completion.ts` – Code-Vervollständigung (Portierung von `MyCompletionItemProvider`)
* `src/db.ts`, `src/worker.ts`, `src/sqlFunctions.ts` – SQLite im Web-Worker
* `src/importers.ts` – Projektdateien, SQLite-, MySQL- und ZIP-Import
* `src/project.ts` – Projektformat und lokale Speicherung
* `src/lernpfad.ts` – Lernpfade aus HTML, ZIP oder Link laden, Bilder einbetten, localStorage-Ersatz im iframe
* `public/learn/demo/` – Demo-Lernpfad „Der Pausenkiosk“ mit Bildern

Hinweis: Safari löscht Website-Daten, die 7 Tage nicht benutzt wurden. Deshalb ist der Download am Stundenende der eigentliche Speicherort.
