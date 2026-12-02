import "server-only";
import { cacheLife } from "next/cache";
import type { PlaceName } from "@/lib/place-name";
import { pickLandmark, type Landmark } from "@/lib/public-log-rules";
import { reverseGeocode } from "@/lib/reverse-geocode";
import type { LocationContext } from "@/lib/severity";
import { db } from "@/lib/supabase/server";

export type PlaceDescription = {
  /** Nearest mapped road within 40 m from the pilot data (what the severity score uses), or null outside it. */
  road: { name: string | null; highway: string } | null;
  landmark: Landmark | null;
  /** Road, area and city names from OpenStreetMap (anywhere, not just the pilot area); null if the lookup fails. */
  name: PlaceName | null;
};

/** 4 decimals ≈ 11 m grid: matches reverseGeocode so nearby GPS refinements share one lookup. */
const GRID = 1e4;

async function cachedLocationContext(lat: number, lng: number): Promise<LocationContext> {
  "use cache";
  cacheLife("hours");
  const { data, error } = await db().rpc("location_context", { lat, lng });
  if (error) throw new Error(`location_context: ${error.message}`);
  return data as LocationContext;
}

/** Where a point is, in words people recognise. */
export async function describePlace(lat: number, lng: number, lang: "bn" | "en"): Promise<PlaceDescription> {
  const gridLat = Math.round(lat * GRID) / GRID;
  const gridLng = Math.round(lng * GRID) / GRID;
  const [context, name] = await Promise.all([
    cachedLocationContext(gridLat, gridLng),
    reverseGeocode(lat, lng, lang),
  ]);
  return {
    road: context.road ? { name: context.road.name, highway: context.road.highway } : null,
    landmark: pickLandmark(context),
    name,
  };
}
