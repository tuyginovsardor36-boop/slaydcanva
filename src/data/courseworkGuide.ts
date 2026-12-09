export interface CourseworkGuideSection {
  id: string;
  number: string;
  title: string;
  summary: string;
  rules: Array<{
    label: string;
    value: string;
    detail?: string;
  }>;
  tips?: string[];
}

export interface CourseworkStructurePart {
  order: string;
  name: string;
  recommendedPages: string;
  pageBreakRule: string;
  purpose: string;
  mustInclude: string[];
}

export interface CourseworkDefenseCriteria {
  criterion: string;
  maxPoints: number;
  description: string;
}

export interface CourseworkChecklistItem {
  id: string;
  category: string;
  text: string;
}

export const COURSEWORK_TECHNICAL_STANDARDS: CourseworkGuideSection[] = [
  {
    id: 'formatting',
    number: '01',
    title: "Texnik rasmiylashtirish standartlari (O'zDST / GOST)",
    summary:
      "O'zbekiston Respublikasi Oliy ta'lim, fan va innovatsiyalar vazirligi tizimidagi OTMlarda kurs ishlarini Microsoft Word muharririda tayyorlashning yagona texnik parametrlari.",
    rules: [
      {
        label: "Qog'oz formati",
        value: 'A4 (210 × 297 mm)',
        detail: "Matn faqat oq qog'ozning bir tomoniga chop etiladi.",
      },
      {
        label: 'Shrift turi va o‘lchami',
        value: 'Times New Roman · 14 pt',
        detail: 'Asosiy matn uchun 14 pt; jadval matni va izohlar uchun 10–12 pt ruxsat etiladi.',
      },
      {
        label: 'Qatorlar oralig‘i (Interval)',
        value: '1,5 interval',
        detail: "Xatboshilar orasida qo'shimcha bo'sh qator qoldirilmaydi.",
      },
      {
        label: 'Xatboshi (Abzats)',
        value: '1,25 sm',
        detail: "Har bir xatboshi bir xil 1,25 sm chekinish bilan boshlanadi, matn eniga (Justify) tekislanadi.",
      },
      {
        label: 'Sahifa hoshiyalari (Polya)',
        value: "Chap: 30 mm · O'ng: 15 mm · Yuqori/Quyi: 20 mm",
        detail: 'Chapdan 3 sm muqovalash (tikish) uchun qoldiriladi.',
      },
      {
        label: 'Sahifalarni raqamlash',
        value: '2-betdan boshlab (pastki markazda)',
        detail:
          "Titul varag'i 1-bet hisoblanadi, lekin unga raqam qo'yilmaydi. Raqam 2-sahifa (Mundarija) yoki 3-sahifa (Kirish) dan ko'rsatiladi.",
      },
      {
        label: 'Umumiy hajm',
        value: '25 – 40 bet',
        detail: 'Ilovalardan tashqari; 2–3 bobli kurs ishlari uchun kafedra talabiga ko‘ra belgilanadi.',
      },
    ],
    tips: [
      "Har bir asosiy qism (Kirish, I bob, II bob, III bob, Xulosa, Adabiyotlar ro'yxati) alohida yangi sahifadan boshlanadi.",
      "Bob sarlavhalari KATTA HARFLAR bilan, qalin (Bold) va markazga tekislab yoziladi; oxiriga nuqta qo'yilmaydi.",
      "Paragraf (1.1, 1.2) sarlavhalari oddiy harflarda, qalin (Bold) qilib yoziladi va matndan oldin/keyin bo'sh masofa bilan ajratiladi.",
    ],
  },
  {
    id: 'citations',
    number: '02',
    title: 'Iqtiboslar, havolalar, jadval va rasmlar qoidalari',
    summary:
      "Akademik halollik (antiplagiat) va ilmiy asoslilikni ta'minlash uchun matn ichidagi havolalar, jadvallar hamda tasvirlarni rasmiylashtirish tartibi.",
    rules: [
      {
        label: 'Matn ichidagi havola (Ssilka)',
        value: '[5, 45-b.] yoki [1]',
        detail:
          "Boshqa muallif fikri, ta'rif yoki statistik ma'lumot keltirilganda kvadrat qavs ichida adabiyotlar ro'yxatidagi tartib raqami va beti ko'rsatiladi.",
      },
      {
        label: 'Jadvalni nomlash',
        value: "Jadval ustida o'ng tomonda",
        detail:
          "Masalan: «1-jadval. Korxonaning 2023–2025-yillardagi moliyaviy ko'rsatkichlari». Matnda «1-jadvaldan ko'rinib turibdiki...» deb murojaat qilinadi.",
      },
      {
        label: 'Rasm va diagrammalar',
        value: 'Tasvir ostida markazda',
        detail:
          "Masalan: «1-rasm. Raqamli xizmatlar dinamikasi». Har bir rasmga matn ichida izoh berilishi shart.",
      },
      {
        label: 'Antiplagiat (Originallik) talabi',
        value: 'Kamida 65% – 75% originallik',
        detail:
          "To'g'ridan-to'g'ri ko'chirish o'rniga ilmiy tahlil, mualliflik talqini va to'g'ri iqtiboslash qo'llaniladi.",
      },
    ],
    tips: [
      "Adabiyotlar ro'yxati kamida 12–20 ta zamonaviy manbadan iborat bo'lishi va so'nggi 5 yillik maqolalar ham kiritilishi tavsiya etiladi.",
      "Adabiyotlar guruhlash tartibi: 1) Qonunlar va Prezident Farmon/Qarorlari; 2) Darslik va monografiyalar (alifbo tartibida); 3) Ilmiy maqolalar; 4) Statistik to'plamlar va rasmiy saytlar.",
    ],
  },
];

export const COURSEWORK_STRUCTURE_PARTS: CourseworkStructurePart[] = [
  {
    order: '01',
    name: "Titul varag'i (Sarvaraq)",
    recommendedPages: '1 bet (raqamlanmaydi)',
    pageBreakRule: 'Alohida birinchi sahifa',
    purpose: 'Ishning rasmiy pasporti — muassasa, mavzu, talaba va ilmiy rahbar ma’lumotlarini aks ettiradi.',
    mustInclude: [
      "Yuqorida: Vazirlik va OTMning to'liq rasmiy nomi",
      'Fakultet, kafedra va fan nomi',
      'Markazda yirik shriftda «KURS ISHI» va aniq mavzu',
      "O'ng blokda: Bajaruvchi (kurs, guruh, F.I.Sh.) va Ilmiy rahbar (unvoni, F.I.Sh.)",
      'Baholash / imzo / sana satrlari hamda pastki qismda shahar va yil',
    ],
  },
  {
    order: '02',
    name: 'Mundarija (Reja)',
    recommendedPages: '1 bet',
    pageBreakRule: 'Yangi sahifadan',
    purpose: "Ishning mantiqiy tuzilmasini va har bir bo'limning boshlanish sahifa raqamini ko'rsatadi.",
    mustInclude: [
      'KIRISH',
      'I BOB, II BOB (va III bob) hamda ularning 1.1, 1.2, 2.1, 2.2... paragraflari',
      'XULOSA VA TAKLIFLAR',
      "FOYDALANILGAN ADABIYOTLAR RO'YXATI",
      'ILOVALAR (agar mavjud bo‘lsa)',
    ],
  },
  {
    order: '03',
    name: 'Kirish',
    recommendedPages: '2 – 3 bet',
    pageBreakRule: 'Yangi sahifadan',
    purpose: 'Tadqiqotning ilmiy asosini, muammoning dolzarbligi va metodologik apparatini belgilab beradi.',
    mustInclude: [
      '1. Mavzuning dolzarbligi',
      "2. Muammoning o'rganilganlik darajasi (mahalliy va xorijiy olimlar)",
      '3. Tadqiqot maqsadi',
      '4. Tadqiqot vazifalari (4–6 ta, boblar bilan bog‘langan)',
      '5. Tadqiqot obyekti va predmeti',
      '6. Tadqiqot metodlari (tizimli, qiyosiy, statistik tahlil va b.)',
      '7. Ishning nazariy va amaliy ahamiyati',
      '8. Kurs ishining tuzilishi va hajmi tavsifi',
    ],
  },
  {
    order: '04',
    name: 'I bob · Nazariy-uslubiy asoslar',
    recommendedPages: '8 – 12 bet',
    pageBreakRule: 'Yangi sahifadan',
    purpose: "Mavzuga oid asosiy tushunchalar, ilmiy maktablar, tasniflar va normativ-huquqiy bazani yoritadi.",
    mustInclude: [
      '2–3 ta paragraf (1.1, 1.2, ...)',
      'Ilmiy atamalar va mualliflar qarashlarining qiyosiy tahlili',
      'Matn ichida kvadrat qavsda havolalar ([1], [4, 22-b.])',
      "Bob yakunida I bob bo'yicha qisqacha xulosa",
    ],
  },
  {
    order: '05',
    name: 'II bob · Tahliliy va amaliy qism',
    recommendedPages: '10 – 14 bet',
    pageBreakRule: 'Yangi sahifadan',
    purpose: "Tanlangan obyekt, soha yoki real ma'lumotlar asosida holatni chuqur tahlil qiladi va muammolarni aniqlaydi.",
    mustInclude: [
      '2–3 ta paragraf (2.1, 2.2, ...)',
      "Statistik ko'rsatkichlar, dinamika va solishtirma jadvallar",
      'Rasm/diagrammalar bilan ko‘rgazmali tahlil',
      "Mavjud kamchiliklar va ularning sabablari tahlili + bob xulosasi",
    ],
  },
  {
    order: '06',
    name: 'III bob · Takomillashtirish va takliflar (3 bobli ishda)',
    recommendedPages: '6 – 9 bet',
    pageBreakRule: 'Yangi sahifadan',
    purpose: 'Aniqlangan muammolarni hal etish mexanizmlari, xorijiy tajribani tatbiq etish va amaliy tavsiyalar ishlab chiqadi.',
    mustInclude: [
      'Aniq chora-tadbirlar va yechimlar modeli',
      'Iqtisodiy / ijtimoiy / texnik samaradorlik bahosi',
      'Istiqbolli rivojlanish ssenariylari + bob xulosasi',
    ],
  },
  {
    order: '07',
    name: 'Xulosa va takliflar',
    recommendedPages: '2 – 3 bet',
    pageBreakRule: 'Yangi sahifadan',
    purpose: "Kirishda qo'yilgan barcha vazifalar bo'yicha yakuniy natijalarni umumlashtiradi va amaliy takliflar beradi.",
    mustInclude: [
      'Har bir vazifa va bob bo‘yicha mantiqiy yakunlar',
      'Raqamlangan aniq amaliy taklif va tavsiyalar',
      'Yangi manbalar yoki iqtiboslar kiritilmaydi',
    ],
  },
  {
    order: '08',
    name: "Foydalanilgan adabiyotlar ro'yxati",
    recommendedPages: '1 – 2 bet',
    pageBreakRule: 'Yangi sahifadan',
    purpose: "Ishda foydalanilgan barcha rasmiy, ilmiy va elektron manbalarning GOST / O'zDST ro'yxati.",
    mustInclude: [
      'Normativ-huquqiy hujjatlar (Qonun, Farmon, Qarorlar)',
      'Darsliklar, o‘quv qo‘llanmalar va monografiyalar',
      'Ilmiy maqolalar, tezislar va rasmiy statistik/internet manbalari',
    ],
  },
];

export const COURSEWORK_DEFENSE_CRITERIA: CourseworkDefenseCriteria[] = [
  {
    criterion: "Mavzuning dolzarbligi va reja to'liqligi",
    maxPoints: 20,
    description: 'Kirishdagi barcha metodologik elementlar va boblarga mos reja tuzilganligi.',
  },
  {
    criterion: 'Nazariy va amaliy tahlil chuqurligi',
    maxPoints: 30,
    description: "Zamonaviy adabiyotlar, real raqamlar, jadvallar va asosli mualliflik xulosalari.",
  },
  {
    criterion: "O'zDST / GOST rasmiylashtirish sifati",
    maxPoints: 20,
    description: '14 pt Times New Roman, 1.5 interval, 3×2×1.5×2 sm hoshiya, havolalar va adabiyotlar.',
  },
  {
    criterion: 'Himoya nutqi, slayd va savollarga javob',
    maxPoints: 30,
    description: "3–5 daqiqalik lo'nda taqdimot, erkin nutq va komissiya savollariga asosli javob.",
  },
];

export const COURSEWORK_CHECKLIST: CourseworkChecklistItem[] = [
  {
    id: 'chk_titul',
    category: 'Tuzilma',
    text: "Titul varag'ida OTM, fakultet, kafedra, fan, mavzu, guruh va ilmiy rahbar to'g'ri yozilgan (1-betda raqam yo'q).",
  },
  {
    id: 'chk_intro',
    category: 'Kirish',
    text: 'Kirishda dolzarblik, maqsad, vazifalar, obyekt, predmet, metodlar, ahamiyat va tuzilish mavjud.',
  },
  {
    id: 'chk_format',
    category: 'Formatlash',
    text: 'Asosiy matn Times New Roman 14 pt, 1.5 interval, 1.25 sm xatboshi va Justify usulida.',
  },
  {
    id: 'chk_margins',
    category: 'Sahifa',
    text: "Hoshiyalar chapdan 3 sm, o'ngdan 1.5 sm, yuqori/pastdan 2 sm; har bir bob yangi sahifadan boshlangan.",
  },
  {
    id: 'chk_citations',
    category: 'Havolalar',
    text: "Matn ichida [1], [3, 45-b.] ko'rinishidagi havolalar adabiyotlar ro'yxatiga mos keladi.",
  },
  {
    id: 'chk_tables',
    category: 'Jadvallar',
    text: "Jadvallar ustida o'ng tomonda «1-jadval...», rasmlar ostida markazda «1-rasm...» yozilgan.",
  },
  {
    id: 'chk_conclusion',
    category: 'Yakun',
    text: 'Xulosada kirishdagi vazifalarga mos yakunlar va amaliy takliflar berilgan; kamida 12+ manba mavjud.',
  },
];
