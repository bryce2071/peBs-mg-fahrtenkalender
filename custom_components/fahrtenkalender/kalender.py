"""Zugriff auf Kalender-Entitäten von Home Assistant – bei Google-Kalendern auch direkt auf die Google-Anbindung.

Home Assistant kann Google-Termine selbst nur anlegen und löschen. Zum Bearbeiten (Einzeltermin, ein Termin einer Serie
oder die ganze Serie) nutzt die Integration die Anmeldung der Google-Integration von Home Assistant und ändert den
Termin über die Google Calendar API (PATCH). Den Haupttermin einer Serie liest sie aus dem lokalen Termin-Speicher
dieser Anbindung (Bibliothek gcal_sync).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from homeassistant.core import HomeAssistant

UPDATE_EVENT = 4  # CalendarEntityFeature.UPDATE_EVENT


def entitaet(hass: HomeAssistant, entity_id: str) -> Any:
    """Kalender-Entität (Objekt) zu einer entity_id."""
    komponente = hass.data.get("calendar")
    if komponente is None:
        komponente = hass.data.get("entity_components", {}).get("calendar")
    ent = komponente.get_entity(entity_id) if komponente is not None else None
    if ent is None:
        raise ValueError(f"Kalender {entity_id} nicht gefunden")
    return ent


def kann_aendern(ent: Any) -> bool:
    """Kann die Kalender-Entität selbst Termine ändern (z. B. der lokale Kalender von Home Assistant)?"""
    return bool((getattr(ent, "supported_features", 0) or 0) & UPDATE_EVENT)


def als_json(ev: Any) -> dict[str, Any]:
    """Google-Termin (gcal_sync-Modell) als Daten wie in der Google Calendar API."""
    if hasattr(ev, "model_dump_json"):
        return json.loads(ev.model_dump_json(exclude_unset=True, by_alias=True))
    return json.loads(ev.json(exclude_unset=True, by_alias=True))


def _termin(daten: dict[str, Any]) -> Any:
    from gcal_sync.model import Event  # noqa: PLC0415 – nur bei Google-Kalendern vorhanden

    return Event(**daten)


def _status(daten: dict[str, Any]) -> str:
    wert = daten.get("status")
    return str(getattr(wert, "value", wert) or "").lower()


@dataclass
class Google:
    """Die Teile der Google-Anbindung, die zum Bearbeiten gebraucht werden."""

    koordinator: Any
    api: Any
    speicher: Any
    kalender_id: str

    async def master(self, uid: str) -> dict[str, Any] | None:
        """Haupttermin (bei Serien der Serientermin) zur Kennung uid; None = nicht (mehr) vorhanden."""
        lesen = getattr(self.speicher, "_lookup_events_data", None)
        if lesen is not None:
            for daten in (await lesen() or {}).values():
                if (
                    isinstance(daten, dict)
                    and daten.get("ical_uuid") == uid
                    and not daten.get("recurring_event_id")
                    and _status(daten) != "cancelled"
                ):
                    return als_json(_termin(daten))
            return None
        alt = getattr(self.speicher, "_lookup_ical_uuid", None)
        if alt is None:
            raise ValueError("Diese Version der Google-Anbindung von Home Assistant wird nicht unterstützt")
        termin = await alt(uid)
        return als_json(termin) if termin is not None else None

    async def patch(self, event_id: str, body: dict[str, Any]) -> None:
        await self.api.async_patch_event(self.kalender_id, event_id, body)

    async def auffrischen(self) -> None:
        await self.koordinator.async_refresh()


def google(ent: Any) -> Google | None:
    """Google-Teile der Kalender-Entität – None, wenn es kein Google-Kalender mit Schreibrecht ist."""
    koordinator = getattr(ent, "coordinator", None)
    sync = getattr(koordinator, "sync", None)
    api = getattr(sync, "api", None)
    if sync is None or api is None:
        return None
    return Google(koordinator, api, sync.store_service, str(ent.calendar_id))
