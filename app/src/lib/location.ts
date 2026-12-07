import type { PlaceHint } from "@herebefore/shared";
import * as Location from "expo-location";
import { Platform } from "react-native";

export interface Fix {
  lat: number;
  lon: number;
  accuracyM?: number;
  place?: PlaceHint;
  /** "gps" fixes are refreshed from the device; "manual" ones are kept as typed. */
  source: "gps" | "manual";
}

export class LocationDeniedError extends Error {
  constructor() {
    super("Location permission was not granted.");
    this.name = "LocationDeniedError";
  }
}

export class LocationTimeoutError extends Error {
  constructor() {
    super("Timed out waiting for a location fix.");
    this.name = "LocationTimeoutError";
  }
}

const FIX_TIMEOUT_MS = 20_000;
const MAX_FIX_AGE_MS = 30_000;

/** Asks for "while using" permission and returns one fresh position fix. */
export async function currentFix(): Promise<Fix> {
  const coords = Platform.OS === "web" ? await browserPosition() : await devicePosition();
  return { ...coords, source: "gps", place: await devicePlace(coords) };
}

type Coords = Pick<Fix, "lat" | "lon" | "accuracyM">;

async function devicePosition(): Promise<Coords> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") throw new LocationDeniedError();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new LocationTimeoutError()), FIX_TIMEOUT_MS);
      }),
    ]);
    return { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracyM: pos.coords.accuracy ?? undefined };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Browsers are asked directly so we can refuse stale positions and give up
 * after a while; the library's web path does neither.
 */
function browserPosition(): Promise<Coords> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new LocationDeniedError());
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracyM: pos.coords.accuracy }),
      (err) => reject(err.code === err.PERMISSION_DENIED ? new LocationDeniedError() : new LocationTimeoutError()),
      { enableHighAccuracy: false, maximumAge: MAX_FIX_AGE_MS, timeout: FIX_TIMEOUT_MS },
    );
  });
}

/**
 * The phone's own geocoder is free and private, so use it when there is one.
 * Browsers have none; the server works the place out itself in that case.
 */
export async function devicePlace(fix: { lat: number; lon: number }): Promise<PlaceHint | undefined> {
  if (Platform.OS === "web") return undefined;
  try {
    const [a] = await Location.reverseGeocodeAsync({ latitude: fix.lat, longitude: fix.lon });
    if (!a) return undefined;
    const place: PlaceHint = {
      ...(a.street ? { street: a.street } : {}),
      ...(a.district ? { neighborhood: a.district } : {}),
      ...(a.city ? { city: a.city } : {}),
      ...(a.subregion ? { county: a.subregion } : {}),
      ...(a.region ? { region: a.region } : {}),
      ...(a.country ? { country: a.country } : {}),
    };
    return Object.keys(place).length ? place : undefined;
  } catch {
    return undefined;
  }
}

/** Parses "38.9187, -77.2311" style input. */
export function parseCoordinates(text: string): { lat: number; lon: number } | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** Great-circle distance in metres. */
export function metresBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
