import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { shallow } from 'zustand/shallow';
import { resilientLocalStorage } from '@/lib/stores/resilient-local-storage';
import { isUnchanged, loadRows, MAX_IDS, versionOf, withRowVersions, withVersion } from '@/lib/stores/row-versions';
import type { Node, Edge } from 'reactflow';
import type { GenerateOutput, GenerateInput } from '../ai/schemas/generate';
import type { AttackOutput, AttackInput } from '../ai/schemas/attack';
import type { BrainstormOutput, BrainstormInput } from '../ai/schemas/brainstorm';
import type { FactoidsOutput, FactoidsInput } from '../ai/schemas/factoids';
import type { AskOutput } from '../ai/schemas/ask';
import { supabase } from '@/lib/supabase/client';
import { restoredSessionsBlocked } from '@/lib/supabase/session-expiry';
import { currentUserId } from '@/lib/supabase/current-user';
import i18n from '@/i18n';
import { findSavedPage, normalizeSourceUrl, savedSourceUrl } from '@/lib/source-url';
import { activeDebateId, useDebateStore, type DebateSide } from './debate-store';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  output?: AskOutput | GenerateOutput | AttackOutput | BrainstormOutput | FactoidsOutput;
}

interface StreamingAskMessage {
  id: string;
  role: 'assistant';
  content: string;
  timestamp: number;
  isStreaming: true;
}

/** Auditable provenance for sources captured from AI research or imports. */
export interface SourceSemanticMetadata {
  relevance: number;
  importance: 0 | 1 | 2 | 3;
  strength: 0 | 1 | 2 | 3;
  evaluatedAt: string;
  useCount: number;
  caseUseCount: number;
  lastUsedAt?: string;
  lastUsedInCase?: boolean;
}

export interface SourceProvenance {
  url?: string;
  sourceType?: string;
  qualityScore?: number;
  qualityLabel?: 'strong' | 'moderate' | 'weak';
  query?: string;
  /** Which flow captured this source, e.g. 'generate' | 'brainstorm' | 'ask' | 'factoids'. */
  capturedVia?: string;
  semantic?: SourceSemanticMetadata;
}

export interface SourceAssessmentUpdate {
  key: string;
  id?: string;
  relevance: number;
  importance: 0 | 1 | 2 | 3;
  strength: 0 | 1 | 2 | 3;
  evaluatedAt: string;
  retained: boolean;
  usedInCase?: boolean;
}

export interface Source {
  id: string;
  title: string;
  content: string;
  type: 'url' | 'file' | 'text';
  origin?: string;
  folder?: string;
  metadata?: SourceProvenance;
  /** The one debate this source belongs to; null only for unsorted legacy sources. */
  debateId?: string | null;
  createdAt: number;
  isActive: boolean;
}

export interface SavedItem<T> {
  id: string;
  data: T;
  createdAt: number;
  title: string;
  /** Null for one-off work and unsorted legacy material. */
  debateId?: string | null;
  side?: DebateSide | null;
}

/** Tool results that DebateLab records automatically inside a debate. */
export type ResultKind = 'case' | 'attack' | 'brainstorm' | 'factoids' | 'crossfire';
/** Everything that can later be attached from one-off or Unsorted into a debate. */
export type AttachKind = ResultKind | 'chat' | 'flowchart' | 'source';

const RESULT_TABLES = {
  case: 'cases',
  attack: 'attacks',
  brainstorm: 'brainstorms',
  factoids: 'factoids',
  crossfire: 'crossfires',
} as const;

/** Tables whose rows History can delete; a source goes through removeSource. */
const SAVED_TABLES = { ...RESULT_TABLES, chat: 'chats', flowchart: 'flowcharts' } as const;

export const RESULT_LISTS = {
  case: 'savedCases',
  attack: 'savedAttacks',
  brainstorm: 'savedBrainstorms',
  factoids: 'savedFactoids',
  crossfire: 'savedCrossfires',
} as const;

const ATTACH_LISTS = { ...RESULT_LISTS, chat: 'savedChats', flowchart: 'savedFlowcharts', source: 'sourceLibrary' } as const;

export interface RecordResultInput {
  title: string;
  input: unknown;
  output: unknown;
  /** Null, with no side, for one-off work the student saves. */
  debateId: string | null;
  side: DebateSide | null;
}

/** A case on screen, with the row it is saved in. */
export interface OpenCase {
  result: GenerateOutput;
  /** Its row in History; null while nothing has saved it. */
  caseId: string | null;
  /** Null is one-off work; undefined is a case restored before this was recorded. */
  debateId: string | null | undefined;
}

export interface FlowchartData {
  nodes: Node[]; // Keeping any for now to avoid ReactFlow dependency here, but could be stricter
  edges: Edge[];
}

export interface FlowchartDraft {
  data: FlowchartData;
  /** The saved chart this one came from, and the debate that has it; Save changes it. */
  saved: { id: string; title: string; debateId?: string | null } | null;
}

/** The tools whose page keeps its last result. A case has its own Undo and title, see `OpenCase`. */
export type ToolResultKind = Exclude<ResultKind, 'case'>;

/** Where a result on a tool's page is saved, or will be by Save. */
export interface ResultPlace {
  /** The saved row, or null while there is none. */
  id: string | null;
  debateId: string | null;
  side: DebateSide | null;
}

interface ToolResults {
  attack: AttackOutput;
  brainstorm: BrainstormOutput;
  factoids: FactoidsOutput;
}

export interface SessionState {
  /** Account these persisted drafts belong to. Null until sign-in binds them. */
  ownerUserId: string | null;
  generateResult: GenerateOutput | null;
  generateLoading: boolean;
  /** The Generate section being regenerated; kept here so it survives leaving the page. */
  generateRegeneratingSection: string | null;

  attackResult: AttackOutput | null;
  attackLoading: boolean;

  brainstormResult: BrainstormOutput | null;
  brainstormLoading: boolean;

  factoidsResult: FactoidsOutput | null;
  factoidsLoading: boolean;

  askMessages: Message[];
  askLoading: boolean;
  askStreamingAssistant: StreamingAskMessage | null;
  /** Server chat that the current Ask conversation is being recorded into. */
  askChatId: string | null;
  /** Debate that `askChatId` belongs to; null for an unsorted chat. */
  askChatDebateId: string | null;
  askPersistedCount: number;

  savedCases: SavedItem<GenerateOutput>[];
  savedAttacks: SavedItem<AttackOutput>[];
  savedBrainstorms: SavedItem<BrainstormOutput>[];
  savedFactoids: SavedItem<FactoidsOutput>[];
  savedChats: SavedItem<Message[]>[];
  savedFlowcharts: SavedItem<FlowchartData>[];
  savedCrossfires: SavedItem<unknown>[];
  sourceFolders: string[];
  sourceLibrary: Source[];

  // Persisted Form State
  generateForm: Partial<GenerateInput>;
  attackForm: Partial<AttackInput>;
  brainstormForm: Partial<BrainstormInput>;
  factoidsForm: Partial<FactoidsInput>;

  setGenerateForm: (data: Partial<GenerateInput>) => void;
  setAttackForm: (data: Partial<AttackInput>) => void;
  setBrainstormForm: (data: Partial<BrainstormInput>) => void;
  setFactoidsForm: (data: Partial<FactoidsInput>) => void;

  generateResultCaseId: OpenCase['caseId'];
  generateResultDebateId: OpenCase['debateId'];
  /** The case the one on screen replaced, for Undo. */
  previousCase: OpenCase | null;
  showCase: (next: OpenCase) => void;
  /** Notes the row a case went into, unless another case is on screen by then. */
  setCaseId: (result: GenerateOutput, caseId: string | null) => void;
  setGenerateLoading: (loading: boolean) => void;
  setGenerateRegeneratingSection: (section: string | null) => void;
  saveCurrentCase: (title: string) => Promise<void>;
  loadSavedCase: (id: string) => void;

  resultPlaces: Partial<Record<ToolResultKind, ResultPlace>>;
  setResultPlace: (kind: ToolResultKind, place: ResultPlace) => void;
  /** Notes the row a result went into, unless its page shows another one (another `place`) by then. */
  resultSaved: (kind: ToolResultKind, place: ResultPlace, id: string) => void;
  /** Puts a result on its tool's page, not saved yet. */
  showResult: <K extends keyof ToolResults>(kind: K, result: ToolResults[K], place: Omit<ResultPlace, 'id'>) => void;
  loadSavedResult: (kind: keyof ToolResults, id: string) => void;
  setAttackLoading: (loading: boolean) => void;
  setBrainstormLoading: (loading: boolean) => void;
  setFactoidsLoading: (loading: boolean) => void;

  /** Pass the streaming bubble's id so the stored reply keeps its identity and doesn't remount. */
  addAskMessage: (message: Omit<Message, 'id' | 'timestamp'> & { id?: string }) => void;
  setAskLoading: (loading: boolean) => void;
  setAskStreamingAssistant: (message: StreamingAskMessage | null) => void;
  appendAskStreamingDelta: (text: string) => void;
  clearAskMessages: () => void;
  /** Saves a chat nothing records yet, one-off included. Later messages join the saved chat. */
  saveCurrentChat: (title: string, debateId: string | null) => Promise<void>;
  loadSavedChat: (id: string) => void;

  /** Saves a chart as a new row, or over the row `id` names. Returns the row's id. */
  saveFlowchart: (title: string, data: FlowchartData, debateId?: string | null, id?: string) => Promise<string>;
  /**
   * The chart being worked on in each debate ('' is one-off), so leaving the page keeps it.
   * One opened from another debate is kept under its own id, never over this debate's.
   */
  flowchartDrafts: Record<string, FlowchartDraft>;
  setFlowchartDraft: (scope: string | null, draft: FlowchartDraft | null) => void;

  recordResult: (kind: ResultKind, input: RecordResultInput) => Promise<string>;
  updateRecordedResult: (kind: ResultKind, id: string, output: unknown) => Promise<void>;
  deleteSaved: (kind: AttachKind, id: string) => Promise<void>;
  attachItem: (kind: AttachKind, id: string, debateId: string, side?: DebateSide) => Promise<void>;
  /** Records new Ask messages: into the loaded chat, or a new chat in `debateId`. */
  syncAskChat: (debateId: string | null) => Promise<void>;

  /**
   * Shows the source at once and saves it. `id` and `createdAt` are only for
   * Undo, which puts a deleted source back exactly. Throws DuplicateSourceError
   * when the debate already holds the same web page.
   */
  addSource: (source: Omit<Source, 'id' | 'createdAt' | 'isActive'> & { isActive?: boolean; id?: string; createdAt?: number }) => Promise<void>;
  createSourceFolder: (folder: string) => Promise<void>;
  updateSource: (id: string, patch: Partial<Omit<Source, 'id' | 'createdAt'>>) => Promise<void>;
  applySourceAssessments: (assessments: SourceAssessmentUpdate[]) => Promise<void>;
  renameSourceFolder: (oldName: string, newName: string) => Promise<void>;
  deleteSourceFolder: (name: string, mode: 'empty-only' | 'move-to-general') => Promise<void>;
  setFolderActive: (folder: string, isActive: boolean) => Promise<void>;
  removeSource: (id: string) => Promise<void>;
  toggleSource: (id: string) => Promise<void>;
  clearLibrary: () => Promise<void>;

  hydrateFromServer: () => Promise<void>;
  /**
   * This page load's server hydration: `partial` when a saved-result list
   * failed to load and may be missing results. Not persisted.
   */
  serverHydration: 'pending' | 'partial' | 'complete';
  clearAllData: () => Promise<void>;
  resetLocalData: () => void;
  /**
   * Binds persisted drafts to the signed-in account. A different account, or
   * drafts saved before accounts were recorded, is cleared first so one
   * browser cannot show the previous person's work.
   */
  prepareForUser: (userId: string) => void;
  clearSession: () => void;

  /** A chart another page hands to Flowchart. */
  pendingFlowchartData: FlowchartDraft | null;
  setPendingFlowchartData: (chart: FlowchartDraft | null) => void;
}

const generateId = () => Math.random().toString(36).substring(2, 9);

const toTimestamp = (value: string | number) => {
  if (typeof value === 'number') return value;
  return new Date(value).getTime();
};

function mergeFormState<T extends Record<string, unknown>>(current: Partial<T>, partial: Partial<T>): Partial<T> {
  const next: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(partial)) {
    const currentValue = next[key];
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      currentValue &&
      typeof currentValue === 'object' &&
      !Array.isArray(currentValue)
    ) {
      next[key] = { ...currentValue, ...value };
    } else {
      next[key] = value;
    }
  }
  return next as Partial<T>;
}

function settledData<T>(label: string, result: PromiseSettledResult<{ data?: T | null; error?: { message?: string } | null }>): T | null {
  if (result.status === 'rejected') {
    console.warn(`[SessionStore] Failed to hydrate ${label}:`, result.reason);
    return null;
  }
  if (result.value.error) {
    console.warn(`[SessionStore] Failed to hydrate ${label}:`, result.value.error.message || result.value.error);
    return null;
  }
  return result.value.data ?? null;
}

/** PostgREST answers at most 1,000 rows, with no sign that it left some out. */
const MESSAGE_PAGE = 1000;

/** These chats' messages, or every chat's, oldest first. Null when any part of them could not be read. */
async function loadMessages(chatIds?: string[]): Promise<SupabaseMessageRow[] | null> {
  const rows: SupabaseMessageRow[] = [];
  for (;;) {
    const messages = supabase.from('messages').select('*');
    const [result] = await Promise.allSettled([
      (chatIds ? messages.in('chat_id', chatIds) : messages).order('created_at', { ascending: true }).order('id').range(rows.length, rows.length + MESSAGE_PAGE - 1),
    ]);
    const page = settledData<SupabaseMessageRow[]>('messages', result);
    if (!page) return null;
    rows.push(...page);
    if (page.length < MESSAGE_PAGE) return rows;
  }
}

/** Every chat, with the row numbers of its messages unless the database refuses to give them. */
async function loadChats() {
  const read = (columns: string) => supabase.from('chats').select(columns).order('created_at', { ascending: false });
  const result = await read('*,xmin,messages(xmin)');
  return (result.status === 400 || result.status === 403 ? await read('*') : result) as unknown as { data: SupabaseChatRow[] | null; error: { message?: string } | null };
}

/** The numbers of a chat and its messages. None when some messages may be left out. */
function chatVersion({ xmin, messages }: SupabaseChatRow): string | undefined {
  if (!xmin || !messages || messages.length >= MESSAGE_PAGE) return undefined;
  return [xmin, ...messages.map((message) => message.xmin).sort()].join();
}

/** The lists a load from the server replaces. */
export const SERVER_LISTS = [
  'savedCases', 'savedAttacks', 'savedBrainstorms', 'savedFactoids', 'savedChats', 'savedFlowcharts', 'savedCrossfires', 'sourceLibrary',
] as const;

const mapValues = <T extends object>(record: T, change: (value: NonNullable<T[keyof T]>) => T[keyof T]): T =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value)])) as T;

function normalizeFolder(folder?: string | null) {
  const trimmed = folder?.trim();
  return trimmed || 'General';
}

/** Device-only work that must not cross accounts. Server lists reload after this. */
function sessionWorkForAccount(ownerUserId: string | null): Partial<SessionState> {
  return {
    ownerUserId,
    serverHydration: 'pending',
    savedCases: [],
    savedAttacks: [],
    savedBrainstorms: [],
    savedFactoids: [],
    savedChats: [],
    savedFlowcharts: [],
    savedCrossfires: [],
    askChatId: null,
    askChatDebateId: null,
    askPersistedCount: 0,
    sourceFolders: ['General'],
    sourceLibrary: [],
    generateResult: null,
    attackResult: null,
    brainstormResult: null,
    factoidsResult: null,
    resultPlaces: {},
    askMessages: [],
    askStreamingAssistant: null,
    pendingFlowchartData: null,
    flowchartDrafts: {},
    generateForm: {},
    generateResultCaseId: null,
    generateResultDebateId: undefined,
    previousCase: null,
    attackForm: {},
    brainstormForm: {},
    factoidsForm: {},
  };
}

/**
 * Drops lists the app no longer keeps. Left in, they would be saved again on every
 * visit and stay in a shared browser after another account signs in.
 */
function withoutOldLists(persistedState: unknown): Partial<SessionState> {
  const saved: Record<string, unknown> = isRecord(persistedState) ? { ...persistedState } : {};
  for (const key of ['autosavedCases', 'autosavedAttacks', 'autosavedBrainstorms', 'autosavedFactoids']) delete saved[key];
  return saved;
}

function mergeSourceFolders(currentFolders: string[], sources: Source[] = []) {
  return Array.from(new Set([
    'General',
    ...currentFolders.map(normalizeFolder),
    ...sources.map((source) => normalizeFolder(source.folder)),
  ])).sort((a, b) => a.localeCompare(b));
}

async function getUserId() {
  return await currentUserId();
}

function signInRequired(action: string): Error {
  return new Error(`Sign in to ${action}`);
}

type EqQuery<T> = { eq: (column: string, value: string) => T };

const ownRow = <T extends EqQuery<T>>(query: T, userId: string, id: string): T => query.eq('user_id', userId).eq('id', id);

function throwOnWriteError(result: unknown, action: string): void {
  if (!result || typeof result !== 'object' || !('error' in result)) return;
  const error = (result as { error?: { message?: string } | null }).error;
  if (error) throw new Error(`[SessionStore] Failed to ${action}: ${error.message || 'Unknown error'}`);
}

interface DebateColumns {
  debate_id?: string | null;
  side?: DebateSide | null;
}

interface SupabaseSavedRow<T> extends DebateColumns {
  xmin?: string;
  id: string;
  title: string;
  output: T;
  created_at: string;
}

interface SupabaseFlowchartRow extends DebateColumns {
  xmin?: string;
  id: string;
  title: string;
  nodes: Node[];
  edges: Edge[];
  created_at: string;
}

interface SupabaseChatRow extends DebateColumns {
  xmin?: string;
  messages?: Array<{ xmin: string }>;
  id: string;
  title: string;
  created_at: string;
}

interface SupabaseMessageRow {
  id: string;
  chat_id: string;
  role: 'user' | 'assistant';
  content: string;
  output: AskOutput | GenerateOutput | AttackOutput | BrainstormOutput | FactoidsOutput | null;
  created_at: string;
}

interface SupabaseSourceRow {
  xmin?: string;
  id: string;
  title: string;
  content: string;
  type: 'url' | 'file' | 'text';
  origin: string | null;
  folder?: string | null;
  is_active: boolean;
  metadata?: unknown | null;
  debate_id?: string | null;
  created_at: string;
}

interface SupabaseSourceFolderRow {
  id: string;
  name: string;
  created_at: string;
}

/** Thrown when a source would be saved without a debate to belong to. */
export class DebateRequiredError extends Error {
  constructor() {
    super('Select or create a debate before adding sources');
    this.name = 'DebateRequiredError';
  }
}

/** Thrown when the debate already has a source for the same web page. */
export class DuplicateSourceError extends Error {
  constructor() {
    super('This page is already in the debate\'s Library');
    this.name = 'DuplicateSourceError';
  }
}

const PENDING_SOURCE_PREFIX = 'pending-';

/** Counts source switch writes, so a server reload can tell which ones it predates. */
let sourceWriteSeq = 0;
/** Writes to a source's switch still running, and the last value the server accepted. */
const sourceToggles = new Map<string, { latest: number; confirmed: boolean; chain: Promise<void> }>();
/** The newest switch value per source, kept so a reload that started earlier does not undo it. */
const lastSourceToggle = new Map<string, { value: boolean; seq: number }>();

interface SourceActiveWrite {
  seq: number;
  value: boolean;
  entries: Array<[string, { latest: number; confirmed: boolean; chain: Promise<void> }]>;
  done: Promise<void>;
}

/**
 * Every write that changes whether sources are on (the switch, a folder's
 * Activate or Deactivate, the editor's Save) joins each source's queue, so the
 * server applies them in the order the student made them. Call it before
 * showing the new value; finishSourceActiveWrite then decides what shows.
 */
function beginSourceActiveWrite(ids: string[], value: boolean, write: () => Promise<void>): SourceActiveWrite {
  const seq = ++sourceWriteSeq;
  const shown = useSessionStore.getState().sourceLibrary;
  const entries = ids.map((id): SourceActiveWrite['entries'][number] => {
    const entry = sourceToggles.get(id) ?? {
      latest: 0,
      confirmed: shown.find((source) => source.id === id)?.isActive ?? value,
      chain: Promise.resolve(),
    };
    entry.latest = seq;
    sourceToggles.set(id, entry);
    lastSourceToggle.set(id, { value, seq });
    return [id, entry];
  });
  const done = Promise.all(entries.map(([, entry]) => entry.chain)).then(write);
  for (const [, entry] of entries) entry.chain = done.catch((): void => undefined);
  return { seq, value, entries, done };
}

/**
 * Shows the newest write's value once it lands, or the last value the server
 * took if it fails. With `quietWhenReplaced`, a failure is not reported when a
 * newer write already owns every source: that write's outcome is what shows.
 */
async function finishSourceActiveWrite({ seq, value, entries, done }: SourceActiveWrite, quietWhenReplaced = false): Promise<void> {
  const show = (values: Map<string, boolean>) => {
    if (values.size === 0) return;
    useSessionStore.setState((state) => ({
      sourceLibrary: state.sourceLibrary.map((source) => values.has(source.id) ? { ...source, isActive: values.get(source.id)! } : source),
    }));
  };
  try {
    await done;
  } catch (error) {
    const fallback = new Map<string, boolean>();
    for (const [id, entry] of entries) {
      if (entry.latest !== seq) continue;
      sourceToggles.delete(id);
      lastSourceToggle.set(id, { value: entry.confirmed, seq });
      fallback.set(id, entry.confirmed);
    }
    show(fallback);
    if (quietWhenReplaced && fallback.size === 0) return;
    throw error;
  }
  const settled = new Map<string, boolean>();
  for (const [id, entry] of entries) {
    entry.confirmed = value;
    // A server reload while this ran may have put back the old value.
    if (entry.latest !== seq) continue;
    sourceToggles.delete(id);
    settled.set(id, value);
  }
  show(settled);
}

/** A source shown before its row is saved; it has no server id to change yet. */
export function isPendingSource(source: Pick<Source, 'id'>): boolean {
  return source.id.startsWith(PENDING_SOURCE_PREFIX);
}

type SavedOrRow<T> = SupabaseSavedRow<T> | SavedItem<T>;

function savedFromRow<T>(row: SavedOrRow<T>): SavedItem<T> {
  return isUnchanged<SavedItem<T>>(row) ? row : withVersion({
    id: row.id,
    data: row.output,
    createdAt: toTimestamp(row.created_at),
    title: row.title,
    debateId: row.debate_id ?? null,
    side: row.side ?? null,
  }, row.xmin);
}

function markDebateActivity(debateId: string | null | undefined) {
  if (debateId) useDebateStore.getState().markActivity(debateId);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseSourceProvenance(value: unknown): SourceProvenance | undefined {
  if (!isRecord(value)) return undefined;

  const provenance: SourceProvenance = {};
  if (typeof value.url === 'string') provenance.url = value.url;
  if (typeof value.sourceType === 'string') provenance.sourceType = value.sourceType;
  if (typeof value.qualityScore === 'number' && Number.isFinite(value.qualityScore)) {
    provenance.qualityScore = value.qualityScore;
  }
  if (value.qualityLabel === 'strong' || value.qualityLabel === 'moderate' || value.qualityLabel === 'weak') {
    provenance.qualityLabel = value.qualityLabel;
  }
  if (typeof value.query === 'string') provenance.query = value.query;
  if (typeof value.capturedVia === 'string') provenance.capturedVia = value.capturedVia;
  if (isRecord(value.semantic)) {
    const semantic = value.semantic;
    const relevance = semantic.relevance;
    const importance = semantic.importance;
    const strength = semantic.strength;
    const evaluatedAt = semantic.evaluatedAt;
    const useCount = semantic.useCount;
    const caseUseCount = semantic.caseUseCount;
    if (
      typeof relevance === 'number' && Number.isFinite(relevance) && relevance >= 0 && relevance <= 1 &&
      Number.isInteger(importance) && typeof importance === 'number' && importance >= 0 && importance <= 3 &&
      Number.isInteger(strength) && typeof strength === 'number' && strength >= 0 && strength <= 3 &&
      typeof evaluatedAt === 'string' && Number.isFinite(Date.parse(evaluatedAt)) &&
      Number.isInteger(useCount) && typeof useCount === 'number' && useCount >= 0 &&
      Number.isInteger(caseUseCount) && typeof caseUseCount === 'number' && caseUseCount >= 0 &&
      (semantic.lastUsedAt === undefined || typeof semantic.lastUsedAt === 'string') &&
      (semantic.lastUsedInCase === undefined || typeof semantic.lastUsedInCase === 'boolean')
    ) {
      provenance.semantic = {
        relevance,
        importance: importance as 0 | 1 | 2 | 3,
        strength: strength as 0 | 1 | 2 | 3,
        evaluatedAt,
        useCount,
        caseUseCount,
        ...(typeof semantic.lastUsedAt === 'string' ? { lastUsedAt: semantic.lastUsedAt } : {}),
        ...(typeof semantic.lastUsedInCase === 'boolean' ? { lastUsedInCase: semantic.lastUsedInCase } : {}),
      };
    }
  }

  return Object.keys(provenance).length > 0 ? provenance : undefined;
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set, get) => ({
      ownerUserId: null as string | null,
      generateResult: null as GenerateOutput | null,
      generateLoading: false,
      generateRegeneratingSection: null as string | null,
      attackResult: null as AttackOutput | null,
      attackLoading: false,
      brainstormResult: null as BrainstormOutput | null,
      brainstormLoading: false,
      factoidsResult: null as FactoidsOutput | null,
      resultPlaces: {} as SessionState['resultPlaces'],
      factoidsLoading: false,
      askMessages: [] as Message[],
      askLoading: false,
      askStreamingAssistant: null as StreamingAskMessage | null,
      askChatId: null as string | null,
      askChatDebateId: null as string | null,
      askPersistedCount: 0,

      savedCases: [] as SavedItem<GenerateOutput>[],
      savedAttacks: [] as SavedItem<AttackOutput>[],
      savedBrainstorms: [] as SavedItem<BrainstormOutput>[],
      savedFactoids: [] as SavedItem<FactoidsOutput>[],
      savedChats: [] as SavedItem<Message[]>[],
      savedFlowcharts: [] as SavedItem<FlowchartData>[],
      savedCrossfires: [] as SavedItem<unknown>[],
      sourceFolders: ['General'] as string[],
      sourceLibrary: [] as Source[],

      generateForm: {},
      generateResultCaseId: null as string | null,
      generateResultDebateId: undefined as string | null | undefined,
      previousCase: null as OpenCase | null,
      attackForm: {},
      brainstormForm: {},
      factoidsForm: {},

      setGenerateForm: (data) => set((state) => ({ generateForm: mergeFormState(state.generateForm, data) })),
      setAttackForm: (data) => set((state) => ({ attackForm: mergeFormState(state.attackForm, data) })),
      setBrainstormForm: (data) => set((state) => ({ brainstormForm: mergeFormState(state.brainstormForm, data) })),
      setFactoidsForm: (data) => set((state) => ({ factoidsForm: mergeFormState(state.factoidsForm, data) })),

      pendingFlowchartData: null as FlowchartDraft | null,
      serverHydration: 'pending',
      setPendingFlowchartData: (data) => set({ pendingFlowchartData: data }),

      addSource: async ({ id: restoredId, createdAt: restoredAt, ...source }) => {
        const folder = normalizeFolder(source.folder);
        const isActive = source.isActive ?? true;
        // An omitted debate means the tool's scope, which is none in one-off mode.
        const debateId = source.debateId !== undefined ? source.debateId : activeDebateId();
        if (!debateId) throw new DebateRequiredError();
        // One row per web page per debate. Undo puts back a row that was just deleted.
        const url = source.metadata?.url ?? source.origin;
        if (!restoredId && findSavedPage(get().sourceLibrary, debateId, url)) throw new DuplicateSourceError();
        // Other actions copy rows as they change them, so the shown row is found
        // again by its id. A restored row is pending too until its insert lands.
        const localId = `${PENDING_SOURCE_PREFIX}${restoredId ?? generateId()}`;
        const localItem: Source = { ...source, folder, debateId, isActive, id: localId, createdAt: restoredAt ?? Date.now() };
        // The library is newest first; a restored source goes back to its old place.
        const place = (list: Source[], item: Source) =>
          restoredId ? [...list, item].sort((x, y) => y.createdAt - x.createdAt) : [item, ...list];
        // The row shows while it saves, and leaves again if the save fails.
        set((state) => ({ sourceLibrary: place(state.sourceLibrary, localItem) }));
        const withoutLocal = () => set((state) => ({ sourceLibrary: state.sourceLibrary.filter((item) => item.id !== localId) }));

        let savedSource: Source;
        try {
          const userId = await getUserId();
          if (!userId) throw signInRequired('save this source');

          const key = !restoredId && url ? normalizeSourceUrl(url) : null;
          if (key) {
            // Another tab, or a list that failed to load, may hold the page already.
            const { data: rows, error: lookupError } = await supabase
              .from('sources')
              .select('id,origin,metadata')
              .eq('user_id', userId)
              .eq('debate_id', debateId);
            throwOnWriteError({ error: lookupError }, 'check for a saved copy of this page');
            const match = (rows ?? []).find((row) => savedSourceUrl({
              origin: row.origin ?? undefined,
              metadata: parseSourceProvenance(row.metadata),
            }) === key);
            if (match) throw new DuplicateSourceError();
          }

          const folderResult = await supabase
            .from('source_folders')
            .upsert({ user_id: userId, name: folder }, { onConflict: 'user_id,name' });
          throwOnWriteError(folderResult, 'save source folder');
          const { data, error } = await supabase
            .from('sources')
            .insert({
              ...(restoredId ? { id: restoredId, created_at: new Date(localItem.createdAt).toISOString() } : {}),
              user_id: userId,
              debate_id: debateId,
              title: source.title,
              content: source.content,
              type: source.type,
              origin: source.origin || null,
              folder,
              is_active: isActive,
              metadata: source.metadata ?? null,
            })
            .select('*')
            .single();
          throwOnWriteError({ error }, 'save source');
          if (!data) throw new Error('[SessionStore] Failed to save source: No record returned');

          savedSource = {
            id: data.id,
            title: data.title,
            content: data.content,
            type: data.type,
            origin: data.origin || undefined,
            folder: normalizeFolder(data.folder || localItem.folder),
            metadata: parseSourceProvenance(data.metadata),
            debateId: data.debate_id ?? debateId,
            isActive: data.is_active,
            createdAt: toTimestamp(data.created_at),
          };
        } catch (error) {
          withoutLocal();
          throw error;
        }
        set((state) => {
          const shown = state.sourceLibrary.some((item) => item.id === localId);
          // A reload from the server while this saved may already list the row.
          const listed = state.sourceLibrary.some((item) => item.id === savedSource.id);
          // A debate deleted meanwhile took its sources with it.
          const debateGone = !useDebateStore.getState().debates.some((debate) => debate.id === debateId);
          const sourceLibrary = shown
            ? listed
              ? state.sourceLibrary.filter((item) => item.id !== localId)
              : state.sourceLibrary.map((item) => item.id === localId ? savedSource : item)
            : listed || debateGone
              ? state.sourceLibrary
              : place(state.sourceLibrary, savedSource);
          return { sourceFolders: mergeSourceFolders(state.sourceFolders, [savedSource]), sourceLibrary };
        });
        markDebateActivity(debateId);
      },
      createSourceFolder: async (folder) => {
        const normalized = normalizeFolder(folder);
        const userId = await getUserId();
        if (!userId) throw signInRequired('save this folder');
        throwOnWriteError(
          await supabase
            .from('source_folders')
            .upsert({ user_id: userId, name: normalized }, { onConflict: 'user_id,name' }),
          'save source folder',
        );
        set((state) => ({
          sourceFolders: mergeSourceFolders([...state.sourceFolders, normalized], state.sourceLibrary),
        }));
      },
      updateSource: async (id, patch) => {
        const current = get().sourceLibrary.find((s) => s.id === id);
        // A row still saving has nothing on the server to update yet.
        if (!current || isPendingSource(current)) return;

        const normalizedPatch: Partial<Omit<Source, 'id' | 'createdAt'>> = { ...patch };
        if (patch.folder !== undefined) {
          normalizedPatch.folder = normalizeFolder(patch.folder);
        }
        if (patch.origin !== undefined) {
          normalizedPatch.origin = patch.origin.trim() || undefined;
        }
        if (patch.title !== undefined) normalizedPatch.title = patch.title.trim() || current.title;
        if (patch.content !== undefined) normalizedPatch.content = patch.content.trim() || current.content;
        // Only what this edit changes is written. The switch is left alone unless
        // the edit changes it, so a refresh of research metadata cannot save a
        // switch value whose own write is still running or about to fail.
        const changesActive = patch.isActive !== undefined && patch.isActive !== current.isActive;
        delete normalizedPatch.isActive;
        const row: Record<string, unknown> = {};
        if (normalizedPatch.title !== undefined) row.title = normalizedPatch.title;
        if (normalizedPatch.content !== undefined) row.content = normalizedPatch.content;
        if (normalizedPatch.type !== undefined) row.type = normalizedPatch.type;
        if ('origin' in normalizedPatch) row.origin = normalizedPatch.origin || null;
        if (normalizedPatch.folder !== undefined) row.folder = normalizedPatch.folder;
        if ('metadata' in normalizedPatch) row.metadata = normalizedPatch.metadata ?? null;
        if (changesActive) row.is_active = patch.isActive;
        if (Object.keys(row).length === 0) return;

        const write = async () => {
          const userId = await getUserId();
          if (!userId) throw signInRequired('save this source');
          if (normalizedPatch.folder) {
            const folderResult = await supabase
              .from('source_folders')
              .upsert({ user_id: userId, name: normalizedPatch.folder }, { onConflict: 'user_id,name' });
            throwOnWriteError(folderResult, 'save source folder');
          }
          throwOnWriteError(await ownRow(supabase.from('sources').update(row), userId, id), 'update source');
        };
        const activeWrite = changesActive ? beginSourceActiveWrite([id], patch.isActive!, write) : null;
        const previousFolders = get().sourceFolders;
        // A failed save undoes only the fields it changed.
        const undo: Partial<Source> = {};
        for (const key of Object.keys(normalizedPatch) as Array<keyof typeof normalizedPatch>) {
          (undo as Record<string, unknown>)[key] = current[key];
        }
        set((state) => ({
          sourceFolders: normalizedPatch.folder ? mergeSourceFolders(state.sourceFolders, [{ ...current, folder: normalizedPatch.folder }]) : state.sourceFolders,
          sourceLibrary: state.sourceLibrary.map((source) => source.id === id
            ? { ...source, ...normalizedPatch, ...(changesActive ? { isActive: patch.isActive! } : {}) }
            : source),
        }));

        try {
          if (activeWrite) await finishSourceActiveWrite(activeWrite);
          else await write();
        } catch (error) {
          set((state) => ({
            sourceFolders: normalizedPatch.folder ? previousFolders : state.sourceFolders,
            sourceLibrary: state.sourceLibrary.map((source) => source.id === id ? { ...source, ...undo } : source),
          }));
          throw error;
        }
      },
      applySourceAssessments: async (assessments) => {
        if (assessments.length === 0) return;
        const previous = get().sourceLibrary;
        const debateId = activeDebateId();
        if (!debateId) return;
        // A URL can be saved in several debates; only this debate's copy was used.
        const candidates = previous.filter((source) => source.debateId === debateId);
        const updates = new Map<string, Source>();
        for (const assessment of assessments.slice(0, 10)) {
          const source = candidates.find((candidate) => candidate.id === assessment.id || candidate.id === assessment.key || candidate.origin === assessment.key || candidate.metadata?.url === assessment.key);
          if (!source) continue;
          const prior = source.metadata?.semantic;
          const usedInCase = assessment.usedInCase;
          updates.set(source.id, {
            ...source,
            metadata: {
              ...source.metadata,
              semantic: {
                relevance: assessment.relevance,
                importance: assessment.importance,
                strength: assessment.strength,
                evaluatedAt: assessment.evaluatedAt,
                useCount: (prior?.useCount ?? 0) + 1,
                caseUseCount: (prior?.caseUseCount ?? 0) + (usedInCase === true ? 1 : 0),
                lastUsedAt: assessment.evaluatedAt,
                ...(usedInCase !== undefined
                  ? { lastUsedInCase: usedInCase }
                  : prior?.lastUsedInCase !== undefined ? { lastUsedInCase: prior.lastUsedInCase } : {}),
              },
            },
          });
        }
        if (updates.size === 0) return;
        set((state) => ({ sourceLibrary: state.sourceLibrary.map((source) => updates.get(source.id) ?? source) }));
        try {
          const userId = await getUserId();
          if (!userId) throw signInRequired('save this source');
          await Promise.all(Array.from(updates.values()).map(async (source) => {
            const result = await ownRow(
              supabase.from('sources').update({ metadata: source.metadata ?? null }),
              userId,
              source.id,
            );
            throwOnWriteError(result, 'update source assessment');
          }));
        } catch (error) {
          set({ sourceLibrary: previous });
          throw error;
        }
      },
      // Folders are per account, but renaming or deleting one only moves the
      // Current Debate's sources. The folder name survives while another debate uses it.
      renameSourceFolder: async (oldName, newName) => {
        const from = normalizeFolder(oldName);
        const to = normalizeFolder(newName);
        if (from === 'General' || from === to) return;
        const debateId = useDebateStore.getState().currentDebateId;
        if (!debateId) throw new DebateRequiredError();
        const inThisDebate = (source: Source) => source.debateId === debateId && normalizeFolder(source.folder) === from;
        const usedElsewhere = get().sourceLibrary.some((source) => source.debateId !== debateId && normalizeFolder(source.folder) === from);

        const applyRename = (): void => {
          set((state) => {
            const renamedSources = state.sourceLibrary.map((source) => inThisDebate(source) ? { ...source, folder: to } : source);
            const folders = usedElsewhere
              ? [...state.sourceFolders, to]
              : state.sourceFolders.map((folder) => normalizeFolder(folder) === from ? to : folder);
            return { sourceFolders: mergeSourceFolders(folders, renamedSources), sourceLibrary: renamedSources };
          });
        };

        const userId = await getUserId();
        if (!userId) throw signInRequired('rename this folder');
        const folderResult = await supabase
          .from('source_folders')
          .upsert({ user_id: userId, name: to }, { onConflict: 'user_id,name' });
        throwOnWriteError(folderResult, 'create renamed source folder');
        throwOnWriteError(
          await supabase.from('sources').update({ folder: to }).eq('user_id', userId).eq('debate_id', debateId).eq('folder', from),
          'move sources to renamed folder',
        );
        if (!usedElsewhere) {
          throwOnWriteError(
            await supabase.from('source_folders').delete().eq('user_id', userId).eq('name', from),
            'delete renamed source folder',
          );
        }
        applyRename();
      },
      deleteSourceFolder: async (name, mode) => {
        const folder = normalizeFolder(name);
        if (folder === 'General') return;
        const debateId = useDebateStore.getState().currentDebateId;
        if (!debateId) throw new DebateRequiredError();
        const inThisDebate = (source: Source) => source.debateId === debateId && normalizeFolder(source.folder) === folder;
        const affected = get().sourceLibrary.filter(inThisDebate);
        const usedElsewhere = get().sourceLibrary.some((source) => source.debateId !== debateId && normalizeFolder(source.folder) === folder);
        if (affected.length > 0 && mode === 'empty-only') {
          throw new Error('Folder is not empty');
        }

        const applyDelete = (): void => {
          set((state) => {
            const movedSources = state.sourceLibrary.map((source) => inThisDebate(source) ? { ...source, folder: 'General' } : source);
            const folders = mergeSourceFolders(state.sourceFolders, movedSources);
            return {
              sourceFolders: usedElsewhere ? folders : folders.filter((existing) => normalizeFolder(existing) !== folder),
              sourceLibrary: movedSources,
            };
          });
        };

        const userId = await getUserId();
        if (!userId) throw signInRequired('delete this folder');
        if (affected.length > 0) {
          throwOnWriteError(
            await supabase.from('sources').update({ folder: 'General' }).eq('user_id', userId).eq('debate_id', debateId).eq('folder', folder),
            'move sources from deleted folder',
          );
        }
        if (!usedElsewhere) {
          throwOnWriteError(
            await supabase.from('source_folders').delete().eq('user_id', userId).eq('name', folder),
            'delete source folder',
          );
        }
        applyDelete();
      },
      setFolderActive: async (folder, isActive) => {
        const normalized = normalizeFolder(folder);
        const debateId = useDebateStore.getState().currentDebateId;
        if (!debateId) throw new DebateRequiredError();
        // Rows still saving are not on the server yet; they keep the value they are saved with.
        const ids = get().sourceLibrary
          .filter((source) => source.debateId === debateId && normalizeFolder(source.folder) === normalized && !isPendingSource(source))
          .map((source) => source.id);
        if (ids.length === 0) return;
        // Only the rows on screen: a row still saving could otherwise commit first
        // and take the folder's value on the server but not in the Library.
        const activeWrite = beginSourceActiveWrite(ids, isActive, async () => {
          const userId = await getUserId();
          if (!userId) throw signInRequired('update this folder');
          throwOnWriteError(
            await supabase.from('sources').update({ is_active: isActive })
              .eq('user_id', userId).eq('debate_id', debateId).in('id', ids),
            'update source folder activity',
          );
        });
        await finishSourceActiveWrite(activeWrite);
      },
      removeSource: async (id) => {
        if (isPendingSource({ id })) throw new Error('[SessionStore] This source is still saving');
        const userId = await getUserId();
        if (!userId) throw signInRequired('delete this source');
        const result = await ownRow(supabase.from('sources').delete(), userId, id);
        throwOnWriteError(result, 'delete source');
        set((state) => ({ sourceLibrary: state.sourceLibrary.filter((source) => source.id !== id) }));
      },
      toggleSource: async (id) => {
        const current = get().sourceLibrary.find((source) => source.id === id);
        if (!current) return;
        if (isPendingSource(current)) throw new Error('[SessionStore] This source is still saving');
        const nextValue = !current.isActive;
        // The switch moves at once. Writes for one source run in click order, and
        // only the newest decides what shows once they settle; a failure falls
        // back to the last value the server accepted, not to what was on screen.
        const activeWrite = beginSourceActiveWrite([id], nextValue, async () => {
          const userId = await getUserId();
          if (!userId) throw signInRequired('update this source');
          throwOnWriteError(
            await ownRow(supabase.from('sources').update({ is_active: nextValue }), userId, id),
            'toggle source activity',
          );
        });
        set((state) => ({
          sourceLibrary: state.sourceLibrary.map((source) => source.id === id ? { ...source, isActive: nextValue } : source),
        }));
        // A failure that a newer click already replaced changes nothing on screen, so it is not reported.
        await finishSourceActiveWrite(activeWrite, true);
      },
      clearLibrary: async () => {
        // The Library belongs to the Current Debate; other debates keep their sources.
        // Read it before any wait so a switch mid-clear cannot redirect the delete.
        const debateId = useDebateStore.getState().currentDebateId;
        if (!debateId) throw new DebateRequiredError();
        const userId = await getUserId();
        if (!userId) {
          throw new Error('Cannot clear library: No authenticated user');
        }
        throwOnWriteError(
          await supabase.from('sources').delete().eq('user_id', userId).eq('debate_id', debateId),
          'clear debate sources',
        );
        set((state) => ({ sourceLibrary: state.sourceLibrary.filter((source) => source.debateId !== debateId) }));
      },

      showCase: ({ result, caseId, debateId }) => set((state) => ({
        previousCase: state.generateResult
          ? { result: state.generateResult, caseId: state.generateResultCaseId, debateId: state.generateResultDebateId }
          : null,
        generateResult: result,
        generateResultCaseId: caseId,
        generateResultDebateId: debateId,
      })),
      setCaseId: (result, caseId) => set((state) => state.generateResult === result ? { generateResultCaseId: caseId } : {}),
      setGenerateLoading: (loading) => set({ generateLoading: loading }),
      setGenerateRegeneratingSection: (section) => set({ generateRegeneratingSection: section }),
      saveCurrentCase: async (title) => {
        // The case on screen when Save was confirmed is the one saved, even if a regenerate lands meanwhile.
        const { generateResult: output, generateResultDebateId, recordResult, setCaseId } = get();
        if (!output) return;
        const debateId = generateResultDebateId ?? null;
        const side = debateId ? output.metadata?.side ?? null : null;
        setCaseId(output, await recordResult('case', { title, input: {}, output, debateId, side }));
      },
      loadSavedCase: (id) => {
        const item = get().savedCases.find((c) => c.id === id);
        if (!item) return;
        const motion = item.data.metadata?.motion?.trim();
        const side = item.data.metadata?.side;
        set({
          generateResult: item.data,
          generateResultCaseId: item.id,
          previousCase: null,
          // Null means this case is one-off, so a later regenerate does not
          // borrow whichever debate happens to be open.
          generateResultDebateId: item.debateId ?? null,
          generateForm: {
            ...get().generateForm,
            ...(motion ? { motion } : {}),
            ...(side ? { side } : {}),
          },
        });
      },

      setResultPlace: (kind, place) => set((state) => ({ resultPlaces: { ...state.resultPlaces, [kind]: place } })),
      resultSaved: (kind, place, id) => {
        if (get().resultPlaces[kind] === place) get().setResultPlace(kind, { ...place, id });
      },
      showResult: (kind, result, place) => set((state) => ({
        [`${kind}Result`]: result,
        resultPlaces: { ...state.resultPlaces, [kind]: { ...place, id: null } },
      }) as Partial<SessionState>),
      loadSavedResult: (kind, id) => {
        const item = (get()[RESULT_LISTS[kind]] as SavedItem<unknown>[]).find((saved) => saved.id === id);
        if (!item) return;
        set({ [`${kind}Result`]: item.data } as Partial<SessionState>);
        get().setResultPlace(kind, { id, debateId: item.debateId ?? null, side: item.side ?? null });
      },
      setAttackLoading: (loading) => set({ attackLoading: loading }),
      setBrainstormLoading: (loading) => set({ brainstormLoading: loading }),
      setFactoidsLoading: (loading) => set({ factoidsLoading: loading }),

      addAskMessage: (message) => set((state) => ({
        askMessages: [
          ...state.askMessages,
          { ...message, id: message.id ?? generateId(), timestamp: Date.now() },
        ],
      })),
      setAskLoading: (loading) => set({ askLoading: loading }),
      setAskStreamingAssistant: (message) => set({ askStreamingAssistant: message }),
      appendAskStreamingDelta: (text) => set((state) => ({
        askStreamingAssistant: state.askStreamingAssistant
          ? { ...state.askStreamingAssistant, content: `${state.askStreamingAssistant.content}${text}` }
          : state.askStreamingAssistant,
      })),
      clearAskMessages: () => set({ askMessages: [], askStreamingAssistant: null, askLoading: false, askChatId: null, askChatDebateId: null, askPersistedCount: 0 }),
      saveCurrentChat: (title, debateId) => queueAskSync(debateId, title),
      loadSavedChat: (id) => {
        const item = get().savedChats.find((c) => c.id === id);
        // Continuing a chat appends to it where it already lives; an unsorted
        // chat stays unsorted until the user attaches it.
        if (item) set({ askMessages: item.data, askChatId: item.id, askChatDebateId: item.debateId ?? null, askPersistedCount: item.data.length });
      },

      flowchartDrafts: {} as Record<string, FlowchartDraft>,
      setFlowchartDraft: (scope, draft) => set((state) => {
        // The page unmounts after a sign-out has already cleared this browser.
        if (!state.ownerUserId) return {};
        const { [scope ?? '']: _replaced, ...others } = state.flowchartDrafts;
        return { flowchartDrafts: draft ? { ...others, [scope ?? '']: draft } : others };
      }),

      saveFlowchart: async (title, data, debateId = activeDebateId(), id) => {
        const userId = await getUserId();
        if (!userId) throw signInRequired('save this flowchart');
        if (id) {
          const { data: updated, error } = await ownRow(
            supabase.from('flowcharts').update({ title, nodes: data.nodes, edges: data.edges }), userId, id,
          ).select('id');
          throwOnWriteError({ error }, 'update flowchart');
          // Deleted meanwhile, here or on another device: save it as a new chart instead.
          if (updated?.length) {
            set((state) => ({ savedFlowcharts: state.savedFlowcharts.map((chart) => chart.id === id ? { ...chart, title, data } : chart) }));
            markDebateActivity(debateId);
            return id;
          }
        }
        const { data: saved, error } = await supabase
          .from('flowcharts')
          .insert({
            user_id: userId,
            debate_id: debateId,
            side: 'neutral',
            title,
            nodes: data.nodes,
            edges: data.edges,
          })
          .select('*')
          .single();
        throwOnWriteError({ error }, 'save flowchart');
        if (!saved) throw new Error('[SessionStore] Failed to save flowchart: No record returned');
        const savedItem = {
          id: saved.id,
          data: { nodes: saved.nodes, edges: saved.edges },
          createdAt: toTimestamp(saved.created_at),
          title: saved.title,
          debateId: saved.debate_id ?? null,
          side: saved.side ?? null,
        };
        set((state) => ({ savedFlowcharts: [savedItem, ...state.savedFlowcharts.filter((chart) => chart.id !== savedItem.id)] }));
        markDebateActivity(debateId);
        return savedItem.id;
      },

      recordResult: async (kind, { title, input, output, debateId, side }) => {
        const userId = await getUserId();
        if (!userId) throw signInRequired('save this result');
        const { data, error } = await supabase
          .from(RESULT_TABLES[kind])
          .insert({ user_id: userId, debate_id: debateId, side: debateId ? side : null, title: title.slice(0, 300) || 'Untitled', input: input ?? {}, output })
          .select('id,title,output,created_at,debate_id,side')
          .single();
        throwOnWriteError({ error }, `save ${kind}`);
        if (!data) throw new Error(`[SessionStore] Failed to save ${kind}: No record returned`);
        const item = savedFromRow(data as SupabaseSavedRow<unknown>);
        const list = RESULT_LISTS[kind];
        // A load from the server while this saved may already list the row.
        set((state) => ({ [list]: [item, ...(state[list] as SavedItem<unknown>[]).filter((saved) => saved.id !== item.id)] }) as Partial<SessionState>);
        markDebateActivity(debateId);
        return item.id;
      },

      updateRecordedResult: async (kind, id, output) => {
        const userId = await getUserId();
        if (!userId) throw signInRequired('update this result');
        throwOnWriteError(
          await ownRow(supabase.from(RESULT_TABLES[kind]).update({ output }), userId, id),
          `update ${kind}`,
        );
        const list = RESULT_LISTS[kind];
        set((state) => ({
          [list]: (state[list] as SavedItem<unknown>[]).map((item) => item.id === id ? { ...item, data: output } : item),
        }) as Partial<SessionState>);
      },

      deleteSaved: async (kind, id) => {
        if (kind === 'source') return get().removeSource(id);
        const userId = await getUserId();
        if (!userId) throw signInRequired('delete this');
        throwOnWriteError(await ownRow(supabase.from(SAVED_TABLES[kind]).delete(), userId, id), `delete ${kind}`);
        const list = ATTACH_LISTS[kind];
        set((state) => ({
          [list]: (state[list] as Array<{ id: string }>).filter((item) => item.id !== id),
          // What is still open on its page is no longer saved: its Save makes a new row.
          ...(state.generateResultCaseId === id ? { generateResultCaseId: null } : {}),
          ...(state.previousCase?.caseId === id ? { previousCase: { ...state.previousCase, caseId: null } } : {}),
          // Ask saves what is on its page by itself, so a deleted chat left there would come back.
          ...(state.askChatId === id ? { askMessages: [], askStreamingAssistant: null, askLoading: false, askChatId: null, askChatDebateId: null, askPersistedCount: 0 } : {}),
          flowchartDrafts: Object.fromEntries(Object.entries(state.flowchartDrafts)
            .filter(([scope]) => scope !== id)
            .map(([scope, draft]) => [scope, draft.saved?.id === id ? { ...draft, saved: null } : draft])),
        }) as Partial<SessionState>);
      },

      attachItem: async (kind, id, debateId, side) => {
        const { error } = await supabase.rpc('attach_to_debate', {
          p_kind: kind,
          p_id: id,
          p_debate_id: debateId,
          ...(side ? { p_side: side } : {}),
        });
        throwOnWriteError({ error }, `attach ${kind} to debate`);
        const list = ATTACH_LISTS[kind];
        set((state) => ({
          [list]: (state[list] as Array<{ id: string; side?: DebateSide | null }>).map((item) =>
            item.id === id ? { ...item, debateId, ...(kind !== 'source' ? { side: side ?? item.side ?? null } : {}) } : item),
          // What is still open on its page moves along, so its next save goes there too.
          resultPlaces: mapValues(state.resultPlaces, (place) => place.id === id ? { ...place, debateId, side: side ?? place.side } : place),
          ...(state.generateResultCaseId === id ? { generateResultDebateId: debateId } : {}),
          ...(state.askChatId === id ? { askChatDebateId: debateId } : {}),
          flowchartDrafts: mapValues(state.flowchartDrafts, (draft) => draft.saved?.id === id ? { ...draft, saved: { ...draft.saved, debateId } } : draft),
        }) as Partial<SessionState>);
        markDebateActivity(debateId);
      },

      syncAskChat: (debateId) => queueAskSync(debateId),

      hydrateFromServer: async () => {
        if (restoredSessionsBlocked()) return;
        const hydrateSeq = sourceWriteSeq;
        // A switch write already running may land after this read; keep its value too.
        const writesInFlight = new Set(sourceToggles.keys());
        const before = get();
        const results = await Promise.allSettled([
          loadRows<SupabaseSavedRow<GenerateOutput>, SavedItem<GenerateOutput>>('cases', before.savedCases),
          loadRows<SupabaseSavedRow<AttackOutput>, SavedItem<AttackOutput>>('attacks', before.savedAttacks),
          loadRows<SupabaseSavedRow<BrainstormOutput>, SavedItem<BrainstormOutput>>('brainstorms', before.savedBrainstorms),
          loadRows<SupabaseSavedRow<FactoidsOutput>, SavedItem<FactoidsOutput>>('factoids', before.savedFactoids),
          loadChats(),
          loadRows<SupabaseFlowchartRow, SavedItem<FlowchartData>>('flowcharts', before.savedFlowcharts),
          loadRows<SupabaseSourceRow, Source>('sources', before.sourceLibrary),
          supabase.from('source_folders').select('*').order('created_at', { ascending: true }),
          loadRows<SupabaseSavedRow<unknown>, SavedItem<unknown>>('crossfires', before.savedCrossfires, 'id,title,output,created_at,debate_id,side'),
        ]);

        const [
          casesRes,
          attacksRes,
          brainstormsRes,
          factoidsRes,
          chatsRes,
          flowchartsRes,
          sourcesRes,
          sourceFoldersRes,
          crossfiresRes,
        ] = results;

        const casesData = settledData<SavedOrRow<GenerateOutput>[]>('cases', casesRes);
        const attacksData = settledData<SavedOrRow<AttackOutput>[]>('attacks', attacksRes);
        const brainstormsData = settledData<SavedOrRow<BrainstormOutput>[]>('brainstorms', brainstormsRes);
        const factoidsData = settledData<SavedOrRow<FactoidsOutput>[]>('factoids', factoidsRes);
        const chatsData = settledData<SupabaseChatRow[]>('chats', chatsRes);
        const flowchartsData = settledData<Array<SupabaseFlowchartRow | SavedItem<FlowchartData>>>('flowcharts', flowchartsRes);
        const sourcesData = settledData<Array<SupabaseSourceRow | Source>>('sources', sourcesRes);
        const sourceFoldersData = settledData<SupabaseSourceFolderRow[]>('source_folders', sourceFoldersRes);
        const crossfiresData = settledData<SavedOrRow<unknown>[]>('crossfires', crossfiresRes);

        const chatRows = chatsData || [];
        const shownChats = new Map(before.savedChats.map((chat) => [chat.id, chat]));
        const unchangedChat = (row: SupabaseChatRow) => {
          const version = chatVersion(row);
          return version && versionOf(shownChats.get(row.id)) === version ? shownChats.get(row.id) : undefined;
        };
        const changedChats = chatRows.filter((row) => !unchangedChat(row)).map((row) => row.id);
        const loadAll = changedChats.length === chatRows.length || changedChats.length > MAX_IDS;
        const messageRows = changedChats.length ? await loadMessages(loadAll ? undefined : changedChats) : [];

        // Something was saved, changed or deleted while this loaded, so this
        // snapshot is older than the screen. Read again rather than undo it.
        const now = get();
        if (now.ownerUserId !== before.ownerUserId) return;
        if (SERVER_LISTS.some((list) => now[list] !== before[list])) return get().hydrateFromServer();

        const flowchartRows = flowchartsData || [];
        const serverFlowcharts = flowchartRows.map((row) => isUnchanged<SavedItem<FlowchartData>>(row) ? row : withVersion({
          id: row.id,
          data: { nodes: row.nodes, edges: row.edges },
          createdAt: toTimestamp(row.created_at),
          title: row.title,
          debateId: row.debate_id ?? null,
          side: row.side ?? null,
        }, row.xmin));

        const messageMap = new Map<string, Message[]>();
        messageRows?.forEach((row) => {
          const list = messageMap.get(row.chat_id) || [];
          list.push({
            id: row.id,
            role: row.role,
            content: row.content,
            timestamp: toTimestamp(row.created_at),
            output: row.output || undefined,
          });
          messageMap.set(row.chat_id, list);
        });

        // A chat whose messages could not be read keeps the ones already here.
        const serverChats = chatRows.map((row) => unchangedChat(row) ?? withVersion({
          id: row.id,
          title: row.title,
          createdAt: toTimestamp(row.created_at),
          data: (messageRows ? messageMap.get(row.id) : shownChats.get(row.id)?.data) || [],
          debateId: row.debate_id ?? null,
          side: row.side ?? null,
        }, messageRows ? chatVersion(row) : undefined));

        const sourceRows = sourcesData || [];
        const sourceFolderRows = sourceFoldersData || [];
        const serverSources = sourceRows.map((row): Source => isUnchanged<Source>(row) ? row : withVersion({
          id: row.id,
          title: row.title,
          content: row.content,
          type: row.type,
          origin: row.origin || undefined,
          folder: normalizeFolder(row.folder),
          metadata: parseSourceProvenance(row.metadata),
          debateId: row.debate_id ?? null,
          isActive: row.is_active,
          createdAt: toTimestamp(row.created_at),
        }, row.xmin));
        const serverSourceFolders = sourceFolderRows.map((row) => normalizeFolder(row.name));

        // The server is the source of truth for signed-in users. Replacing (not
        // merging) keeps purged legacy rows and other accounts' rows out of
        // debates; a list whose query failed keeps its last known state.
        // An unchanged list keeps its array, so nothing is drawn or saved for it.
        const keepIfSame = <T>(shown: T[], loaded: T[]) => shallow(shown, loaded) ? shown : loaded;
        set((state) => ({
          savedCases: casesData ? keepIfSame(state.savedCases, casesData.map(savedFromRow)) : state.savedCases,
          savedAttacks: attacksData ? keepIfSame(state.savedAttacks, attacksData.map(savedFromRow)) : state.savedAttacks,
          savedBrainstorms: brainstormsData ? keepIfSame(state.savedBrainstorms, brainstormsData.map(savedFromRow)) : state.savedBrainstorms,
          savedFactoids: factoidsData ? keepIfSame(state.savedFactoids, factoidsData.map(savedFromRow)) : state.savedFactoids,
          savedCrossfires: crossfiresData ? keepIfSame(state.savedCrossfires, crossfiresData.map(savedFromRow)) : state.savedCrossfires,
          savedChats: chatsData ? keepIfSame(state.savedChats, serverChats) : state.savedChats,
          savedFlowcharts: flowchartsData ? keepIfSame(state.savedFlowcharts, serverFlowcharts) : state.savedFlowcharts,
          sourceFolders: keepIfSame(state.sourceFolders, mergeSourceFolders([...(sourceFoldersData ? [] : state.sourceFolders), ...serverSourceFolders], sourcesData ? serverSources : state.sourceLibrary)),
          // Rows still saving stay, and a switch flipped after this read began keeps its value.
          sourceLibrary: sourcesData
            ? keepIfSame(state.sourceLibrary, [
              ...state.sourceLibrary.filter(isPendingSource),
              ...serverSources.map((source) => {
                const toggle = lastSourceToggle.get(source.id);
                return toggle && toggle.value !== source.isActive && (toggle.seq > hydrateSeq || writesInFlight.has(source.id)) ? { ...source, isActive: toggle.value } : source;
              }),
            ])
            : state.sourceLibrary,
          serverHydration: casesData && attacksData && brainstormsData && factoidsData && chatsData && messageRows && crossfiresData ? 'complete' : 'partial',
        }));
      },

      clearAllData: async () => {
        // SAFETY: Get current user ID - abort if not authenticated
        const userId = await getUserId();
        if (!userId) {
          throw new Error('Cannot delete data: No authenticated user');
        }

        const { error } = await supabase.rpc('clear_current_user_data');
        throwOnWriteError({ error }, 'delete data');

        // Clear local state only after the atomic server erase succeeds.
        set({
          savedCases: [],
          savedAttacks: [],
          savedBrainstorms: [],
          savedFactoids: [],
          savedChats: [],
          savedFlowcharts: [],
          savedCrossfires: [],
          sourceFolders: ['General'],
          sourceLibrary: [],
          askChatId: null,
          askChatDebateId: null,
          askPersistedCount: 0,
          flowchartDrafts: {},
          resultPlaces: {},
        });
      },
      resetLocalData: () => set(sessionWorkForAccount(null)),
      prepareForUser: (userId) => {
        if (get().ownerUserId === userId) return;
        set(sessionWorkForAccount(userId));
      },

      clearSession: () => set((state) => ({
        generateResult: null,
        attackResult: null,
        brainstormResult: null,
        factoidsResult: null,
        // A finished Crossfire round stays on its page, so it also keeps its place.
        resultPlaces: state.resultPlaces.crossfire ? { crossfire: state.resultPlaces.crossfire } : {},
        askMessages: [],
        askStreamingAssistant: null,
        askChatId: null,
        askChatDebateId: null,
        askPersistedCount: 0,
        pendingFlowchartData: null,
        generateForm: {},
        generateResultCaseId: null,
        generateResultDebateId: undefined,
        previousCase: null,
        attackForm: {},
        brainstormForm: {},
        factoidsForm: {},
      })),
    }),
    {
      name: 'debate-trainer-storage',
      storage: withRowVersions(resilientLocalStorage(['generateForm', 'attackForm', 'brainstormForm', 'factoidsForm'] satisfies Array<keyof SessionState>)),
      // v1 scopes saved work and sources to debates. Drop lists persisted by
      // older clients: the server replaces them on hydrate, and keeping them
      // would resurrect purged legacy rows and debate-less sources.
      version: 1,
      merge: (persistedState, currentState) => ({ ...currentState, ...withoutOldLists(persistedState) }),
      migrate: (persistedState) => {
        const state = { ...(persistedState as Record<string, unknown>) };
        for (const key of [
          'savedCases', 'savedAttacks', 'savedBrainstorms', 'savedFactoids', 'savedChats', 'savedFlowcharts',
          'sourceLibrary', 'sourceFolders',
          // An open pre-upgrade conversation would otherwise be copied into the first debate.
          'askMessages',
        ]) delete state[key];
        return state as unknown as SessionState;
      },
      partialize: ({
        generateLoading,
        generateRegeneratingSection,
        attackLoading,
        brainstormLoading,
        factoidsLoading,
        askLoading,
        askStreamingAssistant,
        pendingFlowchartData,
        serverHydration,
        ...persisted
      }) => ({
        ...persisted,
        // A row still saving is not a source yet; the server list has it once it is.
        // With none, the same list is kept, so an unchanged save can be skipped.
        sourceLibrary: persisted.sourceLibrary.some(isPendingSource)
          ? persisted.sourceLibrary.filter((source) => !isPendingSource(source))
          : persisted.sourceLibrary,
      }),
    }
  )
);

let askSyncQueue: Promise<void> = Promise.resolve();

// Serialized so two quick replies, or a save during one, cannot create two chats.
function queueAskSync(debateId: string | null, saveAs?: string): Promise<void> {
  askSyncQueue = askSyncQueue.catch((): void => undefined).then((): Promise<void> => syncAskChatNow(debateId, saveAs));
  return askSyncQueue;
}

async function syncAskChatNow(debateId: string | null, saveAs?: string): Promise<void> {
  const get = useSessionStore.getState;
  const set = useSessionStore.setState;
  const { askMessages, askChatId, askChatDebateId, askPersistedCount } = get();
  if (askMessages.length === 0 || askPersistedCount >= askMessages.length) return;
  // One-off chats are stored only when the student saves them.
  if (!askChatId && !debateId && !saveAs) return;
  const userId = await getUserId();
  if (!userId) throw signInRequired('save this chat');
  // Clearing or replacing the conversation while a write is in flight must not
  // hand this chat or its count to the next conversation.
  const sameConversation = () => {
    const current = get().askMessages;
    return askMessages.every((message, index) => current[index] === message);
  };
  let chatId = askChatId;
  let chatDebateId = askChatId ? askChatDebateId : debateId;
  if (!chatId) {
    const title = saveAs || askMessages.find((message) => message.role === 'user')?.content.slice(0, 60) || 'Chat';
    const { data: chat, error } = await supabase
      .from('chats')
      .insert({ user_id: userId, debate_id: debateId, side: 'neutral', title })
      .select('id,title,created_at,debate_id,side')
      .single();
    throwOnWriteError({ error }, 'save chat to debate');
    if (!chat) throw new Error('[SessionStore] Failed to save chat: No record returned');
    chatId = chat.id as string;
    chatDebateId = debateId;
    set((state) => ({
      ...(sameConversation() ? { askChatId: chatId, askChatDebateId: debateId } : {}),
      savedChats: [{ id: chatId!, title: chat.title, createdAt: toTimestamp(chat.created_at), data: askMessages, debateId, side: 'neutral' }, ...state.savedChats],
    }));
  }
  const pending = askMessages.slice(askPersistedCount);
  const result = await supabase.from('messages').insert(pending.map((message) => ({
    chat_id: chatId,
    role: message.role,
    content: message.content,
    output: message.output || null,
    created_at: new Date(message.timestamp).toISOString(),
  })));
  throwOnWriteError(result, 'save chat messages');
  set((state) => ({
    ...(state.askChatId === chatId && sameConversation() ? { askPersistedCount: askPersistedCount + pending.length } : {}),
    savedChats: state.savedChats.map((chat) => chat.id === chatId ? { ...chat, data: askMessages } : chat),
  }));
  markDebateActivity(chatDebateId);
}

function removedDebateIds(debates: Array<{ id: string }>, previous: Array<{ id: string }>): Set<string> {
  return new Set(previous.filter((debate) => !debates.some((next) => next.id === debate.id)).map((debate) => debate.id));
}

// A change of scope (another debate, or one-off mode on or off) starts a fresh
// Ask conversation, and a deleted debate takes its local work with it (the
// server already cascaded it).
const askScope = (state: { oneOff: boolean; currentDebateId: string | null }) => state.oneOff ? null : state.currentDebateId;
useDebateStore.subscribe((state, previous) => {
  const removed = removedDebateIds(state.debates, previous.debates);
  const session = useSessionStore.getState();
  const scope = askScope(state);
  const openChatStays = session.askChatId !== null && session.askChatDebateId !== null
    && session.askChatDebateId === scope && !removed.has(session.askChatDebateId);
  const leftAskScope = session.askMessages.length > 0 && !openChatStays
    && (scope !== askScope(previous) || (session.askChatDebateId !== null && removed.has(session.askChatDebateId)));
  if (removed.size === 0 && !leftAskScope) return;
  const keep = <T extends { debateId?: string | null }>(list: T[]) => list.filter((item) => !item.debateId || !removed.has(item.debateId));
  useSessionStore.setState((current) => ({
    ...(removed.size > 0 ? {
      savedCases: keep(current.savedCases),
      savedAttacks: keep(current.savedAttacks),
      savedBrainstorms: keep(current.savedBrainstorms),
      savedFactoids: keep(current.savedFactoids),
      savedChats: keep(current.savedChats),
      savedFlowcharts: keep(current.savedFlowcharts),
      savedCrossfires: keep(current.savedCrossfires),
      flowchartDrafts: Object.fromEntries(Object.entries(current.flowchartDrafts).filter(([scope]) => !removed.has(scope))),
      sourceLibrary: keep(current.sourceLibrary),
      // A result still open on its page can be saved again, outside debates.
      resultPlaces: mapValues(current.resultPlaces, (place) => place.debateId && removed.has(place.debateId) ? { id: null, debateId: null, side: null } : place),
      ...(current.generateResultDebateId && removed.has(current.generateResultDebateId) ? { generateResultCaseId: null, generateResultDebateId: null } : {}),
    } : {}),
    ...(leftAskScope ? { askMessages: [], askStreamingAssistant: null, askLoading: false, askChatId: null, askChatDebateId: null, askPersistedCount: 0 } : {}),
  }));
});
