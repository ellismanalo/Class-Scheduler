import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedState, DAYS_OF_WEEK, SEMESTERS, TIME_SLOTS } from '../data/depedCurriculum';
import {
  detectScheduleConflicts,
  evaluateOverallComfort,
  evaluateSlotForAssignment,
  evaluateTeacherComfort,
  generateComfortFirstSchedule,
  getSectionFirstSlotId,
  isSlotInSectionShift,
  isSlotInTeacherShift,
  optimizeScheduleForTeacherComfort,
  randomlyAssignSectionsToTeachers,
  resolveScheduleConflicts,
} from './schedulerEngine';
import {
  buildFacultyPdfSheetData,
  buildSchedulePdfDocument,
  buildSectionPdfSheetData,
} from './pdfExporter';

test('TIME_SLOTS spans 7 AM to 5 PM and distinguishes section vs teacher shifts', () => {
  assert.equal(TIME_SLOTS.length, 10);
  assert.equal(TIME_SLOTS[0].label, '7:00 AM – 8:00 AM');
  assert.equal(TIME_SLOTS[9].label, '4:00 PM – 5:00 PM');

  // Teacher AM Session: 7 AM - 3 PM (slots 1..8)
  assert.equal(isSlotInTeacherShift('slot-1', 'AM Session'), true);
  assert.equal(isSlotInTeacherShift('slot-8', 'AM Session'), true);
  assert.equal(isSlotInTeacherShift('slot-9', 'AM Session'), false);
  assert.equal(isSlotInTeacherShift('slot-10', 'AM Session'), false);

  // Teacher PM Session: 9 AM - 5 PM (slots 3..10)
  assert.equal(isSlotInTeacherShift('slot-2', 'PM Session'), false);
  assert.equal(isSlotInTeacherShift('slot-3', 'PM Session'), true);
  assert.equal(isSlotInTeacherShift('slot-10', 'PM Session'), true);

  // Section AM Session: 7 AM - 12 PM ONLY (slots 1..5)
  assert.equal(isSlotInSectionShift('slot-1', 'AM Session'), true);
  assert.equal(isSlotInSectionShift('slot-5', 'AM Session'), true);
  assert.equal(isSlotInSectionShift('slot-6', 'AM Session'), false);
  assert.equal(isSlotInSectionShift('slot-10', 'AM Session'), false);

  // Section PM Session: 12 PM - 5 PM ONLY (slots 6..10)
  assert.equal(isSlotInSectionShift('slot-1', 'PM Session'), false);
  assert.equal(isSlotInSectionShift('slot-5', 'PM Session'), false);
  assert.equal(isSlotInSectionShift('slot-6', 'PM Session'), true);
  assert.equal(isSlotInSectionShift('slot-10', 'PM Session'), true);
});

test('Seed includes Strengthened SHS Curriculum subjects and 3 semesters', () => {
  assert.deepEqual(SEMESTERS, ['1st Semester', '2nd Semester', '3rd Semester']);
  const state = createInitialSeedState();
  const strengthened = state.subjects.filter((s) => s.curriculumStandard === 'Strengthened SHS');
  assert.ok(strengthened.length >= 10, 'Expected Strengthened SHS Curriculum subjects');
  const titles = new Set(strengthened.map((s) => s.name));
  assert.equal(titles.has('Effective Communication / Mabisang Komunikasyon'), true);
  assert.equal(titles.has('Life and Career Skills'), true);
  assert.equal(titles.has('General Science'), true);
  assert.equal(titles.has('Pag-aaral ng Kasaysayan at Lipunang Pilipino'), true);
});

test('detectScheduleConflicts catches section 7-12 / 12-5 shift violation, lunch, double period, consecutive limit, and provides suggestions', () => {
  const state = createInitialSeedState();
  // asgn-3: sec-11-stem (AM Section: 7-12 only), t-2 (AM Teacher: 7-3, lunch slot-5, maxConsec=2)
  // asgn-1: sec-11-stem, t-1 (AM Teacher: 7-3, lunch slot-6, maxConsec=2)
  // asgn-2: sec-11-stem, t-1
  state.schedule = [
    // Section shift violation: AM section placed at slot-6 (12-1 PM)
    {
      id: 'e1',
      semester: '1st Semester',
      assignmentId: 'asgn-3',
      day: 'Monday',
      slotId: 'slot-6',
      room: 'SHS Bldg Rm 101',
    },
    // Teacher lunch conflict: t-2 placed at lunch slot-5
    {
      id: 'e2',
      semester: '1st Semester',
      assignmentId: 'asgn-3',
      day: 'Monday',
      slotId: 'slot-5',
      room: 'SHS Bldg Rm 101',
    },
    // Consecutive streak violation for t-1 (3 back-to-back classes on Tuesday) + double period for asgn-1
    {
      id: 'e3',
      semester: '1st Semester',
      assignmentId: 'asgn-1',
      day: 'Tuesday',
      slotId: 'slot-1',
      room: 'SHS Bldg Rm 101',
    },
    {
      id: 'e4',
      semester: '1st Semester',
      assignmentId: 'asgn-1',
      day: 'Tuesday',
      slotId: 'slot-2',
      room: 'SHS Bldg Rm 101',
    },
    {
      id: 'e5',
      semester: '1st Semester',
      assignmentId: 'asgn-2',
      day: 'Tuesday',
      slotId: 'slot-3',
      room: 'SHS Bldg Rm 101',
    },
  ];

  const conflicts = detectScheduleConflicts(state, '1st Semester');
  const types = new Set(conflicts.map((c) => c.type));
  assert.equal(types.has('shift_mismatch'), true);
  assert.equal(types.has('lunch_conflict'), true);
  assert.equal(types.has('consecutive_limit'), true);
  assert.equal(types.has('double_period'), true);
  assert.equal(types.has('incomplete_schedule'), true);

  for (const c of conflicts) {
    assert.ok(c.suggestion && c.suggestion.trim().length > 10, `Conflict ${c.id} must include an actionable suggestion`);
  }
});

test('evaluateTeacherComfort penalizes consecutive fatigue streaks, split-shift gaps, and shift/lunch violations', () => {
  const state = createInitialSeedState();
  const t1 = state.teachers.find((t) => t.id === 't-1')!;
  const asgn = state.assignments.find((a) => a.teacherId === 't-1')!;

  const fatiguedSchedule = [
    { id: 'f1', semester: '1st Semester' as const, assignmentId: asgn.id, day: 'Monday' as const, slotId: 'slot-1', room: asgn.room },
    { id: 'f2', semester: '1st Semester' as const, assignmentId: asgn.id, day: 'Monday' as const, slotId: 'slot-2', room: asgn.room },
    { id: 'f3', semester: '1st Semester' as const, assignmentId: asgn.id, day: 'Monday' as const, slotId: 'slot-3', room: asgn.room },
    { id: 'f4', semester: '1st Semester' as const, assignmentId: asgn.id, day: 'Monday' as const, slotId: 'slot-6', room: asgn.room },
  ];

  const comfortableSchedule = [
    { id: 'c1', semester: '1st Semester' as const, assignmentId: asgn.id, day: 'Monday' as const, slotId: 'slot-1', room: asgn.room },
    { id: 'c2', semester: '1st Semester' as const, assignmentId: asgn.id, day: 'Tuesday' as const, slotId: 'slot-2', room: asgn.room },
    { id: 'c3', semester: '1st Semester' as const, assignmentId: asgn.id, day: 'Wednesday' as const, slotId: 'slot-1', room: asgn.room },
    { id: 'c4', semester: '1st Semester' as const, assignmentId: asgn.id, day: 'Thursday' as const, slotId: 'slot-2', room: asgn.room },
  ];

  const badMetrics = evaluateTeacherComfort(t1, state.assignments, fatiguedSchedule, '1st Semester');
  const goodMetrics = evaluateTeacherComfort(t1, state.assignments, comfortableSchedule, '1st Semester');

  assert.equal(goodMetrics.score, 100);
  assert.ok(badMetrics.score < 70, `Expected fatigued score < 70, got ${badMetrics.score}`);
  assert.ok(badMetrics.consecutiveStreakViolations > 0);
  assert.ok(badMetrics.lunchViolations > 0);
});

test('generateComfortFirstSchedule produces complete 25-hr weeks (6 Core + 1 Elective), 0 empty slots, 0 double periods, 0 consecutive violations, and adviser first period across all 3 semesters', () => {
  const state = createInitialSeedState();
  const assignmentMap = new Map(state.assignments.map((a) => [a.id, a]));
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));

  for (const sem of SEMESTERS) {
    // Verify curriculum composition: 6 Core + 1 Elective = 25 hrs/week per section
    for (const sec of state.sections) {
      const secAsgns = state.assignments.filter((a) => a.semester === sem && a.sectionId === sec.id);
      const secSubjs = secAsgns.map((a) => subjectMap.get(a.subjectId)!);
      const coreCount = secSubjs.filter((s) => s.category === 'Core').length;
      const electiveCount = secSubjs.filter((s) => s.category === 'Elective').length;
      const totalHrs = secSubjs.reduce((sum, s) => sum + s.weeklyHours, 0);
      assert.equal(coreCount, 6, `Expected 6 Core subjects for ${sec.name} in ${sem}, got ${coreCount}`);
      assert.equal(electiveCount, 1, `Expected 1 Elective for ${sec.name} in ${sem}, got ${electiveCount}`);
      assert.equal(totalHrs, 25, `Expected 25 weekly hrs for ${sec.name} in ${sem}, got ${totalHrs}`);
    }

    const result = generateComfortFirstSchedule(state, sem);
    assert.equal(
      result.unscheduledAssignments.length,
      0,
      `Expected 0 unscheduled assignments in ${sem}, got: ${JSON.stringify(result.unscheduledAssignments)}`
    );

    const semSchedule = result.schedule.filter((e) => e.semester === sem);
    const conflicts = detectScheduleConflicts({ ...state, schedule: result.schedule }, sem);
    assert.equal(
      conflicts.length,
      0,
      `Expected 0 conflicts/alerts in ${sem}, found: ${conflicts.map((c) => `${c.type}: ${c.message}`).join('; ')}`
    );

    // Every section must have all 25 slots filled, 1 subject per day (no double periods), and adviser first subject
    for (const sec of state.sections) {
      const secEntries = semSchedule.filter(
        (e) => assignmentMap.get(e.assignmentId)?.sectionId === sec.id
      );
      assert.equal(secEntries.length, 25, `Expected 25/25 complete weekly slots for ${sec.name} in ${sem}, got ${secEntries.length}`);

      const firstSlotId = getSectionFirstSlotId(sec.sessionShift);
      for (const day of DAYS_OF_WEEK) {
        const dayEntries = secEntries.filter((e) => e.day === day);
        assert.equal(dayEntries.length, 5, `Expected 5/5 slots filled on ${day} for ${sec.name} in ${sem}`);

        // No double period
        const subjIds = dayEntries.map((e) => assignmentMap.get(e.assignmentId)?.subjectId);
        assert.equal(new Set(subjIds).size, 5, `Duplicate subject on ${day} for ${sec.name} in ${sem}`);

        // Adviser is first period
        const firstEntry = dayEntries.find((e) => e.slotId === firstSlotId);
        assert.ok(firstEntry, `Missing first period ${firstSlotId} on ${day} for ${sec.name}`);
        const firstTeacherId = assignmentMap.get(firstEntry!.assignmentId)?.teacherId;
        assert.equal(firstTeacherId, sec.adviserId, `Expected adviser ${sec.adviserId} in first slot on ${day} for ${sec.name}`);
      }
    }

    const comfort = evaluateOverallComfort({ ...state, schedule: result.schedule }, sem);
    for (const tm of comfort.metrics) {
      assert.equal(tm.consecutiveStreakViolations, 0, `${tm.teacherName} violated maxConsecutiveHours in ${sem}`);
    }
    assert.ok(comfort.averageScore >= 90, `Expected comfort >= 90 in ${sem}, got ${comfort.averageScore}`);
  }
});

test('resolveScheduleConflicts repairs an intentionally conflicted schedule until 0 hard conflicts remain', () => {
  const state = createInitialSeedState();
  const base = generateComfortFirstSchedule(state, '1st Semester');

  // Inject deliberate conflicts (move an entry to collide on teacher & create double period & break adviser 1st slot)
  const corrupted = base.schedule.map((e, idx) =>
    idx === 0 || idx === 1
      ? { ...e, day: 'Monday' as const, slotId: 'slot-1' }
      : e
  );

  const beforeConflicts = detectScheduleConflicts({ ...state, schedule: corrupted }, '1st Semester');
  assert.ok(beforeConflicts.some((c) => c.severity === 'error'), 'Expected corrupted schedule to have conflicts');

  const resolved = resolveScheduleConflicts({ ...state, schedule: corrupted }, '1st Semester');
  const afterConflicts = detectScheduleConflicts({ ...state, schedule: resolved.schedule }, '1st Semester');
  assert.equal(
    afterConflicts.filter((c) => c.severity === 'error').length,
    0,
    `Expected resolveScheduleConflicts to eliminate all hard conflicts, got: ${afterConflicts.map((c) => c.message).join('; ')}`
  );
  assert.equal(resolved.unscheduledAssignments.length, 0);
});

test('optimizeScheduleForTeacherComfort eliminates consecutive streaks without violating shifts, lunch, or max consecutive classes', () => {
  const state = createInitialSeedState();
  const t1Asgns = state.assignments.filter((a) => a.semester === '1st Semester' && a.teacherId === 't-1');
  // Place 3 distinct assignments for t-1 on Monday (no double periods, but 3 consecutive hours -> violates maxConsecutiveHours=2)
  state.schedule = [
    { id: 's1', semester: '1st Semester', assignmentId: t1Asgns[0].id, day: 'Monday', slotId: 'slot-1', room: t1Asgns[0].room },
    { id: 's2', semester: '1st Semester', assignmentId: t1Asgns[1].id, day: 'Monday', slotId: 'slot-2', room: t1Asgns[1].room },
    { id: 's3', semester: '1st Semester', assignmentId: t1Asgns[2].id, day: 'Monday', slotId: 'slot-3', room: t1Asgns[2].room },
  ];

  const optimized = optimizeScheduleForTeacherComfort(state, '1st Semester');
  assert.ok(optimized.improvedMoves > 0, 'Should spread out consecutive streak');
  assert.ok(optimized.afterAvgComfort > optimized.beforeAvgComfort, 'Comfort score should improve');

  const conflicts = detectScheduleConflicts({ ...state, schedule: optimized.schedule }, '1st Semester');
  assert.equal(conflicts.filter((c) => c.type === 'consecutive_limit').length, 0);
});

test('evaluateSlotForAssignment enforces section boundaries, lunch, no double period, and Max Consecutive Classes', () => {
  const state = createInitialSeedState();
  // asgn-1: sec-11-stem (AM 7-12), t-1 (AM 7-3, lunch slot-6, maxConsecutiveHours=2)
  const asgn1 = state.assignments.find((a) => a.id === 'asgn-1')!;
  const asgn2 = state.assignments.find((a) => a.id === 'asgn-2')!;
  const asgnT1Humss = state.assignments.find(
    (a) => a.semester === '1st Semester' && a.teacherId === 't-1' && a.sectionId === 'sec-11-humss'
  )!;

  // Section shift boundary
  const noonEval = evaluateSlotForAssignment(state, asgn1, 'Monday', 'slot-6');
  assert.equal(noonEval.valid, false);
  assert.ok(noonEval.conflictReason?.includes('7:00 AM – 12:00 PM'));

  // Lunch Break (asgn-29 uses t-4 on PM section sec-12-ict whose lunch is slot-7)
  const asgnLunch = state.assignments.find((a) => a.id === 'asgn-29')!;
  const lunchEval = evaluateSlotForAssignment(state, asgnLunch, 'Monday', 'slot-7');
  assert.equal(lunchEval.valid, false);
  assert.ok(lunchEval.conflictReason?.includes('Lunch Break'));

  // Double period & Max Consecutive Classes
  state.schedule = [
    { id: 'm1', semester: '1st Semester', assignmentId: asgn1.id, day: 'Monday', slotId: 'slot-1', room: asgn1.room },
    { id: 'm2', semester: '1st Semester', assignmentId: asgn2.id, day: 'Monday', slotId: 'slot-2', room: asgn2.room },
  ];

  const doublePeriodEval = evaluateSlotForAssignment(state, asgn1, 'Monday', 'slot-4');
  assert.equal(doublePeriodEval.valid, false);
  assert.ok(doublePeriodEval.conflictReason?.includes('no double periods allowed'));

  const consecEval = evaluateSlotForAssignment(state, asgnT1Humss, 'Monday', 'slot-3');
  assert.equal(consecEval.valid, false);
  assert.ok(consecEval.conflictReason?.includes('Max Consecutive Classes'));
});

test('randomlyAssignSectionsToTeachers assigns 6 Core + 1 Elective = 25 hrs/week (including Electives) and schedules cleanly', () => {
  const state = createInitialSeedState();
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));
  let seed = 42;
  const seededRng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  // Test reshuffle-all in 3rd Semester
  const result = randomlyAssignSectionsToTeachers(state, {
    semester: '3rd Semester',
    mode: 'reshuffle-all',
    respectSpecialization: true,
    rng: seededRng,
  });

  assert.equal(result.assignedCount, 35);
  assert.equal(result.electiveCount, 5);

  const semAssignments = result.assignments.filter((a) => a.semester === '3rd Semester');
  const teacherIdsWithLoad = new Set(semAssignments.map((a) => a.teacherId));
  assert.equal(teacherIdsWithLoad.size, state.teachers.length);

  for (const sec of state.sections) {
    const secAsgns = semAssignments.filter((a) => a.sectionId === sec.id);
    const secSubjs = secAsgns.map((a) => subjectMap.get(a.subjectId)!);
    assert.equal(secSubjs.filter((s) => s.category === 'Core').length, 6);
    assert.equal(secSubjs.filter((s) => s.category === 'Elective').length, 1);
    assert.equal(secSubjs.reduce((sum, s) => sum + s.weeklyHours, 0), 25);

    const hasAdviser = secAsgns.some((a) => a.teacherId === sec.adviserId);
    assert.equal(hasAdviser, true, `Expected adviser ${sec.adviserId} to have an assignment in ${sec.name}`);
  }

  // Ensure generated assignments schedule completely with 0 hard conflicts
  const gen = generateComfortFirstSchedule({ ...state, assignments: result.assignments }, '3rd Semester');
  assert.equal(
    gen.unscheduledAssignments.length,
    0,
    `Unscheduled: ${JSON.stringify(gen.unscheduledAssignments)}`
  );
  const hardConflicts = detectScheduleConflicts(
    { ...state, assignments: result.assignments, schedule: gen.schedule },
    '3rd Semester'
  ).filter((c) => c.severity === 'error');
  assert.equal(
    hardConflicts.length,
    0,
    `Hard conflicts: ${hardConflicts.map((c) => c.message).join('; ')}`
  );

  // Test unassigned-only mode automatically picks up missing Electives
  const withoutElectives = {
    ...state,
    assignments: state.assignments.filter((a) => {
      if (a.semester !== '1st Semester') return true;
      return subjectMap.get(a.subjectId)?.category !== 'Elective';
    }),
  };
  const filled = randomlyAssignSectionsToTeachers(withoutElectives, {
    semester: '1st Semester',
    mode: 'unassigned-only',
    respectSpecialization: true,
    rng: seededRng,
  });
  assert.equal(filled.createdCount, 5, 'Expected 5 missing Elective assignments to be automatically created');
  assert.equal(filled.electiveCount, 5);
});

test('buildSchedulePdfDocument generates shift-filtered AM/PM schedules with subject codes only and no signatories', () => {
  const base = createInitialSeedState();
  const gen = generateComfortFirstSchedule(base, '1st Semester');
  const stateWithSched = { ...base, schedule: gen.schedule };

  // 1. AM Student Section: only 7 AM - 12 PM (5 rows), no PM slots, subject codes only
  const amSecSheet = buildSectionPdfSheetData(stateWithSched, 'sec-11-stem')!;
  assert.equal(amSecSheet.visibleSlots.length, 5);
  assert.equal(amSecSheet.visibleSlots.every((s) => s.period === 'Morning'), true);
  assert.equal(amSecSheet.bodyRows[0][0], '7:00 AM – 8:00 AM');
  assert.equal(amSecSheet.bodyRows[4][0], '11:00 AM – 12:00 PM');
  const amSecFlatText = [...amSecSheet.bodyRows.flat(), ...amSecSheet.summaryRows.flat()].join('\n');
  assert.ok(amSecFlatText.includes('SHS-MATH11A'), 'Expected subject code in AM section PDF');
  assert.equal(amSecFlatText.includes('General Mathematics'), false, 'Full subject name must not appear in AM section PDF');
  assert.equal(amSecFlatText.includes('Off-Shift'), false);

  // 2. PM Student Section: only 12 PM - 5 PM (5 rows), no AM slots, subject codes only
  const pmSecSheet = buildSectionPdfSheetData(stateWithSched, 'sec-12-stem')!;
  assert.equal(pmSecSheet.visibleSlots.length, 5);
  assert.equal(pmSecSheet.visibleSlots.every((s) => s.period === 'Afternoon'), true);
  assert.equal(pmSecSheet.bodyRows[0][0], '12:00 PM – 1:00 PM');
  assert.equal(pmSecSheet.bodyRows[4][0], '4:00 PM – 5:00 PM');
  const pmSecFlatText = [...pmSecSheet.bodyRows.flat(), ...pmSecSheet.summaryRows.flat()].join('\n');
  assert.ok(pmSecFlatText.includes('STEM-PHYS1'), 'Expected subject code in PM section PDF');
  assert.equal(pmSecFlatText.includes('General Physics 1'), false, 'Full subject name must not appear in PM section PDF');
  assert.equal(pmSecFlatText.includes('Off-Shift'), false);

  // 3. AM Teacher: 7 AM - 3 PM only (8 rows), no 3 PM - 5 PM rows, subject codes only
  const amTeacherSheet = buildFacultyPdfSheetData(stateWithSched, 't-1')!;
  assert.equal(amTeacherSheet.visibleSlots.length, 8);
  assert.equal(amTeacherSheet.bodyRows[0][0], '7:00 AM – 8:00 AM');
  assert.equal(amTeacherSheet.bodyRows[7][0], '2:00 PM – 3:00 PM');
  const amTeacherFlatText = [...amTeacherSheet.bodyRows.flat(), ...amTeacherSheet.summaryRows.flat()].join('\n');
  assert.ok(amTeacherFlatText.includes('SHS-MATH11A'), 'Expected subject code in AM faculty PDF');
  assert.equal(amTeacherFlatText.includes('General Mathematics'), false, 'Full subject name must not appear in AM faculty PDF');
  assert.equal(amTeacherFlatText.includes('Off-Shift'), false);

  // 4. PM Teacher: 9 AM - 5 PM only (8 rows), no 7 AM - 9 AM rows, subject codes only
  const pmTeacherSheet = buildFacultyPdfSheetData(stateWithSched, 't-3')!;
  assert.equal(pmTeacherSheet.visibleSlots.length, 8);
  assert.equal(pmTeacherSheet.bodyRows[0][0], '9:00 AM – 10:00 AM');
  assert.equal(pmTeacherSheet.bodyRows[7][0], '4:00 PM – 5:00 PM');
  const pmTeacherFlatText = [...pmTeacherSheet.bodyRows.flat(), ...pmTeacherSheet.summaryRows.flat()].join('\n');
  assert.ok(pmTeacherFlatText.includes('STEM-PHYS1'), 'Expected subject code in PM faculty PDF');
  assert.equal(pmTeacherFlatText.includes('General Physics 1'), false, 'Full subject name must not appear in PM faculty PDF');
  assert.equal(pmTeacherFlatText.includes('Off-Shift'), false);

  // 5. Full jsPDF document binary export check
  const secPdf = buildSchedulePdfDocument(stateWithSched, {
    targetType: 'section',
    selectedSectionId: 'ALL',
    selectedTeacherId: 'ALL',
  });
  assert.equal(secPdf.pageCount, stateWithSched.sections.length);
  assert.ok(secPdf.filename.endsWith('.pdf'));
  const secBytes = secPdf.doc.output('arraybuffer');
  assert.ok(secBytes.byteLength > 2000, 'Expected non-empty section PDF binary');

  const facPdf = buildSchedulePdfDocument(stateWithSched, {
    targetType: 'faculty',
    selectedSectionId: 'ALL',
    selectedTeacherId: 'ALL',
  });
  assert.equal(facPdf.pageCount, stateWithSched.teachers.length);
  const facBytes = facPdf.doc.output('arraybuffer');
  assert.ok(facBytes.byteLength > 2000, 'Expected non-empty faculty PDF binary');
});
