import type { IssueType } from "@/lib/ai/schemas";

/**
 * Bundled, credited photos for the home-page issue examples and as a labelled fallback in the
 * latest-report card when no officer-approved public photo is available.
 * Files live in public/examples/ (cropped and resized from the source; CC BY-SA adaptations stay CC BY-SA).
 */
export type ExamplePhoto = { src: string; credit: string; licence: string; sourceUrl: string | null };

export const EXAMPLE_PHOTOS: Partial<Record<IssueType, ExamplePhoto>> = {
  road_crack: {
    src: "/examples/road_crack.jpg",
    credit: "Bidgee",
    licence: "CC BY-SA 3.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Deteriorated_asphalt.jpg",
  },
  pothole: {
    // The pilot's own report photo (blurred public copy), Road 16, Dhanmondi.
    src: "/examples/pothole.jpg",
    credit: "CivicTrust pilot, Road 16",
    licence: "",
    sourceUrl: null,
  },
  garbage: {
    src: "/examples/garbage.jpg",
    credit: "Aashaa",
    licence: "CC BY-SA 3.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Street_garbage_at_Dhaka.jpg",
  },
  open_drain: {
    src: "/examples/open_drain.jpg",
    credit: "Gkbediako",
    licence: "CC BY-SA 4.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Open_drain_with_rubbish.jpg",
  },
  waterlogging: {
    src: "/examples/waterlogging.jpg",
    credit: "Aashaa",
    licence: "CC BY-SA 3.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Rain_filled_Dhaka_Street,2014.jpg",
  },
};
