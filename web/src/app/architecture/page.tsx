import { Camera, ScanSearch, ListOrdered, ClipboardList, ShieldCheck, Globe } from "lucide-react";
import { Suspense } from "react";
import { DocPage, Flow } from "@/components/doc-page";
import { PageSkeleton } from "@/components/skeletons";
import { num } from "@/lib/i18n";
import { REPAIR_MAX_DISTANCE_M } from "@/lib/geo";
import { getLang } from "@/lib/session";

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton cards={4} />}>
      <Architecture />
    </Suspense>
  );
}

async function Architecture() {
  const lang = await getLang();
  const en = lang === "en";
  const distance = num(REPAIR_MAX_DISTANCE_M, lang);
  const steps: Parameters<typeof Flow>[0]["steps"] = [
    {
      icon: Camera,
      tone: "blue",
      title: en ? "Report" : "রিপোর্ট",
      detail: en ? "Citizens submit a photo, location and capture time." : "নাগরিকেরা ছবি, অবস্থান ও ছবি তোলার সময় জমা দেন।",
    },
    {
      icon: ScanSearch,
      tone: "violet",
      title: en ? "Analyse" : "বিশ্লেষণ",
      detail: en ? "Gemini identifies the issue type, visible damage and hazards." : "জেমিনি সমস্যার ধরন, দৃশ্যমান ক্ষতি ও ঝুঁকি শনাক্ত করে।",
      branch: {
        title: en ? "Outside scope" : "আওতার বাইরে",
        detail: en ? "Reports unrelated to civic issues are rejected." : "নাগরিক সমস্যার সঙ্গে সম্পর্কহীন রিপোর্ট বাতিল হয়।",
      },
    },
    {
      icon: ListOrdered,
      tone: "amber",
      title: en ? "Prioritise" : "অগ্রাধিকার",
      detail: en ? "Road and facility data inform the 1–10 urgency score." : "রাস্তা ও আশপাশের স্থাপনার তথ্য থেকে জরুরিতার স্কোর ১–১০ নির্ধারণ হয়।",
      branch: {
        title: en ? "Duplicate report" : "একই সমস্যার রিপোর্ট",
        detail: en ? "The report is linked to the existing issue." : "রিপোর্টটি আগের সমস্যার সঙ্গে যুক্ত হয়।",
      },
    },
    {
      icon: ClipboardList,
      tone: "violet",
      title: en ? "Assign" : "দায়িত্ব দেওয়া",
      detail: en ? "An officer assigns a crew. The pilot policy sets the deadline by severity." : "কর্মকর্তা মেরামতের দায়িত্ব দেন। গুরুত্ব অনুযায়ী পাইলট নীতিমালা সময়সীমা ঠিক করে।",
    },
    {
      icon: ShieldCheck,
      tone: "green",
      title: en ? "Verify" : "যাচাই",
      detail: en ? `The app checks photo freshness, GPS within ${distance} m and before-and-after evidence.` : `অ্যাপ নতুন ছবি, ${distance} মিটারের মধ্যে অবস্থান এবং মেরামতের আগে-পরে তোলা ছবি যাচাই করে।`,
      branch: {
        title: en ? "Uncertain evidence" : "প্রমাণ অনিশ্চিত",
        detail: en ? "An officer reviews the repair before approval." : "অনুমোদনের আগে কর্মকর্তা মেরামত পর্যালোচনা করেন।",
      },
    },
    {
      icon: Globe,
      tone: "green",
      title: en ? "Publish" : "প্রকাশ",
      detail: en ? "Approval unlocks payment eligibility. The public tracker shows progress and contractor scorecards." : "অনুমোদনের পর পরিশোধের যোগ্যতা তৈরি হয়। পাবলিক ট্র্যাকারে অগ্রগতি ও ঠিকাদারের স্কোরকার্ড দেখা যায়।",
    },
  ];
  return (
    <DocPage
      eyebrow={en ? "System design" : "সিস্টেম ডিজাইন"}
      title={en ? "Architecture" : "আর্কিটেকচার"}
      intro={
        en
          ? "CivicTrust connects citizen reports, officer decisions and repair evidence. A hash-chained audit log records workflow changes."
          : "সিভিকট্রাস্ট নাগরিকের রিপোর্ট, কর্মকর্তার সিদ্ধান্ত ও মেরামতের প্রমাণ একসঙ্গে যুক্ত করে। কাজের প্রতিটি পরিবর্তন হ্যাশ-শৃঙ্খলিত অডিট লগে লেখা হয়।"
      }
      sections={[
        { heading: en ? "Issue-to-repair workflow" : "রিপোর্ট থেকে মেরামত", body: <Flow steps={steps} connected />, fullWidth: true },
        {
          heading: en ? "Layers" : "স্তর",
          body: (
            <ul>
              <li>
                <strong>UI</strong> — {en ? "Next.js 16 (App Router), mobile-first, Bangla by default." : "Next.js 16 (App Router), মোবাইল-প্রথম, ডিফল্ট ভাষা বাংলা।"}
              </li>
              <li>
                <strong>{en ? "App logic" : "অ্যাপ লজিক"}</strong> —{" "}
                {en ? "Next.js server actions validate submissions and enforce roles. Server routes provide read APIs and scheduled automation. Database credentials stay on the server." : "Next.js সার্ভার অ্যাকশন জমা দেওয়া তথ্য ও ব্যবহারকারীর ভূমিকা যাচাই করে। সার্ভার রুট থেকে তথ্য পড়া ও নির্ধারিত কাজ চালানো যায়। ডেটাবেসের গোপন কী সার্ভারেই থাকে।"}
              </li>
              <li>
                <strong>AI</strong> —{" "}
                {en
                  ? "Gemini for vision (report analysis, duplicate check, repair verification) and embeddings; Groq for Bangla/English explanations, with GLM and an optional local model (Ollama) as fallbacks. The Ask CivicTrust officer assistant is a Mastra agent on Groq that can only call read-only tools."
                  : "ভিশনের জন্য জেমিনি (রিপোর্ট বিশ্লেষণ, ডুপ্লিকেট যাচাই, মেরামত যাচাই) ও এমবেডিং; বাংলা/ইংরেজি ব্যাখ্যার জন্য Groq, বিকল্প হিসেবে GLM আর ঐচ্ছিক লোকাল মডেল (Ollama)। Ask CivicTrust কর্মকর্তার সহকারী Groq-এ চলা একটি Mastra এজেন্ট, যা শুধু-পড়ার টুল ডাকতে পারে।"}
              </li>
              <li>
                <strong>{en ? "Knowledge" : "জ্ঞানভান্ডার"}</strong> —{" "}
                {en ? "pgvector search over the pilot repair policy (RAG), cited on every work order." : "পাইলট মেরামত নীতিমালার উপর pgvector সার্চ (RAG), প্রতিটি কাজের আদেশে উল্লেখিত।"}
              </li>
              <li>
                <strong>{en ? "Data" : "ডেটা"}</strong> —{" "}
                {en ? "Supabase Postgres + PostGIS, private photo storage, append-only audit log." : "Supabase Postgres + PostGIS, ব্যক্তিগত ছবি স্টোরেজ, শুধু-যোগযোগ্য অডিট লগ।"}
              </li>
              <li>
                <strong>{en ? "Integrations" : "সংযোগ"}</strong> —{" "}
                {en
                  ? "Read-only MCP for assistants and Open311 in JSON and XML for city systems. Vercel Cron or n8n can run the daily overdue-repair check."
                  : "এআই সহকারীর জন্য শুধু-পড়ার MCP এবং শহরের সফটওয়্যারের জন্য JSON ও XML-এ Open311। Vercel Cron বা n8n দৈনিক মেরামতের সময়সীমা যাচাই চালাতে পারে।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "Model selection" : "মডেল নির্বাচন",
          body: (
            <ul>
              <li>
                {en
                  ? "Gemini: strong vision on day one with no training data; called with storage disabled."
                  : "জেমিনি: প্রশিক্ষণ ডেটা ছাড়াই প্রথম দিন থেকে ভালো ভিশন; স্টোরেজ বন্ধ রেখে ব্যবহার।"}
              </li>
              <li>{en ? "Groq: fast text generation for explanations and the officer assistant." : "Groq: ব্যাখ্যা আর কর্মকর্তার সহকারীর জন্য দ্রুত টেক্সট তৈরি।"}</li>
              <li>
                {en
                  ? "Free-tier resilience: requests rotate over a pool of API keys, and if the main vision model is busy, backup Gemini models start one after another; the first answer wins."
                  : "ফ্রি-টিয়ারে টিকে থাকা: অনুরোধগুলো কয়েকটি API কী-তে ঘুরে ঘুরে যায়, আর মূল ভিশন মডেল ব্যস্ত থাকলে বিকল্প জেমিনি মডেল একের পর এক শুরু হয়; যে আগে উত্তর দেয় সেটিই নেওয়া হয়।"}
              </li>
              <li>
                {en
                  ? "An optional ONNX service generates privacy-blurred copies. The YOLOX road-damage pipeline is implemented and model training and evaluation are pending."
                  : "ঐচ্ছিক ONNX সেবা মুখ ও নম্বর প্লেট ঝাপসা করে আলাদা কপি তৈরি করে। রাস্তার ক্ষতি শনাক্তের YOLOX ব্যবস্থা তৈরি হয়েছে। মডেলের প্রশিক্ষণ ও মূল্যায়ন বাকি।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "Prompt and context engineering" : "প্রম্পট ও কনটেক্সট",
          body: (
            <ul>
              <li>{en ? "The app validates structured vision results and assistant tool inputs and outputs." : "অ্যাপ ভিশন মডেলের কাঠামোবদ্ধ ফল এবং সহকারীর টুলে দেওয়া ও পাওয়া তথ্য যাচাই করে।"}</li>
              <li>
                {en
                  ? "Explanations are written only from computed facts (score components, nearby places), not free guesses."
                  : "ব্যাখ্যা শুধু হিসাব করা তথ্য (স্কোরের উপাদান, কাছের স্থান) থেকে লেখা হয়, অনুমান থেকে নয়।"}
              </li>
              <li>
                {en
                  ? "Refusal path: photos that are not a civic problem are rejected and not stored. Low-confidence repairs go to an officer."
                  : "প্রত্যাখ্যানের পথ: নাগরিক সমস্যা নয় এমন ছবি বাতিল হয় ও সংরক্ষিত হয় না। কম নিশ্চয়তার মেরামত কর্মকর্তার কাছে যায়।"}
              </li>
            </ul>
          ),
        },
      ]}
    />
  );
}
