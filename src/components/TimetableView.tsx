import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  HeartHandshake,
  Lightbulb,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { DAYS_OF_WEEK, TIME_SLOTS, VPHS_ROOMS } from '../data/depedCurriculum';
import {
  DayOfWeek,
  ScheduleEntry,
  SchedulerState,
  SlotComfortEvaluation,
  TeachingAssignment,
} from '../types/scheduler';
import {
  detectScheduleConflicts,
  evaluateOverallComfort,
  evaluateSlotForAssignment,
  getSectionShiftWindowLabel,
  getTeacherShiftWindowLabel,
  isSlotInSectionShift,
  isSlotInTeacherShift,
  makeSlotKey,
} from '../utils/schedulerEngine';
import { ConfirmDialog } from './ConfirmDialog';

interface ScheduleActionSummary {
  scheduledSessions: number;
  unscheduledCount: number;
  resolvedConflictCount: number;
  remainingConflictCount: number;
}

interface TimetableViewProps {
  state: SchedulerState;
  onAutoSchedule: (preserveExisting: boolean) => ScheduleActionSummary;
  onResolveConflicts: () => ScheduleActionSummary;
  onOptimizeComfort: () => {
    improvedMoves: number;
    beforeAvgComfort: number;
    afterAvgComfort: number;
  };
  onClearSemesterSchedule: () => void;
  onUpsertScheduleEntry: (entry: ScheduleEntry) => void;
  onRemoveScheduleEntry: (entryId: string) => void;
}

type ViewMode = 'section' | 'teacher' | 'room';

export const TimetableView: React.FC<TimetableViewProps> = ({
  state,
  onAutoSchedule,
  onResolveConflicts,
  onOptimizeComfort,
  onClearSemesterSchedule,
  onUpsertScheduleEntry,
  onRemoveScheduleEntry,
}) => {
  const { activeSemester, sections, teachers, subjects, assignments, schedule } = state;

  const [viewMode, setViewMode] = useState<ViewMode>('section');
  const [selectedSectionId, setSelectedSectionId] = useState<string>(sections[0]?.id ?? '');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(teachers[0]?.id ?? '');
  const [selectedRoom, setSelectedRoom] = useState<string>(VPHS_ROOMS[0]);

  const [activeCell, setActiveCell] = useState<{
    day: DayOfWeek;
    slotId: string;
    entry?: ScheduleEntry;
  } | null>(null);
  const [editRoom, setEditRoom] = useState<string>('');
  const [showUnavailableMoves, setShowUnavailableMoves] = useState(false);

  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'success' | 'info' | 'warning'; text: string } | null>(
    null
  );

  const effectiveSectionId =
    sections.find((s) => s.id === selectedSectionId)?.id ?? sections[0]?.id ?? '';
  const effectiveTeacherId =
    teachers.find((t) => t.id === selectedTeacherId)?.id ?? teachers[0]?.id ?? '';

  const sectionMap = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const assignmentMap = useMemo(() => new Map(assignments.map((a) => [a.id, a])), [assignments]);

  const semesterAssignments = useMemo(
    () => assignments.filter((a) => a.semester === activeSemester),
    [assignments, activeSemester]
  );

  const semesterEntries = useMemo(
    () => schedule.filter((e) => e.semester === activeSemester),
    [schedule, activeSemester]
  );

  const totalRequiredHours = useMemo(
    () =>
      semesterAssignments.reduce(
        (sum, a) => sum + (subjectMap.get(a.subjectId)?.weeklyHours ?? 0),
        0
      ),
    [semesterAssignments, subjectMap]
  );

  const conflicts = useMemo(
    () => detectScheduleConflicts(state, activeSemester),
    [state, activeSemester]
  );

  const hardConflicts = conflicts.filter((c) => c.severity === 'error');
  const comfortSummary = useMemo(
    () => evaluateOverallComfort(state, activeSemester),
    [state, activeSemester]
  );

  const conflictEntryIdSet = useMemo(() => {
    const ids = new Set<string>();
    for (const c of conflicts) {
      for (const id of c.entryIds) ids.add(id);
    }
    return ids;
  }, [conflicts]);

  // All rooms referenced in sections, assignments, or defaults
  const allRooms = useMemo(() => {
    const set = new Set<string>(VPHS_ROOMS);
    for (const sec of sections) set.add(sec.homeRoom);
    for (const a of semesterAssignments) set.add(a.room);
    return Array.from(set);
  }, [sections, semesterAssignments]);

  // Filtered entries for the current grid view
  const gridEntriesMap = useMemo(() => {
    const map = new Map<string, ScheduleEntry[]>();
    for (const entry of semesterEntries) {
      const asgn = assignmentMap.get(entry.assignmentId);
      if (!asgn) continue;

      let match = false;
      if (viewMode === 'section' && asgn.sectionId === effectiveSectionId) match = true;
      if (viewMode === 'teacher' && asgn.teacherId === effectiveTeacherId) match = true;
      if (
        viewMode === 'room' &&
        (entry.room || asgn.room).toLowerCase() === selectedRoom.toLowerCase()
      ) {
        match = true;
      }

      if (match) {
        const key = makeSlotKey(entry.day, entry.slotId);
        const list = map.get(key) ?? [];
        list.push(entry);
        map.set(key, list);
      }
    }
    return map;
  }, [
    semesterEntries,
    assignmentMap,
    viewMode,
    effectiveSectionId,
    effectiveTeacherId,
    selectedRoom,
  ]);

  // Candidate assignments when clicking an EMPTY cell
  const emptyCellCandidates = useMemo(() => {
    if (!activeCell || activeCell.entry) return [];

    // Filter assignments relevant to the active view
    const relevant = semesterAssignments.filter((a) => {
      if (viewMode === 'section') return a.sectionId === effectiveSectionId;
      if (viewMode === 'teacher') return a.teacherId === effectiveTeacherId;
      return a.room.toLowerCase() === selectedRoom.toLowerCase();
    });

    const pool = relevant.length > 0 ? relevant : semesterAssignments;

    return pool
      .map((asgn) => {
        const subj = subjectMap.get(asgn.subjectId);
        const placedCount = semesterEntries.filter((e) => e.assignmentId === asgn.id).length;
        const target = subj?.weeklyHours ?? 5;
        const evaluation = evaluateSlotForAssignment(
          state,
          asgn,
          activeCell.day,
          activeCell.slotId
        );
        return {
          assignment: asgn,
          subject: subj,
          section: sectionMap.get(asgn.sectionId),
          teacher: teacherMap.get(asgn.teacherId),
          placedCount,
          target,
          evaluation,
        };
      })
      .sort((a, b) => {
        // Incomplete subjects first, then valid slots, then highest comfort score
        const aNeeds = a.placedCount < a.target ? 1 : 0;
        const bNeeds = b.placedCount < b.target ? 1 : 0;
        if (bNeeds !== aNeeds) return bNeeds - aNeeds;
        if (a.evaluation.valid !== b.evaluation.valid) return a.evaluation.valid ? -1 : 1;
        return b.evaluation.comfortScore - a.evaluation.comfortScore;
      });
  }, [
    activeCell,
    semesterAssignments,
    viewMode,
    effectiveSectionId,
    effectiveTeacherId,
    selectedRoom,
    subjectMap,
    semesterEntries,
    state,
    sectionMap,
    teacherMap,
  ]);

  // Comfort-ranked alternative slots when editing/moving an EXISTING entry
  const moveAlternatives = useMemo(() => {
    if (!activeCell?.entry) return [];
    const entry = activeCell.entry;
    const asgn = assignmentMap.get(entry.assignmentId);
    if (!asgn) return [];

    const options: SlotComfortEvaluation[] = [];
    for (const day of DAYS_OF_WEEK) {
      for (const slot of TIME_SLOTS) {
        if (day === entry.day && slot.id === entry.slotId) continue;
        options.push(evaluateSlotForAssignment(state, asgn, day, slot.id, entry.id));
      }
    }

    return options.sort((a, b) => {
      if (a.valid !== b.valid) return a.valid ? -1 : 1;
      return b.comfortScore - a.comfortScore;
    });
  }, [activeCell, assignmentMap, state]);

  const handleAutoScheduleClick = (preserveExisting: boolean) => {
    const res = onAutoSchedule(preserveExisting);
    if (res.unscheduledCount === 0 && res.remainingConflictCount === 0) {
      setBanner({
        tone: 'success',
        text: `Scheduled ${res.scheduledSessions} weekly sessions for ${activeSemester} with zero conflicts, zero double periods, and prioritized adviser & teacher comfort.`,
      });
    } else {
      setBanner({
        tone: 'warning',
        text: `Scheduled ${res.scheduledSessions} sessions (${res.unscheduledCount} unscheduled assignment(s), ${res.remainingConflictCount} conflict(s) remaining). Review suggestions in Conflict & Rule Diagnostics below.`,
      });
    }
  };

  const handleResolveConflictsClick = () => {
    const res = onResolveConflicts();
    if (res.remainingConflictCount === 0 && res.unscheduledCount === 0) {
      setBanner({
        tone: 'success',
        text: `Conflict resolution complete for ${activeSemester}: ${res.scheduledSessions} sessions scheduled with zero hard conflicts.`,
      });
    } else {
      setBanner({
        tone: 'warning',
        text: `Resolved ${res.resolvedConflictCount} conflict(s), but ${res.remainingConflictCount} conflict(s) / ${res.unscheduledCount} unscheduled assignment(s) remain. Follow the suggestions below to adjust teacher or section constraints.`,
      });
    }
  };

  const handleOptimizeComfortClick = () => {
    const res = onOptimizeComfort();
    if (res.improvedMoves === 0) {
      setBanner({
        tone: 'info',
        text: `Faculty comfort is already at its optimal conflict-free balance (${res.afterAvgComfort}% average comfort).`,
      });
    } else {
      setBanner({
        tone: 'success',
        text: `Adjusted ${res.improvedMoves} class slot(s) for teacher comfort: average faculty comfort increased from ${res.beforeAvgComfort}% to ${res.afterAvgComfort}%.`,
      });
    }
  };

  const openCellModal = (day: DayOfWeek, slotId: string, entry?: ScheduleEntry) => {
    setActiveCell({ day, slotId, entry });
    setEditRoom(entry?.room ?? assignmentMap.get(entry?.assignmentId ?? '')?.room ?? '');
    setShowUnavailableMoves(false);
  };

  const assignToEmptyCell = (asgn: TeachingAssignment) => {
    if (!activeCell) return;
    onUpsertScheduleEntry({
      id: `sched-${asgn.id}-${activeCell.day}-${activeCell.slotId}-${Date.now()}`,
      semester: activeSemester,
      assignmentId: asgn.id,
      day: activeCell.day,
      slotId: activeCell.slotId,
      room: asgn.room,
    });
    setActiveCell(null);
  };

  const moveEntryToSlot = (day: DayOfWeek, slotId: string) => {
    if (!activeCell?.entry) return;
    onUpsertScheduleEntry({
      ...activeCell.entry,
      day,
      slotId,
      room: editRoom.trim() || activeCell.entry.room,
    });
    setActiveCell(null);
  };

  const saveEntryRoomOnly = () => {
    if (!activeCell?.entry) return;
    onUpsertScheduleEntry({
      ...activeCell.entry,
      room: editRoom.trim() || activeCell.entry.room,
    });
    setActiveCell(null);
  };

  const activeTeacher = viewMode === 'teacher' ? teacherMap.get(effectiveTeacherId) : undefined;
  const activeSection = viewMode === 'section' ? sectionMap.get(effectiveSectionId) : undefined;
  const slotMap = useMemo(() => new Map(TIME_SLOTS.map((s) => [s.id, s])), []);

  return (
    <div className="space-y-6">
      {/* Header & Top Action Bar */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-xl">
          <h2 className="text-xl font-semibold text-slate-900">Master Timetable &amp; Comfort Scheduler</h2>
          <p className="mt-1 text-sm text-slate-600">
            Track class and faculty schedules, prevent collisions in real time, and prioritize teacher comfort when adjusting slots.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleOptimizeComfortClick}
            disabled={semesterEntries.length === 0}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <HeartHandshake className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Optimize for Teacher Comfort
          </button>

          <button
            type="button"
            onClick={() => handleAutoScheduleClick(false)}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Auto-Schedule ({activeSemester})
          </button>
        </div>
      </div>

      {/* 4-Column Summary Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Scheduled Classes</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
            {semesterEntries.length}
            <span className="text-sm font-normal text-slate-400"> / {totalRequiredHours} hrs</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Conflict Status</div>
          <div className="mt-1 flex items-center gap-2">
            {conflicts.length === 0 ? (
              <span className="inline-flex items-center gap-1.5 text-lg font-semibold text-emerald-700 tabular-nums">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                0 Conflicts
              </span>
            ) : hardConflicts.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 text-lg font-semibold text-red-600 tabular-nums">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                {hardConflicts.length} Conflict(s)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-lg font-semibold text-amber-600 tabular-nums">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                {conflicts.length} Alert(s)
              </span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Avg. Teacher Comfort</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-2xl font-semibold tabular-nums ${
                comfortSummary.averageScore >= 85
                  ? 'text-emerald-700'
                  : comfortSummary.averageScore >= 70
                    ? 'text-amber-600'
                    : 'text-red-600'
              }`}
            >
              {comfortSummary.averageScore}%
            </span>
            <span className="text-xs text-slate-500">
              {comfortSummary.averageScore >= 85
                ? 'High Comfort'
                : comfortSummary.averageScore >= 70
                  ? 'Moderate'
                  : 'Needs Adjustment'}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Active Scope</div>
          <div className="mt-1 text-lg font-semibold text-slate-900 tabular-nums">
            {sections.length} Sections
            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
            {teachers.length} Faculty
          </div>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm ${
            banner.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : banner.tone === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-white text-slate-800'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss schedule status message"
            className="rounded p-1 hover:bg-black/5"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* View Mode & Entity Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Timetable view mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'section'}
              onClick={() => setViewMode('section')}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'section'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              By Section
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'teacher'}
              onClick={() => setViewMode('teacher')}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'teacher'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              By Teacher
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'room'}
              onClick={() => setViewMode('room')}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'room'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              By Room
            </button>
          </div>

          {viewMode === 'section' && (
            <div className="flex items-center gap-2">
              <label htmlFor="tt-select-section" className="text-xs font-medium text-slate-500">
                Section:
              </label>
              <select
                id="tt-select-section"
                value={effectiveSectionId}
                onChange={(e) => setSelectedSectionId(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-blue-900 focus:outline-none"
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.strand})
                  </option>
                ))}
              </select>
            </div>
          )}

          {viewMode === 'teacher' && (
            <div className="flex items-center gap-2">
              <label htmlFor="tt-select-teacher" className="text-xs font-medium text-slate-500">
                Faculty:
              </label>
              <select
                id="tt-select-teacher"
                value={effectiveTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-blue-900 focus:outline-none"
              >
                {teachers.map((t) => {
                  const m = comfortSummary.metrics.find((x) => x.teacherId === t.id);
                  return (
                    <option key={t.id} value={t.id}>
                      {t.name} ({m?.weeklyHours ?? 0}h · Comfort {m?.score ?? 100}%)
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {viewMode === 'room' && (
            <div className="flex items-center gap-2">
              <label htmlFor="tt-select-room" className="text-xs font-medium text-slate-500">
                Room:
              </label>
              <select
                id="tt-select-room"
                value={selectedRoom}
                onChange={(e) => setSelectedRoom(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-blue-900 focus:outline-none"
              >
                {allRooms.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleAutoScheduleClick(true)}
            className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Fill Missing Slots
          </button>
          <button
            type="button"
            onClick={() => setClearConfirmOpen(true)}
            disabled={semesterEntries.length === 0}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Grid
          </button>
        </div>
      </div>

      {/* Teacher or Section Shift & Comfort Banner */}
      {viewMode === 'teacher' && activeTeacher && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
          <div>
            <span className="font-semibold text-slate-900">{activeTeacher.name}</span>
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            <span className="font-medium text-blue-900">
              {activeTeacher.sessionShift} ({getTeacherShiftWindowLabel(activeTeacher.sessionShift)})
            </span>
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-600 tabular-nums">
              Lunch: {slotMap.get(activeTeacher.lunchSlotId)?.label ?? '12:00 PM – 1:00 PM'}
            </span>
          </div>
          {(() => {
            const tm = comfortSummary.metrics.find((m) => m.teacherId === activeTeacher.id);
            if (!tm) return null;
            return (
              <div className="text-xs text-slate-600">
                {tm.issues.length === 0 ? (
                  <span className="font-medium text-emerald-700">Comfort Optimal ({tm.score}%)</span>
                ) : (
                  <span className="font-medium text-amber-700">
                    Comfort {tm.score}% — {tm.issues[0]}
                  </span>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {viewMode === 'section' && activeSection && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
          <div>
            <span className="font-semibold text-slate-900">{activeSection.name}</span>
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            <span className="font-medium text-blue-900">{activeSection.sessionShift}</span>
            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
            <span className="tabular-nums">{getSectionShiftWindowLabel(activeSection.sessionShift)}</span>
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            <span>Room: {activeSection.homeRoom}</span>
          </div>
          <div className="tabular-nums">{activeSection.studentCount} learners</div>
        </div>
      )}

      {/* Weekly Timetable Grid (7:00 AM - 5:00 PM, 1-hour intervals) */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                <th className="w-40 whitespace-nowrap border-r border-slate-200 px-3 py-3 font-semibold">Time Slot</th>
                {DAYS_OF_WEEK.map((day) => (
                  <th key={day} className="w-1/5 border-r border-slate-200 px-3 py-3 font-semibold last:border-r-0">
                    {day}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {TIME_SLOTS.map((slot) => {
                const isTeacherLunchRow =
                  viewMode === 'teacher' && activeTeacher?.lunchSlotId === slot.id;
                const isTeacherOffShift =
                  viewMode === 'teacher' &&
                  activeTeacher &&
                  !isSlotInTeacherShift(slot.id, activeTeacher.sessionShift);
                const isSectionOffShift =
                  viewMode === 'section' &&
                  activeSection &&
                  !isSlotInSectionShift(slot.id, activeSection.sessionShift);

                return (
                  <tr
                    key={slot.id}
                    className={
                      isTeacherLunchRow
                        ? 'bg-amber-50/40'
                        : isTeacherOffShift || isSectionOffShift
                          ? 'bg-slate-50/60'
                          : ''
                    }
                  >
                    <td className="whitespace-nowrap border-r border-slate-200 bg-slate-50/40 px-3 py-3 align-top font-mono text-[11px] font-medium text-slate-600 tabular-nums">
                      <div>{slot.label}</div>
                      <div className="mt-0.5 text-[10px] font-normal text-slate-400">
                        {isTeacherLunchRow ? 'Lunch Break' : slot.period}
                      </div>
                    </td>

                    {DAYS_OF_WEEK.map((day) => {
                      const key = makeSlotKey(day, slot.id);
                      const cellEntries = gridEntriesMap.get(key) ?? [];
                      const primaryEntry = cellEntries[0];
                      const isBlockedTeacherSlot =
                        viewMode === 'teacher' &&
                        activeTeacher?.comfort.blockedSlotKeys.includes(key);

                      if (!primaryEntry) {
                        const emptyLabel = isTeacherLunchRow
                          ? 'Lunch Break'
                          : isTeacherOffShift || isSectionOffShift
                            ? 'Off-Shift'
                            : isBlockedTeacherSlot
                              ? 'Blocked / Prep'
                              : '+ Assign';

                        return (
                          <td key={key} className="border-r border-slate-200 p-1.5 align-top last:border-r-0">
                            <button
                              type="button"
                              onClick={() => openCellModal(day, slot.id)}
                              aria-label={`Assign class on ${day} ${slot.label}`}
                              className={`flex h-16 w-full flex-col items-center justify-center rounded-md border border-dashed text-[11px] transition-colors ${
                                isTeacherLunchRow
                                  ? 'border-amber-200 bg-amber-50/70 font-medium text-amber-800'
                                  : isBlockedTeacherSlot
                                    ? 'border-red-200 bg-red-50/60 text-red-700 hover:bg-red-50'
                                    : isTeacherOffShift || isSectionOffShift
                                      ? 'border-slate-200/70 bg-slate-100/50 text-slate-400'
                                      : 'border-slate-200 bg-slate-50/30 text-slate-400 hover:border-blue-300 hover:bg-blue-50/40 hover:text-blue-900'
                              }`}
                            >
                              {emptyLabel}
                            </button>
                          </td>
                        );
                      }

                      const asgn = assignmentMap.get(primaryEntry.assignmentId);
                      const subj = asgn ? subjectMap.get(asgn.subjectId) : undefined;
                      const teacher = asgn ? teacherMap.get(asgn.teacherId) : undefined;
                      const section = asgn ? sectionMap.get(asgn.sectionId) : undefined;
                      const hasConflict =
                        cellEntries.length > 1 ||
                        cellEntries.some((ce) => conflictEntryIdSet.has(ce.id));

                      return (
                        <td key={key} className="border-r border-slate-200 p-1.5 align-top last:border-r-0">
                          <button
                            type="button"
                            onClick={() => openCellModal(day, slot.id, primaryEntry)}
                            aria-label={`Edit ${subj?.name ?? 'Class'} on ${day} ${slot.label}`}
                            className={`flex min-h-16 w-full flex-col justify-between rounded-md border p-2 text-left transition-colors ${
                              hasConflict
                                ? 'border-red-300 bg-red-50 hover:bg-red-100/70'
                                : 'border-slate-200 bg-white hover:border-blue-900/40 hover:bg-slate-50'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-mono text-[11px] font-semibold text-blue-900">
                                  {subj?.code ?? 'SUBJ'}
                                </span>
                                {hasConflict && (
                                  <span className="text-[10px] font-semibold text-red-600">
                                    Conflict
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 line-clamp-1 font-medium text-slate-900">
                                {subj?.name ?? 'Unknown Subject'}
                              </div>
                            </div>

                            <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] text-slate-500">
                              <span className="truncate">
                                {viewMode === 'section'
                                  ? teacher?.name
                                  : viewMode === 'teacher'
                                    ? section?.name
                                    : `${section?.name} · ${teacher?.name?.split(' ').pop()}`}
                              </span>
                              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                                {primaryEntry.room.replace('SHS Bldg ', '')}
                              </span>
                            </div>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Conflicts & Faculty Comfort Diagnostics */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Conflict Monitor */}
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Conflict &amp; Rule Diagnostics</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Enforces Max Consecutive Classes, adviser first period, complete weekly grids, and once-daily subjects.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {conflicts.length} alert(s)
              </span>
              {conflicts.length > 0 && (
                <button
                  type="button"
                  onClick={handleResolveConflictsClick}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-blue-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-950"
                >
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                  Resolve All Conflicts
                </button>
              )}
            </div>
          </div>

          {conflicts.length === 0 ? (
            <div className="mt-4 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <span>
                All class schedules are complete (no empty slots), conflict-free, without double periods, and prioritize adviser first-period &amp; faculty comfort.
              </span>
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {conflicts.map((c) => {
                const slotLabel = TIME_SLOTS.find((s) => s.id === c.slotId)?.shortLabel;
                const timeHeader =
                  c.day === 'All Week'
                    ? 'All Week'
                    : slotLabel
                      ? `${c.day} · ${slotLabel}`
                      : c.day;

                return (
                  <li
                    key={c.id}
                    className={`rounded-lg border px-3.5 py-3 text-xs ${
                      c.severity === 'error'
                        ? 'border-red-200 bg-red-50 text-red-900'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                    }`}
                  >
                    <div className="font-semibold">{timeHeader}</div>
                    <div className="mt-0.5">{c.message}</div>
                    {c.suggestion && (
                      <div
                        className={`mt-2 flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] ${
                          c.severity === 'error'
                            ? 'border-red-200/80 bg-white/80 text-red-900'
                            : 'border-amber-200/80 bg-white/80 text-amber-900'
                        }`}
                      >
                        <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          <strong className="font-semibold">Suggestion:</strong> {c.suggestion}
                        </span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Teacher Comfort Scorecard */}
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Faculty Comfort Breakdown</h3>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              Avg {comfortSummary.averageScore}%
            </span>
          </div>

          <div className="mt-4 divide-y divide-slate-200">
            {comfortSummary.metrics.map((m) => (
              <div key={m.teacherId} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('teacher');
                      setSelectedTeacherId(m.teacherId);
                    }}
                    className="font-medium text-slate-900 hover:text-blue-900 hover:underline text-left"
                  >
                    {m.teacherName}
                  </button>
                  <div className="mt-0.5 text-slate-500">
                    {m.weeklyHours === 0
                      ? 'No scheduled classes'
                      : m.issues.length === 0
                        ? 'Balanced daily load · respects preferences'
                        : m.issues.join(' · ')}
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums">
                  <span
                    className={`font-semibold ${
                      m.weeklyHours === 0
                        ? 'text-slate-400'
                        : m.score >= 85
                          ? 'text-emerald-700'
                          : m.score >= 65
                            ? 'text-amber-600'
                            : 'text-red-600'
                    }`}
                  >
                    {m.weeklyHours === 0 ? '—' : `${m.score}%`}
                  </span>
                  <div className="text-[11px] text-slate-400">{m.weeklyHours}h/wk</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Slot Assignment / Comfort-Ranked Adjustment Modal */}
      {activeCell && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="slot-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 id="slot-modal-title" className="text-lg font-semibold text-slate-900">
                  {activeCell.entry ? 'Adjust Scheduled Class (Comfort-Prioritized)' : 'Assign Class to Time Slot'}
                </h3>
                <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                  {activeCell.day} · {TIME_SLOTS.find((s) => s.id === activeCell.slotId)?.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveCell(null)}
                aria-label="Close slot editor"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {activeCell.entry ? (
              (() => {
                const entry = activeCell.entry;
                const asgn = assignmentMap.get(entry.assignmentId);
                const subj = asgn ? subjectMap.get(asgn.subjectId) : undefined;
                const teacher = asgn ? teacherMap.get(asgn.teacherId) : undefined;
                const section = asgn ? sectionMap.get(asgn.sectionId) : undefined;
                const visibleAlternatives = showUnavailableMoves
                  ? moveAlternatives
                  : moveAlternatives.filter((m) => m.valid).slice(0, 8);

                return (
                  <div className="mt-5 space-y-5">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
                      <div className="font-semibold text-slate-900">
                        {subj?.code} · {subj?.name}
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        Section: <span className="font-medium text-slate-900">{section?.name}</span> ({section?.sessionShift})
                        <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
                        Teacher: <span className="font-medium text-slate-900">{teacher?.name}</span>
                        <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
                        Shift: <span className="font-medium text-slate-900">{teacher?.sessionShift}</span>
                        <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
                        Lunch: <span className="font-medium text-slate-900">{slotMap.get(teacher?.lunchSlotId ?? '')?.shortLabel}</span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-end gap-3">
                        <div className="flex-1 min-w-[180px]">
                          <label htmlFor="slot-room-input" className="block text-xs font-medium text-slate-700">
                            Assigned Room
                          </label>
                          <input
                            id="slot-room-input"
                            list="slot-rooms-list"
                            value={editRoom}
                            onChange={(e) => setEditRoom(e.target.value)}
                            className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                          />
                          <datalist id="slot-rooms-list">
                            {allRooms.map((r) => (
                              <option key={r} value={r} />
                            ))}
                          </datalist>
                        </div>
                        <button
                          type="button"
                          onClick={saveEntryRoomOnly}
                          className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
                        >
                          Update Room
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveScheduleEntry(entry.id);
                            setActiveCell(null);
                          }}
                          className="whitespace-nowrap shrink-0 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                          Unschedule Slot
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                          <ArrowRightLeft className="h-4 w-4 text-blue-900" aria-hidden="true" />
                          Move to Comfort-Ranked Conflict-Free Slot
                        </h4>
                        <label className="flex items-center gap-1.5 text-xs text-slate-600">
                          <input
                            type="checkbox"
                            checked={showUnavailableMoves}
                            onChange={(e) => setShowUnavailableMoves(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-900"
                          />
                          Show conflicting slots
                        </label>
                      </div>

                      <div className="mt-2.5 max-h-64 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
                        {visibleAlternatives.length === 0 ? (
                          <div className="px-4 py-6 text-center text-xs text-slate-500">
                            No conflict-free alternative slots available.
                          </div>
                        ) : (
                          visibleAlternatives.map((alt) => {
                            const slotObj = TIME_SLOTS.find((s) => s.id === alt.slotId);
                            return (
                              <div
                                key={`${alt.day}-${alt.slotId}`}
                                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                                  alt.valid ? 'bg-white' : 'bg-slate-50 opacity-75'
                                }`}
                              >
                                <div>
                                  <div className="font-medium text-slate-900 tabular-nums">
                                    {alt.day} · {slotObj?.label}
                                  </div>
                                  <div className="mt-0.5 text-slate-500">
                                    {alt.valid ? (
                                      <>
                                        <span
                                          className={`font-medium ${
                                            alt.comfortScore >= 90
                                              ? 'text-emerald-700'
                                              : alt.comfortScore >= 75
                                                ? 'text-blue-900'
                                                : 'text-amber-700'
                                          }`}
                                        >
                                          {alt.comfortLabel} ({alt.comfortScore}%)
                                        </span>
                                        <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                                        <span>{alt.reasons.join(', ')}</span>
                                      </>
                                    ) : (
                                      <span className="text-red-600">{alt.conflictReason}</span>
                                    )}
                                  </div>
                                </div>

                                {alt.valid && (
                                  <button
                                    type="button"
                                    onClick={() => moveEntryToSlot(alt.day, alt.slotId)}
                                    className="whitespace-nowrap shrink-0 rounded-md bg-blue-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-950"
                                  >
                                    Move Here
                                  </button>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="mt-5 space-y-3">
                <p className="text-xs text-slate-600">
                  Select a subject assignment below. Conflicting placements are blocked automatically, and valid placements are ranked by teacher comfort.
                </p>
                <div className="max-h-80 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
                  {emptyCellCandidates.length === 0 ? (
                    <div className="px-4 py-8 text-center text-sm text-slate-500">
                      <CalendarClock className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
                      <div className="mt-2 font-medium text-slate-800">No assignments found for {activeSemester}</div>
                      <p className="mt-1 text-xs text-slate-500">
                        Assign subjects and sections to teachers in the Faculty tab first.
                      </p>
                    </div>
                  ) : (
                    emptyCellCandidates.map(
                      ({ assignment, subject, section, teacher, placedCount, target, evaluation }) => (
                        <div
                          key={assignment.id}
                          className={`flex items-center justify-between gap-3 px-4 py-3 text-xs ${
                            evaluation.valid ? 'bg-white' : 'bg-slate-50/80'
                          }`}
                        >
                          <div>
                            <div className="font-medium text-slate-900">
                              <span className="font-mono text-blue-900">{subject?.code}</span>
                              <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                              <span>{subject?.name}</span>
                            </div>
                            <div className="mt-0.5 text-slate-600 tabular-nums">
                              {section?.name} · {teacher?.name} · {placedCount}/{target} hrs scheduled
                            </div>
                            <div className="mt-0.5">
                              {evaluation.valid ? (
                                <span
                                  className={`font-medium ${
                                    evaluation.comfortScore >= 90
                                      ? 'text-emerald-700'
                                      : evaluation.comfortScore >= 75
                                        ? 'text-blue-900'
                                        : 'text-amber-700'
                                  }`}
                                >
                                  {evaluation.comfortLabel} ({evaluation.comfortScore}%) — {evaluation.reasons.join(', ')}
                                </span>
                              ) : (
                                <span className="text-red-600">{evaluation.conflictReason}</span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={!evaluation.valid}
                            onClick={() => assignToEmptyCell(assignment)}
                            className="whitespace-nowrap shrink-0 rounded-md bg-blue-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-950 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                          >
                            {evaluation.valid ? 'Assign' : 'Conflict'}
                          </button>
                        </div>
                      )
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={clearConfirmOpen}
        title={`Clear ${activeSemester} Timetable`}
        description={`Remove all scheduled time slots for ${activeSemester}? Subject catalog, faculty, and section assignments will remain intact.`}
        confirmLabel="Clear Timetable"
        destructive
        onConfirm={() => {
          onClearSemesterSchedule();
          setClearConfirmOpen(false);
          setBanner({ tone: 'info', text: `Cleared all timetable slots for ${activeSemester}.` });
        }}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  );
};
