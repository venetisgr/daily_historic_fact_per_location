import type { PlaceHint } from "@herebefore/shared";
import * as Location from "expo-location";
import { Platform } from "react-native";

export interface Fix {
  lat: number;
  lon: number;
  accuracyM?: number;
  place?: PlaceHint;
}

export class LocationDeniedError extends Error {
  constructor() {
    super("Location permission was not granted.");
    this.name = "LocationDeniedError";
  }
}

/** Asks for "while using" permission and returns one position fix. */
export async function currentFix(): Promise<Fix> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") throw new LocationDeniedError();
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  const fix: Fix = {
    lat: pos.coords.latitude,
    lon: pos.coords.longitude,
    accuracyM: pos.coords.accuracy ?? undefined,
  };
  return { ...fix, place: await devicePlace(fix) };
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
