import { Student } from '../../../shared/types.js';

export function getPreset115Students(): Student[] {
  const subjects = ['CS', 'EC', 'ME'];
  const sets = ['Set A', 'Set B'];
  const students: Student[] = [];
  const accessibleIndices = new Set([0, 14, 37, 68, 95]);

  for (let i = 0; i < 115; i++) {
    const subj = subjects[i % subjects.length];
    const num = 101 + Math.floor(i / subjects.length);
    students.push({
      rollNo: `${subj}${num}`,
      name: `Student ${String(i + 1).padStart(3, '0')}`,
      subject: subj,
      paperSet: sets[Math.floor(i / subjects.length) % sets.length],
      needsAccessible: accessibleIndices.has(i),
    });
  }

  return students;
}
