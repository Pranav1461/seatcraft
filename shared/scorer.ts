import {
  CellType,
  ConflictDetail,
  DEFAULT_RULES,
  PenaltyBreakdown,
  PenaltyReport,
  Room,
  RuleWeights,
  SeatAssignments,
  Student,
} from './types.js';

export function seatKey(roomId: string, r: number, c: number): string {
  return `${roomId}:${r}:${c}`;
}

export function getCellType(room: Room, r: number, c: number): CellType {
  const override = room.cells.find((cell) => cell.r === r && cell.c === c);
  return override ? override.type : 'normal';
}

export function isValidRoom(value: unknown): value is Room {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<Room>;
  return (
    typeof r.id === 'string' &&
    r.id.trim().length > 0 &&
    typeof r.name === 'string' &&
    r.name.trim().length > 0 &&
    typeof r.floor === 'number' &&
    Number.isFinite(r.floor) &&
    typeof r.rows === 'number' &&
    Number.isInteger(r.rows) &&
    r.rows >= 1 &&
    typeof r.cols === 'number' &&
    Number.isInteger(r.cols) &&
    r.cols >= 1 &&
    Array.isArray(r.cells)
  );
}

function parseRollNumber(rollNo: string): number | null {
  const match = rollNo.match(/(\d+)$/);
  return match ? Number(match[1]) : null;
}

function pairPenalty(a: Student, b: Student, side: boolean, rules: RuleWeights): number {
  if (a.subject !== b.subject) return 0;
  let total = side ? rules.sameSubjectSide : rules.sameSubjectFrontBack;
  if (a.paperSet && b.paperSet && a.paperSet === b.paperSet) {
    total += rules.samePaperSet ?? 0;
  }
  const n1 = parseRollNumber(a.rollNo);
  const n2 = parseRollNumber(b.rollNo);
  if (n1 !== null && n2 !== null && Math.abs(n1 - n2) === 1) {
    total += rules.adjacentRoll;
  }
  return total;
}

/**
 * O(1) local penalty for a single seat and its 4 orthogonal neighbors.
 * Used by the optimizer swap loop to avoid full-plan rescans on rejected swaps.
 */
export function seatLocalPenalty(
  room: Room,
  r: number,
  c: number,
  assignments: SeatAssignments,
  rules: RuleWeights
): number {
  const s = assignments[seatKey(room.id, r, c)];
  if (!s) return 0;
  const t = getCellType(room, r, c);
  if (t === 'broken' || t === 'pillar') return 0;

  let p = s.needsAccessible && t !== 'accessible' ? rules.accessibilityMismatch : 0;
  const dirs: Array<[number, number, boolean]> = [
    [0, -1, true],
    [0, 1, true],
    [-1, 0, false],
    [1, 0, false],
  ];
  for (const [dr, dc, side] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr < 0 || nr >= room.rows || nc < 0 || nc >= room.cols) continue;
    const nt = getCellType(room, nr, nc);
    if (nt === 'broken' || nt === 'pillar') continue;
    const ns = assignments[seatKey(room.id, nr, nc)];
    if (ns) p += pairPenalty(s, ns, side, rules);
  }
  return p;
}

export function scorePlan(
  rooms: Room[],
  assignments: SeatAssignments,
  allStudents: Student[],
  rules: RuleWeights = DEFAULT_RULES
): PenaltyReport {
  const breakdown: PenaltyBreakdown = {
    unseated: 0,
    sameSubjectSide: 0,
    sameSubjectFrontBack: 0,
    samePaperSet: 0,
    adjacentRoll: 0,
    accessibilityMismatch: 0,
  };
  const conflicts: ConflictDetail[] = [];
  const conflictSet = new Set<string>();
  const seatedRolls = new Set<string>();

  for (const room of rooms) {
    for (let r = 0; r < room.rows; r++) {
      for (let c = 0; c < room.cols; c++) {
        const key = seatKey(room.id, r, c);
        const student = assignments[key];
        if (!student) continue;

        const cellType = getCellType(room, r, c);
        if (cellType === 'broken' || cellType === 'pillar') continue;

        seatedRolls.add(student.rollNo);

        if (student.needsAccessible && cellType !== 'accessible') {
          breakdown.accessibilityMismatch++;
          conflictSet.add(key);
          conflicts.push({
            type: 'accessibilityMismatch',
            seatKeys: [key],
            message: `${student.rollNo} needs an accessible seat`,
          });
        }

        const checks: Array<[number, number, 'sameSubjectSide' | 'sameSubjectFrontBack', string]> = [
          [0, 1, 'sameSubjectSide', 'side-by-side'],
          [1, 0, 'sameSubjectFrontBack', 'front/back'],
        ];
        for (const [dr, dc, kind, label] of checks) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= room.rows || nc >= room.cols) continue;
          const nKey = seatKey(room.id, nr, nc);
          const nType = getCellType(room, nr, nc);
          const neighbor = assignments[nKey];
          if (!neighbor || nType === 'broken' || nType === 'pillar') continue;
          if (student.subject !== neighbor.subject) continue;

          breakdown[kind]++;
          conflictSet.add(key);
          conflictSet.add(nKey);
          conflicts.push({
            type: kind,
            seatKeys: [key, nKey],
            message: `${student.rollNo} & ${neighbor.rollNo} share ${student.subject} ${label}`,
          });

          if (student.paperSet && neighbor.paperSet && student.paperSet === neighbor.paperSet) {
            breakdown.samePaperSet++;
            conflicts.push({
              type: 'samePaperSet',
              seatKeys: [key, nKey],
              message: `${student.rollNo} & ${neighbor.rollNo} share ${student.subject} ${student.paperSet}`,
            });
          }

          const n1 = parseRollNumber(student.rollNo);
          const n2 = parseRollNumber(neighbor.rollNo);
          if (n1 !== null && n2 !== null && Math.abs(n1 - n2) === 1) {
            breakdown.adjacentRoll++;
            conflicts.push({
              type: 'adjacentRoll',
              seatKeys: [key, nKey],
              message: `${student.rollNo} & ${neighbor.rollNo} have consecutive roll numbers`,
            });
          }
        }
      }
    }
  }

  const unseatedStudents = allStudents.filter((s) => !seatedRolls.has(s.rollNo));
  breakdown.unseated = unseatedStudents.length;
  if (unseatedStudents.length > 0) {
    const sample = unseatedStudents.slice(0, 3).map((s) => s.rollNo).join(', ');
    const more = unseatedStudents.length > 3 ? ` +${unseatedStudents.length - 3} more` : '';
    conflicts.push({
      type: 'unseated',
      seatKeys: [],
      message: `Insufficient space: ${unseatedStudents.length} student(s) unseated (${sample}${more})`,
    });
  }

  const totalPenalty =
    breakdown.unseated * rules.unseated +
    breakdown.sameSubjectSide * rules.sameSubjectSide +
    breakdown.sameSubjectFrontBack * rules.sameSubjectFrontBack +
    breakdown.samePaperSet * (rules.samePaperSet ?? 0) +
    breakdown.adjacentRoll * rules.adjacentRoll +
    breakdown.accessibilityMismatch * rules.accessibilityMismatch;

  return {
    totalPenalty,
    breakdown,
    conflicts,
    conflictSeatKeys: Array.from(conflictSet),
    unseatedStudents,
  };
}
