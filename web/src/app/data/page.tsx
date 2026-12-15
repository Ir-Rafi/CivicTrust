import { Suspense } from "react";
import { DocPage } from "@/components/doc-page";
import { ProjectDocNav } from "@/components/project-doc-nav";
import { PageSkeleton } from "@/components/skeletons";
import { getLang } from "@/lib/session";

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton cards={4} />}>
      <DataPage />
    </Suspense>
  );
}

async function DataPage() {
  const lang = await getLang();
  const en = lang === "en";
  return (
    <DocPage
      navigation={<ProjectDocNav current="/data" lang={lang} />}
      columns
      title={en ? "Data sources and lineage" : "তথ্যের উৎস ও ব্যবহার"}
      intro={
        en
          ? "The sources CivicTrust uses, where it stores reports, and what it shares with the public and external services."
          : "সিভিকট্রাস্ট কোন উৎস থেকে তথ্য নেয়, রিপোর্ট কোথায় রাখে এবং জনসাধারণ ও বাইরের সেবাকে কী তথ্য দেয়।"
      }
      sections={[
        {
          heading: en ? "Sources and licences" : "উৎস ও লাইসেন্স",
          body: (
            <ul>
              <li>
                <strong>OpenStreetMap</strong> —{" "}
                {en
                  ? "roads, schools, hospitals and clinics in the Dhanmondi pilot area (ODbL, attributed in the footer). Some mis-tagged places are filtered by name; officers can override the rest."
                  : "ধানমন্ডি পাইলট এলাকার রাস্তা, স্কুল, হাসপাতাল ও ক্লিনিক (ODbL, ফুটারে উল্লেখিত)। কিছু ভুল-ট্যাগ করা স্থান নাম দিয়ে বাদ দেওয়া হয়; বাকিগুলো কর্মকর্তা সংশোধন করতে পারেন।"}
              </li>
              <li>
                <strong>{en ? "Pilot repair policy" : "পাইলট মেরামত নীতিমালা"}</strong> —{" "}
                {en
                  ? "written by the team for the prototype; it is not official government policy."
                  : "প্রোটোটাইপের জন্য দলের লেখা; এটি সরকারি নীতি নয়।"}
              </li>
              <li>
                <strong>{en ? "Citizen and repair photos" : "নাগরিক ও মেরামতের ছবি"}</strong> —{" "}
                {en ? "taken in the app, with consent." : "অ্যাপে তোলা, সম্মতিসহ।"}
              </li>
              <li>
                <strong>{en ? "Ward boundaries" : "ওয়ার্ড সীমানা"}</strong> —{" "}
                {en
                  ? "The public portal uses OpenStreetMap area names while official ward boundaries are pending."
                  : "সরকারি ওয়ার্ড সীমানা পাওয়ার আগ পর্যন্ত জনসাধারণের পোর্টাল OpenStreetMap-এর এলাকার নাম ব্যবহার করে।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "Storage" : "সংরক্ষণ",
          body: (
            <ul>
              <li>
                {en
                  ? "The prototype uses Supabase Postgres with PostGIS and pgvector in Singapore. A Bangladesh-hosted database is planned for a city rollout."
                  : "প্রোটোটাইপ সিঙ্গাপুরে PostGIS ও pgvector-সহ Supabase Postgres ব্যবহার করে। শহরে চালুর জন্য বাংলাদেশে ডেটাবেস রাখার পরিকল্পনা আছে।"}
              </li>
              <li>
                {en
                  ? "Original photos stay in private storage. An officer can approve a separate blurred copy for public display through a short-lived signed link."
                  : "মূল ছবি সুরক্ষিত সংরক্ষণাগারে থাকে। কর্মকর্তা জনসাধারণের জন্য আলাদা ঝাপসা কপি অনুমোদন করতে পারেন, যা স্বল্পমেয়াদি স্বাক্ষরিত লিংকে দেখা যায়।"}
              </li>
              <li>
                {en
                  ? "The browser re-encodes photos before upload to remove EXIF metadata. The app records the report location separately for workflow checks."
                  : "আপলোডের আগে ব্রাউজার ছবি নতুন করে এনকোড করে EXIF মেটাডেটা মুছে দেয়। কাজের ধাপ যাচাইয়ের জন্য অ্যাপ রিপোর্টের অবস্থান আলাদাভাবে রাখে।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "External services" : "বাইরের সেবা",
          body: (
            <ul>
              <li>
                <strong>Google Gemini</strong> —{" "}
                {en ? "receives photos, called with storage disabled." : "ছবি পায়, স্টোরেজ বন্ধ রেখে ব্যবহার।"}
              </li>
              <li>
                <strong>OpenAI</strong> ({en ? "Groq and GLM as fallbacks" : "বিকল্প Groq ও GLM"}) —{" "}
                {en ? "receive text facts only (score components, place names), never photos." : "শুধু টেক্সট তথ্য পায় (স্কোরের উপাদান, স্থানের নাম), কখনো ছবি নয়।"}{" "}
                {en
                  ? "They also receive the officer's question and filtered results from the assistant's read-only tools. OpenAI is called with response storage disabled."
                  : "কর্মকর্তার প্রশ্ন এবং সহকারীর শুধু-পড়ার টুলের ফিল্টার করা ফলও এরা পায়। OpenAI-তে উত্তর সংরক্ষণ বন্ধ রাখা হয়।"}
              </li>
              <li>
                <strong>{en ? "Privacy service" : "গোপনীয়তা সেবা"}</strong> —{" "}
                {en
                  ? "When configured, the inference service receives images to blur faces and number plates before an officer reviews them for publication, and to detect road damage. It keeps no copies and cannot write to the database."
                  : "সেবা সেট করা থাকলে ছবি প্রকাশের জন্য কর্মকর্তার পর্যালোচনার আগে মুখ ও নম্বর প্লেট ঝাপসা করতে এবং রাস্তার ক্ষতি শনাক্ত করতে ইনফারেন্স সেবায় ছবি পাঠানো হয়। সেবাটি কোনো কপি রাখে না এবং ডেটাবেসে লিখতে পারে না।"}
              </li>
              <li>
                <strong>{en ? "Local model (Ollama, optional)" : "লোকাল মডেল (Ollama, ঐচ্ছিক)"}</strong> —{" "}
                {en
                  ? "where configured, a team machine runs the last explanation fallback. It receives the same text facts, never photos, through a Cloudflare Tunnel that needs a token."
                  : "যেখানে চালু আছে, দলের একটি মেশিন ব্যাখ্যার শেষ বিকল্প চালায়। এটিও একই টেক্সট তথ্য পায়, কখনো ছবি নয়, টোকেন-সুরক্ষিত Cloudflare Tunnel দিয়ে।"}
              </li>
              <li>
                <strong>{en ? "MCP clients" : "MCP ক্লায়েন্ট"}</strong> —{" "}
                {en
                  ? "AI assistants holding the MCP token can read issues, timelines, the pilot policy, scorecards and KPIs. They never receive coordinates, photos, names or comments, and cannot change anything."
                  : "MCP টোকেনধারী এআই সহকারী সমস্যা, টাইমলাইন, পাইলট নীতিমালা, স্কোরকার্ড আর KPI পড়তে পারে। তারা কখনো অবস্থান, ছবি, নাম বা মন্তব্য পায় না, আর কিছু বদলাতে পারে না।"}
              </li>
              <li>
                <strong>Open311</strong> —{" "}
                {en
                  ? "authorised city systems can read published requests in JSON or XML, with coarse locations and approved blurred photo links when available."
                  : "অনুমোদিত শহরের সফটওয়্যার JSON বা XML-এ প্রকাশিত রিপোর্ট পড়তে পারে। এতে আনুমানিক অবস্থান এবং থাকলে অনুমোদিত ঝাপসা ছবির লিংক থাকে।"}
              </li>
              <li>
                <strong>OpenStreetMap Nominatim</strong> —{" "}
                {en
                  ? "turns the report location into a road and area name on the report form. Our server sends it the coordinates rounded to about 10 m, nothing else; the citizen's browser never contacts it."
                  : "রিপোর্ট ফর্মে অবস্থানকে রাস্তা ও এলাকার নামে রূপ দেয়। আমাদের সার্ভার শুধু প্রায় ১০ মিটারে গোল করা স্থানাঙ্ক পাঠায়, আর কিছু নয়; নাগরিকের ব্রাউজার সরাসরি যোগাযোগ করে না।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "What the public sees" : "জনসাধারণ যা দেখে",
          body: (
            <ul>
              <li>{en ? "Each problem's type, road and nearest landmark, and whether it is reported, assigned or fixed, with a plain-language update log." : "প্রতিটি সমস্যার ধরন, রাস্তা ও কাছের পরিচিত জায়গা, আর সেটি রিপোর্ট, দায়িত্ব দেওয়া না মেরামত হয়েছে, সঙ্গে সহজ ভাষার আপডেট লগ।"}</li>
              <li>{en ? "Area-level counts, fix times and payment totals." : "এলাকাভিত্তিক সংখ্যা, মেরামতের সময় ও পরিশোধের মোট।"}</li>
              <li>{en ? "No reporter names, no exact pins." : "কোনো রিপোর্টকারীর নাম বা সঠিক অবস্থান নয়।"}</li>
              <li>
                {en ? "Exact locations are shown to officers and the assigned crew only." : "সঠিক অবস্থান শুধু কর্মকর্তা ও নিযুক্ত দল দেখেন।"}
              </li>
            </ul>
          ),
        },
      ]}
    />
  );
}
