import { AcademicWordStyle, WordDocumentData } from '../types/editor';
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
  };
  chapters?: AcademicDocChapter[];
  comparisonTable?: {
    caption?: string;
    headers?: string[];
    rows?: string[][];
  };
  conclusion?: string[];
  references?: string[];
}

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

function renderTopicFigure(src: string, figNumber: number, captionText: string): string {
  const safeCaption = escapeHtml(captionText.trim() || "Mavzuga oid illyustrativ tasvir");
  return [
    `<figure class="doc-figure" style="margin:14pt 0 14pt 0;text-align:center;">`,
    `<p style="text-align:center;margin:0 0 6pt 0;"><img src="${src}" alt="${safeCaption}" style="max-width:86%;max-height:280px;width:auto;height:auto;display:inline-block;border-radius:4px;" /></p>`,
    `<p style="text-align:center;font-style:italic;font-size:11pt;color:#475569;margin:0;">${figNumber}-rasm. ${safeCaption}</p>`,
    `</figure>`,
  ].join('');
}

export function buildAcademicWordDocument(
  data: GeneratedAcademicDocData,
  meta: TemplateMetadata,
  serviceId: 'independent_work_word' | 'course_work_word' | 'essay_article_word',
  style: AcademicWordStyle = 'classic_otm'
): { wordDoc: WordDocumentData; docTitle: string } {
  const docTitle = (data.title || 'Ilmiy ish').trim();
  const isCourseWork = serviceId === 'course_work_word';
  const isEssayOrArticle = serviceId === 'essay_article_word';

  const ministry = (
    data.ministryHeader ||
    "O'ZBEKISTON RESPUBLIKASI OLIY TA'LIM, FAN VA INNOVATSIYALAR VAZIRLIGI"
  ).toUpperCase();
  const institution = (meta.institution || "Oliy ta'lim muassasasi").trim();
  const faculty = (meta.faculty || '').trim();
  const department = (meta.department || '').trim();
  const subject = (meta.subject || '').trim();
  const course = (meta.course || '').trim();
  const groupName = (meta.groupName || '').trim();
  const authorName = (meta.authorName || '__________________').trim();
  const teacher = (meta.teacher || '__________________').trim();
  const city = (meta.city || 'Toshkent').trim();
  const academicYear = (meta.academicYear || '2025–2026').trim();

  const topicImages = Array.isArray(data.topicImages)
    ? data.topicImages.filter((src) => typeof src === 'string' && src.trim().length > 0)
    : [];

  const workTypeTitle = isCourseWork
    ? 'KURS ISHI'
    : isEssayOrArticle
      ? style === 'analytical_essay'
        ? 'TAHLILIY ESSE'
        : style === 'conference_thesis'
          ? 'ILMIY TEZIS'
          : 'ILMIY MAQOLA'
      : 'MUSTAQIL ISH';

  const parts: string[] = [];

  if (isEssayOrArticle) {
    // Editorial / Journal Header for Essay / Article / Thesis
    const accentHex = style === 'imrad_journal' ? '#1E3A8A' : style === 'conference_thesis' ? '#0F766E' : '#111827';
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
    if (authorName) authorLines.push(`<strong>Muallif:</strong> ${escapeHtml(authorName)}`);
    if (course) authorLines.push(`<strong>Kurs:</strong> ${escapeHtml(course)}`);
    if (groupName) authorLines.push(`<strong>Guruh:</strong> ${escapeHtml(groupName)}`);
    if (teacher) authorLines.push(`<strong>Ilmiy rahbar:</strong> ${escapeHtml(teacher)}`);
    if (authorLines.length > 0) {
      parts.push(
        `<p style="text-align:center;font-size:12pt;color:#1E293B;margin:0 0 14pt 0;line-height:1.45;">${authorLines.join(' &nbsp;|&nbsp; ')}</p>`
      );
    }

    if (data.abstract) {
      parts.push(
        `<p style="text-align:justify;line-height:1.45;margin:0 0 8pt 0;"><strong>Annotatsiya.</strong> ${escapeHtml(data.abstract)}</p>`
      );
    }
    if (Array.isArray(data.keywords) && data.keywords.length > 0) {
      parts.push(
        `<p style="text-align:left;line-height:1.45;margin:0 0 14pt 0;"><strong>Kalit so'zlar:</strong> <em>${escapeHtml(data.keywords.join(', '))}</em></p>`
      );
    }
    parts.push('<hr />');
  } else {
    // Formal Uzbekistan OTM Full-Page Titul Varag'i (Mustaqil ish / Kurs ishi)
    const isFramed = style === 'framed_academic';
    const isModern = style === 'modern_university';
    const accentHex = isModern ? '#1E3A8A' : '#0F172A';

    const titulTop: string[] = [];
    if (isFramed) {
      titulTop.push('<hr />');
    }
    titulTop.push(
      `<p style="text-align:center;font-weight:bold;line-height:1.4;margin:0 0 6pt 0;color:${accentHex};">${escapeHtml(ministry)}</p>`
    );
    titulTop.push(
      `<p style="text-align:center;font-weight:bold;line-height:1.4;margin:0 0 10pt 0;color:${accentHex};">${escapeHtml(institution.toUpperCase())}</p>`
    );
    if (faculty) {
      titulTop.push(
        `<p style="text-align:center;line-height:1.4;margin:0 0 4pt 0;"><strong>Fakultet:</strong> ${escapeHtml(faculty)}</p>`
      );
    }
    if (department) {
      titulTop.push(
        `<p style="text-align:center;line-height:1.4;margin:0 0 4pt 0;"><strong>Kafedra:</strong> ${escapeHtml(department)}</p>`
      );
    }
    if (subject) {
      titulTop.push(
        `<p style="text-align:center;line-height:1.4;margin:0 0 8pt 0;"><strong>Fan:</strong> ${escapeHtml(subject)}</p>`
      );
    }

    const titulCenter: string[] = [];
    titulCenter.push(
      `<h1 style="text-align:center;font-weight:bold;font-size:26pt;color:${accentHex};letter-spacing:2px;margin:0 0 14pt 0;">${escapeHtml(workTypeTitle)}</h1>`
    );
    titulCenter.push(
      `<p style="text-align:center;font-weight:bold;font-size:15pt;line-height:1.4;margin:0 0 8pt 0;">Mavzu: ${escapeHtml(docTitle)}</p>`
    );
    if (data.subtitle) {
      titulCenter.push(
        `<p style="text-align:center;font-style:italic;color:#334155;margin:0 0 36pt 0;">${escapeHtml(data.subtitle)}</p>`
      );
    } else {
      titulCenter.push('<p style="margin:0 0 36pt 0;">&nbsp;</p>');
    }

    const rightBlockLines: string[] = [];
    rightBlockLines.push(`<strong>Bajaruvchi:</strong> ${escapeHtml(authorName)}`);
    if (course) {
      rightBlockLines.push(`<strong>Kurs:</strong> ${escapeHtml(course)}`);
    }
    if (groupName) {
      rightBlockLines.push(`<strong>Guruh:</strong> ${escapeHtml(groupName)}`);
    }
    rightBlockLines.push(
      `<strong>${isCourseWork ? 'Ilmiy rahbar' : 'Tekshiruvchi'}:</strong> ${escapeHtml(teacher)}`
    );

    rightBlockLines.forEach((line) => {
      titulCenter.push(
        `<p style="text-align:right;line-height:1.55;margin:0 0 5pt 0;">${line}</p>`
      );
    });

    const titulBottom: string[] = [];
    titulBottom.push(
      `<p style="text-align:center;font-weight:bold;margin:0 0 4pt 0;">${escapeHtml(city)} – ${escapeHtml(academicYear)}</p>`
    );
    if (isFramed) {
      titulBottom.push('<hr />');
    }

    parts.push(
      `<div class="doc-titul-page" style="min-height:1015px;display:flex;flex-direction:column;justify-content:space-between;box-sizing:border-box;">` +
        `<div class="doc-titul-top">${titulTop.join('')}</div>` +
        `<div class="doc-titul-center" style="margin:auto 0;padding:24px 0;">${titulCenter.join('')}</div>` +
        `<div class="doc-titul-bottom">${titulBottom.join('')}</div>` +
      `</div>`
    );

    // Hard page break after Titul page
    parts.push('<hr class="doc-page-break" />');

    // REJA / MUNDARIJA (dedicated page)
    const tocLines: string[] = [];
    tocLines.push('<h2 style="text-align:center;margin:0 0 16pt 0;">MUNDARIJA</h2>');
    tocLines.push('<p style="text-align:left;line-height:1.65;margin:0 0 6pt 0;"><strong>KIRISH</strong></p>');
    const outline = Array.isArray(data.planOutline) ? data.planOutline : [];
    if (outline.length > 0) {
      outline.forEach((item) => {
        const prefix = item.code ? `${escapeHtml(item.code)} ` : '';
        tocLines.push(
          `<p style="text-align:left;line-height:1.65;margin:0 0 6pt 0;">${prefix}${escapeHtml(item.title)}</p>`
        );
      });
    } else if (Array.isArray(data.chapters)) {
      data.chapters.forEach((ch, idx) => {
        const chCode = ch.code || `${idx + 1}-bob.`;
        tocLines.push(
          `<p style="text-align:left;line-height:1.65;margin:6pt 0 3pt 0;"><strong>${escapeHtml(chCode)} ${escapeHtml(ch.title)}</strong></p>`
        );
        (ch.sections || []).forEach((sec, sIdx) => {
          const secCode = sec.code || `${idx + 1}.${sIdx + 1}.`;
          tocLines.push(
            `<p style="text-align:left;line-height:1.65;margin:0 0 3pt 18pt;">${escapeHtml(secCode)} ${escapeHtml(sec.title)}</p>`
          );
        });
      });
    }
    tocLines.push('<p style="text-align:left;line-height:1.65;margin:6pt 0 6pt 0;"><strong>XULOSA</strong></p>');
    tocLines.push(
      '<p style="text-align:left;line-height:1.65;margin:0 0 8pt 0;"><strong>FOYDALANILGAN ADABIYOTLAR RO\'YXATI</strong></p>'
    );

    parts.push(`<div class="doc-toc-page" style="min-height:920px;box-sizing:border-box;">${tocLines.join('')}</div>`);
    parts.push('<hr class="doc-page-break" />');
  }

  // KIRISH
  const intro = data.introduction || {};
  parts.push('<h2 style="text-align:center;margin:0 0 10pt 0;">KIRISH</h2>');
  if (intro.relevance) {
    parts.push(renderIndentedParagraph(`Mavzuning dolzarbligi. ${intro.relevance}`));
  }
  if (intro.priorResearch) {
    parts.push(renderIndentedParagraph(`Muammoning o'rganilganlik darajasi. ${intro.priorResearch}`));
  }
  if (intro.goal) {
    parts.push(renderIndentedParagraph(`Tadqiqot maqsadi. ${intro.goal}`));
  }
  if (Array.isArray(intro.tasks) && intro.tasks.length > 0) {
    parts.push(
      renderIndentedParagraph("Qo'yilgan maqsadga erishish uchun quyidagi asosiy vazifalar belgilandi:")
    );
    parts.push('<ul>');
    intro.tasks.forEach((task) => {
      if (task && task.trim()) {
        parts.push(`<li style="text-align:justify;line-height:1.5;">${escapeHtml(task.trim())}</li>`);
      }
    });
    parts.push('</ul>');
  }
  if (intro.object || intro.subjectMatter || intro.methods) {
    const methodLine = [
      intro.object ? `Tadqiqot obyekti: ${intro.object}` : '',
      intro.subjectMatter ? `Tadqiqot predmeti: ${intro.subjectMatter}` : '',
      intro.methods ? `Tadqiqot metodlari: ${intro.methods}` : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (methodLine) {
      parts.push(renderIndentedParagraph(methodLine));
    }
  }

  // CHAPTERS / SECTIONS + EMBEDDED TOPIC FIGURES
  const chapters = Array.isArray(data.chapters) ? data.chapters : [];
  let figureIndex = 0;

  chapters.forEach((chapter, cIdx) => {
    const chapterHeading = `${chapter.code ? `${chapter.code}. ` : `${cIdx + 1}-BOB. `}${chapter.title}`;
    parts.push(
      `<h2 style="text-align:center;margin:16pt 0 10pt 0;">${escapeHtml(chapterHeading.toUpperCase())}</h2>`
    );
    const sections = Array.isArray(chapter.sections) ? chapter.sections : [];
    sections.forEach((sec, sIdx) => {
      const secHeading = `${sec.code ? `${sec.code}. ` : `${cIdx + 1}.${sIdx + 1}. `}${sec.title}`;
      parts.push(`<h3 style="text-align:left;margin:12pt 0 8pt 0;">${escapeHtml(secHeading)}</h3>`);
      (sec.paragraphs || []).forEach((p) => {
        if (p && p.trim()) {
          parts.push(renderIndentedParagraph(p));
        }
      });
      // Place topic image neatly after the first section of each chapter (up to available photos)
      if (sIdx === 0 && figureIndex < topicImages.length) {
        const imgSrc = topicImages[figureIndex];
        figureIndex += 1;
        parts.push(renderTopicFigure(imgSrc, figureIndex, `${sec.title || chapter.title} — vizual illyustratsiya`));
      }
    });
  });

  // If any extra fetched image remains and wasn't placed in chapters, place before Comparison Table / Conclusion
  if (figureIndex < topicImages.length) {
    const imgSrc = topicImages[figureIndex];
    figureIndex += 1;
    parts.push(renderTopicFigure(imgSrc, figureIndex, `${docTitle} — amaliy tasvir`));
  }

  // ANALYTICAL COMPARISON TABLE (if supplied)
  const tbl = data.comparisonTable;
  if (tbl && Array.isArray(tbl.headers) && tbl.headers.length > 0 && Array.isArray(tbl.rows) && tbl.rows.length > 0) {
    if (tbl.caption) {
      parts.push(
        `<p style="text-align:right;font-style:italic;margin:10pt 0 4pt 0;">${escapeHtml(tbl.caption)}</p>`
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

  // CONCLUSION
  const conclusion = Array.isArray(data.conclusion) ? data.conclusion : [];
  if (conclusion.length > 0) {
    parts.push('<h2 style="text-align:center;margin:18pt 0 10pt 0;">XULOSA</h2>');
    conclusion.forEach((p) => {
      if (p && p.trim()) {
        parts.push(renderIndentedParagraph(p));
      }
    });
  }

  // REFERENCES
  const refs = Array.isArray(data.references) ? data.references : [];
  if (refs.length > 0) {
    if (!isEssayOrArticle) {
      parts.push('<hr class="doc-page-break" />');
    }
    parts.push(
      '<h2 style="text-align:center;margin:16pt 0 10pt 0;">FOYDALANILGAN ADABIYOTLAR RO\'YXATI</h2>'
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
      fontSize: 16,
      marginPreset: 'gost_academic',
    },
  };
}

export interface TeacherLessonStage {
  stageNumber?: number;
  title: string;
  allocatedTime: string;
  teacherActivity: string;
  studentActivity: string;
  method?: string;
}

export interface TeacherTestItem {
  questionNumber?: number;
  question: string;
  options: { A: string; B: string; C: string; D: string };
  correctAnswer: string;
}

export interface GeneratedTeacherPackData {
  lessonTitle?: string;
  gradeLevel?: string;
  subject?: string;
  durationMinutes?: number;
  objectives?: {
    educational?: string;
    developmental?: string;
    upbringing?: string;
  };
  competencies?: {
    core?: string[];
    subjectSpecific?: string[];
  };
  methodology?: {
    lessonType?: string;
    methods?: string[];
    equipment?: string[];
  };
  stages?: TeacherLessonStage[];
  lessonContentBody?: string[];
  controlTests?: TeacherTestItem[];
  homework?: string;
  references?: string[];
}

export function buildTeacherPackWordDocument(
  data: GeneratedTeacherPackData,
  meta: TemplateMetadata
): { wordDoc: WordDocumentData; docTitle: string } {
  const docTitle = (data.lessonTitle || meta.subject || 'Dars ishlanmasi').trim();
  const subject = (data.subject || meta.subject || "Fan").trim();
  const grade = (data.gradeLevel || meta.course || "Boshlang'ich / O'rta sinf").trim();
  const teacher = (meta.authorName || meta.teacher || "O'qituvchi").trim();
  const school = (meta.institution || "Umumiy o'rta ta'lim maktabi").trim();
  const city = (meta.city || 'Toshkent').trim();
  const academicYear = (meta.academicYear || '2025–2026').trim();

  const parts: string[] = [];

  // TITUL SHEET (1-Sahifa)
  parts.push(
    `<div class="doc-titul-page" style="min-height:980px;display:flex;flex-direction:column;justify-content:space-between;box-sizing:border-box;">` +
      `<div class="doc-titul-top">` +
        `<p style="text-align:center;font-weight:bold;margin:0 0 4pt 0;font-size:13pt;">O'ZBEKISTON RESPUBLIKASI MAKTABGACHA VA MAKTAB TA'LIMI VAZIRLIGI</p>` +
        `<p style="text-align:center;font-weight:bold;margin:0 0 10pt 0;font-size:12pt;color:#0F766E;">${escapeHtml(school.toUpperCase())}</p>` +
        `<p style="text-align:center;margin:0 0 4pt 0;"><strong>Fan:</strong> ${escapeHtml(subject)} &nbsp;|&nbsp; <strong>Sinf:</strong> ${escapeHtml(grade)}</p>` +
      `</div>` +
      `<div class="doc-titul-center" style="margin:auto 0;padding:24px 0;text-align:center;">` +
        `<h1 style="font-size:24pt;font-weight:bold;color:#0F766E;margin:0 0 12pt 0;letter-spacing:1px;">45 DAQIQALIK BIR SOATLIK DARS ISHLANMASI</h1>` +
        `<p style="font-size:14pt;font-weight:bold;color:#1E293B;margin:0 0 10pt 0;">(Texnologik xarita, ko'rgazmali dars konspekti va testlar)</p>` +
        `<p style="font-size:16pt;font-weight:bold;line-height:1.4;margin:16pt 0 0 0;">Mavzu: "${escapeHtml(docTitle)}"</p>` +
      `</div>` +
      `<div class="doc-titul-bottom">` +
        `<p style="text-align:right;line-height:1.6;margin:0 0 4pt 0;"><strong>Tuzuvchi o'qituvchi:</strong> ${escapeHtml(teacher)}</p>` +
        `<p style="text-align:right;line-height:1.6;margin:0 0 16pt 0;"><strong>Metod birlashma rahbari:</strong> __________________</p>` +
        `<p style="text-align:center;font-weight:bold;margin:0 0 4pt 0;">${escapeHtml(city)} – ${escapeHtml(academicYear)}</p>` +
      `</div>` +
    `</div>`
  );

  parts.push('<hr class="doc-page-break" />');

  // TEXNOLOGIK XARITA & METODIK MAZMUN
  parts.push(`<h2 style="text-align:center;margin:0 0 14pt 0;color:#0F766E;">DARS REJASI VA TEXNOLOGIK XARITASI</h2>`);

  // Passport Table
  parts.push(
    `<table style="width:100%;border-collapse:collapse;margin-bottom:14pt;font-size:11pt;" border="1">` +
      `<tbody>` +
        `<tr><td style="padding:6pt;width:30%;background:#F8FAFC;font-weight:bold;">Fan va sinf</td><td style="padding:6pt;">${escapeHtml(subject)}, ${escapeHtml(grade)}</td></tr>` +
        `<tr><td style="padding:6pt;background:#F8FAFC;font-weight:bold;">Dars mavzusi</td><td style="padding:6pt;font-weight:bold;">${escapeHtml(docTitle)}</td></tr>` +
        `<tr><td style="padding:6pt;background:#F8FAFC;font-weight:bold;">Ajratilgan vaqt</td><td style="padding:6pt;">45 daqiqa (1 akademik soat)</td></tr>` +
        `<tr><td style="padding:6pt;background:#F8FAFC;font-weight:bold;">Dars turi va metodi</td><td style="padding:6pt;">${escapeHtml(data.methodology?.lessonType || "Yangi bilim beruvchi va mustahkamlovchi dars")}; Metodlar: ${escapeHtml((data.methodology?.methods || ["Aqliy hujum", "Klaster", "Keys-stadi", "Guruhlarda ishlash"]).join(', '))}</td></tr>` +
        `<tr><td style="padding:6pt;background:#F8FAFC;font-weight:bold;">Dars jihozi</td><td style="padding:6pt;">${escapeHtml((data.methodology?.equipment || ["Multimedia taqdimoti (slaydlar)", "Darslik", "Tarqatma test kartochkalari", "Ko'rgazmali plakat"]).join(', '))}</td></tr>` +
      `</tbody>` +
    `</table>`
  );

  // Objectives
  parts.push(`<h3 style="margin:12pt 0 6pt 0;color:#1E293B;">1. Darsning maqsadlari:</h3>`);
  parts.push(`<p style="margin:0 0 4pt 0;text-align:justify;"><strong>a) Ta'limiy maqsad:</strong> ${escapeHtml(data.objectives?.educational || `O'quvchilarga "${docTitle}" mavzusi bo'yicha nazariy tushunchalarni o'rgatish, asosiy qoidalar va amaliy ko'nikmalarni to'liq shakllantirish.`)}</p>`);
  parts.push(`<p style="margin:0 0 4pt 0;text-align:justify;"><strong>b) Tarbiyaviy maqsad:</strong> ${escapeHtml(data.objectives?.upbringing || "O'quvchilarda jamoada ishlash, o'zaro hamjihatlik, fanga va mustaqil izlanishga mehr-muhabbat tuyg'ularini tarbiyalash.")}</p>`);
  parts.push(`<p style="margin:0 0 10pt 0;text-align:justify;"><strong>d) Rivojlantiruvchi maqsad:</strong> ${escapeHtml(data.objectives?.developmental || "O'quvchilarning mantiqiy fikrlashini, ijodiy tafakkurini, tahlil qilish va mustaqil xulosalar chiqarish qobiliyatini yuksaltirish.")}</p>`);

  // Competencies
  parts.push(`<h3 style="margin:12pt 0 6pt 0;color:#1E293B;">2. Shakllantiriladigan kompetensiyalar:</h3>`);
  const coreComps = data.competencies?.core || [
    "Axborot bilan ishlash kompetensiyasi (axborotlarni izlash, saralash va tahlil qilish)",
    "O'zini o'zi rivojlantirish kompetensiyasi (mustaqil o'qib-o'rganish)",
    "Ijtimoiy-madaniy kompetensiya (jamoada xushmuomala bo'lish va faol ishtirok)",
  ];
  const specComps = data.competencies?.subjectSpecific || [
    `Fanga oid nazariy bilimlarni amaliy vaziyatlarda erkin qo'llay olish kompetensiyasi`,
    `Mavzu doirasidagi masalalar, diagrammalar va topshiriqlarni mustaqil bajarish kompetensiyasi`,
  ];
  parts.push(`<p style="margin:0 0 4pt 0;"><strong>Tayanch kompetensiyalar:</strong></p><ul>`);
  coreComps.forEach((c) => parts.push(`<li style="margin-bottom:3pt;">${escapeHtml(c)}</li>`));
  parts.push(`</ul>`);
  parts.push(`<p style="margin:4pt 0 4pt 0;"><strong>Fanga oid kompetensiyalar:</strong></p><ul>`);
  specComps.forEach((c) => parts.push(`<li style="margin-bottom:3pt;">${escapeHtml(c)}</li>`));
  parts.push(`</ul>`);

  parts.push('<hr class="doc-page-break" />');

  // CHRONOMETRIC STAGES TABLE (45-daqiqalik xronometraj jadvali)
  parts.push(`<h3 style="margin:0 0 10pt 0;color:#0F766E;">3. Darsning 45 daqiqalik bosqichlari (Xronometraj xaritasi):</h3>`);
  const defaultStages: TeacherLessonStage[] = [
    {
      stageNumber: 1,
      title: "Tashkiliy qism",
      allocatedTime: "3 daqiqa",
      teacherActivity: "Salomlashadi, o'quvchilar davomatini aniqlaydi, dars qurollari va sinf tozaligini ko'zdan kechiradi, o'quvchilarda ijobiy kayfiyat yaratadi.",
      studentActivity: "O'qituvchi bilan salomlashadi, darsga hozirlanadi, navbatchi davomat haqida axborot beradi.",
      method: "Suhbat, motivatsiya"
    },
    {
      stageNumber: 2,
      title: "O'tilgan mavzuni so'rash va mustahkamlash",
      allocatedTime: "7 daqiqa",
      teacherActivity: "O'tilgan mavzu bo'yicha blits-savollar va qisqa tarqatma topshiriqlar beradi, o'quvchilar javoblarini tahlil qiladi va rag'batlantiradi.",
      studentActivity: "Savollarga faol javob beradi, o'zaro to'ldiradi va bilimlarni esga oladi.",
      method: "Aqliy hujum, Savol-javob"
    },
    {
      stageNumber: 3,
      title: "Yangi mavzu bayoni",
      allocatedTime: "20 daqiqa",
      teacherActivity: `"${docTitle}" mavzusi mazmunini slaydlar va ko'rgazmali misollar yordamida izchil tushuntiradi. Yangi tushunchalar va formulalarni doskada/ekranda yoritadi.`,
      studentActivity: "Daftarlariga yangi mavzu sarlavhasini, asosiy qoida va ta'riflarni yozib boradi, tushunmagan joylarini so'raydi.",
      method: "Ko'rgazmali ma'ruza, Taqdimot"
    },
    {
      stageNumber: 4,
      title: "Yangi mavzuni mustahkamlash",
      allocatedTime: "10 daqiqa",
      teacherActivity: "Guruhlarga yoki juftliklarga amaliy mashqlar va kartochka topshiriqlarini beradi, o'quvchilar faoliyatini yo'naltirib boradi.",
      studentActivity: "Berilgan topshiriq va mashqlarni mustaqil yoki guruhda bajaradi, javoblarini himoya qiladi.",
      method: "Klaster, Keys-stadi, Mashq"
    },
    {
      stageNumber: 5,
      title: "O'quvchilarni baholash va rag'batlantirish",
      allocatedTime: "3 daqiqa",
      teacherActivity: "Darsda faol ishtirok etgan o'quvchilarni formativ baholaydi, baholarni izohlab kundaliklariga qo'yadi.",
      studentActivity: "Baho va izohlarni eshitadi, o'z bilim darajasini tahlil qiladi.",
      method: "Kriterial baholash"
    },
    {
      stageNumber: 6,
      title: "Uyga vazifa berish va yo'riqnoma",
      allocatedTime: "2 daqiqa",
      teacherActivity: `Darslikdagi tegishli mavzu, qoidalar va mashqlarni (uy vazifasi: ${escapeHtml(data.homework || "Mavzuni o'qib, konspekt qilish va 3-5 ta misol yechish")}) tushuntiradi.`,
      studentActivity: "Uyga vazifani aniq belgilab oladi, yo'riqnomani tinglaydi.",
      method: "Tushuntirish"
    }
  ];

  const stages = Array.isArray(data.stages) && data.stages.length >= 4 ? data.stages : defaultStages;

  parts.push(
    `<table style="width:100%;border-collapse:collapse;margin-bottom:14pt;font-size:10.5pt;" border="1">` +
      `<thead>` +
        `<tr style="background:#0F766E;color:#FFFFFF;text-align:center;">` +
          `<th style="padding:6pt;width:8%;">Bosqich</th>` +
          `<th style="padding:6pt;width:20%;">Nomi va vaqti</th>` +
          `<th style="padding:6pt;width:34%;">O'qituvchi faoliyati</th>` +
          `<th style="padding:6pt;width:26%;">O'quvchi faoliyati</th>` +
          `<th style="padding:6pt;width:12%;">Metod</th>` +
        `</tr>` +
      `</thead>` +
      `<tbody>`
  );

  stages.forEach((st, idx) => {
    const sNum = st.stageNumber || idx + 1;
    const bg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    parts.push(
      `<tr style="background:${bg};">` +
        `<td style="padding:6pt;text-align:center;font-weight:bold;">${sNum}</td>` +
        `<td style="padding:6pt;"><strong>${escapeHtml(st.title)}</strong><br/><span style="color:#0F766E;font-size:9.5pt;">(${escapeHtml(st.allocatedTime)})</span></td>` +
        `<td style="padding:6pt;text-align:justify;">${escapeHtml(st.teacherActivity)}</td>` +
        `<td style="padding:6pt;text-align:justify;">${escapeHtml(st.studentActivity)}</td>` +
        `<td style="padding:6pt;text-align:center;font-size:9.5pt;">${escapeHtml(st.method || "Interaktiv")}</td>` +
      `</tr>`
    );
  });
  parts.push(`</tbody></table>`);

  // DETAILED LESSON CONTENT (Yangi mavzu bayoni konspekti)
  parts.push('<hr class="doc-page-break" />');
  parts.push(`<h3 style="margin:0 0 10pt 0;color:#0F766E;">4. Yangi mavzu bayoni (O'qituvchi konspekti):</h3>`);
  const contentParas = Array.isArray(data.lessonContentBody) && data.lessonContentBody.length > 0
    ? data.lessonContentBody
    : [
        `"${docTitle}" mavzusi ta'lim dasturining muhim qismi hisoblanadi. Dars boshida o'quvchilarga mavzuning asosiy g'oyasi, uning hayotdagi va amaliyotdagi o'rni ko'rgazmali misollar vositasida tushuntiriladi.`,
        `O'qituvchi yangi qoidalarni bosqichma-bosqich bayon etadi: avvalo tayanch tushunchalar mustahkamlanadi, so'ngra chuqurlashtirilgan misollar va tahlillar ko'rsatiladi. Dars jarayonida multimedia slaydlaridan foydalanish o'quvchilarning vizual qabul qilish darajasini 40% ga oshiradi.`,
        `Amaliy qismda o'quvchilar mustaqil topshiriqlarni bajaradilar. O'qituvchi sinf bo'ylab aylanib, qiynalayotgan o'quvchilarga yo'naltiruvchi savollar beradi va ularning mustaqil xulosaga kelishlariga ko'maklashadi.`,
        `Dars yakunida mavzuning asosiy xulosalari umumlashtiriladi va kundalik hayot bilan bog'lanishi ko'rsatiladi.`
      ];
  contentParas.forEach((p) => {
    parts.push(`<p style="text-align:justify;text-indent:1.25cm;line-height:1.55;margin:0 0 8pt 0;">${escapeHtml(p)}</p>`);
  });

  // EVALUATION TESTS & ANSWER KEY (5 ta 4 variantli test)
  parts.push('<hr class="doc-page-break" />');
  parts.push(`<h3 style="margin:0 0 10pt 0;color:#0F766E;">5. Nazorat testlari va tarqatma topshiriqlar:</h3>`);
  parts.push(`<p style="font-size:11pt;color:#64748B;margin:0 0 10pt 0;">(O'quvchilar bilimini tekshirish uchun 4 variantli test savollari)</p>`);

  const tests = Array.isArray(data.controlTests) && data.controlTests.length > 0
    ? data.controlTests
    : [
        {
          questionNumber: 1,
          question: `"${docTitle}" mavzusining asosiy maqsadi nimadan iborat?`,
          options: {
            A: "Nazariy bilimlarni mustahkamlash va amaliyotda qo'llash",
            B: "Faqat ma'lumotlarni yodlab olish",
            C: "Faqat formulalarni ko'chirib yozish",
            D: "Mavzuni mustaqil tahlil qilmaslik"
          },
          correctAnswer: "A"
        },
        {
          questionNumber: 2,
          question: `Mavzuga oid eng muhim tamoyil to'g'ri ko'rsatilgan javobni toping:`,
          options: {
            A: "Izchillik, ko'rgazmalilik va tizimlilik",
            B: "Tizimsizlik va shoshma-shosharlik",
            C: "Faqat yakuniy testga tayyorgarlik",
            D: "Nazariyasiz faqat quruq yodlash"
          },
          correctAnswer: "A"
        },
        {
          questionNumber: 3,
          question: `Darsda qo'llanilgan interaktiv metodlardan qaysi biri o'quvchilar fikrini erkin jamlashga yordam beradi?`,
          options: {
            A: "Aqliy hujum (Brainstorming)",
            B: "Quruq ma'ruza",
            C: "Mustaqil kitob ko'chirish",
            D: "Passiv tinglash"
          },
          correctAnswer: "A"
        },
        {
          questionNumber: 4,
          question: `O'quvchilar o'rtasida hamkorlikni rivojlantiruvchi ish shakli qaysi?`,
          options: {
            A: "Guruhlarda va juftliklarda ishlash",
            B: "Faqat yakka holda jim o'tirish",
            C: "Doskadan mexanik ko'chirish",
            D: "O'zaro savol bermaslik"
          },
          correctAnswer: "A"
        },
        {
          questionNumber: 5,
          question: `Yangi mavzuni mustahkamlash bosqichida o'quvchi nima qilishi lozim?`,
          options: {
            A: "Amaliy topshiriqlarni mustaqil bajarishi va xulosa chiqarishi",
            B: "Daftarni yopib qo'yishi",
            C: "Faqat o'qituvchining bahosini kutishi",
            D: "Vazifani bajarmasdan o'tirishi"
          },
          correctAnswer: "A"
        }
      ];

  tests.forEach((t, idx) => {
    const qNum = t.questionNumber || idx + 1;
    parts.push(
      `<div style="margin-bottom:12pt;padding:8pt;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:4px;">` +
        `<p style="font-weight:bold;margin:0 0 6pt 0;">${qNum}-savol. ${escapeHtml(t.question)}</p>` +
        `<p style="margin:0 0 3pt 0;padding-left:14pt;">A) ${escapeHtml(t.options.A)}</p>` +
        `<p style="margin:0 0 3pt 0;padding-left:14pt;">B) ${escapeHtml(t.options.B)}</p>` +
        `<p style="margin:0 0 3pt 0;padding-left:14pt;">C) ${escapeHtml(t.options.C)}</p>` +
        `<p style="margin:0 0 3pt 0;padding-left:14pt;">D) ${escapeHtml(t.options.D)}</p>` +
      `</div>`
    );
  });

  // ANSWER KEY TABLE (O'qituvchi uchun to'g'ri javoblar kaliti)
  parts.push(`<h4 style="margin:14pt 0 6pt 0;color:#0F766E;">Testlarning to'g'ri javoblari kaliti:</h4>`);
  parts.push(
    `<table style="width:70%;border-collapse:collapse;margin-bottom:14pt;font-size:11pt;text-align:center;" border="1">` +
      `<thead><tr style="background:#0F766E;color:#FFFFFF;"><th style="padding:4pt;">Savol raqami</th>`
  );
  tests.forEach((_, idx) => parts.push(`<th style="padding:4pt;">${idx + 1}</th>`));
  parts.push(`</tr></thead><tbody><tr style="font-weight:bold;background:#F0FDF4;color:#047857;"><td style="padding:4pt;">To'g'ri javob</td>`);
  tests.forEach((t) => parts.push(`<td style="padding:4pt;">${escapeHtml(t.correctAnswer || 'A')}</td>`));
  parts.push(`</tr></tbody></table>`);

  // ADABIYOTLAR
  parts.push('<hr class="doc-page-break" />');
  parts.push(`<h3 style="margin:0 0 10pt 0;color:#0F766E;">6. Foydalanilgan adabiyotlar va manbalar:</h3>`);
  const refs = Array.isArray(data.references) && data.references.length > 0
    ? data.references
    : [
        `1. O'zbekiston Respublikasi umumiy o'rta ta'lim Davlat Ta'lim Standarti (DTS). Toshkent, 2023.`,
        `2. ${subject} fani bo'yicha umumta'lim maktablarining namunaviy o'quv dasturi.`,
        `3. Pedagogik texnologiyalar va pedagogik mahorat. Metodik qo'llanma. Toshkent, 2024.`,
        `4. ZiyoNET axborot-ta'lim portali (https://ziyonet.uz).`,
        `5. Maktabgacha va maktab ta'limi vazirligi elektron resurslari (https://uzedu.uz).`
      ];
  parts.push('<ol>');
  refs.forEach((ref) => {
    parts.push(`<li style="line-height:1.5;margin-bottom:4pt;">${escapeHtml(ref)}</li>`);
  });
  parts.push('</ol>');

  return {
    docTitle: `Dars_ishlanmasi_${docTitle.replace(/\s+/g, '_')}`,
    wordDoc: {
      html: parts.join('\n'),
      fontFamily: 'Times New Roman, Times, serif',
      fontSize: 16,
      marginPreset: 'gost_academic',
    },
  };
}
