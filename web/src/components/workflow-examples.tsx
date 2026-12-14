import Image from "next/image";
import { cacheLife } from "next/cache";
import { num, type Lang } from "@/lib/i18n";
import { computeBayesianRating } from "@/lib/rating-math";
import { db } from "@/lib/supabase/server";

// Only reviewed Commons files bundled with the app. Never resolve a citizen storage path here.
const credits: Record<number, { author: string; license?: string; width: number; height: number; png?: boolean }> = {
  6087521: { author: "Uncl3dad", width: 468, height: 309 },
  149603369: { author: "Unlimited Ed", license: "by-sa/4.0", width: 960, height: 640 },
  7375371: { author: "Bidgee", license: "by-sa/3.0", width: 960, height: 678 },
  159695457: { author: "Sakib8785", license: "by/4.0", width: 960, height: 723 },
  31236050: { author: "T.P. Wilson & A.R. Romine", png: true, width: 870, height: 554 },
  31236049: { author: "T.P. Wilson & A.R. Romine", png: true, width: 863, height: 623 },
  24375380: { author: "Oregon Department of Transportation", license: "by/2.0", width: 720, height: 294 },
};

const labels = {
  report: { en: "Reported", bn: "রিপোর্ট জমা" },
  assigned: { en: "Contractor assigned", bn: "ঠিকাদার নিয়োগ" },
  ngo: { en: "NGO assigned", bn: "এনজিওকে দায়িত্ব দেওয়া হয়েছে" },
  repair: { en: "Work in progress", bn: "কাজ চলছে" },
  approved: { en: "Approved repair", bn: "অনুমোদিত মেরামত" },
};

type Example = {
  commons_id: number;
  scenario: keyof typeof labels;
  title_en: string;
  title_bn: string;
  detail_en: string;
  detail_bn: string;
  sample_stars: number[] | null;
};

async function readExamples() {
  "use cache";
  cacheLife("hours");
  const { data, error } = await db().from("workflow_examples")
    .select("commons_id,scenario,title_en,title_bn,detail_en,detail_bn,sample_stars");
  if (error) throw new Error("Cannot load workflow examples");
  const rows = new Map((data as Example[]).map((item) => [item.commons_id, item]));
  return [24375380, 159695457, 6087521, 149603369, 7375371, 31236050, 31236049]
    .map((id) => rows.get(id)).filter((item): item is Example => !!item);
}

export async function WorkflowExamples({ lang }: { lang: Lang }) {
  const items = await readExamples().catch(() => []);
  const bn = lang === "bn";
  return (
    <section className="stack" style={{ gap: 16 }}>
      <div className="view-intro">
        <h2 className="headline-small">{bn ? "ছবিতে কাজের উদাহরণ" : "Workflow examples"}</h2>
        <p className="body-medium">
          {bn
            ? "ছবিগুলো বাস্তব। কাজের দায়িত্ব, অনুমোদন ও রেটিং বোঝানোর জন্য নমুনা তথ্য ব্যবহার করা হয়েছে। এগুলো সরাসরি পরিসংখ্যানে যোগ হয় না।"
            : "These are real photographs. The assignments, approvals and ratings are examples and do not count toward live results."}
        </p>
      </div>
      {!items.length && <p>{bn ? "উদাহরণগুলো এখন দেখা যাচ্ছে না।" : "Examples are currently unavailable."}</p>}
      <div className="grid gap-5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))" }}>
        {items.map((item) => {
          const id = item.commons_id;
          const { author, license, png, width, height } = credits[id];
          const title = bn ? item.title_bn : item.title_en;
          const stars = item.sample_stars;
          const rating = stars?.length ? computeBayesianRating({
            aiScore: null, citizenAvg: stars.reduce((sum, n) => sum + n, 0) / stars.length, citizenCount: stars.length,
          }) : null;
          return (
            <article key={id} className="panel stack" style={{ gap: 10, justifyContent: "flex-start" }}>
              <span className="label-small">{bn ? "নমুনা" : "Demo"} · {labels[item.scenario][lang]}</span>
              <h3 className="title-medium">{title}</h3>
              <Image src={`/examples/workflow/${id}.${png ? "png" : "jpg"}`} width={width} height={height}
                sizes="(max-width: 760px) 92vw, 420px" alt={title}
                style={{ width: "100%", height: "auto", borderRadius: 10 }} />
              <p className="body-medium">{bn ? item.detail_bn : item.detail_en}</p>
              {rating?.score != null && (
                <strong className="title-medium">
                  {bn ? "নমুনা রেটিং" : "Sample rating"} · ★ {num(rating.score, lang, 1)} / {num(5, lang)}
                  {" · "}{num(rating.citizenCount, lang)} {bn ? "টি মূল্যায়ন" : "ratings"}
                </strong>
              )}
              <p className="label-small" style={{ marginTop: "auto" }}>
                <a className="underline" href={`https://commons.wikimedia.org/?curid=${id}`}>{author}</a>
                {" · "}{license ? (
                  <a className="underline" href={`https://creativecommons.org/licenses/${license}/`}>CC {license.toUpperCase().replace("/", " ")}</a>
                ) : "Public domain"}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
