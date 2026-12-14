-- Labelled examples for every public section and problem type.
-- Real, credited photographs (bundled in public/examples/workflow/) with illustrative scenarios.
-- Never joined to reports, issues, work orders, payments, ratings, KPIs or the audit log.
-- Places are where each photograph was taken; null when the photographer did not record one.
-- Example text describes people's actions only; it never states an AI result.

create table if not exists public.example_photos (
  commons_id bigint primary key,
  author text not null,
  licence text,            -- null: public domain
  licence_url text,
  width int not null check (width > 0),
  height int not null check (height > 0),
  ext text not null default 'jpg' check (ext in ('jpg', 'png'))
);
alter table public.example_photos enable row level security;
revoke all on public.example_photos from public, anon, authenticated;
grant select on public.example_photos to service_role;

insert into public.example_photos (commons_id, author, licence, licence_url, width, height, ext) values
(6087521, 'Uncl3dad', null, null, 468, 309, 'jpg'),
(149603369, 'Unlimited Ed', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', 960, 640, 'jpg'),
(7375371, 'Bidgee', 'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/', 960, 678, 'jpg'),
(159695457, 'Sakib8785', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', 960, 723, 'jpg'),
(31236050, 'T.P. Wilson & A.R. Romine', null, null, 870, 554, 'png'),
(31236049, 'T.P. Wilson & A.R. Romine', null, null, 863, 623, 'png'),
(24375380, 'Oregon Department of Transportation', 'CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0/', 720, 294, 'jpg'),
(155150478, 'Msofiaa', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', 720, 960, 'jpg'),
(155150349, 'Dan crxs', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', 720, 960, 'jpg'),
(7431860, 'Jack Merridew', null, null, 720, 960, 'jpg'),
(70066942, 'MassDOT', null, null, 960, 720, 'jpg'),
(70066932, 'MassDOT', null, null, 960, 720, 'jpg'),
(155150530, 'Juulyyg', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', 960, 872, 'jpg'),
(18082268, 'Michal Maňas', 'CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/', 960, 540, 'jpg'),
(133384315, 'Oregon Department of Transportation', 'CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0/', 960, 640, 'jpg'),
(153794134, 'Oliver Dixon', 'CC BY-SA 2.0', 'https://creativecommons.org/licenses/by-sa/2.0/', 960, 720, 'jpg'),
(175993774, 'Robin Stott', 'CC BY-SA 2.0', 'https://creativecommons.org/licenses/by-sa/2.0/', 768, 960, 'jpg'),
(156854517, 'Marek Ślusarczyk (Tupungato)', 'CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/', 960, 640, 'jpg'),
(163997782, 'John Sutton', 'CC BY-SA 2.0', 'https://creativecommons.org/licenses/by-sa/2.0/', 960, 640, 'jpg'),
(109764733, 'Kajal Deb Nath', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', 960, 720, 'jpg'),
(38508826, 'Aashaa', 'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/', 960, 720, 'jpg'),
(185487300, 'ROCKY', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', 960, 723, 'jpg'),
(176327976, 'Press Information Department', null, null, 960, 538, 'jpg'),
(50844216, 'Let''s Do It! World', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', 960, 720, 'jpg'),
(119852807, 'Gkbediako', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', 720, 960, 'jpg'),
(36540293, 'SuSanA Secretariat', 'CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0/', 960, 640, 'jpg'),
(35302544, 'Shoreful', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', 960, 720, 'jpg'),
(32670649, 'Aashaa', 'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/', 720, 960, 'jpg'),
(770815, 'Raiyan Kamal', 'CC BY-SA 2.5', 'https://creativecommons.org/licenses/by-sa/2.5/', 480, 640, 'jpg'),
(75169492, 'Annatsach', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', 960, 638, 'jpg'),
(177284423, 'DrThneed', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', 960, 720, 'jpg'),
(121490170, 'ad acta', 'CC BY-SA 2.0', 'https://creativecommons.org/licenses/by-sa/2.0/', 480, 640, 'jpg')
on conflict (commons_id) do nothing;

-- The scenario label is replaced by the problem type, its stage and the crew.
alter table public.workflow_examples drop constraint if exists workflow_examples_check;
alter table public.workflow_examples drop constraint if exists workflow_examples_scenario_check;
alter table public.workflow_examples alter column scenario drop not null;
alter table public.workflow_examples
  add column if not exists issue_type text check (issue_type in ('pothole', 'road_crack', 'garbage', 'open_drain', 'waterlogging', 'other')),
  add column if not exists stage text check (stage in ('reported', 'assigned', 'in_progress', 'fixed', 'confirmed', 'disputed')),
  add column if not exists crew text check (crew in ('road', 'drain', 'waste', 'volunteer')),
  add column if not exists place_en text,
  add column if not exists place_bn text,
  add column if not exists days_to_assign smallint check (days_to_assign >= 0),
  add column if not exists days_to_fix smallint check (days_to_fix >= 0),
  add column if not exists deadline_days smallint check (deadline_days > 0),
  add column if not exists after_commons_id bigint references public.example_photos (commons_id),
  add column if not exists shows_before_after boolean not null default false,
  add column if not exists position smallint;

insert into public.workflow_examples (commons_id, title_en, title_bn, detail_en, detail_bn) values
(155150478, 'Pothole in Coyoacán', 'কোয়োয়াকানে রাস্তার গর্ত', 'A resident reports a pothole across the lane. The officer checks the priority and assigns a road crew with a 7-day deadline.', 'একজন বাসিন্দা গলির গর্তের খবর দেন। কর্মকর্তা অগ্রাধিকার দেখে ৭ দিনের সময়সীমায় সড়ক মেরামত দলকে কাজ দেন।'),
(155150349, 'Pothole with loose stones', 'পাথর ছড়ানো গর্ত', 'A pothole with cracks and loose stones is reported and waits for an officer to check it.', 'ফাটল আর আলগা পাথরসহ একটি গর্তের খবর এসেছে। কর্মকর্তার যাচাইয়ের অপেক্ষায় আছে।'),
(7431860, 'Deep hole on the main road', 'প্রধান সড়কে গভীর গর্ত', 'Residents report a deep hole in front of the market. It waits for an officer to check it.', 'বাজারের সামনে গভীর গর্তের খবর দেন বাসিন্দারা। কর্মকর্তার যাচাইয়ের অপেক্ষায় আছে।'),
(70066942, 'Pothole on Route 24', 'রুট ২৪-এ রাস্তার গর্ত', 'The crew breaks out the damaged slab and pours new concrete the next day. The reporter confirms the repair and residents rate it.', 'দলটি ক্ষতিগ্রস্ত অংশ ভেঙে পরদিন নতুন কংক্রিট ঢালে। রিপোর্টকারী মেরামত নিশ্চিত করেন এবং বাসিন্দারা কাজের মূল্যায়ন করেন।'),
(155150530, 'Pothole being patched', 'গর্ত মেরামত চলছে', 'The road crew has started filling the pothole. The officer checks the finished patch later.', 'সড়ক মেরামত দল গর্ত ভরাট শুরু করেছে। কাজ শেষে কর্মকর্তা মেরামত যাচাই করবেন।'),
(18082268, 'Patch on Táboritů street', 'তাবোরিতু স্ট্রিটে মেরামত', 'The patch is finished and approved. It waits for the reporter to confirm the repair.', 'মেরামত শেষ ও অনুমোদিত। রিপোর্টকারীর নিশ্চিতকরণের অপেক্ষায় আছে।'),
(133384315, 'Hot mix poured on OR 99E', 'ওআর ৯৯ই সড়কে গরম পিচ ঢালা', 'The crew fills the potholes two days after the deadline. The reporter confirms the repair and residents rate it; the late finish counts against on-time delivery.', 'দলটি সময়সীমার দুই দিন পরে গর্ত ভরাট করে। রিপোর্টকারী মেরামত নিশ্চিত করেন; দেরিতে শেষ হওয়ায় সময়মতো কাজের হিসাবে তা ধরা পড়ে।'),
(153794134, 'Long crack in the road surface', 'রাস্তার পৃষ্ঠে লম্বা ফাটল', 'A resident reports a long crack before it turns into a pothole. It waits for an officer to check it.', 'গর্ত হওয়ার আগেই একজন বাসিন্দা লম্বা ফাটলের খবর দেন। কর্মকর্তার যাচাইয়ের অপেক্ষায় আছে।'),
(175993774, 'Crack across the road', 'রাস্তাজুড়ে ফাটল', 'A crack runs across the carriageway. It waits for an officer to check it.', 'রাস্তার এক পাশ থেকে অন্য পাশে ফাটল। কর্মকর্তার যাচাইয়ের অপেক্ষায় আছে।'),
(156854517, 'Cracked asphalt', 'ফাটা পিচ', 'The officer assigns a road crew to seal the cracks within 14 days.', 'কর্মকর্তা ১৪ দিনের মধ্যে ফাটল সিল করতে সড়ক মেরামত দলকে কাজ দেন।'),
(163997782, 'Crack sealing on Coleridge Road', 'কোলরিজ রোডে ফাটল সিল করা', 'The crew is sealing the cracks. The officer checks the finished surface afterwards.', 'দলটি ফাটল সিল করছে। কাজ শেষে কর্মকর্তা রাস্তা যাচাই করবেন।'),
(109764733, 'Waste dumped by the road', 'রাস্তার পাশে ফেলা বর্জ্য', 'Residents report waste dumped beside the road. It waits for an officer to check it.', 'রাস্তার পাশে বর্জ্য ফেলার খবর দেন বাসিন্দারা। কর্মকর্তার যাচাইয়ের অপেক্ষায় আছে।'),
(38508826, 'Garbage on a Dhaka street', 'ঢাকার রাস্তায় ময়লা', 'The officer assigns a waste collection crew with a 2-day deadline.', 'কর্মকর্তা ২ দিনের সময়সীমায় বর্জ্য সংগ্রহ দলকে কাজ দেন।'),
(185487300, 'Collection by rickshaw van', 'রিকশাভ্যানে ময়লা সংগ্রহ', 'The waste crew is collecting the rubbish. The officer checks the street afterwards.', 'বর্জ্য সংগ্রহ দল ময়লা তুলছে। কাজ শেষে কর্মকর্তা রাস্তা যাচাই করবেন।'),
(176327976, 'City crews clear the street', 'নগর কর্মীরা রাস্তা পরিষ্কার করেন', 'City crews clear the street the day after the report. The reporter confirms it and residents rate the work.', 'রিপোর্টের পরদিন নগর কর্মীরা রাস্তা পরিষ্কার করেন। রিপোর্টকারী তা নিশ্চিত করেন এবং বাসিন্দারা কাজের মূল্যায়ন করেন।'),
(50844216, 'Volunteer clean-up', 'স্বেচ্ছাসেবীদের পরিচ্ছন্নতা অভিযান', 'The officer accepts a volunteer group''s offer. The group clears the site, the reporter confirms it and residents rate the work.', 'কর্মকর্তা একটি স্বেচ্ছাসেবী দলের প্রস্তাব গ্রহণ করেন। দলটি জায়গা পরিষ্কার করে, রিপোর্টকারী নিশ্চিত করেন এবং বাসিন্দারা মূল্যায়ন করেন।'),
(119852807, 'Open drain with rubbish', 'ময়লাভরা খোলা নালা', 'A resident reports rubbish blocking an open drain. It waits for an officer to check it.', 'খোলা নালায় ময়লা আটকে থাকার খবর দেন একজন বাসিন্দা। কর্মকর্তার যাচাইয়ের অপেক্ষায় আছে।'),
(36540293, 'Improvised drain banks', 'জোড়াতালির নালার পাড়', 'Residents have shored up a drain with wood and sandbags. The officer assigns a drainage crew with a 10-day deadline.', 'বাসিন্দারা কাঠ আর বালুর বস্তা দিয়ে নালা আটকে রেখেছেন। কর্মকর্তা ১০ দিনের সময়সীমায় নালা মেরামত দলকে কাজ দেন।'),
(35302544, 'Monsoon water on the street', 'বর্ষায় রাস্তায় পানি', 'A resident reports knee-deep water after rain. It waits for an officer to check it.', 'বৃষ্টির পর হাঁটুপানির খবর দেন একজন বাসিন্দা। কর্মকর্তার যাচাইয়ের অপেক্ষায় আছে।'),
(32670649, 'Rain-filled street', 'বৃষ্টির পানিতে ভরা রাস্তা', 'The officer assigns a drainage crew to clear the blocked inlets within 3 days.', 'কর্মকর্তা ৩ দিনের মধ্যে বন্ধ নালামুখ পরিষ্কার করতে নালা মেরামত দলকে কাজ দেন।'),
(770815, 'Flooded lane in Baridhara DOHS', 'বারিধারা ডিওএইচএসে জলমগ্ন গলি', 'The crew clears the drain, but the reporter disputes the repair because water still stands. Payment stays withheld and the officer reviews it again.', 'দলটি নালা পরিষ্কার করে, কিন্তু পানি না নামায় রিপোর্টকারী আপত্তি জানান। অর্থ আটকে থাকে এবং কর্মকর্তা আবার যাচাই করেন।'),
(75169492, 'Tree fallen on a car', 'গাড়ির ওপর গাছ পড়েছে', 'A resident reports a tree uprooted by strong wind. It waits for an officer to check it.', 'ঝড়ে উপড়ে পড়া গাছের খবর দেন একজন বাসিন্দা। কর্মকর্তার যাচাইয়ের অপেক্ষায় আছে।'),
(177284423, 'Storm-damaged tree across the path', 'ঝড়ে ভাঙা গাছ পথ আটকে আছে', 'The officer assigns a road crew to clear the path within 2 days.', 'কর্মকর্তা ২ দিনের মধ্যে পথ পরিষ্কার করতে সড়ক মেরামত দলকে কাজ দেন।'),
(121490170, 'Broken footpath', 'ভাঙা ফুটপাত', 'A resident reports a broken footpath. It waits for an officer to check it.', 'ভাঙা ফুটপাতের খবর দেন একজন বাসিন্দা। কর্মকর্তার যাচাইয়ের অপেক্ষায় আছে।')
on conflict (commons_id) do nothing;

-- type, stage, crew, place, days after the report (assigned, fixed), deadline in days, stars, order
update public.workflow_examples e set
  issue_type = v.issue_type, stage = v.stage, crew = v.crew, place_en = v.place_en, place_bn = v.place_bn,
  days_to_assign = v.days_to_assign, days_to_fix = v.days_to_fix, deadline_days = v.deadline_days,
  sample_stars = v.sample_stars, after_commons_id = v.after_commons_id, shows_before_after = v.shows_before_after,
  position = v.position
from (values
  (6087521, 'pothole', 'reported', null, null, null, null::smallint, null::smallint, null::smallint, null::smallint[], null::bigint, false, 1),
  (155150478, 'pothole', 'assigned', 'road', 'Coyoacán, Mexico City', 'কোয়োয়াকান, মেক্সিকো সিটি', 2, null, 7, null, null, false, 2),
  (70066942, 'pothole', 'confirmed', 'road', 'Route 24, Canton, Massachusetts, USA', 'রুট ২৪, ক্যান্টন, ম্যাসাচুসেটস, যুক্তরাষ্ট্র', 1, 2, 3, array[5,4,5,5]::smallint[], 70066932, false, 3),
  (155150349, 'pothole', 'reported', null, null, null, null, null, null, null, null, false, 4),
  (31236050, 'pothole', 'in_progress', 'road', null, null, 1, null, 7, null, null, false, 5),
  (18082268, 'pothole', 'fixed', 'road', 'Táboritů street, Olomouc, Czechia', 'তাবোরিতু স্ট্রিট, ওলোমৌৎস, চেকিয়া', 1, 4, 7, null, null, false, 6),
  (7431860, 'pothole', 'reported', null, 'Jalan Raya, Ubud, Bali, Indonesia', 'জালান রায়া, উবুদ, বালি, ইন্দোনেশিয়া', null, null, null, null, null, false, 7),
  (155150530, 'pothole', 'in_progress', 'road', null, null, 2, null, 7, null, null, false, 8),
  (133384315, 'pothole', 'confirmed', 'road', 'OR 99E, Canby, Oregon, USA', 'ওআর ৯৯ই, ক্যানবি, ওরেগন, যুক্তরাষ্ট্র', 2, 9, 7, array[4,3,4]::smallint[], null, false, 9),
  (31236049, 'pothole', 'in_progress', 'road', null, null, 1, null, 7, null, null, false, 10),
  (153794134, 'road_crack', 'reported', null, 'Birtley, Northumberland, UK', 'বার্টলি, নর্দাম্বারল্যান্ড, যুক্তরাজ্য', null, null, null, null, null, false, 11),
  (7375371, 'road_crack', 'assigned', 'road', null, null, 2, null, 14, null, null, false, 12),
  (24375380, 'road_crack', 'confirmed', 'road', 'OR 22, Polk County, Oregon, USA', 'ওআর ২২, পোক কাউন্টি, ওরেগন, যুক্তরাষ্ট্র', 3, 20, 30, array[5,4,4,5]::smallint[], null, true, 13),
  (156854517, 'road_crack', 'assigned', 'road', 'Spain', 'স্পেন', 3, null, 14, null, null, false, 14),
  (175993774, 'road_crack', 'reported', null, 'Warwick, UK', 'ওয়ারিক, যুক্তরাজ্য', null, null, null, null, null, false, 15),
  (163997782, 'road_crack', 'in_progress', 'road', 'Coleridge Road, UK', 'কোলরিজ রোড, যুক্তরাজ্য', 2, null, 14, null, null, false, 16),
  (109764733, 'garbage', 'reported', null, 'Lalmatia, South Surma, Sylhet, Bangladesh', 'লালমাটিয়া, দক্ষিণ সুরমা, সিলেট, বাংলাদেশ', null, null, null, null, null, false, 17),
  (38508826, 'garbage', 'assigned', 'waste', 'Dhaka, Bangladesh', 'ঢাকা, বাংলাদেশ', 1, null, 2, null, null, false, 18),
  (176327976, 'garbage', 'confirmed', 'waste', 'Dhaka, Bangladesh', 'ঢাকা, বাংলাদেশ', 0, 1, 2, array[4,5,4,4]::smallint[], null, false, 19),
  (159695457, 'garbage', 'assigned', 'volunteer', 'GK canal, Bhadalia, Bangladesh', 'জিকে খাল, ভাদালিয়া, বাংলাদেশ', 2, null, 7, null, null, false, 20),
  (185487300, 'garbage', 'in_progress', 'waste', 'Rajshahi, Bangladesh', 'রাজশাহী, বাংলাদেশ', 1, null, 2, null, null, false, 21),
  (50844216, 'garbage', 'confirmed', 'volunteer', 'Bangladesh', 'বাংলাদেশ', 3, 5, 7, array[5,5,4]::smallint[], null, false, 22),
  (149603369, 'open_drain', 'reported', null, null, null, null, null, null, null, null, false, 23),
  (36540293, 'open_drain', 'assigned', 'drain', 'Kalibari community', 'কালীবাড়ি এলাকা', 4, null, 10, null, null, false, 24),
  (119852807, 'open_drain', 'reported', null, null, null, null, null, null, null, null, false, 25),
  (35302544, 'waterlogging', 'reported', null, 'Dhaka, Bangladesh', 'ঢাকা, বাংলাদেশ', null, null, null, null, null, false, 26),
  (32670649, 'waterlogging', 'assigned', 'drain', 'Dhaka, Bangladesh', 'ঢাকা, বাংলাদেশ', 1, null, 3, null, null, false, 27),
  (770815, 'waterlogging', 'disputed', 'drain', 'Baridhara DOHS, Dhaka, Bangladesh', 'বারিধারা ডিওএইচএস, ঢাকা, বাংলাদেশ', 1, 6, 5, null, null, false, 28),
  (75169492, 'other', 'reported', null, null, null, null, null, null, null, null, false, 29),
  (177284423, 'other', 'assigned', 'road', 'Logan Park, Dunedin, New Zealand', 'লোগান পার্ক, ডানেডিন, নিউজিল্যান্ড', 1, null, 2, null, null, false, 30),
  (121490170, 'other', 'reported', null, 'Oakley, Hampshire, UK', 'ওকলি, হ্যাম্পশায়ার, যুক্তরাজ্য', null, null, null, null, null, false, 31)
) as v(commons_id, issue_type, stage, crew, place_en, place_bn, days_to_assign, days_to_fix, deadline_days, sample_stars, after_commons_id, shows_before_after, position)
where e.commons_id = v.commons_id;

alter table public.workflow_examples
  alter column issue_type set not null,
  alter column stage set not null,
  add constraint workflow_examples_photo_fk foreign key (commons_id) references public.example_photos (commons_id),
  add constraint workflow_examples_stars_check check (
    sample_stars is null or (
      stage in ('fixed', 'confirmed', 'disputed')
      and array_position(sample_stars, null) is null
      and cardinality(sample_stars) between 1 and 10
      and 1 <= all (sample_stars) and 5 >= all (sample_stars)
    )
  ),
  add constraint workflow_examples_crew_stage_check check ((stage = 'reported') = (crew is null));
