import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  CheckSquare,
  FileText,
  Layers,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  COURSEWORK_CHECKLIST,
  COURSEWORK_DEFENSE_CRITERIA,
  COURSEWORK_STRUCTURE_PARTS,
  COURSEWORK_TECHNICAL_STANDARDS,
} from '../data/courseworkGuide';

interface CourseworkGuideModalProps {
  open: boolean;
  onClose: () => void;
}

type GuideTab = 'standards' | 'structure' | 'defense' | 'checklist';

const CHECKLIST_STORAGE_KEY = 'slaydcanva_coursework_checklist_v1';

export const CourseworkGuideModal: React.FC<CourseworkGuideModalProps> = ({ open, onClose }) => {
  const [activeTab, setActiveTab] = useState<GuideTab>('standards');
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, boolean>;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    try {
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(checkedIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [checkedIds]);

  if (!open) return null;

  const toggleChecklist = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resetChecklist = () => {
    setCheckedIds({});
  };

  const completedCount = COURSEWORK_CHECKLIST.filter((item) => checkedIds[item.id]).length;
  const totalChecklist = COURSEWORK_CHECKLIST.length;
  const totalDefensePoints = COURSEWORK_DEFENSE_CRITERIA.reduce(
    (sum, item) => sum + item.maxPoints,
    0
  );

  const tabs: Array<{ id: GuideTab; label: string; icon: React.ReactNode }> = [
    { id: 'standards', label: 'Texnik standart', icon: <FileText className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'structure', label: 'Tuzilish (8 qism)', icon: <Layers className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'defense', label: 'Himoya va baholash', icon: <Award className="w-3.5 h-3.5 shrink-0" /> },
    {
      id: 'checklist',
      label: `Tekshiruv (${completedCount}/${totalChecklist})`,
      icon: <CheckSquare className="w-3.5 h-3.5 shrink-0" />,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="coursework-guide-title"
    >
      <div
        className="w-full sm:max-w-3xl bg-white sm:rounded-2xl rounded-t-2xl max-h-[90vh] sm:max-h-[86vh] flex flex-col shadow-xl border border-zinc-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <header className="px-4 sm:px-6 py-4 border-b border-zinc-200 bg-[#111113] text-white flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <BookOpen className="w-3.5 h-3.5 text-red-500 shrink-0" />
              <span>OTM Uslubiy Qo'llanma · O'zDST / GOST Standarti</span>
            </div>
            <h2
              id="coursework-guide-title"
              className="font-display text-base sm:text-lg font-bold text-white mt-0.5 leading-snug"
            >
              Kurs ishini yozish va rasmiylashtirish qo'llanmasi
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Qo'llanmani yopish"
            className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Segmented Tab Navigation */}
        <nav
          aria-label="Qo'llanma bo'limlari"
          className="px-4 sm:px-6 py-2.5 bg-zinc-50 border-b border-zinc-200 flex items-center gap-1.5 overflow-x-auto shrink-0"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white text-zinc-700 border border-zinc-200 hover:border-zinc-300 hover:text-zinc-900'
                }`}
              >
                {tab.icon}
                <span className="tabular-nums">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-[#FAFAFB]">
          {activeTab === 'standards' && (
            <div className="space-y-5">
              {COURSEWORK_TECHNICAL_STANDARDS.map((section) => (
                <section
                  key={section.id}
                  className="bg-white border border-zinc-200 rounded-xl overflow-hidden"
                >
                  <div className="px-4 py-3.5 border-b border-zinc-100 flex items-baseline gap-2.5">
                    <span className="font-mono tabular-nums text-xs font-bold text-red-600 shrink-0">
                      {section.number}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-zinc-900">{section.title}</h3>
                      <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                        {section.summary}
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-zinc-100">
                    {section.rules.map((rule) => (
                      <div
                        key={rule.label}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-1.5 sm:gap-4"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-zinc-900">{rule.label}</div>
                          {rule.detail && (
                            <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                              {rule.detail}
                            </p>
                          )}
                        </div>
                        <div className="text-xs font-mono tabular-nums font-semibold text-red-700 bg-red-50/70 border border-red-100 px-2.5 py-1 rounded-md self-start shrink-0">
                          {rule.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  {section.tips && section.tips.length > 0 && (
                    <div className="px-4 py-3 bg-zinc-50 border-t border-zinc-100 space-y-1.5">
                      <div className="text-[11px] font-semibold text-zinc-700">
                        Muhim eslatmalar
                      </div>
                      <ul className="space-y-1">
                        {section.tips.map((tip) => (
                          <li
                            key={tip}
                            className="text-xs text-zinc-600 leading-relaxed flex items-start gap-2"
                          >
                            <span className="text-red-600 font-bold leading-5 shrink-0">·</span>
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}

          {activeTab === 'structure' && (
            <div className="space-y-3">
              <div className="text-xs text-zinc-600 bg-white border border-zinc-200 rounded-xl px-4 py-3 leading-relaxed">
                O'zbekiston OTMlarida kurs ishi qat'iy ketma-ketlikdagi{' '}
                <strong className="text-zinc-900">8 ta tarkibiy qismdan</strong> iborat bo'ladi.
                Tizim ushbu barcha bo'limlar, yangi sahifadan boshlanishlar va bob yakunidagi
                xulosalarni avtomatik shakllantiradi.
              </div>

              {COURSEWORK_STRUCTURE_PARTS.map((part) => (
                <section
                  key={part.order}
                  className="bg-white border border-zinc-200 rounded-xl p-4 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                    <div className="flex items-baseline gap-2.5 min-w-0">
                      <span className="font-mono tabular-nums text-xs font-bold text-red-600 shrink-0">
                        {part.order}
                      </span>
                      <h3 className="text-sm font-bold text-zinc-900">{part.name}</h3>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-zinc-600 shrink-0">
                      {part.recommendedPages} · {part.pageBreakRule}
                    </div>
                  </div>

                  <p className="text-xs text-zinc-600 leading-relaxed">{part.purpose}</p>

                  <div className="pt-2 border-t border-zinc-100">
                    <div className="text-[11px] font-semibold text-zinc-700 mb-1.5">
                      Bo'lishi shart elementlar:
                    </div>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                      {part.mustInclude.map((item) => (
                        <li
                          key={item}
                          className="text-xs text-zinc-600 flex items-start gap-2 leading-relaxed"
                        >
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              ))}
            </div>
          )}

          {activeTab === 'defense' && (
            <div className="space-y-4">
              <div className="bg-white border border-zinc-200 rounded-xl p-4 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">
                    Kurs ishini himoya qilish va 100 ballik baholash mezoni
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Komissiya oldida 3–5 daqiqalik taqdimot va savol-javob asosida baholanadi.
                  </p>
                </div>
                <div className="font-mono tabular-nums text-sm font-bold text-red-700 bg-red-50 border border-red-100 px-3 py-1.5 rounded-lg shrink-0">
                  Jami: {totalDefensePoints} ball
                </div>
              </div>

              <div className="bg-white border border-zinc-200 rounded-xl divide-y divide-zinc-100">
                {COURSEWORK_DEFENSE_CRITERIA.map((item, idx) => (
                  <div
                    key={item.criterion}
                    className="p-4 flex items-start justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-xs font-bold text-zinc-900">
                        {idx + 1}. {item.criterion}
                      </div>
                      <p className="text-xs text-zinc-600 leading-relaxed">{item.description}</p>
                    </div>
                    <div className="font-mono tabular-nums text-xs font-bold text-zinc-900 bg-zinc-100 px-2.5 py-1 rounded-md shrink-0">
                      0 – {item.maxPoints} ball
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-white border border-zinc-200 rounded-xl p-4 space-y-2">
                <div className="text-xs font-bold text-zinc-900">
                  Baholash shkalasi (Reyting tizimi)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {[
                    { grade: "5 (A'lo)", range: '86 – 100 ball' },
                    { grade: '4 (Yaxshi)', range: '71 – 85 ball' },
                    { grade: '3 (Qoniqarli)', range: '55 – 70 ball' },
                    { grade: '2 (Qoniqarsiz)', range: '0 – 54 ball' },
                  ].map((row) => (
                    <div
                      key={row.grade}
                      className="border border-zinc-200 rounded-lg p-2.5 bg-zinc-50/60"
                    >
                      <div className="font-semibold text-zinc-900">{row.grade}</div>
                      <div className="font-mono tabular-nums text-[11px] text-zinc-600 mt-0.5">
                        {row.range}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'checklist' && (
            <div className="space-y-3">
              <div className="bg-white border border-zinc-200 rounded-xl p-4 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">
                    Topshirishdan oldingi tekshiruv ro'yxati
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Chop etish va ilmiy rahbarga taqdim etishdan avval har bir bandni tekshiring.
                  </p>
                </div>
                {completedCount > 0 && (
                  <button
                    type="button"
                    onClick={resetChecklist}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-100 shrink-0 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Tozalash</span>
                  </button>
                )}
              </div>

              <div className="bg-white border border-zinc-200 rounded-xl divide-y divide-zinc-100">
                {COURSEWORK_CHECKLIST.map((item) => {
                  const checked = Boolean(checkedIds[item.id]);
                  return (
                    <label
                      key={item.id}
                      className="p-3.5 flex items-start gap-3 cursor-pointer hover:bg-zinc-50/80 transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleChecklist(item.id)}
                        className="mt-0.5 rounded border-zinc-300 text-red-600 focus:ring-red-500"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-mono text-zinc-500">{item.category}</div>
                        <div
                          className={`text-xs leading-relaxed mt-0.5 ${
                            checked ? 'text-zinc-400 line-through' : 'text-zinc-800'
                          }`}
                        >
                          {item.text}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="px-4 sm:px-6 py-3 bg-white border-t border-zinc-200 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-zinc-500">
            AI studio «Kurs ishi» yaratishda ushbu barcha talablarni avtomatik qo'llaydi.
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            Tushunarli
          </button>
        </footer>
      </div>
    </div>
  );
};
