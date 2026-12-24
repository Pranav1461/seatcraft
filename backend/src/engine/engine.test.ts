import { describe, expect, it } from 'vitest';
import { csvCell, parsePlanCsv, parseRosterCsv } from '../../../shared/csv.js';
import { isValidRoom } from '../../../shared/scorer.js';
import { DEFAULT_RULES, Room, SeatAssignments, Student } from '../../../shared/types.js';
import { getPreset115Students } from '../data/preset.js';
import { autoAssign, fixAffectedSeats } from './optimizer.js';
import { scorePlan, seatKey } from './scorer.js';

const testRoom: Room = {
  id: 'room-1',
  name: 'Room 1',
  floor: 0,
  rows: 2,
  cols: 3,
  cells: [
    { r: 0, c: 0, type: 'accessible' },
    { r: 1, c: 1, type: 'broken' },
  ],
};

describe('scorer', () => {
  it('flags side-by-side same subject and adjacent roll numbers', () => {
    const s1: Student = { rollNo: 'CS101', name: 'A', subject: 'CS', needsAccessible: false };
    const s2: Student = { rollNo: 'CS102', name: 'B', subject: 'CS', needsAccessible: false };
    const assignments: SeatAssignments = {
      [seatKey('room-1', 0, 0)]: s1,
      [seatKey('room-1', 0, 1)]: s2,
    };
    const report = scorePlan([testRoom], assignments, [s1, s2], DEFAULT_RULES);
    expect(report.breakdown.sameSubjectSide).toBe(1);
    expect(report.breakdown.adjacentRoll).toBe(1);
    expect(report.totalPenalty).toBe(130);
  });

  it('flags front/back same subject, accessibility mismatch, and unseated', () => {
    const s1: Student = { rollNo: 'EC201', name: 'A', subject: 'EC', needsAccessible: true };
    const s2: Student = { rollNo: 'EC205', name: 'B', subject: 'EC', needsAccessible: false };
    const s3: Student = { rollNo: 'ME301', name: 'C', subject: 'ME', needsAccessible: false };
    const assignments: SeatAssignments = {
      [seatKey('room-1', 0, 2)]: s1, // not accessible
      [seatKey('room-1', 1, 2)]: s2, // directly behind s1
    };
    const report = scorePlan([testRoom], assignments, [s1, s2, s3], DEFAULT_RULES);
    expect(report.breakdown.sameSubjectFrontBack).toBe(1);
    expect(report.breakdown.accessibilityMismatch).toBe(1);
    expect(report.breakdown.unseated).toBe(1);
    expect(report.conflicts.some((c) => c.type === 'unseated' && c.message.includes('Insufficient space'))).toBe(true);
    expect(report.totalPenalty).toBe(630);
  });

  it('validates room objects', () => {
    expect(isValidRoom(testRoom)).toBe(true);
    expect(isValidRoom({})).toBe(false);
    expect(isValidRoom({ ...testRoom, cells: null })).toBe(false);
  });
});

describe('csv parsers', () => {
  it('parses quoted commas and rejects duplicate roll numbers', () => {
    const ok = parseRosterCsv('rollNo,name,subject,needsAccessible\nCS101,"Patel, Diya",CS,true\nEC201,Aarav,EC,false');
    expect(ok.error).toBeUndefined();
    expect(ok.students[0].name).toBe('Patel, Diya');
    expect(ok.students[0].needsAccessible).toBe(true);

    const dup = parseRosterCsv('rollNo,name,subject,needsAccessible\nCS101,A,CS,false\nCS101,B,EC,false');
    expect(dup.error).toContain('Duplicate');
  });

  it('round-trips both 8-column exported and 7-column past plan CSVs', () => {
    const exported = parsePlanCsv(
      'roomId,roomName,row,col,rollNo,name,subject,needsAccessible\nroom-1,"Room 101, Ground",1,1,CS101,"Patel, Diya",CS,true'
    );
    expect(exported.error).toBeUndefined();
    expect(exported.assignments['room-1:0:0']?.rollNo).toBe('CS101');
    expect(exported.assignments['room-1:0:0']?.name).toBe('Patel, Diya');

    const compact = parsePlanCsv(
      'roomId,row,col,rollNo,name,subject,needsAccessible\nroom-1,1,2,EC201,Aarav,EC,false'
    );
    expect(compact.error).toBeUndefined();
    expect(compact.assignments['room-1:0:1']?.subject).toBe('EC');
  });

  it('strips UTF-8 BOM from headers and escapes formula cells', () => {
    const bomRoster = parseRosterCsv('\uFEFFrollNo,name,subject,needsAccessible\nCS101,A,CS,false');
    expect(bomRoster.students).toHaveLength(1);
    expect(bomRoster.students[0].rollNo).toBe('CS101');

    const bomPlan = parsePlanCsv('\uFEFFroomId,row,col,rollNo,name,subject,needsAccessible\nroom-1,1,1,CS101,A,CS,false');
    expect(bomPlan.students).toHaveLength(1);

    expect(csvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvCell('Patel, Diya')).toBe('"Patel, Diya"');
  });

  it('parses simple 2-column Name,Subject & Paper Set CSV and auto-generates roll numbers', () => {
    const simple = parseRosterCsv(
      'Name,Subject & Paper Set\nAarav Sharma,CS - Set A\nDiya Patel,EC / Set B\nRohan Verma,CS (Set C)'
    );
    expect(simple.error).toBeUndefined();
    expect(simple.students).toHaveLength(3);
    expect(simple.students[0]).toMatchObject({ rollNo: 'CS-101', name: 'Aarav Sharma', subject: 'CS', paperSet: 'Set A' });
    expect(simple.students[1]).toMatchObject({ rollNo: 'EC-101', name: 'Diya Patel', subject: 'EC', paperSet: 'Set B' });
    expect(simple.students[2]).toMatchObject({ rollNo: 'CS-102', name: 'Rohan Verma', subject: 'CS', paperSet: 'Set C' });
  });
});

describe('optimizer', () => {
  it('seats 115 preset students across 3 rooms with zero penalty', () => {
    const rooms: Room[] = [
      { id: 'r1', name: 'R1', floor: 0, rows: 6, cols: 8, cells: [{ r: 0, c: 0, type: 'accessible' }, { r: 0, c: 7, type: 'accessible' }, { r: 1, c: 0, type: 'accessible' }, { r: 0, c: 3, type: 'pillar' }, { r: 1, c: 1, type: 'broken' }] },
      { id: 'r2', name: 'R2', floor: 1, rows: 6, cols: 8, cells: [{ r: 0, c: 0, type: 'accessible' }, { r: 2, c: 3, type: 'pillar' }] },
      { id: 'r3', name: 'R3', floor: 2, rows: 5, cols: 8, cells: [{ r: 0, c: 0, type: 'accessible' }] },
    ];
    const students = getPreset115Students();
    const { report } = autoAssign(rooms, students, DEFAULT_RULES);
    expect(report.breakdown.unseated).toBe(0);
    expect(report.breakdown.accessibilityMismatch).toBe(0);
    expect(report.totalPenalty).toBe(0);
  });

  it('re-seats only affected students when a bench breaks and flags overflow', () => {
    const rooms: Room[] = [
      { id: 'r1', name: 'R1', floor: 0, rows: 1, cols: 2, cells: [{ r: 0, c: 0, type: 'accessible' }] },
    ];
    const students: Student[] = [
      { rollNo: 'CS101', name: 'A', subject: 'CS', needsAccessible: false },
      { rollNo: 'EC201', name: 'B', subject: 'EC', needsAccessible: false },
    ];
    const { assignments } = autoAssign(rooms, students, DEFAULT_RULES);
    const brokenRooms: Room[] = [
      { id: 'r1', name: 'R1', floor: 0, rows: 1, cols: 2, cells: [{ r: 0, c: 0, type: 'accessible' }, { r: 0, c: 1, type: 'broken' }] },
    ];
    const fixed = fixAffectedSeats(brokenRooms, students, assignments, DEFAULT_RULES);
    expect(fixed.report.breakdown.unseated).toBe(1);
    expect(fixed.assignments['r1:0:1']).toBeUndefined();
  });

  it('keeps late accessible students on accessible seats even beside same subject', () => {
    const rooms: Room[] = [
      { id: 'r1', name: 'R1', floor: 0, rows: 1, cols: 3, cells: [{ r: 0, c: 0, type: 'accessible' }] },
    ];
    const s1: Student = { rollNo: 'CS101', name: 'A', subject: 'CS', needsAccessible: false };
    const lateAcc: Student = { rollNo: 'CS109', name: 'B', subject: 'CS', needsAccessible: true };
    const existing: SeatAssignments = { 'r1:0:1': s1 };
    const fixed = fixAffectedSeats(rooms, [s1, lateAcc], existing, DEFAULT_RULES);
    expect(fixed.assignments['r1:0:0']?.rollNo).toBe('CS109');
    expect(fixed.report.breakdown.accessibilityMismatch).toBe(0);
  });

  it('penalizes same subject + same paper set extra', () => {
    const s1: Student = { rollNo: 'CS101', name: 'A', subject: 'CS', paperSet: 'Set A', needsAccessible: false };
    const s2: Student = { rollNo: 'CS105', name: 'B', subject: 'CS', paperSet: 'Set A', needsAccessible: false };
    const s3: Student = { rollNo: 'CS109', name: 'C', subject: 'CS', paperSet: 'Set B', needsAccessible: false };
    const sameSet = scorePlan([testRoom], { 'room-1:0:0': s1, 'room-1:0:1': s2 }, [s1, s2], DEFAULT_RULES);
    const diffSet = scorePlan([testRoom], { 'room-1:0:0': s1, 'room-1:0:1': s3 }, [s1, s3], DEFAULT_RULES);
    expect(sameSet.breakdown.samePaperSet).toBe(1);
    expect(diffSet.breakdown.samePaperSet).toBe(0);
    expect(sameSet.totalPenalty - diffSet.totalPenalty).toBe(DEFAULT_RULES.samePaperSet);
  });
});
