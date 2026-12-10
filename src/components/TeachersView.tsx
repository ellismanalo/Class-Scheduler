import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  Edit2,
  Plus,
  Search,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  DAYS_OF_WEEK,
  LUNCH_BREAK_OPTIONS,
  TIME_SLOTS,
  VPHS_ROOMS,
} from '../data/depedCurriculum';
import {
  DayOfWeek,
  ScheduleEntry,
  Section,
  Semester,
  SessionShift,
  Subject,
  Teacher,
  TeachingAssignment,
} from '../types/scheduler';
import {
  evaluateTeacherComfort,
  getSectionShiftWindowLabel,
  getTeacherShiftWindowLabel,
  getTeacherWeeklyHours,
  isSlotInTeacherShift,
  makeSlotKey,
} from '../utils/schedulerEngine';
import { ConfirmDialog } from './ConfirmDialog';

interface TeachersViewProps {
  teachers: Teacher[];
  subjects: Subject[];
  sections: Section[];
  assignments: TeachingAssignment[];
  schedule: ScheduleEntry[];
  activeSemester: Semester;
  onAddTeacher: (teacher: Omit<Teacher, 'id'>) => void;
  onUpdateTeacher: (teacher: Teacher) => void;
  onDeleteTeacher: (teacherId: string) => void;
  onAddAssignment: (assignment: Omit<TeachingAssignment, 'id'>) => void;
  onRemoveAssignment: (assignmentId: string) => void;
  onRandomAssignSections: (options: {
    mode: 'unassigned-only' | 'reshuffle-all';
    respectSpecialization: boolean;
  }) => { assignedCount: number; createdCount: number; electiveCount?: number };
}

export const TeachersView: React.FC<TeachersViewProps> = ({
  teachers,
  subjects,
  sections,
  assignments,
  schedule,
  activeSemester,
  onAddTeacher,
  onUpdateTeacher,
  onDeleteTeacher,
  onAddAssignment,
  onRemoveAssignment,
  onRandomAssignSections,
}) => {
  const [teacherModalOpen, setTeacherModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<Teacher | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Teacher | null>(null);

  const [assignModalTeacher, setAssignModalTeacher] = useState<Teacher | null>(null);
  const [randomModalOpen, setRandomModalOpen] = useState(false);
  const [randomMode, setRandomMode] = useState<'unassigned-only' | 'reshuffle-all'>('unassigned-only');
  const [respectSpec, setRespectSpec] = useState(true);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Teacher form state
  const [name, setName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [position, setPosition] = useState('Teacher III');
  const [department, setDepartment] = useState('Mathematics & STEM');
  const [sessionShift, setSessionShift] = useState<SessionShift>('AM Session');
  const [lunchSlotId, setLunchSlotId] = useState<string>('slot-6');
  const [maxWeeklyHours, setMaxWeeklyHours] = useState(24);
  const [specializations, setSpecializations] = useState<string[]>([]);
  const [subjectPickerSearch, setSubjectPickerSearch] = useState('');
  const [maxConsecutiveHours, setMaxConsecutiveHours] = useState(2);
  const [maxDailyHours, setMaxDailyHours] = useState(6);
  const [avoidSplitShiftGaps, setAvoidSplitShiftGaps] = useState(true);
  const [blockedSlotKeys, setBlockedSlotKeys] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  // Multi-subject assignment modal state
  const [newSectionId, setNewSectionId] = useState(sections[0]?.id ?? '');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [assignSubjSearch, setAssignSubjSearch] = useState('');
  const [newRoom, setNewRoom] = useState(VPHS_ROOMS[0]);
  const [assignError, setAssignError] = useState<string | null>(null);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const sectionMap = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections]);
  const slotMap = useMemo(() => new Map(TIME_SLOTS.map((s) => [s.id, s])), [TIME_SLOTS]);
  const semesterSubjects = useMemo(
    () => subjects.filter((s) => s.semester === activeSemester),
    [subjects, activeSemester]
  );

  const filteredAllSubjectsForModal = useMemo(() => {
    const q = subjectPickerSearch.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.strand.toLowerCase().includes(q)
    );
  }, [subjects, subjectPickerSearch]);

  const filteredSemesterSubjectsForAssign = useMemo(() => {
    const q = assignSubjSearch.trim().toLowerCase();
    const list = !q
      ? semesterSubjects
      : semesterSubjects.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.code.toLowerCase().includes(q) ||
            s.strand.toLowerCase().includes(q)
        );
    // Prioritize teacher's assigned DepEd subjects first
    if (!assignModalTeacher) return list;
    const specSet = new Set(assignModalTeacher.specializations);
    return [...list].sort((a, b) => {
      const aSpec = specSet.has(a.id) ? 1 : 0;
      const bSpec = specSet.has(b.id) ? 1 : 0;
      return bSpec - aSpec;
    });
  }, [semesterSubjects, assignSubjSearch, assignModalTeacher]);

  const openAddTeacher = () => {
    setEditingTeacher(null);
    setName('');
    setEmployeeId(`DEPED-VPHS-0${Math.floor(320 + Math.random() * 600)}`);
    setPosition('Teacher II');
    setDepartment('Languages & Communication');
    setSessionShift('AM Session');
    setLunchSlotId('slot-6');
    setMaxWeeklyHours(24);
    setSpecializations([]);
    setSubjectPickerSearch('');
    setMaxConsecutiveHours(2);
    setMaxDailyHours(6);
    setAvoidSplitShiftGaps(true);
    setBlockedSlotKeys([]);
    setFormError(null);
    setTeacherModalOpen(true);
  };

  const openEditTeacher = (t: Teacher) => {
    setEditingTeacher(t);
    setName(t.name);
    setEmployeeId(t.employeeId);
    setPosition(t.position);
    setDepartment(t.department);
    setSessionShift(t.sessionShift);
    setLunchSlotId(t.lunchSlotId);
    setMaxWeeklyHours(t.maxWeeklyHours);
    setSpecializations(t.specializations);
    setSubjectPickerSearch('');
    setMaxConsecutiveHours(t.comfort.maxConsecutiveHours);
    setMaxDailyHours(t.comfort.maxDailyHours);
    setAvoidSplitShiftGaps(t.comfort.avoidSplitShiftGaps);
    setBlockedSlotKeys(t.comfort.blockedSlotKeys);
    setFormError(null);
    setTeacherModalOpen(true);
  };

  const openAssignModal = (t: Teacher) => {
    setAssignModalTeacher(t);
    const matchingShiftSection = sections.find((s) => s.sessionShift === t.sessionShift) ?? sections[0];
    setNewSectionId(matchingShiftSection?.id ?? '');
    setSelectedSubjectIds([]);
    setAssignSubjSearch('');
    setNewRoom(matchingShiftSection?.homeRoom ?? VPHS_ROOMS[0]);
    setAssignError(null);
  };

  const toggleSpecialization = (subjId: string) => {
    setSpecializations((prev) =>
      prev.includes(subjId) ? prev.filter((id) => id !== subjId) : [...prev, subjId]
    );
  };

  const toggleAssignSubject = (subjId: string) => {
    setSelectedSubjectIds((prev) =>
      prev.includes(subjId) ? prev.filter((id) => id !== subjId) : [...prev, subjId]
    );
  };

  const toggleBlockedSlot = (day: DayOfWeek, slotId: string) => {
    const key = makeSlotKey(day, slotId);
    setBlockedSlotKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleTeacherSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !employeeId.trim()) {
      setFormError('Teacher full name and DepEd Employee ID are required.');
      return;
    }
    if (maxWeeklyHours < 4 || maxWeeklyHours > 36) {
      setFormError('Max weekly hours must be between 4 and 36.');
      return;
    }

    const payload: Omit<Teacher, 'id'> = {
      name: name.trim(),
      employeeId: employeeId.trim(),
      position: position.trim() || 'Teacher I',
      department: department.trim() || 'General Faculty',
      sessionShift,
      lunchSlotId,
      specializations,
      maxWeeklyHours,
      comfort: {
        maxConsecutiveHours,
        maxDailyHours,
        avoidSplitShiftGaps,
        blockedSlotKeys,
      },
    };

    if (editingTeacher) {
      onUpdateTeacher({ ...payload, id: editingTeacher.id });
      setStatusNotice(`Updated ${payload.name} (${payload.sessionShift} · Lunch ${slotMap.get(payload.lunchSlotId)?.shortLabel}).`);
    } else {
      onAddTeacher(payload);
      setStatusNotice(`Added ${payload.name} (${payload.sessionShift}) to VPHS-SHS Faculty.`);
    }
    setTeacherModalOpen(false);
  };

  const handleAddAssignmentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalTeacher) return;
    if (!newSectionId) {
      setAssignError('Please choose a student section.');
      return;
    }
    if (selectedSubjectIds.length === 0) {
      setAssignError('Please select at least one DepEd subject to assign.');
      return;
    }

    const conflicts: string[] = [];
    let added = 0;

    for (const subjId of selectedSubjectIds) {
      const existing = assignments.find(
        (a) =>
          a.semester === activeSemester &&
          a.sectionId === newSectionId &&
          a.subjectId === subjId
      );
      if (existing) {
        const subj = subjectMap.get(subjId);
        const existingTeacher = teachers.find((t) => t.id === existing.teacherId);
        conflicts.push(`${subj?.code ?? subjId} (assigned to ${existingTeacher?.name ?? 'another teacher'})`);
        continue;
      }

      onAddAssignment({
        semester: activeSemester,
        sectionId: newSectionId,
        subjectId: subjId,
        teacherId: assignModalTeacher.id,
        room: newRoom.trim() || sectionMap.get(newSectionId)?.homeRoom || VPHS_ROOMS[0],
      });
      added += 1;
    }

    if (conflicts.length > 0 && added === 0) {
      setAssignError(`Already assigned in this section: ${conflicts.join(', ')}.`);
      return;
    }

    if (conflicts.length > 0) {
      setAssignError(`Assigned ${added} subject(s). Skipped already-assigned: ${conflicts.join(', ')}.`);
    } else {
      setAssignError(null);
    }
    setSelectedSubjectIds([]);
  };

  const handleRunRandomAssign = () => {
    const res = onRandomAssignSections({
      mode: randomMode,
      respectSpecialization: respectSpec,
    });
    setRandomModalOpen(false);
    setStatusNotice(
      `Randomly assigned ${res.assignedCount} section-subject loads (${res.electiveCount ?? 0} elective(s), ${res.createdCount} new pairings) and updated the ${activeSemester} timetable.`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-xl">
          <h2 className="text-xl font-semibold text-slate-900">Faculty, Shifts &amp; Section Loads</h2>
          <p className="mt-1 text-sm text-slate-600">
            Configure AM/PM session shifts (7 AM–3 PM / 9 AM–5 PM), adjustable lunch breaks, assigned DepEd subjects, and section loads.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setRandomModalOpen(true)}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            <Shuffle className="h-4 w-4 text-blue-900" aria-hidden="true" />
            Randomly Assign Sections
          </button>
          <button
            type="button"
            onClick={openAddTeacher}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Add Teacher
          </button>
        </div>
      </div>

      {statusNotice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{statusNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Dismiss notification"
            className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Faculty Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {teachers.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <Users className="h-8 w-8 text-slate-400" aria-hidden="true" />
            <h3 className="mt-3 text-base font-semibold text-slate-900">No faculty members yet</h3>
            <p className="mt-1 text-sm text-slate-500">Add Senior High School teachers to assign DepEd subjects and sections.</p>
            <button
              type="button"
              onClick={openAddTeacher}
              className="mt-4 whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
            >
              Add Teacher
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Faculty Member</th>
                  <th className="px-4 py-3">Session Shift &amp; Lunch</th>
                  <th className="px-4 py-3">Assigned Sections &amp; Subjects</th>
                  <th className="px-4 py-3 text-right">Weekly Load</th>
                  <th className="px-4 py-3 text-right">Comfort Score</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {teachers.map((t) => {
                  const teacherAsgns = assignments.filter(
                    (a) => a.semester === activeSemester && a.teacherId === t.id
                  );
                  const weeklyHrs = getTeacherWeeklyHours(t.id, assignments, subjects, activeSemester);
                  const comfort = evaluateTeacherComfort(t, assignments, schedule, activeSemester);
                  const overloaded = weeklyHrs > t.maxWeeklyHours;
                  const lunchLabel = slotMap.get(t.lunchSlotId)?.shortLabel ?? '12:00–1:00';

                  return (
                    <tr key={t.id} className="align-top hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-slate-900">{t.name}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {t.position}
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                          {t.department}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {t.employeeId}
                          {t.specializations.length > 0 && (
                            <>
                              <span className="mx-1.5 text-slate-300">·</span>
                              <span>{t.specializations.length} DepEd subj(s)</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {t.sessionShift}
                          <span className="ml-1.5 font-mono font-normal text-slate-500 tabular-nums">
                            ({getTeacherShiftWindowLabel(t.sessionShift)})
                          </span>
                        </div>
                        <div className="mt-0.5 tabular-nums">
                          Lunch: <span className="font-mono text-slate-800">{lunchLabel}</span>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                          Max {t.comfort.maxConsecutiveHours} consec
                        </div>
                        {t.comfort.blockedSlotKeys.length > 0 && (
                          <div className="mt-0.5 text-slate-500 tabular-nums">
                            {t.comfort.blockedSlotKeys.length} blocked prep slot(s)
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        {teacherAsgns.length === 0 ? (
                          <span className="text-xs text-slate-400">No sections assigned for {activeSemester}</span>
                        ) : (
                          <div className="space-y-1">
                            {teacherAsgns.map((a) => {
                              const sec = sectionMap.get(a.sectionId);
                              const subj = subjectMap.get(a.subjectId);
                              return (
                                <div key={a.id} className="text-xs text-slate-700">
                                  <span className="font-medium text-slate-900">{sec?.name ?? a.sectionId}</span>
                                  <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                                  <span>{subj?.code ?? a.subjectId}</span>
                                  <span className="mx-1 text-slate-400">({subj?.weeklyHours ?? 0}h)</span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            overloaded ? 'text-red-600' : 'text-slate-900'
                          }`}
                        >
                          {weeklyHrs} / {t.maxWeeklyHours} hrs
                        </span>
                        <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                          {teacherAsgns.length} class load(s)
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div
                          className={`font-mono text-sm font-semibold tabular-nums ${
                            comfort.weeklyHours === 0
                              ? 'text-slate-400'
                              : comfort.score >= 85
                                ? 'text-emerald-700'
                                : comfort.score >= 65
                                  ? 'text-amber-600'
                                  : 'text-red-600'
                          }`}
                        >
                          {comfort.weeklyHours === 0 ? '—' : `${comfort.score}%`}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {comfort.weeklyHours === 0
                            ? 'Unscheduled'
                            : comfort.issues.length === 0
                              ? 'Optimal'
                              : `${comfort.issues.length} issue(s)`}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openAssignModal(t)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            aria-label={`Assign sections for ${t.name}`}
                          >
                            <BookMarked className="h-3.5 w-3.5 text-blue-900" aria-hidden="true" />
                            Assign
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditTeacher(t)}
                            aria-label={`Edit ${t.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Edit2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(t)}
                            aria-label={`Delete ${t.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Teacher, Session Shift, Lunch Break & Multi-Subject Picker Modal */}
      {teacherModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="teacher-modal-title"
        >
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 id="teacher-modal-title" className="text-lg font-semibold text-slate-900">
                  {editingTeacher ? 'Edit Faculty, Shift & Comfort Profile' : 'Add SHS Teacher'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Configure AM/PM shift, adjustable lunch break, DepEd assigned subjects, and schedule comfort rules.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTeacherModalOpen(false)}
                aria-label="Close teacher dialog"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleTeacherSubmit} className="mt-5 space-y-6">
              {formError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {formError}
                </div>
              )}

              {/* Profile Details */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="t-name" className="block text-xs font-medium text-slate-700">
                    Full Name
                  </label>
                  <input
                    id="t-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Juan Carlo M. Reyes"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="t-empid" className="block text-xs font-medium text-slate-700">
                    DepEd Employee ID
                  </label>
                  <input
                    id="t-empid"
                    type="text"
                    required
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="t-position" className="block text-xs font-medium text-slate-700">
                    Position / Rank
                  </label>
                  <select
                    id="t-position"
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value="Teacher I">Teacher I</option>
                    <option value="Teacher II">Teacher II</option>
                    <option value="Teacher III">Teacher III</option>
                    <option value="Master Teacher I">Master Teacher I</option>
                    <option value="Master Teacher II">Master Teacher II</option>
                    <option value="Special Science Teacher I">Special Science Teacher I</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="t-dept" className="block text-xs font-medium text-slate-700">
                      Department
                    </label>
                    <input
                      id="t-dept"
                      type="text"
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="t-max-weekly" className="block text-xs font-medium text-slate-700">
                      Max Weekly Hrs
                    </label>
                    <input
                      id="t-max-weekly"
                      type="number"
                      min={4}
                      max={36}
                      value={maxWeeklyHours}
                      onChange={(e) => setMaxWeeklyHours(Number(e.target.value))}
                      className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-900 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Session Shift, Adjustable Lunch Break & Comfort Preferences */}
              <div className="border-t border-slate-200 pt-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <SlidersHorizontal className="h-4 w-4 text-blue-900" aria-hidden="true" />
                  <span>Session Shift, Lunch Break &amp; Comfort Preferences</span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  AM Session runs 7:00 AM – 3:00 PM; PM Session runs 9:00 AM – 5:00 PM. Lunch break is protected from scheduling.
                </p>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label htmlFor="t-shift" className="block text-xs font-medium text-slate-700">
                      Assigned Shift
                    </label>
                    <select
                      id="t-shift"
                      value={sessionShift}
                      onChange={(e) => setSessionShift(e.target.value as SessionShift)}
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                    >
                      <option value="AM Session">AM Session (7 AM – 3 PM)</option>
                      <option value="PM Session">PM Session (9 AM – 5 PM)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="t-lunch" className="block text-xs font-medium text-slate-700">
                      Adjustable Lunch Break
                    </label>
                    <select
                      id="t-lunch"
                      value={lunchSlotId}
                      onChange={(e) => setLunchSlotId(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                    >
                      {LUNCH_BREAK_OPTIONS.map((slot) => (
                        <option key={slot.id} value={slot.id}>
                          {slot.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="t-consec" className="block text-xs font-medium text-slate-700">
                      Max Consecutive Classes
                    </label>
                    <select
                      id="t-consec"
                      value={maxConsecutiveHours}
                      onChange={(e) => setMaxConsecutiveHours(Number(e.target.value))}
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                    >
                      <option value={2}>2 consecutive hrs</option>
                      <option value={3}>3 consecutive hrs</option>
                      <option value={4}>4 consecutive hrs</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="t-daily" className="block text-xs font-medium text-slate-700">
                      Max Daily Hrs (Cap: 6)
                    </label>
                    <input
                      id="t-daily"
                      type="number"
                      min={2}
                      max={6}
                      value={maxDailyHours}
                      onChange={(e) => setMaxDailyHours(Number(e.target.value))}
                      className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-900 focus:outline-none"
                    />
                  </div>
                </div>

                <label className="mt-3 flex items-center gap-2.5 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={avoidSplitShiftGaps}
                    onChange={(e) => setAvoidSplitShiftGaps(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-900"
                  />
                  <span>Avoid long split-shift vacant gaps (3+ idle hours between first &amp; last class)</span>
                </label>

                {/* Blocked / Prep Time Matrix (7 AM - 5 PM) */}
                <div className="mt-4">
                  <div className="text-xs font-medium text-slate-700">
                    Unavailable / Ancillary Prep Slots (7:00 AM – 5:00 PM)
                  </div>
                  <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-center text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                          <th className="px-2 py-1.5 text-left font-medium">Time</th>
                          {DAYS_OF_WEEK.map((d) => (
                            <th key={d} className="px-2 py-1.5 font-medium">
                              {d.slice(0, 3)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {TIME_SLOTS.map((slot) => {
                          const inShift = isSlotInTeacherShift(slot.id, sessionShift);
                          const isLunch = lunchSlotId === slot.id;
                          return (
                            <tr key={slot.id} className={!inShift ? 'bg-slate-50/70' : ''}>
                              <td className="px-2 py-1 text-left font-mono text-slate-600 whitespace-nowrap tabular-nums">
                                {slot.shortLabel}
                              </td>
                              {DAYS_OF_WEEK.map((day) => {
                                const key = makeSlotKey(day, slot.id);
                                if (!inShift) {
                                  return (
                                    <td key={key} className="p-1">
                                      <span className="block rounded py-1 text-[10px] text-slate-400">
                                        Off-Shift
                                      </span>
                                    </td>
                                  );
                                }
                                if (isLunch) {
                                  return (
                                    <td key={key} className="p-1">
                                      <span className="block rounded bg-amber-50 py-1 text-[10px] font-medium text-amber-800">
                                        Lunch
                                      </span>
                                    </td>
                                  );
                                }
                                const isBlocked = blockedSlotKeys.includes(key);
                                return (
                                  <td key={key} className="p-1">
                                    <button
                                      type="button"
                                      onClick={() => toggleBlockedSlot(day, slot.id)}
                                      aria-label={`${isBlocked ? 'Unblock' : 'Block'} ${day} ${slot.shortLabel}`}
                                      aria-pressed={isBlocked}
                                      className={`w-full rounded py-1 text-[11px] font-medium transition-colors ${
                                        isBlocked
                                          ? 'bg-red-100 text-red-800 hover:bg-red-200'
                                          : 'bg-slate-50 text-slate-500 hover:bg-slate-100'
                                      }`}
                                    >
                                      {isBlocked ? 'Blocked' : 'Open'}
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
              </div>

              {/* Multi-Select Assigned DepEd Subjects */}
              <div className="border-t border-slate-200 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      Assigned DepEd Subjects ({specializations.length} selected)
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Pick one or more subjects from the DepEd Subjects catalog that this teacher handles.
                    </p>
                  </div>
                  <div className="relative w-56">
                    <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <label htmlFor="t-subj-search" className="sr-only">
                      Filter DepEd subjects
                    </label>
                    <input
                      id="t-subj-search"
                      type="text"
                      value={subjectPickerSearch}
                      onChange={(e) => setSubjectPickerSearch(e.target.value)}
                      placeholder="Filter DepEd subjects..."
                      className="w-full rounded-md border border-slate-200 py-1 pr-2.5 pl-8 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="mt-3 grid max-h-48 grid-cols-1 gap-2 overflow-y-auto rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
                  {filteredAllSubjectsForModal.map((subj) => {
                    const checked = specializations.includes(subj.id);
                    return (
                      <label
                        key={subj.id}
                        className={`flex cursor-pointer items-start gap-2 rounded border p-2 text-xs transition-colors ${
                          checked
                            ? 'border-blue-900/30 bg-blue-50/50'
                            : 'border-transparent hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSpecialization(subj.id)}
                          className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-900 focus:ring-blue-900"
                        />
                        <span>
                          <span className="font-mono font-semibold text-slate-900">{subj.code}</span>
                          <span className="mx-1 text-slate-400">·</span>
                          <span className="text-slate-800">{subj.name}</span>
                          <span className="block text-[11px] text-slate-500">
                            Grade {subj.gradeLevel} · {subj.semester} · {subj.curriculumStandard ?? 'K-12 SHS'}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setTeacherModalOpen(false)}
                  className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
                >
                  {editingTeacher ? 'Save Changes' : 'Add Teacher'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Sections & Multiple DepEd Subjects Modal */}
      {assignModalTeacher && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="assign-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 id="assign-modal-title" className="text-lg font-semibold text-slate-900">
                  Assign Sections &amp; DepEd Subjects · {assignModalTeacher.name}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {assignModalTeacher.sessionShift} ({getTeacherShiftWindowLabel(assignModalTeacher.sessionShift)}) · Lunch{' '}
                  {slotMap.get(assignModalTeacher.lunchSlotId)?.shortLabel} · Load:{' '}
                  {getTeacherWeeklyHours(assignModalTeacher.id, assignments, subjects, activeSemester)} /{' '}
                  {assignModalTeacher.maxWeeklyHours} hrs/week
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignModalTeacher(null)}
                aria-label="Close assignment dialog"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 space-y-5">
              {/* Current Assignments */}
              <div>
                <h4 className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
                  Current Teaching Loads ({activeSemester})
                </h4>
                <div className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200">
                  {assignments.filter(
                    (a) => a.semester === activeSemester && a.teacherId === assignModalTeacher.id
                  ).length === 0 ? (
                    <div className="px-4 py-6 text-center text-sm text-slate-500">
                      No classes assigned yet. Select a section and pick one or more DepEd subjects below.
                    </div>
                  ) : (
                    assignments
                      .filter((a) => a.semester === activeSemester && a.teacherId === assignModalTeacher.id)
                      .map((a) => {
                        const sec = sectionMap.get(a.sectionId);
                        const subj = subjectMap.get(a.subjectId);
                        return (
                          <div key={a.id} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
                            <div>
                              <div className="font-medium text-slate-900">
                                {sec?.name ?? a.sectionId}
                                <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                                <span className="font-mono text-xs text-slate-700">{subj?.code ?? a.subjectId}</span>
                                <span className="ml-1.5 text-slate-700">{subj?.name}</span>
                              </div>
                              <div className="text-xs text-slate-500 tabular-nums">
                                {sec ? `${sec.sessionShift} (${getSectionShiftWindowLabel(sec.sessionShift)})` : ''} · Room: {a.room} · {subj?.weeklyHours ?? 0} hrs/week
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onRemoveAssignment(a.id)}
                              aria-label={`Remove ${subj?.code ?? 'subject'} from ${sec?.name ?? 'section'}`}
                              className="whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                            >
                              Remove
                            </button>
                          </div>
                        );
                      })
                  )}
                </div>
              </div>

              {/* Add Multiple DepEd Subjects to a Section */}
              <form onSubmit={handleAddAssignmentSubmit} className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Pick Section &amp; Multiple DepEd Subjects ({activeSemester})
                  </h4>
                  <span className="text-xs font-medium text-blue-900 tabular-nums">
                    {selectedSubjectIds.length} subject(s) selected
                  </span>
                </div>

                {assignError && (
                  <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {assignError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="assign-sec" className="block text-xs font-medium text-slate-700">
                      Target Section
                    </label>
                    <select
                      id="assign-sec"
                      value={newSectionId}
                      onChange={(e) => {
                        setNewSectionId(e.target.value);
                        const sec = sectionMap.get(e.target.value);
                        if (sec) setNewRoom(sec.homeRoom);
                      }}
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                    >
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.strand} · {s.sessionShift}: {getSectionShiftWindowLabel(s.sessionShift)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="assign-room" className="block text-xs font-medium text-slate-700">
                      Assigned Room
                    </label>
                    <input
                      id="assign-room"
                      list="assign-rooms-list"
                      value={newRoom}
                      onChange={(e) => setNewRoom(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                    />
                    <datalist id="assign-rooms-list">
                      {VPHS_ROOMS.map((r) => (
                        <option key={r} value={r} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="assign-subj-search" className="text-xs font-medium text-slate-700">
                      Choose Assigned Subjects (from DepEd Subjects)
                    </label>
                    <input
                      id="assign-subj-search"
                      type="text"
                      value={assignSubjSearch}
                      onChange={(e) => setAssignSubjSearch(e.target.value)}
                      placeholder="Search code or subject..."
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                    />
                  </div>

                  <div className="mt-2 grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto rounded-md border border-slate-200 bg-white p-2.5 sm:grid-cols-2">
                    {filteredSemesterSubjectsForAssign.map((subj) => {
                      const alreadyInSection = assignments.find(
                        (a) =>
                          a.semester === activeSemester &&
                          a.sectionId === newSectionId &&
                          a.subjectId === subj.id
                      );
                      const checked = selectedSubjectIds.includes(subj.id);
                      const isQualified = assignModalTeacher.specializations.includes(subj.id);

                      return (
                        <label
                          key={subj.id}
                          className={`flex items-start gap-2 rounded border p-2 text-xs ${
                            alreadyInSection
                              ? 'cursor-not-allowed border-slate-100 bg-slate-50 opacity-60'
                              : checked
                                ? 'cursor-pointer border-blue-900/30 bg-blue-50/50'
                                : 'cursor-pointer border-transparent hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={Boolean(alreadyInSection)}
                            checked={checked}
                            onChange={() => toggleAssignSubject(subj.id)}
                            className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-900 focus:ring-blue-900"
                          />
                          <div>
                            <div className="font-medium text-slate-900">
                              <span className="font-mono text-blue-900">{subj.code}</span>
                              <span className="mx-1 text-slate-400">·</span>
                              <span>{subj.name}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              G{subj.gradeLevel} · {subj.strand} · {subj.curriculumStandard ?? 'K-12 SHS'} · {subj.weeklyHours}h/wk
                              {isQualified && ' · Teacher Subject'}
                              {alreadyInSection && ' · Already Assigned'}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Assign Selected Subjects
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Random Section Assignment Modal */}
      {randomModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="random-assign-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 id="random-assign-title" className="text-lg font-semibold text-slate-900">
                  Randomly Assign Sections to Teachers
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Assigns 6 Core subjects + 1 Elective (25 hrs/week per section) across qualified faculty while matching AM/PM shifts and scheduling onto the timetable.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRandomModalOpen(false)}
                aria-label="Close random assign dialog"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div className="space-y-2.5">
                <span className="block text-xs font-medium text-slate-700">Assignment Scope</span>
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                  <input
                    type="radio"
                    name="random-mode"
                    checked={randomMode === 'unassigned-only'}
                    onChange={() => setRandomMode('unassigned-only')}
                    className="mt-1 h-4 w-4 text-blue-900 focus:ring-blue-900"
                  />
                  <div>
                    <div className="text-sm font-medium text-slate-900">Fill Missing Core &amp; Elective Subjects Only</div>
                    <div className="text-xs text-slate-500">
                      Keeps existing teacher-section pairings intact and randomly assigns any missing Core subjects or Electives up to 25 hrs/week.
                    </div>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                  <input
                    type="radio"
                    name="random-mode"
                    checked={randomMode === 'reshuffle-all'}
                    onChange={() => setRandomMode('reshuffle-all')}
                    className="mt-1 h-4 w-4 text-blue-900 focus:ring-blue-900"
                  />
                  <div>
                    <div className="text-sm font-medium text-slate-900">Re-shuffle All Sections (6 Core + 1 Elective)</div>
                    <div className="text-xs text-slate-500">
                      Randomly selects 6 Core + 1 Elective (25 hrs/week) per section in {activeSemester} and distributes loads fairly across teachers.
                    </div>
                  </div>
                </label>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={respectSpec}
                  onChange={(e) => setRespectSpec(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-900"
                />
                <span>Prioritize each teacher&apos;s assigned DepEd subjects (with balanced fallback)</span>
              </label>

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setRandomModalOpen(false)}
                  className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleRunRandomAssign}
                  className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
                >
                  <Shuffle className="h-4 w-4" aria-hidden="true" />
                  Run Random Assignment
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Faculty Member"
        description={`Remove "${deleteTarget?.name}" from the faculty roster? Their teaching assignments and scheduled classes will also be cleared.`}
        confirmLabel="Remove Teacher"
        destructive
        onConfirm={() => {
          if (deleteTarget) onDeleteTeacher(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
