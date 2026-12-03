"""Einrichtung, Optionen, WebSocket für die Karte, Entitäten und Entladen."""

from __future__ import annotations

from typing import Any

import ha_attrappe
import pytest
from conftest import KALENDER, LOKAL, OPTIONEN, hass_bauen

from custom_components.fahrtenkalender import config_flow
from custom_components.fahrtenkalender.const import VERSION


def _flow(hass: Any, klasse: type) -> Any:
    flow = klasse()
    flow.hass = hass
    return flow


def _felder(schema: Any) -> dict[str, Any]:
    return {str(k): k for k in schema.schema}


async def test_einrichtung(tmp_path: Any) -> None:
    hass = hass_bauen(tmp_path)
    flow = _flow(hass, config_flow.FahrtenKalenderConfigFlow)
    form = await flow.async_step_user()
    assert form["type"] == "form" and form["errors"] == {}
    felder = _felder(form["data_schema"])
    assert list(felder) == [
        "kalender",
        "personen",
        "fahrzeuge_laden",
        "fahrzeuge_ohne",
        "ereignis",
        "papierkorb_tage",
        "ansicht",
        "zeitraum",
    ]
    assert felder["personen"].default == ["Alex", "Kim"]  # Vornamen der Personen
    assert felder["ansicht"].default == "liste" and felder["zeitraum"].default == "10"
    assert felder["fahrzeuge_laden"].default == ["E-Auto"]
    eingabe = {
        "kalender": KALENDER,
        "personen": ["Alex", " Kim ", "kim"],
        "fahrzeuge_laden": ["  Stromer   EV "],
        "fahrzeuge_ohne": ["Kombi"],
        "ereignis": "",
        "papierkorb_tage": 99,
        "ansicht": "monat",
        "zeitraum": "14",
    }
    ergebnis = await flow.async_step_user(eingabe)
    assert ergebnis["type"] == "create_entry" and ergebnis["title"] == "Fahrten-Kalender"
    assert ergebnis["options"] == {
        "kalender": KALENDER,
        "personen": ["Alex", "Kim"],
        "fahrzeuge_laden": ["Stromer EV"],
        "fahrzeuge_ohne": ["Kombi"],
        "ereignis": "fahrtenkalender_geaendert",
        "papierkorb_tage": 60,
        "ansicht": "monat",
        "zeitraum": 14,
    }


@pytest.mark.parametrize(
    ("aenderung", "feld", "fehler"),
    [
        ({"kalender": "calendar.gibt_es_nicht"}, "kalender", "kalender_fehlt"),
        ({"kalender": "sensor.x"}, "kalender", "kalender_fehlt"),
        ({"personen": ["Anna Maria"]}, "personen", "person_ungueltig"),
        ({"personen": ["1a"]}, "personen", "person_ungueltig"),
        ({"fahrzeuge_laden": [], "fahrzeuge_ohne": []}, "fahrzeuge_laden", "fahrzeug_fehlt"),
        ({"fahrzeuge_ohne": ["e-auto"]}, "fahrzeuge_ohne", "fahrzeug_doppelt"),
        ({"fahrzeuge_ohne": ["Auto 100%"]}, "fahrzeuge_ohne", "fahrzeug_ungueltig"),
        ({"fahrzeuge_laden": ["-Auto"]}, "fahrzeuge_laden", "fahrzeug_ungueltig"),
        ({"ereignis": "Mein Ereignis"}, "ereignis", "ereignis_ungueltig"),
    ],
)
async def test_einrichtung_fehler(tmp_path: Any, aenderung: dict[str, Any], feld: str, fehler: str) -> None:
    hass = hass_bauen(tmp_path)
    flow = _flow(hass, config_flow.FahrtenKalenderConfigFlow)
    form = await flow.async_step_user({**OPTIONEN, **aenderung})
    assert form["type"] == "form" and form["errors"] == {feld: fehler}


async def test_optionen(tmp_path: Any) -> None:
    hass = hass_bauen(tmp_path)
    entry = ha_attrappe.ConfigEntry(hass, dict(OPTIONEN))
    flow = _flow(hass, config_flow.FahrtenKalenderOptionsFlow)
    flow.config_entry = entry
    form = await flow.async_step_init()
    felder = _felder(form["data_schema"])
    assert felder["fahrzeuge_ohne"].default == ["Benziner"] and felder["papierkorb_tage"].default == 10
    assert felder["kalender"].description == {"suggested_value": KALENDER}
    # ältere Einträge ohne Ansicht/Zeitraum: Standard Liste mit 10 Tagen
    assert felder["ansicht"].default == "liste" and felder["zeitraum"].default == "10"
    ergebnis = await flow.async_step_init(
        {**OPTIONEN, "kalender": LOKAL, "ereignis": "ladeplanung_neu", "ansicht": "liste", "zeitraum": "21"}
    )
    assert ergebnis["type"] == "create_entry"
    assert ergebnis["data"]["kalender"] == LOKAL and ergebnis["data"]["ereignis"] == "ladeplanung_neu"
    assert ergebnis["data"]["ansicht"] == "liste" and ergebnis["data"]["zeitraum"] == 21
    # Unsinn landet beim Standard statt bei einem Fehler
    ergebnis = await flow.async_step_init({**OPTIONEN, "ansicht": "woche", "zeitraum": "5"})
    assert ergebnis["data"]["ansicht"] == "liste" and ergebnis["data"]["zeitraum"] == 10
    # gespeicherte Werte stehen beim nächsten Öffnen vorne
    entry.options = {**OPTIONEN, "ansicht": "monat", "zeitraum": 28}
    felder = _felder((await flow.async_step_init())["data_schema"])
    assert felder["ansicht"].default == "monat" and felder["zeitraum"].default == "28"


async def test_entitaeten_und_karte(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    pk = u.zustand("sensor.fahrten_kalender_papierkorb")
    assert pk.state == "0" and pk.attributes == {
        "tage": 10,
        "liste": [],
        "geaendert": None,
        "icon": "mdi:delete-restore",
    }
    fav = u.zustand("sensor.fahrten_kalender_favoriten")
    assert fav.attributes == {"liste": [], "zuletzt": [], "icon": "mdi:star"}
    entitaet = u.hass.entitaeten["sensor.fahrten_kalender_papierkorb"]
    assert entitaet.unique_id == "eintrag1_papierkorb" and entitaet._attr_name == "Papierkorb"
    assert entitaet._attr_device_info.name == "Fahrten-Kalender"
    assert entitaet._unrecorded_attributes == frozenset({"liste"})
    assert u.hass.extra_js == [f"/fahrtenkalender_dateien/fahrten-kalender.js?v={VERSION}"]
    assert u.hass.http.pfade[0].url_path == "/fahrtenkalender_dateien"
    assert set(dienst for (domain, dienst) in u.hass.services.registriert if domain == "fahrtenkalender") == {
        "fahrt_speichern",
        "fahrt_loeschen",
        "fahrt_wiederherstellen",
        "favorit_speichern",
        "favorit_loeschen",
        "neu_laden",
    }


async def test_websocket_einstellungen(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    befehl = u.hass.ws_befehle["fahrtenkalender/einstellungen"]
    verbindung = ha_attrappe.WsVerbindung()
    befehl(u.hass, verbindung, {"id": 7, "type": "fahrtenkalender/einstellungen"})
    ((kennung, ergebnis),) = verbindung.ergebnisse
    assert kennung == 7
    assert ergebnis == {
        "version": VERSION,
        "kalender": KALENDER,
        "personen": ["Alex", "Kim"],
        "fahrzeuge": [{"name": "E-Auto", "laden": True}, {"name": "Benziner", "laden": False}],
        "papierkorb_tage": 10,
        "ansicht": "liste",
        "tage": 10,
        "entitaeten": {
            "papierkorb": "sensor.fahrten_kalender_papierkorb",
            "favoriten": "sensor.fahrten_kalender_favoriten",
        },
        "google": True,
        "bearbeiten": True,
    }
    # umbenannte Entität: die Karte bekommt die neue entity_id
    u.hass.entitaeten["sensor.fahrten_kalender_favoriten"].entity_id = "sensor.ziele"
    befehl(u.hass, verbindung, {"id": 8})
    assert verbindung.ergebnisse[-1][1]["entitaeten"]["favoriten"] == "sensor.ziele"


async def test_entladen(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    await u.entry.entladen()
    assert u.hass.extra_js == [] and u.hass.zeitplaene == []
    with pytest.raises(ha_attrappe.ServiceValidationError, match="nicht eingerichtet"):
        await u.dienst("neu_laden")
    verbindung = ha_attrappe.WsVerbindung()
    u.hass.ws_befehle["fahrtenkalender/einstellungen"](u.hass, verbindung, {"id": 1})
    assert verbindung.fehler == [(1, "nicht_eingerichtet", "Fahrten-Kalender ist nicht eingerichtet.")]
