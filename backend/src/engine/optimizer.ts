import {
  DEFAULT_RULES,
  PenaltyReport,
  Room,
  RuleWeights,
  SeatAssignments,
  Student,
} from '../../../shared/types.js';
import { getCellType, scorePlan, seatKey, seatLocalPenalty } from '../../../shared/scorer.js';

interface SeatSlot {
  key: string;
  room: Room;
  r: number;
  c: number;
  accessible: boolean;
}

function getUsableSlots(rooms: Room[]): SeatSlot[] {
  const slots: SeatSlot[] = [];
  for (const room of rooms) {
    for (let r = 0; r < room.rows; r++) {
      for (let c = 0; c < room.cols; c++) {
        const type = getCellType(room, r, c);
        if (type === 'broken' || type === 'pillar') continue;
        slots.push({
          key: seatKey(room.id, r, c),
          room,
          r,
          c,
          accessible: type === 'accessible',
        });
      }
    }
  }
  return slots;
}

function interleaveBySubject(students: Student[]): Student[] {
  const buckets = new Map<string, Student[]>();
  for (const s of students) {
    const list = buckets.get(s.subject) ?? [];
    list.push(s);
    buckets.set(s.subject, list);
  }
  const result: Student[] = [];
  const queues = Array.from(buckets.values());
  let added = true;
  while (added) {
    added = false;
    for (const q of queues) {
      const next = q.shift();
      if (next) {
        result.push(next);
        added = true;
      }
    }
  }
  return result;
}

export function autoAssign(
  rooms: Room[],
  students: Student[],
  rules: RuleWeights = DEFAULT_RULES,
  maxIterations = 2500
): { assignments: SeatAssignments; report: PenaltyReport } {
  const slots = getUsableSlots(rooms);
  const accessibleSlots = slots.filter((s) => s.accessible);
  const normalSlots = slots.filter((s) => !s.accessible);

  const accStudents = students.filter((s) => s.needsAccessible);
  const regularStudents = interleaveBySubject(students.filter((s) => !s.needsAccessible));

  const assignments: SeatAssignments = {};
  const remainingSlots: SeatSlot[] = [];

  // 1. Place accessible-need students in accessible slots first
  let accIdx = 0;
  for (const slot of accessibleSlots) {
    if (accIdx < accStudents.length) {
      assignments[slot.key] = accStudents[accIdx++];
    } else {
      remainingSlots.push(slot);
    }
  }

  const leftoverAcc = accStudents.slice(accIdx);
  const openSlots = [...normalSlots, ...remainingSlots];
  const restStudents = [...leftoverAcc, ...regularStudents];

  for (let i = 0; i < openSlots.length && i < restStudents.length; i++) {
    assignments[openSlots[i].key] = restStudents[i];
  }

  // 2. O(1) delta swap-and-improve loop (unseated count cannot change on intra-usable swaps)
  let currentTotal = scorePlan(rooms, assignments, students, rules).totalPenalty;
  if (slots.length >= 2 && currentTotal > 0) {
    for (let iter = 0; iter < maxIterations; iter++) {
      if (currentTotal === 0) break;

      const i = Math.floor(Math.random() * slots.length);
      const j = Math.floor(Math.random() * slots.length);
      if (i === j) continue;

      const a = slots[i];
      const b = slots[j];
      const s1 = assignments[a.key];
      const s2 = assignments[b.key];
      if (!s1 && !s2) continue;

      // Never move an accessibility-required student out of an accessible seat into a normal seat
      if (s1?.needsAccessible && a.accessible && !b.accessible) continue;
      if (s2?.needsAccessible && b.accessible && !a.accessible) continue;

      // Symmetric edge between a & b cancels out identically in (after - before)
      const before =
        seatLocalPenalty(a.room, a.r, a.c, assignments, rules) +
        seatLocalPenalty(b.room, b.r, b.c, assignments, rules);
      if (before === 0) continue;

      if (s1) assignments[b.key] = s1;
      else delete assignments[b.key];
      if (s2) assignments[a.key] = s2;
      else delete assignments[a.key];

      const after =
        seatLocalPenalty(a.room, a.r, a.c, assignments, rules) +
        seatLocalPenalty(b.room, b.r, b.c, assignments, rules);

      // Allow occasional equal-score sideways swaps so the loop escapes 50-pt local minima
      if (after < before || (after === before && Math.random() < 0.25)) {
        currentTotal += after - before;
      } else {
        if (s1) assignments[a.key] = s1;
        else delete assignments[a.key];
        if (s2) assignments[b.key] = s2;
        else delete assignments[b.key];
      }
    }
  }

  return { assignments, report: scorePlan(rooms, assignments, students, rules) };
}

export function fixAffectedSeats(
  rooms: Room[],
  students: Student[],
  currentAssignments: SeatAssignments,
  rules: RuleWeights = DEFAULT_RULES
): { assignments: SeatAssignments; report: PenaltyReport } {
  const slots = getUsableSlots(rooms);
  const usableKeys = new Set(slots.map((s) => s.key));
  const assignments: SeatAssignments = {};
  const seatedRolls = new Set<string>();

  for (const [key, student] of Object.entries(currentAssignments)) {
    if (usableKeys.has(key)) {
      assignments[key] = student;
      seatedRolls.add(student.rollNo);
    }
  }

  const unseated = students.filter((s) => !seatedRolls.has(s.rollNo));
  const openSlots = slots.filter((s) => !assignments[s.key]);
  unseated.sort((a, b) => Number(b.needsAccessible) - Number(a.needsAccessible));

  for (const student of unseated) {
    let bestSlot: SeatSlot | null = null;
    let bestPenalty = Infinity;
    const openAccSlots = student.needsAccessible ? openSlots.filter((s) => s.accessible && !assignments[s.key]) : [];
    const candidates = openAccSlots.length > 0 ? openAccSlots : openSlots;

    for (const slot of candidates) {
      if (assignments[slot.key]) continue;
      assignments[slot.key] = student;
      const p = seatLocalPenalty(slot.room, slot.r, slot.c, assignments, rules);
      if (p < bestPenalty) {
        bestPenalty = p;
        bestSlot = slot;
      }
      delete assignments[slot.key];
    }

    if (bestSlot) {
      assignments[bestSlot.key] = student;
    }
  }

  return { assignments, report: scorePlan(rooms, assignments, students, rules) };
}
