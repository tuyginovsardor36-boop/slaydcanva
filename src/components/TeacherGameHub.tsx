import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Flame,
  Gamepad2,
  Loader2,
  LogOut,
  Plus,
  RotateCcw,
  Send,
  Share2,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  GameQuestion,
  OnlineGamePlayer,
  OnlineGameRoom,
  TeacherGameLanguage,
  TeacherGameMode,
  TeacherGamePreset,
} from '../types/editor';
import {
  TEACHER_GAME_PRESETS,
  isGameAudioMuted,
  playBombSound,
  playCorrectSound,
  playTickSound,
  playWheelSpinSound,
  playWinSound,
  playWrongSound,
  setGameAudioMuted,
} from '../utils/teacherGamePresets';

interface TeacherGameHubProps {
  onBack: () => void;
  initialRoomCode?: string;
  telegramUser?: { telegramId: string; firstName: string; username?: string; chatId?: string } | null;
}

const MODE_OPTIONS: Array<{
  id: TeacherGameMode;
  icon: string;
  titleUz: string;
  titleEn: string;
  descUz: string;
  descEn: string;
}> = [
  {
    id: 'quiz',
    icon: '⚡',
    titleUz: 'Tezkor Viktorina (Live Quiz)',
    titleEn: 'Live Speed Quiz',
    descUz: "Barcha o'quvchilar telefonida bir vaqtda javob beradi. Tezlik bonusi + Xato uchun minus ball!",
    descEn: 'All students race to answer on their phones. Speed bonus + minus penalty!',
  },
  {
    id: 'jeopardy',
    icon: '🎯',
    titleUz: 'Bilimdonlar Ringi (Jeopardy)',
    titleEn: 'Jeopardy Board',
    descUz: "Ballik kataklardan savol tanlanadi. To'g'ri topilsa +ball, xato bo'lsa -jarima!",
    descEn: 'Pick tiles by point value. Earn +points or lose -penalty points!',
  },
  {
    id: 'true_false',
    icon: '⚖️',
    titleUz: "Haqiqat yoki Yolg'on Sprint",
    titleEn: 'True or False Blitz',
    descUz: '12 soniyali chaqmoq tezlikdagi duel! Tezkor qaror va yuqori adrenalin.',
    descEn: '12-second lightning rounds! High stakes with instant +/- scoring.',
  },
  {
    id: 'treasure_bomb',
    icon: '💣',
    titleUz: 'Xazina va Bomba Duellari',
    titleEn: 'Treasure & Bomb Duel',
    descUz: "Eng tez to'g'ri topgan o'quvchi 3 ta sirli sandiqdan birini ochadi: +150 Xazina yoki 💣 -80 Bomba!",
    descEn: 'Fastest correct player opens 1 of 3 mystery chests: +150 Treasure or 💣 -80 Bomb!',
  },
  {
    id: 'wheel',
    icon: '🎡',
    titleUz: "Omadli G'ildirak + Savollar",
    titleEn: 'Fortune Wheel + Quiz',
    descUz: "Jonli g'ildirak +100, -50 yoki 2x Ball beradi va barcha ekranlarda aylanadi!",
    descEn: 'Live synced wheel grants +100, -50, or 2x multiplier before questions!',
  },
];

function getWsUrl(roomCode: string, params: { hostSecret?: string; playerId?: string }): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const qs = new URLSearchParams({ room: roomCode });
  if (params.hostSecret) qs.set('hostSecret', params.hostSecret);
  if (params.playerId) qs.set('playerId', params.playerId);
  return `${proto}//${window.location.host}/ws/game?${qs.toString()}`;
}

export const TeacherGameHub: React.FC<TeacherGameHubProps> = ({
  onBack,
  initialRoomCode,
  telegramUser,
}) => {
  // Entry tab: 'join' if initialRoomCode is provided, else 'create' or 'join'
  const [entryTab, setEntryTab] = useState<'join' | 'create'>(initialRoomCode ? 'join' : 'create');

  // Role & live room state
  const [role, setRole] = useState<'entry' | 'host' | 'player'>('entry');
  const [room, setRoom] = useState<OnlineGameRoom | null>(null);
  const [hostSecret, setHostSecret] = useState<string>('');
  const [playerId, setPlayerId] = useState<string>('');
  const [joinUrl, setJoinUrl] = useState<string>('');
  const [botJoinUrl, setBotJoinUrl] = useState<string>('');
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(isGameAudioMuted());

  // Join form state
  const [joinCode, setJoinCode] = useState<string>(initialRoomCode || '');
  const [joinName, setJoinName] = useState<string>(telegramUser?.firstName || '');
  const [previewRoom, setPreviewRoom] = useState<OnlineGameRoom | null>(null);
  const [selectedJoinTeamId, setSelectedJoinTeamId] = useState<string>('');
  const [joinLoading, setJoinLoading] = useState<boolean>(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Create form state
  const [language, setLanguage] = useState<TeacherGameLanguage>('uz');
  const [gameMode, setGameMode] = useState<TeacherGameMode>('quiz');
  const [isTeamMode, setIsTeamMode] = useState<boolean>(true);
  const [teamCount, setTeamCount] = useState<number>(2);
  const [customTitle, setCustomTitle] = useState<string>(TEACHER_GAME_PRESETS[1].title);
  const [customSubject, setCustomSubject] = useState<string>(TEACHER_GAME_PRESETS[1].subject);
  const [questions, setQuestions] = useState<GameQuestion[]>(TEACHER_GAME_PRESETS[1].questions);
  const [creatingRoom, setCreatingRoom] = useState<boolean>(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // AI Question Generator inside Create screen
  const [aiSubject, setAiSubject] = useState<string>('Ingliz tili');
  const [aiTopic, setAiTopic] = useState<string>('Present Simple & Daily Routine');
  const [aiGrade, setAiGrade] = useState<string>('5-9 sinf');
  const [aiCount, setAiCount] = useState<number>(8);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiMsg, setAiMsg] = useState<string | null>(null);

  // Live Countdown Timer Display
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  // Clipboard & Bot Status
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [botSending, setBotSending] = useState<boolean>(false);
  const [botFeedback, setBotFeedback] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const prevPhaseRef = useRef<string | null>(null);
  const prevChestEventRef = useRef<string | null>(null);

  // Auto-fetch room preview when 6 digits entered
  useEffect(() => {
    const clean = joinCode.replace(/\D/g, '');
    if (clean.length === 6) {
      fetch(`/api/game/rooms/${clean}`)
        .then((r) => r.json())
        .then((res) => {
          if (res.ok && res.room) {
            setPreviewRoom(res.room);
            setJoinError(null);
            if (res.room.isTeamMode && res.room.teams?.length > 0 && !selectedJoinTeamId) {
              setSelectedJoinTeamId(res.room.teams[0].id);
            }
          } else {
            setPreviewRoom(null);
          }
        })
        .catch(() => setPreviewRoom(null));
    } else {
      setPreviewRoom(null);
    }
  }, [joinCode]);

  // Connect WebSocket whenever in active room
  const connectWebSocket = useCallback(
    (code: string, creds: { hostSecret?: string; playerId?: string }) => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      const url = getWsUrl(code, creds);
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
      };

      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          if (payload.type === 'room:state' && payload.room) {
            const nextRoom = payload.room as OnlineGameRoom;
            setRoom(nextRoom);
          } else if (payload.type === 'room:error') {
            setJoinError(payload.error || 'Xona ulanishida xatolik.');
          }
        } catch {
          // ignore malformed packet
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
      };

      ws.onerror = () => {
        setWsConnected(false);
      };
    },
    []
  );

  // Cleanup WS on unmount
  useEffect(() => {
    return () => {
      wsRef.current?.close();
    };
  }, []);

  // Reconnect heartbeat if socket drops while in active room
  useEffect(() => {
    if (role === 'entry' || !room?.roomCode) return;
    if (wsConnected) return;
    const t = setTimeout(() => {
      connectWebSocket(room.roomCode, role === 'host' ? { hostSecret } : { playerId });
    }, 2000);
    return () => clearTimeout(t);
  }, [wsConnected, role, room?.roomCode, hostSecret, playerId, connectWebSocket]);

  // Live question timer tick + audio feedback on phase changes
  useEffect(() => {
    if (!room) return;

    // Sound effects on phase transitions
    if (prevPhaseRef.current !== room.phase) {
      if (room.phase === 'reveal') {
        if (role === 'player') {
          const me = room.players.find((p) => p.id === playerId);
          if (me?.lastAnswer?.questionId === room.currentQuestionId) {
            if (me.lastAnswer.isCorrect) playCorrectSound();
            else playWrongSound();
          }
        } else {
          playCorrectSound();
        }
      } else if (room.phase === 'finished') {
        playWinSound();
      } else if (room.phase === 'wheel_spin') {
        playWheelSpinSound();
      }
      prevPhaseRef.current = room.phase;
    }

    // Bomb / treasure sound on chest open
    if (room.lastEventMessage && room.lastEventMessage !== prevChestEventRef.current) {
      if (room.lastEventMessage.includes('BOMBA') || room.lastEventMessage.includes('BOMB')) {
        playBombSound();
      } else if (room.lastEventMessage.includes('Xazina') || room.lastEventMessage.includes('Jackpot')) {
        playWinSound();
      }
      prevChestEventRef.current = room.lastEventMessage;
    }

    if (room.phase !== 'question' || !room.questionEndsAt) {
      setSecondsLeft(0);
      return;
    }

    const updateTimer = () => {
      const diff = Math.max(0, Math.ceil(((room.questionEndsAt || 0) - Date.now()) / 1000));
      setSecondsLeft((prev) => {
        if (diff !== prev && diff > 0 && diff <= 5) {
          playTickSound();
        }
        return diff;
      });
    };
    updateTimer();
    const iv = setInterval(updateTimer, 300);
    return () => clearInterval(iv);
  }, [room, role, playerId]);

  const sendWsAction = (type: string, payload: Record<string, unknown> = {}) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type, ...payload }));
    }
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    setGameAudioMuted(next);
  };

  const handleApplyPreset = (preset: TeacherGamePreset) => {
    setLanguage(preset.language);
    setGameMode(preset.gameMode);
    setCustomTitle(preset.title);
    setCustomSubject(preset.subject);
    setQuestions(preset.questions);
    setAiMsg(null);
  };

  const handleGenerateAiQuestions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiTopic.trim()) return;
    setAiLoading(true);
    setAiMsg(null);
    setCreateError(null);
    try {
      const res = await fetch('/api/ai/generate-game', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: aiSubject,
          topic: aiTopic,
          gradeLevel: aiGrade,
          language,
          gameMode,
          questionCount: aiCount,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data?.questions) {
        throw new Error(json.error || "Savollar yaratib bo'lmadi.");
      }
      setCustomTitle(json.data.gameTitle || aiTopic);
      setCustomSubject(aiSubject);
      setQuestions(json.data.questions);
      setAiMsg(
        language === 'en'
          ? `✅ Generated ${json.data.questions.length} AI questions ready to play!`
          : `✅ ${json.data.questions.length} ta AI savoli tayyorlandi! Endi xonani ochishingiz mumkin.`
      );
      playCorrectSound();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Xatolik yuz berdi');
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreateRoom = async () => {
    if (questions.length === 0) {
      setCreateError("Kamida 1 ta savol bo'lishi kerak.");
      return;
    }
    setCreatingRoom(true);
    setCreateError(null);
    try {
      const res = await fetch('/api/game/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostName: telegramUser?.firstName || "O'qituvchi",
          title: customTitle,
          subject: customSubject,
          language,
          gameMode,
          isTeamMode,
          teamCount,
          questions,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Xona yaratib bo'lmadi.");
      }
      setRoom(json.room);
      setHostSecret(json.hostSecret);
      setJoinUrl(json.joinUrl || `${window.location.origin}/?game=${json.room.roomCode}`);
      setBotJoinUrl(json.botJoinUrl || '');
      setRole('host');
      connectWebSocket(json.room.roomCode, { hostSecret: json.hostSecret });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Xatolik yuz berdi');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = joinCode.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      setJoinError("6 xonali xona kodini kiriting.");
      return;
    }
    if (!joinName.trim()) {
      setJoinError("Ismingizni kiriting.");
      return;
    }
    setJoinLoading(true);
    setJoinError(null);
    try {
      const res = await fetch(`/api/game/rooms/${cleanCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: joinName.trim(),
          teamId: selectedJoinTeamId || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Xonaga qo'shilib bo'lmadi.");
      }
      setRoom(json.room);
      setPlayerId(json.player.id);
      setRole('player');
      connectWebSocket(cleanCode, { playerId: json.player.id });
      playCorrectSound();
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : "Qo'shilishda xatolik");
    } finally {
      setJoinLoading(false);
    }
  };

  const handleCopyInvite = () => {
    if (!room) return;
    const link = joinUrl || `${window.location.origin}/?game=${room.roomCode}`;
    const shareText =
      room.language === 'en'
        ? `🎮 Join our live classroom game!\n🔑 PIN: ${room.roomCode}\n🔗 Link: ${link}`
        : `🎮 Online dars o'yiniga qo'shiling!\n🔑 Xona kodi: ${room.roomCode}\n🔗 Havola: ${link}`;
    navigator.clipboard?.writeText(shareText).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleSendInviteToBot = async () => {
    if (!room) return;
    setBotSending(true);
    setBotFeedback(null);
    try {
      const res = await fetch(`/api/game/rooms/${room.roomCode}/invite-bot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: telegramUser?.chatId || telegramUser?.telegramId }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Botga yuborilmadi.");
      }
      setBotFeedback(json.message);
    } catch (err) {
      setBotFeedback(err instanceof Error ? `❌ ${err.message}` : '❌ Xatolik');
    } finally {
      setBotSending(false);
    }
  };

  const handleSendReportToBot = async () => {
    if (!room) return;
    setBotSending(true);
    setBotFeedback(null);
    const sortedTeams = [...room.teams].sort((a, b) => b.score - a.score);
    const sortedPlayers = [...room.players].sort((a, b) => b.score - a.score);
    const winner = room.isTeamMode ? sortedTeams[0] : sortedPlayers[0];
    try {
      const res = await fetch('/api/game/send-results-to-bot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameTitle: room.title,
          subject: room.subject,
          gameMode: room.gameMode,
          language: room.language,
          isTeamMode: room.isTeamMode,
          teams: room.teams,
          players: room.players,
          winnerTeam: winner,
          chatId: telegramUser?.chatId || telegramUser?.telegramId,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Botga yuborib bo'lmadi.");
      }
      setBotFeedback(json.message);
      playWinSound();
    } catch (err) {
      setBotFeedback(err instanceof Error ? `❌ ${err.message}` : '❌ Xatolik');
    } finally {
      setBotSending(false);
    }
  };

  const leaveRoom = () => {
    wsRef.current?.close();
    wsRef.current = null;
    setRoom(null);
    setRole('entry');
    setHostSecret('');
    setPlayerId('');
    setBotFeedback(null);
  };

  const currentQuestion = useMemo(() => {
    if (!room || !room.currentQuestionId) return null;
    return room.questions.find((q) => q.id === room.currentQuestionId) || null;
  }, [room]);

  const currentPlayer: OnlineGamePlayer | null = useMemo(() => {
    if (!room || !playerId) return null;
    return room.players.find((p) => p.id === playerId) || null;
  }, [room, playerId]);

  // =========================================================================
  // VIEW 1: ENTRY SCREEN (JOIN BY PIN OR CREATE ONLINE ROOM)
  // =========================================================================
  if (role === 'entry' || !room) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6 pb-24 flex flex-col">
        <header className="max-w-4xl w-full mx-auto flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400 font-mono text-[10px] font-bold uppercase tracking-wider">
                  REAL-TIME ONLINE GAME
                </span>
                <span className="text-xs text-slate-400">O'qituvchi & O'quvchilar</span>
              </div>
              <h1 className="text-lg md:text-xl font-extrabold text-white tracking-tight">
                Online Dars O'yinlari Hub
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleMute}
            className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>
        </header>

        {/* Big Mode Switcher: Student Join vs Teacher Host */}
        <div className="max-w-4xl w-full mx-auto grid grid-cols-2 gap-2.5 p-1.5 bg-slate-900 border border-slate-800 rounded-2xl mb-6">
          <button
            type="button"
            onClick={() => setEntryTab('create')}
            className={`py-3 px-4 rounded-xl text-xs md:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
              entryTab === 'create'
                ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Crown className="w-4 h-4" />
            <span>O'qituvchi: Xona ochish</span>
          </button>
          <button
            type="button"
            onClick={() => setEntryTab('join')}
            className={`py-3 px-4 rounded-xl text-xs md:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
              entryTab === 'join'
                ? 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white shadow-lg'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Gamepad2 className="w-4 h-4" />
            <span>O'quvchi: Kod bilan kirish</span>
          </button>
        </div>

        {/* STUDENT JOIN FORM */}
        {entryTab === 'join' && (
          <form
            onSubmit={handleJoinRoom}
            className="max-w-md w-full mx-auto bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5 shadow-2xl"
          >
            <div className="text-center space-y-1">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center mx-auto mb-2">
                <Gamepad2 className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-extrabold text-white">Online O'yinga Qo'shilish</h2>
              <p className="text-xs text-slate-400">
                O'qituvchi bergan 6 xonali xona kodini va ismingizni kiriting
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">
                Xona kodi (6 xonali PIN):
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="482915"
                className="w-full text-center font-mono text-3xl font-black tracking-[0.35em] bg-slate-950 border-2 border-slate-700 focus:border-indigo-500 rounded-2xl py-3.5 text-white outline-none"
              />
            </div>

            {previewRoom && (
              <div className="p-3.5 rounded-2xl bg-emerald-950/40 border border-emerald-500/40 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-300">✅ Xona topildi!</span>
                  <span className="text-slate-400">{previewRoom.players.length} o'quvchi ulangan</span>
                </div>
                <div className="text-sm font-bold text-white">{previewRoom.title}</div>
                {previewRoom.isTeamMode && previewRoom.teams.length > 0 && (
                  <div className="pt-1">
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1.5">
                      Jamoangizni tanlang:
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {previewRoom.teams.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSelectedJoinTeamId(t.id)}
                          className={`p-2 rounded-xl border text-xs font-bold flex items-center gap-2 transition-all ${
                            selectedJoinTeamId === t.id
                              ? 'bg-slate-800 border-white text-white ring-1 ring-white'
                              : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                          }`}
                        >
                          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                          <span className="truncate">{t.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">
                Ismingiz (Sinfga ko'rinadi):
              </label>
              <input
                type="text"
                maxLength={28}
                value={joinName}
                onChange={(e) => setJoinName(e.target.value)}
                placeholder="Masalan: Jasurbek"
                className="w-full bg-slate-950 border border-slate-700 focus:border-indigo-500 rounded-xl px-4 py-3 text-sm font-semibold text-white outline-none"
              />
            </div>

            {joinError && (
              <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/40 text-xs text-rose-300 font-medium">
                {joinError}
              </div>
            )}

            <button
              type="submit"
              disabled={joinLoading || joinCode.length !== 6 || !joinName.trim()}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 disabled:opacity-50 text-white font-extrabold text-sm shadow-lg shadow-indigo-950 flex items-center justify-center gap-2"
            >
              {joinLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              <span>Online O'yinga Kirish</span>
            </button>
          </form>
        )}

        {/* TEACHER HOST CREATE FORM */}
        {entryTab === 'create' && (
          <div className="max-w-4xl w-full mx-auto space-y-5">
            {/* Step 1: Language + Team Mode + Game Type */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <h2 className="text-base font-extrabold text-white">1. O'yin tilini va jamoalarni sozlang</h2>
                  <p className="text-xs text-slate-400">
                    O'quvchilar telefonlarida O'zbekcha yoki Inglizcha o'ynashlari mumkin
                  </p>
                </div>

                {/* UZ / EN Switch */}
                <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => setLanguage('uz')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      language === 'uz' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    🇺🇿 O'zbekcha
                  </button>
                  <button
                    type="button"
                    onClick={() => setLanguage('en')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      language === 'en' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    🇬🇧 English
                  </button>
                </div>
              </div>

              {/* Game Mode Cards */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-2">
                  2. Online O'yin turini tanlang (Turli xil o'yinlar):
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {MODE_OPTIONS.map((m) => {
                    const active = gameMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setGameMode(m.id)}
                        className={`p-3.5 rounded-2xl border text-left transition-all ${
                          active
                            ? 'bg-emerald-950/50 border-emerald-500 ring-1 ring-emerald-500'
                            : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold text-sm text-white">
                          <span className="text-lg">{m.icon}</span>
                          <span>{language === 'en' ? m.titleEn : m.titleUz}</span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                          {language === 'en' ? m.descEn : m.descUz}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Team vs Solo Mode */}
              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-800">
                <div className="flex items-center gap-3">
                  <Users className="w-5 h-5 text-emerald-400" />
                  <div>
                    <div className="text-xs font-bold text-white">Ishtirok etish tartibi</div>
                    <div className="text-[11px] text-slate-400">
                      Jamoaviy (guruhlar) yoki Jamoasiz (har bir o'quvchi o'zi uchun)
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsTeamMode(true)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                      isTeamMode
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    Jamoaviy
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsTeamMode(false)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                      !isTeamMode
                        ? 'bg-indigo-600 border-indigo-500 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    Jamoasiz (Yakka)
                  </button>

                  {isTeamMode && (
                    <select
                      value={teamCount}
                      onChange={(e) => setTeamCount(Number(e.target.value))}
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none"
                    >
                      <option value={2}>2 ta jamoa</option>
                      <option value={3}>3 ta jamoa</option>
                      <option value={4}>4 ta jamoa</option>
                      <option value={5}>5 ta jamoa</option>
                      <option value={6}>6 ta jamoa</option>
                    </select>
                  )}
                </div>
              </div>
            </div>

            {/* Step 2: Presets OR AI Question Builder */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-white">3. Savollar bazasi ({questions.length} ta savol)</h2>
                  <p className="text-xs text-slate-400">Tayyor to'plamni tanlang yoki AI orqali istalgan mavzuda yarating</p>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-emerald-400 font-mono text-xs font-bold">
                  {customTitle}
                </span>
              </div>

              {/* Ready Presets */}
              <div className="flex flex-wrap gap-2">
                {TEACHER_GAME_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleApplyPreset(p)}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${
                      customTitle === p.title
                        ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span>{p.language === 'en' ? '🇬🇧' : '🇺🇿'}</span>
                    <span>{p.title}</span>
                  </button>
                ))}
              </div>

              {/* AI Generator Form */}
              <form
                onSubmit={handleGenerateAiQuestions}
                className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
                  <Sparkles className="w-4 h-4" />
                  <span>AI Yordamida Yangi Savollar Yaratish ({language === 'en' ? 'Ingliz tilida' : "O'zbek tilida"}):</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
                  <input
                    type="text"
                    value={aiSubject}
                    onChange={(e) => setAiSubject(e.target.value)}
                    placeholder="Fan (Ingliz tili, Fizika...)"
                    className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    value={aiTopic}
                    onChange={(e) => setAiTopic(e.target.value)}
                    placeholder="Mavzuni yozing..."
                    className="sm:col-span-2 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                  />
                  <select
                    value={aiCount}
                    onChange={(e) => setAiCount(Number(e.target.value))}
                    className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  >
                    <option value={5}>5 ta savol</option>
                    <option value={8}>8 ta savol</option>
                    <option value={10}>10 ta savol</option>
                    <option value={15}>15 ta savol</option>
                  </select>
                  <button
                    type="submit"
                    disabled={aiLoading || !aiTopic.trim()}
                    className="py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>AI Yaratish</span>
                  </button>
                </div>
                {aiMsg && <div className="text-xs text-emerald-400 font-semibold">{aiMsg}</div>}
              </form>

              {createError && (
                <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/40 text-xs text-rose-300">
                  {createError}
                </div>
              )}

              <button
                type="button"
                disabled={creatingRoom || questions.length === 0}
                onClick={handleCreateRoom}
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-black text-sm md:text-base shadow-xl shadow-emerald-950/60 flex items-center justify-center gap-2 transition-transform active:scale-[0.99]"
              >
                {creatingRoom ? <Loader2 className="w-5 h-5 animate-spin" /> : <Zap className="w-5 h-5" />}
                <span>ONLINE XONANI OCHISH VA KOD OLISH</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: HOST LIVE ROOM VIEW (TEACHER / PROJECTOR SCREEN)
  // =========================================================================
  if (role === 'host') {
    const sortedTeams = [...room.teams].sort((a, b) => b.score - a.score);
    const sortedPlayers = [...room.players].sort((a, b) => b.score - a.score);
    const answeredCount = currentQuestion
      ? room.players.filter((p) => p.lastAnswer?.questionId === currentQuestion.id).length
      : 0;

    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 p-3 md:p-6 pb-24 flex flex-col gap-4">
        {/* Top Bar with Room Code & Share */}
        <header className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xl">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={leaveRoom}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
              title="Xonadan chiqish"
            >
              <LogOut className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${wsConnected ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {wsConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                  {wsConnected ? 'JONLI (ONLINE)' : 'Ulanmoqda...'}
                </span>
                <span className="text-slate-600">•</span>
                <span className="text-xs text-slate-400">{room.players.length} o'quvchi</span>
              </div>
              <h1 className="text-sm md:text-base font-extrabold text-white truncate max-w-xs md:max-w-md">
                {room.title}
              </h1>
            </div>
          </div>

          {/* Big Room PIN & Share Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="px-3.5 py-1.5 rounded-xl bg-slate-950 border border-emerald-500/40 flex items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-400">KOD:</span>
              <span className="font-mono text-lg md:text-xl font-black text-emerald-400 tracking-widest">
                {room.roomCode}
              </span>
            </div>

            <button
              type="button"
              onClick={handleCopyInvite}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white flex items-center gap-1.5"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Nusxalandi!' : 'Havola'}</span>
            </button>

            <button
              type="button"
              disabled={botSending}
              onClick={handleSendInviteToBot}
              className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
            >
              {botSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Share2 className="w-3.5 h-3.5" />}
              <span>Botga taklifnoma</span>
            </button>

            <button
              type="button"
              onClick={toggleMute}
              className="p-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300"
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
            </button>
          </div>
        </header>

        {botFeedback && (
          <div className="p-3 rounded-xl bg-sky-950/70 border border-sky-500/40 text-xs text-sky-200 flex items-center justify-between">
            <span>{botFeedback}</span>
            <button type="button" onClick={() => setBotFeedback(null)}>✕</button>
          </div>
        )}

        {/* Live Teams / Top Players Scoreboard */}
        {room.isTeamMode ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {room.teams.map((t) => {
              const memberCount = room.players.filter((p) => p.teamId === t.id).length;
              const isTurn = room.activeTurnTeamId === t.id;
              return (
                <div
                  key={t.id}
                  className={`p-3 rounded-2xl border bg-slate-900 transition-all ${
                    isTurn ? 'border-emerald-400 ring-1 ring-emerald-500/40' : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                      <span className="font-bold text-xs text-white truncate">{t.name}</span>
                    </div>
                    <span className="text-[10px] text-slate-400">{memberCount}👤</span>
                  </div>
                  <div
                    className={`font-mono text-2xl font-black tabular-nums ${
                      t.score > 0 ? 'text-emerald-400' : t.score < 0 ? 'text-rose-400' : 'text-slate-200'
                    }`}
                  >
                    {t.score > 0 ? `+${t.score}` : t.score}
                  </div>
                  <div className="flex gap-1 mt-2">
                    <button
                      type="button"
                      onClick={() => sendWsAction('host:adjust_score', { teamId: t.id, delta: 25 })}
                      className="flex-1 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-mono text-[10px] font-bold"
                    >
                      +25
                    </button>
                    <button
                      type="button"
                      onClick={() => sendWsAction('host:adjust_score', { teamId: t.id, delta: -25 })}
                      className="flex-1 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-mono text-[10px] font-bold"
                    >
                      -25
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex items-center gap-3 overflow-x-auto">
            <span className="text-xs font-bold text-slate-400 shrink-0">🏆 Reyting:</span>
            {sortedPlayers.length === 0 ? (
              <span className="text-xs text-slate-500">Hali hech kim kirmadi...</span>
            ) : (
              sortedPlayers.slice(0, 8).map((p, idx) => (
                <div key={p.id} className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2 shrink-0">
                  <span className="text-xs font-bold text-amber-400">#{idx + 1}</span>
                  <span className="text-xs font-semibold text-white">{p.name}</span>
                  <span className={`font-mono text-xs font-black ${p.score >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {p.score > 0 ? `+${p.score}` : p.score}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {/* Main Host Stage by Phase */}
        <main className="flex-1 bg-slate-900 border border-slate-800 rounded-3xl p-5 md:p-7 flex flex-col justify-between shadow-2xl">
          {/* PHASE: LOBBY */}
          {room.phase === 'lobby' && (
            <div className="space-y-6 my-auto">
              <div className="text-center space-y-2">
                <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold uppercase tracking-wider">
                  O'QITUVCHI KUTISH ZALI (LOBBY)
                </span>
                <h2 className="text-2xl md:text-4xl font-black text-white tracking-tight">
                  Xona kodi: <span className="text-emerald-400 font-mono">{room.roomCode}</span>
                </h2>
                <p className="text-xs md:text-sm text-slate-400 max-w-xl mx-auto">
                  O'quvchilar ilovadan <b>"Kod bilan kirish"</b> tugmasi orqali yoki Telegram botga{' '}
                  <code className="px-1.5 py-0.5 rounded bg-slate-800 text-sky-300">/join {room.roomCode}</code> yozib kirishlari mumkin.
                </p>
                {botJoinUrl && (
                  <div className="text-[11px] font-mono text-slate-400 break-all">
                    Bot havola: <span className="text-sky-400">{botJoinUrl}</span>
                  </div>
                )}
              </div>

              {/* Connected Players Grid */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 min-h-[140px]">
                <div className="text-xs font-bold text-slate-400 mb-3 flex items-center justify-between">
                  <span>Ulangan o'quvchilar ({room.players.length} nafar):</span>
                  <span className="text-emerald-400 animate-pulse">● Jonli yangilanmoqda</span>
                </div>
                {room.players.length === 0 ? (
                  <div className="py-8 text-center text-sm text-slate-500">
                    O'quvchilar qo'shilishini kutmoqda...
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {room.players.map((p) => {
                      const team = room.teams.find((t) => t.id === p.teamId);
                      return (
                        <div
                          key={p.id}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 flex items-center gap-2 text-xs font-bold text-white"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: team?.color || '#10B981' }}
                          />
                          <span>{p.name}</span>
                          {team && <span className="text-[10px] text-slate-400">({team.name})</span>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap justify-center gap-3">
                {room.gameMode === 'wheel' && (
                  <button
                    type="button"
                    onClick={() => sendWsAction('host:spin_wheel')}
                    className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white font-black text-sm shadow-lg"
                  >
                    🎡 Avval G'ildirakni Aylantirish
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => sendWsAction('host:start_question', { questionId: room.questions[0]?.id })}
                  className="px-8 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-black text-sm md:text-base shadow-xl flex items-center gap-2"
                >
                  <Zap className="w-5 h-5" />
                  <span>O'YINNI BOSHLASH (1-SAVOL)</span>
                </button>
              </div>
            </div>
          )}

          {/* PHASE: QUESTION (LIVE ON ALL PHONES) */}
          {room.phase === 'question' && currentQuestion && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 text-xs font-bold">
                    Savol #{room.currentQuestionIndex + 1} / {room.questions.length}
                  </span>
                  <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-xs font-bold">
                    +{(currentQuestion.points || 100) * (currentQuestion.multiplier || 1)} ball
                  </span>
                  <span className="px-3 py-1 rounded-full bg-rose-500/20 text-rose-300 font-mono text-xs font-bold">
                    -{currentQuestion.penaltyPoints * (currentQuestion.multiplier || 1)} jarima
                  </span>
                  {(currentQuestion.multiplier || 1) > 1 && (
                    <span className="px-3 py-1 rounded-full bg-amber-500 text-slate-950 font-black text-xs animate-bounce">
                      🔥 {currentQuestion.multiplier}X BONUS!
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-slate-300">
                    Javob berdi: <b className="text-emerald-400">{answeredCount}</b> / {room.players.length}
                  </span>
                  <div
                    className={`px-4 py-1.5 rounded-full font-mono text-lg font-black border flex items-center gap-1.5 ${
                      secondsLeft <= 5
                        ? 'bg-rose-500/30 border-rose-500 text-rose-300 animate-pulse'
                        : 'bg-slate-800 border-slate-700 text-white'
                    }`}
                  >
                    <Clock className="w-4 h-4" />
                    <span>{secondsLeft}s</span>
                  </div>
                </div>
              </div>

              <div className="text-center py-4">
                <div className="text-xs font-bold text-amber-400 uppercase tracking-wider mb-2">
                  {currentQuestion.category}
                </div>
                <h2 className="text-xl md:text-3xl font-black text-white leading-snug">
                  {currentQuestion.question}
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(['A', 'B', 'C', 'D'] as const).map((opt) => {
                  const txt = currentQuestion.options[opt];
                  if (!txt) return null;
                  return (
                    <div
                      key={opt}
                      className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 flex items-center gap-3"
                    >
                      <span className="w-8 h-8 rounded-xl bg-slate-800 text-slate-200 font-black flex items-center justify-center shrink-0">
                        {opt}
                      </span>
                      <span className="text-sm md:text-base font-bold text-slate-100">{txt}</span>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => sendWsAction('host:reveal_answer')}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs"
                >
                  Vaqtni tugatish va Javobni ko'rsatish →
                </button>
              </div>
            </div>
          )}

          {/* PHASE: CHEST BONUS (TREASURE & BOMB) */}
          {room.phase === 'chest_bonus' && (
            <div className="my-auto text-center space-y-6">
              <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-xs font-bold uppercase">
                XAZINA YOKI BOMBA BOSQICHI!
              </span>
              <h2 className="text-2xl font-black text-white">
                {room.lastEventMessage || "G'olib o'quvchi sandiqni tanlamoqda..."}
              </h2>
              <div className="grid grid-cols-3 gap-4 max-w-lg mx-auto">
                {room.chests.map((c) => (
                  <div
                    key={c.index}
                    className="p-6 rounded-3xl bg-slate-950 border-2 border-amber-500/50 flex flex-col items-center gap-2 animate-pulse"
                  >
                    <span className="text-4xl">🎁</span>
                    <span className="text-xs font-bold text-amber-300">Sandiq #{c.index + 1}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* PHASE: WHEEL SPIN */}
          {room.phase === 'wheel_spin' && room.wheelState && (
            <div className="my-auto text-center space-y-5">
              <h2 className="text-xl font-black text-white">{room.lastEventMessage}</h2>
              <div className="relative w-56 h-56 mx-auto flex items-center justify-center">
                <div
                  className="w-full h-full rounded-full border-4 border-amber-400 shadow-2xl transition-transform duration-[3000ms] ease-out flex items-center justify-center"
                  style={{
                    transform: `rotate(${room.wheelState.rotation}deg)`,
                    background:
                      'conic-gradient(#10B981 0% 16.6%, #EF4444 16.6% 33.3%, #3B82F6 33.3% 50%, #F59E0B 50% 66.6%, #8B5CF6 66.6% 83.3%, #EC4899 83.3% 100%)',
                  }}
                >
                  <div className="w-14 h-14 rounded-full bg-slate-950 border-4 border-amber-400 flex items-center justify-center text-xs font-black text-amber-400">
                    OMAD
                  </div>
                </div>
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[10px] border-l-transparent border-r-[10px] border-r-transparent border-t-[18px] border-t-amber-400" />
              </div>

              {!room.wheelState.spinning && (
                <div className="space-y-3">
                  <div className="inline-block px-5 py-2.5 rounded-2xl bg-amber-500/20 border border-amber-400 text-amber-300 font-black text-lg">
                    🎉 {room.wheelState.label}
                  </div>
                  <div className="flex justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => sendWsAction('host:spin_wheel')}
                      className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold"
                    >
                      🎡 Yana aylantirish
                    </button>
                    <button
                      type="button"
                      onClick={() => sendWsAction('host:next_step')}
                      className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
                    >
                      Keyingi savolni boshlash →
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PHASE: REVEAL & JEOPARDY BOARD */}
          {room.phase === 'reveal' && (
            <div className="space-y-5">
              {room.lastEventMessage && (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/40 text-center text-sm font-bold text-amber-300">
                  {room.lastEventMessage}
                </div>
              )}

              {currentQuestion && (
                <div className="p-4 rounded-2xl bg-slate-950 border border-emerald-500/40 space-y-2">
                  <div className="text-xs font-bold text-emerald-400">TO'G'RI JAVOB:</div>
                  <div className="text-base md:text-lg font-black text-white">
                    {currentQuestion.correctAnswer}) {currentQuestion.options[currentQuestion.correctAnswer as 'A' | 'B' | 'C' | 'D']}
                  </div>
                  {currentQuestion.explanation && (
                    <div className="text-xs text-slate-300">💡 {currentQuestion.explanation}</div>
                  )}
                </div>
              )}

              {/* Jeopardy Tile Selection Board */}
              {room.gameMode === 'jeopardy' && (
                <div>
                  <div className="text-xs font-bold text-slate-400 mb-2">
                    Keyingi savolni doskadan tanlang:
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                    {room.questions.map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        disabled={q.isAnswered}
                        onClick={() => sendWsAction('host:start_question', { questionId: q.id })}
                        className={`p-3 rounded-2xl border text-center transition-all ${
                          q.isAnswered
                            ? 'bg-slate-950/40 border-slate-800 text-slate-600 line-through cursor-not-allowed'
                            : 'bg-slate-800 hover:border-emerald-400 border-slate-700 text-amber-400 font-black'
                        }`}
                      >
                        <div className="text-[10px] text-slate-400 truncate">{q.category}</div>
                        <div className="text-xl font-mono my-1">{q.points}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => sendWsAction('host:finish_game')}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                >
                  🏁 O'yinni yakunlash
                </button>

                <div className="flex gap-2">
                  {room.gameMode === 'wheel' && (
                    <button
                      type="button"
                      onClick={() => sendWsAction('host:spin_wheel')}
                      className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black"
                    >
                      🎡 G'ildirakni aylantirish
                    </button>
                  )}
                  {room.gameMode !== 'jeopardy' && (
                    <button
                      type="button"
                      onClick={() => sendWsAction('host:next_step')}
                      className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black"
                    >
                      Keyingi savol →
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* PHASE: FINISHED PODIUM */}
          {room.phase === 'finished' && (
            <div className="my-auto text-center space-y-6">
              <div className="inline-flex p-4 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-400">
                <Trophy className="w-10 h-10" />
              </div>
              <h2 className="text-2xl md:text-3xl font-black text-white">
                🏆 Yakuniy G'oliblar Podiumi!
              </h2>

              <div className="max-w-lg mx-auto space-y-2 text-left">
                {(room.isTeamMode ? sortedTeams : sortedPlayers).map((item, idx) => {
                  const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`;
                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                        idx === 0
                          ? 'bg-amber-950/40 border-amber-500 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3 font-bold text-sm">
                        <span className="text-lg">{medal}</span>
                        <span>{item.name}</span>
                      </div>
                      <div className="font-mono font-black text-base text-emerald-400">
                        {item.score > 0 ? `+${item.score}` : item.score} ball
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  disabled={botSending}
                  onClick={handleSendReportToBot}
                  className="px-6 py-3 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold flex items-center gap-2"
                >
                  {botSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>Natijalarni Telegram Botga yuborish</span>
                </button>
                <button
                  type="button"
                  onClick={() => sendWsAction('host:restart_game')}
                  className="px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Qayta o'ynash</span>
                </button>
              </div>
            </div>
          )}
        </main>
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: STUDENT / PLAYER LIVE MOBILE SCREEN
  // =========================================================================
  const myTeam = room.teams.find((t) => t.id === currentPlayer?.teamId);
  const myLastAns =
    currentQuestion && currentPlayer?.lastAnswer?.questionId === currentQuestion.id
      ? currentPlayer.lastAnswer
      : null;
  const sortedStandings = room.isTeamMode
    ? [...room.teams].sort((a, b) => b.score - a.score)
    : [...room.players].sort((a, b) => b.score - a.score);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 pb-24 flex flex-col gap-4">
      {/* Student Header */}
      <header className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={leaveRoom}
            className="p-2 rounded-xl bg-slate-800 text-slate-300"
          >
            <LogOut className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              <span className="font-bold text-sm text-white truncate">{currentPlayer?.name}</span>
            </div>
            {myTeam && (
              <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: myTeam.color }} />
                <span>{myTeam.name} ({myTeam.score > 0 ? `+${myTeam.score}` : myTeam.score})</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-right">
            <div className="text-[10px] text-slate-400">Ballingiz</div>
            <div
              className={`font-mono text-base font-black ${
                (currentPlayer?.score || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {(currentPlayer?.score || 0) > 0 ? `+${currentPlayer?.score}` : currentPlayer?.score || 0}
            </div>
          </div>
          <button
            type="button"
            onClick={toggleMute}
            className="p-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex flex-col justify-center max-w-lg w-full mx-auto">
        {/* STUDENT LOBBY */}
        {room.phase === 'lobby' && (
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 text-center space-y-5 shadow-xl">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto animate-bounce">
              <Gamepad2 className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-xl font-black text-white">Siz o'yindasiz! 🎉</h2>
              <p className="text-xs text-slate-400 mt-1">
                O'qituvchi o'yinni boshlashini kuting...
              </p>
            </div>

            {room.isTeamMode && room.teams.length > 0 && (
              <div className="space-y-2 text-left pt-2 border-t border-slate-800">
                <div className="text-xs font-bold text-slate-300">Jamoangiz (o'zgartirish mumkin):</div>
                <div className="grid grid-cols-2 gap-2">
                  {room.teams.map((t) => {
                    const selected = currentPlayer?.teamId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => sendWsAction('player:switch_team', { teamId: t.id })}
                        className={`p-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition-all ${
                          selected
                            ? 'bg-slate-800 border-emerald-400 text-white'
                            : 'bg-slate-950 border-slate-800 text-slate-400'
                        }`}
                      >
                        <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                        <span className="truncate">{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* STUDENT LIVE QUESTION */}
        {room.phase === 'question' && currentQuestion && (
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-indigo-400">
                Savol #{room.currentQuestionIndex + 1}
              </span>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-xs font-bold">
                  +{currentQuestion.points * (currentQuestion.multiplier || 1)}
                </span>
                <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-mono text-xs font-bold">
                  -{currentQuestion.penaltyPoints * (currentQuestion.multiplier || 1)}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full font-mono text-xs font-black ${
                    secondsLeft <= 5 ? 'bg-rose-600 text-white animate-pulse' : 'bg-slate-800 text-white'
                  }`}
                >
                  ⏱ {secondsLeft}s
                </span>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 text-center shadow-lg">
              <h2 className="text-lg md:text-xl font-extrabold text-white leading-snug">
                {currentQuestion.question}
              </h2>
            </div>

            {myLastAns ? (
              <div className="p-6 rounded-3xl bg-indigo-950/50 border border-indigo-500/40 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-indigo-400 mx-auto animate-pulse" />
                <div className="text-base font-extrabold text-white">
                  Javobingiz ({myLastAns.answer}) qabul qilindi!
                </div>
                <p className="text-xs text-slate-400">Boshqalar javob berishini kuting...</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5">
                {(['A', 'B', 'C', 'D'] as const).map((opt, idx) => {
                  const txt = currentQuestion.options[opt];
                  if (!txt) return null;
                  const colors = [
                    'from-rose-600 to-red-700 border-rose-500',
                    'from-blue-600 to-indigo-700 border-blue-500',
                    'from-amber-500 to-orange-600 border-amber-400',
                    'from-emerald-600 to-teal-700 border-emerald-500',
                  ];
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => sendWsAction('player:submit_answer', { answer: opt })}
                      className={`p-4 rounded-2xl bg-gradient-to-r ${colors[idx]} border text-left flex items-center gap-3 shadow-lg active:scale-95 transition-transform`}
                    >
                      <span className="w-8 h-8 rounded-xl bg-black/25 text-white font-black flex items-center justify-center shrink-0">
                        {opt}
                      </span>
                      <span className="text-sm md:text-base font-bold text-white">{txt}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* STUDENT CHEST BONUS */}
        {room.phase === 'chest_bonus' && (
          <div className="bg-slate-900 border border-amber-500/40 rounded-3xl p-6 text-center space-y-4">
            <h2 className="text-xl font-black text-amber-300">🎁 Sirli Sandiq!</h2>
            {room.chestPickerPlayerId === playerId ? (
              <>
                <p className="text-xs text-slate-300">
                  Tabriklaymiz! Siz birinchi to'g'ri topdingiz. 3 ta sandiqdan birini tanlang (Xazina yoki Bomba!):
                </p>
                <div className="grid grid-cols-3 gap-3 pt-2">
                  {room.chests.map((c) => (
                    <button
                      key={c.index}
                      type="button"
                      onClick={() => sendWsAction('player:open_chest', { chestIndex: c.index })}
                      className="p-5 rounded-2xl bg-slate-950 hover:bg-amber-950/50 border-2 border-amber-400 flex flex-col items-center gap-2 active:scale-95 transition-all"
                    >
                      <span className="text-4xl">🎁</span>
                      <span className="text-xs font-extrabold text-amber-300">Ochish</span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-300">{room.lastEventMessage}</p>
            )}
          </div>
        )}

        {/* STUDENT WHEEL SPIN */}
        {room.phase === 'wheel_spin' && room.wheelState && (
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 text-center space-y-4">
            <h2 className="text-base font-bold text-white">{room.lastEventMessage}</h2>
            <div className="relative w-44 h-44 mx-auto flex items-center justify-center">
              <div
                className="w-full h-full rounded-full border-4 border-amber-400 transition-transform duration-[3000ms] ease-out flex items-center justify-center"
                style={{
                  transform: `rotate(${room.wheelState.rotation}deg)`,
                  background:
                    'conic-gradient(#10B981 0% 16.6%, #EF4444 16.6% 33.3%, #3B82F6 33.3% 50%, #F59E0B 50% 66.6%, #8B5CF6 66.6% 83.3%, #EC4899 83.3% 100%)',
                }}
              >
                <div className="w-12 h-12 rounded-full bg-slate-950 border-2 border-amber-400 flex items-center justify-center text-[10px] font-black text-amber-400">
                  SPIN
                </div>
              </div>
              <div className="absolute -top-2 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[8px] border-l-transparent border-r-[8px] border-r-transparent border-t-[14px] border-t-amber-400" />
            </div>
            {!room.wheelState.spinning && (
              <div className="text-lg font-black text-amber-300">{room.wheelState.label}</div>
            )}
          </div>
        )}

        {/* STUDENT REVEAL */}
        {room.phase === 'reveal' && (
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5 text-center">
            {myLastAns ? (
              <div
                className={`p-4 rounded-2xl border ${
                  myLastAns.isCorrect
                    ? 'bg-emerald-950/60 border-emerald-500 text-emerald-300'
                    : 'bg-rose-950/60 border-rose-500 text-rose-300'
                }`}
              >
                <div className="text-2xl font-black">
                  {myLastAns.isCorrect ? `✅ +${myLastAns.deltaPoints} ball!` : `❌ ${myLastAns.deltaPoints} ball!`}
                </div>
                {myLastAns.speedBonus > 0 && (
                  <div className="text-xs mt-1">⚡ Tezkor javob bonusi: +{myLastAns.speedBonus}</div>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-400">
                {room.lastEventMessage || "O'qituvchi keyingi savolni tayyorlamoqda..."}
              </div>
            )}

            {currentQuestion && (
              <div className="text-left p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                <div className="text-[11px] font-bold text-emerald-400">TO'G'RI JAVOB:</div>
                <div className="text-sm font-bold text-white">
                  {currentQuestion.correctAnswer}) {currentQuestion.options[currentQuestion.correctAnswer as 'A' | 'B' | 'C' | 'D']}
                </div>
                {currentQuestion.explanation && (
                  <div className="text-xs text-slate-400 pt-1">💡 {currentQuestion.explanation}</div>
                )}
              </div>
            )}

            <div className="text-left space-y-1.5">
              <div className="text-xs font-bold text-slate-400">📊 Top Reyting:</div>
              {sortedStandings.slice(0, 5).map((item, idx) => (
                <div key={item.id} className="px-3 py-2 rounded-xl bg-slate-950 flex justify-between text-xs font-bold">
                  <span>{idx + 1}. {item.name}</span>
                  <span className="font-mono text-emerald-400">
                    {item.score > 0 ? `+${item.score}` : item.score}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* STUDENT FINISHED */}
        {room.phase === 'finished' && (
          <div className="bg-slate-900 border border-amber-500/40 rounded-3xl p-6 text-center space-y-4">
            <Trophy className="w-12 h-12 text-amber-400 mx-auto" />
            <h2 className="text-2xl font-black text-white">O'yin Yakunlandi! 🎉</h2>
            <div className="space-y-2 text-left">
              {sortedStandings.slice(0, 6).map((item, idx) => (
                <div key={item.id} className="p-3 rounded-xl bg-slate-950 flex justify-between text-xs font-bold">
                  <span>{idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`} {item.name}</span>
                  <span className="font-mono text-emerald-400">
                    {item.score > 0 ? `+${item.score}` : item.score} ball
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
