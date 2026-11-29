"""Gemeinsames der Entitäten: ein Gerät „Fahrten-Kalender“, Aktualisierung über ein Signal des Kerns."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import callback
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity import Entity

from .const import DOMAIN, GERAET, NAME, SIGNAL_AKTUALISIERT, VERSION
from .kern import FahrtenKalenderKern


def geraet(entry: ConfigEntry) -> DeviceInfo:
    """Home Assistant setzt den Gerätenamen vor die Entitätsnamen → „Fahrten-Kalender Papierkorb“ …"""
    return DeviceInfo(
        identifiers={(DOMAIN, entry.entry_id)},
        name=GERAET,
        manufacturer=NAME,
        model="Fahrten, Favoriten, Papierkorb",
        entry_type=DeviceEntryType.SERVICE,
        sw_version=VERSION,
    )


class FahrtenEntitaet(Entity):
    """Basis: zeigt an, was im Kern steht; schreibt neu, wenn der Kern sich meldet."""

    _attr_should_poll = False
    _attr_has_entity_name = True

    def __init__(
        self, kern: FahrtenKalenderKern, entry: ConfigEntry, schluessel: str, entity_id: str, name: str
    ) -> None:
        self._kern = kern
        self._schluessel = schluessel
        self.entity_id = entity_id
        self._attr_unique_id = f"{entry.entry_id}_{schluessel}"
        self._attr_name = name
        self._attr_device_info = geraet(entry)

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self._kern.entitaeten[self._schluessel] = self
        self.async_on_remove(lambda: self._kern.entitaeten.pop(self._schluessel, None))
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_AKTUALISIERT, self._aktualisiert))

    @callback
    def _aktualisiert(self) -> None:
        self.async_write_ha_state()
