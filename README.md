# Fahrten-Kalender für Home Assistant

Geplante Fahrten **schnell eintragen, ändern, als Serie anlegen und wiederherstellen** – direkt auf dem Dashboard.
Die Fahrten stehen in einem Kalender von Home Assistant (am besten ein eigener Google-Kalender), der Titel sagt,
**wer mit welchem Fahrzeug** fährt und – bei Elektroautos – **wie weit geladen werden soll**. So kann eine eigene
Ladeplanung die Fahrten einfach aus dem Kalender lesen.

*English: Plan trips in a Home Assistant calendar (ideally a Google calendar) from a dashboard card: create, edit
(single events and whole series), skip, delete and restore trips; titles say who drives which vehicle and, for EVs,
the charge target. German user interface.*

## Was dazugehört

- **Karte `custom:fahrten-kalender`** – Liste der nächsten Tage oder Monatsansicht; Fahrt antippen = bearbeiten
  (bei Serien nur dieser Termin oder die ganze Serie), überspringen, löschen; „+ Fahrt“ legt neue Fahrten an,
  auch als Serie (täglich – auch nur Mo–Fr –, wöchentlich, monatlich, jährlich, mit Ende am Datum oder nach Anzahl).
- **Fahrziel-Favoriten** – kurze Namen für Adressen („Oma“, „Sport“), für alle Geräte gleich; dazu die zuletzt
  genutzten Fahrziele zum Antippen. Ins Fahrziel des Termins kommt immer die volle Adresse (für Route/Navigation).
- **Papierkorb** – gelöschte Fahrten bleiben 10 Tage (einstellbar) und lassen sich wiederherstellen, auch
  übersprungene Serientermine und „ab hier“ beendete Serien; direkt nach dem Löschen gibt es „Rückgängig“.
- **Titel nach Konvention**: `<Fahrzeug> <Person> <Ladeziel>%`, `… zuhause nur Sonne` (kein Netzstrom),
  `… nach Strecke` (Ladeziel aus der Strecke) oder ohne Ladeteil bei Fahrzeugen ohne Ladeplanung,
  z. B. `E-Auto Alex 80%`, `E-Auto Kim zuhause nur Sonne`, `Benziner Alex`; mit der Kartenoption `navigation: true`
  dazu `… ohne Navi`, wenn der Schalter „Navigation“ für eine Fahrt aus ist (für eigene Automationen, die sonst die
  Navigation starten).
- **Ereignis nach jeder Änderung** (Standard `fahrtenkalender_geaendert`, frei wählbar) – damit eine Ladeplanung
  sofort neu rechnen kann.

Die Karte lädt die Integration selbst – kein Eintrag unter „Ressourcen“ nötig.

## Voraussetzungen

- Home Assistant 2025.1 oder neuer.
- Ein Kalender in Home Assistant:
  - **Google-Kalender** (Google-Integration mit Schreibrecht): alles – Anlegen, Bearbeiten von Einzelterminen,
    einzelnen Serienterminen und ganzen Serien, Papierkorb mit Wiederherstellen bei Google.
  - **Andere Kalender**, z. B. der lokale Kalender von Home Assistant: Anlegen und Löschen; Bearbeiten, wenn der
    Kalender Änderungen kann („ganze Serie“ ändert dort die Serie ab dem gewählten Termin); Wiederherstellen legt
    die Fahrt neu an.

## Installation

1. **Einstellungen → Marketplace → ⋮ → Benutzerdefinierte Repositories** und
   `https://github.com/bryce2071/peBs-mg-fahrtenkalender` als **Integration** hinzufügen.
2. „Fahrten-Kalender“ installieren und Home Assistant neu starten.
3. **Einstellungen → Geräte & Dienste → Integration hinzufügen → Fahrten-Kalender**:
   - **Kalender** für die Fahrten,
   - **Personen** (Vorschlag: die Vornamen der Personen in Home Assistant; je ein Wort),
   - **Fahrzeuge mit Ladeplanung** (z. B. `E-Auto`) und **weitere Fahrzeuge** ohne Ladeplanung (z. B. `Benziner`) –
     so, wie sie vorne im Titel stehen,
   - **Ereignis nach jeder Änderung** und wie lange gelöschte Fahrten aufgehoben werden.
4. Karte auf ein Dashboard legen – mehr braucht es nicht:

   ```yaml
   type: custom:fahrten-kalender
   ```

Alles lässt sich später unter **Konfigurieren** ändern.

## Karte `custom:fahrten-kalender`

| Option | Standard | Bedeutung |
| --- | --- | --- |
| `entity` | aus der Integration | anderer Kalender |
| `personen` | aus der Integration | andere Auswahl/Reihenfolge, z. B. `[Alex, Kim]` |
| `farben` | automatisch | Farbe je Person, z. B. `{Alex: "#1e88e5"}` |
| `ansicht` | `liste` | `liste` oder `monat` (merkt sich jedes Gerät) |
| `tage` | 10 | Zeitraum der Liste (in der Karte umstellbar) |
| `titel` | – | Überschrift |
| `ladeziel_standard` | 100 | Ladeziel neuer Fahrten; `strecke` = automatisch nach Strecke |
| `abfahrt` / `abfahrt_entity` | 07:00 | übliche Abfahrt neuer Fahrten – fest oder aus einem `input_datetime` (dann steht sie auch bei „Ganztägig“) |
| `signatur_entity` | – | Karte lädt neu, wenn sich das Attribut `signatur` dieser Entität ändert (z. B. ein eigener „Fingerabdruck“ des Kalenders) |
| `routen_entity` | – | „zuletzt genutzt“ aus einem eigenen Sensor (Attribut `routen`: `{…: {ort, km, zeit}}`) statt aus der Integration |
| `aktualisieren_dienst` | `fahrtenkalender.neu_laden` | was ⟳ ausführt (z. B. ein eigenes Skript) |
| `hinweis_ohne_laden` | „<Fahrzeug>: keine Ladeplanung für diese Fahrt.“ | Text bei Fahrzeugen ohne Ladeplanung |
| `hinweis_nur_sonne` | „kein Netzstrom für diese Fahrt (z. B. Laden am Ziel) …“ | Erklärung unter „Zuhause nur Sonne“ |
| `navigation` | `false` | Schalter „Navigation“ je Fahrt im Formular; aus = „ohne Navi“ im Titel |
| `hinweis_navigation` | „aus = „ohne Navi“ im Titel …“ | Erklärung unter „Navigation“ |

Die Karte lädt neu nach jeder eigenen Änderung, wenn eine Fahrt auf einem anderen Gerät über die Integration geändert
wurde, alle 10 Minuten und beim Zurückkehren zur Seite. Ältere Titel, die nur mit dem ersten Wort eines Fahrzeugs
beginnen (z. B. `Kombi Alex` für das Fahrzeug `Kombi Diesel`), erkennt sie, solange das erste Wort eindeutig ist.

## Entitäten

| Entität | Inhalt |
| --- | --- |
| `sensor.fahrten_kalender_papierkorb` | Anzahl gelöschter Fahrten; Attribute `tage`, `liste` (id, umfang, titel, datum, zeit, ganztag, ort, regel, geloescht, bis), `geaendert` (Zeit der letzten Änderung über die Integration) |
| `sensor.fahrten_kalender_favoriten` | Anzahl der Favoriten; Attribute `liste` (`[{name, ort}]`) und `zuletzt` (`[{ort, zeit}]`) |

Die Listen stehen nicht im Verlauf (Recorder), nur im aktuellen Zustand.

## Dienste

Alle Dienste antworten (für Automationen mit `response_variable`); Fehler kommen als `{ok: false, fehler: "…"}`.

| Dienst | Felder | Antwort |
| --- | --- | --- |
| `fahrtenkalender.fahrt_speichern` | `datum` (Pflicht), `zeit`, `ganztag`, `dauer` (min), `person`, `fahrzeug`, `ziel` (10–100, -1 = nach Strecke, 0 = ohne Angabe), `nicht_laden`, `ort`, `notiz`, `zusatz`; Wiederholung `wdh` (DAILY/WEEKLY/MONTHLY/YEARLY), `intervall`, `tage` (z. B. `MO,TU`), `monatlich` (tag/wochentag), `ende` (nie/datum/anzahl), `bis`, `anzahl` oder `rrule_roh`; zum Ändern `uid`, `recurrence_id`, `umfang` (einzeln/serie); `entity_id` | `ok`, `aktion`, `titel`, `datum`, `regel`, `regel_text`, beim Ändern `umfang`, `ausnahmen_zurueckgesetzt` |
| `fahrtenkalender.fahrt_loeschen` | `uid`, `recurrence_id`, `umfang` (einzeln = überspringen, ab_hier, serie), `entity_id` | `ok`, `geloescht`, `umfang`, `papierkorb_id`, `papierkorb_tage` |
| `fahrtenkalender.fahrt_wiederherstellen` | `id` (aus `liste` des Papierkorbs) | `ok`, `text`, `umfang` |
| `fahrtenkalender.favorit_speichern` | `name`, `ort`, `alt` (zum Umbenennen) | `ok`, `liste` |
| `fahrtenkalender.favorit_loeschen` | `name` | `ok`, `liste` |
| `fahrtenkalender.neu_laden` | `entity_id` (optional) | `ok` – holt die Termine sofort neu und feuert das Ereignis |

Beispiel – eine Fahrt aus einer Automation eintragen:

```yaml
action: fahrtenkalender.fahrt_speichern
data:
  person: Alex
  fahrzeug: E-Auto
  datum: "2027-03-15"
  zeit: "07:30"
  ziel: 80
  ort: Werkstraße 3, Beispielstadt
response_variable: fahrt
```

Das Ereignis nach jeder Änderung hat die Daten `aktion` (`gespeichert`, `geloescht`, `wiederhergestellt`,
`neu_geladen`).

## Hinweise

- **Google**: Bearbeitet wird über die Anmeldung der Google-Integration von Home Assistant (Google Calendar API).
  Ändern sich Uhrzeit, Dauer oder Wiederholung einer ganzen Serie, setzt Google einzeln geänderte und übersprungene
  Termine zurück; beim Löschen „ab hier“ und beim Wiederherstellen stellt die Integration sie wieder so ein wie vorher.
- Der Papierkorb liegt im Speicher von Home Assistant (`.storage/fahrtenkalender.<eintrag>`), wird beim Start und
  täglich um 03:07 aufgeräumt und hält höchstens 60 Einträge.
- Zeiten gelten in der Zeitzone von Home Assistant.

## Lizenz

MIT

## Haftungsausschluss

Privates Hobbyprojekt – kostenlos und ohne Gewähr. Die Nutzung erfolgt auf eigene Gefahr; prüfe Ergebnisse und
Einstellungen selbst, bevor du dich darauf verlässt.

*Private hobby project, provided free of charge and without any warranty – use at your own risk.*
