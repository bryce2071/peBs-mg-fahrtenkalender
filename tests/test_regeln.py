"""Reine Hilfen: Regeln, Titel, Zeiten, Favoriten."""

from __future__ import annotations

from datetime import date, datetime, time

import pytest
from conftest import Z

from custom_components.fahrtenkalender import regeln


@pytest.mark.parametrize(
    ("rrule", "text"),
    [
        ("", ""),
        ("FREQ=WEEKLY;BYDAY=TH", "wöchentlich Do"),
        ("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SA;UNTIL=20270131", "alle 2 Wochen Sa, bis 31.01.2027"),
        ("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "werktags"),
        ("FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR,SA", "täglich außer So"),
        ("FREQ=DAILY;BYDAY=MO,WE,FR", "täglich Mo, Mi, Fr"),
        ("FREQ=MONTHLY;BYDAY=2SA", "monatlich 2. Sa"),
        ("FREQ=MONTHLY;BYDAY=-1FR;COUNT=5", "monatlich letzter Fr, 5 Termine"),
        ("FREQ=YEARLY", "jährlich"),
        ("FREQ=DAILY;INTERVAL=3;UNTIL=20270105T225959Z", "alle 3 Tage, bis 05.01.2027"),
    ],
)
def test_regel_text(rrule: str, text: str) -> None:
    assert regeln.regel_text(rrule) == text


@pytest.mark.parametrize(
    ("laden", "person", "nicht_laden", "ziel", "zusatz", "titel"),
    [
        (True, "Alex", False, 80, "", "E-Auto Alex 80%"),
        (True, "Alex", True, 80, "", "E-Auto Alex zuhause nur Sonne"),
        (True, "Kim", False, -1, "", "E-Auto Kim nach Strecke"),
        (True, "Kim", False, 0, "", "E-Auto Kim"),
        (True, "Kim", False, 100, "mit Hänger", "E-Auto Kim 100% mit Hänger"),
        (False, "Alex", True, 80, "", "Benziner Alex"),
        (False, "", False, 0, " Ausflug ", "Benziner Ausflug"),
    ],
)
def test_titel(laden: bool, person: str, nicht_laden: bool, ziel: int, zusatz: str, titel: str) -> None:
    fahrzeug = "E-Auto" if laden else "Benziner"
    assert regeln.titel_bauen(fahrzeug, laden, person, nicht_laden, ziel, zusatz) == titel


def test_titel_ohne_navi() -> None:
    assert regeln.titel_bauen("E-Auto", True, "Alex", False, 80, "", True) == "E-Auto Alex 80% ohne Navi"
    assert regeln.titel_bauen("E-Auto", True, "Kim", True, 0, "Elternabend", True) == (
        "E-Auto Kim zuhause nur Sonne ohne Navi Elternabend"
    )
    assert regeln.titel_bauen("Benziner", False, "Kim", False, 0, "", True) == "Benziner Kim ohne Navi"


def test_regel_bauen() -> None:
    tag = date(2026, 12, 3)  # Donnerstag
    assert regeln.regel_bauen("WEEKLY", 1, [], "tag", "nie", "", 10, tag, False, Z) == "FREQ=WEEKLY;BYDAY=TH"
    assert regeln.regel_bauen("DAILY", 1, regeln.CODES[:5], "tag", "anzahl", "", 0, tag, False, Z) == (
        "FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;COUNT=1"
    )
    assert regeln.regel_bauen("DAILY", 2, list(regeln.CODES), "tag", "nie", "", 10, tag, False, Z) == (
        "FREQ=DAILY;INTERVAL=2"
    )
    assert regeln.regel_bauen("MONTHLY", 1, [], "wochentag", "nie", "", 10, date(2026, 12, 31), False, Z) == (
        "FREQ=MONTHLY;BYDAY=-1TH"
    )
    # Ende am Datum: ganztägig als Datum, sonst 23:59:59 Ortszeit in UTC
    assert regeln.regel_bauen("WEEKLY", 1, ["TH"], "tag", "datum", "2027-01-28", 10, tag, True, Z).endswith(
        "UNTIL=20270128"
    )
    assert regeln.regel_bauen("WEEKLY", 1, ["TH"], "tag", "datum", "2027-07-01", 10, tag, False, Z).endswith(
        "UNTIL=20270701T215959Z"
    )
    assert regeln.regel_bauen("", 1, [], "tag", "nie", "", 10, tag, False, Z) == ""
    with pytest.raises(ValueError, match="liegt vor der ersten Fahrt"):
        regeln.regel_bauen("WEEKLY", 1, [], "tag", "datum", "2026-12-01", 10, tag, False, Z)
    with pytest.raises(ValueError, match="Enddatum"):
        regeln.regel_bauen("WEEKLY", 1, [], "tag", "datum", "", 10, tag, False, Z)


def test_kleinkram() -> None:
    assert regeln.tage_liste("fr, mo") == ["MO", "FR"]
    assert regeln.tage_liste(None) == []
    assert regeln.erster_wochentag(date(2026, 11, 28), ["MO", "WE"]) == date(2026, 11, 30)
    assert regeln.uhrzeit("7:05") == time(7, 5)
    with pytest.raises(ValueError, match="Uhrzeit"):
        regeln.uhrzeit("später")
    assert regeln.ja("on") and regeln.ja(True) and not regeln.ja("nein")
    assert regeln.zahl("12.7", 0) == 12 and regeln.zahl(None, 5) == 5
    assert regeln.rid_teil("abc_20270114T170000Z") == "20270114T170000Z"
    assert regeln.rid_zeit("abc_20270114", Z) == datetime(2027, 1, 14, tzinfo=Z)
    assert regeln.rid_zeit("abc_kaputt", Z) is None
    assert regeln.ortszeit("2027-01-14T17:00:00Z", Z) == ("2027-01-14", "18:00")
    assert regeln.ortszeit("2027-01-14", Z) == ("2027-01-14", "")
    assert regeln.wann_text({"datum": "2027-01-14", "zeit": "18:00"}) == "Do 14.01. 18:00"
    assert regeln.sauber("  a   b ", 3) == "a b"


def test_gleiche_zeit() -> None:
    mj = {"start": {"dateTime": "2026-12-03T07:30:00+01:00"}, "end": {"dateTime": "2026-12-03T09:30:00+01:00"}}
    assert regeln.gleiche_zeit(mj, False, time(7, 30), 120)
    assert not regeln.gleiche_zeit(mj, False, time(7, 45), 120)
    assert not regeln.gleiche_zeit(mj, True, time(0, 0), 120)
    assert regeln.gleiche_zeit({"start": {"date": "2026-12-03"}}, True, time(0, 0), 120)


def test_favoriten_eintragen() -> None:
    liste = [{"name": "Oma", "ort": "Hauptstraße 1, Beispielstadt"}, {"name": "Sport", "ort": "Halle 2"}]
    # gleicher Name ersetzt an seiner Stelle
    assert regeln.eintragen(liste, "oma", "Neue Straße 5")[0] == {"name": "oma", "ort": "Neue Straße 5"}
    # gleiche Adresse ersetzt
    assert regeln.eintragen(liste, "Turnen", "halle 2")[1] == {"name": "Turnen", "ort": "halle 2"}
    # umbenennen
    neu = regeln.eintragen(liste, "Großmutter", "Hauptstraße 1, Beispielstadt", "Oma")
    assert [x["name"] for x in neu] == ["Großmutter", "Sport"]
    # neu hinten an
    assert regeln.eintragen(liste, "Arbeit", "Werkstraße 3")[-1]["name"] == "Arbeit"


def test_master_daten() -> None:
    m = {
        "summary": "E-Auto Alex",
        "start": {"date": None, "dateTime": "2026-12-03T07:30:00+01:00", "timeZone": "Europe/Berlin"},
        "end": {"date": None, "dateTime": "2026-12-03T09:30:00+01:00", "timeZone": "Europe/Berlin"},
        "recurrence": ["RRULE:FREQ=WEEKLY;BYDAY=TH"],
    }
    d = regeln.master_daten(m)
    assert d["rrule"] == "FREQ=WEEKLY;BYDAY=TH" and not d["ganztag"] and d["start"].startswith("2026-12-03T07:30")
