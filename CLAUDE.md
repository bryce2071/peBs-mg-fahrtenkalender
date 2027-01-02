# Hinweise für Claude

**Erster Schritt bei jeder Änderung** (Regel des Nutzers vom 2.1.2027): die Prüfliste durchgehen – `docs/pruefliste.md` im Repo
peBs-ha-assistent. Sind alle festen Regeln in dieser Karte enthalten und richtig umgesetzt, und stimmen die Hilfetexte hinter dem
Fragezeichen noch? Was fehlt oder falsch ist, gleich mit ändern und ihm danach sagen. Schnellprüfung (zeigt nur Abweichungen):
`python werkzeuge/karten_pruefen.py <Repo-Ordner>` im Repo peBs-ha-assistent.

## Überblick

Domain `fahrtenkalender`, Karte `custom:fahrten-kalender` (lädt die Integration selbst), Anzeigename „peBs Fahrten-Kalender“.

- Geplante Fahrten stehen in einem Kalender von Home Assistant (eigener Google-Kalender). Der Titel sagt, wer mit
  welchem Fahrzeug fährt und – bei Fahrzeugen mit Ladeplanung – wie weit geladen wird: `<Fahrzeug> <Person> <Ladeziel>%`,
  `… zuhause nur Sonne`, `… nach Strecke`, mit der Kartenoption `navigation` auch `… ohne Navi`. Eine eigene
  Ladeplanung liest nur die Titel.
- Karte: Liste der nächsten Tage (Zeitraum umstellbar) oder Monat. Fahrt antippen = bearbeiten (bei Serien nur dieser
  Termin oder die ganze Serie), überspringen, löschen „ab hier“ oder ganz; „+ Fahrt“ auch als Serie (täglich – auch nur
  an angehakten Wochentagen –, wöchentlich, monatlich, jährlich; Ende am Datum oder nach Anzahl).
- Fahrziel-Favoriten (eine Liste für alle Geräte) und zuletzt genutzte Ziele zum Antippen; in den Termin kommt immer
  die volle Adresse.
- Papierkorb (10 Tage, einstellbar) mit Wiederherstellen und „Rückgängig“ direkt nach dem Löschen.
- Nach jeder Änderung das Ereignis `fahrtenkalender_geaendert` (frei wählbar), damit eine Ladeplanung sofort neu rechnet.

Entstanden im Nov 2026 als eigene Karte mit Pyscript-Diensten für die Ladeplanung des Nutzers, im Dez 2026 zur
Integration umgebaut.

## Thema → Datei

Zuerst hier nachsehen und nur die genannten Dateien öffnen. Pfade unter `custom_components/fahrtenkalender/`; „Karte“ =
`frontend/fahrten-kalender.js`. „Einstieg“ sind Klassen und Funktionen zum Suchen mit `grep`. Kommt eine Funktion dazu
oder zieht sie um, Überblick und Tabelle mitpflegen.

| Thema | Dateien | Einstieg |
| --- | --- | --- |
| Dienste, Fahrt speichern und löschen, Serien | `kern.py` | `FahrtenKalenderKern`, `async_fahrt_speichern`, `async_fahrt_loeschen` |
| Papierkorb, Wiederherstellen, Ausnahmen einer Serie zurückholen | `kern.py` | `_pk_vorher`, `_wiederherstellen`, `_ausnahmen_wieder` |
| Favoriten, Neu laden | `kern.py` | `async_favorit_speichern`, `async_favorit_loeschen`, `async_neu_laden` |
| Titel, Wiederholungsregel, Regeltext, erster Wochentag | `regeln.py` | `titel_bauen`, `regel_bauen`, `regel_text`, `erster_wochentag` |
| Kalender-Entität, Google-Schnittstelle für Serien | `kalender.py` | `entitaet`, `Google`, `google` |
| Sensoren Papierkorb und Favoriten | `sensor.py` | `PapierkorbSensor`, `FavoritenSensor` |
| Einrichtung und Optionen (Kalender, Personen, Fahrzeuge) | `config_flow.py` | `schema`, `pruefen` |
| Karte laden, Einstellungen für die Karte | `__init__.py` | `_frontend_anmelden`, `ws_einstellungen` |
| Karte: Titel lesen und bauen, Regeln (ohne DOM, in Node testbar) | Karte | `titelInfo`, `titelBauen`, `fahrzeugImTitel` |
| Karte: Fahrziel, Papierkorb, Darstellung, Dialog | Karte |  |

Karte: Die Abschnitte stehen als Kommentar im Code (`grep -n -- "// ---"`), z. B. „Fahrziel: Favoriten und zuletzt
genutzte Ziele“, „Gelöschte Fahrten“, „Darstellung“.

Tests: `python -m pytest -q tests`.

## Festlegungen des Nutzers (Nov 2026)

- „Täglich“ geht auch nur an angehakten Wochentagen (z. B. Mo–Fr); ohne Haken gelten alle 7 Tage. Eine neue Serie
  beginnt am ersten angehakten Wochentag (`erster_wochentag`).
- In den Termin kommt die volle Adresse eines Favoriten, nicht sein Name – Google Maps findet Kürzel oft falsch (z. B.
  über 1.000 km Strecke für ein Ziel in der Nähe).
- Neue Fahrten sind mit Ladeziel 100 % vorbelegt (`ladeziel_standard`); Titel ohne % zählen als 100 %, „nach Strecke“
  nur, wenn es ausdrücklich so gewählt ist.
- „zuhause nur Sonne“ (früher „nicht laden“) = für diese Fahrt zuhause kein Netzstrom, z. B. weil am Ziel geladen wird;
  ältere Titel werden weiter erkannt.
- Fahrzeuge ohne Ladeplanung (z. B. ein Benziner) haben kein Ladeziel und kein „zuhause nur Sonne“.

## Zusammenspiel mit der Ladeplanung des Nutzers

- Ladeplanung und Fahrzeugplan des Nutzers sind keine eigene Integration (Paket und Pyscript in Home Assistant,
  Sicherung im privaten Repo peBs-ha-mg-ladeautomatik). Sie lesen die Titel dieses Kalenders – Fahrzeug vorne, dann die
  Person, dann Ladeziel, „zuhause nur Sonne“ oder „nach Strecke“ –, und der Fahrzeugplan schreibt selbst solche Titel.
  Ändert sich hier die Titel-Konvention oder ein Fahrzeugname, dort mitziehen (`mg_laden.yaml`, `fahrzeugplan.py`) –
  und umgekehrt.
- Änderungen im Kalender erkennt die Ladeplanung über einen eigenen Fingerabdruck-Sensor, den die Karte auch als
  `signatur_entity` nutzt; das Ereignis `fahrtenkalender_geaendert` wertet sie nicht aus (Stand 28.12.2026).

## Versionsnummern und Releases

- Umbenannt am 28.12.2026: Das Repo hieß bis dahin `peBs-mg-fahrtenkalender`. GitHub leitet alte Adressen weiter; der Marketplace
  behält in Home Assistant Ordner, Domain und Karten-Adresse unverändert – dort heißt also nichts neu.
- Jede Änderung an `custom_components/` bekommt eine neue Versionsnummer `x.y.z`: Fehlerbehebung → z, neue Funktion → y, große Umstellung → x.
- Die Nummer steht an diesen Stellen und muss überall gleich sein:
  - `custom_components/fahrtenkalender/manifest.json` („version“)
  - `custom_components/fahrtenkalender/const.py` (`VERSION`)
  - `custom_components/fahrtenkalender/frontend/fahrten-kalender.js` (`FK_VERSION`)
- Nach dem Push auf `main` legt die Action „Release“ (`.github/workflows/release.yml`) Tag und GitHub-Release mit dieser Nummer an (ohne „v“, z. B. `1.4.0`). Die Commit-Texte seit dem letzten Release werden zu den Release-Notes, die Home Assistant im Update-Dialog zeigt – deshalb als Betreff „x.y.z: Was ist neu“ und darunter kurz auf Deutsch, was sich ändert.
- Ohne neue Nummer gibt es kein Release, und der Marketplace in Home Assistant bietet kein Update an; die Action schlägt dann fehl. Tags und Releases nicht von Hand anlegen oder verschieben.
- In Home Assistant installieren: warten, bis GitHub das Release in der Liste zeigt (`gh api repos/bryce2071/peBs-ha-mg-fahrtenkalender/releases --jq '.[0].tag_name'` ergibt `x.y.z`; das dauert manchmal einige Minuten, vorher sieht es der Marketplace nicht), dann im Marketplace `update_information` und `download` für dieses Repo. Den Neustart nie selbst auslösen, sondern in die Neustart-Zentrale eintragen (`pebs_logs_auswertung.neustart`: vor der Installation `aktion: arbeite`, danach `aktion: wunsch`; Regel seit 29.12.2026).

## Erklärungen in der Karte

- Seit 1.19.0 stehen alle Erklärungen nur noch hinter dem Fragezeichen über der Karte (siehe „Fragezeichen über der Karte“) – nicht wieder in die Karte bauen.
- Jede neue oder geänderte Funktion auch in den zugeklappten Erklärungen der Karte beschreiben – „Wichtig zu wissen“ (`hilfeAllgemeinHtml`) und „So funktioniert's“ der Ansicht (`hilfeAnsichtHtml`, auch für Gelöschte) –, damit man sie später nachlesen kann.
- Baustein (Modul-Funktion) `hilfeHtml(m, key, titel, punkte, nachsatz)`: `<details class="pebs-hilfe" data-hilfe="…">`, leere Punkte fallen weg; Aufgeklapptes bleibt offen (`m.hilfeOffen`, Listener im Konstruktor). Eingebaut am 7.12.2026 (1.11.0).

## Position halten (gemeinsamer Baustein)

- `PebsPosition` steht vor den übrigen gemeinsamen Bausteinen und ist in allen peBs-Karten gleich (zuletzt aus peBs
  Kostenaufstellung 1.6.0) – Änderungen in allen Karten mitziehen. Eingebunden mit `PebsPosition.anbinden(this.shadowRoot)`
  direkt nach `attachShadow`: Was angetippt wurde, bleibt beim Neuzeichnen an seiner Stelle (verschwindet es, rückt das
  Nächste nach); ohne Tippen bleibt stehen, was oben im Bild ist. Eigenes Rollen, Mausrad, Tasten und eine Größenänderung
  des Bildes (Handy-Tastatur) beenden den Halt.
- Von selbst rollt die Karte nur über `PebsPosition.zeigen(el)`: nur so weit, dass der Anfang zu sehen ist
  (`{ ganz: true }`: das ganze Element, wenn es passt) – kein `scrollIntoView` mit `block: "start"`/`"center"`, nie von
  selbst ganz nach oben. `{ oben: true }` nur für Sprünge aus einer anderen Karte (Link mit Parameter).
- `PebsPosition` ab 1.16.1: fängt `wurzel.innerHTML = …` ab und hält die Höhe der Karte, bis die neue `ha-card` ihren
  Inhalt zeigt (Lit zeichnet erst im nächsten Microtask – vorher rollte die Seite beim Tippen ganz nach oben); beim
  Tippen gelten zuerst Elemente mit `data-…`/`id`, dann erst Klassen. Gleich in allen peBs-Karten (seit 24.12.2026).

## ✕ zum Leeren (ab 1.14.0, gemeinsamer Baustein)

- Wunsch des Nutzers (8.12.2026): in jedem Eingabe- und Suchfeld ein ✕ zum Löschen des Eingetippten. `PebsLeeren` in
  `custom_components/fahrtenkalender/frontend/fahrten-kalender.js` steht vor „Markieren und kopieren“ und ist in allen peBs-Karten mit Eingabefeldern gleich (am 8.12.2026 in
  14 Repos eingebaut) – Änderungen in allen Karten mitziehen; für neue Karten unverändert aus einer bestehenden nehmen.
  Eingebunden mit `PebsLeeren.anbinden(this.shadowRoot)` direkt nach `new PebsMarkieren(…)`, das Fenster mit eigener Wurzel (`…attachShadow`, an `document.body`) ebenso mit `PebsLeeren.anbinden(root)`. Neue Felder brauchen nichts: Der Baustein kennzeichnet sie selbst (MutationObserver, Attribut `data-pebs-x`).
- Verhalten: Steht etwas im Feld, zeigt es rechts ein ✕ – in Suchfeldern immer (`type="search"` oder „such“, „search“,
  „filter“ in Name, Klasse, Platzhalter bzw. `data-*` → `data-pebs-x="suche"`), in anderen Feldern nur mit Fokus, am
  Rechner auch beim Darüberfahren. Schmale Felder (unter 110 px, `data-pebs-x-eng`) bekommen ein kleineres ✕,
  mehrzeilige eins oben rechts (links vom Rollbalken). Tipp aufs ✕: Feld leer, `input` sofort, `change` beim Verlassen
  des Felds wie beim Tippen – oder sofort, wenn es nicht ausgewählt war; ein nicht ausgewähltes Suchfeld bekommt dabei
  keinen Fokus (am Handy geht keine Tastatur auf). Strg+Z gleich danach holt den Text zurück.
- Technik: Das ✕ ist ein Hintergrundbild im Feld (kein zusätzliches Element, das Layout bleibt); der Tipp in seinen
  Bereich wird in der Capture-Phase der Wurzel abgefangen (`pointerdown`, `mousedown`, `click`). Felder ohne Platzhalter
  bekommen `placeholder=" "`, damit `:placeholder-shown` „leer“ erkennt.
- Seit 28.12.2026 (Version 1.17.1): Kommt kein `pointerdown` an, prüft `mousedown` den Tipp – am Handy schluckt der
  Griff zum Vergrößern niedriger Textfelder (unten rechts, für Finger rund 30 px groß) sonst die Berührung, nur
  `mousedown` und `click` kommen an. Das betraf vor allem niedrige Textfelder (etwa 2 Zeilen ohne `min-height`).
- Ohne ✕ bleiben Datum und Uhrzeit, Haken, Schieber und Dateiauswahl, schreibgeschützte Felder und Felder mit
  `data-pebs-x="aus"` – für Felder mit eigenem Knopf zum Leeren (hier keins).
- Erklärt zugeklappt unter „Wichtig zu wissen“ (Punkt „✕ zum Leeren“).

## Weitere zeigen: Ansicht bleibt stehen (ab 1.16.2)

- Jeder Knopf, der Zeilen nachlädt („Weitere zeigen“, „Alle … zeigen“), bekommt das Attribut `data-pebs-weiter` (bei
  Umschaltern nur zugeklappt). `PebsPosition` hält dann fest, was über dem Knopf steht; die neuen Zeilen wachsen nach unten.

## Dubletten (Regel für alle peBs-Integrationen, festgelegt am 27.12.2026)

- Wunsch des Nutzers: Vor jedem automatischen Anlegen oder Übernehmen prüfen, ob es das schon gibt.
  - Sicher doppelt: das neue Exemplar von selbst weg, das ältere bleibt mit allem, was daran hängt. Nur eine Meldung
    „… war eine Dublette“ – keine Aufgabe, zählt nirgends mit –, mit „Zurückholen“, wo es geht.
  - Unsicher: eine Frage „Ist das doppelt?“ mit Ja und Nein und beiden Dokumenten bzw. Einträgen direkt darunter
    (nebeneinander, am Handy untereinander). Nur dann eine Aufgabe.
  - Anderes Datum, anderer Betrag, andere Nummer oder eine andere Person im Haushalt: kein Doppel, keine Frage.
- Dokumente (Paperless, Synology Drive) prüft und löscht nur peBs Assistent; hier geht es um die eigenen Einträge.
  Vorbild: Repo peBs-ha-assistent, `dubletten_logik.py`, `dubletten.py`, in der Karte `_dublettenHtml` und
  `_dubletteFrageHtml` (dort in der CLAUDE.md: „Dubletten ab“).
- Diese Regel ist hier nur festgehalten. Was es in dieser Integration schon gegen Doppeltes gibt, steht oben; bei der
  nächsten passenden Änderung angleichen. Verlangt eine Regel oben ausdrücklich ein OK vor dem Löschen, vorher fragen.

## Aktualisieren-Knopf und „Zuletzt aktualisiert“ (feste Regel für alle peBs-Karten, 27.12.2026)

- Jeder Knopf, der Daten neu holt, nutzt den gemeinsamen Baustein `PebsAktualisieren` (Attribut `data-pebs-ak`, unverändert
  aus den anderen Karten): Solange es läuft, dreht sich das ⟳; danach kurz ✓ (grün) oder rot mit dem Grund. Holt die
  Integration von selbst Daten, setzt die Karte `data-pebs-ak="laeuft"`.
- Beim Knopf steht immer `pebsStand(zeit)`: „Zuletzt aktualisiert: TT.MM.JJJJ, HH:MM Uhr“ – mit Datum, nicht „Stand“,
  „heute“ oder „vor 5 Min.“. `zeit` ist der letzte gelungene Abruf der Integration; lädt der Knopf nur die Ansicht neu,
  der Zeitpunkt dieses Ladens. Nach dem Aktualisieren muss dort die neue Zeit stehen.
- `pebsStand` steht hier ganz oben hinter `FK_VERSION` und ist in allen peBs-Karten gleich.

## Veröffentlichung: Lizenz, Haftungsausschluss, keine echten Daten

Das Repo ist öffentlich. Seit 6.12.2026 gilt (so für alle peBs-Repos festgelegt):

- Lizenz MIT (Datei `LICENSE`). Die README endet mit dem Abschnitt „Haftungsausschluss“ (privates Hobbyprojekt,
  kostenlos und ohne Gewähr, Nutzung auf eigene Gefahr, darunter eine englische Zeile) – beim Überarbeiten der
  README stehen lassen.
- Tests, Beispiele und Kommentare nur mit erfundenen Namen und Orten (z. B. „Musterstadt“): keine echten Namen,
  Adressen, Koordinaten, Kennzeichen, Vertrags- oder Versichertennummern, Zugangsdaten oder Messwerte.

## Fahrziele nach Häufigkeit (ab 1.18.0, Favoriten-Knöpfe ab 1.18.1; Wunsch vom 30.12.2026)

- Ausnahme von der Regel „Auswahllisten von A bis Z“: Die ★-Favoriten unter dem Feld „Fahrziel“ und die Vorschlagsliste
  (`<datalist id="fk-orte">`) sind nach Häufigkeit geordnet – so vom Nutzer entschieden. Nicht alphabetisch sortieren,
  kein `PebsAz` darauf.
- `kern.haeufig` = `{ort_norm: Anzahl}`, gespeichert, zählt bei jedem `_zuletzt_merken` hoch und bleibt auch, wenn ein
  Ziel aus „zuletzt“ (höchstens `ZULETZT_MAX`) herausfällt. Der Favoriten-Sensor gibt die Zahl mit:
  `liste [{name, ort, n}]`, `zuletzt [{ort, zeit, n}]`. `self.favoriten` selbst bleibt `{name, ort}`.
- Karte: `ortHaeufig(st, fav)` liest die Zahlen, `ortNachHaeufigkeit(liste, n)` ordnet (bei Gleichstand bleibt die
  bisherige Reihenfolge: Favoriten wie angelegt). Benutzt in `ortExtraHtml` (★-Knöpfe, auch beim Bearbeiten) und in
  `ortDatalist` (erst Favoriten, dann die übrigen Ziele). „Zuletzt genutzt“ bleibt nach Zeit.
- Gezählt wird erst ab 1.18.0; kommt „zuletzt genutzt“ aus einem eigenen Sensor (`routen_entity`), gibt es dort keine
  Zahlen.

## Fragezeichen über der Karte (ab 1.19.0, gemeinsamer Baustein `PebsLeiste`)

- Regel des Nutzers für alle peBs-Karten (30.12.2026): Erklärungen nur hinter einem Fragezeichen, Einstellungen nur hinter einem
  Zahnrad, beide rechts über der Karte.
- Bausteine `PebsKlappen` und `PebsLeiste` (unverändert aus peBs Familienaufgaben 1.25.0) stehen nach „Markieren und kopieren“;
  `PebsKlappen.anbinden(shadowRoot)` im Konstruktor, der eigene Pfeil in `hilfeHtml` ist weg.
- `karteHtml` enthält die Erklärungen nicht mehr. `_render()` ruft nach `shadowRoot.innerHTML = …` `PebsLeiste.zeichnen`:
  `hilfeAnsichtHtml(m)` unter „Zur Ansicht „Liste““ / „… „Monat““ / „Zu den gelöschten Fahrten“, `hilfeAllgemeinHtml(m)` unter
  „Allgemein“. Version in der Kopfzeile (`pebsVersion`). Eigene Einstellungen hat die Karte nicht (Geräte & Dienste);
  `pebsEinstellungenPlatz()` für die Schalter von „peBs Menü-Zahlen“.
- Geprüft am 1.1.2027: `pytest`, Test-Browser (echtes Chrome, erfundene Fahrten, 420 px). Nicht geprüft: echtes Home Assistant.

## Felder im Karten-Editor (ab 1.20.0)

- Wunsch des Nutzers (1.1.2027): alles im gewohnten Editor von Home Assistant in Feldern ändern, nie nur im Code.
- Gemeinsamer Baustein `PebsFelder` (gleich in allen peBs-Karten): Karten geben `PebsFelder.form([...])` in `getConfigForm()`
  zurück, Zeilen einer Entitäten-Karte `PebsFelder.element([...])` in `getConfigElement()`. Jede neue Einstellung dort eintragen.
- Regeln: lange Listen ans Ende, Überschriften nach oben; keine Listen in Listen (flache Felder nehmen und in `setConfig`
  umrechnen); Schalter nur so, dass „aus“ der Standard ist (`ohne_…`), weil ein fehlender Wert als „aus“ erscheint; Auswahlwerte
  als Text. `PebsFelder.sauber(config)` vor dem Mischen mit Standardwerten, geleerte Felder kommen als `undefined`.

## Volle Breite

Regel des Nutzers (30.12.2026) für alle peBs-Karten: Die Karte nutzt immer die ganze Breite, passend zum Gerät. Keine feste
Höchstbreite (`max-width` in Pixeln) und kein `margin: 0 auto` am äußeren Rahmen (`:host`, `ha-card`, äußerster Behälter); begrenzt
werden dürfen nur Teile im Inneren. Steht eine Karte allein auf einer Ansicht, gehört sie in eine Ansicht vom Typ `panel`.
