import { TeacherGamePreset } from '../types/editor';

let audioCtx: AudioContext | null = null;
let isAudioMuted = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

export function setGameAudioMuted(muted: boolean) {
  isAudioMuted = muted;
}

export function isGameAudioMuted(): boolean {
  return isAudioMuted;
}

export function playCorrectSound() {
  if (isAudioMuted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0, now + idx * 0.07);
      gain.gain.linearRampToValueAtTime(0.2, now + idx * 0.07 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.28);
    });
  } catch {
    // audio best-effort
  }
}

export function playWrongSound() {
  if (isAudioMuted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(100, now + 0.35);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  } catch {
    // audio best-effort
  }
}

export function playBombSound() {
  if (isAudioMuted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.55);
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.005, now + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.58);
  } catch {
    // audio best-effort
  }
}

export function playTickSound() {
  if (isAudioMuted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  } catch {
    // audio best-effort
  }
}

export function playWinSound() {
  if (isAudioMuted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880, 880, 1108.73];
    const times = [0, 0.11, 0.22, 0.34, 0.48, 0.62];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + times[i]);
      gain.gain.setValueAtTime(0, now + times[i]);
      gain.gain.linearRampToValueAtTime(0.24, now + times[i] + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + times[i] + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + times[i]);
      osc.stop(now + times[i] + 0.45);
    });
  } catch {
    // audio best-effort
  }
}

export function playWheelSpinSound() {
  if (isAudioMuted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.linearRampToValueAtTime(720, now + 0.15);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  } catch {
    // audio best-effort
  }
}

export const TEACHER_GAME_PRESETS: TeacherGamePreset[] = [
  {
    id: 'preset_en_vocab_grammar',
    title: 'English Challenge: Grammar & Vocabulary',
    subject: 'English Language',
    gradeLevel: '5-9 Grades',
    language: 'en',
    gameMode: 'quiz',
    questions: [
      {
        id: 'en_1',
        category: 'Grammar',
        question: 'Choose the correct sentence in Present Perfect tense:',
        options: {
          A: 'I have seen that movie yesterday.',
          B: 'She has already finished her homework.',
          C: 'They has gone to London last week.',
          D: 'He did finish his task right now.',
        },
        correctAnswer: 'B',
        explanation: "'She has already finished' uses the correct Present Perfect form.",
        points: 100,
        penaltyPoints: 40,
        timeLimitSeconds: 20,
      },
      {
        id: 'en_2',
        category: 'Grammar',
        question: 'Which modal verb expresses strong obligation?',
        options: { A: 'Might', B: 'Should', C: 'Must', D: 'Could' },
        correctAnswer: 'C',
        explanation: "'Must' indicates strong obligation.",
        points: 150,
        penaltyPoints: 50,
        timeLimitSeconds: 18,
      },
      {
        id: 'en_3',
        category: 'Vocabulary',
        question: "What is the synonym of 'INNOVATIVE'?",
        options: {
          A: 'Outdated',
          B: 'Groundbreaking & Creative',
          C: 'Boring',
          D: 'Traditional',
        },
        correctAnswer: 'B',
        explanation: "'Groundbreaking' and 'Creative' mean innovative.",
        points: 150,
        penaltyPoints: 50,
        timeLimitSeconds: 18,
      },
      {
        id: 'en_4',
        category: 'Idioms',
        question: "What does 'Break the ice' mean?",
        options: {
          A: 'Start a friendly conversation warmly',
          B: 'Freeze water quickly',
          C: 'Solve a difficult math test',
          D: 'Drop something cold',
        },
        correctAnswer: 'A',
        explanation: "'Break the ice' means easing tension and starting conversation.",
        points: 200,
        penaltyPoints: 75,
        timeLimitSeconds: 20,
      },
      {
        id: 'en_5',
        category: 'Speaking & Logic',
        question: 'Which preposition is used with days of the week (e.g., ___ Monday)?',
        options: { A: 'In', B: 'At', C: 'On', D: 'By' },
        correctAnswer: 'C',
        explanation: "We always use 'on' before days of the week: on Monday.",
        points: 100,
        penaltyPoints: 40,
        timeLimitSeconds: 15,
      },
    ],
  },
  {
    id: 'preset_uz_zakovat',
    title: "Zakovat va Zukkolar: Bilimdonlar Bellashuvi",
    subject: 'Umumiy fanlar va Mantiq',
    gradeLevel: '5-11 sinf',
    language: 'uz',
    gameMode: 'jeopardy',
    questions: [
      {
        id: 'zk_1',
        category: 'Tarix va Fan',
        question: "Al-Xorazmiyning 'Al-jabr val-muqobala' asari qaysi fanga asos solgan?",
        options: { A: 'Geografiya', B: 'Algebra', C: 'Astronomiya', D: 'Biologiya' },
        correctAnswer: 'B',
        explanation: "'Algebra' atamasi 'Al-jabr' so'zidan kelib chiqqan.",
        points: 100,
        penaltyPoints: 30,
        timeLimitSeconds: 20,
      },
      {
        id: 'zk_2',
        category: 'Biologiya',
        question: "O'simliklar quyosh nuri yordamida oziqa sintezlash jarayoni nima?",
        options: { A: 'Fotosintez', B: "Bug'lanish", C: 'Diffuziya', D: 'Fermentatsiya' },
        correctAnswer: 'A',
        explanation: 'Fotosintez jarayonida xlorofill quyosh nuridan foydalanadi.',
        points: 150,
        penaltyPoints: 50,
        timeLimitSeconds: 20,
      },
      {
        id: 'zk_3',
        category: 'Mantiqiy Duel',
        question: "Qorong'i xonada sham, lampa va o'choq bor. Sizda 1 ta gugurt bor. Birinchi nimani yoqasiz?",
        options: { A: 'Shamni', B: 'Lampani', C: "Gugurt cho'pini", D: "O'choqni" },
        correctAnswer: 'C',
        explanation: "Avval gugurt cho'pining o'zini yoqish kerak!",
        points: 250,
        penaltyPoints: 80,
        timeLimitSeconds: 20,
      },
      {
        id: 'zk_4',
        category: 'Informatika',
        question: "Axborotning eng kichik o'lchov birligi nima?",
        options: { A: 'Bayt', B: 'Bit', C: 'Kilobayt', D: 'Megabayt' },
        correctAnswer: 'B',
        explanation: 'Bit (0 yoki 1) axborotning eng kichik birligidir.',
        points: 150,
        penaltyPoints: 50,
        timeLimitSeconds: 18,
      },
      {
        id: 'zk_5',
        category: 'Kimyo & Tabiat',
        question: 'Tabiatda 3 xil agregat holatda (qattiq, suyuq, gaz) keng uchraydigan modda?',
        options: { A: 'Suv (H2O)', B: 'Temir (Fe)', C: 'Oltin (Au)', D: 'Kislorod (O2)' },
        correctAnswer: 'A',
        explanation: "Suv muz, suyuqlik va bug' holatida erkin uchraydi.",
        points: 300,
        penaltyPoints: 100,
        timeLimitSeconds: 20,
      },
    ],
  },
  {
    id: 'preset_uz_treasure',
    title: "Xazina va Bomba: Boshlang'ich Texnologiya & Mantiq",
    subject: 'Texnologiya va Mantiq',
    gradeLevel: '1-6 sinf',
    language: 'uz',
    gameMode: 'treasure_bomb',
    questions: [
      {
        id: 'tr_1',
        category: 'Xavfsizlik',
        question: 'Qaychini sherigingizga qaysi tomonini oldinga qaratib uzatish kerak?',
        options: {
          A: 'Uchini oldinga qaratib',
          B: 'Halqali (dasta) tomonini oldinga qaratib',
          C: 'Ochiq holda',
          D: 'Farqi yo‘q',
        },
        correctAnswer: 'B',
        explanation: 'Qaychi yopiq holda, halqasi oldinga qaratib uzatiladi.',
        points: 100,
        penaltyPoints: 40,
        timeLimitSeconds: 20,
      },
      {
        id: 'tr_2',
        category: "Amaliy san'at",
        question: "Qog'ozni qaychisiz faqat buklash orqali shakl yasash san'ati nima?",
        options: { A: 'Applikatsiya', B: 'Origami', C: 'Mozaika', D: 'Rassomchilik' },
        correctAnswer: 'B',
        explanation: "Origami — qog'oz buklash san'ati.",
        points: 150,
        penaltyPoints: 50,
        timeLimitSeconds: 18,
      },
      {
        id: 'tr_3',
        category: 'Hisob-kitob',
        question: '1 metr lentadan 20 sm dan kesilsa nechta bo‘lak chiqadi?',
        options: { A: '4 ta', B: '5 ta', C: '6 ta', D: '10 ta' },
        correctAnswer: 'B',
        explanation: '100 sm : 20 sm = 5 ta bo‘lak.',
        points: 200,
        penaltyPoints: 60,
        timeLimitSeconds: 20,
      },
      {
        id: 'tr_4',
        category: 'Tabiiy materiallar',
        question: 'Qaysi qatordagi barcha narsalar tabiiy material hisoblanadi?',
        options: {
          A: 'Plastmassa va sim',
          B: "Qurigan barg va yong'oq po'chog'i",
          C: 'Skotch va polietilen',
          D: 'Akril va yelim',
        },
        correctAnswer: 'B',
        explanation: "Barg va yong'oq po'chog'i tabiiy materiallardir.",
        points: 150,
        penaltyPoints: 50,
        timeLimitSeconds: 18,
      },
    ],
  },
  {
    id: 'preset_en_true_false',
    title: 'True or False Blitz: World & English Facts',
    subject: 'English & General Knowledge',
    gradeLevel: 'All Grades',
    language: 'en',
    gameMode: 'true_false',
    questions: [
      {
        id: 'tf_1',
        category: 'English Grammar',
        question: "The past tense of 'READ' is spelled the same as the present tense, but pronounced /red/.",
        options: { A: 'TRUE', B: 'FALSE' },
        correctAnswer: 'A',
        explanation: 'Yes! Present: /riːd/, Past: /red/.',
        points: 100,
        penaltyPoints: 50,
        timeLimitSeconds: 12,
      },
      {
        id: 'tf_2',
        category: 'Science',
        question: 'Sound travels faster in air than in water.',
        options: { A: 'TRUE', B: 'FALSE' },
        correctAnswer: 'B',
        explanation: 'Sound travels ~4 times faster in water than in air!',
        points: 150,
        penaltyPoints: 60,
        timeLimitSeconds: 12,
      },
      {
        id: 'tf_3',
        category: 'English Vocab',
        question: "The plural form of 'child' is 'childs'.",
        options: { A: 'TRUE', B: 'FALSE' },
        correctAnswer: 'B',
        explanation: "It is irregular: the plural of 'child' is 'children'.",
        points: 100,
        penaltyPoints: 50,
        timeLimitSeconds: 12,
      },
      {
        id: 'tf_4',
        category: 'Geography',
        question: 'Mount Everest is the highest mountain on Earth above sea level.',
        options: { A: 'TRUE', B: 'FALSE' },
        correctAnswer: 'A',
        explanation: 'Everest rises 8,848.86 meters above sea level.',
        points: 100,
        penaltyPoints: 50,
        timeLimitSeconds: 12,
      },
    ],
  },
];
