export type CellType = 'normal' | 'broken' | 'pillar' | 'accessible';

export interface CellOverride {
  r: number;
  c: number;
  type: CellType;
}

export interface Room {
  id: string;
  name: string;
  floor: number;
  rows: number;
  cols: number;
  cells: CellOverride[];
}

export interface Student {
  rollNo: string;
  name: string;
  subject: string;
  paperSet?: string;
  needsAccessible: boolean;
}

export interface RuleWeights {
  unseated: number;
  sameSubjectSide: number;
  sameSubjectFrontBack: number;
  samePaperSet: number;
  adjacentRoll: number;
  accessibilityMismatch: number;
}

export const DEFAULT_RULES: RuleWeights = {
  unseated: 500,
  sameSubjectSide: 100,
  accessibilityMismatch: 80,
  sameSubjectFrontBack: 50,
  samePaperSet: 40,
  adjacentRoll: 30,
};

/**
 * Maps `${roomId}:${r}:${c}` -> Student
 */
export type SeatAssignments = Record<string, Student>;

export interface PenaltyBreakdown {
  unseated: number;
  sameSubjectSide: number;
  sameSubjectFrontBack: number;
  samePaperSet: number;
  adjacentRoll: number;
  accessibilityMismatch: number;
}

export interface ConflictDetail {
  type: keyof PenaltyBreakdown;
  seatKeys: string[];
  message: string;
}

export interface PenaltyReport {
  totalPenalty: number;
  breakdown: PenaltyBreakdown;
  conflicts: ConflictDetail[];
  conflictSeatKeys: string[];
  unseatedStudents: Student[];
}
