/*
 * Fahrten-Kalender – Lovelace-Karte der Integration „Fahrten-Kalender“ (custom:fahrten-kalender).
 *
 * - Ansicht „Liste“ (die nächsten Wochen nach Tagen) und „Monat“ (Monatsraster, Tag antippen)
 * - Je Fahrt: Uhrzeit, wer fährt, Fahrzeug, Ladeziel bzw. „zuhause nur Sonne“ (Fahrzeuge mit Ladeplanung),
 *   Serie (🔁), Fahrziel mit Route
 * - Fahrziel schnell wählen: ★-Favoriten (eine Liste für alle Geräte) und zuletzt genutzte Ziele zum Antippen,
 *   Vorschläge beim Tippen, „Als Favorit merken“; in der Liste steht dann der Name des Favoriten statt der Adresse
 * - Fahrt antippen = bearbeiten (bei Serien: nur dieser Termin oder ganze Serie), löschen, einzelnen Serientermin
 *   überspringen; „+ Fahrt“ = neue Fahrt, auch als Serie (auch „täglich“ nur an angehakten Wochentagen, z. B. Mo–Fr)
 * - Termine kommen über die Kalender-Schnittstelle von Home Assistant; gespeichert, gelöscht und wiederhergestellt
 *   wird über die Dienste der Integration (fahrtenkalender.fahrt_speichern usw.)
 * - Gelöschte Fahrten bleiben eine Zeit lang im Papierkorb: oben das Symbol mit der Anzahl öffnet „Gelöschte Fahrten“,
 *   dort „Wiederherstellen“; direkt nach dem Löschen steht zusätzlich „Rückgängig“ in der Meldung
 * - Lädt neu nach jeder Änderung (auch von anderen Geräten), alle 10 min und beim Zurückkehren zur Seite
 *
 * Konfiguration (alles optional außer type – Kalender, Personen und Fahrzeuge kommen aus der Integration):
 *   type: custom:fahrten-kalender
 *   entity: calendar.…          anderer Kalender als in der Integration
 *   personen: [Alex, Kim]       andere Reihenfolge/Auswahl als in der Integration
 *   farben: {Alex: "#1e88e5"}
 *   ansicht: liste | monat      womit die Karte öffnet – sonst aus der Integration (Standard: Liste)
 *   tage: 14                    Zeitraum der Liste beim Öffnen – sonst aus der Integration (Standard: 10)
 *                               (beides in der Karte jederzeit umschaltbar, beim nächsten Öffnen gilt wieder der Standard;
 *                               einstellen unter Einstellungen → Geräte & Dienste → Fahrten-Kalender → Konfigurieren)
 *   titel: ""
 *   ladeziel_standard: 100      Ladeziel neuer Fahrten; strecke = automatisch nach Strecke
 *   abfahrt: "07:00"            übliche Abfahrt neuer Fahrten – oder abfahrt_entity: input_datetime.…
 *   signatur_entity: sensor.…   Karte lädt neu, wenn sich dessen Attribut „signatur“ ändert
 *   routen_entity: sensor.…     „zuletzt genutzt“ aus einem eigenen Sensor (Attribut routen {…: {ort, km, zeit}})
 *   aktualisieren_dienst: fahrtenkalender.neu_laden   (⟳)
 *   hinweis_ohne_laden: "…"     Text bei Fahrzeugen ohne Ladeplanung
 *   hinweis_nur_sonne: "…"      Erklärung unter „Zuhause nur Sonne“
 *   navigation: true            Schalter „Navigation“ je Fahrt (aus = „ohne Navi“ im Titel, z. B. für eigene
 *                               Automationen, die sonst Google Maps starten)
 *   hinweis_navigation: "…"     Erklärung unter „Navigation“
 */
const FK_VERSION = "1.20.1";

// ------------------------------------------------------------------ Zeile „Zuletzt aktualisiert“ (gleich in allen peBs-Karten)
// Steht neben jedem Aktualisieren-Knopf: immer mit Datum und Uhrzeit, z. B. „Zuletzt aktualisiert: 27.12.2026, 17:13 Uhr“.
// zeit: ISO-Text, Millisekunden oder leer (dann „noch nie“). Reiner Text ohne HTML.
const pebsStand = (zeit) => {
  const d = new Date(typeof zeit === "string" ? zeit.trim().replace(/^(\d{4}-\d{2}-\d{2}) (?=\d)/, "$1T") : zeit || NaN);
  if (Number.isNaN(d.getTime())) return "Zuletzt aktualisiert: noch nie";
  const z = (n) => String(n).padStart(2, "0");
  return `Zuletzt aktualisiert: ${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}, ${z(d.getHours())}:${z(d.getMinutes())} Uhr`;
};

const DOMAIN = "fahrtenkalender";
const WT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const WT_LANG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const FREQ_NAMEN = {
  DAILY: ["täglich", "Tage", "Tag"],
  WEEKLY: ["wöchentlich", "Wochen", "Woche"],
  MONTHLY: ["monatlich", "Monate", "Monat"],
  YEARLY: ["jährlich", "Jahre", "Jahr"],
};
const STANDARD_FARBEN = ["#1e88e5", "#d81b60", "#00897b", "#8e24aa", "#f4511e"];
const STANDARD = {
  entity: "",
  personen: [],
  farben: {},
  ansicht: "",
  tage: 0,
  titel: "",
  signatur_entity: "",
  abfahrt_entity: "",
  abfahrt: "07:00",
  routen_entity: "",
  aktualisieren_dienst: `${DOMAIN}.neu_laden`,
  ladeziel_standard: 100,
  hinweis_ohne_laden: "",
  hinweis_nur_sonne: "",
  navigation: false,
  hinweis_navigation: "",
  papierkorb_entity: "",
  favoriten_entity: "",
};
const STANDARD_ENTITAETEN = { papierkorb: "sensor.fahrten_kalender_papierkorb", favoriten: "sensor.fahrten_kalender_favoriten" };
const NUR_SONNE_TEXT = "kein Netzstrom für diese Fahrt (z. B. Laden am Ziel), Sonnenüberschuss lädt trotzdem";
const NAVI_TEXT = "aus = „ohne Navi“ im Titel: für diese Fahrt startet keine Navigation";
const ZEITRAEUME = [3, 7, 10, 14, 21, 28, 42, 56, 84];

// ---------- reine Hilfsfunktionen (ohne DOM, in Node testbar) ----------

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function pad(n) {
  return String(n).padStart(2, "0");
}

// Datumsrechnung mit "JJJJ-MM-TT" (ohne Zeitzonen-Effekte)
export function dParse(s) {
  const [y, m, d] = String(s).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export function dStr(dt) {
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
export function dAdd(s, n) {
  const dt = dParse(s);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dStr(dt);
}
export function dWt(s) {
  return (dParse(s).getUTCDay() + 6) % 7; // 0 = Montag
}
export function monatPlus(erster, n) {
  const [y, m] = String(erster).split("-").map(Number);
  return dStr(new Date(Date.UTC(y, m - 1 + n, 1)));
}
export function datumKurz(s) {
  return `${WT[dWt(s)]} ${s.slice(8, 10)}.${s.slice(5, 7)}.`;
}
export function datumLang(s) {
  return `${WT_LANG[dWt(s)]}, ${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
}

// Datum und Uhrzeit „jetzt“ in der Zeitzone von Home Assistant
export function jetztIn(tz, date = new Date()) {
  let teile;
  try {
    teile = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(date);
  } catch (e) {
    teile = new Intl.DateTimeFormat("en-CA", {
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(date);
  }
  const p = {};
  for (const x of teile) p[x.type] = x.value;
  const std = p.hour === "24" ? "00" : p.hour;
  return { datum: `${p.year}-${p.month}-${p.day}`, zeit: `${std}:${p.minute}` };
}

export function regelZerlegen(rrule) {
  const t = {};
  String(rrule || "").replace(/^RRULE:/i, "").split(";").forEach((p) => {
    const i = p.indexOf("=");
    if (i > 0) t[p.slice(0, i).trim().toUpperCase()] = p.slice(i + 1).trim().toUpperCase();
  });
  return t;
}

export function untilDatum(u, tz) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(String(u || ""));
  if (!m) return "";
  if (m[4] && m[7]) return jetztIn(tz, new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]))).datum;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

// RRULE als deutscher Text, z. B. „alle 2 Wochen Sa, bis 31.01.2027“
export function regelText(rrule, tz) {
  if (!rrule) return "";
  const t = regelZerlegen(rrule);
  const n = parseInt(t.INTERVAL || "1", 10) || 1;
  const namen = FREQ_NAMEN[t.FREQ] || [String(t.FREQ || "").toLowerCase(), "", ""];
  const tage = (t.BYDAY || "").split(",").filter(Boolean);
  let txt;
  if ((t.FREQ === "WEEKLY" || t.FREQ === "DAILY") && n === 1 && [...tage].sort().join(",") === "FR,MO,TH,TU,WE") {
    txt = "werktags";
  } else if (t.FREQ === "DAILY" && tage.length && tage.every((d) => CODES.includes(d))) {
    // täglich, aber nur an bestimmten Wochentagen: „täglich außer So“ bzw. „täglich Mo, Mi, Fr“
    const an = CODES.filter((c) => tage.includes(c));
    const rest = CODES.filter((c) => !an.includes(c));
    const kurz = (l) => l.map((c) => WT[CODES.indexOf(c)]).join(", ");
    txt = n === 1 ? namen[0] : `alle ${n} ${namen[1]}`;
    if (rest.length && rest.length < an.length) txt += " außer " + kurz(rest);
    else if (rest.length) txt += " " + kurz(an);
  } else {
    txt = n === 1 ? namen[0] : `alle ${n} ${namen[1]}`;
    const liste = [];
    for (const d of tage) {
      const m = /^([+-]?\d*)([A-Z]{2})$/.exec(d);
      if (!m) continue;
      const nr = m[1].replace("+", "");
      let name = WT[CODES.indexOf(m[2])] || m[2];
      if (nr === "-1") name = "letzter " + name;
      else if (nr) name = nr + ". " + name;
      liste.push(name);
    }
    if (liste.length) txt += " " + liste.join(", ");
  }
  if (t.COUNT) txt += `, ${t.COUNT} Termine`;
  if (t.UNTIL) {
    const b = untilDatum(t.UNTIL, tz);
    if (b) txt += `, bis ${b.slice(8, 10)}.${b.slice(5, 7)}.${b.slice(0, 4)}`;
  }
  return txt;
}

// RRULE in Formularwerte; unbekannt = Regel hat Teile, die das Formular nicht abbildet
export function regelLesen(rrule, tz) {
  const r = { wdh: "", intervall: 1, tage: [], monatlich: "tag", ende: "nie", bis: "", anzahl: 10, unbekannt: false };
  if (!rrule) return r;
  const t = regelZerlegen(rrule);
  r.wdh = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(t.FREQ) ? t.FREQ : "";
  r.intervall = Math.max(1, parseInt(t.INTERVAL || "1", 10) || 1);
  const tage = (t.BYDAY || "").split(",").filter(Boolean);
  const an = CODES.filter((c) => tage.includes(c));
  if (r.wdh === "WEEKLY") r.tage = an;
  if (r.wdh === "DAILY") r.tage = an.length ? an : [...CODES]; // täglich ohne Wochentage = alle 7 angehakt
  if (r.wdh === "MONTHLY" && tage.length === 1 && /^[+-]?\d+[A-Z]{2}$/.test(tage[0])) r.monatlich = "wochentag";
  if (t.UNTIL) {
    r.ende = "datum";
    r.bis = untilDatum(t.UNTIL, tz);
  } else if (t.COUNT) {
    r.ende = "anzahl";
    r.anzahl = parseInt(t.COUNT, 10) || 10;
  }
  const bekannt = ["FREQ", "INTERVAL", "BYDAY", "UNTIL", "COUNT", "WKST"];
  r.unbekannt =
    !r.wdh ||
    Object.keys(t).some((k) => !bekannt.includes(k)) ||
    (r.wdh === "WEEKLY" && an.length !== tage.length) ||
    (r.wdh === "DAILY" && tage.length > 0 && an.length !== tage.length) ||
    (r.wdh === "YEARLY" && tage.length > 0) ||
    (r.wdh === "MONTHLY" && tage.length > 0 && r.monatlich !== "wochentag");
  return r;
}

// Fahrzeuge aus der Integration: [{name, laden}] – laden = mit Ladeplanung (Ladeziel, „zuhause nur Sonne“)
export function fahrzeugeAus(liste) {
  const l = Array.isArray(liste)
    ? liste.filter((x) => x && String(x.name || "").trim()).map((x) => ({ name: String(x.name).trim(), laden: !!x.laden }))
    : [];
  return l.length ? l : [{ name: "E-Auto", laden: true }];
}

export function fahrzeugLaden(name, fahrzeuge) {
  const f = (fahrzeuge || []).find((x) => x.name === name);
  return f ? f.laden : true;
}

function rxText(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Welches Fahrzeug steht vorne im Titel? Der volle Name – oder, wenn eindeutig, sein erstes Wort
// (ältere Titel wie „Kombi Alex …“ für „Kombi Diesel“). Unbekannt: das erste Fahrzeug, der ganze Titel bleibt Zusatz.
export function fahrzeugImTitel(titel, fahrzeuge) {
  const t = String(titel || "");
  const l = fahrzeugeAus(fahrzeuge);
  const passt = (vorsatz) =>
    new RegExp("^\\s*" + String(vorsatz).trim().split(/\s+/).map(rxText).join("\\s+") + "(?![\\p{L}\\d])", "iu").exec(t);
  const voll = l
    .map((f) => ({ f, m: passt(f.name) }))
    .filter((x) => x.m)
    .sort((a, b) => b.m[0].length - a.m[0].length)[0];
  if (voll) return { fahrzeug: voll.f, rest: t.slice(voll.m[0].length), unbekannt: false };
  const erste = l.map((f) => f.name.split(/\s+/)[0].toLowerCase());
  for (const f of l) {
    const wort = f.name.split(/\s+/)[0];
    if (wort === f.name || erste.filter((x) => x === wort.toLowerCase()).length !== 1) continue;
    const m = passt(wort);
    if (m) return { fahrzeug: f, rest: t.slice(m[0].length), unbekannt: false };
  }
  return { fahrzeug: l[0], rest: t, unbekannt: true };
}

const KEIN_NAME = ["nicht", "zuhause", "zu", "nach", "nur", "ohne", "keine"];
const OHNE_NAVI_RX = /(ohne|keine)\s+navi(gation)?(?![\p{L}])/iu;

// Fahrzeug, Person, „zuhause nur Sonne“ (alt: „zu Hause nur Sonne“, „nicht laden“), Ladeziel, „ohne Navi“ und übriger
// Titeltext aus Titel und Beschreibung. Ladeziel: Zahl = „NN%“, -1 = „nach Strecke“, 0 = ohne Angabe (zählt als 100 %).
export function titelInfo(summary, description, fahrzeuge) {
  const titel = String(summary || "");
  const gesamt = titel + " " + String(description || "");
  const { fahrzeug, rest, unbekannt } = fahrzeugImTitel(titel, fahrzeuge);
  const laden = !!fahrzeug.laden;
  let person = "";
  let zusatz = rest;
  if (!unbekannt) {
    const pm = /^\s*:?\s*([\p{L}][\p{L}\-]*)/u.exec(rest);
    if (pm && !KEIN_NAME.includes(pm[1].toLowerCase())) {
      person = pm[1];
      zusatz = rest.slice(pm[0].length);
    }
  }
  const nichtLaden = laden && /nicht\s+laden|nur\s+sonne/i.test(gesamt);
  const zm = /(\d{1,3})\s*%/.exec(gesamt);
  const strecke = /nach\s+strecke/i.test(gesamt);
  const ziel = !laden || nichtLaden ? 0 : zm ? parseInt(zm[1], 10) : strecke ? -1 : 0;
  if (laden) zusatz = zusatz.replace(/(zu\s*hause\s+)?(nicht\s+laden|nur\s+sonne)/i, "").replace(/\d{1,3}\s*%/, "").replace(/nach\s+strecke/i, "");
  const ohneNavi = OHNE_NAVI_RX.test(gesamt);
  zusatz = zusatz.replace(OHNE_NAVI_RX, "").replace(/\s+/g, " ").trim();
  return { person, nichtLaden, ziel, zusatz, fahrzeug: fahrzeug.name, laden, ohneNavi };
}

// Titel so, wie fahrtenkalender.fahrt_speichern ihn schreibt
export function titelBauen(person, nichtLaden, ziel, zusatz, fahrzeug, fahrzeuge, ohneNavi = false) {
  const l = fahrzeugeAus(fahrzeuge);
  const f = l.find((x) => x.name === fahrzeug) || l[0];
  const teile = [f.name];
  const p = String(person || "").trim();
  if (p) teile.push(p);
  if (f.laden) {
    if (nichtLaden) teile.push("zuhause nur Sonne");
    else if (ziel > 0) teile.push(`${ziel}%`);
    else if (ziel < 0) teile.push("nach Strecke");
  }
  if (ohneNavi) teile.push("ohne Navi");
  const z = String(zusatz || "").trim();
  if (z) teile.push(z);
  return teile.join(" ");
}

// Termin aus der Kalender-Schnittstelle von Home Assistant aufbereiten
export function eventAufbereiten(roh, fahrzeuge) {
  const s = roh.start || {};
  const e = roh.end || {};
  const ganztag = !!s.date && !s.dateTime;
  const startRoh = s.dateTime || s.date || "";
  const datum = startRoh.slice(0, 10);
  const zeit = ganztag ? "" : startRoh.slice(11, 16);
  let dauerMin = 120;
  if (!ganztag && s.dateTime && e.dateTime) {
    const d = Math.round((Date.parse(e.dateTime) - Date.parse(s.dateTime)) / 60000);
    if (d > 0) dauerMin = d;
  }
  const info = titelInfo(roh.summary, roh.description, fahrzeuge);
  return {
    uid: roh.uid || "",
    rid: roh.recurrence_id || "",
    rrule: roh.rrule || "",
    serie: !!(roh.rrule || roh.recurrence_id),
    titel: roh.summary || "",
    notiz: roh.description || "",
    ort: roh.location || "",
    ganztag,
    datum,
    zeit,
    endeZeit: !ganztag && e.dateTime ? e.dateTime.slice(11, 16) : "",
    dauerMin,
    endMs: e.dateTime ? Date.parse(e.dateTime) : NaN,
    sort: datum + " " + (ganztag ? "00:00" : zeit),
    ...info,
    key: [roh.uid || "", roh.recurrence_id || "", startRoh].join("|"),
  };
}

export function routeUrl(ort, navigieren) {
  return "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(ort) + "&travelmode=driving" + (navigieren ? "&dir_action=navigate" : "");
}

// ---------- Fahrziel: Favoriten und zuletzt genutzte Ziele ----------
export function ortNorm(s) {
  return String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function favoritenAus(st) {
  const l = st && st.attributes && Array.isArray(st.attributes.liste) ? st.attributes.liste : [];
  return l.filter((x) => x && x.name && x.ort).map((x) => ({ name: String(x.name), ort: String(x.ort), n: Number(x.n) || 0 }));
}

// Zuletzt genutzte Ziele (Attribut zuletzt der Favoriten oder routen eines eigenen Sensors): neueste zuerst,
// ohne Favoriten und ohne offensichtliche Fehltreffer (Kürzel wie „Ta“, über 1.000 km)
export function zuletztAus(st, fav, max = 6) {
  const a = (st && st.attributes) || {};
  const r = Array.isArray(a.zuletzt) ? a.zuletzt : a.routen && typeof a.routen === "object" ? Object.values(a.routen) : [];
  const favOrte = new Set((fav || []).map((x) => ortNorm(x.ort)));
  return r
    .filter((x) => x && x.ort && String(x.ort).trim().length >= 4 && !favOrte.has(ortNorm(x.ort)) && !(Number(x.km) > 1000))
    .sort((a, b) => String(b.zeit || "").localeCompare(String(a.zeit || "")))
    .slice(0, max)
    .map((x) => ({ ort: String(x.ort).trim() }));
}

// Favorit zur Adresse – oder zum Namen, falls jemand nur „TA“ ins Feld tippt
export function favFuerOrt(ort, fav) {
  const n = ortNorm(ort);
  if (!n) return null;
  const l = fav || [];
  return l.find((x) => ortNorm(x.ort) === n) || l.find((x) => ortNorm(x.name) === n) || null;
}

// Was ins Fahrziel des Termins kommt: beim Namen eines Favoriten dessen volle Adresse
export function ortFuerTermin(ort, fav) {
  const s = String(ort || "").trim();
  const x = favFuerOrt(s, fav);
  return x ? x.ort : s;
}

export function ortKurz(ort, max = 24) {
  const s = String(ort || "").trim();
  const k = s.split(",")[0].trim() || s;
  return k.length > max ? k.slice(0, max - 1) + "…" : k;
}

export function ortExtraHtml(d, m) {
  const f = d.f;
  const roh = d.favListe || m.favoriten || [];
  const fav = ortNachHaeufigkeit(roh, ortHaeufig(m.routenSt, roh)); // ab 1.18.1: auch die ★-Knöpfe nach Häufigkeit
  const zul = zuletztAus(m.routenSt, fav);
  const aktiv = favFuerOrt(f.ort, fav);
  const edit = !!d.favEdit && fav.length > 0;
  const busy = d.favBusy ? " disabled" : "";
  let h = "";
  if (fav.length) {
    h += `<div class="orte"><span class="olbl" title="Favoriten">${icon("mdi:star")}</span>${fav.map((x) => edit
      ? `<button class="ort weg" data-a="favWeg" data-v="${esc(x.name)}" title="${esc(x.name)} löschen"${busy}>${esc(x.name)} ${icon("mdi:close")}</button>`
      : `<button class="ort${aktiv === x ? " an" : ""}" data-a="ortWahl" data-v="${esc(x.ort)}" title="${esc(x.ort)}">${esc(x.name)}</button>`).join("")}<button class="ort leise" data-a="favEdit" title="${edit ? "Fertig" : "Favoriten bearbeiten"}"${busy}>${edit ? "Fertig" : icon("mdi:pencil")}</button></div>`;
  }
  if (zul.length && !edit) {
    h += `<div class="orte"><span class="olbl" title="Zuletzt genutzt">${icon("mdi:history")}</span>${zul.map((x) =>
      `<button class="ort leise${ortNorm(f.ort) === ortNorm(x.ort) ? " an" : ""}" data-a="ortWahl" data-v="${esc(x.ort)}" title="${esc(x.ort)}">${esc(ortKurz(x.ort))}</button>`).join("")}</div>`;
  }
  if (d.favForm) {
    h += `<div class="zeile favform"><label>Name</label><input type="text" class="voll" data-f="favName" value="${esc(f.favName || "")}" maxlength="40" placeholder="kurz, z. B. Oma" enterkeyhint="done"><button class="btn haupt" data-a="favSpeichern"${busy}>Merken</button><button class="btn" data-a="favAbbr"${busy}>Abbrechen</button></div>`;
  }
  const ziel = aktiv ? aktiv.ort : String(f.ort || "").trim();
  const knoepfe = [];
  if (!d.favForm && !aktiv && ziel.length >= 3) knoepfe.push(`<button class="btn mini" data-a="favNeu">${icon("mdi:star-outline")} Als Favorit merken</button>`);
  if (ziel) knoepfe.push(`<a href="${esc(routeUrl(ziel, false))}" target="_blank" rel="noopener">${icon("mdi:directions")} Route in Google Maps</a>`);
  if (knoepfe.length) h += `<div class="zeile rechts">${knoepfe.join("")}</div>`;
  if (d.favFehler) h += `<div class="fehler">${esc(d.favFehler)}</div>`;
  return h;
}

// Wie oft ein Fahrziel schon eingetragen wurde: { normierter Ort: Anzahl } aus „zuletzt“ (gezählt ab 1.18.0)
export function ortHaeufig(st, fav) {
  const a = (st && st.attributes) || {};
  const r = Array.isArray(a.zuletzt) ? a.zuletzt : a.routen && typeof a.routen === "object" ? Object.values(a.routen) : [];
  const n = {};
  for (const x of [...r, ...(fav || [])]) if (x && x.ort) n[ortNorm(x.ort)] = Math.max(n[ortNorm(x.ort)] || 0, Number(x.n) || 0);
  return n;
}

// Liste nach Häufigkeit: das am öftesten eingetragene Ziel zuerst, bei gleicher Zahl bleibt die bisherige Reihenfolge
export function ortNachHaeufigkeit(liste, n) {
  return (liste || []).map((x, i) => [x, i]).sort((a, b) => (n[ortNorm(b[0].ort)] || 0) - (n[ortNorm(a[0].ort)] || 0) || a[1] - b[1]).map((x) => x[0]);
}

// Vorschläge beim Tippen nach Häufigkeit: erst die Favoriten, dann die übrigen Ziele – jeweils das am öftesten
// eingetragene zuerst; bei gleicher Zahl bleibt die bisherige Reihenfolge (Favoriten wie angelegt, sonst das neueste).
export function ortDatalist(d, m) {
  const roh = d.favListe || m.favoriten || [];
  const n = ortHaeufig(m.routenSt, roh);
  const fav = ortNachHaeufigkeit(roh, n);
  const zul = ortNachHaeufigkeit(zuletztAus(m.routenSt, fav, 12), n);
  return fav.map((x) => `<option value="${esc(x.ort)}" label="★ ${esc(x.name)}"></option>`).join("") +
    zul.map((x) => `<option value="${esc(x.ort)}"></option>`).join("");
}

// Monatsraster ab Montag; „erster“ = "JJJJ-MM-01"
export function monatsRaster(erster) {
  const monat = erster.slice(0, 7);
  const tage = [];
  let d = dAdd(erster, -dWt(erster));
  for (let i = 0; i < 42; i++) {
    tage.push(d);
    d = dAdd(d, 1);
  }
  while (tage.length > 28 && tage.slice(-7).every((x) => x.slice(0, 7) !== monat)) tage.splice(-7);
  return tage;
}

export function monatlichTexte(datum) {
  const tag = parseInt(datum.slice(8, 10), 10);
  const n = Math.floor((tag - 1) / 7) + 1;
  const wt = WT_LANG[dWt(datum)];
  return { tag: `jeden Monat am ${tag}.`, wochentag: n === 5 ? `jeden letzten ${wt}` : `jeden ${n}. ${wt}` };
}

export function ladeText(ev, mehrereLadend) {
  if (!ev.laden) return ev.fahrzeug || "ohne Laden";
  const t = ev.nichtLaden ? "zuhause nur Sonne" : ev.ziel > 0 ? `${ev.ziel}%` : ev.ziel < 0 ? "nach Strecke" : "100%";
  return mehrereLadend && ev.fahrzeug ? `${ev.fahrzeug} · ${t}` : t;
}

// Zeitraum der Liste als Text: „10 Tage“, „3 Wochen“ (dativ: „10 Tagen“)
export function zeitraumText(tage, dativ) {
  const t = Number(tage);
  if (t >= 14 && t % 7 === 0) return `${t / 7} Wochen`;
  if (t === 1) return "1 Tag";
  return `${t} ${dativ ? "Tagen" : "Tage"}`;
}

// Womit die Karte öffnet: Angabe in der Karte, sonst Einstellung der Integration, sonst Liste mit 10 Tagen
export function standardTage(cfg, int) {
  const k = parseInt(cfg && cfg.tage, 10);
  if (k > 0) return Math.min(k, 366);
  const i = parseInt(int && int.tage, 10);
  return i > 0 ? Math.min(i, 366) : 10;
}

export function standardAnsicht(cfg, int) {
  const a = (cfg && cfg.ansicht) || (int && int.ansicht) || "";
  return a === "monat" ? "monat" : "liste";
}

export function zeitraumListe(tage) {
  const l = ZEITRAEUME.slice();
  if (!l.includes(Number(tage))) l.push(Number(tage));
  return l.sort((a, b) => a - b);
}

// ---------- Datum schnell wählen (Heute / Morgen) ----------

// Nächste sinnvolle Abfahrt heute: jetzt + 15 min, auf die Viertelstunde aufgerundet ("" = erst nach Mitternacht)
export function naechsteAbfahrt(jetztZeit) {
  const [h, mi] = String(jetztZeit || "").split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(mi)) return "";
  const min = Math.ceil((h * 60 + mi + 15) / 15) * 15;
  return min >= 24 * 60 ? "" : `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

// Abfahrt einer neuen Fahrt an „datum“: heute und schon vorbei → nächste sinnvolle Uhrzeit, sonst unverändert
export function zeitFuerTag(datum, zeit, heute) {
  if (datum !== heute.datum || String(zeit || "") > heute.zeit) return zeit;
  return naechsteAbfahrt(heute.zeit) || zeit;
}

// Knöpfe „Heute“ / „Morgen“ unter dem Datum; der passende ist hervorgehoben
export function datumSchnellHtml(f, m) {
  const h = m.heute.datum;
  const knopf = (n, text) => {
    const d = dAdd(h, n);
    return `<button data-a="datumSchnell" data-v="${n}" class="${f.datum === d ? "an" : ""}" title="${esc(datumLang(d))}">${text}</button>`;
  };
  return `<div class="zeile schnell"><span class="lbl"></span><div class="seg">${knopf(0, "Heute")}${knopf(1, "Morgen")}</div></div>`;
}

// ---------- Gelöschte Fahrten (Papierkorb, 10 Tage) ----------

export function papierkorbAus(st) {
  const l = st && st.attributes && Array.isArray(st.attributes.liste) ? st.attributes.liste : [];
  return l.filter((x) => x && x.id);
}

export function papierkorbTage(st) {
  const t = Number(st && st.attributes && st.attributes.tage);
  return t > 0 ? t : 10;
}

export function umfangText(x, tz) {
  const regel = x.regel ? regelText(x.regel, tz) : "";
  if (x.umfang === "einzeln") return "nur dieser Termin der Serie" + (regel ? ` (${regel})` : "");
  if (x.umfang === "ab_hier") return "dieser und alle folgenden Termine" + (regel ? ` (${regel})` : "");
  if (x.umfang === "serie") return "ganze Serie" + (regel ? `: ${regel}` : "");
  return "";
}

export function pkZeileHtml(x, m) {
  const info = titelInfo(x.titel, "", m.fahrzeuge);
  const tag = x.datum ? datumKurz(x.datum) : "";
  const uhr = x.ganztag ? "ganztägig" : x.zeit || "";
  let wann;
  if (x.umfang === "serie") wann = [umfangText(x, m.tz), uhr].filter(Boolean).join(" · ");
  else if (x.umfang === "ab_hier") wann = [tag ? `ab ${tag} ${uhr}`.trim() : "", umfangText(x, m.tz)].filter(Boolean).join(" · ");
  else wann = [`${tag} ${uhr}`.trim(), umfangText(x, m.tz)].filter(Boolean).join(" · ");
  const gel = x.geloescht ? jetztIn(m.tz, new Date(Date.parse(x.geloescht))) : null;
  const bis = x.bis ? jetztIn(m.tz, new Date(Date.parse(x.bis))) : null;
  const vorbei = (x.umfang === "einzeln" || x.umfang === "termin") && x.datum && x.datum < m.heute.datum;
  const fv = x.ort ? favFuerOrt(x.ort, m.favoriten) : null;
  const busy = m.pkBusy ? " disabled" : "";
  return `<div class="ev pk${vorbei ? " vorbei" : ""}${info.nichtLaden || !info.laden ? " ohne" : ""}" style="--farbe:${farbeFuer(info.person, m.cfg)}">
  <div class="mitte">
    <div class="z1"><span class="wer">${esc(info.person || "–")}</span><span class="badge${!info.laden ? " as" : info.nichtLaden ? " nl" : info.ziel >= 0 ? " ld" : ""}">${esc(ladeText(info, m.mehrereLadend))}</span>${info.ohneNavi ? `<span class="zusatz">ohne Navi</span>` : ""}${info.zusatz ? `<span class="zusatz">${esc(info.zusatz)}</span>` : ""}</div>
    <div class="z2">${icon(x.umfang === "serie" || x.umfang === "ab_hier" ? "mdi:repeat" : "mdi:calendar")}<span>${esc(wann)}</span></div>
    ${x.ort ? `<div class="z2">${icon(fv ? "mdi:star" : "mdi:map-marker")}<span title="${esc(x.ort)}">${esc(fv ? fv.name : x.ort)}</span></div>` : ""}
    <div class="z3">gelöscht ${gel ? esc(datumKurz(gel.datum) + " " + gel.zeit) : ""}${bis ? " · wiederherstellbar bis " + esc(datumKurz(bis.datum)) : ""}${vorbei ? " · liegt in der Vergangenheit" : ""}</div>
  </div>
  <button class="knopf wh" data-a="wiederher" data-v="${esc(x.id)}"${busy}>${m.pkBusy === x.id ? "Hole zurück …" : icon("mdi:restore") + "Wiederherstellen"}</button>
</div>`;
}

export function geloeschtHtml(m) {
  const l = m.papierkorb || [];
  let html = `<div class="pk-kopf">${icon("mdi:delete-restore")}<span>Gelöschte Fahrten bleiben ${m.pkTage} Tage hier und lassen sich wiederherstellen – auch übersprungene Serientermine und beendete Serien.</span></div>`;
  if (!l.length) return html + `<div class="leer">Keine gelöschten Fahrten.<br><button class="knopf" data-a="ansicht" data-v="${esc(m.ansichtVorher || "liste")}">Zurück</button></div>`;
  for (const x of l) html += pkZeileHtml(x, m);
  return html;
}

function opt(wert, text, aktuell) {
  return `<option value="${esc(wert)}"${String(wert) === String(aktuell) ? " selected" : ""}>${esc(text)}</option>`;
}

function icon(name) {
  return `<ha-icon icon="${name}"></ha-icon>`;
}

// Zugeklappte Erklärung; ob offen oder zu, merkt sich die Karte in m.hilfeOffen. Leere Punkte (false, "") fallen weg.
export function hilfeHtml(m, key, titel, punkte, nachsatz = "") {
  const offen = m.hilfeOffen && m.hilfeOffen.has(key);
  return `<details class="pebs-hilfe" data-hilfe="${key}"${offen ? " open" : ""}><summary>${icon("mdi:help-circle-outline")}<span>${titel}</span></summary><div class="pebs-hilfe-text"><ul>${punkte.filter(Boolean).map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div></details>`;
}

export function hilfeAllgemeinHtml(m) {
  const fz = (m.fahrzeuge || []).find((x) => x.laden) || (m.fahrzeuge || [])[0] || { name: "E-Auto" };
  const person = ((m.cfg && m.cfg.personen) || [])[0] || "Alex";
  const beispiel = esc(`${fz.name} ${person} 80%`);
  return hilfeHtml(m, "allgemein", "Wichtig zu wissen", [
    "<b>Einstellungen in Feldern (neu in 1.20):</b> Hinweistexte, übliche Abfahrt, Ladeziel und Startansicht änderst du so: Dashboard bearbeiten (Stift oben rechts), dann bei der Karte „Bearbeiten“. Alles steht dort in Feldern, ohne Code.",
    "<b>Fragezeichen über der Karte (neu in 1.19):</b> Alle Erklärungen stehen hinter dem Fragezeichen rechts über der Karte – oben die zur gerade gezeigten Ansicht (Liste, Monat oder gelöschte Fahrten), darunter das Allgemeine. Ein Tipp auf das Fragezeichen oder auf die grüne Zeile oben oder unten schließt sie wieder. In der Karte selbst stehen sie nicht mehr.",
    "<b>Auf- und Zuklappen (neu in 1.19):</b> Jede aufklappbare Zeile zeigt rechts einen Doppelpfeil und reagiert auf ganzer Breite. Ist sie offen, steht an ihrem Ende die Zeile „Zuklappen“.",
    `Die Fahrten stehen in einem Kalender von Home Assistant${m.google ? " (Google-Kalender)" : ""}. Der Titel sagt, wer mit welchem Fahrzeug fährt und – bei Fahrzeugen mit Ladeplanung – wie weit geladen werden soll, z. B. „${beispiel}“. So liest die Ladeplanung die Fahrten direkt aus dem Kalender.`,
    `Statt einer Prozentzahl geht auch „nach Strecke“ (Ladeziel aus der Strecke) oder „zuhause nur Sonne“: kein Netzstrom für diese Fahrt, etwa weil am Ziel geladen wird – Sonnenüberschuss lädt trotzdem.`,
    `Nach jeder Änderung meldet die Integration das sofort, damit die Ladeplanung neu rechnet. Die Karte lädt nach jeder Änderung – auch von anderen Geräten –, alle 10 Minuten und beim Zurückkehren zur Seite; ⟳ holt die Termine sofort.`,
    m.pkAktiv ? `Gelöschte Fahrten bleiben ${m.pkTage} Tage im Papierkorb (Symbol oben mit der Anzahl) und lassen sich wiederherstellen; direkt nach dem Löschen gibt es zusätzlich „Rückgängig“.` : "",
    `<b>Speichern:</b> Der Knopf in der Maske (Speichern, Merken) blinkt „Wird gespeichert …“. Danach schließt sich die Maske und die Karte meldet, was eingetragen ist – klappt es nicht, bleibt sie offen, der Knopf zeigt rot „✗ Nicht gespeichert“ und der Grund steht in der Maske.`,
    `<b>Markieren und kopieren:</b> Texte und Zahlen lange antippen (Handy, Tablet) oder mit der Maus ziehen bzw. doppelt klicken – dann wie gewohnt kopieren. Solange etwas markiert ist, aktualisiert sich die Karte nicht, damit die Markierung bleibt; danach holt sie es nach.`,
    `<b>Fahrziele nach Häufigkeit (neu in 1.18):</b> Die ★-Favoriten unter dem Feld „Fahrziel“ und die Vorschlagsliste beim Tippen sind nach Häufigkeit geordnet – das am öftesten eingetragene Ziel steht vorn; in der Vorschlagsliste erst die Favoriten, dann die übrigen Ziele. Gezählt wird ab Version 1.18; solange zwei Ziele gleich oft vorkommen, bleibt ihre bisherige Reihenfolge (Favoriten wie angelegt). „Zuletzt genutzt“ daneben bleibt nach Zeit geordnet.`,
    `<b>✕ zum Leeren:</b> Steht in einem Such- oder Eingabefeld etwas, zeigt es rechts ein ✕ – in Suchfeldern immer, in den anderen Feldern, während du darin schreibst (am Rechner auch beim Darüberfahren). Ein Tipp darauf leert das Feld; ein Suchfeld leert sich, ohne dass die Tastatur aufgeht. Strg+Z holt den Text gleich danach zurück. Datum und Uhrzeit haben kein ✕.`,
    `<b>Zuletzt aktualisiert (neu in 1.17):</b> Beim ⟳ steht immer mit Datum und Uhrzeit, wann die Daten zuletzt geholt wurden. Drückst du darauf, dreht es sich, bis es fertig ist – danach steht dort die neue Zeit.`,
    `<b>⟳ Termine neu abholen:</b> Drückst du das ⟳ oben, dreht es sich mit pulsierendem Ring, bis die Termine neu abgeholt sind – danach kurz ein grünes ✓, bei einem Problem ein rotes ⚠. Lädt die Karte von selbst neu, dreht sich das ⟳ ebenfalls.`,
    `<b>Ansicht bleibt stehen (neu in 1.16):</b> Was du antippst, bleibt an seiner Stelle auf dem Bildschirm – auch wenn die Karte neu zeichnet oder kurz lädt. Verschwindet es (etwa weil es erledigt ist), rückt das Nächste an seinen Platz. Aufgeklapptes rollt nur so weit ins Bild, dass sein Anfang zu sehen ist – nie mehr von selbst ganz nach oben. Sobald du selbst rollst, hält die Karte nichts mehr fest.`,
    `<b>Volle Breite:</b> Die Karte nutzt immer die ganze Breite des Fensters – am Handy, am Tablet und am Rechner.`,
  ]);
}

export function hilfeAnsichtHtml(m) {
  const titel = "So funktioniert's";
  if (m.ansicht === "geloescht") return hilfeHtml(m, "geloescht", titel, [
    `Hier stehen gelöschte Fahrten, übersprungene Serientermine und „ab hier“ beendete Serien – ${m.pkTage} Tage lang.`,
    m.google ? `„Wiederherstellen“ holt die Fahrt im Google-Kalender zurück, samt Serie.` : `„Wiederherstellen“ legt die Fahrt im Kalender neu an.`,
    `Das Papierkorb-Symbol oben führt zurück zur vorigen Ansicht.`,
  ]);
  return hilfeHtml(m, "ansicht", titel, [
    `„Liste“ zeigt die nächsten Tage (Zeitraum oben wählbar), „Monat“ ein Monatsraster – einen Tag antippen zeigt seine Fahrten.`,
    `„+ Fahrt“: Datum, Uhrzeit oder ganztägig, wer fährt, Fahrzeug, Ladeziel, Fahrziel und Notiz – auf Wunsch als Serie (täglich, auch nur an bestimmten Wochentagen wie Mo–Fr, wöchentlich, monatlich, jährlich; Ende am Datum oder nach Anzahl). 🔁 markiert Serien.`,
    `Fahrziel schnell wählen: ★-Favoriten (kurze Namen, auf allen Geräten gleich) und zuletzt genutzte Ziele zum Antippen. Im Termin steht immer die volle Adresse – für Route und Navigation.`,
    `Fahrt antippen = bearbeiten. Bei Serien wählst du „nur dieser Termin“ oder „ganze Serie“; beim Löschen „nur diesen Termin (überspringen)“, „diesen und alle folgenden“ oder „ganze Serie“.`,
  ]);
}

// ---------- Darstellung (liefert HTML-Text) ----------

export function farbeFuer(person, cfg) {
  if (cfg.farben && cfg.farben[person]) return cfg.farben[person];
  const i = cfg.personen.indexOf(person);
  return i >= 0 ? STANDARD_FARBEN[i % STANDARD_FARBEN.length] : "var(--secondary-text-color)";
}

export function zeileHtml(ev, m) {
  const vorbei = ev.ganztag ? ev.datum < m.heute.datum : ev.endMs < m.jetztMs;
  const zeit = ev.ganztag ? `<span class="gt">ganztägig</span>` : esc(ev.zeit);
  const regel = ev.rrule ? regelText(ev.rrule, m.tz) : ev.serie ? "Serie, einzeln geändert" : "";
  const fv = ev.ort ? favFuerOrt(ev.ort, m.favoriten) : null;
  return `<div class="ev${vorbei ? " vorbei" : ""}${ev.nichtLaden || !ev.laden ? " ohne" : ""}" style="--farbe:${farbeFuer(ev.person, m.cfg)}" data-a="ev" data-k="${esc(ev.key)}" role="button" tabindex="0">
  <div class="zeit">${zeit}</div>
  <div class="mitte">
    <div class="z1"><span class="wer">${esc(ev.person || "–")}</span><span class="badge${!ev.laden ? " as" : ev.nichtLaden ? " nl" : ev.ziel >= 0 ? " ld" : ""}">${esc(ladeText(ev, m.mehrereLadend))}</span>${ev.ohneNavi ? `<span class="zusatz">ohne Navi</span>` : ""}${ev.zusatz ? `<span class="zusatz">${esc(ev.zusatz)}</span>` : ""}</div>
    ${ev.ort ? `<div class="z2">${icon(fv ? "mdi:star" : "mdi:map-marker")}<span title="${esc(ev.ort)}">${esc(fv ? fv.name : ev.ort)}</span></div>` : ""}
    ${regel ? `<div class="z2">${icon("mdi:repeat")}<span>${esc(regel)}</span></div>` : ""}
    ${ev.notiz ? `<div class="z3">${esc(ev.notiz)}</div>` : ""}
  </div>
  ${ev.ort ? `<a class="nav" href="${esc(routeUrl(ev.ort, false))}" target="_blank" rel="noopener" title="Route in Google Maps" data-a="link">${icon("mdi:directions")}</a>` : ""}
</div>`;
}

export function listeHtml(m) {
  const h = m.heute.datum;
  const bis = dAdd(h, m.tage);
  const evs = m.events.filter((e) => e.datum >= h && e.datum < bis);
  const naechster = zeitraumListe(m.tage).find((t) => t > m.tage);
  const mehr = naechster ? `<button class="mehr" data-a="mehr" data-pebs-weiter data-v="${naechster}">Mehr anzeigen (${zeitraumText(naechster)})</button>` : "";
  if (!evs.length) {
    return `<div class="leer">Keine Fahrten in den nächsten ${zeitraumText(m.tage, true)}.<br><button class="knopf" data-a="neu">${icon("mdi:plus")}Fahrt eintragen</button></div>${mehr}`;
  }
  let html = "";
  let tag = "";
  for (const ev of evs) {
    if (ev.datum !== tag) {
      tag = ev.datum;
      const vorsatz = tag === h ? "Heute · " : tag === dAdd(h, 1) ? "Morgen · " : "";
      html += `<div class="tag-kopf${tag === h ? " heute" : ""}">${vorsatz}${esc(datumKurz(tag))}</div>`;
    }
    html += zeileHtml(ev, m);
  }
  html += mehr;
  return html;
}

export function monatHtml(m) {
  const tage = monatsRaster(m.monat);
  const monat = m.monat.slice(0, 7);
  const proTag = {};
  for (const ev of m.events) (proTag[ev.datum] = proTag[ev.datum] || []).push(ev);
  const [y, mo] = m.monat.split("-").map(Number);
  let html = `<div class="mkopf">
  <button class="icon" data-a="monat" data-v="-1" title="Vormonat">${icon("mdi:chevron-left")}</button>
  <span class="mname">${MONATE[mo - 1]} ${y}</span>
  <button class="icon" data-a="monat" data-v="1" title="Nächster Monat">${icon("mdi:chevron-right")}</button>
  <button class="klein" data-a="monat" data-v="0">Heute</button>
</div><div class="raster">${WT.map((w) => `<div class="wt">${w}</div>`).join("")}`;
  for (const d of tage) {
    const evs = proTag[d] || [];
    const kl = ["zelle"];
    if (d.slice(0, 7) !== monat) kl.push("fremd");
    if (d === m.heute.datum) kl.push("heute");
    if (d === m.tag) kl.push("wahl");
    const chips = evs.slice(0, 3).map((ev) =>
      `<span class="chip${ev.nichtLaden || !ev.laden ? " nl" : ""}" style="--farbe:${farbeFuer(ev.person, m.cfg)}">${ev.ganztag ? "ganzt." : esc(ev.zeit)}</span>`).join("");
    const mehr = evs.length > 3 ? `<span class="plus">+${evs.length - 3}</span>` : "";
    html += `<button class="${kl.join(" ")}" data-a="tag" data-v="${d}"><span class="nr">${parseInt(d.slice(8, 10), 10)}</span>${chips}${mehr}</button>`;
  }
  html += `</div>`;
  const evs = proTag[m.tag] || [];
  html += `<div class="tag-kopf${m.tag === m.heute.datum ? " heute" : ""}">${esc(datumLang(m.tag))}</div>`;
  html += evs.length ? evs.map((ev) => zeileHtml(ev, m)).join("") : `<div class="leer klein">Keine Fahrt an diesem Tag.</div>`;
  if (m.tag >= m.heute.datum) html += `<button class="mehr" data-a="neu" data-v="${m.tag}">${icon("mdi:plus")} Fahrt an diesem Tag</button>`;
  return html;
}

export function karteHtml(m) {
  const rueck = m.rueckId ? ` <button class="klein" data-a="wiederher" data-v="${esc(m.rueckId)}"${m.pkBusy ? " disabled" : ""}>Rückgängig</button>` : "";
  const status = m.fehler
    ? `<div class="status fehler">${esc(m.fehler)}</div>`
    : m.meldung
      ? `<div class="status ${m.meldungFehler ? "fehler" : "ok"}">${esc(m.meldung)}${rueck}</div>`
      : "";
  const n = (m.papierkorb || []).length;
  const imPk = m.ansicht === "geloescht";
  const pkKnopf = n || imPk
    ? `<button class="icon pk${imPk ? " an" : ""}" data-a="ansicht" data-v="${imPk ? esc(m.ansichtVorher || "liste") : "geloescht"}" title="Gelöschte Fahrten (${m.pkTage} Tage wiederherstellbar)">${icon("mdi:delete-restore")}${n ? `<span class="zahl">${n}</span>` : ""}</button>`
    : "";
  return `<ha-card>
<div class="kopf">
  ${m.cfg.titel ? `<div class="titel">${esc(m.cfg.titel)}</div>` : ""}
  <div class="seg">
    <button data-a="ansicht" data-v="liste" class="${m.ansicht === "liste" ? "an" : ""}">Liste</button>
    <button data-a="ansicht" data-v="monat" class="${m.ansicht === "monat" ? "an" : ""}">Monat</button>
  </div>
  ${m.ansicht === "liste" ? `<select class="zeitraum" data-z="tage" title="Zeitraum der Liste">${zeitraumListe(m.tage).map((t) => opt(t, zeitraumText(t), m.tage)).join("")}</select>` : ""}
  <span class="spacer"></span>
  ${pkKnopf}
  <button class="icon" data-a="laden" data-pebs-ak${m.laedt ? '="laeuft"' : ""} title="Termine neu abholen">${icon("mdi:refresh")}</button>
  <button class="knopf" data-a="neu">${icon("mdi:plus")}Fahrt</button>
</div>
${status}
${m.geladenUm ? `<div class="pebs-stand">${pebsStand(m.geladenUm)}</div>` : ""}
<div class="inhalt">${imPk ? geloeschtHtml(m) : m.ansicht === "monat" ? monatHtml(m) : listeHtml(m)}</div>
</ha-card>`;
}

// Kurztext für „täglich“ mit abgewählten Wochentagen, z. B. „werktags“ oder „täglich außer So“ ("" = jeden Tag)
export function taeglichText(f) {
  const an = CODES.filter((c) => (f.tage || []).includes(c));
  if (f.wdh !== "DAILY" || !an.length || an.length === 7) return "";
  const n = Math.max(1, parseInt(f.intervall, 10) || 1);
  return regelText(`FREQ=DAILY${n > 1 ? ";INTERVAL=" + n : ""};BYDAY=${an.join(",")}`);
}

export function wdhHtml(f, serieModus) {
  const n = FREQ_NAMEN[f.wdh] || ["", "", ""];
  const mt = monatlichTexte(f.datum || "2026-01-01");
  let html = `<div class="abschnitt">Wiederholung</div>
<div class="zeile"><label>Wiederholen</label><select data-f="wdh">
  ${serieModus ? "" : opt("", "Nein", f.wdh)}${opt("DAILY", "Täglich", f.wdh)}${opt("WEEKLY", "Wöchentlich", f.wdh)}${opt("MONTHLY", "Monatlich", f.wdh)}${opt("YEARLY", "Jährlich", f.wdh)}
</select></div>`;
  if (!f.wdh) return html;
  html += `<div class="zeile"><label>Alle</label><input type="number" inputmode="numeric" min="1" max="52" data-f="intervall" value="${esc(f.intervall)}" class="schmal"><span>${Number(f.intervall) === 1 ? n[2] : n[1]}</span></div>`;
  if (f.wdh === "WEEKLY" || f.wdh === "DAILY") {
    html += `<div class="zeile"><label>An</label><div class="chips">${CODES.map((c, i) =>
      `<button data-a="wtag" data-v="${c}" class="${f.tage.includes(c) ? "an" : ""}">${WT[i]}</button>`).join("")}</div></div>`;
  }
  const tt = taeglichText(f);
  if (tt) html += `<div class="info klein">Ergibt: ${esc(tt)}</div>`;
  if (f.wdh === "MONTHLY") {
    html += `<div class="zeile"><label>Monatlich</label><select data-f="monatlich">${opt("tag", mt.tag, f.monatlich)}${opt("wochentag", mt.wochentag, f.monatlich)}</select></div>`;
  }
  html += `<div class="zeile"><label>Endet</label><select data-f="ende">${opt("nie", "nie", f.ende)}${opt("datum", "am Datum", f.ende)}${opt("anzahl", "nach Anzahl", f.ende)}</select>`;
  if (f.ende === "datum") html += `<input type="date" data-f="bis" value="${esc(f.bis)}">`;
  if (f.ende === "anzahl") html += `<input type="number" inputmode="numeric" min="1" max="500" data-f="anzahl" value="${esc(f.anzahl)}" class="schmal"><span>Fahrten</span>`;
  html += `</div>`;
  return html;
}

export function dialogHtml(d, m) {
  const f = d.f;
  const ev = d.ev;
  const busy = d.busy ? " disabled" : "";
  const kopf = (titel) => `<div class="kopf"><h2>${esc(titel)}</h2><button class="icon" data-a="zu" title="Schließen"${busy}>${icon("mdi:close")}</button></div>`;
  if (d.schritt === "loeschen") {
    const was = `${ev.titel || "Fahrt"} am ${datumKurz(ev.datum)}${ev.ganztag ? "" : " " + ev.zeit}`;
    const wahl = ev.serie
      ? `<button class="btn" data-a="del" data-v="einzeln"${busy}>${icon("mdi:debug-step-over")} Nur diesen Termin (überspringen)</button>
         <button class="btn" data-a="del" data-v="ab_hier"${busy}>${icon("mdi:arrow-collapse-right")} Diesen und alle folgenden</button>
         <button class="btn rot" data-a="del" data-v="serie"${busy}>${icon("mdi:delete")} Ganze Serie löschen</button>`
      : `<button class="btn rot" data-a="del" data-v="einzeln"${busy}>${icon("mdi:delete")} Ja, löschen</button>`;
    return `${kopf(ev.serie ? "Serientermin löschen" : "Fahrt löschen")}
<div class="inhalt"><p>${esc(was)}</p><div class="wahl">${wahl}</div>
${m.pkAktiv ? `<div class="info klein">Gelöschte Fahrten lassen sich ${m.pkTage} Tage lang wiederherstellen (Papierkorb-Symbol oben in der Karte).</div>` : ""}${d.busy ? `<div class="info">Lösche …</div>` : ""}${d.fehler ? `<div class="fehler">${esc(d.fehler)}</div>` : ""}</div>
<div class="fuss"><span class="spacer"></span><button class="btn" data-a="zurueck"${busy}>Zurück</button></div>`;
  }
  const neu = d.modus === "neu";
  const serie = !neu && ev.serie;
  const serieModus = serie && f.umfang === "serie";
  const zeigeDatum = !serieModus;
  const zeigeWdh = neu || !serie || serieModus;
  const ziele = [];
  for (let z = 20; z <= 100; z += 5) ziele.push(z);
  if (f.ziel > 0 && !ziele.includes(Number(f.ziel))) ziele.push(Number(f.ziel));
  const zielWahl = Number(f.ziel) === 0 ? 100 : Number(f.ziel); // ohne Angabe zählt als 100 %
  ziele.sort((a, b) => a - b);
  const regel = serie ? (ev.rrule ? regelText(ev.rrule, m.tz) : f.rruleOrig ? regelText(f.rruleOrig, m.tz) : "") : "";
  let html = kopf(neu ? "Neue Fahrt" : "Fahrt bearbeiten");
  html += `<div class="inhalt">`;
  if (serie) {
    html += `<div class="info">${icon("mdi:repeat")} Serie${regel ? ": " + esc(regel) : ""}${ev.rrule ? "" : " – dieser Termin wurde einzeln geändert"}</div>
<div class="seg breit"><button data-a="umfang" data-v="einzeln" class="${f.umfang === "einzeln" ? "an" : ""}">Nur dieser Termin</button><button data-a="umfang" data-v="serie" class="${serieModus ? "an" : ""}">Ganze Serie</button></div>`;
  }
  if (m.cfg.personen.length) {
    html += `<div class="zeile"><span class="lbl">Wer fährt?</span><div class="seg">${m.cfg.personen.map((p) =>
      `<button data-a="person" data-v="${esc(p)}" class="${f.person === p ? "an" : ""}">${esc(p)}</button>`).join("")}</div></div>`;
  }
  const fz = m.fahrzeuge;
  const laden = fahrzeugLaden(f.fahrzeug, fz);
  if (fz.length > 1) {
    html += `<div class="zeile"><span class="lbl">Fahrzeug</span><div class="seg">${fz.map((x) =>
      `<button data-a="fahrzeug" data-v="${esc(x.name)}" class="${f.fahrzeug === x.name ? "an" : ""}">${esc(x.name)}</button>`).join("")}</div></div>`;
  }
  if (!laden) html += `<div class="info klein">${esc(m.cfg.hinweis_ohne_laden || `${f.fahrzeug}: keine Ladeplanung für diese Fahrt.`)}</div>`;
  html += zeigeDatum
    ? `<div class="zeile"><label>Datum</label><input type="date" data-f="datum" value="${esc(f.datum)}"><span class="klein">${f.datum ? esc(WT_LANG[dWt(f.datum)]) : ""}</span></div>${datumSchnellHtml(f, m)}`
    : `<div class="zeile"><span class="lbl">Datum</span><span class="klein">bleibt bei jeder Fahrt der Serie</span></div>`;
  html += `<label class="schalter"><input type="checkbox" data-f="ganztag"${f.ganztag ? " checked" : ""}><span>Ganztägig</span>${m.cfg.abfahrt_entity ? `<small>Abfahrt dann ${esc(m.abfahrtStd)} Uhr</small>` : ""}</label>`;
  if (!f.ganztag) {
    html += `<div class="zeile"><label>Abfahrt</label><input type="time" data-f="zeit" value="${esc(f.zeit)}"><label class="kurz">Dauer</label><input type="number" inputmode="decimal" min="0.25" max="24" step="0.25" data-f="dauerH" value="${esc(f.dauerH)}" class="schmal"><span>h</span></div>`;
  }
  if (laden) html += `<label class="schalter"><input type="checkbox" data-f="nichtLaden"${f.nichtLaden ? " checked" : ""}><span>Zuhause nur Sonne</span><small>${esc(m.cfg.hinweis_nur_sonne || NUR_SONNE_TEXT)}</small></label>`;
  if (laden && !f.nichtLaden) {
    html += `<div class="zeile"><label>Ladeziel</label><select data-f="ziel">${opt(-1, "Automatisch (nach Strecke)", zielWahl)}${ziele.map((z) => opt(z, z + "%", zielWahl)).join("")}</select></div>`;
  }
  html += `<div class="zeile"><label>Fahrziel</label><input class="voll" type="text" data-f="ort" value="${esc(f.ort)}" placeholder="Adresse, Ort oder Favorit" list="fk-orte" autocomplete="off"></div>`;
  html += `<datalist id="fk-orte">${ortDatalist(d, m)}</datalist><div class="ortextra">${ortExtraHtml(d, m)}</div>`;
  if (m.cfg.navigation || f.ohneNavi) {
    html += `<label class="schalter"><input type="checkbox" data-f="navi"${f.ohneNavi ? "" : " checked"}><span>Navigation</span><small>${esc(m.cfg.hinweis_navigation || NAVI_TEXT)}</small></label>`;
  }
  html += `<div class="zeile"><label>Notiz</label><input class="voll" type="text" data-f="notiz" value="${esc(f.notiz)}" placeholder="optional"></div>`;
  if (f.zusatz) html += `<div class="zeile"><label>Im Titel</label><input class="voll" type="text" data-f="zusatz" value="${esc(f.zusatz)}"></div>`;
  if (zeigeWdh) {
    html += wdhHtml(f, serieModus);
    if (serieModus) {
      if (f.unbekannt) html += `<div class="info">Die Regel „${esc(regel)}“ hat Einstellungen, die das Formular nicht zeigt. Sie bleibt erhalten, solange du an der Wiederholung nichts änderst.</div>`;
      html += `<div class="info">Ändern sich Uhrzeit, Dauer oder Wiederholung der ganzen Serie, setzt ${m.google ? "Google" : "der Kalender"} einzeln geänderte und übersprungene Termine zurück.</div>`;
    }
  }
  html += `<div class="info klein">Titel im Kalender: <b class="vorschau">${esc(titelBauen(f.person, f.nichtLaden, Number(f.ziel) || 0, f.zusatz, f.fahrzeug, m.fahrzeuge, f.ohneNavi))}</b></div>`;
  if (d.fehler) html += `<div class="fehler">${esc(d.fehler)}</div>`;
  html += `</div><div class="fuss">
  ${neu ? "" : `<button class="btn rot" data-a="loeschen"${busy}>${icon("mdi:delete")} Löschen</button>`}
  <span class="spacer"></span>
  <button class="btn" data-a="zu"${busy}>Abbrechen</button>
  <button class="btn haupt" data-a="speichern"${busy}>Speichern</button>
</div>`;
  return html;
}

const KARTEN_CSS = `
:host { display: block; }
ha-card { padding: 12px 12px 10px; }
.kopf { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.titel { font-size: 1.1em; font-weight: 500; width: 100%; }
.spacer { flex: 1; }
.pebs-stand { font-size: 12px; line-height: 1.35; color: var(--secondary-text-color); }
.seg { display: inline-flex; border: 1px solid var(--divider-color); border-radius: 18px; overflow: hidden; }
.seg button { border: 0; background: none; color: var(--primary-text-color); padding: 6px 14px; font: inherit; cursor: pointer; }
.seg button.an { background: var(--primary-color); color: var(--text-primary-color, #fff); }
.knopf { display: inline-flex; align-items: center; gap: 2px; border: 0; border-radius: 18px; padding: 6px 14px 6px 10px; background: var(--primary-color); color: var(--text-primary-color, #fff); font: inherit; cursor: pointer; }
.knopf ha-icon { --mdc-icon-size: 18px; }
.zeitraum { font: inherit; font-size: .9em; color: var(--primary-text-color); background-color: var(--card-background-color, var(--ha-card-background, transparent)); border: 1px solid var(--divider-color); border-radius: 18px; padding: 5px 6px; cursor: pointer; }
.zeitraum option { color: var(--primary-text-color); background-color: var(--card-background-color, var(--ha-card-background, #fff)); }
.icon { border: 0; background: none; color: var(--secondary-text-color); padding: 6px; border-radius: 50%; cursor: pointer; display: inline-flex; }
.icon.dreht ha-icon { animation: dreh 1s linear infinite; }
@keyframes dreh { to { transform: rotate(360deg); } }
.klein { font-size: .85em; }
button.klein { border: 1px solid var(--divider-color); background: none; color: var(--primary-text-color); border-radius: 14px; padding: 3px 10px; font: inherit; font-size: .85em; cursor: pointer; }
.status { font-size: .85em; margin: 8px 2px 0; }
.status.ok { color: var(--success-color, #43a047); }
.fehler { color: var(--error-color, #db4437); }
.tag-kopf { margin: 14px 2px 4px; font-weight: 500; font-size: .9em; color: var(--secondary-text-color); }
.tag-kopf.heute { color: var(--primary-color); }
.ev { display: flex; align-items: flex-start; gap: 10px; padding: 8px 6px 8px 10px; border-radius: 10px; background: var(--secondary-background-color, rgba(127,127,127,.08)); margin: 4px 0; cursor: pointer; border-left: 4px solid var(--farbe); }
.ev.ohne { border-left-style: dashed; }
.ev.vorbei { opacity: .5; }
.zeit { min-width: 3.2em; font-weight: 600; font-variant-numeric: tabular-nums; padding-top: 1px; }
.zeit .gt { font-weight: 400; font-size: .8em; color: var(--secondary-text-color); }
.mitte { flex: 1; min-width: 0; }
.z1 { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.wer { font-weight: 500; }
.badge { font-size: .78em; padding: 1px 8px; border-radius: 10px; background: rgba(127,127,127,.18); white-space: nowrap; }
.badge.ld { background: rgba(67,160,71,.2); }
.badge.nl { background: rgba(251,140,0,.22); }
.badge.as { background: rgba(121,85,72,.25); }
.zusatz { font-size: .85em; color: var(--secondary-text-color); }
.z2, .z3 { display: flex; align-items: center; gap: 4px; font-size: .85em; color: var(--secondary-text-color); margin-top: 2px; min-width: 0; }
.z2 span, .z3 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.z2 ha-icon { --mdc-icon-size: 15px; flex: none; }
.nav { color: var(--primary-color); display: inline-flex; padding: 4px; }
.leer { color: var(--secondary-text-color); padding: 18px 4px; text-align: center; line-height: 2.4; }
.leer.klein { padding: 8px 4px; line-height: 1.4; }
.mehr { display: flex; align-items: center; gap: 4px; margin: 10px auto 2px; background: none; border: 1px solid var(--divider-color); color: var(--primary-text-color); border-radius: 16px; padding: 6px 14px; font: inherit; font-size: .9em; cursor: pointer; }
.mehr ha-icon { --mdc-icon-size: 18px; }
.mkopf { display: flex; align-items: center; gap: 4px; margin: 10px 0 6px; }
.mname { font-weight: 500; min-width: 9em; text-align: center; }
.raster { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; }
.wt { text-align: center; font-size: .72em; color: var(--secondary-text-color); padding: 2px 0; }
.zelle { min-height: 56px; border: 0; background: rgba(127,127,127,.07); border-radius: 6px; padding: 2px; font: inherit; color: var(--primary-text-color); cursor: pointer; display: flex; flex-direction: column; align-items: stretch; gap: 2px; overflow: hidden; }
.zelle.fremd { opacity: .4; }
.zelle.wahl { box-shadow: inset 0 0 0 2px var(--primary-color); }
.nr { font-size: .78em; width: 1.7em; height: 1.7em; display: inline-flex; align-items: center; justify-content: center; align-self: flex-start; }
.zelle.heute .nr { background: var(--primary-color); color: var(--text-primary-color, #fff); border-radius: 50%; }
.chip { font-size: .64em; line-height: 1.35; border-radius: 4px; padding: 0 2px; background: var(--farbe); color: #fff; white-space: nowrap; overflow: hidden; text-align: center; }
.chip.nl { background: transparent; color: var(--primary-text-color); box-shadow: inset 0 0 0 1px var(--farbe); }
.plus { font-size: .64em; color: var(--secondary-text-color); text-align: center; }
ha-icon { --mdc-icon-size: 20px; }
.icon.pk { position: relative; }
.icon.pk.an { color: var(--primary-color); }
.zahl { position: absolute; top: 1px; right: 0; min-width: 16px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: 8px; background: var(--primary-color); color: var(--text-primary-color, #fff); font-size: 10px; line-height: 16px; text-align: center; font-weight: 600; }
.pk-kopf { display: flex; align-items: center; gap: 6px; font-size: .85em; color: var(--secondary-text-color); margin: 10px 2px 6px; }
.pk-kopf ha-icon { --mdc-icon-size: 18px; flex: none; }
.ev.pk { cursor: default; align-items: center; }
.knopf.wh { flex: none; font-size: .85em; padding: 6px 12px 6px 8px; }
.knopf[disabled], button.klein[disabled] { opacity: .5; cursor: default; }
.status button.klein { margin-left: 6px; }
details.pebs-hilfe { border: 1px dashed var(--divider-color); border-radius: 10px; padding: 6px 10px; margin: 8px 0; }
details.pebs-hilfe > summary { cursor: pointer; list-style: none; display: flex; gap: 6px; align-items: center; color: var(--primary-color); font-size: .9em; font-weight: 500; }
details.pebs-hilfe > summary::-webkit-details-marker { display: none; }
details.pebs-hilfe > summary ha-icon { --mdc-icon-size: 18px; flex: none; }
.pebs-hilfe-text { font-size: .88em; line-height: 1.45; padding-top: 6px; color: var(--primary-text-color); }
.pebs-hilfe-text ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
.pebs-hilfe-text p { margin: 6px 0 0; }
.pebs-hilfe-text b { font-weight: 500; }
`;

const DIALOG_CSS = `
.hg { position: fixed; inset: 0; background: rgba(0,0,0,.5); z-index: 10000; display: flex; align-items: flex-end; justify-content: center; }
@media (min-width: 600px) { .hg { align-items: center; } }
.box { background: var(--card-background-color, var(--ha-card-background, #fff)); color: var(--primary-text-color, #212121); width: 100%; max-width: 560px; max-height: 92vh; overflow: auto; border-radius: 16px 16px 0 0; box-shadow: 0 8px 30px rgba(0,0,0,.35); font-family: var(--ha-font-family-body, Roboto, Noto, sans-serif); font-size: 15px; -webkit-overflow-scrolling: touch; }
@media (min-width: 600px) { .box { border-radius: 16px; } }
.kopf { position: sticky; top: 0; background: var(--card-background-color, var(--ha-card-background, #fff)); display: flex; align-items: center; padding: 14px 12px 6px 16px; gap: 8px; z-index: 2; }
.kopf h2 { margin: 0; font-size: 1.15em; font-weight: 500; flex: 1; }
.inhalt { padding: 0 16px 8px; }
.zeile { display: flex; align-items: center; gap: 8px; margin: 10px 0; flex-wrap: wrap; }
.zeile > label, .lbl { min-width: 5.6em; color: var(--secondary-text-color); font-size: .9em; }
.zeile > label.kurz { min-width: 0; margin-left: 6px; }
.zeile.rechts { justify-content: flex-end; margin-top: -4px; }
input, select { font: inherit; font-size: 16px; color: var(--primary-text-color); background: var(--input-fill-color, rgba(127,127,127,.1)); border: 1px solid var(--divider-color, rgba(127,127,127,.3)); border-radius: 8px; padding: 7px 9px; min-width: 0; }
input[type=checkbox] { width: 20px; height: 20px; padding: 0; accent-color: var(--primary-color); flex: none; }
.voll { flex: 1; }
.schmal { width: 5em; }
.schalter { display: flex; align-items: center; gap: 10px; margin: 12px 0; cursor: pointer; flex-wrap: wrap; }
.schalter small { color: var(--secondary-text-color); font-size: .8em; flex-basis: 100%; margin-left: 30px; margin-top: -6px; }
.seg { display: inline-flex; border: 1px solid var(--divider-color, rgba(127,127,127,.3)); border-radius: 18px; overflow: hidden; }
.seg.breit { display: flex; margin: 8px 0 4px; }
.seg.breit button { flex: 1; }
.seg button { border: 0; background: none; color: var(--primary-text-color); padding: 7px 14px; font: inherit; cursor: pointer; }
.seg button.an { background: var(--primary-color); color: var(--text-primary-color, #fff); }
.chips { display: flex; gap: 4px; flex-wrap: wrap; }
.chips button { min-width: 2.6em; padding: 6px 0; border-radius: 16px; border: 1px solid var(--divider-color, rgba(127,127,127,.3)); background: none; color: var(--primary-text-color); font: inherit; cursor: pointer; }
.chips button.an { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); }
.abschnitt { margin: 16px 0 4px; font-weight: 500; font-size: .9em; color: var(--primary-color); border-top: 1px solid var(--divider-color, rgba(127,127,127,.3)); padding-top: 12px; }
.info { display: flex; align-items: center; gap: 6px; font-size: .85em; color: var(--secondary-text-color); background: rgba(127,127,127,.09); border-radius: 8px; padding: 8px 10px; margin: 8px 0; }
.info ha-icon { --mdc-icon-size: 18px; flex: none; }
.info.klein { display: block; }
.klein { font-size: .85em; color: var(--secondary-text-color); }
.fehler { color: var(--error-color, #db4437); font-size: .9em; margin: 8px 0; }
.fuss { position: sticky; bottom: 0; background: var(--card-background-color, var(--ha-card-background, #fff)); display: flex; gap: 8px; padding: 10px 16px 14px; border-top: 1px solid var(--divider-color, rgba(127,127,127,.3)); align-items: center; }
.spacer { flex: 1; }
.btn { display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: 18px; padding: 8px 16px; font: inherit; cursor: pointer; background: rgba(127,127,127,.15); color: var(--primary-text-color); }
.btn ha-icon { --mdc-icon-size: 18px; }
.btn.haupt { background: var(--primary-color); color: var(--text-primary-color, #fff); }
.btn.rot { color: var(--error-color, #db4437); }
.btn[disabled], .icon[disabled] { opacity: .5; cursor: default; }
.icon { border: 0; background: none; color: var(--secondary-text-color); padding: 6px; border-radius: 50%; cursor: pointer; display: inline-flex; }
.wahl { display: flex; flex-direction: column; gap: 8px; margin: 12px 0; }
.wahl .btn { padding: 12px 16px; border-radius: 12px; }
a { color: var(--primary-color); display: inline-flex; align-items: center; gap: 4px; }
a ha-icon { --mdc-icon-size: 18px; }
p { margin: 8px 0; }
.orte { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin: -4px 0 8px; }
.olbl { color: var(--secondary-text-color); display: inline-flex; min-width: 1.4em; }
.olbl ha-icon { --mdc-icon-size: 18px; }
.ort { display: inline-block; max-width: 14em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; border: 1px solid var(--divider-color, rgba(127,127,127,.3)); border-radius: 16px; padding: 5px 12px; background: none; color: var(--primary-text-color); font: inherit; font-size: .9em; line-height: 1.3; cursor: pointer; }
.ort.leise { color: var(--secondary-text-color); }
.ort.an { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); }
.ort.weg { color: var(--error-color, #db4437); border-color: var(--error-color, #db4437); }
.ort ha-icon { --mdc-icon-size: 16px; vertical-align: -3px; }
.ort[disabled] { opacity: .5; cursor: default; }
.btn.mini { padding: 5px 12px; font-size: .9em; }
.zeile.schnell { margin-top: -4px; }
.zeile.schnell .seg button { padding: 6px 16px; }
.zeile.rechts { gap: 14px; }
`;

// Merkzettel im Browser (zuletzt gewählte Person); liest auch die Schlüssel der früheren Karte.
// Ansicht und Zeitraum kommen aus den Einstellungen – frühere Merker dafür werden entfernt.
function vergessen(...schluessel) {
  try { for (const k of schluessel) { localStorage.removeItem("fk_" + k); localStorage.removeItem("mgfk_" + k); } } catch (e) { /* egal */ }
}
function merken(k, v) {
  try { localStorage.setItem("fk_" + k, v); } catch (e) { /* egal */ }
}
function gemerkt(k) {
  try { return localStorage.getItem("fk_" + k) ?? localStorage.getItem("mgfk_" + k) ?? ""; } catch (e) { return ""; }
}

// ---------- Karte ----------

// ------------------------------------------------------------------ Position halten (gleich in allen peBs-Karten)
// Was man antippt, bleibt beim Neuzeichnen der Karte genau an seiner Stelle auf dem Bildschirm – auch wenn sie kurz
// nachlädt (solange hält die Karte ihre Höhe). Verschwindet es (z. B. ein erledigter Eintrag), rückt das Nächste an
// seine Stelle. Zeichnet die Karte ohne Tippen neu (neue Daten), bleibt stehen, was oben im Bild ist. Rollt man selbst
// (Wischen, Mausrad, Tasten), tippt man außerhalb der Karte oder ändert sich die Größe des Bildes (Tastatur auf dem
// Handy), hält der Baustein nichts mehr fest; Elemente in einem Fenster über der Seite hält er nie. Von selbst rollt
// eine Karte nie mehr ganz nach oben: PebsPosition.zeigen(el) bringt Aufgeklapptes nur so weit ins Bild, dass sein
// Anfang zu sehen ist ({ ganz: true }: das ganze Element, wenn es passt); nur Sprünge aus einer anderen Karte dürfen
// mit { oben: true } an den oberen Rand. Erkannt werden Elemente am Merkmal (data-…, id, name, for, href; sonst Tag und
// Klassen) und ihrer Nummer darunter – so übersteht der Halt das Neuzeichnen (innerHTML).
// „Weitere zeigen“ (Attribut data-pebs-weiter am Knopf, bei Umschaltern nur im zugeklappten Zustand): gehalten wird,
// was über dem Knopf steht, nicht der Knopf oder das Nächste – neue Zeilen wachsen nach unten, die Ansicht bleibt stehen.
// Einbinden: PebsPosition.anbinden(this.shadowRoot) direkt nach attachShadow; mehrfaches Anbinden schadet nicht.
class PebsPosition {
  static anbinden(wurzel) {
    if (!wurzel || typeof MutationObserver === "undefined" || typeof wurzel.addEventListener !== "function") return null;
    let p = PebsPosition.gebunden.get(wurzel);
    if (!p) {
      try {
        p = new PebsPosition(wurzel);
      } catch (_e) {
        return null; // Tests ohne echtes DOM: ohne Halt
      }
      PebsPosition.gebunden.set(wurzel, p);
    }
    return p;
  }

  // Element ins Bild bringen, ohne zu springen: nur wenn sein Anfang nicht zu sehen ist, und nur so weit wie nötig.
  static zeigen(el, { oben = false, ganz = false, glatt = true } = {}) {
    if (!el?.isConnected || typeof el.getBoundingClientRect !== "function") return;
    for (const w of [el.shadowRoot, el.getRootNode?.()]) {
      const p = w && PebsPosition.gebunden.get(w);
      if (!p) continue;
      p.loslassen(); // die Karte will selbst dorthin – nichts mehr festhalten …
      p.frei = Date.now() + 1200; // … auch nicht beim gleich folgenden Neuzeichnen
    }
    const r = el.getBoundingClientRect();
    if (!r.height && !r.width) return;
    const kopf = PebsPosition.kopf(el);
    const hoehe = window.innerHeight || document.documentElement.clientHeight || 0;
    let dy = 0;
    if (oben || r.top < kopf) dy = r.top - kopf - 8;
    else {
      // so viel vom Anfang soll zu sehen sein: ein Drittel des Bildes – mit ganz das ganze Element, wenn es passt
      const passt = ganz && r.height <= hoehe - kopf - 16;
      const anfang = passt ? r.height : Math.min(r.height, Math.max(80, (hoehe - kopf) * 0.33));
      if (r.top + anfang > hoehe) dy = Math.min(r.top + anfang - hoehe + 8, r.top - kopf - 8);
    }
    if (Math.abs(dy) >= 1) PebsPosition.rollen(el, dy, glatt);
  }

  // Unterkante der Kopfleiste von Home Assistant (Titel und Tabs) – darunter beginnt das Sichtbare
  static kopf(start) {
    let n = start;
    for (let i = 0; i < 40 && n; i += 1) {
      const host = n.getRootNode?.()?.host;
      if (!host) break;
      if (host.localName === "hui-root") {
        const r = host.shadowRoot?.querySelector(".header")?.getBoundingClientRect();
        if (r) return r.height > 0 ? Math.max(0, r.bottom) : 0;
        break;
      }
      n = host;
    }
    try {
      const h = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height"));
      return Number.isFinite(h) && h > 0 ? h : 56;
    } catch (_e) {
      return 56;
    }
  }

  // Der Bereich, in dem die Karte rollt (in Home Assistant meist die ganze Seite)
  static rollbar(start) {
    for (let n = start; n;) {
      n = n.assignedSlot || n.parentElement || n.parentNode?.host || null;
      if (!n || n === document.body || n === document.documentElement) break;
      let oy = "";
      try {
        oy = getComputedStyle(n).overflowY;
      } catch (_e) {
        oy = "";
      }
      if (["auto", "scroll", "overlay"].includes(oy) && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return document.scrollingElement || document.documentElement;
  }

  // Rollen; gibt den Bereich zurück und wie weit er sich (sofort) bewegt hat
  static rollen(start, dy, glatt = false) {
    const s = PebsPosition.rollbar(start);
    const vorher = s.scrollTop;
    let ruhig = false;
    try {
      ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (_e) {
      ruhig = false;
    }
    try {
      s.scrollBy({ top: dy, behavior: glatt && !ruhig ? "smooth" : "instant" });
    } catch (_e) {
      s.scrollTop += dy;
    }
    return { s, bewegt: s.scrollTop - vorher };
  }

  // Merkmal eines Elements, das das Neuzeichnen übersteht (leer: keins)
  static merkmal(el) {
    if (!el || el.nodeType !== 1 || !el.attributes) return "";
    const teile = [];
    for (const a of el.attributes) {
      const stark = (a.name.startsWith("data-") && !a.name.startsWith("data-pebs")) ||
        ["id", "name", "for", "href"].includes(a.name);
      if (stark && a.value.length <= 300) teile.push(`[${a.name}="${window.CSS.escape(a.value)}"]`);
    }
    if (teile.length) return el.localName + teile.join("");
    const klassen = [...(el.classList || [])].filter((k) => !/^(auf|zu|offen|aktiv|an|aus|busy|laeuft|neu|gewaehlt|markiert)$/.test(k));
    return klassen.length ? el.localName + klassen.map((k) => `.${window.CSS.escape(k)}`).join("") : "";
  }

  static global() {
    if (PebsPosition.angemeldet) return;
    PebsPosition.angemeldet = true;
    const nutzer = () => {
      const t = Date.now();
      for (const p of PebsPosition.alle) {
        if (!p.wurzel.host?.isConnected) PebsPosition.alle.delete(p); // kommt beim nächsten Tippen wieder dazu
        p.bewegt = t;
        p.loslassen();
      }
    };
    let startY = null;
    window.addEventListener("wheel", nutzer, { passive: true, capture: true });
    window.addEventListener("touchstart", (ev) => { startY = ev.touches?.[0]?.clientY ?? null; }, { passive: true, capture: true });
    window.addEventListener("touchmove", (ev) => {
      const y = ev.touches?.[0]?.clientY;
      if (startY === null || y === undefined || Math.abs(y - startY) > 10) nutzer(); // kleines Zittern beim Tippen zählt nicht
    }, { passive: true, capture: true });
    window.addEventListener("keydown", (ev) => {
      const t = ev.composedPath?.()[0];
      if (t && (t.isContentEditable || ["input", "textarea", "select"].includes(t.localName))) return;
      if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(ev.key)) nutzer();
    }, true);
    // Ein Tipp außerhalb einer Karte (auch auf die Bildlaufleiste) beendet ihren Halt
    window.addEventListener("pointerdown", (ev) => {
      const pfad = ev.composedPath?.() || [];
      for (const p of PebsPosition.alle) if (!pfad.includes(p.wurzel)) p.loslassen();
    }, { passive: true, capture: true });
    // Tastatur auf dem Handy, Drehen, anderes Fenster: das Bild ändert sich – der Browser rollt dann selbst
    window.addEventListener("resize", nutzer, { passive: true });
    window.visualViewport?.addEventListener("resize", nutzer, { passive: true });
  }

  constructor(wurzel) {
    this.wurzel = wurzel;
    this.halt = null; // nach dem Tippen: { kette, seit, ende, max, hoehe }
    this.oben = null; // ohne Tippen: was oben im Bild ist
    this.bewegt = 0;
    this.gerollt = 0;
    this.min = null;
    this.box = null;
    this.uhr = null;
    this.bild = 0;
    this.frei = 0; // bis dahin hält der Baustein nichts fest (die Karte rollt selbst, zeigen)
    const merken = (ev) => this.tippen(ev);
    wurzel.addEventListener("pointerdown", merken, true);
    wurzel.addEventListener("click", merken, true);
    wurzel.addEventListener("change", merken, true);
    wurzel.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") merken(ev); }, true);
    PebsPosition.global();
    this.zeichnenAbfangen();
    this.beob = new MutationObserver(() => this.neu());
    this.beob.observe(wurzel, { childList: true, subtree: true });
  }

  // Zeichnet die Karte alles neu (wurzel.innerHTML = …), ist die neue ha-card einen Moment lang leer. Der Browser
  // rollte dann ganz nach oben. Deshalb vorher die Höhe festhalten; neu() gibt sie wieder frei.
  zeichnenAbfangen() {
    const art = typeof ShadowRoot === "undefined" ? null : Object.getOwnPropertyDescriptor(ShadowRoot.prototype, "innerHTML")
      || Object.getOwnPropertyDescriptor(window.Element?.prototype || {}, "innerHTML");
    if (!art?.set || !(this.wurzel instanceof ShadowRoot)) return;
    const p = this;
    Object.defineProperty(this.wurzel, "innerHTML", {
      configurable: true,
      get() { return art.get.call(this); },
      set(html) {
        const host = this.host;
        if (!p.min && host?.isConnected && host.style) {
          const h = host.getBoundingClientRect().height;
          if (h && PebsPosition.rollbar(host).scrollTop >= 1) {
            p.min = { alt: host.style.minHeight };
            host.style.minHeight = `${Math.round(h)}px`;
          }
        }
        art.set.call(this, html);
      },
    });
  }

  // Die neue ha-card, solange sie ihren Inhalt noch nicht zeigt (Lit zeichnet erst im nächsten Schritt)
  unfertig() {
    const k = this.wurzel.querySelector("ha-card");
    return k?.shadowRoot && !k.shadowRoot.querySelector("slot") ? k : null;
  }

  tippen(ev) {
    const jetzt = Date.now();
    if (ev.type !== "pointerdown" && this.halt && jetzt - this.halt.seit < 800) return; // schon gemerkt
    const host = this.wurzel.host;
    if (!host?.isConnected) return;
    const pfad = ev.composedPath?.() || [];
    const ziel = pfad.find((n) => n?.nodeType === 1 && n.getRootNode?.() === this.wurzel);
    const kette = [];
    for (let el = ziel; el && kette.length < 8; el = el.parentElement) {
      const k = this.eintrag(el);
      if (k) kette.push(k);
    }
    // Eindeutige Merkmale (data-…, id) zuerst: Klassen allein treffen nach dem Aufklappen leicht die nächste Zeile
    kette.sort((a, b) => b.sel.includes("[") - a.sel.includes("["));
    const oben = this.obenFinden();
    if (oben) kette.push(oben); // zur Not: was oben im Bild ist
    const weiter = pfad.find((n) => n?.nodeType === 1 && n.hasAttribute?.("data-pebs-weiter"));
    const fest = weiter ? this.darueber(weiter) : null;
    if (fest) kette.splice(0, kette.length, fest);
    if (!kette.length) return;
    PebsPosition.alle.add(this);
    this.anschliessen();
    this.mindestEnde();
    this.halt = { kette, seit: jetzt, ende: jetzt + PebsPosition.FENSTER, max: jetzt + PebsPosition.MAX,
      hoehe: host.getBoundingClientRect().height || 0 };
    this.wecker();
  }

  // Was über einem Knopf „Weitere zeigen“ steht (am Knopf hochsteigen, bis davor etwas mit Merkmal kommt)
  darueber(knopf) {
    for (let n = knopf; n && n.getRootNode?.() === this.wurzel; n = n.parentElement) {
      const oben = n.getBoundingClientRect().top;
      for (let v = n.previousElementSibling; v; v = v.previousElementSibling) {
        const k = v.getBoundingClientRect().bottom <= oben + 1 ? this.eintrag(v) : null;
        if (k) return { ...k, danach: null, davor: null };
      }
    }
    return null;
  }

  eintrag(el) {
    const sel = PebsPosition.merkmal(el);
    if (!sel) return null;
    const r = el.getBoundingClientRect();
    if (!r.height && !r.width) return null;
    return { sel, nr: this.nummer(el, sel), top: r.top, danach: this.nachbar(el, "nextElementSibling"),
      davor: this.nachbar(el, "previousElementSibling") };
  }

  nachbar(el, richtung) {
    let n = el[richtung];
    for (let i = 0; n && i < 6; i += 1, n = n[richtung]) {
      const sel = PebsPosition.merkmal(n);
      const r = n.getBoundingClientRect();
      if (sel && (r.height || r.width)) return { sel, nr: this.nummer(n, sel), top: r.top };
    }
    return null;
  }

  nummer(el, sel) {
    try {
      return Math.max(0, [...this.wurzel.querySelectorAll(sel)].indexOf(el));
    } catch (_e) {
      return 0;
    }
  }

  finden(sel, nr) {
    try {
      return this.wurzel.querySelectorAll(sel)[nr] || null;
    } catch (_e) {
      return null;
    }
  }

  // Nach dem Neuzeichnen (MutationObserver – noch vor dem nächsten Bild)
  neu(versuch = 0) {
    const jetzt = Date.now();
    if (this.halt && jetzt > this.halt.ende) this.loslassen(false);
    const host = this.wurzel.host;
    if (!host?.isConnected) {
      this.mindestEnde();
      return;
    }
    const karte = versuch < 5 ? this.unfertig() : null;
    if (karte) { // erst messen, wenn die ha-card fertig ist – noch vor dem nächsten Bild, notfalls im nächsten
      const weiter = () => this.neu(versuch + 1);
      if (versuch < 4) Promise.resolve(karte.updateComplete).then(weiter, weiter);
      else requestAnimationFrame(weiter);
      return;
    }
    PebsPosition.alle.add(this);
    this.anschliessen(); // ab jetzt merkt sich der Baustein beim Rollen, was oben im Bild ist
    if (jetzt < this.frei) {
      // die Karte rollt gerade selbst (zeigen) – nichts festhalten
    } else if (this.halt) {
      this.halt.ende = Math.min(this.halt.max, Math.max(this.halt.ende, jetzt + PebsPosition.NACHLAUF));
      this.mindestHalten(); // erst die Höhe halten, dann messen – sonst rollt der Browser schon nach oben
      if (this.halten(this.halt.kette, true)) this.mindestEnde();
      this.wecker();
    } else if (this.oben && jetzt - this.bewegt > 400 && jetzt - this.gerollt > 200) {
      this.halten([this.oben], false); // nicht, während die Seite noch rollt (Schwung nach dem Wischen)
    }
    if (!this.halt) this.mindestEnde();
    this.oben = this.obenFinden();
  }

  halten(kette, tipp) {
    for (const k of kette) {
      let el = this.finden(k.sel, k.nr);
      let soll = k.top;
      if (!el && k.danach) el = this.finden(k.danach.sel, k.danach.nr); // das Nächste rückt an die Stelle
      if (!el && k.davor) {
        el = this.finden(k.davor.sel, k.davor.nr);
        soll = k.davor.top;
      }
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) continue;
      const dy = r.top - soll;
      if (Math.abs(dy) < 1) return true;
      const { s, bewegt } = PebsPosition.rollen(this.wurzel.host, dy, false);
      if (Math.abs(bewegt) >= 1 && Math.abs(el.getBoundingClientRect().top - r.top) < 0.5) {
        // bleibt beim Rollen stehen (z. B. in einem Fenster über der Seite): zurück, das Nächste versuchen
        try {
          s.scrollBy({ top: -bewegt, behavior: "instant" });
        } catch (_e) {
          s.scrollTop -= bewegt;
        }
        continue;
      }
      return true;
    }
    return !tipp;
  }

  // Was oben im Bild ist (nur wenn die Karte oben aus dem Bild ragt)
  obenFinden() {
    const host = this.wurzel.host;
    if (!host?.isConnected || typeof this.wurzel.elementFromPoint !== "function") return null;
    const kopf = PebsPosition.kopf(host);
    const h = host.getBoundingClientRect();
    if (h.top >= kopf || h.bottom <= kopf + 20) return null;
    const x = Math.min(Math.max(h.left + h.width / 2, 1), (window.innerWidth || 1) - 1);
    let el = this.wurzel.elementFromPoint(x, kopf + 12);
    for (; el && el.getRootNode?.() === this.wurzel; el = el.parentElement) {
      const k = this.eintrag(el);
      if (k) return k;
    }
    return null;
  }

  anschliessen() {
    const s = PebsPosition.rollbar(this.wurzel.host);
    if (s === this.box) return;
    const auf = s === document.scrollingElement || s === document.documentElement ? window : s;
    if (this.box) (this.box === document.scrollingElement || this.box === document.documentElement ? window : this.box)
      .removeEventListener("scroll", this.beimRollen);
    this.beimRollen = this.beimRollen || (() => {
      this.gerollt = Date.now();
      if (this.bild) return;
      this.bild = requestAnimationFrame(() => {
        this.bild = 0;
        if (!this.halt) this.oben = this.obenFinden();
      });
    });
    auf.addEventListener("scroll", this.beimRollen, { passive: true });
    this.box = s;
  }

  mindestHalten() {
    const host = this.wurzel.host;
    if (this.min || !host?.style || !this.halt?.hoehe) return;
    this.min = { alt: host.style.minHeight };
    host.style.minHeight = `${Math.round(this.halt.hoehe)}px`;
  }

  mindestEnde() {
    const host = this.wurzel.host;
    if (!this.min) return;
    if (host?.style) host.style.minHeight = this.min.alt;
    this.min = null;
  }

  wecker() {
    clearTimeout(this.uhr);
    const h = this.halt;
    if (!h) return;
    this.uhr = setTimeout(() => {
      if (this.halt === h && Date.now() >= h.ende) this.loslassen();
      else if (this.halt === h) this.wecker();
    }, Math.max(50, h.ende - Date.now() + 20));
  }

  loslassen(freigeben = true) {
    this.halt = null;
    clearTimeout(this.uhr);
    if (freigeben) this.mindestEnde();
  }
}
PebsPosition.gebunden = new WeakMap();
PebsPosition.alle = new Set();
PebsPosition.angemeldet = false;
PebsPosition.FENSTER = 2500; // so lange nach dem Tippen hält der Baustein fest …
PebsPosition.NACHLAUF = 1500; // … und nach jedem Neuzeichnen noch so lange (die Antwort des Diensts kommt später) …
PebsPosition.MAX = 10000; // … höchstens aber so lange

// ------------------------------------------------------------------ Rückmeldung beim Speichern (gleich in allen peBs-Karten)
// Der gedrückte Knopf blinkt „Wird gespeichert …“, danach steht dort „✓ Gespeichert“ oder „✗ Nicht gespeichert“ mit dem
// Grund darunter. Der Zustand hängt am Merkmal des Knopfs (Aktion, Formular, Kennung, Beschriftung) und übersteht so
// das Neuzeichnen der Karte. arbeit() meldet: false = nicht gespeichert, Text = nicht gespeichert mit Grund,
// Fehler werfen = nicht gespeichert mit Fehlertext, null = abgebrochen bzw. Rückfrage (keine Anzeige),
// alles andere = gespeichert.
class PebsSpeichern {
  constructor(wurzel) {
    this.wurzel = wurzel;
    this.stand = null;
    this.geaendert = new Set();
    try {
      const blatt = new CSSStyleSheet();
      blatt.replaceSync(PebsSpeichern.STIL);
      wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
    } catch (e) {
      /* ohne eigenen Stil: nur der Text am Knopf wechselt */
    }
    this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
  }

  static merkmal(knopf) {
    const attr = (el) => [...el.attributes]
      .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name))
      .map((a) => `${a.name}=${a.value}`).join(",");
    const teile = [`${knopf.tagName}[${attr(knopf)}]`];
    const form = knopf.closest("form");
    if (form) {
      teile.push(`form[${attr(form)}]`);
      form.querySelectorAll('input[type="hidden"]').forEach((i) => teile.push(`${i.name}=${i.value}`));
    }
    for (let el = knopf.parentElement; el; el = el.parentElement) {
      const d = el.dataset || {};
      if (el !== form && (d.id || d.key || d.uid)) {
        teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
        break;
      }
    }
    teile.push(knopf._pebsSp ? knopf._pebsSp.text : (knopf.textContent || "").trim());
    return teile.join("|");
  }

  // arbeit ausführen und den Stand am Knopf zeigen; texte: {laeuft, ok, fehler} ersetzt die Standardtexte
  async speichern(knopf, arbeit, texte = {}) {
    if (!knopf || !knopf.isConnected) return arbeit();
    const merkmal = PebsSpeichern.merkmal(knopf);
    if (this.stand && this.stand.merkmal === merkmal && this.stand.phase === "laeuft") return undefined; // läuft schon
    this.beenden();
    const s = {
      merkmal, phase: "laeuft", grund: "",
      texte: { laeuft: "Wird gespeichert …", ok: "✓ Gespeichert", fehler: "✗ Nicht gespeichert", ...texte },
    };
    this.stand = s;
    this.anwenden();
    const beginn = Date.now();
    let ergebnis;
    let grund = "";
    try {
      ergebnis = await arbeit();
    } catch (e) {
      ergebnis = false;
      grund = String(e?.message || e || "");
    }
    if (ergebnis === null && !grund) {
      if (this.stand === s) this.beenden();
      return null;
    }
    if (typeof ergebnis === "string") grund = ergebnis;
    const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
    const rest = 450 - (Date.now() - beginn); // „Wird gespeichert …“ kurz sichtbar lassen
    if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
    if (this.stand !== s) return ergebnis;
    s.phase = ok ? "ok" : "fehler";
    s.grund = ok ? "" : grund;
    this.anwenden();
    clearTimeout(this.uhr);
    this.uhr = setTimeout(() => {
      if (this.stand === s) this.beenden();
    }, ok ? 2500 : 6000);
    return ergebnis;
  }

  anwenden() {
    const s = this.stand;
    if (!s || !this.wurzel) return;
    this.beobachter?.disconnect();
    try {
      for (const k of this.wurzel.querySelectorAll("button")) {
        const merk = k._pebsSp ? k._pebsSp.merkmal : PebsSpeichern.merkmal(k);
        if (merk === s.merkmal) this.zeigen(k, s);
      }
    } finally {
      this.beobachter?.observe(this.wurzel, { childList: true, subtree: true });
    }
  }

  zeigen(k, s) {
    if (!k._pebsSp) {
      k._pebsSp = { merkmal: s.merkmal, html: k.innerHTML, text: (k.textContent || "").trim(), phase: "" };
      this.geaendert.add(k);
    }
    if (k._pebsSp.phase === s.phase) return;
    k._pebsSp.phase = s.phase;
    k.classList.remove("pebs-sp-laeuft", "pebs-sp-ok", "pebs-sp-fehler");
    k.classList.add(`pebs-sp-${s.phase}`);
    k.textContent = s.texte[s.phase];
    if (s.phase === "laeuft") k.setAttribute("aria-busy", "true");
    else k.removeAttribute("aria-busy");
    // Liegt der Knopf nach dem Neuzeichnen in einem zugeklappten Bereich, steht der Stand an dessen Überschrift
    let zu = null;
    for (let el = k.parentElement; el && el !== this.wurzel; el = el.parentElement) {
      if (el.tagName === "DETAILS" && !el.open) zu = el;
    }
    const ueberschrift = zu && zu.querySelector(":scope > summary");
    k._pebsSpMarke?.remove();
    k._pebsSpMarke = null;
    if (ueberschrift) {
      const m = document.createElement("span");
      m.className = `pebs-sp-marke pebs-sp-${s.phase}`;
      m.textContent = s.texte[s.phase];
      ueberschrift.appendChild(m);
      k._pebsSpMarke = m;
    }
    k._pebsSpGrund?.remove();
    if (s.phase === "fehler" && s.grund) {
      const g = document.createElement("span");
      g.className = "pebs-sp-grund";
      g.setAttribute("role", "alert");
      g.textContent = s.grund;
      if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
      else k.insertAdjacentElement("afterend", g);
      k._pebsSpGrund = g;
    }
  }

  beenden() {
    clearTimeout(this.uhr);
    this.stand = null;
    this.beobachter?.disconnect();
    for (const k of this.geaendert) {
      k._pebsSpGrund?.remove();
      k._pebsSpMarke?.remove();
      if (k.isConnected && k._pebsSp) {
        k.innerHTML = k._pebsSp.html;
        k.classList.remove("pebs-sp-laeuft", "pebs-sp-ok", "pebs-sp-fehler");
        k.removeAttribute("aria-busy");
      }
      delete k._pebsSp;
      delete k._pebsSpGrund;
      delete k._pebsSpMarke;
    }
    this.geaendert.clear();
  }
}
PebsSpeichern.STIL = `
  .pebs-sp-laeuft { pointer-events:none; cursor:progress; animation:pebs-sp-blinken .9s ease-in-out infinite; }
  .pebs-sp-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
  .pebs-sp-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important; }
  .pebs-sp-marke { display:inline-block; margin-left:8px; padding:1px 8px; border-radius:10px; font-size:.78rem; font-weight:600; vertical-align:middle; }
  .pebs-sp-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
  @keyframes pebs-sp-blinken { 50% { opacity:.35; } }
  @media (prefers-reduced-motion: reduce) { .pebs-sp-laeuft { animation:none; opacity:.6; } }
`;

if (typeof HTMLElement !== "undefined" && typeof customElements !== "undefined" && !customElements.get("fahrten-kalender")) {
  // ------------------------------------------------------------------ Animierter Aktualisieren-Knopf (gleich in allen peBs-Karten)
  // Knöpfe, die Daten neu holen, tragen data-pebs-ak. Gedrückt dreht sich das ⟳, ein Lichtstreifen läuft über den Knopf und
  // dort steht „Wird aktualisiert …“; danach steht kurz „Aktualisiert“ mit ✓ (grün) oder „Nicht aktualisiert“ (rot, Grund
  // darunter). Läuft eine Aktualisierung im Hintergrund (Zeitplan, anderes Gerät), setzt die Karte data-pebs-ak="laeuft" –
  // dann dreht sich der Knopf ebenso (ohne ✓ am Ende). Der Zustand hängt am Merkmal des Knopfs (Aktion,
  // Kennung, Beschriftung) und übersteht das Neuzeichnen der Karte; die Drehung läuft dabei ohne Sprung weiter. Eigene
  // Texte: data-pebs-ak-text="Wird eingelesen …|Eingelesen|Nicht eingelesen" am Knopf oder optionen beim Drücken.
  // Einbinden: PebsAktualisieren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  // Drücken: PebsAktualisieren.anbinden(wurzel).aktualisieren(knopf, arbeit, optionen). arbeit() meldet: false = nicht
  // aktualisiert, Text = nicht aktualisiert mit Grund, Fehler werfen = nicht aktualisiert mit Fehlertext, null = abgebrochen
  // (keine Anzeige), alles andere = aktualisiert. optionen: { laeuft, ok, fehler } ersetzt die Texte; warten (ms, Standard
  // 15 s): so lange weiterdrehen, wie die Karte den Knopf danach noch als laufend zeigt.
  class PebsAktualisieren {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let a = PebsAktualisieren.gebunden.get(wurzel);
      if (!a) {
        a = new PebsAktualisieren(wurzel);
        PebsAktualisieren.gebunden.set(wurzel, a);
      }
      return a;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.staende = new Map(); // Merkmal → { phase, beginn, texte, grund }
      this.extern = new Map(); // Merkmal → Beginn einer Aktualisierung, die die Karte als laufend zeigt
      this.geaendert = new Set();
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsAktualisieren.STIL);
        wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
      } catch (e) {
        /* ohne eigenen Stil: nur Symbol und Text wechseln */
      }
      this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
      this.anwenden();
    }

    static merkmal(knopf) {
      if (knopf._pebsAk) return knopf._pebsAk.merkmal;
      const attr = (el) => [...el.attributes]
        .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name) && !a.name.startsWith("data-pebs-"))
        .map((a) => `${a.name}=${a.value}`).join(",");
      const teile = [`${knopf.tagName}[${attr(knopf)}]`];
      for (let el = knopf.parentElement; el; el = el.parentElement) {
        const d = el.dataset || {};
        if (d.id || d.key || d.uid) {
          teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
          break;
        }
      }
      teile.push((knopf.textContent || "").trim());
      return teile.join("|");
    }

    static texte(knopf, s) {
      const [laeuft, ok, fehler] = String(knopf.getAttribute("data-pebs-ak-text") || "").split("|");
      const eigen = Object.fromEntries(Object.entries({ laeuft, ok, fehler }).filter(([, t]) => t));
      return { ...PebsAktualisieren.TEXTE, ...eigen, ...(s ? s.texte : {}) };
    }

    // Zeigt die Karte den Knopf (nach dem Neuzeichnen) als laufend?
    laeuftExtern(merkmal) {
      if (typeof this.wurzel.querySelectorAll !== "function") return false;
      return [...this.wurzel.querySelectorAll('[data-pebs-ak="laeuft"]')].some((k) => PebsAktualisieren.merkmal(k) === merkmal);
    }

    // arbeit ausführen und den Stand am Knopf zeigen
    async aktualisieren(knopf, arbeit, optionen = {}) {
      if (!knopf || !knopf.isConnected) return arbeit();
      if (!knopf.hasAttribute("data-pebs-ak")) knopf.setAttribute("data-pebs-ak", "");
      const merkmal = PebsAktualisieren.merkmal(knopf);
      const alt = this.staende.get(merkmal);
      if (alt && alt.phase === "laeuft") return undefined; // läuft schon
      clearTimeout(alt?.uhr);
      const { warten = 15000, ...texte } = optionen || {};
      const s = { merkmal, phase: "laeuft", beginn: this.extern.get(merkmal) ?? Date.now(), grund: "", texte };
      this.staende.set(merkmal, s);
      this.anwenden();
      const start = Date.now();
      let ergebnis;
      let grund = "";
      try {
        ergebnis = await arbeit();
      } catch (e) {
        ergebnis = false;
        grund = String(e?.message || e || "");
      }
      if (ergebnis === null && !grund) {
        if (this.staende.get(merkmal) === s) this.loesen(merkmal);
        return null;
      }
      if (typeof ergebnis === "string") grund = ergebnis;
      const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
      const rest = 1000 - (Date.now() - start); // mindestens eine Umdrehung – man sieht, dass der Druck ankam
      if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
      // Zeigt die Karte noch „läuft“ (Arbeit im Hintergrund), weiterdrehen, bis sie fertig meldet
      const bis = Date.now() + warten;
      while (ok && this.staende.get(merkmal) === s && Date.now() < bis && this.laeuftExtern(merkmal)) {
        await new Promise((fertig) => setTimeout(fertig, 250));
      }
      if (this.staende.get(merkmal) !== s) return ergebnis;
      this.extern.delete(merkmal); // das ✓ kommt von hier, nicht noch einmal vom Ende im Hintergrund
      s.phase = ok ? "ok" : "fehler";
      s.grund = ok ? "" : grund;
      this.anwenden();
      s.uhr = setTimeout(() => {
        if (this.staende.get(merkmal) === s) this.loesen(merkmal);
      }, ok ? 2200 : 6000);
      return ergebnis;
    }

    loesen(merkmal) {
      clearTimeout(this.staende.get(merkmal)?.uhr);
      this.staende.delete(merkmal);
      this.anwenden();
    }

    anwenden() {
      if (!this.wurzel || typeof this.wurzel.querySelectorAll !== "function") return;
      this.beobachter?.disconnect();
      try {
        const jetzt = Date.now();
        const knoepfe = [...this.wurzel.querySelectorAll("[data-pebs-ak]")];
        const gesehen = new Map(); // Merkmal → läuft laut Karte
        for (const k of knoepfe) {
          const m = PebsAktualisieren.merkmal(k);
          gesehen.set(m, gesehen.get(m) || k.getAttribute("data-pebs-ak") === "laeuft");
        }
        // Lauf im Hintergrund zu Ende (oder Knopf nicht mehr zu sehen): einfach wieder normal – das ✓ gibt es nur nach dem Drücken
        for (const m of this.extern.keys()) {
          if (!gesehen.get(m)) this.extern.delete(m);
        }
        for (const [m, laeuft] of gesehen) {
          if (laeuft && !this.extern.has(m)) this.extern.set(m, this.staende.get(m)?.beginn ?? jetzt);
        }
        for (const k of this.geaendert) {
          if (!k.isConnected) {
            k._pebsAkGrund?.remove();
            this.geaendert.delete(k);
          }
        }
        for (const k of knoepfe) {
          const m = PebsAktualisieren.merkmal(k);
          const s = this.staende.get(m);
          const phase = s ? s.phase : this.extern.has(m) ? "laeuft" : "";
          this.zeigen(k, phase, s, s?.beginn ?? this.extern.get(m) ?? jetzt);
        }
      } finally {
        this.beobachter?.observe(this.wurzel, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-pebs-ak"] });
      }
    }

    zeigen(k, phase, s, beginn) {
      if (!phase) {
        if (k._pebsAk) this.zuruecksetzen(k);
        return;
      }
      const grund = phase === "fehler" && s ? s.grund : "";
      if (!k._pebsAk) {
        k._pebsAk = {
          merkmal: PebsAktualisieren.merkmal(k), html: k.innerHTML, phase: "", grund: "",
          titel: k.getAttribute("title"), aria: k.getAttribute("aria-label"),
        };
        this.geaendert.add(k);
      }
      if (k._pebsAk.phase === phase && k._pebsAk.grund === grund) return;
      if (phase === "laeuft" && k._pebsAk.phase !== "laeuft") {
        k.style.setProperty("--pebs-ak-phase", `-${(Date.now() - beginn) % 1000}ms`); // Drehung ohne Sprung fortsetzen
      }
      k._pebsAk.phase = phase;
      k._pebsAk.grund = grund;
      const texte = PebsAktualisieren.texte(k, s);
      const vorlage = document.createElement("template");
      vorlage.innerHTML = k._pebsAk.html;
      const inhalt = vorlage.content;
      const symbol = { laeuft: "mdi:refresh", ok: "mdi:check", fehler: "mdi:alert-circle-outline" }[phase];
      let ikon = inhalt.querySelector("ha-icon");
      if (!ikon) {
        ikon = document.createElement("ha-icon");
        const anderes = inhalt.querySelector("ha-svg-icon, svg");
        if (anderes) anderes.replaceWith(ikon);
        else inhalt.prepend(ikon);
      }
      ikon.setAttribute("icon", symbol);
      ikon.classList.add("pebs-ak-ikon");
      // Beschriftung: der erste Text außerhalb des Symbols bekommt den neuen Text (Leerzeichen davor und danach bleiben),
      // weitere Texte werden leer
      let beschriftet = false;
      const gang = document.createTreeWalker(inhalt, NodeFilter.SHOW_TEXT);
      for (let t = gang.nextNode(); t; t = gang.nextNode()) {
        if (ikon.contains(t) || !t.nodeValue.trim()) continue;
        const [, vor, , nach] = t.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
        t.nodeValue = beschriftet ? "" : vor + texte[phase] + nach;
        beschriftet = true;
      }
      k.replaceChildren(inhalt);
      k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler");
      k.classList.add(`pebs-ak-${phase}`);
      k.classList.toggle("pebs-ak-rund", !beschriftet);
      if (phase === "laeuft") k.setAttribute("aria-busy", "true");
      else k.removeAttribute("aria-busy");
      const titel = grund ? `${texte[phase]}: ${grund}` : texte[phase];
      k.setAttribute("title", titel);
      if (!beschriftet) k.setAttribute("aria-label", titel);
      k._pebsAkGrund?.remove();
      k._pebsAkGrund = null;
      if (grund && beschriftet) {
        const g = document.createElement("span");
        g.className = "pebs-ak-grund";
        g.setAttribute("role", "alert");
        g.textContent = grund;
        if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
        else k.insertAdjacentElement("afterend", g);
        k._pebsAkGrund = g;
      }
    }

    zuruecksetzen(k) {
      const a = k._pebsAk;
      k._pebsAkGrund?.remove();
      k.innerHTML = a.html;
      k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler", "pebs-ak-rund");
      k.removeAttribute("aria-busy");
      k.style.removeProperty("--pebs-ak-phase");
      if (a.titel === null) k.removeAttribute("title");
      else k.setAttribute("title", a.titel);
      if (a.aria === null) k.removeAttribute("aria-label");
      else k.setAttribute("aria-label", a.aria);
      delete k._pebsAk;
      delete k._pebsAkGrund;
      this.geaendert.delete(k);
    }
  }
  PebsAktualisieren.gebunden = new WeakMap();
  PebsAktualisieren.TEXTE = { laeuft: "Wird aktualisiert …", ok: "Aktualisiert", fehler: "Nicht aktualisiert" };
  PebsAktualisieren.STIL = `
    [data-pebs-ak] { transition:transform .12s ease, background-color .25s ease, border-color .25s ease, color .25s ease; }
    [data-pebs-ak]:active { transform:scale(.94); }
    [data-pebs-ak] ha-icon { display:inline-flex; transition:transform .45s ease; }
    @media (hover: hover) {
      [data-pebs-ak]:not(.pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler, :disabled):hover ha-icon { transform:rotate(180deg); }
    }
    .pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler { position:relative; overflow:hidden; opacity:1 !important; }
    .pebs-ak-laeuft { pointer-events:none; cursor:progress; }
    .pebs-ak-laeuft .pebs-ak-ikon { animation:pebs-ak-drehen 1s linear infinite; animation-delay:var(--pebs-ak-phase, 0ms); }
    .pebs-ak-laeuft:not(.pebs-ak-rund)::after {
      content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
      background:linear-gradient(105deg, transparent 30%, rgba(255,255,255,.5) 50%, transparent 70%) no-repeat;
      background:linear-gradient(105deg, transparent 30%, color-mix(in srgb, currentColor 40%, transparent) 50%, transparent 70%) no-repeat;
      background-size:250% 100%; animation:pebs-ak-streifen 1.4s ease-in-out infinite;
    }
    .pebs-ak-laeuft.pebs-ak-rund { color:var(--primary-color, #03a9f4) !important; animation:pebs-ak-puls 1.2s ease-out infinite; }
    .pebs-ak-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
    .pebs-ak-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important;
      animation:pebs-ak-wackeln .45s ease-in-out; }
    .pebs-ak-ok .pebs-ak-ikon { animation:pebs-ak-hupf .5s cubic-bezier(.3, 1.6, .5, 1) both; }
    .pebs-ak-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
    @keyframes pebs-ak-drehen { to { transform:rotate(360deg); } }
    @keyframes pebs-ak-streifen { from { background-position:130% 0; } to { background-position:-30% 0; } }
    @keyframes pebs-ak-puls {
      from { box-shadow:0 0 0 0 rgba(3, 169, 244, .45); box-shadow:0 0 0 0 color-mix(in srgb, var(--primary-color, #03a9f4) 45%, transparent); }
      to { box-shadow:0 0 0 10px rgba(3, 169, 244, 0); box-shadow:0 0 0 10px color-mix(in srgb, var(--primary-color, #03a9f4) 0%, transparent); }
    }
    @keyframes pebs-ak-hupf { from { transform:scale(.2) rotate(-120deg); opacity:0; } to { transform:none; opacity:1; } }
    @keyframes pebs-ak-wackeln { 20%, 60% { transform:translateX(-3px); } 40%, 80% { transform:translateX(3px); } }
    @media (prefers-reduced-motion: reduce) {
      .pebs-ak-laeuft .pebs-ak-ikon { animation-duration:2.5s; }
      .pebs-ak-laeuft::after, .pebs-ak-laeuft.pebs-ak-rund, .pebs-ak-ok .pebs-ak-ikon, .pebs-ak-fehler { animation:none; }
    }
  `;

  // ------------------------------------------------------------------ Ende „Animierter Aktualisieren-Knopf“

  // ------------------------------------------------------------------ ✕ zum Leeren (gleich in allen peBs-Karten)
  // Jedes Eingabe- und Suchfeld (Text, Zahl, Suche, E-Mail, Telefon, Passwort, mehrzeilig) zeigt rechts ein ✕, sobald etwas
  // drinsteht: in Suchfeldern immer, in den anderen Feldern, solange man darin schreibt (am Rechner auch beim Darüberfahren).
  // Ein Tipp aufs ✕ leert das Feld und meldet das der Karte wie getippt: „input“ sofort, „change“ beim Verlassen des Felds –
  // oder sofort, wenn das Feld nicht ausgewählt war. Ein Suchfeld, das nicht ausgewählt war, wird dabei nicht ausgewählt
  // (am Handy geht keine Tastatur auf). Strg+Z direkt danach holt den Text zurück. Am Aufbau der Karte ändert sich nichts:
  // Das ✕ ist ein Hintergrundbild im Feld, ein Tipp in seinen Bereich wird abgefangen. Ohne ✕ bleiben Datum und Uhrzeit,
  // schreibgeschützte Felder und Felder mit data-pebs-x="aus" (z. B. mit eigenem Knopf zum Leeren).
  // Einbinden: PebsLeeren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  class PebsLeeren {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let l = PebsLeeren.gebunden.get(wurzel);
      if (!l) {
        l = new PebsLeeren(wurzel);
        PebsLeeren.gebunden.set(wurzel, l);
      }
      return l;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.treffer = null;
      this.ueber = null;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsLeeren.stil());
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
      } catch (e) {
        return; // ältere Browser oder Tests ohne echtes DOM: ohne ✕
      }
      if (typeof wurzel.addEventListener !== "function") return;
      this.markieren(wurzel);
      if (typeof MutationObserver !== "undefined") {
        new MutationObserver((liste) => {
          for (const m of liste) for (const n of m.addedNodes) if (n.nodeType === 1) this.markieren(n);
        }).observe(wurzel, { childList: true, subtree: true });
      }
      const an = (art, f) => wurzel.addEventListener(art, f, true);
      an("pointerdown", (e) => this.runter(e));
      an("mousedown", (e) => {
        // Ohne frisches pointerdown hier prüfen: Am Handy schluckt der Griff zum Vergrößern niedriger Textfelder (unten rechts,
        // für Finger größer) die Berührung, nur mousedown und click kommen an (seit 28.12.2026).
        const t = this.treffer;
        if (!t || t.el !== e.target || Date.now() - t.zeit > 2500) this.runter(e);
        if (this.treffer && this.treffer.el === e.target) e.preventDefault(); // Fokus und Einfügemarke bleiben, wo sie sind
      });
      an("click", (e) => this.klick(e));
      an("pointerover", (e) => {
        if (e.pointerType === "mouse") this.breite(e.target);
      });
      an("pointermove", (e) => this.zeiger(e));
      an("pointerout", (e) => {
        if (e.target === this.ueber) this.zeiger(null);
      });
      an("focusin", (e) => this.breite(e.target));
      an("focusout", (e) => this.verlassen(e.target));
      an("input", (e) => {
        if (e.isTrusted && e.target) delete e.target._pebsLeerAlt; // danach selbst getippt: Strg+Z wie gewohnt
        if (e.target && e.target.localName === "textarea") this.breite(e.target); // Rollbalken kann dazukommen
      });
      an("change", (e) => {
        if (e.target) delete e.target._pebsLeerOffen;
      });
      an("keydown", (e) => this.taste(e));
    }

    static feld(el) {
      if (!el || el.nodeType !== 1) return false;
      if (el.localName === "textarea") return true;
      return el.localName === "input" && PebsLeeren.TYPEN.includes(el.type);
    }

    static suche(el) {
      if (el.type === "search" || el.getAttribute("role") === "searchbox") return true;
      const d = el.dataset ? Object.values(el.dataset) : [];
      const text = [el.name, el.getAttribute("class"), el.getAttribute("aria-label"), el.getAttribute("placeholder"), ...d].join(" ");
      return /such|search|filter/i.test(text);
    }

    // Felder kennzeichnen; ohne Platzhalter bekommen sie einen leeren, damit :placeholder-shown „leer“ anzeigt
    markieren(knoten) {
      const liste = PebsLeeren.feld(knoten) ? [knoten] : knoten.querySelectorAll ? knoten.querySelectorAll("input, textarea") : [];
      for (const el of liste) {
        if (!PebsLeeren.feld(el) || el.hasAttribute("data-pebs-x")) continue;
        const suche = PebsLeeren.suche(el);
        el.setAttribute("data-pebs-x", suche ? "suche" : "");
        if (!(el.getAttribute("placeholder") || "").trim()) el.setAttribute("placeholder", " ");
        if (suche && el.isConnected) this.breite(el);
      }
    }

    aktiv(el) {
      const a = el && el.getAttribute("data-pebs-x");
      return a !== null && a !== undefined && a !== "aus";
    }

    // Schmale Felder bekommen ein kleineres ✕; in mehrzeiligen Feldern rückt es links neben den Rollbalken
    breite(el) {
      if (!PebsLeeren.feld(el) || !this.aktiv(el)) return;
      if (el.localName === "textarea") {
        const st = getComputedStyle(el);
        const rb = el.offsetWidth - el.clientWidth - (parseFloat(st.borderLeftWidth) || 0) - (parseFloat(st.borderRightWidth) || 0);
        const neu = rb > 0 ? `${rb}px` : "";
        if (el.style.getPropertyValue("--pebs-x-rb") !== neu) {
          if (neu) el.style.setProperty("--pebs-x-rb", neu);
          else el.style.removeProperty("--pebs-x-rb");
        }
        return;
      }
      const w = el.offsetWidth;
      if (w) el.toggleAttribute("data-pebs-x-eng", w < 110);
    }

    leer(el) {
      try {
        return el.matches(":placeholder-shown");
      } catch (e) {
        return !el.value;
      }
    }

    // Ist das ✕ gerade zu sehen?
    sichtbar(el, e) {
      if (!this.aktiv(el) || el.readOnly || el.disabled || this.leer(el)) return false;
      if (el.getAttribute("data-pebs-x") === "suche" || this.wurzel.activeElement === el) return true;
      if (!e || e.pointerType !== "mouse") return false;
      try {
        return matchMedia("(any-hover: hover)").matches;
      } catch (x) {
        return true;
      }
    }

    // Liegt der Zeiger auf dem ✕? Rechts im Feld, bei mehrzeiligen Feldern oben rechts
    imX(el, e) {
      const r = el.getBoundingClientRect();
      if (!r.width) return false;
      const st = getComputedStyle(el);
      const rechts = el.localName === "textarea" // mehrzeilig: links vom Rollbalken
        ? r.left + (parseFloat(st.borderLeftWidth) || 0) + el.clientWidth
        : r.right - (parseFloat(st.borderRightWidth) || 0);
      const breite = el.hasAttribute("data-pebs-x-eng") ? 26 : 34;
      if (e.clientX < rechts - breite || e.clientX > rechts + 1) return false;
      if (el.localName === "textarea") return e.clientY <= r.top + (parseFloat(st.borderTopWidth) || 0) + 34;
      return true;
    }

    runter(e) {
      this.treffer = null;
      const el = e.target;
      if (e.button || !PebsLeeren.feld(el) || !this.sichtbar(el, e) || !this.imX(el, e)) return;
      this.treffer = { el, fokus: this.wurzel.activeElement === el, zeit: Date.now() };
    }

    klick(e) {
      const t = this.treffer;
      this.treffer = null;
      if (!t || t.el !== e.target || e.button || Date.now() - t.zeit > 2500 || !this.imX(t.el, e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.leeren(t.el, t.fokus);
    }

    leeren(el, fokus) {
      el._pebsLeerAlt = el.value;
      el.value = "";
      this.melden(el, fokus);
      if (fokus && !el.isConnected) this.wiederfinden(el); // die Karte hat das Feld neu gezeichnet: dort weiterschreiben
    }

    // input sofort; change beim Verlassen des Felds wie beim Tippen – oder sofort, wenn es nicht ausgewählt ist
    melden(el, fokus) {
      let ereignis;
      try {
        ereignis = new InputEvent("input", { bubbles: true, composed: true, inputType: "deleteContentBackward" });
      } catch (x) {
        ereignis = new Event("input", { bubbles: true, composed: true });
      }
      el.dispatchEvent(ereignis);
      if (fokus && el.isConnected && this.wurzel.activeElement === el) el._pebsLeerOffen = true;
      else el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    verlassen(el) {
      if (!el || !el._pebsLeerOffen) return;
      delete el._pebsLeerOffen;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    wiederfinden(alt) {
      const merkmal = (el) => [el.localName, el.type, el.name, el.getAttribute("class"),
        ...[...el.attributes].filter((a) => a.name.startsWith("data-") && !a.name.startsWith("data-pebs-x")).map((a) => `${a.name}=${a.value}`)].join("|");
      const m = merkmal(alt);
      const gleich = [...this.wurzel.querySelectorAll("input, textarea")].filter((el) => merkmal(el) === m);
      if (gleich.length === 1) {
        try {
          gleich[0].focus({ preventScroll: true });
        } catch (x) {
          /* nichts */
        }
      }
    }

    // Strg+Z gleich nach dem Leeren holt den Text zurück
    taste(e) {
      const el = e.target;
      if (!el || el._pebsLeerAlt === undefined || el.value !== "") return;
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== "z") return;
      e.preventDefault();
      const alt = el._pebsLeerAlt;
      delete el._pebsLeerAlt;
      el.value = alt;
      const offen = el._pebsLeerOffen;
      delete el._pebsLeerOffen;
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      if (!offen) el.dispatchEvent(new Event("change", { bubbles: true })); // war das Leeren schon gemeldet, auch das Zurückholen
    }

    // Maus über dem ✕: Hand als Zeiger, ✕ dunkler
    zeiger(e) {
      const el = e && e.pointerType === "mouse" && PebsLeeren.feld(e.target) && this.sichtbar(e.target, e) && this.imX(e.target, e)
        ? e.target : null;
      if (el === this.ueber) return;
      if (this.ueber) this.ueber.removeAttribute("data-pebs-x-ueber");
      this.ueber = el;
      if (el) el.setAttribute("data-pebs-x-ueber", "");
    }

    static stil() {
      const bild = (deckung) => `url("data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><circle cx='12' cy='12' r='10' fill='#7a7a7a' fill-opacity='${deckung}'/>`
        + "<path d='M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6' stroke='#fff' stroke-width='2.2' stroke-linecap='round'/></svg>")}")`;
      const v = '[data-pebs-x]:not([data-pebs-x="aus"]):not(:placeholder-shown):read-write';
      const zu = (z) => [`${v}:is(:focus, [data-pebs-x="suche"])${z}`];
      const ueber = (z) => [`${v}:hover${z}`];
      const regel = (sel, inhalt) => `${sel.join(", ")} { ${inhalt} }`;
      const an = `padding-right:30px !important; background-image:${bild(0.6)} !important; background-repeat:no-repeat !important;
        background-size:18px 18px !important; background-position:right 7px center !important; background-origin:padding-box !important;`;
      const eng = "padding-right:24px !important; background-size:15px 15px !important; background-position:right 5px center !important;";
      const oben = "background-position:right calc(7px + var(--pebs-x-rb, 0px)) top 7px !important;";
      const ohneDreher = "-webkit-appearance:none; appearance:none; margin:0;";
      return `
        ${regel(zu(""), an)}
        ${regel(zu("[data-pebs-x-eng]"), eng)}
        ${regel(zu("").map((s) => `textarea${s}`), oben)}
        ${regel(zu("[data-pebs-x-eng]").map((s) => `input[type="number"]${s}::-webkit-inner-spin-button`), ohneDreher)}
        @media (any-hover: hover) {
          ${regel(ueber(""), an)}
          ${regel(ueber("[data-pebs-x-eng]"), eng)}
          ${regel(ueber("").map((s) => `textarea${s}`), oben)}
          ${regel(ueber("[data-pebs-x-eng]").map((s) => `input[type="number"]${s}::-webkit-inner-spin-button`), ohneDreher)}
          ${v}[data-pebs-x-ueber] { cursor:pointer !important; background-image:${bild(0.9)} !important; }
        }
        textarea[data-pebs-x]:not([data-pebs-x="aus"]):read-write { padding-right:30px !important; }
        input[type="search"][data-pebs-x]:not([data-pebs-x="aus"])::-webkit-search-cancel-button { -webkit-appearance:none; appearance:none; display:none; }
      `;
    }
  }
  PebsLeeren.TYPEN = ["text", "search", "number", "email", "url", "tel", "password"];
  PebsLeeren.gebunden = new WeakMap();
  // ------------------------------------------------------------------ Ende „✕ zum Leeren“

  // ------------------------------------------------------------------ Markieren und kopieren (gleich in allen peBs-Karten)
  // Home Assistant sperrt im Dashboard das Markieren (hui-root: user-select:none). Der Baustein macht Texte und Zahlen der
  // Karte wieder markierbar (am Handy lange drücken, am Rechner ziehen oder doppelklicken); Knöpfe, Reiter und Schalter
  // bleiben ausgenommen. Solange etwas markiert oder ein Zettel offen ist, hält halten() das Neuzeichnen an und holt es
  // danach nach. Der Klick am Ende einer Markierung löst nichts aus. In Diagrammen öffnet ein Tipp auf einen Teil mit
  // data-tip (HTML) oder SVG-<title> einen Zettel mit den Werten: Er bleibt stehen, bis woanders getippt wird, lässt sich
  // markieren und kopiert mit „Kopieren“ alles. zeigen(html|{text}, ereignis, element[, behaelter]) öffnet ihn auch für eigene Tooltips.
  // Optionen: nurIn = nur diese Teile markierbar, tips = eigene Tooltips der Karte (bei offenem Zettel ausgeblendet),
  // aktionen = weitere Teile, die selbst etwas tun (dort kein Zettel), titel = auch der Hinweistext (title) von HTML-Teilen.
  class PebsMarkieren {
    constructor(wurzel, optionen = {}) {
      this.wurzel = wurzel;
      this.opt = optionen;
      this.wartet = new Map(); // aufgeschobenes Neuzeichnen, je Aufruf nur das letzte
      this.zettelEl = null;
      this.tippsBlatt = null;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsMarkieren.stil(optionen));
        const neu = [blatt];
        if (optionen.tips) {
          this.tippsBlatt = new CSSStyleSheet();
          this.tippsBlatt.replaceSync(`${optionen.tips} { visibility:hidden !important; }`);
          this.tippsBlatt.disabled = true;
          neu.push(this.tippsBlatt);
        }
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), ...neu];
      } catch (e) {
        /* ältere Browser: ohne eigenen Stil */
      }
      if (!wurzel || typeof wurzel.addEventListener !== "function") return; // ohne echtes DOM (Tests)
      wurzel.addEventListener("pointerdown", (e) => this._runter(e), true);
      wurzel.addEventListener("click", (e) => this._klickVorher(e), true);
      wurzel.addEventListener("click", (e) => this._klickNachher(e));
      PebsMarkieren.global();
    }

    static stil(o) {
      return `${o.nurIn || ":host"} { -webkit-user-select:text; user-select:text; -webkit-touch-callout:default; }
      ${PebsMarkieren.NICHT_MARKIERBAR} { -webkit-user-select:none; user-select:none; }
      input, textarea, [contenteditable]:not([contenteditable="false"]) { -webkit-user-select:text; user-select:text; }
      .pebs-mk-zettel { position:absolute; z-index:30; box-sizing:border-box; min-width:130px; max-width:min(300px, calc(100% - 8px));
        padding:8px 10px 6px; border-radius:10px; border:1px solid var(--divider-color, #ddd); text-align:left; white-space:normal;
        background:var(--card-background-color, var(--ha-card-background, #fff)); color:var(--primary-text-color, #212121);
        box-shadow:0 4px 14px rgba(0,0,0,.22); font-size:.82rem; line-height:1.4; font-weight:normal; letter-spacing:normal;
        -webkit-user-select:text; user-select:text; pointer-events:auto; cursor:auto; }
      .pebs-mk-inhalt { overflow-wrap:anywhere; }
      .pebs-mk-inhalt.pebs-mk-text { white-space:pre-line; }
      .pebs-mk-leiste { display:flex; justify-content:flex-end; gap:6px; margin-top:6px; }
      .pebs-mk-zettel button { all:unset; display:inline-flex; align-items:center; box-sizing:border-box; padding:3px 10px; min-height:26px;
        border-radius:13px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.78rem; line-height:1.2;
        color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
      .pebs-mk-zettel button:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
      .pebs-mk-zettel button.pebs-mk-zu { color:var(--secondary-text-color, #727272); }`;
    }

    // Markierter Text in dieser Karte?
    markiert() {
      let s = null;
      try {
        s = this.wurzel.getSelection ? this.wurzel.getSelection() : document.getSelection();
      } catch (e) {
        s = null;
      }
      if (!s || s.isCollapsed || !s.rangeCount || !String(s).trim()) return false;
      const drin = (n) => !!n && (n === this.wurzel.host || this.wurzel.contains(n));
      if (drin(s.anchorNode) || drin(s.focusNode)) return true;
      try {
        const r = s.getComposedRanges ? s.getComposedRanges({ shadowRoots: [this.wurzel] })[0] : null;
        return !!r && (drin(r.startContainer) || drin(r.endContainer));
      } catch (e) {
        return false;
      }
    }

    belegt() {
      if (this.zettelEl && !this.zettelEl.isConnected) this.zettelZu(false);
      return !!this.zettelEl || this.markiert();
    }

    // Am Anfang des Neuzeichnens: if (this._mk.halten(() => this._render())) return; – später kommt jeder Aufruf einmal dran
    halten(weiter) {
      if (!this.belegt()) return false;
      const k = String(weiter);
      this.wartet.delete(k);
      this.wartet.set(k, weiter);
      PebsMarkieren.wartende.add(this);
      return true;
    }

    nachholen() {
      if (PebsMarkieren.unten || this.belegt()) return;
      PebsMarkieren.wartende.delete(this);
      const alle = [...this.wartet.values()];
      this.wartet.clear();
      alle.forEach((f) => {
        try {
          f();
        } catch (e) {
          console.error(e);
        }
      });
    }

    // Knopf antippen beendet die Markierung, damit er wirkt; in Text tippen erledigt der Browser selbst
    _runter(e) {
      if (e.button || !this.markiert()) return;
      let weg = !!this.opt.nurIn;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.matches(PebsMarkieren.STEUERUNG)) {
          weg = true;
          break;
        }
        const st = getComputedStyle(el);
        const us = st.userSelect || st.webkitUserSelect;
        if (us && us !== "auto") {
          weg = us === "none";
          break;
        }
      }
      if (weg) {
        try {
          document.getSelection().removeAllRanges();
        } catch (e2) {
          /* nichts */
        }
      }
    }

    // Ende einer Markierung (ziehen, doppelt oder dreifach klicken): nicht auf- und zuklappen oder auswählen
    _klickVorher(e) {
      if (e.button || !this.markiert()) return;
      let zusammenfassung = false;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.matches(PebsMarkieren.STEUERUNG)) return;
        if (el.localName === "summary") zusammenfassung = true;
      }
      e.stopImmediatePropagation();
      e.stopPropagation();
      if (zusammenfassung) e.preventDefault();
    }

    _klickNachher(e) {
      if (e.button || this.markiert()) return;
      let quelle = null;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.classList.contains("pebs-mk-zettel") || el.matches(PebsMarkieren.AKTION)) return;
        if (this.opt.aktionen && el.matches(this.opt.aktionen)) return;
        if (!quelle) quelle = PebsMarkieren.quelle(el, this.opt.titel);
      }
      if (!quelle) return;
      // erst nach den Klick-Handlern der Karte: zeichnet sie dabei neu, war es eine Aktion – dann kein Zettel
      const pfad = e.composedPath();
      const ort = { clientX: e.clientX, clientY: e.clientY, composedPath: () => pfad };
      setTimeout(() => {
        if (quelle.el.isConnected && !this.markiert()) {
          this.zeigen(quelle.html != null ? quelle.html : { text: quelle.text }, ort, quelle.el);
        }
      }, 0);
    }

    static quelle(el, mitTitel) {
      const tip = el.getAttribute("data-tip");
      if (tip && tip.trim()) return { el, html: tip };
      if (typeof SVGElement !== "undefined" && el instanceof SVGElement) {
        const t = [...el.children].find((k) => k.localName === "title");
        const text = t ? t.textContent.trim() : "";
        if (text) return { el, text };
      }
      const titel = mitTitel ? (el.getAttribute("title") || "").trim() : "";
      return titel ? { el, text: titel } : null;
    }

    // Zettel mit den Werten (html: Text mit HTML der Karte, sonst { text }); behaelter: wohin (auch die Wurzel selbst)
    zeigen(inhaltWert, ereignis, el, behaelter) {
      this.zettelZu(false);
      const pfad = ereignis && ereignis.composedPath ? ereignis.composedPath() : [];
      // Kind ohne eigenes Schatten-DOM (dort würde der Zettel nicht gezeigt), sonst die Wurzel selbst
      const ohne = (x) => x && x.nodeType === 1 && !x.shadowRoot && !/^(style|link|script|template)$/.test(x.localName);
      behaelter = behaelter
        || pfad.find((x) => x && x.localName === "ha-card" && this.wurzel.contains(x))
        || (el && el.closest && el.closest("ha-card"))
        || this.wurzel.querySelector("ha-card")
        || [...this.wurzel.children].find(ohne)
        || this.wurzel;
      const mass = behaelter.host || behaelter; // an der Wurzel selbst: an der Karte messen
      const z = document.createElement("div");
      z.className = "pebs-mk-zettel";
      z.setAttribute("role", "dialog");
      z.setAttribute("aria-label", "Werte");
      z.innerHTML = '<div class="pebs-mk-inhalt"></div><div class="pebs-mk-leiste">'
        + '<button type="button" class="pebs-mk-kopieren">Kopieren</button>'
        + '<button type="button" class="pebs-mk-zu" title="Schließen" aria-label="Schließen">✕</button></div>';
      const inhalt = z.firstElementChild;
      if (typeof inhaltWert === "string") inhalt.innerHTML = inhaltWert;
      else {
        inhalt.textContent = (inhaltWert && inhaltWert.text) || "";
        inhalt.classList.add("pebs-mk-text");
      }
      z.querySelector(".pebs-mk-kopieren").addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const k = ev.currentTarget;
        const ok = await PebsMarkieren.kopieren(inhalt.innerText.trim());
        k.textContent = ok ? "✓ Kopiert" : "✗ Nicht kopiert";
        clearTimeout(k._uhr);
        k._uhr = setTimeout(() => { k.textContent = "Kopieren"; }, 1800);
      });
      z.querySelector(".pebs-mk-zu").addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.zettelZu();
      });
      if (getComputedStyle(mass).position === "static") mass.style.position = "relative";
      behaelter.appendChild(z);
      this.zettelEl = z;
      PebsMarkieren.offen.add(this);
      if (this.tippsBlatt) this.tippsBlatt.disabled = false;
      this._legen(z, mass, ereignis, el);
    }

    _legen(z, b, e, el) {
      const er = el && el.getBoundingClientRect ? el.getBoundingClientRect() : b.getBoundingClientRect();
      const x = e && e.clientX ? e.clientX : er.left + er.width / 2;
      const y = e && e.clientY ? e.clientY : er.top + er.height / 2;
      const br = b.getBoundingClientRect();
      const ox = br.left + b.clientLeft;
      const oy = br.top + b.clientTop;
      const zb = z.offsetWidth;
      const zh = z.offsetHeight;
      const bb = b.clientWidth;
      const bh = b.clientHeight;
      const links = Math.max(4, Math.min(x - ox - zb / 2, bb - zb - 4));
      let oben = y - oy + 16;
      if (oben + zh > bh - 4 && y - oy - zh - 16 >= 4) oben = y - oy - zh - 16;
      const st = getComputedStyle(b);
      const schneidet = st.overflowX !== "visible" || st.overflowY !== "visible";
      if (schneidet && (oben + zh > bh - 2 || oben < 2 || zb > bb - 8)) {
        // Karte zu klein und schneidet ab: über allem am Bildschirm festmachen
        z.style.position = "fixed";
        const fl = Math.max(4, Math.min(x - zb / 2, window.innerWidth - zb - 4));
        const fo = y + 16 + zh > window.innerHeight - 4 ? Math.max(4, y - zh - 16) : y + 16;
        z.style.left = `${fl}px`;
        z.style.top = `${fo}px`;
        const ist = z.getBoundingClientRect(); // ein Vorfahr mit transform verschiebt „fixed“ – ausgleichen
        z.style.left = `${2 * fl - ist.left}px`;
        z.style.top = `${2 * fo - ist.top}px`;
        return;
      }
      z.style.left = `${links}px`;
      z.style.top = `${oben}px`;
    }

    zettelZu(nachholen = true) {
      if (this.zettelEl) this.zettelEl.remove();
      this.zettelEl = null;
      PebsMarkieren.offen.delete(this);
      if (this.tippsBlatt) this.tippsBlatt.disabled = true;
      if (nachholen) PebsMarkieren.spaeter();
    }

    static async kopieren(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (e) {
        /* weiter mit dem alten Weg */
      }
      const feld = document.createElement("textarea");
      feld.value = text;
      feld.setAttribute("readonly", "");
      feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      document.body.appendChild(feld);
      feld.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      feld.remove();
      return ok;
    }

    static spaeter(ms = 150) {
      clearTimeout(PebsMarkieren.uhr);
      PebsMarkieren.uhr = setTimeout(() => [...PebsMarkieren.wartende].forEach((m) => m.nachholen()), ms);
    }

    static global() {
      if (PebsMarkieren.bereit || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
      PebsMarkieren.bereit = true;
      document.addEventListener("selectionchange", () => PebsMarkieren.spaeter());
      window.addEventListener("pointerdown", (e) => {
        PebsMarkieren.unten = true;
        const pfad = e.composedPath();
        [...PebsMarkieren.offen].forEach((m) => {
          if (!pfad.includes(m.zettelEl)) m.zettelZu();
        });
        // Tipp außerhalb einer wartenden Karte beendet deren Markierung – wo nichts markierbar ist, hebt der Browser
        // sie sonst nicht auf und die Karte bliebe angehalten
        if (!e.button) {
          [...PebsMarkieren.wartende].forEach((m) => {
            if (!pfad.includes(m.wurzel.host) && m.markiert()) {
              try {
                document.getSelection().removeAllRanges();
              } catch (e2) {
                /* nichts */
              }
            }
          });
        }
      }, true);
      const hoch = () => {
        PebsMarkieren.unten = false;
        PebsMarkieren.spaeter(300);
      };
      window.addEventListener("pointerup", hoch, true);
      window.addEventListener("pointercancel", hoch, true);
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") [...PebsMarkieren.offen].forEach((m) => m.zettelZu());
      }, true);
    }
  }
  PebsMarkieren.wartende = new Set();
  PebsMarkieren.offen = new Set();
  PebsMarkieren.unten = false;
  PebsMarkieren.LEER = { halten: () => false, zeigen() {}, zettelZu() {}, markiert: () => false };
  PebsMarkieren.STEUERUNG = "button, a[href], input, select, textarea, label, option, [role=tab], [role=link], [role=menuitem], "
    + "[role=option], [role=checkbox], [role=switch], [role=slider], [contenteditable]:not([contenteditable=false]), ha-icon-button, "
    + "ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-select, ha-textfield, ha-slider, ha-formfield";
  PebsMarkieren.AKTION = `${PebsMarkieren.STEUERUNG}, summary, [role=button], [data-aktion], [data-action], [data-a], [data-tab], [data-pick], [onclick]`;
  PebsMarkieren.NICHT_MARKIERBAR = "button, label, select, option, [role=tab], [role=switch], [role=checkbox], [draggable=true], "
    + "ha-icon, ha-svg-icon, ha-state-icon, ha-icon-button, ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-slider, ha-select";
  // ------------------------------------------------------------------ Ende „Markieren und kopieren“

  // ------------------------------------------------------------------ Auf- und Zuklappen (gleich in allen peBs-Karten)
  // Jeder aufklappbare Bereich (<details>) zeigt rechts in seiner Überschrift einen Doppelpfeil als Markierung: nach unten =
  // lässt sich aufklappen, nach oben = ist offen. Die ganze Zeile der Überschrift reagiert auf Tipp und Klick, ein Tipp auf
  // eine offene Überschrift klappt den Bereich wieder zu. Ist ein Bereich offen, steht an seinem Ende die Zeile „Zuklappen“
  // mit Doppelpfeil nach oben – auch sie reagiert auf ganzer Breite. Danach rollt die Überschrift wieder ins Bild, falls sie
  // nach oben hinausgeschoben war. Am Aufbau der Karte ändert sich nichts: Pfeil und Zeile unten sind reine Gestaltung
  // (::after), der Tipp auf die Zeile unten wird an der Wurzel abgefangen; die Karte erfährt das Zuklappen wie gewohnt über
  // „toggle“. Ausnehmen: <details data-pebs-klapp="aus"> (z. B. Menüs, die nur wie ein Aufklapp-Bereich gebaut sind).
  // Bereiche mit eigenem Verfahren (die Karte merkt sich selbst, was offen ist, und zeichnet neu; ab 02.01.2027): In die Zeile
  // oben kommt ${PebsKlappen.kopf(offen)} – Doppelpfeil rechts, mit kopf(offen, true) steht davor „aufklappen“ bzw.
  // „zuklappen“, mit kopf(offen, false, true) sitzt der Pfeil oben (der aufgeklappte Inhalt steckt in derselben Zeile). Ans
  // Ende des offenen Bereichs kommt ${PebsKlappen.fuss(`data-aktion="…"`)} mit genau den data-Angaben der Zeile oben: eine
  // Zeile über die ganze Breite, die dasselbe auslöst; danach rollt die Zeile oben wieder ins Bild. Ein kleiner Knopf oder Link,
  // der darunter etwas aufklappt, bekommt ${PebsKlappen.kopfKlein(offen)}: kleiner Doppelpfeil hinter dem Text.
  // Einbinden: PebsKlappen.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  class PebsKlappen {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let k = PebsKlappen.gebunden.get(wurzel);
      if (!k) {
        k = new PebsKlappen(wurzel);
        PebsKlappen.gebunden.set(wurzel, k);
      }
      return k;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsKlappen.stil());
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
      } catch (e) {
        return; // ältere Browser oder Tests ohne echtes DOM: ohne Pfeil und ohne Zeile unten
      }
      if (typeof wurzel.addEventListener !== "function") return;
      wurzel.addEventListener("click", (e) => this.klick(e));
      wurzel.addEventListener("click", (e) => this.fussKlick(e), true);
      wurzel.addEventListener("keydown", (e) => {
        if (e.defaultPrevented || (e.key !== "Enter" && e.key !== " ") || !e.target?.classList?.contains("pebs-klapp-fuss")) return;
        e.preventDefault();
        e.target.click();
      });
    }

    // Angaben für die Zeile oben eines Bereichs mit eigenem Verfahren
    static kopf(auf, wort = false, innen = false) {
      return ` data-pebs-kopf="${auf ? "auf" : "zu"}"${wort ? " data-pebs-wort" : ""}${innen ? " data-pebs-innen" : ""}`;
    }

    // kleiner Doppelpfeil hinter einem Knopf oder Link, der darunter etwas aufklappt
    static kopfKlein(auf) {
      return ` data-pebs-auf="${auf ? "auf" : "zu"}"`;
    }

    // Zeile „Zuklappen“ unten; angaben = dieselben data-Angaben wie in der Zeile oben
    static fuss(angaben, text = "Zuklappen") {
      return `<div class="pebs-klapp-fuss" role="button" tabindex="0" ${angaben}>${text}</div>`;
    }

    // Tipp auf „Zuklappen“ unten: Die Karte klappt selbst zu (gleiche data-Angaben) – hier rollt nur die Zeile oben ins Bild
    fussKlick(e) {
      const f = e.target?.closest?.(".pebs-klapp-fuss");
      if (!f || typeof requestAnimationFrame !== "function") return;
      const daten = [...f.attributes].filter((a) => a.name.startsWith("data-") && !/^data-pebs-(kopf|auf|wort|innen|weiter)$/.test(a.name));
      if (!daten.length) return;
      const passt = (el) => daten.every((a) => el.getAttribute(a.name) === a.value);
      const wahl = daten.map((a) => `[${a.name}]`).join("");
      const zeigen = (rest) => {
        const kopf = [...this.wurzel.querySelectorAll(`[data-pebs-kopf]${wahl}, [data-pebs-auf]${wahl}`)].find(passt);
        if (kopf && (kopf.getAttribute("data-pebs-kopf") || kopf.getAttribute("data-pebs-auf")) === "zu") {
          if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) return PebsPosition.zeigen(kopf);
          const r = kopf.getBoundingClientRect();
          const hoehe = window.innerHeight || document.documentElement.clientHeight;
          if (r.top < 64 || r.top > hoehe - 40) kopf.scrollIntoView({ block: "center", behavior: "auto" });
        } else if (rest) setTimeout(() => zeigen(rest - 1), 120);
      };
      requestAnimationFrame(() => requestAnimationFrame(() => zeigen(5)));
    }

    // Ein Klick, der den Bereich selbst trifft (nicht seinen Inhalt), und zwar in der Zeile ganz unten
    klick(e) {
      const d = e.target;
      if (!d || d.localName !== "details" || !d.open || d.getAttribute("data-pebs-klapp") === "aus") return;
      if (!PebsKlappen.inZeileUnten(d, e.clientY)) return;
      e.preventDefault();
      d.open = false;
      const kopf = d.querySelector(":scope > summary") || d;
      const zeigen = () => {
        const r = kopf.getBoundingClientRect();
        const hoehe = window.innerHeight || document.documentElement.clientHeight;
        if (r.top < 64 || r.bottom > hoehe) kopf.scrollIntoView({ block: "center", behavior: "auto" });
      };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(zeigen);
      else zeigen();
    }

    static inZeileUnten(d, y) {
      const r = d.getBoundingClientRect();
      let hoehe = 40, rand = 0;
      try {
        const zeile = getComputedStyle(d, "::after"), eigen = getComputedStyle(d);
        const px = (v) => parseFloat(v) || 0;
        hoehe = (px(zeile.height) || 20) + px(zeile.paddingTop) + px(zeile.paddingBottom) + px(zeile.borderTopWidth);
        rand = px(eigen.paddingBottom) + px(eigen.borderBottomWidth);
      } catch (e) {
        /* dann mit den üblichen Maßen */
      }
      return y >= r.bottom - rand - hoehe - 1 && y <= r.bottom;
    }

    static pfeil(pfad) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#8a8a8a" d="${pfad}"/></svg>`;
      return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    }

    static stil() {
      const K = `details:not([data-pebs-klapp="aus"])`;
      const runter = PebsKlappen.pfeil("M16.59,5.59L18,7L12,13L6,7L7.41,5.59L12,10.17L16.59,5.59M16.59,11.59L18,13L12,19L6,13L7.41,11.59L12,16.17L16.59,11.59Z");
      const hoch = PebsKlappen.pfeil("M7.41,18.41L6,17L12,11L18,17L16.59,18.41L12,13.83L7.41,18.41M7.41,12.41L6,11L12,5L18,11L16.59,12.41L12,7.83L7.41,12.41Z");
      return `
        ${K} > summary { cursor: pointer; list-style: none; position: relative; box-sizing: border-box; padding-right: 30px;
          min-height: 28px; -webkit-tap-highlight-color: transparent; }
        ${K} > summary::-webkit-details-marker { display: none; }
        ${K} > summary::marker { content: ""; }
        ${K} > summary::after { content: ""; position: absolute; right: 4px; top: 50%; width: 22px; height: 22px;
          margin: -11px 0 0; padding: 0; border: 0; transform: none; background: ${runter} center / 22px 22px no-repeat; }
        ${K}[open] > summary::after { background-image: ${hoch}; }
        ${K}[open]::after { content: "Zuklappen"; display: block; box-sizing: content-box; height: 20px; line-height: 20px;
          margin: 8px 0 0; padding: 10px 30px 10px 4px; border-top: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3));
          color: var(--secondary-text-color, #727272); font-size: 13px; font-weight: 400; text-align: left; cursor: pointer;
          background: ${hoch} right 4px center / 22px 22px no-repeat; -webkit-tap-highlight-color: transparent; }
        [data-pebs-kopf] { position: relative; box-sizing: border-box; cursor: pointer; padding-right: 34px !important;
          -webkit-tap-highlight-color: transparent; }
        [data-pebs-kopf][data-pebs-innen] { padding-right: 0 !important; }
        [data-pebs-kopf]::after { content: ""; position: absolute; right: 6px; top: 50%; width: 22px; height: 22px; margin: -11px 0 0;
          padding: 0; border: 0; transform: none; background: #8a8a8a; pointer-events: none;
          -webkit-mask: ${runter} center / 22px 22px no-repeat; mask: ${runter} center / 22px 22px no-repeat; }
        [data-pebs-kopf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
        [data-pebs-kopf][data-pebs-innen]::after { top: 10px; margin: 0; }
        [data-pebs-kopf][data-pebs-wort] { padding-right: 112px !important; }
        [data-pebs-kopf][data-pebs-wort]::before { content: "aufklappen"; position: absolute; right: 31px; top: 50%; height: 20px;
          margin: -10px 0 0; line-height: 20px; font-size: 12px; font-weight: 600; color: var(--primary-color, #03a9f4);
          white-space: nowrap; pointer-events: none; }
        [data-pebs-kopf="auf"][data-pebs-wort]::before { content: "zuklappen"; }
        [data-pebs-kopf][data-pebs-wort]::after { background: var(--primary-color, #03a9f4); }
        [data-pebs-auf]::after { content: ""; display: inline-block; flex: none; width: 16px; height: 16px; margin: 0 -2px 0 4px; padding: 0;
          border: 0; vertical-align: -3px; background: currentColor; -webkit-mask: ${runter} center / 16px 16px no-repeat;
          mask: ${runter} center / 16px 16px no-repeat; }
        [data-pebs-auf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
        :is(.kpi, .kachel)[data-pebs-auf] { position: relative; }
        :is(.kpi, .kachel)[data-pebs-auf]::after { position: absolute; top: 7px; right: 8px; margin: 0; background: #8a8a8a; }
        .pebs-klapp-fuss { display: block; box-sizing: border-box; width: 100%; margin: 8px 0 2px; padding: 8px 34px 8px 10px;
          min-height: 36px; line-height: 20px; border: 0; border-radius: 8px; font-size: 13px; font-weight: 600; text-align: left;
          color: var(--secondary-text-color, #727272); cursor: pointer; user-select: none; -webkit-user-select: none;
          background: ${hoch} right 6px center / 22px 22px no-repeat rgba(127, 127, 127, 0.14);
          -webkit-tap-highlight-color: transparent; }
        @media (max-width: 480px) {
          [data-pebs-kopf][data-pebs-wort] { padding-right: 34px !important; }
          [data-pebs-kopf][data-pebs-wort]::before { display: none; }
        }
      `;
    }
  }
  PebsKlappen.gebunden = new WeakMap();
  // ------------------------------------------------------------------ Ende „Auf- und Zuklappen“

  // ------------------------------------------------------------------ Fragezeichen und Zahnrad (gleich in allen peBs-Karten)
  // Über der Karte steht rechts außen eine schmale Zeile mit zwei Zeichen: Fragezeichen = Erklärungen (grün umrandet),
  // Zahnrad = Einstellungen (blau umrandet). Nur die Zeichen öffnen (nicht die Zeile, kein Pfeil nach unten); der Bereich
  // geht direkt darunter auf und schiebt die Karte nach unten. Oben und unten hat er je eine Zeile in der Rahmenfarbe mit
  // Pfeil nach oben, die auf ganzer Breite schließt. Die Erklärungen sind nach Abschnitten gegliedert (Balken über die
  // ganze Breite): „Zu den Einstellungen“ (nur solange sie offen sind), „Zum Reiter …“ (nur der gerade offene), „Allgemein“.
  // Muster: peBs FRITZ!Box-Infos 1.14.0 (Wünsche des Nutzers vom 30.12.2026); Stand des Bausteins: 30.12.2026.
  //
  // Einbinden (Karten, die alles neu zeichnen – shadowRoot.innerHTML = …):
  //   direkt nach dem Zeichnen, vor dem Anbinden der Klicks:
  //     PebsLeiste.zeichnen(this, { hilfe: () => [[titel, html], …], einst: () => html, geaendert: bool, neu: () => this._render() });
  //   hilfe  – Abschnitte der Erklärungen; leere fallen weg. Fehlt hilfe, gibt es kein Fragezeichen.
  //   einst  – eigene Einstellungen der Karte als HTML (wird in den blauen Bereich gesetzt). Fehlt einst, zeigt die Karte
  //            das Zahnrad nur, wenn „peBs Menü-Zahlen“ Schalter für sie hat (es fragt dann pebsEinstellungenPlatz() ab).
  //   einstHilfe – Erklärung zu den Einstellungen (HTML), steht bei offenen Einstellungen als erster Abschnitt.
  //   geaendert – oranger Punkt am Zahnrad (nicht gespeicherte Änderungen).
  //   schonen – true: Erklärungen und Einstellungen nur bei Änderung neu setzen, die Einstellungen nie, während darin
  //            getippt wird (für Karten, die nur Teile neu zeichnen und ihre Klicks an der Wurzel abfangen).
  //   neu    – zeichnet die Karte neu, wenn ein Bereich auf- oder zugeht. Fehlt neu (Karten, die ihr Gerüst nur einmal bauen),
  //            zeichnet nur der Baustein seine Zeile und Bereiche neu.
  //   In der Karte außerdem: pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }
  // Der Baustein hält seine Zeile und die beiden Bereiche in einem eigenen Knoten und setzt ihn nach jedem Zeichnen wieder
  // an den Anfang – so überleben die Schalter von „peBs Menü-Zahlen“ das Neuzeichnen. Offen/zu merkt er sich selbst:
  // PebsLeiste.offen(karte, "einst" | "hilfe") und PebsLeiste.oeffnen(karte, name, auf = true, zeichnen = true).
  class PebsLeiste {
    static stand(karte) {
      return (karte._pl ||= { hilfe: false, einst: false, mz: 0, knoten: null, opt: {}, gebunden: false });
    }

    static offen(karte, name) { return !!PebsLeiste.stand(karte)[name === "hilfe" ? "hilfe" : "einst"]; }

    static oeffnen(karte, name, auf = true, zeichnen = true) {
      const p = PebsLeiste.stand(karte), n = name === "hilfe" ? "hilfe" : "einst";
      if (p[n] === !!auf) return;
      p[n] = !!auf;
      if (!zeichnen) return;
      if (typeof p.opt.neu === "function") p.opt.neu(); else PebsLeiste.zeichnen(karte, p.opt); // ohne „neu“ zeichnet nur der Baustein neu
    }

    // Für „peBs Menü-Zahlen“ (ab 2.14.0): Platz für seine Schalter, solange die Einstellungen offen sind
    static platz(karte) {
      const p = PebsLeiste.stand(karte), neu = !PebsLeiste.mzDa(p);
      p.mz = Date.now();
      if (neu && p.knoten) PebsLeiste.leiste(karte); // jetzt ist bekannt, dass es Schalter gibt: Zahnrad zeigen
      return p.einst && p.knoten ? p.knoten.querySelector("#pl-mz") : null;
    }

    static mzDa(p) { return Date.now() - p.mz < 20000; }

    static esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

    static bauen(karte) {
      const p = PebsLeiste.stand(karte);
      if (p.knoten) return p.knoten;
      const k = p.knoten = document.createElement("div");
      k.id = "pl";
      const zu = (name, icon, text) => `<div id="pl-${name}" class="pl pl-${name}" hidden><button type="button" class="pl-zu" data-pl="${name}-zu" title="${text} schließen"><ha-icon icon="${icon}"></ha-icon><span>${text}</span><i class="pl-version"></i><b>▴</b></button><div id="pl-${name}-inhalt" class="pl-inhalt"></div>${name === "einst" ? `<div id="pl-mz" class="pl-inhalt pl-mz"></div>` : ""}<button type="button" class="pl-zu unten" data-pl="${name}-zu" data-unten="1" title="${text} schließen"><b>▴</b>${text} schließen</button></div>`;
      k.innerHTML = `<style>${PebsLeiste.stil()}</style><div id="pl-leiste"></div>${zu("hilfe", "mdi:help-circle-outline", "Erklärungen")}${zu("einst", "mdi:cog-outline", "Einstellungen")}`;
      return k;
    }

    static binden(karte) {
      const p = PebsLeiste.stand(karte), w = karte.shadowRoot;
      if (p.gebunden || !w || typeof w.addEventListener !== "function") return;
      p.gebunden = true;
      w.addEventListener("click", (ev) => {
        const el = (ev.composedPath?.() || []).find((x) => x?.dataset?.pl);
        if (!el || !p.knoten?.contains(el)) return;
        ev.stopPropagation();
        const a = el.dataset.pl;
        if (a === "hilfe") PebsLeiste.oeffnen(karte, "hilfe", !p.hilfe);
        else if (a === "einst") PebsLeiste.oeffnen(karte, "einst", !p.einst);
        else if (a === "hilfe-zu" || a === "einst-zu") {
          PebsLeiste.oeffnen(karte, a.startsWith("hilfe") ? "hilfe" : "einst", false);
          // unten geschlossen: die Zeile mit den Zeichen wieder ins Bild holen (nur so weit wie nötig)
          if (el.dataset.unten) {
            const z = p.knoten.querySelector("#pl-leiste");
            if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) PebsPosition.zeigen(z);
          }
        }
      }, true);
    }

    static leiste(karte) {
      const p = PebsLeiste.stand(karte), o = p.opt, ziel = p.knoten.querySelector("#pl-leiste");
      const mitHilfe = typeof o.hilfe === "function", mitEinst = typeof o.einst === "function" || PebsLeiste.mzDa(p);
      if (!mitEinst && p.einst) p.einst = false;
      const html = !mitHilfe && !mitEinst ? "" : `<div class="pl-leiste">${mitHilfe ? `<button type="button" class="pl-knopf pl-k-hilfe${p.hilfe ? " an" : ""}" data-pl="hilfe" aria-expanded="${p.hilfe}" aria-label="Erklärungen" title="Erklärungen zu dem, was gerade offen ist"><ha-icon icon="mdi:help-circle-outline"></ha-icon></button>` : ""}${mitEinst ? `<button type="button" class="pl-knopf pl-k-einst${p.einst ? " an" : ""}" data-pl="einst" aria-expanded="${p.einst}" aria-label="Einstellungen" title="Einstellungen${o.geaendert ? " – nicht gespeicherte Änderungen" : ""}"><ha-icon icon="mdi:cog-outline"></ha-icon>${o.geaendert ? `<span class="pl-punkt">•</span>` : ""}</button>` : ""}</div>`;
      if (p.leisteHtml !== html) { ziel.innerHTML = html; p.leisteHtml = html; }
    }

    static zeichnen(karte, opt = {}) {
      const w = karte.shadowRoot;
      if (!w || typeof document === "undefined" || typeof w.insertBefore !== "function") return; // Tests ohne echtes DOM: ohne Zeile
      const p = PebsLeiste.stand(karte);
      p.opt = opt;
      const k = PebsLeiste.bauen(karte);
      PebsLeiste.binden(karte);
      if (w.firstChild !== k) w.insertBefore(k, w.firstChild);
      // Versionsnummer der Karte rechts in der Kopfzeile beider Bereiche (opt.version), statt unten in den Erklärungen
      k.querySelectorAll(".pl-version").forEach((v) => { const nr = opt.version || karte.pebsVersion; const s = nr ? `Version ${nr}` : ""; if (v.textContent !== s) v.textContent = s; });
      PebsLeiste.leiste(karte);
      const teil = (titel, html) => (html ? `<div class="pl-teil"><div class="pl-titel">${titel}</div>${html}</div>` : "");
      const hilfe = k.querySelector("#pl-hilfe"), einst = k.querySelector("#pl-einst");
      // zuerst die Einstellungen: Ihre Erklärung („Zu den Einstellungen“) kann dabei erst entstehen
      einst.hidden = !p.einst;
      const eigen = p.einst && typeof opt.einst === "function" ? opt.einst() || "" : "";
      const ziel = k.querySelector("#pl-einst-inhalt");
      // schonen: Bereich nur bei Änderung neu setzen und nie, während darin getippt wird (Karten, die nur Teile neu zeichnen)
      const aktiv = w.activeElement, tippt = opt.schonen && aktiv && ziel.contains(aktiv) && /^(INPUT|TEXTAREA|SELECT)$/.test(aktiv.tagName);
      if (!(opt.schonen && (tippt || p.einstHtml === eigen))) { ziel.innerHTML = eigen; p.einstHtml = eigen; }
      ziel.hidden = !eigen;
      const hilfeAuf = p.hilfe && typeof opt.hilfe === "function";
      hilfe.hidden = !hilfeAuf;
      const hilfeHtml = hilfeAuf
        ? (p.einst && opt.einstHilfe ? teil("Zu den Einstellungen", typeof opt.einstHilfe === "function" ? opt.einstHilfe() : opt.einstHilfe) : "")
          + (opt.hilfe() || []).filter(Boolean).map(([t, h]) => teil(t, h)).join("")
        : "";
      // schonen: Aufgeklapptes bleibt offen, solange sich der Text nicht ändert
      if (!(opt.schonen && p.hilfeHtml === hilfeHtml)) { k.querySelector("#pl-hilfe-inhalt").innerHTML = hilfeHtml; p.hilfeHtml = hilfeHtml; }
    }

    static stil() {
      const grund = "var(--card-background-color, var(--ha-card-background, #fff))";
      return `
        #pl { display: block; color: var(--primary-text-color); font-size: 14px; }
        .pl-leiste { display: flex; justify-content: flex-end; align-items: center; gap: 2px; min-height: 32px; padding: 0 8px; }
        .pl-knopf { position: relative; flex: none; display: flex; align-items: center; justify-content: center; width: 40px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--secondary-text-color); cursor: pointer; --mdc-icon-size: 20px; }
        .pl-knopf:hover, .pl-knopf:focus-visible { color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 10%, transparent); outline: none; }
        .pl-knopf.pl-k-einst.an { color: #1976d2; } .pl-knopf.pl-k-hilfe.an { color: var(--success-color, #43a047); }
        .pl-punkt { position: absolute; top: -2px; right: 4px; font-size: 20px; line-height: 1; color: var(--accent-color, #ff9800); }
        .pl { --pl-farbe: #1976d2; --pl-grund: color-mix(in srgb, var(--primary-text-color) 7%, ${grund}); --pl-kopf: color-mix(in srgb, var(--primary-text-color) 28%, ${grund});
          margin: 0 8px 8px; border: 2px solid var(--pl-farbe); border-radius: 12px; overflow: hidden; background: var(--pl-grund); color: var(--primary-text-color); }
        .pl[hidden], .pl-inhalt[hidden] { display: none; }
        .pl-hilfe { --pl-farbe: var(--success-color, #43a047); --pl-grund: color-mix(in srgb, var(--success-color, #43a047) 9%, ${grund}); --pl-kopf: color-mix(in srgb, var(--success-color, #43a047) 46%, ${grund}); }
        .pl-zu { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; margin: 0; padding: 2px 12px; border: 0; border-radius: 0; background: var(--pl-farbe); font: inherit; font-size: 13px; font-weight: 600; color: #fff; cursor: pointer; text-align: left; --mdc-icon-size: 16px; }
        .pl-zu span { flex: 1; min-width: 0; } .pl-zu .pl-version { flex: none; font-style: normal; font-weight: 400; font-size: 12px; opacity: .9; } .pl-zu b { flex: none; font-size: 13px; padding: 0 6px; }
        .pl-zu.unten { justify-content: center; font-weight: 500; } .pl-zu.unten b { padding: 0 6px 0 0; }
        .pl-inhalt { padding: 6px 12px 8px; } .pl-mz:empty { display: none; } .pl-inhalt:not([hidden]) + .pl-mz { border-top: 1px solid var(--divider-color); }
        .pl-titel { margin: 10px -12px 4px; padding: 6px 12px; background: var(--pl-kopf); font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--primary-text-color); }
        .pl-hilfe .pl-inhalt { padding-top: 0; } .pl-hilfe .pl-teil:first-child > .pl-titel { margin-top: 0; }
        .pl-einst #pl-einst-inhalt h3, .pl-einst #pl-einst-inhalt h4 { margin: 14px -12px 8px; padding: 6px 12px; background: var(--pl-kopf); font-size: 13.5px; font-weight: 700; display: flex; align-items: center; gap: 6px; }
        .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: -6px; }
        /* Einstellungen, die die Karte bisher als eigenen Kasten (.einst) in sich zeigte: ohne dessen Rahmen */
        #pl .pl-einst .einst { border: 0; border-radius: 0; padding: 0; margin: 0; background: none; }
        /* Einstellungen, die die Karte bisher als Fenster (.dialog) zeigte: hier ohne Kasten, Schatten und feste Breite */
        #pl .pl-einst .dialog { position: static; width: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; overflow: visible; transform: none; animation: none; }
        /* … oder als Kasten in der Kopfzeile (.panel.settings mit eigener Überschrift .p-title) */
        #pl .pl-einst .panel { max-width: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; }
        #pl .pl-einst .panel > .p-title:first-child { display: none; }
        /* Erklärungen als Zeilen – gleich, wie die Karte ihre zugeklappten Erklärungen baut (details.pebs-hilfe, .hilfe, .erkl …) */
        #pl .pl-hilfe details { margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; }
        #pl .pl-hilfe details + details { border-top: 1px solid color-mix(in srgb, var(--pl-farbe) 18%, transparent); }
        #pl .pl-hilfe details > summary { display: flex; align-items: center; gap: 6px; margin: 0; padding: 8px 0; font-size: 14px; font-weight: 400; color: var(--primary-text-color); cursor: pointer; list-style: none; }
        #pl .pl-hilfe details > summary::-webkit-details-marker { display: none; }
        #pl .pl-hilfe details > summary ha-icon { --mdc-icon-size: 18px; flex: none; color: var(--secondary-text-color); transform: none; }
        #pl .pl-hilfe details > summary .pebs-hilfe-pfeil, #pl .pl-hilfe details > summary .pfeil, #pl .pl-hilfe details > summary ha-icon[icon^="mdi:chevron"] { display: none; }
        #pl .pl-hilfe details > :not(summary) { font-size: 13.5px; line-height: 1.45; color: var(--primary-text-color); }
        #pl .pl-hilfe details ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
        #pl .pl-hilfe details p { margin: 6px 0 0; }
        /* Aufklappbare Zeilen hinterlegt: zugeklappt grau, aufgeklappt oben und unten in der Farbe des Bereichs (hellgrün bzw. hellblau) */
        .pl { --pl-zeile: color-mix(in srgb, var(--primary-text-color) 9%, var(--pl-grund)); --pl-zeile-offen: color-mix(in srgb, var(--pl-farbe) 26%, var(--pl-grund)); }
        #pl .pl details > summary { background-color: var(--pl-zeile); }
        #pl .pl details[open] > summary, #pl .pl details[open]::after { background-color: var(--pl-zeile-offen); }
        #pl .pl details[open]::after { border-top: 0; color: var(--primary-text-color); }
        #pl .pl-hilfe details > summary { margin: 0 -12px; padding: 4px 42px 4px 12px; min-height: 0; }
        #pl .pl-hilfe details > summary::after { right: 12px; }
        #pl .pl-hilfe details[open]::after { margin: 10px -12px 0; padding: 2px 42px 2px 12px; background-position: right 12px center; }
        #pl .pl-einst details[open]::after { padding-top: 2px; padding-bottom: 2px; }
        /* Keine feinen Trennlinien zwischen den Abschnitten der Einstellungen: Die Überschriften-Balken trennen schon */
        #pl .pl-einst #pl-einst-inhalt section { border-top: 0; border-bottom: 0; margin: 0; padding: 0; }
        /* Kein Leerraum vor den Überschriften-Balken: oben direkt unter der Kopfzeile, dazwischen nur 6 px Luft zum Inhalt davor */
        #pl .pl-einst .pl-inhalt { padding-top: 0; }
        #pl .pl-einst #pl-einst-inhalt h3, #pl .pl-einst #pl-einst-inhalt h4 { margin-top: 6px; }
        #pl .pl-einst #pl-einst-inhalt > :first-child > h3:first-child, #pl .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, #pl .pl-einst #pl-einst-inhalt > h3:first-child, #pl .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: 0; }
        #pl .pl-einst #pl-einst-inhalt section > :last-child { margin-bottom: 0; }
        #pl .pl-einst #pl-einst-inhalt hr { display: none; }
        #pl .pl-hilfe details > :not(summary) { margin-top: 8px; }
        @media print { #pl { display: none; } }
      `;
    }
  }
  // ------------------------------------------------------------------ Ende „Fragezeichen und Zahnrad“

  // ------------------------------------------------------------------ Felder im Karten-Editor (gleich in allen peBs-Karten)
  // Macht alle Einstellungen einer Karte im Editor von Home Assistant als Felder änderbar, ohne Code. Karten geben
  // PebsFelder.form([...]) in getConfigForm() zurück, Zeilen einer Entitäten-Karte PebsFelder.element([...]) in getConfigElement()
  // (dort kennt Home Assistant getConfigForm nicht). Lange Listen immer ans Ende, Überschriften und Farben nach oben.
  // Keine Listen in Listen: Home Assistant öffnet je Eintrag ein Fenster, ein zweites darin geht nicht zuverlässig.
  class PebsFelder {
    static feld(name, label, selector, hilfe = "", mehr = {}) { return { name, label, selector, hilfe, ...mehr }; }
    static text(name, label, hilfe, mehr) { return PebsFelder.feld(name, label, { text: {} }, hilfe, mehr); }
    static langtext(name, label, hilfe) { return PebsFelder.feld(name, label, { text: { multiline: true } }, hilfe); }
    static texte(name, label, hilfe) { return PebsFelder.feld(name, label, { text: { multiple: true } }, hilfe); }
    static zahl(name, label, min, max, einheit, hilfe, step = 1) {
      return PebsFelder.feld(name, label, { number: { min, max, step, mode: "box", ...(einheit ? { unit_of_measurement: einheit } : {}) } }, hilfe);
    }
    static schalter(name, label, hilfe) { return PebsFelder.feld(name, label, { boolean: {} }, hilfe); }
    static symbol(name, label) { return PebsFelder.feld(name, label, { icon: {} }); }
    static entitaet(name, label, domain, hilfe, mehr) {
      return PebsFelder.feld(name, label, { entity: domain ? { filter: { domain } } : {} }, hilfe, mehr);
    }
    static wahl(name, label, werte, hilfe, mehr = {}) {
      return PebsFelder.feld(name, label, { select: { mode: "dropdown", options: werte.map(([value, text]) => ({ value: String(value), label: text })), ...mehr } }, hilfe);
    }
    static liste(name, label, titel, zweite, felder, hilfe) {
      const fields = Object.fromEntries(felder.map((f) => [f.name, { label: f.label, selector: f.selector, ...(f.required ? { required: true } : {}) }]));
      return PebsFelder.feld(name, label, { object: { multiple: true, label_field: titel, ...(zweite ? { description_field: zweite } : {}), fields } }, hilfe);
    }
    // Aufklappbare Gruppe; mit name liegen die Werte darin unter diesem Namen, sonst direkt in der Karte
    static gruppe(name, title, icon, schema, offen = false) {
      return { name: name || title, type: "expandable", title, icon, expanded: offen, schema, ...(name ? {} : { flatten: true }) };
    }
    static form(schema) {
      return { schema, computeLabel: (s) => s.label || s.title || s.name, computeHelper: (s) => s.hilfe || "" };
    }
    // Geleerte Felder kommen als undefined – sie sollen den Standard der Karte nicht überschreiben
    static sauber(c) { return Object.fromEntries(Object.entries(c || {}).filter(([, w]) => w !== undefined && w !== null)); }
    static element(schema) {
      if (!customElements.get("pebs-felder-editor")) customElements.define("pebs-felder-editor", class extends HTMLElement {
        set hass(h) { this._h = h; if (this._f) this._f.hass = h; }
        setConfig(c) {
          this._c = c;
          if (!this._f) {
            const f = (this._f = document.createElement("ha-form"));
            Object.assign(f, this.felder);
            f.addEventListener("value-changed", (ev) => {
              ev.stopPropagation();
              this._c = { ...this._c, ...ev.detail.value };
              for (const k of Object.keys(this._c)) if (this._c[k] === undefined) delete this._c[k];
              f.data = this._c;
              this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._c }, bubbles: true, composed: true }));
            });
            this.appendChild(f);
          }
          this._f.hass = this._h;
          this._f.data = c;
        }
      });
      const e = document.createElement("pebs-felder-editor");
      e.felder = PebsFelder.form(schema);
      return e;
    }
  }
  // ------------------------------------------------------------------ Ende „Felder im Karten-Editor“

  class FahrtenKalender extends HTMLElement {
    static getConfigForm() {
      const F = PebsFelder;
      return F.form([
        F.text("titel", "Überschrift"),
        F.wahl("ansicht", "Ansicht beim Öffnen", [["liste", "Liste"], ["monat", "Monat"]], "Leer = wie in der Integration eingestellt."),
        F.zahl("tage", "Zeitraum der Liste beim Öffnen", 1, 366, "Tage", "Leer = wie in der Integration eingestellt."),
        F.schalter("navigation", "Schalter „Navigation“ je Fahrt anbieten"),
        F.gruppe("", "Neue Fahrten", "mdi:car-clock", [
          F.text("abfahrt", "Übliche Abfahrt", "Uhrzeit wie 07:00. Gilt nur, wenn darunter nichts gewählt ist."),
          F.entitaet("abfahrt_entity", "Übliche Abfahrt aus diesem Helfer", "input_datetime"),
          F.wahl("ladeziel_standard", "Ladeziel", [["strecke", "Automatisch nach Strecke"], ...[50, 60, 70, 80, 90, 100].map((n) => [n, `${n} %`])], "Leer = 100 %.", { custom_value: true }),
        ]),
        F.gruppe("", "Hinweistexte", "mdi:text-box-outline", [
          F.langtext("hinweis_ohne_laden", "Bei Fahrzeugen ohne Ladeplanung"),
          F.langtext("hinweis_nur_sonne", "Unter „Zuhause nur Sonne“"),
          F.langtext("hinweis_navigation", "Unter „Navigation“"),
        ]),
        F.gruppe("", "Woher die Daten kommen (meist so lassen)", "mdi:database-outline", [
          F.entitaet("entity", "Anderer Kalender als in der Integration", "calendar"),
          F.texte("personen", "Andere Personen oder Reihenfolge als in der Integration"),
          F.entitaet("signatur_entity", "Karte neu laden, wenn sich dieser Sensor ändert", "sensor"),
          F.entitaet("routen_entity", "„Zuletzt genutzt“ aus diesem Sensor", "sensor"),
        ]),
      ]);
    }

    // Rückmeldung beim Speichern in der Maske (Knopf blinkt, dann ✓ oder ✗); die Maske wird jedes Mal neu angelegt
    get _spDlg() {
      const wurzel = this._dlgHost && this._dlgHost.shadowRoot;
      if (!wurzel) return null;
      if (!this.__spDlg || this.__spDlg.wurzel !== wurzel) this.__spDlg = new PebsSpeichern(wurzel);
      return this.__spDlg;
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      PebsPosition.anbinden(this.shadowRoot);
      this._mk = new PebsMarkieren(this.shadowRoot);
      PebsLeeren.anbinden(this.shadowRoot); // ✕ zum Leeren in allen Eingabe- und Suchfeldern
      PebsKlappen.anbinden(this.shadowRoot); // Doppelpfeil und „Zuklappen“ an allen aufklappbaren Zeilen
      PebsAktualisieren.anbinden(this.shadowRoot); // animierte Aktualisieren-Knöpfe
      this._events = [];
      this._ladeNr = 0;
      this._laedt = false;
      this._fehler = "";
      this._meldung = "";
      this._meldungFehler = false;
      this._rueckId = "";
      this._pkBusy = "";
      this._dlg = null;
      this._dlgHost = null;
      this._int = null;
      this._intFehler = "";
      this._intZeit = 0;
      this._fahrzeuge = fahrzeugeAus([]);
      this._hilfeOffen = new Set(); // offene Erklärungen (data-hilfe)
      // Der Klick merkt den neuen Zustand sofort (falls gleich neu gezeichnet wird), „toggle“ gleicht danach ab.
      this.shadowRoot.addEventListener("click", (e) => {
        const d = e.target && e.target.closest ? e.target.closest("summary")?.parentElement : null;
        if (d && d.dataset && d.dataset.hilfe) { if (d.open) this._hilfeOffen.delete(d.dataset.hilfe); else this._hilfeOffen.add(d.dataset.hilfe); }
      }, true);
      this.shadowRoot.addEventListener("toggle", (e) => {
        const d = e.target;
        if (d && d.dataset && d.dataset.hilfe) { if (d.open) this._hilfeOffen.add(d.dataset.hilfe); else this._hilfeOffen.delete(d.dataset.hilfe); }
      }, true);
      this.shadowRoot.addEventListener("click", (e) => this._klick(e));
      this.shadowRoot.addEventListener("change", (e) => this._aenderung(e));
      this.shadowRoot.addEventListener("keydown", (e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target && e.target.dataset && e.target.dataset.a === "ev") {
          e.preventDefault();
          this._klick(e);
        }
      });
    }

    static getStubConfig() {
      return {};
    }

    setConfig(config) {
      const cfg = { ...STANDARD, ...PebsFelder.sauber(config) };
      if (cfg.entity && !String(cfg.entity).startsWith("calendar.")) {
        throw new Error("entity muss eine Kalender-Entität sein (calendar.…) – oder weglassen, dann gilt der Kalender der Integration");
      }
      cfg.personen = Array.isArray(cfg.personen) ? cfg.personen.map(String).filter(Boolean) : [];
      const t = parseInt(cfg.tage, 10);
      cfg.tage = t > 0 ? Math.min(t, 366) : 0; // 0 = aus der Integration
      cfg.ansicht = cfg.ansicht === "monat" || cfg.ansicht === "liste" ? cfg.ansicht : "";
      this._cfgRoh = cfg;
      this._cfg = this._cfgMitIntegration();
      vergessen("tage", "ansicht");
      if (this._hass && this._monat) this._render();
    }

    // Zeitraum und Ansicht: was in der Karte gerade umgeschaltet wurde, sonst der Standard (Karte, dann Integration)
    get _tage() {
      return this._tageWahl || standardTage(this._cfgRoh, this._int);
    }

    set _tage(t) {
      this._tageWahl = t;
    }

    get _ansicht() {
      return this._ansichtWahl || standardAnsicht(this._cfgRoh, this._int);
    }

    set _ansicht(a) {
      this._ansichtWahl = a;
    }

    // Karten-Einstellungen, ergänzt um Kalender, Personen und Entitäten aus der Integration
    _cfgMitIntegration() {
      const c = { ...this._cfgRoh };
      const i = this._int || {};
      if (!c.entity) c.entity = i.kalender || "";
      if (!c.personen.length) c.personen = Array.isArray(i.personen) ? i.personen.map(String) : [];
      const e = i.entitaeten || {};
      c.papierkorb_entity = c.papierkorb_entity || e.papierkorb || STANDARD_ENTITAETEN.papierkorb;
      c.favoriten_entity = c.favoriten_entity || e.favoriten || STANDARD_ENTITAETEN.favoriten;
      return c;
    }

    async _einstellungen(immer) {
      if (!this._hass || (!immer && this._int && Date.now() - this._intZeit < 5 * 60 * 1000)) return;
      try {
        this._int = await this._hass.callWS({ type: `${DOMAIN}/einstellungen` });
        this._intFehler = "";
      } catch (err) {
        this._intFehler = "Die Integration „Fahrten-Kalender“ ist nicht eingerichtet (Einstellungen → Geräte & Dienste).";
      }
      this._intZeit = Date.now();
      this._fahrzeuge = fahrzeugeAus(this._int && this._int.fahrzeuge);
      this._cfg = this._cfgMitIntegration();
    }

    _dienstName(kurz) {
      return `${DOMAIN}.${kurz}`;
    }

    set hass(hass) {
      if (!this._cfg) {
        this._hass = hass;
        return;
      }
      const erst = !this._monat;
      this._hass = hass;
      const st = this._cfg.signatur_entity ? hass.states[this._cfg.signatur_entity] : null;
      const sig = st && st.attributes ? st.attributes.signatur : undefined;
      const fs = hass.states[this._cfg.favoriten_entity];
      const fz = fs ? fs.last_updated : "";
      const ps = hass.states[this._cfg.papierkorb_entity];
      const pz = ps ? ps.last_updated : "";
      const pg = ps && ps.attributes ? ps.attributes.geaendert : undefined;
      if (erst) {
        this._favZeit = fz;
        this._pkZeit = pz;
        this._sig = sig;
        this._pg = pg;
        const h = this._heute().datum;
        this._monat = h.slice(0, 8) + "01";
        this._tag = h;
        this._render();
        this._laden();
        return;
      }
      // Kalender geändert (eigener Signatur-Sensor) oder Fahrt über die Integration geändert – auch auf anderen Geräten
      const neuSig = sig !== undefined && sig !== this._sig;
      const neuPg = pg !== undefined && pg !== this._pg;
      if (neuSig || neuPg) {
        this._sig = sig;
        this._pg = pg;
        clearTimeout(this._sigTimer);
        this._sigTimer = setTimeout(() => this._laden(), 800);
      }
      if (fz !== this._favZeit) {
        this._favZeit = fz;
        this._render();
      }
      if (pz !== this._pkZeit) {
        this._pkZeit = pz;
        // Papierkorb leer geworden (alles wiederhergestellt oder abgelaufen): zurück zur vorigen Ansicht
        if (this._ansicht === "geloescht" && !papierkorbAus(ps).length) this._ansicht = this._ansichtVorher || "liste";
        this._render();
      }
    }

    getCardSize() {
      return 8;
    }

    getGridOptions() {
      return { columns: 12, min_columns: 6 };
    }

    connectedCallback() {
      clearInterval(this._intervall);
      this._intervall = setInterval(() => this._laden(), 10 * 60 * 1000);
      this._sichtbar = () => { if (document.visibilityState === "visible" && this._hass) this._laden(); };
      document.addEventListener("visibilitychange", this._sichtbar);
      if (this._hass && this._geladen) this._laden();
    }

    disconnectedCallback() {
      clearInterval(this._intervall);
      clearTimeout(this._sigTimer);
      clearTimeout(this._meldungTimer);
      if (this._sichtbar) document.removeEventListener("visibilitychange", this._sichtbar);
      this._dialogZu();
    }

    // ---- Daten ----

    _tz() {
      return (this._hass && this._hass.config && this._hass.config.time_zone) || undefined;
    }

    _heute() {
      return jetztIn(this._tz());
    }

    _bereich() {
      const h = this._heute().datum;
      if (this._ansicht === "monat") {
        const raster = monatsRaster(this._monat);
        return [raster[0], dAdd(raster[raster.length - 1], 1)];
      }
      return [h, dAdd(h, this._tage + 1)];
    }

    async _laden() {
      if (!this._hass) return;
      const nr = ++this._ladeNr;
      this._laedt = true;
      this._render();
      await this._einstellungen(false);
      if (nr !== this._ladeNr) return;
      if (!this._cfg.entity) {
        this._fehler = this._intFehler || "Kein Kalender – bitte die Integration „Fahrten-Kalender“ einrichten oder entity angeben.";
        this._laedt = false;
        this._render();
        return;
      }
      const [von, bis] = this._bereich();
      const start = new Date(Date.parse(von + "T00:00:00Z") - 14 * 3600e3).toISOString();
      const ende = new Date(Date.parse(bis + "T00:00:00Z") + 14 * 3600e3).toISOString();
      try {
        const roh = await this._hass.callApi("GET", `calendars/${this._cfg.entity}?start=${encodeURIComponent(start)}&end=${encodeURIComponent(ende)}`);
        if (nr !== this._ladeNr) return;
        this._events = (Array.isArray(roh) ? roh : [])
          .map((x) => eventAufbereiten(x, this._fahrzeuge))
          .filter((e) => e.datum)
          .sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0));
        this._fehler = "";
        this._geladen = true;
        this._geladenUm = Date.now();
      } catch (err) {
        if (nr !== this._ladeNr) return;
        this._fehler = "Kalender nicht erreichbar: " + ((err && (err.body && err.body.message)) || (err && err.message) || String(err));
      }
      this._laedt = false;
      this._render();
    }

    _abfahrtStd() {
      const st = this._cfg.abfahrt_entity && this._hass && this._hass.states[this._cfg.abfahrt_entity];
      if (st && /^\d{2}:\d{2}/.test(st.state)) return st.state.slice(0, 5);
      const a = String(this._cfg.abfahrt || "");
      return /^\d{1,2}:\d{2}/.test(a) ? a.padStart(5, "0").slice(0, 5) : "07:00";
    }

    _modell() {
      const pk = this._hass && this._hass.states[this._cfg.papierkorb_entity];
      const routen = this._cfg.routen_entity || this._cfg.favoriten_entity;
      return {
        cfg: this._cfg,
        tz: this._tz(),
        heute: this._heute(),
        jetztMs: Date.now(),
        events: this._events,
        ansicht: this._ansicht,
        monat: this._monat,
        tag: this._tag,
        tage: this._tage,
        laedt: this._laedt,
        geladenUm: this._geladenUm,
        fehler: this._fehler,
        meldung: this._meldung,
        abfahrtStd: this._abfahrtStd(),
        fahrzeuge: this._fahrzeuge,
        mehrereLadend: this._fahrzeuge.filter((x) => x.laden).length > 1,
        google: !!(this._int && this._int.google),
        favoriten: favoritenAus(this._hass && this._hass.states[this._cfg.favoriten_entity]),
        routenSt: this._hass && this._hass.states[routen],
        papierkorb: papierkorbAus(pk),
        pkAktiv: !!pk,
        pkTage: papierkorbTage(pk),
        pkBusy: this._pkBusy,
        rueckId: this._rueckId,
        meldungFehler: this._meldungFehler,
        ansichtVorher: this._ansichtVorher,
        hilfeOffen: this._hilfeOffen,
      };
    }

    _render() {
      if (this._mk.halten(() => this._render())) return;
      if (!this._cfg || !this._hass) return;
      this.style.colorScheme = this._hass.themes && this._hass.themes.darkMode ? "dark" : "light";
      const m = this._modell();
      this.shadowRoot.innerHTML = `<style>${KARTEN_CSS}</style>${karteHtml(m)}`;
      // Fragezeichen über der Karte (ab 1.19.0, Baustein PebsLeiste): Erklärungen nicht mehr in der Karte
      PebsLeiste.zeichnen(this, {
        hilfe: () => [[m.ansicht === "geloescht" ? "Zu den gelöschten Fahrten" : m.ansicht === "monat" ? "Zur Ansicht „Monat“" : "Zur Ansicht „Liste“", hilfeAnsichtHtml(m)], ["Allgemein", hilfeAllgemeinHtml(m)]],
        neu: () => this._render(),
      });
    }

    pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }

    get pebsVersion() { return FK_VERSION; }

    // Meldung oben in der Karte; opt.rueck = Papierkorb-Eintrag für „Rückgängig“, opt.fehler = rot
    _melden(text, opt = {}) {
      this._meldung = text;
      this._meldungFehler = !!opt.fehler;
      this._rueckId = opt.rueck || "";
      clearTimeout(this._meldungTimer);
      this._meldungTimer = setTimeout(() => {
        this._meldung = "";
        this._meldungFehler = false;
        this._rueckId = "";
        this._render();
      }, opt.rueck ? 15000 : opt.fehler ? 10000 : 6000);
      this._render();
    }

    // ---- Klicks in der Karte ----

    _klick(e) {
      const el = e.composedPath().find((x) => x && x.dataset && x.dataset.a);
      if (!el) return;
      const a = el.dataset.a;
      const v = el.dataset.v;
      if (a === "link") return; // Route in Google Maps: Link normal öffnen
      if (a === "ansicht" && v === "geloescht") {
        if (this._ansicht !== "geloescht") this._ansichtVorher = this._ansicht;
        this._ansicht = "geloescht";
        this._render();
      } else if (a === "wiederher") {
        this._wiederherstellen(v);
      } else if (a === "ansicht") {
        this._ansicht = v;
        this._render();
        this._laden();
      } else if (a === "laden") {
        // Animierter Knopf: ⟳ dreht sich, bis die Termine neu abgeholt sind, danach ✓ bzw. ⚠
        PebsAktualisieren.anbinden(this.shadowRoot).aktualisieren(el, () => this._aktualisieren());
      } else if (a === "neu") {
        this._dialogNeu(v);
      } else if (a === "mehr") {
        this._setTage(parseInt(v, 10));
      } else if (a === "monat") {
        const n = parseInt(v, 10);
        if (n === 0) {
          const h = this._heute().datum;
          this._monat = h.slice(0, 8) + "01";
          this._tag = h;
        } else {
          this._monat = monatPlus(this._monat, n);
          this._tag = this._monat;
          const h = this._heute().datum;
          if (h.slice(0, 7) === this._monat.slice(0, 7)) this._tag = h;
        }
        this._render();
        this._laden();
      } else if (a === "tag") {
        this._tag = v;
        if (v.slice(0, 7) !== this._monat.slice(0, 7)) {
          this._monat = v.slice(0, 8) + "01";
          this._render();
          this._laden();
        } else {
          this._render();
        }
      } else if (a === "ev") {
        const ev = this._events.find((x) => x.key === el.dataset.k);
        if (ev) this._dialogBearbeiten(ev);
      }
    }

    _aenderung(e) {
      const el = e.composedPath().find((x) => x && x.dataset && x.dataset.z);
      if (el && el.dataset.z === "tage") this._setTage(parseInt(el.value, 10));
    }

    _setTage(t) {
      if (!(t > 0)) return;
      this._tage = t;
      this._render();
      this._laden();
    }

    // ⟳: Termine sofort neu abholen (Standard: fahrtenkalender.neu_laden), dann neu anzeigen
    async _aktualisieren() {
      const dienst = this._cfg.aktualisieren_dienst;
      if (dienst && String(dienst).includes(".")) {
        const [domain, service] = String(dienst).split(".");
        this._laedt = true;
        this._render();
        try {
          await this._hass.callService(domain, service, {});
        } catch (err) {
          /* trotzdem neu laden */
        }
      }
      await this._einstellungen(true);
      await this._laden();
      return this._fehler || true; // für den animierten Knopf
    }

    // ---- Dialog ----

    // Vorgabe fürs Ladeziel neuer Fahrten (Karten-Option ladeziel_standard, sonst 100 %); strecke = Automatisch (nach Strecke)
    _ladezielStandard() {
      const s = String(this._cfg.ladeziel_standard ?? 100).trim().toLowerCase();
      if (["strecke", "auto", "automatisch", "0", "-1"].includes(s)) return -1;
      const z = parseInt(s, 10);
      return Number.isFinite(z) && z >= 20 && z <= 100 ? Math.round(z / 5) * 5 : 100;
    }

    _letztePerson() {
      const p = gemerkt("person");
      return this._cfg.personen.includes(p) ? p : this._cfg.personen[0] || "";
    }

    _dialogNeu(datum) {
      const m = this._modell();
      const h = m.heute;
      // Neue Fahrt beginnt mit heute (oder dem angetippten Tag). Ist die übliche Abfahrt heute schon vorbei:
      // nächste Viertelstunde in mindestens 15 min – kurz vor Mitternacht morgen zur üblichen Zeit.
      let d = datum && datum >= h.datum ? datum : h.datum;
      let zeit = zeitFuerTag(d, m.abfahrtStd, h);
      if (d === h.datum && zeit <= h.zeit) {
        d = dAdd(d, 1);
        zeit = m.abfahrtStd;
      }
      this._dlg = {
        modus: "neu",
        schritt: "form",
        ev: null,
        busy: false,
        fehler: "",
        f: {
          person: this._letztePerson(), fahrzeug: this._fahrzeuge[0].name, datum: d, zeit, ganztag: false, dauerH: 2, nichtLaden: false,
          ziel: this._ladezielStandard(), ort: "", notiz: "", zusatz: "", ohneNavi: false, navi: true,
          wdh: "", intervall: 1, tage: [], monatlich: "tag", ende: "nie", bis: dAdd(d, 91), anzahl: 10,
          umfang: "einzeln", wdhGeaendert: false, unbekannt: false, rruleOrig: "",
        },
      };
      this._dialogZeigen();
    }

    _dialogBearbeiten(ev) {
      let rrule = ev.rrule;
      if (!rrule && ev.serie) {
        const andere = this._events.find((x) => x.uid === ev.uid && x.rrule);
        rrule = andere ? andere.rrule : "";
      }
      const r = regelLesen(rrule, this._tz());
      const m = this._modell();
      this._dlg = {
        modus: "bearbeiten",
        schritt: "form",
        ev,
        busy: false,
        fehler: "",
        f: {
          person: this._cfg.personen.includes(ev.person) ? ev.person : ev.person || this._cfg.personen[0] || "",
          fahrzeug: this._fahrzeuge.some((x) => x.name === ev.fahrzeug) ? ev.fahrzeug : this._fahrzeuge[0].name,
          datum: ev.datum, zeit: ev.zeit || m.abfahrtStd, ganztag: ev.ganztag,
          dauerH: Math.round((ev.dauerMin / 60) * 100) / 100, nichtLaden: ev.nichtLaden,
          ziel: ev.nichtLaden ? 0 : ev.ziel, ort: ev.ort, notiz: ev.notiz, zusatz: ev.zusatz,
          ohneNavi: !!ev.ohneNavi, navi: !ev.ohneNavi,
          wdh: r.wdh, intervall: r.intervall, tage: r.tage, monatlich: r.monatlich, ende: r.ende,
          bis: r.bis || dAdd(ev.datum, 91), anzahl: r.anzahl,
          umfang: "einzeln", wdhGeaendert: false, unbekannt: r.unbekannt, rruleOrig: rrule,
        },
      };
      if (ev.person && !this._cfg.personen.includes(ev.person)) this._dlg.extraPerson = ev.person;
      this._dialogZeigen();
    }

    _dialogZeigen() {
      if (!this._dlgHost) {
        const host = document.createElement("div");
        host.setAttribute("data-fk", "dialog");
        const root = host.attachShadow({ mode: "open" });
        PebsLeeren.anbinden(root); // ✕ zum Leeren in allen Eingabe- und Suchfeldern
        PebsAktualisieren.anbinden(root); // animierte Aktualisieren-Knöpfe
        root.addEventListener("click", (e) => this._dlgKlick(e));
        root.addEventListener("change", (e) => this._dlgFeld(e, true));
        root.addEventListener("input", (e) => this._dlgFeld(e, false));
        root.addEventListener("keydown", (e) => {
          const el = e.composedPath()[0];
          if (e.key === "Enter" && el && el.dataset && el.dataset.f === "favName") {
            e.preventDefault();
            const knopf = root.querySelector('[data-a="favSpeichern"]');
            if (knopf) this._spDlg.speichern(knopf, () => this._favSpeichern());
            else this._favSpeichern();
          }
        });
        this._esc = (e) => { if (e.key === "Escape" && this._dlg && !this._dlg.busy) this._dialogZu(); };
        document.addEventListener("keydown", this._esc);
        document.body.appendChild(host);
        this._dlgHost = host;
      }
      this._dialogRender(true);
    }

    _dialogRender(oben) {
      if (!this._dlgHost || !this._dlg) return;
      const root = this._dlgHost.shadowRoot;
      const alteBox = root.querySelector(".box");
      const scroll = alteBox && !oben ? alteBox.scrollTop : 0;
      const m = this._modell();
      if (this._dlg.extraPerson && !m.cfg.personen.includes(this._dlg.extraPerson)) {
        m.cfg = { ...m.cfg, personen: [...m.cfg.personen, this._dlg.extraPerson] };
      }
      // Datums- und Zeitauswahl passend zum hellen oder dunklen Design von Home Assistant
      this._dlgHost.style.colorScheme = this._hass.themes && this._hass.themes.darkMode ? "dark" : "light";
      root.innerHTML = `<style>${DIALOG_CSS}</style><div class="hg"><div class="box" role="dialog" aria-modal="true">${dialogHtml(this._dlg, m)}</div></div>`;
      const box = root.querySelector(".box");
      if (box) box.scrollTop = scroll;
      if (this._dlg.fokus) {
        const el = root.querySelector(`[data-f="${this._dlg.fokus}"]`);
        this._dlg.fokus = "";
        if (el) { el.focus(); if (el.select) el.select(); }
      }
    }

    _dialogZu() {
      if (this._dlgHost) {
        this._dlgHost.remove();
        this._dlgHost = null;
      }
      if (this._esc) document.removeEventListener("keydown", this._esc);
      this._esc = null;
      this._dlg = null;
    }

    _dlgFeld(e, geaendert) {
      const el = e.composedPath().find((x) => x && x.dataset && x.dataset.f);
      if (!el || !this._dlg) return;
      const f = this._dlg.f;
      const k = el.dataset.f;
      const wert = el.type === "checkbox" ? el.checked : el.value;
      f[k] = wert;
      // neue Fahrt heute: Abfahrt, die schon vorbei ist, auf die nächste sinnvolle Uhrzeit setzen
      if (k === "datum" && geaendert && this._dlg.modus === "neu" && !f.ganztag) f.zeit = zeitFuerTag(f.datum, f.zeit, this._heute());
      if (["wdh", "intervall", "monatlich", "ende", "bis", "anzahl"].includes(k)) f.wdhGeaendert = true;
      // Wochentage vorbelegen: wöchentlich = Wochentag des Datums, täglich = alle 7 Tage
      if (k === "wdh" && wert === "WEEKLY" && (!f.tage.length || f.tage.length === 7) && f.datum) f.tage = [CODES[dWt(f.datum)]];
      if (k === "wdh" && wert === "DAILY") f.tage = [...CODES];
      if (k === "ziel") f.ziel = parseInt(wert, 10) || 0;
      if (k === "navi") f.ohneNavi = !wert;
      if (k === "person" || k === "zusatz" || k === "ziel" || k === "nichtLaden" || k === "navi") this._vorschau();
      if (k === "ort") this._ortAnzeige();
      // Felder, die andere Felder ein- oder ausblenden: neu zeichnen (beim Tippen in Textfeldern nicht)
      if (geaendert && ["ganztag", "nichtLaden", "wdh", "ende", "datum", "intervall", "ziel", "monatlich"].includes(k)) this._dialogRender(false);
    }

    _vorschau() {
      if (!this._dlgHost || !this._dlg) return;
      const f = this._dlg.f;
      const el = this._dlgHost.shadowRoot.querySelector(".vorschau");
      if (el) el.textContent = titelBauen(f.person, f.nichtLaden, Number(f.ziel) || 0, f.zusatz, f.fahrzeug, this._fahrzeuge, f.ohneNavi);
    }

    _ortAnzeige() {
      if (!this._dlgHost || !this._dlg) return;
      const el = this._dlgHost.shadowRoot.querySelector(".ortextra");
      if (el) el.innerHTML = ortExtraHtml(this._dlg, this._modell());
    }

    _dlgKlick(e) {
      const el = e.composedPath().find((x) => x && x.dataset && x.dataset.a);
      if (!el || !this._dlg) return;
      const d = this._dlg;
      const f = d.f;
      const a = el.dataset.a;
      const v = el.dataset.v;
      if (d.busy && a !== "link") return;
      if (a === "zu") this._dialogZu();
      else if (a === "person") { f.person = v; this._dialogRender(false); }
      else if (a === "fahrzeug") { f.fahrzeug = this._fahrzeuge.some((x) => x.name === v) ? v : this._fahrzeuge[0].name; this._dialogRender(false); }
      else if (a === "umfang") { f.umfang = v; d.fehler = ""; this._dialogRender(false); }
      else if (a === "datumSchnell") {
        const h = this._heute();
        f.datum = dAdd(h.datum, parseInt(v, 10) || 0);
        if (d.modus === "neu" && !f.ganztag) f.zeit = zeitFuerTag(f.datum, f.zeit, h);
        d.fehler = "";
        this._dialogRender(false);
      }
      else if (a === "wtag") {
        const tage = f.tage.includes(v) ? f.tage.filter((x) => x !== v) : CODES.filter((c) => c === v || f.tage.includes(c));
        if (tage.length || f.wdh !== "DAILY") { // täglich: mindestens ein Tag bleibt angehakt
          f.tage = tage;
          f.wdhGeaendert = true;
        }
        this._dialogRender(false);
      } else if (a === "speichern") this._spDlg.speichern(el, () => this._speichern());
      else if (a === "loeschen") { d.schritt = "loeschen"; d.fehler = ""; this._dialogRender(true); }
      else if (a === "zurueck") { d.schritt = "form"; d.fehler = ""; this._dialogRender(true); }
      else if (a === "del") this._loeschen(v);
      else if (a === "ortWahl") { f.ort = v; d.favForm = false; d.favFehler = ""; this._dialogRender(false); }
      else if (a === "favNeu") { d.favForm = true; d.favFehler = ""; f.favName = ortKurz(f.ort, 40).replace(/…$/, ""); d.fokus = "favName"; this._dialogRender(false); }
      else if (a === "favAbbr") { d.favForm = false; d.favFehler = ""; this._dialogRender(false); }
      else if (a === "favEdit") { d.favEdit = !d.favEdit; d.favForm = false; d.favFehler = ""; this._dialogRender(false); }
      else if (a === "favSpeichern") this._spDlg.speichern(el, () => this._favSpeichern());
      else if (a === "favWeg") this._favLoeschen(v);
    }

    async _dienst(name, daten) {
      const [domain, service] = String(name).split(".");
      const res = await this._hass.callWS({ type: "call_service", domain, service, service_data: daten, return_response: true });
      return (res && res.response) || {};
    }

    async _favAufruf(dienst, daten) {
      const d = this._dlg;
      if (!d || d.favBusy) return false;
      d.favBusy = true;
      d.favFehler = "";
      this._dialogRender(false);
      let ok = false;
      try {
        const r = await this._dienst(dienst, daten);
        if (Array.isArray(r.liste)) d.favListe = favoritenAus({ attributes: { liste: r.liste } });
        if (r.ok === false) d.favFehler = r.fehler || "Das hat nicht geklappt.";
        else ok = true;
      } catch (err) {
        d.favFehler = "Das hat nicht geklappt: " + (err && err.message ? err.message : String(err));
      }
      d.favBusy = false;
      if (this._dlg !== d) return false;
      if (ok) d.favForm = false;
      this._dialogRender(false);
      return ok;
    }

    // Ergebnis für die Rückmeldung am Knopf: true = gemerkt, false = nicht (Grund steht in der Maske)
    _favSpeichern() {
      const d = this._dlg;
      if (!d) return null;
      const name = String(d.f.favName || "").trim();
      const ort = String(d.f.ort || "").trim();
      if (!ort) { d.favFehler = "Bitte zuerst ein Fahrziel eintragen."; this._dialogRender(false); return false; }
      if (!name) { d.favFehler = "Bitte einen kurzen Namen eingeben."; d.fokus = "favName"; this._dialogRender(false); return false; }
      return this._favAufruf(this._dienstName("favorit_speichern"), { name, ort });
    }

    _favLoeschen(name) {
      if (name) this._favAufruf(this._dienstName("favorit_loeschen"), { name });
    }

    _nachAenderung(text, opt) {
      this._dialogZu();
      this._melden(text, opt);
      this._laden();
      setTimeout(() => this._laden(), 4000);
    }

    async _speichern() {
      const d = this._dlg;
      const f = d.f;
      const neu = d.modus === "neu";
      const serie = !neu && d.ev.serie;
      const serieModus = serie && f.umfang === "serie";
      if (!serieModus && !/^\d{4}-\d{2}-\d{2}$/.test(String(f.datum || ""))) { d.fehler = "Bitte ein Datum wählen."; this._dialogRender(false); return false; }
      if (!f.ganztag && !/^\d{2}:\d{2}/.test(String(f.zeit || ""))) { d.fehler = "Bitte eine Abfahrtszeit wählen."; this._dialogRender(false); return false; }
      const dauerH = parseFloat(String(f.dauerH).replace(",", "."));
      const laden = fahrzeugLaden(f.fahrzeug, this._fahrzeuge);
      const daten = {
        person: f.person,
        fahrzeug: f.fahrzeug,
        zusatz: f.zusatz || "",
        datum: f.datum,
        zeit: String(f.zeit || "07:00").slice(0, 5),
        ganztag: !!f.ganztag,
        dauer: Math.max(15, Math.round((Number.isFinite(dauerH) && dauerH > 0 ? dauerH : 2) * 60)),
        nicht_laden: laden && !!f.nichtLaden,
        ohne_navi: !!f.ohneNavi,
        ziel: !laden || f.nichtLaden ? 0 : parseInt(f.ziel, 10) || 0,
        ort: ortFuerTermin(f.ort, d.favListe || this._modell().favoriten),
        notiz: String(f.notiz || "").trim(),
      };
      if (!neu) {
        daten.uid = d.ev.uid;
        daten.recurrence_id = d.ev.rid;
        daten.umfang = serie ? f.umfang : "einzeln";
      }
      const wdhErlaubt = neu || !serie || serieModus;
      const wdhSenden = wdhErlaubt && (serieModus ? f.wdhGeaendert && !!f.wdh : !!f.wdh);
      if (wdhSenden) {
        Object.assign(daten, {
          wdh: f.wdh, intervall: Math.max(1, parseInt(f.intervall, 10) || 1), tage: f.tage, monatlich: f.monatlich,
          ende: f.ende, bis: f.bis, anzahl: Math.max(1, parseInt(f.anzahl, 10) || 10),
        });
      }
      d.busy = true;
      d.fehler = "";
      this._dialogRender(false);
      try {
        const antwort = await this._dienst(this._dienstName("fahrt_speichern"), daten);
        if (!antwort.ok) throw new Error(antwort.fehler || "Unbekannter Fehler beim Speichern");
        merken("person", f.person);
        let text = (neu ? "Eingetragen: " : "Gespeichert: ") + (antwort.titel || "");
        if (antwort.regel_text) text += " (" + antwort.regel_text + ")";
        if (antwort.ausnahmen_zurueckgesetzt) text += " – einzeln geänderte Termine gelten wieder wie die Serie";
        this._nachAenderung(text);
        return true;
      } catch (err) {
        if (!this._dlg) return null;
        d.busy = false;
        d.fehler = "Nicht gespeichert: " + ((err && err.message) || String(err));
        this._dialogRender(false);
        return false;
      }
    }

    async _loeschen(umfang) {
      const d = this._dlg;
      d.busy = true;
      d.fehler = "";
      this._dialogRender(false);
      try {
        const antwort = await this._dienst(this._dienstName("fahrt_loeschen"), { uid: d.ev.uid, recurrence_id: d.ev.rid, umfang });
        if (antwort.ok === false || antwort.geloescht === false) throw new Error(antwort.fehler || "Unbekannter Fehler beim Löschen");
        const text = umfang === "serie" ? "Serie gelöscht" : umfang === "ab_hier" ? "Serie ab " + datumKurz(d.ev.datum) + " beendet" : d.ev.serie ? "Termin am " + datumKurz(d.ev.datum) + " übersprungen" : "Fahrt gelöscht";
        const pkId = antwort.papierkorb_id || "";
        this._nachAenderung(pkId ? `${text} – ${antwort.papierkorb_tage || 10} Tage wiederherstellbar` : text, { rueck: pkId });
      } catch (err) {
        if (!this._dlg) return;
        d.busy = false;
        d.fehler = "Nicht gelöscht: " + ((err && err.message) || String(err));
        this._dialogRender(false);
      }
    }

    // Gelöschte Fahrt aus dem Papierkorb zurückholen (Liste „Gelöscht“ oder „Rückgängig“ nach dem Löschen)
    async _wiederherstellen(id) {
      if (!id || this._pkBusy) return;
      this._pkBusy = id;
      this._render();
      try {
        const antwort = await this._dienst(this._dienstName("fahrt_wiederherstellen"), { id });
        if (antwort.ok === false) throw new Error(antwort.fehler || "Unbekannter Fehler beim Wiederherstellen");
        this._pkBusy = "";
        const rest = papierkorbAus(this._hass.states[this._cfg.papierkorb_entity]).filter((x) => x.id !== id);
        if (this._ansicht === "geloescht" && !rest.length) this._ansicht = this._ansichtVorher || "liste";
        this._melden(antwort.text || "Wiederhergestellt");
        this._laden();
        setTimeout(() => this._laden(), 4000);
      } catch (err) {
        this._pkBusy = "";
        this._melden("Nicht wiederhergestellt: " + ((err && err.message) || String(err)), { fehler: true });
      }
    }
  }

  customElements.define("fahrten-kalender", FahrtenKalender);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "fahrten-kalender",
    name: "Fahrten-Kalender",
    description: "Geplante Fahrten aus dem Kalender der Integration: Liste und Monat, antippen zum Bearbeiten, Serien, Fahrziel-Favoriten, Papierkorb.",
    preview: false,
  });
  console.info(`%c FAHRTEN-KALENDER %c ${FK_VERSION} `, "background:#1e88e5;color:#fff", "background:#ddd;color:#000");
}
