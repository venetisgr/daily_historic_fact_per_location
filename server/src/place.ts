import type { PlaceHint } from "@herebefore/shared";

/** Lowercase, accents folded, punctuation collapsed. "Zürich" → "zurich". */
export function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Trailing words that mark a section of a street rather than name it. */
const QUADRANT = /^(north|south|east|west|northeast|northwest|southeast|southwest|ne|nw|se|sw|n|s|e|w|upper|lower)\.?$/i;

/**
 * Drops a trailing quadrant or section suffix: "Constitution Avenue Northwest"
 * → "Constitution Avenue", "O'Connell Street Lower" → "O'Connell Street".
 * A leading direction is part of the name and stays:
 * "West Virginia Avenue NE" → "West Virginia Avenue", never "Virginia Avenue".
 */
export function stripQuadrantSuffix(street: string): string {
  const words = street.trim().split(/\s+/);
  while (words.length > 2 && QUADRANT.test(words[words.length - 1]!)) words.pop();
  return words.join(" ");
}

const STREET_SUFFIX: Record<string, string> = {
  rd: "Road", st: "Street", ave: "Avenue", av: "Avenue", blvd: "Boulevard", dr: "Drive", ln: "Lane",
  pkwy: "Parkway", hwy: "Highway", ct: "Court", pl: "Place", sq: "Square", ter: "Terrace", cir: "Circle",
  tpke: "Turnpike", expy: "Expressway", fwy: "Freeway", trl: "Trail", aly: "Alley", brg: "Bridge",
};

/**
 * Phone geocoders abbreviate ("Chain Bridge Rd"); encyclopedias do not. Only
 * the street-type word is expanded, i.e. the last word, or the one before a
 * quadrant suffix. "St Marks Pl" becomes "St Marks Place", not "Street Marks".
 */
export function expandStreetSuffix(street: string): string {
  const words = street.trim().split(/\s+/);
  let i = words.length - 1;
  while (i > 1 && QUADRANT.test(words[i]!)) i--;
  const full = i > 0 ? STREET_SUFFIX[words[i]!.replace(/\.$/, "").toLowerCase()] : undefined;
  if (full) words[i] = full;
  return words.join(" ");
}

const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

const IS_US = /^(us|usa|united states|united states of america)$/i;

/** Brings a device- or geocoder-supplied place into the spelling sources use. */
export function normalizePlace(place: PlaceHint): PlaceHint {
  const out: PlaceHint = { ...place };
  if (out.street) out.street = expandStreetSuffix(out.street);
  if (out.city) out.city = out.city.replace(/^city of\s+/i, "");
  const usOrUnknown = !out.country || IS_US.test(out.country.trim());
  if (out.region && usOrUnknown && US_STATES[out.region.trim().toUpperCase()]) {
    out.region = US_STATES[out.region.trim().toUpperCase()]!;
  }
  return out;
}
