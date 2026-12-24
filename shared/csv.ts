import { SeatAssignments, Student } from './types.js';

/** Quote-aware CSV line splitter so names like "Patel, Diya" stay intact. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseBool(raw?: string): boolean {
  const v = raw?.toLowerCase() ?? '';
  return v === 'true' || v === '1' || v === 'yes';
}

export function csvCell(value: string | number | boolean): string {
  const raw = String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function stripBom(text: string): string {
  return text.replace(/^\uFEFF/, '').trim();
}

function splitSubjectAndSet(raw: string, fallbackIdx: number): { subject: string; paperSet: string } {
  const cleaned = raw.trim();
  const match = cleaned.match(/^(.+?)\s*(?:[-/|]\s*(?:set\s*)?|\(\s*(?:set\s*)?|\s+set\s+)([a-dA-D0-9]+)\s*\)?$/i);
  if (match) {
    return {
      subject: match[1].trim().toUpperCase(),
      paperSet: `Set ${match[2].toUpperCase()}`,
    };
  }
  const sets = ['Set A', 'Set B', 'Set C', 'Set D'];
  return { subject: cleaned.toUpperCase(), paperSet: sets[fallbackIdx % sets.length] };
}

export function parseRosterCsv(csvText: string): { students: Student[]; error?: string } {
  const lines = stripBom(csvText).split(/\r?\n/);
  const students: Student[] = [];
  const seen = new Set<string>();
  const subjSeq = new Map<string, number>();
  let isSimpleFormat = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = splitCsvLine(line);
    if (i === 0) {
      const h0 = cols[0]?.toLowerCase() ?? '';
      const h1 = cols[1]?.toLowerCase() ?? '';
      if (h0 === 'name' && (h1.includes('subject') || h1.includes('paper') || h1.includes('set'))) {
        isSimpleFormat = true;
        continue;
      }
      if (h0 === 'rollno') continue;
      if (cols.length === 2) isSimpleFormat = true;
    }

    if (isSimpleFormat || cols.length === 2) {
      const name = cols[0];
      const subjRaw = cols[1];
      if (!name || !subjRaw) continue;
      const { subject, paperSet } = splitSubjectAndSet(subjRaw, students.length);
      const nextNum = (subjSeq.get(subject) ?? 100) + 1;
      subjSeq.set(subject, nextNum);
      const rollNo = `${subject}-${nextNum}`;
      students.push({ rollNo, name, subject, paperSet, needsAccessible: false });
      continue;
    }

    const [rollNo, name, subject, acc, maybeSet] = cols;
    if (!rollNo || !subject) continue;
    const key = rollNo.toUpperCase();
    if (seen.has(key)) {
      return { students: [], error: `Duplicate roll number "${rollNo}" found on line ${i + 1}.` };
    }
    seen.add(key);
    const parsedSubj = splitSubjectAndSet(subject, students.length);
    students.push({
      rollNo,
      name: name || rollNo,
      subject: parsedSubj.subject,
      paperSet: maybeSet?.trim() || parsedSubj.paperSet,
      needsAccessible: parseBool(acc),
    });
  }

  if (students.length === 0) {
    return {
      students: [],
      error: 'No valid student rows found. Expected: Name,Subject & Paper Set (e.g. Aarav Sharma, CS - Set A)',
    };
  }
  return { students };
}

/**
 * Parses either:
 * - 8-col exported format: roomId,roomName,row,col,rollNo,name,subject,needsAccessible
 * - 7-col format:          roomId,row,col,rollNo,name,subject,needsAccessible
 * - 6-col compact format:  roomId,row,col,rollNo,subject,needsAccessible
 */
export function parsePlanCsv(
  csvText: string
): { assignments: SeatAssignments; students: Student[]; error?: string } {
  const lines = stripBom(csvText).split(/\r?\n/);
  const assignments: SeatAssignments = {};
  const students: Student[] = [];
  const seen = new Set<string>();
  let hasRoomNameCol = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = splitCsvLine(line);
    if (i === 0 && cols[0]?.toLowerCase() === 'roomid') {
      hasRoomNameCol = cols[1]?.toLowerCase() === 'roomname';
      continue;
    }

    const offset = hasRoomNameCol || (cols.length >= 8 && Number.isNaN(Number(cols[1]))) ? 1 : 0;
    const roomId = cols[0];
    const rowNum = Number(cols[1 + offset]);
    const colNum = Number(cols[2 + offset]);
    const rollNo = cols[3 + offset];
    if (!roomId || !Number.isInteger(rowNum) || rowNum < 1 || !Number.isInteger(colNum) || colNum < 1 || !rollNo) {
      continue;
    }

    const rest = cols.slice(4 + offset);
    const hasName = rest.length >= 3;
    const name = hasName ? rest[0] || rollNo : rollNo;
    const subject = (hasName ? rest[1] : rest[0])?.toUpperCase() || 'CS';
    const accRaw = hasName ? rest[2] : rest[1];

    const rollKey = rollNo.toUpperCase();
    if (seen.has(rollKey)) {
      return { assignments: {}, students: [], error: `Duplicate roll number "${rollNo}" found on line ${i + 1}.` };
    }
    seen.add(rollKey);

    const student: Student = { rollNo, name, subject, needsAccessible: parseBool(accRaw) };
    assignments[`${roomId}:${rowNum - 1}:${colNum - 1}`] = student;
    students.push(student);
  }

  if (students.length === 0) {
    return {
      assignments: {},
      students: [],
      error: 'No valid rows found. Expected: roomId,[roomName,]row,col,rollNo,name,subject,needsAccessible',
    };
  }
  return { assignments, students };
}
