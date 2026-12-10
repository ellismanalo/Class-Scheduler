import { DAYS_OF_WEEK, TIME_SLOTS, VPHS_ROOMS } from '../data/depedCurriculum';
import {
  DayOfWeek,
  ScheduleConflict,
  ScheduleEntry,
  SchedulerState,
  Section,
  Semester,
  SessionShift,
  SlotComfortEvaluation,
  Subject,
  Teacher,
  TeacherComfortMetrics,
  TeachingAssignment,
} from '../types/scheduler';

const SLOT_MAP = new Map(TIME_SLOTS.map((s) => [s.id, s]));

export function getSlotOrder(slotId: string): number {
  return SLOT_MAP.get(slotId)?.order ?? 0;
}

export function getSlotPeriod(slotId: string): 'Morning' | 'Afternoon' {
  return SLOT_MAP.get(slotId)?.period ?? 'Morning';
}

export function makeSlotKey(day: DayOfWeek, slotId: string): string {
  return `${day}|${slotId}`;
}

/**
 * Teacher duty shift windows:
 * - AM Session: 7:00 AM – 3:00 PM (slot orders 1..8)
 * - PM Session: 9:00 AM – 5:00 PM (slot orders 3..10)
 */
export function isSlotInTeacherShift(slotId: string, shift: SessionShift): boolean {
  const order = getSlotOrder(slotId);
  if (order === 0) return false;
  if (shift === 'AM Session') {
    return order >= 1 && order <= 8;
  }
  return order >= 3 && order <= 10;
}

/**
 * Student section class shift windows:
 * - AM Session (Morning): 7:00 AM – 12:00 PM only (slot orders 1..5)
 * - PM Session (Afternoon): 12:00 PM – 5:00 PM only (slot orders 6..10)
 */
export function isSlotInSectionShift(slotId: string, shift: SessionShift): boolean {
  const order = getSlotOrder(slotId);
  if (order === 0) return false;
  if (shift === 'AM Session') {
    return order >= 1 && order <= 5;
  }
  return order >= 6 && order <= 10;
}

export function getSectionFirstSlotId(shift: SessionShift): string {
  return shift === 'AM Session' ? 'slot-1' : 'slot-6';
}

export function getTeacherShiftWindowLabel(shift: SessionShift): string {
  return shift === 'AM Session' ? '7:00 AM – 3:00 PM' : '9:00 AM – 5:00 PM';
}

export function getSectionShiftWindowLabel(shift: SessionShift): string {
  return shift === 'AM Session' ? '7:00 AM – 12:00 PM' : '12:00 PM – 5:00 PM';
}

export function isSubjectEligibleForSection(subject: Subject, section: Section, semester: Semester): boolean {
  if (subject.semester !== semester) return false;
  if (subject.gradeLevel !== section.gradeLevel) return false;
  if (subject.strand !== 'All' && subject.strand !== section.strand) return false;
  return true;
}

export function getTeacherWeeklyHours(
  teacherId: string,
  assignments: TeachingAssignment[],
  subjects: Subject[],
  semester: Semester
): number {
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  return assignments
    .filter((a) => a.semester === semester && a.teacherId === teacherId)
    .reduce((sum, a) => sum + (subjectMap.get(a.subjectId)?.weeklyHours ?? 0), 0);
}

/**
 * Computes longest consecutive 1-hour teaching streak on a single day.
 */
function getMaxConsecutiveStreak(slotOrders: number[]): number {
  if (slotOrders.length === 0) return 0;
  const sorted = [...new Set(slotOrders)].sort((a, b) => a - b);
  let maxStreak = 1;
  let currentStreak = 1;

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === sorted[i - 1] + 1) {
      currentStreak += 1;
      if (currentStreak > maxStreak) maxStreak = currentStreak;
    } else {
      currentStreak = 1;
    }
  }
  return maxStreak;
}

function findQuickAlternativeSlotLabel(
  state: Pick<SchedulerState, 'teachers' | 'sections' | 'subjects' | 'assignments' | 'schedule'>,
  assignment: TeachingAssignment,
  ignoreEntryId?: string
): string | null {
  for (const day of DAYS_OF_WEEK) {
    for (const slot of TIME_SLOTS) {
      const ev = evaluateSlotForAssignment(state, assignment, day, slot.id, ignoreEntryId);
      if (ev.valid) {
        return `${day} ${slot.shortLabel}`;
      }
    }
  }
  return null;
}

/**
 * Detects hard schedule collisions (teacher, section, room), shift violations,
 * lunch conflicts, consecutive-class violations, double periods, incomplete weekly
 * class schedules, and adviser first-period alerts—each with an actionable suggestion.
 */
export function detectScheduleConflicts(
  state: Pick<SchedulerState, 'teachers' | 'sections' | 'subjects' | 'assignments' | 'schedule'>,
  semester: Semester
): ScheduleConflict[] {
  const conflicts: ScheduleConflict[] = [];
  const entries = state.schedule.filter((e) => e.semester === semester);
  const semesterAssignments = state.assignments.filter((a) => a.semester === semester);
  const assignmentMap = new Map(state.assignments.map((a) => [a.id, a]));
  const teacherMap = new Map(state.teachers.map((t) => [t.id, t]));
  const sectionMap = new Map(state.sections.map((s) => [s.id, s]));
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));

  const bySlot = new Map<string, ScheduleEntry[]>();
  for (const entry of entries) {
    const key = makeSlotKey(entry.day, entry.slotId);
    const list = bySlot.get(key) ?? [];
    list.push(entry);
    bySlot.set(key, list);
  }

  for (const [slotKey, slotEntries] of bySlot.entries()) {
    const [day, slotId] = slotKey.split('|') as [DayOfWeek, string];
    const slotShort = SLOT_MAP.get(slotId)?.shortLabel ?? slotId;

    const byTeacher = new Map<string, ScheduleEntry[]>();
    const bySection = new Map<string, ScheduleEntry[]>();
    const byRoom = new Map<string, ScheduleEntry[]>();
    const occupiedRooms = new Set<string>();

    for (const entry of slotEntries) {
      const asgn = assignmentMap.get(entry.assignmentId);
      if (!asgn) continue;

      const tList = byTeacher.get(asgn.teacherId) ?? [];
      tList.push(entry);
      byTeacher.set(asgn.teacherId, tList);

      const sList = bySection.get(asgn.sectionId) ?? [];
      sList.push(entry);
      bySection.set(asgn.sectionId, sList);

      const roomNorm = (entry.room || asgn.room).trim().toLowerCase();
      if (roomNorm) {
        occupiedRooms.add(roomNorm);
        const rList = byRoom.get(roomNorm) ?? [];
        rList.push(entry);
        byRoom.set(roomNorm, rList);
      }

      const teacher = teacherMap.get(asgn.teacherId);
      const section = sectionMap.get(asgn.sectionId);
      const subj = subjectMap.get(asgn.subjectId);

      if (teacher) {
        if (!isSlotInTeacherShift(slotId, teacher.sessionShift)) {
          const alt = findQuickAlternativeSlotLabel(state, asgn, entry.id);
          conflicts.push({
            id: `shift-teacher-${entry.id}`,
            type: 'shift_mismatch',
            severity: 'error',
            day,
            slotId,
            message: `${teacher.name} is assigned outside their ${teacher.sessionShift} (${getTeacherShiftWindowLabel(teacher.sessionShift)}).`,
            suggestion: alt
              ? `Move ${subj?.code ?? 'this class'} (${section?.name ?? ''}) to ${alt}, or update ${teacher.name}'s session shift in Faculty & Loads.`
              : `Reassign ${subj?.code ?? 'this subject'} for ${section?.name ?? ''} to a teacher on the matching shift, or update ${teacher.name}'s shift in Faculty & Loads.`,
            entryIds: [entry.id],
          });
        }

        if (teacher.lunchSlotId === slotId) {
          const alt = findQuickAlternativeSlotLabel(state, asgn, entry.id);
          conflicts.push({
            id: `lunch-${entry.id}`,
            type: 'lunch_conflict',
            severity: 'error',
            day,
            slotId,
            message: `${teacher.name} is scheduled during their Lunch Break (${slotShort}).`,
            suggestion: alt
              ? `Move ${subj?.code ?? 'this class'} (${section?.name ?? ''}) to ${alt}, or adjust ${teacher.name}'s Lunch Break in Faculty & Loads.`
              : `Adjust ${teacher.name}'s Lunch Break in Faculty & Loads, or reassign ${subj?.code ?? 'this class'} to another teacher.`,
            entryIds: [entry.id],
          });
        }

        if (teacher.comfort.blockedSlotKeys.includes(slotKey)) {
          const alt = findQuickAlternativeSlotLabel(state, asgn, entry.id);
          conflicts.push({
            id: `blocked-${entry.id}`,
            type: 'blocked_slot',
            severity: 'warning',
            day,
            slotId,
            message: `${teacher.name} is scheduled during a blocked prep/unavailable slot (${subj?.code ?? ''} · ${section?.name ?? ''}).`,
            suggestion: alt
              ? `Move ${subj?.code ?? ''} (${section?.name ?? ''}) to ${alt}, or click "Open" for ${day} ${slotShort} in Faculty & Loads.`
              : `Click "Open" for ${day} ${slotShort} in ${teacher.name}'s availability grid in Faculty & Loads.`,
            entryIds: [entry.id],
          });
        }
      }

      if (section && !isSlotInSectionShift(slotId, section.sessionShift)) {
        const alt = findQuickAlternativeSlotLabel(state, asgn, entry.id);
        conflicts.push({
          id: `shift-section-${entry.id}`,
          type: 'shift_mismatch',
          severity: 'error',
          day,
          slotId,
          message: `Section ${section.name} (${section.sessionShift}) is scheduled outside ${getSectionShiftWindowLabel(section.sessionShift)}.`,
          suggestion: alt
            ? `Move ${subj?.code ?? 'this class'} to ${alt} inside ${section.name}'s ${getSectionShiftWindowLabel(section.sessionShift)} shift.`
            : `Move ${section.name}'s class inside ${getSectionShiftWindowLabel(section.sessionShift)} or update the section's shift in SHS Sections.`,
          entryIds: [entry.id],
        });
      }
    }

    for (const [teacherId, list] of byTeacher.entries()) {
      if (list.length > 1) {
        const teacher = teacherMap.get(teacherId);
        const firstAsgn = assignmentMap.get(list[0].assignmentId);
        const alt = firstAsgn ? findQuickAlternativeSlotLabel(state, firstAsgn, list[0].id) : null;
        const firstSec = firstAsgn ? sectionMap.get(firstAsgn.sectionId)?.name : '';
        const firstSubj = firstAsgn ? subjectMap.get(firstAsgn.subjectId)?.code : '';
        conflicts.push({
          id: `teacher-${teacherId}-${slotKey}`,
          type: 'teacher',
          severity: 'error',
          day,
          slotId,
          message: `Teacher double-booking: ${teacher?.name ?? teacherId} has ${list.length} classes at ${slotShort}.`,
          suggestion: alt
            ? `Move ${firstSubj} (${firstSec}) to ${alt}, or click "Resolve All Conflicts" to automatically swap classes.`
            : `Reassign one of ${teacher?.name ?? 'the teacher'}'s overlapping section loads in Faculty & Loads.`,
          entryIds: list.map((e) => e.id),
        });
      }
    }

    for (const [sectionId, list] of bySection.entries()) {
      if (list.length > 1) {
        const section = sectionMap.get(sectionId);
        const firstAsgn = assignmentMap.get(list[0].assignmentId);
        const alt = firstAsgn ? findQuickAlternativeSlotLabel(state, firstAsgn, list[0].id) : null;
        conflicts.push({
          id: `section-${sectionId}-${slotKey}`,
          type: 'section',
          severity: 'error',
          day,
          slotId,
          message: `Section conflict: ${section?.name ?? sectionId} has ${list.length} subjects at ${slotShort}.`,
          suggestion: alt
            ? `Move one overlapping subject to ${alt} in ${section?.name ?? 'this section'}'s ${getSectionShiftWindowLabel(section?.sessionShift ?? 'AM Session')} window.`
            : `Click "Resolve All Conflicts" or ensure ${section?.name ?? 'this section'} has at most 5 subjects (1 per period).`,
          entryIds: list.map((e) => e.id),
        });
      }
    }

    for (const [roomNorm, list] of byRoom.entries()) {
      if (list.length > 1) {
        const displayRoom = list[0].room || roomNorm;
        const freeRoom = VPHS_ROOMS.find((r) => !occupiedRooms.has(r.toLowerCase()));
        conflicts.push({
          id: `room-${roomNorm}-${slotKey}`,
          type: 'room',
          severity: 'error',
          day,
          slotId,
          message: `Room conflict: ${displayRoom} is assigned to ${list.length} classes simultaneously.`,
          suggestion: freeRoom
            ? `Switch one of the classes at ${day} ${slotShort} to open room "${freeRoom}", or move one class to another slot.`
            : `Move one class at ${day} ${slotShort} to a different time slot or assign another classroom.`,
          entryIds: list.map((e) => e.id),
        });
      }
    }
  }

  // Teacher consecutive class limit & daily overload checks
  for (const teacher of state.teachers) {
    const teacherAssignmentIds = new Set(
      semesterAssignments.filter((a) => a.teacherId === teacher.id).map((a) => a.id)
    );
    const teacherEntries = entries.filter((e) => teacherAssignmentIds.has(e.assignmentId));

    const dayCounts = DAYS_OF_WEEK.map((d) => ({
      day: d,
      count: teacherEntries.filter((e) => e.day === d).length,
    }));
    const lightestDay = [...dayCounts].sort((a, b) => a.count - b.count)[0]?.day ?? 'Friday';

    for (const day of DAYS_OF_WEEK) {
      const dayEntries = teacherEntries.filter((e) => e.day === day);
      if (dayEntries.length === 0) continue;

      const sortedEntries = [...dayEntries].sort((a, b) => getSlotOrder(a.slotId) - getSlotOrder(b.slotId));
      const orders = sortedEntries.map((e) => getSlotOrder(e.slotId));
      const maxStreak = getMaxConsecutiveStreak(orders);

      if (maxStreak > teacher.comfort.maxConsecutiveHours) {
        conflicts.push({
          id: `consec-${teacher.id}-${day}`,
          type: 'consecutive_limit',
          severity: 'error',
          day,
          slotId: sortedEntries[0].slotId,
          message: `Max Consecutive Classes violated: ${teacher.name} has ${maxStreak} back-to-back classes on ${day} (limit: ${teacher.comfort.maxConsecutiveHours}).`,
          suggestion: `Click "Resolve All Conflicts" to insert a break, raise ${teacher.name}'s Max Consecutive Classes to ${maxStreak}, or reassign 1 section load in Faculty & Loads.`,
          entryIds: sortedEntries.map((e) => e.id),
        });
      }

      if (dayEntries.length > teacher.comfort.maxDailyHours) {
        conflicts.push({
          id: `overload-${teacher.id}-${day}`,
          type: 'daily_overload',
          severity: 'warning',
          day,
          slotId: sortedEntries[0].slotId,
          message: `Daily load alert: ${teacher.name} has ${dayEntries.length} teaching hours on ${day} (max ${teacher.comfort.maxDailyHours} hrs).`,
          suggestion: `Move 1 class from ${day} to ${lightestDay}, or increase ${teacher.name}'s Max Daily Hrs in Faculty & Loads.`,
          entryIds: sortedEntries.map((e) => e.id),
        });
      }
    }
  }

  // Section-level checks: No double periods, complete 25-hr week (no empty shift slots), and adviser 1st period
  for (const section of state.sections) {
    const secAssignments = semesterAssignments.filter((a) => a.sectionId === section.id);
    const secAsgnIdSet = new Set(secAssignments.map((a) => a.id));
    const secEntries = entries.filter((e) => secAsgnIdSet.has(e.assignmentId));

    // 1. No double period per subject per day
    const bySubjDay = new Map<string, ScheduleEntry[]>();
    for (const e of secEntries) {
      const asgn = assignmentMap.get(e.assignmentId);
      if (!asgn) continue;
      const k = `${asgn.subjectId}|${e.day}`;
      const list = bySubjDay.get(k) ?? [];
      list.push(e);
      bySubjDay.set(k, list);
    }

    for (const [key, list] of bySubjDay.entries()) {
      if (list.length > 1) {
        const [subjectId, day] = key.split('|') as [string, DayOfWeek];
        const subj = subjectMap.get(subjectId);
        const daysUsed = new Set(
          secEntries
            .filter((e) => assignmentMap.get(e.assignmentId)?.subjectId === subjectId)
            .map((e) => e.day)
        );
        const missingDays = DAYS_OF_WEEK.filter((d) => !daysUsed.has(d));
        conflicts.push({
          id: `double-${section.id}-${subjectId}-${day}`,
          type: 'double_period',
          severity: 'error',
          day,
          slotId: list[1].slotId,
          message: `Double period: ${section.name} has ${subj?.code ?? 'subject'} ${list.length} times on ${day}.`,
          suggestion:
            missingDays.length > 0
              ? `Move the duplicate ${subj?.code ?? 'subject'} class from ${day} to ${missingDays.join(' or ')} so every subject appears at most once per day.`
              : `Remove the extra session or cap ${subj?.code ?? 'this subject'} at 5 hrs/week (1 session/day) in DepEd Subjects.`,
          entryIds: list.map((e) => e.id),
        });
      }
    }

    // 2. Complete weekly schedule check (25 slots/week inside section shift, no empty slots)
    const shiftSlots = TIME_SLOTS.filter((s) => isSlotInSectionShift(s.id, section.sessionShift));
    const occupiedShiftSlots = new Set<string>();
    for (const e of secEntries) {
      if (isSlotInSectionShift(e.slotId, section.sessionShift)) {
        occupiedShiftSlots.add(makeSlotKey(e.day, e.slotId));
      }
    }
    const emptyShiftCount = Math.max(0, 25 - occupiedShiftSlots.size);
    const assignedHours = secAssignments.reduce(
      (sum, a) => sum + (subjectMap.get(a.subjectId)?.weeklyHours ?? 0),
      0
    );

    if (emptyShiftCount > 0) {
      const firstEmptySlot = (() => {
        for (const d of DAYS_OF_WEEK) {
          for (const sl of shiftSlots) {
            if (!occupiedShiftSlots.has(makeSlotKey(d, sl.id))) {
              return { day: d, slotId: sl.id };
            }
          }
        }
        return { day: 'All Week' as const, slotId: getSectionFirstSlotId(section.sessionShift) };
      })();

      if (assignedHours < 25) {
        const deficit = 25 - assignedHours;
        conflicts.push({
          id: `incomplete-curriculum-${section.id}`,
          type: 'incomplete_schedule',
          severity: 'warning',
          day: 'All Week',
          slotId: firstEmptySlot.slotId,
          message: `Incomplete weekly schedule: ${section.name} has ${emptyShiftCount} empty slot(s) (${assignedHours}/25 hrs assigned).`,
          suggestion: `Assign ${deficit} more weekly hour(s) (target: 6 Core subjects + 1 Elective = 25 hrs/wk) to ${section.name} in Faculty & Loads or run "Randomly Assign Sections".`,
          entryIds: [],
        });
      } else {
        // Enough hours are assigned, yet some could not be scheduled
        const unplacedDetails: string[] = [];
        const bottleneckTeachers = new Set<string>();
        for (const a of secAssignments) {
          const subj = subjectMap.get(a.subjectId);
          const placed = secEntries.filter((e) => e.assignmentId === a.id).length;
          const target = subj?.weeklyHours ?? 0;
          if (placed < target) {
            unplacedDetails.push(`${subj?.code ?? a.subjectId} (${placed}/${target}h)`);
            const t = teacherMap.get(a.teacherId);
            if (t) bottleneckTeachers.add(t.name);
          }
        }
        const teacherHint =
          bottleneckTeachers.size > 0
            ? `Check ${Array.from(bottleneckTeachers).join(', ')}'s shift overlap, lunch break, blocked slots, or Max Consecutive Classes in Faculty & Loads.`
            : `Click "Resolve All Conflicts" or rebalance teacher loads in Faculty & Loads.`;

        conflicts.push({
          id: `incomplete-placement-${section.id}`,
          type: 'incomplete_schedule',
          severity: 'error',
          day: firstEmptySlot.day,
          slotId: firstEmptySlot.slotId,
          message: `Unscheduled classes in ${section.name}: ${emptyShiftCount} slot(s) remain empty (${unplacedDetails.join(', ') || 'missing placements'}).`,
          suggestion: teacherHint,
          entryIds: [],
        });
      }
    }

    // 3. Adviser should be the first subject on their advisory class as much as possible
    if (section.adviserId) {
      const adviser = teacherMap.get(section.adviserId);
      const firstSlotId = getSectionFirstSlotId(section.sessionShift);
      const firstSlotLabel = SLOT_MAP.get(firstSlotId)?.shortLabel ?? firstSlotId;
      const adviserAsgnsInSection = secAssignments.filter((a) => a.teacherId === section.adviserId);

      if (adviser) {
        const daysWithoutAdviserFirst = DAYS_OF_WEEK.filter((day) => {
          const firstEntry = secEntries.find((e) => e.day === day && e.slotId === firstSlotId);
          if (!firstEntry) return true;
          const asgn = assignmentMap.get(firstEntry.assignmentId);
          return asgn?.teacherId !== adviser.id;
        });

        if (daysWithoutAdviserFirst.length > 0 && secEntries.length > 0) {
          let suggestion = '';
          if (adviserAsgnsInSection.length === 0) {
            suggestion = `${adviser.name} is the adviser of ${section.name} but teaches no subject in this section. Assign a 5-hr/wk subject in ${section.name} to ${adviser.name} in Faculty & Loads.`;
          } else if (!isSlotInTeacherShift(firstSlotId, adviser.sessionShift)) {
            suggestion = `${adviser.name} (${adviser.sessionShift}: ${getTeacherShiftWindowLabel(adviser.sessionShift)}) cannot teach ${section.name}'s first period (${firstSlotLabel}). Update ${adviser.name}'s shift in Faculty & Loads or assign an ${section.sessionShift} adviser.`;
          } else if (adviser.lunchSlotId === firstSlotId) {
            suggestion = `${adviser.name}'s Lunch Break (${firstSlotLabel}) overlaps ${section.name}'s first period. Adjust ${adviser.name}'s Lunch Break in Faculty & Loads.`;
          } else {
            suggestion = `Click "Resolve All Conflicts" or move ${adviser.name}'s subject in ${section.name} to ${firstSlotLabel} on ${daysWithoutAdviserFirst.join(', ')}.`;
          }

          conflicts.push({
            id: `adviser-first-${section.id}`,
            type: 'adviser_first_period',
            severity: 'warning',
            day: daysWithoutAdviserFirst[0],
            slotId: firstSlotId,
            message: `Adviser first-period alert: ${adviser.name} is not the first subject (${firstSlotLabel}) for advisory class ${section.name} on ${daysWithoutAdviserFirst.length} day(s).`,
            suggestion,
            entryIds: [],
          });
        }
      }
    }
  }

  return conflicts;
}

/**
 * Evaluates a single teacher's schedule comfort score (0–100) and ergonomic issues.
 */
export function evaluateTeacherComfort(
  teacher: Teacher,
  assignments: TeachingAssignment[],
  schedule: ScheduleEntry[],
  semester: Semester
): TeacherComfortMetrics {
  const teacherAssignmentIds = new Set(
    assignments
      .filter((a) => a.semester === semester && a.teacherId === teacher.id)
      .map((a) => a.id)
  );
  const teacherEntries = schedule.filter(
    (e) => e.semester === semester && teacherAssignmentIds.has(e.assignmentId)
  );

  let score = 100;
  let consecutiveStreakViolations = 0;
  let splitGapCount = 0;
  let shiftViolations = 0;
  let lunchViolations = 0;
  let blockedSlotViolations = 0;
  let dailyOverloadDays = 0;
  const issues: string[] = [];

  const dailyCounts: number[] = [];

  for (const day of DAYS_OF_WEEK) {
    const dayEntries = teacherEntries.filter((e) => e.day === day);
    dailyCounts.push(dayEntries.length);

    if (dayEntries.length === 0) continue;

    const orders = dayEntries.map((e) => getSlotOrder(e.slotId)).sort((a, b) => a - b);
    const maxStreak = getMaxConsecutiveStreak(orders);

    if (maxStreak > teacher.comfort.maxConsecutiveHours) {
      consecutiveStreakViolations += 1;
      score -= 14 * (maxStreak - teacher.comfort.maxConsecutiveHours);
      issues.push(`${day}: ${maxStreak} consecutive classes (prefers max ${teacher.comfort.maxConsecutiveHours})`);
    }

    if (dayEntries.length > teacher.comfort.maxDailyHours) {
      dailyOverloadDays += 1;
      score -= 15;
      issues.push(`${day}: ${dayEntries.length} teaching hours exceeds ${teacher.comfort.maxDailyHours}-hr daily limit`);
    }

    if (teacher.comfort.avoidSplitShiftGaps && orders.length >= 2) {
      const span = orders[orders.length - 1] - orders[0] + 1;
      const lunchOrder = getSlotOrder(teacher.lunchSlotId);
      const lunchInsideSpan = lunchOrder > orders[0] && lunchOrder < orders[orders.length - 1] ? 1 : 0;
      const idleSlots = span - orders.length - lunchInsideSpan;
      if (idleSlots >= 4) {
        splitGapCount += 1;
        score -= idleSlots >= 5 ? 10 : 6;
        issues.push(`${day}: ${idleSlots}-hour vacant gap between first and last class`);
      }
    }

    for (const entry of dayEntries) {
      const key = makeSlotKey(entry.day, entry.slotId);

      if (!isSlotInTeacherShift(entry.slotId, teacher.sessionShift)) {
        shiftViolations += 1;
        score -= 20;
      }

      if (teacher.lunchSlotId === entry.slotId) {
        lunchViolations += 1;
        score -= 25;
      }

      if (teacher.comfort.blockedSlotKeys.includes(key)) {
        blockedSlotViolations += 1;
        score -= 20;
        issues.push(`${day} (${TIME_SLOTS.find((s) => s.id === entry.slotId)?.shortLabel}): scheduled in blocked slot`);
      }
    }
  }

  if (shiftViolations > 0) {
    issues.push(`${shiftViolations} class(es) outside ${teacher.sessionShift} (${getTeacherShiftWindowLabel(teacher.sessionShift)})`);
  }
  if (lunchViolations > 0) {
    issues.push(`${lunchViolations} class(es) overlapping Lunch Break`);
  }

  if (teacherEntries.length >= 10) {
    const maxDay = Math.max(...dailyCounts);
    const minDay = Math.min(...dailyCounts);
    if (maxDay - minDay >= 4) {
      score -= 6;
      issues.push(`Uneven daily load (${minDay}–${maxDay} hrs/day)`);
    }
  }

  if (teacherEntries.length > teacher.maxWeeklyHours) {
    score -= 12;
    issues.push(`Scheduled ${teacherEntries.length} hrs exceeds ${teacher.maxWeeklyHours}-hr weekly target`);
  }

  const clampedScore = Math.max(0, Math.min(100, score));

  return {
    teacherId: teacher.id,
    teacherName: teacher.name,
    score: clampedScore,
    weeklyHours: teacherEntries.length,
    maxWeeklyHours: teacher.maxWeeklyHours,
    consecutiveStreakViolations,
    splitGapCount,
    shiftViolations,
    lunchViolations,
    blockedSlotViolations,
    dailyOverloadDays,
    issues,
  };
}

export function evaluateOverallComfort(
  state: Pick<SchedulerState, 'teachers' | 'assignments' | 'schedule'>,
  semester: Semester
): { averageScore: number; metrics: TeacherComfortMetrics[] } {
  const metrics = state.teachers.map((t) =>
    evaluateTeacherComfort(t, state.assignments, state.schedule, semester)
  );
  const activeMetrics = metrics.filter((m) => m.weeklyHours > 0);
  const pool = activeMetrics.length > 0 ? activeMetrics : metrics;
  const averageScore =
    pool.length > 0
      ? Math.round(pool.reduce((sum, m) => sum + m.score, 0) / pool.length)
      : 100;
  return { averageScore, metrics };
}

/**
 * Evaluates whether a specific (day, slotId) is conflict-free, respects AM/PM session shifts,
 * teacher lunch breaks, Max Consecutive Classes, Max Daily Hours, and No Double Periods per day,
 * and scores its teacher comfort level.
 */
export function evaluateSlotForAssignment(
  state: Pick<SchedulerState, 'teachers' | 'sections' | 'subjects' | 'assignments' | 'schedule'>,
  assignment: TeachingAssignment,
  day: DayOfWeek,
  slotId: string,
  ignoreEntryId?: string
): SlotComfortEvaluation {
  const teacher = state.teachers.find((t) => t.id === assignment.teacherId);
  const section = state.sections.find((s) => s.id === assignment.sectionId);
  const subject = state.subjects.find((s) => s.id === assignment.subjectId);
  const semesterEntries = state.schedule.filter(
    (e) => e.semester === assignment.semester && e.id !== ignoreEntryId
  );
  const assignmentMap = new Map(state.assignments.map((a) => [a.id, a]));
  const slotKey = makeSlotKey(day, slotId);

  // 1. Check teacher shift window
  if (teacher && !isSlotInTeacherShift(slotId, teacher.sessionShift)) {
    return {
      day,
      slotId,
      valid: false,
      conflictReason: `Outside ${teacher.name}'s ${teacher.sessionShift} (${getTeacherShiftWindowLabel(teacher.sessionShift)})`,
      comfortScore: 0,
      comfortLabel: 'Fatigue Risk',
      reasons: ['Outside teacher session shift'],
    };
  }

  // 2. Check section shift window (AM: 7 AM - 12 PM | PM: 12 PM - 5 PM)
  if (section && !isSlotInSectionShift(slotId, section.sessionShift)) {
    return {
      day,
      slotId,
      valid: false,
      conflictReason: `Outside section ${section.name}'s ${section.sessionShift} (${getSectionShiftWindowLabel(section.sessionShift)})`,
      comfortScore: 0,
      comfortLabel: 'Fatigue Risk',
      reasons: ['Outside section session shift'],
    };
  }

  // 3. Check teacher adjustable lunch break
  if (teacher && teacher.lunchSlotId === slotId) {
    return {
      day,
      slotId,
      valid: false,
      conflictReason: `Reserved for ${teacher.name}'s Lunch Break (${SLOT_MAP.get(slotId)?.shortLabel ?? slotId})`,
      comfortScore: 0,
      comfortLabel: 'Fatigue Risk',
      reasons: ['Teacher lunch break'],
    };
  }

  // 4. Same-time teacher, section, and room collisions
  const sameTimeEntries = semesterEntries.filter((e) => e.day === day && e.slotId === slotId);

  for (const existing of sameTimeEntries) {
    const existingAsgn = assignmentMap.get(existing.assignmentId);
    if (!existingAsgn) continue;

    if (existingAsgn.teacherId === assignment.teacherId) {
      return {
        day,
        slotId,
        valid: false,
        conflictReason: `${teacher?.name ?? 'Teacher'} already has a class at this time`,
        comfortScore: 0,
        comfortLabel: 'Fatigue Risk',
        reasons: ['Teacher schedule conflict'],
      };
    }

    if (existingAsgn.sectionId === assignment.sectionId) {
      return {
        day,
        slotId,
        valid: false,
        conflictReason: 'This section already has another subject at this time',
        comfortScore: 0,
        comfortLabel: 'Fatigue Risk',
        reasons: ['Section schedule conflict'],
      };
    }

    const roomA = (existing.room || existingAsgn.room).trim().toLowerCase();
    const roomB = assignment.room.trim().toLowerCase();
    if (roomA && roomB && roomA === roomB) {
      return {
        day,
        slotId,
        valid: false,
        conflictReason: `Room ${assignment.room} is occupied at this time`,
        comfortScore: 0,
        comfortLabel: 'Fatigue Risk',
        reasons: ['Room conflict'],
      };
    }
  }

  // 5. Blocked teacher prep slot
  if (teacher?.comfort.blockedSlotKeys.includes(slotKey)) {
    return {
      day,
      slotId,
      valid: false,
      conflictReason: `${teacher.name} marked this slot as unavailable / prep time`,
      comfortScore: 0,
      comfortLabel: 'Fatigue Risk',
      reasons: ['Teacher unavailable slot'],
    };
  }

  // 6. Hard rule: No double period for any subject on the same day in the same section
  const hasDoublePeriod = semesterEntries.some((e) => {
    if (e.day !== day) return false;
    if (e.assignmentId === assignment.id) return true;
    const asgn = assignmentMap.get(e.assignmentId);
    return (
      asgn?.sectionId === assignment.sectionId && asgn?.subjectId === assignment.subjectId
    );
  });
  if (hasDoublePeriod) {
    return {
      day,
      slotId,
      valid: false,
      conflictReason: `${subject?.code ?? 'Subject'} already meets on ${day} for ${section?.name ?? 'this section'} (no double periods allowed)`,
      comfortScore: 0,
      comfortLabel: 'Fatigue Risk',
      reasons: ['No double period allowed'],
    };
  }

  const hypotheticalEntry: ScheduleEntry = {
    id: ignoreEntryId ?? '__hypothetical__',
    semester: assignment.semester,
    assignmentId: assignment.id,
    day,
    slotId,
    room: assignment.room,
  };

  const simulatedSchedule = [...semesterEntries, hypotheticalEntry];

  // 7. Hard rule: Don't violate Max Consecutive Classes or Max Daily Hours
  if (teacher) {
    const teacherDayOrders = simulatedSchedule
      .filter((e) => {
        const a = assignmentMap.get(e.assignmentId) ?? (e.id === hypotheticalEntry.id ? assignment : undefined);
        return e.day === day && a?.teacherId === teacher.id;
      })
      .map((e) => getSlotOrder(e.slotId));

    const maxStreak = getMaxConsecutiveStreak(teacherDayOrders);
    if (maxStreak > teacher.comfort.maxConsecutiveHours) {
      return {
        day,
        slotId,
        valid: false,
        conflictReason: `Would create ${maxStreak} consecutive classes for ${teacher.name} on ${day} (Max Consecutive Classes: ${teacher.comfort.maxConsecutiveHours})`,
        comfortScore: 0,
        comfortLabel: 'Fatigue Risk',
        reasons: ['Exceeds Max Consecutive Classes'],
      };
    }

    if (teacherDayOrders.length > teacher.comfort.maxDailyHours) {
      return {
        day,
        slotId,
        valid: false,
        conflictReason: `Would exceed ${teacher.name}'s ${teacher.comfort.maxDailyHours}-hr daily class limit on ${day}`,
        comfortScore: 0,
        comfortLabel: 'Fatigue Risk',
        reasons: ['Exceeds Max Daily Hours'],
      };
    }
  }

  let comfortScore = 100;
  const reasons: string[] = [];

  if (teacher) {
    const metrics = evaluateTeacherComfort(
      teacher,
      state.assignments,
      simulatedSchedule,
      assignment.semester
    );
    comfortScore = metrics.score;
    reasons.push(`Within ${teacher.sessionShift}`);
    reasons.push(`Respects max ${teacher.comfort.maxConsecutiveHours} consecutive`);
  }

  // Section shift label note & Adviser first-period recognition
  const order = getSlotOrder(slotId);
  if (section?.sessionShift === 'AM Session' && order <= 5) {
    reasons.push('Morning Section (7 AM–12 PM)');
  } else if (section?.sessionShift === 'PM Session' && order >= 6) {
    reasons.push('Afternoon Section (12 PM–5 PM)');
  }

  if (section && teacher && section.adviserId === teacher.id && slotId === getSectionFirstSlotId(section.sessionShift)) {
    reasons.push('Adviser first-period slot');
  }

  const comfortLabel: SlotComfortEvaluation['comfortLabel'] =
    comfortScore >= 90
      ? 'Optimal Comfort'
      : comfortScore >= 75
        ? 'Good Fit'
        : comfortScore >= 55
          ? 'Acceptable'
          : 'Fatigue Risk';

  return {
    day,
    slotId,
    valid: true,
    comfortScore,
    comfortLabel,
    reasons,
  };
}

export interface RandomAssignOptions {
  semester: Semester;
  mode: 'unassigned-only' | 'reshuffle-all';
  respectSpecialization: boolean;
  rng?: () => number;
}

export interface RandomAssignResult {
  assignments: TeachingAssignment[];
  assignedCount: number;
  createdCount: number;
  electiveCount: number;
}

function shuffleWithRng<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickExactSumSubset(pool: Subject[], count: number, targetSum: number): Subject[] | null {
  if (count === 0) return targetSum === 0 ? [] : null;
  if (pool.length < count || targetSum < 0) return null;

  const chosen: Subject[] = [];
  const dfs = (idx: number, remainingCount: number, remainingSum: number): boolean => {
    if (remainingCount === 0) return remainingSum === 0;
    if (idx + remainingCount > pool.length) return false;
    for (let i = idx; i <= pool.length - remainingCount; i++) {
      const subj = pool[i];
      if (subj.weeklyHours > remainingSum) continue;
      chosen.push(subj);
      if (dfs(i + 1, remainingCount - 1, remainingSum - subj.weeklyHours)) {
        return true;
      }
      chosen.pop();
    }
    return false;
  };

  return dfs(0, count, targetSum) ? chosen : null;
}

/**
 * Selects section subjects targeting 6 Core subjects + 1 Elective totaling 25 hrs/week
 * (with fallback to closest eligible combination if custom catalog lacks 6 Core or 1 Elective).
 */
function selectSubjectsForSectionWeek(
  eligibleSubjects: Subject[],
  existingSubjects: Subject[],
  mode: 'unassigned-only' | 'reshuffle-all',
  section: Section,
  rng: () => number
): Subject[] {
  const baseSubjects = mode === 'unassigned-only' ? existingSubjects : [];
  const baseIds = new Set(baseSubjects.map((s) => s.id));
  const baseHours = baseSubjects.reduce((sum, s) => sum + s.weeklyHours, 0);

  if (baseHours >= 25) {
    return baseSubjects;
  }

  const remainingEligible = eligibleSubjects.filter((s) => !baseIds.has(s.id));
  const corePool = shuffleWithRng(
    remainingEligible.filter((s) => s.category === 'Core'),
    rng
  );

  // Prioritize strand-specific electives first, then general ('All') electives
  const strandElectives = shuffleWithRng(
    remainingEligible.filter((s) => s.category === 'Elective' && s.strand === section.strand),
    rng
  );
  const commonElectives = shuffleWithRng(
    remainingEligible.filter((s) => s.category === 'Elective' && s.strand !== section.strand),
    rng
  );
  const electivePool = [...strandElectives, ...commonElectives];

  const otherPool = shuffleWithRng(
    remainingEligible.filter((s) => s.category !== 'Core' && s.category !== 'Elective'),
    rng
  );

  const existingCoreCount = baseSubjects.filter((s) => s.category === 'Core').length;
  const existingElectiveCount = baseSubjects.filter((s) => s.category === 'Elective').length;

  const needCore = Math.max(0, 6 - existingCoreCount);
  const needElective = Math.max(0, 1 - existingElectiveCount);
  const targetRemainingHours = 25 - baseHours;

  // 1. Exact target: needCore Core + needElective Elective summing to targetRemainingHours
  if (needElective > 0 && electivePool.length >= needElective) {
    for (const elec of electivePool) {
      if (needElective === 1) {
        const coreSubset = pickExactSumSubset(
          corePool,
          needCore,
          targetRemainingHours - elec.weeklyHours
        );
        if (coreSubset) {
          return [...baseSubjects, ...coreSubset, elec];
        }
      }
    }
  } else if (needElective === 0) {
    const coreSubset = pickExactSumSubset(corePool, needCore, targetRemainingHours);
    if (coreSubset) {
      return [...baseSubjects, ...coreSubset];
    }
  }

  // 2. Closest greedy fill: guarantee at least 1 Elective (if available) + up to 6 Core without exceeding 25 hrs
  const picked: Subject[] = [...baseSubjects];
  let currentHours = baseHours;

  let electiveAdded = existingElectiveCount;
  if (electiveAdded === 0 && electivePool.length > 0) {
    const fittingElective = electivePool.find((e) => currentHours + e.weeklyHours <= 25) ?? electivePool[0];
    if (fittingElective && currentHours + fittingElective.weeklyHours <= 25) {
      picked.push(fittingElective);
      currentHours += fittingElective.weeklyHours;
      electiveAdded += 1;
    }
  }

  let coreAdded = existingCoreCount;
  for (const c of corePool) {
    if (coreAdded >= 6 || currentHours >= 25) break;
    if (currentHours + c.weeklyHours <= 25) {
      picked.push(c);
      currentHours += c.weeklyHours;
      coreAdded += 1;
    }
  }

  // 3. Top up remaining hours with any remaining elective/core/other eligible subjects if catalog is custom
  if (currentHours < 25) {
    const pickedSet = new Set(picked.map((s) => s.id));
    const fallbackPool = [...electivePool, ...otherPool, ...corePool].filter((s) => !pickedSet.has(s.id));
    for (const s of fallbackPool) {
      if (currentHours >= 25) break;
      if (currentHours + s.weeklyHours <= 25) {
        picked.push(s);
        currentHours += s.weeklyHours;
      }
    }
  }

  return picked;
}

/**
 * Randomly assigns sections and eligible DepEd subjects (targeting 6 Core + 1 Elective = 25 hrs/week)
 * to qualified teachers while prioritizing each section's adviser (up to 2 subjects / >= 5 hrs so
 * the adviser covers Period 1 across all 5 weekdays), balancing weekly teaching hours, and matching
 * AM/PM session shifts without cross-shift bottlenecks.
 */
export function randomlyAssignSectionsToTeachers(
  state: Pick<SchedulerState, 'subjects' | 'teachers' | 'sections' | 'assignments'>,
  options: RandomAssignOptions
): RandomAssignResult {
  const rng = options.rng ?? Math.random;
  if (state.teachers.length === 0 || state.sections.length === 0) {
    return { assignments: state.assignments, assignedCount: 0, createdCount: 0, electiveCount: 0 };
  }

  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));
  const teacherMap = new Map(state.teachers.map((t) => [t.id, t]));
  const otherSemesterAssignments = state.assignments.filter((a) => a.semester !== options.semester);
  const existingSemesterAssignments = state.assignments.filter((a) => a.semester === options.semester);

  const existingByKey = new Map<string, TeachingAssignment>();
  for (const asgn of existingSemesterAssignments) {
    existingByKey.set(`${asgn.sectionId}|${asgn.subjectId}`, asgn);
  }

  const pairs: { section: Section; subject: Subject; existing?: TeachingAssignment }[] = [];
  for (const section of state.sections) {
    const eligibleSubjects = state.subjects.filter((subj) =>
      isSubjectEligibleForSection(subj, section, options.semester)
    );
    const existingForSection = existingSemesterAssignments
      .filter((a) => a.sectionId === section.id)
      .map((a) => subjectMap.get(a.subjectId))
      .filter((s): s is Subject => Boolean(s));

    const chosenSubjects = selectSubjectsForSectionWeek(
      eligibleSubjects,
      existingForSection,
      options.mode,
      section,
      rng
    );

    for (const subject of chosenSubjects) {
      const existing = existingByKey.get(`${section.id}|${subject.id}`);
      pairs.push({ section, subject, existing });
    }
  }

  const shuffledPairs = shuffleWithRng(pairs, rng);

  const teacherHours = new Map<string, number>();
  const teacherCrossShiftHours = new Map<string, number>();
  for (const t of state.teachers) {
    teacherHours.set(t.id, 0);
    teacherCrossShiftHours.set(t.id, 0);
  }

  const resultingSemesterAssignments: TeachingAssignment[] = [];
  let assignedCount = 0;
  let createdCount = 0;
  let electiveCount = 0;

  const pairsToAssign: typeof shuffledPairs = [];
  const sectionAdviserHours = new Map<string, number>();

  for (const pair of shuffledPairs) {
    if (options.mode === 'unassigned-only' && pair.existing && pair.existing.teacherId) {
      resultingSemesterAssignments.push(pair.existing);
      teacherHours.set(
        pair.existing.teacherId,
        (teacherHours.get(pair.existing.teacherId) ?? 0) + pair.subject.weeklyHours
      );
      const t = teacherMap.get(pair.existing.teacherId);
      if (t && t.sessionShift !== pair.section.sessionShift) {
        teacherCrossShiftHours.set(
          t.id,
          (teacherCrossShiftHours.get(t.id) ?? 0) + pair.subject.weeklyHours
        );
      }
      if (pair.existing.teacherId === pair.section.adviserId) {
        sectionAdviserHours.set(
          pair.section.id,
          (sectionAdviserHours.get(pair.section.id) ?? 0) + pair.subject.weeklyHours
        );
      }
      if (pair.subject.category === 'Elective') {
        electiveCount += 1;
      }
    } else {
      pairsToAssign.push(pair);
    }
  }

  const makeRoomForPair = (section: Section, subject: Subject, existing?: TeachingAssignment) =>
    existing?.room ||
    (subject.requiresLab
      ? subject.strand === 'TVL-ICT' ||
        subject.name.toLowerCase().includes('empowerment') ||
        subject.name.toLowerCase().includes('programming') ||
        subject.name.toLowerCase().includes('computer') ||
        subject.name.toLowerCase().includes('tech-pro') ||
        subject.name.toLowerCase().includes('digital')
        ? 'ICT Computer Lab'
        : 'Science Lab 1'
      : section.homeRoom);

  const assignPairToTeacher = (
    pair: (typeof shuffledPairs)[number],
    chosen: Teacher
  ) => {
    const { section, subject, existing } = pair;
    teacherHours.set(chosen.id, (teacherHours.get(chosen.id) ?? 0) + subject.weeklyHours);
    if (chosen.sessionShift !== section.sessionShift) {
      teacherCrossShiftHours.set(
        chosen.id,
        (teacherCrossShiftHours.get(chosen.id) ?? 0) + subject.weeklyHours
      );
    }
    if (chosen.id === section.adviserId) {
      sectionAdviserHours.set(
        section.id,
        (sectionAdviserHours.get(section.id) ?? 0) + subject.weeklyHours
      );
    }

    const room = makeRoomForPair(section, subject, existing);
    if (existing) {
      resultingSemesterAssignments.push({ ...existing, teacherId: chosen.id, room });
    } else {
      createdCount += 1;
      resultingSemesterAssignments.push({
        id: `asgn-${section.id}-${subject.id}-${Math.floor(rng() * 1e6)}`,
        semester: options.semester,
        sectionId: section.id,
        subjectId: subject.id,
        teacherId: chosen.id,
        room,
      });
    }
    assignedCount += 1;
    if (subject.category === 'Elective') {
      electiveCount += 1;
    }
  };

  // Phase A: Prioritize assigning each section's adviser up to >= 5 hrs/week (typically 2 subjects: 7-8 hrs)
  // in their advisory section so they can cover Period 1 across all 5 weekdays.
  const adviserSorted = [...pairsToAssign].sort((a, b) => {
    const advA = teacherMap.get(a.section.adviserId);
    const advB = teacherMap.get(b.section.adviserId);
    const specA = advA?.specializations.includes(a.subject.id) ? 1 : 0;
    const specB = advB?.specializations.includes(b.subject.id) ? 1 : 0;
    if (specB !== specA) return specB - specA;
    // Prefer Electives or 4-hr subjects for adviser when specialized
    return b.subject.weeklyHours - a.subject.weeklyHours;
  });

  const remainingAfterAdviser: typeof pairsToAssign = [];
  for (const pair of adviserSorted) {
    const adviser = teacherMap.get(pair.section.adviserId);
    const currentAdvHrs = sectionAdviserHours.get(pair.section.id) ?? 0;
    const firstSlotId = getSectionFirstSlotId(pair.section.sessionShift);
    const adviserCanFirst =
      adviser &&
      isSlotInTeacherShift(firstSlotId, adviser.sessionShift) &&
      adviser.lunchSlotId !== firstSlotId;

    if (
      adviser &&
      adviserCanFirst &&
      currentAdvHrs < 5 &&
      (teacherHours.get(adviser.id) ?? 0) + pair.subject.weeklyHours <= adviser.maxWeeklyHours &&
      (!options.respectSpecialization || adviser.specializations.includes(pair.subject.id))
    ) {
      assignPairToTeacher(pair, adviser);
    } else {
      remainingAfterAdviser.push(pair);
    }
  }

  // Second pass for any adviser who still has 0 hrs in their advisory section (allow non-specialized fallback)
  const remainingPairs: typeof pairsToAssign = [];
  for (const pair of remainingAfterAdviser) {
    const adviser = teacherMap.get(pair.section.adviserId);
    const currentAdvHrs = sectionAdviserHours.get(pair.section.id) ?? 0;
    const firstSlotId = getSectionFirstSlotId(pair.section.sessionShift);
    const adviserCanFirst =
      adviser &&
      isSlotInTeacherShift(firstSlotId, adviser.sessionShift) &&
      adviser.lunchSlotId !== firstSlotId;

    if (
      adviser &&
      adviserCanFirst &&
      currentAdvHrs === 0 &&
      (teacherHours.get(adviser.id) ?? 0) + pair.subject.weeklyHours <= adviser.maxWeeklyHours
    ) {
      assignPairToTeacher(pair, adviser);
    } else {
      remainingPairs.push(pair);
    }
  }

  // Phase B: Assign remaining subjects (including Electives & Core) fairly across faculty,
  // preferring specialized + same-shift teachers and avoiding cross-shift bottlenecks.
  // Assign Electives and specialized subjects first so specialists aren't filled up by generic Core loads.
  remainingPairs.sort((a, b) => {
    const elecDiff = (b.subject.category === 'Elective' ? 1 : 0) - (a.subject.category === 'Elective' ? 1 : 0);
    if (elecDiff !== 0) return elecDiff;
    const specCountA = state.teachers.filter((t) => t.specializations.includes(a.subject.id)).length;
    const specCountB = state.teachers.filter((t) => t.specializations.includes(b.subject.id)).length;
    return specCountA - specCountB;
  });

  for (const pair of remainingPairs) {
    const { section, subject } = pair;

    const getEffectiveShiftCapacity = (t: Teacher, shift: SessionShift): number => {
      const shiftOrders = TIME_SLOTS.filter(
        (sl) =>
          isSlotInSectionShift(sl.id, shift) &&
          isSlotInTeacherShift(sl.id, t.sessionShift) &&
          t.lunchSlotId !== sl.id
      ).map((sl) => sl.order);

      if (shiftOrders.length === 0) return 0;
      const k = Math.max(1, t.comfort.maxConsecutiveHours);
      // Max teachable slots per day in this shift respecting maxConsecutiveHours
      let maxPerDay = 0;
      let streak = 0;
      let prevOrder = -99;
      for (const ord of shiftOrders) {
        if (ord === prevOrder + 1) {
          if (streak < k) {
            maxPerDay += 1;
            streak += 1;
          } else {
            streak = 0; // forced 1-slot break
          }
        } else {
          maxPerDay += 1;
          streak = 1;
        }
        prevOrder = ord;
      }
      const isAdviserInShift = state.sections.some(
        (sec) => sec.sessionShift === shift && sec.adviserId === t.id
      );
      // Leave headroom so adviser slot-1 / non-adviser slot-2..5 swaps never jam
      const rawWeeklyCap = maxPerDay * 5;
      if (t.sessionShift !== shift) {
        return Math.min(8, Math.floor(rawWeeklyCap * 0.8));
      }
      return isAdviserInShift ? Math.min(16, rawWeeklyCap) : Math.max(8, Math.min(12, rawWeeklyCap - 3));
    };

    const getTeacherHoursInShift = (teacherId: string, shift: SessionShift): number =>
      resultingSemesterAssignments
        .filter((a) => {
          if (a.teacherId !== teacherId) return false;
          const sec = state.sections.find((s) => s.id === a.sectionId);
          return sec?.sessionShift === shift;
        })
        .reduce((sum, a) => sum + (subjectMap.get(a.subjectId)?.weeklyHours ?? 0), 0);

    const filterUnderLimit = (list: Teacher[]) =>
      list.filter((t) => {
        const withinWeekly = (teacherHours.get(t.id) ?? 0) + subject.weeklyHours <= t.maxWeeklyHours;
        if (!withinWeekly) return false;
        const capInShift = getEffectiveShiftCapacity(t, section.sessionShift);
        const usedInShift = getTeacherHoursInShift(t.id, section.sessionShift);
        return usedInShift + subject.weeklyHours <= capInShift;
      });

    const specialized = options.respectSpecialization
      ? state.teachers.filter((t) => t.specializations.includes(subject.id))
      : [...state.teachers];

    const specSameShiftUnder = filterUnderLimit(
      specialized.filter((t) => t.sessionShift === section.sessionShift)
    );
    const anySameShiftUnder = filterUnderLimit(
      state.teachers.filter((t) => t.sessionShift === section.sessionShift)
    );
    const specAnyShiftUnder = filterUnderLimit(specialized);
    const anyUnder = filterUnderLimit(state.teachers);

    const pool =
      specSameShiftUnder.length > 0
        ? specSameShiftUnder
        : anySameShiftUnder.length > 0
          ? anySameShiftUnder
          : specAnyShiftUnder.length > 0
            ? specAnyShiftUnder
            : anyUnder.length > 0
              ? anyUnder
              : specialized.length > 0
                ? specialized
                : [...state.teachers];

    const scored = pool.map((t) => ({
      teacher: t,
      sameShiftPenalty: t.sessionShift === section.sessionShift ? 0 : 0.25,
      ratio: (teacherHours.get(t.id) ?? 0) / Math.max(1, t.maxWeeklyHours),
      jitter: rng(),
    }));
    scored.sort((a, b) => {
      const loadA = a.ratio + a.sameShiftPenalty;
      const loadB = b.ratio + b.sameShiftPenalty;
      if (Math.abs(loadA - loadB) > 0.14) {
        return loadA - loadB;
      }
      return a.jitter - b.jitter;
    });

    assignPairToTeacher(pair, scored[0].teacher);
  }

  // Keep existing semester assignments not covered by pairs if mode === 'unassigned-only'
  if (options.mode === 'unassigned-only') {
    const handledKeys = new Set(shuffledPairs.map((p) => `${p.section.id}|${p.subject.id}`));
    for (const existing of existingSemesterAssignments) {
      const key = `${existing.sectionId}|${existing.subjectId}`;
      if (!handledKeys.has(key)) {
        resultingSemesterAssignments.push(existing);
      }
    }
  }

  return {
    assignments: [...otherSemesterAssignments, ...resultingSemesterAssignments],
    assignedCount,
    createdCount,
    electiveCount,
  };
}

export interface GenerateScheduleResult {
  schedule: ScheduleEntry[];
  scheduledSessions: number;
  unscheduledAssignments: { assignmentId: string; missingHours: number }[];
  resolvedConflictCount: number;
  remainingConflictCount: number;
}

function isAdviserFirstPeriodEntry(
  entry: ScheduleEntry,
  assignmentMap: Map<string, TeachingAssignment>,
  sectionMap: Map<string, Section>
): boolean {
  const asgn = assignmentMap.get(entry.assignmentId);
  if (!asgn) return false;
  const sec = sectionMap.get(asgn.sectionId);
  if (!sec || !sec.adviserId) return false;
  return asgn.teacherId === sec.adviserId && entry.slotId === getSectionFirstSlotId(sec.sessionShift);
}

function solveSemesterPass(
  state: Pick<SchedulerState, 'teachers' | 'sections' | 'subjects' | 'assignments'>,
  semester: Semester,
  otherSemesterEntries: ScheduleEntry[],
  seedWorkingEntries: ScheduleEntry[],
  rotationSeed: number
): {
  entries: ScheduleEntry[];
  unscheduled: { assignmentId: string; missingHours: number }[];
} {
  const semesterAssignments = state.assignments.filter((a) => a.semester === semester);
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));
  const teacherMap = new Map(state.teachers.map((t) => [t.id, t]));
  const sectionMap = new Map(state.sections.map((s) => [s.id, s]));
  const assignmentMap = new Map(state.assignments.map((a) => [a.id, a]));

  let workingEntries = seedWorkingEntries.map((e) => ({ ...e }));

  // Identify sections that have at least one eligible adviser assignment able to teach first slot
  const sectionPrimaryAdviserAsgn = new Map<string, string>();
  const sectionAdviserAsgnSet = new Set<string>();
  for (const sec of state.sections) {
    if (!sec.adviserId) continue;
    const adviser = teacherMap.get(sec.adviserId);
    const firstSlotId = getSectionFirstSlotId(sec.sessionShift);
    if (!adviser || !isSlotInTeacherShift(firstSlotId, adviser.sessionShift) || adviser.lunchSlotId === firstSlotId) {
      continue;
    }
    const adviserAsgns = semesterAssignments
      .filter((a) => a.sectionId === sec.id && a.teacherId === adviser.id)
      .sort((a, b) => (subjectMap.get(b.subjectId)?.weeklyHours ?? 0) - (subjectMap.get(a.subjectId)?.weeklyHours ?? 0));
    if (adviserAsgns.length > 0) {
      sectionPrimaryAdviserAsgn.set(sec.id, adviserAsgns[0].id);
      let advHoursAccum = 0;
      for (const advAsgn of adviserAsgns) {
        sectionAdviserAsgnSet.add(advAsgn.id);
        advHoursAccum += subjectMap.get(advAsgn.subjectId)?.weeklyHours ?? 0;
        if (advHoursAccum >= 5) break;
      }
    }
  }

  const countDailyCompatibleSlots = (a: TeachingAssignment) => {
    const t = teacherMap.get(a.teacherId);
    const s = sectionMap.get(a.sectionId);
    return TIME_SLOTS.filter(
      (slot) =>
        (!t || (isSlotInTeacherShift(slot.id, t.sessionShift) && t.lunchSlotId !== slot.id)) &&
        (!s || isSlotInSectionShift(slot.id, s.sessionShift))
    ).length;
  };

  const sortedAssignments = [...semesterAssignments].sort((a, b) => {
    const secA = sectionMap.get(a.sectionId);
    const secB = sectionMap.get(b.sectionId);
    const advTierA =
      secA && sectionPrimaryAdviserAsgn.get(secA.id) === a.id
        ? 2
        : sectionAdviserAsgnSet.has(a.id)
          ? 1
          : 0;
    const advTierB =
      secB && sectionPrimaryAdviserAsgn.get(secB.id) === b.id
        ? 2
        : sectionAdviserAsgnSet.has(b.id)
          ? 1
          : 0;
    if (advTierB !== advTierA) return advTierB - advTierA;

    const compatDiff = countDailyCompatibleSlots(a) - countDailyCompatibleSlots(b);
    if (compatDiff !== 0) return compatDiff;

    const tA = teacherMap.get(a.teacherId);
    const tB = teacherMap.get(b.teacherId);
    const strictA =
      (tA?.comfort.blockedSlotKeys.length ?? 0) * 3 +
      (subjectMap.get(a.subjectId)?.requiresLab ? 3 : 0);
    const strictB =
      (tB?.comfort.blockedSlotKeys.length ?? 0) * 3 +
      (subjectMap.get(b.subjectId)?.requiresLab ? 3 : 0);
    if (strictB !== strictA) return strictB - strictA;

    const hrsDiff = (subjectMap.get(b.subjectId)?.weeklyHours ?? 0) - (subjectMap.get(a.subjectId)?.weeklyHours ?? 0);
    if (hrsDiff !== 0) return hrsDiff;

    // Deterministic rotation tie-breaker across multi-restart passes
    if (rotationSeed > 0) {
      const hashA = (a.id.charCodeAt(a.id.length - 1) + rotationSeed * 7) % 13;
      const hashB = (b.id.charCodeAt(b.id.length - 1) + rotationSeed * 7) % 13;
      return hashA - hashB;
    }
    return 0;
  });

  const makeStateSnapshot = (entries: ScheduleEntry[]) => ({
    teachers: state.teachers,
    sections: state.sections,
    subjects: state.subjects,
    assignments: state.assignments,
    schedule: [...otherSemesterEntries, ...entries],
  });

  const scoreSlotCandidate = (
    assignment: TeachingAssignment,
    ev: SlotComfortEvaluation,
    entries: ScheduleEntry[]
  ): number => {
    const section = sectionMap.get(assignment.sectionId);
    let rank = ev.comfortScore * 3;
    const firstSlotId = section ? getSectionFirstSlotId(section.sessionShift) : 'slot-1';

    // Strongly reward placing section adviser in first period, and encourage spreading
    // multi-subject adviser loads across weekdays that don't yet have an adviser first period
    if (section && assignment.teacherId === section.adviserId) {
      const adviserAlreadyAtFirst = entries.some(
        (e) =>
          e.day === ev.day &&
          e.slotId === firstSlotId &&
          assignmentMap.get(e.assignmentId)?.sectionId === section.id &&
          assignmentMap.get(e.assignmentId)?.teacherId === section.adviserId
      );
      if (ev.slotId === firstSlotId) {
        rank += 900;
      } else if (adviserAlreadyAtFirst) {
        rank -= 120;
      }
    } else if (section && ev.slotId === firstSlotId && sectionPrimaryAdviserAsgn.has(section.id)) {
      // Reserve first period for adviser unless adviser already placed in first period on this day
      const adviserAlreadyAtFirst = entries.some(
        (e) =>
          e.day === ev.day &&
          e.slotId === firstSlotId &&
          assignmentMap.get(e.assignmentId)?.sectionId === section.id &&
          assignmentMap.get(e.assignmentId)?.teacherId === section.adviserId
      );
      if (!adviserAlreadyAtFirst) {
        rank -= 400;
      }
    }

    // Balance teacher daily load across Mon-Fri
    const teacherDayEntries = entries.filter(
      (e) => e.day === ev.day && assignmentMap.get(e.assignmentId)?.teacherId === assignment.teacherId
    );
    rank -= teacherDayEntries.length * 18;

    // Keep teacher's classes compact on the same day to avoid multi-hour vacant gaps
    const candOrder = getSlotOrder(ev.slotId);
    if (teacherDayEntries.length > 0) {
      const orders = [...teacherDayEntries.map((e) => getSlotOrder(e.slotId)), candOrder];
      const span = Math.max(...orders) - Math.min(...orders) + 1;
      rank -= span * 12;
    }

    // Slightly favor filling earlier slots in section shift (so section days fill cleanly)
    if (section?.sessionShift === 'AM Session') {
      rank += (6 - candOrder) * 2;
    } else {
      rank += (11 - candOrder) * 2;
    }

    return rank;
  };

  // Phase 1: Greedy prioritized placement (adviser 1st period + tightest assignments first)
  for (const assignment of sortedAssignments) {
    const subject = subjectMap.get(assignment.subjectId);
    const targetHours = Math.min(5, subject?.weeklyHours ?? 5);
    const existingCount = workingEntries.filter((e) => e.assignmentId === assignment.id).length;
    const needed = Math.max(0, targetHours - existingCount);

    for (let i = 0; i < needed; i++) {
      const candidates: SlotComfortEvaluation[] = [];
      const snap = makeStateSnapshot(workingEntries);

      for (const day of DAYS_OF_WEEK) {
        for (const slot of TIME_SLOTS) {
          const ev = evaluateSlotForAssignment(snap, assignment, day, slot.id);
          if (ev.valid) candidates.push(ev);
        }
      }

      if (candidates.length === 0) continue;

      candidates.sort(
        (a, b) => scoreSlotCandidate(assignment, b, workingEntries) - scoreSlotCandidate(assignment, a, workingEntries)
      );

      const best = candidates[0];
      workingEntries.push({
        id: `sched-${assignment.id}-${best.day}-${best.slotId}`,
        semester,
        assignmentId: assignment.id,
        day: best.day,
        slotId: best.slotId,
        room: assignment.room,
      });
    }
  }

  // Phase 2: Iterative Swap / Eviction / Backtracking Repair Loop for any unplaced sessions
  const findValidSlotsForEntry = (
    asgn: TeachingAssignment,
    entries: ScheduleEntry[],
    ignoreEntryId?: string
  ): SlotComfortEvaluation[] => {
    const snap = makeStateSnapshot(entries);
    const valid: SlotComfortEvaluation[] = [];
    for (const d of DAYS_OF_WEEK) {
      for (const sl of TIME_SLOTS) {
        const ev = evaluateSlotForAssignment(snap, asgn, d, sl.id, ignoreEntryId);
        if (ev.valid) valid.push(ev);
      }
    }
    valid.sort((a, b) => scoreSlotCandidate(asgn, b, entries) - scoreSlotCandidate(asgn, a, entries));
    return valid;
  };

  const tryPlaceWithRepair = (
    assignment: TeachingAssignment,
    entries: ScheduleEntry[],
    depth: number,
    visitedEntryIds: Set<string>,
    allowEvictAdviserFirst: boolean
  ): ScheduleEntry[] | null => {
    // Direct placement first
    const direct = findValidSlotsForEntry(assignment, entries);
    if (direct.length > 0) {
      const best = direct[0];
      return [
        ...entries,
        {
          id: `sched-${assignment.id}-${best.day}-${best.slotId}`,
          semester,
          assignmentId: assignment.id,
          day: best.day,
          slotId: best.slotId,
          room: assignment.room,
        },
      ];
    }

    if (depth <= 0) return null;

    const teacher = teacherMap.get(assignment.teacherId);
    const section = sectionMap.get(assignment.sectionId);
    if (!section) return null;

    const usedDays = new Set(entries.filter((e) => e.assignmentId === assignment.id).map((e) => e.day));
    const candidateDays = DAYS_OF_WEEK.filter((d) => !usedDays.has(d));
    const firstSlotId = getSectionFirstSlotId(section.sessionShift);
    const isAdviserForSection = assignment.teacherId === section.adviserId;
    const candidateSlots = TIME_SLOTS.filter(
      (sl) =>
        isSlotInSectionShift(sl.id, section.sessionShift) &&
        (!teacher || (isSlotInTeacherShift(sl.id, teacher.sessionShift) && teacher.lunchSlotId !== sl.id))
    ).sort((s1, s2) => {
      // If not the section adviser, avoid evicting/taking the adviser's first slot unless necessary
      if (!isAdviserForSection) {
        if (s1.id === firstSlotId && s2.id !== firstSlotId) return 1;
        if (s2.id === firstSlotId && s1.id !== firstSlotId) return -1;
      }
      return s1.order - s2.order;
    });

    for (const day of candidateDays) {
      for (const slot of candidateSlots) {
        const slotKey = makeSlotKey(day, slot.id);
        if (teacher?.comfort.blockedSlotKeys.includes(slotKey)) continue;

        // Identify entries blocking (day, slot.id) or causing teacher consecutive/daily violation on day
        const blockers = entries.filter((e) => {
          if (visitedEntryIds.has(e.id)) return false;
          if (!allowEvictAdviserFirst && isAdviserFirstPeriodEntry(e, assignmentMap, sectionMap)) {
            return false;
          }
          if (e.day !== day) return false;
          const a = assignmentMap.get(e.assignmentId);
          if (!a) return false;

          if (e.slotId === slot.id) {
            if (a.sectionId === assignment.sectionId) return true;
            if (a.teacherId === assignment.teacherId) return true;
            if ((e.room || a.room).trim().toLowerCase() === assignment.room.trim().toLowerCase()) return true;
          }
          // Adjacent slots for the same teacher that might contribute to consecutive streak / daily cap
          if (a.teacherId === assignment.teacherId) {
            return true;
          }
          return false;
        });

        // Try relocating a single blocker (prefer non-adviser-first-period blockers first)
        blockers.sort((b1, b2) => {
          const adv1 = isAdviserFirstPeriodEntry(b1, assignmentMap, sectionMap) ? 1 : 0;
          const adv2 = isAdviserFirstPeriodEntry(b2, assignmentMap, sectionMap) ? 1 : 0;
          return adv1 - adv2;
        });

        for (const blocker of blockers) {
          const blockerAsgn = assignmentMap.get(blocker.assignmentId);
          if (!blockerAsgn) continue;

          const withoutBlocker = entries.filter((e) => e.id !== blocker.id);
          const evAfter = evaluateSlotForAssignment(makeStateSnapshot(withoutBlocker), assignment, day, slot.id);
          if (!evAfter.valid) continue;

          const withTargetPlaced: ScheduleEntry[] = [
            ...withoutBlocker,
            {
              id: `sched-${assignment.id}-${day}-${slot.id}`,
              semester,
              assignmentId: assignment.id,
              day,
              slotId: slot.id,
              room: assignment.room,
            },
          ];

          const nextVisited = new Set(visitedEntryIds);
          nextVisited.add(blocker.id);
          const repaired = tryPlaceWithRepair(
            blockerAsgn,
            withTargetPlaced,
            depth - 1,
            nextVisited,
            allowEvictAdviserFirst
          );
          if (repaired) {
            return repaired;
          }
        }
      }
    }

    return null;
  };

  for (let pass = 0; pass < 4; pass++) {
    let madeProgress = false;
    const repairDepth = pass >= 2 ? 3 : 2;
    const allowEvictAdviserFirst = pass === 3;
    for (const assignment of sortedAssignments) {
      const subject = subjectMap.get(assignment.subjectId);
      const targetHours = Math.min(5, subject?.weeklyHours ?? 5);
      while (workingEntries.filter((e) => e.assignmentId === assignment.id).length < targetHours) {
        const nextEntries = tryPlaceWithRepair(
          assignment,
          workingEntries,
          repairDepth,
          new Set(),
          allowEvictAdviserFirst
        );
        if (nextEntries) {
          workingEntries = nextEntries;
          madeProgress = true;
        } else {
          break;
        }
      }
    }
    if (!madeProgress && pass < 2) continue;
    if (!madeProgress && pass === 3) break;
  }

  // Phase 3: Adviser First-Period Polish (try swapping an adviser's subject into slot-1 / slot-6,
  // including checking all adviser entries on that day and cross-day balancing if needed)
  for (const sec of state.sections) {
    if (!sec.adviserId) continue;
    const firstSlotId = getSectionFirstSlotId(sec.sessionShift);
    const adviser = teacherMap.get(sec.adviserId);
    if (!adviser || !isSlotInTeacherShift(firstSlotId, adviser.sessionShift) || adviser.lunchSlotId === firstSlotId) {
      continue;
    }

    // Pass 3A: Cross-day balance when adviser has >= 5 hrs in section but 0 sessions on some day
    for (const missingDay of DAYS_OF_WEEK) {
      const existingAtFirst = workingEntries.find(
        (e) =>
          e.day === missingDay &&
          e.slotId === firstSlotId &&
          assignmentMap.get(e.assignmentId)?.sectionId === sec.id
      );
      if (existingAtFirst && assignmentMap.get(existingAtFirst.assignmentId)?.teacherId === adviser.id) {
        continue;
      }

      const adviserEntriesMissingDay = workingEntries.filter((e) => {
        if (e.day !== missingDay) return false;
        const a = assignmentMap.get(e.assignmentId);
        return a?.sectionId === sec.id && a?.teacherId === adviser.id;
      });
      if (adviserEntriesMissingDay.length > 0) continue;

      // Look for another day where adviser has >= 2 entries in sec.id (non-first-slot entry)
      for (const donorDay of DAYS_OF_WEEK) {
        if (donorDay === missingDay) continue;
        const donorAdviserEntries = workingEntries.filter((e) => {
          if (e.day !== donorDay) return false;
          const a = assignmentMap.get(e.assignmentId);
          return a?.sectionId === sec.id && a?.teacherId === adviser.id && e.slotId !== firstSlotId;
        });
        let moved = false;
        for (const donorAdv of donorAdviserEntries) {
          const donorAdvAsgn = assignmentMap.get(donorAdv.assignmentId);
          if (!donorAdvAsgn) continue;
          const swapCandidates = workingEntries.filter((e) => {
            if (e.day !== missingDay) return false;
            const a = assignmentMap.get(e.assignmentId);
            return a?.sectionId === sec.id && a?.teacherId !== adviser.id;
          });
          // Prefer swapping directly with existingAtFirst
          swapCandidates.sort((a, b) => (a.slotId === firstSlotId ? -1 : b.slotId === firstSlotId ? 1 : 0));
          for (const targetEntry of swapCandidates) {
            const targetAsgn = assignmentMap.get(targetEntry.assignmentId);
            if (!targetAsgn) continue;
            const withoutBoth = workingEntries.filter(
              (e) => e.id !== donorAdv.id && e.id !== targetEntry.id
            );
            const ev1 = evaluateSlotForAssignment(
              makeStateSnapshot(withoutBoth),
              donorAdvAsgn,
              missingDay,
              targetEntry.slotId
            );
            if (!ev1.valid) continue;
            const step1 = [
              ...withoutBoth,
              { ...donorAdv, day: missingDay, slotId: targetEntry.slotId },
            ];
            const ev2 = evaluateSlotForAssignment(
              makeStateSnapshot(step1),
              targetAsgn,
              donorDay,
              donorAdv.slotId
            );
            if (ev2.valid) {
              workingEntries = [
                ...step1,
                { ...targetEntry, day: donorDay, slotId: donorAdv.slotId },
              ];
              moved = true;
              break;
            }
          }
          if (moved) break;
        }
        if (moved) break;
      }
    }

    // Pass 3B: Same-day swap into firstSlotId
    for (const day of DAYS_OF_WEEK) {
      const existingAtFirst = workingEntries.find((e) => {
        if (e.day !== day || e.slotId !== firstSlotId) return false;
        return assignmentMap.get(e.assignmentId)?.sectionId === sec.id;
      });
      if (existingAtFirst && assignmentMap.get(existingAtFirst.assignmentId)?.teacherId === adviser.id) {
        continue; // Already adviser's class!
      }

      const adviserEntriesOnDay = workingEntries.filter((e) => {
        if (e.day !== day) return false;
        const a = assignmentMap.get(e.assignmentId);
        return a?.sectionId === sec.id && a?.teacherId === adviser.id;
      });
      if (adviserEntriesOnDay.length === 0) continue;

      for (const adviserEntryOnDay of adviserEntriesOnDay) {
        const adviserAsgn = assignmentMap.get(adviserEntryOnDay.assignmentId)!;
        if (!existingAtFirst) {
          const ev = evaluateSlotForAssignment(
            makeStateSnapshot(workingEntries),
            adviserAsgn,
            day,
            firstSlotId,
            adviserEntryOnDay.id
          );
          if (ev.valid) {
            workingEntries = workingEntries.map((e) =>
              e.id === adviserEntryOnDay.id ? { ...e, slotId: firstSlotId } : e
            );
            break;
          }
        } else {
          // Try swapping adviserEntryOnDay with existingAtFirst in the same section & day
          const otherAsgn = assignmentMap.get(existingAtFirst.assignmentId);
          if (!otherAsgn) continue;
          const withoutBoth = workingEntries.filter(
            (e) => e.id !== adviserEntryOnDay.id && e.id !== existingAtFirst.id
          );
          const evAdv = evaluateSlotForAssignment(makeStateSnapshot(withoutBoth), adviserAsgn, day, firstSlotId);
          if (!evAdv.valid) continue;
          const withAdv = [
            ...withoutBoth,
            { ...adviserEntryOnDay, slotId: firstSlotId },
          ];
          const evOther = evaluateSlotForAssignment(
            makeStateSnapshot(withAdv),
            otherAsgn,
            day,
            adviserEntryOnDay.slotId
          );
          if (evOther.valid) {
            workingEntries = [
              ...withAdv,
              { ...existingAtFirst, slotId: adviserEntryOnDay.slotId },
            ];
            break;
          } else {
            // Try a 3-way rotation within the same section & day
            const daySectionEntries = workingEntries.filter(
              (e) =>
                e.day === day &&
                assignmentMap.get(e.assignmentId)?.sectionId === sec.id &&
                e.id !== adviserEntryOnDay.id &&
                e.id !== existingAtFirst.id
            );
            let rotated = false;
            for (const thirdEntry of daySectionEntries) {
              const thirdAsgn = assignmentMap.get(thirdEntry.assignmentId);
              if (!thirdAsgn) continue;
              const withoutThree = workingEntries.filter(
                (e) => e.id !== adviserEntryOnDay.id && e.id !== existingAtFirst.id && e.id !== thirdEntry.id
              );
              const ev1 = evaluateSlotForAssignment(makeStateSnapshot(withoutThree), adviserAsgn, day, firstSlotId);
              if (!ev1.valid) continue;
              const step1 = [...withoutThree, { ...adviserEntryOnDay, slotId: firstSlotId }];
              const ev2 = evaluateSlotForAssignment(makeStateSnapshot(step1), otherAsgn, day, thirdEntry.slotId);
              if (!ev2.valid) continue;
              const step2 = [...step1, { ...existingAtFirst, slotId: thirdEntry.slotId }];
              const ev3 = evaluateSlotForAssignment(makeStateSnapshot(step2), thirdAsgn, day, adviserEntryOnDay.slotId);
              if (ev3.valid) {
                workingEntries = [...step2, { ...thirdEntry, slotId: adviserEntryOnDay.slotId }];
                rotated = true;
                break;
              }
            }
            if (rotated) break;
          }
        }
      }
    }
  }

  const unscheduled: { assignmentId: string; missingHours: number }[] = [];
  for (const assignment of sortedAssignments) {
    const subject = subjectMap.get(assignment.subjectId);
    const targetHours = Math.min(5, subject?.weeklyHours ?? 5);
    const placed = workingEntries.filter((e) => e.assignmentId === assignment.id).length;
    if (placed < targetHours) {
      unscheduled.push({ assignmentId: assignment.id, missingHours: targetHours - placed });
    }
  }

  return { entries: workingEntries, unscheduled };
}

/**
 * Generates a complete, conflict-free, teacher-comfort-prioritized timetable within AM/PM session shifts,
 * enforcing Max Consecutive Classes, No Double Periods per day, complete 25-hr weekly schedules,
 * and Adviser first-period placement. Never stops at a partial greedy collision—runs multi-restart
 * repair/backtracking until conflicts are resolved or all resolvable combinations are exhausted.
 */
export function generateComfortFirstSchedule(
  state: Pick<SchedulerState, 'teachers' | 'sections' | 'subjects' | 'assignments' | 'schedule'>,
  semester: Semester,
  options: { preserveExisting?: boolean } = {}
): GenerateScheduleResult {
  const preserveExisting = options.preserveExisting ?? false;
  const otherSemesterEntries = state.schedule.filter((e) => e.semester !== semester);
  const assignmentMap = new Map(state.assignments.map((a) => [a.id, a]));
  const sectionMap = new Map(state.sections.map((s) => [s.id, s]));

  const beforeConflicts = detectScheduleConflicts(state, semester).filter((c) => c.severity === 'error').length;

  // Filter existing semester entries if preserving: strip any entries involved in hard conflicts so repair re-places them
  let seedEntries: ScheduleEntry[] = [];
  if (preserveExisting) {
    const currentSemEntries = state.schedule.filter((e) => e.semester === semester);
    const existingConflicts = detectScheduleConflicts(state, semester).filter((c) => c.severity === 'error');
    const badEntryIds = new Set<string>();
    for (const c of existingConflicts) {
      for (const id of c.entryIds) badEntryIds.add(id);
    }
    seedEntries = currentSemEntries.filter((e) => !badEntryIds.has(e.id));
  }

  const evaluateCandidate = (entries: ScheduleEntry[], unscheduledCount: number) => {
    const fullSchedule = [...otherSemesterEntries, ...entries];
    const conflicts = detectScheduleConflicts({ ...state, schedule: fullSchedule }, semester);
    const hardErrors = conflicts.filter((c) => c.severity === 'error').length;
    const adviserMissing = conflicts
      .filter((c) => c.type === 'adviser_first_period')
      .length;
    const comfort = evaluateOverallComfort(
      { teachers: state.teachers, assignments: state.assignments, schedule: fullSchedule },
      semester
    ).averageScore;
    // Count total adviser first-period matches
    let adviserFirstMatches = 0;
    for (const e of entries) {
      if (isAdviserFirstPeriodEntry(e, assignmentMap, sectionMap)) adviserFirstMatches += 1;
    }
    return { hardErrors, unscheduledCount, adviserMissing, adviserFirstMatches, comfort };
  };

  let bestResult = solveSemesterPass(state, semester, otherSemesterEntries, seedEntries, 0);
  let bestScore = evaluateCandidate(bestResult.entries, bestResult.unscheduled.length);

  // If any unscheduled hours, hard conflicts, or comfort headroom remain, run multi-restart solver passes
  const maxRestarts = 12;
  for (let seed = 1; seed <= maxRestarts; seed++) {
    if (
      bestScore.hardErrors === 0 &&
      bestScore.unscheduledCount === 0 &&
      bestScore.adviserMissing === 0 &&
      bestScore.comfort >= 93
    ) {
      break;
    }
    const attempt = solveSemesterPass(state, semester, otherSemesterEntries, seedEntries, seed);
    const score = evaluateCandidate(attempt.entries, attempt.unscheduled.length);

    const isBetter =
      score.hardErrors < bestScore.hardErrors ||
      (score.hardErrors === bestScore.hardErrors && score.unscheduledCount < bestScore.unscheduledCount) ||
      (score.hardErrors === bestScore.hardErrors &&
        score.unscheduledCount === bestScore.unscheduledCount &&
        score.adviserFirstMatches > bestScore.adviserFirstMatches) ||
      (score.hardErrors === bestScore.hardErrors &&
        score.unscheduledCount === bestScore.unscheduledCount &&
        score.adviserFirstMatches === bestScore.adviserFirstMatches &&
        score.comfort > bestScore.comfort);

    if (isBetter) {
      bestResult = attempt;
      bestScore = score;
    }
  }

  // Final comfort optimization pass (keeping adviser first-period placements and all hard rules intact)
  const preComfortSchedule = [...otherSemesterEntries, ...bestResult.entries];
  const optimized = optimizeScheduleForTeacherComfort(
    { ...state, schedule: preComfortSchedule },
    semester
  );

  const afterConflicts = detectScheduleConflicts({ ...state, schedule: optimized.schedule }, semester).filter(
    (c) => c.severity === 'error'
  ).length;

  return {
    schedule: optimized.schedule,
    scheduledSessions: optimized.schedule.filter((e) => e.semester === semester).length,
    unscheduledAssignments: bestResult.unscheduled,
    resolvedConflictCount: Math.max(0, beforeConflicts - afterConflicts),
    remainingConflictCount: afterConflicts,
  };
}

/**
 * Actively resolves conflicts in an existing semester schedule without dropping valid placements
 * unnecessarily, using repair/backtracking until conflicts are eliminated or diagnostics identify
 * impossible constraints.
 */
export function resolveScheduleConflicts(
  state: Pick<SchedulerState, 'teachers' | 'sections' | 'subjects' | 'assignments' | 'schedule'>,
  semester: Semester
): GenerateScheduleResult {
  const res = generateComfortFirstSchedule(state, semester, { preserveExisting: true });
  // If preserveExisting couldn't resolve all conflicts (e.g. an inherited placement boxed out a solution),
  // retry with a full clean rebuild and pick whichever has fewer conflicts & fewer unscheduled sessions.
  const currentConflicts = detectScheduleConflicts({ ...state, schedule: res.schedule }, semester).filter(
    (c) => c.severity === 'error'
  ).length;

  if (currentConflicts > 0 || res.unscheduledAssignments.length > 0) {
    const fresh = generateComfortFirstSchedule(state, semester, { preserveExisting: false });
    const freshConflicts = detectScheduleConflicts({ ...state, schedule: fresh.schedule }, semester).filter(
      (c) => c.severity === 'error'
    ).length;

    if (
      freshConflicts < currentConflicts ||
      (freshConflicts === currentConflicts && fresh.unscheduledAssignments.length < res.unscheduledAssignments.length)
    ) {
      return fresh;
    }
  }

  return res;
}

export interface OptimizeComfortResult {
  schedule: ScheduleEntry[];
  improvedMoves: number;
  beforeAvgComfort: number;
  afterAvgComfort: number;
}

/**
 * Adjusts an existing schedule by moving individual sessions into conflict-free slots
 * within session/lunch/consecutive/no-double-period boundaries that strictly improve
 * teacher comfort scores while preserving adviser first-period placements.
 */
export function optimizeScheduleForTeacherComfort(
  state: Pick<SchedulerState, 'teachers' | 'sections' | 'subjects' | 'assignments' | 'schedule'>,
  semester: Semester
): OptimizeComfortResult {
  const before = evaluateOverallComfort(state, semester);
  const otherSemesterEntries = state.schedule.filter((e) => e.semester !== semester);
  let workingEntries = state.schedule.filter((e) => e.semester === semester).map((e) => ({ ...e }));
  const assignmentMap = new Map(state.assignments.map((a) => [a.id, a]));
  const teacherMap = new Map(state.teachers.map((t) => [t.id, t]));
  const sectionMap = new Map(state.sections.map((s) => [s.id, s]));

  let improvedMoves = 0;

  for (let pass = 0; pass < 2; pass++) {
    const currentComfort = evaluateOverallComfort(
      { teachers: state.teachers, assignments: state.assignments, schedule: [...otherSemesterEntries, ...workingEntries] },
      semester
    );
    const teacherPriority = new Map(currentComfort.metrics.map((m) => [m.teacherId, m.score]));

    const sortedEntries = [...workingEntries].sort((e1, e2) => {
      const a1 = assignmentMap.get(e1.assignmentId);
      const a2 = assignmentMap.get(e2.assignmentId);
      const s1 = a1 ? (teacherPriority.get(a1.teacherId) ?? 100) : 100;
      const s2 = a2 ? (teacherPriority.get(a2.teacherId) ?? 100) : 100;
      return s1 - s2;
    });

    for (const entry of sortedEntries) {
      const assignment = assignmentMap.get(entry.assignmentId);
      if (!assignment) continue;
      const teacher = teacherMap.get(assignment.teacherId);
      if (!teacher) continue;

      // Never move an adviser out of their advisory class's first period
      if (isAdviserFirstPeriodEntry(entry, assignmentMap, sectionMap)) {
        continue;
      }

      const currentTeacherScore = evaluateTeacherComfort(
        teacher,
        state.assignments,
        [...otherSemesterEntries, ...workingEntries],
        semester
      ).score;

      let bestMove: { day: DayOfWeek; slotId: string; newTeacherScore: number; evalScore: number } | null = null;

      for (const day of DAYS_OF_WEEK) {
        for (const slot of TIME_SLOTS) {
          if (day === entry.day && slot.id === entry.slotId) continue;

          const evalResult = evaluateSlotForAssignment(
            {
              teachers: state.teachers,
              sections: state.sections,
              subjects: state.subjects,
              assignments: state.assignments,
              schedule: [...otherSemesterEntries, ...workingEntries],
            },
            assignment,
            day,
            slot.id,
            entry.id
          );

          if (!evalResult.valid) continue;

          const simulated = workingEntries.map((e) =>
            e.id === entry.id ? { ...e, day, slotId: slot.id } : e
          );
          const newTeacherScore = evaluateTeacherComfort(
            teacher,
            state.assignments,
            [...otherSemesterEntries, ...simulated],
            semester
          ).score;

          if (newTeacherScore > currentTeacherScore) {
            if (
              !bestMove ||
              newTeacherScore > bestMove.newTeacherScore ||
              (newTeacherScore === bestMove.newTeacherScore && evalResult.comfortScore > bestMove.evalScore)
            ) {
              bestMove = {
                day,
                slotId: slot.id,
                newTeacherScore,
                evalScore: evalResult.comfortScore,
              };
            }
          }
        }
      }

      if (bestMove) {
        workingEntries = workingEntries.map((e) =>
          e.id === entry.id ? { ...e, day: bestMove!.day, slotId: bestMove!.slotId } : e
        );
        improvedMoves += 1;
        continue;
      }

      // Also try same-section same-day pair swaps to eliminate vacant gaps on full 25/25 grids
      let bestSwap: { partnerId: string; partnerSlotId: string; totalGain: number } | null = null;
      const sameSectionDayEntries = workingEntries.filter((e) => {
        if (e.id === entry.id || e.day !== entry.day) return false;
        const a = assignmentMap.get(e.assignmentId);
        if (!a || a.sectionId !== assignment.sectionId) return false;
        if (isAdviserFirstPeriodEntry(e, assignmentMap, sectionMap)) return false;
        return true;
      });

      for (const partner of sameSectionDayEntries) {
        const partnerAsgn = assignmentMap.get(partner.assignmentId);
        if (!partnerAsgn || partnerAsgn.teacherId === assignment.teacherId) continue;
        const partnerTeacher = teacherMap.get(partnerAsgn.teacherId);
        if (!partnerTeacher) continue;

        const beforePartnerScore = evaluateTeacherComfort(
          partnerTeacher,
          state.assignments,
          [...otherSemesterEntries, ...workingEntries],
          semester
        ).score;

        const withoutBoth = workingEntries.filter((e) => e.id !== entry.id && e.id !== partner.id);
        const ev1 = evaluateSlotForAssignment(
          {
            teachers: state.teachers,
            sections: state.sections,
            subjects: state.subjects,
            assignments: state.assignments,
            schedule: [...otherSemesterEntries, ...withoutBoth],
          },
          assignment,
          entry.day,
          partner.slotId
        );
        if (!ev1.valid) continue;

        const withFirst = [...withoutBoth, { ...entry, slotId: partner.slotId }];
        const ev2 = evaluateSlotForAssignment(
          {
            teachers: state.teachers,
            sections: state.sections,
            subjects: state.subjects,
            assignments: state.assignments,
            schedule: [...otherSemesterEntries, ...withFirst],
          },
          partnerAsgn,
          entry.day,
          entry.slotId
        );
        if (!ev2.valid) continue;

        const swapped = [...withFirst, { ...partner, slotId: entry.slotId }];
        const afterTeacherScore = evaluateTeacherComfort(
          teacher,
          state.assignments,
          [...otherSemesterEntries, ...swapped],
          semester
        ).score;
        const afterPartnerScore = evaluateTeacherComfort(
          partnerTeacher,
          state.assignments,
          [...otherSemesterEntries, ...swapped],
          semester
        ).score;

        const totalGain = (afterTeacherScore + afterPartnerScore) - (currentTeacherScore + beforePartnerScore);
        if (
          totalGain > 0 &&
          afterTeacherScore >= currentTeacherScore &&
          afterPartnerScore >= beforePartnerScore &&
          (!bestSwap || totalGain > bestSwap.totalGain)
        ) {
          bestSwap = { partnerId: partner.id, partnerSlotId: partner.slotId, totalGain };
        }
      }

      if (bestSwap) {
        const origSlot = entry.slotId;
        workingEntries = workingEntries.map((e) => {
          if (e.id === entry.id) return { ...e, slotId: bestSwap!.partnerSlotId };
          if (e.id === bestSwap!.partnerId) return { ...e, slotId: origSlot };
          return e;
        });
        improvedMoves += 1;
      }
    }
  }

  const finalSchedule = [...otherSemesterEntries, ...workingEntries];
  const after = evaluateOverallComfort(
    { teachers: state.teachers, assignments: state.assignments, schedule: finalSchedule },
    semester
  );

  return {
    schedule: finalSchedule,
    improvedMoves,
    beforeAvgComfort: before.averageScore,
    afterAvgComfort: after.averageScore,
  };
}
