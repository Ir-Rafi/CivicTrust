import { dict, fill, num, type Lang } from "@/lib/i18n";
import type { ExamplePhoto, WorkflowExample } from "@/lib/workflow-example-rules";

/** The "Example" chip on every example row and card. */
export function ExampleChip({ lang }: { lang: Lang }) {
  return <span className="example-chip">{dict(lang).examples.tag}</span>;
}

/** Where the photograph was taken, or a plain note that the photographer did not say. */
export function examplePlace(example: WorkflowExample, lang: Lang): string {
  return example.place ? example.place[lang] : dict(lang).examples.placeUnknown;
}

/** "Day n" after the report, or a dash when the step has not happened. */
export function ExampleDay({ days, lang }: { days: number | null; lang: Lang }) {
  if (days === null) return <span className="label-small">—</span>;
  return <span className="tag verified">{fill(dict(lang).examples.day, { n: num(days, lang) })}</span>;
}

/** Author and licence, linked to the source page and the licence. */
export function PhotoCredit({ photos, lang }: { photos: ExamplePhoto[]; lang: Lang }) {
  const t = dict(lang).examples;
  const unique = photos.filter((photo, index) => photos.findIndex((p) => p.author === photo.author && p.licence === photo.licence) === index);
  return (
    <p className="label-small">
      {t.photoBy}:{" "}
      {unique.map((photo, index) => (
        <span key={photo.id}>
          {index > 0 && "; "}
          <a className="underline" href={photo.sourceUrl} target="_blank" rel="noopener noreferrer">
            {photo.author}
          </a>
          {" · "}
          {photo.licence && photo.licenceUrl ? (
            <a className="underline" href={photo.licenceUrl} target="_blank" rel="noopener noreferrer">
              {photo.licence}
            </a>
          ) : (
            t.publicDomain
          )}
        </span>
      ))}
    </p>
  );
}
