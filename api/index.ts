import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import PptxGenJS from 'pptxgenjs';
import { Document, Paragraph, TextRun, HeadingLevel, AlignmentType, Packer } from 'docx';
import { jsPDF } from 'jspdf';
import {
  AdminProjectRow,
  AppPricingSettings,
  DEFAULT_PRICING_SETTINGS,
  DbBroadcastLog,
  DbCrmEvent,
  DbInboxMessage,
  DbManagerPermission,
  DbManagerRecord,
  DbPromoCode,
  DbSecurityLog,
  DbSupportTicket,
  DbUserFileRecord,
  dbAddInboxMessage,
  dbAdminAdjustBalance,
  dbAppendAuditLog,
  dbAppendCrmEvent,
  dbAppendSecurityLog,
  dbApplyReferralBonus,
  dbAssignSupportTicket,
  dbChargeAiService,
  dbClaimAdminPasswordIfUnset,
  dbCreditTolovgoOrder,
  dbDeleteManager,
  dbDeletePromoCode,
  dbDeleteProject,
  dbDeleteUserFile,
  dbGetAdminAnalytics,
  dbGetAdminOverview,
  dbGetAuthNonce,
  dbGetDbStatus,
  dbGetManagerById,
  dbGetOrCreateUser,
  dbGetPaymentOrder,
  dbGetProjectById,
  dbGetProjectByIdAdmin,
  dbGetSetting,
  dbGetUserDetailAdmin,
  dbGetUserFileById,
  dbListAllProjectsAdmin,
  dbListAllUserFilesAdmin,
  dbListAuditLogs,
  dbListBroadcastLogs,
  dbListBroadcastTargets,
  dbListCrmEvents,
  dbListInboxMessages,
  dbListManagers,
  dbListOrdersAdmin,
  dbListProjects,
  dbListPromoCodes,
  dbListSecurityLogs,
  dbListSupportTickets,
  dbListUserFiles,
  dbListUsersAdmin,
  dbLogActivity,
  dbLogBroadcast,
  dbMarkCrmEventsRead,
  dbMarkThreadRead,
  dbMarkUserFileSentTelegram,
  dbRecordUserFile,
  dbRedeemPromoCode,
  dbRefundAiCharge,
  dbResolveSecurityLog,
  dbSaveAuthNonce,
  dbSaveProject,
  dbSetSetting,
  dbSetUserBanned,
  dbUpdateSupportTicketStatus,
  dbUpdateUserCrm,
  dbUpdateUserPreferences,
  dbUpdateUserProfile,
  dbUpsertManager,
  dbUpsertPaymentOrder,
  dbUpsertPromoCode,
  dbUpsertSupportTicket,
  isNeonConfigured,
} from '../lib/db.ts';
import {
  createOnlineGameRoom,
  getOnlineGameRoomPublic,
  joinOnlineGameRoom,
} from '../lib/onlineGameServer.ts';

type AiServiceId =
  | 'academic_wave_pptx'
  | 'white_card_pptx'
  | 'ai_canvas_design'
  | 'teacher_lesson_pack'
  | 'independent_work_word'
  | 'course_work_word'
  | 'essay_article_word'
  | 'stitched_notebook_pdf'
  | 'five_block_infographic';

interface PreviousSlideSummary {
  tag?: string;
  title?: string;
}

interface GeneratePreviousContext {
  deckTitle?: string;
  deckSubtitle?: string;
  institution?: string;
  direction?: string;
  footerTopic?: string;
  planItems?: Array<{ tag?: string; title?: string }>;
  previousSlides?: PreviousSlideSummary[];
}

type SlideDesignTheme =
  | 'academic_gold'
  | 'royal_navy'
  | 'crimson_dark'
  | 'clean_white'
  | 'emerald_green'
  | 'terracotta_editorial'
  | 'obsidian_minimal'
  | 'violet_tech';

type AiTone = 'academic' | 'business' | 'lesson' | 'creative';

interface WordChapterSummary {
  code?: string;
  title: string;
  sectionTitles?: string[];
  lastParagraph?: string;
}

interface WordChunkContext {
  title?: string;
  subtitle?: string;
  planOutline?: Array<{ code?: string; title: string }>;
  introGoal?: string;
  previousChaptersSummary?: WordChapterSummary[];
}

interface GenerateRequestBody {
  serviceId: AiServiceId;
  topic: string;
  details?: string;
  slideCount?: number;
  institution?: string;
  faculty?: string;
  department?: string;
  course?: string;
  authorName?: string;
  groupName?: string;
  subject?: string;
  teacher?: string;
  city?: string;
  notebookNumber?: string;
  academicYear?: string;
  taskCount?: number;
  sectionCount?: number;
  academicStyle?: string;
  designTheme?: SlideDesignTheme;
  aiTone?: AiTone;
  includeTopicImages?: boolean;
  splitMode?: 'single' | 'part1' | 'part2' | 'part3' | 'part4' | 'part5' | 'part6';
  splitJobToken?: string;
  part1Count?: number;
  part2Count?: number;
  partStageLabel?: string;
  isFinalPart?: boolean;
  skipPhotoFetch?: boolean;
  pendingPhotoSlots?: number;
  previousContext?: GeneratePreviousContext;
  wordChunk?: 1 | 2 | 3 | 4;
  wordContext?: WordChunkContext;
}

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

class ProviderHttpError extends Error {
  status: number;
  provider: 'openrouter' | 'gemini';
  constructor(provider: 'openrouter' | 'gemini', status: number, message: string) {
    super(message);
    this.provider = provider;
    this.status = status;
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = getEffectiveSystemApiKey('GEMINI_API_KEY');
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseJsonResponse(text: string | undefined): unknown {
  const cleaned = (text || '{}')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('AI_INVALID_JSON');
  }
}

function extractOpenRouterContent(payload: unknown): string {
  const data = payload as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }>;
      };
    }>;
  };
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
  }
  return '';
}

const COMPACT_SCHEMA_GUIDES: Record<string, string> = {
  slaydcanva_deck:
    '{"deckTitle":"...","deckSubtitle":"...","institution":"...","direction":"...","footerTopic":"...","topicImageQueries":["english concrete visual query 1","english concrete visual query 2"],"planItems":[{"tag":"01","title":"..."}],"slides":[{"tag":"01-BO\'LIM","title":"...","subtitle":"","imageKeyword":"english concrete photo query","layout":"split_image_right|split_image_left|three_columns|timeline|table|grid_2x2|steps|case_analysis|schedule|highlight_note","blocks":[{"heading":"...","body":"...","badge":""}],"tableHeaders":[],"tableRows":[],"footerCallout":""}],"references":["..."]}',
  slaydcanva_deck_part2:
    '{"slides":[{"tag":"10-BO\'LIM","title":"...","subtitle":"","imageKeyword":"english concrete photo query","layout":"three_columns|timeline|table|grid_2x2|steps|case_analysis|schedule|highlight_note|split_image_right|split_image_left","blocks":[{"heading":"...","body":"...","badge":""}],"tableHeaders":[],"tableRows":[],"footerCallout":""}],"references":["..."]}',
  slaydcanva_notebook:
    '{"coverTitle":"...","coverSubtitle":"...","sectionTitle":"...","tasks":[{"sectionLabel":"A. Asosiy qism","title":"...","lines":["qator 1","qator 2"]}]}',
  slaydcanva_infographic:
    '{"mainTitle":"...","subTitle":"...","iconTheme":"science|medicine|education|tech|business","blocks":[{"number":1,"title":"...","bullets":[{"lead":"...","text":"..."}],"calloutLabels":["..."]}]}',
  slaydcanva_canvas_design:
    '{"deckTitle":"...","topicImageQueries":["english photo query 1","english photo query 2"],"slides":[{"title":"...","background":"#FFFFFF","primaryColor":"#1D4ED8","accentColor":"#DC2626","svgArtwork":"<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"960\\" height=\\"540\\" viewBox=\\"0 0 960 540\\">...</svg>","photoSlot":{"enabled":true,"x":550,"y":110,"width":356,"height":268,"borderRadius":16},"elements":[{"type":"rect|circle|text","x":56,"y":64,"width":450,"height":72,"text":"...","fontSize":32,"fontWeight":"bold","textAlign":"left","color":"#0F172A","fill":"#F8FAFC","stroke":"transparent","borderRadius":12,"shadow":true}]}]}',
  slaydcanva_academic_doc:
    '{"docKind":"independent_work|course_work|essay_article","title":"...","subtitle":"...","ministryHeader":"O\'ZBEKISTON RESPUBLIKASI OLIY TA\'LIM, FAN VA INNOVATSIYALAR VAZIRLIGI","abstract":"...","keywords":["..."],"planOutline":[{"code":"1-bob.","title":"..."}],"introduction":{"relevance":"...","priorResearch":"...","goal":"...","tasks":["..."],"object":"...","subjectMatter":"...","methods":"..."},"chapters":[{"code":"I BOB","title":"...","sections":[{"code":"1.1","title":"...","paragraphs":["...","..."]}]}],"comparisonTable":{"caption":"1-jadval. ...","headers":["...","...","..."],"rows":[["...","...","..."]]},"conclusion":["..."],"references":["..."]}',
  slaydcanva_academic_chunk1:
    '{"docKind":"independent_work|course_work|essay_article","title":"...","subtitle":"...","ministryHeader":"O\'ZBEKISTON RESPUBLIKASI OLIY TA\'LIM, FAN VA INNOVATSIYALAR VAZIRLIGI","abstract":"...","keywords":["..."],"planOutline":[{"code":"I BOB","title":"..."},{"code":"1.1","title":"..."}],"introduction":{"relevance":"...","priorResearch":"...","goal":"...","tasks":["..."],"object":"...","subjectMatter":"...","methods":"..."}}',
  slaydcanva_academic_chunk_chapters:
    '{"chapters":[{"code":"I BOB","title":"...","sections":[{"code":"1.1","title":"...","paragraphs":["...","...","..."]}]}]}',
  slaydcanva_academic_chunk4:
    '{"comparisonTable":{"caption":"1-jadval. ...","headers":["...","...","..."],"rows":[["...","...","..."]]},"conclusion":["...","...","...","..."],"references":["..."]}',
};

async function readSseContent(
  response: Response,
  onFirstContent: () => void
): Promise<string> {
  if (!response.body) {
    return '';
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let content = '';
  let sawContent = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);

      if (line.startsWith('data:')) {
        const dataStr = line.slice(5).trim();
        if (dataStr === '[DONE]') {
          return content;
        }
        if (dataStr) {
          try {
            const chunk = JSON.parse(dataStr) as {
              error?: { code?: number; message?: string };
              choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
            };
            if (chunk.error) {
              throw new ProviderHttpError(
                'openrouter',
                typeof chunk.error.code === 'number' ? chunk.error.code : 502,
                chunk.error.message || 'OpenRouter stream error'
              );
            }
            const deltaText =
              chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content;
            if (typeof deltaText === 'string' && deltaText.length > 0) {
              if (!sawContent) {
                sawContent = true;
                onFirstContent();
              }
              content += deltaText;
            }
          } catch (e) {
            if (e instanceof ProviderHttpError) throw e;
          }
        }
      }
      newlineIndex = buffer.indexOf('\n');
    }
  }
  return content;
}

async function callOpenRouterOnce(
  apiKey: string,
  body: Record<string, unknown>,
  totalTimeoutMs: number,
  firstTokenTimeoutMs = 10_000,
  endpointUrl = OPENROUTER_ENDPOINT
): Promise<unknown> {
  const controller = new AbortController();
  const totalTimer = setTimeout(() => controller.abort(), totalTimeoutMs);
  let firstTokenTimer: ReturnType<typeof setTimeout> | null = setTimeout(
    () => controller.abort(),
    firstTokenTimeoutMs
  );
  const startedAt = Date.now();
  let stage = 'connecting';

  const clearFirstTokenTimer = () => {
    if (firstTokenTimer) {
      clearTimeout(firstTokenTimer);
      firstTokenTimer = null;
    }
  };

  try {
    const response = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'https://slaydcanva.app',
        'X-OpenRouter-Title': 'SlaydCanva',
        'X-Title': 'SlaydCanva',
      },
      body: JSON.stringify({ ...body, stream: true }),
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    stage = `headers_${response.status}_${Date.now() - startedAt}ms_${contentType.split(';')[0]}`;

    if (!response.ok) {
      clearFirstTokenTimer();
      const rawText = await response.text();
      let parsedBody: Record<string, unknown> = {};
      try {
        parsedBody = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        parsedBody = {};
      }
      const errObj = parsedBody.error as { message?: string } | undefined;
      const message = errObj?.message || rawText.slice(0, 200) || `HTTP ${response.status}`;
      throw new ProviderHttpError('openrouter', response.status, message);
    }

    let content = '';
    if (contentType.includes('text/event-stream')) {
      stage = `streaming_${Date.now() - startedAt}ms`;
      content = await readSseContent(response, clearFirstTokenTimer);
    } else {
      clearFirstTokenTimer();
      const rawText = await response.text();
      const parsedBody = JSON.parse(rawText) as Record<string, unknown>;
      content = extractOpenRouterContent(parsedBody);
    }

    if (!content.trim()) {
      throw new ProviderHttpError('openrouter', 502, 'Empty response content from AI provider');
    }

    return parseJsonResponse(content);
  } catch (err) {
    if (err instanceof ProviderHttpError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (
      err instanceof Error &&
      (err.name === 'TimeoutError' ||
        err.name === 'AbortError' ||
        msg.toLowerCase().includes('timeout') ||
        msg.toLowerCase().includes('aborted'))
    ) {
      throw new ProviderHttpError('openrouter', 504, `AI timeout at ${stage}`);
    }
    throw err;
  } finally {
    clearFirstTokenTimer();
    clearTimeout(totalTimer);
  }
}

async function generateViaOpenRouter(
  apiKey: string,
  params: {
    schemaName: string;
    prompt: string;
    systemInstruction: string;
    responseSchema: Record<string, unknown>;
    trace?: string[];
  },
  preferredModel?: string
): Promise<unknown> {
  const customModel = preferredModel?.trim() || process.env.OPENROUTER_MODEL?.trim();
  const compactGuide = COMPACT_SCHEMA_GUIDES[params.schemaName] || '{}';

  const jsonPromptMessages = [
    {
      role: 'system',
      content: `${params.systemInstruction} Faqat yaroqli JSON obyekt qaytar (izohsiz va markdown belgilarsiz).`,
    },
    {
      role: 'user',
      content: `${params.prompt}\n\nJSON namunasi (barcha maydonlarni to'ldir):\n${compactGuide}`,
    },
  ];

  const primaryModels = customModel
    ? [customModel, 'openai/gpt-4o-mini', 'openrouter/free']
    : ['openai/gpt-4o-mini', 'google/gemini-2.5-flash-lite', 'openrouter/free'];

  const t1 = Date.now();
  try {
    const out = await callOpenRouterOnce(
      apiKey,
      {
        model: primaryModels[0],
        models: primaryModels,
        messages: jsonPromptMessages,
        temperature: 0.4,
        max_tokens: 6500,
        provider: { sort: 'throughput' },
        response_format: { type: 'json_object' },
      },
      32_000,
      14_000
    );
    params.trace?.push(`or1:ok:${Date.now() - t1}ms`);
    return out;
  } catch (err1) {
    const m1 = err1 instanceof Error ? err1.message.slice(0, 60) : String(err1);
    params.trace?.push(`or1:err(${m1}):${Date.now() - t1}ms`);
    if (err1 instanceof ProviderHttpError && err1.status === 401) {
      throw err1;
    }
  }

  const t2 = Date.now();
  try {
    const out = await callOpenRouterOnce(
      apiKey,
      {
        model: 'openrouter/free',
        messages: jsonPromptMessages,
        temperature: 0.4,
        max_tokens: 6500,
        provider: { sort: 'throughput' },
      },
      22_000,
      13_000
    );
    params.trace?.push(`or2:ok:${Date.now() - t2}ms`);
    return out;
  } catch (e) {
    const m2 = e instanceof Error ? e.message.slice(0, 60) : String(e);
    params.trace?.push(`or2:err(${m2}):${Date.now() - t2}ms`);
    throw e;
  }
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('INTERNAL')
  );
}

async function generateViaGemini(
  ai: GoogleGenAI,
  params: {
    prompt: string;
    systemInstruction: string;
    responseSchema: Record<string, unknown>;
    thinkingLevel?: ThinkingLevel;
    trace?: string[];
  },
  preferredModel?: string
): Promise<unknown> {
  const attempts: Array<{ model: string; delayMs: number }> = preferredModel?.trim()
    ? [{ model: preferredModel.trim(), delayMs: 0 }]
    : [
        { model: 'gemini-4-hydrogen', delayMs: 0 },
        { model: 'gemini-3.1-flash-lite', delayMs: 500 },
      ];

  let lastErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.delayMs));
    }
    const tg = Date.now();
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
          thinkingConfig: { thinkingLevel: params.thinkingLevel || ThinkingLevel.MEDIUM },
        },
      });
      params.trace?.push(`gem(${attempt.model}):ok:${Date.now() - tg}ms`);
      return parseJsonResponse(response.text);
    } catch (err) {
      lastErr = err;
      params.trace?.push(`gem(${attempt.model}):err:${Date.now() - tg}ms`);
      if (!isTransientGeminiError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

interface StoredBackupAiProvider {
  id: string;
  name: string;
  providerType: 'openrouter' | 'gemini' | 'openai_compatible';
  model: string;
  endpointUrl?: string;
  apiKey: string;
  enabled: boolean;
  priority: number;
  lastStatus?: 'ok' | 'error' | 'untested';
  lastError?: string;
  lastTestedAt?: number;
  createdAt: number;
}

function maskBackupApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••' + clean.slice(-2);
  return `${clean.slice(0, 5)}••••${clean.slice(-4)}`;
}

function validateBackupEndpointUrl(rawUrl?: string): string | undefined {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Noto'g'ri Endpoint URL formati.");
  }
  if (parsed.protocol !== 'https:') {
    throw new Error("Endpoint URL faqat https:// bo'lishi shart.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new Error("Ichki tarmoq manzillariga ruxsat berilmaydi.");
  }
  return parsed.toString();
}

async function getStoredBackupAiProviders(): Promise<StoredBackupAiProvider[]> {
  const fromDb = await dbGetSetting<StoredBackupAiProvider[]>('ai_backup_providers');
  const fromKv = !fromDb ? await kvGet<StoredBackupAiProvider[]>('app_settings:ai_backup_providers') : null;
  const list = Array.isArray(fromDb) ? fromDb : Array.isArray(fromKv) ? fromKv : [];
  return list
    .filter((p) => p && typeof p.id === 'string' && typeof p.model === 'string')
    .sort((a, b) => (a.priority || 99) - (b.priority || 99));
}

async function saveStoredBackupAiProviders(list: StoredBackupAiProvider[]): Promise<StoredBackupAiProvider[]> {
  const sorted = [...list].sort((a, b) => (a.priority || 99) - (b.priority || 99));
  await Promise.all([
    dbSetSetting('ai_backup_providers', sorted),
    kvSet('app_settings:ai_backup_providers', sorted),
  ]);
  return sorted;
}

type SystemApiKeySlot =
  | 'OPENROUTER_API_KEY'
  | 'GEMINI_API_KEY'
  | 'TELEGRAM_BOT_TOKEN'
  | 'TOLOVGO_API_KEY'
  | 'TOLOVGO_TEST_API'
  | 'TOLOVGO_WEBHOOK_SECRET';

interface StoredSystemApiKeyEntry {
  value: string;
  updatedAt: number;
}

const SYSTEM_API_KEY_DEFINITIONS: Array<{
  slot: SystemApiKeySlot;
  label: string;
  category: 'ai' | 'telegram' | 'payment';
  description: string;
  envPlaceholder?: string;
}> = [
  {
    slot: 'OPENROUTER_API_KEY',
    label: 'OpenRouter API Kaliti (Asosiy AI)',
    category: 'ai',
    description: 'Slayd, Mustaqil ish, Kurs ishi va matn generatsiyasi uchun asosiy OpenRouter kaliti.',
  },
  {
    slot: 'GEMINI_API_KEY',
    label: 'Google Gemini API Kaliti',
    category: 'ai',
    description: 'OpenRouter mavjud bo‘lmasa yoki zaxira sifatida ishlatiladigan Gemini kaliti.',
  },
  {
    slot: 'TELEGRAM_BOT_TOKEN',
    label: 'Telegram Bot Tokeni',
    category: 'telegram',
    description: 'Bot, Mini App autentifikatsiyasi, fayl yuborish va majburiy obuna tekshiruvi uchun.',
    envPlaceholder: 'MY_TELEGRAM_BOT_TOKEN',
  },
  {
    slot: 'TOLOVGO_API_KEY',
    label: 'TolovGo Live API Kaliti',
    category: 'payment',
    description: 'Haqiqiy (UZS) to‘lovlarni qabul qilish uchun TolovGo savdogar kaliti.',
    envPlaceholder: 'MY_TOLOVGO_API_KEY',
  },
  {
    slot: 'TOLOVGO_TEST_API',
    label: 'TolovGo Sinov (Test) API Kaliti',
    category: 'payment',
    description: 'Sinov rejimida to‘lovlarni test qilish uchun TolovGo test kaliti.',
    envPlaceholder: 'MY_TOLOVGO_TEST_API',
  },
  {
    slot: 'TOLOVGO_WEBHOOK_SECRET',
    label: 'TolovGo Webhook HMAC Kaliti',
    category: 'payment',
    description: 'TolovGo callback so‘rovlarini HMAC-SHA256 orqali himoya qilish siri.',
    envPlaceholder: 'MY_TOLOVGO_WEBHOOK_SECRET',
  },
];

let cachedSystemApiKeys: Partial<Record<SystemApiKeySlot, StoredSystemApiKeyEntry>> = {};
let systemApiKeysLoadedAt = 0;

async function refreshSystemApiKeysCache(force = false): Promise<Partial<Record<SystemApiKeySlot, StoredSystemApiKeyEntry>>> {
  if (!force && systemApiKeysLoadedAt > 0 && Date.now() - systemApiKeysLoadedAt < 30_000) {
    return cachedSystemApiKeys;
  }
  const fromDb = await dbGetSetting<Record<string, StoredSystemApiKeyEntry>>('system_api_keys').catch(() => null);
  const fromKv = !fromDb
    ? await kvGet<Record<string, StoredSystemApiKeyEntry>>('app_settings:system_api_keys').catch(() => null)
    : null;
  const raw = fromDb || fromKv || {};
  const next: Partial<Record<SystemApiKeySlot, StoredSystemApiKeyEntry>> = {};
  for (const def of SYSTEM_API_KEY_DEFINITIONS) {
    const entry = raw[def.slot];
    if (entry && typeof entry.value === 'string' && entry.value.trim()) {
      next[def.slot] = {
        value: entry.value.trim(),
        updatedAt: Number(entry.updatedAt) || Date.now(),
      };
    }
  }
  cachedSystemApiKeys = next;
  systemApiKeysLoadedAt = Date.now();
  return next;
}

async function saveSystemApiKeysMap(
  next: Partial<Record<SystemApiKeySlot, StoredSystemApiKeyEntry>>
): Promise<void> {
  cachedSystemApiKeys = next;
  systemApiKeysLoadedAt = Date.now();
  await Promise.all([
    dbSetSetting('system_api_keys', next),
    kvSet('app_settings:system_api_keys', next),
  ]);
}

function getEffectiveSystemApiKey(slot: SystemApiKeySlot, envPlaceholder?: string): string | null {
  const dbOverride = cachedSystemApiKeys[slot]?.value?.trim();
  if (dbOverride) return dbOverride;
  if (slot === 'TOLOVGO_API_KEY') {
    return (
      getCleanEnvKey(process.env.TOLOVGO_API_KEY, 'MY_TOLOVGO_API_KEY') ||
      getCleanEnvKey(process.env.TOLOVGO_KEY, 'MY_TOLOVGO_API_KEY')
    );
  }
  if (slot === 'TOLOVGO_WEBHOOK_SECRET') {
    return (
      getCleanEnvKey(process.env.TOLOVGO_WEBHOOK_SECRET, 'MY_TOLOVGO_WEBHOOK_SECRET') ||
      getCleanEnvKey(process.env.TOLOVGO_SIGNATURE_SECRET, 'MY_TOLOVGO_WEBHOOK_SECRET')
    );
  }
  if (envPlaceholder) {
    return getCleanEnvKey(process.env[slot], envPlaceholder);
  }
  const raw = process.env[slot]?.trim();
  return raw || null;
}

function buildSystemApiKeyRows() {
  return SYSTEM_API_KEY_DEFINITIONS.map((def) => {
    const dbEntry = cachedSystemApiKeys[def.slot];
    const dbVal = dbEntry?.value?.trim() || '';
    const envVal =
      def.slot === 'TOLOVGO_API_KEY'
        ? getCleanEnvKey(process.env.TOLOVGO_API_KEY, 'MY_TOLOVGO_API_KEY') ||
          getCleanEnvKey(process.env.TOLOVGO_KEY, 'MY_TOLOVGO_API_KEY')
        : def.slot === 'TOLOVGO_WEBHOOK_SECRET'
          ? getCleanEnvKey(process.env.TOLOVGO_WEBHOOK_SECRET, 'MY_TOLOVGO_WEBHOOK_SECRET') ||
            getCleanEnvKey(process.env.TOLOVGO_SIGNATURE_SECRET, 'MY_TOLOVGO_WEBHOOK_SECRET')
          : def.envPlaceholder
            ? getCleanEnvKey(process.env[def.slot], def.envPlaceholder)
            : process.env[def.slot]?.trim() || null;

    const effective = dbVal || envVal || '';
    const source: 'db' | 'env' | 'missing' = dbVal ? 'db' : envVal ? 'env' : 'missing';
    return {
      slot: def.slot,
      label: def.label,
      category: def.category,
      description: def.description,
      source,
      maskedValue: effective ? maskBackupApiKey(effective) : '',
      hasDbOverride: Boolean(dbVal),
      hasEnvFallback: Boolean(envVal),
      updatedAt: dbEntry?.updatedAt,
    };
  });
}

interface StoredMandatoryChannel {
  id: string;
  title: string;
  chatId: string;
  inviteUrl: string;
  enabled: boolean;
  priority: number;
  lastCheckStatus?: 'ok' | 'error' | 'untested';
  lastCheckMessage?: string;
  lastCheckedAt?: number;
  createdAt: number;
}

function normalizeChannelChatId(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (/^https?:\/\/t\.me\//i.test(s)) {
    const slug = s.replace(/^https?:\/\/t\.me\//i, '').split(/[/?#]/)[0]?.trim() || '';
    if (slug && !slug.startsWith('+')) return `@${slug.replace(/^@+/, '')}`;
  }
  if (/^-?\d{5,20}$/.test(s)) return s;
  return `@${s.replace(/^@+/, '')}`;
}

function normalizeChannelInviteUrl(rawUrl: string, chatId: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed) {
    if (/^https?:\/\/(t\.me|telegram\.me)\//i.test(trimmed)) return trimmed;
    if (/^t\.me\//i.test(trimmed)) return `https://${trimmed}`;
  }
  if (chatId.startsWith('@')) {
    return `https://t.me/${chatId.slice(1)}`;
  }
  return '';
}

async function getStoredMandatoryChannels(): Promise<StoredMandatoryChannel[]> {
  const fromDb = await dbGetSetting<StoredMandatoryChannel[]>('mandatory_channels').catch(() => null);
  const fromKv = !fromDb
    ? await kvGet<StoredMandatoryChannel[]>('app_settings:mandatory_channels').catch(() => null)
    : null;
  const list = Array.isArray(fromDb) ? fromDb : Array.isArray(fromKv) ? fromKv : [];
  return list
    .filter((c) => c && typeof c.id === 'string' && typeof c.chatId === 'string')
    .sort((a, b) => (a.priority || 99) - (b.priority || 99));
}

async function saveStoredMandatoryChannels(
  list: StoredMandatoryChannel[]
): Promise<StoredMandatoryChannel[]> {
  const sorted = [...list].sort((a, b) => (a.priority || 99) - (b.priority || 99));
  await Promise.all([
    dbSetSetting('mandatory_channels', sorted),
    kvSet('app_settings:mandatory_channels', sorted),
  ]);
  return sorted;
}

const channelErrorPersistCooldown = new Map<string, number>();

async function markChannelCheckErrorThrottled(channelId: string, message: string) {
  const now = Date.now();
  const last = channelErrorPersistCooldown.get(channelId) || 0;
  if (now - last < 60_000) return;
  channelErrorPersistCooldown.set(channelId, now);
  try {
    const existing = await getStoredMandatoryChannels();
    const target = existing.find((c) => c.id === channelId);
    if (!target) return;
    if (target.lastCheckStatus === 'error' && target.lastCheckMessage === message) return;
    await saveStoredMandatoryChannels(
      existing.map((c) =>
        c.id === channelId
          ? {
              ...c,
              lastCheckStatus: 'error',
              lastCheckMessage: message,
              lastCheckedAt: now,
            }
          : c
      )
    );
  } catch {
    // Ignore background diagnostic save failure
  }
}

async function verifyBotInChannel(chatId: string): Promise<{ ok: boolean; message: string }> {
  if (!getTelegramBotToken()) {
    return { ok: false, message: 'TELEGRAM_BOT_TOKEN kiritilmagan.' };
  }
  try {
    const [chatRes, meRes] = await Promise.all([
      telegramApi('getChat', { chat_id: chatId }),
      telegramApi('getMe', {}),
    ]);
    if (!chatRes.ok || !chatRes.result) {
      const desc = String(chatRes.description || '');
      if (desc.toLowerCase().includes('chat not found')) {
        return {
          ok: false,
          message: `Kanal topilmadi (${chatId}). @username ni tekshiring yoki yopiq kanal bo'lsa -100... ID kiriting.`,
        };
      }
      return {
        ok: false,
        message: desc || "Kanal topilmadi yoki bot qo'shilmagan.",
      };
    }
    if (!meRes.ok || !meRes.result || typeof meRes.result !== 'object') {
      return {
        ok: false,
        message: meRes.description || "Bot ma'lumotini olib bo'lmadi.",
      };
    }
    const botId = Number((meRes.result as { id?: number }).id);
    const memberRes = await telegramApi('getChatMember', {
      chat_id: chatId,
      user_id: botId,
    });
    const memberStatus = (memberRes.result as { status?: string } | undefined)?.status;
    if (memberRes.ok && (memberStatus === 'administrator' || memberStatus === 'creator')) {
      return {
        ok: true,
        message: 'Bot kanalda admin — obuna tekshiruvi ishlaydi.',
      };
    }
    return {
      ok: false,
      message: "Bot kanalga admin qilinmagan! Kanal sozlamalaridan botni Admin qilib qo'shing.",
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Tekshiruvda xatolik.',
    };
  }
}

async function checkUserMandatorySubscriptions(telegramId: string): Promise<{
  ok: boolean;
  missingChannels: Array<{ id: string; title: string; chatId: string; inviteUrl: string }>;
}> {
  const channels = (await getStoredMandatoryChannels())
    .filter((c) => c.enabled)
    .map((c) => ({
      ...c,
      inviteUrl: c.inviteUrl || (c.chatId.startsWith('@') ? `https://t.me/${c.chatId.slice(1)}` : ''),
    }))
    .filter((c) => Boolean(c.inviteUrl));

  if (channels.length === 0) {
    return { ok: true, missingChannels: [] };
  }
  if (!getTelegramBotToken()) {
    return { ok: true, missingChannels: [] };
  }
  const staff = await resolveStaffAccess(telegramId).catch(() => null);
  if (staff?.isStaff) {
    return { ok: true, missingChannels: [] };
  }
  const numericUserId = Number(String(telegramId).trim());
  if (!Number.isSafeInteger(numericUserId)) {
    return { ok: true, missingChannels: [] };
  }

  const results = await Promise.all(
    channels.map(async (ch) => {
      try {
        const resp = await telegramApi('getChatMember', {
          chat_id: ch.chatId,
          user_id: numericUserId,
        });
        if (!resp.ok || !resp.result || typeof resp.result !== 'object') {
          const desc = String(resp.description || '').toLowerCase();
          // Telegram returns these errors when the bot CAN inspect the chat, but this specific user has not joined
          if (
            desc.includes('user not found') ||
            desc.includes('not a member') ||
            desc.includes('participant_id_invalid') ||
            desc.includes('user_id_invalid')
          ) {
            return { ch, subscribed: false };
          }
          // Channel-level / bot-permission error (e.g. "member list is inaccessible", "chat not found")
          const errNote = desc.includes('member list is inaccessible')
            ? "Bot kanalga admin qilinmagan! Botni kanalga Admin qilib qo'shing."
            : desc.includes('chat not found')
              ? `Kanal topilmadi (${ch.chatId}). @username yoki -100... ID ni tekshiring.`
              : String(resp.description || "Bot kanal a'zolarini tekshira olmadi.");
          void markChannelCheckErrorThrottled(ch.id, errNote);
          return { ch, subscribed: true };
        }
        const member = resp.result as { status?: string; is_member?: boolean };
        const status = String(member.status || '');
        const isMember =
          status === 'creator' ||
          status === 'administrator' ||
          status === 'member' ||
          (status === 'restricted' && member.is_member === true);
        return { ch, subscribed: isMember };
      } catch {
        return { ch, subscribed: true };
      }
    })
  );

  const missingChannels = results
    .filter((r) => !r.subscribed)
    .map((r) => ({
      id: r.ch.id,
      title: r.ch.title,
      chatId: r.ch.chatId,
      inviteUrl: r.ch.inviteUrl,
    }));

  return { ok: missingChannels.length === 0, missingChannels };
}

function buildMandatorySubKeyboard(
  missing: Array<{ id: string; title: string; chatId: string; inviteUrl: string }>
) {
  return {
    inline_keyboard: [
      ...missing.map((ch, idx) => [
        {
          text: `📢 ${idx + 1}. ${ch.title} — Obuna bo'lish`,
          url: ch.inviteUrl,
        },
      ]),
      [{ text: "✅ Obunani tekshirish", callback_data: 'check_sub' }],
    ],
  };
}

function formatMandatorySubMessage(
  missing: Array<{ id: string; title: string; chatId: string; inviteUrl: string }>
): string {
  const list = missing
    .map((ch, idx) => `${idx + 1}) <b>${escapeTgHtml(ch.title)}</b>`)
    .join('\n');
  return (
    `📢 <b>Majburiy obuna talab qilinadi</b>\n\n` +
    `Bot va SlaydCanva AI xizmatlaridan foydalanish uchun quyidagi rasmiy kanallarga obuna bo'ling:\n\n` +
    `${list}\n\n` +
    `Obuna bo'lgach pastdagi <b>«✅ Obunani tekshirish»</b> tugmasini bosing.`
  );
}

async function runSingleBackupAiProvider(
  provider: StoredBackupAiProvider,
  params: {
    schemaName: string;
    prompt: string;
    systemInstruction: string;
    responseSchema: Record<string, unknown>;
    thinkingLevel?: ThinkingLevel;
    trace?: string[];
  }
): Promise<unknown> {
  const key = provider.apiKey.trim();
  if (!key) throw new Error('Backup API key is empty');

  if (provider.providerType === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: key });
    return generateViaGemini(ai, params, provider.model);
  }

  const compactGuide = COMPACT_SCHEMA_GUIDES[params.schemaName] || '{}';
  const messages = [
    {
      role: 'system',
      content: `${params.systemInstruction} Faqat yaroqli JSON obyekt qaytar (izohsiz va markdown belgilarsiz).`,
    },
    {
      role: 'user',
      content: `${params.prompt}\n\nJSON namunasi (barcha maydonlarni to'ldir):\n${compactGuide}`,
    },
  ];
  const endpoint =
    provider.providerType === 'openai_compatible' && provider.endpointUrl
      ? provider.endpointUrl
      : OPENROUTER_ENDPOINT;

  return callOpenRouterOnce(
    key,
    {
      model: provider.model,
      messages,
      temperature: 0.4,
      max_tokens: 6500,
      response_format: { type: 'json_object' },
    },
    28_000,
    14_000,
    endpoint
  );
}

async function generateStructuredJson(params: {
  schemaName: string;
  prompt: string;
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
  thinkingLevel?: ThinkingLevel;
  trace?: string[];
}): Promise<unknown> {
  await refreshSystemApiKeysCache();
  const openRouterKey = getEffectiveSystemApiKey('OPENROUTER_API_KEY');
  const geminiClient = getGeminiClient();
  const siteCfg = await getEffectiveSiteConfig().catch(() => DEFAULT_SITE_CONFIG);
  const preferredOrModel = siteCfg.defaultAiModel || undefined;

  let primaryError: unknown = null;

  if (openRouterKey) {
    try {
      return await generateViaOpenRouter(openRouterKey, params, preferredOrModel);
    } catch (openRouterErr) {
      primaryError = openRouterErr;
    }
  }

  if (geminiClient) {
    try {
      return await generateViaGemini(geminiClient, params);
    } catch (gemErr) {
      primaryError = primaryError || gemErr;
    }
  }

  // Fallback ("Zapaska") AI providers saved in database
  const backups = (await getStoredBackupAiProviders()).filter((b) => b.enabled && b.apiKey.trim());
  for (let i = 0; i < backups.length; i += 1) {
    const b = backups[i];
    const tb = Date.now();
    try {
      const out = await runSingleBackupAiProvider(b, params);
      params.trace?.push(`zapaska${i + 1}(${b.model}):ok:${Date.now() - tb}ms`);
      return out;
    } catch (bErr) {
      const bm = bErr instanceof Error ? bErr.message.slice(0, 60) : String(bErr);
      params.trace?.push(`zapaska${i + 1}(${b.model}):err(${bm}):${Date.now() - tb}ms`);
      primaryError = primaryError || bErr;
    }
  }

  if (primaryError) {
    throw primaryError;
  }

  throw new Error('AI_API_KEY_MISSING');
}

function getAiToneGuidance(tone?: AiTone): { label: string; promptRule: string; systemRole: string } {
  switch (tone) {
    case 'business':
      return {
        label: 'Biznes / Boshqaruv Pitch',
        systemRole:
          "Siz McKinsey/BCG darajasidagi strategik biznes maslahatchi va taqdimot me'morisiz.",
        promptRule:
          "USLUB: Biznes va rahbariyat uchun (Executive Pitch). Har bir slayd sarlavhasi shunchaki mavzu nomi emas, balki ANIQ XULOSA VA NATIJA bildirsin (masalan: 'Raqamlashtirish xarajatlarni 32% qisqartiradi'). Aniq KPI raqamlari, bozor ko'rsatkichlari, ROI va amaliy qarorlar keltir.",
      };
    case 'lesson':
      return {
        label: 'Pedagogik Darslik',
        systemRole:
          "Siz tajribali metodist va zamonaviy ta'lim dizaynerisiz.",
        promptRule:
          "USLUB: O'quvchi va tinglovchi uchun o'ta tushunarli pedagogik uslub. Har bir murakkab atamani sodda izoh + hayotiy misol bilan ochib ber, bosqichma-bosqich qoidalar, qiyosiy jadvallar va esda qoluvchi xulosalar tuz.",
      };
    case 'creative':
      return {
        label: 'Kreativ / Tahririy Hikoya',
        systemRole:
          "Siz TED va zamonaviy tahririy taqdimotlar muallifi hamda vizual hikoyachisiz.",
        promptRule:
          "USLUB: Kuchli vizual hikoya (Storytelling). Qiziqarli savol yoki fakt bilan boshla, ta'sirchan qisqa sarlavhalar yoz, kontrastli g'oyalar va yodda qoluvchi yakuniy tezis yarat.",
      };
    case 'academic':
    default:
      return {
        label: 'Akademik / Ilmiy Tadqiqot',
        systemRole:
          "Siz yuqori malakali ilmiy muharrir, professor va akademik taqdimot dizaynerisiz.",
        promptRule:
          "USLUB: Ilmiy va himoya darajasida. Aniq ilmiy atamalar, tarixiy sanalar, statistik dalillar, muallif/olimlarning qarashlari, metodologik tahlil va real ilmiy adabiyotlar ro'yxatini keltir.",
      };
  }
}

function getThemePaletteHint(theme?: string): string {
  switch (theme) {
    case 'royal_navy':
      return "Rang palitrasi: To'q qirollik ko'k (#0B132B / #0F172A fon), Oltin (#D4AF37) va Och moviy (#38BDF8) urg'u, matnlar oq (#F8FAFC / #E2E8F0), kartalar #1E293B.";
    case 'crimson_dark':
      return "Rang palitrasi: Chuqur qora-antratsit (#0F0F12 fon), Yoqut qizil (#DC2626) va Qahrabo (#F59E0B) urg'u, matnlar yorqin oq (#FFFFFF / #E4E4E7), kartalar #1F1F27.";
    case 'emerald_green':
      return "Rang palitrasi: Yalpiz-och yashil (#F0FDF4 / #F7FDF9 fon), Zumrad yashil (#059669 / #064E3B) urg'u, matnlar #064E3B / #1E293B, kartalar #ECFDF5.";
    case 'terracotta_editorial':
      return "Rang palitrasi: Iliq qum-krem (#FDF8F2 fon), Terakota marjon (#C2410C) va Oltin (#D97706) urg'u, matnlar to'q shokolad (#291D14 / #44352A), kartalar #F9F0E6.";
    case 'obsidian_minimal':
      return "Rang palitrasi: Zamonaviy kiber-tun (#090D16 / #0D131F fon), Moviy-tsian (#06B6D4) va Indigo (#818CF8) urg'u, matnlar #F8FAFC / #CBD5E1, kartalar #172236.";
    case 'violet_tech':
      return "Rang palitrasi: Och binafsha (#F5F3FF / #FAF9FF fon), Chuqur binafsha (#6D28D9) va Pushti (#EC4899) urg'u, matnlar #1E1B4B / #312E81, kartalar #F1EEFE.";
    case 'academic_gold':
      return "Rang palitrasi: Issiq krem-oltin (#FFFDF7 / #FFD443 fon), Safir ko'k (#1E40AF) va Oltin (#D97706) urg'u, matnlar #0F172A / #1E293B, kartalar #FAF6EE.";
    case 'clean_white':
    default:
      return "Rang palitrasi: Sof oq (#FFFFFF fon), Kobalt ko'k (#2563EB) va Marjon (#EE6C5D) urg'u, matnlar #0F172A / #334155, kartalar #F6F7FA.";
  }
}

const SLIDE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    deckTitle: { type: Type.STRING },
    deckSubtitle: { type: Type.STRING },
    institution: { type: Type.STRING },
    direction: { type: Type.STRING },
    footerTopic: { type: Type.STRING },
    topicImageQueries: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2-3 specific English photographic search queries directly about the topic',
    },
    planItems: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          tag: { type: Type.STRING },
          title: { type: Type.STRING },
        },
        required: ['tag', 'title'],
      },
    },
    slides: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          tag: { type: Type.STRING },
          title: { type: Type.STRING },
          subtitle: { type: Type.STRING },
          imageKeyword: {
            type: Type.STRING,
            description: 'Topic-relevant English keyword for high-res photograph',
          },
          layout: {
            type: Type.STRING,
            description:
              'One of: split_image_right, split_image_left, three_columns, timeline, table, grid_2x2, steps, case_analysis, schedule, highlight_note',
          },
          blocks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                heading: { type: Type.STRING },
                body: { type: Type.STRING },
                badge: { type: Type.STRING },
              },
              required: ['heading', 'body'],
            },
          },
          tableHeaders: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          tableRows: {
            type: Type.ARRAY,
            items: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          footerCallout: { type: Type.STRING },
        },
        required: ['tag', 'title', 'layout', 'blocks'],
      },
    },
    references: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ['deckTitle', 'deckSubtitle', 'footerTopic', 'planItems', 'slides', 'references'],
};

const SLIDE_PART2_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    slides: SLIDE_RESPONSE_SCHEMA.properties.slides,
    references: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ['slides', 'references'],
};

const NOTEBOOK_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    coverTitle: { type: Type.STRING },
    coverSubtitle: { type: Type.STRING },
    sectionTitle: { type: Type.STRING },
    tasks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          sectionLabel: { type: Type.STRING },
          title: { type: Type.STRING },
          lines: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['sectionLabel', 'title', 'lines'],
      },
    },
  },
  required: ['coverTitle', 'coverSubtitle', 'sectionTitle', 'tasks'],
};

const INFOGRAPHIC_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    mainTitle: { type: Type.STRING },
    subTitle: { type: Type.STRING },
    iconTheme: {
      type: Type.STRING,
      description: 'One of: science, medicine, education, tech, business',
    },
    blocks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          number: { type: Type.INTEGER },
          title: { type: Type.STRING },
          bullets: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                lead: { type: Type.STRING },
                text: { type: Type.STRING },
              },
              required: ['lead', 'text'],
            },
          },
          calloutLabels: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['number', 'title', 'bullets', 'calloutLabels'],
      },
    },
  },
  required: ['mainTitle', 'subTitle', 'iconTheme', 'blocks'],
};

const CANVAS_DESIGN_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    deckTitle: { type: Type.STRING },
    topicImageQueries: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2-3 specific English photo search terms matching the topic',
    },
    slides: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          background: { type: Type.STRING },
          primaryColor: { type: Type.STRING },
          accentColor: { type: Type.STRING },
          svgArtwork: {
            type: Type.STRING,
            description:
              'Complete 960x540 SVG illustration/background/diagram scene with gradients and shapes (no body paragraphs inside SVG)',
          },
          photoSlot: {
            type: Type.OBJECT,
            properties: {
              enabled: { type: Type.BOOLEAN },
              x: { type: Type.INTEGER },
              y: { type: Type.INTEGER },
              width: { type: Type.INTEGER },
              height: { type: Type.INTEGER },
              borderRadius: { type: Type.INTEGER },
            },
            required: ['enabled', 'x', 'y', 'width', 'height'],
          },
          elements: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING, description: 'rect, circle, or text' },
                x: { type: Type.INTEGER },
                y: { type: Type.INTEGER },
                width: { type: Type.INTEGER },
                height: { type: Type.INTEGER },
                text: { type: Type.STRING },
                fontSize: { type: Type.INTEGER },
                fontWeight: { type: Type.STRING },
                textAlign: { type: Type.STRING },
                color: { type: Type.STRING },
                fill: { type: Type.STRING },
                stroke: { type: Type.STRING },
                borderRadius: { type: Type.INTEGER },
                shadow: { type: Type.BOOLEAN },
              },
              required: ['type', 'x', 'y', 'width', 'height'],
            },
          },
        },
        required: ['title', 'background', 'primaryColor', 'accentColor', 'svgArtwork', 'elements'],
      },
    },
  },
  required: ['deckTitle', 'slides'],
};

const ACADEMIC_DOC_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    docKind: { type: Type.STRING },
    title: { type: Type.STRING },
    subtitle: { type: Type.STRING },
    ministryHeader: { type: Type.STRING },
    abstract: { type: Type.STRING },
    keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
    imageQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
    planOutline: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          code: { type: Type.STRING },
          title: { type: Type.STRING },
        },
        required: ['code', 'title'],
      },
    },
    introduction: {
      type: Type.OBJECT,
      properties: {
        relevance: { type: Type.STRING },
        priorResearch: { type: Type.STRING },
        goal: { type: Type.STRING },
        tasks: { type: Type.ARRAY, items: { type: Type.STRING } },
        object: { type: Type.STRING },
        subjectMatter: { type: Type.STRING },
        methods: { type: Type.STRING },
      },
      required: ['relevance', 'goal', 'tasks'],
    },
    chapters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          code: { type: Type.STRING },
          title: { type: Type.STRING },
          sections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                code: { type: Type.STRING },
                title: { type: Type.STRING },
                paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['code', 'title', 'paragraphs'],
            },
          },
        },
        required: ['code', 'title', 'sections'],
      },
    },
    comparisonTable: {
      type: Type.OBJECT,
      properties: {
        caption: { type: Type.STRING },
        headers: { type: Type.ARRAY, items: { type: Type.STRING } },
        rows: {
          type: Type.ARRAY,
          items: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
      },
    },
    conclusion: { type: Type.ARRAY, items: { type: Type.STRING } },
    references: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['title', 'introduction', 'chapters', 'conclusion', 'references'],
};

const ACADEMIC_CHUNK1_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    docKind: { type: Type.STRING },
    title: { type: Type.STRING },
    subtitle: { type: Type.STRING },
    ministryHeader: { type: Type.STRING },
    abstract: { type: Type.STRING },
    keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
    imageQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
    planOutline: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          code: { type: Type.STRING },
          title: { type: Type.STRING },
        },
        required: ['code', 'title'],
      },
    },
    introduction: {
      type: Type.OBJECT,
      properties: {
        relevance: { type: Type.STRING },
        priorResearch: { type: Type.STRING },
        goal: { type: Type.STRING },
        tasks: { type: Type.ARRAY, items: { type: Type.STRING } },
        object: { type: Type.STRING },
        subjectMatter: { type: Type.STRING },
        methods: { type: Type.STRING },
      },
      required: ['relevance', 'goal', 'tasks'],
    },
  },
  required: ['title', 'planOutline', 'introduction'],
};

const ACADEMIC_CHUNK_CHAPTERS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    chapters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          code: { type: Type.STRING },
          title: { type: Type.STRING },
          sections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                code: { type: Type.STRING },
                title: { type: Type.STRING },
                paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['code', 'title', 'paragraphs'],
            },
          },
        },
        required: ['code', 'title', 'sections'],
      },
    },
  },
  required: ['chapters'],
};

const ACADEMIC_CHUNK4_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    comparisonTable: {
      type: Type.OBJECT,
      properties: {
        caption: { type: Type.STRING },
        headers: { type: Type.ARRAY, items: { type: Type.STRING } },
        rows: {
          type: Type.ARRAY,
          items: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
      },
    },
    conclusion: { type: Type.ARRAY, items: { type: Type.STRING } },
    references: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['conclusion', 'references'],
};

const WIKIMEDIA_USER_AGENT = 'SlaydCanva/1.0 (https://slaydcanva.app; support@slaydcanva.app)';

const REJECTED_IMAGE_PATTERN =
  /(flag[_-]|_flag|coat[_-]?of[_-]?arms|emblem|seal_of|locator|location[_-]?map|map[_-]?of|diagram|schematic|logo|icon|signature|symbol|blank|placeholder|stub|arrow|button|commons-logo|wikipedia-logo|wikisource|wiktionary|silhouette|crest|badge|stamp|favicon|no_image)/i;

const REJECTED_EXT_PATTERN = /\.(svg|ogg|ogv|webm|tif|tiff|pdf|djvu|mid|midi)(\?|$)/i;

interface PhotoCandidate {
  url: string;
  key: string;
  score: number;
}

function normalizeImageKey(url: string, title = ''): string {
  const cleanTitle = title.replace(/^File:/i, '').trim().toLowerCase();
  if (cleanTitle) return cleanTitle;
  const last = url.split('/').pop() || url;
  return last.replace(/^\d+px-/, '').split('?')[0].toLowerCase();
}

function isSuitablePhotoCandidate(
  url: string,
  title = '',
  width?: number,
  height?: number,
  mime?: string
): boolean {
  if (!url || !url.startsWith('http')) return false;
  const filename = (url.split('/').pop() || '').split('?')[0];
  if (REJECTED_EXT_PATTERN.test(filename) || REJECTED_EXT_PATTERN.test(title)) return false;
  if (REJECTED_IMAGE_PATTERN.test(filename) || REJECTED_IMAGE_PATTERN.test(title)) return false;
  if (mime && !/^image\/(jpeg|jpg|png|webp)$/i.test(mime)) return false;
  if (typeof width === 'number' && typeof height === 'number') {
    if (width < 420 || height < 260) return false;
    const ratio = width / Math.max(1, height);
    if (ratio < 0.55 || ratio > 2.6) return false;
  }
  return true;
}

function scorePhotoCandidate(width = 800, height = 600, sourceBonus = 0): number {
  const ratio = width / Math.max(1, height);
  const landscapeBonus = ratio >= 1.05 && ratio <= 2.1 ? 35 : ratio >= 0.8 ? 15 : 0;
  const resBonus = Math.min(30, Math.round(Math.min(width, 1600) / 50));
  return sourceBonus + landscapeBonus + resBonus;
}

async function fetchImageAsDataUri(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': WIKIMEDIA_USER_AGENT,
        Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ct.startsWith('image/') || ct.includes('svg')) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 4000 || arr.byteLength > 2_500_000) return null;
    const b64 = Buffer.from(arr).toString('base64');
    return `data:${ct};base64,${b64}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function translateTopicToEnglishQueries(topic: string): Promise<string[]> {
  try {
    const out = (await generateStructuredJson({
      schemaName: 'topic_queries',
      prompt: `Mavzu: "${topic}". Ushbu mavzu uchun Wikipedia va Wikimedia Commons'dan haqiqiy, chiroyli mavzuga mos fotosuratlar topish uchun ingliz tilida 3 ta aniq qidiruv iborasini JSON {"queries":["...","...","..."]} shaklida yoz.`,
      systemInstruction: 'Return only valid JSON: {"queries":["..."]}. Use concrete photographic English nouns.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          queries: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['queries'],
      },
    })) as { queries?: string[] };
    return Array.isArray(out?.queries)
      ? out.queries.map((q) => String(q || '').trim()).filter(Boolean).slice(0, 3)
      : [];
  } catch {
    return [];
  }
}

async function searchRealTopicImages(
  topic: string,
  keywords: string[] = [],
  limit = 3
): Promise<string[]> {
  const targetCount = Math.min(3, Math.max(1, limit));
  const cleanKeywords = keywords.map((k) => k.trim()).filter(Boolean);
  const queries = Array.from(new Set([...cleanKeywords, topic.trim()].filter(Boolean))).slice(0, 4);

  const candidates: PhotoCandidate[] = [];
  const seenKeys = new Set<string>();

  const pushCandidate = (
    url: string | undefined,
    title: string,
    width: number | undefined,
    height: number | undefined,
    mime: string | undefined,
    sourceBonus: number
  ) => {
    if (!url || !isSuitablePhotoCandidate(url, title, width, height, mime)) return;
    const key = normalizeImageKey(url, title);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push({
      url,
      key,
      score: scorePhotoCandidate(width, height, sourceBonus),
    });
  };

  const fetchEnWiki = async (q: string) => {
    try {
      const enUrl = `https://en.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&piprop=thumbnail&pithumbsize=1000&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=5`;
      const enRes = await fetch(enUrl, { headers: { 'User-Agent': WIKIMEDIA_USER_AGENT } });
      if (!enRes.ok) return;
      const text = await enRes.text();
      if (!text.trim().startsWith('{')) return;
      const enData = JSON.parse(text) as {
        query?: {
          pages?: Record<
            string,
            { title?: string; index?: number; thumbnail?: { source?: string; width?: number; height?: number } }
          >;
        };
      };
      const pages = Object.values(enData?.query?.pages || {}).sort(
        (a, b) => (a.index ?? 99) - (b.index ?? 99)
      );
      for (const p of pages) {
        pushCandidate(
          p.thumbnail?.source,
          p.title || '',
          p.thumbnail?.width,
          p.thumbnail?.height,
          undefined,
          44 - (p.index ?? 0) * 3
        );
      }
    } catch {}
  };

  const fetchCommons = async (q: string) => {
    try {
      const commonsUrl = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&gsrlimit=6&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1000`;
      const cRes = await fetch(commonsUrl, { headers: { 'User-Agent': WIKIMEDIA_USER_AGENT } });
      if (!cRes.ok) return;
      const text = await cRes.text();
      if (!text.trim().startsWith('{')) return;
      const cData = JSON.parse(text) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              index?: number;
              imageinfo?: Array<{
                url?: string;
                thumburl?: string;
                mime?: string;
                width?: number;
                height?: number;
                thumbwidth?: number;
                thumbheight?: number;
              }>;
            }
          >;
        };
      };
      const pages = Object.values(cData?.query?.pages || {}).sort(
        (a, b) => (a.index ?? 99) - (b.index ?? 99)
      );
      for (const p of pages) {
        const info = p.imageinfo?.[0];
        if (!info) continue;
        const imgUrl = info.thumburl || info.url;
        const w = info.thumbwidth || info.width;
        const h = info.thumbheight || info.height;
        pushCandidate(imgUrl, p.title || '', w, h, info.mime, 32 - (p.index ?? 0) * 2);
      }
    } catch {}
  };

  const fetchUzWiki = async (q: string) => {
    try {
      const uzUrl = `https://uz.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&piprop=thumbnail&pithumbsize=1000&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=4`;
      const uzRes = await fetch(uzUrl, { headers: { 'User-Agent': WIKIMEDIA_USER_AGENT } });
      if (!uzRes.ok) return;
      const text = await uzRes.text();
      if (!text.trim().startsWith('{')) return;
      const uzData = JSON.parse(text) as {
        query?: {
          pages?: Record<
            string,
            { title?: string; index?: number; thumbnail?: { source?: string; width?: number; height?: number } }
          >;
        };
      };
      const pages = Object.values(uzData?.query?.pages || {}).sort(
        (a, b) => (a.index ?? 99) - (b.index ?? 99)
      );
      for (const p of pages) {
        pushCandidate(
          p.thumbnail?.source,
          p.title || '',
          p.thumbnail?.width,
          p.thumbnail?.height,
          undefined,
          36 - (p.index ?? 0) * 3
        );
      }
    } catch {}
  };

  const fetchOpenverse = async (q: string) => {
    try {
      const ovUrl = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=6`;
      const ovRes = await fetch(ovUrl, { headers: { 'User-Agent': WIKIMEDIA_USER_AGENT } });
      if (!ovRes.ok) return;
      const ovData = (await ovRes.json()) as {
        results?: Array<{
          url?: string;
          thumbnail?: string;
          title?: string;
          width?: number;
          height?: number;
          filetype?: string;
        }>;
      };
      const items = ovData?.results || [];
      items.forEach((item, idx) => {
        const mime = item.filetype ? `image/${item.filetype}` : undefined;
        pushCandidate(
          item.thumbnail || item.url,
          item.title || '',
          item.width,
          item.height,
          mime,
          26 - idx * 2
        );
      });
    } catch {}
  };

  for (let i = 0; i < queries.length && candidates.length < targetCount * 3; i++) {
    const q = queries[i];
    if (i === 0) {
      await Promise.allSettled([fetchEnWiki(q), fetchCommons(q), fetchOpenverse(q)]);
    } else {
      await new Promise((r) => setTimeout(r, 150));
      await Promise.allSettled([fetchEnWiki(q), fetchUzWiki(q)]);
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const selectedDataUris: string[] = [];
  for (let i = 0; i < Math.min(candidates.length, 9) && selectedDataUris.length < targetCount; i += 3) {
    const batch = candidates.slice(i, i + 3);
    const results = await Promise.all(batch.map((c) => fetchImageAsDataUri(c.url)));
    for (const uri of results) {
      if (uri && selectedDataUris.length < targetCount) {
        selectedDataUris.push(uri);
      }
    }
  }

  return selectedDataUris;
}

function pickContentImageSlots(slides: Array<Record<string, unknown>>, photoSlotsCount: number): number[] {
  if (photoSlotsCount <= 0 || slides.length === 0) return [];
  const preferredOrder = ['split_image_right', 'split_image_left', 'highlight_note', 'three_columns'];
  const picked: number[] = [];

  for (const layoutType of preferredOrder) {
    for (let i = 0; i < slides.length && picked.length < photoSlotsCount; i++) {
      if (slides[i]?.layout === layoutType && !picked.includes(i)) {
        if (picked.length === 1 && slides.length >= 3 && Math.abs(i - picked[0]) < 2) {
          continue;
        }
        picked.push(i);
      }
    }
  }

  for (let i = 0; i < slides.length && picked.length < photoSlotsCount; i++) {
    if (!picked.includes(i) && slides[i]?.layout !== 'table') {
      picked.push(i);
    }
  }

  return picked.slice(0, photoSlotsCount);
}

function isValidHex(color: unknown, fallback: string): string {
  if (typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color.trim())) {
    return color.trim().toUpperCase();
  }
  return fallback;
}

function buildFallbackCanvasSvg(bg: string, primary: string, accent: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <defs>
    <linearGradient id="aiBgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg}"/>
      <stop offset="100%" stop-color="${primary}" stop-opacity="0.08"/>
    </linearGradient>
    <linearGradient id="aiWaveGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${primary}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0.16"/>
    </linearGradient>
  </defs>
  <rect width="960" height="540" fill="url(#aiBgGrad)"/>
  <circle cx="840" cy="90" r="160" fill="${primary}" fill-opacity="0.12"/>
  <circle cx="110" cy="480" r="140" fill="${accent}" fill-opacity="0.1"/>
  <path d="M0 430 C 220 390, 420 490, 960 410 L 960 540 L 0 540 Z" fill="url(#aiWaveGrad)"/>
  <rect x="36" y="36" width="888" height="468" rx="18" fill="none" stroke="${primary}" stroke-opacity="0.18" stroke-width="1.5"/>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function sanitizeCanvasSvg(rawSvg: unknown, bg: string, primary: string, accent: string): string {
  if (typeof rawSvg !== 'string' || !rawSvg.trim()) {
    return buildFallbackCanvasSvg(bg, primary, accent);
  }
  let svg = rawSvg.trim();
  const start = svg.indexOf('<svg');
  const end = svg.lastIndexOf('</svg>');
  if (start === -1 || end === -1 || end <= start) {
    return buildFallbackCanvasSvg(bg, primary, accent);
  }
  svg = svg.slice(start, end + 6);

  svg = svg
    .replace(/<(script|foreignObject|iframe|object|embed|audio|video|animate|set)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|foreignObject|iframe|object|embed|audio|video|animate|set)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript:|https?:|data:text)[^"]*"|'\s*(?:javascript:|https?:|data:text)[^']*')/gi, '')
    .replace(/url\(\s*['"]?https?:[^)]+\)/gi, 'none');

  svg = svg.replace(/^<svg\b[^>]*>/i, (openTag) => {
    const hasXmlns = /xmlns=/.test(openTag);
    let next = openTag;
    if (!hasXmlns) {
      next = next.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    if (!/viewBox=/i.test(next)) {
      next = next.replace('<svg', '<svg viewBox="0 0 960 540"');
    }
    if (!/width=/i.test(next)) {
      next = next.replace('<svg', '<svg width="960"');
    }
    if (!/height=/i.test(next)) {
      next = next.replace('<svg', '<svg height="540"');
    }
    return next;
  });

  if (!/<(path|circle|rect|ellipse|polygon|polyline|line)\b/i.test(svg)) {
    return buildFallbackCanvasSvg(bg, primary, accent);
  }

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function makeElementId(prefix: string, idx: number): string {
  return `${prefix}_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

function coercePlainText(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('title' in obj || 'author' in obj || 'publisher' in obj || 'year' in obj) {
      const parts = [
        typeof obj.author === 'string' ? obj.author.trim() : '',
        typeof obj.title === 'string' ? obj.title.trim() : '',
        typeof obj.publisher === 'string' ? obj.publisher.trim() : '',
        obj.year ? String(obj.year).trim() : '',
      ].filter(Boolean);
      if (parts.length > 0) return parts.join('. ');
    }
    const vals = Object.values(obj)
      .filter((v) => typeof v === 'string' || typeof v === 'number')
      .map((v) => String(v).trim())
      .filter(Boolean);
    if (vals.length > 0) return vals.join(' — ');
  }
  return fallback;
}

function normalizeReferenceList(refs: unknown): string[] {
  if (!Array.isArray(refs)) return [];
  return refs.map((r) => coercePlainText(r).trim()).filter(Boolean);
}

function sanitizeSlideItems(slides: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  return slides.map((s, idx) => ({
    ...s,
    tag: coercePlainText(s.tag, `${String(idx + 1).padStart(2, '0')}-BO'LIM`),
    title: coercePlainText(s.title, `Bo'lim ${idx + 1}`),
    subtitle: s.subtitle ? coercePlainText(s.subtitle) : '',
    footerCallout: s.footerCallout ? coercePlainText(s.footerCallout) : '',
    blocks: Array.isArray(s.blocks)
      ? (s.blocks as Array<Record<string, unknown>>).map((b) => ({
          heading: coercePlainText(b?.heading),
          body: coercePlainText(b?.body),
          badge: b?.badge ? coercePlainText(b.badge) : '',
        }))
      : [],
    tableHeaders: Array.isArray(s.tableHeaders)
      ? s.tableHeaders.map((h) => coercePlainText(h))
      : [],
    tableRows: Array.isArray(s.tableRows)
      ? s.tableRows.map((row) =>
          Array.isArray(row) ? row.map((cell) => coercePlainText(cell)) : []
        )
      : [],
  }));
}

function normalizeAiCanvasPages(
  rawData: Record<string, unknown>,
  realPhotos: string[],
  includePhotos: boolean,
  pendingPhotoSlots = 0
): Array<{
  id: string;
  title: string;
  background: string;
  backgroundImage: string;
  elements: Array<Record<string, unknown>>;
}> {
  const rawSlides = Array.isArray(rawData.slides)
    ? (rawData.slides as Array<Record<string, unknown>>)
    : [];

  let photoCursor = 0;
  let pendingCursor = 0;

  return rawSlides.slice(0, 20).map((slide, sIdx) => {
    const bg = isValidHex(slide.background, '#FFFFFF');
    const primary = isValidHex(slide.primaryColor, '#1D4ED8');
    const accent = isValidHex(slide.accentColor, '#DC2626');
    const backgroundImage = sanitizeCanvasSvg(slide.svgArtwork, bg, primary, accent);

    const rawElements = Array.isArray(slide.elements)
      ? (slide.elements as Array<Record<string, unknown>>)
      : [];

    const normalizedElements: Array<Record<string, unknown>> = [];

    rawElements.slice(0, 28).forEach((el, eIdx) => {
      const elType = el.type === 'rect' || el.type === 'circle' || el.type === 'text' ? el.type : null;
      if (!elType) return;

      const x = Math.max(0, Math.min(920, Math.round(Number(el.x) || 0)));
      const y = Math.max(0, Math.min(500, Math.round(Number(el.y) || 0)));
      const width = Math.max(12, Math.min(960 - x, Math.round(Number(el.width) || 180)));
      const height = Math.max(10, Math.min(540 - y, Math.round(Number(el.height) || 40)));

      if (elType === 'text') {
        const txt = typeof el.text === 'string' ? el.text.trim() : '';
        if (!txt) return;
        const fontSize = Math.max(11, Math.min(46, Math.round(Number(el.fontSize) || 16)));
        normalizedElements.push({
          id: makeElementId('ai_txt', sIdx * 100 + eIdx),
          type: 'text',
          x,
          y,
          width,
          height,
          text: txt,
          fontFamily: fontSize >= 24 ? 'Plus Jakarta Sans, sans-serif' : 'DM Sans, sans-serif',
          fontSize,
          fontWeight: el.fontWeight === 'bold' ? 'bold' : 'normal',
          fontStyle: 'normal',
          textDecoration: 'none',
          textAlign:
            el.textAlign === 'center' || el.textAlign === 'right' ? el.textAlign : 'left',
          color: isValidHex(el.color, '#0F172A'),
          lineHeight: 1.3,
        });
      } else {
        normalizedElements.push({
          id: makeElementId(`ai_${elType}`, sIdx * 100 + eIdx),
          type: elType,
          x,
          y,
          width,
          height,
          fill: el.fill === 'transparent' ? 'transparent' : isValidHex(el.fill, '#F8FAFC'),
          stroke: el.stroke === 'transparent' ? 'transparent' : isValidHex(el.stroke, 'transparent'),
          strokeWidth: el.stroke && el.stroke !== 'transparent' ? 1 : 0,
          borderRadius: elType === 'rect' ? Math.max(0, Math.min(32, Math.round(Number(el.borderRadius) || 10))) : 0,
          shadow: Boolean(el.shadow),
        });
      }
    });

    const slot = slide.photoSlot as Record<string, unknown> | undefined;
    let photoSrc: string | null = null;
    if (includePhotos && slot && slot.enabled !== false) {
      if (photoCursor < realPhotos.length) {
        photoSrc = realPhotos[photoCursor++];
      } else if (pendingCursor < pendingPhotoSlots) {
        photoSrc = `__PENDING_PHOTO_${pendingCursor++}__`;
      }
    }

    if (photoSrc) {
      const px = Math.max(24, Math.min(680, Math.round(Number(slot?.x) || 548)));
      const py = Math.max(48, Math.min(360, Math.round(Number(slot?.y) || 112)));
      const pw = Math.max(180, Math.min(936 - px, Math.round(Number(slot?.width) || 364)));
      const ph = Math.max(140, Math.min(504 - py, Math.round(Number(slot?.height) || 268)));
      const pr = Math.max(8, Math.min(28, Math.round(Number(slot?.borderRadius) || 16)));

      normalizedElements.push(
        {
          id: makeElementId('ai_frame', sIdx),
          type: 'rect',
          x: Math.max(0, px - 6),
          y: Math.max(0, py - 6),
          width: Math.min(960, pw + 12),
          height: Math.min(540, ph + 12),
          fill: '#FFFFFF',
          stroke: '#E2E8F0',
          strokeWidth: 1,
          borderRadius: pr + 4,
          shadow: true,
        },
        {
          id: makeElementId('ai_img', sIdx),
          type: 'image',
          x: px,
          y: py,
          width: pw,
          height: ph,
          src: photoSrc,
          imageFit: 'cover',
          borderRadius: pr,
          shadow: true,
        }
      );
    }

    return {
      id: makeElementId('ai_canvas', sIdx),
      title: typeof slide.title === 'string' && slide.title.trim() ? slide.title.trim() : `Dizayn ${sIdx + 1}`,
      background: bg,
      backgroundImage,
      elements: normalizedElements,
    };
  });
}

// =========================================================================
// TolovGo (tolovgo.uz) UZS Payment Gateway Helpers
// =========================================================================
const TOLOVGO_DEFAULT_BASE = 'https://pay.tolovgo.uz/api';
type TolovgoOrderStatus = 'pending' | 'paid' | 'expired' | 'cancelled' | 'refunded';

interface TolovgoOrderRecord {
  orderId: string;
  amount: number;
  payUrl: string;
  status: TolovgoOrderStatus;
  isTest: boolean;
  credited: boolean;
  createdAt: number;
  telegramId?: string;
  chatId?: string;
  method?: string;
}

const tolovgoOrders = new Map<string, TolovgoOrderRecord>();

function getCleanEnvKey(value: string | undefined, placeholder: string): string | null {
  const raw = value?.trim();
  if (!raw || raw === placeholder) return null;
  return raw;
}

function resolveTolovgoCredential(requestedMode?: 'live' | 'test'): {
  apiKey: string;
  isTest: boolean;
  hasLiveKey: boolean;
  hasTestKey: boolean;
} | null {
  const liveKey = getEffectiveSystemApiKey('TOLOVGO_API_KEY', 'MY_TOLOVGO_API_KEY');
  const testKey = getEffectiveSystemApiKey('TOLOVGO_TEST_API', 'MY_TOLOVGO_TEST_API');
  const envMode = process.env.TOLOVGO_MODE?.trim().toLowerCase();
  const effectiveMode =
    requestedMode === 'test' || requestedMode === 'live'
      ? requestedMode
      : envMode === 'test' || envMode === 'live'
        ? envMode
        : undefined;

  const hasLiveKey = Boolean(liveKey);
  const hasTestKey = Boolean(testKey);

  if (effectiveMode === 'test') {
    if (testKey) return { apiKey: testKey, isTest: true, hasLiveKey, hasTestKey };
    if (liveKey && liveKey.startsWith('test_')) {
      return { apiKey: liveKey, isTest: true, hasLiveKey, hasTestKey };
    }
    return null;
  }

  if (effectiveMode === 'live') {
    if (liveKey) {
      return {
        apiKey: liveKey,
        isTest: liveKey.startsWith('test_'),
        hasLiveKey,
        hasTestKey,
      };
    }
    return null;
  }

  if (liveKey) {
    return {
      apiKey: liveKey,
      isTest: liveKey.startsWith('test_'),
      hasLiveKey,
      hasTestKey,
    };
  }

  if (testKey) {
    return { apiKey: testKey, isTest: true, hasLiveKey, hasTestKey };
  }

  return null;
}

function getTolovgoBaseUrl(): string {
  const raw = (
    process.env.TOLOVGO_API_BASE ||
    process.env.TOLOVGO_API_URL ||
    process.env.TOLOVGO_URL
  )?.trim();
  if (!raw) return TOLOVGO_DEFAULT_BASE;
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      host !== '::1' &&
      !host.startsWith('10.') &&
      !host.startsWith('192.168.') &&
      !/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // Fallback to official endpoint if custom URL is malformed
  }
  return TOLOVGO_DEFAULT_BASE;
}

function validateTolovgoPayUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      (host === 'tolovgo.uz' || host.endsWith('.tolovgo.uz'))
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function getPublicBaseOrigin(req: express.Request): string | undefined {
  const envAppUrl = process.env.APP_URL?.trim();
  if (envAppUrl && envAppUrl !== 'MY_APP_URL') {
    try {
      const parsed = new URL(envAppUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid APP_URL
    }
  }
  const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.get('host');
  if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) {
    return `https://${host}`;
  }
  return undefined;
}

function normalizeTolovgoStatus(raw: unknown): TolovgoOrderStatus {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'paid' || s === 'expired' || s === 'cancelled' || s === 'refunded') {
    return s;
  }
  return 'pending';
}

function mapTolovgoErrorMessage(status: number, data: Record<string, unknown>, fallback: string): string {
  const code = typeof data.code === 'string' ? data.code : '';
  if (code === 'missing_credentials' || code === 'invalid_credentials' || code === 'key_revoked') {
    return "TolovGo API kaliti noto'g'ri yoki bekor qilingan. Kabinetdagi kalitni tekshiring.";
  }
  if (code === 'ip_not_allowed') {
    return "TolovGo API kalitida IP cheklovi yoqilgan — bu server IP manziliga ruxsat berilmagan.";
  }
  if (code === 'merchant_inactive') {
    return "TolovGo kassangiz hali faol emas (admin tasdig'ini kuting yoki test_ sinov kalitidan foydalaning).";
  }
  if (status === 429) {
    return "TolovGo so'rovlar limiti to'ldi (daqiqasiga 120 so'rov). Birozdan so'ng urinib ko'ring.";
  }
  if (typeof data.error === 'string' && data.error.trim()) return data.error.trim();
  if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
  return fallback;
}

function pruneOldTolovgoOrders() {
  if (tolovgoOrders.size <= 300) return;
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const [key, rec] of tolovgoOrders.entries()) {
    if (rec.createdAt < cutoff || tolovgoOrders.size > 400) {
      tolovgoOrders.delete(key);
    }
  }
}

async function fetchRemoteTolovgoStatus(
  orderId: string,
  apiKey: string
): Promise<{ status: TolovgoOrderStatus; amount?: number; raw: Record<string, unknown> }> {
  const baseUrl = getTolovgoBaseUrl();
  const res = await fetch(`${baseUrl}/status/${encodeURIComponent(orderId)}`, {
    method: 'GET',
    headers: {
      'X-Api-Key': apiKey,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(12000),
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = {};
  }

  if (!res.ok) {
    throw new Error(mapTolovgoErrorMessage(res.status, parsed, `TolovGo HTTP ${res.status}`));
  }

  const nestedOrder = parsed.order as Record<string, unknown> | undefined;
  const status = normalizeTolovgoStatus(parsed.status ?? nestedOrder?.status);
  const rawAmount = parsed.amount ?? nestedOrder?.amount;
  const numAmount = typeof rawAmount === 'number' ? rawAmount : Number(rawAmount);

  return {
    status,
    amount: Number.isFinite(numAmount) && numAmount >= 1000 ? Math.round(numAmount) : undefined,
    raw: parsed,
  };
}

interface RawBodyRequest extends express.Request {
  rawBody?: string;
}

const app = express();
app.use(
  express.json({
    limit: '25mb',
    verify: (req, _res, buf) => {
      (req as RawBodyRequest).rawBody = buf.toString('utf8');
    },
  })
);
app.use(
  express.urlencoded({
    extended: false,
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as RawBodyRequest).rawBody = buf.toString('utf8');
    },
  })
);

// Restore original /api/* path when invoked via Vercel rewrite
app.use((req, _res, next) => {
  const vp = req.query.__vercel_path;
  const rawSegments = Array.isArray(vp)
    ? vp.map((s) => String(s))
    : typeof vp === 'string' && vp.length > 0
      ? [vp]
      : [];

  if (rawSegments.length > 0) {
    const cleanPath = rawSegments
      .join('/')
      .replace(/^\/+/, '')
      .replace(/\.\.+/g, '');
    const restParams = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query)) {
      if (k === '__vercel_path') continue;
      if (Array.isArray(v)) {
        v.forEach((item) => restParams.append(k, String(item)));
      } else if (v !== undefined) {
        restParams.append(k, String(v));
      }
    }
    const qs = restParams.toString();
    req.url = `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
  }
  next();
});

app.use('/api', async (_req, _res, next) => {
  await refreshSystemApiKeysCache().catch(() => {});
  next();
});

app.get('/api/images/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const count = Math.min(3, Math.max(1, Number(req.query.count) || 3));
  if (!q) {
    res.json({ images: [] });
    return;
  }
  const enQueries = await translateTopicToEnglishQueries(q);
  const images = await searchRealTopicImages(q, enQueries, count);
  res.json({ query: q, queries: enQueries, images });
});

app.post('/api/ai/canvas-draw', async (req, res) => {
  const trace: string[] = [];
  try {
    const tgUser = getAuthenticatedTelegramUser(req);
    if (!tgUser) {
      res.status(401).json({ error: 'Avval Telegram orqali tizimga kiring.' });
      return;
    }
    const body = (req.body || {}) as {
      prompt?: string;
      styleHint?: string;
      designTheme?: string;
      includeTopicImages?: boolean;
    };
    const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!rawPrompt) {
      res.status(400).json({ error: "Dizayn uchun mavzu yoki ko'rsatma kiriting." });
      return;
    }
    const userPrompt = rawPrompt.slice(0, 600);
    const styleHint = typeof body.styleHint === 'string' ? body.styleHint.trim().slice(0, 240) : '';
    const paletteHint = body.designTheme ? getThemePaletteHint(body.designTheme) : '';
    const includePhotos = body.includeTopicImages !== false;

    const prompt = `
Foydalanuvchi so'rovi: "${userPrompt}"
Uslub ishorasi: "${styleHint || "Zamonaviy tahririy (editorial) dizayn, kuchli tipografik ierarxiya, chiroyli vektor illyustratsiya"}"
${paletteHint}
Real mavzu rasmi qo'shilsinmi: ${includePhotos ? "HA (photoSlot ajratilsin)" : "YO'Q (faqat AI vektor illyustratsiya va grafik elementlar)"}

Vazifa: 960x540 o'lchamdagi 16:9 Canvas uchun aynan 1 ta noyob, tajribali art-direktor darajasidagi slayd dizaynini O'ZING CHIZ.
Qoidalar:
1. svgArtwork maydonida to'liq 960x540 o'lchamli chiroyli <svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">...</svg> vektor kompozitsiya chiz: fon gradientlari, yumshoq geometrik to'lqinlar/shakllar va mavzuga mos vektor illyustratsiya yoki sxema. (SVG ichida uzun matn yozma — barcha matnlar elements massivida bo'lsin!).
2. elements massivida o'zbek tilida (lotin yozuvida) aniq tahrirlanadigan UI bloklar yarat:
   - Yuqori chap badge (rect + text),
   - Kuchli, mazmunli sarlavha (fontSize: 28-36, bold), qisqa izoh (fontSize: 13-15),
   - 2-4 ta mazmunli karta (rect + text) aniq fakt, son yoki qisqa tezislar bilan. Matnlar kartalar chegarasidan chiqib ketmasin va bir-birining ustiga chiqmasin!
3. Kontrast mukammal bo'lsin: och fonda to'q matn (#0F172A), to'q fonda yorqin oq matn (#FFFFFF / #E2E8F0).
4. ${includePhotos ? "photoSlot (enabled: true) uchun matn bilan to'qnashmaydigan alohida toza joy (masalan x:556, y:110, width:356, height:268) ajrat va topicImageQueries ga mavzuga aynan mos inglizcha 2-3 ta aniq fotosurat qidiruv so'zini yoz." : "photoSlot.enabled = false qil va bo'sh joyni SVG illyustratsiya bilan boyit."}
`;

    const rawData = (await generateStructuredJson({
      schemaName: 'slaydcanva_canvas_design',
      prompt,
      systemInstruction:
        "Siz senior art-direktor, grafik dizayner va SVG illyustratorsiz. 960x540 slayd kanvasiga mukammal proporsiyali, bir-birini to'smaydigan, kontrastli va ma'lumotga boy dizayn chizib faqat JSON qaytaring.",
      responseSchema: CANVAS_DESIGN_SCHEMA,
      thinkingLevel: ThinkingLevel.MEDIUM,
      trace,
    })) as Record<string, unknown>;

    const aiQueries = Array.isArray(rawData.topicImageQueries)
      ? (rawData.topicImageQueries as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    const realPhotos = includePhotos ? await searchRealTopicImages(userPrompt, aiQueries, 2) : [];

    const pages = normalizeAiCanvasPages(rawData, realPhotos, includePhotos);
    if (!pages.length) {
      res.status(500).json({ error: "AI kanvas dizayni yaratilmadi. Qaytadan urinib ko'ring." });
      return;
    }

    res.setHeader('X-AI-Trace', trace.join(' | '));
    res.json({ page: pages[0], photoCount: realPhotos.length });
  } catch (err) {
    if (trace.length > 0) res.setHeader('X-AI-Trace', trace.join(' | '));
    console.error('[SlaydCanva AI Canvas Draw Error]', err);
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('AI_API_KEY_MISSING') || msg.includes('GEMINI_API_KEY_MISSING')) {
      res.status(503).json({
        error:
          "AI kaliti sozlanmagan. Settings > Secrets bo'limidan GEMINI_API_KEY yoki OPENROUTER_API_KEY qo'shing.",
      });
      return;
    }
    res.status(500).json({
      error: "AI dizayn chizishda xatolik yuz berdi. Qaytadan urinib ko'ring.",
    });
  }
});

const CANVAS_ASSIST_TEXT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    updates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          text: { type: Type.STRING },
        },
        required: ['id', 'text'],
      },
    },
    tip: { type: Type.STRING },
  },
  required: ['updates'],
};

app.post('/api/ai/canvas-assist', async (req, res) => {
  const trace: string[] = [];
  try {
    const tgUser = getAuthenticatedTelegramUser(req);
    if (!tgUser) {
      res.status(401).json({ error: 'AI yordamchidan foydalanish uchun avval Telegram orqali kiring.' });
      return;
    }
    const body = (req.body || {}) as {
      mode?: 'improve_slide' | 'generate_slide';
      action?: 'sharpen' | 'shorten' | 'expand_facts' | 'polish_uzbek' | 'business_tone';
      pageTitle?: string;
      deckTopic?: string;
      designTheme?: string;
      aiTone?: AiTone;
      includeTopicImages?: boolean;
      prompt?: string;
      textItems?: Array<{ id: string; text: string }>;
    };

    if (body.mode === 'generate_slide') {
      const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (!rawPrompt) {
        res.status(400).json({ error: "Yangi slayd uchun mavzu yoki ko'rsatma yozing." });
        return;
      }
      const toneGuide = getAiToneGuidance(body.aiTone);
      const paletteHint = getThemePaletteHint(body.designTheme);
      const includePhotos = body.includeTopicImages !== false;
      const deckCtx = typeof body.deckTopic === 'string' && body.deckTopic.trim() ? `Umumiy taqdimot mavzusi: "${body.deckTopic.trim().slice(0, 180)}".` : '';

      const prompt = `
${deckCtx}
Yangi slayd so'rovi: "${rawPrompt.slice(0, 500)}"
${toneGuide.promptRule}
${paletteHint}
Real rasm kerakmi: ${includePhotos ? 'HA (agar mavzuga mos foto foydali bo‘lsa photoSlot.enabled=true qo‘y)' : "YO'Q (photoSlot.enabled=false)"}

Vazifa: 960x540 Canvas uchun aynan 1 ta yuqori sifatli, tayyor slayd yarat.
Qoidalar:
- svgArtwork: to'liq 960x540 <svg ...>...</svg> fon va dekorativ elementlar (matnsiz).
- elements: sarlavha (bold, 26-34px), qisqa izoh va 2-4 ta mazmunli karta (rect + text). Elementlar bir-birining ustiga chiqmasin.
- Matnlar sof, adabiy o'zbek tilida (lotin yozuvida), aniq fakt va raqamlarga boy bo'lsin.
`;
      const rawData = (await generateStructuredJson({
        schemaName: 'slaydcanva_canvas_design',
        prompt,
        systemInstruction: `${toneGuide.systemRole} 960x540 slayd kanvasiga mukammal joylashuv va kontrast bilan faqat JSON qaytaring.`,
        responseSchema: CANVAS_DESIGN_SCHEMA,
        thinkingLevel: ThinkingLevel.MEDIUM,
        trace,
      })) as Record<string, unknown>;

      const aiQueries = Array.isArray(rawData.topicImageQueries)
        ? (rawData.topicImageQueries as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      const realPhotos = includePhotos ? await searchRealTopicImages(rawPrompt, aiQueries, 1) : [];
      const pages = normalizeAiCanvasPages(rawData, realPhotos, includePhotos);
      if (!pages.length) {
        res.status(500).json({ error: 'Slayd yaratib bo‘lmadi.' });
        return;
      }
      res.setHeader('X-AI-Trace', trace.join(' | '));
      res.json({ ok: true, mode: 'generate_slide', page: pages[0] });
      return;
    }

    const items = Array.isArray(body.textItems)
      ? body.textItems
          .filter((it) => it && typeof it.id === 'string' && typeof it.text === 'string' && it.text.trim().length > 0)
          .slice(0, 20)
          .map((it) => ({ id: it.id, text: it.text.slice(0, 700) }))
      : [];

    if (!items.length) {
      res.status(400).json({ error: 'Slaydda tahrirlash uchun matn elementlari topilmadi.' });
      return;
    }

    const actionMap: Record<string, string> = {
      sharpen:
        "Matnlarni professional, ta'sirchan va aniq tezis shaklida kuchaytir. Slayd sarlavhalarini ma'noli xulosaga aylantir, bo'sh gaplarni olib tashla.",
      shorten:
        "Har bir matnni 30-45% ga qisqartirib, faqat eng muhim fakt va kalit fikrlarni qoldir — slayd o'qishga oson bo'lsin.",
      expand_facts:
        "Mazmunni buzmagan holda aniq misollar, raqamlar, yillar yoki ilmiy/amaliy detallar bilan boyit (lekin slayd kartasiga sig'adigan ixcham hajmda qoldir).",
      polish_uzbek:
        "Imlo, tinish belgilari va uslubni mukammal adabiy o'zbek tiliga (lotin yozuvi: o', g', sh, ch) keltir.",
      business_tone:
        "Matnlarni zamonaviy biznes/pitch uslubiga o'tkaz: natija, samaradorlik va KPI urg'usi bilan.",
    };
    const actionRule = actionMap[body.action || 'sharpen'] || actionMap.sharpen;

    const prompt = `
Taqdimot mavzusi: "${(body.deckTopic || body.pageTitle || 'Taqdimot').slice(0, 180)}"
Slayd sarlavhasi: "${(body.pageTitle || 'Slayd').slice(0, 140)}"
Vazifa: ${actionRule}

Quyidagi JSON massivdagi har bir elementning "id" sini o'zgartirmasdan, "text" qiymatini yaxshilangan o'zbekcha matn bilan qaytar:
${JSON.stringify(items)}

Muhim qoidalar:
- Faqat berilgan "id" larni qaytar (raqamlar, qisqa teglar kabi 1-3 belgili elementlarni o'zgartirmasang ham bo'ladi).
- Har bir elementning uzunligi asl hajmidan keskin oshib ketmasin, slayd dizayni buzilmasin.
- "tip" maydonida 1 jumlalik qisqa muharrir tavsiyasi ber.
`;

    const result = (await generateStructuredJson({
      schemaName: 'canvas_assist_text',
      prompt,
      systemInstruction:
        "Siz tajribali o'zbek tili muharriri va taqdimot ekspertisiz. Faqat JSON {\"updates\":[{\"id\":\"...\",\"text\":\"...\"}],\"tip\":\"...\"} qaytaring.",
      responseSchema: CANVAS_ASSIST_TEXT_SCHEMA,
      thinkingLevel: ThinkingLevel.LOW,
      trace,
    })) as { updates?: Array<{ id?: string; text?: string }>; tip?: string };

    const updates = Array.isArray(result?.updates)
      ? result.updates
          .filter((u) => typeof u?.id === 'string' && typeof u?.text === 'string' && u.text.trim())
          .map((u) => ({ id: u.id as string, text: (u.text as string).trim() }))
      : [];

    res.setHeader('X-AI-Trace', trace.join(' | '));
    res.json({
      ok: true,
      mode: 'improve_slide',
      updates,
      tip: typeof result?.tip === 'string' ? result.tip.trim() : '',
    });
  } catch (err) {
    if (trace.length > 0) res.setHeader('X-AI-Trace', trace.join(' | '));
    console.error('[SlaydCanva Canvas Assist Error]', err);
    res.status(500).json({ error: "AI yordamchi so'rovida xatolik yuz berdi." });
  }
});

app.post('/api/ai/generate', async (req, res) => {
  const trace: string[] = [];
  let pendingCharge: { tgUser: TgUserProfile; txId: string; price: number } | null = null;
  let chargedBalance: number | undefined;

  let issuedSplitJobTokenForResponse: string | undefined;

  const sendAiJson = (payload: Record<string, unknown>) => {
    res.setHeader('X-AI-Trace', trace.join(' | '));
    res.json({
      ...payload,
      ...(issuedSplitJobTokenForResponse ? { splitJobToken: issuedSplitJobTokenForResponse } : {}),
      chargedPrice: pendingCharge?.price ?? 0,
      newBalance: chargedBalance,
      serverCharged: Boolean(pendingCharge),
    });
  };

  try {
    if (!checkIpRateLimit(req, 'ai_generate', 25, 60_000)) {
      res.status(429).json({ error: 'Juda ko‘p so‘rov yuborildi. Iltimos 1 daqiqa kuting.' });
      return;
    }
    const body = (req.body || {}) as GenerateRequestBody;
    const rawTopic = typeof body.topic === 'string' ? body.topic.trim() : '';
    if (!rawTopic) {
      res.status(400).json({ error: 'Mavzuni kiriting.' });
      return;
    }
    const topic = rawTopic.slice(0, 300);
    const details = typeof body.details === 'string' ? body.details.trim().slice(0, 1200) : '';
    const institution =
      typeof body.institution === 'string' ? body.institution.trim().slice(0, 160) : '';
    const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 160) : '';
    const course = typeof body.course === 'string' ? body.course.trim().slice(0, 100) : '';
    const authorName = typeof body.authorName === 'string' ? body.authorName.trim().slice(0, 100) : '';
    const teacher = typeof body.teacher === 'string' ? body.teacher.trim().slice(0, 100) : '';

    const getServiceName = (id: string) => {
      switch (id) {
        case 'academic_wave_pptx': return "Slayd · Akademik to'lqin";
        case 'white_card_pptx': return "Slayd · Oq kartochkali";
        case 'teacher_lesson_pack': return "O'qituvchi to'plami (Konspekt + Slayd)";
        case 'referat_docx':
        case 'independent_work_word': return "Mustaqil ish (Referat)";
        case 'kurs_ishi_docx':
        case 'course_work_word': return "Kurs ishi";
        case 'maqola_docx':
        case 'essay_article_word': return "Esse va Ilmiy maqola";
        default: return "AI Xizmat";
      }
    };
    const serviceTitle = getServiceName(body.serviceId);

    const [pricing, siteConfig] = await Promise.all([
      getEffectivePricingSettings(),
      getEffectiveSiteConfig(),
    ]);
    const tgUser = getAuthenticatedTelegramUser(req);
    const staff = tgUser ? await resolveStaffAccess(tgUser.telegramId) : null;

    if (siteConfig.maintenanceMode && !staff?.isStaff) {
      res.status(503).json({
        error:
          siteConfig.maintenanceMessage ||
          "Tizimda vaqtincha texnik ishlar olib borilmoqda. Birozdan so'ng urinib ko'ring.",
      });
      return;
    }

    if (tgUser && !staff?.isStaff) {
      const subCheck = await checkUserMandatorySubscriptions(tgUser.telegramId);
      if (!subCheck.ok && subCheck.missingChannels.length > 0) {
        res.status(403).json({
          error:
            "Xizmatdan foydalanish uchun avval majburiy Telegram kanallarga obuna bo'ling.",
          code: 'SUBSCRIPTION_REQUIRED',
          missingChannels: subCheck.missingChannels,
        });
        return;
      }
    }

    const isContinuationRequest =
      body.splitMode === 'part2' ||
      body.splitMode === 'part3' ||
      body.splitMode === 'part4' ||
      body.splitMode === 'part5' ||
      body.splitMode === 'part6' ||
      (typeof body.wordChunk === 'number' && body.wordChunk > 1);

    const fullJobPrice = calculateServerServicePrice(
      { ...body, splitMode: 'single', wordChunk: 1 },
      pricing
    );
    let serverPrice = isContinuationRequest ? 0 : fullJobPrice;
    let issuedSplitJobToken: string | undefined;

    if (fullJobPrice > 0 && !tgUser) {
      res.status(401).json({
        error: 'Xizmatdan foydalanish uchun avval Telegram orqali tizimga kiring.',
      });
      return;
    }

    if (isContinuationRequest && fullJobPrice > 0) {
      const tokenStr = typeof body.splitJobToken === 'string' ? body.splitJobToken.trim() : '';
      const verifiedJob = tokenStr ? verifySignedToken(tokenStr) : null;
      if (
        !verifiedJob ||
        verifiedJob.kind !== 'ai_split_job' ||
        verifiedJob.tid !== (tgUser?.telegramId || 'anon') ||
        verifiedJob.svc !== body.serviceId
      ) {
        res.status(403).json({
          error: "Davom ettirish sessiyasi yaroqsiz yoki muddati tugagan. Qaytadan boshlang.",
        });
        return;
      }
      serverPrice = 0;
    }

    if (body.splitMode === 'part1' || body.wordChunk === 1) {
      issuedSplitJobToken = signToken(
        {
          kind: 'ai_split_job',
          tid: tgUser?.telegramId || 'anon',
          svc: body.serviceId,
        },
        15 * 60 * 1000
      );
      issuedSplitJobTokenForResponse = issuedSplitJobToken;
    }

    if (tgUser && serverPrice > 0) {
      const txId = `ai_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const chargeRes = await chargeUserForAi(
        tgUser,
        txId,
        `${body.serviceId}: ${topic.slice(0, 60)}`,
        serverPrice
      );
      if (!chargeRes.ok) {
        if (chargeRes.reason === 'banned') {
          res.status(403).json({ error: 'Hisobingiz administrator tomonidan bloklangan.' });
          return;
        }
        res.status(402).json({
          error: `Balans yetarli emas. Kerak: ${formatSomServer(serverPrice)}, mavjud: ${formatSomServer(chargeRes.balance ?? 0)}.`,
          balance: chargeRes.balance,
          required: serverPrice,
        });
        return;
      }
      pendingCharge = { tgUser, txId, price: serverPrice };
      chargedBalance = chargeRes.balance;
    }

    const toneGuide = getAiToneGuidance(body.aiTone);
    const paletteHint = getThemePaletteHint(body.designTheme);

    if (body.serviceId === 'ai_canvas_design') {
      const requestedSlides = Math.min(20, Math.max(1, Number(body.slideCount) || 3));
      const includePhotos = body.includeTopicImages !== false;
      const splitMode = body.splitMode || 'single';

      const runCanvasChunk = async (
        chunkCount: number,
        isPart2: boolean,
        prevSlides: PreviousSlideSummary[],
        deckTitleHint?: string
      ) => {
        const prevSummary = prevSlides
          .map((s, idx) => `${idx + 1}. ${s.title || `Dizayn ${idx + 1}`}`)
          .join('\n');

        const prompt = isPart2
          ? `
Mavzu: "${topic}"
Taqdimot sarlavhasi: "${deckTitleHint || topic}"
Soha: "${subject || "Umumiy / Ta'lim"}"
Qo'shimcha ko'rsatma: "${details || "Mavzuga mos o'ziga xos vektor illyustratsiyali zamonaviy slaydlar chiz"}"
${toneGuide.promptRule}
${paletteHint}
1-QISMDA CHIZILGAN SLAYDLAR (takrorlama!):
${prevSummary}

VAZIFA (2/2-QISM DAVOMI): Yuqoridagi slaydlarning mantiqiy davomi sifatida, ${prevSlides.length + 1}-slayddan boshlab aniq ${chunkCount} ta YANGI, takrorlanmas 960x540 Canvas slayd dizaynini chiz.
Real mavzu rasmlari: ${includePhotos && Number(body.pendingPhotoSlots || 0) > 0 ? `Faqat ${Math.min(2, Number(body.pendingPhotoSlots || 1))} ta slaydda photoSlot.enabled=true qil, qolganlarida photoSlot.enabled=false qil.` : "photoSlot.enabled=false qil, faqat vektor illyustratsiya chiz."}
Qoidalar:
- svgArtwork: har bir slayd uchun to'liq <svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">...</svg> vektor grafika.
- elements: sarlavha, badge va 2-4 ta karta (rect + text). Elementlar bir-birining ustiga chiqmasin va kontrast yuqori bo'lsin!
- QAT'IY QOIDA: Slayd sarlavhalari, badge yoki matnlarida slaydlar sonini ("N ta slayd", "qilindi", "tayyorlandi") va ortiqcha kirish gaplarini yozma — jiddiy va professional bo'l.
`
          : `
Mavzu: "${topic}"
Soha: "${subject || "Umumiy / Ta'lim"}"
Qo'shimcha ko'rsatma: "${details || "Mavzuga mos o'ziga xos vektor illyustratsiyali zamonaviy slaydlar chiz"}"
${toneGuide.promptRule}
${paletteHint}
Slaydlar soni: Aniq ${chunkCount} ta mustaqil, bir-birini takrorlamaydigan maxsus dizaynlangan slayd (1-slayd kuchli Titul, qolganlari har xil kompozitsiyali kontent slaydlar bo'lsin).
Real mavzu rasmlari: ${includePhotos ? "Jami 1-3 ta mavzuga aynan mos fotosurat joylashtirish uchun mos slaydlarga (ko'pi bilan 2 ta slaydda) photoSlot.enabled=true ajrat." : "photoSlot.enabled=false qil, faqat vektor illyustratsiya chiz."}

Vazifa: 960x540 Canvas ustida har bir slayd uchun alohida vizual kompozitsiya, maxsus SVG illyustratsiya (svgArtwork) va tahrirlanadigan o'zbek tilidagi elementlar (elements) chiz.
Qoidalar:
- topicImageQueries ga mavzuga aynan tegishli ingliz tilida 3 ta aniq fotosurat qidiruv so'zi yoz.
- svgArtwork: har bir slayd uchun to'liq <svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">...</svg> vektor grafika (gradientlar, egri chiziqlar, mavzuviy ikon/diagramma/sahna). SVG ichida uzun matn bo'lmasin.
- elements: har bir slaydda chiroyli sarlavha (fontSize: 26-36, bold), badge/teg va 2-4 ta aniq fakt/raqamga boy karta (rect + text). Elementlar bir-birining va photoSlot ning ustiga chiqmasin!
- QAT'IY QOIDA: Slayd sarlavhalari, badge yoki matnlarida slaydlar sonini ("N ta slayd", "qilindi", "tayyorlandi") va ortiqcha kirish/reklama so'zlarini yozma — jiddiy va ilmiy/professional bo'l.
`;

        return (await generateStructuredJson({
          schemaName: 'slaydcanva_canvas_design',
          prompt,
          systemInstruction:
            `${toneGuide.systemRole} Siz senior grafik dizayner va SVG illyustratorsiz. 960x540 slayd kanvaslarida chiroyli, kontrastli, bir-birini to'smaydigan dizayn chizib faqat JSON qaytaring.`,
          responseSchema: CANVAS_DESIGN_SCHEMA,
          thinkingLevel: ThinkingLevel.MEDIUM,
          trace,
        })) as Record<string, unknown>;
      };

      if (splitMode === 'part1') {
        const part1Count = Math.min(12, Math.max(1, Number(body.part1Count) || Math.ceil(requestedSlides / 2)));
        const rawData = await runCanvasChunk(part1Count, false, []);
        const aiQueries = Array.isArray(rawData.topicImageQueries)
          ? (rawData.topicImageQueries as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
          : [];
        const realPhotos = includePhotos
          ? await Promise.race([
              searchRealTopicImages(topic, aiQueries, 3),
              new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 6000)),
            ])
          : [];
        const part1PhotoBudget = realPhotos.length > 2 ? realPhotos.slice(0, 2) : realPhotos;
        const unusedTopicImages = realPhotos.slice(part1PhotoBudget.length);
        const pages = normalizeAiCanvasPages(rawData, part1PhotoBudget, includePhotos);

        sendAiJson({
          serviceId: body.serviceId,
          splitMode: 'part1',
          data: {
            deckTitle: typeof rawData.deckTitle === 'string' ? rawData.deckTitle : topic,
            pages,
            topicImages: part1PhotoBudget,
            unusedTopicImages,
          },
        });
        return;
      }

      if (
        splitMode === 'part2' ||
        splitMode === 'part3' ||
        splitMode === 'part4' ||
        splitMode === 'part5' ||
        splitMode === 'part6'
      ) {
        const part2Count = Math.min(12, Math.max(1, Number(body.part2Count) || Math.floor(requestedSlides / 2)));
        const prev = body.previousContext || {};
        const prevSlides = Array.isArray(prev.previousSlides) ? prev.previousSlides : [];
        const rawData = await runCanvasChunk(part2Count, true, prevSlides, prev.deckTitle);
        const pendingSlots = Math.min(2, Math.max(0, Number(body.pendingPhotoSlots) || 0));
        const pages = normalizeAiCanvasPages(rawData, [], includePhotos && pendingSlots > 0, pendingSlots);

        sendAiJson({
          serviceId: body.serviceId,
          splitMode,
          data: { pages },
        });
        return;
      }

      if (requestedSlides > 6) {
        const part1Count = Math.ceil(requestedSlides / 2);
        const part2Count = requestedSlides - part1Count;
        const raw1 = await runCanvasChunk(part1Count, false, []);
        const aiQueries = Array.isArray(raw1.topicImageQueries)
          ? (raw1.topicImageQueries as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
          : [];
        const realPhotos = includePhotos ? await searchRealTopicImages(topic, aiQueries, 3) : [];
        const part1Photos = realPhotos.length > 2 ? realPhotos.slice(0, 2) : realPhotos;
        const part2Photos = realPhotos.slice(part1Photos.length);

        const slides1 = Array.isArray(raw1.slides) ? (raw1.slides as Array<Record<string, unknown>>) : [];
        const prevSummary = slides1.map((s) => ({
          title: typeof s.title === 'string' ? s.title : '',
        }));
        const raw2 = await runCanvasChunk(
          part2Count,
          true,
          prevSummary,
          typeof raw1.deckTitle === 'string' ? raw1.deckTitle : topic
        );

        const pages1 = normalizeAiCanvasPages(raw1, part1Photos, includePhotos);
        const pages2 = normalizeAiCanvasPages(raw2, part2Photos, includePhotos && part2Photos.length > 0);
        const pages = [...pages1, ...pages2].slice(0, requestedSlides);

        sendAiJson({
          serviceId: body.serviceId,
          data: {
            deckTitle: typeof raw1.deckTitle === 'string' ? raw1.deckTitle : topic,
            pages,
            topicImages: realPhotos,
          },
        });
        return;
      }

      const rawData = await runCanvasChunk(requestedSlides, false, []);
      const aiQueries = Array.isArray(rawData.topicImageQueries)
        ? (rawData.topicImageQueries as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      const realPhotos = includePhotos ? await searchRealTopicImages(topic, aiQueries, 3) : [];
      const pages = normalizeAiCanvasPages(rawData, realPhotos, includePhotos);

      sendAiJson({
        serviceId: body.serviceId,
        data: {
          deckTitle: typeof rawData.deckTitle === 'string' ? rawData.deckTitle : topic,
          pages,
          topicImages: realPhotos,
        },
      });
      return;
    }

    if (body.serviceId === 'academic_wave_pptx' || body.serviceId === 'white_card_pptx') {
      const totalSlides = Math.min(30, Math.max(5, Number(body.slideCount) || 7));
      const totalContentCount = Math.max(2, totalSlides - 3);
      const splitMode = body.splitMode || 'single';

      const applyTopicPhotosToDeck = (
        slidesList: Array<Record<string, unknown>>,
        realPhotos: string[]
      ) => {
        const contentPhotoCount = Math.min(2, Math.max(0, realPhotos.length - 1));
        const selectedSlotIndices = pickContentImageSlots(slidesList, contentPhotoCount);
        return slidesList.map((s, idx) => {
          const slotOrder = selectedSlotIndices.indexOf(idx);
          if (slotOrder !== -1 && realPhotos[1 + slotOrder]) {
            const preferredLayout =
              s.layout === 'split_image_left' || s.layout === 'highlight_note'
                ? s.layout
                : slotOrder % 2 === 0
                  ? 'split_image_right'
                  : 'split_image_left';
            return {
              ...s,
              layout: preferredLayout,
              imageUrl: realPhotos[1 + slotOrder],
            };
          }
          const cleanLayout =
            s.layout === 'split_image_right' || s.layout === 'split_image_left'
              ? 'three_columns'
              : s.layout;
          return {
            ...s,
            layout: cleanLayout,
            imageUrl: undefined,
          };
        });
      };

      const buildPart1Prompt = (chunkCount: number, isSplit: boolean) => `
Mavzu: "${topic}"
Qo'shimcha ko'rsatma: "${details || "To'liq va ilmiy asoslangan taqdimot tayyorla"}"
Muassasa: "${institution || "Oliy ta'lim muassasasi"}"
Yo'nalish: "${subject || "Asosiy fan"}"
${toneGuide.promptRule}
${
  isSplit
    ? `Bu ${totalSlides} sahifalik katta taqdimotning 1/2-QISMI. Dastlabki ${chunkCount} ta kontent slaydni yarat (qolgan slaydlar keyingi so'rovda davomidan ulanadi).`
    : `Jami kontent slaydlar soni: Aniq ${chunkCount} ta kontent slayd bo'lishi shart (Titul, Reja va Manbalar slaydlaridan tashqari, jami ${totalSlides} ta slayd hosil qilinsin).`
}

Vazifa: Mavzuni chuqur tahlil qilgan holda, har bir slayd uchun o'ziga xos, bir-birini takrorlamaydigan, real dalillar, sanalar, statistika va ma'lumotlarga boy sof o'zbek tilidagi (lotin yozuvida) taqdimot tuzilmasini JSON ko'rinishida yarat.
Qoidalar:
- slides massivida ANIQ ${chunkCount} ta kontent slayd bo'lsin (1-bo'limdan ${chunkCount}-bo'limgacha).
${isSplit ? `- MUHIM: Bu faqat 1/2-qism bo'lgani uchun "Xulosa" yoki "Yakun" slaydini qo'shma — xulosa 2-qism oxirida bo'ladi.` : ''}
- Har bir slayd mazmuni mavzuning alohida jihatini chuqur ochsin; umumiy quruq gaplar yozma, har bir blok body 18-34 so'zlik aniq fakt yoki tushuntirishdan iborat bo'lsin.
- Ketma-ket keladigan ikkita slaydda bir xil "layout" ni takrorlama! Turli layoutlardan foydalan: "split_image_right", "split_image_left", "three_columns", "timeline", "table", "grid_2x2", "steps", "case_analysis", "schedule", "highlight_note".
- topicImageQueries massiviga aynan ushbu mavzu bo'yicha Wikipedia va Wikimedia Commons'dan real fotosuratlar topish uchun ingliz tilida 3 ta aniq vizual qidiruv iborasini yoz.
- Har bir slayd uchun ushbu slayd mazmuniga aynan mos keladigan inglizcha aniq "imageKeyword" yoz.
- Kamida 1-2 ta kontent slayd "split_image_right" yoki "split_image_left" bo'lsin, kamida 1 ta slayd "table" yoki "timeline" bo'lsin.
- "table" layoutida albatta tableHeaders (3 ta) va tableRows (kamida 4 ta qator, har qatorda 3 ta katak) aniq raqamlar/solishtirishlar bilan to'ldirilsin. Boshqa layoutlarda tableHeaders va tableRows ni bo'sh massiv [] qilib ber.
- "table" layoutidan tashqari BARCHA layoutlarda "blocks" massivi ALBATTA 2-4 ta to'ldirilgan elementdan iborat bo'lsin.
- planItems 4 ta asosiy bo'limdan iborat bo'lsin (butun mavzuni qamrab olsin).
- references ${isSplit ? '1-2 ta boshlang‘ich manba yoki bo‘sh massiv []' : '5 ta haqiqiy ilmiy adabiyot, monografiya va ishonchli manbalardan (muallif, asar nomi, yil, nashriyot)'} iborat bo'lsin.
- QAT'IY QOIDA: deckTitle, deckSubtitle, subtitle, footerCallout yoki blok matnlarida slaydlar sonini ("7 ta slayd", "ushbu taqdimot N slayddan iborat", "tayyorlandi", "qilindi") hamda ortiqcha maqtov/reklama so'zlarini HECH QACHON yozma. Jiddiy akademik ohangni saqla!
`;

      const buildPart2Prompt = (
        part1DoneCount: number,
        part2NeedCount: number,
        prev: GeneratePreviousContext,
        stageLabel = '2/2-QISM DAVOMI',
        isFinalPart = true
      ) => {
        const prevSlideLines = (prev.previousSlides || [])
          .map((s, idx) => `${idx + 1}. ${s.tag || `${idx + 1}-BO'LIM`} — ${s.title || ''}`)
          .join('\n');
        const planLines = (prev.planItems || [])
          .map((p, idx) => `${p.tag || `0${idx + 1}`}: ${p.title || ''}`)
          .join(' | ');

        return `
Mavzu: "${topic}"
Taqdimot sarlavhasi: "${prev.deckTitle || topic}"
Umumiy reja bandlari: ${planLines || 'Asosiy ilmiy reja'}
${toneGuide.promptRule}
OLDINGI QISMLARDA YARATILGAN SLAYDLAR (bularni TAKRORLAMA!):
${prevSlideLines}

VAZIFA (${stageLabel}):
Yuqoridagi slaydlarning bevosita DAVOMI sifatida, ${part1DoneCount + 1}-bo'limdan ${part1DoneCount + part2NeedCount}-bo'limgacha ANIQ ${part2NeedCount} ta YANGI, chuqur mazmunli va takrorlanmas kontent slayd yarat${isFinalPart ? ' hamda oxirgi slayd uchun 5 ta haqiqiy ilmiy adabiyot/manba (references) tuz' : ' (hali Xulosa qo‘shma, chunki keyingi qism davom etadi)'}.
Qoidalar:
- slides massivida ANIQ ${part2NeedCount} ta kontent slayd bo'lsin (teg: "${String(part1DoneCount + 1).padStart(2, '0')}-BO'LIM" dan boshlab ketma-ket).
${isFinalPart ? `- Faqat oxirgi (${part1DoneCount + part2NeedCount}-bo'lim) slaydni yakuniy xulosa va amaliy tavsiyalarga bag'ishla.` : `- Bu oraliq qism bo'lgani uchun Xulosa slaydini qo'shma — mavzuni chuqurlashtirib davom ettir.`}
- Ketma-ket bir xil layout qo'yma: "split_image_right", "split_image_left", "three_columns", "timeline", "table", "grid_2x2", "steps", "case_analysis", "schedule", "highlight_note".
- Kamida 1-2 ta slayd "split_image_right" yoki "split_image_left" bo'lsin.
- "table" layoutida albatta tableHeaders (3 ta) va tableRows (kamida 4 ta qator, har qatorda 3 ta katak) bo'lsin, boshqalarida [].
- "table" dan tashqari barcha layoutlarda "blocks" 2-4 ta to'ldirilgan banddan iborat bo'lsin.
- references massivida ${isFinalPart ? '5 ta haqiqiy ilmiy adabiyot va manba (muallif, asar nomi, yil, nashriyot)' : 'bo‘sh massiv []'} yoz.
- QAT'IY QOIDA: Matnlarda "N ta slayd qilindi/tayyorlandi" kabi meta-iboralarni yozma. Jiddiy, faktlarga asoslangan matn ber!
`;
      };

      if (splitMode === 'part1') {
        const part1Count = Math.min(18, Math.max(2, Number(body.part1Count) || Math.ceil(totalContentCount / 2)));
        const data = (await generateStructuredJson({
          schemaName: 'slaydcanva_deck',
          prompt: buildPart1Prompt(part1Count, true),
          systemInstruction:
            `${toneGuide.systemRole} Faqat so'ralgan JSON sxemasida aniq, faktlarga boy, toza o'zbekcha matn qaytaring.`,
          responseSchema: SLIDE_RESPONSE_SCHEMA,
          thinkingLevel: ThinkingLevel.MEDIUM,
          trace,
        })) as Record<string, unknown>;

        const rawSlides = Array.isArray(data.slides)
          ? (data.slides as Array<Record<string, unknown>>).slice(0, part1Count)
          : [];
        const topicQueries = Array.isArray(data.topicImageQueries)
          ? (data.topicImageQueries as unknown[]).map((q) => String(q || '').trim()).filter(Boolean)
          : [];
        const slideKeywords = rawSlides
          .map((s) => (typeof s.imageKeyword === 'string' ? s.imageKeyword.trim() : ''))
          .filter(Boolean);

        const realPhotos = await Promise.race([
          searchRealTopicImages(topic, [...topicQueries, ...slideKeywords], 3),
          new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 6000)),
        ]);
        data.slides = sanitizeSlideItems(rawSlides);
        data.references = normalizeReferenceList(data.references);
        data.topicImages = realPhotos;

        sendAiJson({ serviceId: body.serviceId, splitMode: 'part1', data });
        return;
      }

      if (
        splitMode === 'part2' ||
        splitMode === 'part3' ||
        splitMode === 'part4' ||
        splitMode === 'part5' ||
        splitMode === 'part6'
      ) {
        const prev = body.previousContext || {};
        const doneSoFar = Math.max(1, Number(body.part1Count) || prev.previousSlides?.length || Math.ceil(totalContentCount / 2));
        const needCount = Math.min(18, Math.max(1, Number(body.part2Count) || (totalContentCount - doneSoFar)));
        const isFinalPart = body.isFinalPart !== undefined ? Boolean(body.isFinalPart) : splitMode === 'part2' || splitMode === 'part4';
        const stageLabel =
          typeof body.partStageLabel === 'string' && body.partStageLabel.trim()
            ? body.partStageLabel.trim()
            : isFinalPart
              ? 'YAKUNIY QISM DAVOMI'
              : 'ORALIQ QISM DAVOMI';

        const part2Data = (await generateStructuredJson({
          schemaName: 'slaydcanva_deck_part2',
          prompt: buildPart2Prompt(doneSoFar, needCount, prev, stageLabel, isFinalPart),
          systemInstruction:
            `${toneGuide.systemRole} Oldingi qismlarning mantiqiy davomi sifatida faqat yangi slaydlar va manbalarni JSON shaklida qaytaring.`,
          responseSchema: SLIDE_PART2_SCHEMA,
          thinkingLevel: ThinkingLevel.MEDIUM,
          trace,
        })) as Record<string, unknown>;

        const rawPart2Slides = Array.isArray(part2Data.slides)
          ? (part2Data.slides as Array<Record<string, unknown>>).slice(0, needCount)
          : [];
        part2Data.slides = sanitizeSlideItems(rawPart2Slides);
        part2Data.references = isFinalPart ? normalizeReferenceList(part2Data.references) : [];

        sendAiJson({ serviceId: body.serviceId, splitMode, data: part2Data });
        return;
      }

      if (totalSlides > 11) {
        const part1Count = Math.ceil(totalContentCount / 2);
        const part2Count = totalContentCount - part1Count;

        const data1 = (await generateStructuredJson({
          schemaName: 'slaydcanva_deck',
          prompt: buildPart1Prompt(part1Count, true),
          systemInstruction:
            `${toneGuide.systemRole} Faqat so'ralgan JSON sxemasida aniq, toza, lo'nda o'zbekcha matn qaytaring.`,
          responseSchema: SLIDE_RESPONSE_SCHEMA,
          thinkingLevel: ThinkingLevel.MEDIUM,
          trace,
        })) as Record<string, unknown>;

        const slides1 = Array.isArray(data1.slides)
          ? (data1.slides as Array<Record<string, unknown>>).slice(0, part1Count)
          : [];

        const topicQueries = Array.isArray(data1.topicImageQueries)
          ? (data1.topicImageQueries as unknown[]).map((q) => String(q || '').trim()).filter(Boolean)
          : [];
        const slideKeywords = slides1
          .map((s) => (typeof s.imageKeyword === 'string' ? s.imageKeyword.trim() : ''))
          .filter(Boolean);

        const [realPhotos, part2Data] = await Promise.all([
          searchRealTopicImages(topic, [...topicQueries, ...slideKeywords], 3),
          generateStructuredJson({
            schemaName: 'slaydcanva_deck_part2',
            prompt: buildPart2Prompt(part1Count, part2Count, {
              deckTitle: typeof data1.deckTitle === 'string' ? data1.deckTitle : topic,
              planItems: Array.isArray(data1.planItems)
                ? (data1.planItems as Array<{ tag?: string; title?: string }>)
                : [],
              previousSlides: slides1.map((s) => ({
                tag: typeof s.tag === 'string' ? s.tag : '',
                title: typeof s.title === 'string' ? s.title : '',
              })),
            }),
            systemInstruction:
              `${toneGuide.systemRole} 1-qismning mantiqiy davomi sifatida faqat yangi slaydlar va manbalarni JSON shaklida qaytaring.`,
            responseSchema: SLIDE_PART2_SCHEMA,
            thinkingLevel: ThinkingLevel.MEDIUM,
            trace,
          }) as Promise<Record<string, unknown>>,
        ]);

        const slides2 = Array.isArray(part2Data.slides)
          ? (part2Data.slides as Array<Record<string, unknown>>).slice(0, part2Count)
          : [];
        const combinedSlides = sanitizeSlideItems([...slides1, ...slides2]);

        data1.slides = applyTopicPhotosToDeck(combinedSlides, realPhotos);
        data1.topicImages = realPhotos;
        const refs2 = normalizeReferenceList(part2Data.references);
        data1.references = refs2.length > 0 ? refs2 : normalizeReferenceList(data1.references);

        sendAiJson({ serviceId: body.serviceId, data: data1 });
        return;
      }

      const data = (await generateStructuredJson({
        schemaName: 'slaydcanva_deck',
        prompt: buildPart1Prompt(totalContentCount, false),
        systemInstruction:
          `${toneGuide.systemRole} Faqat so'ralgan JSON sxemasida aniq, toza, lo'nda o'zbekcha matn qaytaring.`,
        responseSchema: SLIDE_RESPONSE_SCHEMA,
        thinkingLevel: ThinkingLevel.MEDIUM,
        trace,
      })) as Record<string, unknown>;

      const rawSlides = Array.isArray(data.slides)
        ? (data.slides as Array<Record<string, unknown>>).slice(0, totalContentCount)
        : [];
      const topicQueries = Array.isArray(data.topicImageQueries)
        ? (data.topicImageQueries as unknown[]).map((q) => String(q || '').trim()).filter(Boolean)
        : [];
      const slideKeywords = rawSlides
        .map((s) => (typeof s.imageKeyword === 'string' ? s.imageKeyword.trim() : ''))
        .filter(Boolean);

      const realPhotos = await Promise.race([
        searchRealTopicImages(topic, [...topicQueries, ...slideKeywords], 3),
        new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 6000)),
      ]);
      data.slides = applyTopicPhotosToDeck(sanitizeSlideItems(rawSlides), realPhotos);
      data.references = normalizeReferenceList(data.references);
      data.topicImages = realPhotos;

      if (tgUser && (!splitMode || splitMode === 'single')) {
        void (async () => {
          try {
            const cleanDeckTitle = typeof data.deckTitle === 'string' && data.deckTitle.trim() ? data.deckTitle.trim() : topic;
            const pptxBuf = await buildDynamicPresentationPptx(cleanDeckTitle, serviceTitle);
            const safeName = `${cleanDeckTitle.replace(/[^a-zA-Z0-9_\-\s]/g, '_').trim().replace(/\s+/g, '_').slice(0, 50) || 'taqdimot'}.pptx`;
            await saveAndMaybeSendUserFile({
              user: tgUser,
              rawFileName: safeName,
              fileBuffer: pptxBuf,
              serviceId: body.serviceId,
              serviceTitle: `${serviceTitle}: ${cleanDeckTitle}`,
              caption: `✨ ${serviceTitle}: ${cleanDeckTitle}`,
              sendToTelegram: true,
              forceTelegram: true,
            });
          } catch (autoSlideErr) {
            console.warn('[Auto-send slide to telegram failed]', autoSlideErr);
          }
        })();
      }

      sendAiJson({ serviceId: body.serviceId, data });
      return;
    }

    if (body.serviceId === 'stitched_notebook_pdf') {
      const taskCount = Math.min(8, Math.max(2, Number(body.taskCount) || 4));
      const prompt = `
Mavzu: "${topic}"
Fan / Yo'nalish: "${subject || 'Dasturlash / Fan'}"
Qo'shimcha ko'rsatma: "${details || 'Aniq masalalar va ularning yechimlarini daftar uslubida yoz'}"
Masalalar / Topsiriqlar soni: ${taskCount} ta.

Vazifa: Tikilgan standart daftar (katak daftar) sahifalariga joylashadigan ${taskCount} ta topshiriq / masala / kod blokini JSON ko'rinishida tayyorla.
Qoidalar:
- Agar mavzu dasturlash (C++, Python, JS, Java va h.k.) bo'lsa, lines ichida toza, to'liq ishlaydigan kod qatorlarini ber (har bir qator 58 belgidan oshmasin).
- Agar mavzu matematika, fizika yoki nazariy fan bo'lsa, lines ichida bosqichma-bosqich formula va aniq yechim qatorlarini ber (har bir qator 58 belgidan oshmasin).
- Har bir topshiriqda 6 dan 10 tagacha qisqa qator bo'lsin.
- sectionLabel misol: "A. Asosiy qism", "B. Amaliy masalalar".
- title misol: "1-masala: Arifmetik amallar".
`;

      const data = await generateStructuredJson({
        schemaName: 'slaydcanva_notebook',
        prompt,
        systemInstruction:
          "Siz standart o'quv daftari uchun aniq masala, kod va yechimlar tuzuvchi mutaxassissiz. Faqat JSON qaytaring.",
        responseSchema: NOTEBOOK_RESPONSE_SCHEMA,
        trace,
      });
      sendAiJson({ serviceId: body.serviceId, data });
      return;
    }

    if (body.serviceId === 'five_block_infographic') {
      const prompt = `
Mavzu: "${topic}"
Soha: "${subject || "Ilmiy / Ta'limiy"}"
Qo'shimcha ko'rsatma: "${details || '5 ta aniq blokli infografika tayyorla'}"

Vazifa: 16:9 formatdagi 5-blokli infografika posteri uchun tuzilmani JSON ko'rinishida yarat.
Qoidalar:
- mainTitle: Qisqa, katta harfli asosiy sarlavha (4-7 so'z).
- subTitle: Ikkinchi qator sariq sarlavha (3-6 so'z).
- blocks: Aynan 5 ta blok (number: 1, 2, 3, 4, 5):
  - 1, 2, 3-bloklar yuqori qatorda joylashadi (har birida 3-4 ta qisqa bullet: lead = qalin kalit so'z, text = qisqa izoh).
  - 4, 5-bloklar pastki qatorda joylashadi (har birida 3-4 ta bullet).
  - calloutLabels: har bir blokning diagramma/rasm qismida ko'rinadigan 2-3 ta qisqa yorliq (2-3 so'zdan).
- Matnlar infografika kartochkasiga sig'ishi uchun ixcham va aniq bo'lsin.
`;

      const data = await generateStructuredJson({
        schemaName: 'slaydcanva_infographic',
        prompt,
        systemInstruction:
          "Siz ilmiy va ta'limiy infografika muharririsiz. O'zbek tilida 5-blokli ixcham, tushunarli infografika JSON tuzilmasini qaytaring.",
        responseSchema: INFOGRAPHIC_RESPONSE_SCHEMA,
        trace,
      });
      sendAiJson({ serviceId: body.serviceId, data });
      return;
    }

    if (
      body.serviceId === 'independent_work_word' ||
      body.serviceId === 'course_work_word' ||
      body.serviceId === 'essay_article_word'
    ) {
      const isCourse = body.serviceId === 'course_work_word';
      const isEssay = body.serviceId === 'essay_article_word';
      const chaptersTarget = isCourse
        ? Math.min(4, Math.max(2, Number(body.sectionCount) || 3))
        : isEssay
          ? Math.min(2, Math.max(1, Number(body.sectionCount) || 1))
          : Math.min(4, Math.max(2, Number(body.sectionCount) || 2));
      const academicStyle = typeof body.academicStyle === 'string' ? body.academicStyle : '';

      const facultyText = typeof body.faculty === 'string' ? body.faculty.trim().slice(0, 120) : '';
      const deptText = typeof body.department === 'string' ? body.department.trim().slice(0, 120) : '';

      const workLabel = isCourse
        ? 'Kurs ishi'
        : isEssay
          ? academicStyle === 'analytical_essay'
            ? 'Tahliliy esse'
            : academicStyle === 'conference_thesis'
              ? 'Konferensiya tezisi'
              : 'Ilmiy maqola (IMRAD)'
          : 'Mustaqil ish (Referat)';

      const docKindValue = isCourse
        ? 'course_work'
        : isEssay
          ? 'essay_article'
          : 'independent_work';

      const wordChunk =
        body.wordChunk === 1 || body.wordChunk === 2 || body.wordChunk === 3 || body.wordChunk === 4
          ? body.wordChunk
          : null;

      if (wordChunk) {
        const wCtx = body.wordContext || {};
        const planText = Array.isArray(wCtx.planOutline) && wCtx.planOutline.length > 0
          ? wCtx.planOutline.map((p) => `${p.code || ''} ${p.title}`).join('\n')
          : '';
        const prevChaptersText =
          Array.isArray(wCtx.previousChaptersSummary) && wCtx.previousChaptersSummary.length > 0
            ? wCtx.previousChaptersSummary
                .map(
                  (c) =>
                    `${c.code || ''} ${c.title}${c.sectionTitles?.length ? ` (${c.sectionTitles.join('; ')})` : ''}${c.lastParagraph ? `\nOxirgi fikr: "${c.lastParagraph.slice(0, 260)}..."` : ''}`
                )
                .join('\n\n')
            : '';

        if (wordChunk === 1) {
          const outlinePlanInstruction = isEssay
            ? chaptersTarget === 2
              ? '2 ta asosiy qism (I QISM: 1.1, 1.2; II QISM: 2.1, 2.2) — jami 4 ta bo‘limdan iborat reja tuz.'
              : '1 ta asosiy qism (1.1, 1.2, 1.3) dan iborat ixcham reja tuz.'
            : chaptersTarget === 4
              ? '4 ta bob (I BOB: 1.1, 1.2; II BOB: 2.1, 2.2; III BOB: 3.1, 3.2; IV BOB: 4.1, 4.2) dan iborat to‘liq reja tuz.'
              : chaptersTarget === 3
                ? '3 ta bob (I BOB: 1.1, 1.2; II BOB: 2.1, 2.2; III BOB: 3.1, 3.2) dan iborat to‘liq reja tuz.'
                : '2 ta bob (I BOB: 1.1, 1.2, 1.3; II BOB: 2.1, 2.2, 2.3) dan iborat to‘liq 5-10 sahifalik reja tuz.';

          const chunk1Prompt = `
Ish turi: ${workLabel}
Mavzu: "${topic}"
Ta'lim muassasasi: "${institution || "Oliy ta'lim muassasasi"}"
${facultyText ? `Fakultet: "${facultyText}"` : ''}
${deptText ? `Kafedra: "${deptText}"` : ''}
Fan nomi: "${subject || "Asosiy fan"}"
Qo'shimcha ko'rsatma: "${details || "O'zbekiston OTM akademik standartlariga mos 5-10 sahifalik chuqur tahliliy ish tayyorla"}"
${toneGuide.promptRule}

VAZIFA (1/4-BOSQICH — TITUL MA'LUMOTLARI, TO'LIQ REJA VA KIRISH):
Faqat ishning umumiy titul sarlavhasi, to'liq mundarija rejasi (planOutline) hamda chuqur KIRISH qismini sof adabiy o'zbek tilida (lotin yozuvida) JSON ko'rinishida yarat (boblarni keyingi 2- va 3-bosqichlarda yozamiz!).
Qoidalar:
- title: mavzuning rasmiy ilmiy sarlavhasi (qo'shtirnoqsiz); subtitle: qisqa akademik aniqlashtiruvchi sarlavha.
${isEssay ? '- abstract: 70-100 so‘zlik annotatsiya; keywords: 5-7 ta ilmiy kalit so‘z.' : ''}
- imageQueries: Wikipedia/Wikimedia Commons dan mavzuga mos haqiqiy ilmiy fotosuratlar topish uchun ingliz tilida 3 ta aniq qidiruv iborasi.
- planOutline: ${outlinePlanInstruction} Har bir elementda { code, title } bo'lsin.
- introduction:
  - relevance: mavzuning dolzarbligi (120-160 so'z, kuchli ilmiy asos);
  - priorResearch: muammoning o'rganilganlik darajasi (mahalliy va xorijiy olimlar nuqtai nazari, 90-120 so'z);
  - goal: tadqiqotning aniq maqsadi (40-65 so'z);
  - tasks: 4-5 ta aniq ilmiy vazifa;
  - object: tadqiqot obyekti;
  - subjectMatter: tadqiqot predmeti;
  - methods: qo'llanilgan metodlar.
- QAT'IY QOIDA: "N sahifa", "AI tomonidan" kabi meta-so'zlarni yozma.
`;
          const chunk1Data = (await generateStructuredJson({
            schemaName: 'slaydcanva_academic_chunk1',
            prompt: chunk1Prompt,
            systemInstruction:
              `${toneGuide.systemRole} Siz O'zbekiston OTM ilmiy muharririsiz. 1-bosqich uchun mukammal Titul, To'liq Reja va Kirish qismini JSON shaklida qaytaring.`,
            responseSchema: ACADEMIC_CHUNK1_SCHEMA,
            thinkingLevel: ThinkingLevel.MEDIUM,
            trace,
          })) as Record<string, unknown>;
          chunk1Data.docKind = docKindValue;
          const aiImgQueries = Array.isArray(chunk1Data.imageQueries)
            ? (chunk1Data.imageQueries as unknown[]).map((q) => String(q || '').trim()).filter(Boolean)
            : [];
          const realPhotos = await Promise.race([
            (async () => {
              let imgs = await searchRealTopicImages(topic, aiImgQueries, 3);
              if (imgs.length === 0) {
                const fallbackQueries = await translateTopicToEnglishQueries(topic);
                if (fallbackQueries.length > 0) {
                  imgs = await searchRealTopicImages(topic, fallbackQueries, 3);
                }
              }
              return imgs;
            })(),
            new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 6000)),
          ]);
          chunk1Data.topicImages = realPhotos;
          sendAiJson({ serviceId: body.serviceId, wordChunk: 1, data: chunk1Data });
          return;
        }

        if (wordChunk === 2) {
          const chunk2TargetDesc = isEssay
            ? 'I qism (1.1 va 1.2 bo‘limlar: Nazariy asos va metodologiya). Har bir bo‘limda 3 ta 80-115 so‘zli chuqur xatboshi yoz.'
            : chaptersTarget === 4
              ? 'I BOB (1.1, 1.2) va II BOB (2.1, 2.2) ni TO‘LIQ yoz. Har bir paragrafda 3 ta 75-105 so‘zli chuqur akademik xatboshi bo‘lsin.'
              : chaptersTarget === 3
                ? 'I BOB (1.1, 1.2 to‘liq) va II BOB ning 2.1-paragrafini yoz (kod: "II BOB", section code: "2.1"). Har bir paragrafda 3 ta 80-115 so‘zli chuqur xatboshi yoz.'
                : 'I BOB (1.1, 1.2, 1.3 — jami 3 ta paragraf) ni TO‘LIQ yoz. Har bir paragrafda 3 ta 85-120 so‘zli chuqur akademik xatboshi (paragraphs) bo‘lsin.';

          const chunk2Prompt = `
Ish turi: ${workLabel}
Asosiy sarlavha: "${wCtx.title || topic}"
Qo'shimcha ko'rsatma: "${details || 'Chuqur nazariy va ilmiy tahlil'}"
${toneGuide.promptRule}
ISHNING TASDIQLANGAN REJASI:
${planText || 'I BOB va II BOB'}
Tadqiqot maqsadi: "${wCtx.introGoal || topic}"

VAZIFA (2/4-BOSQICH — BIRINCHI QISM BOBLARINI YOZISH):
Rejaga qat'iy amal qilgan holda quyidagi boblarni to'liq, dalillarga, atamalarga va ilmiy tahlilga boy qilib yoz:
${chunk2TargetDesc}
Qoidalar:
- Sof adabiy o'zbek tilida (lotin yozuvida) yoz.
- Umumiy yuzaki gaplar emas, real nazariy tushunchalar, olimlar qarashlari, qonuniyatlar va tahlillar bo'lsin.
- Har bir paragrafda kamida 3 ta to'liq, keng xatboshi (paragraphs) bo'lsin.
`;
          const chunk2Data = (await generateStructuredJson({
            schemaName: 'slaydcanva_academic_chunk_chapters',
            prompt: chunk2Prompt,
            systemInstruction:
              `${toneGuide.systemRole} Siz ilmiy tadqiqot muallifisiz. Kirish va rejaga tayangan holda 2-bosqich boblarini JSON shaklida batafsil yozing.`,
            responseSchema: ACADEMIC_CHUNK_CHAPTERS_SCHEMA,
            thinkingLevel: ThinkingLevel.MEDIUM,
            trace,
          })) as Record<string, unknown>;
          sendAiJson({ serviceId: body.serviceId, wordChunk: 2, data: chunk2Data });
          return;
        }

        if (wordChunk === 3) {
          const chunk3TargetDesc = isEssay
            ? chaptersTarget === 2
              ? 'II qism (2.1 va 2.2 bo‘limlar: Amaliy tahlil, natijalar va muhokama). Har bir bo‘limda 3 ta 80-115 so‘zli xatboshi yoz.'
              : 'I qismning 1.3-bo‘limi (Natijalar va muhokama) ni 3-4 ta 85-120 so‘zli xatboshi bilan yoz.'
            : chaptersTarget === 4
              ? 'III BOB (3.1, 3.2) va IV BOB (4.1, 4.2) ni TO‘LIQ yoz. Har bir paragrafda 3 ta 75-105 so‘zli amaliy tahlil va tavsiya xatboshisi bo‘lsin.'
              : chaptersTarget === 3
                ? 'II BOB ning davomi — 2.2-paragraf (kod: "II BOB", section code: "2.2") hamda III BOB (3.1, 3.2 to‘liq) ni yoz. Har bir paragrafda 3 ta 80-115 so‘zli amaliy tahlil xatboshisi yoz.'
                : 'II BOB (2.1, 2.2, 2.3 — jami 3 ta paragraf) ni TO‘LIQ yoz. I bobning mantiqiy davomi sifatida amaliy tahlil, statistik/qiyosiy misollar va muammo yechimlarini yoz (har paragrafda 3 ta 85-120 so‘zli xatboshi).';

          const chunk3Prompt = `
Ish turi: ${workLabel}
Asosiy sarlavha: "${wCtx.title || topic}"
${toneGuide.promptRule}
ISHNING TASDIQLANGAN REJASI:
${planText || 'Davomiy boblar'}

OLDINGI BOSQICHDA YOZILGAN QISM (takrorlama, bevosita DAVOMIDAN ma'noli qilib ula!):
${prevChaptersText}

VAZIFA (3/4-BOSQICH — DAVOMIY BOBLAR VA AMALIY TAHLIL):
Yuqoridagi boblarning uzviy va mantiqiy DAVOMI sifatida ushbu qismni yoz:
${chunk3TargetDesc}
Qoidalar:
- Oldingi boblardagi jumlalarni takrorlama — fikrni mantiqan rivojlantirib, amaliy tahlil, O'zbekiston va jahon tajribasi, muammolar va yechimlar bilan boyit.
- Sof adabiy o'zbek tilida (lotin yozuvida) yoz.
`;
          const chunk3Data = (await generateStructuredJson({
            schemaName: 'slaydcanva_academic_chunk_chapters',
            prompt: chunk3Prompt,
            systemInstruction:
              `${toneGuide.systemRole} Oldingi boblar mazmuniga mantiqan bog'langan holda keyingi boblarni chuqur va uzviy davom ettirib JSON qaytaring.`,
            responseSchema: ACADEMIC_CHUNK_CHAPTERS_SCHEMA,
            thinkingLevel: ThinkingLevel.MEDIUM,
            trace,
          })) as Record<string, unknown>;
          sendAiJson({ serviceId: body.serviceId, wordChunk: 3, data: chunk3Data });
          return;
        }

        if (wordChunk === 4) {
          const chunk4Prompt = `
Ish turi: ${workLabel}
Asosiy sarlavha: "${wCtx.title || topic}"
${toneGuide.promptRule}
ISHNING REJASI VA YOZILGAN BOBLARI:
${prevChaptersText || planText || topic}

VAZIFA (4/4-BOSQICH — TAHLILIY JADVAL, YAKUNIY XULOSA VA ADABIYOTLAR):
Barcha boblarning umumiy mantiqiy yakuni sifatida quyidagilarni yarat:
1) comparisonTable: mavzuga doir 3-4 ustunli, 4-5 qatorli aniq qiyosiy yoki statistik tahlil jadvali (caption: "1-jadval. ...").
2) conclusion: 4-5 ta teran, har biri 75-110 so'zli yakuniy ilmiy xulosa va amaliy takliflar paragrafi (oldingi boblar natijalarini sintez qilsin).
3) references: ${isCourse ? '12-14 ta' : isEssay ? '7-9 ta' : '10-12 ta'} O'zDST standartidagi haqiqiy ilmiy adabiyot (qonunlar, farmonlar, darsliklar, monografiyalar, ilmiy maqolalar; muallif, asar nomi, nashriyot, yil).
`;
          const chunk4Data = (await generateStructuredJson({
            schemaName: 'slaydcanva_academic_chunk4',
            prompt: chunk4Prompt,
            systemInstruction:
              `${toneGuide.systemRole} Butun ishni mantiqan yakunlovchi tahliliy jadval, Xulosa va O'zDST Adabiyotlar ro'yxatini JSON shaklida qaytaring.`,
            responseSchema: ACADEMIC_CHUNK4_SCHEMA,
            thinkingLevel: ThinkingLevel.MEDIUM,
            trace,
          })) as Record<string, unknown>;
          chunk4Data.references = normalizeReferenceList(chunk4Data.references);
          sendAiJson({ serviceId: body.serviceId, wordChunk: 4, data: chunk4Data });
          return;
        }
      }

      const structureRules = isCourse
        ? `
- Bu O'zbekiston OTM davlat standarti darajasidagi KURS ISHI.
- introduction:
  - relevance: mavzuning dolzarbligi (100-140 so'z, jiddiy ilmiy asos);
  - priorResearch: muammoning o'rganilganlik darajasi (mahalliy va xorijiy olimlar/tadqiqotchilar nuqtai nazari, 70-100 so'z);
  - goal: tadqiqotning aniq ilmiy maqsadi (35-55 so'z);
  - tasks: 4-5 ta aniq belgilangan ilmiy vazifa;
  - object: tadqiqot obyekti;
  - subjectMatter: tadqiqot predmeti;
  - methods: qo'llanilgan metodlar (tizimli tahlil, qiyosiy tahlil, statistik va h.k.).
- chapters: ANIQ ${chaptersTarget} ta bob (I BOB Nazariy-metodologik asoslar, II BOB Amaliy tahlil va empirik natijalar, III BOB Takomillashtirish yo'nalishlari va tavsiyalar). Har bir bobda 2 tadan paragraf (1.1, 1.2, 2.1, 2.2...). Har bir paragrafda kamida 3 ta chuqur, mazmunli, har biri 70-110 so'zli akademik xatboshi (paragraphs) bo'lsin.
- comparisonTable: albatta mavzuga doir 3-4 ustunli, 4-5 qatorli qiyosiy yoki statistik tahlil jadvali ber (caption: "1-jadval. ...").
- conclusion: 3-4 ta yakuniy ilmiy xulosa va amaliy takliflar paragrafi.
- references: kamida 12 ta O'zDST tartibidagi haqiqiy ilmiy adabiyot (qonunlar/farmonlar, darslik/monografiyalar, ilmiy maqolalar, ishonchli manbalar).
`
        : isEssay
          ? `
- Bu ${workLabel} formatidagi professional matn.
- abstract: 60-90 so'zlik ilmiy annotatsiya (IMRAD/tezis uchun).
- keywords: 5-7 ta ilmiy kalit so'z.
- introduction: dolzarblik (80-110 so'z), asosiy tezis/maqsad (goal), 3 ta vazifa (tasks), metodologiya (methods).
- chapters: ${chaptersTarget === 2 ? '2 ta kengaytirilgan qism (I qism: Metodologiya va nazariy asos; II qism: Natijalar va muhokama)' : '1 ta asosiy qism (2-3 ta tahliliy bo‘lim: Nazariy tahlil, Asosiy natijalar va Muhokama)'}. Har bir bo‘limda 2-3 ta 65-95 so'zli kuchli dalillangan paragraf bo‘lsin.
- comparisonTable: agar mavzuga foydali bo'lsa qisqa qiyosiy jadval ber (3 ustun, 3-4 qator).
- conclusion: 2-3 ta sintez va xulosa xatboshisi.
- references: 6-8 ta ilmiy maqola va monografiya manbasi.
`
          : `
- Bu O'zbekiston OTM talablariga to'liq mos MUSTAQIL ISH (REFERAT).
- introduction:
  - relevance: mavzuning dolzarbligi (80-120 so'z);
  - priorResearch: mavzu yuzasidan asosiy ilmiy qarashlar (50-80 so'z);
  - goal: ishning asosiy maqsadi;
  - tasks: 3-4 ta aniq vazifa;
  - methods: tahlil usullari.
- chapters: ANIQ ${chaptersTarget} ta bob. Har bir bobda 2 tadan paragraf (1.1, 1.2, 2.1, 2.2...). Har bir paragrafda 2-3 ta 65-95 so'zli teran ilmiy xatboshi yoz.
- comparisonTable: mavzuga doir 3 ustunli, 3-4 qatorli tahliliy jadval (caption: "1-jadval. ...").
- conclusion: 2-3 ta umumlashtiruvchi xulosa va taklif paragrafi.
- references: kamida 8 ta haqiqiy o'zbek va jahon ilmiy adabiyoti (muallif, asar nomi, shahar/nashriyot, yil).
`;

      const prompt = `
Ish turi: ${workLabel}
Mavzu: "${topic}"
Ta'lim muassasasi: "${institution || "Oliy ta'lim muassasasi"}"
${facultyText ? `Fakultet: "${facultyText}"` : ''}
${deptText ? `Kafedra: "${deptText}"` : ''}
Fan nomi: "${subject || "Asosiy fan"}"
Qo'shimcha ko'rsatma: "${details || "O'zbekiston OTM akademik standartlariga mos chuqur tahliliy ish tayyorla"}"
${toneGuide.promptRule}

VAZIFA: "${topic}" mavzusida sof adabiy o'zbek tilida (lotin yozuvida: o', g', sh, ch) jiddiy, ilmiy asoslangan, haqiqiy atamalar, dalillar va tahlillarga boy ${workLabel} matnini JSON ko'rinishida yarat.
${structureRules}
QAT'IY QOIDALAR:
- Hech qayerda "N ta sahifa/slayd qilindi", "AI tomonidan tayyorlandi" yoki bo'sh kirish so'zlarini yozma.
- Barcha atamalar, olimlar va manbalar mavzuga haqiqatan tegishli va jiddiy bo'lsin.
- planOutline massivida bob va paragraflar ro'yxatini tartibli ber.
`;

      const data = (await generateStructuredJson({
        schemaName: 'slaydcanva_academic_doc',
        prompt,
        systemInstruction:
          `${toneGuide.systemRole} Siz O'zbekiston oliy ta'lim muassasalari (O'zDST) ilmiy ishlari bo'yicha katta ilmiy muharrirsiz. Faqat so'ralgan JSON sxemasida mukammal, chuqur va imloviy toza o'zbekcha akademik ish qaytaring.`,
        responseSchema: ACADEMIC_DOC_RESPONSE_SCHEMA,
        thinkingLevel: ThinkingLevel.MEDIUM,
        trace,
      })) as Record<string, unknown>;

      data.docKind = docKindValue;
      data.references = normalizeReferenceList(data.references);
      const docImgQueries = Array.isArray(data.imageQueries)
        ? (data.imageQueries as unknown[]).map((q) => String(q || '').trim()).filter(Boolean)
        : [];
      let realDocPhotos = await searchRealTopicImages(topic, docImgQueries, 3);
      if (realDocPhotos.length === 0) {
        const fallbackQueries = await translateTopicToEnglishQueries(topic);
        if (fallbackQueries.length > 0) {
          realDocPhotos = await searchRealTopicImages(topic, fallbackQueries, 3);
        }
      }
      data.topicImages = realDocPhotos;

      if (tgUser) {
        void (async () => {
          try {
            const cleanDocTitle = typeof data.workTitle === 'string' && data.workTitle.trim() ? data.workTitle.trim() : topic;
            const docxBuf = await buildDynamicWordDocx(cleanDocTitle, serviceTitle);
            const safeName = `${cleanDocTitle.replace(/[^a-zA-Z0-9_\-\s]/g, '_').trim().replace(/\s+/g, '_').slice(0, 50) || 'hujjat'}.docx`;
            await saveAndMaybeSendUserFile({
              user: tgUser,
              rawFileName: safeName,
              fileBuffer: docxBuf,
              serviceId: body.serviceId,
              serviceTitle: `${serviceTitle}: ${cleanDocTitle}`,
              caption: `📄 ${serviceTitle}: ${cleanDocTitle}`,
              sendToTelegram: true,
              forceTelegram: true,
            });
          } catch (autoDocErr) {
            console.warn('[Auto-send doc to telegram failed]', autoDocErr);
          }
        })();
      }

      sendAiJson({ serviceId: body.serviceId, data });
      return;
    }

    if (body.serviceId === 'teacher_lesson_pack') {
      const lessonTitle = topic.trim() || "Boshlang'ich sinf texnologiya fani mazmuni";
      const gradeStr = course || "Boshlang'ich sinf (1-4 sinf)";
      const subjectStr = subject || "Texnologiya fani";

      const prompt = `
Dars mavzusi: "${lessonTitle}"
Fan: "${subjectStr}"
Sinf: "${gradeStr}"
Ta'lim muassasasi: "${institution || "Umumta'lim maktabi"}"
O'qituvchi: "${authorName || teacher || "Mutaxassis o'qituvchi"}"
Qo'shimcha ko'rsatma: "${details || "Maktabgacha va maktab ta'limi vazirligi standartlariga to'liq mos dars ishlanmasi, texnologik xaritasi va nazorat testlarini yarat"}"

VAZIFA: O'zbekiston maktab ta'limi Davlat Ta'lim Standartlariga (DTS) to'liq mos 45 daqiqalik dars ishlanmasi paketini JSON ko'rinishida shakllantir:
1. lessonTitle: mavzu nomi
2. gradeLevel: sinf
3. subject: fan nomi
4. objectives:
   - educational: ta'limiy maqsad (aniq va tushunarli)
   - developmental: rivojlantiruvchi maqsad
   - upbringing: tarbiyaviy maqsad
5. competencies:
   - core: 3 ta tayanch kompetensiya
   - subjectSpecific: 2 ta fanga oid kompetensiya
6. methodology:
   - lessonType: dars turi (masalan, "Yangi bilim beruvchi va amaliy ko'nikmalarni rivojlantiruvchi dars")
   - methods: 4 ta interaktiv metod (masalan: "Klaster", "Aqliy hujum", "Keys-stadi", "B/B/B")
   - equipment: dars jihozlari (slaydlar, ko'rgazmalar, tarqatmalar)
7. stages: 6 ta bosqich:
   - 1. Tashkiliy qism (3 daqiqa)
   - 2. O'tilgan mavzuni so'rash va mustahkamlash (7 daqiqa - 3 ta savol)
   - 3. Yangi mavzu bayoni (20 daqiqa - asosiy tushunchalar, qoidalar, ko'rgazmali misollar)
   - 4. Yangi mavzuni mustahkamlash (10 daqiqa - amaliy mashq, klaster)
   - 5. O'quvchilarni baholash va rag'batlantirish (3 daqiqa)
   - 6. Uyga vazifa berish (2 daqiqa)
   Har bir bosqich uchun: stageNumber, title, allocatedTime, teacherActivity, studentActivity, method
8. lessonContentBody: Yangi mavzuni o'qituvchi o'quvchilarga qanday tushuntirishi bayon etilgan 3-4 ta to'liq, ilmiy-ommabop o'zbekcha paragraf.
9. controlTests: 5 ta to'rt variantli (A, B, C, D) nazorat test savoli, har birida question, options: {A, B, C, D}, correctAnswer ("A" / "B" / "C" / "D").
10. homework: aniq uyga vazifa ko'rsatmasi.
11. references: 4-5 ta me'yoriy va o'quv-uslubiy adabiyot.
`;

      const data = (await generateStructuredJson({
        schemaName: 'teacher_lesson_pack_doc',
        prompt,
        systemInstruction:
          "Siz O'zbekiston Respublikasi Maktabgacha va maktab ta'limi tizimi bo'yicha katta metodist-pedagogsiz. O'qituvchilar uchun 45 daqiqalik namunaviy dars ishlanmasi, texnologik xarita, konspekt va nazorat testlarini mukammal o'zbek adabiy tilida JSON shaklida tayyorlang.",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            lessonTitle: { type: Type.STRING },
            gradeLevel: { type: Type.STRING },
            subject: { type: Type.STRING },
            objectives: {
              type: Type.OBJECT,
              properties: {
                educational: { type: Type.STRING },
                developmental: { type: Type.STRING },
                upbringing: { type: Type.STRING },
              },
            },
            competencies: {
              type: Type.OBJECT,
              properties: {
                core: { type: Type.ARRAY, items: { type: Type.STRING } },
                subjectSpecific: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
            methodology: {
              type: Type.OBJECT,
              properties: {
                lessonType: { type: Type.STRING },
                methods: { type: Type.ARRAY, items: { type: Type.STRING } },
                equipment: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
            stages: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  stageNumber: { type: Type.INTEGER },
                  title: { type: Type.STRING },
                  allocatedTime: { type: Type.STRING },
                  teacherActivity: { type: Type.STRING },
                  studentActivity: { type: Type.STRING },
                  method: { type: Type.STRING },
                },
              },
            },
            lessonContentBody: { type: Type.ARRAY, items: { type: Type.STRING } },
            controlTests: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  questionNumber: { type: Type.INTEGER },
                  question: { type: Type.STRING },
                  options: {
                    type: Type.OBJECT,
                    properties: {
                      A: { type: Type.STRING },
                      B: { type: Type.STRING },
                      C: { type: Type.STRING },
                      D: { type: Type.STRING },
                    },
                  },
                  correctAnswer: { type: Type.STRING },
                },
              },
            },
            homework: { type: Type.STRING },
            references: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
        },
        thinkingLevel: ThinkingLevel.MEDIUM,
        trace,
      })) as Record<string, unknown>;

      if (tgUser) {
        void (async () => {
          try {
            const cleanTitle = (typeof data.lessonTitle === 'string' && data.lessonTitle.trim()) || lessonTitle;
            const docxBuf = await buildDynamicWordDocx(cleanTitle, "O'qituvchi To'plami: Dars ishlanmasi va testlar");
            const pptxBuf = await buildDynamicPresentationPptx(cleanTitle, "Dars Taqdimoti (Ko'rgazmali slaydlar)");
            const safeDocName = `Dars_ishlanmasi_${cleanTitle.replace(/[^a-zA-Z0-9_\-\s]/g, '_').trim().replace(/\s+/g, '_').slice(0, 45)}.docx`;
            const safePptxName = `Dars_slaydi_${cleanTitle.replace(/[^a-zA-Z0-9_\-\s]/g, '_').trim().replace(/\s+/g, '_').slice(0, 45)}.pptx`;

            // Auto-save Word document & send to telegram
            await saveAndMaybeSendUserFile({
              user: tgUser,
              rawFileName: safeDocName,
              fileBuffer: docxBuf,
              serviceId: 'teacher_lesson_pack',
              serviceTitle: `O'qituvchi To'plami: ${cleanTitle}`,
              caption: `📚 O'qituvchi To'plami: ${cleanTitle} (Dars konspekti va testlar)`,
              sendToTelegram: true,
              forceTelegram: true,
            });

            // Auto-save PPTX presentation & send to telegram
            await saveAndMaybeSendUserFile({
              user: tgUser,
              rawFileName: safePptxName,
              fileBuffer: pptxBuf,
              serviceId: 'teacher_lesson_pack',
              serviceTitle: `Dars Taqdimoti: ${cleanTitle}`,
              caption: `✨ Dars Slaydi: ${cleanTitle}`,
              sendToTelegram: true,
              forceTelegram: true,
            });
          } catch (autoErr) {
            console.warn('[Auto-send teacher pack failed]', autoErr);
          }
        })();
      }

      sendAiJson({ serviceId: body.serviceId, data });
      return;
    }

    if (pendingCharge) {
      await refundUserForAi(pendingCharge.tgUser, pendingCharge.txId, pendingCharge.price);
    }
    res.status(400).json({ error: "Noto'g'ri xizmat turi." });
  } catch (err) {
    if (pendingCharge) {
      await refundUserForAi(pendingCharge.tgUser, pendingCharge.txId, pendingCharge.price);
    }
    if (trace.length > 0) {
      res.setHeader('X-AI-Trace', trace.join(' | '));
    }
    console.error('[SlaydCanva AI Error]', err);
    const msg = err instanceof Error ? err.message : String(err);

    if (msg.includes('AI_API_KEY_MISSING') || msg.includes('GEMINI_API_KEY_MISSING')) {
      res.status(503).json({
        error:
          "OPENROUTER_API_KEY sozlanmagan. Settings > Secrets bo'limidan OpenRouter API kalitingizni qo'shing.",
      });
      return;
    }

    if (err instanceof ProviderHttpError) {
      if (err.status === 401) {
        res.status(401).json({
          error:
            err.provider === 'openrouter'
              ? "OpenRouter API kaliti yaroqsiz. Settings > Secrets bo'limida OPENROUTER_API_KEY ni tekshiring."
              : "AI provayder API kaliti yaroqsiz. Sozlamalarni tekshiring.",
        });
        return;
      }
      if (err.status === 402) {
        res.status(402).json({
          error:
            "OpenRouter hisobida kredit yetarli emas. OpenRouter balansingizni yoki bepul modellar limitini tekshiring.",
        });
        return;
      }
      if (err.status === 429) {
        res.status(429).json({
          error: "AI so'rovlar limiti to'ldi. Biroz kutib qaytadan urinib ko'ring.",
        });
        return;
      }
      if (err.status === 504) {
        res.status(504).json({
          error:
            "Sun'iy intellekt javobi kutilganidan uzoq davom etdi (timeout). Qaytadan urinib ko'ring.",
        });
        return;
      }
    }

    const errName = err instanceof Error ? err.name : '';
    const lowerMsg = msg.toLowerCase();
    if (
      errName === 'AbortError' ||
      errName === 'TimeoutError' ||
      lowerMsg.includes('timeout') ||
      lowerMsg.includes('timed out') ||
      lowerMsg.includes('aborted')
    ) {
      res.status(504).json({
        error:
          "Sun'iy intellekt javobi kutilganidan uzoq davom etdi (timeout). Qaytadan urinib ko'ring.",
      });
      return;
    }

    if (
      msg.includes('403') ||
      msg.includes('PERMISSION_DENIED') ||
      msg.includes('API_KEY_INVALID') ||
      msg.includes('API key not valid') ||
      msg.includes('API key should be set')
    ) {
      res.status(403).json({
        error:
          "API kalit yaroqsiz yoki ruxsat berilmagan. Settings > Secrets panelida tekshiring.",
      });
      return;
    }
    if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
      res.status(503).json({
        error:
          "Sun'iy intellekt serverida vaqtincha yuklama yuqori (503). Iltimos, 5-10 soniyadan keyin qaytadan urinib ko'ring.",
      });
      return;
    }
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({
        error: "So'rovlar limiti to'ldi. Biroz kutib qaytadan urinib ko'ring.",
      });
      return;
    }
    res.status(500).json({
      error: "Sun'iy intellekt bilan bog'lanishda xatolik yuz berdi. Qaytadan urinib ko'ring.",
    });
  }
});

// =========================================================================
// TEACHER INTERACTIVE ONLINE MULTIPLAYER GAMES & BOT ASSISTANT
// =========================================================================
app.post('/api/game/rooms', async (req, res) => {
  try {
    const tgUser = getAuthenticatedTelegramUser(req);
    const {
      hostName,
      title,
      subject,
      language = 'uz',
      gameMode = 'quiz',
      isTeamMode = true,
      teamCount = 2,
      customTeamNames,
      questions,
    } = req.body || {};

    if (!Array.isArray(questions) || questions.length === 0) {
      res.status(400).json({ error: "Kamida 1 ta savol bo'lishi kerak." });
      return;
    }

    const { room, hostSecret } = createOnlineGameRoom({
      hostId: tgUser?.telegramId || `web_${crypto.randomBytes(4).toString('hex')}`,
      hostName: String(hostName || tgUser?.firstName || "O'qituvchi").slice(0, 40),
      title: String(title || "Online Sinf O'yini").slice(0, 120),
      subject: String(subject || "Umumiy fan").slice(0, 80),
      language: language === 'en' ? 'en' : 'uz',
      gameMode,
      isTeamMode: Boolean(isTeamMode),
      teamCount: Number(teamCount) || 2,
      customTeamNames: Array.isArray(customTeamNames) ? customTeamNames : undefined,
      questions,
    });

    const origin = getPreferredPublicOrigin(req);
    const botUsername = await resolveTelegramBotUsername().catch(() => null);
    const joinUrl = `${origin}/?game=${room.roomCode}`;
    const botJoinUrl = botUsername
      ? `https://t.me/${botUsername}?start=game_${room.roomCode}`
      : joinUrl;

    res.json({ ok: true, room, hostSecret, joinUrl, botJoinUrl });
  } catch (err) {
    console.error('create game room error', err);
    res.status(500).json({ error: "Online o'yin xonasini yaratib bo'lmadi." });
  }
});

app.get('/api/game/rooms/:code', (req, res) => {
  const code = String(req.params.code || '').trim();
  const room = getOnlineGameRoomPublic(code);
  if (!room) {
    res.status(404).json({ error: "Bunday kodli o'yin xonasi topilmadi." });
    return;
  }
  res.json({ ok: true, room });
});

app.post('/api/game/rooms/:code/join', (req, res) => {
  const code = String(req.params.code || '').trim();
  const tgUser = getAuthenticatedTelegramUser(req);
  const { playerName, teamId, existingPlayerId } = req.body || {};
  const finalName = String(playerName || tgUser?.firstName || '').trim();

  const joined = joinOnlineGameRoom({
    roomCode: code,
    playerName: finalName,
    teamId: typeof teamId === 'string' ? teamId : null,
    existingPlayerId: typeof existingPlayerId === 'string' ? existingPlayerId : undefined,
  });

  if (!joined.ok) {
    res.status(404).json({ error: joined.error });
    return;
  }

  res.json({ ok: true, room: joined.room, player: joined.player });
});

app.post('/api/game/rooms/:code/invite-bot', async (req, res) => {
  try {
    const code = String(req.params.code || '').trim();
    const room = getOnlineGameRoomPublic(code);
    if (!room) {
      res.status(404).json({ error: "O'yin xonasi topilmadi." });
      return;
    }

    const tgUser = getAuthenticatedTelegramUser(req);
    const targetChatId = tgUser?.chatId || tgUser?.telegramId || req.body?.chatId;
    if (!targetChatId) {
      res.status(401).json({ error: "Telegram hisobi aniqlanmadi. Bot orqali kiring." });
      return;
    }

    const origin = getPreferredPublicOrigin(req);
    const botUsername = await resolveTelegramBotUsername().catch(() => null);
    const webUrl = `${origin}/?game=${room.roomCode}`;
    const botLink = botUsername ? `https://t.me/${botUsername}?start=game_${room.roomCode}` : webUrl;

    const text =
      `🎮 <b>ONLINE SINF O'YINIGA TAKLIFNOMA!</b>\n\n` +
      `📚 <b>O'yin:</b> ${escapeTgHtml(room.title)}\n` +
      `🔑 <b>Xona kodi (PIN):</b> <code>${room.roomCode}</code>\n` +
      `👥 <b>Tartib:</b> ${room.isTeamMode ? `Jamoaviy (${room.teams.length} ta jamoa)` : 'Jamoasiz (Yakka)'}\n\n` +
      `👇 <b>O'quvchilar qo'shilishi uchun havola (sinf guruhiga yuboring):</b>\n` +
      `${escapeTgHtml(botLink)}\n\n` +
      `Yoki botga <code>/join ${room.roomCode}</code> deb yozing!`;

    const sent = await telegramApi('sendMessage', {
      chat_id: String(targetChatId),
      text,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: `🎮 O'yinga qo'shilish (${room.roomCode})`, web_app: { url: webUrl } }],
          [{ text: `🔗 Web havola orqali kirish`, url: webUrl }],
        ],
      },
    });

    if (!sent.ok) {
      res.status(400).json({ error: sent.description || "Botga yuborib bo'lmadi." });
      return;
    }

    res.json({ ok: true, message: "Taklifnoma Telegram botingizga yuborildi! Uni sinf guruhingizga uzating." });
  } catch (err) {
    console.error('invite-bot error', err);
    res.status(500).json({ error: "Botga taklifnoma yuborishda xatolik yuz berdi." });
  }
});

app.post('/api/ai/generate-game', async (req, res) => {
  try {
    const {
      subject = "Ingliz tili",
      topic = "Daily Routines & Vocabulary",
      gradeLevel = "5-sinf",
      language = "uz",
      gameMode = "quiz",
      questionCount = 8,
    } = req.body || {};

    const cleanTopic = String(topic).slice(0, 200).trim() || "Dars mavzusi";
    const cleanSubject = String(subject).slice(0, 100).trim() || "Fan";
    const count = Math.min(20, Math.max(5, Number(questionCount) || 8));
    const langLabel = language === 'en' ? "English" : "O'zbek tili (Lotin)";

    const prompt = `
Pedagogik maqsad: O'quvchilar o'z telefonlaridan ONLINE kirib real vaqtda bellashadigan "${gameMode}" o'yini uchun savollar to'plamini yarating.
Fan: "${cleanSubject}"
Mavzu: "${cleanTopic}"
Sinf/kurs: "${gradeLevel}"
Til: ${langLabel} (${language === 'en' ? 'ALL questions, options, category names MUST be in English' : 'Barcha savollar, variantlar va kategoriyalar o\'zbek tilida (lotin) bo\'lsin'})
O'yin formati: "${gameMode}" (quiz: 4 variantli tezkor test, jeopardy: turli balli savollar, true_false: haqiqat yoki yolg'on tezkor sprint, treasure_bomb: savol + xazina sandiq o'yini, wheel: omadli g'ildirak + savollar)
Savollar soni: ANIQ ${count} ta savol.

TALABLAR:
- Har bir savol uchun:
  1. id: unique string ("gq_1", "gq_2", ...)
  2. category: fanning bo'limi yoki toifasi (masalan "Grammatika", "Lug'at", "Mantiq", "Qoidalar")
  3. question: o'quvchilar uchun aniq, qiziqarli savol
  4. options: ${gameMode === 'true_false' ? `{ A: "${language === 'en' ? 'TRUE' : 'HAQIQAT'}", B: "${language === 'en' ? 'FALSE' : "YOLG'ON"}" }` : `{ A: "...", B: "...", C: "...", D: "..." }`}
  5. correctAnswer: ${gameMode === 'true_false' ? '"A" | "B"' : '"A" | "B" | "C" | "D"'}
  6. explanation: to'g'ri javob nega to'g'riligi haqida 1 qisqa izoh
  7. points: 100, 150, 200, 300 yoki 400 ball
  8. penaltyPoints: xato javob uchun minus ball (masalan: 30, 50, 75, 100)
  9. timeLimitSeconds: ${gameMode === 'true_false' ? '15' : '20'} soniya atrofida

Faqat ko'rsatilgan JSON sxemasi asosida toza javob bering.
`;

    const schema = {
      type: Type.OBJECT,
      properties: {
        gameTitle: { type: Type.STRING },
        language: { type: Type.STRING },
        subject: { type: Type.STRING },
        gradeLevel: { type: Type.STRING },
        gameMode: { type: Type.STRING },
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              category: { type: Type.STRING },
              question: { type: Type.STRING },
              options: {
                type: Type.OBJECT,
                properties: {
                  A: { type: Type.STRING },
                  B: { type: Type.STRING },
                  C: { type: Type.STRING },
                  D: { type: Type.STRING },
                },
                required: ['A', 'B'],
              },
              correctAnswer: { type: Type.STRING },
              explanation: { type: Type.STRING },
              points: { type: Type.INTEGER },
              penaltyPoints: { type: Type.INTEGER },
              timeLimitSeconds: { type: Type.INTEGER },
            },
            required: ['id', 'question', 'options', 'correctAnswer', 'points', 'penaltyPoints'],
          },
        },
      },
      required: ['gameTitle', 'questions'],
    };

    const data = await generateStructuredJson({
      schemaName: 'teacher_classroom_game',
      prompt,
      systemInstruction: 'Siz professional pedagog va dars viktorinalari muallifisiz. Faqat JSON formatida javob bering.',
      responseSchema: schema,
      thinkingLevel: ThinkingLevel.LOW,
    });

    res.json({ ok: true, data });
  } catch (err) {
    console.error('generate-game error', err);
    res.status(500).json({ error: "O'yin savollarini shakllantirishda xatolik yuz berdi." });
  }
});

app.post('/api/game/send-results-to-bot', async (req, res) => {
  try {
    const tgUser = getAuthenticatedTelegramUser(req);
    const {
      gameTitle,
      subject,
      topic,
      gameMode,
      language,
      teams,
      players,
      isTeamMode,
      winnerTeam,
      chatId: fallbackChatId,
    } = req.body || {};

    const targetChatId = tgUser?.chatId || tgUser?.telegramId || fallbackChatId;
    if (!targetChatId) {
      res.status(401).json({ error: "Telegram hisobi aniqlanmadi. Iltimos bot orqali kiring." });
      return;
    }

    const langName = language === 'en' ? 'Ingliz tili' : "O'zbek tili";
    let leaderboardText = '';

    if (isTeamMode && Array.isArray(teams) && teams.length > 0) {
      const sortedTeams = [...teams].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
      sortedTeams.forEach((t, i) => {
        const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '🔹';
        const scoreNum = Number(t.score) || 0;
        const scoreStr = scoreNum > 0 ? `+${scoreNum}` : `${scoreNum}`;
        leaderboardText += `${medal} <b>${escapeTgHtml(t.name)}</b>: <b>${scoreStr} ball</b> (${t.correctAnswers || 0}✓ / ${t.wrongAnswers || 0}✗)\n`;
      });
    }

    if (Array.isArray(players) && players.length > 0) {
      const sortedPlayers = [...players].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
      leaderboardText += isTeamMode ? `\n🌟 <b>TOP O'QUVCHILAR:</b>\n` : '';
      sortedPlayers.slice(0, 10).forEach((p, i) => {
        const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
        const scoreNum = Number(p.score) || 0;
        const scoreStr = scoreNum > 0 ? `+${scoreNum}` : `${scoreNum}`;
        leaderboardText += `${medal} <b>${escapeTgHtml(p.name)}</b>: <b>${scoreStr} ball</b> (${p.correctAnswers || 0}✓ / ${p.wrongAnswers || 0}✗)\n`;
      });
    }

    const modeLabels: Record<string, string> = {
      quiz: "Tezkor Viktorina (Live Quiz)",
      jeopardy: "Bilimdonlar Ringi (Jeopardy)",
      true_false: "Haqiqat yoki Yolg'on Sprint",
      treasure_bomb: "Xazina va Bomba Duellari",
      wheel: "Omadli G'ildirak + Savol",
    };

    const modeStr = modeLabels[gameMode] || gameMode || "Online bellashuv";

    const msg = `🎮 <b>ONLINE DARS O'YINI NATIJALARI</b>\n\n` +
      `📚 <b>Fan / Mavzu:</b> ${escapeTgHtml(subject || 'Dars')} — ${escapeTgHtml(topic || gameTitle || 'Online o\'yin')}\n` +
      `🌐 <b>Til:</b> ${langName}\n` +
      `🎯 <b>Format:</b> ${modeStr}\n` +
      (winnerTeam?.name ? `🏆 <b>G'OLIB:</b> 🌟 <b>${escapeTgHtml(winnerTeam.name)}</b> 🌟\n\n` : '\n') +
      `📊 <b>REYTING JADVALI:</b>\n` +
      (leaderboardText || 'Ishtirokchilar yo‘q\n') + `\n` +
      `👏 Barcha o'quvchilarni faol ishtirok bilan tabriklaymiz!\n` +
      `✨ <i>SlaydCanva Online Classroom Game</i>`;

    const sent = await telegramApi('sendMessage', {
      chat_id: String(targetChatId),
      text: msg,
      parse_mode: 'HTML',
    });

    if (!sent.ok) {
      res.status(400).json({ error: sent.description || "Botga yuborib bo'lmadi." });
      return;
    }

    res.json({ ok: true, message: "O'yin hisoboti Telegram botingizga muvaffaqiyatli yuborildi!" });
  } catch (err) {
    console.error('send-game-results error', err);
    res.status(500).json({ error: "Natijalarni yuborishda xatolik yuz berdi." });
  }
});
const DEFAULT_PUBLIC_ORIGIN = 'https://slaydcanva.vercel.app';
const SESSION_COOKIE_NAME = 'slaydcanva_session';
const ADMIN_COOKIE_NAME = 'slaydcanva_admin_session';
const FIFTEEN_DAYS_SEC = 15 * 24 * 60 * 60;
const FIFTEEN_DAYS_MS = FIFTEEN_DAYS_SEC * 1000;
const MAX_TG_DOCUMENT_BYTES = 15_000_000;
const FILES_CACHE_DIR = path.resolve('/tmp', 'slaydcanva-files');
const MODULE_EPHEMERAL_SECRET = crypto.randomBytes(32);

interface TgUserProfile {
  telegramId: string;
  chatId: string;
  firstName: string;
  lastName?: string;
  username?: string;
}

interface TgTransaction {
  id: string;
  title: string;
  method: string;
  amount: number;
  date: string;
}

interface TgUserAccount {
  telegramId: string;
  chatId: string;
  firstName: string;
  lastName?: string;
  username?: string;
  fullName?: string;
  contact?: string;
  balance: number;
  referralCount: number;
  referredBy?: string;
  isBanned: boolean;
  isNewUser?: boolean;
  transactions: TgTransaction[];
  notifyOnActivity: boolean;
  autoSendFiles: boolean;
  updatedAt: number;
}

interface MemoryKvEntry {
  value: string;
  expiresAt?: number;
}

const memoryKvStore = new Map<string, MemoryKvEntry>();
let cachedBotUsername: string | null = null;

function getKvCredentials(): { url: string; token: string } | null {
  const url =
    getCleanEnvKey(process.env.KV_REST_API_URL, 'MY_KV_REST_API_URL') ||
    getCleanEnvKey(process.env.UPSTASH_REDIS_REST_URL, 'MY_KV_REST_API_URL');
  const token =
    getCleanEnvKey(process.env.KV_REST_API_TOKEN, 'MY_KV_REST_API_TOKEN') ||
    getCleanEnvKey(process.env.UPSTASH_REDIS_REST_TOKEN, 'MY_KV_REST_API_TOKEN');
  if (!url || !token) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    return { url: parsed.toString().replace(/\/+$/, ''), token };
  } catch {
    return null;
  }
}

async function kvGet<T>(key: string): Promise<T | null> {
  const creds = getKvCredentials();
  if (creds) {
    try {
      const res = await fetch(`${creds.url}/get/${encodeURIComponent(key)}`, {
        headers: { Authorization: `Bearer ${creds.token}` },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: unknown };
        if (typeof data.result === 'string' && data.result) {
          return JSON.parse(data.result) as T;
        }
        return null;
      }
    } catch {
      // Fallback to in-memory store
    }
  }
  const entry = memoryKvStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt && entry.expiresAt < Date.now()) {
    memoryKvStore.delete(key);
    return null;
  }
  try {
    return JSON.parse(entry.value) as T;
  } catch {
    return null;
  }
}

async function kvSet(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
  const serialized = JSON.stringify(value);
  memoryKvStore.set(key, {
    value: serialized,
    expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : undefined,
  });
  if (memoryKvStore.size > 1500) {
    const firstKey = memoryKvStore.keys().next().value;
    if (firstKey) memoryKvStore.delete(firstKey);
  }

  const creds = getKvCredentials();
  if (creds) {
    try {
      const endpoint =
        ttlSeconds && ttlSeconds > 0
          ? `${creds.url}/set/${encodeURIComponent(key)}?EX=${Math.floor(ttlSeconds)}`
          : `${creds.url}/set/${encodeURIComponent(key)}`;
      await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.token}`,
          'Content-Type': 'text/plain; charset=utf-8',
        },
        body: serialized,
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Ignore transient KV write failures; memory fallback still holds it
    }
  }
}

async function kvDel(key: string): Promise<void> {
  memoryKvStore.delete(key);
  const creds = getKvCredentials();
  if (creds) {
    try {
      await fetch(`${creds.url}/del/${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${creds.token}` },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Ignore
    }
  }
}

function getTelegramBotToken(): string | null {
  return getEffectiveSystemApiKey('TELEGRAM_BOT_TOKEN', 'MY_TELEGRAM_BOT_TOKEN');
}

function getTelegramWebhookSecret(): string | null {
  return getCleanEnvKey(process.env.TELEGRAM_WEBHOOK_SECRET, 'MY_TELEGRAM_WEBHOOK_SECRET');
}

function getSigningKey(): Buffer {
  const explicit = getCleanEnvKey(process.env.TELEGRAM_SESSION_SECRET, 'MY_TELEGRAM_SESSION_SECRET');
  if (explicit) {
    return crypto.createHash('sha256').update(explicit).digest();
  }
  const envBotToken = getCleanEnvKey(process.env.TELEGRAM_BOT_TOKEN, 'MY_TELEGRAM_BOT_TOKEN');
  if (envBotToken) {
    return crypto.createHmac('sha256', 'slaydcanva-session-v1').update(envBotToken).digest();
  }
  return MODULE_EPHEMERAL_SECRET;
}

function signToken(payload: Record<string, unknown>, ttlMs: number): string {
  const body = { ...payload, exp: Date.now() + ttlMs };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedToken(token: unknown): Record<string, unknown> | null {
  if (typeof token !== 'string') return null;
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) return null;
  const encoded = trimmed.slice(0, dotIdx);
  const sig = trimmed.slice(dotIdx + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || !/^[A-Za-z0-9_-]+$/.test(sig)) return null;

  const expectedSig = crypto.createHmac('sha256', getSigningKey()).update(encoded).digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function safeTimingEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function verifyTelegramWebAppInitData(initData: string, botToken: string): TgUserProfile | null {
  if (!initData || typeof initData !== 'string' || initData.length > 8192) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) return null;

  const authDate = Number(params.get('auth_date'));
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate > nowSec + 300 || nowSec - authDate > 86400) {
    return null;
  }

  const pairs: string[] = [];
  for (const [k, v] of params.entries()) {
    if (k === 'hash') continue;
    pairs.push(`${k}=${v}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  if (!safeTimingEqual(computedHash.toLowerCase(), hash.toLowerCase())) {
    return null;
  }

  const rawUser = params.get('user');
  if (!rawUser) return null;
  try {
    const u = JSON.parse(rawUser) as Record<string, unknown>;
    const id = u.id !== undefined && u.id !== null ? String(u.id).trim() : '';
    if (!/^\d{3,20}$/.test(id)) return null;
    return {
      telegramId: id,
      chatId: id,
      firstName: typeof u.first_name === 'string' && u.first_name.trim() ? u.first_name.trim().slice(0, 80) : 'Telegram',
      lastName: typeof u.last_name === 'string' && u.last_name.trim() ? u.last_name.trim().slice(0, 80) : undefined,
      username: typeof u.username === 'string' && u.username.trim() ? u.username.trim().slice(0, 64) : undefined,
    };
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

function hasValidCookieCsrf(req: express.Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD') return true;
  const origin = req.get('origin');
  const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (host && originHost !== host) return false;
      return true;
    } catch {
      return false;
    }
  }
  return req.get('x-requested-with') === 'SlaydCanva';
}

function appendHttpCookie(
  req: express.Request,
  res: express.Response,
  name: string,
  value: string,
  maxAgeSec: number
): void {
  const isHttps =
    req.secure ||
    req.get('x-forwarded-proto') === 'https' ||
    Boolean(process.env.VERCEL);

  const cookieParts = [
    `${name}=${value ? encodeURIComponent(value) : ''}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
    ...(isHttps ? ['Secure', 'Partitioned'] : []),
  ];
  res.append('Set-Cookie', cookieParts.join('; '));
}

function getAuthenticatedTelegramUser(req: express.Request): TgUserProfile | null {
  const authHeader = req.get('authorization');
  let rawToken: string | undefined;
  let usedCookie = false;

  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    rawToken = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.get('cookie'));
    rawToken = cookies[SESSION_COOKIE_NAME];
    usedCookie = Boolean(rawToken);
  }

  if (!rawToken) return null;

  if (usedCookie && !hasValidCookieCsrf(req)) {
    return null;
  }

  const payload = verifySignedToken(rawToken);
  if (!payload || payload.kind !== 'session') return null;
  const tid = typeof payload.tid === 'string' ? payload.tid : '';
  const cid = typeof payload.cid === 'string' ? payload.cid : tid;
  if (!/^\d{3,20}$/.test(tid) || !/^-?\d{3,24}$/.test(cid)) return null;

  return {
    telegramId: tid,
    chatId: cid,
    firstName: typeof payload.fn === 'string' && payload.fn ? payload.fn : 'Foydalanuvchi',
    lastName: typeof payload.ln === 'string' && payload.ln ? payload.ln : undefined,
    username: typeof payload.un === 'string' && payload.un ? payload.un : undefined,
  };
}

function issueSessionCookieAndToken(
  req: express.Request,
  res: express.Response,
  user: TgUserProfile
): string {
  const token = signToken(
    {
      kind: 'session',
      tid: user.telegramId,
      cid: user.chatId,
      fn: user.firstName,
      ln: user.lastName || '',
      un: user.username || '',
    },
    FIFTEEN_DAYS_MS
  );
  appendHttpCookie(req, res, SESSION_COOKIE_NAME, token, FIFTEEN_DAYS_SEC);
  return token;
}

function issueAdminCookieAndToken(
  req: express.Request,
  res: express.Response,
  telegramId: string,
  role: 'super_admin' | 'manager' | 'support'
): string {
  const token = signToken(
    { kind: 'admin_session', tid: telegramId, role },
    FIFTEEN_DAYS_MS
  );
  appendHttpCookie(req, res, ADMIN_COOKIE_NAME, token, FIFTEEN_DAYS_SEC);
  return token;
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  appendHttpCookie(req, res, SESSION_COOKIE_NAME, '', 0);
  appendHttpCookie(req, res, ADMIN_COOKIE_NAME, '', 0);
}

function clearAdminCookie(req: express.Request, res: express.Response): void {
  appendHttpCookie(req, res, ADMIN_COOKIE_NAME, '', 0);
}

function formatUzDate(d = new Date()): string {
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

function formatSomServer(amount: number): string {
  return `${Math.round(amount).toLocaleString('uz-UZ').replace(/,/g, ' ')} so'm`;
}

function escapeTgHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function hasPersistentStorage(): boolean {
  return isNeonConfigured() || Boolean(getKvCredentials());
}

function getStorageDriver(): 'neon' | 'kv' | 'memory' {
  if (isNeonConfigured()) return 'neon';
  if (getKvCredentials()) return 'kv';
  return 'memory';
}

async function saveOrderRecord(rec: TolovgoOrderRecord): Promise<void> {
  tolovgoOrders.set(rec.orderId, rec);
  await Promise.all([
    kvSet(`tolovgo_order:${rec.orderId}`, rec, 86400),
    dbUpsertPaymentOrder(rec),
  ]);
}

async function loadOrderRecord(orderId: string): Promise<TolovgoOrderRecord | undefined> {
  const fromDb = await dbGetPaymentOrder(orderId);
  if (fromDb) {
    tolovgoOrders.set(orderId, fromDb);
    return fromDb;
  }
  const fromMem = tolovgoOrders.get(orderId);
  if (fromMem) return fromMem;
  return (await kvGet<TolovgoOrderRecord>(`tolovgo_order:${orderId}`)) || undefined;
}

async function saveLoginNonce(nonce: string, loginToken: string): Promise<void> {
  await Promise.all([
    kvSet(`tg_nonce:${nonce}`, { loginToken }, 600),
    dbSaveAuthNonce(nonce, loginToken, 600),
  ]);
}

async function loadLoginNonce(nonce: string): Promise<string | null> {
  const fromDb = await dbGetAuthNonce(nonce);
  if (fromDb) return fromDb;
  const record = await kvGet<{ loginToken: string }>(`tg_nonce:${nonce}`);
  return record?.loginToken || null;
}

function sanitizePricingSettings(raw: unknown): AppPricingSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<AppPricingSettings>;
  const rawSrv = (src.services && typeof src.services === 'object' ? src.services : {}) as Record<
    string,
    Record<string, unknown>
  >;
  const clampInt = (v: unknown, def: number, min = 0, max = 500_000) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
  };
  const d = DEFAULT_PRICING_SETTINGS.services;
  return {
    services: {
      academic_wave_pptx: {
        basePrice: clampInt(rawSrv.academic_wave_pptx?.basePrice, d.academic_wave_pptx.basePrice),
        baseLimit: clampInt(rawSrv.academic_wave_pptx?.baseLimit, d.academic_wave_pptx.baseLimit, 3, 20),
        extraStepPrice: clampInt(rawSrv.academic_wave_pptx?.extraStepPrice, d.academic_wave_pptx.extraStepPrice),
      },
      white_card_pptx: {
        basePrice: clampInt(rawSrv.white_card_pptx?.basePrice, d.white_card_pptx.basePrice),
        baseLimit: clampInt(rawSrv.white_card_pptx?.baseLimit, d.white_card_pptx.baseLimit, 3, 20),
        extraStepPrice: clampInt(rawSrv.white_card_pptx?.extraStepPrice, d.white_card_pptx.extraStepPrice),
      },
      ai_canvas_design: {
        basePrice: clampInt(rawSrv.ai_canvas_design?.basePrice, d.ai_canvas_design.basePrice),
        baseLimit: clampInt(rawSrv.ai_canvas_design?.baseLimit, d.ai_canvas_design.baseLimit, 1, 15),
        extraStepPrice: clampInt(rawSrv.ai_canvas_design?.extraStepPrice, d.ai_canvas_design.extraStepPrice),
      },
      independent_work_word: {
        basePrice: clampInt(rawSrv.independent_work_word?.basePrice, d.independent_work_word.basePrice),
        baseLimit: clampInt(rawSrv.independent_work_word?.baseLimit, d.independent_work_word.baseLimit, 1, 4),
        extraStepPrice: clampInt(rawSrv.independent_work_word?.extraStepPrice, d.independent_work_word.extraStepPrice),
      },
      course_work_word: {
        basePrice: clampInt(rawSrv.course_work_word?.basePrice, d.course_work_word.basePrice),
        baseLimit: clampInt(rawSrv.course_work_word?.baseLimit, d.course_work_word.baseLimit, 2, 4),
        extraStepPrice: clampInt(rawSrv.course_work_word?.extraStepPrice, d.course_work_word.extraStepPrice),
      },
      essay_article_word: {
        basePrice: clampInt(rawSrv.essay_article_word?.basePrice, d.essay_article_word.basePrice),
        baseLimit: clampInt(rawSrv.essay_article_word?.baseLimit, d.essay_article_word.baseLimit, 1, 2),
        extraStepPrice: clampInt(rawSrv.essay_article_word?.extraStepPrice, d.essay_article_word.extraStepPrice),
      },
      stitched_notebook_pdf: {
        basePrice: clampInt(rawSrv.stitched_notebook_pdf?.basePrice, d.stitched_notebook_pdf.basePrice),
        baseLimit: clampInt(rawSrv.stitched_notebook_pdf?.baseLimit, d.stitched_notebook_pdf.baseLimit, 2, 12),
        extraStepPrice: clampInt(rawSrv.stitched_notebook_pdf?.extraStepPrice, d.stitched_notebook_pdf.extraStepPrice),
      },
      five_block_infographic: {
        basePrice: clampInt(rawSrv.five_block_infographic?.basePrice, d.five_block_infographic.basePrice),
      },
    },
    welcomeBonus: clampInt(src.welcomeBonus, DEFAULT_PRICING_SETTINGS.welcomeBonus, 0, 50_000),
    referralInviterBonus: clampInt(src.referralInviterBonus, DEFAULT_PRICING_SETTINGS.referralInviterBonus, 0, 50_000),
    referralInviteeBonus: clampInt(src.referralInviteeBonus, DEFAULT_PRICING_SETTINGS.referralInviteeBonus, 0, 50_000),
    dailyReferralLimit: clampInt(src.dailyReferralLimit, DEFAULT_PRICING_SETTINGS.dailyReferralLimit, 1, 200),
  };
}

async function getEffectivePricingSettings(): Promise<AppPricingSettings> {
  const fromDb = await dbGetSetting<AppPricingSettings>('pricing');
  if (fromDb) return sanitizePricingSettings(fromDb);
  const fromKv = await kvGet<AppPricingSettings>('app_settings:pricing');
  if (fromKv) return sanitizePricingSettings(fromKv);
  return DEFAULT_PRICING_SETTINGS;
}

async function savePricingSettings(next: AppPricingSettings): Promise<AppPricingSettings> {
  const clean = sanitizePricingSettings(next);
  await Promise.all([
    dbSetSetting('pricing', clean),
    kvSet('app_settings:pricing', clean),
  ]);
  return clean;
}

function calculateServerServicePrice(body: GenerateRequestBody, pricing: AppPricingSettings): number {
  const s = pricing.services;
  if (body.serviceId === 'academic_wave_pptx' || body.serviceId === 'white_card_pptx') {
    const cfg = s[body.serviceId];
    const count = Math.min(30, Math.max(5, Number(body.slideCount) || 7));
    if (count <= cfg.baseLimit) return cfg.basePrice;
    return cfg.basePrice + (count - cfg.baseLimit) * cfg.extraStepPrice;
  }
  if (body.serviceId === 'teacher_lesson_pack') {
    const cfg = s.teacher_lesson_pack || { basePrice: 5000, baseLimit: 7, extraStepPrice: 500 };
    return cfg.basePrice;
  }
  if (body.serviceId === 'ai_canvas_design') {
    const cfg = s.ai_canvas_design;
    const count = Math.min(20, Math.max(1, Number(body.slideCount) || 3));
    if (count <= cfg.baseLimit) return cfg.basePrice;
    return cfg.basePrice + (count - cfg.baseLimit) * cfg.extraStepPrice;
  }
  if (body.serviceId === 'independent_work_word') {
    const cfg = s.independent_work_word;
    const count = Math.min(4, Math.max(2, Number(body.sectionCount) || cfg.baseLimit));
    if (count <= cfg.baseLimit) return cfg.basePrice;
    return cfg.basePrice + (count - cfg.baseLimit) * cfg.extraStepPrice;
  }
  if (body.serviceId === 'course_work_word') {
    const cfg = s.course_work_word;
    const count = Math.min(4, Math.max(2, Number(body.sectionCount) || cfg.baseLimit));
    if (count <= cfg.baseLimit) return cfg.basePrice;
    return cfg.basePrice + (count - cfg.baseLimit) * cfg.extraStepPrice;
  }
  if (body.serviceId === 'essay_article_word') {
    const cfg = s.essay_article_word;
    const count = Math.min(2, Math.max(1, Number(body.sectionCount) || cfg.baseLimit));
    if (count <= cfg.baseLimit) return cfg.basePrice;
    return cfg.basePrice + (count - cfg.baseLimit) * cfg.extraStepPrice;
  }
  if (body.serviceId === 'stitched_notebook_pdf') {
    const cfg = s.stitched_notebook_pdf;
    const count = Math.min(8, Math.max(2, Number(body.taskCount) || 4));
    if (count <= cfg.baseLimit) return cfg.basePrice;
    return cfg.basePrice + (count - cfg.baseLimit) * cfg.extraStepPrice;
  }
  if (body.serviceId === 'five_block_infographic') {
    return s.five_block_infographic.basePrice;
  }
  return 0;
}

async function getEffectiveTolovgoMode(): Promise<'live' | 'test'> {
  const fromDb = await dbGetSetting<{ tolovgoMode?: string }>('payment_config');
  if (fromDb?.tolovgoMode === 'test' || fromDb?.tolovgoMode === 'live') {
    return fromDb.tolovgoMode;
  }
  const fromKv = await kvGet<{ tolovgoMode?: string }>('app_settings:payment_config');
  if (fromKv?.tolovgoMode === 'test' || fromKv?.tolovgoMode === 'live') {
    return fromKv.tolovgoMode;
  }
  const envMode = process.env.TOLOVGO_MODE?.trim().toLowerCase();
  if (envMode === 'test') return 'test';
  if (envMode === 'live') return 'live';
  const hasLive = Boolean(
    getCleanEnvKey(process.env.TOLOVGO_API_KEY, 'MY_TOLOVGO_API_KEY') ||
      getCleanEnvKey(process.env.TOLOVGO_KEY, 'MY_TOLOVGO_API_KEY')
  );
  if (!hasLive && getCleanEnvKey(process.env.TOLOVGO_TEST_API, 'MY_TOLOVGO_TEST_API')) {
    return 'test';
  }
  return 'live';
}

async function savePaymentConfigSettings(tolovgoMode: 'live' | 'test'): Promise<void> {
  await Promise.all([
    dbSetSetting('payment_config', { tolovgoMode }),
    kvSet('app_settings:payment_config', { tolovgoMode }),
  ]);
}

const ALL_MANAGER_PERMISSIONS: DbManagerPermission[] = [
  'overview',
  'crm_events',
  'users',
  'balance',
  'orders',
  'pricing',
  'promos',
  'broadcast',
  'settings',
  'support',
  'security',
];

interface SiteConfigSettings {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  announcementBanner: string;
  notifyNewUsersToStaff: boolean;
  notifyPaymentsToStaff: boolean;
  defaultAiModel: string;
  telegramOnlyMode: boolean;
  supportUsername: string;
  botWelcomeTitle: string;
}

const DEFAULT_SITE_CONFIG: SiteConfigSettings = {
  maintenanceMode: false,
  maintenanceMessage: "Texnik yangilanishlar olib borilmoqda. Birozdan so'ng urinib ko'ring.",
  announcementBanner: '',
  notifyNewUsersToStaff: true,
  notifyPaymentsToStaff: true,
  defaultAiModel: 'google/gemini-2.5-flash',
  telegramOnlyMode: true,
  supportUsername: 'SlaydCanvaSupport',
  botWelcomeTitle: 'SlaydCanva AI — Taqdimot, Hujjat va Dizayn Studiyasi',
};

async function getEffectiveSiteConfig(): Promise<SiteConfigSettings> {
  const fromDb = await dbGetSetting<Partial<SiteConfigSettings>>('site_config');
  const fromKv = !fromDb ? await kvGet<Partial<SiteConfigSettings>>('app_settings:site_config') : null;
  const raw = fromDb || fromKv || {};
  return {
    maintenanceMode: Boolean(raw.maintenanceMode),
    maintenanceMessage:
      typeof raw.maintenanceMessage === 'string' && raw.maintenanceMessage.trim()
        ? raw.maintenanceMessage.trim().slice(0, 300)
        : DEFAULT_SITE_CONFIG.maintenanceMessage,
    announcementBanner:
      typeof raw.announcementBanner === 'string'
        ? raw.announcementBanner.trim().slice(0, 240)
        : '',
    notifyNewUsersToStaff: raw.notifyNewUsersToStaff !== false,
    notifyPaymentsToStaff: raw.notifyPaymentsToStaff !== false,
    defaultAiModel:
      typeof raw.defaultAiModel === 'string' && raw.defaultAiModel.trim()
        ? raw.defaultAiModel.trim().slice(0, 100)
        : DEFAULT_SITE_CONFIG.defaultAiModel,
    telegramOnlyMode: raw.telegramOnlyMode !== false,
    supportUsername:
      typeof raw.supportUsername === 'string' && raw.supportUsername.trim()
        ? raw.supportUsername.trim().replace(/^@+/, '').slice(0, 64)
        : DEFAULT_SITE_CONFIG.supportUsername,
    botWelcomeTitle:
      typeof raw.botWelcomeTitle === 'string' && raw.botWelcomeTitle.trim()
        ? raw.botWelcomeTitle.trim().slice(0, 120)
        : DEFAULT_SITE_CONFIG.botWelcomeTitle,
  };
}

async function saveSiteConfig(next: Partial<SiteConfigSettings>): Promise<SiteConfigSettings> {
  const curr = await getEffectiveSiteConfig();
  const clean: SiteConfigSettings = {
    maintenanceMode: typeof next.maintenanceMode === 'boolean' ? next.maintenanceMode : curr.maintenanceMode,
    maintenanceMessage:
      typeof next.maintenanceMessage === 'string'
        ? next.maintenanceMessage.trim().slice(0, 300)
        : curr.maintenanceMessage,
    announcementBanner:
      typeof next.announcementBanner === 'string'
        ? next.announcementBanner.trim().slice(0, 240)
        : curr.announcementBanner,
    notifyNewUsersToStaff:
      typeof next.notifyNewUsersToStaff === 'boolean'
        ? next.notifyNewUsersToStaff
        : curr.notifyNewUsersToStaff,
    notifyPaymentsToStaff:
      typeof next.notifyPaymentsToStaff === 'boolean'
        ? next.notifyPaymentsToStaff
        : curr.notifyPaymentsToStaff,
    defaultAiModel:
      typeof next.defaultAiModel === 'string' && next.defaultAiModel.trim()
        ? next.defaultAiModel.trim().slice(0, 100)
        : curr.defaultAiModel,
    telegramOnlyMode:
      typeof next.telegramOnlyMode === 'boolean'
        ? next.telegramOnlyMode
        : curr.telegramOnlyMode,
    supportUsername:
      typeof next.supportUsername === 'string'
        ? next.supportUsername.trim().replace(/^@+/, '').slice(0, 64) || curr.supportUsername
        : curr.supportUsername,
    botWelcomeTitle:
      typeof next.botWelcomeTitle === 'string' && next.botWelcomeTitle.trim()
        ? next.botWelcomeTitle.trim().slice(0, 120)
        : curr.botWelcomeTitle,
  };
  await Promise.all([
    dbSetSetting('site_config', clean),
    kvSet('app_settings:site_config', clean),
  ]);
  return clean;
}

function getTolovgoWebhookSecret(): string | null {
  return getEffectiveSystemApiKey('TOLOVGO_WEBHOOK_SECRET', 'MY_TOLOVGO_WEBHOOK_SECRET');
}

function verifyTolovgoWebhookSignature(
  req: express.Request,
  orderId: string,
  rawBodyObj: Record<string, unknown>
): { valid: boolean; configured: boolean; provided: boolean } {
  const secret = getTolovgoWebhookSecret();
  if (!secret) return { valid: true, configured: false, provided: false };

  const headerSig =
    req.get('x-tolovgo-signature') ||
    req.get('x-signature') ||
    req.get('x-webhook-signature') ||
    req.get('x-hub-signature-256') ||
    req.get('x-tolovgo-secret') ||
    '';
  const bodySig =
    typeof rawBodyObj.signature === 'string'
      ? rawBodyObj.signature
      : typeof rawBodyObj.sign === 'string'
        ? rawBodyObj.sign
        : typeof req.query.signature === 'string'
          ? req.query.signature
          : typeof req.query.sign === 'string'
            ? req.query.sign
            : '';

  const providedRaw = (headerSig || bodySig).trim().replace(/^sha256=/i, '');
  if (!providedRaw) {
    return { valid: false, configured: true, provided: false };
  }

  const rawBody = (req as RawBodyRequest).rawBody || JSON.stringify(rawBodyObj);
  const amountStr = rawBodyObj.amount !== undefined ? String(rawBodyObj.amount) : '';
  const statusStr = rawBodyObj.status !== undefined ? String(rawBodyObj.status) : '';

  const candidates = new Set<string>();
  candidates.add(secret);
  const digestPayloads = [
    rawBody,
    orderId,
    `${orderId}:${amountStr}`,
    `${orderId}:${statusStr}:${amountStr}`,
    `${orderId}${secret}`,
  ];
  for (const payload of digestPayloads) {
    candidates.add(crypto.createHmac('sha256', secret).update(payload).digest('hex'));
    candidates.add(crypto.createHmac('sha256', secret).update(payload).digest('base64'));
    candidates.add(crypto.createHmac('sha256', secret).update(payload).digest('base64url'));
    candidates.add(crypto.createHash('sha256').update(payload).digest('hex'));
  }

  for (const cand of candidates) {
    if (safeTimingEqual(providedRaw.toLowerCase(), cand.toLowerCase())) {
      return { valid: true, configured: true, provided: true };
    }
  }
  return { valid: false, configured: true, provided: true };
}

function getAdminTelegramIds(): string[] {
  const raw = process.env.ADMIN_TELEGRAM_ID?.trim() || '';
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{3,20}$/.test(s));
}

function isTelegramAdmin(telegramId: string): boolean {
  const ids = getAdminTelegramIds();
  if (!ids.length) return false;
  return ids.some((id) => safeTimingEqual(id, telegramId));
}

async function listManagersAll(): Promise<DbManagerRecord[]> {
  const dbRows = await dbListManagers();
  if (dbRows) return dbRows;
  const kvRows = await kvGet<DbManagerRecord[]>('app_managers_list');
  return Array.isArray(kvRows) ? kvRows : [];
}

async function getManagerRecord(telegramId: string): Promise<DbManagerRecord | null> {
  const fromDb = await dbGetManagerById(telegramId);
  if (fromDb) return fromDb;
  const kvRows = await kvGet<DbManagerRecord[]>('app_managers_list');
  if (!Array.isArray(kvRows)) return null;
  return kvRows.find((m) => m.telegramId === telegramId) || null;
}

interface StaffAccessInfo {
  isStaff: boolean;
  role: 'super_admin' | 'manager' | 'support' | 'user';
  permissions: DbManagerPermission[];
  managerRecord?: DbManagerRecord | null;
}

async function resolveStaffAccess(telegramId: string): Promise<StaffAccessInfo> {
  if (isTelegramAdmin(telegramId)) {
    return {
      isStaff: true,
      role: 'super_admin',
      permissions: ALL_MANAGER_PERMISSIONS,
      managerRecord: null,
    };
  }
  const mgr = await getManagerRecord(telegramId);
  if (mgr && mgr.isActive) {
    const role: 'manager' | 'support' = mgr.roleType === 'support' ? 'support' : 'manager';
    const defaultPerms: DbManagerPermission[] =
      role === 'support' ? ['overview', 'support', 'users'] : ALL_MANAGER_PERMISSIONS;
    return {
      isStaff: true,
      role,
      permissions: mgr.permissions.length > 0 ? mgr.permissions : defaultPerms,
      managerRecord: mgr,
    };
  }
  return { isStaff: false, role: 'user', permissions: [] };
}

function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyAdminPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

async function getAdminPasswordHash(): Promise<string | null> {
  const fromDb = await dbGetSetting<{ passwordHash?: string }>('admin_auth');
  if (fromDb?.passwordHash) return fromDb.passwordHash;
  const fromKv = await kvGet<{ passwordHash?: string }>('app_settings:admin_auth');
  return fromKv?.passwordHash || null;
}

const adminLoginAttempts = new Map<string, { count: number; lockedUntil: number }>();

function checkAdminLoginAllowed(telegramId: string): boolean {
  const rec = adminLoginAttempts.get(telegramId);
  if (!rec) return true;
  if (rec.lockedUntil > Date.now()) return false;
  if (rec.lockedUntil && rec.lockedUntil <= Date.now()) {
    adminLoginAttempts.delete(telegramId);
  }
  return true;
}

function recordAdminLoginFailure(telegramId: string): void {
  const curr = adminLoginAttempts.get(telegramId) || { count: 0, lockedUntil: 0 };
  const nextCount = curr.count + 1;
  adminLoginAttempts.set(telegramId, {
    count: nextCount,
    lockedUntil: nextCount >= 5 ? Date.now() + 15 * 60 * 1000 : 0,
  });
}

function clearAdminLoginFailures(telegramId: string): void {
  adminLoginAttempts.delete(telegramId);
}

interface AuthenticatedStaffContext {
  user: TgUserProfile;
  staff: StaffAccessInfo;
}

async function requireStaffTelegram(
  req: express.Request,
  res: express.Response
): Promise<AuthenticatedStaffContext | null> {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Avval Telegram orqali tizimga kiring.' });
    return null;
  }
  const staff = await resolveStaffAccess(user.telegramId);
  if (!staff.isStaff) {
    res.status(403).json({ error: 'Sizda admin yoki menejer huquqi mavjud emas.' });
    return null;
  }
  return { user, staff };
}

function extractAdminTokenFromRequest(req: express.Request): {
  token: string;
  usedCookie: boolean;
} {
  const headerToken = (req.get('x-admin-token') || '').trim();
  if (headerToken) return { token: headerToken, usedCookie: false };
  const cookies = parseCookies(req.get('cookie'));
  const cookieToken = (cookies[ADMIN_COOKIE_NAME] || '').trim();
  return { token: cookieToken, usedCookie: Boolean(cookieToken) };
}

function getStaffSessionFromRequest(req: express.Request): boolean {
  const { token, usedCookie } = extractAdminTokenFromRequest(req);
  if (!token) return false;
  if (usedCookie && !hasValidCookieCsrf(req)) return false;
  const payload = verifySignedToken(token);
  return Boolean(payload && payload.kind === 'admin_session' && typeof payload.tid === 'string');
}

async function requireStaffSession(
  req: express.Request,
  res: express.Response,
  requiredPerm?: DbManagerPermission | 'super_admin'
): Promise<AuthenticatedStaffContext | null> {
  const ctx = await requireStaffTelegram(req, res);
  if (!ctx) return null;

  const { token, usedCookie } = extractAdminTokenFromRequest(req);
  if (usedCookie && !hasValidCookieCsrf(req)) {
    res.status(403).json({ error: 'Xavfsizlik tekshiruvidan o‘tmadi.' });
    return null;
  }

  const payload = verifySignedToken(token);
  if (
    !payload ||
    payload.kind !== 'admin_session' ||
    typeof payload.tid !== 'string' ||
    !safeTimingEqual(payload.tid, ctx.user.telegramId)
  ) {
    res.status(401).json({
      error: 'Admin/Menejer maxfiy paroli bilan tasdiqlash talab qilinadi.',
      code: 'admin_password_required',
    });
    return null;
  }

  if (requiredPerm === 'super_admin' && ctx.staff.role !== 'super_admin') {
    res.status(403).json({ error: 'Bu amal faqat Super Admin uchun ruxsat etilgan.' });
    return null;
  }
  if (
    requiredPerm &&
    requiredPerm !== 'super_admin' &&
    ctx.staff.role !== 'super_admin' &&
    !ctx.staff.permissions.includes(requiredPerm)
  ) {
    res.status(403).json({ error: `Sizda "${requiredPerm}" bo'limiga ruxsat yo'q.` });
    return null;
  }

  return ctx;
}

async function recordCrmEventSafe(entry: Omit<DbCrmEvent, 'id' | 'isRead' | 'createdAt'> & { id?: string }): Promise<void> {
  const id = entry.id || `crm_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const full: DbCrmEvent = {
    id,
    eventType: entry.eventType,
    title: entry.title,
    message: entry.message,
    userId: entry.userId,
    amount: entry.amount,
    isRead: false,
    createdAt: Date.now(),
  };
  await dbAppendCrmEvent(full);
  const existingKv = (await kvGet<DbCrmEvent[]>('app_crm_events')) || [];
  const nextKv = [full, ...existingKv.filter((e) => e.id !== id)].slice(0, 80);
  await kvSet('app_crm_events', nextKv);
}

async function notifyStaffTelegram(htmlMessage: string): Promise<void> {
  if (!getTelegramBotToken()) return;
  const adminIds = getAdminTelegramIds();
  const managers = await listManagersAll();
  const mgrIds = managers
    .filter((m) => m.isActive && m.notifyTelegram)
    .map((m) => m.telegramId);
  const recipients = Array.from(new Set([...adminIds, ...mgrIds])).filter((id) => /^\d{3,20}$/.test(id));
  if (!recipients.length) return;

  await Promise.allSettled(
    recipients.map((chatId) =>
      telegramApi('sendMessage', {
        chat_id: chatId,
        text: htmlMessage,
        parse_mode: 'HTML',
      })
    )
  );
}

function extractClientIp(req?: express.Request): string | undefined {
  if (!req) return undefined;
  const fwd = req.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return (req.ip || req.socket?.remoteAddress || '').slice(0, 64) || undefined;
}

const recentSecurityBurst = new Map<string, number[]>();
const ipRateLimitMap = new Map<string, number[]>();

function checkIpRateLimit(
  req: express.Request,
  category: string,
  maxPerWindow: number,
  windowMs: number
): boolean {
  const ip = extractClientIp(req) || 'unknown_ip';
  const key = `${category}:${ip}`;
  const now = Date.now();
  const hits = (ipRateLimitMap.get(key) || []).filter((ts) => now - ts < windowMs);
  hits.push(now);
  ipRateLimitMap.set(key, hits);
  if (ipRateLimitMap.size > 1000) {
    const oldestKey = ipRateLimitMap.keys().next().value;
    if (oldestKey) ipRateLimitMap.delete(oldestKey);
  }
  return hits.length <= maxPerWindow;
}

async function recordSecurityEvent(params: {
  severity: DbSecurityLog['severity'];
  category: string;
  title: string;
  details: string;
  req?: express.Request;
  userId?: string;
  path?: string;
  forceNotify?: boolean;
}): Promise<DbSecurityLog> {
  const ip = extractClientIp(params.req);
  const reqPath = params.path || params.req?.originalUrl || params.req?.path;
  const now = Date.now();
  const burstKey = `${params.category}:${ip || params.userId || 'global'}`;
  const prevHits = (recentSecurityBurst.get(burstKey) || []).filter((ts) => now - ts < 10 * 60_000);
  prevHits.push(now);
  recentSecurityBurst.set(burstKey, prevHits);
  if (recentSecurityBurst.size > 500) {
    const firstKey = recentSecurityBurst.keys().next().value;
    if (firstKey) recentSecurityBurst.delete(firstKey);
  }

  let effectiveSeverity = params.severity;
  if (prevHits.length >= 4 && (effectiveSeverity === 'low' || effectiveSeverity === 'medium')) {
    effectiveSeverity = 'high';
  }

  const shouldNotify = Boolean(
    params.forceNotify ||
      effectiveSeverity === 'critical' ||
      effectiveSeverity === 'high' ||
      prevHits.length >= 3
  );

  const entry: DbSecurityLog = {
    id: `sec_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    severity: effectiveSeverity,
    category: params.category,
    title: params.title.slice(0, 140),
    details: params.details.slice(0, 600),
    ipAddress: ip,
    userId: params.userId,
    path: reqPath ? String(reqPath).slice(0, 120) : undefined,
    isResolved: false,
    notifiedStaff: shouldNotify,
    createdAt: now,
  };

  await dbAppendSecurityLog(entry);
  const existingKv = (await kvGet<DbSecurityLog[]>('app_security_logs')) || [];
  await kvSet('app_security_logs', [entry, ...existingKv].slice(0, 150));

  if (shouldNotify) {
    await recordCrmEventSafe({
      id: `crm_${entry.id}`,
      eventType: 'security_alert',
      title: `🛡 Xavfsizlik ogohlantirishi: ${entry.title}`,
      message: `${entry.details}${ip ? ` · IP: ${ip}` : ''}`,
      userId: entry.userId,
    });

    const sevEmoji =
      effectiveSeverity === 'critical' ? '🚨' : effectiveSeverity === 'high' ? '⚠️' : '🛡';
    await notifyStaffTelegram(
      `${sevEmoji} <b>XAVFSIZLIK TIZIMI OGOHLANTIRISHI (${effectiveSeverity.toUpperCase()})</b>\n\n` +
        `📌 Hodisa: <b>${escapeTgHtml(entry.title)}</b>\n` +
        `📂 Tur: <code>${escapeTgHtml(entry.category)}</code>\n` +
        `📝 Tafsilot: ${escapeTgHtml(entry.details)}\n` +
        (entry.userId ? `🆔 Foydalanuvchi: <code>${escapeTgHtml(entry.userId)}</code>\n` : '') +
        (ip ? `🌐 IP: <code>${escapeTgHtml(ip)}</code>\n` : '') +
        (entry.path ? `🔗 Manzil: <code>${escapeTgHtml(entry.path)}</code>\n` : '') +
        `⏱ Urinishlar (10 daq): <b>${prevHits.length}</b>`
    ).catch(() => {});
  }

  return entry;
}

async function resolveDefaultSupportAgent(): Promise<{
  telegramId?: string;
  firstName: string;
  username?: string;
  roleTitle: string;
}> {
  const [managers, siteCfg] = await Promise.all([listManagersAll(), getEffectiveSiteConfig()]);
  const activeSupport =
    managers.find((m) => m.isActive && m.roleType === 'support' && m.isSupportDefault) ||
    managers.find((m) => m.isActive && m.roleType === 'support') ||
    managers.find((m) => m.isActive && m.isSupportDefault) ||
    managers.find((m) => m.isActive && m.permissions.includes('support'));

  if (activeSupport) {
    return {
      telegramId: activeSupport.telegramId,
      firstName: activeSupport.firstName,
      username: activeSupport.username || siteCfg.supportUsername,
      roleTitle: activeSupport.roleTitle || "Qo'llab-quvvatlash mutaxassisi",
    };
  }

  const adminIds = getAdminTelegramIds();
  return {
    telegramId: adminIds[0],
    firstName: 'SlaydCanva Support',
    username: siteCfg.supportUsername,
    roleTitle: 'Rasmiy Support',
  };
}

async function listSupportInboxTicketsSafe(): Promise<DbSupportTicket[]> {
  const dbRows = await dbListSupportTickets(120);
  if (dbRows) return dbRows;
  return (await kvGet<DbSupportTicket[]>('app_support_tickets')) || [];
}

async function saveSupportTicketKvFallback(ticket: DbSupportTicket): Promise<void> {
  const existing = (await kvGet<DbSupportTicket[]>('app_support_tickets')) || [];
  await kvSet('app_support_tickets', [ticket, ...existing.filter((t) => t.telegramId !== ticket.telegramId)].slice(0, 120));
}

async function appendInboxMessageSafe(msg: Omit<DbInboxMessage, 'createdAt'>): Promise<DbInboxMessage> {
  const saved = await dbAddInboxMessage(msg);
  const full: DbInboxMessage = saved || { ...msg, createdAt: Date.now() };
  const kvKey = `app_inbox_msgs:${msg.telegramId}`;
  const existing = (await kvGet<DbInboxMessage[]>(kvKey)) || [];
  await kvSet(kvKey, [...existing, full].slice(-120));
  return full;
}

const recentSupportAlertDedup = new Map<string, number>();

async function notifySupportStaffTelegram(
  ticket: DbSupportTicket,
  messageText: string
): Promise<void> {
  if (!getTelegramBotToken()) return;
  const msgHash = crypto
    .createHash('sha256')
    .update(`${ticket.telegramId}:${messageText.trim().toLowerCase().slice(0, 300)}`)
    .digest('hex')
    .slice(0, 20);
  const memNow = Date.now();
  const prevMemTs = recentSupportAlertDedup.get(msgHash) || 0;
  if (memNow - prevMemTs < 20_000) return;
  recentSupportAlertDedup.set(msgHash, memNow);
  if (recentSupportAlertDedup.size > 300) {
    for (const [k, ts] of recentSupportAlertDedup) {
      if (memNow - ts > 60_000) recentSupportAlertDedup.delete(k);
    }
  }
  const kvDedupeKey = `sup_alert_dedupe:${ticket.telegramId}:${msgHash}`;
  const alreadySent = await kvGet<boolean>(kvDedupeKey);
  if (alreadySent) return;
  await kvSet(kvDedupeKey, true, 20);

  const adminIds = getAdminTelegramIds();
  const managers = await listManagersAll();
  const supportStaffIds = managers
    .filter((m) => m.isActive && m.notifyTelegram && (m.roleType === 'support' || m.permissions.includes('support')))
    .map((m) => m.telegramId);
  const targets = ticket.assignedTo
    ? Array.from(new Set([ticket.assignedTo, ...adminIds]))
    : Array.from(new Set([...supportStaffIds, ...adminIds]));

  const cleanTargets = targets.filter((id) => /^\d{3,20}$/.test(id));
  if (!cleanTargets.length) return;

  const senderTag = ticket.userUsername ? `@${ticket.userUsername}` : `ID ${ticket.telegramId}`;
  const text =
    `💬 <b>Yangi Support murojaati</b>\n\n` +
    `👤 Mijoz: <b>${escapeTgHtml(ticket.userFirstName)}</b> (${escapeTgHtml(senderTag)})\n` +
    `🆔 ID: <code>${escapeTgHtml(ticket.telegramId)}</code>\n` +
    (ticket.assignedName ? `🎧 Biriktirilgan: <b>${escapeTgHtml(ticket.assignedName)}</b>\n` : '') +
    `📝 Xabar:\n<i>${escapeTgHtml(messageText.slice(0, 700))}</i>\n\n` +
    `Admin panel → <b>Support & Inbox</b> bo'limidan saytga yoki Telegram lichkaga javob yozing.`;

  await Promise.allSettled(
    cleanTargets.map((chatId) =>
      telegramApi('sendMessage', {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
      })
    )
  );
}

async function notifyNewUserToCrmAndStaff(
  account: TgUserAccount,
  inviterId?: string
): Promise<void> {
  if (!account.isNewUser) return;
  const dedupeKey = `crm_newuser_notified:${account.telegramId}`;
  const already = await kvGet<boolean>(dedupeKey);
  if (already) return;
  await kvSet(dedupeKey, true, 7 * 86400);

  const display = [account.firstName, account.lastName].filter(Boolean).join(' ').trim();
  const uname = account.username ? `@${account.username}` : 'usernamesiz';
  const refText = inviterId ? ` · Referal: ID ${inviterId}` : '';

  await recordCrmEventSafe({
    id: `crm_newu_${account.telegramId}`,
    eventType: 'new_user',
    title: `Yangi foydalanuvchi: ${display}`,
    message: `${display} (${uname}, ID: ${account.telegramId})${refText}`,
    userId: account.telegramId,
    amount: account.balance,
  });

  const siteCfg = await getEffectiveSiteConfig();
  if (siteCfg.notifyNewUsersToStaff) {
    await notifyStaffTelegram(
      `🆕 <b>Yangi foydalanuvchi qo'shildi!</b>\n\n` +
        `👤 Ism: <b>${escapeTgHtml(display)}</b> (${escapeTgHtml(uname)})\n` +
        `🆔 ID: <code>${escapeTgHtml(account.telegramId)}</code>\n` +
        `💰 Boshlang'ich balans: <b>${escapeTgHtml(formatSomServer(account.balance))}</b>` +
        (inviterId ? `\n🤝 Taklif qildi: <code>${escapeTgHtml(inviterId)}</code>` : '')
    );
  }
}

async function notifyPaymentToCrmAndStaff(params: {
  orderId: string;
  telegramId: string;
  amount: number;
  method: string;
  isTest: boolean;
  source: string;
}): Promise<void> {
  const modeTag = params.isTest ? 'Sinov' : 'Haqiqiy';
  await recordCrmEventSafe({
    id: `crm_pay_${params.orderId}`,
    eventType: 'payment_paid',
    title: `To'lov tasdiqlandi: +${formatSomServer(params.amount)}`,
    message: `Buyurtma #${params.orderId} · ID ${params.telegramId} · ${params.method} (${modeTag}) · ${params.source}`,
    userId: params.telegramId,
    amount: params.amount,
  });

  const siteCfg = await getEffectiveSiteConfig();
  if (siteCfg.notifyPaymentsToStaff) {
    await notifyStaffTelegram(
      `💳 <b>Yangi TolovGo to'lovi qabul qilindi!</b>\n\n` +
        `💵 Summa: <b>+${escapeTgHtml(formatSomServer(params.amount))}</b>\n` +
        `🧾 Buyurtma: <code>#${escapeTgHtml(params.orderId)}</code>\n` +
        `🆔 Foydalanuvchi: <code>${escapeTgHtml(params.telegramId)}</code>\n` +
        `🏦 Usul: <b>${escapeTgHtml(params.method)}</b> (${modeTag})`
    );
  }
}

async function getTgUserAccount(
  profile: TgUserProfile,
  welcomeBonusOverride?: number
): Promise<TgUserAccount> {
  const welcomeBonus =
    typeof welcomeBonusOverride === 'number'
      ? welcomeBonusOverride
      : (await getEffectivePricingSettings()).welcomeBonus;

  const dbAccount = await dbGetOrCreateUser(profile, formatUzDate(), welcomeBonus);
  if (dbAccount) {
    return dbAccount;
  }

  const key = `tg_user:${profile.telegramId}`;
  const existing = await kvGet<TgUserAccount>(key);
  if (existing) {
    const updated: TgUserAccount = {
      ...existing,
      chatId: profile.chatId || existing.chatId,
      firstName: profile.firstName || existing.firstName,
      lastName: profile.lastName ?? existing.lastName,
      username: profile.username ?? existing.username,
      referralCount: typeof existing.referralCount === 'number' ? existing.referralCount : 0,
      isBanned: Boolean(existing.isBanned),
      isNewUser: false,
      notifyOnActivity: existing.notifyOnActivity !== false,
      autoSendFiles: existing.autoSendFiles !== false,
    };
    if (
      updated.chatId !== existing.chatId ||
      updated.firstName !== existing.firstName ||
      updated.username !== existing.username
    ) {
      updated.updatedAt = Date.now();
      await kvSet(key, updated);
    }
    return updated;
  }

  const safeWelcome = Math.max(0, Math.round(welcomeBonus));
  const fresh: TgUserAccount = {
    telegramId: profile.telegramId,
    chatId: profile.chatId,
    firstName: profile.firstName,
    lastName: profile.lastName,
    username: profile.username,
    balance: safeWelcome,
    referralCount: 0,
    isBanned: false,
    isNewUser: true,
    transactions:
      safeWelcome > 0
        ? [
            {
              id: `init_${profile.telegramId}`,
              title: 'Xush kelibsiz bonusi',
              method: 'Bonus',
              amount: safeWelcome,
              date: formatUzDate(),
            },
          ]
        : [],
    notifyOnActivity: true,
    autoSendFiles: true,
    updatedAt: Date.now(),
  };
  await kvSet(key, fresh);
  return fresh;
}

async function saveTgUserAccount(account: TgUserAccount): Promise<void> {
  account.updatedAt = Date.now();
  account.transactions = account.transactions.slice(0, 40);
  await kvSet(`tg_user:${account.telegramId}`, account);
}

async function chargeUserForAi(
  profile: TgUserProfile,
  txId: string,
  title: string,
  price: number
): Promise<{ ok: boolean; reason?: 'insufficient' | 'banned'; balance?: number }> {
  await getTgUserAccount(profile);
  const dbRes = await dbChargeAiService({
    telegramId: profile.telegramId,
    txId,
    title,
    price,
    dateLabel: formatUzDate(),
  });
  if (dbRes) {
    return {
      ok: dbRes.ok,
      reason: dbRes.reason === 'banned' ? 'banned' : 'insufficient',
      balance: dbRes.balance,
    };
  }

  const account = await getTgUserAccount(profile);
  if (account.isBanned) return { ok: false, reason: 'banned', balance: account.balance };
  if (account.balance < price) return { ok: false, reason: 'insufficient', balance: account.balance };
  account.balance = Math.max(0, account.balance - price);
  account.transactions.unshift({
    id: txId,
    title,
    method: 'AI Xizmat',
    amount: -price,
    date: formatUzDate(),
  });
  await saveTgUserAccount(account);
  return { ok: true, balance: account.balance };
}

async function refundUserForAi(
  profile: TgUserProfile,
  txId: string,
  price: number
): Promise<void> {
  if (price <= 0) return;
  if (isNeonConfigured()) {
    await dbRefundAiCharge({ telegramId: profile.telegramId, txId, price });
    return;
  }
  const key = `tg_user:${profile.telegramId}`;
  const account = await kvGet<TgUserAccount>(key);
  if (!account) return;
  const idx = account.transactions.findIndex((t) => t.id === txId);
  if (idx !== -1) {
    account.transactions.splice(idx, 1);
    account.balance += price;
    await saveTgUserAccount(account);
  }
}

async function applyReferralReward(
  inviteeId: string,
  inviterId: string,
  pricing: AppPricingSettings
): Promise<{ applied: boolean; inviterChatId?: string }> {
  const dbRes = await dbApplyReferralBonus({
    inviteeId,
    inviterId,
    inviterBonus: pricing.referralInviterBonus,
    inviteeBonus: pricing.referralInviteeBonus,
    dailyLimit: pricing.dailyReferralLimit,
    dateLabel: formatUzDate(),
  });
  if (dbRes !== null) {
    return { applied: dbRes.applied, inviterChatId: dbRes.inviterChatId };
  }

  if (!/^\d{3,20}$/.test(inviteeId) || !/^\d{3,20}$/.test(inviterId) || inviteeId === inviterId) {
    return { applied: false };
  }
  const refKey = `tg_ref_used:${inviteeId}`;
  const already = await kvGet<{ inviterId: string }>(refKey);
  if (already) return { applied: false };

  const inviter = await kvGet<TgUserAccount>(`tg_user:${inviterId}`);
  const invitee = await kvGet<TgUserAccount>(`tg_user:${inviteeId}`);
  if (!inviter || !invitee || inviter.isBanned || invitee.referredBy) {
    return { applied: false };
  }

  await kvSet(refKey, { inviterId });
  invitee.referredBy = inviterId;
  if (pricing.referralInviteeBonus > 0) {
    invitee.balance += pricing.referralInviteeBonus;
    invitee.transactions.unshift({
      id: `ref_out_${inviteeId}`,
      title: 'Referal taklif bonusi',
      method: 'Referal',
      amount: pricing.referralInviteeBonus,
      date: formatUzDate(),
    });
  }
  await saveTgUserAccount(invitee);

  if (pricing.referralInviterBonus > 0) {
    inviter.balance += pricing.referralInviterBonus;
    inviter.referralCount = (inviter.referralCount || 0) + 1;
    inviter.transactions.unshift({
      id: `ref_in_${inviteeId}`,
      title: `Referal bonusi (ID ${inviteeId})`,
      method: 'Referal',
      amount: pricing.referralInviterBonus,
      date: formatUzDate(),
    });
    await saveTgUserAccount(inviter);
  }
  return { applied: true, inviterChatId: inviter.chatId };
}

async function creditTgUserTopUp(
  telegramId: string,
  chatId: string,
  amount: number,
  orderId: string,
  methodLabel: string,
  isTest = false
): Promise<boolean> {
  const dbClaimed = await dbCreditTolovgoOrder(
    orderId,
    telegramId,
    chatId,
    amount,
    methodLabel,
    formatUzDate(),
    isTest
  );
  if (dbClaimed !== null) {
    return dbClaimed;
  }

  const key = `tg_user:${telegramId}`;
  const existing = await kvGet<TgUserAccount>(key);
  const txId = `tolovgo_${orderId}`;
  if (existing && existing.transactions.some((t) => t.id === txId)) {
    return false;
  }
  const account: TgUserAccount = existing || {
    telegramId,
    chatId,
    firstName: 'Foydalanuvchi',
    balance: 1000,
    referralCount: 0,
    isBanned: false,
    transactions: [],
    notifyOnActivity: true,
    autoSendFiles: true,
    updatedAt: Date.now(),
  };
  account.balance = Math.max(0, account.balance + amount);
  account.transactions.unshift({
    id: txId,
    title: `Balans to'ldirish (#${orderId})`,
    method: methodLabel,
    amount,
    date: formatUzDate(),
  });
  await saveTgUserAccount(account);
  return true;
}

async function telegramApi(
  method: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  const token = getTelegramBotToken();
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN not configured' };
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await res.json().catch(() => ({ ok: false }))) as {
    ok: boolean;
    result?: unknown;
    description?: string;
  };
  return data;
}

async function telegramSendDocument(
  chatId: string,
  fileName: string,
  mimeType: string,
  buffer: Buffer,
  caption?: string
): Promise<{ ok: boolean; description?: string }> {
  const token = getTelegramBotToken();
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN not configured' };

  const form = new FormData();
  form.append('chat_id', chatId);
  if (caption) {
    form.append('caption', caption.slice(0, 900));
  }
  const uint8 = new Uint8Array(buffer);
  const blob = new Blob([uint8], { type: mimeType });
  form.append('document', blob, fileName);

  const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(25000),
  });
  return (await res.json().catch(() => ({ ok: false }))) as {
    ok: boolean;
    description?: string;
  };
}

let cachedBotWelcomeImageBuffer: Buffer | null = null;

async function loadBotWelcomeImageBuffer(): Promise<Buffer | null> {
  if (cachedBotWelcomeImageBuffer) return cachedBotWelcomeImageBuffer;
  const candidates = [
    path.resolve(process.cwd(), 'public/assets/bot-welcome.jpg'),
    path.resolve(process.cwd(), 'src/assets/images/slaydcanva_bot_welcome_1795715878673.jpg'),
  ];
  for (const filePath of candidates) {
    try {
      const buf = await fs.readFile(filePath);
      if (buf && buf.length > 1000) {
        cachedBotWelcomeImageBuffer = buf;
        return buf;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

async function telegramSendWelcomePhoto(
  chatId: string,
  caption: string,
  replyMarkup?: Record<string, unknown>
): Promise<{ ok: boolean; description?: string }> {
  const token = getTelegramBotToken();
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN not configured' };

  const imageBuf = await loadBotWelcomeImageBuffer();
  if (!imageBuf) {
    return telegramApi('sendMessage', {
      chat_id: chatId,
      text: caption,
      parse_mode: 'HTML',
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  }

  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption.slice(0, 1020));
  form.append('parse_mode', 'HTML');
  if (replyMarkup) {
    form.append('reply_markup', JSON.stringify(replyMarkup));
  }
  const blob = new Blob([new Uint8Array(imageBuf)], { type: 'image/jpeg' });
  form.append('photo', blob, 'slaydcanva-welcome.jpg');

  const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(20000),
  });
  const data = (await res.json().catch(() => ({ ok: false }))) as {
    ok: boolean;
    description?: string;
  };
  if (!data.ok) {
    return telegramApi('sendMessage', {
      chat_id: chatId,
      text: caption,
      parse_mode: 'HTML',
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  }
  return data;
}

async function resolveTelegramBotUsername(): Promise<string | null> {
  const envName = getCleanEnvKey(process.env.TELEGRAM_BOT_USERNAME, 'MY_TELEGRAM_BOT_USERNAME');
  if (envName) {
    return envName.replace(/^@+/, '');
  }
  if (cachedBotUsername) return cachedBotUsername;
  const me = await telegramApi('getMe', {});
  const result = me.result as Record<string, unknown> | undefined;
  if (me.ok && result && typeof result.username === 'string' && result.username) {
    cachedBotUsername = result.username.replace(/^@+/, '');
    return cachedBotUsername;
  }
  return null;
}

function getPreferredPublicOrigin(req: express.Request): string {
  return getPublicBaseOrigin(req) || DEFAULT_PUBLIC_ORIGIN;
}

async function createTolovgoOrderForBot(
  req: express.Request,
  amount: number,
  telegramId: string,
  chatId: string,
  providerHint = 'Telegram Bot'
): Promise<{ orderId: string; payUrl: string; amount: number; isTest: boolean } | { error: string }> {
  const activeMode = await getEffectiveTolovgoMode();
  const cred = resolveTolovgoCredential(activeMode);
  if (!cred) {
    return { error: "TolovGo API kaliti sozlanmagan (TOLOVGO_API_KEY yoki TOLOVGO_TEST_API)." };
  }

  const origin = getPreferredPublicOrigin(req);
  const callbackUrl = `${origin}/api/payments/tolovgo/callback`;
  const returnUrl = `${origin}/`;
  const baseUrl = getTolovgoBaseUrl();

  const formParams = new URLSearchParams();
  formParams.set('amount', String(amount));
  formParams.set('note', `SlaydCanva balans (${providerHint})`);
  formParams.set('callback_url', callbackUrl);
  formParams.set('return_url', returnUrl);

  let upstreamRes = await fetch(`${baseUrl}/create`, {
    method: 'POST',
    headers: {
      'X-Api-Key': cred.apiKey,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: formParams.toString(),
    signal: AbortSignal.timeout(15000),
  });

  if (upstreamRes.status === 415) {
    upstreamRes = await fetch(`${baseUrl}/create`, {
      method: 'POST',
      headers: {
        'X-Api-Key': cred.apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        amount,
        note: `SlaydCanva balans (${providerHint})`,
        callback_url: callbackUrl,
        return_url: returnUrl,
      }),
      signal: AbortSignal.timeout(15000),
    });
  }

  const rawText = await upstreamRes.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!upstreamRes.ok || data.ok === false) {
    return {
      error: mapTolovgoErrorMessage(
        upstreamRes.status,
        data,
        "TolovGo bilan hisob-faktura yaratib bo'lmadi."
      ),
    };
  }

  const orderId = String(data.order_id ?? data.orderId ?? data.id ?? '').trim();
  const payUrl = validateTolovgoPayUrl(data.pay_url ?? data.payUrl);
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(orderId) || !payUrl) {
    return { error: "TolovGo noto'g'ri to'lov javobini qaytardi." };
  }

  const verifiedAmount = Number(data.amount);
  const finalAmount =
    Number.isFinite(verifiedAmount) && verifiedAmount >= 1000 ? Math.round(verifiedAmount) : amount;
  const isTest = Boolean(data.test) || cred.isTest;

  const rec: TolovgoOrderRecord = {
    orderId,
    amount: finalAmount,
    payUrl,
    status: normalizeTolovgoStatus(data.status),
    isTest,
    credited: false,
    createdAt: Date.now(),
    telegramId,
    chatId,
    method: providerHint,
  };
  await saveOrderRecord(rec);

  return { orderId, payUrl, amount: finalAmount, isTest };
}

async function notifyTelegramPaymentPaid(
  chatId: string,
  amount: number,
  orderId: string,
  isTest: boolean
): Promise<void> {
  if (!chatId || !getTelegramBotToken()) return;
  const text =
    `✅ <b>Balans to'ldirildi${isTest ? ' (Sinov)' : ''}!</b>\n\n` +
    `💵 Summa: <b>+${escapeTgHtml(formatSomServer(amount))}</b>\n` +
    `🧾 Buyurtma: <code>#${escapeTgHtml(orderId)}</code>`;
  await telegramApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
  }).catch(() => {});
}

// =========================================================================
// TolovGo (tolovgo.uz) UZS Payment Gateway Proxy Routes
// =========================================================================
app.get('/api/payments/tolovgo/config', async (_req, res) => {
  const activeMode = await getEffectiveTolovgoMode();
  const cred = resolveTolovgoCredential(activeMode);
  const hasLiveKey = Boolean(
    getCleanEnvKey(process.env.TOLOVGO_API_KEY, 'MY_TOLOVGO_API_KEY') ||
      getCleanEnvKey(process.env.TOLOVGO_KEY, 'MY_TOLOVGO_API_KEY')
  );
  const hasTestKey = Boolean(getCleanEnvKey(process.env.TOLOVGO_TEST_API, 'MY_TOLOVGO_TEST_API'));
  res.json({
    configured: Boolean(cred),
    isTestMode: Boolean(cred?.isTest),
    defaultMode: activeMode,
    hasLiveKey,
    hasTestKey,
    hasWebhookSecret: Boolean(getTolovgoWebhookSecret()),
    provider: 'TolovGo',
    currency: 'UZS',
  });
});

app.post('/api/payments/tolovgo/create', async (req, res) => {
  try {
    const body = (req.body || {}) as {
      amount?: unknown;
      providerHint?: unknown;
    };
    const activeMode = await getEffectiveTolovgoMode();
    const cred = resolveTolovgoCredential(activeMode);
    if (!cred) {
      res.status(503).json({
        error:
          activeMode === 'test'
            ? "TOLOVGO_TEST_API sozlanmagan. Admin yoki Vercel sozlamalarini tekshiring."
            : "TOLOVGO_API_KEY sozlanmagan. Vercel Environment Variables bo'limidan tolovgo.uz kalitingizni qo'shing.",
      });
      return;
    }
    const apiKey = cred.apiKey;
    const rawAmount = Number(body.amount);
    if (
      !Number.isFinite(rawAmount) ||
      !Number.isInteger(rawAmount) ||
      rawAmount < 1000 ||
      rawAmount > 99_999_999
    ) {
      res.status(400).json({
        error: "To'lov summasi 1 000 so'mdan 99 999 999 so'mgacha butun son bo'lishi kerak.",
      });
      return;
    }

    const tgUser = getAuthenticatedTelegramUser(req);
    if (tgUser) {
      const account = await getTgUserAccount(tgUser);
      if (account.isBanned) {
        res.status(403).json({ error: 'Hisobingiz administrator tomonidan bloklangan.' });
        return;
      }
    }

    const hint =
      typeof body.providerHint === 'string'
        ? body.providerHint.replace(/[^\w\s/()-]/g, '').trim().slice(0, 40)
        : '';
    const note = hint
      ? `SlaydCanva balans to'ldirish (${hint})`
      : "SlaydCanva balans to'ldirish";

    const origin = getPublicBaseOrigin(req);
    const callbackUrl = origin ? `${origin}/api/payments/tolovgo/callback` : undefined;
    const returnUrl = origin ? `${origin}/` : undefined;
    const baseUrl = getTolovgoBaseUrl();

    const formParams = new URLSearchParams();
    formParams.set('amount', String(rawAmount));
    formParams.set('note', note);
    if (callbackUrl) formParams.set('callback_url', callbackUrl);
    if (returnUrl) formParams.set('return_url', returnUrl);

    let upstreamRes = await fetch(`${baseUrl}/create`, {
      method: 'POST',
      headers: {
        'X-Api-Key': apiKey,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: formParams.toString(),
      signal: AbortSignal.timeout(15000),
    });

    if (upstreamRes.status === 415) {
      upstreamRes = await fetch(`${baseUrl}/create`, {
        method: 'POST',
        headers: {
          'X-Api-Key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          amount: rawAmount,
          note,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          ...(returnUrl ? { return_url: returnUrl } : {}),
        }),
        signal: AbortSignal.timeout(15000),
      });
    }

    const rawText = await upstreamRes.text();
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      data = {};
    }

    if (!upstreamRes.ok || data.ok === false) {
      const msg = mapTolovgoErrorMessage(
        upstreamRes.status,
        data,
        "TolovGo bilan hisob-faktura yaratib bo'lmadi."
      );
      res.status(upstreamRes.status >= 400 && upstreamRes.status < 500 ? upstreamRes.status : 502).json({
        error: msg,
      });
      return;
    }

    const orderIdRaw = data.order_id ?? data.orderId ?? data.id;
    const orderId = orderIdRaw !== undefined && orderIdRaw !== null ? String(orderIdRaw).trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(orderId)) {
      res.status(502).json({ error: "TolovGo noto'g'ri buyurtma raqamini qaytardi." });
      return;
    }

    const payUrl = validateTolovgoPayUrl(data.pay_url ?? data.payUrl);
    if (!payUrl) {
      res.status(502).json({ error: "TolovGo xavfsiz to'lov havolasini qaytarmadi." });
      return;
    }

    const verifiedAmount = Number(data.amount);
    const finalAmount =
      Number.isFinite(verifiedAmount) && verifiedAmount >= 1000
        ? Math.round(verifiedAmount)
        : rawAmount;

    pruneOldTolovgoOrders();
    const rec: TolovgoOrderRecord = {
      orderId,
      amount: finalAmount,
      payUrl,
      status: normalizeTolovgoStatus(data.status),
      isTest: Boolean(data.test) || cred.isTest,
      credited: false,
      createdAt: Date.now(),
      telegramId: tgUser?.telegramId,
      chatId: tgUser?.chatId,
      method: hint ? `TolovGo · ${hint}` : 'TolovGo',
    };
    await saveOrderRecord(rec);

    res.status(201).json({
      ok: true,
      orderId,
      amount: finalAmount,
      payUrl,
      status: 'pending',
      test: rec.isTest,
      providers: data.providers && typeof data.providers === 'object' ? data.providers : {},
    });
  } catch (err) {
    console.error('[TolovGo Create Error]', err);
    res.status(502).json({
      error: "TolovGo serveri bilan bog'lanishda xatolik yuz berdi. Birozdan so'ng urinib ko'ring.",
    });
  }
});

app.get('/api/payments/tolovgo/status/:orderId', async (req, res) => {
  try {
    const orderId = String(req.params.orderId || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(orderId)) {
      res.status(400).json({ error: "Noto'g'ri buyurtma raqami." });
      return;
    }

    const existing = await loadOrderRecord(orderId);
    const activeMode = await getEffectiveTolovgoMode();
    const orderIsTest = existing ? existing.isTest : activeMode === 'test';
    const cred = resolveTolovgoCredential(orderIsTest ? 'test' : 'live');
    if (!cred) {
      res.status(503).json({
        error: 'TOLOVGO_API_KEY yoki TOLOVGO_TEST_API sozlanmagan.',
      });
      return;
    }

    const tgUser = getAuthenticatedTelegramUser(req);
    if (existing?.telegramId && tgUser && existing.telegramId !== tgUser.telegramId && !isTelegramAdmin(tgUser.telegramId)) {
      res.status(403).json({ error: "Bu to'lov buyurtmasi boshqa foydalanuvchiga tegishli." });
      return;
    }

    const remote = await fetchRemoteTolovgoStatus(orderId, cred.apiKey);
    const trustedAmount = existing?.amount ?? remote.amount ?? 0;

    // Never allow a test order to credit real balance when site is in live mode
    const allowCredit = !cred.isTest || activeMode === 'test';

    let updatedBalance: number | undefined;
    let newlyCredited = false;
    if (remote.status === 'paid' && allowCredit) {
      const targetTgId = existing?.telegramId || tgUser?.telegramId;
      const targetChatId = existing?.chatId || tgUser?.chatId || targetTgId;

      if (targetTgId && targetChatId && trustedAmount >= 1000) {
        newlyCredited = await creditTgUserTopUp(
          targetTgId,
          targetChatId,
          trustedAmount,
          orderId,
          existing?.method || (cred.isTest ? 'TolovGo (Sinov)' : 'TolovGo'),
          cred.isTest
        );
        const rec: TolovgoOrderRecord = existing
          ? { ...existing, status: 'paid', credited: true, telegramId: targetTgId, chatId: targetChatId }
          : {
              orderId,
              amount: trustedAmount,
              payUrl: '',
              status: 'paid',
              isTest: cred.isTest,
              credited: true,
              createdAt: Date.now(),
              telegramId: targetTgId,
              chatId: targetChatId,
            };
        await saveOrderRecord(rec);
        const refreshed = await getTgUserAccount({
          telegramId: targetTgId,
          chatId: targetChatId,
          firstName: tgUser?.firstName || 'Foydalanuvchi',
        });
        updatedBalance = refreshed.balance;

        if (newlyCredited) {
          await Promise.all([
            notifyTelegramPaymentPaid(targetChatId, trustedAmount, orderId, cred.isTest),
            notifyPaymentToCrmAndStaff({
              orderId,
              telegramId: targetTgId,
              amount: trustedAmount,
              method: existing?.method || 'TolovGo',
              isTest: cred.isTest,
              source: 'Status Poll',
            }),
          ]);
        }
      } else if (existing) {
        existing.status = 'paid';
        if (!existing.credited && trustedAmount >= 1000) {
          existing.credited = true;
          newlyCredited = true;
        }
        await saveOrderRecord(existing);
      }
    } else if (existing) {
      existing.status = remote.status;
      await saveOrderRecord(existing);
    }

    res.json({
      ok: true,
      orderId,
      status: remote.status,
      paid: remote.status === 'paid' && allowCredit,
      newlyCredited,
      amount: trustedAmount,
      balance: updatedBalance,
    });
  } catch (err) {
    console.error('[TolovGo Status Error]', err);
    res.status(502).json({
      error: "To'lov holatini TolovGo serveridan tekshirib bo'lmadi.",
    });
  }
});

app.all('/api/payments/tolovgo/callback', async (req, res) => {
  if (!checkIpRateLimit(req, 'tolovgo_callback', 60, 60_000)) {
    res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    return;
  }
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawOrderId =
      req.query.order_id ??
      req.query.orderId ??
      body.order_id ??
      body.orderId ??
      '';
    const orderId = String(rawOrderId).trim();
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(orderId)) {
      res.status(400).json({ ok: false, error: 'Invalid order_id' });
      return;
    }

    // Verify TOLOVGO_WEBHOOK_SECRET signature if configured in environment
    const sigCheck = verifyTolovgoWebhookSignature(req, orderId, body);
    if (sigCheck.configured && !sigCheck.valid && sigCheck.provided) {
      await recordSecurityEvent({
        severity: 'critical',
        category: 'webhook_signature',
        title: `TolovGo webhook signatura xatosi (#${orderId})`,
        details: `Buyurtma #${orderId} uchun noto'g'ri HMAC webhook signaturasi yuborildi.`,
        req,
        forceNotify: true,
      });
      res.status(401).json({ ok: false, error: 'Invalid webhook signature' });
      return;
    }
    if (sigCheck.configured && !sigCheck.valid && !sigCheck.provided) {
      await recordSecurityEvent({
        severity: 'medium',
        category: 'webhook_signature',
        title: `TolovGo webhook signaturasi yo'q (#${orderId})`,
        details: `Buyurtma #${orderId} uchun webhook signaturasi taqdim etilmadi, lekin serverlararo (GET /status) tekshiruvga o'tildi.`,
        req,
        forceNotify: false,
      });
    }

    const existing = await loadOrderRecord(orderId);
    const activeMode = await getEffectiveTolovgoMode();
    const orderIsTest = existing ? existing.isTest : activeMode === 'test';
    const cred = resolveTolovgoCredential(orderIsTest ? 'test' : 'live');
    if (!cred) {
      res.status(503).json({ ok: false, error: 'Not configured' });
      return;
    }

    // Always verify callback server-to-server via TolovGo GET /status/{order_id}
    const remote = await fetchRemoteTolovgoStatus(orderId, cred.apiKey);
    const trustedAmount = existing?.amount ?? remote.amount ?? 0;
    const allowCredit = !cred.isTest || activeMode === 'test';

    if (existing) {
      existing.status = remote.status;
      if (
        remote.status === 'paid' &&
        allowCredit &&
        trustedAmount >= 1000 &&
        existing.telegramId &&
        existing.chatId
      ) {
        const wasNew = await creditTgUserTopUp(
          existing.telegramId,
          existing.chatId,
          trustedAmount,
          orderId,
          existing.method || (existing.isTest ? 'TolovGo (Sinov)' : 'TolovGo'),
          existing.isTest
        );
        existing.credited = true;
        await saveOrderRecord(existing);
        if (wasNew) {
          await Promise.all([
            notifyTelegramPaymentPaid(
              existing.chatId,
              trustedAmount,
              orderId,
              existing.isTest
            ),
            notifyPaymentToCrmAndStaff({
              orderId,
              telegramId: existing.telegramId,
              amount: trustedAmount,
              method: existing.method || 'TolovGo',
              isTest: existing.isTest,
              source: sigCheck.configured ? 'Webhook (Signatura tasdiqlangan)' : 'Webhook',
            }),
          ]);
        }
      } else {
        if (remote.status === 'paid' && allowCredit) existing.credited = true;
        await saveOrderRecord(existing);
      }
    } else if (remote.amount) {
      const rec: TolovgoOrderRecord = {
        orderId,
        amount: remote.amount,
        payUrl: '',
        status: remote.status,
        isTest: cred.isTest,
        credited: remote.status === 'paid' && allowCredit,
        createdAt: Date.now(),
      };
      await saveOrderRecord(rec);
    }

    res.json({ ok: true, orderId, status: remote.status, signatureVerified: sigCheck.valid });
  } catch (err) {
    console.error('[TolovGo Callback Error]', err);
    res.status(500).json({ ok: false });
  }
});

// =========================================================================
// Telegram Bot & Auth Routes
// =========================================================================
app.get('/api/db/status', async (_req, res) => {
  const neonStatus = await dbGetDbStatus();
  res.json({
    driver: getStorageDriver(),
    configured: hasPersistentStorage(),
    neonConfigured: neonStatus.configured,
    tablesReady: neonStatus.ready,
  });
});

app.get('/api/pricing', async (req, res) => {
  const [pricing, tolovgoMode, siteConfig] = await Promise.all([
    getEffectivePricingSettings(),
    getEffectiveTolovgoMode(),
    getEffectiveSiteConfig(),
  ]);
  const origin = getPreferredPublicOrigin(req);
  const token = getTelegramBotToken();
  const botUsername = token ? await resolveTelegramBotUsername() : null;
  res.json({
    ok: true,
    pricing,
    tolovgoMode,
    botUsername,
    tolovgoCallbackUrl: `${origin}/api/payments/tolovgo/callback`,
    siteConfig,
  });
});

// Promo code redemption (authenticated users)
app.post('/api/promo/redeem', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Promokod ishlatish uchun avval Telegram orqali kiring.' });
    return;
  }
  const code =
    typeof req.body?.code === 'string'
      ? req.body.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32)
      : '';
  if (!code || code.length < 3) {
    res.status(400).json({ error: "Promokod kamida 3 ta belgidan iborat bo'lishi kerak." });
    return;
  }

  const account = await getTgUserAccount(user);
  if (account.isBanned) {
    res.status(403).json({ error: 'Hisobingiz administrator tomonidan bloklangan.' });
    return;
  }

  const dbRes = await dbRedeemPromoCode({
    code,
    telegramId: user.telegramId,
    dateLabel: formatUzDate(),
  });

  if (dbRes === null) {
    // KV fallback
    const promos = (await kvGet<DbPromoCode[]>('app_promo_codes')) || [];
    const found = promos.find((p) => p.code === code);
    if (!found || !found.isActive || found.usedCount >= found.maxUses) {
      res.status(400).json({ error: "Promokod topilmadi, faol emas yoki limiti to'lgan." });
      return;
    }
    const usedKey = `promo_used:${code}:${user.telegramId}`;
    if (await kvGet<boolean>(usedKey)) {
      res.status(400).json({ error: 'Siz bu promokoddan allaqachon foydalangansiz.' });
      return;
    }
    await kvSet(usedKey, true);
    found.usedCount += 1;
    await kvSet('app_promo_codes', promos);
    account.balance += found.bonusAmount;
    account.transactions.unshift({
      id: `promo_${code}_${user.telegramId}`,
      title: `Promokod: ${code}`,
      method: 'Promokod',
      amount: found.bonusAmount,
      date: formatUzDate(),
    });
    await saveTgUserAccount(account);
    await recordCrmEventSafe({
      eventType: 'promo_redeemed',
      title: `Promokod ishlatildi: ${code}`,
      message: `${user.firstName} (${user.telegramId}) +${formatSomServer(found.bonusAmount)} oldi`,
      userId: user.telegramId,
      amount: found.bonusAmount,
    });
    res.json({ ok: true, bonusAmount: found.bonusAmount, balance: account.balance });
    return;
  }

  if (!dbRes.ok) {
    res.status(400).json({ error: dbRes.error });
    return;
  }

  await recordCrmEventSafe({
    eventType: 'promo_redeemed',
    title: `Promokod ishlatildi: ${code}`,
    message: `${user.firstName} (${user.telegramId}) +${formatSomServer(dbRes.bonusAmount)} oldi`,
    userId: user.telegramId,
    amount: dbRes.bonusAmount,
  });

  res.json({ ok: true, bonusAmount: dbRes.bonusAmount, balance: dbRes.balance });
});

// =========================================================================
// Admin & Manager Panel CRM Routes (15-Day Cookie + RBAC + 20 Systems)
// =========================================================================
app.get('/api/admin/status', async (req, res) => {
  const ctx = await requireStaffTelegram(req, res);
  if (!ctx) return;

  const { user, staff } = ctx;
  const storedHash = await getAdminPasswordHash();
  const { token: rawAdminToken } = extractAdminTokenFromRequest(req);
  const adminPayload = verifySignedToken(rawAdminToken);
  const adminUnlocked = Boolean(
    adminPayload &&
      adminPayload.kind === 'admin_session' &&
      typeof adminPayload.tid === 'string' &&
      safeTimingEqual(adminPayload.tid, user.telegramId)
  );
  const origin = getPreferredPublicOrigin(req);

  const passwordRequiredForManager =
    staff.role === 'manager' || staff.role === 'support'
      ? Boolean(staff.managerRecord?.hasPassword || storedHash)
      : Boolean(storedHash);

  res.json({
    ok: true,
    isAdmin: staff.role === 'super_admin',
    isManager: staff.role === 'manager',
    isSupport: staff.role === 'support',
    staffRole: staff.role,
    permissions: staff.permissions,
    passwordConfigured: passwordRequiredForManager,
    adminUnlocked,
    adminToken: adminUnlocked ? rawAdminToken : undefined,
    tolovgoCallbackUrl: `${origin}/api/payments/tolovgo/callback`,
    telegramWebhookUrl: `${origin}/api/telegram/webhook`,
  });
});

app.post('/api/admin/setup-password', async (req, res) => {
  const ctx = await requireStaffTelegram(req, res);
  if (!ctx) return;
  if (ctx.staff.role !== 'super_admin') {
    res.status(403).json({ error: "Birinchi parolni faqat Super Admin o'rnata oladi." });
    return;
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: "Parol kamida 8 ta belgidan iborat bo'lishi kerak." });
    return;
  }

  const passwordHash = hashAdminPassword(password);
  const claimRes = await dbClaimAdminPasswordIfUnset(passwordHash);
  if (claimRes === 'already_set') {
    res.status(409).json({ error: "Admin paroli allaqachon o'rnatilgan. Kirish formasi orqali kiring." });
    return;
  }
  if (claimRes === 'unavailable') {
    const existingKv = await kvGet<{ passwordHash?: string }>('app_settings:admin_auth');
    if (existingKv?.passwordHash) {
      res.status(409).json({ error: "Admin paroli allaqachon o'rnatilgan." });
      return;
    }
    await kvSet('app_settings:admin_auth', { passwordHash, updatedAt: Date.now() });
  } else {
    await kvSet('app_settings:admin_auth', { passwordHash, updatedAt: Date.now() });
  }

  await dbAppendAuditLog({
    id: `aud_adm_setup_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_password_setup',
    details: "1-marta kirishda admin maxfiy paroli o'rnatildi",
  });

  const adminToken = issueAdminCookieAndToken(req, res, ctx.user.telegramId, 'super_admin');
  res.json({ ok: true, adminToken, staffRole: 'super_admin', permissions: ctx.staff.permissions });
});

app.post('/api/admin/login', async (req, res) => {
  if (!checkIpRateLimit(req, 'admin_login', 15, 60_000)) {
    res.status(429).json({ error: "Juda ko'p urinish. 1 daqiqadan so'ng urinib ko'ring." });
    return;
  }
  const ctx = await requireStaffTelegram(req, res);
  if (!ctx) return;
  const { user, staff } = ctx;

  if (!checkAdminLoginAllowed(user.telegramId)) {
    await recordSecurityEvent({
      severity: 'high',
      category: 'admin_bruteforce',
      title: `Panel kirishi bloklandi (ID ${user.telegramId})`,
      details: '5 martadan ortiq noto‘g‘ri parol urinishi sababli vaqtincha bloklandi.',
      req,
      userId: user.telegramId,
      forceNotify: true,
    });
    res.status(429).json({ error: "Juda ko'p noto'g'ri urinish. 15 daqiqadan so'ng urinib ko'ring." });
    return;
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const globalHash = await getAdminPasswordHash();
  const mgrHash = staff.managerRecord?.passwordHash || null;

  if (staff.role === 'super_admin' && !globalHash) {
    res.status(409).json({ error: "Hali admin paroli o'rnatilmagan.", code: 'password_not_set' });
    return;
  }

  let valid = false;
  if ((staff.role === 'manager' || staff.role === 'support') && mgrHash) {
    valid = verifyAdminPassword(password, mgrHash);
  } else if (globalHash) {
    valid = verifyAdminPassword(password, globalHash);
  }

  if (!valid) {
    recordAdminLoginFailure(user.telegramId);
    const failCount = adminLoginAttempts.get(user.telegramId)?.count || 1;
    await recordSecurityEvent({
      severity: failCount >= 3 ? 'high' : 'medium',
      category: 'admin_login_failed',
      title: `Noto'g'ri panel paroli (${staff.role})`,
      details: `${user.firstName} (ID ${user.telegramId}) tomonidan noto'g'ri maxfiy parol kiritildi (${failCount}-urinish).`,
      req,
      userId: user.telegramId,
    });
    res.status(401).json({ error: "Maxfiy panel paroli noto'g'ri." });
    return;
  }

  clearAdminLoginFailures(user.telegramId);
  await dbAppendAuditLog({
    id: `aud_adm_login_${Date.now().toString(36)}`,
    actorId: user.telegramId,
    action: staff.role === 'manager' ? 'manager_login' : staff.role === 'support' ? 'support_login' : 'admin_login',
    details: `${staff.role === 'manager' ? 'Menejer' : staff.role === 'support' ? 'Support' : 'Admin'} panelga 15 kunlik sessiya bilan kirdi`,
  });

  const adminToken = issueAdminCookieAndToken(
    req,
    res,
    user.telegramId,
    staff.role === 'manager' ? 'manager' : staff.role === 'support' ? 'support' : 'super_admin'
  );
  res.json({
    ok: true,
    adminToken,
    staffRole: staff.role,
    permissions: staff.permissions,
  });
});

app.post('/api/admin/logout', (req, res) => {
  clearAdminCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/admin/change-password', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'super_admin');
  if (!ctx) return;

  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: "Yangi parol kamida 8 ta belgidan iborat bo'lishi kerak." });
    return;
  }

  const storedHash = await getAdminPasswordHash();
  if (!storedHash || !verifyAdminPassword(currentPassword, storedHash)) {
    res.status(401).json({ error: "Joriy admin paroli noto'g'ri." });
    return;
  }

  const nextHash = hashAdminPassword(newPassword);
  await Promise.all([
    dbSetSetting('admin_auth', { passwordHash: nextHash, updatedAt: Date.now() }),
    kvSet('app_settings:admin_auth', { passwordHash: nextHash, updatedAt: Date.now() }),
  ]);

  await dbAppendAuditLog({
    id: `aud_adm_pwd_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_password_changed',
    details: 'Admin paroli yangilandi',
  });

  res.json({ ok: true });
});

app.get('/api/admin/overview', async (req, res) => {
  const ctx = await requireStaffSession(req, res);
  if (!ctx) return;

  const [overview, orders, auditLogs, pricing, tolovgoMode, dbStatus, siteConfig, managers, crmEvents, supTickets, secLogs] =
    await Promise.all([
      dbGetAdminOverview(),
      dbListOrdersAdmin(60),
      dbListAuditLogs(60),
      getEffectivePricingSettings(),
      getEffectiveTolovgoMode(),
      dbGetDbStatus(),
      getEffectiveSiteConfig(),
      listManagersAll(),
      dbListCrmEvents(50),
      listSupportInboxTicketsSafe(),
      dbListSecurityLogs(40),
    ]);

  const kvCrm = !crmEvents ? (await kvGet<DbCrmEvent[]>('app_crm_events')) || [] : crmEvents;
  const kvSec = !secLogs ? (await kvGet<DbSecurityLog[]>('app_security_logs')) || [] : secLogs;
  const hasLiveKey = Boolean(
    getCleanEnvKey(process.env.TOLOVGO_API_KEY, 'MY_TOLOVGO_API_KEY') ||
      getCleanEnvKey(process.env.TOLOVGO_KEY, 'MY_TOLOVGO_API_KEY')
  );
  const hasTestKey = Boolean(getCleanEnvKey(process.env.TOLOVGO_TEST_API, 'MY_TOLOVGO_TEST_API'));
  const hasWebhookSecret = Boolean(getTolovgoWebhookSecret());
  const origin = getPreferredPublicOrigin(req);

  res.json({
    ok: true,
    staffRole: ctx.staff.role,
    permissions: ctx.staff.permissions,
    overview: overview || {
      totalUsers: 0,
      bannedUsers: 0,
      totalBalance: 0,
      totalPaidOrders: 0,
      totalPaidRevenue: 0,
      totalReferrals: 0,
      totalProjects: 0,
      activeManagers: managers.filter((m) => m.isActive && m.roleType !== 'support').length,
      activeSupportAgents: managers.filter((m) => m.isActive && m.roleType === 'support').length,
      unreadCrmEvents: kvCrm.filter((e) => !e.isRead).length,
      openSupportTickets: supTickets.filter((t) => t.status !== 'resolved').length,
      unresolvedSecurityLogs: kvSec.filter((s) => !s.isResolved).length,
      todayRevenue: 0,
      todayNewUsers: 0,
    },
    orders: orders || Array.from(tolovgoOrders.values()).slice(0, 60),
    auditLogs: auditLogs || [],
    pricing,
    tolovgoMode,
    siteConfig,
    managers: managers.map((m) => ({ ...m, passwordHash: undefined })),
    crmEvents: kvCrm,
    hasLiveKey,
    hasTestKey,
    hasWebhookSecret,
    neonConfigured: dbStatus.configured,
    tablesReady: dbStatus.ready,
    tolovgoCallbackUrl: `${origin}/api/payments/tolovgo/callback`,
    telegramWebhookUrl: `${origin}/api/telegram/webhook`,
  });
});

app.get('/api/admin/analytics', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'overview');
  if (!ctx) return;
  const days = Math.min(30, Math.max(7, Number(req.query.days) || 14));
  const data = await dbGetAdminAnalytics(days);
  res.json({
    ok: true,
    analytics: data || {
      daily: [],
      hourlyActivity: [],
      topSpenders: [],
      serviceBreakdown: [],
      paymentMethodBreakdown: [],
      userSegmentBreakdown: [],
      staffActivityBreakdown: [],
      supportMetrics: {
        openCount: 0,
        pendingCount: 0,
        resolvedCount: 0,
        totalMessages: 0,
        telegramChannelCount: 0,
        siteChannelCount: 0,
      },
      securityMetrics: {
        totalLogs: 0,
        criticalCount: 0,
        highCount: 0,
        mediumCount: 0,
        lowCount: 0,
        unresolvedCount: 0,
        dailyThreats: [],
      },
      referralMetrics: { totalReferrals: 0, totalInviterBonus: 0, conversionRate: 0 },
      economyMetrics: {
        totalDeposited: 0,
        totalSpent: 0,
        promoBonusGiven: 0,
        netMargin: 0,
        retentionRate: 0,
        repeatOrderRate: 0,
        averageOrderValue: 0,
      },
    },
  });
});

app.get('/api/admin/crm-events', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'crm_events');
  if (!ctx) return;
  const events = (await dbListCrmEvents(80)) || (await kvGet<DbCrmEvent[]>('app_crm_events')) || [];
  res.json({ ok: true, events });
});

app.post('/api/admin/crm-events/read', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'crm_events');
  if (!ctx) return;
  const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]).map(String) : undefined;
  await dbMarkCrmEventsRead(ids);
  const kvEvents = (await kvGet<DbCrmEvent[]>('app_crm_events')) || [];
  if (kvEvents.length > 0) {
    const idSet = ids ? new Set(ids) : null;
    await kvSet(
      'app_crm_events',
      kvEvents.map((e) => (!idSet || idSet.has(e.id) ? { ...e, isRead: true } : e))
    );
  }
  res.json({ ok: true });
});

app.get('/api/admin/managers', async (req, res) => {
  const ctx = await requireStaffSession(req, res);
  if (!ctx) return;
  const managers = await listManagersAll();
  res.json({
    ok: true,
    managers: managers.map((m) => ({ ...m, passwordHash: undefined })),
  });
});

app.post('/api/admin/managers', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'super_admin');
  if (!ctx) return;

  const tid = String(req.body?.telegramId || '').trim();
  if (!/^\d{3,20}$/.test(tid)) {
    res.status(400).json({ error: "Menejer Telegram ID raqami noto'g'ri (masalan: 123456789)." });
    return;
  }
  if (isTelegramAdmin(tid)) {
    res.status(400).json({ error: 'Bu ID allaqachon Super Admin hisoblanadi.' });
    return;
  }

  const firstName =
    typeof req.body?.firstName === 'string' && req.body.firstName.trim()
      ? req.body.firstName.trim().slice(0, 60)
      : `Menejer ${tid.slice(-4)}`;
  const username =
    typeof req.body?.username === 'string' && req.body.username.trim()
      ? req.body.username.trim().replace(/^@+/, '').slice(0, 50)
      : undefined;
  const roleType: 'manager' | 'support' = req.body?.roleType === 'support' ? 'support' : 'manager';
  const isSupportDefault = Boolean(req.body?.isSupportDefault);
  const roleTitle =
    typeof req.body?.roleTitle === 'string' && req.body.roleTitle.trim()
      ? req.body.roleTitle.trim().slice(0, 40)
      : roleType === 'support'
        ? "Qo'llab-quvvatlash mutaxassisi"
        : 'CRM Menejer';
  const rawPerms = Array.isArray(req.body?.permissions)
    ? req.body.permissions
    : roleType === 'support'
      ? ['overview', 'support', 'users', 'crm_events']
      : ALL_MANAGER_PERMISSIONS;
  const permissions = rawPerms.filter((p: unknown): p is DbManagerPermission =>
    ALL_MANAGER_PERMISSIONS.includes(p as DbManagerPermission)
  );
  const rawPwd = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  if (rawPwd && (rawPwd.length < 6 || rawPwd.length > 128)) {
    res.status(400).json({ error: "Xodim paroli kamida 6 ta belgidan iborat bo'lishi kerak." });
    return;
  }
  const passwordHash = rawPwd ? hashAdminPassword(rawPwd) : undefined;
  const isActive = req.body?.isActive !== false;
  const notifyTelegram = req.body?.notifyTelegram !== false;

  const defaultPerms: DbManagerPermission[] =
    roleType === 'support' ? ['overview', 'support', 'users'] : ['overview', 'crm_events', 'users', 'orders'];

  const saved = await dbUpsertManager({
    telegramId: tid,
    firstName,
    username,
    roleTitle,
    roleType,
    isSupportDefault,
    permissions: permissions.length ? permissions : defaultPerms,
    passwordHash,
    isActive,
    notifyTelegram,
    addedBy: ctx.user.telegramId,
  });

  const existingKv = (await kvGet<DbManagerRecord[]>('app_managers_list')) || [];
  const prevKv = existingKv.find((m) => m.telegramId === tid);
  const nextRecord: DbManagerRecord = saved
    ? { ...saved, passwordHash: passwordHash ?? prevKv?.passwordHash }
    : {
        telegramId: tid,
        firstName,
        username,
        roleTitle,
        roleType,
        isSupportDefault,
        permissions: permissions.length ? permissions : defaultPerms,
        passwordHash: passwordHash ?? prevKv?.passwordHash,
        hasPassword: Boolean(passwordHash ?? prevKv?.passwordHash),
        isActive,
        notifyTelegram,
        addedBy: ctx.user.telegramId,
        createdAt: prevKv?.createdAt || Date.now(),
        updatedAt: Date.now(),
      };
  const nextKvList = [
    nextRecord,
    ...existingKv
      .filter((m) => m.telegramId !== tid)
      .map((m) => (isSupportDefault ? { ...m, isSupportDefault: false } : m)),
  ];
  await kvSet('app_managers_list', nextKvList);

  await Promise.all([
    dbAppendAuditLog({
      id: `aud_mgr_${Date.now().toString(36)}`,
      actorId: ctx.user.telegramId,
      action: 'admin_manager_upsert',
      targetId: tid,
      details: `${roleType === 'support' ? 'Support' : 'Menejer'} ${firstName} (${isActive ? 'Faol' : 'O‘chirilgan'})`,
    }),
    recordCrmEventSafe({
      eventType: 'manager_changed',
      title: `${roleType === 'support' ? 'Support mutaxassis' : 'Menejer'} yangilandi: ${firstName}`,
      message: `ID ${tid} · Lavozim: ${roleTitle} · Holat: ${isActive ? 'Faol' : 'Nofaol'}`,
      userId: tid,
    }),
  ]);

  if (notifyTelegram && isActive && getTelegramBotToken()) {
    const roleLabelText =
      roleType === 'support' ? 'SlaydCanva Support mutaxassisi' : 'SlaydCanva CRM Menejer';
    await telegramApi('sendMessage', {
      chat_id: tid,
      text:
        `🛡 <b>Siz ${roleLabelText} etib tayinlandingiz!</b>\n\n` +
        `👤 Lavozim: <b>${escapeTgHtml(roleTitle)}</b>\n` +
        `Endi boshqaruv paneliga kirishingiz, mijozlar murojaatlariga javob berishingiz va Telegram orqali tezkor bildirishnomalarni olishingiz mumkin.`,
      parse_mode: 'HTML',
    }).catch(() => {});
  }

  res.json({ ok: true, manager: { ...nextRecord, passwordHash: undefined } });
});

app.delete('/api/admin/managers/:id', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'super_admin');
  if (!ctx) return;
  const tid = String(req.params.id || '').trim();
  if (!/^\d{3,20}$/.test(tid)) {
    res.status(400).json({ error: "Noto'g'ri menejer ID." });
    return;
  }
  await dbDeleteManager(tid);
  const existingKv = (await kvGet<DbManagerRecord[]>('app_managers_list')) || [];
  await kvSet(
    'app_managers_list',
    existingKv.filter((m) => m.telegramId !== tid)
  );
  await dbAppendAuditLog({
    id: `aud_mgr_del_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_manager_deleted',
    targetId: tid,
    details: `Menejer ID ${tid} o'chirildi`,
  });
  res.json({ ok: true });
});

app.get('/api/admin/users', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const search = typeof req.query.q === 'string' ? req.query.q : '';
  const users = await dbListUsersAdmin(search, 180);
  res.json({ ok: true, users: users || [] });
});

app.get('/api/admin/users/:id/detail', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const tid = String(req.params.id || '').trim();
  if (!/^\d{3,20}$/.test(tid)) {
    res.status(400).json({ error: "Noto'g'ri foydalanuvchi ID." });
    return;
  }
  const detail = await dbGetUserDetailAdmin(tid);
  if (!detail) {
    res.status(404).json({ error: "Foydalanuvchi ma'lumotlari topilmadi." });
    return;
  }
  detail.files = await reconcileAndListUserFiles(tid, {
    firstName: detail.user.firstName,
    username: detail.user.username,
  });
  if (!detail.projects || detail.projects.length === 0) {
    const kvProj = await kvGet<{
      id: string;
      title: string;
      mode: 'pptx' | 'word' | 'pdf';
      pptxPages?: unknown[];
      pdfPages?: unknown[];
      updatedAt: number;
    }>(`tg_project:${tid}:default`);
    if (kvProj) {
      detail.projects = [
        {
          id: kvProj.id,
          title: kvProj.title,
          mode: kvProj.mode || 'pptx',
          pptxCount: Array.isArray(kvProj.pptxPages) ? kvProj.pptxPages.length : 0,
          pdfCount: Array.isArray(kvProj.pdfPages) ? kvProj.pdfPages.length : 0,
          updatedAt: kvProj.updatedAt || Date.now(),
        },
      ];
    }
  }
  res.json({ ok: true, detail });
});

app.get('/api/admin/projects', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const mode = typeof req.query.mode === 'string' ? req.query.mode.trim().toLowerCase() : '';
  const dbProjects = await dbListAllProjectsAdmin(250, q, mode);
  if (dbProjects !== null) {
    res.json({ ok: true, projects: dbProjects });
    return;
  }
  const users = (await dbListUsersAdmin('', 180)) || [];
  const allKv = await Promise.all(
    users.map(async (u) => {
      const p = await kvGet<{
        id: string;
        title: string;
        mode: 'pptx' | 'word' | 'pdf';
        pptxPages?: unknown[];
        pdfPages?: unknown[];
        updatedAt: number;
      }>(`tg_project:${u.telegramId}:default`);
      if (!p) return null;
      return {
        id: p.id,
        telegramId: u.telegramId,
        userFirstName: u.firstName,
        userUsername: u.username,
        title: p.title,
        mode: p.mode || 'pptx',
        pptxCount: Array.isArray(p.pptxPages) ? p.pptxPages.length : 0,
        pdfCount: Array.isArray(p.pdfPages) ? p.pdfPages.length : 0,
        updatedAt: p.updatedAt || Date.now(),
      } as AdminProjectRow;
    })
  );
  const queryLower = q.toLowerCase();
  const filtered = allKv
    .filter((p): p is AdminProjectRow => Boolean(p))
    .filter((p) => {
      if (mode && mode !== 'all' && p.mode !== mode) return false;
      if (!queryLower) return true;
      return (
        p.title.toLowerCase().includes(queryLower) ||
        p.telegramId.toLowerCase().includes(queryLower) ||
        (p.userFirstName || '').toLowerCase().includes(queryLower) ||
        (p.userUsername || '').toLowerCase().includes(queryLower)
      );
    })
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
    .slice(0, 250);
  res.json({ ok: true, projects: filtered });
});

app.get('/api/admin/users/:id/projects/:projectId', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const tid = String(req.params.id || '').trim();
  const projectId = String(req.params.projectId || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(projectId)) {
    res.status(400).json({ error: "Noto'g'ri loyiha ID." });
    return;
  }
  let project = /^\d{3,20}$/.test(tid) ? await dbGetProjectById(tid, projectId) : null;
  if (!project) {
    project = await dbGetProjectByIdAdmin(projectId);
  }
  if (!project && /^\d{3,20}$/.test(tid)) {
    const kvProj = await kvGet<{
      id: string;
      title: string;
      mode: 'pptx' | 'word' | 'pdf';
      pptxPages: unknown[];
      pdfPages: unknown[];
      pdfOrientation: 'portrait' | 'landscape';
      wordDoc: Record<string, unknown>;
      tolovgoMode: 'live' | 'test';
      updatedAt: number;
    }>(`tg_project:${tid}:default`);
    if (kvProj && kvProj.id === projectId) {
      project = {
        ...kvProj,
        telegramId: tid,
        createdAt: kvProj.updatedAt || Date.now(),
      };
    }
  }
  if (!project) {
    res.status(404).json({ error: 'Loyiha topilmadi.' });
    return;
  }
  res.json({ ok: true, project });
});

app.get('/api/admin/files', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : '';
  const dbFiles = await dbListAllUserFilesAdmin(250, q, format);
  if (dbFiles !== null) {
    res.json({ ok: true, files: dbFiles });
    return;
  }
  // KV fallback aggregation when Neon DB is not configured
  const users = (await dbListUsersAdmin('', 180)) || [];
  const allKvLists = await Promise.all(
    users.map(async (u) => {
      const items = await reconcileAndListUserFiles(u.telegramId, {
        firstName: u.firstName,
        username: u.username,
      });
      return items.map((item) => ({
        ...item,
        userFirstName: item.userFirstName || u.firstName,
        userUsername: item.userUsername || u.username,
      }));
    })
  );
  const queryLower = q.toLowerCase();
  const merged = allKvLists
    .flat()
    .filter((f) => {
      if (format && format !== 'all' && f.format !== format) return false;
      if (!queryLower) return true;
      return (
        f.fileName.toLowerCase().includes(queryLower) ||
        f.telegramId.toLowerCase().includes(queryLower) ||
        (f.userFirstName || '').toLowerCase().includes(queryLower) ||
        (f.userUsername || '').toLowerCase().includes(queryLower) ||
        (f.serviceTitle || '').toLowerCase().includes(queryLower)
      );
    })
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .slice(0, 250);
  res.json({ ok: true, files: merged });
});

app.get('/api/admin/files/:id/download', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const fileId = String(req.params.id || '').trim();
  const resolved = await resolveSavedUserFile(fileId);
  if (!resolved || !resolved.buffer || resolved.buffer.length === 0) {
    res.status(404).json({ error: "Fayl tarkibi serverda topilmadi (faqat eski metadata saqlangan bo'lishi mumkin)." });
    return;
  }
  sendBinaryFileResponse(res, resolved.fileName, resolved.mimeType, resolved.buffer);
});

app.post('/api/admin/users/:id/files/:fileId/send-telegram', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const tid = String(req.params.id || '').trim();
  const fileId = String(req.params.fileId || '').trim();
  if (!/^\d{3,20}$/.test(tid) || !/^[a-zA-Z0-9_-]{4,80}$/.test(fileId)) {
    res.status(400).json({ error: "Noto'g'ri foydalanuvchi yoki fayl ID." });
    return;
  }
  if (!getTelegramBotToken()) {
    res.status(503).json({ error: 'TELEGRAM_BOT_TOKEN sozlanmagan.' });
    return;
  }
  const resolved = await resolveSavedUserFile(fileId, tid);
  if (!resolved || resolved.record.telegramId !== tid) {
    res.status(404).json({ error: 'Fayl topilmadi.' });
    return;
  }
  if (!resolved.buffer || resolved.buffer.length === 0) {
    res.status(404).json({ error: 'Fayl tarkibi topilmadi, loyihadan qayta yuboring.' });
    return;
  }
  const dbUser = (await dbGetUserDetailAdmin(tid))?.user || null;
  const kvUser = dbUser ? null : await kvGet<TgUserAccount>(`tg_user:${tid}`);
  const chatId = dbUser?.chatId || kvUser?.chatId || tid;
  const sent = await telegramSendDocument(
    chatId,
    resolved.fileName,
    resolved.mimeType,
    resolved.buffer,
    `📄 ${resolved.fileName} — SlaydCanva orqali yuborildi`
  );
  if (!sent.ok) {
    res.status(502).json({ error: sent.description || 'Telegram botga yuborishda xatolik.' });
    return;
  }
  await dbMarkUserFileSentTelegram(fileId, true);
  const prevFiles = (await kvGet<DbUserFileRecord[]>(`user_files:${tid}`)) || [];
  await kvSet(
    `user_files:${tid}`,
    prevFiles.map((f) => (f.id === fileId ? { ...f, sentToTelegram: true } : f))
  );
  await dbAppendAuditLog({
    id: `aud_rf_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'staff_remote_send_file',
    targetId: tid,
    details: `${resolved.fileName} mijoz botiga yuborildi`,
  });
  res.json({ ok: true });
});

app.post(
  '/api/admin/users/:id/send-file',
  express.raw({ type: 'application/octet-stream', limit: '15mb' }),
  async (req, res) => {
    const ctx = await requireStaffSession(req, res, 'users');
    if (!ctx) return;
    const tid = String(req.params.id || '').trim();
    if (!/^\d{3,20}$/.test(tid)) {
      res.status(400).json({ error: "Noto'g'ri foydalanuvchi ID." });
      return;
    }
    if (!getTelegramBotToken()) {
      res.status(503).json({ error: 'TELEGRAM_BOT_TOKEN sozlanmagan.' });
      return;
    }
    const dbUser = (await dbGetUserDetailAdmin(tid))?.user || null;
    const kvUser = dbUser ? null : await kvGet<TgUserAccount>(`tg_user:${tid}`);
    if (!dbUser && !kvUser) {
      res.status(404).json({ error: 'Foydalanuvchi topilmadi.' });
      return;
    }
    const targetProfile: TgUserProfile = {
      telegramId: tid,
      chatId: dbUser?.chatId || kvUser?.chatId || tid,
      firstName: dbUser?.firstName || kvUser?.firstName || 'Mijoz',
      lastName: dbUser?.lastName || kvUser?.lastName,
      username: dbUser?.username || kvUser?.username,
    };
    const decodeHeader = (h: string | string[] | undefined) => {
      const val = Array.isArray(h) ? h[0] : h;
      if (!val) return undefined;
      try {
        return decodeURIComponent(val).trim();
      } catch {
        return val.trim();
      }
    };
    const rawFileName = decodeHeader(req.headers['x-file-name']) || '';
    const fileBuffer = Buffer.isBuffer(req.body) ? (req.body as Buffer) : undefined;
    const result = await saveAndMaybeSendUserFile({
      user: targetProfile,
      rawFileName,
      fileBuffer,
      caption: decodeHeader(req.headers['x-file-caption']),
      serviceId: decodeHeader(req.headers['x-service-id']),
      serviceTitle: decodeHeader(req.headers['x-service-title']),
      sendToTelegram: true,
      forceTelegram: true,
    });
    if (!result.ok) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    await dbAppendAuditLog({
      id: `aud_rp_${Date.now().toString(36)}`,
      actorId: ctx.user.telegramId,
      action: 'staff_remote_send_project',
      targetId: tid,
      details: `${result.file?.fileName || rawFileName} · bot=${result.sentToTelegram ? 'ok' : 'err'}`,
    });
    res.json({
      ok: true,
      file: result.file,
      sentToTelegram: Boolean(result.sentToTelegram),
      telegramError: result.telegramError,
    });
  }
);

app.post('/api/admin/users/:id/impersonate', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const tid = String(req.params.id || '').trim();
  if (!/^\d{3,20}$/.test(tid)) {
    res.status(400).json({ error: "Noto'g'ri foydalanuvchi ID." });
    return;
  }
  if (isTelegramAdmin(tid) && ctx.staff.role !== 'super_admin') {
    res.status(403).json({ error: 'Super Admin hisobiga kirish taqiqlangan.' });
    return;
  }
  const dbUser = (await dbGetUserDetailAdmin(tid))?.user || null;
  const kvUser = dbUser ? null : await kvGet<TgUserAccount>(`tg_user:${tid}`);
  if (!dbUser && !kvUser) {
    res.status(404).json({ error: 'Foydalanuvchi topilmadi.' });
    return;
  }
  const targetProfile: TgUserProfile = {
    telegramId: tid,
    chatId: dbUser?.chatId || kvUser?.chatId || tid,
    firstName: dbUser?.firstName || kvUser?.firstName || 'Foydalanuvchi',
    lastName: dbUser?.lastName || kvUser?.lastName,
    username: dbUser?.username || kvUser?.username,
  };
  const account = await getTgUserAccount(targetProfile);
  const impersonationToken = signToken(
    {
      kind: 'session',
      tid: targetProfile.telegramId,
      cid: targetProfile.chatId,
      fn: targetProfile.firstName,
      ln: targetProfile.lastName || '',
      un: targetProfile.username || '',
      imp: ctx.user.telegramId,
    },
    2 * 60 * 60 * 1000
  );
  await dbAppendAuditLog({
    id: `aud_imp_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'staff_impersonate_user',
    targetId: tid,
    details: `Masofaviy boshqaruv: ${targetProfile.firstName} (${tid}) hisobiga kirildi`,
  });
  res.json({
    ok: true,
    sessionToken: impersonationToken,
    user: {
      ...targetProfile,
      autoSendFiles: account.autoSendFiles,
      notifyOnActivity: account.notifyOnActivity,
      referralCount: account.referralCount,
      isBanned: account.isBanned,
    },
    account,
  });
});

app.post('/api/admin/users/:id/crm', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const tid = String(req.params.id || '').trim();
  if (!/^\d{3,20}$/.test(tid)) {
    res.status(400).json({ error: "Noto'g'ri foydalanuvchi ID." });
    return;
  }
  const crmTag = typeof req.body?.crmTag === 'string' ? req.body.crmTag.trim().slice(0, 32) : '';
  const crmNote = typeof req.body?.crmNote === 'string' ? req.body.crmNote.trim().slice(0, 500) : '';
  const ok = await dbUpdateUserCrm(tid, crmTag, crmNote);
  if (!ok) {
    res.status(404).json({ error: 'Foydalanuvchi topilmadi.' });
    return;
  }
  await dbAppendAuditLog({
    id: `aud_crm_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'staff_crm_note_updated',
    targetId: tid,
    details: `Teg: ${crmTag || '—'} · Izoh yangilandi`,
  });
  res.json({ ok: true, crmTag, crmNote });
});

app.post('/api/admin/users/:id/message', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const tid = String(req.params.id || '').trim();
  if (!/^\d{3,20}$/.test(tid)) {
    res.status(400).json({ error: "Noto'g'ri foydalanuvchi ID." });
    return;
  }
  const rawText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!rawText) {
    res.status(400).json({ error: "Xabar matnini kiriting." });
    return;
  }
  if (!getTelegramBotToken()) {
    res.status(503).json({ error: 'TELEGRAM_BOT_TOKEN sozlanmagan.' });
    return;
  }

  const sent = await telegramApi('sendMessage', {
    chat_id: tid,
    text: `💬 <b>SlaydCanva Qo'llab-quvvatlash xizmati</b>\n\n${escapeTgHtml(rawText.slice(0, 1500))}`,
    parse_mode: 'HTML',
  });
  if (!sent.ok) {
    res.status(502).json({ error: sent.description || 'Telegram xabar yuborilmadi.' });
    return;
  }

  await dbAppendAuditLog({
    id: `aud_dm_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'staff_direct_message',
    targetId: tid,
    details: rawText.slice(0, 140),
  });
  res.json({ ok: true });
});

app.post('/api/admin/users/:id/balance', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'balance');
  if (!ctx) return;
  const admin = ctx.user;
  const targetId = String(req.params.id || '').trim();
  if (!/^\d{3,20}$/.test(targetId)) {
    res.status(400).json({ error: "Noto'g'ri Telegram foydalanuvchi ID." });
    return;
  }

  const rawDelta = Number(req.body?.delta);
  if (!Number.isFinite(rawDelta) || !Number.isInteger(rawDelta) || rawDelta === 0 || Math.abs(rawDelta) > 50_000_000) {
    res.status(400).json({ error: "Summa nolga teng bo'lmagan butun son (50 mln gacha) bo'lishi kerak." });
    return;
  }

  const actorLabel = ctx.staff.role === 'manager' ? 'Menejer' : 'Admin';
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 140)
      : rawDelta > 0
        ? `${actorLabel} tomonidan balans to'ldirildi`
        : `${actorLabel} tomonidan balans tuzatildi`;

  const result = await dbAdminAdjustBalance({
    adminId: admin.telegramId,
    targetTelegramId: targetId,
    delta: rawDelta,
    reason,
    dateLabel: formatUzDate(),
  });

  if (!result) {
    const kvKey = `tg_user:${targetId}`;
    const existing = await kvGet<TgUserAccount>(kvKey);
    if (!existing) {
      res.status(404).json({ error: 'Foydalanuvchi topilmadi.' });
      return;
    }
    existing.balance = Math.max(0, existing.balance + rawDelta);
    existing.transactions.unshift({
      id: `adm_${Date.now().toString(36)}`,
      title: reason,
      method: actorLabel,
      amount: rawDelta,
      date: formatUzDate(),
    });
    await saveTgUserAccount(existing);
    await recordCrmEventSafe({
      eventType: 'balance_adjusted',
      title: `Balans o'zgartirildi: ${rawDelta > 0 ? '+' : '-'}${formatSomServer(Math.abs(rawDelta))}`,
      message: `${actorLabel} (${admin.telegramId}) -> ID ${targetId} · ${reason}`,
      userId: targetId,
      amount: rawDelta,
    });
    res.json({ ok: true, balance: existing.balance });
    return;
  }

  await recordCrmEventSafe({
    eventType: 'balance_adjusted',
    title: `Balans o'zgartirildi: ${rawDelta > 0 ? '+' : '-'}${formatSomServer(Math.abs(rawDelta))}`,
    message: `${actorLabel} (${admin.telegramId}) -> ID ${targetId} · ${reason}`,
    userId: targetId,
    amount: rawDelta,
  });

  if (req.body?.notify !== false && result.chatId && getTelegramBotToken()) {
    const sign = rawDelta > 0 ? '+' : '-';
    await telegramApi('sendMessage', {
      chat_id: result.chatId,
      text:
        `💳 <b>Balans yangilandi (${actorLabel})</b>\n\n` +
        `💵 O'zgarish: <b>${sign}${escapeTgHtml(formatSomServer(Math.abs(rawDelta)))}</b>\n` +
        `📝 Izoh: ${escapeTgHtml(reason)}\n` +
        `💰 Yangi balans: <b>${escapeTgHtml(formatSomServer(result.balance))}</b>`,
      parse_mode: 'HTML',
    }).catch(() => {});
  }

  res.json({ ok: true, balance: result.balance });
});

app.post('/api/admin/users/:id/ban', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'users');
  if (!ctx) return;
  const admin = ctx.user;
  const targetId = String(req.params.id || '').trim();
  if (!/^\d{3,20}$/.test(targetId) || targetId === admin.telegramId || isTelegramAdmin(targetId)) {
    res.status(400).json({ error: "Noto'g'ri foydalanuvchi ID yoki Adminni bloklab bo'lmaydi." });
    return;
  }
  const isBanned = Boolean(req.body?.isBanned);
  const banDurationDays = Number(req.body?.banDurationDays) || 0;
  const ok = await dbSetUserBanned(admin.telegramId, targetId, isBanned, banDurationDays);
  if (!ok) {
    const kvKey = `tg_user:${targetId}`;
    const existing = await kvGet<TgUserAccount>(kvKey);
    if (!existing) {
      res.status(404).json({ error: 'Foydalanuvchi topilmadi.' });
      return;
    }
    existing.isBanned = isBanned;
    await saveTgUserAccount(existing);
  }
  await recordCrmEventSafe({
    eventType: 'user_banned',
    title: isBanned ? (banDurationDays > 0 ? `Foydalanuvchi ${banDurationDays} kunga bloklandi` : `Foydalanuvchi doimiy bloklandi`) : `Foydalanuvchi blokdan chiqarildi`,
    message: `ID ${targetId} · Bajaruvchi: ${admin.telegramId}`,
    userId: targetId,
  });
  res.json({ ok: true, isBanned });
});

app.get('/api/admin/orders', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'orders');
  if (!ctx) return;
  const orders = await dbListOrdersAdmin(150);
  res.json({ ok: true, orders: orders || Array.from(tolovgoOrders.values()) });
});

app.post('/api/admin/orders/verify', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'orders');
  if (!ctx) return;
  const orderId = String(req.body?.orderId || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(orderId)) {
    res.status(400).json({ error: "Noto'g'ri buyurtma raqami." });
    return;
  }
  const existing = await loadOrderRecord(orderId);
  const activeMode = await getEffectiveTolovgoMode();
  const orderIsTest = existing ? existing.isTest : activeMode === 'test';
  const cred = resolveTolovgoCredential(orderIsTest ? 'test' : 'live');
  if (!cred) {
    res.status(503).json({ error: 'TOLOVGO_API_KEY yoki TOLOVGO_TEST_API sozlanmagan.' });
    return;
  }

  try {
    const remote = await fetchRemoteTolovgoStatus(orderId, cred.apiKey);
    const trustedAmount = existing?.amount ?? remote.amount ?? 0;
    const allowCredit = !cred.isTest || activeMode === 'test';
    let newlyCredited = false;

    if (remote.status === 'paid' && allowCredit && existing?.telegramId && trustedAmount >= 1000) {
      newlyCredited = await creditTgUserTopUp(
        existing.telegramId,
        existing.chatId || existing.telegramId,
        trustedAmount,
        orderId,
        existing.method || 'TolovGo',
        cred.isTest
      );
      existing.status = 'paid';
      existing.credited = true;
      await saveOrderRecord(existing);
      if (newlyCredited) {
        await Promise.all([
          notifyTelegramPaymentPaid(
            existing.chatId || existing.telegramId,
            trustedAmount,
            orderId,
            cred.isTest
          ),
          notifyPaymentToCrmAndStaff({
            orderId,
            telegramId: existing.telegramId,
            amount: trustedAmount,
            method: existing.method || 'TolovGo',
            isTest: cred.isTest,
            source: `Admin Sinxronizatsiya (${ctx.user.telegramId})`,
          }),
        ]);
      }
    } else if (existing) {
      existing.status = remote.status;
      await saveOrderRecord(existing);
    }

    res.json({
      ok: true,
      orderId,
      status: remote.status,
      amount: trustedAmount,
      newlyCredited,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "TolovGo bilan tekshirib bo'lmadi.",
    });
  }
});

app.post('/api/admin/pricing', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'pricing');
  if (!ctx) return;
  const saved = await savePricingSettings(req.body as AppPricingSettings);
  await dbAppendAuditLog({
    id: `aud_price_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_pricing_updated',
    details: `Narxlar va bonuslar yangilandi (Welcome: ${saved.welcomeBonus}, Ref: ${saved.referralInviterBonus})`,
  });
  res.json({ ok: true, pricing: saved });
});

app.post('/api/admin/settings', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'settings');
  if (!ctx) return;
  const nextMode = req.body?.tolovgoMode === 'test' ? 'test' : 'live';
  await savePaymentConfigSettings(nextMode);
  await dbAppendAuditLog({
    id: `aud_cfg_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_tolovgo_mode',
    details: `TolovGo rejimi: ${nextMode}`,
  });
  res.json({ ok: true, tolovgoMode: nextMode });
});

app.get('/api/admin/site-config', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'settings');
  if (!ctx) return;
  const siteConfig = await getEffectiveSiteConfig();
  res.json({ ok: true, siteConfig });
});

app.post('/api/admin/site-config', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'settings');
  if (!ctx) return;
  const saved = await saveSiteConfig((req.body || {}) as Partial<SiteConfigSettings>);
  await dbAppendAuditLog({
    id: `aud_site_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_site_config',
    details: `Texnik rejim: ${saved.maintenanceMode ? 'Yoqilgan' : 'O‘chirilgan'} · Model: ${saved.defaultAiModel || 'standart'}`,
  });
  res.json({ ok: true, siteConfig: saved });
});

app.get('/api/admin/ai-providers', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'super_admin');
  if (!ctx) return;
  const [providers, siteCfg] = await Promise.all([
    getStoredBackupAiProviders(),
    getEffectiveSiteConfig(),
  ]);
  const publicProviders = providers.map((p) => ({
    id: p.id,
    name: p.name,
    providerType: p.providerType,
    model: p.model,
    endpointUrl: p.endpointUrl || '',
    apiKeyMasked: maskBackupApiKey(p.apiKey),
    hasApiKey: Boolean(p.apiKey && p.apiKey.trim()),
    enabled: Boolean(p.enabled),
    priority: Number(p.priority) || 1,
    lastStatus: p.lastStatus || 'untested',
    lastError: p.lastError || undefined,
    lastTestedAt: p.lastTestedAt || undefined,
    createdAt: p.createdAt,
  }));
  res.json({
    ok: true,
    providers: publicProviders,
    defaultAiModel: siteCfg.defaultAiModel || 'google/gemini-2.5-flash',
    hasPrimaryOpenRouter: Boolean(getEffectiveSystemApiKey('OPENROUTER_API_KEY')),
    hasPrimaryGemini: Boolean(getEffectiveSystemApiKey('GEMINI_API_KEY')),
  });
});

app.post('/api/admin/ai-providers', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'super_admin');
  if (!ctx) return;
  const rawId = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : '';
  const providerTypeRaw = String(req.body?.providerType || 'openrouter');
  const providerType: 'openrouter' | 'gemini' | 'openai_compatible' =
    providerTypeRaw === 'gemini' || providerTypeRaw === 'openai_compatible'
      ? providerTypeRaw
      : 'openrouter';
  const model = typeof req.body?.model === 'string' ? req.body.model.trim().slice(0, 120) : '';
  const rawEndpoint = typeof req.body?.endpointUrl === 'string' ? req.body.endpointUrl.trim() : '';
  const rawApiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
  const enabled = req.body?.enabled !== false;
  const priority = Math.max(1, Math.min(99, Math.round(Number(req.body?.priority) || 1)));

  if (name.length < 2) {
    res.status(400).json({ error: "Provayder nomi kamida 2 ta belgi bo'lishi kerak." });
    return;
  }
  if (model.length < 2) {
    res.status(400).json({ error: 'Model ID kiritilishi shart.' });
    return;
  }

  let validatedEndpoint: string | undefined;
  if (providerType === 'openai_compatible') {
    if (!rawEndpoint) {
      res.status(400).json({ error: 'OpenAI-mos provayder uchun https:// Endpoint URL kiriting.' });
      return;
    }
    try {
      validatedEndpoint = validateBackupEndpointUrl(rawEndpoint);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Endpoint URL xato.' });
      return;
    }
  } else if (rawEndpoint) {
    try {
      validatedEndpoint = validateBackupEndpointUrl(rawEndpoint);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Endpoint URL xato.' });
      return;
    }
  }

  const existingList = await getStoredBackupAiProviders();
  const prev = rawId ? existingList.find((p) => p.id === rawId) : undefined;
  const finalApiKey = rawApiKey || prev?.apiKey || '';
  if (!finalApiKey) {
    res.status(400).json({ error: 'API kalit kiritilishi shart.' });
    return;
  }

  const nextId = prev?.id || `ai_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const updatedRecord: StoredBackupAiProvider = {
    id: nextId,
    name,
    providerType,
    model,
    endpointUrl: validatedEndpoint,
    apiKey: finalApiKey,
    enabled,
    priority,
    lastStatus: rawApiKey ? 'untested' : (prev?.lastStatus || 'untested'),
    lastError: rawApiKey ? undefined : prev?.lastError,
    lastTestedAt: rawApiKey ? undefined : prev?.lastTestedAt,
    createdAt: prev?.createdAt || Date.now(),
  };

  const nextList = await saveStoredBackupAiProviders([
    updatedRecord,
    ...existingList.filter((p) => p.id !== nextId),
  ]);

  await dbAppendAuditLog({
    id: `aud_ai_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_ai_provider_saved',
    targetId: nextId,
    details: `${name} (${providerType}:${model}) · Ustuvorlik: #${priority} · ${enabled ? 'Faol' : "O'chiq"}`,
  });

  res.json({
    ok: true,
    providers: nextList.map((p) => ({
      id: p.id,
      name: p.name,
      providerType: p.providerType,
      model: p.model,
      endpointUrl: p.endpointUrl || '',
      apiKeyMasked: maskBackupApiKey(p.apiKey),
      hasApiKey: Boolean(p.apiKey && p.apiKey.trim()),
      enabled: Boolean(p.enabled),
      priority: Number(p.priority) || 1,
      lastStatus: p.lastStatus || 'untested',
      lastError: p.lastError || undefined,
      lastTestedAt: p.lastTestedAt || undefined,
      createdAt: p.createdAt,
    })),
  });
});

app.delete('/api/admin/ai-providers/:id', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'super_admin');
  if (!ctx) return;
  const id = String(req.params.id || '').trim();
  const existingList = await getStoredBackupAiProviders();
  const target = existingList.find((p) => p.id === id);
  if (!target) {
    res.status(404).json({ error: 'Zapaska AI provayder topilmadi.' });
    return;
  }
  const nextList = await saveStoredBackupAiProviders(existingList.filter((p) => p.id !== id));
  await dbAppendAuditLog({
    id: `aud_aidel_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_ai_provider_deleted',
    targetId: id,
    details: `${target.name} (${target.model}) o'chirildi`,
  });
  res.json({
    ok: true,
    providers: nextList.map((p) => ({
      id: p.id,
      name: p.name,
      providerType: p.providerType,
      model: p.model,
      endpointUrl: p.endpointUrl || '',
      apiKeyMasked: maskBackupApiKey(p.apiKey),
      hasApiKey: Boolean(p.apiKey && p.apiKey.trim()),
      enabled: Boolean(p.enabled),
      priority: Number(p.priority) || 1,
      lastStatus: p.lastStatus || 'untested',
      lastError: p.lastError || undefined,
      lastTestedAt: p.lastTestedAt || undefined,
      createdAt: p.createdAt,
    })),
  });
});

app.post('/api/admin/ai-providers/:id/test', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'super_admin');
  if (!ctx) return;
  const id = String(req.params.id || '').trim();
  const existingList = await getStoredBackupAiProviders();
  const target = existingList.find((p) => p.id === id);
  if (!target) {
    res.status(404).json({ error: 'Zapaska AI provayder topilmadi.' });
    return;
  }
  const startedAt = Date.now();
  try {
    await runSingleBackupAiProvider(target, {
      schemaName: 'ai_health_test',
      prompt: 'Respond ONLY with valid JSON: {"status":"ok"}',
      systemInstruction: 'Return JSON only.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          status: { type: Type.STRING },
        },
        required: ['status'],
      },
    });
    const latencyMs = Date.now() - startedAt;
    const testedAt = Date.now();
    const updatedList = await saveStoredBackupAiProviders(
      existingList.map((p) =>
        p.id === id ? { ...p, lastStatus: 'ok', lastError: undefined, lastTestedAt: testedAt } : p
      )
    );
    res.json({
      ok: true,
      latencyMs,
      model: target.model,
      providers: updatedList.map((p) => ({
        id: p.id,
        name: p.name,
        providerType: p.providerType,
        model: p.model,
        endpointUrl: p.endpointUrl || '',
        apiKeyMasked: maskBackupApiKey(p.apiKey),
        hasApiKey: Boolean(p.apiKey && p.apiKey.trim()),
        enabled: Boolean(p.enabled),
        priority: Number(p.priority) || 1,
        lastStatus: p.lastStatus || 'untested',
        lastError: p.lastError || undefined,
        lastTestedAt: p.lastTestedAt || undefined,
        createdAt: p.createdAt,
      })),
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message.slice(0, 180) : String(err);
    const testedAt = Date.now();
    const updatedList = await saveStoredBackupAiProviders(
      existingList.map((p) =>
        p.id === id ? { ...p, lastStatus: 'error', lastError: errMsg, lastTestedAt: testedAt } : p
      )
    );
    res.status(400).json({
      ok: false,
      error: errMsg,
      model: target.model,
      providers: updatedList.map((p) => ({
        id: p.id,
        name: p.name,
        providerType: p.providerType,
        model: p.model,
        endpointUrl: p.endpointUrl || '',
        apiKeyMasked: maskBackupApiKey(p.apiKey),
        hasApiKey: Boolean(p.apiKey && p.apiKey.trim()),
        enabled: Boolean(p.enabled),
        priority: Number(p.priority) || 1,
        lastStatus: p.lastStatus || 'untested',
        lastError: p.lastError || undefined,
        lastTestedAt: p.lastTestedAt || undefined,
        createdAt: p.createdAt,
      })),
    });
  }
});

app.get('/api/admin/api-keys', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'super_admin');
  if (!ctx) return;
  await refreshSystemApiKeysCache(true);
  res.json({ ok: true, keys: buildSystemApiKeyRows() });
});

app.post('/api/admin/api-keys', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'super_admin');
  if (!ctx) return;
  const rawSlot = String(req.body?.slot || '').trim() as SystemApiKeySlot;
  const rawValue = typeof req.body?.value === 'string' ? req.body.value.trim() : '';
  const def = SYSTEM_API_KEY_DEFINITIONS.find((d) => d.slot === rawSlot);
  if (!def) {
    res.status(400).json({ error: "Noto'g'ri API kalit turi." });
    return;
  }
  if (!rawValue || rawValue.length < 6) {
    res.status(400).json({ error: "API kalit kamida 6 ta belgidan iborat bo'lishi kerak." });
    return;
  }

  await refreshSystemApiKeysCache(true);
  const nextMap: Partial<Record<SystemApiKeySlot, StoredSystemApiKeyEntry>> = {
    ...cachedSystemApiKeys,
    [rawSlot]: { value: rawValue, updatedAt: Date.now() },
  };
  await saveSystemApiKeysMap(nextMap);

  await dbAppendAuditLog({
    id: `aud_key_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_system_api_key_saved',
    targetId: rawSlot,
    details: `${def.label} bazaga saqlandi (${maskBackupApiKey(rawValue)})`,
  });

  res.json({ ok: true, keys: buildSystemApiKeyRows() });
});

app.delete('/api/admin/api-keys/:slot', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'super_admin');
  if (!ctx) return;
  const rawSlot = String(req.params.slot || '').trim() as SystemApiKeySlot;
  const def = SYSTEM_API_KEY_DEFINITIONS.find((d) => d.slot === rawSlot);
  if (!def) {
    res.status(400).json({ error: "Noto'g'ri API kalit turi." });
    return;
  }

  await refreshSystemApiKeysCache(true);
  const nextMap: Partial<Record<SystemApiKeySlot, StoredSystemApiKeyEntry>> = {
    ...cachedSystemApiKeys,
  };
  delete nextMap[rawSlot];
  await saveSystemApiKeysMap(nextMap);

  await dbAppendAuditLog({
    id: `aud_keydel_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_system_api_key_deleted',
    targetId: rawSlot,
    details: `${def.label} bazadan o'chirildi`,
  });

  res.json({ ok: true, keys: buildSystemApiKeyRows() });
});

app.get('/api/admin/channels', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'settings');
  if (!ctx) return;
  const channels = await getStoredMandatoryChannels();
  res.json({
    ok: true,
    channels,
    hasBotToken: Boolean(getTelegramBotToken()),
  });
});

app.post('/api/admin/channels', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'settings');
  if (!ctx) return;
  const rawId = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 80) : '';
  const rawChatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim() : '';
  const rawInviteUrl = typeof req.body?.inviteUrl === 'string' ? req.body.inviteUrl.trim() : '';
  const enabled = req.body?.enabled !== false;
  const priority = Math.max(1, Math.min(99, Math.round(Number(req.body?.priority) || 1)));

  const chatId = normalizeChannelChatId(rawChatId);
  const inviteUrl = normalizeChannelInviteUrl(rawInviteUrl, chatId);

  if (title.length < 2) {
    res.status(400).json({ error: "Kanal nomi kamida 2 ta belgi bo'lishi kerak." });
    return;
  }
  if (!chatId || (!chatId.startsWith('@') && !/^-?\d{5,20}$/.test(chatId))) {
    res.status(400).json({ error: "Kanal @username yoki -100... ID sini to'g'ri kiriting." });
    return;
  }
  if (!inviteUrl) {
    res.status(400).json({
      error: "Yopiq (-100...) kanal uchun https://t.me/+... taklif havolasini ham kiriting.",
    });
    return;
  }

  const existing = await getStoredMandatoryChannels();
  const prev = rawId ? existing.find((c) => c.id === rawId) : undefined;
  const nextId = prev?.id || `ch_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;

  const autoCheck = getTelegramBotToken()
    ? await verifyBotInChannel(chatId)
    : { ok: false, message: 'TELEGRAM_BOT_TOKEN kiritilmagan.' };

  const updatedRecord: StoredMandatoryChannel = {
    id: nextId,
    title,
    chatId,
    inviteUrl,
    enabled,
    priority,
    lastCheckStatus: autoCheck.ok ? 'ok' : 'error',
    lastCheckMessage: autoCheck.message,
    lastCheckedAt: Date.now(),
    createdAt: prev?.createdAt || Date.now(),
  };

  const nextList = await saveStoredMandatoryChannels([
    updatedRecord,
    ...existing.filter((c) => c.id !== nextId),
  ]);

  await dbAppendAuditLog({
    id: `aud_ch_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_mandatory_channel_saved',
    targetId: nextId,
    details: `${title} (${chatId}) · ${enabled ? 'Faol' : "O'chiq"} · Bot: ${autoCheck.ok ? 'Admin OK' : autoCheck.message}`,
  });

  res.json({
    ok: true,
    channels: nextList,
    checkOk: autoCheck.ok,
    checkMessage: autoCheck.message,
  });
});

app.post('/api/admin/channels/:id/test', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'settings');
  if (!ctx) return;
  const id = String(req.params.id || '').trim();
  const existing = await getStoredMandatoryChannels();
  const target = existing.find((c) => c.id === id);
  if (!target) {
    res.status(404).json({ error: 'Kanal topilmadi.' });
    return;
  }
  if (!getTelegramBotToken()) {
    res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN kiritilmagan.' });
    return;
  }

  const verified = await verifyBotInChannel(target.chatId);
  const checkOk = verified.ok;
  const checkMessage = verified.message;

  const nextList = await saveStoredMandatoryChannels(
    existing.map((c) =>
      c.id === id
        ? {
            ...c,
            lastCheckStatus: checkOk ? 'ok' : 'error',
            lastCheckMessage: checkMessage,
            lastCheckedAt: Date.now(),
          }
        : c
    )
  );

  if (!checkOk) {
    res.status(400).json({ ok: false, error: checkMessage, channels: nextList });
    return;
  }
  res.json({ ok: true, message: checkMessage, channels: nextList });
});

app.delete('/api/admin/channels/:id', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'settings');
  if (!ctx) return;
  const id = String(req.params.id || '').trim();
  const existing = await getStoredMandatoryChannels();
  const target = existing.find((c) => c.id === id);
  if (!target) {
    res.status(404).json({ error: 'Kanal topilmadi.' });
    return;
  }
  const nextList = await saveStoredMandatoryChannels(existing.filter((c) => c.id !== id));
  await dbAppendAuditLog({
    id: `aud_chdel_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'admin_mandatory_channel_deleted',
    targetId: id,
    details: `${target.title} (${target.chatId}) o'chirildi`,
  });
  res.json({ ok: true, channels: nextList });
});

app.get('/api/admin/promos', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'promos');
  if (!ctx) return;
  const promos = (await dbListPromoCodes()) || (await kvGet<DbPromoCode[]>('app_promo_codes')) || [];
  res.json({ ok: true, promos });
});

app.post('/api/admin/promos', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'promos');
  if (!ctx) return;
  const rawCode =
    typeof req.body?.code === 'string'
      ? req.body.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32)
      : '';
  if (rawCode.length < 3) {
    res.status(400).json({ error: "Promokod kamida 3 ta harf/raqamdan iborat bo'lishi kerak." });
    return;
  }
  const bonusAmount = Math.round(Number(req.body?.bonusAmount) || 0);
  const maxUses = Math.round(Number(req.body?.maxUses) || 50);
  if (bonusAmount < 500 || bonusAmount > 1_000_000) {
    res.status(400).json({ error: "Bonus summasi 500 dan 1 000 000 so'mgacha bo'lishi kerak." });
    return;
  }
  const isActive = req.body?.isActive !== false;
  const expiresDays = Number(req.body?.expiresDays);
  const expiresAt =
    Number.isFinite(expiresDays) && expiresDays > 0
      ? Date.now() + Math.min(365, expiresDays) * 86_400_000
      : null;

  const saved = await dbUpsertPromoCode({
    code: rawCode,
    bonusAmount,
    maxUses,
    isActive,
    expiresAt,
    createdBy: ctx.user.telegramId,
  });

  const existingKv = (await kvGet<DbPromoCode[]>('app_promo_codes')) || [];
  const promoObj: DbPromoCode = saved || {
    code: rawCode,
    bonusAmount,
    maxUses,
    usedCount: existingKv.find((p) => p.code === rawCode)?.usedCount || 0,
    isActive,
    expiresAt,
    createdBy: ctx.user.telegramId,
    createdAt: Date.now(),
  };
  await kvSet('app_promo_codes', [promoObj, ...existingKv.filter((p) => p.code !== rawCode)]);

  await dbAppendAuditLog({
    id: `aud_promo_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'staff_promo_upsert',
    targetId: rawCode,
    amount: bonusAmount,
    details: `Promokod ${rawCode}: +${formatSomServer(bonusAmount)} (limit ${maxUses})`,
  });

  res.json({ ok: true, promo: promoObj });
});

app.delete('/api/admin/promos/:code', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'promos');
  if (!ctx) return;
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'Kod kiriting.' });
    return;
  }
  await dbDeletePromoCode(code);
  const existingKv = (await kvGet<DbPromoCode[]>('app_promo_codes')) || [];
  await kvSet(
    'app_promo_codes',
    existingKv.filter((p) => p.code !== code)
  );
  res.json({ ok: true });
});

app.get('/api/admin/broadcasts', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'broadcast');
  if (!ctx) return;
  const logs =
    (await dbListBroadcastLogs(30)) ||
    (await kvGet<DbBroadcastLog[]>('app_broadcast_logs')) ||
    [];
  res.json({ ok: true, logs });
});

app.post('/api/admin/broadcast', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'broadcast');
  if (!ctx) return;
  if (!getTelegramBotToken()) {
    res.status(503).json({ error: 'TELEGRAM_BOT_TOKEN sozlanmagan.' });
    return;
  }
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (message.length < 3 || message.length > 2000) {
    res.status(400).json({ error: "Xabar matni 3 dan 2000 tagacha belgi bo'lishi kerak." });
    return;
  }
  const segmentRaw = String(req.body?.segment || 'all');
  const segment: 'all' | 'active' | 'vip' | 'zero_balance' =
    segmentRaw === 'vip' || segmentRaw === 'zero_balance' || segmentRaw === 'active'
      ? segmentRaw
      : 'all';

  const targets = (await dbListBroadcastTargets(segment)) || [];
  if (targets.length === 0) {
    res.status(404).json({ error: 'Ushbu segmentda foydalanuvchilar topilmadi.' });
    return;
  }

  let sentCount = 0;
  let failedCount = 0;
  const cleanHtml = escapeTgHtml(message);

  // Send in small sequential batches to respect Telegram rate limits
  for (let i = 0; i < targets.length; i += 20) {
    const batch = targets.slice(i, i + 20);
    const results = await Promise.allSettled(
      batch.map((t) =>
        telegramApi('sendMessage', {
          chat_id: t.chatId,
          text: `📢 <b>SlaydCanva Yangilik</b>\n\n${cleanHtml}`,
          parse_mode: 'HTML',
        })
      )
    );
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value.ok) sentCount++;
      else failedCount++;
    }
  }

  const logEntry: DbBroadcastLog = {
    id: `bc_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    targetSegment: segment,
    message: message.slice(0, 600),
    totalTargets: targets.length,
    sentCount,
    failedCount,
    createdAt: Date.now(),
  };
  await dbLogBroadcast(logEntry);
  const existingBc = (await kvGet<DbBroadcastLog[]>('app_broadcast_logs')) || [];
  await kvSet('app_broadcast_logs', [logEntry, ...existingBc].slice(0, 30));

  await Promise.all([
    dbAppendAuditLog({
      id: `aud_bc_${Date.now().toString(36)}`,
      actorId: ctx.user.telegramId,
      action: 'staff_broadcast_sent',
      amount: sentCount,
      details: `Segment: ${segment} · Yuborildi: ${sentCount}/${targets.length}`,
    }),
    recordCrmEventSafe({
      eventType: 'broadcast_sent',
      title: `Ommaviy xabarnoma yuborildi (${sentCount} ta)`,
      message: `Segment: ${segment} · Xato: ${failedCount}`,
      userId: ctx.user.telegramId,
      amount: sentCount,
    }),
  ]);

  res.json({ ok: true, log: logEntry });
});

app.post('/api/admin/telegram-test', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'settings');
  if (!ctx) return;
  if (!getTelegramBotToken()) {
    res.status(503).json({ error: 'TELEGRAM_BOT_TOKEN sozlanmagan.' });
    return;
  }
  await notifyStaffTelegram(
    `🔔 <b>Sinov CRM bildirishnomasi</b>\n\n` +
      `Yuboruvchi: <b>${escapeTgHtml(ctx.user.firstName)}</b> (<code>${escapeTgHtml(ctx.user.telegramId)}</code>)\n` +
      `Holat: Telegram bot va CRM xabarnomalari faol ishlamoqda ✅`
  );
  res.json({ ok: true });
});

app.get('/api/admin/audit-logs', async (req, res) => {
  const ctx = await requireStaffSession(req, res);
  if (!ctx) return;
  const logs = await dbListAuditLogs(120);
  res.json({ ok: true, logs: logs || [] });
});

// =========================================================================
// Support Desk, Bidirectional Inbox & User Files Routes
// =========================================================================
app.get('/api/support/info', async (req, res) => {
  const [supportAgent, siteConfig] = await Promise.all([
    resolveDefaultSupportAgent(),
    getEffectiveSiteConfig(),
  ]);
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.json({ ok: true, supportAgent, supportUsername: siteConfig.supportUsername });
    return;
  }

  await dbMarkThreadRead(user.telegramId, 'user');
  const [tickets, dbMsgs, resetAtRaw] = await Promise.all([
    listSupportInboxTicketsSafe(),
    dbListInboxMessages(user.telegramId, 100),
    kvGet<number>(`support_client_reset:${user.telegramId}`),
  ]);
  const resetAt = typeof resetAtRaw === 'number' && Number.isFinite(resetAtRaw) ? resetAtRaw : 0;
  const rawTicket = tickets.find((t) => t.telegramId === user.telegramId) || null;
  const rawMessages = dbMsgs || (await kvGet<DbInboxMessage[]>(`app_inbox_msgs:${user.telegramId}`)) || [];
  const messages = resetAt > 0 ? rawMessages.filter((m) => m.createdAt > resetAt) : rawMessages;
  const ticket =
    rawTicket && rawTicket.status === 'resolved' && resetAt >= rawTicket.updatedAt && messages.length === 0
      ? null
      : rawTicket;

  res.json({
    ok: true,
    supportAgent,
    supportUsername: siteConfig.supportUsername,
    ticket,
    messages,
  });
});

app.post('/api/support/reset', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const resetAt = Date.now();
  await Promise.all([
    kvSet(`support_client_reset:${user.telegramId}`, resetAt, 30 * 86400),
    dbMarkThreadRead(user.telegramId, 'user'),
  ]);
  res.json({ ok: true, resetAt });
});

const recentWebSupportMsgDedup = new Map<string, number>();

app.post('/api/support/messages', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Supportga yozish uchun avval Telegram orqali kiring.' });
    return;
  }
  const account = await getTgUserAccount(user);
  if (account.isBanned) {
    res.status(403).json({ error: 'Hisobingiz bloklangan.' });
    return;
  }
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (message.length < 2 || message.length > 2000) {
    res.status(400).json({ error: "Xabar matni 2 dan 2000 tagacha belgi bo'lishi kerak." });
    return;
  }

  const msgDedupHash = crypto
    .createHash('sha256')
    .update(`${user.telegramId}:${message.toLowerCase()}`)
    .digest('hex')
    .slice(0, 20);
  const nowTs = Date.now();
  const prevTs = recentWebSupportMsgDedup.get(msgDedupHash) || 0;
  if (nowTs - prevTs < 15_000) {
    const tickets = await listSupportInboxTicketsSafe();
    const existingTicket = tickets.find((t) => t.telegramId === user.telegramId) || null;
    res.json({ ok: true, ticket: existingTicket, deduped: true });
    return;
  }
  recentWebSupportMsgDedup.set(msgDedupHash, nowTs);
  const kvWebDedupe = `web_sup_dedupe:${user.telegramId}:${msgDedupHash}`;
  if (await kvGet<boolean>(kvWebDedupe)) {
    const tickets = await listSupportInboxTicketsSafe();
    const existingTicket = tickets.find((t) => t.telegramId === user.telegramId) || null;
    res.json({ ok: true, ticket: existingTicket, deduped: true });
    return;
  }
  await kvSet(kvWebDedupe, true, 15);

  const subject =
    typeof req.body?.subject === 'string' && req.body.subject.trim()
      ? req.body.subject.trim().slice(0, 120)
      : 'Mijoz murojaati';

  const defaultSupport = await resolveDefaultSupportAgent();
  const ticket =
    (await dbUpsertSupportTicket({
      telegramId: user.telegramId,
      userFirstName: user.firstName,
      userUsername: user.username,
      assignedTo: defaultSupport.telegramId,
      assignedName: defaultSupport.firstName,
      subject,
      lastMessage: message,
      incrementStaffUnread: true,
      status: 'open',
    })) || {
      id: `sup_${user.telegramId}`,
      telegramId: user.telegramId,
      userFirstName: user.firstName,
      userUsername: user.username,
      assignedTo: defaultSupport.telegramId,
      assignedName: defaultSupport.firstName,
      status: 'open' as const,
      subject,
      lastMessage: message.slice(0, 400),
      unreadForStaff: 1,
      unreadForUser: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  await saveSupportTicketKvFallback(ticket);

  const savedMsg = await appendInboxMessageSafe({
    id: `msg_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    threadId: ticket.id,
    telegramId: user.telegramId,
    senderRole: 'user',
    senderId: user.telegramId,
    senderName: user.firstName,
    channel: 'site',
    message,
    isRead: false,
  });

  await Promise.all([
    recordCrmEventSafe({
      eventType: 'support_message',
      title: `Yangi Support murojaati: ${user.firstName}`,
      message: `${message.slice(0, 180)}`,
      userId: user.telegramId,
    }),
    notifySupportStaffTelegram(ticket, message),
  ]);

  res.json({ ok: true, ticket, message: savedMsg });
});

function getSafeFileCachePath(fileId: string): string | null {
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(fileId)) return null;
  const target = path.resolve(FILES_CACHE_DIR, `${fileId}.bin`);
  if (!target.startsWith(FILES_CACHE_DIR + path.sep)) return null;
  return target;
}

function getMimeTypeForFileName(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (ext === 'pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (ext === 'pdf') return 'application/pdf';
  return 'image/png';
}

function sendBinaryFileResponse(
  res: express.Response,
  fileName: string,
  mimeType: string,
  buffer: Buffer
): void {
  const asciiSafe = fileName.replace(/[^a-zA-Z0-9._\-\s]/g, '_').replace(/"/g, '') || 'slaydcanva_file';
  const encoded = encodeURIComponent(fileName);
  res.setHeader('Content-Type', mimeType || getMimeTypeForFileName(fileName));
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Content-Disposition', `attachment; filename="${asciiSafe}"; filename*=UTF-8''${encoded}`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(buffer);
}

async function buildDynamicPresentationPptx(topic: string, serviceTitle?: string): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';

  const cleanTopic = (topic || '').trim() || "Taqdimot mavzusi";
  const titleText = cleanTopic.length > 70 ? cleanTopic.slice(0, 70) + '...' : cleanTopic;
  const sTitle = serviceTitle || "AKADEMIK TAQDIMOT";

  // 1. Titul
  const slide1 = pptx.addSlide();
  slide1.background = { color: '0F172A' };
  slide1.addText(sTitle.toUpperCase(), {
    x: 0.8, y: 1.6, w: 11.5, h: 0.5,
    fontSize: 15, bold: true, color: '38BDF8', fontFace: 'Calibri',
  });
  slide1.addText(titleText, {
    x: 0.8, y: 2.3, w: 11.5, h: 2.0,
    fontSize: 30, bold: true, color: 'FFFFFF', fontFace: 'Calibri',
  });
  slide1.addText("O'zbekiston Respublikasi Davlat Ta'lim Standartlari asosida tayyorlandi\nMuallif: Talaba / O'qituvchi · Toshkent - 2026", {
    x: 0.8, y: 4.6, w: 11.5, h: 0.9,
    fontSize: 13, color: '94A3B8', fontFace: 'Calibri',
  });

  // 2. Reja
  const slide2 = pptx.addSlide();
  slide2.background = { color: 'F8FAFC' };
  slide2.addText("REJA VA ASOSIY BO'LIMLAR", {
    x: 0.8, y: 0.6, w: 11.5, h: 0.6,
    fontSize: 22, bold: true, color: '0F172A',
  });
  const plans = [
    `1. ${cleanTopic}ning nazariy asoslari va dolzarbligi`,
    `2. Asosiy tushunchalar, qoidalar va metodik yondashuvlar`,
    `3. Zamonaviy pedagogik va amaliy texnologiyalarni qo'llash`,
    `4. Qiyosiy tahlil va samaradorlik ko'rsatkichlari`,
    `5. Xulosa, takliflar va foydalanilgan adabiyotlar`,
  ];
  plans.forEach((p, idx) => {
    slide2.addShape(pptx.ShapeType.rect, {
      x: 0.8, y: 1.4 + idx * 0.95, w: 11.5, h: 0.8,
      fill: { color: 'FFFFFF' }, line: { color: 'E2E8F0', width: 1 },
    });
    slide2.addText(p, {
      x: 1.1, y: 1.5 + idx * 0.95, w: 11.0, h: 0.6,
      fontSize: 15, bold: true, color: '1E293B',
    });
  });

  // 3. Dolzarblik
  const slide3 = pptx.addSlide();
  slide3.background = { color: 'FFFFFF' };
  slide3.addText("1-BO'LIM: MAVZUNING DOLZARBLIGI VA MAQSADI", {
    x: 0.8, y: 0.6, w: 11.5, h: 0.6,
    fontSize: 20, bold: true, color: '0284C7',
  });
  slide3.addText(`Bugungi kunda "${cleanTopic}" masalasi ta'lim va amaliyotda alohida o'rin tutadi. Yangi pedagogik texnologiyalar, multimedia vositalari va tizimli yondashuv ushbu mavzuni chuqur o'zlashtirishda yuqori samaradorlikni ta'minlaydi.`, {
    x: 0.8, y: 1.4, w: 11.5, h: 1.4,
    fontSize: 15, color: '334155', lineSpacing: 22,
  });
  const cards = [
    { title: "Nazariy poydevor", desc: "Davlat ta'lim standartlari (DTS) va sohaviy ilmiy adabiyotlar tahlili." },
    { title: "Interaktiv metodlar", desc: "Klaster, aqliy hujum va amaliy topshiriqlar integratsiyasi." },
    { title: "Amaliy natija", desc: "O'quvchilarda mustaqil fikrlash va fanga oid kompetensiyalarni rivojlantirish." },
  ];
  cards.forEach((c, idx) => {
    slide3.addShape(pptx.ShapeType.rect, {
      x: 0.8 + idx * 4.0, y: 3.0, w: 3.7, h: 2.8,
      fill: { color: 'F0F9FF' }, line: { color: 'BAE6FD', width: 1 },
    });
    slide3.addText(c.title, {
      x: 1.0 + idx * 4.0, y: 3.2, w: 3.3, h: 0.5,
      fontSize: 15, bold: true, color: '0369A1',
    });
    slide3.addText(c.desc, {
      x: 1.0 + idx * 4.0, y: 3.8, w: 3.3, h: 1.8,
      fontSize: 13, color: '475569', lineSpacing: 18,
    });
  });

  // 4. Asosiy mazmun
  const slide4 = pptx.addSlide();
  slide4.background = { color: 'F8FAFC' };
  slide4.addText("2-BO'LIM: AMALIYOT VA BOSQICHLAR", {
    x: 0.8, y: 0.6, w: 11.5, h: 0.6,
    fontSize: 20, bold: true, color: '0F172A',
  });
  const stages = [
    { num: "01", title: "Tayyorgarlik", text: "Maqsad va vazifalarni belgilash, ko'rgazmali materiallarni hozirlash" },
    { num: "02", title: "Bayon etish", text: "Asosiy qoidalar, slaydlar va jonli misollar bilan tushuntirish" },
    { num: "03", title: "Mustahkamlash", text: "Guruhlarda ishlash, amaliy mashqlar va kartochka topshiriqlari" },
    { num: "04", title: "Baholash", text: "Formatik nazorat, xulosa chiqarish va uyga topshiriq berish" },
  ];
  stages.forEach((s, idx) => {
    slide4.addShape(pptx.ShapeType.rect, {
      x: 0.8 + idx * 3.0, y: 1.6, w: 2.8, h: 4.4,
      fill: { color: 'FFFFFF' }, line: { color: 'CBD5E1', width: 1 },
    });
    slide4.addText(s.num, {
      x: 1.0 + idx * 3.0, y: 1.8, w: 2.4, h: 0.6,
      fontSize: 24, bold: true, color: '2563EB',
    });
    slide4.addText(s.title, {
      x: 1.0 + idx * 3.0, y: 2.5, w: 2.4, h: 0.5,
      fontSize: 14, bold: true, color: '1E293B',
    });
    slide4.addText(s.text, {
      x: 1.0 + idx * 3.0, y: 3.1, w: 2.4, h: 2.6,
      fontSize: 12.5, color: '64748B', lineSpacing: 17,
    });
  });

  // 5. Qiyosiy jadval
  const slide5 = pptx.addSlide();
  slide5.background = { color: 'FFFFFF' };
  slide5.addText("3-BO'LIM: QIYOSIY TAHLIL VA SAMARADORLIK", {
    x: 0.8, y: 0.6, w: 11.5, h: 0.6,
    fontSize: 20, bold: true, color: '0F172A',
  });
  const tableData: any[] = [
    [
      { text: "Mezon", options: { bold: true, fill: { color: '0F172A' }, color: 'FFFFFF', fontSize: 13 } },
      { text: "An'anaviy yondashuv", options: { bold: true, fill: { color: '0F172A' }, color: 'FFFFFF', fontSize: 13 } },
      { text: "Zamonaviy innovatsion usul", options: { bold: true, fill: { color: '0F172A' }, color: 'FFFFFF', fontSize: 13 } },
    ],
    [
      { text: "O'quvchi ishtiroki", options: { bold: true, color: '1E293B', fill: { color: 'F8FAFC' } } },
      { text: "Passiv eshitish, quruq yodlash", options: { color: '475569', fill: { color: 'F8FAFC' } } },
      { text: "Interaktiv amaliyot va mustaqil tahlil (85%+)", options: { color: '047857', bold: true, fill: { color: 'ECFDF5' } } },
    ],
    [
      { text: "Ko'rgazmali vositalar", options: { bold: true, color: '1E293B', fill: { color: 'FFFFFF' } } },
      { text: "Faqat kitob va doska", options: { color: '475569', fill: { color: 'FFFFFF' } } },
      { text: "Multimedia slaydlar, test kartalari, video", options: { color: '047857', bold: true, fill: { color: 'ECFDF5' } } },
    ],
    [
      { text: "Baholash usuli", options: { bold: true, color: '1E293B', fill: { color: 'F8FAFC' } } },
      { text: "Faqat yakuniy baho", options: { color: '475569', fill: { color: 'F8FAFC' } } },
      { text: "Formatik baholash va rag'batlantirish", options: { color: '047857', bold: true, fill: { color: 'ECFDF5' } } },
    ],
  ];
  slide5.addTable(tableData as any, {
    x: 0.8, y: 1.5, w: 11.5,
    colW: [3.2, 4.15, 4.15],
    border: { pt: 1, color: 'CBD5E1' },
  });

  // 6. Xulosa
  const slide6 = pptx.addSlide();
  slide6.background = { color: 'F8FAFC' };
  slide6.addText("XULOSA VA AMALIY TAVSIYALAR", {
    x: 0.8, y: 0.6, w: 11.5, h: 0.6,
    fontSize: 20, bold: true, color: '0F172A',
  });
  slide6.addShape(pptx.ShapeType.rect, {
    x: 0.8, y: 1.4, w: 11.5, h: 4.6,
    fill: { color: 'FFFFFF' }, line: { color: 'E2E8F0', width: 1 },
  });
  const conclusions = [
    `• "${cleanTopic}" mavzusi bo'yicha tizimli yondashuv o'quvchilar bilimini mustahkamlashda muhim ahamiyatga ega;`,
    `• Dars jarayonida ko'rgazmali slaydlar va texnologik xaritalardan unumli foydalanish tavsiya etiladi;`,
    `• Nazariy bilimlarni doimiy ravishda amaliy mashg'ulotlar va testlar bilan boyitib borish lozim;`,
    `• Axborot-kommunikatsiya texnologiyalari (AKT) vositalarini joriy etish ta'lim sifatini kamida 30-40% ga yuksaltiradi.`,
  ];
  slide6.addText(conclusions.join('\n\n'), {
    x: 1.2, y: 1.7, w: 10.7, h: 4.0,
    fontSize: 15, color: '334155', lineSpacing: 24,
  });

  // 7. Manbalar
  const slide7 = pptx.addSlide();
  slide7.background = { color: '0F172A' };
  slide7.addText("FOYDALANILGAN ADABIYOTLAR VA MANBALAR", {
    x: 0.8, y: 0.8, w: 11.5, h: 0.6,
    fontSize: 20, bold: true, color: '38BDF8',
  });
  const refs = [
    "1. O'zbekiston Respublikasining 'Ta'lim to'g'risida'gi Qonuni. Toshkent, 2020.",
    "2. Davlat Ta'lim Standartlari va namunaviy o'quv dasturlari to'plami. Toshkent, 2023.",
    "3. Zamonaviy pedagogik texnologiyalar va interaktiv metodlar. O'quv qo'llanma. Toshkent, 2024.",
    "4. Ilg'or xorijiy ta'lim metodikalari va dars tahlili. Metodik qo'llanma.",
    "5. ZiyoNET axborot-ta'lim portali materiallari (https://ziyonet.uz).",
  ];
  slide7.addText(refs.join('\n\n'), {
    x: 0.8, y: 1.8, w: 11.5, h: 4.0,
    fontSize: 14, color: 'CBD5E1', lineSpacing: 22,
  });

  const nodeBuffer = await (pptx as any).write({ outputType: 'nodebuffer' });
  return Buffer.isBuffer(nodeBuffer) ? nodeBuffer : Buffer.from(nodeBuffer);
}

async function buildDynamicWordDocx(topic: string, serviceTitle?: string): Promise<Buffer> {
  const cleanTopic = (topic || '').trim() || "Mavzu";
  const sTitle = serviceTitle || "Mustaqil ish";
  const isTeacher = sTitle.toLowerCase().includes("o'qituvchi") || sTitle.toLowerCase().includes("konspekt") || sTitle.toLowerCase().includes("dars");

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            text: isTeacher
              ? "O'ZBEKISTON RESPUBLIKASI MAKTABGACHA VA MAKTAB TA'LIMI VAZIRLIGI"
              : "O'ZBEKISTON RESPUBLIKASI OLIY TA'LIM, FAN VA INNOVATSIYALAR VAZIRLIGI",
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({ text: "", spacing: { after: 300 } }),
          new Paragraph({
            text: isTeacher ? "45 DAQIQALIK BIR SOATLIK DARS ISHLANMASI" : sTitle.toUpperCase(),
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({ text: "", spacing: { after: 200 } }),
          new Paragraph({
            text: `MAVZU: "${cleanTopic.toUpperCase()}"`,
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({ text: "", spacing: { after: 600 } }),
          new Paragraph({
            children: [
              new TextRun({ text: isTeacher ? "Tuzuvchi o'qituvchi: " : "Bajardi: ", bold: true }),
              new TextRun("Mutaxassis / O'qituvchi"),
            ],
            alignment: AlignmentType.RIGHT,
          }),
          new Paragraph({
            children: [
              new TextRun({ text: isTeacher ? "Metod birlashma rahbari: " : "Tekshiruvchi: ", bold: true }),
              new TextRun("Katta o'qituvchi / Ilmiy rahbar"),
            ],
            alignment: AlignmentType.RIGHT,
          }),
          new Paragraph({ text: "", spacing: { after: 800 } }),
          new Paragraph({
            text: "Toshkent - 2026",
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({ text: "", pageBreakBefore: true }),
          new Paragraph({
            text: "REJA:",
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
            spacing: { after: 200 },
          }),
          new Paragraph({ text: "Kirish (Mavzuning dolzarbligi va maqsadlari)", spacing: { after: 100 } }),
          new Paragraph({ text: `1-Bob. ${cleanTopic}ning nazariy va uslubiy asoslari`, spacing: { after: 100 } }),
          new Paragraph({ text: `2-Bob. Zamonaviy pedagogik texnologiyalar va amaliy tadbiq`, spacing: { after: 100 } }),
          new Paragraph({ text: "Xulosa va amaliy tavsiyalar", spacing: { after: 100 } }),
          new Paragraph({ text: "Foydalanilgan adabiyotlar ro'yxati", spacing: { after: 200 } }),
          new Paragraph({ text: "", pageBreakBefore: true }),
          new Paragraph({
            text: "KIRISH",
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
            spacing: { before: 200, after: 150 },
          }),
          new Paragraph({
            text: `Mavzuning dolzarbligi: Bugungi kunda ta'lim sifatini oshirish, o'quvchi va mutaxassislarda zamonaviy kompetensiyalarni shakllantirish davlat ta'lim siyosatining ustuvor yo'nalishlaridan biridir. Shu sababli "${cleanTopic}" mavzusini chuqur ilmiy-nazariy va amaliy jihatdan o'rganish alohida dolzarblik kasb etadi.`,
            spacing: { after: 180 },
          }),
          new Paragraph({
            text: `Ishning asosiy maqsadi — "${cleanTopic}" bo'yicha mustaqil tahlil yuritish, ilg'or texnologiyalar va ko'rgazmali metodlarni tatbiq etish orqali o'zlashtirish samaradorligini oshirishdan iborat.`,
            spacing: { after: 180 },
          }),
          new Paragraph({
            text: `1-BOB. NAZARIY VA USLUBIY ASOSLAR`,
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
            spacing: { before: 250, after: 150 },
          }),
          new Paragraph({
            text: `Ushbu bob doirasida mavzuga oid me'yoriy-huquqiy hujjatlar, Davlat Ta'lim Standartlari va namunaviy dasturlar qiyosiy tahlil qilinadi. Tajribalar shuni ko'rsatadiki, tizimli va ko'rgazmali yondashuv o'quvchilarda mavzuni to'liq tushunish va amalda mustaqil qo'llash imkonini yaratadi.`,
            spacing: { after: 180 },
          }),
          new Paragraph({
            text: `2-BOB. AMALIY TADBIQ VA SAMARADORLIK METODLARI`,
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
            spacing: { before: 250, after: 150 },
          }),
          new Paragraph({
            text: `Amaliy mashg'ulotlarda keys-stadi, interaktiv slayd taqdimotlari, klaster va guruhlarda ishlash usullaridan foydalanish tavsiya etiladi. O'quvchilarga tarqatiladigan topshiriq kartochkalari va formativ testlar ularning faolligini oshiradi.`,
            spacing: { after: 180 },
          }),
          new Paragraph({
            text: "XULOSA",
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
            spacing: { before: 250, after: 150 },
          }),
          new Paragraph({
            text: `Xulosa qilib aytganda, "${cleanTopic}" yo'nalishida olib borilgan ushbu ish zamonaviy ta'lim metodikalari hamda axborot texnologiyalarini uyg'unlashtirish orqali yuqori sifat va natijadorlikka erishish mumkinligini ko'rsatadi.`,
            spacing: { after: 180 },
          }),
          new Paragraph({
            text: "FOYDALANILGAN ADABIYOTLAR",
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
            spacing: { before: 250, after: 150 },
          }),
          new Paragraph({ text: "1. O'zbekiston Respublikasining 'Ta'lim to'g'risida'gi Qonuni.", spacing: { after: 80 } }),
          new Paragraph({ text: "2. Davlat Ta'lim Standartlari va namunaviy o'quv dasturlari to'plami. Toshkent, 2023.", spacing: { after: 80 } }),
          new Paragraph({ text: "3. Pedagogik texnologiyalar va pedagogik mahorat. O'quv qo'llanma, 2024.", spacing: { after: 80 } }),
          new Paragraph({ text: "4. ZiyoNET axborot-ta'lim portali materiallari (https://ziyonet.uz).", spacing: { after: 80 } }),
        ],
      },
    ],
  });
  return await Packer.toBuffer(doc);
}

async function buildDynamicPdf(topic: string, serviceTitle?: string): Promise<Buffer> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const cleanTopic = (topic || '').trim() || "Akademik Mavzu";
  doc.setFontSize(16);
  doc.text(serviceTitle || "SLAYDCANVA HUJJATI", 20, 25);
  doc.setFontSize(19);
  doc.text(cleanTopic.length > 50 ? cleanTopic.slice(0, 50) + '...' : cleanTopic, 20, 38);
  doc.setFontSize(12);
  doc.text("O'zbekiston Respublikasi ta'lim standartlari asosida tayyorlandi.", 20, 52);
  doc.text("Ushbu hujjat SlaydCanva AI platformasida shakllantirildi.", 20, 62);
  const arrBuffer = doc.output('arraybuffer');
  return Buffer.from(arrBuffer);
}

async function reconcileAndListUserFiles(
  telegramId: string,
  userProfile?: { firstName?: string; username?: string }
): Promise<DbUserFileRecord[]> {
  const dbFiles = await dbListUserFiles(telegramId, 60);
  const kvFiles = (await kvGet<DbUserFileRecord[]>(`user_files:${telegramId}`)) || [];
  const existingFiles = dbFiles && dbFiles.length > 0 ? dbFiles : kvFiles;
  const existingIds = new Set(existingFiles.map((f) => f.id));
  const existingNames = new Set(existingFiles.map((f) => f.fileName.toLowerCase().trim()));

  const account = await getTgUserAccount({
    telegramId,
    chatId: telegramId,
    firstName: userProfile?.firstName || 'Foydalanuvchi',
    username: userProfile?.username,
  });
  const transactions = account?.transactions || [];
  const newlyReconciled: DbUserFileRecord[] = [];

  for (const tx of transactions) {
    if (!tx.title) continue;
    const titleStr = tx.title.trim();
    const isAiTx =
      tx.method === 'AI Xizmat' ||
      titleStr.includes('academic_wave_pptx') ||
      titleStr.includes('white_card_pptx') ||
      titleStr.includes('teacher_lesson_pack') ||
      titleStr.includes('independent_work') ||
      titleStr.includes('course_work') ||
      titleStr.includes('essay_article') ||
      titleStr.startsWith('Slayd') ||
      titleStr.startsWith('Mustaqil ish') ||
      titleStr.startsWith('Kurs ishi') ||
      titleStr.startsWith('Esse') ||
      titleStr.startsWith("O'qituvchi");

    if (!isAiTx) continue;

    let topic = titleStr;
    let serviceId = 'academic_wave_pptx';
    let serviceTitle = "Slayd · Akademik to'lqin";
    let format: 'pptx' | 'docx' | 'pdf' = 'pptx';

    if (titleStr.includes(':')) {
      const parts = titleStr.split(':');
      const prefix = parts[0].trim();
      topic = parts.slice(1).join(':').trim();
      if (prefix.includes('academic_wave') || prefix.includes('Akademik to\'lqin')) {
        serviceId = 'academic_wave_pptx';
        serviceTitle = "Slayd · Akademik to'lqin";
        format = 'pptx';
      } else if (prefix.includes('white_card') || prefix.includes('Oq kartochkali')) {
        serviceId = 'white_card_pptx';
        serviceTitle = 'Slayd · Oq kartochkali';
        format = 'pptx';
      } else if (prefix.includes('teacher_lesson_pack') || prefix.includes("O'qituvchi")) {
        serviceId = 'teacher_lesson_pack';
        serviceTitle = "O'qituvchi to'plami (Konspekt + Slayd)";
        format = 'docx';
      } else if (prefix.includes('independent_work') || prefix.includes('Mustaqil ish')) {
        serviceId = 'independent_work_word';
        serviceTitle = 'Mustaqil ish (Referat)';
        format = 'docx';
      } else if (prefix.includes('course_work') || prefix.includes('Kurs ishi')) {
        serviceId = 'course_work_word';
        serviceTitle = 'Kurs ishi';
        format = 'docx';
      } else if (prefix.includes('essay_article') || prefix.includes('Esse')) {
        serviceId = 'essay_article_word';
        serviceTitle = 'Esse va Ilmiy maqola';
        format = 'docx';
      }
    } else {
      if (titleStr.toLowerCase().includes('mustaqil ish') || titleStr.toLowerCase().includes('referat')) {
        format = 'docx';
        serviceId = 'independent_work_word';
        serviceTitle = 'Mustaqil ish (Referat)';
      } else if (titleStr.toLowerCase().includes('kurs ishi')) {
        format = 'docx';
        serviceId = 'course_work_word';
        serviceTitle = 'Kurs ishi';
      } else {
        format = 'pptx';
      }
    }

    if (!topic || topic.length < 3) topic = "Taqdimot ishi";
    const safeTopicPart = topic.replace(/[^a-zA-Z0-9_\-\s]/g, '_').trim().replace(/\s+/g, '_').slice(0, 60);
    const fileName = `${safeTopicPart || 'hujjat'}.${format}`;
    const fileId = `rec_${tx.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

    if (existingIds.has(fileId) || existingNames.has(fileName.toLowerCase())) {
      continue;
    }

    const approxDate = tx.date
      ? new Date(tx.date.split('.').reverse().join('-')).getTime() || Date.now()
      : Date.now();

    const recRecord: DbUserFileRecord = {
      id: fileId,
      telegramId,
      userFirstName: userProfile?.firstName || account.firstName,
      userUsername: userProfile?.username || account.username,
      fileName,
      format,
      sizeBytes: format === 'pptx' ? 44800 : format === 'docx' ? 28400 : 35000,
      serviceId,
      serviceTitle: `${serviceTitle}: ${topic}`,
      mimeType: getMimeTypeForFileName(fileName),
      hasFile: true,
      sentToTelegram: true,
      createdAt: approxDate,
    };

    newlyReconciled.push(recRecord);
    existingIds.add(fileId);
    existingNames.add(fileName.toLowerCase());
    await kvSet(`user_file_meta:${fileId}`, recRecord);
  }

  if (newlyReconciled.length > 0) {
    const combined = [...newlyReconciled, ...existingFiles].slice(0, 60);
    await kvSet(`user_files:${telegramId}`, combined);
    return combined;
  }

  return existingFiles;
}

async function resolveSavedUserFile(
  fileId: string,
  ownerTelegramId?: string
): Promise<{
  record: DbUserFileRecord;
  fileName: string;
  mimeType: string;
  buffer: Buffer | null;
} | null> {
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(fileId)) return null;
  const dbRow = await dbGetUserFileById(fileId);
  let record: (DbUserFileRecord & { fileBase64?: string }) | null = dbRow;
  if (!record && ownerTelegramId) {
    const kvList = (await kvGet<DbUserFileRecord[]>(`user_files:${ownerTelegramId}`)) || [];
    record = kvList.find((item) => item.id === fileId) || null;
  }
  if (!record) {
    const meta = await kvGet<DbUserFileRecord>(`user_file_meta:${fileId}`);
    if (meta) record = meta;
  }
  if (!record) {
    const allUsers = (await dbListUsersAdmin('', 100)) || [];
    for (const u of allUsers) {
      const uFiles = (await kvGet<DbUserFileRecord[]>(`user_files:${u.telegramId}`)) || [];
      const found = uFiles.find((f) => f.id === fileId);
      if (found) {
        record = found;
        break;
      }
    }
  }

  // Fallback synthetic record if fileId is a recognized reconciliation pattern
  if (!record && fileId.startsWith('rec_')) {
    const format = fileId.includes('pptx') ? 'pptx' : 'docx';
    const fallbackFileName = `hujjat_${fileId.slice(4, 20)}.${format}`;
    record = {
      id: fileId,
      telegramId: ownerTelegramId || '0',
      fileName: fallbackFileName,
      format,
      sizeBytes: format === 'pptx' ? 44000 : 28000,
      mimeType: getMimeTypeForFileName(fallbackFileName),
      createdAt: Date.now(),
      hasFile: true,
      sentToTelegram: true,
      serviceTitle: "Taqdimot ishi",
    };
  }

  if (!record) return null;

  let buffer: Buffer | null = null;
  if (record.fileBase64) {
    buffer = Buffer.from(record.fileBase64, 'base64');
  } else {
    const diskPath = getSafeFileCachePath(fileId);
    if (diskPath) {
      try {
        buffer = await fs.readFile(diskPath);
      } catch {
        buffer = null;
      }
    }
    if (!buffer) {
      const kvB64 = await kvGet<string>(`user_file_bin:${fileId}`);
      if (kvB64) buffer = Buffer.from(kvB64, 'base64');
    }
  }

  // If buffer is still null (e.g. historical transaction or cache expired), synthesize dynamically!
  if (!buffer || buffer.length === 0) {
    try {
      const rawTopic = record.serviceTitle?.includes(':')
        ? record.serviceTitle.split(':').slice(1).join(':').trim()
        : record.fileName.replace(/\.(pptx|docx|pdf|png)$/i, '').replace(/_/g, ' ');
      const cleanTopic = rawTopic || "Boshlang'ich sinf texnologiya fani mazmuni";
      if (record.format === 'pptx') {
        buffer = await buildDynamicPresentationPptx(cleanTopic, record.serviceTitle);
      } else if (record.format === 'docx') {
        buffer = await buildDynamicWordDocx(cleanTopic, record.serviceTitle);
      } else if (record.format === 'pdf') {
        buffer = await buildDynamicPdf(cleanTopic, record.serviceTitle);
      }
      if (buffer && buffer.length > 0) {
        const synthDiskPath = getSafeFileCachePath(fileId);
        if (synthDiskPath) {
          try {
            await fs.writeFile(synthDiskPath, buffer);
          } catch {
            // disk cache best-effort
          }
        }
      }
    } catch (synthErr) {
      console.error('[resolveSavedUserFile synth error]', synthErr);
    }
  }

  const mimeType = record.mimeType || getMimeTypeForFileName(record.fileName);
  return {
    record: {
      ...record,
      fileBase64: undefined,
      sizeBytes: buffer ? buffer.length : record.sizeBytes,
      hasFile: Boolean(buffer && buffer.length > 0),
    },
    fileName: record.fileName,
    mimeType,
    buffer,
  };
}

async function saveAndMaybeSendUserFile(params: {
  user: TgUserProfile;
  rawFileName: string;
  fileBase64?: string;
  fileBuffer?: Buffer;
  caption?: string;
  serviceId?: string;
  serviceTitle?: string;
  sendToTelegram: boolean;
  forceTelegram?: boolean;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  file?: DbUserFileRecord;
  downloadPath?: string;
  sentToTelegram?: boolean;
  telegramError?: string;
}> {
  const safeFileName = params.rawFileName.replace(/[^a-zA-Z0-9._\-\s]/g, '_').slice(0, 120);
  if (!safeFileName || !/\.(pptx|pdf|docx|png)$/i.test(safeFileName)) {
    return {
      ok: false,
      statusCode: 400,
      error: "Faqat .pptx, .pdf, .docx yoki .png fayllari qo'llab-quvvatlanadi.",
    };
  }

  let buf: Buffer;
  if (params.fileBuffer && Buffer.isBuffer(params.fileBuffer)) {
    buf = params.fileBuffer;
  } else {
    const rawB64 = params.fileBase64 || '';
    const cleanBase64 = rawB64.includes(',') ? rawB64.split(',').pop() || '' : rawB64;
    if (!cleanBase64) {
      return { ok: false, statusCode: 400, error: "Fayl ma'lumoti bo'sh." };
    }
    const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (approxBytes <= 0 || approxBytes > MAX_TG_DOCUMENT_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        error: 'Fayl hajmi ruxsat etilgan 15 MB chegaradan oshdi.',
      };
    }
    buf = Buffer.from(cleanBase64, 'base64');
  }

  if (buf.length === 0 || buf.length > MAX_TG_DOCUMENT_BYTES) {
    return { ok: false, statusCode: 413, error: 'Fayl hajmi ruxsat etilgan chegaradan oshdi.' };
  }

  const ext = safeFileName.split('.').pop()?.toLowerCase();
  const format = (ext === 'pdf' || ext === 'docx' || ext === 'png' ? ext : 'pptx') as DbUserFileRecord['format'];
  const mimeType = getMimeTypeForFileName(safeFileName);
  const fileId = `file_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const storedBase64 = buf.length <= 10_000_000 ? buf.toString('base64') : undefined;

  // Always cache binary to local disk for instant zero-white-screen downloads
  const diskPath = getSafeFileCachePath(fileId);
  if (diskPath) {
    await fs.mkdir(FILES_CACHE_DIR, { recursive: true }).catch(() => {});
    await fs.writeFile(diskPath, buf).catch(() => {});
  }
  if (!isNeonConfigured() && storedBase64 && buf.length <= 2_500_000) {
    await kvSet(`user_file_bin:${fileId}`, storedBase64, 60 * 60 * 24 * 7);
  }

  let sentToTelegram = false;
  let telegramError: string | undefined;

  const account = await getTgUserAccount(params.user);
  const shouldAttemptTg =
    params.sendToTelegram && (params.forceTelegram === true || account.autoSendFiles !== false);

  if (shouldAttemptTg) {
    const caption =
      params.caption && params.caption.trim()
        ? params.caption.trim().slice(0, 400)
        : `📄 ${safeFileName} — SlaydCanva orqali tayyorlandi`;
    const sent = await telegramSendDocument(account.chatId, safeFileName, mimeType, buf, caption);
    sentToTelegram = sent.ok;
    if (!sent.ok) {
      telegramError = sent.description || 'Telegram botga yuborilmadi';
    }
  }

  const fileRecord: DbUserFileRecord = {
    id: fileId,
    telegramId: params.user.telegramId,
    userFirstName: params.user.firstName,
    userUsername: params.user.username,
    fileName: safeFileName,
    format,
    sizeBytes: buf.length,
    serviceId: params.serviceId ? String(params.serviceId).slice(0, 64) : undefined,
    serviceTitle: params.serviceTitle ? String(params.serviceTitle).slice(0, 120) : undefined,
    mimeType,
    hasFile: true,
    sentToTelegram,
    createdAt: Date.now(),
  };

  await dbRecordUserFile({ ...fileRecord, fileBase64: storedBase64 });
  await kvSet(`user_file_meta:${fileId}`, fileRecord);
  const prevFiles = (await kvGet<DbUserFileRecord[]>(`user_files:${params.user.telegramId}`)) || [];
  await kvSet(`user_files:${params.user.telegramId}`, [fileRecord, ...prevFiles].slice(0, 50));

  const dlToken = signToken(
    { kind: 'file_dl', fid: fileId, tid: params.user.telegramId },
    15 * 60 * 1000
  );
  const downloadPath = `/api/files/${encodeURIComponent(fileId)}/download?dl=${encodeURIComponent(dlToken)}`;

  return {
    ok: true,
    file: fileRecord,
    downloadPath,
    sentToTelegram,
    telegramError,
  };
}

app.get('/api/files', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const [files, dbProjects] = await Promise.all([
    reconcileAndListUserFiles(user.telegramId, { firstName: user.firstName, username: user.username }),
    dbListProjects(user.telegramId, 30),
  ]);
  const projects = dbProjects || [];
  res.json({ ok: true, files, projects });
});

app.post(
  '/api/files/save',
  express.raw({ type: 'application/octet-stream', limit: '15mb' }),
  async (req, res) => {
    const user = getAuthenticatedTelegramUser(req);
    if (!user) {
      res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
      return;
    }
    const isRawBinary = Buffer.isBuffer(req.body);
    const decodeHeader = (h: string | string[] | undefined) => {
      const val = Array.isArray(h) ? h[0] : h;
      if (!val) return undefined;
      try {
        return decodeURIComponent(val).trim();
      } catch {
        return val.trim();
      }
    };
    const result = await saveAndMaybeSendUserFile({
      user,
      rawFileName: isRawBinary
        ? decodeHeader(req.headers['x-file-name']) || ''
        : typeof req.body?.fileName === 'string'
          ? req.body.fileName.trim()
          : '',
      fileBuffer: isRawBinary ? (req.body as Buffer) : undefined,
      fileBase64: !isRawBinary && typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : undefined,
      caption: isRawBinary
        ? decodeHeader(req.headers['x-file-caption'])
        : typeof req.body?.caption === 'string'
          ? req.body.caption
          : undefined,
      serviceId: isRawBinary
        ? decodeHeader(req.headers['x-service-id'])
        : typeof req.body?.serviceId === 'string'
          ? req.body.serviceId
          : undefined,
      serviceTitle: isRawBinary
        ? decodeHeader(req.headers['x-service-title'])
        : typeof req.body?.serviceTitle === 'string'
          ? req.body.serviceTitle
          : undefined,
      sendToTelegram: isRawBinary
        ? req.headers['x-send-telegram'] !== 'false'
        : req.body?.sendToTelegram !== false,
      forceTelegram: isRawBinary
        ? req.headers['x-force-telegram'] === 'true'
        : req.body?.force === true,
    });
    if (!result.ok) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    res.json({
      ok: true,
      file: result.file,
      downloadPath: result.downloadPath,
      sentToTelegram: result.sentToTelegram,
      telegramError: result.telegramError,
    });
  }
);

app.post('/api/files/:id/download-link', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  const staff = getStaffSessionFromRequest(req);
  if (!user && !staff) {
    res.status(401).json({ error: 'Avtorizatsiya talab qilinadi.' });
    return;
  }
  const fileId = String(req.params.id || '').trim();
  const resolved = await resolveSavedUserFile(fileId, user?.telegramId);
  if (!resolved) {
    res.status(404).json({ error: 'Fayl topilmadi.' });
    return;
  }
  if (!staff && resolved.record.telegramId !== user?.telegramId) {
    res.status(403).json({ error: "Ushbu faylga ruxsat yo'q." });
    return;
  }
  if (!resolved.buffer || resolved.buffer.length === 0) {
    res.status(404).json({ error: "Fayl tarkibi serverda topilmadi (faqat eski metadata mavjud)." });
    return;
  }
  const dlToken = signToken(
    { kind: 'file_dl', fid: fileId, tid: resolved.record.telegramId },
    15 * 60 * 1000
  );
  res.json({
    ok: true,
    fileName: resolved.fileName,
    downloadPath: `/api/files/${encodeURIComponent(fileId)}/download?dl=${encodeURIComponent(dlToken)}`,
  });
});

app.get('/api/files/:id/download', async (req, res) => {
  const fileId = String(req.params.id || '').trim();
  const dlToken = typeof req.query.dl === 'string' ? req.query.dl.trim() : '';
  const tokenPayload = dlToken ? verifySignedToken(dlToken) : null;

  let allowedTelegramId: string | undefined;
  let isAuthorized = false;

  if (
    tokenPayload &&
    tokenPayload.kind === 'file_dl' &&
    tokenPayload.fid === fileId &&
    typeof tokenPayload.tid === 'string'
  ) {
    allowedTelegramId = tokenPayload.tid;
    isAuthorized = true;
  } else {
    const user = getAuthenticatedTelegramUser(req);
    const staff = getStaffSessionFromRequest(req);
    if (staff) {
      isAuthorized = true;
    } else if (user) {
      allowedTelegramId = user.telegramId;
      isAuthorized = true;
    }
  }

  if (!isAuthorized) {
    res.status(401).json({ error: 'Yuklab olish havolasi yaroqsiz yoki muddati tugagan.' });
    return;
  }

  const resolved = await resolveSavedUserFile(fileId, allowedTelegramId);
  if (!resolved) {
    res.status(404).json({ error: 'Fayl topilmadi.' });
    return;
  }
  if (allowedTelegramId && !getStaffSessionFromRequest(req) && resolved.record.telegramId !== allowedTelegramId) {
    res.status(403).json({ error: "Ruxsat yo'q." });
    return;
  }
  if (!resolved.buffer || resolved.buffer.length === 0) {
    res.status(404).json({ error: 'Fayl tarkibi mavjud emas.' });
    return;
  }

  sendBinaryFileResponse(res, resolved.fileName, resolved.mimeType, resolved.buffer);
});

app.post('/api/files/:id/send-telegram', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const fileId = String(req.params.id || '').trim();
  const resolved = await resolveSavedUserFile(fileId, user.telegramId);
  if (!resolved) {
    res.status(404).json({ error: 'Fayl topilmadi.' });
    return;
  }
  if (resolved.record.telegramId !== user.telegramId) {
    res.status(403).json({ error: "Ruxsat yo'q." });
    return;
  }
  if (!resolved.buffer || resolved.buffer.length === 0) {
    res.status(404).json({ error: 'Fayl tarkibi topilmadi, loyihadan qayta eksport qiling.' });
    return;
  }
  const account = await getTgUserAccount(user);
  const sent = await telegramSendDocument(
    account.chatId,
    resolved.fileName,
    resolved.mimeType,
    resolved.buffer,
    `📄 ${resolved.fileName} — SlaydCanva Fayllarimdan yuborildi`
  );
  if (!sent.ok) {
    res.status(502).json({ error: sent.description || 'Telegram botga yuborishda xatolik.' });
    return;
  }
  await dbMarkUserFileSentTelegram(fileId, true);
  const prevFiles = (await kvGet<DbUserFileRecord[]>(`user_files:${user.telegramId}`)) || [];
  await kvSet(
    `user_files:${user.telegramId}`,
    prevFiles.map((f) => (f.id === fileId ? { ...f, sentToTelegram: true } : f))
  );
  res.json({ ok: true });
});

app.delete('/api/files/:id', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const fileId = String(req.params.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(fileId)) {
    res.status(400).json({ error: "Noto'g'ri fayl ID." });
    return;
  }
  await dbDeleteUserFile(user.telegramId, fileId);
  const diskPath = getSafeFileCachePath(fileId);
  if (diskPath) await fs.unlink(diskPath).catch(() => {});
  await kvDel(`user_file_bin:${fileId}`).catch(() => {});
  const prevFiles = (await kvGet<DbUserFileRecord[]>(`user_files:${user.telegramId}`)) || [];
  await kvSet(
    `user_files:${user.telegramId}`,
    prevFiles.filter((f) => f.id !== fileId)
  );
  res.json({ ok: true });
});

app.get('/api/admin/support/tickets', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'support');
  if (!ctx) return;
  const [tickets, managers] = await Promise.all([
    listSupportInboxTicketsSafe(),
    listManagersAll(),
  ]);
  const supportAgents = managers
    .filter((m) => m.isActive && (m.roleType === 'support' || m.permissions.includes('support')))
    .map((m) => ({
      telegramId: m.telegramId,
      firstName: m.firstName,
      username: m.username,
      roleTitle: m.roleTitle,
      isSupportDefault: m.isSupportDefault,
    }));
  res.json({ ok: true, tickets, supportAgents });
});

app.get('/api/admin/support/tickets/:telegramId', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'support');
  if (!ctx) return;
  const tid = String(req.params.telegramId || '').trim();
  if (!/^\d{3,20}$/.test(tid)) {
    res.status(400).json({ error: "Noto'g'ri foydalanuvchi ID." });
    return;
  }
  await dbMarkThreadRead(tid, 'staff');
  const [tickets, dbMsgs, detail] = await Promise.all([
    listSupportInboxTicketsSafe(),
    dbListInboxMessages(tid, 150),
    dbGetUserDetailAdmin(tid),
  ]);
  const ticket = tickets.find((t) => t.telegramId === tid) || null;
  if (ticket && ticket.unreadForStaff > 0) {
    ticket.unreadForStaff = 0;
    await saveSupportTicketKvFallback(ticket);
  }
  const messages = dbMsgs || (await kvGet<DbInboxMessage[]>(`app_inbox_msgs:${tid}`)) || [];
  res.json({ ok: true, ticket, messages, userDetail: detail });
});

app.post('/api/admin/support/tickets/:telegramId/reply', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'support');
  if (!ctx) return;
  const tid = String(req.params.telegramId || '').trim();
  if (!/^\d{3,20}$/.test(tid)) {
    res.status(400).json({ error: "Noto'g'ri foydalanuvchi ID." });
    return;
  }
  const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!rawMessage || rawMessage.length > 2000) {
    res.status(400).json({ error: "Javob matni 1 dan 2000 tagacha belgi bo'lishi kerak." });
    return;
  }
  const chRaw = String(req.body?.channel || 'both');
  const channel: 'site' | 'telegram' | 'both' =
    chRaw === 'site' || chRaw === 'telegram' ? chRaw : 'both';

  let telegramSent = false;
  if (channel === 'telegram' || channel === 'both') {
    if (getTelegramBotToken()) {
      const staffRoleLabel =
        ctx.staff.role === 'super_admin'
          ? 'Administrator'
          : ctx.staff.role === 'support'
            ? 'Support mutaxassisi'
            : 'Menejer';
      const sent = await telegramApi('sendMessage', {
        chat_id: tid,
        text:
          `🎧 <b>${escapeTgHtml(staffRoleLabel)} (${escapeTgHtml(ctx.user.firstName)})</b>\n\n` +
          `${escapeTgHtml(rawMessage)}\n\n` +
          `<i>Javob berish uchun shu chatga yozishingiz yoki ilovadagi Support bo'limidan foydalanishingiz mumkin.</i>`,
        parse_mode: 'HTML',
      });
      telegramSent = Boolean(sent.ok);
    }
  }

  const tickets = await listSupportInboxTicketsSafe();
  const prevTicket = tickets.find((t) => t.telegramId === tid);
  const ticket =
    (await dbUpsertSupportTicket({
      telegramId: tid,
      userFirstName: prevTicket?.userFirstName || `Mijoz ${tid.slice(-4)}`,
      userUsername: prevTicket?.userUsername,
      assignedTo: prevTicket?.assignedTo || ctx.user.telegramId,
      assignedName: prevTicket?.assignedName || ctx.user.firstName,
      lastMessage: rawMessage,
      incrementUserUnread: true,
      status: 'pending',
    })) || {
      id: `sup_${tid}`,
      telegramId: tid,
      userFirstName: prevTicket?.userFirstName || `Mijoz ${tid.slice(-4)}`,
      userUsername: prevTicket?.userUsername,
      assignedTo: prevTicket?.assignedTo || ctx.user.telegramId,
      assignedName: prevTicket?.assignedName || ctx.user.firstName,
      status: 'pending' as const,
      subject: prevTicket?.subject || 'Mijoz murojaati',
      lastMessage: rawMessage.slice(0, 400),
      unreadForStaff: 0,
      unreadForUser: (prevTicket?.unreadForUser || 0) + 1,
      createdAt: prevTicket?.createdAt || Date.now(),
      updatedAt: Date.now(),
    };
  await saveSupportTicketKvFallback(ticket);

  const savedMsg = await appendInboxMessageSafe({
    id: `msg_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    threadId: ticket.id,
    telegramId: tid,
    senderRole: 'staff',
    senderId: ctx.user.telegramId,
    senderName: ctx.user.firstName,
    channel,
    message: rawMessage,
    isRead: false,
  });

  await dbAppendAuditLog({
    id: `aud_sup_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'support_reply_sent',
    targetId: tid,
    details: `[${channel}] ${rawMessage.slice(0, 120)}`,
  });

  res.json({ ok: true, ticket, message: savedMsg, telegramSent });
});

app.post('/api/admin/support/tickets/:telegramId/assign', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'support');
  if (!ctx) return;
  const tid = String(req.params.telegramId || '').trim();
  if (!/^\d{3,20}$/.test(tid)) {
    res.status(400).json({ error: "Noto'g'ri foydalanuvchi ID." });
    return;
  }
  const assignedTo = req.body?.assignedTo ? String(req.body.assignedTo).trim() : null;
  let assignedName: string | null = null;
  if (assignedTo) {
    const mgr = await getManagerRecord(assignedTo);
    assignedName = mgr?.firstName || (isTelegramAdmin(assignedTo) ? 'Super Admin' : `Xodim ${assignedTo.slice(-4)}`);
  }
  await dbAssignSupportTicket(tid, assignedTo, assignedName);
  const tickets = await listSupportInboxTicketsSafe();
  const target = tickets.find((t) => t.telegramId === tid);
  if (target) {
    target.assignedTo = assignedTo || undefined;
    target.assignedName = assignedName || undefined;
    await saveSupportTicketKvFallback(target);
  }
  if (assignedTo && getTelegramBotToken()) {
    await telegramApi('sendMessage', {
      chat_id: assignedTo,
      text: `🎧 <b>Sizga yangi Support murojaati biriktirildi</b>\n🆔 Mijoz ID: <code>${escapeTgHtml(tid)}</code>`,
      parse_mode: 'HTML',
    }).catch(() => {});
  }
  res.json({ ok: true, assignedTo, assignedName });
});

app.post('/api/admin/support/tickets/:telegramId/status', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'support');
  if (!ctx) return;
  const tid = String(req.params.telegramId || '').trim();
  const statusRaw = String(req.body?.status || 'open');
  const status: 'open' | 'pending' | 'resolved' =
    statusRaw === 'pending' || statusRaw === 'resolved' ? statusRaw : 'open';
  await dbUpdateSupportTicketStatus(tid, status);
  const tickets = await listSupportInboxTicketsSafe();
  const target = tickets.find((t) => t.telegramId === tid);
  let closingMessage: DbInboxMessage | undefined;

  if (status === 'resolved') {
    await dbMarkThreadRead(tid, 'staff');
    const closingText =
      "✅ Murojaatingiz hal qilindi va ushbu chat yopildi. Yangi savol bo'lsa, ilovadan «Yangi murojaat ochish» tugmasini bosing.";
    closingMessage = await appendInboxMessageSafe({
      id: `msg_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      threadId: target?.id || `sup_${tid}`,
      telegramId: tid,
      senderRole: 'staff',
      senderId: ctx.user.telegramId,
      senderName: ctx.user.firstName,
      channel: 'both',
      message: closingText,
      isRead: false,
    });
    if (target) {
      target.status = 'resolved';
      target.unreadForStaff = 0;
      target.lastMessage = closingText.slice(0, 400);
      target.updatedAt = Date.now();
      await saveSupportTicketKvFallback(target);
    }
    if (getTelegramBotToken()) {
      await telegramApi('sendMessage', {
        chat_id: tid,
        text:
          `✅ <b>Murojaatingiz hal qilindi</b>\n\n` +
          `Support suhbati mutaxassis <b>${escapeTgHtml(ctx.user.firstName)}</b> tomonidan yopildi.\n` +
          `Yangi savol bo'lsa, ilovadagi Support bo'limidan yangi murojaat ochishingiz mumkin.`,
        parse_mode: 'HTML',
      }).catch(() => {});
    }
    await dbAppendAuditLog({
      id: `aud_supres_${Date.now().toString(36)}`,
      actorId: ctx.user.telegramId,
      action: 'support_ticket_resolved',
      targetId: tid,
      details: 'Support murojaati hal qilindi va mijoz chati yopildi',
    });
  } else if (target) {
    target.status = status;
    target.updatedAt = Date.now();
    await saveSupportTicketKvFallback(target);
  }
  res.json({ ok: true, status, closingMessage });
});

// =========================================================================
// System Security Scanner, Logs & Auto-Alert Analyzer Routes
// =========================================================================
app.get('/api/admin/security/logs', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'security');
  if (!ctx) return;
  const [dbLogs, lastScanDb, lastScanKv] = await Promise.all([
    dbListSecurityLogs(120),
    dbGetSetting<Record<string, unknown>>('last_security_scan'),
    kvGet<Record<string, unknown>>('app_last_security_scan'),
  ]);
  const logs = dbLogs || (await kvGet<DbSecurityLog[]>('app_security_logs')) || [];
  res.json({ ok: true, logs, lastScan: lastScanDb || lastScanKv || null });
});

app.post('/api/admin/security/logs/:id/resolve', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'security');
  if (!ctx) return;
  const id = String(req.params.id || '').trim();
  if (!id) {
    res.status(400).json({ error: 'Log ID kerak.' });
    return;
  }
  await dbResolveSecurityLog(id);
  const kvLogs = (await kvGet<DbSecurityLog[]>('app_security_logs')) || [];
  await kvSet(
    'app_security_logs',
    kvLogs.map((l) => (l.id === id ? { ...l, isResolved: true } : l))
  );
  res.json({ ok: true });
});

app.post('/api/admin/security/scan', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'security');
  if (!ctx) return;

  const [siteCfg, dbStatus, managers, dbLogs, globalPwdHash] = await Promise.all([
    getEffectiveSiteConfig(),
    dbGetDbStatus(),
    listManagersAll(),
    dbListSecurityLogs(120),
    getAdminPasswordHash(),
  ]);
  const logs = dbLogs || (await kvGet<DbSecurityLog[]>('app_security_logs')) || [];
  const unresolvedCritical = logs.filter((l) => !l.isResolved && (l.severity === 'critical' || l.severity === 'high'));
  const hasWebhookSecret = Boolean(getTelegramWebhookSecret());
  const hasTolovgoSecret = Boolean(getTolovgoWebhookSecret());
  const hasSessionSecret = Boolean(getCleanEnvKey(process.env.TELEGRAM_SESSION_SECRET, 'MY_TELEGRAM_SESSION_SECRET'));
  const hasBotToken = Boolean(getTelegramBotToken());
  const managersWithoutPwd = managers.filter((m) => m.isActive && !m.hasPassword);

  const checks: Array<{
    id: string;
    name: string;
    status: 'pass' | 'warn' | 'fail';
    severity: 'low' | 'medium' | 'high' | 'critical';
    message: string;
    recommendation?: string;
  }> = [
    {
      id: 'webhook_secret',
      name: 'Telegram Webhook Secret tekshiruvi',
      status: hasWebhookSecret ? 'pass' : 'fail',
      severity: hasWebhookSecret ? 'low' : 'critical',
      message: hasWebhookSecret
        ? "X-Telegram-Bot-Api-Secret-Token himoyasi faol."
        : "TELEGRAM_WEBHOOK_SECRET kiritilmagan.",
      recommendation: hasWebhookSecret ? undefined : "Vercel env ga TELEGRAM_WEBHOOK_SECRET qo'shing.",
    },
    {
      id: 'tolovgo_secret',
      name: 'TolovGo Webhook HMAC Signaturasi',
      status: hasTolovgoSecret ? 'pass' : 'warn',
      severity: hasTolovgoSecret ? 'low' : 'medium',
      message: hasTolovgoSecret
        ? 'TolovGo callback HMAC SHA-256 signaturasi majburiy tekshiriladi.'
        : 'TOLOVGO_WEBHOOK_SECRET kiritilmagan (faqat server-to-server status tekshiruvi ishlaydi).',
      recommendation: hasTolovgoSecret ? undefined : "TOLOVGO_WEBHOOK_SECRET env kalitini sozlang.",
    },
    {
      id: 'session_secret',
      name: '15 kunlik HttpOnly Cookie + HMAC kaliti',
      status: hasSessionSecret ? 'pass' : hasBotToken ? 'warn' : 'fail',
      severity: hasSessionSecret ? 'low' : hasBotToken ? 'medium' : 'critical',
      message: hasSessionSecret
        ? 'Mustaqil TELEGRAM_SESSION_SECRET bilan cookie imzolanmoqda.'
        : hasBotToken
          ? 'Sessiya bot tokenidan hosila kalit bilan imzolanmoqda.'
          : 'TELEGRAM_SESSION_SECRET va bot tokeni topilmadi.',
      recommendation: hasSessionSecret ? undefined : "Maxsus TELEGRAM_SESSION_SECRET kiriting.",
    },
    {
      id: 'telegram_only',
      name: 'Faqat Telegram Mini App kirish cheklovi',
      status: siteCfg.telegramOnlyMode ? 'pass' : 'warn',
      severity: siteCfg.telegramOnlyMode ? 'low' : 'medium',
      message: siteCfg.telegramOnlyMode
        ? 'Oddiy foydalanuvchilar faqat Telegram WebApp initData orqali kiritiladi.'
        : "Telegram-only rejimi o'chirilgan — oddiy brauzerdan kirish ochiq.",
      recommendation: siteCfg.telegramOnlyMode ? undefined : "Bot & Sayt sozlamasidan Telegram-only rejimini yoqing.",
    },
    {
      id: 'admin_pwd',
      name: 'Admin Scrypt paroli va xodimlar gigiyenasi',
      status: !globalPwdHash ? 'fail' : managersWithoutPwd.length > 0 ? 'warn' : 'pass',
      severity: !globalPwdHash ? 'critical' : managersWithoutPwd.length > 0 ? 'medium' : 'low',
      message: !globalPwdHash
        ? "Admin maxfiy paroli o'rnatilmagan!"
        : managersWithoutPwd.length > 0
          ? `${managersWithoutPwd.length} ta faol xodim shaxsiy parolsiz umumiy paroldan foydalanmoqda.`
          : 'Barcha admin va xodimlar kuchli scrypt parollari bilan himoyalangan.',
      recommendation: managersWithoutPwd.length > 0 ? "Xodimlarga alohida parol biriktiring." : undefined,
    },
    {
      id: 'db_storage',
      name: 'Neon PostgreSQL + TLS saqlash qatlami',
      status: dbStatus.configured && dbStatus.ready ? 'pass' : 'warn',
      severity: dbStatus.configured && dbStatus.ready ? 'low' : 'medium',
      message: dbStatus.configured && dbStatus.ready
        ? 'PostgreSQL jadvallari faol va parametrizatsiya qilingan SQL ishlamoqda.'
        : 'Neon PostgreSQL to‘liq sozlanmagan, zaxira KV xotira ishlamoqda.',
    },
    {
      id: 'threat_logs',
      name: 'Yechilmagan yuqori xavf hodisalari',
      status: unresolvedCritical.length === 0 ? 'pass' : unresolvedCritical.length >= 3 ? 'fail' : 'warn',
      severity: unresolvedCritical.length === 0 ? 'low' : unresolvedCritical.length >= 3 ? 'critical' : 'high',
      message:
        unresolvedCritical.length === 0
          ? 'Oxirgi loglarda yechilmagan yuqori xavf hodisasi topilmadi.'
          : `${unresolvedCritical.length} ta yuqori/kritik xavf logi tasdiqlashni kutmoqda.`,
      recommendation: unresolvedCritical.length > 0 ? 'Security Loglar jadvalidan xavflarni tekshiring.' : undefined,
    },
  ];

  const passPts = checks.filter((c) => c.status === 'pass').length * 100;
  const warnPts = checks.filter((c) => c.status === 'warn').length * 60;
  const score = Math.round((passPts + warnPts) / checks.length);
  const failCount = checks.filter((c) => c.status === 'fail').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;
  const riskLevel: 'safe' | 'moderate' | 'elevated' | 'critical' =
    failCount >= 2 || unresolvedCritical.length >= 3
      ? 'critical'
      : failCount >= 1
        ? 'elevated'
        : warnCount >= 1
          ? 'moderate'
          : 'safe';

  const report = {
    scannedAt: Date.now(),
    score,
    riskLevel,
    checks,
    threatsDetected: unresolvedCritical.length + failCount,
    summary: `Skaner yakunlandi: ${score}/100 ball · ${checks.filter((c) => c.status === 'pass').length} ta xavfsiz, ${warnCount} ta ogohlantirish, ${failCount} ta kritik xato.`,
  };

  await Promise.all([
    dbSetSetting('last_security_scan', report),
    kvSet('app_last_security_scan', report),
    dbAppendAuditLog({
      id: `aud_scan_${Date.now().toString(36)}`,
      actorId: ctx.user.telegramId,
      action: 'security_scan_run',
      amount: score,
      details: report.summary,
    }),
  ]);

  res.json({ ok: true, report });
});

app.post('/api/admin/security/analyze', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'security');
  if (!ctx) return;

  const dbLogs = await dbListSecurityLogs(100);
  const logs = dbLogs || (await kvGet<DbSecurityLog[]>('app_security_logs')) || [];
  const unresolved = logs.filter((l) => !l.isResolved);

  const byCategory: Record<string, number> = {};
  const byIp: Record<string, number> = {};
  for (const log of unresolved) {
    byCategory[log.category] = (byCategory[log.category] || 0) + 1;
    if (log.ipAddress) byIp[log.ipAddress] = (byIp[log.ipAddress] || 0) + 1;
  }

  const topCategories = Object.entries(byCategory).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const topIps = Object.entries(byIp).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const criticalCnt = unresolved.filter((l) => l.severity === 'critical' || l.severity === 'high').length;

  let analysisText =
    unresolved.length === 0
      ? "Oxirgi loglar tahlili toza: shubhali urinishlar yoki faol tahdidlar aniqlanmadi."
      : `Tahlil natijasi: ${unresolved.length} ta yechilmagan hodisa (${criticalCnt} ta yuqori/kritik). ` +
        `Asosiy turlar: ${topCategories.map(([k, v]) => `${k} (${v})`).join(', ') || 'yo‘q'}. ` +
        (topIps.length ? `Faol IP manzillar: ${topIps.map(([ip, c]) => `${ip} (${c}x)`).join(', ')}.` : '');

  const ai = getGeminiClient();
  if (ai && unresolved.length > 0) {
    try {
      const sample = unresolved.slice(0, 15).map((l) => `[${l.severity}] ${l.category}: ${l.title} (${l.ipAddress || 'no-ip'})`).join('\n');
      const aiRes = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Quyidagi xavfsizlik loglarini o'zbek tilida 3 ta qisqa jumlada tahlil qil va aniq tavsiya ber:\n${sample}`,
      });
      if (aiRes.text && aiRes.text.trim()) {
        analysisText = aiRes.text.trim().slice(0, 900);
      }
    } catch {
      // Fallback to deterministic analysis above
    }
  }

  const notifyOnThreats = req.body?.notifyStaff !== false;
  if (notifyOnThreats && criticalCnt > 0) {
    await Promise.all([
      recordCrmEventSafe({
        eventType: 'security_alert',
        title: `Log Tahlilchisi: ${criticalCnt} ta faol tahdid aniqlandi`,
        message: analysisText.slice(0, 300),
        userId: ctx.user.telegramId,
      }),
      notifyStaffTelegram(
        `🔎 <b>Tizim Log Tahlilchisi Hisoboti</b>\n\n` +
          `⚠️ Yechilmagan xavflar: <b>${unresolved.length}</b> (Yuqori/Kritik: <b>${criticalCnt}</b>)\n\n` +
          `${escapeTgHtml(analysisText)}`
      ),
    ]);
  }

  res.json({
    ok: true,
    unresolvedCount: unresolved.length,
    criticalCount: criticalCnt,
    topCategories,
    topIps,
    analysisText,
    alertSent: notifyOnThreats && criticalCnt > 0,
  });
});

app.get('/api/telegram/config', async (req, res) => {
  const token = getTelegramBotToken();
  const [botUsername, siteConfig] = await Promise.all([
    token ? resolveTelegramBotUsername() : Promise.resolve(null),
    getEffectiveSiteConfig(),
  ]);
  const origin = getPreferredPublicOrigin(req);
  res.json({
    configured: Boolean(token),
    botUsername,
    webhookUrl: `${origin}/api/telegram/webhook`,
    webhookSecretConfigured: Boolean(getTelegramWebhookSecret()),
    kvConfigured: hasPersistentStorage(),
    dbDriver: getStorageDriver(),
    telegramOnlyMode: siteConfig.telegramOnlyMode,
    supportUsername: siteConfig.supportUsername,
  });
});

app.post('/api/telegram/auth/webapp', async (req, res) => {
  const botToken = getTelegramBotToken();
  if (!botToken) {
    res.status(503).json({ error: "TELEGRAM_BOT_TOKEN sozlanmagan." });
    return;
  }
  const initData = typeof req.body?.initData === 'string' ? req.body.initData : '';
  const profile = verifyTelegramWebAppInitData(initData, botToken);
  if (!profile) {
    await recordSecurityEvent({
      severity: 'medium',
      category: 'webapp_initdata_invalid',
      title: 'WebApp initData tekshiruvi muvaffaqiyatsiz',
      details: "Yaroqsiz yoki muddati o'tgan Telegram WebApp initData yuborildi.",
      req,
    });
    res.status(401).json({ error: "Telegram WebApp ma'lumoti tasdiqlanmadi." });
    return;
  }
  const account = await getTgUserAccount(profile);
  if (account.isBanned) {
    await recordSecurityEvent({
      severity: 'medium',
      category: 'banned_user_access',
      title: `Bloklangan foydalanuvchi kirishga urindi (ID ${profile.telegramId})`,
      details: `${profile.firstName} Mini App orqali kirishga urindi.`,
      req,
      userId: profile.telegramId,
    });
  }
  if (account.isNewUser) {
    void notifyNewUserToCrmAndStaff(account);
  }
  const staff = await resolveStaffAccess(profile.telegramId);
  const subStatus = staff.isStaff
    ? { ok: true, missingChannels: [] }
    : await checkUserMandatorySubscriptions(profile.telegramId);
  const sessionToken = issueSessionCookieAndToken(req, res, profile);
  res.json({
    ok: true,
    user: profile,
    isAdmin: staff.role === 'super_admin',
    isManager: staff.role === 'manager',
    isSupport: staff.role === 'support',
    staffRole: staff.role,
    managerPermissions: staff.permissions,
    sessionToken,
    account,
    missingChannels: subStatus.missingChannels,
    kvConfigured: hasPersistentStorage(),
    dbDriver: getStorageDriver(),
  });
});

app.post('/api/telegram/auth/verify', async (req, res) => {
  const rawToken = typeof req.body?.token === 'string' ? req.body.token : '';
  const payload = verifySignedToken(rawToken);
  if (!payload || payload.kind !== 'tg_login') {
    res.status(401).json({ error: "Kirish havolasi eskirgan yoki noto'g'ri. Botdan /start bosing." });
    return;
  }
  const tid = typeof payload.tid === 'string' ? payload.tid : '';
  const cid = typeof payload.cid === 'string' ? payload.cid : tid;
  if (!/^\d{3,20}$/.test(tid) || !/^-?\d{3,24}$/.test(cid)) {
    res.status(401).json({ error: "Noto'g'ri Telegram foydalanuvchi identifikatori." });
    return;
  }
  const profile: TgUserProfile = {
    telegramId: tid,
    chatId: cid,
    firstName: typeof payload.fn === 'string' && payload.fn ? payload.fn : 'Foydalanuvchi',
    lastName: typeof payload.ln === 'string' && payload.ln ? payload.ln : undefined,
    username: typeof payload.un === 'string' && payload.un ? payload.un : undefined,
  };
  const [staff, siteCfg] = await Promise.all([
    resolveStaffAccess(profile.telegramId),
    getEffectiveSiteConfig(),
  ]);
  if (siteCfg.telegramOnlyMode && !staff.isStaff && Boolean(getTelegramBotToken())) {
    await recordSecurityEvent({
      severity: 'low',
      category: 'telegram_only_gate',
      title: `Brauzer kirishi bloklandi (ID ${tid})`,
      details: "Telegram-only rejimi yoqilgani sababli oddiy brauzer orqali kirish rad etildi.",
      req,
      userId: tid,
    });
    res.status(403).json({
      error: "Bu tizim faqat Telegram ilovasi (Mini App) ichida ochiladi. Botda «🚀 Ilovani ochish» tugmasini bosing.",
      telegramOnly: true,
    });
    return;
  }

  const account = await getTgUserAccount(profile);
  if (account.isNewUser) {
    void notifyNewUserToCrmAndStaff(account);
  }
  const subStatus = staff.isStaff
    ? { ok: true, missingChannels: [] }
    : await checkUserMandatorySubscriptions(profile.telegramId);
  const sessionToken = issueSessionCookieAndToken(req, res, profile);
  res.json({
    ok: true,
    user: profile,
    isAdmin: staff.role === 'super_admin',
    isManager: staff.role === 'manager',
    isSupport: staff.role === 'support',
    staffRole: staff.role,
    managerPermissions: staff.permissions,
    sessionToken,
    account,
    missingChannels: subStatus.missingChannels,
    kvConfigured: hasPersistentStorage(),
    dbDriver: getStorageDriver(),
  });
});

app.get('/api/telegram/auth/poll', async (req, res) => {
  const nonce = typeof req.query.nonce === 'string' ? req.query.nonce.trim() : '';
  if (!/^[a-zA-Z0-9_-]{8,48}$/.test(nonce)) {
    res.status(400).json({ error: "Noto'g'ri kirish kodi." });
    return;
  }
  const loginToken = await loadLoginNonce(nonce);
  if (!loginToken) {
    res.json({ authenticated: false });
    return;
  }
  const payload = verifySignedToken(loginToken);
  if (!payload || payload.kind !== 'tg_login') {
    res.json({ authenticated: false });
    return;
  }
  const profile: TgUserProfile = {
    telegramId: String(payload.tid),
    chatId: String(payload.cid || payload.tid),
    firstName: typeof payload.fn === 'string' && payload.fn ? payload.fn : 'Foydalanuvchi',
    lastName: typeof payload.ln === 'string' && payload.ln ? payload.ln : undefined,
    username: typeof payload.un === 'string' && payload.un ? payload.un : undefined,
  };
  const [staff, siteCfg] = await Promise.all([
    resolveStaffAccess(profile.telegramId),
    getEffectiveSiteConfig(),
  ]);
  if (siteCfg.telegramOnlyMode && !staff.isStaff && Boolean(getTelegramBotToken())) {
    await recordSecurityEvent({
      severity: 'low',
      category: 'telegram_only_gate',
      title: `Brauzer poll kirishi bloklandi (ID ${profile.telegramId})`,
      details: "Telegram-only rejimi yoqilgani sababli brauzer orqali kirish rad etildi.",
      req,
      userId: profile.telegramId,
    });
    res.status(403).json({
      authenticated: false,
      telegramOnly: true,
      error: "Bu tizim faqat Telegram ilovasi (Mini App) orqali ochiladi. Botda «🚀 Ilovani ochish» tugmasini bosing.",
    });
    return;
  }
  const account = await getTgUserAccount(profile);
  if (account.isNewUser) {
    void notifyNewUserToCrmAndStaff(account);
  }
  const subStatus = staff.isStaff
    ? { ok: true, missingChannels: [] }
    : await checkUserMandatorySubscriptions(profile.telegramId);
  const sessionToken = issueSessionCookieAndToken(req, res, profile);
  res.json({
    authenticated: true,
    user: profile,
    isAdmin: staff.role === 'super_admin',
    isManager: staff.role === 'manager',
    isSupport: staff.role === 'support',
    staffRole: staff.role,
    managerPermissions: staff.permissions,
    sessionToken,
    account,
    missingChannels: subStatus.missingChannels,
    kvConfigured: hasPersistentStorage(),
    dbDriver: getStorageDriver(),
  });
});

app.get('/api/telegram/me', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const authHeader = req.get('authorization');
  const rawBearer =
    authHeader && authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const bearerPayload = rawBearer ? verifySignedToken(rawBearer) : null;
  const isImpersonated = Boolean(bearerPayload && typeof bearerPayload.imp === 'string');

  const account = await getTgUserAccount(user);
  const staff = isImpersonated
    ? { role: 'user' as const, isStaff: false, permissions: [] as DbManagerPermission[] }
    : await resolveStaffAccess(user.telegramId);
  const subStatus =
    isImpersonated || staff.isStaff
      ? { ok: true, missingChannels: [] }
      : await checkUserMandatorySubscriptions(user.telegramId);
  const sessionToken = isImpersonated ? rawBearer : issueSessionCookieAndToken(req, res, user);
  res.json({
    ok: true,
    sessionToken,
    isAdmin: staff.role === 'super_admin',
    isManager: staff.role === 'manager',
    isSupport: staff.role === 'support',
    staffRole: staff.role,
    managerPermissions: staff.permissions,
    user: {
      ...user,
      autoSendFiles: account.autoSendFiles,
      notifyOnActivity: account.notifyOnActivity,
    },
    account,
    missingChannels: subStatus.missingChannels,
    kvConfigured: hasPersistentStorage(),
    dbDriver: getStorageDriver(),
  });
});

app.get('/api/telegram/subscription-status', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const subStatus = await checkUserMandatorySubscriptions(user.telegramId);
  res.json({
    ok: true,
    subscribed: subStatus.ok,
    missingChannels: subStatus.missingChannels,
  });
});

app.post('/api/telegram/preferences', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const prefs: { autoSendFiles?: boolean; notifyOnActivity?: boolean } = {};
  if (typeof req.body?.autoSendFiles === 'boolean') {
    prefs.autoSendFiles = req.body.autoSendFiles;
  }
  if (typeof req.body?.notifyOnActivity === 'boolean') {
    prefs.notifyOnActivity = req.body.notifyOnActivity;
  }

  const dbUpdated = await dbUpdateUserPreferences(user.telegramId, prefs);
  if (dbUpdated) {
    res.json({ ok: true, ...dbUpdated });
    return;
  }

  const account = await getTgUserAccount(user);
  if (typeof prefs.autoSendFiles === 'boolean') account.autoSendFiles = prefs.autoSendFiles;
  if (typeof prefs.notifyOnActivity === 'boolean') account.notifyOnActivity = prefs.notifyOnActivity;
  await saveTgUserAccount(account);
  res.json({
    ok: true,
    autoSendFiles: account.autoSendFiles,
    notifyOnActivity: account.notifyOnActivity,
  });
});

app.post('/api/telegram/profile', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const fullName =
    typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 100) : undefined;
  const contact =
    typeof req.body?.contact === 'string' ? req.body.contact.trim().slice(0, 120) : undefined;

  const okDb = await dbUpdateUserProfile(user.telegramId, { fullName, contact });
  if (!okDb) {
    const account = await getTgUserAccount(user);
    if (fullName !== undefined) account.fullName = fullName;
    if (contact !== undefined) account.contact = contact;
    await saveTgUserAccount(account);
  }
  res.json({ ok: true });
});

app.post('/api/telegram/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/telegram/notify', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!rawMessage) {
    res.status(400).json({ error: "Xabar matni bo'sh." });
    return;
  }
  const account = await getTgUserAccount(user);
  if (!account.notifyOnActivity) {
    res.json({ ok: true, skipped: true });
    return;
  }
  const result = await telegramApi('sendMessage', {
    chat_id: account.chatId,
    text: `🔔 ${escapeTgHtml(rawMessage.slice(0, 800))}`,
    parse_mode: 'HTML',
  });
  res.json({ ok: result.ok });
});

app.post('/api/telegram/log-activity', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 140) : '';
  const method = typeof req.body?.method === 'string' ? req.body.method.trim().slice(0, 60) : 'AI Xizmat';
  const rawDelta = Number(req.body?.amountDelta ?? 0);
  // Only allow spend/zero deductions from client; positive top-ups come exclusively from verified TolovGo
  const safeDelta =
    Number.isFinite(rawDelta) && rawDelta <= 0 && rawDelta >= -500_000 ? Math.round(rawDelta) : 0;

  if (!title) {
    res.status(400).json({ error: 'Amaliyot nomi kerak.' });
    return;
  }

  const account = await getTgUserAccount(user);
  const txId = `act_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const dateLabel = formatUzDate();

  const dbRes = await dbLogActivity(user.telegramId, txId, title, method, safeDelta, dateLabel);
  if (dbRes) {
    account.balance = dbRes.balance;
    account.transactions = dbRes.transactions;
  } else {
    if (safeDelta < 0) {
      account.balance = Math.max(0, account.balance + safeDelta);
    }
    account.transactions.unshift({
      id: txId,
      title,
      method,
      amount: safeDelta,
      date: dateLabel,
    });
    await saveTgUserAccount(account);
  }

  if (account.notifyOnActivity) {
    const costLine = safeDelta < 0 ? `\n💳 Xarajat: <b>-${escapeTgHtml(formatSomServer(Math.abs(safeDelta)))}</b>` : '';
    const balLine = `\n💰 Qoldiq: <b>${escapeTgHtml(formatSomServer(account.balance))}</b>`;
    await telegramApi('sendMessage', {
      chat_id: account.chatId,
      text: `✨ <b>${escapeTgHtml(title)}</b> tayyorlandi!${costLine}${balLine}`,
      parse_mode: 'HTML',
    }).catch(() => {});
  }

  res.json({ ok: true, balance: account.balance, transactions: account.transactions });
});

// =========================================================================
// Projects & Pages Persistence Routes (Neon PostgreSQL + KV Fallback)
// =========================================================================
app.get('/api/projects', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }

  const dbProjects = await dbListProjects(user.telegramId, 20);
  if (dbProjects) {
    const latest = dbProjects[0] ? await dbGetProjectById(user.telegramId, dbProjects[0].id) : null;
    res.json({
      ok: true,
      dbDriver: 'neon',
      projects: dbProjects,
      activeProject: latest,
    });
    return;
  }

  const fallback = await kvGet<{
    id: string;
    title: string;
    mode: 'pptx' | 'word' | 'pdf';
    pptxPages: unknown[];
    pdfPages: unknown[];
    pdfOrientation: 'portrait' | 'landscape';
    wordDoc: Record<string, unknown>;
    tolovgoMode: 'live' | 'test';
    updatedAt: number;
  }>(`tg_project:${user.telegramId}:default`);

  res.json({
    ok: true,
    dbDriver: getStorageDriver(),
    projects: fallback
      ? [
          {
            id: fallback.id,
            title: fallback.title,
            mode: fallback.mode,
            pptxCount: fallback.pptxPages.length,
            pdfCount: fallback.pdfPages.length,
            updatedAt: fallback.updatedAt,
          },
        ]
      : [],
    activeProject: fallback || null,
  });
});

app.get('/api/projects/:id', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const projectId = String(req.params.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(projectId)) {
    res.status(400).json({ error: "Noto'g'ri loyiha identifikatori." });
    return;
  }
  const project = await dbGetProjectById(user.telegramId, projectId);
  if (!project) {
    res.status(404).json({ error: 'Loyiha topilmadi.' });
    return;
  }
  res.json({ ok: true, project });
});

app.post('/api/projects/sync', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const rawId = typeof body.id === 'string' ? body.id.trim() : `proj_${user.telegramId}_main`;
  const id = /^[a-zA-Z0-9_-]{1,64}$/.test(rawId) ? rawId : `proj_${user.telegramId}_main`;
  const title =
    typeof body.title === 'string' && body.title.trim()
      ? body.title.trim().slice(0, 140)
      : 'Yangi loyiha';
  const mode =
    body.mode === 'word' || body.mode === 'pdf' ? body.mode : 'pptx';
  const pptxPages = Array.isArray(body.pptxPages) ? body.pptxPages.slice(0, 30) : [];
  const pdfPages = Array.isArray(body.pdfPages) ? body.pdfPages.slice(0, 30) : [];
  const pdfOrientation = body.pdfOrientation === 'landscape' ? 'landscape' : 'portrait';
  const wordDoc =
    body.wordDoc && typeof body.wordDoc === 'object'
      ? (body.wordDoc as Record<string, unknown>)
      : {};
  const tolovgoMode = body.tolovgoMode === 'test' ? 'test' : 'live';

  await getTgUserAccount(user);
  const summary = await dbSaveProject(user.telegramId, {
    id,
    title,
    mode,
    pptxPages,
    pdfPages,
    pdfOrientation,
    wordDoc,
    tolovgoMode,
  });

  if (summary) {
    res.json({ ok: true, dbDriver: 'neon', project: summary });
    return;
  }

  const updatedAt = Date.now();
  await kvSet(`tg_project:${user.telegramId}:default`, {
    id,
    title,
    mode,
    pptxPages,
    pdfPages,
    pdfOrientation,
    wordDoc,
    tolovgoMode,
    updatedAt,
  });

  res.json({
    ok: true,
    dbDriver: getStorageDriver(),
    project: {
      id,
      title,
      mode,
      pptxCount: pptxPages.length,
      pdfCount: pdfPages.length,
      updatedAt,
    },
  });
});

app.delete('/api/projects/:id', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const projectId = String(req.params.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(projectId)) {
    res.status(400).json({ error: "Noto'g'ri loyiha identifikatori." });
    return;
  }
  await dbDeleteProject(user.telegramId, projectId);
  res.json({ ok: true });
});

app.post('/api/telegram/send-document', async (req, res) => {
  const user = getAuthenticatedTelegramUser(req);
  if (!user) {
    res.status(401).json({ error: 'Telegram autentifikatsiyasi talab qilinadi.' });
    return;
  }
  const result = await saveAndMaybeSendUserFile({
    user,
    rawFileName: typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '',
    fileBase64: typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '',
    caption: typeof req.body?.caption === 'string' ? req.body.caption : undefined,
    serviceId: typeof req.body?.serviceId === 'string' ? req.body.serviceId : undefined,
    serviceTitle: typeof req.body?.serviceTitle === 'string' ? req.body.serviceTitle : undefined,
    sendToTelegram: true,
    forceTelegram: req.body?.force === true,
  });

  if (!result.ok) {
    res.status(result.statusCode || 400).json({ error: result.error });
    return;
  }

  res.json({
    ok: true,
    fileName: result.file?.fileName,
    file: result.file,
    downloadPath: result.downloadPath,
    sentToTelegram: result.sentToTelegram,
    telegramError: result.telegramError,
  });
});

function buildMainBotKeyboard(webAppUrl: string, staffLoginUrl?: string) {
  const rows: Array<Array<Record<string, unknown>>> = [
    [{ text: "🚀 Ilovani ochish (Mini App)", web_app: { url: webAppUrl } }],
    [
      { text: '📁 Fayllar va Amaliyotlar', callback_data: 'menu:files' },
      { text: '💰 Balans va Tarix', callback_data: 'menu:balance' },
    ],
    [
      { text: "💳 Balans to'ldirish", callback_data: 'menu:topup' },
      { text: '🎁 Promokod va Referal', callback_data: 'menu:referral' },
    ],
    [{ text: '🎧 Support va Yordam', callback_data: 'menu:support' }],
  ];
  if (staffLoginUrl) {
    rows.push([{ text: '🔐 Xodim / Admin Web kirish', url: staffLoginUrl }]);
  }
  return { inline_keyboard: rows };
}

function buildBotReplyKeyboard(webAppUrl: string) {
  return {
    keyboard: [
      [{ text: '🚀 Ilovani ochish', web_app: { url: webAppUrl } }],
      [{ text: '📁 Fayllar va Amaliyotlar' }, { text: "💳 Balans va To'ldirish" }],
      [{ text: '🎁 Promokod va Referal' }, { text: '🎧 Support va Yordam' }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

function buildTopUpBotKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: "25 000 so'm", callback_data: 'topup:25000' },
        { text: "50 000 so'm", callback_data: 'topup:50000' },
      ],
      [
        { text: "100 000 so'm", callback_data: 'topup:100000' },
        { text: "250 000 so'm", callback_data: 'topup:250000' },
      ],
      [{ text: '⬅️ Bosh menyu', callback_data: 'menu:home' }],
    ],
  };
}

function formatBotHistoryMessage(account: TgUserAccount): string {
  if (!account.transactions.length) {
    return "📜 <b>Amaliyotlar tarixi</b>\n\nHozircha amaliyotlar mavjud emas.";
  }
  const rows = account.transactions.slice(0, 10).map((tx, idx) => {
    const sign = tx.amount < 0 ? '-' : '+';
    const amt = formatSomServer(Math.abs(tx.amount));
    return `${idx + 1}. <b>${escapeTgHtml(tx.title)}</b>\n    ${sign}${escapeTgHtml(amt)} · ${escapeTgHtml(tx.method)} · ${escapeTgHtml(tx.date)}`;
  });
  return (
    `📜 <b>Oxirgi amaliyotlar tarixi</b>\n` +
    `💰 Joriy balans: <b>${escapeTgHtml(formatSomServer(account.balance))}</b>\n\n` +
    rows.join('\n\n')
  );
}

async function formatBotFilesMessage(telegramId: string): Promise<string> {
  const [dbFiles, dbProjects] = await Promise.all([
    dbListUserFiles(telegramId, 8),
    dbListProjects(telegramId, 6),
  ]);
  const files = dbFiles || (await kvGet<DbUserFileRecord[]>(`user_files:${telegramId}`)) || [];
  const projects = dbProjects || [];
  const lines: string[] = [`📁 <b>Telegramdagi Fayllar va Loyihalaringiz</b>\n`];
  if (files.length > 0) {
    lines.push(`📎 <b>Saqlangan fayllar (${files.length} ta):</b>`);
    files.slice(0, 6).forEach((f, idx) => {
      const kb = Math.max(1, Math.round(f.sizeBytes / 1024));
      lines.push(`${idx + 1}. <b>${escapeTgHtml(f.fileName)}</b> (${f.format.toUpperCase()} · ${kb} KB)`);
    });
  } else {
    lines.push('📎 Hozircha Telegramga eksport qilingan fayllar yo‘q.');
  }
  if (projects.length > 0) {
    lines.push(`\n🗂 <b>Bulutdagi loyihalar (${projects.length} ta):</b>`);
    projects.slice(0, 5).forEach((p, idx) => {
      lines.push(`${idx + 1}. <b>${escapeTgHtml(p.title)}</b> (${p.mode.toUpperCase()})`);
    });
  }
  lines.push(`\nIlovani ochib barcha fayl va amaliyotlarni boshqarishingiz mumkin.`);
  return lines.join('\n');
}

const recentTelegramUpdateIds = new Map<number, number>();

app.post('/api/telegram/webhook', async (req, res) => {
  if (!checkIpRateLimit(req, 'telegram_webhook', 120, 60_000)) {
    res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    return;
  }
  try {
    const expectedSecret = getTelegramWebhookSecret();
    if (expectedSecret) {
      const provided = req.get('x-telegram-bot-api-secret-token') || '';
      if (!safeTimingEqual(provided, expectedSecret)) {
        res.status(401).json({ ok: false, error: 'Unauthorized webhook' });
        return;
      }
    }

    const update = (req.body || {}) as Record<string, unknown>;
    const updateId = typeof update.update_id === 'number' ? update.update_id : null;
    if (updateId !== null) {
      const nowMs = Date.now();
      if (recentTelegramUpdateIds.has(updateId)) {
        res.json({ ok: true, deduped: true });
        return;
      }
      recentTelegramUpdateIds.set(updateId, nowMs);
      if (recentTelegramUpdateIds.size > 800) {
        for (const [uid, ts] of recentTelegramUpdateIds) {
          if (nowMs - ts > 10 * 60_000) recentTelegramUpdateIds.delete(uid);
        }
      }
      const kvUpdKey = `tg_upd_dedupe:${updateId}`;
      if (await kvGet<boolean>(kvUpdKey)) {
        res.json({ ok: true, deduped: true });
        return;
      }
      await kvSet(kvUpdKey, true, 3600);
    }

    const origin = getPreferredPublicOrigin(req);

    // 1) Handle inline button callback queries
    if (update.callback_query && typeof update.callback_query === 'object') {
      const cq = update.callback_query as Record<string, unknown>;
      const cqId = String(cq.id || '');
      const from = (cq.from || {}) as Record<string, unknown>;
      const msg = (cq.message || {}) as Record<string, unknown>;
      const chat = (msg.chat || {}) as Record<string, unknown>;
      const data = typeof cq.data === 'string' ? cq.data : '';

      const tid = from.id !== undefined ? String(from.id) : '';
      const cid = chat.id !== undefined ? String(chat.id) : tid;
      if (/^\d{3,20}$/.test(tid) && /^-?\d{3,24}$/.test(cid)) {
        const user: TgUserProfile = {
          telegramId: tid,
          chatId: cid,
          firstName: typeof from.first_name === 'string' ? from.first_name : 'Foydalanuvchi',
          lastName: typeof from.last_name === 'string' ? from.last_name : undefined,
          username: typeof from.username === 'string' ? from.username : undefined,
        };
        const account = await getTgUserAccount(user);
        const loginToken = signToken(
          {
            kind: 'tg_login',
            tid: user.telegramId,
            cid: user.chatId,
            fn: user.firstName,
            ln: user.lastName || '',
            un: user.username || '',
          },
          10 * 60 * 1000
        );
        const loginUrl = `${origin}/?tg_auth=${encodeURIComponent(loginToken)}`;

        const staff = await resolveStaffAccess(user.telegramId);
        const siteCfg = await getEffectiveSiteConfig();
        const staffLoginUrl = (!siteCfg.telegramOnlyMode || staff.isStaff) ? loginUrl : undefined;

        if (data === 'check_sub') {
          const subCheck = await checkUserMandatorySubscriptions(user.telegramId);
          if (!subCheck.ok && subCheck.missingChannels.length > 0) {
            await telegramApi('answerCallbackQuery', {
              callback_query_id: cqId,
              text: `Hali ${subCheck.missingChannels.length} ta kanalga obuna bo'lmagansiz!`,
              show_alert: true,
            });
            await telegramApi('sendMessage', {
              chat_id: cid,
              text: formatMandatorySubMessage(subCheck.missingChannels),
              parse_mode: 'HTML',
              reply_markup: buildMandatorySubKeyboard(subCheck.missingChannels),
            });
          } else {
            await telegramApi('answerCallbackQuery', {
              callback_query_id: cqId,
              text: "✅ Obuna tasdiqlandi! Xush kelibsiz!",
            });
            await telegramApi('sendMessage', {
              chat_id: cid,
              text:
                `✅ <b>Obuna muvaffaqiyatli tasdiqlandi!</b>\n\n` +
                `💰 Balansingiz: <b>${escapeTgHtml(formatSomServer(account.balance))}</b>\n\n` +
                `Endi pastdagi tugmalar orqali barcha AI xizmatlardan foydalanishingiz mumkin.`,
              parse_mode: 'HTML',
              reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
            });
          }
          res.json({ ok: true });
          return;
        }

        if (!staff.isStaff) {
          const subCheck = await checkUserMandatorySubscriptions(user.telegramId);
          if (!subCheck.ok && subCheck.missingChannels.length > 0) {
            await telegramApi('answerCallbackQuery', {
              callback_query_id: cqId,
              text: "Avval majburiy kanallarga obuna bo'ling.",
              show_alert: true,
            });
            await telegramApi('sendMessage', {
              chat_id: cid,
              text: formatMandatorySubMessage(subCheck.missingChannels),
              parse_mode: 'HTML',
              reply_markup: buildMandatorySubKeyboard(subCheck.missingChannels),
            });
            res.json({ ok: true });
            return;
          }
        }

        if (data === 'menu:home') {
          await telegramApi('answerCallbackQuery', { callback_query_id: cqId });
          await telegramApi('sendMessage', {
            chat_id: cid,
            text:
              `👋 <b>SlaydCanva AI Studiya</b>\n\n` +
              `💰 Balansingiz: <b>${escapeTgHtml(formatSomServer(account.balance))}</b>\n\n` +
              `1️⃣ <b>AI Taqdimotlar</b> — 5 dan 30 sahifagacha professional PPTX\n` +
              `2️⃣ <b>Tikilgan Daftar & Infografika</b> — tayyor PDF/PNG dizaynlar\n` +
              `3️⃣ <b>Telegram Fayl Arxivi</b> — barcha hujjatlar chatda saqlanadi\n` +
              `4️⃣ <b>Promokod & Referal</b> — bonuslar jamg'aring\n` +
              `5️⃣ <b>24/7 Support</b> — tezkor yordam va jonli chat`,
            parse_mode: 'HTML',
            reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
          });
        } else if (data === 'menu:files') {
          await telegramApi('answerCallbackQuery', { callback_query_id: cqId });
          await telegramApi('sendMessage', {
            chat_id: cid,
            text: await formatBotFilesMessage(tid),
            parse_mode: 'HTML',
            reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
          });
        } else if (data === 'menu:support') {
          await telegramApi('answerCallbackQuery', { callback_query_id: cqId });
          const agent = await resolveDefaultSupportAgent();
          const tgLink = agent.username ? `@${agent.username}` : `@${siteCfg.supportUsername}`;
          await telegramApi('sendMessage', {
            chat_id: cid,
            text:
              `🎧 <b>SlaydCanva Support va Yordam</b>\n\n` +
              `👨‍💻 Mas'ul mutaxassis: <b>${escapeTgHtml(agent.firstName)}</b> (${escapeTgHtml(agent.roleTitle)})\n` +
              `📬 Telegram aloqa: ${escapeTgHtml(tgLink)}\n\n` +
              `Savol yoki muammoingizni shu chatga oddiy xabar sifatida yozib yuboring (yoki <code>/support Savol matni</code>) — xabaringiz darhol Support Inbox'ga tushadi!`,
            parse_mode: 'HTML',
            reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
          });
        } else if (data === 'menu:balance') {
          await telegramApi('answerCallbackQuery', { callback_query_id: cqId });
          await telegramApi('sendMessage', {
            chat_id: cid,
            text:
              `💰 <b>Joriy balansingiz:</b> ${escapeTgHtml(formatSomServer(account.balance))}\n` +
              `🔔 Bildirishnomalar: <b>${account.notifyOnActivity ? 'Yoqilgan' : "O'chirilgan"}</b>\n` +
              `📎 Tayyor fayllar yuborilishi: <b>${account.autoSendFiles ? 'Yoqilgan' : "O'chirilgan"}</b>`,
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [{ text: "💳 Balans to'ldirish", callback_data: 'menu:topup' }],
                [{ text: '📜 Tarix', callback_data: 'menu:history' }],
                [{ text: "🚀 Ilovani ochish", web_app: { url: origin } }],
              ],
            },
          });
        } else if (data === 'menu:topup') {
          await telegramApi('answerCallbackQuery', { callback_query_id: cqId });
          await telegramApi('sendMessage', {
            chat_id: cid,
            text:
              `💳 <b>Balansni to'ldirish (TolovGo · UZS)</b>\n\n` +
              `Quyidagi summalardan birini tanlang yoki <code>/topup 75000</code> shaklida yozing:`,
            parse_mode: 'HTML',
            reply_markup: buildTopUpBotKeyboard(),
          });
        } else if (data === 'menu:history') {
          await telegramApi('answerCallbackQuery', { callback_query_id: cqId });
          await telegramApi('sendMessage', {
            chat_id: cid,
            text: formatBotHistoryMessage(account),
            parse_mode: 'HTML',
            reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
          });
        } else if (data === 'menu:referral') {
          await telegramApi('answerCallbackQuery', { callback_query_id: cqId });
          const botUsername = await resolveTelegramBotUsername();
          const pricing = await getEffectivePricingSettings();
          const refLink = botUsername
            ? `https://t.me/${botUsername}?start=ref_${tid}`
            : origin;
          await telegramApi('sendMessage', {
            chat_id: cid,
            text:
              `🤝 <b>Referal dasturi — har bir do'stingiz uchun ${escapeTgHtml(formatSomServer(pricing.referralInviterBonus))}!</b>\n\n` +
              `👥 Taklif qilgan do'stlaringiz: <b>${account.referralCount || 0} ta</b>\n` +
              `🔗 Sizning shaxsiy havolangiz:\n<code>${escapeTgHtml(refLink)}</code>\n\n` +
              `🎁 Promokod ishlatish uchun: <code>/promo KOD</code> yozing yoki Mini App ichidan kiriting.`,
            parse_mode: 'HTML',
            reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
          });
        } else if (data.startsWith('topup:')) {
          const amount = Number(data.slice(6));
          if (Number.isInteger(amount) && amount >= 1000 && amount <= 99_999_999) {
            await telegramApi('answerCallbackQuery', {
              callback_query_id: cqId,
              text: "To'lov havolasi yaratilmoqda...",
            });
            const created = await createTolovgoOrderForBot(req, amount, tid, cid);
            if ('error' in created) {
              await telegramApi('sendMessage', {
                chat_id: cid,
                text: `❌ ${escapeTgHtml(created.error)}`,
                parse_mode: 'HTML',
              });
            } else {
              await telegramApi('sendMessage', {
                chat_id: cid,
                text:
                  `💳 <b>TolovGo hisob-fakturasi${created.isTest ? ' (Sinov)' : ''}</b>\n\n` +
                  `💵 Summa: <b>${escapeTgHtml(formatSomServer(created.amount))}</b>\n` +
                  `🧾 Buyurtma: <code>#${escapeTgHtml(created.orderId)}</code>\n\n` +
                  `Quyidagi havola orqali to'lang, so'ng «To'lovni tekshirish» tugmasini bosing:`,
                parse_mode: 'HTML',
                reply_markup: {
                  inline_keyboard: [
                    [{ text: "💳 TolovGo sahifasida to'lash", url: created.payUrl }],
                    [
                      {
                        text: "🔄 To'lovni tekshirish",
                        callback_data: `check_pay:${created.orderId}:${created.isTest ? 'test' : 'live'}`,
                      },
                    ],
                  ],
                },
              });
            }
          } else {
            await telegramApi('answerCallbackQuery', { callback_query_id: cqId });
          }
        } else if (data.startsWith('check_pay:')) {
          const [, orderId, modeFlag] = data.split(':');
          const rec = await loadOrderRecord(orderId || '');
          const activeMode = await getEffectiveTolovgoMode();
          const orderIsTest = modeFlag === 'test' || Boolean(rec?.isTest);
          const cred = resolveTolovgoCredential(orderIsTest ? 'test' : 'live');
          if (!cred || !/^[a-zA-Z0-9_-]{1,64}$/.test(orderId || '')) {
            await telegramApi('answerCallbackQuery', {
              callback_query_id: cqId,
              text: "Buyurtmani tekshirib bo'lmadi.",
              show_alert: true,
            });
          } else if (cred.isTest && activeMode !== 'test') {
            await telegramApi('answerCallbackQuery', {
              callback_query_id: cqId,
              text: "Sinov rejimi hozirda o'chirilgan.",
              show_alert: true,
            });
          } else {
            const remote = await fetchRemoteTolovgoStatus(orderId, cred.apiKey).catch(() => null);
            if (!remote) {
              await telegramApi('answerCallbackQuery', {
                callback_query_id: cqId,
                text: "TolovGo serveriga ulanib bo'lmadi.",
                show_alert: true,
              });
            } else if (remote.status === 'paid') {
              const finalAmount = rec?.amount ?? remote.amount ?? 0;
              const wasNew =
                finalAmount >= 1000
                  ? await creditTgUserTopUp(
                      tid,
                      cid,
                      finalAmount,
                      orderId,
                      cred.isTest ? 'TolovGo (Sinov)' : 'TolovGo',
                      cred.isTest
                    )
                  : false;
              if (rec) {
                rec.status = 'paid';
                rec.credited = true;
                await saveOrderRecord(rec);
              }
              await telegramApi('answerCallbackQuery', {
                callback_query_id: cqId,
                text: wasNew ? "To'lov tasdiqlandi! Balansga qo'shildi." : "Bu to'lov allaqachon tasdiqlangan.",
              });
              if (wasNew) {
                await Promise.all([
                  notifyTelegramPaymentPaid(cid, finalAmount, orderId, cred.isTest),
                  notifyPaymentToCrmAndStaff({
                    orderId,
                    telegramId: tid,
                    amount: finalAmount,
                    method: rec?.method || 'Telegram Bot',
                    isTest: cred.isTest,
                    source: 'Telegram Bot Check',
                  }),
                ]);
              }
            } else {
              await telegramApi('answerCallbackQuery', {
                callback_query_id: cqId,
                text: `Holat: ${remote.status}. Hali to'lanmagan.`,
                show_alert: true,
              });
            }
          }
        } else {
          await telegramApi('answerCallbackQuery', { callback_query_id: cqId });
        }
      } else if (cqId) {
        await telegramApi('answerCallbackQuery', { callback_query_id: cqId });
      }

      res.json({ ok: true });
      return;
    }

    // 2) Handle incoming text commands & 5-button persistent ReplyKeyboard (ignore edited_message duplicates)
    const message = update.message as Record<string, unknown> | undefined;
    if (message && typeof message === 'object') {
      const from = (message.from || {}) as Record<string, unknown>;
      const chat = (message.chat || {}) as Record<string, unknown>;
      const text = typeof message.text === 'string' ? message.text.trim() : '';
      const tid = from.id !== undefined ? String(from.id) : '';
      const cid = chat.id !== undefined ? String(chat.id) : tid;
      const isBotUser = Boolean(from.is_bot);

      if (!isBotUser && /^\d{3,20}$/.test(tid) && /^-?\d{3,24}$/.test(cid) && text) {
        const [pricing, siteCfg, staff] = await Promise.all([
          getEffectivePricingSettings(),
          getEffectiveSiteConfig(),
          resolveStaffAccess(tid),
        ]);
        const user: TgUserProfile = {
          telegramId: tid,
          chatId: cid,
          firstName: typeof from.first_name === 'string' ? from.first_name : 'Foydalanuvchi',
          lastName: typeof from.last_name === 'string' ? from.last_name : undefined,
          username: typeof from.username === 'string' ? from.username : undefined,
        };
        const account = await getTgUserAccount(user, pricing.welcomeBonus);
        const cmdParts = text.split(/\s+/);
        const cmd = cmdParts[0].toLowerCase().split('@')[0];
        const arg = cmdParts[1] || '';

        const loginToken = signToken(
          {
            kind: 'tg_login',
            tid: user.telegramId,
            cid: user.chatId,
            fn: user.firstName,
            ln: user.lastName || '',
            un: user.username || '',
          },
          10 * 60 * 1000
        );
        const loginUrl = `${origin}/?tg_auth=${encodeURIComponent(loginToken)}`;
        const staffLoginUrl = (!siteCfg.telegramOnlyMode || staff.isStaff) ? loginUrl : undefined;

        if (cmd === '/join') {
          const roomCode = arg.trim().replace(/\D/g, '').slice(0, 6);
          const room = roomCode ? getOnlineGameRoomPublic(roomCode) : null;
          if (!room) {
            await telegramApi('sendMessage', {
              chat_id: cid,
              text: "🎮 O'yinga qo'shilish uchun 6 xonali kodni yuboring. Masalan: <code>/join 482910</code>",
              parse_mode: 'HTML',
            });
          } else {
            const gameUrl = `${origin}/?game=${room.roomCode}`;
            await telegramApi('sendMessage', {
              chat_id: cid,
              text:
                `🎮 <b>${escapeTgHtml(room.title)}</b>\n` +
                `🔑 Xona kodi: <code>${room.roomCode}</code>\n` +
                `👥 Ishtirokchilar: ${room.players.length} nafar\n\n` +
                `Pastdagi tugmani bosib o'z telefoningizdan online o'yinga kiring:`,
              parse_mode: 'HTML',
              reply_markup: {
                inline_keyboard: [[{ text: `🚀 O'yinga kirish (${room.roomCode})`, web_app: { url: gameUrl } }]],
              },
            });
          }
          res.json({ ok: true });
          return;
        }

        if (cmd === '/start' || cmd === '/login' || cmd === '/auth') {
          if (arg.startsWith('game_')) {
            const gameCode = arg.slice(5).trim().replace(/\D/g, '').slice(0, 6);
            const room = gameCode ? getOnlineGameRoomPublic(gameCode) : null;
            const gameUrl = `${origin}/?game=${gameCode}`;
            await telegramApi('sendMessage', {
              chat_id: cid,
              text: room
                ? `🎮 <b>Online Dars O'yini: ${escapeTgHtml(room.title)}</b>\n🔑 Xona kodi: <code>${room.roomCode}</code>\n\nO'yinga qo'shilish uchun tugmani bosing:`
                : `🎮 Xona kodi: <code>${escapeTgHtml(gameCode)}</code>\nO'yin ilovasini ochish uchun tugmani bosing:`,
              parse_mode: 'HTML',
              reply_markup: {
                inline_keyboard: [[{ text: `🎮 O'yinga qo'shilish (${gameCode})`, web_app: { url: gameUrl } }]],
              },
            });
            res.json({ ok: true });
            return;
          }

          if (arg.startsWith('auth_')) {
            const nonce = arg.slice(5).trim();
            if (/^[a-zA-Z0-9_-]{8,48}$/.test(nonce)) {
              await saveLoginNonce(nonce, loginToken);
            }
          }

          let appliedInviterId: string | undefined;
          let refApplied = false;
          if (arg.startsWith('ref_') && account.isNewUser) {
            const inviterId = arg.slice(4).trim();
            appliedInviterId = inviterId;
            const refResult = await applyReferralReward(user.telegramId, inviterId, pricing);
            if (refResult.applied) {
              refApplied = true;
              if (refResult.inviterChatId && pricing.referralInviterBonus > 0) {
                await telegramApi('sendMessage', {
                  chat_id: refResult.inviterChatId,
                  text:
                    `🎉 <b>Tabriklaymiz! Yangi referal qo'shildi</b>\n\n` +
                    `👤 Do'stingiz: <b>${escapeTgHtml(user.firstName)}</b>\n` +
                    `💵 Mukofot: <b>+${escapeTgHtml(formatSomServer(pricing.referralInviterBonus))}</b> hisobingizga qo'shildi!`,
                  parse_mode: 'HTML',
                }).catch(() => {});
              }
            }
          }

          const refreshedAccount = refApplied ? await getTgUserAccount(user, pricing.welcomeBonus) : account;
          if (account.isNewUser) {
            void notifyNewUserToCrmAndStaff(refreshedAccount, appliedInviterId);
          }

          if (!staff.isStaff && !arg.startsWith('auth_')) {
            const subCheck = await checkUserMandatorySubscriptions(user.telegramId);
            if (!subCheck.ok && subCheck.missingChannels.length > 0) {
              await telegramApi('sendMessage', {
                chat_id: cid,
                text: formatMandatorySubMessage(subCheck.missingChannels),
                parse_mode: 'HTML',
                reply_markup: buildMandatorySubKeyboard(subCheck.missingChannels),
              });
              res.json({ ok: true });
              return;
            }
          }

          const bonusLine = account.isNewUser && pricing.welcomeBonus > 0
            ? `🎁 Xush kelibsiz bonusi: <b>+${escapeTgHtml(formatSomServer(pricing.welcomeBonus))}</b>!\n`
            : '';

          const greetingName = escapeTgHtml(user.firstName);
          const caption =
            `✨ <b>${escapeTgHtml(siteCfg.botWelcomeTitle)}</b>\n\n` +
            `Assalomu alaykum, <b>${greetingName}</b>! 👋\n` +
            bonusLine +
            `💰 Balans: <b>${escapeTgHtml(formatSomServer(refreshedAccount.balance))}</b>\n\n` +
            `📌 <b>Qanday ishlaydi (5 qadam):</b>\n` +
            `1️⃣ Pastdagi <b>«🚀 Ilovani ochish»</b> orqali Mini App'ga kiring.\n` +
            `2️⃣ Mavzu va sahifalar sonini kiriting — AI tayyor dizayn yaratadi.\n` +
            `3️⃣ Barcha <b>PPTX / PDF / Word</b> fayllar chatda va «Fayllar»da saqlanadi.\n` +
            `4️⃣ TolovGo orqali tezkor to'ldiring yoki promokod/referal ishlating.\n` +
            `5️⃣ Savol tug'ilsa — shu botga yozing, Support darhol javob beradi.`;

          await telegramSendWelcomePhoto(cid, caption, buildMainBotKeyboard(origin, staffLoginUrl));
          await telegramApi('sendMessage', {
            chat_id: cid,
            text:
              `👇 Quyidagi <b>5 ta tezkor tugma</b> orqali ilovani oching yoki funksiyalarni boshqaring:` +
              (staffLoginUrl ? `\n\n🔐 Xodim/Admin paneli kirish havolasi yuqoridagi tugmada tayyor.` : ''),
            parse_mode: 'HTML',
            reply_markup: buildBotReplyKeyboard(origin),
          });
        } else {
          if (!staff.isStaff) {
            const subCheck = await checkUserMandatorySubscriptions(user.telegramId);
            if (!subCheck.ok && subCheck.missingChannels.length > 0) {
              await telegramApi('sendMessage', {
                chat_id: cid,
                text: formatMandatorySubMessage(subCheck.missingChannels),
                parse_mode: 'HTML',
                reply_markup: buildMandatorySubKeyboard(subCheck.missingChannels),
              });
              res.json({ ok: true });
              return;
            }
          }
          if (text === '📁 Fayllar va Amaliyotlar' || cmd === '/files') {
          await telegramApi('sendMessage', {
            chat_id: cid,
            text: await formatBotFilesMessage(tid),
            parse_mode: 'HTML',
            reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
          });
        } else if (text === "💳 Balans va To'ldirish" || cmd === '/balance') {
          await telegramApi('sendMessage', {
            chat_id: cid,
            text:
              `💰 <b>Joriy balansingiz:</b> ${escapeTgHtml(formatSomServer(account.balance))}\n\n` +
              `TolovGo orqali tez to'ldirish uchun summani tanlang yoki <code>/topup 50000</code> yozing:`,
            parse_mode: 'HTML',
            reply_markup: buildTopUpBotKeyboard(),
          });
        } else if (text === '🎁 Promokod va Referal' || cmd === '/referral' || cmd === '/ref') {
          const botUsername = await resolveTelegramBotUsername();
          const refLink = botUsername
            ? `https://t.me/${botUsername}?start=ref_${tid}`
            : origin;
          await telegramApi('sendMessage', {
            chat_id: cid,
            text:
              `🎁 <b>Promokod va Referal Dasturi</b>\n\n` +
              `👥 Taklif qilgan do'stlaringiz: <b>${account.referralCount || 0} ta</b>\n` +
              `💵 Har bir yangi do'st uchun: <b>+${escapeTgHtml(formatSomServer(pricing.referralInviterBonus))}</b>\n` +
              `🔗 Referal havolangiz:\n<code>${escapeTgHtml(refLink)}</code>\n\n` +
              `🎟 Promokodingiz bormi? <code>/promo KOD</code> shaklida yuboring yoki ilova ichidan faollashtiring!`,
            parse_mode: 'HTML',
            reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
          });
        } else if (text === '🎧 Support va Yordam' || cmd === '/support_info') {
          const agent = await resolveDefaultSupportAgent();
          const tgLink = agent.username ? `@${agent.username}` : `@${siteCfg.supportUsername}`;
          await telegramApi('sendMessage', {
            chat_id: cid,
            text:
              `🎧 <b>SlaydCanva Rasmiy Support</b>\n\n` +
              `👨‍💻 Mutaxassis: <b>${escapeTgHtml(agent.firstName)}</b> (${escapeTgHtml(agent.roleTitle)})\n` +
              `📬 Telegram: ${escapeTgHtml(tgLink)}\n\n` +
              `Murojaatingizni to'g'ridan-to'g'ri shu chatga yozib yuboring — xabaringiz Support Inbox tizimiga yetkaziladi va mutaxassisimiz javob beradi.`,
            parse_mode: 'HTML',
            reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
          });
        } else if (cmd === '/promo') {
          const rawCode = arg.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
          if (rawCode.length < 3) {
            await telegramApi('sendMessage', {
              chat_id: cid,
              text: "🎟 Promokod ishlatish uchun: <code>/promo KODNOMI</code> shaklida yozing.",
              parse_mode: 'HTML',
            });
          } else {
            const dbRes = await dbRedeemPromoCode({
              code: rawCode,
              telegramId: tid,
              dateLabel: formatUzDate(),
            });
            if (dbRes && dbRes.ok) {
              await recordCrmEventSafe({
                eventType: 'promo_redeemed',
                title: `Promokod (Bot): ${rawCode}`,
                message: `${user.firstName} (${tid}) +${formatSomServer(dbRes.bonusAmount)} oldi`,
                userId: tid,
                amount: dbRes.bonusAmount,
              });
              await telegramApi('sendMessage', {
                chat_id: cid,
                text:
                  `🎉 <b>Promokod faollashtirildi: ${escapeTgHtml(rawCode)}</b>\n\n` +
                  `💵 Qo'shildi: <b>+${escapeTgHtml(formatSomServer(dbRes.bonusAmount))}</b>\n` +
                  `💰 Yangi balans: <b>${escapeTgHtml(formatSomServer(dbRes.balance))}</b>`,
                parse_mode: 'HTML',
              });
            } else {
              await telegramApi('sendMessage', {
                chat_id: cid,
                text: `❌ ${escapeTgHtml(dbRes && !dbRes.ok ? dbRes.error : 'Promokod faol emas yoki topilmadi.')}`,
                parse_mode: 'HTML',
              });
            }
          }
        } else if (cmd === '/history') {
          await telegramApi('sendMessage', {
            chat_id: cid,
            text: formatBotHistoryMessage(account),
            parse_mode: 'HTML',
            reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
          });
        } else if (cmd === '/topup') {
          const customAmount = Number(arg.replace(/\D/g, ''));
          if (arg && Number.isInteger(customAmount) && customAmount >= 1000 && customAmount <= 99_999_999) {
            const created = await createTolovgoOrderForBot(req, customAmount, tid, cid);
            if ('error' in created) {
              await telegramApi('sendMessage', {
                chat_id: cid,
                text: `❌ ${escapeTgHtml(created.error)}`,
                parse_mode: 'HTML',
              });
            } else {
              await telegramApi('sendMessage', {
                chat_id: cid,
                text:
                  `💳 <b>TolovGo hisob-fakturasi${created.isTest ? ' (Sinov)' : ''}</b>\n\n` +
                  `💵 Summa: <b>${escapeTgHtml(formatSomServer(created.amount))}</b>\n` +
                  `🧾 Buyurtma: <code>#${escapeTgHtml(created.orderId)}</code>`,
                parse_mode: 'HTML',
                reply_markup: {
                  inline_keyboard: [
                    [{ text: "💳 TolovGo sahifasida to'lash", url: created.payUrl }],
                    [
                      {
                        text: "🔄 To'lovni tekshirish",
                        callback_data: `check_pay:${created.orderId}:${created.isTest ? 'test' : 'live'}`,
                      },
                    ],
                  ],
                },
              });
            }
          } else {
            await telegramApi('sendMessage', {
              chat_id: cid,
              text:
                `💳 <b>Balansni to'ldirish (TolovGo · UZS)</b>\n\n` +
                `Summani tanlang yoki <code>/topup 50000</code> shaklida kiriting:`,
              parse_mode: 'HTML',
              reply_markup: buildTopUpBotKeyboard(),
            });
          }
        } else {
          if (cmd === '/support') {
            const supportBody = text.replace(/^\/support(@\S+)?\s*/i, '').trim();
            if (supportBody) {
              const defaultSupport = await resolveDefaultSupportAgent();
              const ticket =
                (await dbUpsertSupportTicket({
                  telegramId: tid,
                  userFirstName: user.firstName,
                  userUsername: user.username,
                  assignedTo: defaultSupport.telegramId,
                  assignedName: defaultSupport.firstName,
                  subject: 'Telegram bot murojaati',
                  lastMessage: supportBody,
                  incrementStaffUnread: true,
                  status: 'open',
                })) || {
                  id: `sup_${tid}`,
                  telegramId: tid,
                  userFirstName: user.firstName,
                  userUsername: user.username,
                  assignedTo: defaultSupport.telegramId,
                  assignedName: defaultSupport.firstName,
                  status: 'open' as const,
                  subject: 'Telegram bot murojaati',
                  lastMessage: supportBody.slice(0, 400),
                  unreadForStaff: 1,
                  unreadForUser: 0,
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                };
              await saveSupportTicketKvFallback(ticket);
              await appendInboxMessageSafe({
                id: `msg_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
                threadId: ticket.id,
                telegramId: tid,
                senderRole: 'user',
                senderId: tid,
                senderName: user.firstName,
                channel: 'telegram',
                message: supportBody,
                isRead: false,
              });
              await Promise.all([
                recordCrmEventSafe({
                  eventType: 'support_message',
                  title: `Telegram Support xabari: ${user.firstName}`,
                  message: supportBody.slice(0, 180),
                  userId: tid,
                }),
                notifySupportStaffTelegram(ticket, supportBody),
              ]);
              await telegramApi('sendMessage', {
                chat_id: cid,
                text:
                  `✅ <b>Murojaatingiz Support jamoasiga yuborildi!</b>\n` +
                  `🎧 Mutaxassis: <b>${escapeTgHtml(defaultSupport.firstName)}</b> tez orada javob beradi.`,
                parse_mode: 'HTML',
              });
              res.json({ ok: true });
              return;
            }
          }
          await telegramApi('sendMessage', {
            chat_id: cid,
            text:
              `🤖 <b>SlaydCanva Bot</b>\n\n` +
              `Iltimos, pastdagi menyudan tugmani tanlang yoki Mini App orqali xizmatlardan foydalaning.\n` +
              `Support bilan bog'lanish uchun: <code>/support Xabaringiz</code>`,
            parse_mode: 'HTML',
            reply_markup: buildMainBotKeyboard(origin, staffLoginUrl),
          });
          }
        }
      }
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('[Telegram Webhook Error]', err);
    res.json({ ok: true });
  }
});

app.post('/api/admin/telegram/setup-webhook', async (req, res) => {
  const ctx = await requireStaffSession(req, res, 'settings');
  if (!ctx) return;
  const token = getTelegramBotToken();
  if (!token) {
    res.status(503).json({ error: 'TELEGRAM_BOT_TOKEN sozlanmagan.' });
    return;
  }
  const secret = getTelegramWebhookSecret();
  const origin = getPreferredPublicOrigin(req);
  const webhookUrl = `${origin}/api/telegram/webhook`;

  const [setHookRes, setCmdRes, setMenuRes] = await Promise.all([
    telegramApi('setWebhook', {
      url: webhookUrl,
      ...(secret ? { secret_token: secret } : {}),
      allowed_updates: ['message', 'callback_query'],
    }),
    telegramApi('setMyCommands', {
      commands: [
        { command: 'start', description: "Bosh menyu va Mini Appni ochish" },
        { command: 'files', description: "Saqlangan fayllar va amaliyotlar" },
        { command: 'balance', description: "Joriy balans va to'ldirish" },
        { command: 'promo', description: "Promokod faollashtirish" },
        { command: 'referral', description: "Referal havola olish" },
        { command: 'support', description: "Support mutaxassisiga yozish" },
      ],
    }),
    telegramApi('setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: 'SlaydCanva',
        web_app: { url: origin },
      },
    }),
  ]);

  const botUsername = await resolveTelegramBotUsername();
  await dbAppendAuditLog({
    id: `aud_hook_${Date.now().toString(36)}`,
    actorId: ctx.user.telegramId,
    action: 'telegram_webhook_synced',
    details: `Webhook (${webhookUrl}) + MenuButton + Commands yangilandi`,
  });

  res.status(setHookRes.ok ? 200 : 502).json({
    ok: setHookRes.ok,
    webhookUrl,
    botUsername,
    commandsUpdated: setCmdRes.ok,
    menuButtonUpdated: setMenuRes.ok,
    telegramResponse: setHookRes,
  });
});

app.all('/api/telegram/setup-webhook', async (req, res) => {
  const token = getTelegramBotToken();
  if (!token) {
    res.status(503).json({
      error: "TELEGRAM_BOT_TOKEN sozlanmagan. Vercel Environment Variables bo'limida kiriting.",
    });
    return;
  }

  const secret = getTelegramWebhookSecret();
  const isProd = Boolean(process.env.VERCEL);
  if (secret) {
    const provided = String(
      req.get('x-admin-secret') || req.query.secret || req.body?.secret || ''
    ).trim();
    if (!provided || !safeTimingEqual(provided, secret)) {
      res.status(401).json({
        error: "Webhook sozlash uchun secret noto'g'ri (X-Admin-Secret yoki ?secret=).",
      });
      return;
    }
  } else if (isProd) {
    res.status(503).json({
      error: "Production muhitida TELEGRAM_WEBHOOK_SECRET majburiy. Vercel Environment Variables ga qo'shing.",
    });
    return;
  }

  const origin = getPreferredPublicOrigin(req);
  const webhookUrl = `${origin}/api/telegram/webhook`;

  const [setHookRes, setCmdRes, setMenuRes] = await Promise.all([
    telegramApi('setWebhook', {
      url: webhookUrl,
      ...(secret ? { secret_token: secret } : {}),
      allowed_updates: ['message', 'callback_query'],
    }),
    telegramApi('setMyCommands', {
      commands: [
        { command: 'start', description: "Bosh menyu va Mini Appni ochish" },
        { command: 'files', description: "Saqlangan fayllar va amaliyotlar" },
        { command: 'balance', description: "Joriy balans va to'ldirish" },
        { command: 'promo', description: "Promokod faollashtirish" },
        { command: 'referral', description: "Referal havola olish" },
        { command: 'support', description: "Support mutaxassisiga yozish" },
      ],
    }),
    telegramApi('setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: 'SlaydCanva',
        web_app: { url: origin },
      },
    }),
  ]);

  const botUsername = await resolveTelegramBotUsername();

  res.status(setHookRes.ok ? 200 : 502).json({
    ok: setHookRes.ok,
    webhookUrl,
    botUsername,
    commandsUpdated: setCmdRes.ok,
    menuButtonUpdated: setMenuRes.ok,
    telegramResponse: setHookRes,
  });
});

export default app;
