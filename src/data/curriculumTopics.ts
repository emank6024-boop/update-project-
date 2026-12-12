import { LanguageCode } from '../types';
import { normalizeLanguageCode } from './languages';

export type CurriculumSubjectId =
  | 'Mathematics'
  | 'Physics'
  | 'Chemistry'
  | 'Biology'
  | 'Computer Science'
  | 'English'
  | 'Urdu'
  | 'Pakistan Studies';

type SubjectTopicSet = Record<CurriculumSubjectId, string[]>;

const TOPICS_EN: SubjectTopicSet = {
  Mathematics: [
    'Quadratic Equations & Formula',
    'Matrices & Determinants',
    'Trigonometric Identities',
    'Differential Calculus',
    'Pythagoras Theorem & Circles',
  ],
  Physics: [
    "Newton's Laws of Motion",
    "Ohm's Law & Circuits",
    'Work, Power & Energy',
    'Refraction & Lenses',
    'Nuclear Radioactivity',
  ],
  Chemistry: [
    'Atomic Structure & Periodic Table',
    'Chemical Bonding & Hybridization',
    'Acids, Bases & pH Scale',
    'Stoichiometry & Mole Concept',
    'Hydrocarbons & Organic Chemistry',
  ],
  Biology: [
    'Photosynthesis & Cellular Respiration',
    'Animal Cell Structure',
    'Mitosis & Meiosis',
    'DNA Replication & Genetics',
    'Human Heart & Circulation',
  ],
  'Computer Science': [
    'Logic Gates & Boolean Algebra',
    'Data Structures & Algorithms',
    'Computer Networks & TCP/IP',
    'Programming Loops & Functions',
  ],
  English: [
    'Tenses & Active/Passive Voice',
    'Direct & Indirect Narration',
    'Essay & Formal Letter Writing',
    'Comprehension & Précis Writing',
  ],
  Urdu: [
    'Urdu Grammar & Figures of Speech',
    'Poetry Tashreeh & Literary Appreciation',
    'Formal Letters & Applications',
    'Essay Writing & Idioms',
  ],
  'Pakistan Studies': [
    'Two-Nation Theory & 1940 Resolution',
    'Constitutional Development of Pakistan',
    'Geography & Indus Water System',
    'Economic & Agricultural Resources',
  ],
};

const TOPICS_UR: SubjectTopicSet = {
  Mathematics: [
    'دو درجی مساوات اور فارمولا',
    'قالب اور مقطع',
    'مثلثیاتی کلیات',
    'تفریقی احصا',
    'مسئلہ فیثاغورث اور دائرے',
  ],
  Physics: [
    'نیوٹن کے قوانینِ حرکت',
    'اوہم کا قانون اور برقی سرکٹس',
    'ورک، پاور اور توانائی',
    'روشنی کا انعطاف اور عدسے',
    'جوہری تابکاری',
  ],
  Chemistry: [
    'ایٹمی ساخت اور دوری جدول',
    'کیمیائی بندھن اور ہائبرڈائزیشن',
    'تیزاب، اساس اور پی ایچ پیمانہ',
    'اسٹائکیومیٹری اور مول کا تصور',
    'ہائیڈرو کاربنز اور نامیاتی کیمیا',
  ],
  Biology: [
    'ضیائی تالیف اور خلوی تنفس',
    'جانوروں کے خلیے کی ساخت',
    'مائٹوسس اور میوسس',
    'ڈی این اے کی نقل اور جینیات',
    'انسانی دل اور گردشِ خون',
  ],
  'Computer Science': [
    'لاجک گیٹس اور بولین الجبرا',
    'ڈیٹا اسٹرکچرز اور الگورتھم',
    'کمپیوٹر نیٹ ورکس اور ٹی سی پی آئی پی',
    'پروگرامنگ لوپس اور فنکشنز',
  ],
  English: [
    'زمانے اور معروف و مجہول جملے',
    'راست اور بالواسطہ بیان',
    'مضمون اور رسمی خط نویسی',
    'تفہیم اور تلخیص نگاری',
  ],
  Urdu: [
    'اردو قواعد، تشبیہ اور استعارہ',
    'اشعار کی تشریح اور ادبی محاسن',
    'رسمی خطوط اور درخواست نویسی',
    'مضمون نگاری اور محاورات',
  ],
  'Pakistan Studies': [
    'نظریہ پاکستان اور قراردادِ لاہور ۱۹۴۰',
    'پاکستان کی آئینی تاریخ',
    'جغرافیہ اور دریائے سندھ کا آبی نظام',
    'معاشی اور زرعی وسائل',
  ],
};

const TOPICS_PS: SubjectTopicSet = {
  Mathematics: [
    'دوه درجې مساوات او فارموله',
    'میټریکس او ډیټرمیننټ',
    'مثلثاتي هویتونه',
    'تفریقي حساب',
    'د فیثاغورث قضیه او دائرې',
  ],
  Physics: [
    'د نیوټن د حرکت قوانین',
    'د اوهم قانون او برقي سرکټونه',
    'کار، توان او انرژي',
    'د رڼا انعطاف او لینزونه',
    'هستوي تابکاري',
  ],
  Chemistry: [
    'اتومي جوړښت او دوره یي جدول',
    'کیمیاوي اړیکې او هایبرډایزیشن',
    'تیزاب، القلي او د پي ایچ پیمانه',
    'مول او کیمیاوي تناسب',
    'هایدروکاربنونه او عضوي کیمیا',
  ],
  Biology: [
    'فوټوسنتیزس او حجروي تنفس',
    'د حیواني حجرې جوړښت',
    'مایتوسس او میوسس',
    'د ډي این اې کاپي او جینیات',
    'د انسان زړه او د وینې جریان',
  ],
  'Computer Science': [
    'لاجک ګیټس او بولین الجبرا',
    'د ډیټا جوړښتونه او الګوریتمونه',
    'کمپیوټر شبکې او انټرنېټ پروتوکول',
    'پروګرامنګ لوپونه او فنکشنونه',
  ],
  English: [
    'زمانې او فعال و غیر فعال جملې',
    'مستقیم او غیر مستقیم بیان',
    'مقاله او رسمي لیک لیکنه',
    'د متن درک او لنډیز لیکنه',
  ],
  Urdu: [
    'د اردو ګرامر، تشبیه او استعاره',
    'د شعرونو تشریح او ادبي شننه',
    'رسمي لیکونه او غوښتنلیک',
    'مقاله لیکنه او متلونه',
  ],
  'Pakistan Studies': [
    'د دوه قومي نظریه او د ۱۹۴۰ قرارداد',
    'د پاکستان اساسي تاریخ',
    'جغرافیه او د سیند اوبو نظام',
    'اقتصادي او کرنیزې سرچینې',
  ],
};

const TOPICS_ROMAN_UR: SubjectTopicSet = {
  Mathematics: [
    'Do Darji Masawat aur Quadratic Formula',
    'Matrices aur Determinants',
    'Trigonometric Identities',
    'Differential Calculus',
    'Pythagoras Theorem aur Circles',
  ],
  Physics: [
    'Newton ke Qawaneen e Harkat',
    'Ohm ka Qanoon aur Electric Circuits',
    'Work, Power aur Tawanai',
    'Roshni ka Inataf aur Lenses',
    'Nuclear Radioactivity',
  ],
  Chemistry: [
    'Atomic Sakht aur Dauri Jadwal',
    'Chemical Bonding aur Hybridization',
    'Tezaab, Asaas aur pH Scale',
    'Stoichiometry aur Mole ka Tasawwur',
    'Hydrocarbons aur Organic Chemistry',
  ],
  Biology: [
    'Photosynthesis aur Cellular Respiration',
    'Janwar ke Khuliye ki Sakht',
    'Mitosis aur Meiosis',
    'DNA Replication aur Genetics',
    'Insani Dil aur Gardish e Khoon',
  ],
  'Computer Science': [
    'Logic Gates aur Boolean Algebra',
    'Data Structures aur Algorithms',
    'Computer Networks aur TCP/IP',
    'Programming Loops aur Functions',
  ],
  English: [
    'Tenses aur Active/Passive Voice',
    'Direct aur Indirect Narration',
    'Mazmoon aur Rasmi Khat Nawisi',
    'Comprehension aur Khulasa Nigari',
  ],
  Urdu: [
    'Urdu Qawaid, Tashbeeh aur Istiara',
    'Shairi ki Tashreeh aur Adabi Mahasin',
    'Rasmi Khutoot aur Darkhwast Nawisi',
    'Mazmoon Nigari aur Muhawarat',
  ],
  'Pakistan Studies': [
    'Nazariya e Pakistan aur Qarardad e Lahore 1940',
    'Pakistan ki Aaini Tarikh',
    'Jughrafiya aur Darya e Sindh ka Aabi Nizam',
    'Maashi aur Zarai Wasail',
  ],
};

const TOPICS_PA: SubjectTopicSet = {
  Mathematics: [
    'دو درجی مساوات اتے کلیہ',
    'قالب اتے مقطع',
    'مثلثیاتی فارمولے',
    'تفریقی حساب',
    'فیثاغورث دا اصول اتے چکر',
  ],
  Physics: [
    'نیوٹن دے حرکت دے قانون',
    'اوہم دا قانون اتے بجلی دے سرکٹ',
    'کم، طاقت اتے توانائی',
    'چانݨ دا موڑ اتے شیشے',
    'ایٹمی تابکاری',
  ],
  Chemistry: [
    'ایٹمی بنتر اتے دوری جدول',
    'کیمیائی جوڑ اتے ہائبرڈائزیشن',
    'تیزاب، اساس اتے پی ایچ پیمانہ',
    'اسٹائکیومیٹری اتے مول',
    'ہائیڈروکاربن اتے نامیاتی کیمیا',
  ],
  Biology: [
    'ضیائی تالیف اتے خلوی ساہ',
    'جانور دے خلیے دی بنتر',
    'مائٹوسس اتے میوسس',
    'ڈی این اے دی نقل اتے وراثت',
    'انسانی دل اتے لہو دا چکر',
  ],
  'Computer Science': [
    'لاجک گیٹس اتے بولین الجبرا',
    'ڈیٹا اسٹرکچر اتے الگورتھم',
    'کمپیوٹر نیٹ ورک اتے انٹرنیٹ',
    'پروگرامنگ لوپ اتے فنکشن',
  ],
  English: [
    'زمانے اتے جملیاں دی تبدیلی',
    'سدھا اتے اسدھا بیان',
    'مضمون اتے سرکاری چٹھی لکھݨی',
    'سمجھ بوجھ اتے خلاصہ لکھݨا',
  ],
  Urdu: [
    'اردو قواعد، تشبیہ اتے استعارہ',
    'شعراں دی تشریح اتے ادبی خوبیاں',
    'خط اتے عرضی لکھݨی',
    'مضمون نگاری اتے اکھاݨ',
  ],
  'Pakistan Studies': [
    'دو قومی نظریہ اتے قرارداد لاہور ۱۹۴۰',
    'پاکستان دی آئینی تاریخ',
    'جغرافیہ اتے سندھ دا نہری نظام',
    'معاشی اتے واہی بیجی وسیلے',
  ],
};

const TOPICS_SD: SubjectTopicSet = {
  Mathematics: [
    'ٻہ درجي مساوات ۽ فارمولو',
    'ميٽرڪس ۽ ڊيٽرميننٽ',
    'ٽرگناميٽرڪ فارمولا',
    'ڊفرينشل ڪيلڪيولس',
    'فيثاغورث جو اصول ۽ دائرا',
  ],
  Physics: [
    'نيوٽن جا حرڪت جا قانون',
    'اوهم جو قانون ۽ بجلي سرڪٽ',
    'ڪم، طاقت ۽ توانائي',
    'روشنيءَ جو موڙ ۽ لينز',
    'ايٽمي تابڪاري',
  ],
  Chemistry: [
    'ايٽمي بناوت ۽ دوري جدول',
    'ڪيميائي جوڙ ۽ هائبرڊائيزيشن',
    'تيزاب، اساس ۽ پي ايڇ پيمانو',
    'اسٽائڪيوميٽري ۽ مول جو تصور',
    'هائيڊروڪاربن ۽ نامياتي ڪيميا',
  ],
  Biology: [
    'فوٽوسنٿيسس ۽ خليي جو ساهه',
    'جانور جي خليي جي بناوت',
    'مائٽوسس ۽ ميوسس',
    'ڊي اين اي جي نقل ۽ جينيات',
    'انساني دل ۽ رت جو وهڪرو',
  ],
  'Computer Science': [
    'لاجڪ گيٽس ۽ بولين الجبرا',
    'ڊيٽا اسٽرڪچر ۽ الگورٿم',
    'ڪمپيوٽر نيٽ ورڪ ۽ انٽرنيٽ',
    'پروگرامنگ لوپس ۽ فنڪشنز',
  ],
  English: [
    'زمان ۽ فعال و مجھول جملا',
    'سڌو ۽ اڻ سڌو بيان',
    'مضمون ۽ سرڪاري خط لکڻ',
    'سمجهه ۽ خلاصو لکڻ',
  ],
  Urdu: [
    'اردو گرامر، تشبيهه ۽ استعارو',
    'شعرن جي تشريح ۽ ادبي خوبيون',
    'رسمي خط ۽ درخواست لکڻ',
    'مضمون نويسي ۽ محاورا',
  ],
  'Pakistan Studies': [
    'ٻه قومي نظريو ۽ ۱۹۴۰ع جو ٺهراءُ',
    'پاڪستان جي آئيني تاريخ',
    'جاگرافي ۽ سنڌو درياهه جو نظام',
    'معاشي ۽ زرعي وسيلا',
  ],
};

const TOPICS_BAL: SubjectTopicSet = {
  Mathematics: [
    'دو درجی مساوات و فارمولا',
    'میٹرکس و مقطع',
    'مثلثیاتی فارمولا',
    'تفریقی حساب',
    'فیثاغورث نا اصول و چکر',
  ],
  Physics: [
    'نیوٹن نا سُرگ نا قانون',
    'اوہم نا قانون و بجلی سرکٹ',
    'کار، طاقت و توانائی',
    'روژنائی نا موڑ و شیشہ',
    'ایٹمی تابکاری',
  ],
  Chemistry: [
    'ایٹمی جوڑشت و دوری جدول',
    'کیمیائی بند و ہائبرڈائزیشن',
    'تیزاب، اساس و پی ایچ پیمانہ',
    'اسٹائکیومیٹری و مول',
    'ہائیڈروکاربن و نامیاتی کیمیا',
  ],
  Biology: [
    'روژنائی ساز و ساہ کَشگ',
    'ساہدار نا خلیہ نا جوڑشت',
    'مائٹوسس و میوسس',
    'ڈی این اے نقل و وراثت',
    'انسان نا دل و ہون نا گردِش',
  ],
  'Computer Science': [
    'لاجک گیٹس و بولین الجبرا',
    'ڈیٹا اسٹرکچر و الگورتھم',
    'کمپیوٹر نیٹ ورک و انٹرنیٹ',
    'پروگرامنگ لوپ و فنکشن',
  ],
  English: [
    'زمانہ و جملہ نا بدل کنگ',
    'راست و ناراست بیان',
    'مضمون و سرکاری کاغذ نبشتہ',
    'پوہ بوئگ و خلاصہ نبشتہ',
  ],
  Urdu: [
    'اُردو گرامر، تشبیہ و استعارہ',
    'شعرانی تشریح و ادبی خوبیاں',
    'خط و عرضی نبشتہ',
    'مضمون نگاری و محاورہ',
  ],
  'Pakistan Studies': [
    'دو قومی نظریہ و ۱۹۴۰ قرارداد',
    'پاکستان نا آئینی تاریخ',
    'جغرافیہ و سندھ نا آپی نظام',
    'معاشی و ڈگارکاری وسیلہ',
  ],
};

export function getCurriculumTopics(subject: string, lang: LanguageCode): string[] {
  const norm = normalizeLanguageCode(lang);
  const key = (subject in TOPICS_EN ? subject : 'Mathematics') as CurriculumSubjectId;
  if (norm === 'en') return TOPICS_EN[key];
  if (norm === 'roman_ur') return TOPICS_ROMAN_UR[key];
  if (norm === 'ps') return TOPICS_PS[key];
  if (norm === 'pa' || norm === 'skr' || norm === 'hnd') return TOPICS_PA[key];
  if (norm === 'sd') return TOPICS_SD[key];
  if (norm === 'bal' || norm === 'brh') return TOPICS_BAL[key];
  return TOPICS_UR[key];
}

export function getLocalizedSubjectLabel(subject: string, lang: LanguageCode): string {
  const norm = normalizeLanguageCode(lang);
  if (norm === 'en' || norm === 'roman_ur') return subject;

  const mapUr: Record<string, string> = {
    Mathematics: 'ریاضی',
    Physics: 'طبیعیات',
    Chemistry: 'کیمیا',
    Biology: 'حیاتیات',
    'Computer Science': 'کمپیوٹر سائنس',
    English: 'انگریزی',
    Urdu: 'اردو',
    'Pakistan Studies': 'مطالعہ پاکستان',
  };
  const mapPs: Record<string, string> = {
    Mathematics: 'ریاضي',
    Physics: 'فزیک',
    Chemistry: 'کیمیا',
    Biology: 'بیالوژي',
    'Computer Science': 'کمپیوټر ساینس',
    English: 'انګلیسي',
    Urdu: 'اردو',
    'Pakistan Studies': 'د پاکستان مطالعات',
  };
  const mapSd: Record<string, string> = {
    Mathematics: 'رياضي',
    Physics: 'طبعيات',
    Chemistry: 'ڪيميا',
    Biology: 'حياتيات',
    'Computer Science': 'ڪمپيوٽر سائنس',
    English: 'انگريزي',
    Urdu: 'اردو',
    'Pakistan Studies': 'پاڪستان جو اڀياس',
  };

  if (norm === 'ps') return mapPs[subject] || subject;
  if (norm === 'sd') return mapSd[subject] || subject;
  return mapUr[subject] || subject;
}
