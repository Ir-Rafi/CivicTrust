// Real roads in the Dhanmondi pilot area, for testing from a laptop without GPS.
// Reports using them are recorded with location source "demo". Shared by the report form and the
// server, so a "demo" report can only be filed at one of these spots, never at any coordinates.
export const DEMO_SPOTS = [
  { id: "lane", en: "Residential lane near Academia school", bn: "একাডেমিয়া স্কুলের কাছে আবাসিক রাস্তা", lat: 23.7465, lng: 90.374 },
  { id: "green", en: "Green Road", bn: "গ্রিন রোড", lat: 23.74563, lng: 90.38526 },
  { id: "panthapath", en: "Panthapath", bn: "পান্থপথ", lat: 23.75287, lng: 90.38275 },
  { id: "road16", en: "Road 16", bn: "রোড ১৬", lat: 23.75409, lng: 90.37135 },
] as const;

/** Allowance for number formatting on the way through the form (about 1 m). */
const SPOT_TOLERANCE_DEG = 0.00001;

/** True when the point is one of the demo spots. */
export function isDemoSpot(lat: number, lng: number): boolean {
  return DEMO_SPOTS.some((spot) => Math.abs(spot.lat - lat) <= SPOT_TOLERANCE_DEG && Math.abs(spot.lng - lng) <= SPOT_TOLERANCE_DEG);
}
