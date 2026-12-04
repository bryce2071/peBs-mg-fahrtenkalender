"""Kern der Integration: Fahrten anlegen, bearbeiten, löschen und wiederherstellen; Favoriten; Papierkorb.

Papierkorb: Vor jedem Löschen merkt sich die Integration, was verschwindet (Termin bzw. Serie samt übersprungenen und
einzeln geänderten Terminen der nächsten 12 Monate). Wiederherstellen bei Google: übersprungenen Serientermin wieder
„bestätigt“, ab einem Termin beendete Serie mit der früheren Regel, gelöschte Serie bzw. Einzeltermin bei Google
zurückholen (sonst aus der Sicherung neu anlegen). Ändert sich die Regel einer Serie, setzt Google einzeln geänderte und
übersprungene Termine zurück – ``_ausnahmen_wieder`` stellt sie danach so ein, wie sie vorher waren (auch beim Löschen
„ab hier“). Andere Kalender: Wiederherstellen durch Neuanlegen aus der Sicherung.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from datetime import date, datetime, time, timedelta, tzinfo
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_time_change
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import kalender
from .const import (
    ANSICHTEN,
    AUFRAEUMEN_MINUTE,
    AUFRAEUMEN_STUNDE,
    DIENST_FAVORIT_LOESCHEN,
    DIENST_FAVORIT_SPEICHERN,
    DIENST_LOESCHEN,
    DIENST_NEU_LADEN,
    DIENST_SPEICHERN,
    DIENST_WIEDERHERSTELLEN,
    DOMAIN,
    FAV_MAX,
    FAV_NAME_MAX,
    FAV_ORT_MAX,
    FAVORITEN,
    OPT_ANSICHT,
    OPT_EREIGNIS,
    OPT_FAHRZEUGE_LADEN,
    OPT_FAHRZEUGE_OHNE,
    OPT_KALENDER,
    OPT_PERSONEN,
    OPT_PK_TAGE,
    OPT_ZEITRAUM,
    PAPIERKORB,
    PK_HORIZONT_TAGE,
    PK_KURZ,
    PK_MAX,
    SIGNAL_AKTUALISIERT,
    SPEICHER_VERSION,
    STANDARD_ANSICHT,
    STANDARD_EREIGNIS,
    STANDARD_FAHRZEUG,
    STANDARD_PK_TAGE,
    STANDARD_ZEITRAUM,
    VERSION,
    ZULETZT_MAX,
)
from .regeln import (
    CODES,
    FREQS,
    abgelaufen,
    eintragen,
    erster_wochentag,
    ev_daten,
    gleiche_zeit,
    google_zeit,
    ja,
    master_daten,
    ort_norm,
    ortszeit,
    pk_kurz,
    regel_bauen,
    regel_text,
    rid_teil,
    rid_zeit,
    sauber,
    tage_liste,
    titel_bauen,
    uhrzeit,
    wann_text,
    zahl,
)

_LOGGER = logging.getLogger(__name__)


class FahrtenKalenderKern:
    """Hält Papierkorb, Favoriten und zuletzt genutzte Fahrziele und führt die Dienste aus."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self._speicher: Store[dict[str, Any]] = Store(hass, SPEICHER_VERSION, f"{DOMAIN}.{entry.entry_id}")
        self.papierkorb: list[dict[str, Any]] = []
        self.favoriten: list[dict[str, str]] = []
        self.zuletzt: list[dict[str, str]] = []
        self.geaendert: str | None = None
        self.entitaeten: dict[str, Any] = {}
        self._sperre = asyncio.Lock()
        self._abmelden: list[Callable[[], None]] = []

    # ------------------------------------------------------------------ Einstellungen

    @property
    def kalender(self) -> str:
        return str(self.entry.options.get(OPT_KALENDER) or "")

    @property
    def personen(self) -> list[str]:
        return [str(p) for p in self.entry.options.get(OPT_PERSONEN) or [] if str(p).strip()]

    @property
    def fahrzeuge(self) -> list[dict[str, Any]]:
        liste = [{"name": str(n), "laden": True} for n in self.entry.options.get(OPT_FAHRZEUGE_LADEN) or []]
        liste += [{"name": str(n), "laden": False} for n in self.entry.options.get(OPT_FAHRZEUGE_OHNE) or []]
        return liste or [{"name": STANDARD_FAHRZEUG, "laden": True}]

    @property
    def ereignis(self) -> str:
        return str(self.entry.options.get(OPT_EREIGNIS) or STANDARD_EREIGNIS)

    @property
    def pk_tage(self) -> int:
        return max(1, zahl(self.entry.options.get(OPT_PK_TAGE), STANDARD_PK_TAGE))

    @property
    def ansicht(self) -> str:
        """Womit sich die Karte öffnet: liste oder monat."""
        wert = str(self.entry.options.get(OPT_ANSICHT) or "")
        return wert if wert in ANSICHTEN else STANDARD_ANSICHT

    @property
    def zeitraum(self) -> int:
        """Zeitraum der Liste beim Öffnen der Karte (Tage)."""
        tage = zahl(self.entry.options.get(OPT_ZEITRAUM), STANDARD_ZEITRAUM)
        return tage if tage > 0 else STANDARD_ZEITRAUM

    @property
    def zone(self) -> tzinfo:
        return dt_util.get_default_time_zone()

    @property
    def zone_name(self) -> str:
        return str(self.hass.config.time_zone)

    def einstellungen(self) -> dict[str, Any]:
        """Was die Karte über die Integration wissen muss."""
        bearbeiten = mit_google = False
        try:
            ent = kalender.entitaet(self.hass, self.kalender)
        except ValueError:
            pass
        else:
            mit_google = kalender.google(ent) is not None
            bearbeiten = mit_google or kalender.kann_aendern(ent)
        entitaeten = {"papierkorb": PAPIERKORB, "favoriten": FAVORITEN}
        for schluessel, entitaet in self.entitaeten.items():
            if getattr(entitaet, "entity_id", None):
                entitaeten[schluessel] = entitaet.entity_id
        return {
            "version": VERSION,
            "kalender": self.kalender,
            "personen": self.personen,
            "fahrzeuge": self.fahrzeuge,
            "papierkorb_tage": self.pk_tage,
            "ansicht": self.ansicht,
            "tage": self.zeitraum,
            "entitaeten": entitaeten,
            "google": mit_google,
            "bearbeiten": bearbeiten,
        }

    def papierkorb_attribute(self) -> dict[str, Any]:
        return {
            "tage": self.pk_tage,
            "liste": [pk_kurz(e, PK_KURZ) for e in self.papierkorb],
            "geaendert": self.geaendert,
        }

    def favoriten_attribute(self) -> dict[str, Any]:
        return {"liste": self._fav_liste(), "zuletzt": [dict(x) for x in self.zuletzt]}

    # ------------------------------------------------------------------ Start, Speicher

    async def async_start(self) -> None:
        daten = await self._speicher.async_load() or {}
        self.papierkorb = [e for e in daten.get("papierkorb") or [] if isinstance(e, dict)]
        self.favoriten = [
            {"name": str(x["name"]), "ort": str(x["ort"])}
            for x in daten.get("favoriten") or []
            if isinstance(x, dict) and x.get("name") and x.get("ort")
        ]
        self.zuletzt = [
            {"ort": str(x["ort"]), "zeit": str(x.get("zeit") or "")}
            for x in daten.get("zuletzt") or []
            if isinstance(x, dict) and x.get("ort")
        ][:ZULETZT_MAX]
        self.geaendert = daten.get("geaendert")
        if self._pk_bereinigen():
            await self._speichern()
        self._abmelden.append(
            async_track_time_change(
                self.hass, self._aufraeumen, hour=AUFRAEUMEN_STUNDE, minute=AUFRAEUMEN_MINUTE, second=0
            )
        )

    async def async_stop(self) -> None:
        while self._abmelden:
            self._abmelden.pop()()

    async def _aufraeumen(self, _jetzt: Any = None) -> None:
        """Gelöschte Fahrten nach Ablauf endgültig vergessen."""
        async with self._sperre:
            if self._pk_bereinigen():
                await self._speichern()

    def _pk_bereinigen(self) -> bool:
        jetzt = dt_util.now()
        vorher = len(self.papierkorb)
        self.papierkorb = [e for e in self.papierkorb if not abgelaufen(e, jetzt)][:PK_MAX]
        return len(self.papierkorb) != vorher

    async def _speichern(self) -> None:
        await self._speicher.async_save(
            {
                "papierkorb": self.papierkorb[:PK_MAX],
                "favoriten": self.favoriten,
                "zuletzt": self.zuletzt,
                "geaendert": self.geaendert,
            }
        )
        async_dispatcher_send(self.hass, SIGNAL_AKTUALISIERT)

    async def _nach_aenderung(self, aktion: str) -> None:
        """Speichern, Karten neu laden lassen und das Ereignis feuern (z. B. für eine Ladeplanung)."""
        self.geaendert = dt_util.now().isoformat(timespec="seconds")
        await self._speichern()
        self.hass.bus.async_fire(self.ereignis, {"aktion": aktion})

    # ------------------------------------------------------------------ Dienste

    async def async_dienst(self, name: str, daten: dict[str, Any]) -> dict[str, Any]:
        aufrufe = {
            DIENST_SPEICHERN: self.async_fahrt_speichern,
            DIENST_LOESCHEN: self.async_fahrt_loeschen,
            DIENST_WIEDERHERSTELLEN: self.async_fahrt_wiederherstellen,
            DIENST_FAVORIT_SPEICHERN: self.async_favorit_speichern,
            DIENST_FAVORIT_LOESCHEN: self.async_favorit_loeschen,
            DIENST_NEU_LADEN: self.async_neu_laden,
        }
        return await aufrufe[name](daten)

    def _kalender_id(self, d: dict[str, Any]) -> str:
        return str(d.get("entity_id") or self.kalender)

    def _fahrzeug(self, wert: Any) -> dict[str, Any]:
        """Fahrzeug zum Namen; leer = das erste. Kurzform erlaubt, wenn eindeutig (z. B. „VW“ für „VW Golf“)."""
        liste = self.fahrzeuge
        w = " ".join(str(wert or "").split()).lower()
        if not w:
            return liste[0]
        for f in liste:
            if f["name"].lower() == w:
                return f
        treffer = [f for f in liste if f["name"].lower().startswith(w + " ")]
        if len(treffer) == 1:
            return treffer[0]
        namen = ", ".join(f["name"] for f in liste)
        raise ValueError(f"Unbekanntes Fahrzeug „{wert}“ – möglich: {namen}")

    def _person(self, wert: Any) -> str:
        p = str(wert or "").strip()
        if p:
            return p
        return self.personen[0] if self.personen else ""

    async def async_fahrt_speichern(self, d: dict[str, Any]) -> dict[str, Any]:
        """Fahrt anlegen (ohne uid) oder ändern; bei Serien bestimmt „umfang“ (einzeln/serie), was sich ändert."""
        async with self._sperre:
            try:
                ganz = ja(d.get("ganztag", False))
                ohne = ja(d.get("nicht_laden", False))
                ohne_navi = ja(d.get("ohne_navi", False))
                z = zahl(d.get("ziel", 0), 0)
                z = -1 if z < 0 else (0 if z == 0 else max(10, min(100, z)))
                fz = self._fahrzeug(d.get("fahrzeug"))
                summary = titel_bauen(
                    fz["name"], fz["laden"], self._person(d.get("person")), ohne, z, d.get("zusatz"), ohne_navi
                )
                try:
                    tag = date.fromisoformat(str(d.get("datum", ""))[:10])
                except ValueError as err:
                    raise ValueError("Bitte ein gültiges Datum angeben") from err
                uhr = time(0, 0) if ganz else uhrzeit(d.get("zeit", "07:00"))
                dauer = max(15, zahl(d.get("dauer", 120), 120))
                wdh = str(d.get("wdh") or "").strip().upper()
                intervall = max(1, zahl(d.get("intervall", 1), 1))
                tage = tage_liste(d.get("tage"))
                monatlich = "wochentag" if str(d.get("monatlich", "tag")).strip().lower() == "wochentag" else "tag"
                ende = str(d.get("ende") or "nie").strip().lower()
                anzahl = max(1, zahl(d.get("anzahl", 10), 10))
                ort = str(d.get("ort") or "").strip()
                notiz = str(d.get("notiz") or "").strip()
                regel_daten = (wdh, intervall, tage, monatlich, ende, d.get("bis", ""), anzahl)
                ent = kalender.entitaet(self.hass, self._kalender_id(d))
                if not d.get("uid"):
                    erg = await self._neu_anlegen(ent, summary, tag, uhr, ganz, dauer, ort, notiz, regel_daten)
                else:
                    erg = await self._aendern(
                        ent,
                        str(d["uid"]),
                        str(d.get("recurrence_id") or ""),
                        str(d.get("umfang") or "einzeln"),
                        summary,
                        tag,
                        uhr,
                        ganz,
                        dauer,
                        ort,
                        notiz,
                        regel_daten,
                        str(d.get("rrule_roh") or ""),
                    )
            except Exception as err:  # noqa: BLE001 – die Karte zeigt den Grund an
                _LOGGER.error("Fahrt nicht gespeichert: %s", err)
                return {"ok": False, "fehler": str(err)}
            if ort:
                self._zuletzt_merken(ort)
            await self._nach_aenderung("gespeichert")
            return erg

    async def _neu_anlegen(
        self,
        ent: Any,
        summary: str,
        tag: date,
        uhr: time,
        ganztag: bool,
        dauer: int,
        ort: str,
        notiz: str,
        regel_daten: tuple[Any, ...],
    ) -> dict[str, Any]:
        wdh, intervall, tage, monatlich, ende, bis, anzahl = regel_daten
        if wdh in ("WEEKLY", "DAILY"):
            # erste Fahrt auf den ersten angehakten Wochentag legen (der Starttag muss zur Regel passen)
            tag = erster_wochentag(tag, tage)
        jetzt = dt_util.now()
        dtstart: date | datetime
        dtend: date | datetime
        if ganztag:
            if tag < jetzt.date():
                raise ValueError(f"Das Datum {tag:%d.%m.%Y} liegt in der Vergangenheit")
            dtstart = tag
            dtend = tag + timedelta(days=1)
        else:
            dtstart = datetime.combine(tag, uhr, tzinfo=self.zone)
            if dtstart <= jetzt:
                raise ValueError(f"Die Abfahrt {dtstart:%d.%m.%Y %H:%M} liegt in der Vergangenheit")
            dtend = dtstart + timedelta(minutes=dauer)
        regel = regel_bauen(wdh, intervall, tage, monatlich, ende, bis, anzahl, tag, ganztag, self.zone)
        daten: dict[str, Any] = {"dtstart": dtstart, "dtend": dtend, "summary": summary}
        if notiz:
            daten["description"] = notiz
        if ort:
            daten["location"] = ort
        if regel:
            daten["rrule"] = regel
        await ent.async_create_event(**daten)
        _LOGGER.info("Fahrt angelegt: %s %s%s", summary, dtstart.isoformat(), f" ({regel})" if regel else "")
        return {
            "ok": True,
            "aktion": "angelegt",
            "titel": summary,
            "datum": tag.isoformat(),
            "regel": regel,
            "regel_text": regel_text(regel),
        }

    async def _aendern(
        self,
        ent: Any,
        uid: str,
        rid: str,
        umfang: str,
        summary: str,
        tag: date,
        uhr: time,
        ganztag: bool,
        dauer: int,
        ort: str,
        notiz: str,
        regel_daten: tuple[Any, ...],
        rrule_roh: str,
    ) -> dict[str, Any]:
        g = kalender.google(ent)
        if g is None:
            return await self._aendern_allgemein(
                ent, uid, rid, umfang, summary, tag, uhr, ganztag, dauer, ort, notiz, regel_daten, rrule_roh
            )
        wdh, intervall, tage, monatlich, ende, bis, anzahl = regel_daten
        mj = await g.master(uid)
        if mj is None:
            raise ValueError("Termin nicht gefunden – vielleicht wurde er inzwischen gelöscht. Bitte neu laden.")
        ist_serie = bool(mj.get("recurrence"))
        if ist_serie and umfang != "serie":
            if not rid:
                raise ValueError("Bei diesem Serientermin fehlt die Termin-Kennung – bitte neu laden")
            event_id = rid
        else:
            event_id = str(mj["id"])
        regel = ""
        neue_regel = False
        serien_tag = None
        if not ist_serie or umfang == "serie":
            roh = rrule_roh.replace("RRULE:", "").strip()
            if ist_serie:
                # Bei der ganzen Serie bleibt das Startdatum der Serie, nur Uhrzeit, Dauer usw. ändern sich.
                ms = mj.get("start") or {}
                if ms.get("dateTime"):
                    tag = date.fromisoformat(ms["dateTime"][:10])
                elif ms.get("date"):
                    tag = date.fromisoformat(ms["date"][:10])
                serien_tag = tag
            if roh:
                regel = roh
                neue_regel = True
            elif wdh in FREQS:
                heute = dt_util.now().date()
                if wdh in ("WEEKLY", "DAILY") and tage and CODES[tag.weekday()] not in tage and tag >= heute:
                    tag = erster_wochentag(tag, tage)
                regel = regel_bauen(wdh, intervall, tage, monatlich, ende, bis, anzahl, tag, ganztag, self.zone)
                neue_regel = True
            elif ist_serie:
                alt = mj.get("recurrence") or []
                regel = str(alt[0]).replace("RRULE:", "") if alt else ""
        body: dict[str, Any] = {"summary": summary, "description": notiz or "", "location": ort or ""}
        if ganztag:
            body["start"] = {"date": tag.isoformat(), "dateTime": None, "timeZone": None}
            body["end"] = {"date": (tag + timedelta(days=1)).isoformat(), "dateTime": None, "timeZone": None}
        else:
            s = datetime.combine(tag, uhr)
            e = s + timedelta(minutes=dauer)
            body["start"] = {"dateTime": s.strftime("%Y-%m-%dT%H:%M:%S"), "timeZone": self.zone_name, "date": None}
            body["end"] = {"dateTime": e.strftime("%Y-%m-%dT%H:%M:%S"), "timeZone": self.zone_name, "date": None}
        zuruecksetzen = False
        if serien_tag is not None:
            if tag == serien_tag and gleiche_zeit(mj, ganztag, uhr, dauer):
                # Uhrzeit und Dauer der Serie bleiben: Beginn/Ende nicht senden, sonst setzt Google
                # einzeln geänderte und übersprungene Termine zurück.
                del body["start"]
                del body["end"]
            else:
                zuruecksetzen = True
            if neue_regel:
                zuruecksetzen = True
        if neue_regel and regel:
            body["recurrence"] = ["RRULE:" + regel]
        await g.patch(event_id, body)
        await g.auffrischen()
        was = "Serie" if (ist_serie and umfang == "serie") else ("Serientermin" if ist_serie else "Termin")
        _LOGGER.info("Fahrt geändert (%s): %s %s", was, summary, tag.isoformat())
        return {
            "ok": True,
            "aktion": "geaendert",
            "umfang": was,
            "titel": summary,
            "datum": tag.isoformat(),
            "regel": regel,
            "regel_text": regel_text(regel),
            "ausnahmen_zurueckgesetzt": zuruecksetzen,
        }

    async def _aendern_allgemein(
        self,
        ent: Any,
        uid: str,
        rid: str,
        umfang: str,
        summary: str,
        tag: date,
        uhr: time,
        ganztag: bool,
        dauer: int,
        ort: str,
        notiz: str,
        regel_daten: tuple[Any, ...],
        rrule_roh: str,
    ) -> dict[str, Any]:
        """Ändern über die Kalender-Entität selbst (z. B. lokaler Kalender von Home Assistant)."""
        if not kalender.kann_aendern(ent):
            raise ValueError(
                "Dieser Kalender lässt sich hier nicht bearbeiten (Google-Kalender mit Schreibrecht nötig)"
            )
        wdh, intervall, tage, monatlich, ende, bis, anzahl = regel_daten
        ist_serie = bool(rid)
        ganze_serie = ist_serie and umfang == "serie"
        regel = ""
        neue_regel = False
        if not ist_serie or ganze_serie:
            roh = rrule_roh.replace("RRULE:", "").strip()
            if roh:
                regel, neue_regel = roh, True
            elif wdh in FREQS:
                regel = regel_bauen(wdh, intervall, tage, monatlich, ende, bis, anzahl, tag, ganztag, self.zone)
                neue_regel = True
            elif ganze_serie:
                termin = await self._instanz_roh(ent, uid, rid)
                regel = str(getattr(termin, "rrule", "") or "")
        start: date | datetime
        ende_zeit: date | datetime
        if ganztag:
            start, ende_zeit = tag, tag + timedelta(days=1)
        else:
            start = datetime.combine(tag, uhr, tzinfo=self.zone)
            ende_zeit = start + timedelta(minutes=dauer)
        termin_daten: dict[str, Any] = {
            "summary": summary,
            "description": notiz,
            "location": ort,
            "dtstart": start,
            "dtend": ende_zeit,
        }
        if regel:
            termin_daten["rrule"] = regel
        if ganze_serie:
            # die ganze Serie ab diesem Termin (frühere Termine liegen meist schon in der Vergangenheit)
            await ent.async_update_event(uid, termin_daten, recurrence_id=rid, recurrence_range="THISANDFUTURE")
            was = "Serie"
        elif ist_serie:
            await ent.async_update_event(uid, termin_daten, recurrence_id=rid)
            was = "Serientermin"
        else:
            await ent.async_update_event(uid, termin_daten)
            was = "Termin"
        _LOGGER.info("Fahrt geändert (%s): %s %s", was, summary, tag.isoformat())
        return {
            "ok": True,
            "aktion": "geaendert",
            "umfang": was,
            "titel": summary,
            "datum": tag.isoformat(),
            "regel": regel,
            "regel_text": regel_text(regel),
            "ausnahmen_zurueckgesetzt": neue_regel and ganze_serie,
        }

    # ------------------------------------------------------------------ Löschen und Papierkorb

    async def async_fahrt_loeschen(self, d: dict[str, Any]) -> dict[str, Any]:
        """Termin löschen, Serientermin überspringen, Serie ab einem Termin oder ganz löschen – mit Papierkorb."""
        async with self._sperre:
            uid = str(d.get("uid") or "")
            rid = str(d.get("recurrence_id") or "")
            umfang = str(d.get("umfang") or "einzeln")
            sicherung = None
            try:
                if not uid:
                    raise ValueError("uid fehlt")
                ent = kalender.entitaet(self.hass, self._kalender_id(d))
                try:
                    sicherung = await self._pk_vorher(ent, uid, rid, umfang)
                except Exception as err:  # noqa: BLE001 – löschen geht trotzdem
                    _LOGGER.warning("Sicherung für den Papierkorb fehlgeschlagen: %s", err)
                    sicherung = None
                if umfang == "serie" or not rid:
                    await ent.async_delete_event(uid)
                elif umfang == "ab_hier":
                    await ent.async_delete_event(uid, recurrence_id=rid, recurrence_range="THISANDFUTURE")
                else:
                    await ent.async_delete_event(uid, recurrence_id=rid)
            except Exception as err:  # noqa: BLE001 – die Karte zeigt den Grund an
                _LOGGER.error("Termin nicht gelöscht: %s", err)
                return {"geloescht": False, "ok": False, "fehler": str(err)}
            pk_id = ""
            if sicherung is not None:
                try:
                    pk_id = await self._pk_nachher(ent, sicherung)
                except Exception as err:  # noqa: BLE001
                    _LOGGER.warning("Papierkorb-Eintrag fehlgeschlagen: %s", err)
            _LOGGER.info("Termin gelöscht (%s): %s%s", umfang, uid, f" – Papierkorb {pk_id}" if pk_id else "")
            await self._nach_aenderung("geloescht")
            return {
                "geloescht": True,
                "ok": True,
                "umfang": umfang,
                "papierkorb_id": pk_id,
                "papierkorb_tage": self.pk_tage,
            }

    async def _instanz_roh(self, ent: Any, uid: str, rid: str) -> Any:
        """Termin so, wie Home Assistant ihn zeigt (bei Serien ein einzelner Termin) oder None."""
        t = rid_zeit(rid, self.zone)
        if t is None:
            jetzt = dt_util.now()
            von, bis = jetzt - timedelta(days=60), jetzt + timedelta(days=PK_HORIZONT_TAGE)
        else:
            von, bis = t - timedelta(days=35), t + timedelta(days=35)
        for e in await ent.async_get_events(self.hass, von, bis):
            if str(e.uid or "") == str(uid) and str(e.recurrence_id or "") == str(rid):
                return e
        return None

    async def _instanz(self, ent: Any, uid: str, rid: str) -> dict[str, Any] | None:
        e = await self._instanz_roh(ent, uid, rid)
        return ev_daten(e) if e is not None else None

    async def _serie_bild(self, ent: Any, uid: str, von: datetime, bis: datetime) -> dict[str, Any]:
        """Termine einer Serie im Zeitraum: vorhanden = Zeit-Teile der Kennungen, geaendert = einzeln geänderte."""
        vorhanden: list[str] = []
        geaendert: dict[str, Any] = {}
        for e in await ent.async_get_events(self.hass, von, bis):
            if str(e.uid or "") != str(uid) or not e.recurrence_id:
                continue
            teil = rid_teil(e.recurrence_id)
            vorhanden.append(teil)
            if not e.rrule:
                geaendert[teil] = ev_daten(e)
        return {"von": von.isoformat(), "bis": bis.isoformat(), "vorhanden": vorhanden, "geaendert": geaendert}

    async def _ausnahmen_wieder(self, ent: Any, g: kalender.Google, uid: str, bild: Any) -> int:
        """Nach einer Regeländerung bei Google: vorher übersprungene Termine wieder überspringen und einzeln geänderte
        wieder so einstellen wie vorher. Antwort: Anzahl der Änderungen."""
        if not bild or not bild.get("von"):
            return 0
        mj = await g.master(uid)
        if mj is None:
            return 0
        mid = str(mj.get("id") or "")
        jetzt_bild = await self._serie_bild(
            ent, uid, datetime.fromisoformat(bild["von"]), datetime.fromisoformat(bild["bis"])
        )
        vorher = bild.get("vorhanden") or []
        n = 0
        for teil in jetzt_bild["vorhanden"]:
            if teil in vorher:
                continue
            await g.patch(mid + "_" + teil, {"status": "cancelled"})
            n += 1
        alt = bild.get("geaendert") or {}
        for teil, d in alt.items():
            if teil not in jetzt_bild["vorhanden"] or jetzt_bild["geaendert"].get(teil) == d:
                continue
            body = {
                "summary": d.get("summary") or "",
                "description": d.get("description") or "",
                "location": d.get("location") or "",
                "start": google_zeit(d.get("start"), d.get("ganztag"), self.zone_name),
                "end": google_zeit(d.get("end"), d.get("ganztag"), self.zone_name),
            }
            await g.patch(mid + "_" + teil, body)
            n += 1
        if n:
            await g.auffrischen()
            _LOGGER.info("%s übersprungene/geänderte Serientermine wieder wie vorher eingestellt", n)
        return n

    async def _pk_vorher(self, ent: Any, uid: str, rid: str, umfang: str) -> dict[str, Any] | None:
        """Merken, was gleich gelöscht wird (vor dem Löschen aufrufen). None = nichts gefunden."""
        g = kalender.google(ent)
        if g is None:
            return await self._pk_vorher_allgemein(ent, uid, rid, umfang)
        mj = await g.master(uid)
        if mj is None:
            return None
        rec = mj.get("recurrence") or []
        if not rec:
            art = "termin"
        elif umfang == "serie" or not rid:
            art = "serie"
        elif umfang == "ab_hier":
            art = "ab_hier"
        else:
            art = "einzeln"
        e: dict[str, Any] = {
            "umfang": art,
            "kalender": ent.entity_id,
            "uid": uid,
            "event_id": str(mj.get("id") or ""),
            "recurrence_id": rid if art in ("einzeln", "ab_hier") else "",
            "regel": str(rec[0]) if rec else "",
            "titel": str(mj.get("summary") or ""),
            "ort": str(mj.get("location") or ""),
            "master": {
                "summary": mj.get("summary") or "",
                "description": mj.get("description") or "",
                "location": mj.get("location") or "",
                "start": mj.get("start"),
                "end": mj.get("end"),
                "recurrence": rec,
            },
        }
        inst = await self._instanz(ent, uid, rid) if rid else None
        if inst is not None:
            e["instanz"] = inst
            if art != "serie":
                e["titel"] = inst["summary"] or e["titel"]
                e["ort"] = inst["location"]
            beginn = inst["start"]
        else:
            ms = mj.get("start") or {}
            beginn = ms.get("dateTime") or ms.get("date") or ""
        e["datum"], e["zeit"] = ortszeit(beginn, self.zone)
        e["ganztag"] = not e["zeit"]
        if art in ("ab_hier", "serie"):
            von = dt_util.start_of_local_day()
            e["bild"] = await self._serie_bild(ent, uid, von, von + timedelta(days=PK_HORIZONT_TAGE))
        return e

    async def _pk_vorher_allgemein(self, ent: Any, uid: str, rid: str, umfang: str) -> dict[str, Any] | None:
        """Sicherung bei anderen Kalendern: der Termin, wie Home Assistant ihn zeigt (wird neu angelegt)."""
        roh = await self._instanz_roh(ent, uid, rid)
        if roh is None:
            return None
        inst = ev_daten(roh)
        regel = str(roh.rrule or "")
        if not rid:
            art = "termin"
        elif umfang == "serie":
            art = "serie"
        elif umfang == "ab_hier":
            art = "ab_hier"
        else:
            art = "einzeln"
        start_daten = inst
        if art in ("serie", "ab_hier"):
            von = dt_util.start_of_local_day()
            termine = [
                x
                for x in await ent.async_get_events(self.hass, von, von + timedelta(days=PK_HORIZONT_TAGE))
                if str(x.uid or "") == uid and x.recurrence_id
            ]
            if not regel:
                regel = next((str(x.rrule) for x in termine if x.rrule), "")
            if art == "serie" and termine:
                start_daten = ev_daten(min(termine, key=lambda x: ev_daten(x)["start"]))
        e: dict[str, Any] = {
            "umfang": art,
            "kalender": ent.entity_id,
            "uid": uid,
            "event_id": "",
            "recurrence_id": rid if art in ("einzeln", "ab_hier") else "",
            "regel": ("RRULE:" + regel) if regel else "",
            "titel": inst["summary"],
            "ort": inst["location"],
            "instanz": inst,
            "erste": start_daten,
            "allgemein": True,
        }
        e["datum"], e["zeit"] = ortszeit(start_daten["start"], self.zone)
        e["ganztag"] = not e["zeit"]
        return e

    async def _pk_nachher(self, ent: Any, e: dict[str, Any]) -> str:
        """Nach dem Löschen: Eintrag in den Papierkorb legen. Antwort: Kennung des Eintrags."""
        g = kalender.google(ent)
        if e["umfang"] == "ab_hier" and g is not None and not e.get("allgemein"):
            if await g.master(e["uid"]) is None:
                e["umfang"] = "serie"  # ab dem ersten Termin = Google hat die ganze Serie gelöscht
            else:
                await self._ausnahmen_wieder(ent, g, e["uid"], e.get("bild"))
        jetzt = dt_util.now().replace(microsecond=0)
        kennung = "pk" + dt_util.now().strftime("%Y%m%d%H%M%S%f")
        vorhanden = {str(x.get("id")) for x in self.papierkorb}
        nr = 1
        while kennung in vorhanden:
            kennung = f"{kennung.split('_')[0]}_{nr}"
            nr += 1
        e["id"] = kennung
        e["geloescht"] = jetzt.isoformat()
        e["bis"] = (jetzt + timedelta(days=self.pk_tage)).isoformat()
        self._pk_bereinigen()
        self.papierkorb.insert(0, e)
        del self.papierkorb[PK_MAX:]
        return kennung

    async def _neu_anlegen_aus(self, ent: Any, d: dict[str, Any]) -> None:
        """Termin aus einfachen Daten (summary, start, end, ganztag, rrule …) neu anlegen."""
        start: date | datetime
        ende: date | datetime
        if d.get("ganztag"):
            start = date.fromisoformat(str(d.get("start"))[:10])
            ende = date.fromisoformat(str(d.get("end"))[:10])
            if ende <= start:
                ende = start + timedelta(days=1)
        else:
            start = datetime.fromisoformat(str(d.get("start")).replace("Z", "+00:00"))
            ende = datetime.fromisoformat(str(d.get("end")).replace("Z", "+00:00"))
            if start.tzinfo is None:
                start = start.replace(tzinfo=self.zone)
            if ende.tzinfo is None:
                ende = ende.replace(tzinfo=self.zone)
        daten: dict[str, Any] = {"dtstart": start, "dtend": ende, "summary": d.get("summary") or "Fahrt"}
        if d.get("description"):
            daten["description"] = d.get("description")
        if d.get("location"):
            daten["location"] = d.get("location")
        if d.get("rrule"):
            daten["rrule"] = d.get("rrule")
        await ent.async_create_event(**daten)

    async def _neue_serie_uid(self, ent: Any, e: dict[str, Any], alte_uid: str) -> str:
        """Kennung einer eben neu angelegten Serie (gleicher Titel, gleicher Zeitraum)."""
        bild = e.get("bild") or {}
        if not bild.get("von"):
            return ""
        titel = str((e.get("master") or {}).get("summary") or "")
        von, bis = datetime.fromisoformat(bild["von"]), datetime.fromisoformat(bild["bis"])
        for x in await ent.async_get_events(self.hass, von, bis):
            if str(x.uid or "") != alte_uid and x.rrule and str(x.summary or "") == titel:
                return str(x.uid)
        return ""

    async def _wiederherstellen(self, e: dict[str, Any]) -> str:
        """Eintrag aus dem Papierkorb zurückholen. Antwort: Text für die Karte."""
        ent = kalender.entitaet(self.hass, str(e.get("kalender") or self.kalender))
        g = kalender.google(ent)
        art = str(e.get("umfang") or "")
        uid = str(e.get("uid") or "")
        titel = str(e.get("titel") or "Fahrt")
        wann = wann_text(e)
        if g is None or e.get("allgemein"):
            return await self._wiederherstellen_allgemein(ent, e, art, titel, wann)
        if art == "einzeln":
            rid = str(e.get("recurrence_id") or "")
            zurueck = False
            try:
                await g.patch(rid, {"status": "confirmed"})
                await g.auffrischen()
                zurueck = await self._instanz(ent, uid, rid) is not None
            except Exception as err:  # noqa: BLE001 – dann neu anlegen
                _LOGGER.warning("Serientermin nicht direkt zurückgeholt (%s)", err)
            if zurueck:
                return f"Wieder da: {titel} am {wann}"
            if not e.get("instanz"):
                raise ValueError("Der Termin lässt sich nicht mehr zurückholen – bitte neu eintragen.")
            await self._neu_anlegen_aus(ent, e["instanz"])
            return (
                f"Wieder eingetragen (als einzelne Fahrt – die Serie hat sich inzwischen geändert): {titel} am {wann}"
            )
        if art == "ab_hier":
            mj = await g.master(uid)
            rec = (e.get("master") or {}).get("recurrence") or []
            if mj is None:
                raise ValueError("Die Serie gibt es nicht mehr – bitte die Fahrten neu eintragen.")
            if not rec:
                raise ValueError("Die frühere Regel der Serie fehlt – bitte die Fahrten neu eintragen.")
            await g.patch(str(mj.get("id") or ""), {"recurrence": rec})
            await g.auffrischen()
            await self._ausnahmen_wieder(ent, g, uid, e.get("bild"))
            return f"Serie geht wieder weiter wie vorher: {titel} ({regel_text(rec[0])})"
        # ganze Serie oder Einzeltermin: bei Google zurückholen, sonst aus der Sicherung neu anlegen
        zurueck = False
        try:
            await g.patch(str(e.get("event_id") or ""), {"status": "confirmed"})
            await g.auffrischen()
            zurueck = await g.master(uid) is not None
        except Exception as err:  # noqa: BLE001 – dann neu anlegen
            _LOGGER.warning("Gelöschten Termin nicht direkt zurückgeholt (%s) – lege ihn neu an", err)
        if not zurueck:
            await self._neu_anlegen_aus(ent, master_daten(e.get("master") or {}))
        if art == "serie":
            neue_uid = uid if zurueck else await self._neue_serie_uid(ent, e, uid)
            if neue_uid:
                await self._ausnahmen_wieder(ent, g, neue_uid, e.get("bild"))
            return f"Serie wieder da: {titel} ({regel_text(e.get('regel'))})"
        return f"Wieder da: {titel} am {wann}"

    async def _wiederherstellen_allgemein(self, ent: Any, e: dict[str, Any], art: str, titel: str, wann: str) -> str:
        quelle = e.get("erste") if art == "serie" else None
        daten = dict(quelle or e.get("instanz") or {})
        if not daten:
            raise ValueError("Der Termin lässt sich nicht mehr zurückholen – bitte neu eintragen.")
        regel = str(e.get("regel") or "").replace("RRULE:", "")
        if art in ("serie", "ab_hier") and regel:
            daten["rrule"] = regel
            await self._neu_anlegen_aus(ent, daten)
            return f"Serie wieder da: {titel} ({regel_text(regel)})"
        await self._neu_anlegen_aus(ent, daten)
        return f"Wieder da: {titel} am {wann}"

    async def async_fahrt_wiederherstellen(self, d: dict[str, Any]) -> dict[str, Any]:
        """Gelöschte Fahrt aus dem Papierkorb zurückholen."""
        async with self._sperre:
            kennung = str(d.get("id") or "")
            entfernt = self._pk_bereinigen()
            eintrag = next((x for x in self.papierkorb if str(x.get("id")) == kennung), None)
            if eintrag is None:
                if entfernt:
                    await self._speichern()
                text = f"Diese Fahrt ist nicht mehr im Papierkorb (gelöschte Fahrten bleiben {self.pk_tage} Tage)."
                return {"ok": False, "fehler": text}
            try:
                text = await self._wiederherstellen(eintrag)
            except Exception as err:  # noqa: BLE001 – die Karte zeigt den Grund an
                _LOGGER.error("Wiederherstellen fehlgeschlagen: %s", err)
                return {"ok": False, "fehler": str(err)}
            self.papierkorb = [x for x in self.papierkorb if str(x.get("id")) != kennung]
            _LOGGER.info("Wiederhergestellt (%s): %s", eintrag.get("umfang"), eintrag.get("titel"))
            await self._nach_aenderung("wiederhergestellt")
            return {"ok": True, "text": text, "umfang": eintrag.get("umfang")}

    # ------------------------------------------------------------------ Favoriten, zuletzt genutzt, neu laden

    def _fav_liste(self) -> list[dict[str, str]]:
        return [dict(x) for x in self.favoriten]

    def _zuletzt_merken(self, ort: str) -> None:
        n = ort_norm(ort)
        zeit = dt_util.now().isoformat(timespec="seconds")
        self.zuletzt = [{"ort": ort, "zeit": zeit}] + [x for x in self.zuletzt if ort_norm(x.get("ort")) != n]
        del self.zuletzt[ZULETZT_MAX:]

    async def async_favorit_speichern(self, d: dict[str, Any]) -> dict[str, Any]:
        """Fahrziel unter einem kurzen Namen merken; gleicher Name oder gleiche Adresse ersetzt, „alt“ benennt um."""
        async with self._sperre:
            name = sauber(d.get("name"), FAV_NAME_MAX)
            ort = sauber(d.get("ort"), FAV_ORT_MAX)
            if not name or not ort:
                return {"ok": False, "fehler": "Bitte Name und Adresse angeben.", "liste": self._fav_liste()}
            neu = eintragen(self.favoriten, name, ort, sauber(d.get("alt"), FAV_NAME_MAX))
            if len(neu) > FAV_MAX:
                return {
                    "ok": False,
                    "fehler": f"Mehr als {FAV_MAX} Favoriten gehen nicht – bitte erst einen löschen.",
                    "liste": self._fav_liste(),
                }
            self.favoriten = neu
            await self._speichern()
            return {"ok": True, "liste": self._fav_liste()}

    async def async_favorit_loeschen(self, d: dict[str, Any]) -> dict[str, Any]:
        async with self._sperre:
            name = sauber(d.get("name"), FAV_NAME_MAX).lower()
            neu = [x for x in self.favoriten if x["name"].lower() != name]
            if len(neu) == len(self.favoriten):
                return {"ok": False, "fehler": "Diesen Favoriten gibt es nicht (mehr).", "liste": self._fav_liste()}
            self.favoriten = neu
            await self._speichern()
            return {"ok": True, "liste": self._fav_liste()}

    async def async_neu_laden(self, d: dict[str, Any]) -> dict[str, Any]:
        """Termine sofort neu abholen (bei Google über die Synchronisierung), dann das Ereignis feuern."""
        try:
            ent = kalender.entitaet(self.hass, self._kalender_id(d))
            g = kalender.google(ent)
            if g is not None:
                await g.auffrischen()
            else:
                await ent.async_update_ha_state(force_refresh=True)
        except Exception as err:  # noqa: BLE001
            _LOGGER.warning("Kalender nicht neu geladen: %s", err)
            return {"ok": False, "fehler": str(err)}
        self.hass.bus.async_fire(self.ereignis, {"aktion": "neu_geladen"})
        return {"ok": True}
