import "server-only";
import { cacheLife } from "next/cache";
import { db, PHOTO_BUCKET } from "@/lib/supabase/server";

const SIGNED_URL_SECONDS = 3600;

/**
 * Short-lived link to a private photo, cached until ~10 min before expiry so the browser can
 * reuse cached images across navigations and the server skips repeated Storage API round-trips.
 */
export async function signedPhotoUrl(path: string): Promise<string | null> {
  try {
    return await cachedSignedPhotoUrl(path);
  } catch {
    return null;
  }
}

async function cachedSignedPhotoUrl(path: string): Promise<string> {
  "use cache";
  cacheLife({ stale: 1800, revalidate: 1800, expire: SIGNED_URL_SECONDS - 600 });
  const { data, error } = await db().storage.from(PHOTO_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  if (!data?.signedUrl) throw new Error(`signed url: ${error?.message ?? "none"}`);
  return data.signedUrl;
}
