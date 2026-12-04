"""Fahrten anlegen, bearbeiten, löschen und wiederherstellen – mit dem Google-Nachbau und einem lokalen Kalender."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

import ha_attrappe
from conftest import KALENDER, LOKAL, NUR_LESEN, Umgebung, ortszeit

PAPIERKORB = "sensor.fahrten_kalender_papierkorb"
FAVORITEN = "sensor.fahrten_kalender_favoriten"
VON = ortszeit(2026, 11, 24)
BIS = ortszeit(2027, 12, 31)


def termine(u: Umgebung, von: datetime = VON, bis: datetime = BIS) -> list[Any]:
    return u.google.termine(von, bis)


async def serie_anlegen(u: Umgebung, **mehr: Any) -> list[Any]:
    """Wöchentlich donnerstags 18:00 ab 03.12.2026 für Kim (Datum ist ein Dienstag → erster Donnerstag)."""
    daten = {
        "person": "Kim",
        "datum": "2026-12-01",
        "zeit": "18:00",
        "dauer": 90,
        "wdh": "WEEKLY",
        "tage": ["TH"],
        "ort": "Halle 2, Beispielstadt",
        **mehr,
    }
    antwort = await u.dienst("fahrt_speichern", **daten)
    assert antwort["ok"], antwort
    assert antwort["datum"] == "2026-12-03"
    return termine(u)


# ---------------------------------------------------------------- Anlegen


async def test_einzelne_fahrt_anlegen(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    antwort = await u.dienst(
        "fahrt_speichern", person="Alex", datum="2026-12-03", zeit="18:00", ziel=80, ort=" Werkstraße 3 ", notiz="Tor 2"
    )
    assert antwort == {
        "ok": True,
        "aktion": "angelegt",
        "titel": "E-Auto Alex 80%",
        "datum": "2026-12-03",
        "regel": "",
        "regel_text": "",
    }
    (t,) = termine(u)
    assert t.summary == "E-Auto Alex 80%" and t.location == "Werkstraße 3" and t.description == "Tor 2"
    assert t.start == ortszeit(2026, 12, 3, 18) and t.end == ortszeit(2026, 12, 3, 20)
    assert u.ereignisse() == [("fahrtenkalender_geaendert", {"aktion": "gespeichert"})]
    fav = u.zustand(FAVORITEN)
    assert fav.state == "0" and fav.attributes["zuletzt"][0]["ort"] == "Werkstraße 3"
    assert u.zustand(PAPIERKORB).attributes["geaendert"] == "2026-11-24T09:00:00+01:00"


async def test_titel_varianten(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    faelle = [
        ({"person": "Kim", "nicht_laden": "true", "ziel": 70}, "E-Auto Kim zuhause nur Sonne"),
        ({"person": "Kim", "ziel": -1}, "E-Auto Kim nach Strecke"),
        ({"person": "Kim", "ziel": 3}, "E-Auto Kim 10%"),
        ({"ziel": 0}, "E-Auto Alex"),  # ohne Person: die erste
        ({"person": "Kim", "fahrzeug": "benziner", "ziel": 80, "zusatz": "Ausflug"}, "Benziner Kim Ausflug"),
        ({"person": "Kim", "fahrzeug": "E-Auto", "ganztag": True}, "E-Auto Kim"),
        ({"person": "Kim", "ziel": 80, "ohne_navi": True}, "E-Auto Kim 80% ohne Navi"),
        ({"person": "Kim", "fahrzeug": "benziner", "ohne_navi": "true"}, "Benziner Kim ohne Navi"),
    ]
    for daten, titel in faelle:
        antwort = await u.dienst("fahrt_speichern", datum="2026-12-05", zeit="08:00", **daten)
        assert antwort["ok"] and antwort["titel"] == titel, (daten, antwort)
    ganz = [t for t in termine(u) if not isinstance(t.start, datetime)]
    assert len(ganz) == 1 and ganz[0].start == date(2026, 12, 5) and ganz[0].end == date(2026, 12, 6)


async def test_fehler_beim_anlegen(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    faelle = [
        ({"datum": "2026-11-24", "zeit": "08:59"}, "liegt in der Vergangenheit"),
        ({"datum": "2026-11-23", "ganztag": True}, "liegt in der Vergangenheit"),
        ({"datum": "morgen"}, "gültiges Datum"),
        ({"datum": "2026-12-01", "zeit": "abends"}, "gültige Uhrzeit"),
        (
            {"datum": "2026-12-01", "fahrzeug": "Lastenrad"},
            "Unbekanntes Fahrzeug „Lastenrad“ – möglich: E-Auto, Benziner",
        ),
        ({"datum": "2026-12-01", "wdh": "WEEKLY", "ende": "datum", "bis": "2026-11-30"}, "liegt vor der ersten Fahrt"),
        ({"datum": "2026-12-01", "entity_id": "calendar.gibt_es_nicht"}, "nicht gefunden"),
    ]
    for daten, text in faelle:
        antwort = await u.dienst("fahrt_speichern", **daten)
        assert antwort["ok"] is False and text in antwort["fehler"], (daten, antwort)
    assert termine(u) == [] and u.ereignisse() == []


async def test_serie_anlegen(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    alle = await serie_anlegen(u, ende="anzahl", anzahl=3)
    assert [t.start.date() for t in alle] == [date(2026, 12, 3), date(2026, 12, 10), date(2026, 12, 17)]
    assert alle[0].rrule == "FREQ=WEEKLY;BYDAY=TH;COUNT=3"
    assert alle[0].recurrence_id.endswith("_20261203T170000Z")
    antwort = await u.dienst(
        "fahrt_speichern", person="Alex", datum="2026-11-28", zeit="07:15", wdh="DAILY", tage="MO,TU,WE,TH,FR"
    )
    assert antwort["datum"] == "2026-11-30" and antwort["regel_text"] == "werktags"


# ---------------------------------------------------------------- Bearbeiten (Google)


async def test_einzeltermin_aendern(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    await u.dienst("fahrt_speichern", person="Alex", datum="2026-12-03", zeit="18:00", ziel=80)
    (t,) = termine(u)
    antwort = await u.dienst(
        "fahrt_speichern", uid=t.uid, person="Kim", datum="2026-12-04", zeit="06:30", dauer=60, ziel=-1, ort="Bahnhof"
    )
    assert antwort["ok"] and antwort["umfang"] == "Termin" and antwort["titel"] == "E-Auto Kim nach Strecke"
    (t,) = termine(u)
    assert t.start == ortszeit(2026, 12, 4, 6, 30) and t.end == ortszeit(2026, 12, 4, 7, 30)
    assert t.location == "Bahnhof"
    _event_id, body = u.google.coordinator.sync.api.aufrufe[-1]
    assert body["start"] == {"dateTime": "2026-12-04T06:30:00", "timeZone": "Europe/Berlin", "date": None}
    assert u.google.coordinator.auffrischungen >= 2


async def test_serientermin_und_serie_aendern(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    alle = await serie_anlegen(u)
    zweiter = alle[1]
    # nur dieser Termin
    antwort = await u.dienst(
        "fahrt_speichern",
        uid=zweiter.uid,
        recurrence_id=zweiter.recurrence_id,
        umfang="einzeln",
        person="Alex",
        datum="2026-12-10",
        zeit="19:00",
        dauer=90,
        ort="Halle 2, Beispielstadt",
    )
    assert antwort["umfang"] == "Serientermin"
    alle = termine(u)
    assert alle[1].summary == "E-Auto Alex" and alle[1].start == ortszeit(2026, 12, 10, 19) and alle[1].rrule is None
    # ganze Serie, gleiche Uhrzeit: Beginn/Ende werden nicht gesendet → die Ausnahme bleibt
    antwort = await u.dienst(
        "fahrt_speichern",
        uid=zweiter.uid,
        recurrence_id=alle[2].recurrence_id,
        umfang="serie",
        person="Kim",
        ziel=90,
        datum="2026-12-17",
        zeit="18:00",
        dauer=90,
    )
    assert antwort["umfang"] == "Serie" and antwort["ausnahmen_zurueckgesetzt"] is False
    assert antwort["datum"] == "2026-12-03" and antwort["regel"] == "FREQ=WEEKLY;BYDAY=TH"
    _, body = u.google.coordinator.sync.api.aufrufe[-1]
    assert "start" not in body and "recurrence" not in body
    alle = termine(u)
    assert alle[0].summary == "E-Auto Kim 90%" and alle[1].summary == "E-Auto Alex"
    # ganze Serie mit neuer Uhrzeit: Google setzt Ausnahmen zurück
    antwort = await u.dienst(
        "fahrt_speichern", uid=zweiter.uid, umfang="serie", person="Kim", datum="2026-12-17", zeit="17:30", dauer=90
    )
    assert antwort["ausnahmen_zurueckgesetzt"] is True
    assert all(t.start.hour == 17 and t.start.minute == 30 for t in termine(u)[:5])
    # neue Regel für die Serie
    antwort = await u.dienst(
        "fahrt_speichern",
        uid=zweiter.uid,
        umfang="serie",
        person="Kim",
        datum="2026-12-17",
        zeit="17:30",
        dauer=90,
        wdh="WEEKLY",
        intervall=2,
        tage=["TH"],
    )
    assert antwort["regel"] == "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH" and antwort["ausnahmen_zurueckgesetzt"]
    assert [t.start.date() for t in termine(u)[:3]] == [date(2026, 12, 3), date(2026, 12, 17), date(2026, 12, 31)]


async def test_aendern_fehler(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    alle = await serie_anlegen(u)
    antwort = await u.dienst("fahrt_speichern", uid="weg@google.example", datum="2026-12-03")
    assert antwort == {
        "ok": False,
        "fehler": "Termin nicht gefunden – vielleicht wurde er inzwischen gelöscht. Bitte neu laden.",
    }
    antwort = await u.dienst("fahrt_speichern", uid=alle[0].uid, umfang="einzeln", datum="2026-12-03")
    assert "Termin-Kennung" in antwort["fehler"]


async def test_alte_bibliothek(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen(alte_bibliothek=True)
    await u.dienst("fahrt_speichern", person="Alex", datum="2026-12-03", zeit="18:00")
    (t,) = termine(u)
    antwort = await u.dienst("fahrt_speichern", uid=t.uid, person="Alex", datum="2026-12-03", zeit="18:30")
    assert antwort["ok"] and termine(u)[0].start == ortszeit(2026, 12, 3, 18, 30)


# ---------------------------------------------------------------- Löschen und Papierkorb (Google)


async def test_einzeltermin_loeschen_und_zurueck(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    await u.dienst("fahrt_speichern", person="Alex", datum="2026-12-03", zeit="18:00", ziel=80, ort="Werkstraße 3")
    (t,) = termine(u)
    antwort = await u.dienst("fahrt_loeschen", uid=t.uid)
    assert antwort["ok"] and antwort["geloescht"] and antwort["umfang"] == "einzeln"
    assert antwort["papierkorb_tage"] == 10 and antwort["papierkorb_id"].startswith("pk20261124090000")
    assert termine(u) == []
    pk = u.zustand(PAPIERKORB)
    assert pk.state == "1"
    (eintrag,) = pk.attributes["liste"]
    assert eintrag == {
        "id": antwort["papierkorb_id"],
        "umfang": "termin",
        "titel": "E-Auto Alex 80%",
        "datum": "2026-12-03",
        "zeit": "18:00",
        "ganztag": False,
        "ort": "Werkstraße 3",
        "regel": "",
        "geloescht": "2026-11-24T09:00:00+01:00",
        "bis": "2026-12-04T09:00:00+01:00",
    }
    ha_attrappe.UHR.stellen(ortszeit(2026, 11, 25, 12))
    zurueck = await u.dienst("fahrt_wiederherstellen", id=antwort["papierkorb_id"])
    assert zurueck == {"ok": True, "text": "Wieder da: E-Auto Alex 80% am Do 03.12. 18:00", "umfang": "termin"}
    assert [x.summary for x in termine(u)] == ["E-Auto Alex 80%"]
    assert u.zustand(PAPIERKORB).state == "0"
    assert [e[1]["aktion"] for e in u.ereignisse()] == ["gespeichert", "geloescht", "wiederhergestellt"]
    nochmal = await u.dienst("fahrt_wiederherstellen", id=antwort["papierkorb_id"])
    assert nochmal["ok"] is False and "nicht mehr im Papierkorb" in nochmal["fehler"]


async def test_serientermin_ueberspringen_und_zurueck(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    alle = await serie_anlegen(u)
    zweiter = alle[1]
    antwort = await u.dienst("fahrt_loeschen", uid=zweiter.uid, recurrence_id=zweiter.recurrence_id)
    assert antwort["ok"]
    assert date(2026, 12, 10) not in [t.start.date() for t in termine(u)]
    (eintrag,) = u.zustand(PAPIERKORB).attributes["liste"]
    assert eintrag["umfang"] == "einzeln" and eintrag["datum"] == "2026-12-10" and eintrag["regel"].startswith("RRULE:")
    zurueck = await u.dienst("fahrt_wiederherstellen", id=eintrag["id"])
    assert zurueck["text"] == "Wieder da: E-Auto Kim am Do 10.12. 18:00"
    assert date(2026, 12, 10) in [t.start.date() for t in termine(u)]


async def test_ab_hier_loeschen_stellt_ausnahmen_wieder_her(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    alle = await serie_anlegen(u)
    uid = alle[0].uid
    # 10.12. einzeln auf 19:00 geändert, 31.12. übersprungen
    await u.dienst(
        "fahrt_speichern",
        uid=uid,
        recurrence_id=alle[1].recurrence_id,
        person="Kim",
        datum="2026-12-10",
        zeit="19:00",
        dauer=90,
    )
    await u.dienst("fahrt_loeschen", uid=uid, recurrence_id=alle[4].recurrence_id)
    # ab 24.12. löschen
    antwort = await u.dienst("fahrt_loeschen", uid=uid, recurrence_id=alle[3].recurrence_id, umfang="ab_hier")
    assert antwort["ok"]
    jetzt = termine(u)
    assert [t.start.date() for t in jetzt] == [date(2026, 12, 3), date(2026, 12, 10), date(2026, 12, 17)]
    assert jetzt[1].start.hour == 19  # die Änderung am 10.12. ist wieder da
    liste = u.zustand(PAPIERKORB).attributes["liste"]
    assert [x["umfang"] for x in liste] == ["ab_hier", "einzeln"]
    zurueck = await u.dienst("fahrt_wiederherstellen", id=liste[0]["id"])
    assert zurueck["text"] == "Serie geht wieder weiter wie vorher: E-Auto Kim (wöchentlich Do)"
    tage = [t.start.date() for t in termine(u, bis=ortszeit(2027, 1, 15))]
    assert tage == [
        date(2026, 12, 3),
        date(2026, 12, 10),
        date(2026, 12, 17),
        date(2026, 12, 24),
        date(2027, 1, 7),
        date(2027, 1, 14),
    ]
    assert termine(u)[1].start.hour == 19  # 31.12. bleibt übersprungen, 10.12. bleibt geändert
    # der übersprungene 31.12. lässt sich auch noch zurückholen
    zurueck = await u.dienst("fahrt_wiederherstellen", id=liste[1]["id"])
    assert zurueck["ok"] and date(2026, 12, 31) in [t.start.date() for t in termine(u)]


async def test_ab_erstem_termin_ist_ganze_serie(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    alle = await serie_anlegen(u)
    antwort = await u.dienst("fahrt_loeschen", uid=alle[0].uid, recurrence_id=alle[0].recurrence_id, umfang="ab_hier")
    assert antwort["ok"] and termine(u) == []
    (eintrag,) = u.zustand(PAPIERKORB).attributes["liste"]
    assert eintrag["umfang"] == "serie" and eintrag["datum"] == "2026-12-03"


async def test_serie_loeschen_und_zurueck(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    alle = await serie_anlegen(u)
    await u.dienst("fahrt_loeschen", uid=alle[0].uid, recurrence_id=alle[2].recurrence_id)  # 17.12. überspringen
    antwort = await u.dienst("fahrt_loeschen", uid=alle[0].uid, recurrence_id=alle[1].recurrence_id, umfang="serie")
    assert antwort["ok"] and termine(u) == []
    eintrag = u.zustand(PAPIERKORB).attributes["liste"][0]
    assert eintrag["umfang"] == "serie" and eintrag["regel"] == "RRULE:FREQ=WEEKLY;BYDAY=TH"
    zurueck = await u.dienst("fahrt_wiederherstellen", id=eintrag["id"])
    assert zurueck["text"] == "Serie wieder da: E-Auto Kim (wöchentlich Do)"
    tage = [t.start.date() for t in termine(u, bis=ortszeit(2026, 12, 31))]
    assert tage == [date(2026, 12, 3), date(2026, 12, 10), date(2026, 12, 24)]


async def test_serie_neu_anlegen_wenn_google_sie_nicht_mehr_hat(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    alle = await serie_anlegen(u)
    uid = alle[0].uid
    await u.dienst("fahrt_loeschen", uid=uid, recurrence_id=alle[2].recurrence_id)  # 17.12. überspringen
    await u.dienst("fahrt_loeschen", uid=uid, umfang="serie")
    # Google hat die Serie endgültig entfernt
    for kennung in [k for k, d in u.google.daten.items() if d["ical_uuid"] == uid]:
        del u.google.daten[kennung]
    eintrag = u.zustand(PAPIERKORB).attributes["liste"][0]
    zurueck = await u.dienst("fahrt_wiederherstellen", id=eintrag["id"])
    assert zurueck["ok"], zurueck
    neu = termine(u, bis=ortszeit(2026, 12, 31))
    assert neu[0].uid != uid and neu[0].location == "Halle 2, Beispielstadt"
    assert [t.start.date() for t in neu] == [date(2026, 12, 3), date(2026, 12, 10), date(2026, 12, 24)]


async def test_papierkorb_laeuft_ab(umgebung_bauen: Any) -> None:
    alt = {
        "id": "pk1",
        "umfang": "termin",
        "titel": "E-Auto Kim",
        "geloescht": "2026-11-10T08:00:00+01:00",
        "bis": "2026-11-20T08:00:00+01:00",
    }
    frisch = dict(alt, id="pk2", bis="2026-11-30T08:00:00+01:00")
    u = await umgebung_bauen(gespeichert={"papierkorb": [frisch, alt], "favoriten": [], "zuletzt": []})
    assert [x["id"] for x in u.zustand(PAPIERKORB).attributes["liste"]] == ["pk2"]
    assert u.hass.gespeichert["fahrtenkalender.eintrag1"]["papierkorb"] == [frisch]
    ((stunde, minute, aufraeumen),) = u.hass.zeitplaene
    assert (stunde, minute) == (3, 7)
    ha_attrappe.UHR.stellen(ortszeit(2026, 12, 1, 3, 7))
    await aufraeumen(ha_attrappe.UHR.now())
    assert u.zustand(PAPIERKORB).state == "0"
    antwort = await u.dienst("fahrt_wiederherstellen", id="pk2")
    assert antwort == {
        "ok": False,
        "fehler": "Diese Fahrt ist nicht mehr im Papierkorb (gelöschte Fahrten bleiben 10 Tage).",
    }


async def test_loeschen_fehler(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    assert await u.dienst("fahrt_loeschen") == {"geloescht": False, "ok": False, "fehler": "uid fehlt"}
    antwort = await u.dienst("fahrt_loeschen", uid="weg@google.example")
    assert antwort["ok"] is False and "does not exist" in antwort["fehler"]
    assert u.zustand(PAPIERKORB).state == "0"


# ---------------------------------------------------------------- Favoriten, neu laden


async def test_favoriten(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    assert (await u.dienst("favorit_speichern", name="Oma", ort="Hauptstraße 1,   Beispielstadt"))["liste"] == [
        {"name": "Oma", "ort": "Hauptstraße 1, Beispielstadt"}
    ]
    await u.dienst("favorit_speichern", name="Sport", ort="Halle 2")
    antwort = await u.dienst("favorit_speichern", name="Großmutter", ort="Hauptstraße 1, Beispielstadt", alt="Oma")
    assert [x["name"] for x in antwort["liste"]] == ["Großmutter", "Sport"]
    assert u.zustand(FAVORITEN).state == "2"
    assert (await u.dienst("favorit_speichern", name="", ort="x"))["fehler"] == "Bitte Name und Adresse angeben."
    assert (await u.dienst("favorit_loeschen", name="sport"))["liste"] == [
        {"name": "Großmutter", "ort": "Hauptstraße 1, Beispielstadt"}
    ]
    assert (await u.dienst("favorit_loeschen", name="Sport"))["fehler"] == "Diesen Favoriten gibt es nicht (mehr)."
    for nr in range(29):
        await u.dienst("favorit_speichern", name=f"Ziel {nr}", ort=f"Straße {nr}")
    zu_viel = await u.dienst("favorit_speichern", name="Noch eins", ort="Weg 9")
    assert zu_viel["ok"] is False and "Mehr als 30" in zu_viel["fehler"] and len(zu_viel["liste"]) == 30
    assert u.hass.gespeichert["fahrtenkalender.eintrag1"]["favoriten"][0]["name"] == "Großmutter"


async def test_neu_laden(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    vorher = u.google.coordinator.auffrischungen
    assert await u.dienst("neu_laden") == {"ok": True}
    assert u.google.coordinator.auffrischungen == vorher + 1
    assert await u.dienst("neu_laden", entity_id=LOKAL) == {"ok": True}
    assert u.lokal.auffrischungen == 1
    assert [e[1]["aktion"] for e in u.ereignisse()] == ["neu_geladen", "neu_geladen"]


# ---------------------------------------------------------------- andere Kalender


async def test_lokaler_kalender(umgebung_bauen: Any) -> None:
    from conftest import OPTIONEN  # noqa: PLC0415

    u = await umgebung_bauen(optionen=dict(OPTIONEN, kalender=LOKAL))
    await u.dienst("fahrt_speichern", person="Kim", datum="2026-12-03", zeit="18:00", ort="Halle 2")
    (t,) = u.lokal.termine_liste
    assert t["summary"] == "E-Auto Kim" and t["dtstart"] == ortszeit(2026, 12, 3, 18)
    antwort = await u.dienst("fahrt_speichern", uid=t["uid"], person="Alex", datum="2026-12-04", zeit="07:00", ziel=60)
    assert antwort["ok"] and antwort["umfang"] == "Termin"
    _uid, daten, rid, _bereich = u.lokal.aenderungen[-1]
    assert daten["summary"] == "E-Auto Alex 60%" and daten["dtstart"] == ortszeit(2026, 12, 4, 7) and rid is None
    antwort = await u.dienst("fahrt_loeschen", uid=t["uid"])
    assert antwort["ok"] and antwort["papierkorb_id"] and u.lokal.termine_liste == []
    zurueck = await u.dienst("fahrt_wiederherstellen", id=antwort["papierkorb_id"])
    assert zurueck["ok"] and zurueck["text"] == "Wieder da: E-Auto Alex 60% am Fr 04.12. 07:00"
    (neu,) = u.lokal.termine_liste
    assert neu["summary"] == "E-Auto Alex 60%" and neu["dtstart"] == ortszeit(2026, 12, 4, 7)


async def test_kalender_ohne_bearbeiten(umgebung_bauen: Any) -> None:
    from conftest import OPTIONEN  # noqa: PLC0415

    u = await umgebung_bauen(optionen=dict(OPTIONEN, kalender=NUR_LESEN))
    antwort = await u.dienst("fahrt_speichern", uid="x", datum="2026-12-03")
    assert antwort["ok"] is False and "lässt sich hier nicht bearbeiten" in antwort["fehler"]


async def test_zuletzt_genutzt(umgebung_bauen: Any) -> None:
    u = await umgebung_bauen()
    for nr in range(14):
        ha_attrappe.UHR.stellen(ortszeit(2026, 11, 24, 9) + timedelta(minutes=nr))
        await u.dienst("fahrt_speichern", person="Kim", datum="2026-12-03", zeit="18:00", ort=f"Ort {nr % 13}")
    zuletzt = u.zustand(FAVORITEN).attributes["zuletzt"]
    assert len(zuletzt) == 12 and zuletzt[0]["ort"] == "Ort 0" and zuletzt[1]["ort"] == "Ort 12"
    assert KALENDER  # (genutzt, damit der Import bleibt)
