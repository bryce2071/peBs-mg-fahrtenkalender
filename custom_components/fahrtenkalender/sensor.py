"""Sensoren: Papierkorb (gelöschte Fahrten) und Fahrziel-Favoriten – die Karte liest beide."""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import FAVORITEN, PAPIERKORB
from .entitaet import FahrtenEntitaet
from .kern import FahrtenKalenderKern


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    kern: FahrtenKalenderKern = entry.runtime_data
    async_add_entities([PapierkorbSensor(kern, entry), FavoritenSensor(kern, entry)])


class PapierkorbSensor(FahrtenEntitaet, SensorEntity):
    """Zustand = Anzahl gelöschter Fahrten; Attribute tage, liste, geaendert (Zeit der letzten Änderung)."""

    _attr_icon = "mdi:delete-restore"
    _unrecorded_attributes = frozenset({"liste"})

    def __init__(self, kern: FahrtenKalenderKern, entry: ConfigEntry) -> None:
        super().__init__(kern, entry, "papierkorb", PAPIERKORB, "Papierkorb")

    @property
    def native_value(self) -> int:
        return len(self._kern.papierkorb)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return self._kern.papierkorb_attribute()


class FavoritenSensor(FahrtenEntitaet, SensorEntity):
    """Zustand = Anzahl der Favoriten; Attribute liste [{name, ort}] und zuletzt [{ort, zeit}]."""

    _attr_icon = "mdi:star"
    _unrecorded_attributes = frozenset({"liste", "zuletzt"})

    def __init__(self, kern: FahrtenKalenderKern, entry: ConfigEntry) -> None:
        super().__init__(kern, entry, "favoriten", FAVORITEN, "Favoriten")

    @property
    def native_value(self) -> int:
        return len(self._kern.favoriten)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return self._kern.favoriten_attribute()
