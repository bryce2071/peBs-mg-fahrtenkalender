"""Reine Hilfen ohne Home Assistant: Wiederholungsregeln, Titel, Zeiten, Papierkorb-Einträge.

Die Regeln sind Wiederholungsregeln nach RFC 5545 (RRULE ohne „RRULE:“), so wie Google und der lokale Kalender
von Home Assistant sie verwenden.
"""

from __future__ import annotations

import re
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from typing import Any

KURZ = {"MO": "Mo", "TU": "Di", "WE": "Mi", "TH": "Do", "FR": "Fr", "SA": "Sa", "SU": "So"}
CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]
WERKTAGE = ["FR", "MO", "TH", "TU", "WE"]
FREQS = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]
WT_KURZ = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
_NAMEN = {
    "DAILY": ("täglich", "Tage"),
    "WEEKLY": ("wöchentlich", "Wochen"),
    "MONTHLY": ("monatlich", "Monate"),
    "YEARLY": ("jährlich", "Jahre"),
}


def ja(wert: Any) -> bool:
    return str(wert).strip().lower() in ("true", "1", "on", "ja", "yes")


def zahl(wert: Any, standard: int) -> int:
    try:
        return int(float(wert))
    except (TypeError, ValueError):
        return standard


def sauber(text: Any, laenge: int) -> str:
    """Leerraum zusammenfassen und kürzen."""
    return " ".join(str(text or "").split())[:laenge]


def regel_teile(rrule: Any) -> dict[str, str]:
    teile: dict[str, str] = {}
    for teil in str(rrule or "").replace("RRULE:", "").split(";"):
        if "=" in teil:
            schluessel, wert = teil.split("=", 1)
            teile[schluessel.strip().upper()] = wert.strip().upper()
    return teile


def regel_text(rrule: Any) -> str:
    """Regel als kurzer deutscher Text, z. B. „alle 2 Wochen Sa, bis 31.01.2027“."""
    if not rrule:
        return ""
    teile = regel_teile(rrule)
    freq = teile.get("FREQ", "")
    try:
        n = int(teile.get("INTERVAL", "1") or 1)
    except ValueError:
        n = 1
    namen = _NAMEN.get(freq, (freq.lower(), ""))
    tage_roh = [d for d in teile.get("BYDAY", "").split(",") if d]
    if freq in ("WEEKLY", "DAILY") and n == 1 and sorted(tage_roh) == WERKTAGE:
        txt = "werktags"
    elif freq == "DAILY" and tage_roh and all(d in CODES for d in tage_roh):
        # täglich, aber nur an bestimmten Wochentagen: „täglich außer So“ bzw. „täglich Mo, Mi, Fr“
        an = [c for c in CODES if c in tage_roh]
        rest = [c for c in CODES if c not in an]
        txt = namen[0] if n == 1 else f"alle {n} {namen[1]}"
        if rest and len(rest) < len(an):
            txt += " außer " + ", ".join(KURZ[c] for c in rest)
        elif rest:
            txt += " " + ", ".join(KURZ[c] for c in an)
    else:
        txt = namen[0] if n == 1 else f"alle {n} {namen[1]}"
        tage = []
        for d in tage_roh:
            treffer = re.match(r"^([+-]?\d*)([A-Z]{2})$", d)
            if not treffer:
                continue
            nr = treffer.group(1).replace("+", "")
            name = KURZ.get(treffer.group(2), treffer.group(2))
            if nr == "-1":
                name = "letzter " + name
            elif nr:
                name = nr + ". " + name
            tage.append(name)
        if tage:
            txt += " " + ", ".join(tage)
    if "COUNT" in teile:
        txt += ", " + teile["COUNT"] + " Termine"
    if "UNTIL" in teile:
        u = teile["UNTIL"]
        if len(u) >= 8:
            txt += ", bis " + u[6:8] + "." + u[4:6] + "." + u[0:4]
    return txt


def titel_bauen(
    fahrzeug: str, laden: bool, person: str, nicht_laden: bool, ziel: int, zusatz: str, ohne_navi: bool = False
) -> str:
    """Titel nach Konvention, z. B. „E-Auto Alex 80%“, „E-Auto Alex zuhause nur Sonne“, „E-Auto Alex nach Strecke“
    (Ladeziel aus der Strecke, ziel < 0), „E-Auto Alex“ (ohne Angabe, zählt als 100 %) oder „Benziner Alex“
    (Fahrzeug ohne Ladeplanung). ohne_navi hängt „ohne Navi“ an (für diese Fahrt keine automatische Navigation)."""
    teile = [str(fahrzeug or "").strip()]
    if p := str(person or "").strip():
        teile.append(p)
    if laden:
        if nicht_laden:
            teile.append("zuhause nur Sonne")
        elif ziel > 0:
            teile.append(f"{ziel}%")
        elif ziel < 0:
            teile.append("nach Strecke")
    if ohne_navi:
        teile.append("ohne Navi")
    if z := str(zusatz or "").strip():
        teile.append(z)
    return " ".join(t for t in teile if t)


def tage_liste(tage: Any) -> list[str]:
    if tage is None:
        return []
    if isinstance(tage, str):
        tage = tage.split(",")
    gewaehlt = [str(t).strip().upper() for t in tage]
    return [c for c in CODES if c in gewaehlt]


def erster_wochentag(tag: date, tage: list[str]) -> date:
    """Erster markierter Wochentag ab tag (für Serien mit Wochentagen)."""
    if not tage:
        return tag
    for k in range(7):
        kandidat = tag + timedelta(days=k)
        if CODES[kandidat.weekday()] in tage:
            return kandidat
    return tag


def regel_bauen(
    wdh: str,
    intervall: int,
    tage: list[str],
    monatlich: str,
    ende: str,
    bis: Any,
    anzahl: int,
    tag: date,
    ganztag: bool,
    zone: tzinfo,
) -> str:
    """Regel (ohne „RRULE:“) aus den Formularwerten; tag = Datum der ersten Fahrt."""
    if wdh not in FREQS:
        return ""
    teile = ["FREQ=" + wdh]
    if intervall > 1:
        teile.append(f"INTERVAL={intervall}")
    if wdh == "WEEKLY":
        teile.append("BYDAY=" + ",".join(tage or [CODES[tag.weekday()]]))
    elif wdh == "DAILY" and tage and len(tage) < 7:
        # täglich, aber nur an den angehakten Wochentagen (z. B. Mo–Fr)
        teile.append("BYDAY=" + ",".join(tage))
    elif wdh == "MONTHLY" and monatlich == "wochentag":
        n = (tag.day - 1) // 7 + 1
        teile.append("BYDAY=" + ("-1" if n == 5 else str(n)) + CODES[tag.weekday()])
    if ende == "datum":
        try:
            b = date.fromisoformat(str(bis)[:10])
        except ValueError as err:
            raise ValueError("Bitte ein Enddatum für die Serie angeben") from err
        if b < tag:
            raise ValueError(f"Das Serienende ({b:%d.%m.%Y}) liegt vor der ersten Fahrt ({tag:%d.%m.%Y})")
        if ganztag:
            teile.append("UNTIL=" + b.strftime("%Y%m%d"))
        else:
            u = datetime(b.year, b.month, b.day, 23, 59, 59, tzinfo=zone).astimezone(UTC)
            teile.append("UNTIL=" + u.strftime("%Y%m%dT%H%M%SZ"))
    elif ende == "anzahl":
        teile.append(f"COUNT={max(1, anzahl)}")
    return ";".join(teile)


def uhrzeit(zeit: Any) -> time:
    try:
        hh, mm = str(zeit).strip()[:5].split(":")
        return time(int(hh), int(mm))
    except (ValueError, TypeError) as err:
        raise ValueError("Bitte eine gültige Uhrzeit angeben") from err


def gleiche_zeit(mj: dict[str, Any], ganztag: bool, uhr: time, dauer: int) -> bool:
    """Hat die Serie (Google-Daten) schon diese Uhrzeit und Dauer bzw. ist sie schon ganztägig?"""
    ms = mj.get("start") or {}
    me = mj.get("end") or {}
    if ganztag:
        return bool(ms.get("date")) and not ms.get("dateTime")
    if not ms.get("dateTime") or not me.get("dateTime"):
        return False
    s = datetime.fromisoformat(ms["dateTime"])
    e = datetime.fromisoformat(me["dateTime"])
    return s.strftime("%H:%M") == uhr.strftime("%H:%M") and int((e - s).total_seconds() // 60) == dauer


def rid_teil(rid: Any) -> str:
    """Zeit-Teil einer Termin-Kennung „<Serie>_20270114T170000Z“ bzw. „<Serie>_20270114“."""
    return str(rid or "").rsplit("_", 1)[-1]


def rid_zeit(rid: Any, zone: tzinfo) -> datetime | None:
    teil = rid_teil(rid)
    try:
        if len(teil) == 8 and teil.isdigit():
            return datetime.strptime(teil, "%Y%m%d").replace(tzinfo=zone)
        if len(teil) == 16 and teil.endswith("Z"):
            return datetime.strptime(teil, "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
    except ValueError:
        return None
    return None


def ev_daten(e: Any) -> dict[str, Any]:
    """Termin (CalendarEvent von Home Assistant) als einfache Daten."""
    ganz = not isinstance(e.start, datetime)
    return {
        "summary": str(e.summary or ""),
        "description": str(e.description or ""),
        "location": str(e.location or ""),
        "start": e.start.isoformat(),
        "end": e.end.isoformat(),
        "ganztag": ganz,
    }


def ortszeit(iso: Any, zone: tzinfo) -> tuple[str, str]:
    """(Datum, Uhrzeit) in Ortszeit aus einem ISO-Text; ganztägig: Uhrzeit leer."""
    s = str(iso or "")
    if len(s) <= 10:
        return s[:10], ""
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if dt.tzinfo is not None:
        dt = dt.astimezone(zone)
    return dt.strftime("%Y-%m-%d"), dt.strftime("%H:%M")


def google_zeit(wert: Any, ganz: bool, zone_name: str) -> dict[str, Any]:
    if ganz:
        return {"date": str(wert)[:10], "dateTime": None, "timeZone": None}
    return {"dateTime": str(wert), "timeZone": zone_name, "date": None}


def master_daten(m: dict[str, Any]) -> dict[str, Any]:
    """Gesicherter Google-Termin (start/end/recurrence) in einfache Daten zum Neuanlegen."""
    ms = m.get("start") or {}
    me = m.get("end") or {}
    rec = m.get("recurrence") or []
    rrule = str(rec[0]).replace("RRULE:", "") if rec and str(rec[0]).startswith("RRULE:") else ""
    return {
        "summary": m.get("summary") or "",
        "description": m.get("description") or "",
        "location": m.get("location") or "",
        "start": ms.get("dateTime") or ms.get("date") or "",
        "end": me.get("dateTime") or me.get("date") or "",
        "ganztag": not ms.get("dateTime"),
        "rrule": rrule,
    }


def wann_text(e: dict[str, Any]) -> str:
    """„Do 14.01. 18:00“ für Meldungen."""
    d = str(e.get("datum") or "")
    if len(d) < 10:
        return ""
    tag = date.fromisoformat(d[:10])
    t = WT_KURZ[tag.weekday()] + " " + tag.strftime("%d.%m.")
    if e.get("zeit"):
        t += " " + str(e.get("zeit"))
    return t


def pk_kurz(eintrag: dict[str, Any], felder: tuple[str, ...]) -> dict[str, Any]:
    """Was die Karte in der Liste „Gelöscht“ zeigt."""
    return {k: eintrag.get(k) for k in felder}


def abgelaufen(eintrag: dict[str, Any], jetzt: datetime) -> bool:
    try:
        return datetime.fromisoformat(str(eintrag.get("bis"))) <= jetzt
    except (TypeError, ValueError):
        return True


def eintragen(liste: list[dict[str, str]], name: str, ort: str, alt: str = "") -> list[dict[str, str]]:
    """Favorit eintragen: gleicher Name, gleiche Adresse oder der alte Name (Umbenennen) ersetzt den Eintrag an seiner
    Stelle."""
    n, o, a = name.lower(), ort.lower(), alt.lower()
    neu: list[dict[str, str]] = []
    ersetzt = False
    for x in liste:
        if x["name"].lower() == n or x["ort"].lower() == o or (a and x["name"].lower() == a):
            if not ersetzt:
                neu.append({"name": name, "ort": ort})
                ersetzt = True
            continue
        neu.append(x)
    if not ersetzt:
        neu.append({"name": name, "ort": ort})
    return neu


def ort_norm(ort: Any) -> str:
    return " ".join(str(ort or "").split()).lower()
