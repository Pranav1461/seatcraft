import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRosterCsv } from '../../shared/csv.js';
import { isValidRoom, scorePlan } from '../../shared/scorer.js';
import { DEFAULT_RULES, Room, RuleWeights, SeatAssignments, Student } from '../../shared/types.js';
import { getPreset115Students } from './data/preset.js';
import { autoAssign, fixAffectedSeats } from './engine/optimizer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveRoomsPath(): string {
  const candidates = [
    path.resolve(__dirname, '../../data/rooms.json'),
    path.resolve(__dirname, '../../../../data/rooms.json'),
    path.resolve(process.cwd(), '../data/rooms.json'),
    path.resolve(process.cwd(), 'data/rooms.json'),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error(`Could not locate rooms.json. Checked: ${candidates.join(', ')}`);
  }
  return found;
}

const roomsPath = resolveRoomsPath();

const app = express();
const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
  : undefined;

app.use(cors({ origin: allowedOrigins && allowedOrigins.length > 0 ? allowedOrigins : '*' }));
app.use(express.json({ limit: '2mb' }));

function validateRooms(rooms: unknown): rooms is Room[] {
  return Array.isArray(rooms) && rooms.every(isValidRoom);
}

function loadRooms(): Room[] {
  return JSON.parse(fs.readFileSync(roomsPath, 'utf-8')) as Room[];
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'seatcraft-backend' });
});

app.get('/api/rooms', (_req, res) => {
  try {
    res.json({ rooms: loadRooms() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load rooms' });
  }
});

app.get('/api/rosters/preset', (_req, res) => {
  res.json({ students: getPreset115Students(), rules: DEFAULT_RULES });
});

app.post('/api/score', (req, res) => {
  const { rooms, assignments, students, rules } = req.body as {
    rooms?: unknown;
    assignments?: SeatAssignments;
    students?: Student[];
    rules?: RuleWeights;
  };
  if (!validateRooms(rooms) || !Array.isArray(students) || !assignments || typeof assignments !== 'object') {
    res.status(400).json({ error: 'Valid rooms (with rows/cols/cells), students array, and assignments object are required' });
    return;
  }
  res.json(scorePlan(rooms, assignments, students, rules ?? DEFAULT_RULES));
});

app.post('/api/optimize', (req, res) => {
  const { rooms, students, rules, maxIterations } = req.body as {
    rooms?: unknown;
    students?: Student[];
    rules?: RuleWeights;
    maxIterations?: number;
  };
  if (!validateRooms(rooms) || !Array.isArray(students)) {
    res.status(400).json({ error: 'Valid rooms (with rows/cols/cells) and students array are required' });
    return;
  }
  const safeIter =
    typeof maxIterations === 'number' && Number.isFinite(maxIterations)
      ? Math.max(100, Math.min(15000, Math.floor(maxIterations)))
      : 2500;
  const start = performance.now();
  const result = autoAssign(rooms, students, rules ?? DEFAULT_RULES, safeIter);
  const runtimeMs = Math.round((performance.now() - start) * 10) / 10;
  res.json({ ...result, runtimeMs });
});

app.post('/api/fix-affected', (req, res) => {
  const { rooms, students, assignments, rules } = req.body as {
    rooms?: unknown;
    students?: Student[];
    assignments?: SeatAssignments;
    rules?: RuleWeights;
  };
  if (!validateRooms(rooms) || !Array.isArray(students) || !assignments || typeof assignments !== 'object') {
    res.status(400).json({ error: 'Valid rooms (with rows/cols/cells), students array, and assignments object are required' });
    return;
  }
  const start = performance.now();
  const result = fixAffectedSeats(rooms, students, assignments, rules ?? DEFAULT_RULES);
  const runtimeMs = Math.round((performance.now() - start) * 10) / 10;
  res.json({ ...result, runtimeMs });
});

app.post('/api/rosters/parse', (req, res) => {
  const { csvText } = req.body as { csvText?: string };
  if (!csvText || !csvText.trim()) {
    res.status(400).json({ error: 'csvText is required' });
    return;
  }
  const parsed = parseRosterCsv(csvText);
  if (parsed.error) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  res.json({ students: parsed.students });
});

// Return JSON instead of HTML stack traces for malformed JSON or unexpected errors
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  const status = (err as { status?: number }).status ?? 500;
  res.status(status).json({ error: err.message || 'Internal server error' });
});

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`SeatCraft backend listening on http://localhost:${port}`);
});
