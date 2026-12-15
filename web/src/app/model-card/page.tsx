import { connection } from "next/server";
import { Suspense } from "react";
import { PageHead } from "@/components/section-tabs";
import { ProjectDocNav } from "@/components/project-doc-nav";
import { PageSkeleton } from "@/components/skeletons";
import { modelNames, privacyConfigured, roadDamageConfig } from "@/lib/env";
import { DUPLICATE_RADIUS_M, GPS_TARGET_ACCURACY_M, MAX_PHOTO_AGE_MINUTES, NEARBY_FACILITY_M, REPAIR_MAX_DISTANCE_M } from "@/lib/geo";
import { num, type Lang } from "@/lib/i18n";
import { REPAIR_CONFIDENCE } from "@/lib/repair-verdict";
import { AUTO_VERIFY_CONFIDENCE, MERGE_CONFIDENCE } from "@/lib/reports";
import { YOLOX_AFTER_RESIDUAL_CONF, YOLOX_BEFORE_MIN_CONF } from "@/lib/road-damage-rules";
import { REPORT_BONUS_CAP } from "@/lib/severity";
import { getLang } from "@/lib/session";

import evidence from "../../../data/docs/yolox-v4/evidence.json";
import v2Test from "../../../data/docs/yolox-v2/test.json";

// Live configuration and the fixed Kaggle benchmark are displayed separately.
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

  const test = evidence.test;
  const ap = (score: number) => num(100 * score, lang, 2) + "%";

  const sections = {
    detector: {
      heading: en ? "Issue detector (photo analysis)" : "সমস্যা শনাক্তকারী (ছবি বিশ্লেষণ)",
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
              : "নাগরিকের একটি ছবি → এটি নাগরিক সমস্যা কিনা, ধরন (গর্ত, ফাটল, ময়লা, খোলা ড্রেন, জলাবদ্ধতা, অন্যান্য), ছবিতে সমস্যার তীব্রতা (সামান্য, মাঝারি, গুরুতর), নিশ্চয়তা, দৃশ্যমান ঝুঁকি, আর মুখ বা নম্বর প্লেট পড়া যায় কিনা।"}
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
    severity: {
      heading: en ? "Severity score" : "জরুরির মাত্রা",
      body: (
        <ul>
          <li>
            {en
              ? "Not a machine-learning model: a published formula, so every point can be checked. Inputs: the photo's visual severity, the road type, distance to the nearest school or hospital"
              : "এটি মেশিন-লার্নিং মডেল নয়: একটি প্রকাশিত সূত্র, যাতে প্রতিটি পয়েন্ট যাচাই করা যায়। ইনপুট: ছবিতে সমস্যার তীব্রতা, রাস্তার ধরন, কাছের স্কুল বা হাসপাতালের দূরত্ব"}{" "}
            ({en ? "up to" : "সর্বোচ্চ"} {n(NEARBY_FACILITY_M)} {en ? "m" : "মিটার"}),{" "}
            {en ? "number of reports and days open." : "রিপোর্টের সংখ্যা আর কত দিন খোলা।"}
          </li>
          <li>
            {en
              ? `Extra reports add at most +${n(REPORT_BONUS_CAP)} point, which limits how much report volume affects priority.`
              : `অতিরিক্ত রিপোর্ট সর্বোচ্চ +${n(REPORT_BONUS_CAP)} পয়েন্ট যোগ করে, যাতে বেশি রিপোর্টের প্রভাব সীমিত থাকে।`}
          </li>
          <li>
            {en
              ? "The deadline follows from the score under the pilot policy; officers can override the score with a reason."
              : "পাইলট নীতিমালা অনুযায়ী স্কোর থেকে সময়সীমা ঠিক হয়; কর্মকর্তা কারণসহ স্কোর বদলাতে পারেন।"}
          </li>
        </ul>
      ),
    },
    duplicates: {
      heading: en ? "Duplicate filter" : "ডুপ্লিকেট ফিল্টার",
      body: (
        <ul>
          <li>
            {en
              ? `Open issues of the same type within ${n(DUPLICATE_RADIUS_M)} m are compared with the new photo by Gemini; at ${pct(MERGE_CONFIDENCE, lang)} confidence that it is the same problem, the report is added to that issue.`
              : `একই ধরনের ${n(DUPLICATE_RADIUS_M)} মিটারের মধ্যের অমীমাংসিত সমস্যার সঙ্গে জেমিনি নতুন ছবি তুলনা করে; একই সমস্যা বলে ${pct(MERGE_CONFIDENCE, lang)} নিশ্চয়তা হলে রিপোর্টটি সেই সমস্যায় যোগ হয়।`}
          </li>
          <li>
            {en
              ? "Can go wrong: two different potholes close together, or the same one from a very different angle. If the comparison fails, the report is filed as a new issue rather than lost."
              : "ভুল হতে পারে: কাছাকাছি দুটি আলাদা গর্ত, বা একই গর্ত খুব আলাদা কোণ থেকে। তুলনা ব্যর্থ হলে রিপোর্ট হারায় না, নতুন সমস্যা হিসেবে জমা হয়।"}
          </li>
        </ul>
      ),
    },
    verifier: {
      heading: en ? "Repair verifier" : "মেরামত যাচাইকারী",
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
              ? "Can go wrong: a similar-looking spot, a partial or cosmetic repair, a staged photo. The phone reports its own location, which a determined person can fake; the original reporter can dispute a fixed issue. A dispute reopens an eligible repair for review and withholds any unreleased payment."
              : "ভুল হতে পারে: দেখতে একই রকম অন্য জায়গা, আংশিক বা লোক দেখানো মেরামত, সাজানো ছবি। ফোন নিজের অবস্থান জানায়, যা কেউ চাইলে জাল করতে পারে; মূল রিপোর্টকারী মেরামত হওয়া সমস্যায় আপত্তি জানাতে পারেন। যোগ্য মেরামত পুনরায় পর্যালোচনায় যায় এবং ছাড় না হওয়া অর্থ আটকে থাকে।"}
          </li>
        </ul>
      ),
    },
    citations: {
      heading: en ? "Explanations and policy citations" : "ব্যাখ্যা ও নীতিমালার উদ্ধৃতি",
      body: (
        <ul>
          <li>
            {en ? `One-line Bangla and English reason for each score: ${m.textProvider} ` : `প্রতিটি স্কোরের এক লাইনের বাংলা ও ইংরেজি কারণ: ${m.textProvider} `}
            <code>{m.text}</code>
            {en ? ", with fallback " : ", বিকল্প "}
            <code>{m.textFallback}</code>
            {en
              ? ". Adding an OpenAI key enables gpt-6-luna first, with reasoning disabled, a 300-token output cap and a four-second explanation timeout. Groq, GLM and optional Ollama remain available as fallbacks. Text providers receive only computed facts, never photos. These explanations do not make workflow decisions."
              : "। কী সেট করা থাকলে OpenAI-এর gpt-6-luna আগে ব্যবহার হয়। তখন রিজনিং বন্ধ থাকে, উত্তর সর্বোচ্চ ৩০০ টোকেন এবং সময়সীমা চার সেকেন্ড। Groq ও GLM বিকল্প হিসেবে থাকে। এরা শুধু হিসাব করা তথ্য পায়, কখনো ছবি নয়। ব্যাখ্যা কোনো কাজের সিদ্ধান্ত বদলায় না।"}
          </li>
          <li>
            {en
              ? "Where an Ollama server is configured, an open-weight model running on that machine is the last fallback (default Qwen 2.5 3B, the best of five local models we compared), so a local model can produce explanations when the hosted providers are unavailable. Its Bangla is weaker than Groq's, and a Bangla line with letters from other scripts is discarded. On this server: "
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
    assistant: {
      heading: en ? "Officer assistant (Ask CivicTrust)" : "কর্মকর্তার সহকারী (Ask CivicTrust)",
      body: (
        <ul>
          <li>
            {en ? `The Mastra assistant uses ${m.textProvider} ` : `Mastra সহকারী ${m.textProvider} `}
            <code>{m.text}</code>
            {en
              ? " to answer officers' questions by choosing and combining 8 read-only tools: issues, timelines, policy search, contractor scorecards, KPIs, audit check, overdue repairs and the accountability graph (Graph RAG: who did which job, where, payment status and review flags). The same privacy filters as the MCP server apply."
              : "-এ চলে; কর্মকর্তার প্রশ্নের উত্তর দিতে ৮টি শুধু-পড়ার টুল বেছে নেয় আর মেলায়: সমস্যা, ইতিহাস, নীতিমালা খোঁজা, ঠিকাদারদের কাজের হিসাব, KPI, অডিট যাচাই, সময় পেরোনো মেরামত আর জবাবদিহি গ্রাফ (Graph RAG: কোন কাজ কে করেছে, কোথায়, পেমেন্টের অবস্থা আর পর্যালোচনার ফ্ল্যাগ)। MCP সার্ভারের মতো একই গোপনীয়তা-ফিল্টার প্রযোজ্য।"}
          </li>
          <li>
            {en
              ? "With OpenAI configured, reasoning and response storage are disabled. Each model step has a 600-token output cap, with at most six steps and 12 seconds for the paid attempt. Failed OpenAI requests fall back to Groq without automatic paid retries."
              : "OpenAI সেট করা থাকলে রিজনিং ও উত্তর সংরক্ষণ বন্ধ থাকে। প্রতি ধাপের উত্তর সর্বোচ্চ ৬০০ টোকেন, মোট ছয় ধাপ এবং OpenAI-এর জন্য ১২ সেকেন্ড সময় থাকে। OpenAI ব্যর্থ হলে বারবার পেইড অনুরোধ না পাঠিয়ে Groq ব্যবহার হয়।"}
          </li>
          <li>
            {en
              ? "It cannot change anything: assigning, approving and paying stay with the officer. Answers must cite real issue and work-order IDs; made-up labels are removed. At most 6 model steps and 45 seconds per question. Each question and the tools used are recorded in the audit log."
              : "এটি কিছু বদলাতে পারে না: কাজ দেওয়া, অনুমোদন আর পরিশোধ কর্মকর্তার হাতেই। উত্তরে আসল সমস্যা ও কাজের আদেশের আইডি থাকতে হয়; বানানো লেবেল বাদ দেওয়া হয়। প্রতি প্রশ্নে সর্বোচ্চ ৬টি ধাপ আর ৪৫ সেকেন্ড। প্রতিটি প্রশ্ন আর ব্যবহৃত টুল অডিট লগে লেখা হয়।"}
          </li>
        </ul>
      ),
    },
    yolox: {
      heading: en ? "YOLOX road-damage detection — v1 and v2" : "YOLOX দিয়ে রাস্তার ক্ষতি শনাক্তকরণ — v1 ও v2",
      body: (
        <ul>
          <li>
            <strong>{en ? "Deployed model: YOLOX-S v2." : "অ্যাপে চালু মডেল: YOLOX-S v2।"}</strong>{" "}
            {en
              ? `After 40 training epochs on Kaggle, the exported ONNX model scored ${ap(v2Test.map50)} mAP@0.5 on all ${n(v2Test.images_evaluated)} held-out RDD2022 test images, with none missing. Crack AP@0.5 was ${ap(v2Test.per_class.road_crack.ap50)} and pothole AP@0.5 was ${ap(v2Test.per_class.pothole.ap50)}. ONNX parity passed. It has run in shadow mode since 15 December 2026, replacing YOLOX-Nano v1. Dhaka validation is still pending.`
              : `ক্যাগলে ৪০ ইপক প্রশিক্ষণের পর ONNX মডেলটি পরীক্ষার জন্য আলাদা রাখা RDD2022-এর সব ${n(v2Test.images_evaluated)}টি ছবিতে ${ap(v2Test.map50)} mAP@0.5 পেয়েছে। কোনো ছবি বাদ পড়েনি। ফাটলের AP@0.5 ছিল ${ap(v2Test.per_class.road_crack.ap50)} এবং গর্তের AP@0.5 ছিল ${ap(v2Test.per_class.pothole.ap50)}। ONNX ও PyTorch-এর ফল মিলেছে। ১৫ ডিসেম্বর ২০২৬ থেকে YOLOX-Nano v1-এর বদলে এটি শ্যাডো মোডে চলছে। ঢাকার ছবিতে যাচাই এখনো বাকি।`}
            {" "}<a className="text-link" href="https://www.kaggle.com/code/swarlok/civictrust-yolox-s-v2-evaluation">{en ? "Kaggle v2 evaluation (private)" : "ক্যাগলে v2 পরীক্ষার ফল (ব্যক্তিগত)"}</a>
          </li>
          <li>
            <strong>{en ? "Earlier v1 training and validation." : "আগের v1-এর প্রশিক্ষণ ও যাচাই।"}</strong>{" "}
            {en
              ? `Kaggle version 3 trained YOLOX-Nano for ${n(evidence.completed_epochs)} epochs on a Tesla T4 using 26,835 RDD2022 images. We selected the checkpoint using 5,680 validation images. Version 4 checked the original ONNX model and a fresh export against PyTorch on CPU. Both passed.`
              : `ক্যাগলের ৩য় সংস্করণে Tesla T4 জিপিইউতে RDD2022-এর ২৬,৮৩৫টি ছবি দিয়ে YOLOX-Nano মডেলকে ${n(evidence.completed_epochs)} ইপক প্রশিক্ষণ দেওয়া হয়েছে। আরও ৫,৬৮০টি ছবির ফল দেখে মডেল বেছে নেওয়া হয়েছে। ৪র্থ সংস্করণে সিপিইউতে আগের ও নতুন দুইটি ONNX মডেলের ফল PyTorch-এর সঙ্গে মিলিয়ে দেখা হয়েছে। দুটিই পরীক্ষায় পাস করেছে।`}
          </li>
          <li>
            <strong>{en ? "v1 test results on RDD2022." : "RDD2022-এ v1-এর পরীক্ষার ফলাফল।"}</strong>{" "}
            {en
              ? `On ${n(test.images_evaluated)} held-out images, the model scored ${ap(test.map50)} mAP@0.5 overall. AP@0.5 was ${ap(test.per_class.road_crack.ap50)} for cracks and ${ap(test.per_class.pothole.ap50)} for potholes. All images came from outside Bangladesh. Validation on Dhaka photos is still pending.`
              : `পরীক্ষার জন্য আলাদা রাখা ${n(test.images_evaluated)}টি ছবিতে মডেলের গড় স্কোর (mAP@0.5) ছিল ${ap(test.map50)}। রাস্তার ফাটলের ক্ষেত্রে AP@0.5 ছিল ${ap(test.per_class.road_crack.ap50)} এবং গর্তের ক্ষেত্রে ${ap(test.per_class.pothole.ap50)}। সব ছবিই বাংলাদেশের বাইরের। ঢাকার ছবিতে যাচাই বাকি।`}
          </li>
          <li>
            <a className="text-link" href="/evidence/yolox-v4/training_and_evaluation.png">{en ? "v1 training and test chart" : "v1-এর প্রশিক্ষণ ও পরীক্ষার চার্ট"}</a>
            {" · "}
            <a className="text-link" href="/evidence/yolox-v4/training_history.csv" download>{en ? "Epoch history (CSV)" : "প্রতি ইপকের ফল (CSV)"}</a>
            {" · "}
            <a className="text-link" href="https://www.kaggle.com/code/abdullah790/civictrust-yolox-nano-rdd2022">{en ? "Kaggle v1 notebook (private)" : "ক্যাগল v1 নোটবুক (অনুমতি প্রয়োজন)"}</a>
          </li>
          <li>
            <strong>{en ? "Scope, mapping & licences" : "পরিধি, ম্যাপিং ও লাইসেন্স"}:</strong>{" "}
            {en
              ? "The external service has no database write access. YOLOX (Apache-2.0) groups D00, D10 and D20 as road cracks and D40 as potholes. Gemini handles other issue types. The weights remain private. "
              : "বাইরের সেবা ডেটাবেসে লিখতে পারে না। YOLOX (Apache-2.0) মডেলে D00, D10 ও D20 রাস্তার ফাটল এবং D40 গর্ত বোঝায়। অন্য ধরনের সমস্যা জেমিনি দেখে। প্রশিক্ষিত মডেলটি সবার জন্য উন্মুক্ত নয়। "}
            <a className="text-link" href="https://doi.org/10.6084/m9.figshare.21431547.v1">RDD2022 (Arya et al.)</a>
            {" · "}
            <a className="text-link" href="https://github.com/sekilab/RoadDamageDetector#license">{en ? "Image licence" : "ছবির লাইসেন্স"}</a>{" "}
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
    evaluation: {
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
    privacy: {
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
              ? `Original photos remain private. When configured, the privacy service uses OpenCV YuNet and the YOLOv9t-640 plate model (both MIT) to create separate blurred copies. Public display requires officer approval. GPS is accepted as reported; the form aims for ±${n(GPS_TARGET_ACCURACY_M)} m and lets the citizen place the pin by hand, which is recorded.`
              : `মূল ছবি ব্যক্তিগত থাকে। সেবাটি সেট করা থাকলে OpenCV YuNet ও YOLOv9t-640 (দুটিই MIT) দিয়ে মুখ ও নম্বর প্লেট ঝাপসা করে আলাদা কপি তৈরি হয়। প্রকাশের আগে কর্মকর্তার অনুমোদন লাগে। জিপিএস যেমন আসে তেমনই নেওয়া হয়; ফর্ম ±${n(GPS_TARGET_ACCURACY_M)} মিটার লক্ষ্য রাখে আর নাগরিককে নিজে পিন বসাতে দেয়, যা রেকর্ড থাকে।`}
          </li>
          <li>
            {en
              ? "A review of 23 public Dhaka photos found two readable motorcycle plates after blurring. An additional scan of overlapping areas obscured both on retest. The review also found a traffic signal blurred by mistake. Officers still need to inspect every image."
              : "উন্মুক্ত উৎস থেকে সংগ্রহ করা ঢাকার ২৩টি ছবি পরীক্ষা করে দেখা যায়, ঝাপসা করার পরও দুটি মোটরসাইকেলের নম্বর প্লেট পড়া যাচ্ছিল। ছবির বিভিন্ন অংশ আলাদা করে আবার পরীক্ষা করায় দুটি প্লেটই ঝাপসা হয়েছে। তবে একটি ট্রাফিক সিগন্যালও ভুল করে ঝাপসা হয়েছে। তাই প্রকাশের আগে কর্মকর্তাকে প্রতিটি ছবি দেখতে হবে।"}
          </li>
          <li>
            {en
              ? "AI provider quotas can affect availability, and provider updates can change model behaviour."
              : "এআই সেবার কোটা ব্যবহারের সুযোগ সীমিত করতে পারে। সেবাদাতা মডেল হালনাগাদ করলে ফলও বদলাতে পারে।"}
          </li>
        </ul>
      ),
    },
  };
  const groups = [
    { id: "triage", title: en ? "Report triage" : "রিপোর্ট যাচাই ও অগ্রাধিকার", sections: [sections.detector, sections.duplicates, sections.severity] },
    { id: "repair", title: en ? "Repair verification" : "মেরামত যাচাই", sections: [sections.verifier, sections.yolox] },
    { id: "explanations", title: en ? "Explanations and assistant" : "ব্যাখ্যা ও সহকারী", sections: [sections.citations, sections.assistant] },
    { id: "evaluation", title: en ? "Evaluation and safeguards" : "মূল্যায়ন ও সুরক্ষা", sections: [sections.evaluation, sections.privacy] },
  ];
  const overview = [
    { label: en ? "Photo assessment" : "ছবি মূল্যায়ন", value: m.vision, detail: en ? "Gemini vision model" : "জেমিনির ছবি বিশ্লেষণকারী মডেল" },
    { label: en ? "YOLOX road damage" : "YOLOX রাস্তার ক্ষতি", value: en ? "Trained on RDD2022" : "RDD2022 দিয়ে প্রশিক্ষিত", detail: en ? `Configured mode: ${rd.mode}` : `সেট করা মোড: ${rd.mode}` },
    { label: en ? "Photo blurring" : "ছবি ঝাপসা করা", value: privacyConfigured() ? (en ? "Configured" : "সেট করা আছে") : (en ? "Unconfigured" : "সেট করা নেই"), detail: en ? "Faces and number plates" : "মুখ ও নম্বর প্লেট" },
  ];

  return (
    <>
      <ProjectDocNav current="/model-card" lang={lang} />
      <PageHead
        title={en ? "Model card" : "মডেল কার্ড"}
        intro={en
          ? "How CivicTrust assesses reports and repairs, which models it uses, and where officer review is required."
          : "সিভিকট্রাস্ট কীভাবে রিপোর্ট ও মেরামত যাচাই করে, কোন মডেল ব্যবহার করে এবং কখন কর্মকর্তার পর্যালোচনা প্রয়োজন।"}
      />
      <dl className="model-card-overview">
        {overview.map(({ label, value, detail }) => (
          <div key={label} className="model-card-summary">
            <dt>{label}</dt>
            <dd className="model-card-value">{value}</dd>
            <dd>{detail}</dd>
          </div>
        ))}
      </dl>

      <nav className="model-card-contents" aria-label={en ? "Model card sections" : "মডেল কার্ডের অংশ"}>
        {groups.map(({ id, title }) => <a className="text-link" href={`#${id}`} key={id}>{title}</a>)}
      </nav>

      <div className="model-card-groups">
        {groups.map(({ id, title, sections }) => (
          <section id={id} key={id} className="card model-card-group">
            <h2>{title}</h2>
            <div className="model-card-details">
              {sections.map(({ heading, body }) => (
                <div className="prose-doc model-card-detail" key={heading}>
                  <h3>{heading}</h3>
                  {body}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
