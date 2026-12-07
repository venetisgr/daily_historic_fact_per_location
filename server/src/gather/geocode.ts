import type { PlaceHint } from "@herebefore/shared";
import { politeJsonFetcher, type PoliteFetchOptions } from "../http.js";
import type { Geocoder, LatLon } from "../types.js";

interface NominatimReverse {
  address?: Record<string, string>;
}

/**
 * Reverse geocoding through OpenStreetMap's Nominatim. Only used when the
 * client could not geocode on the device (the web preview); the iOS app sends
 * its own place hint. Nominatim's usage policy allows light use only.
 */
export class NominatimGeocoder implements Geocoder {
  private readonly getJson: ReturnType<typeof politeJsonFetcher>;

  constructor(opts: Omit<PoliteFetchOptions, "source">) {
    this.getJson = politeJsonFetcher({ ...opts, source: "Nominatim", concurrency: 1 });
  }

  async reverse(point: LatLon): Promise<PlaceHint> {
    const url =
      "https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&addressdetails=1" +
      `&accept-language=en&lat=${point.lat}&lon=${point.lon}`;
    const data = await this.getJson<NominatimReverse>(url);
    return placeFromNominatim(data.address ?? {});
  }
}

const ADMIN_UNIT = /\b(community board|community district|ward \d+|district \d+|precinct)\b/i;

export function placeFromNominatim(a: Record<string, string>): PlaceHint {
  const pick = (...keys: string[]) => keys.map((k) => a[k]).find((v) => v && v.trim());
  // Footways and paths carry names like "B1F"; administrative units like
  // "Manhattan Community Board 5" are not what anyone calls their neighbourhood.
  const neighborhood = ["neighbourhood", "suburb", "quarter", "city_district"]
    .map((k) => a[k])
    .find((v) => v && v.trim() && !ADMIN_UNIT.test(v));
  const place: PlaceHint = {
    street: pick("road", "pedestrian"),
    neighborhood,
    city: pick("city", "town", "village", "hamlet", "municipality"),
    county: pick("county"),
    region: pick("state", "province", "region"),
    country: pick("country"),
  };
  for (const key of Object.keys(place) as (keyof PlaceHint)[]) {
    if (place[key] === undefined) delete place[key];
  }
  return place;
}
