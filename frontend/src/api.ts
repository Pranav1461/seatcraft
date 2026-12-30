import defaultRoomsJson from '../../data/rooms.json';
import { getPreset115Students } from '../../backend/src/data/preset.js';
import { autoAssign, fixAffectedSeats } from '../../backend/src/engine/optimizer.js';
import { parseRosterCsv } from '../../shared/csv.js';
import { scorePlan } from '../../shared/scorer.js';
import {
  DEFAULT_RULES,
  PenaltyReport,
  Room,
  RuleWeights,
  SeatAssignments,
  Student,
} from '../../shared/types.js';

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';
const REQUEST_TIMEOUT_MS = 3500;
const OFFLINE_COOLDOWN_MS = 30000;

let offlineUntil = 0;

function getDefaultRooms(): Room[] {
  return (defaultRoomsJson as Room[]).map((r) => ({
    ...r,
    cells: r.cells.map((c) => ({ ...c })),
  }));
}

class HttpClientError extends Error {}

async function fetchOrFallback<T>(
  path: string,
  init: RequestInit | undefined,
  fallback: () => T
): Promise<{ data: T; offline: boolean }> {
  if (Date.now() < offlineUntil) {
    return { data: fallback(), offline: true };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}${path}`, { ...init, signal: controller.signal });
    if (res.status >= 500) {
      offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
      return { data: fallback(), offline: true };
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
      return { data: fallback(), offline: true };
    }
    const body = await res.json();
    if (!res.ok) {
      throw new HttpClientError(body?.error ?? `HTTP ${res.status}`);
    }
    offlineUntil = 0;
    return { data: body as T, offline: false };
  } catch (err) {
    if (err instanceof HttpClientError) throw err;
    offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
    return { data: fallback(), offline: true };
  } finally {
    window.clearTimeout(timer);
  }
}

export function fetchRooms(): Promise<{ data: { rooms: Room[] }; offline: boolean }> {
  return fetchOrFallback('/api/rooms', undefined, () => ({ rooms: getDefaultRooms() }));
}

export function fetchPreset(): Promise<{ data: { students: Student[]; rules: RuleWeights }; offline: boolean }> {
  return fetchOrFallback('/api/rosters/preset', undefined, () => ({
    students: getPreset115Students(),
    rules: DEFAULT_RULES,
  }));
}

export function postScore(
  rooms: Room[],
  assignments: SeatAssignments,
  students: Student[],
  rules: RuleWeights
): Promise<{ data: PenaltyReport; offline: boolean }> {
  return fetchOrFallback(
    '/api/score',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rooms, assignments, students, rules }),
    },
    () => scorePlan(rooms, assignments, students, rules)
  );
}

export function postOptimize(
  rooms: Room[],
  students: Student[],
  rules: RuleWeights,
  maxIterations: number
): Promise<{ data: { assignments: SeatAssignments; report: PenaltyReport; runtimeMs: number }; offline: boolean }> {
  return fetchOrFallback(
    '/api/optimize',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rooms, students, rules, maxIterations }),
    },
    () => {
      const start = performance.now();
      const safeIter = Math.min(Math.max(Math.round(maxIterations), 100), 15000);
      const result = autoAssign(rooms, students, rules ?? DEFAULT_RULES, safeIter);
      const runtimeMs = Math.round((performance.now() - start) * 10) / 10;
      return { ...result, runtimeMs };
    }
  );
}

export function postFixAffected(
  rooms: Room[],
  students: Student[],
  assignments: SeatAssignments,
  rules: RuleWeights
): Promise<{ data: { assignments: SeatAssignments; report: PenaltyReport; runtimeMs: number }; offline: boolean }> {
  return fetchOrFallback(
    '/api/fix-affected',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rooms, students, assignments, rules }),
    },
    () => {
      const start = performance.now();
      const result = fixAffectedSeats(rooms, students, assignments, rules ?? DEFAULT_RULES);
      const runtimeMs = Math.round((performance.now() - start) * 10) / 10;
      return { ...result, runtimeMs };
    }
  );
}

export function postParseRoster(
  csvText: string
): Promise<{ data: { students: Student[] }; offline: boolean }> {
  return fetchOrFallback(
    '/api/rosters/parse',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText }),
    },
    () => {
      const parsed = parseRosterCsv(csvText);
      if (parsed.error) throw new Error(parsed.error);
      return { students: parsed.students };
    }
  );
}
