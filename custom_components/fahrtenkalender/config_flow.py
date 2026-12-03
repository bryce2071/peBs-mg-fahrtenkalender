"""Einrichtung und Optionen: Kalender, Personen, Fahrzeuge, Ereignis nach Änderungen, Papierkorb, Ansicht der Karte."""

from __future__ import annotations

import re
from typing import Any

import voluptuous as vol
from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.selector import (
    EntitySelector,
    EntitySelectorConfig,
    NumberSelector,
    NumberSelectorConfig,
    NumberSelectorMode,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
)

from .const import (
    ANSICHTEN,
    DOMAIN,
    FAHRZEUG_MAX,
    NAME,
    OPT_ANSICHT,
    OPT_EREIGNIS,
    OPT_FAHRZEUGE_LADEN,
    OPT_FAHRZEUGE_OHNE,
    OPT_KALENDER,
    OPT_PERSONEN,
    OPT_PK_TAGE,
    OPT_ZEITRAUM,
    PERSON_MAX,
    PK_TAGE_MAX,
    PK_TAGE_MIN,
    STANDARD_ANSICHT,
    STANDARD_EREIGNIS,
    STANDARD_FAHRZEUG,
    STANDARD_PK_TAGE,
    STANDARD_ZEITRAUM,
    ZEITRAEUME,
)

_PERSON = re.compile(r"^[^\W\d_][\w-]*$")
_EREIGNIS = re.compile(r"^[a-z0-9_]{1,64}$")


def _fahrzeug_ok(name: str) -> bool:
    """Name, wie er vorne im Titel steht: beginnt mit Buchstabe oder Ziffer, ohne „%“, nicht zu lang."""
    return len(name) <= FAHRZEUG_MAX and "%" not in name and re.match(r"^[^\W_]", name) is not None


def _person_namen(hass: HomeAssistant) -> list[str]:
    """Vornamen der Personen in Home Assistant (erstes Wort des Namens)."""
    namen: list[str] = []
    for zustand in hass.states.async_all("person"):
        name = str(zustand.attributes.get("friendly_name") or "").split()
        if name and _PERSON.match(name[0]) and name[0] not in namen:
            namen.append(name[0])
    return namen


def _liste(wert: Any) -> list[str]:
    if wert is None:
        return []
    if isinstance(wert, str):
        wert = [wert]
    aus: list[str] = []
    for x in wert:
        text = " ".join(str(x or "").split())
        if text and text.lower() not in [a.lower() for a in aus]:
            aus.append(text)
    return aus


def standard(hass: HomeAssistant) -> dict[str, Any]:
    return {
        OPT_KALENDER: "",
        OPT_PERSONEN: _person_namen(hass),
        OPT_FAHRZEUGE_LADEN: [STANDARD_FAHRZEUG],
        OPT_FAHRZEUGE_OHNE: [],
        OPT_EREIGNIS: STANDARD_EREIGNIS,
        OPT_PK_TAGE: STANDARD_PK_TAGE,
        OPT_ANSICHT: STANDARD_ANSICHT,
        OPT_ZEITRAUM: STANDARD_ZEITRAUM,
    }


def _ansicht(wert: Any) -> str:
    return str(wert) if str(wert) in ANSICHTEN else STANDARD_ANSICHT


def _zeitraum(wert: Any) -> int:
    try:
        tage = int(float(wert))
    except (TypeError, ValueError):
        return STANDARD_ZEITRAUM
    return tage if tage in ZEITRAEUME else STANDARD_ZEITRAUM


def schema(hass: HomeAssistant, werte: dict[str, Any]) -> vol.Schema:
    personen = sorted(set(_person_namen(hass)) | set(_liste(werte.get(OPT_PERSONEN))), key=str.lower)
    kalender = str(werte.get(OPT_KALENDER) or "")
    return vol.Schema(
        {
            vol.Required(OPT_KALENDER, description={"suggested_value": kalender} if kalender else {}): EntitySelector(
                EntitySelectorConfig(domain="calendar")
            ),
            vol.Optional(OPT_PERSONEN, default=_liste(werte.get(OPT_PERSONEN))): SelectSelector(
                SelectSelectorConfig(
                    options=personen, multiple=True, custom_value=True, mode=SelectSelectorMode.DROPDOWN
                )
            ),
            vol.Optional(OPT_FAHRZEUGE_LADEN, default=_liste(werte.get(OPT_FAHRZEUGE_LADEN))): TextSelector(
                TextSelectorConfig(multiple=True)
            ),
            vol.Optional(OPT_FAHRZEUGE_OHNE, default=_liste(werte.get(OPT_FAHRZEUGE_OHNE))): TextSelector(
                TextSelectorConfig(multiple=True)
            ),
            vol.Optional(OPT_EREIGNIS, default=str(werte.get(OPT_EREIGNIS) or STANDARD_EREIGNIS)): TextSelector(),
            vol.Optional(OPT_PK_TAGE, default=int(werte.get(OPT_PK_TAGE) or STANDARD_PK_TAGE)): NumberSelector(
                NumberSelectorConfig(
                    min=PK_TAGE_MIN,
                    max=PK_TAGE_MAX,
                    step=1,
                    mode=NumberSelectorMode.BOX,
                    unit_of_measurement="Tage",
                )
            ),
            vol.Optional(OPT_ANSICHT, default=_ansicht(werte.get(OPT_ANSICHT))): SelectSelector(
                SelectSelectorConfig(options=list(ANSICHTEN), mode=SelectSelectorMode.DROPDOWN, translation_key="ansicht")
            ),
            vol.Optional(OPT_ZEITRAUM, default=str(_zeitraum(werte.get(OPT_ZEITRAUM)))): SelectSelector(
                SelectSelectorConfig(
                    options=[str(t) for t in ZEITRAEUME], mode=SelectSelectorMode.DROPDOWN, translation_key="zeitraum"
                )
            ),
        }
    )


def pruefen(hass: HomeAssistant, eingabe: dict[str, Any]) -> tuple[dict[str, Any], dict[str, str]]:
    """Eingaben säubern und prüfen. Antwort: (Optionen, Fehler je Feld)."""
    fehler: dict[str, str] = {}
    kalender = str(eingabe.get(OPT_KALENDER) or "").strip()
    if not kalender.startswith("calendar.") or hass.states.get(kalender) is None:
        fehler[OPT_KALENDER] = "kalender_fehlt"
    personen = _liste(eingabe.get(OPT_PERSONEN))
    if any(len(p) > PERSON_MAX or not _PERSON.match(p) for p in personen):
        fehler[OPT_PERSONEN] = "person_ungueltig"
    laden = _liste(eingabe.get(OPT_FAHRZEUGE_LADEN))
    ohne = _liste(eingabe.get(OPT_FAHRZEUGE_OHNE))
    alle = [f.lower() for f in laden + ohne]
    if not alle:
        fehler[OPT_FAHRZEUGE_LADEN] = "fahrzeug_fehlt"
    elif len(set(alle)) != len(alle):
        fehler[OPT_FAHRZEUGE_OHNE] = "fahrzeug_doppelt"
    else:
        for feld, namen in ((OPT_FAHRZEUGE_LADEN, laden), (OPT_FAHRZEUGE_OHNE, ohne)):
            if not all(_fahrzeug_ok(f) for f in namen):
                fehler[feld] = "fahrzeug_ungueltig"
    ereignis = str(eingabe.get(OPT_EREIGNIS) or "").strip() or STANDARD_EREIGNIS
    if not _EREIGNIS.match(ereignis):
        fehler[OPT_EREIGNIS] = "ereignis_ungueltig"
    try:
        tage = int(float(eingabe.get(OPT_PK_TAGE, STANDARD_PK_TAGE)))
    except (TypeError, ValueError):
        tage = STANDARD_PK_TAGE
    optionen = {
        OPT_KALENDER: kalender,
        OPT_PERSONEN: personen,
        OPT_FAHRZEUGE_LADEN: laden,
        OPT_FAHRZEUGE_OHNE: ohne,
        OPT_EREIGNIS: ereignis,
        OPT_PK_TAGE: max(PK_TAGE_MIN, min(PK_TAGE_MAX, tage)),
        OPT_ANSICHT: _ansicht(eingabe.get(OPT_ANSICHT)),
        OPT_ZEITRAUM: _zeitraum(eingabe.get(OPT_ZEITRAUM)),
    }
    return optionen, fehler


class FahrtenKalenderConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        fehler: dict[str, str] = {}
        if user_input is not None:
            optionen, fehler = pruefen(self.hass, user_input)
            if not fehler:
                return self.async_create_entry(title=NAME, data={}, options=optionen)
        return self.async_show_form(
            step_id="user", data_schema=schema(self.hass, user_input or standard(self.hass)), errors=fehler
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return FahrtenKalenderOptionsFlow()


class FahrtenKalenderOptionsFlow(OptionsFlow):
    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        fehler: dict[str, str] = {}
        if user_input is not None:
            optionen, fehler = pruefen(self.hass, user_input)
            if not fehler:
                return self.async_create_entry(data=optionen)
        werte = user_input or {**standard(self.hass), **dict(self.config_entry.options)}
        return self.async_show_form(step_id="init", data_schema=schema(self.hass, werte), errors=fehler)
