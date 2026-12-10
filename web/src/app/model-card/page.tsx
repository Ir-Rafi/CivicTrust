import { connection } from "next/server";
import { Suspense } from "react";
import { DocPage } from "@/components/doc-page";
import { PageSkeleton } from "@/components/skeletons";
import { modelNames, roadDamageConfig } from "@/lib/env";
import { DUPLICATE_RADIUS_M, GPS_TARGET_ACCURACY_M, MAX_PHOTO_AGE_MINUTES, NEARBY_FACILITY_M, REPAIR_MAX_DISTANCE_M } from "@/lib/geo";
import { num, type Lang } from "@/lib/i18n";
import { REPAIR_CONFIDENCE } from "@/lib/repair-verdict";
import { AUTO_VERIFY_CONFIDENCE, MERGE_CONFIDENCE } from "@/lib/reports";
import { YOLOX_AFTER_RESIDUAL_CONF, YOLOX_BEFORE_MIN_CONF } from "@/lib/road-damage-rules";
import { REPORT_BONUS_CAP } from "@/lib/severity";
import { getLang } from "@/lib/session";

// Every number and model name on this page comes from the code and configuration that run the
// app, so the card can't drift from what the app actually does.

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton cards={4} />}>
      <ModelCard />
    </Suspense>
  );
}

const pct = (v: number, lang: Lang) => `${num(Math.round(v * 100), lang)}%`;

async function ModelCard() {
  await connection();
  const lang = await getLang();
  const en = lang === "en";
  const m = modelNames();
  const rd = roadDamageConfig();
  const n = (v: number) => num(v, lang);

  return (
    <DocPage
      eyebrow={en ? "Model card" : "মডেল কার্ড"}
      title={en ? "What the AI does, and where it can go wrong" : "এআই কী করে, আর কোথায় ভুল করতে পারে"}
      intro={
        en
          ? "CivicTrust uses AI at six points. None of them pays anyone or closes a job on its own: money and closure depend on checks the code enforces and on officers, and every AI decision is in the audit log. Every result shown in the app is computed live on real input."
          : "CivicTrust ছয়টি জায়গায় এআই ব্যবহার করে। কোনোটিই নিজে থেকে কাউকে টাকা দেয় না বা কাজ বন্ধ করে না: টাকা আর কাজ বন্ধ হওয়া নির্ভর করে কোডের যাচাই আর কর্মকর্তাদের ওপর, আর এআই-এর প্রতিটি সিদ্ধান্ত অডিট লগে থাকে। অ্যাপে দেখানো প্রতিটি ফল আসল ইনপুটে সরাসরি হিসাব করা।"
      }
      sections={[
        {
          heading: en ? "1. Issue detector (photo analysis)" : "১. সমস্যা শনাক্তকারী (ছবি বিশ্লেষণ)",
          body: (
            <ul>
              <li>
                <strong>{en ? "Model" : "মডেল"}:</strong> Google Gemini <code>{m.vision}</code>
                {en ? ", called with storage disabled; no training on our data." : ", স্টোরেজ বন্ধ রেখে; আমাদের ডেটায় কোনো প্রশিক্ষণ নয়।"}
                {m.visionChain.length > 1 &&
                  (en
                    ? ` When it is overloaded, the backup ${m.visionChain.slice(1).join(", ")} answers instead; each result records which model produced it.`
                    : ` এটি ব্যস্ত থাকলে বিকল্প ${m.visionChain.slice(1).join(", ")} উত্তর দেয়; প্রতিটি ফলে কোন মডেল দিয়েছে তা লেখা থাকে।`)}
              </li>
              <li>
                <strong>{en ? "Input → output" : "ইনপুট → আউটপুট"}:</strong>{" "}
                {en
                  ? "one citizen photo → is it a civic problem, issue type (pothole, road crack, garbage, open drain, waterlogging, other), visual severity (minor, moderate, severe), confidence, visible hazards, and whether faces or number plates are readable."
                  : "নাগরিকের একটি ছবি → এটি নাগরিক সমস্যা কিনা, ধরন (গর্ত, ফাটল, ময়লা, খোলা ড্রেন, জলাবদ্ধতা, অন্যান্য), ছবিতে গুরুত্ব (সামান্য, মাঝারি, গুরুতর), নিশ্চয়তা, দৃশ্যমান ঝুঁকি, আর মুখ বা নম্বর প্লেট পড়া যায় কিনা।"}
              </li>
              <li>
                <strong>{en ? "How it is used" : "কীভাবে ব্যবহার হয়"}:</strong>{" "}
                {en
                  ? `photos that are not civic problems are not stored. At ${pct(AUTO_VERIFY_CONFIDENCE, lang)} confidence or more the issue is marked verified; below that it stays "reported" for an officer.`
                  : `নাগরিক সমস্যা নয় এমন ছবি সংরক্ষণ হয় না। ${pct(AUTO_VERIFY_CONFIDENCE, lang)} বা বেশি নিশ্চয়তায় সমস্যাটি যাচাইকৃত হয়; তার কম হলে কর্মকর্তার জন্য "রিপোর্ট" অবস্থায় থাকে।`}
              </li>
              <li>
                <strong>{en ? "Can go wrong" : "ভুল হতে পারে"}:</strong>{" "}
                {en
                  ? "night or monsoon photos (water hides depth), unusual angles, crack vs pothole, the size of a garbage pile. One photo is all it sees."
                  : "রাতের বা বর্ষার ছবি (পানিতে গভীরতা লুকায়), অস্বাভাবিক কোণ, ফাটল বনাম গর্ত, ময়লার স্তূপের আকার। এটি শুধু একটি ছবি দেখে।"}
              </li>
              <li>
                <strong>{en ? "Safeguard" : "সুরক্ষা"}:</strong>{" "}
                {en
                  ? "officers correct type, severity or score with a written reason; the original AI result and the correction both stay in the audit log."
                  : "কর্মকর্তা লিখিত কারণসহ ধরন, গুরুত্ব বা স্কোর সংশোধন করেন; এআই-এর মূল ফল আর সংশোধন দুটোই অডিট লগে থাকে।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "2. Severity score" : "২. জরুরিতার স্কোর",
          body: (
            <ul>
              <li>
                {en
                  ? "Not a machine-learning model: a published formula, so every point can be checked. Inputs: the photo's visual severity, the road type, distance to the nearest school or hospital"
                  : "এটি মেশিন-লার্নিং মডেল নয়: একটি প্রকাশিত সূত্র, যাতে প্রতিটি পয়েন্ট যাচাই করা যায়। ইনপুট: ছবিতে গুরুত্ব, রাস্তার ধরন, কাছের স্কুল বা হাসপাতালের দূরত্ব"}{" "}
                ({en ? "up to" : "সর্বোচ্চ"} {n(NEARBY_FACILITY_M)} {en ? "m" : "মিটার"}),{" "}
                {en ? "number of reports and days open." : "রিপোর্টের সংখ্যা আর কত দিন খোলা।"}
              </li>
              <li>
                {en
                  ? `Extra reports add at most +${n(REPORT_BONUS_CAP)} point, so areas with more smartphone users can't out-vote quieter ones.`
                  : `অতিরিক্ত রিপোর্ট সর্বোচ্চ +${n(REPORT_BONUS_CAP)} পয়েন্ট যোগ করে, যাতে বেশি স্মার্টফোন ব্যবহারকারীর এলাকা কম সরব এলাকাকে ছাড়িয়ে যেতে না পারে।`}
              </li>
              <li>
                {en
                  ? "The deadline follows from the score under the pilot policy; officers can override the score with a reason."
                  : "পাইলট নীতিমালা অনুযায়ী স্কোর থেকে সময়সীমা ঠিক হয়; কর্মকর্তা কারণসহ স্কোর বদলাতে পারেন।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "3. Duplicate filter" : "৩. ডুপ্লিকেট ফিল্টার",
          body: (
            <ul>
              <li>
                {en
                  ? `Open issues of the same type within ${n(DUPLICATE_RADIUS_M)} m are compared with the new photo by Gemini; at ${pct(MERGE_CONFIDENCE, lang)} confidence that it is the same problem, the report is added to that issue.`
                  : `একই ধরনের ${n(DUPLICATE_RADIUS_M)} মিটারের মধ্যের খোলা সমস্যার সঙ্গে জেমিনি নতুন ছবি তুলনা করে; একই সমস্যা বলে ${pct(MERGE_CONFIDENCE, lang)} নিশ্চয়তা হলে রিপোর্টটি সেই সমস্যায় যোগ হয়।`}
              </li>
              <li>
                {en
                  ? "Can go wrong: two different potholes close together, or the same one from a very different angle. If the comparison fails, the report is filed as a new issue rather than lost."
                  : "ভুল হতে পারে: কাছাকাছি দুটি আলাদা গর্ত, বা একই গর্ত খুব আলাদা কোণ থেকে। তুলনা ব্যর্থ হলে রিপোর্ট হারায় না, নতুন সমস্যা হিসেবে জমা হয়।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "4. Repair verifier" : "৪. মেরামত যাচাইকারী",
          body: (
            <ul>
              <li>
                {en
                  ? `Checks the code enforces first: the after-photo is taken within ${n(REPAIR_MAX_DISTANCE_M)} m of the issue, within ${n(MAX_PHOTO_AGE_MINUTES)} minutes, after the work order, with a measured (not typed-in) location.`
                  : `প্রথমে কোডের যাচাই: পরের ছবি সমস্যার ${n(REPAIR_MAX_DISTANCE_M)} মিটারের মধ্যে, ${n(MAX_PHOTO_AGE_MINUTES)} মিনিটের মধ্যে, কাজের আদেশের পরে, আর মাপা (হাতে লেখা নয়) অবস্থানে তোলা।`}
              </li>
              <li>
                {en
                  ? `Then Gemini compares the citizen's before-photo with the after-photo. Approval needs ${pct(REPAIR_CONFIDENCE, lang)} confidence that it is the same place and fixed; a confident "no" rejects; anything unsure goes to an officer. Only an approved repair makes payment eligible.`
                  : `তারপর জেমিনি নাগরিকের আগের ছবির সঙ্গে পরের ছবি তুলনা করে। অনুমোদনে একই জায়গা ও মেরামত হয়েছে বলে ${pct(REPAIR_CONFIDENCE, lang)} নিশ্চয়তা লাগে; নিশ্চিত "না" হলে বাতিল; অনিশ্চিত হলে কর্মকর্তার কাছে যায়। শুধু অনুমোদিত মেরামতেই অর্থ ছাড় সম্ভব।`}
              </li>
              <li>
                {en
                  ? "Can go wrong: a similar-looking spot, a partial or cosmetic repair, a staged photo. The phone reports its own location, which a determined person can fake; citizens can dispute any repair, which reopens it and withholds payment."
                  : "ভুল হতে পারে: দেখতে একই রকম অন্য জায়গা, আংশিক বা লোক দেখানো মেরামত, সাজানো ছবি। ফোন নিজের অবস্থান জানায়, যা কেউ চাইলে জাল করতে পারে; নাগরিক যেকোনো মেরামতে আপত্তি জানাতে পারেন, তাতে কাজ আবার খোলে আর অর্থ আটকে থাকে।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "5. Explanations and policy citations" : "৫. ব্যাখ্যা ও নীতিমালার উদ্ধৃতি",
          body: (
            <ul>
              <li>
                {en ? "One-line Bangla and English reason for each score: Groq " : "প্রতিটি স্কোরের এক লাইনের বাংলা ও ইংরেজি কারণ: Groq "}
                <code>{m.text}</code>
                {en ? ", with GLM " : ", বিকল্প GLM "}
                <code>{m.textFallback}</code>
                {en
                  ? " as fallback. They receive only computed facts (type, road, distances, score parts), never photos, and are told not to add anything. Display only: they decide nothing."
                  : "। এরা শুধু হিসাব করা তথ্য পায় (ধরন, রাস্তা, দূরত্ব, স্কোরের অংশ), কখনো ছবি নয়, আর কিছু যোগ না করার নির্দেশ থাকে। শুধু দেখানোর জন্য: এরা কোনো সিদ্ধান্ত নেয় না।"}
              </li>
              <li>
                {en
                  ? "Where an Ollama server is configured, an open-weight model running on that machine is the last fallback (default Qwen 2.5 3B, the best of five local models we compared), so explanations keep working without the cloud. Its Bangla is weaker than Groq's, and a Bangla line with letters from other scripts is discarded. On this server: "
                  : "যেখানে Ollama সার্ভার চালু আছে, সেখানে ওই মেশিনেই চলা একটি ওপেন-ওয়েট মডেল শেষ বিকল্প (ডিফল্ট Qwen 2.5 3B, তুলনা করা পাঁচটি লোকাল মডেলের মধ্যে সেরা), যাতে ক্লাউড ছাড়াও ব্যাখ্যা চলে। এর বাংলা Groq-এর চেয়ে দুর্বল, আর অন্য লিপির অক্ষর থাকলে বাংলা লাইনটি বাদ দেওয়া হয়। এই সার্ভারে: "}
                {m.textLocal ? <code>{m.textLocal}</code> : en ? "not configured." : "চালু নেই।"}
              </li>
              <li>
                {en ? "Deadline citations: Gemini embeddings " : "সময়সীমার উদ্ধৃতি: জেমিনি এমবেডিং "}
                <code>{m.embedding}</code>
                {en
                  ? " find the pilot policy clause behind each deadline. The deadline itself is computed by code; the search only cites the rule."
                  : " প্রতিটি সময়সীমার পেছনের নীতিমালার অংশ খুঁজে দেয়। সময়সীমা নিজে কোড হিসাব করে; খোঁজা শুধু নিয়মটি উদ্ধৃত করে।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "6. Officer assistant (Ask CivicTrust)" : "৬. কর্মকর্তার সহকারী (Ask CivicTrust)",
          body: (
            <ul>
              <li>
                {en ? "A tool-calling agent (Mastra) on Groq " : "টুল ব্যবহারকারী এজেন্ট (Mastra), Groq "}
                <code>{m.text}</code>
                {en
                  ? " answers officers' questions by choosing and combining 7 read-only tools: issues, timelines, policy search, contractor scorecards, KPIs, audit check and overdue repairs. The same privacy filters as the MCP server apply."
                  : "-এ চলে; কর্মকর্তার প্রশ্নের উত্তর দিতে ৭টি শুধু-পড়ার টুল বেছে নেয় আর মেলায়: সমস্যা, ইতিহাস, নীতিমালা খোঁজা, ঠিকাদার স্কোরকার্ড, KPI, অডিট যাচাই আর সময় পেরোনো মেরামত। MCP সার্ভারের মতো একই গোপনীয়তা-ফিল্টার প্রযোজ্য।"}
              </li>
              <li>
                {en
                  ? "It cannot change anything: assigning, approving and paying stay with the officer. Answers must cite real issue and work-order IDs; made-up labels are removed. At most 6 model steps and 45 seconds per question. Each question and the tools used are recorded in the audit log."
                  : "এটি কিছু বদলাতে পারে না: কাজ দেওয়া, অনুমোদন আর পরিশোধ কর্মকর্তার হাতেই। উত্তরে আসল সমস্যা ও কাজের আদেশের আইডি থাকতে হয়; বানানো লেবেল বাদ দেওয়া হয়। প্রতি প্রশ্নে সর্বোচ্চ ৬টি ধাপ আর ৪৫ সেকেন্ড। প্রতিটি প্রশ্ন আর ব্যবহৃত টুল অডিট লগে লেখা হয়।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "7. YOLOX-Nano road-damage detector (potholes & road cracks)" : "৭. YOLOX-Nano রাস্তার ক্ষতি শনাক্তকারী (গর্ত ও ফাটল)",
          body: (
            <ul>
              <li>
                <strong>{en ? "Status: not trained yet" : "অবস্থা: এখনো প্রশিক্ষণ হয়নি"}:</strong>{" "}
                {en
                  ? "The training and evaluation pipeline is built, but no model has been trained yet. The plan: fine-tune YOLOX-Nano on RDD2022 road images from outside Bangladesh, report mAP@0.5 on a held-out RDD2022 test split, then evaluate on a held-out sample of Dhaka photos that is never used for training or threshold tuning. Until a trained model is loaded, the detector stays off or in shadow mode, and no accuracy figures are claimed."
                  : "প্রশিক্ষণ ও মূল্যায়নের ব্যবস্থা তৈরি, কিন্তু এখনো কোনো মডেল প্রশিক্ষণ দেওয়া হয়নি। পরিকল্পনা: বাংলাদেশের বাইরের RDD2022 রাস্তার ছবিতে YOLOX-Nano ফাইন-টিউন করা, আলাদা রাখা RDD2022 টেস্ট অংশে mAP@0.5 জানানো, তারপর ঢাকার আলাদা রাখা ছবির নমুনায় মূল্যায়ন করা, যা প্রশিক্ষণ বা থ্রেশহোল্ড ঠিক করতে কখনো ব্যবহার হয় না। প্রশিক্ষিত মডেল চালু না হওয়া পর্যন্ত শনাক্তকারী বন্ধ বা শ্যাডো মোডে থাকে, এবং কোনো নির্ভুলতার দাবি করা হয় না।"}
              </li>
              <li>
                <strong>{en ? "Scope, mapping & licences" : "পরিধি, ম্যাপিং ও লাইসেন্স"}:</strong>{" "}
                {en
                  ? "Runs in the external ONNX inference service (no database write access) for potholes and road cracks only (RDD2022 D00/D10/D20 → road_crack, D40 → pothole; Gemini handles other civic types). Architecture: Megvii YOLOX-Nano (Apache-2.0). Dataset: RDD2022 (IEEE BigData CRDDC 2022 — Japan, India, Czech Republic, Norway, United States, China). Its official figshare record states no licence, so the terms are being confirmed with the dataset authors before any trained weights are shared."
                  : "শুধু গর্ত ও রাস্তার ফাটলের জন্য বাইরের ONNX সার্ভিসে চলে (ডেটাবেস লেখার ক্ষমতা নেই; RDD2022 D00/D10/D20 → road_crack, D40 → pothole; অন্য ধরন জেমিনি দেখে)। আর্কিটেকচার: Megvii YOLOX-Nano (Apache-2.0)। ডেটাসেট: RDD2022 (IEEE BigData CRDDC 2022)। এর অফিশিয়াল figshare রেকর্ডে কোনো লাইসেন্স উল্লেখ নেই, তাই প্রশিক্ষিত মডেল শেয়ার করার আগে ডেটাসেটের লেখকদের কাছ থেকে শর্ত নিশ্চিত করা হচ্ছে।"}{" "}
                <strong>{en ? "Current mode" : "বর্তমান মোড"}:</strong> <code>{rd.mode}</code>.
              </li>
              <li>
                <strong>{en ? "Repair agreement gate & rollback" : "মেরামত সম্মতি গেট ও রোলব্যাক"}:</strong>{" "}
                {en
                  ? `In shadow mode, YOLOX logs comparison results without changing workflow decisions or showing UI boxes. When active, pothole/crack auto-approval requires hard checks + Gemini agreement + YOLOX establishing damage before (${pct(YOLOX_BEFORE_MIN_CONF, lang)}+) with no residual after-box (${pct(YOLOX_AFTER_RESIDUAL_CONF, lang)}+). Any timeout, outage, low confidence, or disagreement goes to officer review — never silently downgraded to Gemini-only approval.`
                  : `শ্যাডো মোডে YOLOX তুলনা লগ করে কিন্তু সিদ্ধান্ত বদলায় না বা বক্স দেখায় না। অ্যাকটিভ মোডে স্বয়ংক্রিয় অনুমোদনের জন্য হার্ড চেক + জেমিনি সম্মতি + আগের ছবিতে ক্ষতি শনাক্ত (${pct(YOLOX_BEFORE_MIN_CONF, lang)}+) এবং পরের ছবিতে অবশিষ্ট ক্ষতি না থাকা (${pct(YOLOX_AFTER_RESIDUAL_CONF, lang)}+) লাগে। টাইমআউট, অচলাবস্থা বা অমিল হলে কর্মকর্তার পর্যালোচনায় যায়।`}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "Evaluation" : "মূল্যায়ন",
          body: (
            <ul>
              <li>
                {en
                  ? "Accuracy will be measured on a labelled set of real Dhanmondi photos and before/after pairs (script: pnpm eval:photos). The live figures (duplicate rate, time to a ranked issue, false closures, audit completeness, AI success and fallback) come from the audit log (script: pnpm kpi)."
                  : "নির্ভুলতা মাপা হবে ধানমন্ডির আসল ছবি আর আগে/পরে জোড়ার লেবেল করা সেটে (স্ক্রিপ্ট: pnpm eval:photos)। সরাসরি হিসাব (ডুপ্লিকেট হার, র‍্যাঙ্ক হওয়া পর্যন্ত সময়, ভুল বন্ধ, অডিট সম্পূর্ণতা, এআই সাফল্য ও বিকল্প) আসে অডিট লগ থেকে (স্ক্রিপ্ট: pnpm kpi)।"}
              </li>
              <li>
                {en
                  ? "Local models were compared with Groq on the explanation prompt's own rules (script: pnpm eval:local-models, 21 checks): Qwen 2.5 3B 19/21, Llama 3.2 3B 17/21, Gemma 2 13/21, Groq 21/21. These check the rules, not the quality of the Bangla."
                  : "লোকাল মডেলগুলোকে Groq-এর সঙ্গে ব্যাখ্যার প্রম্পটের নিজস্ব নিয়মে তুলনা করা হয়েছে (স্ক্রিপ্ট: pnpm eval:local-models, ২১টি যাচাই): Qwen 2.5 3B ১৯/২১, Llama 3.2 3B ১৭/২১, Gemma 2 ১৩/২১, Groq ২১/২১। এগুলো নিয়ম মানা যাচাই করে, বাংলার মান নয়।"}
              </li>
              <li>
                {en
                  ? "Until the field set is collected, no accuracy figure is claimed. Published figures are labelled as measured, and targets as targets."
                  : "মাঠের সেট সংগ্রহ না হওয়া পর্যন্ত কোনো নির্ভুলতার সংখ্যা দাবি করা হয় না। প্রকাশিত সংখ্যা মাপা বলে, আর লক্ষ্য লক্ষ্য বলেই চিহ্নিত।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "Bias, privacy and limits" : "পক্ষপাত, গোপনীয়তা ও সীমাবদ্ধতা",
          body: (
            <ul>
              <li>
                {en
                  ? "Reports come from people with smartphones, so busy areas are heard more: the report bonus is capped, and per-area figures show where problems wait longest."
                  : "রিপোর্ট আসে স্মার্টফোন থাকা মানুষের কাছ থেকে, তাই ব্যস্ত এলাকার কথা বেশি শোনা যায়: রিপোর্টের বোনাস সীমিত, আর এলাকাভিত্তিক হিসাব দেখায় কোথায় সমস্যা সবচেয়ে বেশি দিন পড়ে থাকে।"}
              </li>
              <li>
                {en
                  ? "Road and school data exist only for the Dhanmondi pilot area; elsewhere the score cannot use them."
                  : "রাস্তা ও স্কুলের তথ্য শুধু ধানমন্ডি পাইলট এলাকার জন্য আছে; অন্য জায়গায় স্কোর এগুলো ব্যবহার করতে পারে না।"}
              </li>
              <li>
                {en
                  ? `Original photos remain private; server-side face and licence-plate blurring (OpenCV YuNet MIT + open-image-models YOLOv9t-640 plate MIT) generates separate display copies and holds uncertain or flagged photos for officer review before public gallery display. GPS is accepted as reported; the form aims for ±${n(GPS_TARGET_ACCURACY_M)} m and lets the citizen place the pin by hand, which is recorded.`
                  : `মূল ছবি ব্যক্তিগত থাকে; সার্ভার-সাইড মুখ ও নম্বর-প্লেট ব্লারিং আলাদা প্রদর্শনী কপি তৈরি করে এবং অনিশ্চিত ছবি কর্মকর্তার পর্যালোচনায় রাখে। জিপিএস যেমন আসে তেমনই নেওয়া হয়; ফর্ম ±${n(GPS_TARGET_ACCURACY_M)} মিটার লক্ষ্য রাখে আর নাগরিককে নিজে পিন বসাতে দেয়, যা রেকর্ড থাকে।`}
              </li>
              <li>
                {en
                  ? "Prototype limits: no login (role switcher), free AI quotas, and model behaviour that can change when the provider updates the model."
                  : "প্রোটোটাইপের সীমা: লগইন নেই (ভূমিকা বদলের বোতাম), বিনামূল্যের এআই কোটা, আর প্রদানকারী মডেল হালনাগাদ করলে আচরণ বদলাতে পারে।"}
              </li>
            </ul>
          ),
        },
      ]}
    />
  );
}
