"""Gemeinsame Hilfen: Attrappen laden, Home Assistant mit einem nachgebauten Google-Kalender und einem lokalen Kalender.

Alle Namen, Orte und Kalender sind erfunden. Der Google-Nachbau verhält sich in den Punkten wie Google, auf die es
ankommt: Serientermine haben Kennungen „<Serie>_<Zeit>“, einzeln geänderte und übersprungene Termine sind eigene
Einträge, und ändert sich Regel oder Uhrzeit einer Serie, verschwinden diese Ausnahmen.
"""

from __future__ import annotations

import asyncio
import copy
import inspect
import json
import os
import sys
import time
import types
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from dateutil.rrule import rrulestr

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import ha_attrappe

ha_attrappe.installieren()
os.environ["TZ"] = "Europe/Berlin"
time.tzset()

Z = ha_attrappe.ZEITZONE
KALENDER = "calendar.fahrten"
LOKAL = "calendar.lokal"
NUR_LESEN = "calendar.feiertage"
ALEX = "person.alex"
KIM = "person.kim"

# ---------------------------------------------------------------- gcal_sync.model.Event (nur was gebraucht wird)

_ALIAS = {"ical_uuid": "iCalUID", "recurring_event_id": "recurringEventId", "original_start_time": "originalStartTime"}
_ZEIT_ALIAS = {"date_time": "dateTime", "timezone": "timeZone"}


class GcalEvent:
    def __init__(self, **daten: Any) -> None:
        self.daten = copy.deepcopy(daten)

    def model_dump_json(self, exclude_unset: bool = False, by_alias: bool = False) -> str:
        aus: dict[str, Any] = {}
        for k, wert in self.daten.items():
            if isinstance(wert, dict) and k in ("start", "end", "original_start_time"):
                aus[_ALIAS.get(k, k)] = {_ZEIT_ALIAS.get(a, a): b for a, b in wert.items()}
            else:
                aus[_ALIAS.get(k, k)] = wert
        return json.dumps(aus)


_gcal = types.ModuleType("gcal_sync")
_gcal.__path__ = []  # type: ignore[attr-defined]
_gcal_model = types.ModuleType("gcal_sync.model")
_gcal_model.Event = GcalEvent  # type: ignore[attr-defined]
sys.modules["gcal_sync"] = _gcal
sys.modules["gcal_sync.model"] = _gcal_model


# ---------------------------------------------------------------- Kalender-Nachbauten


@dataclass
class Termin:
    """So liefert Home Assistant Termine (CalendarEvent)."""

    uid: str
    summary: str
    start: date | datetime
    end: date | datetime
    description: str | None = None
    location: str | None = None
    recurrence_id: str | None = None
    rrule: str | None = None


def _zeit_speicher(wert: date | datetime) -> dict[str, Any]:
    if isinstance(wert, datetime):
        return {"date": None, "date_time": wert.astimezone(Z).isoformat(), "timezone": "Europe/Berlin"}
    return {"date": wert.isoformat(), "date_time": None, "timezone": None}


def _zeit_lesen(wert: dict[str, Any]) -> date | datetime:
    if wert.get("date_time"):
        return datetime.fromisoformat(wert["date_time"]).astimezone(Z)
    return date.fromisoformat(wert["date"])


def _zeit_google(wert: dict[str, Any]) -> dict[str, Any]:
    """Zeitangabe aus einem PATCH (Google-Schreibweise) in die Speicher-Schreibweise."""
    if wert.get("dateTime"):
        dt = datetime.fromisoformat(wert["dateTime"])
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=Z)
        return {"date": None, "date_time": dt.astimezone(Z).isoformat(), "timezone": wert.get("timeZone")}
    return {"date": wert["date"], "date_time": None, "timezone": None}


def _teil(start: date | datetime) -> str:
    if isinstance(start, datetime):
        return start.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
    return start.strftime("%Y%m%d")


class GoogleSpeicher:
    """Termin-Speicher wie in gcal_sync ab 8.0 (Rohdaten je Kennung)."""

    def __init__(self, kal: GoogleKalender) -> None:
        self._kal = kal

    async def _lookup_events_data(self) -> dict[str, Any]:
        return copy.deepcopy(self._kal.daten)


class AlterGoogleSpeicher:
    """Termin-Speicher nur mit _lookup_ical_uuid (Rückfall)."""

    def __init__(self, kal: GoogleKalender) -> None:
        self._kal = kal

    async def _lookup_ical_uuid(self, uid: str) -> GcalEvent | None:
        for d in self._kal.daten.values():
            if d["ical_uuid"] == uid and not d["recurring_event_id"] and d["status"] != "cancelled":
                return GcalEvent(**d)
        return None


class GoogleApi:
    def __init__(self, kal: GoogleKalender) -> None:
        self._kal = kal
        self.aufrufe: list[tuple[str, dict[str, Any]]] = []

    async def async_patch_event(self, calendar_id: str, event_id: str, body: dict[str, Any]) -> None:
        assert calendar_id == self._kal.calendar_id
        self.aufrufe.append((event_id, copy.deepcopy(body)))
        self._kal.patch(event_id, body)


class Koordinator:
    def __init__(self, kal: GoogleKalender, alt: bool) -> None:
        speicher = AlterGoogleSpeicher(kal) if alt else GoogleSpeicher(kal)
        self.sync = types.SimpleNamespace(api=GoogleApi(kal), store_service=speicher)
        self.auffrischungen = 0

    async def async_refresh(self) -> None:
        self.auffrischungen += 1


class GoogleKalender:
    """Nachbau eines Google-Kalenders, wie ihn die Google-Integration von Home Assistant zeigt."""

    supported_features = 3

    def __init__(self, entity_id: str = KALENDER, alte_bibliothek: bool = False) -> None:
        self.entity_id = entity_id
        self.calendar_id = "fahrten@group.example"
        self.alte_bibliothek = alte_bibliothek
        self.daten: dict[str, dict[str, Any]] = {}
        self.coordinator = Koordinator(self, alte_bibliothek)
        self._nr = 0

    # ---- Bauen und Ansehen (für die Tests)

    def neu(self, summary: str, start: date | datetime, dauer: timedelta, rrule: str = "", **mehr: Any) -> str:
        self._nr += 1
        eid = f"ev{self._nr:03d}"
        self.daten[eid] = {
            "id": eid,
            "ical_uuid": f"{eid}@google.example",
            "summary": summary,
            "description": mehr.get("description"),
            "location": mehr.get("location"),
            "start": _zeit_speicher(start),
            "end": _zeit_speicher(start + dauer),
            "recurrence": [f"RRULE:{rrule}"] if rrule else [],
            "recurring_event_id": None,
            "original_start_time": None,
            "status": "confirmed",
        }
        return eid

    def termine(self, von: datetime, bis: datetime) -> list[Termin]:
        aus: list[Termin] = []
        for d in self.daten.values():
            if d["status"] == "cancelled" or d["recurring_event_id"]:
                continue
            start = _zeit_lesen(d["start"])
            ende = _zeit_lesen(d["end"])
            if not d["recurrence"]:
                if _ueberlappt(start, ende, von, bis):
                    aus.append(self._termin(d, None, None))
                continue
            regel = d["recurrence"][0].removeprefix("RRULE:")
            dauer = ende - start
            beginn = start if isinstance(start, datetime) else datetime.combine(start, datetime.min.time())
            for vorkommen in rrulestr(regel, dtstart=beginn):
                s: date | datetime = vorkommen if isinstance(start, datetime) else vorkommen.date()
                e = s + dauer
                if _vergleich(s) >= _vergleich(bis):
                    break
                if not _ueberlappt(s, e, von, bis):
                    continue
                kennung = f"{d['id']}_{_teil(s)}"
                ausnahme = self.daten.get(kennung)
                if ausnahme is not None:
                    if ausnahme["status"] != "cancelled":
                        aus.append(self._termin(ausnahme, kennung, None))
                    continue
                inst = dict(d, start=_zeit_speicher(s), end=_zeit_speicher(e))
                aus.append(self._termin(inst, kennung, regel))
        return sorted(aus, key=lambda t: _vergleich(t.start))

    def _termin(self, d: dict[str, Any], rid: str | None, regel: str | None) -> Termin:
        return Termin(
            uid=d["ical_uuid"],
            summary=d["summary"],
            start=_zeit_lesen(d["start"]),
            end=_zeit_lesen(d["end"]),
            description=d.get("description"),
            location=d.get("location"),
            recurrence_id=rid,
            rrule=regel,
        )

    def haupt(self, uid: str) -> dict[str, Any] | None:
        for d in self.daten.values():
            if d["ical_uuid"] == uid and not d["recurring_event_id"] and d["status"] != "cancelled":
                return d
        return None

    # ---- Google-Verhalten

    def _ausnahmen_weg(self, master_id: str) -> None:
        for eid in [k for k, d in self.daten.items() if d["recurring_event_id"] == master_id]:
            del self.daten[eid]

    def patch(self, event_id: str, body: dict[str, Any]) -> None:
        d = self.daten.get(event_id)
        if d is None:
            master_id, _, teil = event_id.rpartition("_")
            m = self.daten.get(master_id)
            if m is None or not m["recurrence"]:
                raise ValueError(f"Not Found: {event_id}")
            inst = next((t for t in self.termine_alle(m) if _teil(t[0]) == teil), None)
            if inst is None:
                raise ValueError(f"Not Found: {event_id}")
            d = dict(copy.deepcopy(m), id=event_id, recurrence=[], recurring_event_id=master_id)
            d["original_start_time"] = _zeit_speicher(inst[0])
            d["start"], d["end"] = _zeit_speicher(inst[0]), _zeit_speicher(inst[1])
            self.daten[event_id] = d
        serie_neu = (
            not d["recurring_event_id"]
            and d["recurrence"]
            and ("recurrence" in body or "start" in body or "end" in body)
        )
        for k, v in body.items():
            if k in ("start", "end"):
                d[k] = _zeit_google(v)
            elif k == "recurrence":
                d["recurrence"] = list(v)
            else:
                d[k] = v
        if serie_neu:
            self._ausnahmen_weg(d["id"])

    def termine_alle(self, m: dict[str, Any]) -> list[tuple[date | datetime, date | datetime]]:
        start, ende = _zeit_lesen(m["start"]), _zeit_lesen(m["end"])
        regel = m["recurrence"][0].removeprefix("RRULE:")
        beginn = start if isinstance(start, datetime) else datetime.combine(start, datetime.min.time())
        aus = []
        for nr, vorkommen in enumerate(rrulestr(regel, dtstart=beginn)):
            if nr > 800:
                break
            s = vorkommen if isinstance(start, datetime) else vorkommen.date()
            aus.append((s, s + (ende - start)))
        return aus

    # ---- Schnittstelle der Kalender-Entität

    async def async_get_events(self, hass: Any, von: datetime, bis: datetime) -> list[Termin]:
        await asyncio.sleep(0)
        return self.termine(von, bis)

    async def async_create_event(self, **kw: Any) -> None:
        await asyncio.sleep(0)
        start, ende = kw["dtstart"], kw["dtend"]
        if isinstance(start, datetime):
            assert start.tzinfo is not None, "Google bekommt Zeiten mit Zeitzone"
        self.neu(
            kw["summary"],
            start,
            ende - start,
            kw.get("rrule", ""),
            description=kw.get("description"),
            location=kw.get("location"),
        )
        await self.coordinator.async_refresh()

    async def async_delete_event(
        self, uid: str, recurrence_id: str | None = None, recurrence_range: str | None = None
    ) -> None:
        await asyncio.sleep(0)
        m = self.haupt(uid)
        if m is None:
            raise ValueError(f"Event does not exist: {uid}")
        if not recurrence_id:
            m["status"] = "cancelled"
        elif recurrence_range == "THISANDFUTURE":
            teil = recurrence_id.rpartition("_")[2]
            alle = self.termine_alle(m)
            if alle and _teil(alle[0][0]) == teil:
                m["status"] = "cancelled"
            else:
                inst = next(t for t in alle if _teil(t[0]) == teil)
                bis = inst[0] - timedelta(days=1)
                if isinstance(bis, datetime):
                    until = bis.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
                else:
                    until = bis.strftime("%Y%m%d")
                regel = ";".join(
                    t
                    for t in m["recurrence"][0].removeprefix("RRULE:").split(";")
                    if not t.startswith(("UNTIL=", "COUNT="))
                )
                self.patch(m["id"], {"recurrence": [f"RRULE:{regel};UNTIL={until}"]})
        else:
            self.patch(recurrence_id, {"status": "cancelled"})
        await self.coordinator.async_refresh()


def _vergleich(wert: date | datetime) -> datetime:
    if isinstance(wert, datetime):
        return wert if wert.tzinfo else wert.replace(tzinfo=Z)
    return datetime.combine(wert, datetime.min.time(), tzinfo=Z)


def _ueberlappt(s: date | datetime, e: date | datetime, von: datetime, bis: datetime) -> bool:
    return _vergleich(s) < _vergleich(bis) and _vergleich(e) > _vergleich(von)


class LokalerKalender:
    """Einfacher Kalender mit Anlegen, Löschen und Ändern (wie der lokale Kalender von Home Assistant)."""

    supported_features = 7

    def __init__(self, entity_id: str = LOKAL) -> None:
        self.entity_id = entity_id
        self.termine_liste: list[dict[str, Any]] = []
        self.aenderungen: list[tuple[str, dict[str, Any], str | None, str | None]] = []
        self.auffrischungen = 0
        self._nr = 0

    async def async_create_event(self, **kw: Any) -> None:
        self._nr += 1
        self.termine_liste.append({"uid": f"lokal{self._nr}", **kw})

    async def async_delete_event(
        self, uid: str, recurrence_id: str | None = None, recurrence_range: str | None = None
    ) -> None:
        self.termine_liste = [t for t in self.termine_liste if t["uid"] != uid]

    async def async_update_event(
        self, uid: str, event: dict[str, Any], recurrence_id: str | None = None, recurrence_range: str | None = None
    ) -> None:
        self.aenderungen.append((uid, dict(event), recurrence_id, recurrence_range))
        for t in self.termine_liste:
            if t["uid"] == uid:
                t.update(event)

    async def async_get_events(self, hass: Any, von: datetime, bis: datetime) -> list[Termin]:
        aus = []
        for t in self.termine_liste:
            if _ueberlappt(t["dtstart"], t["dtend"], von, bis):
                aus.append(
                    Termin(
                        uid=t["uid"],
                        summary=t["summary"],
                        start=t["dtstart"],
                        end=t["dtend"],
                        description=t.get("description"),
                        location=t.get("location"),
                        recurrence_id=None,
                        rrule=t.get("rrule"),
                    )
                )
        return aus

    async def async_update_ha_state(self, force_refresh: bool = False) -> None:
        self.auffrischungen += 1


class NurLesenKalender(LokalerKalender):
    supported_features = 0


class Kalenderkomponente:
    def __init__(self) -> None:
        self.entitaeten: dict[str, Any] = {}

    def get_entity(self, entity_id: str) -> Any:
        return self.entitaeten.get(entity_id)


# ---------------------------------------------------------------- Pytest-Rahmen


@pytest.hookimpl(tryfirst=True)
def pytest_pyfunc_call(pyfuncitem: pytest.Function) -> bool | None:
    """async-Tests ohne Zusatzpaket: jeweils in einer eigenen Ereignisschleife ausführen."""
    if inspect.iscoroutinefunction(pyfuncitem.obj):
        argumente = {name: pyfuncitem.funcargs[name] for name in pyfuncitem._fixtureinfo.argnames}
        asyncio.run(pyfuncitem.obj(**argumente))
        return True
    return None


def ortszeit(jahr: int, monat: int, tag: int, stunde: int = 0, minute: int = 0) -> datetime:
    return datetime(jahr, monat, tag, stunde, minute, tzinfo=Z)


@pytest.fixture(autouse=True)
def _zuruecksetzen() -> None:
    ha_attrappe.UHR.stellen(ortszeit(2026, 11, 24, 9))  # Dienstag


OPTIONEN = {
    "kalender": KALENDER,
    "personen": ["Alex", "Kim"],
    "fahrzeuge_laden": ["E-Auto"],
    "fahrzeuge_ohne": ["Benziner"],
    "ereignis": "fahrtenkalender_geaendert",
    "papierkorb_tage": 10,
}


class Umgebung:
    """Home Assistant mit Kalendern und eingerichteter Integration."""

    def __init__(self, hass: ha_attrappe.FakeHass, entry: ha_attrappe.ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self.google: GoogleKalender = hass.data["calendar"].entitaeten[KALENDER]
        self.lokal: LokalerKalender = hass.data["calendar"].entitaeten[LOKAL]

    @property
    def kern(self) -> Any:
        return self.entry.runtime_data

    async def dienst(self, dienst: str, /, **daten: Any) -> dict[str, Any]:
        return await self.hass.services.async_call(
            "fahrtenkalender", dienst, daten, blocking=True, return_response=True
        )

    def zustand(self, entity_id: str) -> Any:
        return self.hass.states.get(entity_id)

    def ereignisse(self) -> list[tuple[str, dict[str, Any]]]:
        return list(self.hass.bus.ereignisse)


def hass_bauen(tmp_path: Path, alte_bibliothek: bool = False) -> ha_attrappe.FakeHass:
    hass = ha_attrappe.FakeHass(str(tmp_path))
    hass.config.time_zone = "Europe/Berlin"
    komponente = Kalenderkomponente()
    komponente.entitaeten[KALENDER] = GoogleKalender(alte_bibliothek=alte_bibliothek)
    komponente.entitaeten[LOKAL] = LokalerKalender()
    komponente.entitaeten[NUR_LESEN] = NurLesenKalender(NUR_LESEN)
    hass.data["calendar"] = komponente
    for eid in (KALENDER, LOKAL, NUR_LESEN):
        hass.states.setzen(eid, "off", {"friendly_name": eid.split(".")[1].title()})
    hass.states.setzen(ALEX, "home", {"friendly_name": "Alex Beispiel"})
    hass.states.setzen(KIM, "not_home", {"friendly_name": "Kim"})
    return hass


async def einrichten(
    tmp_path: Path, optionen: dict[str, Any] | None = None, alte_bibliothek: bool = False, gespeichert: Any = None
) -> Umgebung:
    from custom_components import fahrtenkalender  # noqa: PLC0415

    hass = hass_bauen(tmp_path, alte_bibliothek)
    if gespeichert is not None:
        hass.gespeichert["fahrtenkalender.eintrag1"] = gespeichert
    entry = ha_attrappe.ConfigEntry(hass, dict(optionen or OPTIONEN))
    hass.config_entries.liste.append(entry)
    assert await fahrtenkalender.async_setup(hass, {})
    assert await fahrtenkalender.async_setup_entry(hass, entry)
    entry.state = ha_attrappe.ConfigEntryState.LOADED
    await hass.ruhe()
    return Umgebung(hass, entry)


@pytest.fixture
def umgebung_bauen(tmp_path: Path) -> Any:
    async def bauen(**kwargs: Any) -> Umgebung:
        return await einrichten(tmp_path, **kwargs)

    return bauen
