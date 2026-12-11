import { Camera, ScanSearch, ListOrdered, ClipboardList, ShieldCheck, Globe } from "lucide-react";
import { Flow } from "@/components/doc-page";
import { ExpandableWorkflow } from "@/components/expandable-workflow";
import { DUPLICATE_RADIUS_M, REPAIR_MAX_DISTANCE_M } from "@/lib/geo";
import { num, type Lang } from "@/lib/i18n";

export function RepairWorkflow({ lang }: { lang: Lang }) {
  const en = lang === "en";
  const distance = num(REPAIR_MAX_DISTANCE_M, lang);
  const duplicateRadius = num(DUPLICATE_RADIUS_M, lang);
  const steps: Parameters<typeof Flow>[0]["steps"] = [
    {
      icon: Camera,
      tone: "blue",
      title: en ? "Report" : "রিপোর্ট",
      detail: en ? "Citizens submit a photo and use GPS or a map pin." : "নাগরিকেরা ছবি জমা দেন এবং জিপিএস বা ম্যাপে পিন দিয়ে অবস্থান জানান।",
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
        detail: en
          ? `A report of the same issue within ${duplicateRadius} m is linked to the existing issue.`
          : `${duplicateRadius} মিটারের মধ্যে একই সমস্যার রিপোর্ট আগের সমস্যার সঙ্গে যুক্ত হয়।`,
      },
    },
    {
      icon: ClipboardList,
      tone: "violet",
      title: en ? "Assign" : "দায়িত্ব দেওয়া",
      detail: en ? "An officer assigns a contractor or NGO. The pilot policy sets the deadline." : "কর্মকর্তা ঠিকাদার বা এনজিওকে দায়িত্ব দেন। পাইলট নীতিমালায় সময়সীমা ঠিক হয়।",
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
      detail: en ? "Approval makes payment eligible. The reporter can confirm or dispute the repair, and progress appears in the public tracker." : "অনুমোদনের পর পরিশোধের যোগ্যতা তৈরি হয়। রিপোর্টকারী মেরামত নিশ্চিত করতে বা আপত্তি জানাতে পারেন। অগ্রগতি পাবলিক ট্র্যাকারে দেখা যায়।",
    },
  ];
  return (
    <ExpandableWorkflow lang={lang}>
      <Flow steps={steps} connected />
    </ExpandableWorkflow>
  );
}
