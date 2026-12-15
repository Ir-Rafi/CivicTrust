import { Suspense } from "react";
import { DocPage } from "@/components/doc-page";
import { ProjectDocNav } from "@/components/project-doc-nav";
import { PageSkeleton } from "@/components/skeletons";
import { getLang } from "@/lib/session";

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton cards={4} />}>
      <SecurityPage />
    </Suspense>
  );
}

async function SecurityPage() {
  const lang = await getLang();
  const en = lang === "en";
  return (
    <DocPage
      navigation={<ProjectDocNav current="/security" lang={lang} />}
      columns
      title={en ? "Security and responsible AI" : "নিরাপত্তা ও দায়িত্বশীল এআই"}
      intro={
        en
          ? "How CivicTrust controls access, protects original photos and records decisions about repairs and payment eligibility."
          : "সিভিকট্রাস্ট কীভাবে প্রবেশাধিকার নিয়ন্ত্রণ করে, মূল ছবি সুরক্ষিত রাখে এবং মেরামত ও পরিশোধের যোগ্যতার সিদ্ধান্ত রেকর্ড করে।"
      }
      sections={[
        {
          heading: en ? "Access" : "প্রবেশাধিকার",
          body: (
            <ul>
              <li>
                {en
                  ? "The public tracker is open to everyone. Citizens sign in with Google. Staff use an active CivicTrust account, and the server verifies their role and organisation for protected actions."
                  : "সমস্যার অগ্রগতি পাতা সবার জন্য খোলা। নাগরিকেরা Google দিয়ে সাইন ইন করেন। কর্মীরা সক্রিয় সিভিকট্রাস্ট অ্যাকাউন্ট ব্যবহার করেন, আর সুরক্ষিত কাজের জন্য সার্ভার তাঁদের ভূমিকা ও প্রতিষ্ঠান যাচাই করে।"}
              </li>
              <li>
                {en
                  ? "The database is closed to the browser: row-level security on every table, server-only access with a secret key."
                  : "ডেটাবেস ব্রাউজারের জন্য বন্ধ: প্রতিটি টেবিলে রো-লেভেল সিকিউরিটি, গোপন কী দিয়ে শুধু সার্ভার থেকে প্রবেশ।"}
              </li>
              <li>
                {en
                  ? "MCP, Open311 and overdue automation each require a separate bearer token. The optional local-model gateway also requires a token."
                  : "MCP, Open311 ও সময়সীমা যাচাইয়ের জন্য আলাদা বেয়ারার টোকেন লাগে। ঐচ্ছিক লোকাল মডেলের গেটওয়েতেও টোকেন লাগে।"}
              </li>
              <li>{en ? "Session cookies are HTTP-only and use Secure in production. The app sends browser headers that block framing." : "সেশনের কুকি HTTP-only এবং প্রোডাকশনে Secure। ব্রাউজার হেডার অন্য সাইটের ফ্রেমে অ্যাপ দেখানো বন্ধ করে।"}</li>
              <li>
                {en
                  ? "Page visits are counted with Vercel Web Analytics, without cookies. Only the page path is sent: search filters and other address details are removed first."
                  : "পাতা কতবার দেখা হয়েছে তা Vercel Web Analytics দিয়ে গোনা হয়, কোনো কুকি ছাড়াই। শুধু পাতার ঠিকানা পাঠানো হয়; ফিল্টার ও ঠিকানার বাকি অংশ আগেই বাদ দেওয়া হয়।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "Human oversight" : "মানুষের তত্ত্বাবধান",
          body: (
            <ul>
              <li>
                {en
                  ? "Officers can correct the AI's type, visual severity or score; a written reason is required."
                  : "কর্মকর্তা এআই-এর ধরন, ছবিতে সমস্যার তীব্রতা বা স্কোর সংশোধন করতে পারেন; লিখিত কারণ বাধ্যতামূলক।"}
              </li>
              <li>
                {en
                  ? "Uncertain repair evidence goes to an officer. Civic reports below the automatic verification threshold stay marked as reported."
                  : "মেরামতের প্রমাণ নিয়ে সন্দেহ থাকলে কর্মকর্তা পর্যালোচনা করেন। স্বয়ংক্রিয় যাচাইয়ের সীমার নিচে থাকা নাগরিক সমস্যাগুলো রিপোর্ট অবস্থায় থাকে।"}
              </li>
              <li>
                {en
                  ? "The original reporter can dispute a fixed issue. If payment has yet to be released, the dispute reopens the work order and withholds payment."
                  : "মূল রিপোর্টকারী মেরামত হওয়া সমস্যায় আপত্তি জানাতে পারেন। অর্থ ছাড়ের আগে আপত্তি জানানো হলে কাজটি আবার পর্যালোচনায় যায় ও অর্থ আটকে থাকে।"}
              </li>
              <li>
                {en
                  ? "The Ask CivicTrust assistant can only read: assigning work, approving repairs and releasing payment stay with officers. Every question and the tools it used are logged."
                  : "Ask CivicTrust সহকারী শুধু পড়তে পারে: কাজ দেওয়া, মেরামত অনুমোদন আর পরিশোধ ছাড় কর্মকর্তার হাতেই থাকে। প্রতিটি প্রশ্ন আর ব্যবহৃত টুল লগে লেখা হয়।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "Tamper-evident audit log" : "পরিবর্তন-ধরা অডিট লগ",
          body: (
            <ul>
              <li>
                {en
                  ? "Reports, AI decisions, overrides, assignments, repair verdicts, disputes, payments, missed repair deadlines and assistant questions are appended to a SHA-256 hash chain."
                  : "রিপোর্ট, এআই সিদ্ধান্ত, সংশোধন, কাজের দায়িত্ব বণ্টন, মেরামতের রায়, আপত্তি, পরিশোধ, পেরিয়ে যাওয়া মেরামতের সময়সীমা আর সহকারীর প্রশ্ন একটি SHA-256 হ্যাশের শৃঙ্খলে যুক্ত হয়।"}
              </li>
              <li>
                {en
                  ? "The audit table blocks updates, deletion and truncation. The Audit page shows a briefly cached verification result and offers a fresh check."
                  : "অডিট টেবিলে রেকর্ড পরিবর্তন, মোছা বা টেবিল খালি করা যায় না। অডিট পাতায় স্বল্প সময়ের জন্য সংরক্ষিত যাচাইয়ের ফল দেখা যায় এবং নতুন করে যাচাই করা যায়।"}
              </li>
              <li>
                {en ? "Payment can be released only after a verified repair; a database trigger enforces it." : "শুধু যাচাইকৃত মেরামতের পরেই অর্থ ছাড় করা যায়; ডেটাবেস ট্রিগার এটি নিশ্চিত করে।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "Fairness and privacy" : "ন্যায্যতা ও গোপনীয়তা",
          body: (
            <ul>
              <li>
                {en
                  ? "The citizen-report bonus is capped at +1 to limit the effect of report volume on priority."
                  : "রিপোর্টের সংখ্যা যেন অগ্রাধিকার অতিরিক্ত প্রভাবিত না করে, তাই জরুরির স্কোরে রিপোর্টের বোনাস সর্বোচ্চ +১।"}
              </li>
              <li>
                {en
                  ? "Every score shows its components, so anyone can check the arithmetic."
                  : "প্রতিটি স্কোর তার উপাদান দেখায়, যাতে যে কেউ হিসাব মিলিয়ে দেখতে পারেন।"}
              </li>
              <li>
                {en
                  ? "When configured, the privacy service creates separate copies with faces and number plates blurred. Public pages show only copies that pass privacy checks and receive officer approval."
                  : "গোপনীয়তা সেবা চালু থাকলে মুখ ও নম্বর প্লেট ঝাপসা করে আলাদা কপি তৈরি হয়। গোপনীয়তার যাচাই ও কর্মকর্তার অনুমোদনের পরেই সেই কপি সবার জন্য উন্মুক্ত পাতায় দেখা যায়।"}
              </li>
            </ul>
          ),
        },
        {
          heading: en ? "Known limits" : "জানা সীমাবদ্ধতা",
          body: (
            <ul>
              <li>
                {en
                  ? "Accuracy figures will be published only once measured on the team's labelled set of real Dhaka photos."
                  : "দলের লেবেল করা ঢাকার আসল ছবির সেটে মাপার পরেই নির্ভুলতার হিসাব প্রকাশ করা হবে।"}
              </li>
              <li>
                {en
                  ? "OpenStreetMap tagging is imperfect; some 'hospitals' may be pharmacies. Officers can override."
                  : "OpenStreetMap-এর ট্যাগ নিখুঁত নয়; কিছু 'হাসপাতাল' আসলে ফার্মেসি হতে পারে। কর্মকর্তা সংশোধন করতে পারেন।"}
              </li>
              <li>{en ? "Pilot area only: Dhanmondi, Dhaka." : "শুধু পাইলট এলাকা: ধানমন্ডি, ঢাকা।"}</li>
            </ul>
          ),
        },
      ]}
    />
  );
}
