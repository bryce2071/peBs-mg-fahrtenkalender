"""Konstanten der Integration „Fahrten-Kalender“."""

from __future__ import annotations

DOMAIN = "fahrtenkalender"
NAME = "Fahrten-Kalender"
GERAET = "Fahrten-Kalender"
VERSION = "1.14.0"

# Einstellungen (Optionen des Eintrags)
OPT_KALENDER = "kalender"
OPT_PERSONEN = "personen"
OPT_FAHRZEUGE_LADEN = "fahrzeuge_laden"
OPT_FAHRZEUGE_OHNE = "fahrzeuge_ohne"
OPT_EREIGNIS = "ereignis"
OPT_PK_TAGE = "papierkorb_tage"
OPT_ANSICHT = "ansicht"
OPT_ZEITRAUM = "zeitraum"

STANDARD_FAHRZEUG = "E-Auto"
STANDARD_EREIGNIS = "fahrtenkalender_geaendert"
STANDARD_PK_TAGE = 10
PK_TAGE_MIN = 1
PK_TAGE_MAX = 60

# Karte: womit sie sich öffnet (in der Karte jederzeit umschaltbar)
ANSICHTEN = ("liste", "monat")
STANDARD_ANSICHT = "liste"
ZEITRAEUME = (3, 7, 10, 14, 21, 28, 42, 56, 84)  # Tage, wie in der Auswahl der Karte
STANDARD_ZEITRAUM = 10
FAHRZEUG_MAX = 30
PERSON_MAX = 30

# Dienste
DIENST_SPEICHERN = "fahrt_speichern"
DIENST_LOESCHEN = "fahrt_loeschen"
DIENST_WIEDERHERSTELLEN = "fahrt_wiederherstellen"
DIENST_FAVORIT_SPEICHERN = "favorit_speichern"
DIENST_FAVORIT_LOESCHEN = "favorit_loeschen"
DIENST_NEU_LADEN = "neu_laden"
DIENSTE = (
    DIENST_SPEICHERN,
    DIENST_LOESCHEN,
    DIENST_WIEDERHERSTELLEN,
    DIENST_FAVORIT_SPEICHERN,
    DIENST_FAVORIT_LOESCHEN,
    DIENST_NEU_LADEN,
)

# Entitäten
PAPIERKORB = "sensor.fahrten_kalender_papierkorb"
FAVORITEN = "sensor.fahrten_kalender_favoriten"

# Papierkorb: gelöschte Fahrten eine Zeit lang aufheben
PK_MAX = 60
PK_HORIZONT_TAGE = 366
PK_KURZ = ("id", "umfang", "titel", "datum", "zeit", "ganztag", "ort", "regel", "geloescht", "bis")
AUFRAEUMEN_STUNDE = 3
AUFRAEUMEN_MINUTE = 7

# Favoriten und zuletzt genutzte Fahrziele
FAV_MAX = 30
FAV_NAME_MAX = 40
FAV_ORT_MAX = 200
ZULETZT_MAX = 12

SPEICHER_VERSION = 1
SIGNAL_AKTUALISIERT = f"{DOMAIN}_aktualisiert"
WS_EINSTELLUNGEN = f"{DOMAIN}/einstellungen"

STATIC_URL = "/fahrtenkalender_dateien"
KARTEN = ("fahrten-kalender.js",)
