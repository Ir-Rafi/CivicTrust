import { Suspense } from "react";
import { DocPage } from "@/components/doc-page";
import { ProjectDocNav } from "@/components/project-doc-nav";
import { RepairWorkflow } from "@/components/repair-workflow";
import { PageSkeleton } from "@/components/skeletons";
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
  return (
    <DocPage
      navigation={<ProjectDocNav current="/architecture" lang={lang} />}
      title={en ? "Architecture" : "সিস্টেমের কাঠামো"}
      intro={
        en
          ? "CivicTrust connects citizen reports, officer decisions and repair evidence. A hash-chained audit log records workflow changes."
          : "সিভিকট্রাস্ট নাগরিকের রিপোর্ট, কর্মকর্তার সিদ্ধান্ত ও মেরামতের প্রমাণ একসঙ্গে যুক্ত করে। কাজের প্রতিটি পরিবর্তন হ্যাশ-শৃঙ্খলিত অডিট লগে লেখা হয়।"
      }
      sections={[
        {
          heading: en ? "Issue-to-repair workflow" : "রিপোর্ট থেকে মেরামত",
          body: <RepairWorkflow lang={lang} />,
          fullWidth: true,
        },
        {
          heading: en ? "System data flow" : "সিস্টেমে তথ্যের প্রবাহ",
          body: (
            <a href="/diagrams/civictrust-data-flow.svg" className="system-data-flow">
              {/* The SVG scales directly and the link opens the original diagram. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/diagrams/civictrust-data-flow.svg"
                width={1360}
                height={900}
                loading="lazy"
                alt={en ? "Open full-size data flow diagram in English" : "পূর্ণ আকারে ইংরেজি ডেটা প্রবাহের ডায়াগ্রাম খুলুন"}
              />
            </a>
          ),
          fullWidth: true,
        },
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
                  : "জেমিনি রিপোর্টের ছবি বিশ্লেষণ করে, একই সমস্যার রিপোর্ট খোঁজে, মেরামত যাচাই করে এবং নীতিমালা খোঁজার জন্য এমবেডিং তৈরি করে। বাংলা ও ইংরেজি ব্যাখ্যার জন্য Groq ব্যবহার করা হয়। GLM ও ঐচ্ছিক Ollama মডেল বিকল্প হিসেবে আছে। কর্মকর্তার Mastra সহকারী Groq ব্যবহার করে এবং রেকর্ড পড়তে পারে।"}
              </li>
              <li>
                <strong>{en ? "Knowledge" : "জ্ঞানভান্ডার"}</strong> —{" "}
                {en ? "pgvector search over the pilot repair policy (RAG), cited on every work order." : "পাইলট মেরামত নীতিমালার উপর pgvector সার্চ (RAG), প্রতিটি কাজের আদেশে উল্লেখিত।"}
              </li>
              <li>
                <strong>{en ? "Data" : "ডেটা"}</strong> —{" "}
                {en ? "Supabase Postgres + PostGIS, private photo storage, append-only audit log." : "Supabase Postgres + PostGIS, ছবি গোপনে সংরক্ষণ এবং নতুন রেকর্ড যোগ করার জন্য অডিট লগ।"}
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
                  : "বিনামূল্যের সেবার সীমা সামলানো: অনুরোধগুলো কয়েকটি API কী-তে ঘুরে ঘুরে যায়, আর মূল ছবি বিশ্লেষণকারী মডেল ব্যস্ত থাকলে বিকল্প জেমিনি মডেল একের পর এক শুরু হয়; যে আগে উত্তর দেয় সেটিই নেওয়া হয়।"}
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
              <li>{en ? "The app validates structured vision results and assistant tool inputs and outputs." : "অ্যাপ ছবি বিশ্লেষণকারী মডেলের কাঠামোবদ্ধ ফল এবং সহকারীর টুলে দেওয়া ও পাওয়া তথ্য যাচাই করে।"}</li>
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
