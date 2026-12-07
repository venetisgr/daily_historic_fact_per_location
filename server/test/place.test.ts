import { describe, expect, it } from "vitest";
import { expandStreetSuffix, normalizeName, normalizePlace, stripQuadrantSuffix } from "../src/place.js";

describe("stripQuadrantSuffix", () => {
  it.each([
    ["Constitution Avenue Northwest", "Constitution Avenue"],
    ["K Street NW", "K Street"],
    ["5th Avenue N", "5th Avenue"],
    ["O'Connell Street Lower", "O'Connell Street"],
    // A leading direction is part of the name.
    ["West Virginia Avenue NE", "West Virginia Avenue"],
    ["North Capitol Street", "North Capitol Street"],
    ["East Capitol Street", "East Capitol Street"],
    ["West End Avenue", "West End Avenue"],
    // Never strip down to one word.
    ["Avenue N", "Avenue N"],
    ["West Street", "West Street"],
  ])("%s → %s", (input, expected) => expect(stripQuadrantSuffix(input)).toBe(expected));
});

describe("expandStreetSuffix", () => {
  it.each([
    ["Chain Bridge Rd", "Chain Bridge Road"],
    ["Wilson Blvd", "Wilson Boulevard"],
    ["Constitution Ave NW", "Constitution Avenue NW"],
    ["St Marks Pl", "St Marks Place"],
    ["Leesburg Pike", "Leesburg Pike"],
    ["Broadway", "Broadway"],
  ])("%s → %s", (input, expected) => expect(expandStreetSuffix(input)).toBe(expected));
});

describe("normalizePlace", () => {
  it("spells out what an iPhone abbreviates", () => {
    expect(normalizePlace({ street: "Chain Bridge Rd", city: "McLean", region: "VA", country: "United States" })).toEqual({
      street: "Chain Bridge Road",
      city: "McLean",
      region: "Virginia",
      country: "United States",
    });
  });
  it("leaves two-letter regions alone outside the United States", () => {
    expect(normalizePlace({ city: "Windsor", region: "ON", country: "Canada" }).region).toBe("ON");
  });
  it("drops 'City of'", () => {
    expect(normalizePlace({ city: "City of New York" }).city).toBe("New York");
  });
});

describe("normalizeName", () => {
  it("folds accents and punctuation, and empties non-Latin names", () => {
    expect(normalizeName("Zürich")).toBe("zurich");
    expect(normalizeName("Washington, D.C.")).toBe("washington d c");
    expect(normalizeName("Тверская улица")).toBe("");
  });
});
