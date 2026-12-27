import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CellType,
  DEFAULT_RULES,
  PenaltyBreakdown,
  PenaltyReport,
  Room,
  RuleWeights,
  SeatAssignments,
  Student,
} from '../../shared/types';
import { csvCell, parsePlanCsv } from '../../shared/csv';
import { isValidRoom, scorePlan } from '../../shared/scorer';

type TabScreen = 'planner' | 'editor' | 'rosters' | 'compare' | 'alerts' | 'settings';
type ThemeMode = 'dark' | 'light';
type SubjectFilter = string;
type AlertFilter = 'ALL' | keyof PenaltyBreakdown;

function safeSetStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore quota/private-mode storage errors so UI state updates never crash
  }
}

function safeRemoveStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage removal errors in locked-down browsers
  }
}

interface ActivityLogEntry {
  id: string;
  time: string;
  tag: string;
  message: string;
  tone: 'ok' | 'warn' | 'err' | 'info';
}

interface ToastState {
  msg: string;
  tone: 'info' | 'ok' | 'warn' | 'err';
}

interface ConfirmDialogState {
  title: string;
  message: string;
  tone: 'danger' | 'warn';
  confirmLabel: string;
  onConfirm: () => void;
}

interface ExamMeta {
  title: string;
  date: string;
  session: string;
}

interface UiPrefs {
  compactGrid: boolean;
  showNames: boolean;
  showRulers: boolean;
  showConflicts: boolean;
  maxIterations: number;
}

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';
const STORAGE_KEY = 'seatcraft_state_v2';

const DEFAULT_EXAM_META: ExamMeta = {
  title: 'End-Semester Examination',
  date: new Date().toISOString().slice(0, 10),
  session: '09:30 AM – 12:30 PM',
};

const DEFAULT_PREFS: UiPrefs = {
  compactGrid: false,
  showNames: false,
  showRulers: true,
  showConflicts: true,
  maxIterations: 2500,
};

function getCellType(room: Room, r: number, c: number): CellType {
  const found = room.cells.find((cell) => cell.r === r && cell.c === c);
  return found ? found.type : 'normal';
}

function getRoomStats(room: Room, assignments: SeatAssignments) {
  let broken = 0;
  let pillars = 0;
  let accessible = 0;
  let assigned = 0;
  const total = room.rows * room.cols;

  for (let r = 0; r < room.rows; r++) {
    for (let c = 0; c < room.cols; c++) {
      const t = getCellType(room, r, c);
      if (t === 'broken') broken++;
      else if (t === 'pillar') pillars++;
      else {
        if (t === 'accessible') accessible++;
        if (assignments[`${room.id}:${r}:${c}`]) assigned++;
      }
    }
  }
  return { total, broken, pillars, accessible, usable: total - broken - pillars, assigned };
}

function subjectClass(subject: string): string {
  const palette: Record<string, string> = {
    CS: 'subj-CS',
    EC: 'subj-EC',
    ME: 'subj-ME',
    IT: 'subj-IT',
    CE: 'subj-CE',
  };
  if (palette[subject]) return palette[subject];
  const fallback = ['subj-CS', 'subj-EC', 'subj-ME', 'subj-IT', 'subj-CE', 'subj-ALT'];
  let hash = 0;
  for (let i = 0; i < subject.length; i++) hash = (hash * 31 + subject.charCodeAt(i)) | 0;
  return fallback[Math.abs(hash) % fallback.length];
}

/* Icons */
const IcoBrand = () => (
  <svg width="20" height="20" viewBox="0 0 64 64" fill="none">
    <rect x="8" y="8" width="20" height="20" rx="5" fill="#D8F36A" />
    <rect x="36" y="8" width="20" height="20" rx="5" fill="#D8F36A" fillOpacity="0.4" />
    <rect x="8" y="36" width="20" height="20" rx="5" fill="#D8F36A" fillOpacity="0.4" />
    <rect x="36" y="36" width="20" height="20" rx="5" fill="#5BE389" />
  </svg>
);
const IcoGrid = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
  </svg>
);
const IcoMap = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
    <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6z" />
    <path d="M9 4v14M15 6v14" />
  </svg>
);
const IcoUsers = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);
const IcoChart = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
    <path d="M18 20V10M12 20V4M6 20v-6" strokeLinecap="round" />
  </svg>
);
const IcoPrint = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
    <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
    <rect x="6" y="14" width="12" height="8" />
  </svg>
);
const IcoGear = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);
const IcoSearch = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="11" cy="11" r="8" />
    <path d="M21 21l-4.35-4.35" />
  </svg>
);
const IcoBell = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);
const IcoSun = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </svg>
);
const IcoMoon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
);

/* Radial Penalty Gauge (matches Speedometer gauge) */
function PenaltyGauge({ score }: { score: number | null }) {
  const val = score ?? 0;
  const max = 600;
  const ratio = Math.min(1, val / max);
  const angle = -130 + ratio * 260;
  const color = score === null ? 'var(--muted)' : val === 0 ? '#5BE389' : val <= 150 ? '#F0A846' : '#EE6356';
  const tag = score === null ? 'Idle' : val === 0 ? 'Clean' : val <= 150 ? 'Warn' : 'High';

  return (
    <div className="gauge-card">
      <div className="gauge-head">
        <span>Penalty</span>
        <span className={`gauge-tag ${val > 150 ? 'high' : val > 0 ? 'amber' : ''}`}>{tag}</span>
      </div>
      <svg width="116" height="90" viewBox="0 0 120 96">
        <path
          d="M 24 62 A 42 42 0 1 1 96 62"
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M 24 62 A 42 42 0 1 1 96 62"
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray="194"
          strokeDashoffset={194 - 194 * Math.max(0.06, ratio)}
        />
        <g transform={`translate(60, 44) rotate(${angle})`}>
          <line x1="0" y1="4" x2="0" y2="-24" stroke="var(--ink)" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="0" cy="0" r="4" fill="var(--lime)" />
        </g>
        <text x="60" y="86" textAnchor="middle" fill="var(--ink)" fontSize="14" fontWeight="700" fontFamily="JetBrains Mono, monospace">
          {score !== null ? `${score} pts` : '—'}
        </text>
      </svg>
    </div>
  );
}

/* Liquid Occupancy Gauge (matches Fuel Level tank) */
function OccupancyGauge({ assigned, usable }: { assigned: number; usable: number }) {
  const pct = usable > 0 ? Math.min(100, Math.round((assigned / usable) * 100)) : 0;
  const fillY = pct >= 100 ? 0 : 82 - (pct / 100) * 66;
  const fillColor = pct >= 98 ? '#EE6356' : pct >= 70 ? '#F0A846' : '#5BE389';

  return (
    <div className="gauge-card">
      <div className="gauge-head">
        <span>Occupancy</span>
        <span className="gauge-tag amber">{pct}%</span>
      </div>
      <svg width="116" height="90" viewBox="0 0 100 96">
        <defs>
          <clipPath id="tank-clip">
            <circle cx="50" cy="48" r="36" />
          </clipPath>
        </defs>
        <circle cx="50" cy="48" r="36" fill="var(--shell)" stroke="var(--border-strong)" strokeWidth="1.5" strokeDasharray="3 3" />
        <g clipPath="url(#tank-clip)">
          <path
            d={`M 10 ${fillY} Q 30 ${fillY - 4}, 50 ${fillY} T 90 ${fillY} L 90 96 L 10 96 Z`}
            fill={fillColor}
            fillOpacity="0.82"
          />
        </g>
        <rect x="20" y="34" width="60" height="28" rx="7" fill="rgba(11, 13, 12, 0.78)" />
        <text x="50" y="47" textAnchor="middle" fill="#FFFFFF" fontSize="11.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
          {assigned}/{usable}
        </text>
        <text x="50" y="57" textAnchor="middle" fill="#DCE3DE" fontSize="7.5" fontFamily="IBM Plex Sans, sans-serif">
          seats filled
        </text>
      </svg>
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('seatcraft_theme');
    return saved === 'light' || saved === 'dark' ? saved : 'dark';
  });

  const [screen, setScreen] = useState<TabScreen>('planner');
  const [rooms, setRooms] = useState<Room[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [rules, setRules] = useState<RuleWeights>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return { ...DEFAULT_RULES, ...(saved.rules ?? {}) };
    } catch {
      return DEFAULT_RULES;
    }
  });
  const [prefs, setPrefs] = useState<UiPrefs>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return { ...DEFAULT_PREFS, ...(saved.prefs ?? {}) };
    } catch {
      return DEFAULT_PREFS;
    }
  });
  const [examMeta, setExamMeta] = useState<ExamMeta>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return { ...DEFAULT_EXAM_META, ...(saved.examMeta ?? {}) };
    } catch {
      return DEFAULT_EXAM_META;
    }
  });

  const [assignments, setAssignments] = useState<SeatAssignments>({});
  const [history, setHistory] = useState<SeatAssignments[]>([]);
  const [future, setFuture] = useState<SeatAssignments[]>([]);
  const [report, setReport] = useState<PenaltyReport | null>(null);
  const [baselineReport, setBaselineReport] = useState<PenaltyReport | null>(null);
  const [lastRuntimeMs, setLastRuntimeMs] = useState<number | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string>('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [lookup, setLookup] = useState<string>('');
  const [subjectFilter, setSubjectFilter] = useState<SubjectFilter>('ALL');
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('ALL');
  const [pastPlanLabel, setPastPlanLabel] = useState<string>('Sequential Baseline');
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [printAllMode, setPrintAllMode] = useState<boolean>(false);
  const [paintTool, setPaintTool] = useState<CellType | 'cycle'>('cycle');
  const [cardOpen, setCardOpen] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);
  const [bellOpen, setBellOpen] = useState<boolean>(false);
  const [addRoomOpen, setAddRoomOpen] = useState<boolean>(false);
  const [dupRoomOpen, setDupRoomOpen] = useState<boolean>(false);
  const [dupRoomName, setDupRoomName] = useState<string>('');
  const [dupRoomFloor, setDupRoomFloor] = useState<number>(0);
  const [dupRoomError, setDupRoomError] = useState<string | null>(null);
  const [railCollapsed, setRailCollapsed] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [initializing, setInitializing] = useState<boolean>(true);
  const [initStatus, setInitStatus] = useState<string>('Fetching rooms and roster…');
  const [toast, setToast] = useState<ToastState | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [roomFormError, setRoomFormError] = useState<string | null>(null);
  const [lateFormError, setLateFormError] = useState<string | null>(null);

  const [lateRoll, setLateRoll] = useState('');
  const [lateSubj, setLateSubj] = useState('CS');
  const [lateAcc, setLateAcc] = useState(false);

  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomFloor, setNewRoomFloor] = useState(0);
  const [newRoomRows, setNewRoomRows] = useState(5);
  const [newRoomCols, setNewRoomCols] = useState(8);
  const [editRows, setEditRows] = useState(6);
  const [editCols, setEditCols] = useState(8);
  const [resizeError, setResizeError] = useState<string | null>(null);
  const [rosterSearch, setRosterSearch] = useState('');

  const searchRef = useRef<HTMLInputElement>(null);
  const bellRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((msg: string, tone: ToastState['tone'] = 'info') => {
    setToast({ msg, tone });
  }, []);
  const addLog = useCallback((tag: string, message: string, tone: ActivityLogEntry['tone'] = 'info') => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const entry: ActivityLogEntry = { id: `${Date.now()}-${Math.random()}`, time, tag, message, tone };
    setLogs((prev) => [entry, ...prev].slice(0, 120));
  }, []);
  useEffect(() => {
    if (!toast) return;
    const ms = toast.tone === 'err' || toast.tone === 'warn' ? 4500 : 3000;
    const t = setTimeout(() => setToast(null), ms);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    safeSetStorage('seatcraft_theme', theme);
  }, [theme]);

  useEffect(() => {
    safeSetStorage(STORAGE_KEY, JSON.stringify({ rules, prefs, examMeta }));
  }, [rules, prefs, examMeta]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | undefined;
    const MAX_ATTEMPTS = 8;
    const RETRY_DELAY_MS = 4000;

    async function init() {
      let lastErr: unknown;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        if (cancelled) return;
        if (attempt > 1) {
          setInitStatus(`Waking up server… (attempt ${attempt}/${MAX_ATTEMPTS})`);
        }
        try {
          const [roomsRes, presetRes] = await Promise.all([
            fetch(`${API_BASE}/api/rooms`),
            fetch(`${API_BASE}/api/rosters/preset`),
          ]);
          if (cancelled) return;
          if (!roomsRes.ok || !presetRes.ok) {
            const status = !roomsRes.ok ? roomsRes.status : presetRes.status;
            const err = new Error(`HTTP ${status} while loading initial data`);
            if (status >= 500 && attempt < MAX_ATTEMPTS) {
              lastErr = err;
            } else {
              throw err;
            }
          } else {
            const roomsData = await roomsRes.json();
            const presetData = await presetRes.json();
            if (cancelled) return;
            let initialRooms: Room[] = roomsData.rooms;
            try {
              const parsed = JSON.parse(localStorage.getItem('seatcraft_rooms') || 'null');
              if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(isValidRoom)) {
                initialRooms = parsed;
              }
            } catch {
              localStorage.removeItem('seatcraft_rooms');
            }
            let initialStudents: Student[] = presetData.students;
            try {
              const savedStudents = JSON.parse(localStorage.getItem('seatcraft_students') || 'null');
              if (Array.isArray(savedStudents) && savedStudents.length > 0 && savedStudents.every((s) => s?.rollNo && s?.subject)) {
                initialStudents = savedStudents;
              }
            } catch {
              localStorage.removeItem('seatcraft_students');
            }
            setRooms(initialRooms);
            setStudents(initialStudents);
            if (initialRooms.length > 0) setActiveRoomId(initialRooms[0].id);
            addLog('INIT', `Loaded ${initialRooms.length} rooms and ${initialStudents.length} students`, 'ok');
            setInitializing(false);
            return;
          }
        } catch (err) {
          if (cancelled) return;
          lastErr = err;
          if (err instanceof Error && err.message.startsWith('HTTP 4')) break;
        }
        if (attempt < MAX_ATTEMPTS) {
          await new Promise<void>((resolve) => {
            retryTimer = window.setTimeout(resolve, RETRY_DELAY_MS);
          });
        }
      }
      if (cancelled) return;
      const msg = lastErr instanceof Error ? lastErr.message : 'Backend unreachable';
      showToast(`Could not load initial data: ${msg}`, 'err');
      addLog('ERROR', `Initial load failed: ${msg}`, 'err');
      setInitializing(false);
    }
    init();
    return () => {
      cancelled = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [showToast, addLog]);

  useEffect(() => {
    if (rooms.length > 0) safeSetStorage('seatcraft_rooms', JSON.stringify(rooms));
  }, [rooms]);

  useEffect(() => {
    if (students.length > 0) safeSetStorage('seatcraft_students', JSON.stringify(students));
  }, [students]);

  const rescorePlan = useCallback(
    async (
      nextAssignments: SeatAssignments,
      nextRooms: Room[] = rooms,
      nextStudents: Student[] = students,
      nextRules: RuleWeights = rules
    ): Promise<PenaltyReport | null> => {
      if (Object.keys(nextAssignments).length === 0 || nextRooms.length === 0) return null;
      try {
        const res = await fetch(`${API_BASE}/api/score`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rooms: nextRooms, assignments: nextAssignments, students: nextStudents, rules: nextRules }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
        setReport(data as PenaltyReport);
        return data as PenaltyReport;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to score plan';
        showToast(`Scoring error: ${msg}`, 'err');
        addLog('ERROR', `Scoring failed: ${msg}`, 'err');
        return null;
      }
    },
    [rooms, students, rules, showToast, addLog]
  );

  const handleUndo = useCallback(async () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setFuture((f) => [assignments, ...f]);
    setAssignments(prev);
    setSelectedKey(null);
    await rescorePlan(prev);
    addLog('UNDO', 'Reverted last seating change', 'info');
    showToast('Undid last change');
  }, [history, assignments, rescorePlan, showToast, addLog]);

  const handleRedo = useCallback(async () => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setHistory((h) => [...h, assignments]);
    setAssignments(next);
    setSelectedKey(null);
    await rescorePlan(next);
    addLog('REDO', 'Re-applied seating change', 'info');
    showToast('Redid change');
  }, [future, assignments, rescorePlan, showToast, addLog]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Escape') {
        setSelectedKey(null);
        setBellOpen(false);
        setConfirmDialog(null);
        setAddRoomOpen(false);
        setDupRoomOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  // Close notifications popover when clicking outside
  useEffect(() => {
    if (!bellOpen) return;
    const onDown = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [bellOpen]);

  async function runAutoAssign() {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/optimize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rooms, students, rules, maxIterations: prefs.maxIterations }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Optimizer failed (HTTP ${res.status})`);
      if (Object.keys(assignments).length > 0) {
        setHistory((h) => [...h.slice(-19), assignments]);
        setFuture([]);
      }
      setAssignments(data.assignments);
      setReport(data.report);
      setLastRuntimeMs(data.runtimeMs ?? null);
      setSelectedKey(null);
      setSubjectFilter('ALL');
      setPastPlanLabel('Sequential Baseline');
      if (data.report.breakdown.unseated > 0) {
        showToast(
          `Warning: ${data.report.breakdown.unseated} student(s) could not fit — add room capacity.`,
          'warn'
        );
        addLog('WARN', `Capacity overflow: ${data.report.breakdown.unseated} unseated student(s)`, 'warn');
      } else {
        showToast(
          `Auto-assigned in ${data.runtimeMs ?? '?'} ms · ${data.report.totalPenalty} pts`,
          data.report.totalPenalty === 0 ? 'ok' : 'warn'
        );
      }
      addLog(
        'OPTIMIZE',
        `Auto-assigned ${students.length} students in ${data.runtimeMs ?? '?'} ms (${data.report.totalPenalty} pts)`,
        data.report.totalPenalty === 0 ? 'ok' : 'warn'
      );

      const naive: SeatAssignments = {};
      let idx = 0;
      for (const room of rooms) {
        for (let r = 0; r < room.rows; r++) {
          for (let c = 0; c < room.cols; c++) {
            const t = getCellType(room, r, c);
            if (t !== 'broken' && t !== 'pillar' && idx < students.length) {
              naive[`${room.id}:${r}:${c}`] = students[idx++];
            }
          }
        }
      }
      const baseRes = await fetch(`${API_BASE}/api/score`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rooms, assignments: naive, students, rules }),
      });
      if (baseRes.ok) {
        setBaselineReport(await baseRes.json());
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach optimizer API';
      showToast(`Optimization failed: ${msg}`, 'err');
      addLog('ERROR', `Optimization failed: ${msg}`, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleSeatClick(key: string, cellType: CellType) {
    if (cellType === 'broken' || cellType === 'pillar') return;
    if (!selectedKey) {
      setSelectedKey(key);
      return;
    }
    if (selectedKey === key) {
      setSelectedKey(null);
      return;
    }
    setHistory((h) => [...h.slice(-19), assignments]);
    setFuture([]);
    const updated: SeatAssignments = { ...assignments };
    const s1 = updated[selectedKey];
    const s2 = updated[key];
    if (s1) updated[key] = s1;
    else delete updated[key];
    if (s2) updated[selectedKey] = s2;
    else delete updated[selectedKey];
    const prev = report?.totalPenalty ?? 0;
    setAssignments(updated);
    setSelectedKey(null);
    const nextRep = await rescorePlan(updated);
    if (nextRep) {
      const diff = nextRep.totalPenalty - prev;
      const msg = `Swapped ${s1?.rollNo ?? 'empty'} ↔ ${s2?.rollNo ?? 'empty'} (${diff <= 0 ? `${diff}` : `+${diff}`} pts)`;
      addLog('SWAP', msg, diff < 0 ? 'ok' : diff > 0 ? 'warn' : 'info');
      showToast(`Swapped ${s1?.rollNo ?? 'empty'} ↔ ${s2?.rollNo ?? 'empty'} · ${diff <= 0 ? `${diff}` : `+${diff}`} pts`);
    }
  }

  async function handleFixAffected(updatedRooms = rooms, updatedStudents = students, note?: string) {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/fix-affected`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rooms: updatedRooms, students: updatedStudents, assignments, rules }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setHistory((h) => [...h.slice(-19), assignments]);
      setFuture([]);
      setAssignments(data.assignments);
      setReport(data.report);
      if (data.report.breakdown.unseated > 0) {
        showToast(`Capacity warning: ${data.report.breakdown.unseated} student(s) unseated!`, 'warn');
        addLog('WARN', `${note ?? 'Re-seat'} left ${data.report.breakdown.unseated} unseated student(s)`, 'warn');
      } else {
        addLog('FIX', `${note ?? 'Re-seated affected'} in ${data.runtimeMs ?? '?'} ms (${data.report.totalPenalty} pts)`, data.report.totalPenalty === 0 ? 'ok' : 'warn');
        showToast(`${note ?? 'Re-seated'} in ${data.runtimeMs ?? '?'} ms · ${data.report.totalPenalty} pts`, data.report.totalPenalty === 0 ? 'ok' : 'warn');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach backend';
      showToast(`Re-seat failed: ${msg}`, 'err');
      addLog('ERROR', `Fix-affected failed: ${msg}`, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleEmergencyBreak() {
    const active = rooms.find((r) => r.id === activeRoomId);
    if (!active) return;
    const roomKeys = Object.keys(assignments).filter((k) => k.startsWith(`${active.id}:`));
    // Prefer breaking a normal occupied seat before falling back to an accessible seat
    const occupied =
      roomKeys.find((k) => {
        const [, rStr, cStr] = k.split(':');
        return getCellType(active, Number(rStr), Number(cStr)) === 'normal';
      }) ?? roomKeys[0];
    if (!occupied) {
      showToast('Run Auto-Assign first');
      return;
    }
    const [, rStr, cStr] = occupied.split(':');
    const r = Number(rStr);
    const c = Number(cStr);
    const roll = assignments[occupied]?.rollNo ?? 'student';
    const nextRooms = rooms.map((rm) =>
      rm.id === active.id
        ? { ...rm, cells: [...rm.cells.filter((x) => !(x.r === r && x.c === c)), { r, c, type: 'broken' as CellType }] }
        : rm
    );
    setRooms(nextRooms);
    await handleFixAffected(nextRooms, students, `R${r + 1}-C${c + 1} broken · ${roll} moved`);
  }

  async function handleAddLateStudent(e: FormEvent) {
    e.preventDefault();
    const rollNo = lateRoll.trim().toUpperCase();
    if (!rollNo) {
      const msg = 'Enter a roll number first (e.g. CS199).';
      setLateFormError(msg);
      showToast(msg, 'err');
      return;
    }
    if (!/^[A-Z0-9-]{2,20}$/.test(rollNo)) {
      const msg = 'Roll number must be 2–20 letters, numbers, or dashes.';
      setLateFormError(msg);
      showToast(msg, 'err');
      return;
    }
    if (students.some((s) => s.rollNo.toUpperCase() === rollNo)) {
      const msg = `${rollNo} is already in the roster.`;
      setLateFormError(msg);
      showToast(msg, 'err');
      addLog('WARN', `Duplicate late student rejected: ${rollNo}`, 'warn');
      return;
    }
    setLateFormError(null);
    const effectiveSubj = availableSubjects.includes(lateSubj) ? lateSubj : availableSubjects[0];
    const newStudent: Student = {
      rollNo,
      name: `Late Entry (${rollNo})`,
      subject: effectiveSubj,
      needsAccessible: lateAcc,
    };
    const nextStudents = [...students, newStudent];
    setStudents(nextStudents);
    setLateRoll('');
    setLateAcc(false);
    if (Object.keys(assignments).length > 0) {
      await handleFixAffected(rooms, nextStudents, `Added & seated ${rollNo}`);
    } else {
      addLog('ROSTER', `Added late student ${rollNo} (${lateSubj})`, 'info');
      showToast(`Added ${rollNo} to roster`, 'ok');
    }
  }

  useEffect(() => {
    const rm = rooms.find((r) => r.id === activeRoomId);
    if (rm) {
      setEditRows(rm.rows);
      setEditCols(rm.cols);
      setResizeError(null);
    }
    // Sync inputs only when switching rooms so painting cells doesn't wipe unsaved values
  }, [activeRoomId]);

  function handleResizeActiveRoom() {
    const rm = rooms.find((r) => r.id === activeRoomId);
    if (!rm) return;
    if (!Number.isInteger(editRows) || editRows < 2 || editRows > 15) {
      setResizeError('Rows must be 2–15.');
      return;
    }
    if (!Number.isInteger(editCols) || editCols < 2 || editCols > 16) {
      setResizeError('Cols must be 2–16.');
      return;
    }
    setResizeError(null);
    const nextRooms = rooms.map((x) =>
      x.id === rm.id
        ? {
            ...x,
            rows: editRows,
            cols: editCols,
            cells: x.cells.filter((cell) => cell.r < editRows && cell.c < editCols),
          }
        : x
    );
    const nextAssignments: SeatAssignments = {};
    let displaced = 0;
    for (const [k, s] of Object.entries(assignments)) {
      const [id, rStr, cStr] = k.split(':');
      if (id === rm.id && (Number(rStr) >= editRows || Number(cStr) >= editCols)) {
        displaced++;
      } else {
        nextAssignments[k] = s;
      }
    }
    setRooms(nextRooms);
    setAssignments(nextAssignments);
    if (displaced > 0) {
      showToast(`Resized to ${editRows}×${editCols} — ${displaced} student(s) unseated.`, 'warn');
      addLog('ROOM', `Resized "${rm.name}" to ${editRows}×${editCols} (${displaced} unseated)`, 'warn');
    } else {
      showToast(`Resized ${rm.name} to ${editRows}×${editCols}`, 'ok');
      addLog('ROOM', `Resized "${rm.name}" to ${editRows}×${editCols}`, 'info');
    }
    if (Object.keys(nextAssignments).length > 0) {
      void rescorePlan(nextAssignments, nextRooms, students, rules);
    }
  }

  function applyEditorCell(r: number, c: number) {
    const cycle: CellType[] = ['normal', 'broken', 'pillar', 'accessible'];
    setRooms((prev) =>
      prev.map((rm) => {
        if (rm.id !== activeRoomId) return rm;
        const curr = getCellType(rm, r, c);
        const next = paintTool === 'cycle' ? cycle[(cycle.indexOf(curr) + 1) % cycle.length] : paintTool;
        const filtered = rm.cells.filter((x) => !(x.r === r && x.c === c));
        if (next !== 'normal') filtered.push({ r, c, type: next });
        return { ...rm, cells: filtered };
      })
    );
  }

  function handleCreateRoom(e: FormEvent) {
    e.preventDefault();
    const name = newRoomName.trim();
    if (!name) {
      const msg = 'Room name is required (e.g. Hall 305 — Block C).';
      setRoomFormError(msg);
      showToast(msg, 'err');
      addLog('WARN', 'Room creation blocked: missing room name', 'warn');
      return;
    }
    if (name.length < 2) {
      const msg = 'Room name must be at least 2 characters.';
      setRoomFormError(msg);
      showToast(msg, 'err');
      return;
    }
    if (rooms.some((r) => r.name.trim().toLowerCase() === name.toLowerCase())) {
      const msg = `A room named "${name}" already exists.`;
      setRoomFormError(msg);
      showToast(msg, 'err');
      return;
    }
    if (!Number.isFinite(newRoomFloor) || newRoomFloor < 0 || newRoomFloor > 20) {
      const msg = 'Floor must be between 0 and 20.';
      setRoomFormError(msg);
      showToast(msg, 'err');
      return;
    }
    if (!Number.isFinite(newRoomRows) || newRoomRows < 2 || newRoomRows > 15) {
      const msg = 'Rows must be between 2 and 15.';
      setRoomFormError(msg);
      showToast(msg, 'err');
      return;
    }
    if (!Number.isFinite(newRoomCols) || newRoomCols < 2 || newRoomCols > 16) {
      const msg = 'Columns must be between 2 and 16.';
      setRoomFormError(msg);
      showToast(msg, 'err');
      return;
    }

    setRoomFormError(null);
    const id = `room-${Date.now()}`;
    const room: Room = {
      id,
      name,
      floor: Math.floor(newRoomFloor),
      rows: Math.floor(newRoomRows),
      cols: Math.floor(newRoomCols),
      cells: [{ r: 0, c: 0, type: 'accessible' }],
    };
    setRooms((prev) => [...prev, room]);
    setActiveRoomId(id);
    setNewRoomName('');
    setAddRoomOpen(false);
    addLog('ROOM', `Created "${name}" (${room.rows}×${room.cols}, Floor ${room.floor})`, 'ok');
    showToast(`Created ${name}`, 'ok');
  }

  function openDuplicateRoom(id: string) {
    const src = rooms.find((r) => r.id === id);
    if (!src) return;
    const base = src.name.replace(/\s*\(Copy(?: \d+)?\)$/i, '').trim();
    const existing = new Set(rooms.map((r) => r.name.toLowerCase()));
    let n = 1;
    let suggested = `${base} (Copy)`;
    while (existing.has(suggested.toLowerCase())) {
      n++;
      suggested = `${base} (Copy ${n})`;
    }
    setDupRoomName(suggested);
    setDupRoomFloor(src.floor);
    setDupRoomError(null);
    setDupRoomOpen(true);
  }

  function handleConfirmDuplicateRoom(e: FormEvent) {
    e.preventDefault();
    const src = rooms.find((r) => r.id === activeRoomId);
    if (!src) return;
    const name = dupRoomName.trim();
    if (!name) {
      setDupRoomError('Room name is required.');
      return;
    }
    if (rooms.some((r) => r.name.trim().toLowerCase() === name.toLowerCase())) {
      setDupRoomError(`A room named "${name}" already exists.`);
      return;
    }
    if (!Number.isFinite(dupRoomFloor) || dupRoomFloor < 0 || dupRoomFloor > 20) {
      setDupRoomError('Floor must be between 0 and 20.');
      return;
    }
    const copy: Room = {
      ...src,
      id: `room-${Date.now()}`,
      name,
      floor: Math.floor(dupRoomFloor),
      cells: src.cells.map((c) => ({ ...c })),
    };
    setRooms((prev) => [...prev, copy]);
    setActiveRoomId(copy.id);
    setDupRoomOpen(false);
    setDupRoomError(null);
    addLog('ROOM', `Duplicated "${src.name}" → "${name}"`, 'ok');
    showToast(`Duplicated as ${name}`, 'ok');
  }

  function handleDeleteRoom(id: string) {
    if (rooms.length <= 1) {
      showToast('Cannot delete the last remaining room.', 'err');
      return;
    }
    const target = rooms.find((r) => r.id === id);
    if (!target) return;
    const assignedInRoom = Object.keys(assignments).filter((k) => k.startsWith(`${id}:`)).length;

    setConfirmDialog({
      title: `Delete "${target.name}"?`,
      message:
        assignedInRoom > 0
          ? `Warning: ${assignedInRoom} student(s) are currently seated in this room. Deleting it removes their assignments and requires re-running Auto-Assign.`
          : 'This room layout will be permanently removed from your session.',
      tone: 'danger',
      confirmLabel: 'Delete Room',
      onConfirm: () => {
        const nextRooms = rooms.filter((r) => r.id !== id);
        const nextAssignments: SeatAssignments = {};
        for (const [k, v] of Object.entries(assignments)) {
          if (!k.startsWith(`${id}:`)) nextAssignments[k] = v;
        }
        setRooms(nextRooms);
        setAssignments(nextAssignments);
        if (activeRoomId === id) setActiveRoomId(nextRooms[0].id);
        setConfirmDialog(null);
        addLog('ROOM', `Deleted room "${target.name}" (${assignedInRoom} seated affected)`, 'warn');
        showToast(`Deleted ${target.name}`, 'warn');
        if (Object.keys(nextAssignments).length > 0) {
          void rescorePlan(nextAssignments, nextRooms, students, rules);
        } else {
          setReport(null);
        }
      },
    });
  }

  async function doReloadPreset() {
    try {
      const res = await fetch(`${API_BASE}/api/rosters/preset`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setStudents(data.students);
      setAssignments({});
      setReport(null);
      setBaselineReport(null);
      addLog('ROSTER', `Reloaded ${data.students.length}-student preset roster`, 'info');
      showToast(`Reloaded ${data.students.length} students`, 'ok');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      showToast(`Failed to reload preset: ${msg}`, 'err');
      addLog('ERROR', `Preset reload failed: ${msg}`, 'err');
    }
  }

  function reloadPreset() {
    if (Object.keys(assignments).length > 0) {
      setConfirmDialog({
        title: 'Replace Roster & Clear Seating Plan?',
        message: `You currently have ${Object.keys(assignments).length} assigned students. Reloading the 115-student preset will clear your current seating plan.`,
        tone: 'warn',
        confirmLabel: 'Reload Preset',
        onConfirm: () => {
          setConfirmDialog(null);
          void doReloadPreset();
        },
      });
      return;
    }
    void doReloadPreset();
  }

  async function handleCsvUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      showToast('Invalid file type. Please upload a .csv file.', 'err');
      addLog('ERROR', `Rejected non-CSV roster upload: ${file.name}`, 'err');
      return;
    }
    try {
      const csvText = await file.text();
      if (!csvText.trim()) {
        showToast('CSV file is empty.', 'err');
        return;
      }
      const res = await fetch(`${API_BASE}/api/rosters/parse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csvText }),
      });
      const data = await res.json();
      if (!res.ok || !data.students?.length) {
        throw new Error(data.error ?? 'No valid rows found. Expected: rollNo,name,subject,needsAccessible');
      }

      const applyImport = () => {
        setStudents(data.students);
        setAssignments({});
        setReport(null);
        setBaselineReport(null);
        setConfirmDialog(null);
        addLog('ROSTER', `Imported ${data.students.length} students from "${file.name}"`, 'ok');
        if (data.students.length > totalUsable) {
          const shortBy = data.students.length - totalUsable;
          addLog('WARN', `Space needed: ${data.students.length} students vs ${totalUsable} usable seats (short by ${shortBy})`, 'warn');
          showToast(`Imported ${data.students.length} students — need ${shortBy} more seat(s)!`, 'warn');
        } else {
          showToast(`Imported ${data.students.length} students`, 'ok');
        }
      };

      if (Object.keys(assignments).length > 0) {
        setConfirmDialog({
          title: `Import "${file.name}"?`,
          message: `This will replace the current roster (${students.length} students) and clear your active seating plan (${Object.keys(assignments).length} assigned).`,
          tone: 'warn',
          confirmLabel: `Import ${data.students.length} Students`,
          onConfirm: applyImport,
        });
      } else {
        applyImport();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse CSV';
      showToast(`CSV import failed: ${msg}`, 'err');
      addLog('ERROR', `CSV import failed ("${file.name}"): ${msg}`, 'err');
    }
  }

  function downloadFile(content: string, filename: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filename}`);
  }

  function exportPlanCsv() {
    const rows = ['roomId,roomName,row,col,rollNo,name,subject,needsAccessible,paperSet'];
    for (const [key, s] of Object.entries(assignments)) {
      const [roomId, r, c] = key.split(':');
      const rmName = rooms.find((x) => x.id === roomId)?.name ?? roomId;
      rows.push(
        [roomId, rmName, Number(r) + 1, Number(c) + 1, s.rollNo, s.name, s.subject, s.needsAccessible, s.paperSet ?? 'Set A']
          .map(csvCell)
          .join(',')
      );
    }
    downloadFile(rows.join('\n'), 'seatcraft_plan.csv', 'text/csv');
  }

  async function updateRuleWeight(key: keyof RuleWeights, value: number) {
    const nextRules = { ...rules, [key]: value };
    setRules(nextRules);
    addLog('RULE', `Updated ${key} weight to ${value}`, 'info');
    if (Object.keys(assignments).length > 0) await rescorePlan(assignments, rooms, students, nextRules);
  }

  async function handlePastPlanUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      showToast('Invalid file type. Please upload a .csv past plan file.', 'err');
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        showToast('Uploaded past plan CSV is empty.', 'err');
        return;
      }
      const parsed = parsePlanCsv(text);
      if (parsed.error) throw new Error(parsed.error);
      const validRoomIds = new Set(rooms.map((r) => r.id));
      const unknownIds = Array.from(
        new Set(Object.keys(parsed.assignments).map((k) => k.split(':')[0]).filter((id) => !validRoomIds.has(id)))
      );
      if (unknownIds.length > 0) {
        throw new Error(
          `Unknown roomId(s): ${unknownIds.join(', ')}. Valid IDs: ${Array.from(validRoomIds).join(', ')}`
        );
      }
      const res = await fetch(`${API_BASE}/api/score`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rooms, assignments: parsed.assignments, students: parsed.students, rules }),
      });
      const scored = await res.json();
      if (!res.ok) throw new Error(scored.error ?? `HTTP ${res.status}`);
      setBaselineReport(scored as PenaltyReport);
      setPastPlanLabel(file.name);
      addLog('COMPARE', `Scored past plan "${file.name}" (${scored.totalPenalty} pts)`, scored.totalPenalty === 0 ? 'ok' : 'warn');
      showToast(`Scored ${file.name}: ${scored.totalPenalty} pts`, 'ok');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to score past plan CSV';
      showToast(`Past plan error: ${msg}`, 'err');
      addLog('ERROR', `Past plan upload failed: ${msg}`, 'err');
    }
  }

  function downloadSamplePastPlan() {
    const lines = ['roomId,row,col,rollNo,name,subject,needsAccessible'];
    let idx = 0;
    for (const room of rooms) {
      for (let r = 0; r < room.rows; r++) {
        for (let c = 0; c < room.cols; c++) {
          const t = getCellType(room, r, c);
          if (t !== 'broken' && t !== 'pillar' && idx < students.length) {
            const s = students[idx++];
            lines.push([room.id, r + 1, c + 1, s.rollNo, s.name, s.subject, s.needsAccessible].map(csvCell).join(','));
          }
        }
      }
    }
    downloadFile(lines.join('\n'), 'sample_past_plan.csv', 'text/csv');
  }

  function handlePrintAllRooms() {
    setScreen('planner');
    setPrintAllMode(true);
    setTimeout(() => {
      window.print();
      setTimeout(() => setPrintAllMode(false), 400);
    }, 80);
  }

  function resetAllData() {
    setConfirmDialog({
      title: 'Reset Everything to Defaults?',
      message: 'This will permanently erase all custom rooms, edited layouts, rule weights, active seating assignments, and session logs.',
      tone: 'danger',
      confirmLabel: 'Reset All Data',
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          safeRemoveStorage(STORAGE_KEY);
          safeRemoveStorage('seatcraft_rooms');
          safeRemoveStorage('seatcraft_students');
          setRules(DEFAULT_RULES);
          setPrefs(DEFAULT_PREFS);
          setExamMeta(DEFAULT_EXAM_META);
          const [roomsRes, presetRes] = await Promise.all([
            fetch(`${API_BASE}/api/rooms`),
            fetch(`${API_BASE}/api/rosters/preset`),
          ]);
          const roomsData = await roomsRes.json();
          const presetData = await presetRes.json();
          setRooms(roomsData.rooms);
          setStudents(presetData.students);
          setActiveRoomId(roomsData.rooms[0]?.id ?? '');
          setAssignments({});
          setReport(null);
          setBaselineReport(null);
          setHistory([]);
          setFuture([]);
          setLogs([]);
          showToast('All data reset to defaults.', 'warn');
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Backend unreachable';
          showToast(`Reset failed: ${msg}`, 'err');
        }
      },
    });
  }

  const activeRoom = rooms.find((r) => r.id === activeRoomId);
  const activeStats = activeRoom ? getRoomStats(activeRoom, assignments) : null;
  const totalUsable = useMemo(() => rooms.reduce((sum, rm) => sum + getRoomStats(rm, assignments).usable, 0), [rooms, assignments]);
  const totalAssigned = Object.keys(assignments).length;
  const totalAccReq = useMemo(() => students.filter((s) => s.needsAccessible).length, [students]);
  const accPlaced = report ? Math.max(0, totalAccReq - report.breakdown.accessibilityMismatch) : 0;
  const conflictSet = useMemo(() => new Set(report?.conflictSeatKeys ?? []), [report]);
  const conflictCount = report?.conflicts.length ?? 0;
  const capacityShortfall = Math.max(0, students.length - totalUsable);
  const capacityAlertMsg =
    capacityShortfall > 0
      ? `Space needed: ${students.length} students loaded, only ${totalUsable} usable seats (short by ${capacityShortfall}).`
      : null;
  const totalAlertCount = conflictCount + (capacityAlertMsg ? 1 : 0);

  function toggleStudentAccessible(rollNo: string) {
    const nextStudents = students.map((s) =>
      s.rollNo === rollNo ? { ...s, needsAccessible: !s.needsAccessible } : s
    );
    const nextAssignments: SeatAssignments = { ...assignments };
    for (const [k, s] of Object.entries(nextAssignments)) {
      if (s.rollNo === rollNo) nextAssignments[k] = { ...s, needsAccessible: !s.needsAccessible };
    }
    setStudents(nextStudents);
    setAssignments(nextAssignments);
    const updated = nextStudents.find((s) => s.rollNo === rollNo);
    addLog('ROSTER', `${rollNo} accessibility set to ${updated?.needsAccessible ? 'Required [A]' : 'Standard'}`, 'info');
    if (Object.keys(nextAssignments).length > 0) void rescorePlan(nextAssignments, rooms, nextStudents, rules);
  }

  function removeStudent(rollNo: string) {
    const nextStudents = students.filter((s) => s.rollNo !== rollNo);
    const nextAssignments: SeatAssignments = {};
    for (const [k, s] of Object.entries(assignments)) {
      if (s.rollNo !== rollNo) nextAssignments[k] = s;
    }
    setStudents(nextStudents);
    setAssignments(nextAssignments);
    if (nextStudents.length === 0) safeRemoveStorage('seatcraft_students');
    addLog('ROSTER', `Removed student ${rollNo}`, 'warn');
    showToast(`Removed ${rollNo}`, 'warn');
    if (Object.keys(nextAssignments).length > 0) void rescorePlan(nextAssignments, rooms, nextStudents, rules);
    else setReport(null);
  }

  function clearRoster() {
    if (students.length === 0) return;
    setConfirmDialog({
      title: 'Clear Entire Roster?',
      message: `This will remove all ${students.length} student(s) and clear your active seating plan (${Object.keys(assignments).length} assigned).`,
      tone: 'danger',
      confirmLabel: 'Clear Roster',
      onConfirm: () => {
        setStudents([]);
        setAssignments({});
        setReport(null);
        setBaselineReport(null);
        setConfirmDialog(null);
        safeRemoveStorage('seatcraft_students');
        addLog('ROSTER', 'Cleared entire roster', 'warn');
        showToast('Roster cleared.', 'warn');
      },
    });
  }

  const subjectCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of students) {
      counts.set(s.subject, (counts.get(s.subject) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [students]);
  const availableSubjects = useMemo(
    () => (subjectCounts.length > 0 ? subjectCounts.map(([subj]) => subj) : ['CS', 'EC', 'ME']),
    [subjectCounts]
  );

  const query = lookup.trim().toLowerCase();
  const lookupHits = useMemo(() => {
    if (!query) return [];
    return Object.entries(assignments)
      .filter(([, s]) => s.rollNo.toLowerCase().includes(query) || s.name.toLowerCase().includes(query))
      .map(([key, s]) => {
        const [roomId, r, c] = key.split(':');
        const rm = rooms.find((x) => x.id === roomId);
        return { key, roomId, roomName: rm?.name.split('—')[0].trim() ?? roomId, row: Number(r) + 1, col: Number(c) + 1, student: s };
      })
      .slice(0, 6);
  }, [query, assignments, rooms]);

  const reductionPct =
    baselineReport && report && baselineReport.totalPenalty > 0
      ? Math.round(((baselineReport.totalPenalty - report.totalPenalty) / baselineReport.totalPenalty) * 100)
      : null;

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => s.rollNo.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.subject.toLowerCase().includes(q));
  }, [students, rosterSearch]);

  const roomFillPct = activeStats && activeStats.usable > 0 ? Math.round((activeStats.assigned / activeStats.usable) * 100) : 0;

  // Live zero-latency swap delta preview when hovering a target seat
  const swapPreview = useMemo(() => {
    if (!selectedKey || !hoveredKey || selectedKey === hoveredKey || !report) return null;
    const [hr, hrR, hrC] = hoveredKey.split(':');
    const rm = rooms.find((x) => x.id === hr);
    if (!rm) return null;
    const t = getCellType(rm, Number(hrR), Number(hrC));
    if (t === 'broken' || t === 'pillar') return null;

    const temp: SeatAssignments = { ...assignments };
    const s1 = temp[selectedKey];
    const s2 = temp[hoveredKey];
    if (s1) temp[hoveredKey] = s1;
    else delete temp[hoveredKey];
    if (s2) temp[selectedKey] = s2;
    else delete temp[selectedKey];

    const previewScore = scorePlan(rooms, temp, students, rules).totalPenalty;
    const delta = previewScore - report.totalPenalty;
    return {
      s1Roll: s1?.rollNo ?? 'Empty',
      s2Roll: s2?.rollNo ?? 'Empty',
      previewScore,
      delta,
    };
  }, [selectedKey, hoveredKey, assignments, rooms, students, rules, report]);

  const filteredAlerts = useMemo(() => {
    const all = report?.conflicts ?? [];
    if (alertFilter === 'ALL') return all;
    return all.filter((c) => c.type === alertFilter);
  }, [report, alertFilter]);

  function navTo(next: TabScreen) {
    setScreen(next);
    setRailCollapsed(true);
  }

  if (initializing) {
    return (
      <div className="loading-screen">
        <IcoBrand />
        <div className="loading-ring" />
        <div style={{ fontSize: 15, fontWeight: 600 }}>Loading SeatCraft...</div>
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>{initStatus}</div>
      </div>
    );
  }

  return (
    <div className={`app-shell ${printAllMode ? 'print-all-mode' : ''}`}>
      {/* Collapsible Hover Left Sidebar Rail */}
      <aside
        className={`rail ${railCollapsed ? 'rail-force-closed' : ''}`}
        aria-label="Primary sidebar"
        onMouseLeave={() => setRailCollapsed(false)}
      >
        <div className="rail-top">
          <div className="rail-brand-row" onClick={() => navTo('planner')} title="SeatCraft">
            <div className="brand-plus">
              <IcoBrand />
            </div>
            <span className="rail-brand-text">SeatCraft</span>
          </div>
        </div>

        <nav className="rail-mid">
          <button className={`rail-btn ${screen === 'planner' ? 'active' : ''}`} onClick={() => navTo('planner')} title="Seating Dashboard">
            <span className="rail-icon"><IcoGrid /></span>
            <span className="rail-label">Planner</span>
          </button>
          <button className={`rail-btn ${screen === 'editor' ? 'active' : ''}`} onClick={() => navTo('editor')} title="Room Editor">
            <span className="rail-icon"><IcoMap /></span>
            <span className="rail-label">Room Editor</span>
          </button>
          <button className={`rail-btn ${screen === 'rosters' ? 'active' : ''}`} onClick={() => navTo('rosters')} title="Rosters">
            <span className="rail-icon"><IcoUsers /></span>
            <span className="rail-label">Rosters</span>
          </button>
          <button className={`rail-btn ${screen === 'compare' ? 'active' : ''}`} onClick={() => navTo('compare')} title="Compare Plans">
            <span className="rail-icon"><IcoChart /></span>
            <span className="rail-label">Compare</span>
          </button>
          <button className={`rail-btn ${screen === 'alerts' ? 'active' : ''}`} onClick={() => navTo('alerts')} title="Alerts & Activity Log">
            <span className="rail-icon"><IcoBell /></span>
            <span className="rail-label">Alerts &amp; Logs</span>
            {totalAlertCount > 0 && <span className="rail-count">{totalAlertCount}</span>}
          </button>
          <button className="rail-btn" onClick={() => { setRailCollapsed(true); window.print(); }} title="Print Active Room">
            <span className="rail-icon"><IcoPrint /></span>
            <span className="rail-label">Print Chart</span>
          </button>
        </nav>

        <div className="rail-bottom">
          <button
            className="rail-btn"
            onClick={() => {
              setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
              setRailCollapsed(true);
            }}
            title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          >
            <span className="rail-icon">{theme === 'dark' ? <IcoSun /> : <IcoMoon />}</span>
            <span className="rail-label">{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
          </button>
          <button className={`rail-btn ${screen === 'settings' ? 'active' : ''}`} onClick={() => navTo('settings')} title="Settings">
            <span className="rail-icon"><IcoGear /></span>
            <span className="rail-label">Settings</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-col">
        {/* Top Telemetry Pill Bar */}
        <header className="topbar">
          <div className="telemetry-row">
            <div className="tel-pill">Seats <strong>{totalAssigned}/{totalUsable}</strong></div>
            <div className="tel-pill">Rooms <strong>{rooms.length}</strong></div>
            <div className="tel-pill">Access <strong>{report ? `${accPlaced}/${totalAccReq}` : `${totalAccReq}`}</strong></div>
            <div className={`tel-pill ${report ? (report.totalPenalty === 0 ? 'ok' : 'warn') : ''}`}>
              Penalty <strong>{report ? `${report.totalPenalty}` : '—'}</strong>
            </div>
            <div className="tel-pill">Speed <strong>{lastRuntimeMs !== null ? `${lastRuntimeMs}ms` : '—'}</strong></div>
          </div>

          <div className="topbar-right">
            <div style={{ position: 'relative' }}>
              <div className="search-pill">
                <IcoSearch />
                <input
                  ref={searchRef}
                  placeholder="Search roll no, name..."
                  value={lookup}
                  onChange={(e) => {
                    setLookup(e.target.value);
                    if (screen !== 'planner') setScreen('planner');
                  }}
                />
                <span className="kbd">⌘K</span>
              </div>
              {lookupHits.length > 0 && (
                <div className="lookup-dropdown">
                  {lookupHits.map((hit) => (
                    <div
                      key={hit.key}
                      className="lookup-item"
                      onClick={() => {
                        setActiveRoomId(hit.roomId);
                        setScreen('planner');
                      }}
                    >
                      <strong className="mono">{hit.student.rollNo}</strong>
                      <span style={{ color: 'var(--muted)' }}>{hit.roomName} · R{hit.row}-C{hit.col}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div ref={bellRef} style={{ position: 'relative' }}>
              <button className="bell-btn" onClick={() => setBellOpen((o) => !o)} title="Alerts">
                <IcoBell />
                {totalAlertCount > 0 && <span className="bell-badge">{totalAlertCount}</span>}
              </button>
              {bellOpen && (
                <div className="lookup-dropdown">
                  <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)', padding: '4px 8px' }}>
                    ALERTS ({totalAlertCount})
                  </div>
                  {capacityAlertMsg && (
                    <div
                      className="lookup-item"
                      style={{ color: 'var(--amber)' }}
                      onClick={() => {
                        setBellOpen(false);
                        setScreen('editor');
                      }}
                    >
                      <span>⚠ {capacityAlertMsg}</span>
                    </div>
                  )}
                  {totalAlertCount === 0 ? (
                    <div className="lookup-item" style={{ color: 'var(--mint)' }}>No active alerts</div>
                  ) : (
                    report?.conflicts.slice(0, 5).map((c, i) => (
                      <div key={i} className="lookup-item" style={{ color: 'var(--coral)' }}>{c.message}</div>
                    ))
                  )}
                  <div
                    className="lookup-item"
                    style={{ borderTop: '1px solid var(--border)', marginTop: 4, color: 'var(--ink)', fontWeight: 600, justifyContent: 'center' }}
                    onClick={() => {
                      setBellOpen(false);
                      setScreen('alerts');
                    }}
                  >
                    Open Alerts &amp; Logs →
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Body */}
        <main className="content">
          {/* ============ PLANNER ============ */}
          {screen === 'planner' && (
            <>
              <div className="page-header">
                <div>
                  <h1 className="page-title">Seating Dashboard</h1>
                  <div className="page-sub">
                    {examMeta.date} · {activeRoom?.name ?? 'Loading...'} · Real-time overview
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {!cardOpen && (
                    <button className="btn" onClick={() => setCardOpen(true)}>Show Inspector</button>
                  )}
                  <button className="btn" onClick={handlePrintAllRooms} disabled={totalAssigned === 0}>
                    Print All
                  </button>
                  <button className="btn" onClick={exportPlanCsv} disabled={totalAssigned === 0}>
                    Export CSV
                  </button>
                  <button className="btn btn-mint" onClick={runAutoAssign} disabled={busy || !rooms.length || !students.length}>
                    {busy ? 'Optimizing...' : `Auto-Assign (${students.length})`}
                  </button>
                </div>
              </div>

              {students.length > totalUsable && (
                <div className="field-warn">
                  ⚠ <strong>Space needed:</strong> {students.length} students loaded, only {totalUsable} usable seats across {rooms.length} room(s) (short by <strong>{students.length - totalUsable}</strong> seats). Add classrooms or expand room size in Room Editor.
                </div>
              )}

              <div className="controls-row">
                <div className="pill-bar-group">
                  <div className="pill-bar">
                    <button className={`filter-pill ${subjectFilter === 'ALL' ? 'active' : ''}`} onClick={() => setSubjectFilter('ALL')}>
                      All <span className="pill-count">{students.length}</span>
                    </button>
                    {subjectCounts.map(([subj, count]) => (
                      <button
                        key={subj}
                        className={`filter-pill ${subjectFilter === subj ? 'active' : ''}`}
                        onClick={() => setSubjectFilter(subj)}
                      >
                        {subj} <span className="pill-count">{count}</span>
                      </button>
                    ))}
                    <button className={`filter-pill ${subjectFilter === 'CONFLICT' ? 'active' : ''}`} onClick={() => setSubjectFilter('CONFLICT')}>
                      Conflicts <span className="pill-count">{conflictCount}</span>
                    </button>
                  </div>

                  <div className="pill-bar">
                    {rooms.map((rm) => (
                      <button
                        key={rm.id}
                        className={`filter-pill ${rm.id === activeRoomId ? 'active' : ''}`}
                        onClick={() => setActiveRoomId(rm.id)}
                      >
                        {rm.name.split('—')[0].trim()}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="toggle-group">
                  <label className="toggle-label">
                    Show names
                    <span className="switch">
                      <input
                        type="checkbox"
                        checked={prefs.showNames}
                        onChange={(e) => setPrefs((p) => ({ ...p, showNames: e.target.checked }))}
                      />
                      <span className="switch-track" />
                    </span>
                  </label>
                  <label className="toggle-label">
                    Show alerts
                    <span className="switch">
                      <input
                        type="checkbox"
                        checked={prefs.showConflicts}
                        onChange={(e) => setPrefs((p) => ({ ...p, showConflicts: e.target.checked }))}
                      />
                      <span className="switch-track" />
                    </span>
                  </label>
                </div>
              </div>

              <div className={`canvas-stage ${cardOpen ? '' : 'collapsed'}`}>
                {/* Floating Inspector Card */}
                {cardOpen && (
                  <aside className="float-card">
                    <div className="fc-header">
                      <div>
                        <div className="fc-title-row">
                          <span className="fc-title mono">{activeRoom?.name.split('—')[0].trim() ?? 'ROOM'}</span>
                          <span className={`status-chip ${report ? (report.totalPenalty === 0 ? '' : 'warn') : 'idle'}`}>
                            {report ? (report.totalPenalty === 0 ? 'Active' : 'Issues') : 'Ready'}
                          </span>
                        </div>
                        <div className="fc-sub">
                          Floor {activeRoom?.floor ?? 0} · {activeRoom?.rows ?? 0}×{activeRoom?.cols ?? 0} · {activeStats?.usable ?? 0} usable
                        </div>
                      </div>
                      <button className="close-x" onClick={() => setCardOpen(false)} title="Collapse panel">×</button>
                    </div>

                    <div className="route-progress">
                      <div className="route-meta">
                        <span>Room Fill Progress</span>
                        <strong className="mono">{activeStats?.assigned ?? 0}/{activeStats?.usable ?? 0} · {roomFillPct}%</strong>
                      </div>
                      <div className="amber-bar">
                        <div className="amber-bar-fill" style={{ width: `${roomFillPct}%` }} />
                      </div>
                    </div>

                    <div className="gauges-row">
                      <PenaltyGauge score={report ? report.totalPenalty : null} />
                      <OccupancyGauge assigned={totalAssigned} usable={totalUsable} />
                    </div>

                    {report ? (
                      <div className={`alert-strip ${report.totalPenalty === 0 ? 'ok' : 'err'}`}>
                        <span>
                          {report.totalPenalty === 0
                            ? 'All seating rules satisfied — 0 conflicts'
                            : `${report.conflicts[0]?.message ?? `${conflictCount} active conflict(s)`}`}
                        </span>
                      </div>
                    ) : (
                      <div className="alert-strip">
                        <span>Click Auto-Assign to seat {students.length} students</span>
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <button className="btn btn-danger btn-sm" onClick={handleEmergencyBreak} disabled={busy}>
                        Break Bench
                      </button>
                      <button className="btn btn-sm" onClick={() => setScreen('editor')}>
                        Edit Layout
                      </button>
                    </div>

                    <form onSubmit={handleAddLateStudent} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 68px', gap: 6 }}>
                        <input
                          className={`input mono ${lateFormError ? 'has-error' : ''}`}
                          placeholder="Late roll (CS199)"
                          value={lateRoll}
                          onChange={(e) => {
                            setLateRoll(e.target.value);
                            if (lateFormError) setLateFormError(null);
                          }}
                        />
                        <select className="select" value={availableSubjects.includes(lateSubj) ? lateSubj : availableSubjects[0]} onChange={(e) => setLateSubj(e.target.value)}>
                          {availableSubjects.map((subj) => (
                            <option key={subj} value={subj}>{subj}</option>
                          ))}
                        </select>
                      </div>
                      {lateFormError && <div className="field-error">{lateFormError}</div>}
                      {totalAssigned >= totalUsable && totalUsable > 0 && (
                        <div className="field-warn">Warning: Rooms are at full capacity — new students will enter the unseated queue.</div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                          <input type="checkbox" checked={lateAcc} onChange={(e) => setLateAcc(e.target.checked)} />
                          Accessible [A]
                        </label>
                        <button type="submit" className="btn btn-lime btn-sm" disabled={busy}>+ Seat</button>
                      </div>
                    </form>
                  </aside>
                )}

                {/* Floorplan Grid Area */}
                <div className="grid-stage-area">
                  {activeRoom && activeStats && (
                    <div className="print-header">
                      <div>
                        <strong>{examMeta.title}</strong> — {activeRoom.name} ({examMeta.date}, {examMeta.session})
                      </div>
                      <div className="mono">
                        {activeStats.assigned}/{activeStats.usable} · Penalty: {report?.totalPenalty ?? 0} pts
                      </div>
                    </div>
                  )}

                  <div className="stage-top-bar">
                    <div className="room-compass">
                      <span className="compass-dot" />
                      Front · Invigilator Desk &amp; Board
                    </div>
                    {selectedKey && (
                      <div className={`swap-preview-pill ${swapPreview ? (swapPreview.delta < 0 ? 'better' : swapPreview.delta > 0 ? 'worse' : '') : ''}`}>
                        {swapPreview
                          ? `Swap ${swapPreview.s1Roll} ↔ ${swapPreview.s2Roll} · ${swapPreview.delta <= 0 ? `${swapPreview.delta}` : `+${swapPreview.delta}`} pts ${swapPreview.delta < 0 ? '(Better)' : swapPreview.delta > 0 ? '(Worse)' : '(Same)'}`
                          : `Swapping ${assignments[selectedKey]?.rollNo ?? 'empty'} — hover a target seat`}
                      </div>
                    )}
                  </div>

                  <div className="grid-scroll">
                    {activeRoom && (
                      <div
                        className="bench-grid"
                        style={{
                          gridTemplateColumns: `repeat(${activeRoom.cols}, minmax(68px, 1fr))`,
                          transform: `scale(${zoom})`,
                        }}
                      >
                        {Array.from({ length: activeRoom.rows * activeRoom.cols }).map((_, idx) => {
                          const r = Math.floor(idx / activeRoom.cols);
                          const c = idx % activeRoom.cols;
                          const key = `${activeRoom.id}:${r}:${c}`;
                          const cellType = getCellType(activeRoom, r, c);
                          const student = assignments[key];
                          const isConflict = prefs.showConflicts && conflictSet.has(key);
                          const isSelected = selectedKey === key;
                          const isHighlighted = Boolean(
                            query && (student?.rollNo.toLowerCase().includes(query) || student?.name.toLowerCase().includes(query))
                          );

                          let isDimmed = false;
                          if (subjectFilter === 'CONFLICT') isDimmed = !isConflict;
                          else if (subjectFilter !== 'ALL') isDimmed = student?.subject !== subjectFilter;

                          const classes = ['cell'];
                          if (prefs.compactGrid) classes.push('compact');
                          if (isDimmed) classes.push('dimmed');

                          if (cellType === 'broken') classes.push('broken');
                          else if (cellType === 'pillar') classes.push('pillar');
                          else {
                            if (student) classes.push(subjectClass(student.subject));
                            if (cellType === 'accessible') classes.push('accessible');
                            if (isConflict) classes.push('conflict');
                            if (isSelected) classes.push('selected');
                            if (isHighlighted) classes.push('highlighted');
                          }

                          return (
                            <div
                              key={key}
                              className={classes.join(' ')}
                              onClick={() => handleSeatClick(key, cellType)}
                              onMouseEnter={() => setHoveredKey(key)}
                              onMouseLeave={() => setHoveredKey(null)}
                              title={student ? `Seat R${r + 1}-C${c + 1} · ${student.rollNo} · ${student.name} (${student.subject}${student.paperSet ? ` · ${student.paperSet}` : ''})` : `${cellType} R${r + 1}-C${c + 1}`}
                            >
                              {cellType === 'broken' && (
                                <>
                                  <div className="cell-top"><span>×</span>{prefs.showRulers && <span>R{r + 1}C{c + 1}</span>}</div>
                                  <div className="cell-sub">Broken</div>
                                </>
                              )}
                              {cellType === 'pillar' && (
                                <>
                                  <div className="cell-top"><span>■</span></div>
                                  <div className="cell-sub">Pillar</div>
                                </>
                              )}
                              {cellType !== 'broken' && cellType !== 'pillar' && (
                                <>
                                  <div className="cell-top">
                                    <span>{student ? student.rollNo : 'OPEN'}</span>
                                    {cellType === 'accessible' && <span className="cell-acc">A</span>}
                                  </div>
                                  {prefs.showNames && student && <div className="cell-name">{student.name}</div>}
                                  <div className="cell-sub">
                                    <span>{student ? `${student.subject}${student.paperSet ? ` · ${student.paperSet.replace('Set ', '')}` : ''}` : cellType === 'accessible' ? 'Access' : 'Empty'}</span>
                                    {prefs.showRulers && <span className="mono" style={{ opacity: 0.55, fontSize: 9 }}>R{r + 1}C{c + 1}</span>}
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Floating Right Controls (matches map zoom controls) */}
                <div className="stage-float-tools">
                  <button className="tool-circle" onClick={() => setZoom((z) => Math.min(1.25, +(z + 0.1).toFixed(2)))} title="Zoom in">+</button>
                  <button className="tool-circle" onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.1).toFixed(2)))} title="Zoom out">−</button>
                  <button className="tool-circle" onClick={handleUndo} disabled={history.length === 0} title="Undo (Ctrl+Z)">↶</button>
                  <button className="tool-circle" onClick={handleRedo} disabled={future.length === 0} title="Redo (Ctrl+Y)">↷</button>
                  <button className="tool-circle" onClick={() => setPrefs((p) => ({ ...p, compactGrid: !p.compactGrid }))} title="Compact grid">⊞</button>
                </div>
              </div>

              <div className="stage-footer">
                <span>Click two seats to swap (live delta on hover) · ⌘K to search · Ctrl+Z to undo</span>
                <span>{lastRuntimeMs !== null ? `Last optimized in ${lastRuntimeMs} ms` : 'Ready'}</span>
              </div>

              {/* Hidden container used only when "Print All" is clicked */}
              <div className="print-all-container">
                {rooms.map((rm) => {
                  const st = getRoomStats(rm, assignments);
                  return (
                    <div key={rm.id} className="print-room-page">
                      <div className="print-header">
                        <div>
                          <strong>{examMeta.title}</strong> — {rm.name} ({examMeta.date}, {examMeta.session})
                        </div>
                        <div className="mono">
                          {st.assigned}/{st.usable} seats · Total Penalty: {report?.totalPenalty ?? 0} pts
                        </div>
                      </div>
                      <div className="bench-grid" style={{ gridTemplateColumns: `repeat(${rm.cols}, 1fr)` }}>
                        {Array.from({ length: rm.rows * rm.cols }).map((_, idx) => {
                          const r = Math.floor(idx / rm.cols);
                          const c = idx % rm.cols;
                          const key = `${rm.id}:${r}:${c}`;
                          const t = getCellType(rm, r, c);
                          const s = assignments[key];
                          return (
                            <div key={key} className={`cell ${t === 'broken' ? 'broken' : t === 'pillar' ? 'pillar' : ''}`}>
                              <div className="cell-top">
                                <span>{t === 'broken' ? '×' : t === 'pillar' ? '■' : s ? s.rollNo : 'OPEN'}</span>
                                {t === 'accessible' && <span>[A]</span>}
                              </div>
                              <div className="cell-sub">{t === 'broken' ? 'Broken' : t === 'pillar' ? 'Pillar' : s ? s.subject : ''}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* ============ ROOM EDITOR ============ */}
          {screen === 'editor' && activeRoom && activeStats && (
            <>
              <div className="page-header">
                <div>
                  <h1 className="page-title">Room Editor</h1>
                  <div className="page-sub">Select a brush tool to paint broken benches, pillars, and accessible seats.</div>
                </div>
                <button
                  className="btn btn-lime"
                  onClick={() => {
                    setRoomFormError(null);
                    setAddRoomOpen(true);
                  }}
                >
                  + Add Classroom
                </button>
              </div>

              <div className="pill-bar" style={{ alignSelf: 'flex-start' }}>
                {rooms.map((rm) => (
                  <button key={rm.id} className={`filter-pill ${rm.id === activeRoomId ? 'active' : ''}`} onClick={() => setActiveRoomId(rm.id)}>
                    {rm.name.split('—')[0].trim()}
                  </button>
                ))}
              </div>

              <div className="canvas-stage">
                <aside className="float-card">
                  <div className="fc-title">{activeRoom.name}</div>
                  <div className="fc-sub">
                    Usable {activeStats.usable}/{activeStats.total} · Accessible {activeStats.accessible} · Broken {activeStats.broken} · Pillars {activeStats.pillars}
                  </div>
                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="section-label" style={{ marginBottom: 0 }}>Room Size</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, alignItems: 'end' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: 10, color: 'var(--muted)', marginBottom: 3 }}>Rows</label>
                        <input
                          className="input mono"
                          type="number"
                          min={2}
                          max={15}
                          value={editRows}
                          onChange={(e) => {
                            setEditRows(Number(e.target.value));
                            if (resizeError) setResizeError(null);
                          }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: 10, color: 'var(--muted)', marginBottom: 3 }}>Cols</label>
                        <input
                          className="input mono"
                          type="number"
                          min={2}
                          max={16}
                          value={editCols}
                          onChange={(e) => {
                            setEditCols(Number(e.target.value));
                            if (resizeError) setResizeError(null);
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        className="btn btn-lime btn-sm"
                        style={{ height: 34 }}
                        onClick={handleResizeActiveRoom}
                        disabled={editRows === activeRoom.rows && editCols === activeRoom.cols}
                      >
                        Apply
                      </button>
                    </div>
                    {resizeError && <div className="field-error">{resizeError}</div>}
                  </div>
                  <div className="section-label" style={{ marginBottom: 0 }}>Cell Brush</div>
                  <div className="paint-grid">
                    {(['cycle', 'normal', 'broken', 'pillar', 'accessible'] as const).map((tool) => (
                      <button
                        key={tool}
                        className={`paint-btn ${paintTool === tool ? 'active' : ''}`}
                        onClick={() => setPaintTool(tool)}
                        style={{ textTransform: 'capitalize' }}
                      >
                        {tool === 'cycle' ? '↻ Cycle' : tool}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                    <button className="btn btn-mint" onClick={() => setScreen('planner')}>
                      Done Editing
                    </button>
                    <button className="btn" onClick={() => downloadFile(JSON.stringify(rooms, null, 2), 'rooms.json', 'application/json')}>
                      Export rooms.json
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => openDuplicateRoom(activeRoom.id)}>
                      Duplicate Room
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeleteRoom(activeRoom.id)}>
                      Delete This Room
                    </button>
                  </div>
                </aside>

                <div className="grid-stage-area">
                  <div className="bench-grid" style={{ gridTemplateColumns: `repeat(${activeRoom.cols}, minmax(68px, 1fr))` }}>
                    {Array.from({ length: activeRoom.rows * activeRoom.cols }).map((_, idx) => {
                      const r = Math.floor(idx / activeRoom.cols);
                      const c = idx % activeRoom.cols;
                      const t = getCellType(activeRoom, r, c);
                      return (
                        <div key={`${r}-${c}`} className={`cell ${t}`} onClick={() => applyEditorCell(r, c)}>
                          <div className="cell-top">R{r + 1}-C{c + 1}</div>
                          <div className="cell-sub" style={{ textTransform: 'capitalize' }}>{t}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ============ ROSTERS ============ */}
          {screen === 'rosters' && (
            <>
              <div className="page-header">
                <div>
                  <h1 className="page-title">Rosters</h1>
                  <div className="page-sub">{students.length} students loaded · Simple CSV: <span className="mono">Name,Subject &amp; Paper Set</span> (roll &amp; seat numbers auto-generated)</div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn" onClick={reloadPreset}>Reload 115 Preset</button>
                  <button className="btn" onClick={() => downloadFile(['Name,Subject & Paper Set', ...students.map((s) => [s.name, `${s.subject} - ${s.paperSet ?? 'Set A'}`].map(csvCell).join(','))].join('\n'), 'roster.csv', 'text/csv')}>
                    Download CSV
                  </button>
                  <button className="btn btn-danger" onClick={clearRoster} disabled={students.length === 0}>
                    Clear
                  </button>
                  <label className="btn btn-mint">
                    Upload CSV
                    <input type="file" accept=".csv" onChange={handleCsvUpload} style={{ display: 'none' }} />
                  </label>
                </div>
              </div>

              <div style={{ maxWidth: 320 }}>
                <input className="input" placeholder="Filter by roll no, name, or subject..." value={rosterSearch} onChange={(e) => setRosterSearch(e.target.value)} />
              </div>

              {students.length > totalUsable && (
                <div className="field-warn">
                  ⚠ <strong>Space needed:</strong> {students.length} students loaded, only {totalUsable} usable seats across {rooms.length} room(s) (short by <strong>{students.length - totalUsable}</strong> seats).
                </div>
              )}

              <div className="table-wrap">
                <table>
                  <thead><tr><th>Seat / ID</th><th>Name</th><th>Subject</th><th>Paper Set</th><th>Access (click to toggle)</th><th>Action</th></tr></thead>
                  <tbody>
                    {filteredRoster.slice(0, 60).map((s) => (
                      <tr key={s.rollNo}>
                        <td className="mono" style={{ fontWeight: 600 }}>{s.rollNo}</td>
                        <td>{s.name}</td>
                        <td>{s.subject}</td>
                        <td><span className="pill-count">{s.paperSet ?? 'Set A'}</span></td>
                        <td>
                          <button
                            className={`status-chip ${s.needsAccessible ? '' : 'idle'}`}
                            style={{ border: 'none', cursor: 'pointer' }}
                            onClick={() => toggleStudentAccessible(s.rollNo)}
                            title="Toggle accessible seat requirement"
                          >
                            {s.needsAccessible ? 'Required [A]' : 'Standard'}
                          </button>
                        </td>
                        <td>
                          <button className="btn btn-danger btn-sm" onClick={() => removeStudent(s.rollNo)}>
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ============ COMPARE ============ */}
          {screen === 'compare' && (
            <>
              <div className="page-header">
                <div>
                  <h1 className="page-title">{pastPlanLabel} vs. SeatCraft</h1>
                  <div className="page-sub">
                    {reductionPct !== null
                      ? `${reductionPct}% lower penalty (${baselineReport?.totalPenalty} → ${report?.totalPenalty} pts) in ${lastRuntimeMs ?? '?'} ms`
                      : 'Run Auto-Assign or upload a past seating plan CSV to compare.'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn" onClick={downloadSamplePastPlan}>Sample Past CSV</button>
                  <label className="btn btn-mint">
                    Upload Past Plan CSV
                    <input type="file" accept=".csv" onChange={handlePastPlanUpload} style={{ display: 'none' }} />
                  </label>
                </div>
              </div>

              {baselineReport && report && (
                <div className="kpi-4">
                  <div className="panel-card">
                    <div className="section-label">{pastPlanLabel}</div>
                    <div className="mono" style={{ fontSize: 28, fontWeight: 700, color: 'var(--coral)' }}>{baselineReport.totalPenalty} pts</div>
                  </div>
                  <div className="panel-card">
                    <div className="section-label">SeatCraft Penalty</div>
                    <div className="mono" style={{ fontSize: 28, fontWeight: 700, color: 'var(--mint)' }}>{report.totalPenalty} pts</div>
                  </div>
                  <div className="panel-card">
                    <div className="section-label">Reduction</div>
                    <div className="mono" style={{ fontSize: 28, fontWeight: 700, color: 'var(--lime)' }}>{reductionPct ?? 0}%</div>
                  </div>
                  <div className="panel-card">
                    <div className="section-label">Runtime</div>
                    <div className="mono" style={{ fontSize: 28, fontWeight: 700 }}>{lastRuntimeMs} ms</div>
                  </div>
                </div>
              )}

              <div className="table-wrap">
                <table>
                  <thead><tr><th>Metric</th><th>{pastPlanLabel}</th><th>SeatCraft Optimized</th></tr></thead>
                  <tbody>
                    <tr><td>Total Penalty</td><td className="mono">{baselineReport?.totalPenalty ?? '—'}</td><td className="mono">{report?.totalPenalty ?? '—'}</td></tr>
                    <tr><td>Unseated Students</td><td className="mono">{baselineReport?.breakdown.unseated ?? '—'}</td><td className="mono">{report?.breakdown.unseated ?? '—'}</td></tr>
                    <tr><td>Same Subject Side-by-Side</td><td className="mono">{baselineReport?.breakdown.sameSubjectSide ?? '—'}</td><td className="mono">{report?.breakdown.sameSubjectSide ?? '—'}</td></tr>
                    <tr><td>Same Subject Front/Back</td><td className="mono">{baselineReport?.breakdown.sameSubjectFrontBack ?? '—'}</td><td className="mono">{report?.breakdown.sameSubjectFrontBack ?? '—'}</td></tr>
                    <tr><td>Same Paper Set (Same Subject)</td><td className="mono">{baselineReport?.breakdown.samePaperSet ?? '—'}</td><td className="mono">{report?.breakdown.samePaperSet ?? '—'}</td></tr>
                    <tr><td>Adjacent Roll Numbers</td><td className="mono">{baselineReport?.breakdown.adjacentRoll ?? '—'}</td><td className="mono">{report?.breakdown.adjacentRoll ?? '—'}</td></tr>
                    <tr><td>Accessibility Mismatches</td><td className="mono">{baselineReport?.breakdown.accessibilityMismatch ?? '—'}</td><td className="mono">{report?.breakdown.accessibilityMismatch ?? '—'}</td></tr>
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ============ ALERTS & LOGS ============ */}
          {screen === 'alerts' && (
            <>
              <div className="page-header">
                <div>
                  <h1 className="page-title">Alerts &amp; Activity Logs</h1>
                  <div className="page-sub">
                    {totalAlertCount} active alert(s) · {logs.length} recorded session event(s)
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="btn"
                    onClick={() => downloadFile(JSON.stringify(logs, null, 2), 'seatcraft_audit_log.json', 'application/json')}
                    disabled={logs.length === 0}
                  >
                    Export Log JSON
                  </button>
                  <button
                    className="btn btn-danger"
                    onClick={() =>
                      setConfirmDialog({
                        title: 'Clear Activity Logs?',
                        message: `This will permanently remove all ${logs.length} recorded session event(s).`,
                        tone: 'danger',
                        confirmLabel: 'Clear Logs',
                        onConfirm: () => {
                          setLogs([]);
                          setConfirmDialog(null);
                          showToast('Activity logs cleared.', 'warn');
                        },
                      })
                    }
                    disabled={logs.length === 0}
                  >
                    Clear Logs
                  </button>
                </div>
              </div>

              <div className="alerts-layout">
                <div className="panel-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
                    <div className="section-label" style={{ marginBottom: 0 }}>Active Rule Alerts ({filteredAlerts.length})</div>
                    <div className="pill-bar">
                      {(
                        [
                          ['ALL', 'All'],
                          ['sameSubjectSide', 'Side'],
                          ['sameSubjectFrontBack', 'F/B'],
                          ['samePaperSet', 'Set'],
                          ['adjacentRoll', 'Roll'],
                          ['accessibilityMismatch', 'Access'],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          className={`filter-pill ${alertFilter === k ? 'active' : ''}`}
                          style={{ padding: '4px 9px', fontSize: 11 }}
                          onClick={() => setAlertFilter(k)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="alert-list">
                    {capacityAlertMsg && alertFilter === 'ALL' && (
                      <div className="alert-item" style={{ borderColor: 'var(--amber-border)', background: 'var(--amber-bg)' }}>
                        <div>
                          <div className="alert-item-msg" style={{ color: 'var(--amber)' }}>⚠ {capacityAlertMsg}</div>
                          <div className="alert-item-sub">
                            <span className="log-tag warn">capacity</span>
                            Add, resize, or duplicate rooms in Room Editor
                          </div>
                        </div>
                        <button className="btn btn-sm" onClick={() => setScreen('editor')}>
                          Room Editor
                        </button>
                      </div>
                    )}
                    {filteredAlerts.length === 0 && !(capacityAlertMsg && alertFilter === 'ALL') ? (
                      <div className="alert-strip ok">
                        <span>No active alerts for this filter — plan looks clean.</span>
                      </div>
                    ) : (
                      filteredAlerts.map((c, idx) => {
                        const firstKey = c.seatKeys[0];
                        const [rmId, rStr, cStr] = firstKey ? firstKey.split(':') : ['', '', ''];
                        const rmName = rooms.find((x) => x.id === rmId)?.name.split('—')[0].trim() ?? rmId;
                        return (
                          <div key={idx} className="alert-item">
                            <div>
                              <div className="alert-item-msg">{c.message}</div>
                              <div className="alert-item-sub">
                                <span className="log-tag err">{c.type}</span>
                                {firstKey ? `${rmName} · R${Number(rStr) + 1}-C${Number(cStr) + 1}` : 'Room-wide'}
                              </div>
                            </div>
                            {firstKey && (
                              <button
                                className="btn btn-sm"
                                onClick={() => {
                                  setActiveRoomId(rmId);
                                  setSelectedKey(firstKey);
                                  setScreen('planner');
                                }}
                              >
                                Jump
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="panel-card">
                  <div className="section-label">Session Activity Log ({logs.length})</div>
                  <div className="log-list">
                    {logs.length === 0 ? (
                      <div style={{ color: 'var(--muted)', fontSize: 12 }}>No actions logged yet.</div>
                    ) : (
                      logs.map((entry) => (
                        <div key={entry.id} className="log-item">
                          <span className="log-time">{entry.time}</span>
                          <div>
                            <span className={`log-tag ${entry.tone === 'info' ? '' : entry.tone}`}>{entry.tag}</span>
                            <span>{entry.message}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ============ SETTINGS ============ */}
          {screen === 'settings' && (
            <>
              <div className="page-header">
                <div>
                  <h1 className="page-title">Settings</h1>
                  <div className="page-sub">Tune rule weights, optimizer depth, theme, and printable exam details.</div>
                </div>
                <button className="btn btn-danger" onClick={resetAllData}>Reset Defaults</button>
              </div>

              <div className="grid-2">
                <div className="panel-card">
                  <div className="section-label">Penalty Rule Weights (Live Re-Scoring)</div>
                  {(
                    [
                      ['unseated', 'Unseated Student', 100, 1000],
                      ['sameSubjectSide', 'Same Subject Side-by-Side', 0, 300],
                      ['accessibilityMismatch', 'Accessibility Mismatch', 0, 300],
                      ['sameSubjectFrontBack', 'Same Subject Front / Back', 0, 200],
                      ['samePaperSet', 'Same Paper Set (Same Subject)', 0, 150],
                      ['adjacentRoll', 'Adjacent Roll Numbers', 0, 150],
                    ] as const
                  ).map(([key, label, min, max]) => (
                    <div key={key} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{label}</div>
                      <div className="slider-row">
                        <input type="range" min={min} max={max} step={10} value={rules[key]} onChange={(e) => updateRuleWeight(key, Number(e.target.value))} />
                        <input className="input mono" type="number" min={min} max={max} value={rules[key]} onChange={(e) => updateRuleWeight(key, Math.max(0, Number(e.target.value) || 0))} />
                      </div>
                      {rules[key] === 0 && (
                        <div className="field-warn" style={{ marginTop: 6 }}>
                          Warning: Weight is 0 — this rule is currently disabled and won't be penalized.
                        </div>
                      )}
                    </div>
                  ))}
                  <div style={{ paddingTop: 14 }}>
                    <div className="section-label">Optimizer Depth</div>
                    <div className="pill-bar">
                      {[
                        { label: 'Fast (1k)', val: 1000 },
                        { label: 'Balanced (2.5k)', val: 2500 },
                        { label: 'Thorough (6k)', val: 6000 },
                      ].map((opt) => (
                        <button key={opt.val} className={`filter-pill ${prefs.maxIterations === opt.val ? 'active' : ''}`} onClick={() => setPrefs((p) => ({ ...p, maxIterations: opt.val }))}>
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  <div className="panel-card">
                    <div className="section-label">Display &amp; Theme</div>
                    <div className="setting-row">
                      <span>Dark Mode</span>
                      <label className="switch">
                        <input type="checkbox" checked={theme === 'dark'} onChange={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))} />
                        <span className="switch-track" />
                      </label>
                    </div>
                    <div className="setting-row">
                      <span>Compact Grid</span>
                      <label className="switch">
                        <input type="checkbox" checked={prefs.compactGrid} onChange={(e) => setPrefs((p) => ({ ...p, compactGrid: e.target.checked }))} />
                        <span className="switch-track" />
                      </label>
                    </div>
                    <div className="setting-row">
                      <span>Show Coordinates (R/C)</span>
                      <label className="switch">
                        <input type="checkbox" checked={prefs.showRulers} onChange={(e) => setPrefs((p) => ({ ...p, showRulers: e.target.checked }))} />
                        <span className="switch-track" />
                      </label>
                    </div>
                  </div>

                  <div className="panel-card">
                    <div className="section-label">Print Header Metadata</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <input className="input" value={examMeta.title} onChange={(e) => setExamMeta((m) => ({ ...m, title: e.target.value }))} placeholder="Exam Title" />
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <input className="input mono" type="date" value={examMeta.date} onChange={(e) => setExamMeta((m) => ({ ...m, date: e.target.value }))} />
                        <input className="input" value={examMeta.session} onChange={(e) => setExamMeta((m) => ({ ...m, session: e.target.value }))} placeholder="Session" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      {dupRoomOpen && activeRoom && (
        <div className="confirm-backdrop" onClick={() => setDupRoomOpen(false)}>
          <form
            className="confirm-modal"
            onSubmit={handleConfirmDuplicateRoom}
            noValidate
            onClick={(e) => e.stopPropagation()}
            aria-label="Duplicate Room"
          >
            <div className="confirm-title" style={{ color: 'var(--ink)' }}>Duplicate "{activeRoom.name.split('—')[0].trim()}"</div>
            <div className="confirm-body">
              Copies size ({activeRoom.rows}×{activeRoom.cols}) and all {activeRoom.cells.length} cell override(s).
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>New Room Name</label>
              <input
                autoFocus
                className={`input ${dupRoomError ? 'has-error' : ''}`}
                placeholder="e.g. Room 104 — Ground Floor"
                value={dupRoomName}
                onChange={(e) => {
                  setDupRoomName(e.target.value);
                  if (dupRoomError) setDupRoomError(null);
                }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>Floor</label>
              <input
                className="input mono"
                type="number"
                min={0}
                max={20}
                value={dupRoomFloor}
                onChange={(e) => setDupRoomFloor(Number(e.target.value))}
              />
            </div>
            {dupRoomError && <div className="field-error">{dupRoomError}</div>}
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setDupRoomOpen(false)}>Cancel</button>
              <button type="submit" className="btn btn-lime">Create Duplicate</button>
            </div>
          </form>
        </div>
      )}

      {addRoomOpen && (
        <div className="confirm-backdrop" onClick={() => setAddRoomOpen(false)}>
          <form
            className="confirm-modal"
            onSubmit={handleCreateRoom}
            noValidate
            onClick={(e) => e.stopPropagation()}
            aria-label="Add Classroom"
          >
            <div className="confirm-title" style={{ color: 'var(--ink)' }}>Add Classroom</div>
            <input
              autoFocus
              className={`input ${roomFormError ? 'has-error' : ''}`}
              placeholder="e.g. Hall 305 — Block C"
              value={newRoomName}
              onChange={(e) => {
                setNewRoomName(e.target.value);
                if (roomFormError) setRoomFormError(null);
              }}
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>Floor</label>
                <input className="input mono" type="number" min={0} max={20} value={newRoomFloor} onChange={(e) => setNewRoomFloor(Number(e.target.value))} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>Rows</label>
                <input className="input mono" type="number" min={2} max={15} value={newRoomRows} onChange={(e) => setNewRoomRows(Number(e.target.value))} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>Cols</label>
                <input className="input mono" type="number" min={2} max={16} value={newRoomCols} onChange={(e) => setNewRoomCols(Number(e.target.value))} />
              </div>
            </div>
            {roomFormError && <div className="field-error">{roomFormError}</div>}
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setAddRoomOpen(false)}>Cancel</button>
              <button type="submit" className="btn btn-lime">+ Create Classroom</button>
            </div>
          </form>
        </div>
      )}

      {confirmDialog && (
        <div className="confirm-backdrop" onClick={() => setConfirmDialog(null)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal="true">
            <div className={`confirm-title ${confirmDialog.tone}`}>
              ⚠ {confirmDialog.title}
            </div>
            <div className="confirm-body">{confirmDialog.message}</div>
            <div className="confirm-actions">
              <button className="btn" onClick={() => setConfirmDialog(null)}>Cancel</button>
              <button
                className={`btn ${confirmDialog.tone === 'danger' ? 'btn-danger' : 'btn-lime'}`}
                onClick={confirmDialog.onConfirm}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`toast ${toast.tone === 'info' ? '' : toast.tone}`} role="status">
          {toast.msg}
        </div>
      )}
    </div>
  );
}
