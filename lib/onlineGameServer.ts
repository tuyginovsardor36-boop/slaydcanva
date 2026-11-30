import crypto from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  GameQuestion,
  GameTeam,
  OnlineChestOption,
  OnlineGamePlayer,
  OnlineGameRoom,
  TeacherGameLanguage,
  TeacherGameMode,
} from '../src/types/editor.ts';

interface InternalRoom extends OnlineGameRoom {
  hostSecret: string;
  questionTimer?: ReturnType<typeof setTimeout>;
}

interface ClientSocketMeta {
  ws: WebSocket;
  roomCode: string;
  role: 'host' | 'player';
  playerId?: string;
}

const rooms = new Map<string, InternalRoom>();
const roomClients = new Map<string, Set<ClientSocketMeta>>();

const DEFAULT_TEAM_COLORS = ['#EF4444', '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899'];
const DEFAULT_NAMES_UZ = ['Zukko', 'Bilimdon', 'Lochinlar', 'Burgutlar', 'Alpomish', 'Yosh olimlar'];
const DEFAULT_NAMES_EN = ['Eagles', 'Champions', 'Genius', 'Titans', 'Innovators', 'Pioneers'];

function generateRoomCode(): string {
  for (let i = 0; i < 20; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

function buildDefaultTeams(count: number, lang: TeacherGameLanguage): GameTeam[] {
  const safeCount = Math.min(6, Math.max(2, count));
  const names = lang === 'en' ? DEFAULT_NAMES_EN : DEFAULT_NAMES_UZ;
  return Array.from({ length: safeCount }, (_, idx) => ({
    id: `team_${idx + 1}`,
    name: names[idx] || (lang === 'en' ? `Team ${idx + 1}` : `Jamoa ${idx + 1}`),
    color: DEFAULT_TEAM_COLORS[idx % DEFAULT_TEAM_COLORS.length],
    score: 0,
    correctAnswers: 0,
    wrongAnswers: 0,
  }));
}

function generateMysteryChests(lang: TeacherGameLanguage): OnlineChestOption[] {
  const pool: Array<{ rewardType: OnlineChestOption['rewardType']; delta: number; label: string }> =
    lang === 'en'
      ? [
          { rewardType: 'plus', delta: 150, label: '💎 +150 Jackpot!' },
          { rewardType: 'plus', delta: 75, label: '✨ +75 Bonus' },
          { rewardType: 'bomb', delta: -80, label: '💣 -80 BOMB!' },
          { rewardType: 'double', delta: 200, label: '⚡ +200 Super!' },
          { rewardType: 'minus', delta: -40, label: '⚠️ -40 Trap' },
        ]
      : [
          { rewardType: 'plus', delta: 150, label: '💎 +150 Xazina!' },
          { rewardType: 'plus', delta: 75, label: '✨ +75 Bonus' },
          { rewardType: 'bomb', delta: -80, label: '💣 -80 BOMBA!' },
          { rewardType: 'double', delta: 200, label: '⚡ +200 Super!' },
          { rewardType: 'minus', delta: -40, label: '⚠️ -40 Tuzoq' },
        ];

  // Ensure 2 positive + 1 negative/bomb shuffled into 3 chests
  const positives = pool.filter((p) => p.delta > 0).sort(() => Math.random() - 0.5).slice(0, 2);
  const negatives = pool.filter((p) => p.delta < 0).sort(() => Math.random() - 0.5).slice(0, 1);
  const picked = [...positives, ...negatives].sort(() => Math.random() - 0.5);

  return picked.map((item, index) => ({
    index,
    opened: false,
    rewardType: item.rewardType,
    delta: item.delta,
    label: item.label,
  }));
}

function sanitizeRoomForRole(room: InternalRoom, role: 'host' | 'player'): OnlineGameRoom {
  const hideAnswers = role === 'player' && room.phase === 'question';
  const safeQuestions: GameQuestion[] = room.questions.map((q) => {
    if (hideAnswers && q.id === room.currentQuestionId) {
      return {
        ...q,
        correctAnswer: '',
        explanation: undefined,
      };
    }
    return q;
  });

  const safeChests: OnlineChestOption[] = room.chests.map((c) => {
    if (!c.opened && role === 'player') {
      return {
        index: c.index,
        opened: false,
        rewardType: 'plus',
        delta: 0,
        label: '?',
      };
    }
    return c;
  });

  return {
    roomCode: room.roomCode,
    hostId: room.hostId,
    hostName: room.hostName,
    title: room.title,
    subject: room.subject,
    language: room.language,
    gameMode: room.gameMode,
    isTeamMode: room.isTeamMode,
    teams: room.teams,
    players: room.players,
    questions: safeQuestions,
    phase: room.phase,
    currentQuestionIndex: room.currentQuestionIndex,
    currentQuestionId: room.currentQuestionId,
    questionStartedAt: room.questionStartedAt,
    questionEndsAt: room.questionEndsAt,
    activeTurnTeamId: room.activeTurnTeamId,
    chests: safeChests,
    chestPickerPlayerId: room.chestPickerPlayerId,
    wheelState: room.wheelState,
    lastEventMessage: room.lastEventMessage,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}

function broadcastRoomState(roomCode: string) {
  const room = rooms.get(roomCode);
  const clients = roomClients.get(roomCode);
  if (!room || !clients) return;

  room.updatedAt = Date.now();
  const hostPayload = JSON.stringify({ type: 'room:state', room: sanitizeRoomForRole(room, 'host') });
  const playerPayload = JSON.stringify({ type: 'room:state', room: sanitizeRoomForRole(room, 'player') });

  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(client.role === 'host' ? hostPayload : playerPayload);
    }
  }
}

export function createOnlineGameRoom(params: {
  hostId: string;
  hostName: string;
  title: string;
  subject: string;
  language: TeacherGameLanguage;
  gameMode: TeacherGameMode;
  isTeamMode: boolean;
  teamCount?: number;
  customTeamNames?: string[];
  questions: GameQuestion[];
}): { room: OnlineGameRoom; hostSecret: string } {
  // Cleanup expired rooms (> 4 hours old)
  const now = Date.now();
  for (const [code, existing] of rooms.entries()) {
    if (now - existing.updatedAt > 4 * 60 * 60 * 1000) {
      if (existing.questionTimer) clearTimeout(existing.questionTimer);
      rooms.delete(code);
      roomClients.delete(code);
    }
  }

  const roomCode = generateRoomCode();
  const hostSecret = crypto.randomBytes(16).toString('hex');
  const lang: TeacherGameLanguage = params.language === 'en' ? 'en' : 'uz';
  const teams = params.isTeamMode
    ? buildDefaultTeams(params.teamCount || 2, lang).map((t, idx) => ({
        ...t,
        name: params.customTeamNames?.[idx]?.trim() || t.name,
      }))
    : [];

  const cleanQuestions: GameQuestion[] = (params.questions || []).map((q, idx) => ({
    id: q.id || `gq_${idx + 1}`,
    category: q.category || (lang === 'en' ? 'General' : 'Umumiy'),
    question: q.question,
    options: q.options,
    correctAnswer: String(q.correctAnswer || 'A').toUpperCase(),
    explanation: q.explanation,
    points: Math.max(10, Number(q.points) || 100),
    penaltyPoints: Math.max(0, Number(q.penaltyPoints) ?? 30),
    multiplier: q.multiplier || 1,
    timeLimitSeconds: Math.min(90, Math.max(8, Number(q.timeLimitSeconds) || 25)),
    tabooWords: q.tabooWords || [],
    isAnswered: false,
  }));

  const room: InternalRoom = {
    roomCode,
    hostId: params.hostId || `host_${crypto.randomBytes(4).toString('hex')}`,
    hostName: params.hostName || "O'qituvchi",
    hostSecret,
    title: params.title || "Online Sinf O'yini",
    subject: params.subject || 'Umumiy fan',
    language: lang,
    gameMode: params.gameMode || 'quiz',
    isTeamMode: Boolean(params.isTeamMode),
    teams,
    players: [],
    questions: cleanQuestions,
    phase: 'lobby',
    currentQuestionIndex: -1,
    currentQuestionId: null,
    questionStartedAt: null,
    questionEndsAt: null,
    activeTurnTeamId: teams[0]?.id || null,
    chests: [],
    chestPickerPlayerId: null,
    wheelState: null,
    lastEventMessage: null,
    createdAt: now,
    updatedAt: now,
  };

  rooms.set(roomCode, room);
  roomClients.set(roomCode, new Set());
  return { room: sanitizeRoomForRole(room, 'host'), hostSecret };
}

export function getOnlineGameRoomPublic(roomCode: string): OnlineGameRoom | null {
  const room = rooms.get(roomCode.trim());
  if (!room) return null;
  return sanitizeRoomForRole(room, 'player');
}

export function joinOnlineGameRoom(params: {
  roomCode: string;
  playerName: string;
  teamId?: string | null;
  existingPlayerId?: string;
}): { ok: true; room: OnlineGameRoom; player: OnlineGamePlayer } | { ok: false; error: string } {
  const code = params.roomCode.trim();
  const room = rooms.get(code);
  if (!room) {
    return { ok: false, error: "Bunday xona kodi topilmadi yoki o'yin tugagan." };
  }

  const cleanName = params.playerName.trim().slice(0, 32);
  if (!cleanName) {
    return { ok: false, error: "Ismingizni kiriting." };
  }

  // Reconnect if existingPlayerId matches
  if (params.existingPlayerId) {
    const existing = room.players.find((p) => p.id === params.existingPlayerId);
    if (existing) {
      existing.connected = true;
      existing.name = cleanName || existing.name;
      broadcastRoomState(code);
      return { ok: true, room: sanitizeRoomForRole(room, 'player'), player: existing };
    }
  }

  let assignedTeamId: string | null = null;
  if (room.isTeamMode && room.teams.length > 0) {
    const requestedTeam = params.teamId ? room.teams.find((t) => t.id === params.teamId) : null;
    if (requestedTeam) {
      assignedTeamId = requestedTeam.id;
    } else {
      // Auto-balance to team with fewest players
      const counts = new Map<string, number>();
      room.teams.forEach((t) => counts.set(t.id, 0));
      room.players.forEach((p) => {
        if (p.teamId && counts.has(p.teamId)) {
          counts.set(p.teamId, (counts.get(p.teamId) || 0) + 1);
        }
      });
      assignedTeamId = [...counts.entries()].sort((a, b) => a[1] - b[1])[0]?.[0] || room.teams[0].id;
    }
  }

  const player: OnlineGamePlayer = {
    id: `pl_${crypto.randomBytes(5).toString('hex')}`,
    name: cleanName,
    teamId: assignedTeamId,
    score: 0,
    streak: 0,
    correctAnswers: 0,
    wrongAnswers: 0,
    connected: true,
    joinedAt: Date.now(),
  };

  room.players.push(player);
  room.lastEventMessage =
    room.language === 'en' ? `${player.name} joined the game!` : `${player.name} o'yinga qo'shildi!`;
  broadcastRoomState(code);

  return { ok: true, room: sanitizeRoomForRole(room, 'player'), player };
}

function finalizeQuestionPhase(room: InternalRoom) {
  if (room.questionTimer) {
    clearTimeout(room.questionTimer);
    room.questionTimer = undefined;
  }
  if (room.phase !== 'question') return;

  const q = room.questions.find((item) => item.id === room.currentQuestionId);
  if (q) {
    q.isAnswered = true;
    const anyCorrect = room.players.some(
      (p) => p.lastAnswer?.questionId === q.id && p.lastAnswer.isCorrect
    );
    q.isCorrect = anyCorrect;
  }

  // If treasure_bomb mode and someone got it right, enter chest_bonus phase!
  if (room.gameMode === 'treasure_bomb' && q) {
    const fastestCorrectPlayer = room.players
      .filter((p) => p.lastAnswer?.questionId === q.id && p.lastAnswer.isCorrect)
      .sort((a, b) => (a.lastAnswer?.answeredAt || 0) - (b.lastAnswer?.answeredAt || 0))[0];

    if (fastestCorrectPlayer) {
      room.phase = 'chest_bonus';
      room.chests = generateMysteryChests(room.language);
      room.chestPickerPlayerId = fastestCorrectPlayer.id;
      room.lastEventMessage =
        room.language === 'en'
          ? `🎁 ${fastestCorrectPlayer.name} gets to open a Mystery Chest!`
          : `🎁 ${fastestCorrectPlayer.name} sirli sandiqni ochadi!`;
      broadcastRoomState(room.roomCode);
      return;
    }
  }

  room.phase = 'reveal';
  // Rotate active team turn if team mode
  if (room.isTeamMode && room.teams.length > 0) {
    const curIdx = room.teams.findIndex((t) => t.id === room.activeTurnTeamId);
    const nextIdx = curIdx >= 0 ? (curIdx + 1) % room.teams.length : 0;
    room.activeTurnTeamId = room.teams[nextIdx].id;
  }
  broadcastRoomState(room.roomCode);
}

function startQuestionById(room: InternalRoom, questionId: string) {
  const idx = room.questions.findIndex((q) => q.id === questionId);
  if (idx < 0) return;
  const q = room.questions[idx];
  const now = Date.now();
  const limitMs = (q.timeLimitSeconds || 25) * 1000;

  if (room.questionTimer) clearTimeout(room.questionTimer);

  room.currentQuestionIndex = idx;
  room.currentQuestionId = q.id;
  room.questionStartedAt = now;
  room.questionEndsAt = now + limitMs;
  room.phase = 'question';
  room.wheelState = null;
  room.chests = [];
  room.chestPickerPlayerId = null;
  room.lastEventMessage =
    room.language === 'en'
      ? `Question #${idx + 1} started! (+${q.points} / -${q.penaltyPoints})`
      : `${idx + 1}-savol boshlandi! (+${q.points} / -${q.penaltyPoints} ball)`;

  room.questionTimer = setTimeout(() => {
    finalizeQuestionPhase(room);
  }, limitMs + 400);

  broadcastRoomState(room.roomCode);
}

function handleSocketMessage(meta: ClientSocketMeta, raw: string) {
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  const type = typeof msg.type === 'string' ? msg.type : '';
  const room = rooms.get(meta.roomCode);
  if (!room) return;

  // Player actions
  if (type === 'player:switch_team' && meta.role === 'player' && meta.playerId && room.phase === 'lobby') {
    const teamId = typeof msg.teamId === 'string' ? msg.teamId : null;
    if (teamId && room.teams.some((t) => t.id === teamId)) {
      const player = room.players.find((p) => p.id === meta.playerId);
      if (player) {
        player.teamId = teamId;
        broadcastRoomState(room.roomCode);
      }
    }
    return;
  }

  if (type === 'player:submit_answer' && meta.role === 'player' && meta.playerId && room.phase === 'question') {
    const answer = typeof msg.answer === 'string' ? msg.answer.toUpperCase() : '';
    const q = room.questions.find((item) => item.id === room.currentQuestionId);
    const player = room.players.find((p) => p.id === meta.playerId);
    if (!q || !player || !answer) return;

    // Idempotent guard: already answered this question
    if (player.lastAnswer?.questionId === q.id) return;

    const now = Date.now();
    const isCorrect = answer === q.correctAnswer;
    const totalWindow = Math.max(5000, (room.questionEndsAt || now) - (room.questionStartedAt || now));
    const remainingRatio = Math.max(0, Math.min(1, ((room.questionEndsAt || now) - now) / totalWindow));
    const mult = q.multiplier || 1;

    let deltaPoints = 0;
    let speedBonus = 0;

    if (isCorrect) {
      speedBonus = Math.round(q.points * 0.4 * remainingRatio);
      const streakBonus = player.streak >= 2 ? 20 * Math.min(3, player.streak) : 0;
      deltaPoints = Math.round((q.points + speedBonus + streakBonus) * mult);
      player.streak += 1;
      player.correctAnswers += 1;
    } else {
      deltaPoints = -Math.round(q.penaltyPoints * mult);
      player.streak = 0;
      player.wrongAnswers += 1;
    }

    player.score += deltaPoints;
    player.lastAnswer = {
      questionId: q.id,
      answer,
      isCorrect,
      deltaPoints,
      speedBonus,
      answeredAt: now,
    };

    if (room.isTeamMode && player.teamId) {
      const team = room.teams.find((t) => t.id === player.teamId);
      if (team) {
        team.score += deltaPoints;
        if (isCorrect) team.correctAnswers += 1;
        else team.wrongAnswers += 1;
      }
    }

    // Check if all connected players answered
    const activePlayers = room.players.filter((p) => p.connected);
    const allAnswered =
      activePlayers.length > 0 && activePlayers.every((p) => p.lastAnswer?.questionId === q.id);

    if (allAnswered) {
      finalizeQuestionPhase(room);
    } else {
      broadcastRoomState(room.roomCode);
    }
    return;
  }

  if (type === 'player:open_chest' && meta.role === 'player' && meta.playerId && room.phase === 'chest_bonus') {
    if (room.chestPickerPlayerId && room.chestPickerPlayerId !== meta.playerId) return;
    const idx = Number(msg.chestIndex);
    const chest = room.chests[idx];
    const player = room.players.find((p) => p.id === meta.playerId);
    if (!chest || chest.opened || !player) return;

    chest.opened = true;
    chest.openedByPlayerId = player.id;
    chest.openedByName = player.name;
    player.score += chest.delta;
    if (room.isTeamMode && player.teamId) {
      const team = room.teams.find((t) => t.id === player.teamId);
      if (team) team.score += chest.delta;
    }

    room.lastEventMessage = `${player.name}: ${chest.label}!`;
    room.phase = 'reveal';
    broadcastRoomState(room.roomCode);
    return;
  }

  // Host-only actions
  if (meta.role !== 'host') return;

  if (type === 'host:start_question') {
    const qId = typeof msg.questionId === 'string' ? msg.questionId : '';
    if (qId) {
      startQuestionById(room, qId);
    } else {
      const nextQ = room.questions.find((q) => !q.isAnswered) || room.questions[room.currentQuestionIndex + 1];
      if (nextQ) {
        startQuestionById(room, nextQ.id);
      } else {
        room.phase = 'finished';
        broadcastRoomState(room.roomCode);
      }
    }
    return;
  }

  if (type === 'host:reveal_answer') {
    finalizeQuestionPhase(room);
    return;
  }

  if (type === 'host:next_step') {
    const nextQ = room.questions.find((q) => !q.isAnswered);
    if (!nextQ) {
      room.phase = 'finished';
      room.lastEventMessage = room.language === 'en' ? '🏆 Game Finished!' : "🏆 O'yin yakunlandi!";
      broadcastRoomState(room.roomCode);
      return;
    }
    if (room.gameMode === 'jeopardy') {
      // Back to Jeopardy board selection view (`reveal` shows board or let host pick)
      room.currentQuestionId = null;
      room.phase = 'reveal';
      broadcastRoomState(room.roomCode);
    } else {
      startQuestionById(room, nextQ.id);
    }
    return;
  }

  if (type === 'host:spin_wheel') {
    const slices = [
      { label: '+100 Bonus 🌟', delta: 100, type: 'plus' as const },
      { label: '-50 Jarima 💥', delta: -50, type: 'minus' as const },
      { label: '+50 Omad ✨', delta: 50, type: 'plus' as const },
      { label: '-25 Xavf ⚠️', delta: -25, type: 'minus' as const },
      { label: '2x Keyingi Savol ⚡', delta: 0, type: 'double' as const },
      { label: 'Tezkor Savol! 🎯', delta: 0, type: 'question' as const },
    ];
    const pickedIdx = Math.floor(Math.random() * slices.length);
    const slice = slices[pickedIdx];
    const prevRot = room.wheelState?.rotation || 0;
    const newRot = prevRot + 1440 + pickedIdx * (360 / slices.length) + 25;

    const targetTeam =
      room.isTeamMode && room.teams.length > 0
        ? room.teams.find((t) => t.id === room.activeTurnTeamId) || room.teams[0]
        : null;
    const targetPlayer =
      !room.isTeamMode && room.players.length > 0
        ? room.players[Math.floor(Math.random() * room.players.length)]
        : null;

    room.phase = 'wheel_spin';
    room.wheelState = {
      spinning: true,
      rotation: newRot,
      label: slice.label,
      delta: slice.delta,
      type: slice.type,
      targetTeamId: targetTeam?.id,
      targetPlayerId: targetPlayer?.id,
    };
    room.lastEventMessage =
      room.language === 'en'
        ? `🎡 Spinning wheel for ${targetTeam?.name || targetPlayer?.name || 'All'}...`
        : `🎡 ${targetTeam?.name || targetPlayer?.name || 'Barcha'} uchun g'ildirak aylanmoqda...`;
    broadcastRoomState(room.roomCode);

    setTimeout(() => {
      const latestRoom = rooms.get(room.roomCode);
      if (!latestRoom || latestRoom.phase !== 'wheel_spin' || !latestRoom.wheelState) return;
      latestRoom.wheelState.spinning = false;
      if (slice.delta !== 0) {
        if (targetTeam) targetTeam.score += slice.delta;
        else if (targetPlayer) targetPlayer.score += slice.delta;
      }
      if (slice.type === 'double') {
        const nextUnanswered = latestRoom.questions.find((q) => !q.isAnswered);
        if (nextUnanswered) nextUnanswered.multiplier = 2;
      }
      latestRoom.lastEventMessage = `🎡 ${targetTeam?.name || targetPlayer?.name || 'Natija'}: ${slice.label}`;
      broadcastRoomState(latestRoom.roomCode);
    }, 3100);
    return;
  }

  if (type === 'host:adjust_score') {
    const delta = Number(msg.delta) || 0;
    const teamId = typeof msg.teamId === 'string' ? msg.teamId : null;
    const playerId = typeof msg.playerId === 'string' ? msg.playerId : null;
    if (teamId) {
      const team = room.teams.find((t) => t.id === teamId);
      if (team) team.score += delta;
    } else if (playerId) {
      const player = room.players.find((p) => p.id === playerId);
      if (player) {
        player.score += delta;
        if (room.isTeamMode && player.teamId) {
          const team = room.teams.find((t) => t.id === player.teamId);
          if (team) team.score += delta;
        }
      }
    }
    broadcastRoomState(room.roomCode);
    return;
  }

  if (type === 'host:finish_game') {
    if (room.questionTimer) clearTimeout(room.questionTimer);
    room.phase = 'finished';
    room.lastEventMessage = room.language === 'en' ? '🏆 Final Podium!' : "🏆 Yakuniy natijalar!";
    broadcastRoomState(room.roomCode);
    return;
  }

  if (type === 'host:restart_game') {
    if (room.questionTimer) clearTimeout(room.questionTimer);
    room.phase = 'lobby';
    room.currentQuestionIndex = -1;
    room.currentQuestionId = null;
    room.questionStartedAt = null;
    room.questionEndsAt = null;
    room.wheelState = null;
    room.chests = [];
    room.teams.forEach((t) => {
      t.score = 0;
      t.correctAnswers = 0;
      t.wrongAnswers = 0;
    });
    room.players.forEach((p) => {
      p.score = 0;
      p.streak = 0;
      p.correctAnswers = 0;
      p.wrongAnswers = 0;
      p.lastAnswer = undefined;
    });
    room.questions.forEach((q) => {
      q.isAnswered = false;
      q.isCorrect = undefined;
      q.multiplier = 1;
    });
    broadcastRoomState(room.roomCode);
  }
}

export function attachGameWebSocketServer(httpServer: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request: IncomingMessage, socket, head) => {
    try {
      const urlObj = new URL(request.url || '/', 'http://localhost');
      if (urlObj.pathname !== '/ws/game') {
        return; // Let other handlers or close if unused
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        const roomCode = (urlObj.searchParams.get('room') || '').trim();
        const hostSecret = urlObj.searchParams.get('hostSecret') || '';
        const playerId = urlObj.searchParams.get('playerId') || '';
        const room = rooms.get(roomCode);

        if (!room) {
          ws.send(JSON.stringify({ type: 'room:error', error: "Xona topilmadi." }));
          ws.close();
          return;
        }

        const isHost = Boolean(hostSecret && hostSecret === room.hostSecret);
        const role: 'host' | 'player' = isHost ? 'host' : 'player';

        if (!isHost && playerId) {
          const p = room.players.find((pl) => pl.id === playerId);
          if (p) p.connected = true;
        }

        const meta: ClientSocketMeta = {
          ws,
          roomCode,
          role,
          playerId: playerId || undefined,
        };

        let set = roomClients.get(roomCode);
        if (!set) {
          set = new Set();
          roomClients.set(roomCode, set);
        }
        set.add(meta);

        // Send initial authoritative state
        ws.send(JSON.stringify({ type: 'room:state', room: sanitizeRoomForRole(room, role) }));
        if (!isHost && playerId) {
          broadcastRoomState(roomCode);
        }

        ws.on('message', (data) => {
          handleSocketMessage(meta, data.toString());
        });

        ws.on('close', () => {
          const clientSet = roomClients.get(roomCode);
          clientSet?.delete(meta);
          if (!isHost && meta.playerId) {
            const p = room.players.find((pl) => pl.id === meta.playerId);
            if (p) {
              p.connected = false;
              broadcastRoomState(roomCode);
            }
          }
        });
      });
    } catch {
      socket.destroy();
    }
  });

  return wss;
}
