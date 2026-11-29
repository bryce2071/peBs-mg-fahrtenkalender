"""Fahrten-Kalender – geplante Fahrten in einem Kalender von Home Assistant eintragen, bearbeiten und wiederherstellen.

Aufbau
- Einrichtung: Kalender (z. B. ein Google-Kalender „Geplante Fahrten“), Personen, Fahrzeuge mit und ohne Ladeplanung,
  Ereignis nach jeder Änderung, Aufbewahrung im Papierkorb.
- ``sensor.fahrten_kalender_papierkorb`` (gelöschte Fahrten) und ``sensor.fahrten_kalender_favoriten`` (Fahrziele).
- Dienste ``fahrtenkalender.fahrt_speichern``, ``fahrt_loeschen``, ``fahrt_wiederherstellen``, ``favorit_speichern``,
  ``favorit_loeschen`` und ``neu_laden`` (mit Antwort für die Karte).
- Karte ``custom:fahrten-kalender`` (wird automatisch geladen); sie fragt die Einstellungen über die
  WebSocket-Schnittstelle ``fahrtenkalender/einstellungen`` ab.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import voluptuous as vol
from homeassistant.components import frontend, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from .const import DIENSTE, DOMAIN, KARTEN, NAME, STATIC_URL, VERSION, WS_EINSTELLUNGEN
from .kern import FahrtenKalenderKern

PLATFORMS = [Platform.SENSOR]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
_DIENST_SCHEMA = vol.Schema({}, extra=vol.ALLOW_EXTRA)

type FahrtenKalenderConfigEntry = ConfigEntry[FahrtenKalenderKern]


def _karten_urls() -> list[str]:
    return [f"{STATIC_URL}/{datei}?v={VERSION}" for datei in KARTEN]


def _kern(hass: HomeAssistant) -> FahrtenKalenderKern | None:
    for eintrag in hass.config_entries.async_entries(DOMAIN):
        if eintrag.state is ConfigEntryState.LOADED:
            return eintrag.runtime_data
    return None


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Dienste und WebSocket-Befehl einmalig anmelden (sie greifen auf den geladenen Eintrag zu)."""

    async def _ausfuehren(call: ServiceCall) -> ServiceResponse:
        kern = _kern(hass)
        if kern is None:
            raise ServiceValidationError(f"{NAME} ist nicht eingerichtet oder noch nicht geladen.")
        return await kern.async_dienst(call.service, dict(call.data))

    for name in DIENSTE:
        hass.services.async_register(
            DOMAIN, name, _ausfuehren, schema=_DIENST_SCHEMA, supports_response=SupportsResponse.OPTIONAL
        )
    websocket_api.async_register_command(hass, ws_einstellungen)
    return True


@websocket_api.websocket_command({vol.Required("type"): WS_EINSTELLUNGEN})
@callback
def ws_einstellungen(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    """Einstellungen für die Karte: Kalender, Personen, Fahrzeuge, Entitäten."""
    kern = _kern(hass)
    if kern is None:
        connection.send_error(msg["id"], "nicht_eingerichtet", f"{NAME} ist nicht eingerichtet.")
        return
    connection.send_result(msg["id"], kern.einstellungen())


async def async_setup_entry(hass: HomeAssistant, entry: FahrtenKalenderConfigEntry) -> bool:
    kern = FahrtenKalenderKern(hass, entry)
    entry.runtime_data = kern
    entry.async_on_unload(kern.async_stop)
    await kern.async_start()
    entry.async_on_unload(lambda: _frontend_abmelden(hass))
    await _frontend_anmelden(hass)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_optionen_geaendert))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: FahrtenKalenderConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def _optionen_geaendert(hass: HomeAssistant, entry: FahrtenKalenderConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def _frontend_anmelden(hass: HomeAssistant) -> None:
    """Karte ausliefern und auf allen Dashboards laden (keine Dashboard-Ressource nötig)."""
    merker = hass.data.setdefault(DOMAIN, {})
    if not merker.get("statisch"):
        await hass.http.async_register_static_paths(
            [StaticPathConfig(STATIC_URL, str(Path(__file__).parent / "frontend"), True)]
        )
        merker["statisch"] = True
    if not merker.get("karten"):
        for url in _karten_urls():
            frontend.add_extra_js_url(hass, url)
        merker["karten"] = True


def _frontend_abmelden(hass: HomeAssistant) -> None:
    merker = hass.data.setdefault(DOMAIN, {})
    if merker.pop("karten", False):
        for url in _karten_urls():
            frontend.remove_extra_js_url(hass, url)
