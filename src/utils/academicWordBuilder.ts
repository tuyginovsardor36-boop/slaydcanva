import { AcademicWordStyle, AiLanguage, WordDocumentData } from '../types/editor';
import { TemplateMetadata } from './templateBuilders';

export interface AcademicDocChapterSection {
  code?: string;
  title: string;
  paragraphs: string[];
}

export interface AcademicDocChapter {
  code?: string;
  title: string;
  sections: AcademicDocChapterSection[];
  chapterSummary?: string;
}

export interface GeneratedAcademicDocData {
  docKind?: 'independent_work' | 'course_work' | 'essay_article';
  title?: string;
  subtitle?: string;
  ministryHeader?: string;
  abstract?: string;
  keywords?: string[];
  topicImages?: string[];
  planOutline?: Array<{ code?: string; title: string }>;
  introduction?: {
    relevance?: string;
    priorResearch?: string;
    goal?: string;
    tasks?: string[];
    object?: string;
    subjectMatter?: string;
    methods?: string;
    significance?: string;
    structureOverview?: string;
  };
  chapters?: AcademicDocChapter[];
  comparisonTable?: {
    caption?: string;
    headers?: string[];
    rows?: string[][];
  };
  conclusion?: string[];
  recommendations?: string[];
  references?: string[];
}

interface WordLocaleStrings {
  ministryDefault: string;
  institutionDefault: string;
  cityDefault: string;
  docDefaultTitle: string;
  courseWork: string;
  independentWork: string;
  essay: string;
  thesis: string;
  article: string;
  faculty: string;
  department: string;
  subject: string;
  subjectCourseworkLine: (subj: string) => string;
  topic: string;
  author: string;
  essayAuthor: string;
  course: string;
  group: string;
  advisor: string;
  reviewer: string;
  defenseLine: string;
  abstract: string;
  keywords: string;
  toc: string;
  intro: string;
  conclusion: string;
  conclusionCoursework: string;
  recommendationsIntro: string;
  references: string;
  chapterCode: (idx: number) => string;
  chapterSummaryLabel: string;
  relevance: string;
  priorResearch: string;
  goal: string;
  tasksIntro: string;
  object: string;
  subjectMatter: string;
  methods: string;
  significance: string;
  structureOverview: string;
  figLabel: (num: number, caption: string) => string;
  figFallback: string;
  figSectionSuffix: string;
  figPracticalSuffix: string;
}

const WORD_LOCALES: Record<AiLanguage, WordLocaleStrings> = {
  uz: {
    ministryDefault: "O'ZBEKISTON RESPUBLIKASI OLIY TA'LIM, FAN VA INNOVATSIYALAR VAZIRLIGI",
    institutionDefault: "Oliy ta'lim muassasasi",
    cityDefault: 'Toshkent',
    docDefaultTitle: 'Ilmiy ish',
    courseWork: 'KURS ISHI',
    independentWork: 'MUSTAQIL ISH',
    essay: 'TAHLILIY ESSE',
    thesis: 'ILMIY TEZIS',
    article: 'ILMIY MAQOLA',
    faculty: 'Fakultet',
    department: 'Kafedra',
    subject: 'Fan',
    subjectCourseworkLine: (subj) => `«${subj}» fanidan`,
    topic: 'Mavzu',
    author: 'Bajardi',
    essayAuthor: 'Muallif',
    course: 'Kurs',
    group: 'Guruh',
    advisor: 'Ilmiy rahbar',
    reviewer: 'Tekshiruvchi',
    defenseLine: 'Bahosi: _________   Imzo: _________   Sana: ____.____.202__ y.',
    abstract: 'Annotatsiya.',
    keywords: "Kalit so'zlar",
    toc: 'MUNDARIJA',
    intro: 'KIRISH',
    conclusion: 'XULOSA',
    conclusionCoursework: 'XULOSA VA TAKLIFLAR',
    recommendationsIntro:
      'Tadqiqot natijalari hamda nazariy-amaliy tahlillar asosida quyidagi taklif va tavsiyalar ishlab chiqildi:',
    references: "FOYDALANILGAN ADABIYOTLAR RO'YXATI",
    chapterCode: (idx) => `${idx + 1}-BOB.`,
    chapterSummaryLabel: "Bob bo'yicha xulosa.",
    relevance: 'Mavzuning dolzarbligi.',
    priorResearch: "Muammoning o'rganilganlik darajasi.",
    goal: 'Tadqiqot maqsadi.',
    tasksIntro: "Qo'yilgan maqsadga erishish uchun quyidagi asosiy vazifalar belgilandi:",
    object: 'Tadqiqot obyekti.',
    subjectMatter: 'Tadqiqot predmeti.',
    methods: 'Tadqiqot metodlari.',
    significance: 'Ishning nazariy va amaliy ahamiyati.',
    structureOverview: 'Kurs ishining tuzilishi va hajmi.',
    figLabel: (num, caption) => `${num}-rasm. ${caption}`,
    figFallback: 'Mavzuga oid illyustrativ tasvir',
    figSectionSuffix: 'vizual illyustratsiya',
    figPracticalSuffix: 'amaliy tasvir',
  },
  ru: {
    ministryDefault: 'МИНИСТЕРСТВО ВЫСШЕГО ОБРАЗОВАНИЯ, НАУКИ И ИННОВАЦИЙ',
    institutionDefault: 'Высшее учебное заведение',
    cityDefault: 'Ташкент',
    docDefaultTitle: 'Научная работа',
    courseWork: 'КУРСОВАЯ РАБОТА',
    independentWork: 'САМОСТОЯТЕЛЬНАЯ РАБОТА',
    essay: 'АНАЛИТИЧЕСКОЕ ЭССЕ',
    thesis: 'НАУЧНЫЕ ТЕЗИСЫ',
    article: 'НАУЧНАЯ СТАТЬЯ',
    faculty: 'Факультет',
    department: 'Кафедра',
    subject: 'Дисциплина',
    subjectCourseworkLine: (subj) => `по дисциплине «${subj}»`,
    topic: 'Тема',
    author: 'Выполнил(а)',
    essayAuthor: 'Автор',
    course: 'Курс',
    group: 'Группа',
    advisor: 'Научный руководитель',
    reviewer: 'Проверил(а)',
    defenseLine: 'Оценка: _________   Подпись: _________   Дата: ____.____.202__ г.',
    abstract: 'Аннотация.',
    keywords: 'Ключевые слова',
    toc: 'СОДЕРЖАНИЕ',
    intro: 'ВВЕДЕНИЕ',
    conclusion: 'ЗАКЛЮЧЕНИЕ',
    conclusionCoursework: 'ЗАКЛЮЧЕНИЕ И ПРЕДЛОЖЕНИЯ',
    recommendationsIntro:
      'На основе проведённого исследования сформулированы следующие практические рекомендации:',
    references: 'СПИСОК ИСПОЛЬЗОВАННОЙ ЛИТЕРАТУРЫ',
    chapterCode: (idx) => `ГЛАВА ${idx + 1}.`,
    chapterSummaryLabel: 'Выводы по главе.',
    relevance: 'Актуальность темы.',
    priorResearch: 'Степень изученности проблемы.',
    goal: 'Цель исследования.',
    tasksIntro: 'Для достижения поставленной цели были определены следующие основные задачи:',
    object: 'Объект исследования.',
    subjectMatter: 'Предмет исследования.',
    methods: 'Методы исследования.',
    significance: 'Теоретическая и практическая значимость работы.',
    structureOverview: 'Структура и объём работы.',
    figLabel: (num, caption) => `Рис. ${num}. ${caption}`,
    figFallback: 'Иллюстрация по теме исследования',
    figSectionSuffix: 'визуальная иллюстрация',
    figPracticalSuffix: 'практическая иллюстрация',
  },
  en: {
    ministryDefault: 'HIGHER EDUCATION AND RESEARCH INSTITUTION',
    institutionDefault: 'University / Higher Education Institution',
    cityDefault: 'Tashkent',
    docDefaultTitle: 'Academic Paper',
    courseWork: 'COURSEWORK PAPER',
    independentWork: 'INDEPENDENT RESEARCH PAPER',
    essay: 'ANALYTICAL ESSAY',
    thesis: 'CONFERENCE ABSTRACT',
    article: 'RESEARCH ARTICLE',
    faculty: 'Faculty',
    department: 'Department',
    subject: 'Course',
    subjectCourseworkLine: (subj) => `Course: ${subj}`,
    topic: 'Topic',
    author: 'Prepared by',
    essayAuthor: 'Author',
    course: 'Year',
    group: 'Group',
    advisor: 'Academic Advisor',
    reviewer: 'Instructor',
    defenseLine: 'Grade: _________   Signature: _________   Date: ____/____/202__',
    abstract: 'Abstract.',
    keywords: 'Keywords',
    toc: 'TABLE OF CONTENTS',
    intro: 'INTRODUCTION',
    conclusion: 'CONCLUSION',
    conclusionCoursework: 'CONCLUSION AND RECOMMENDATIONS',
    recommendationsIntro:
      'Based on the research findings, the following practical recommendations are proposed:',
    references: 'REFERENCES',
    chapterCode: (idx) => `CHAPTER ${idx + 1}.`,
    chapterSummaryLabel: 'Chapter summary.',
    relevance: 'Relevance of the topic.',
    priorResearch: 'Literature review.',
    goal: 'Research objective.',
    tasksIntro: 'To achieve the stated objective, the following key tasks were defined:',
    object: 'Object of research.',
    subjectMatter: 'Subject of research.',
    methods: 'Research methodology.',
    significance: 'Theoretical and practical significance.',
    structureOverview: 'Structure of the paper.',
    figLabel: (num, caption) => `Figure ${num}. ${caption}`,
    figFallback: 'Topic illustration',
    figSectionSuffix: 'visual illustration',
    figPracticalSuffix: 'illustrative figure',
  },
  tr: {
    ministryDefault: 'YÜKSEKÖĞRETİM VE AKADEMİK ARAŞTIRMALAR KURUMU',
    institutionDefault: 'Yükseköğretim Kurumu',
    cityDefault: 'İstanbul',
    docDefaultTitle: 'Akademik Çalışma',
    courseWork: 'DÖNEM ÖDEVİ',
    independentWork: 'BAĞIMSIZ ARAŞTIRMA ÖDEVİ',
    essay: 'ANALİTİK DENEME',
    thesis: 'BİLDİRİ ÖZETİ',
    article: 'BİLİMSEL MAKALE',
    faculty: 'Fakülte',
    department: 'Bölüm',
    subject: 'Ders',
    subjectCourseworkLine: (subj) => `${subj} dersi kapsamında`,
    topic: 'Konu',
    author: 'Hazırlayan',
    essayAuthor: 'Yazar',
    course: 'Sınıf',
    group: 'Grup',
    advisor: 'Danışman',
    reviewer: 'Öğretim Üyesi',
    defenseLine: 'Not: _________   İmza: _________   Tarih: ____.____.202__',
    abstract: 'Özet.',
    keywords: 'Anahtar kelimeler',
    toc: 'İÇİNDEKİLER',
    intro: 'GİRİŞ',
    conclusion: 'SONUÇ',
    conclusionCoursework: 'SONUÇ VE ÖNERİLER',
    recommendationsIntro:
      'Araştırma bulguları doğrultusunda aşağıdaki somut uygulama önerileri geliştirilmiştir:',
    references: 'KAYNAKÇA',
    chapterCode: (idx) => `BÖLÜM ${idx + 1}.`,
    chapterSummaryLabel: 'Bölüm özeti.',
    relevance: 'Konunun önemi.',
    priorResearch: 'Literatür özeti.',
    goal: 'Araştırmanın amacı.',
    tasksIntro: 'Belirlenen amaca ulaşmak için aşağıdaki temel görevler tanımlanmıştır:',
    object: 'Araştırmanın nesnesi.',
    subjectMatter: 'Araştırmanın konusu.',
    methods: 'Araştırma yöntemleri.',
    significance: 'Çalışmanın teorik ve pratik önemi.',
    structureOverview: 'Çalışmanın yapısı.',
    figLabel: (num, caption) => `Şekil ${num}. ${caption}`,
    figFallback: 'Konuya ait görsel',
    figSectionSuffix: 'görsel anlatım',
    figPracticalSuffix: 'örnek görsel',
  },
};

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderIndentedParagraph(text: string, justify = true): string {
  const clean = text.trim();
  if (!clean) return '';
  return `<p style="text-align:${justify ? 'justify' : 'left'};text-indent:1.25cm;line-height:1.5;margin:0 0 8pt 0;">${escapeHtml(clean)}</p>`;
}

function renderTopicFigure(
  src: string,
  figNumber: number,
  captionText: string,
  loc: WordLocaleStrings
): string {
  const safeCaption = escapeHtml(captionText.trim() || loc.figFallback);
  return [
    `<figure class="doc-figure" style="margin:14pt 0 14pt 0;text-align:center;">`,
    `<p style="text-align:center;margin:0 0 6pt 0;"><img src="${src}" alt="${safeCaption}" style="max-width:86%;max-height:280px;width:auto;height:auto;display:inline-block;border-radius:4px;" /></p>`,
    `<p class="doc-figure-caption" style="text-align:center;font-style:italic;font-size:11pt;color:#475569;margin:0;">${escapeHtml(loc.figLabel(figNumber, safeCaption))}</p>`,
    `</figure>`,
  ].join('');
}

export function buildAcademicWordDocument(
  data: GeneratedAcademicDocData,
  meta: TemplateMetadata,
  serviceId: 'independent_work_word' | 'course_work_word' | 'essay_article_word',
  style: AcademicWordStyle = 'classic_otm'
): { wordDoc: WordDocumentData; docTitle: string } {
  const lang: AiLanguage = meta.language || 'uz';
  const loc = WORD_LOCALES[lang] || WORD_LOCALES.uz;

  const docTitle = (data.title || loc.docDefaultTitle).trim();
  const isCourseWork = serviceId === 'course_work_word';
  const isEssayOrArticle = serviceId === 'essay_article_word';

  const ministry = (data.ministryHeader || loc.ministryDefault).toUpperCase();
  const institution = (meta.institution || loc.institutionDefault).trim();
  const faculty = (meta.faculty || '').trim();
  const department = (meta.department || '').trim();
  const subject = (meta.subject || '').trim();
  const course = (meta.course || '').trim();
  const groupName = (meta.groupName || '').trim();
  const authorName = (meta.authorName || '____________________').trim();
  const teacher = (meta.teacher || '____________________').trim();
  const city = (meta.city || loc.cityDefault).trim();
  const academicYear = (meta.academicYear || '2025–2026').trim();

  const topicImages = Array.isArray(data.topicImages)
    ? data.topicImages.filter((src) => typeof src === 'string' && src.trim().length > 0)
    : [];

  const workTypeTitle = isCourseWork
    ? loc.courseWork
    : isEssayOrArticle
      ? style === 'analytical_essay'
        ? loc.essay
        : style === 'conference_thesis'
          ? loc.thesis
          : loc.article
      : loc.independentWork;

  const conclusionHeading = isCourseWork ? loc.conclusionCoursework : loc.conclusion;

  const parts: string[] = [];

  if (isEssayOrArticle) {
    const accentHex =
      style === 'imrad_journal' ? '#1E3A8A' : style === 'conference_thesis' ? '#0F766E' : '#111827';
    if (institution || faculty || department) {
      parts.push(
        `<p style="text-align:center;font-size:11pt;color:#475569;margin:0 0 6pt 0;line-height:1.35;">${escapeHtml(
          [institution, faculty, department].filter(Boolean).join(' • ')
        )}</p>`
      );
    }
    parts.push(
      `<p style="text-align:center;font-size:10.5pt;font-weight:bold;letter-spacing:1px;color:${accentHex};margin:0 0 8pt 0;">${escapeHtml(workTypeTitle)}${subject ? ` · ${escapeHtml(subject.toUpperCase())}` : ''}</p>`
    );
    parts.push(
      `<h1 style="text-align:center;color:${accentHex};margin:0 0 10pt 0;line-height:1.25;">${escapeHtml(docTitle)}</h1>`
    );
    if (data.subtitle) {
      parts.push(
        `<p style="text-align:center;font-style:italic;color:#334155;margin:0 0 12pt 0;">${escapeHtml(data.subtitle)}</p>`
      );
    }

    const authorLines: string[] = [];
    if (authorName) authorLines.push(`<strong>${escapeHtml(loc.essayAuthor)}:</strong> ${escapeHtml(authorName)}`);
    if (course) authorLines.push(`<strong>${escapeHtml(loc.course)}:</strong> ${escapeHtml(course)}`);
    if (groupName) authorLines.push(`<strong>${escapeHtml(loc.group)}:</strong> ${escapeHtml(groupName)}`);
    if (teacher) authorLines.push(`<strong>${escapeHtml(loc.advisor)}:</strong> ${escapeHtml(teacher)}`);
    if (authorLines.length > 0) {
      parts.push(
        `<p style="text-align:center;font-size:12pt;color:#1E293B;margin:0 0 14pt 0;line-height:1.45;">${authorLines.join(' &nbsp;|&nbsp; ')}</p>`
      );
    }

    if (data.abstract) {
      parts.push(
        `<p style="text-align:justify;line-height:1.45;margin:0 0 8pt 0;"><strong>${escapeHtml(loc.abstract)}</strong> ${escapeHtml(data.abstract)}</p>`
      );
    }
    if (Array.isArray(data.keywords) && data.keywords.length > 0) {
      parts.push(
        `<p style="text-align:left;line-height:1.45;margin:0 0 14pt 0;"><strong>${escapeHtml(loc.keywords)}:</strong> <em>${escapeHtml(data.keywords.join(', '))}</em></p>`
      );
    }
    parts.push('<hr />');
  } else {
    const isFramed = style === 'framed_academic';
    const isModern = style === 'modern_university';
    const accentHex = isModern ? '#1E3A8A' : '#0F172A';

    const titulTop: string[] = [];
    titulTop.push(
      `<p style="text-align:center;font-weight:bold;font-size:14pt;line-height:1.4;margin:0 0 6pt 0;color:${accentHex};">${escapeHtml(ministry)}</p>`
    );
    titulTop.push(
      `<p style="text-align:center;font-weight:bold;font-size:14pt;line-height:1.4;margin:0 0 12pt 0;color:${accentHex};">${escapeHtml(institution.toUpperCase())}</p>`
    );
    if (faculty) {
      titulTop.push(
        `<p style="text-align:center;font-size:13pt;line-height:1.4;margin:0 0 4pt 0;"><strong>${escapeHtml(loc.faculty)}:</strong> ${escapeHtml(faculty)}</p>`
      );
    }
    if (department) {
      titulTop.push(
        `<p style="text-align:center;font-size:13pt;line-height:1.4;margin:0 0 4pt 0;"><strong>${escapeHtml(loc.department)}:</strong> ${escapeHtml(department)}</p>`
      );
    }
    if (subject) {
      titulTop.push(
        isCourseWork
          ? `<p style="text-align:center;font-size:13pt;line-height:1.4;margin:6pt 0 8pt 0;font-weight:bold;">${escapeHtml(loc.subjectCourseworkLine(subject))}</p>`
          : `<p style="text-align:center;font-size:13pt;line-height:1.4;margin:0 0 8pt 0;"><strong>${escapeHtml(loc.subject)}:</strong> ${escapeHtml(subject)}</p>`
      );
    }

    const titulCenter: string[] = [];
    titulCenter.push(
      `<h1 style="text-align:center;font-weight:bold;font-size:26pt;color:${accentHex};letter-spacing:2px;margin:0 0 16pt 0;">${escapeHtml(workTypeTitle)}</h1>`
    );
    titulCenter.push(
      `<p style="text-align:center;font-weight:bold;font-size:15pt;line-height:1.45;margin:0 0 8pt 0;">${escapeHtml(loc.topic)}: ${escapeHtml(docTitle)}</p>`
    );
    if (data.subtitle) {
      titulCenter.push(
        `<p style="text-align:center;font-style:italic;font-size:12pt;color:#334155;margin:0 0 28pt 0;">${escapeHtml(data.subtitle)}</p>`
      );
    } else {
      titulCenter.push('<p style="margin:0 0 28pt 0;">&nbsp;</p>');
    }

    const rightBlockLines: string[] = [];
    rightBlockLines.push(`<strong>${escapeHtml(loc.author)}:</strong> ${escapeHtml(authorName)}`);
    if (course) {
      rightBlockLines.push(`<strong>${escapeHtml(loc.course)}:</strong> ${escapeHtml(course)}`);
    }
    if (groupName) {
      rightBlockLines.push(`<strong>${escapeHtml(loc.group)}:</strong> ${escapeHtml(groupName)}`);
    }
    rightBlockLines.push(
      `<strong>${escapeHtml(isCourseWork ? loc.advisor : loc.reviewer)}:</strong> ${escapeHtml(teacher)}`
    );
    if (isCourseWork) {
      rightBlockLines.push(`<span style="font-size:11.5pt;color:#334155;">${escapeHtml(loc.defenseLine)}</span>`);
    }

    const signoffHtml =
      `<div class="doc-titul-signoff" style="width:54%;margin-left:46%;text-align:left;">` +
      rightBlockLines
        .map(
          (line) =>
            `<p style="text-align:left;font-size:13pt;line-height:1.55;margin:0 0 5pt 0;">${line}</p>`
        )
        .join('') +
      `</div>`;
    titulCenter.push(signoffHtml);

    const titulBottom: string[] = [];
    titulBottom.push(
      `<p style="text-align:center;font-weight:bold;font-size:14pt;margin:0 0 4pt 0;">${escapeHtml(city)} – ${escapeHtml(academicYear)}</p>`
    );

    parts.push(
      `<div class="doc-titul-page${isFramed ? ' doc-titul-framed' : ''}" style="width:100%;min-height:970px;display:flex;flex-direction:column;justify-content:space-between;box-sizing:border-box;">` +
        `<div class="doc-titul-top">${titulTop.join('')}</div>` +
        `<div class="doc-titul-center" style="margin:auto 0;padding:20px 0;">${titulCenter.join('')}</div>` +
        `<div class="doc-titul-bottom">${titulBottom.join('')}</div>` +
      `</div>`
    );

    parts.push('<hr class="doc-page-break" />');

    const tocLines: string[] = [];
    const actualChapters = Array.isArray(data.chapters) ? data.chapters : [];
    tocLines.push(`<h2 style="text-align:center;margin:0 0 18pt 0;">${escapeHtml(loc.toc)}</h2>`);
    tocLines.push(`<p style="text-align:left;line-height:1.7;margin:0 0 6pt 0;"><strong>${escapeHtml(loc.intro)}</strong></p>`);
    if (actualChapters.length > 0) {
      actualChapters.forEach((ch, idx) => {
        const chCode = ch.code || loc.chapterCode(idx);
        tocLines.push(
          `<p style="text-align:left;line-height:1.7;margin:8pt 0 4pt 0;"><strong>${escapeHtml(chCode)} ${escapeHtml(ch.title)}</strong></p>`
        );
        (ch.sections || []).forEach((sec, sIdx) => {
          const secCode = sec.code || `${idx + 1}.${sIdx + 1}.`;
          tocLines.push(
            `<p style="text-align:left;line-height:1.65;margin:0 0 4pt 20pt;">${escapeHtml(secCode)} ${escapeHtml(sec.title)}</p>`
          );
        });
      });
    } else if (Array.isArray(data.planOutline) && data.planOutline.length > 0) {
      data.planOutline.forEach((item) => {
        const codeStr = (item.code || '').trim();
        const isChapterRow =
          /bob|qism|глав|раздел|chapter|part|bölüm|kısım/i.test(codeStr) || /^[IVX]+\.?$/i.test(codeStr);
        const prefix = codeStr ? `${escapeHtml(codeStr)} ` : '';
        tocLines.push(
          `<p style="text-align:left;line-height:1.65;margin:${isChapterRow ? '8pt 0 4pt 0' : '0 0 4pt 20pt'};">${isChapterRow ? `<strong>${prefix}${escapeHtml(item.title)}</strong>` : `${prefix}${escapeHtml(item.title)}`}</p>`
        );
      });
    }
    tocLines.push(`<p style="text-align:left;line-height:1.7;margin:8pt 0 6pt 0;"><strong>${escapeHtml(conclusionHeading)}</strong></p>`);
    tocLines.push(
      `<p style="text-align:left;line-height:1.7;margin:0 0 8pt 0;"><strong>${escapeHtml(loc.references)}</strong></p>`
    );

    parts.push(`<div class="doc-toc-page" style="width:100%;min-height:920px;box-sizing:border-box;">${tocLines.join('')}</div>`);
    parts.push('<hr class="doc-page-break" />');
  }

  // INTRODUCTION
  const intro = data.introduction || {};
  parts.push(`<h2 style="text-align:center;margin:0 0 12pt 0;">${escapeHtml(loc.intro)}</h2>`);
  if (intro.relevance) {
    parts.push(renderIndentedParagraph(`${loc.relevance} ${intro.relevance}`));
  }
  if (intro.priorResearch) {
    parts.push(renderIndentedParagraph(`${loc.priorResearch} ${intro.priorResearch}`));
  }
  if (intro.goal) {
    parts.push(renderIndentedParagraph(`${loc.goal} ${intro.goal}`));
  }
  if (Array.isArray(intro.tasks) && intro.tasks.length > 0) {
    parts.push(renderIndentedParagraph(loc.tasksIntro));
    parts.push('<ul>');
    intro.tasks.forEach((task) => {
      if (task && task.trim()) {
        parts.push(`<li style="text-align:justify;line-height:1.5;">${escapeHtml(task.trim())}</li>`);
      }
    });
    parts.push('</ul>');
  }
  if (intro.object) {
    parts.push(renderIndentedParagraph(`${loc.object} ${intro.object}`));
  }
  if (intro.subjectMatter) {
    parts.push(renderIndentedParagraph(`${loc.subjectMatter} ${intro.subjectMatter}`));
  }
  if (intro.methods) {
    parts.push(renderIndentedParagraph(`${loc.methods} ${intro.methods}`));
  }
  if (intro.significance) {
    parts.push(renderIndentedParagraph(`${loc.significance} ${intro.significance}`));
  }
  if (intro.structureOverview) {
    parts.push(renderIndentedParagraph(`${loc.structureOverview} ${intro.structureOverview}`));
  }

  // CHAPTERS / SECTIONS + EMBEDDED TOPIC FIGURES
  const chapters = Array.isArray(data.chapters) ? data.chapters : [];
  let figureIndex = 0;

  chapters.forEach((chapter, cIdx) => {
    if (!isEssayOrArticle) {
      parts.push('<hr class="doc-page-break" />');
    }
    const chapterHeading = `${chapter.code ? `${chapter.code}. ` : `${loc.chapterCode(cIdx)} `}${chapter.title}`;
    parts.push(
      `<h2 style="text-align:center;margin:0 0 12pt 0;">${escapeHtml(chapterHeading.toUpperCase())}</h2>`
    );
    const sections = Array.isArray(chapter.sections) ? chapter.sections : [];
    sections.forEach((sec, sIdx) => {
      const secHeading = `${sec.code ? `${sec.code}. ` : `${cIdx + 1}.${sIdx + 1}. `}${sec.title}`;
      parts.push(`<h3 style="text-align:left;margin:14pt 0 8pt 0;">${escapeHtml(secHeading)}</h3>`);
      (sec.paragraphs || []).forEach((p) => {
        if (p && p.trim()) {
          parts.push(renderIndentedParagraph(p));
        }
      });
      if (sIdx === 0 && figureIndex < topicImages.length) {
        const imgSrc = topicImages[figureIndex];
        figureIndex += 1;
        parts.push(
          renderTopicFigure(
            imgSrc,
            figureIndex,
            `${sec.title || chapter.title} — ${loc.figSectionSuffix}`,
            loc
          )
        );
      }
    });
    if (chapter.chapterSummary && chapter.chapterSummary.trim()) {
      parts.push(renderIndentedParagraph(`${loc.chapterSummaryLabel} ${chapter.chapterSummary}`));
    }
  });

  if (figureIndex < topicImages.length) {
    const imgSrc = topicImages[figureIndex];
    figureIndex += 1;
    parts.push(renderTopicFigure(imgSrc, figureIndex, `${docTitle} — ${loc.figPracticalSuffix}`, loc));
  }

  // ANALYTICAL COMPARISON TABLE
  const tbl = data.comparisonTable;
  if (tbl && Array.isArray(tbl.headers) && tbl.headers.length > 0 && Array.isArray(tbl.rows) && tbl.rows.length > 0) {
    if (tbl.caption) {
      parts.push(
        `<p style="text-align:right;font-style:italic;margin:14pt 0 4pt 0;">${escapeHtml(tbl.caption)}</p>`
      );
    }
    parts.push('<table><thead><tr>');
    tbl.headers.forEach((h) => {
      parts.push(`<th>${escapeHtml(h)}</th>`);
    });
    parts.push('</tr></thead><tbody>');
    tbl.rows.forEach((row) => {
      if (Array.isArray(row) && row.length > 0) {
        parts.push('<tr>');
        tbl.headers!.forEach((_, idx) => {
          parts.push(`<td>${escapeHtml(row[idx] ?? '')}</td>`);
        });
        parts.push('</tr>');
      }
    });
    parts.push('</tbody></table>');
  }

  // CONCLUSION & RECOMMENDATIONS
  const conclusion = Array.isArray(data.conclusion) ? data.conclusion : [];
  const recommendations = Array.isArray(data.recommendations)
    ? data.recommendations.filter((r) => typeof r === 'string' && r.trim().length > 0)
    : [];
  if (conclusion.length > 0 || recommendations.length > 0) {
    if (!isEssayOrArticle) {
      parts.push('<hr class="doc-page-break" />');
    }
    parts.push(`<h2 style="text-align:center;margin:0 0 12pt 0;">${escapeHtml(conclusionHeading)}</h2>`);
    conclusion.forEach((p) => {
      if (p && p.trim()) {
        parts.push(renderIndentedParagraph(p));
      }
    });
    if (recommendations.length > 0) {
      parts.push(renderIndentedParagraph(loc.recommendationsIntro));
      parts.push('<ol>');
      recommendations.forEach((rec) => {
        parts.push(`<li style="text-align:justify;line-height:1.5;margin-bottom:5pt;">${escapeHtml(rec.trim())}</li>`);
      });
      parts.push('</ol>');
    }
  }

  // REFERENCES
  const refs = Array.isArray(data.references) ? data.references : [];
  if (refs.length > 0) {
    if (!isEssayOrArticle) {
      parts.push('<hr class="doc-page-break" />');
    }
    parts.push(
      `<h2 style="text-align:center;margin:0 0 12pt 0;">${escapeHtml(loc.references)}</h2>`
    );
    parts.push('<ol>');
    refs.forEach((ref) => {
      if (ref && ref.trim()) {
        parts.push(`<li style="text-align:justify;line-height:1.5;margin-bottom:5pt;">${escapeHtml(ref.trim())}</li>`);
      }
    });
    parts.push('</ol>');
  }

  return {
    docTitle,
    wordDoc: {
      html: parts.join('\n'),
      fontFamily: 'Times New Roman, Times, serif',
      fontSize: 18,
      marginPreset: 'gost_academic',
    },
  };
}
