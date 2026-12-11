import { Suspense } from "react";
import { DocPage, Flow } from "@/components/doc-page";
import { PageSkeleton } from "@/components/skeletons";
import type { Lang } from "@/lib/i18n";
import { getLang } from "@/lib/session";

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton cards={4} />}>
      <Architecture />
    </Suspense>
  );
}

const FLOW = {
  en: [
    { title: "Report", detail: "Camera photo, GPS and capture time from the citizen's phone." },
    { title: "Analyse", detail: "Gemini vision: issue type, visual severity, confidence, hazards." },
    { title: "Prioritise", detail: "Transparent 1–10 formula using OpenStreetMap roads, schools and hospitals." },
    { title: "Assign", detail: "Deadline from severity, with the policy clause found by RAG." },
    { title: "Verify", detail: "GPS ±15 m, fresh capture, and Gemini before/after comparison." },
    { title: "Publish", detail: "Payment gate, citizen confirmation, public scorecards." },
  ],
  bn: [
    { title: "রিপোর্ট", detail: "নাগরিকের ফোন থেকে ক্যামেরার ছবি, জিপিএস ও তোলার সময়।" },
    { title: "বিশ্লেষণ", detail: "জেমিনি ভিশন: সমস্যার ধরন, ছবিতে গুরুত্ব, নিশ্চয়তা, ঝুঁকি।" },
    { title: "অগ্রাধিকার", detail: "OpenStreetMap-এর রাস্তা, স্কুল ও হাসপাতাল দিয়ে স্বচ্ছ ১–১০ সূত্র।" },
    { title: "নিয়োগ", detail: "গুরুত্ব অনুযায়ী সময়সীমা, RAG দিয়ে খুঁজে পাওয়া নীতির ধারাসহ।" },
    { title: "যাচাই", detail: "জিপিএস ±১৫ মিটার, নতুন ছবি, এবং জেমিনি দিয়ে আগে/পরে তুলনা।" },
    { title: "প্রকাশ", detail: "পরিশোধের শর্ত, নাগরিকের নিশ্চিতকরণ, পাবলিক স্কোরকার্ড।" },
  ],
};

async function Architecture() {
  const lang = await getLang();
  const en = lang === "en";
  return (
    <DocPage
      eyebrow={en ? "System design" : "সিস্টেম ডিজাইন"}
      title={en ? "Architecture" : "আর্কিটেকচার"}
      intro={
        en
          ? "One core loop: Report → Analyse → Prioritise → Assign → Verify → Publish. AI reads each photo, spots duplicates and compares repair photos; urgency comes from a published formula, and a job closes only when the code's checks pass or an officer approves it. Officers can override every AI result, and every step is written to a hash-chained audit log."
          : "একটি মূল প্রবাহ: রিপোর্ট → বিশ্লেষণ → অগ্রাধিকার → নিয়োগ → যাচাই → প্রকাশ। এআই প্রতিটি ছবি পড়ে, ডুপ্লিকেট খোঁজে আর মেরামতের ছবি মেলায়; জরুরিতা আসে একটি প্রকাশিত সূত্র থেকে, আর কাজ বন্ধ হয় শুধু কোডের যাচাই পার হলে বা কর্মকর্তা অনুমোদন দিলে। কর্মকর্তা যেকোনো এআই ফল বদলাতে পারেন, এবং প্রতিটি ধাপ হ্যাশ-শৃঙ্খলিত অডিট লগে লেখা হয়।"
      }
      sections={[
        { heading: en ? "Pipeline" : "প্রবাহ", body: <Flow steps={FLOW[lang as Lang]} /> },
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
