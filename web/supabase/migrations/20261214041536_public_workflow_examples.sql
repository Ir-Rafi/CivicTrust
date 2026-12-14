-- Reference photographs and illustrative scenarios only. No reporting, payment or audit joins.
create table if not exists public.workflow_examples (
  commons_id bigint primary key,
  scenario text not null check (scenario in ('report','assigned','ngo','repair','approved')),
  title_en text not null,
  title_bn text not null,
  detail_en text not null,
  detail_bn text not null,
  sample_stars smallint[] check (sample_stars is null or (scenario = 'approved' and array_position(sample_stars, null) is null and cardinality(sample_stars) between 1 and 10
    and 1 <= all(sample_stars) and 5 >= all(sample_stars)))
);
alter table public.workflow_examples enable row level security;
revoke all on public.workflow_examples from public, anon, authenticated;
grant select on public.workflow_examples to service_role;

insert into public.workflow_examples (commons_id,scenario,title_en,title_bn,detail_en,detail_bn,sample_stars) values
(6087521,'report','Pothole near the kerb','রাস্তার ধারে গর্ত','A resident reports the damaged road surface. The officer checks the location and priority.','নাগরিক রাস্তার গর্তের ছবি পাঠান। কর্মকর্তা অবস্থান ও অগ্রাধিকার যাচাই করেন।',null),
(7375371,'assigned','Cracked asphalt','রাস্তার পিচে ফাটল','An officer assigns a road crew to inspect the cracks and sets a deadline.','কর্মকর্তা ফাটল পরীক্ষার জন্য সড়ক মেরামত দলকে দায়িত্ব ও সময়সীমা দেন।',null),
(149603369,'report','Blocked drain','নালায় বাধা','A resident reports rubbish blocking an open drain. The officer checks whether specialist equipment is needed.','খোলা নালায় ময়লা জমার খবর দেন একজন নাগরিক। বিশেষ যন্ত্রপাতি লাগবে কি না তা দেখেন কর্মকর্তা।',null),
(159695457,'ngo','Waste by the GK canal, Bhadalia','ভাদালিয়ায় জিকে খালের পাশে বর্জ্য','An officer accepts a volunteer offer and assigns a team to coordinate litter collection from the bank.','একটি স্বেচ্ছাসেবী দলের প্রস্তাব গ্রহণ করে কর্মকর্তা তাদের খালের পাড় থেকে বর্জ্য সংগ্রহের সমন্বয় করতে বলেন।',null),
(31236050,'repair','Cutting the damaged edges','ক্ষতিগ্রস্ত অংশের প্রান্ত কাটা','A contractor prepares a pothole for repair. A progress photo documents the first phase.','ঠিকাদার গর্ত মেরামতের প্রস্তুতি নেন। প্রথম ধাপের অগ্রগতি ছবিতে দেখা যায়।',null),
(31236049,'repair','Compacting the patch','মেরামতের অংশ সমান করা','A road crew compacts the patch. An officer still needs to check the finished surface.','কর্মীরা যন্ত্র দিয়ে মেরামতের অংশ চাপ দিয়ে বসান। কাজ শেষে কর্মকর্তা রাস্তার অবস্থা যাচাই করবেন।',null),
(24375380,'approved','OR 22 resurfacing, Oregon, USA','যুক্তরাষ্ট্রের ওরেগনে ওআর ২২ সড়কের সংস্কার','Before on the left, after on the right. In this example the officer approves the repair, the reporter confirms it and residents rate the work.','বাঁয়ে সংস্কারের আগে, ডানে পরে। এই উদাহরণে কর্মকর্তা কাজ অনুমোদন করেন, রিপোর্টকারী তা নিশ্চিত করেন এবং বাসিন্দারা কাজের মূল্যায়ন করেন।',array[5,4,4,5]::smallint[])
on conflict (commons_id) do nothing;
