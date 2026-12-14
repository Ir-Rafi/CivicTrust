import Image from "next/image";
import { ExampleChip, examplePlace, PhotoCredit } from "@/components/examples/example-parts";
import { statusTone } from "@/lib/format";
import { dict, fill, num, type Lang } from "@/lib/i18n";
import { computeBayesianRating } from "@/lib/rating-math";
import type { WorkflowExample } from "@/lib/workflow-example-rules";
import { workflowExamplesOrNone } from "@/lib/workflow-examples";

/** The Examples tab: every labelled example, grouped by problem type. */
export async function WorkflowExamples({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const items = await workflowExamplesOrNone();
  const types = [...new Set(items.map((item) => item.issueType))];
  return (
    <section className="stack" style={{ gap: 24 }}>
      <div className="view-intro">
        <h2 className="headline-small">{t.examples.title}</h2>
        <p className="body-medium">{t.examples.intro}</p>
      </div>
      {!items.length && <p className="body-medium">{t.examples.unavailable}</p>}
      {types.map((type) => (
        <section key={type} className="stack" style={{ gap: 12 }}>
          <h3 className="title-large">
            {t.issueType[type]} <span className="label-small">· {num(items.filter((i) => i.issueType === type).length, lang)}</span>
          </h3>
          <div className="grid gap-5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))" }}>
            {items.filter((item) => item.issueType === type).map((item) => (
              <ExampleCard key={item.id} item={item} lang={lang} />
            ))}
          </div>
        </section>
      ))}
    </section>
  );
}

export function ExampleCard({ item, lang }: { item: WorkflowExample; lang: Lang }) {
  const t = dict(lang);
  const title = item.title[lang];
  const stars = item.stars;
  const rating = stars ? computeBayesianRating({ aiScore: null, citizenAvg: stars.reduce((s, n) => s + n, 0) / stars.length, citizenCount: stars.length }) : null;
  return (
    <article className="panel stack" style={{ gap: 10, justifyContent: "flex-start" }}>
      <div className="flex items-center justify-between gap-2" style={{ flexWrap: "wrap" }}>
        <ExampleChip lang={lang} />
        <span className={`tag ${statusTone(item.stage)}`}>{t.status[item.stage]}</span>
      </div>
      <h4 className="title-medium">{title}</h4>
      <p className="label-small">{examplePlace(item, lang)}</p>
      {item.after ? (
        <div className="photo-pair">
          {[item.photo, item.after].map((photo, index) => (
            <figure key={photo.id}>
              <Image src={photo.src} width={photo.width} height={photo.height} sizes="(max-width: 760px) 46vw, 200px" alt={title}
                className="photo" style={{ width: "100%", height: "auto", aspectRatio: "4 / 3", objectFit: "cover" }} />
              <figcaption className="label-small">{index === 0 ? t.examples.before : t.examples.after}</figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <figure>
          <Image src={item.photo.src} width={item.photo.width} height={item.photo.height} sizes="(max-width: 760px) 92vw, 360px" alt={title}
            style={{ width: "100%", height: "auto", maxHeight: 320, objectFit: "cover", borderRadius: 10 }} />
          {item.showsBeforeAfter && <figcaption className="label-small">{t.examples.beforeAfter}</figcaption>}
        </figure>
      )}
      <p className="body-medium">{item.detail[lang]}</p>
      {item.crew && <p className="label-small">{t.examples.crews[item.crew]}</p>}
      {rating?.score != null && (
        <strong className="title-small">
          {t.examples.sampleRating} · ★ {num(rating.score, lang, 1)} / {num(5, lang)} ·{" "}
          {fill(t.examples.ratings, { n: num(rating.citizenCount, lang) })}
        </strong>
      )}
      <div style={{ marginTop: "auto" }}>
        <PhotoCredit photos={item.after ? [item.photo, item.after] : [item.photo]} lang={lang} />
      </div>
    </article>
  );
}
