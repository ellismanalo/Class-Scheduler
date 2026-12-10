import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  GraduationCap,
  Layers,
  Menu,
  Printer,
  RotateCcw,
  Users,
  X,
} from 'lucide-react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { PrintableView } from './components/PrintableView';
import { SectionsView } from './components/SectionsView';
import { SubjectsView } from './components/SubjectsView';
import { TeachersView } from './components/TeachersView';
import { TimetableView } from './components/TimetableView';
import { createInitialSeedState, SEMESTERS } from './data/depedCurriculum';
import {
  ScheduleEntry,
  SchedulerState,
  Section,
  Semester,
  Subject,
  Teacher,
  TeachingAssignment,
} from './types/scheduler';
import {
  generateComfortFirstSchedule,
  optimizeScheduleForTeacherComfort,
  randomlyAssignSectionsToTeachers,
  resolveScheduleConflicts,
} from './utils/schedulerEngine';

type NavTab = 'timetable' | 'subjects' | 'teachers' | 'sections' | 'print';

const STORAGE_KEY = 'vphs-shs-scheduler-state-v5';

function buildSeededInitialState(): SchedulerState {
  let current = createInitialSeedState();
  for (const sem of SEMESTERS) {
    const generated = generateComfortFirstSchedule(current, sem);
    current = {
      ...current,
      schedule: generated.schedule,
    };
  }
  return current;
}

function loadInitialState(): SchedulerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SchedulerState;
      if (
        parsed &&
        SEMESTERS.includes(parsed.activeSemester) &&
        Array.isArray(parsed.subjects) &&
        Array.isArray(parsed.teachers) &&
        parsed.teachers.every((t) => Boolean(t.sessionShift && t.lunchSlotId)) &&
        parsed.sections.every((s) => Boolean(s.sessionShift))
      ) {
        return parsed;
      }
    }
  } catch {
    // Fallback to clean seed state
  }
  return buildSeededInitialState();
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'timetable', label: 'Master Timetable', icon: CalendarDays },
  { id: 'subjects', label: 'DepEd Subjects', icon: BookOpen },
  { id: 'teachers', label: 'Faculty & Loads', icon: Users },
  { id: 'sections', label: 'SHS Sections', icon: Layers },
  { id: 'print', label: 'Printable Schedules', icon: Printer },
];

export default function App() {
  const [state, setState] = useState<SchedulerState>(() => loadInitialState());
  const [activeTab, setActiveTab] = useState<NavTab>('timetable');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  const setActiveSemester = (semester: Semester) => {
    setState((prev) => ({ ...prev, activeSemester: semester }));
  };

  // Subject CRUD
  const handleAddSubject = (payload: Omit<Subject, 'id'>) => {
    const id = `subj-${payload.code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`;
    setState((prev) => ({
      ...prev,
      subjects: [...prev.subjects, { ...payload, id }],
    }));
  };

  const handleUpdateSubject = (updated: Subject) => {
    setState((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s) => (s.id === updated.id ? updated : s)),
    }));
  };

  const handleDeleteSubjects = (subjectIds: string[]) => {
    const idSet = new Set(subjectIds);
    if (idSet.size === 0) return;
    setState((prev) => {
      const removedAsgnIds = new Set(
        prev.assignments.filter((a) => idSet.has(a.subjectId)).map((a) => a.id)
      );
      return {
        ...prev,
        subjects: prev.subjects.filter((s) => !idSet.has(s.id)),
        assignments: prev.assignments.filter((a) => !idSet.has(a.subjectId)),
        schedule: prev.schedule.filter((e) => !removedAsgnIds.has(e.assignmentId)),
        teachers: prev.teachers.map((t) => ({
          ...t,
          specializations: t.specializations.filter((id) => !idSet.has(id)),
        })),
      };
    });
  };

  // Teacher CRUD & Assignments
  const handleAddTeacher = (payload: Omit<Teacher, 'id'>) => {
    const id = `t-${Date.now()}`;
    setState((prev) => ({
      ...prev,
      teachers: [...prev.teachers, { ...payload, id }],
    }));
  };

  const handleUpdateTeacher = (updated: Teacher) => {
    setState((prev) => ({
      ...prev,
      teachers: prev.teachers.map((t) => (t.id === updated.id ? updated : t)),
    }));
  };

  const handleDeleteTeacher = (teacherId: string) => {
    setState((prev) => {
      const removedAsgnIds = new Set(
        prev.assignments.filter((a) => a.teacherId === teacherId).map((a) => a.id)
      );
      return {
        ...prev,
        teachers: prev.teachers.filter((t) => t.id !== teacherId),
        assignments: prev.assignments.filter((a) => a.teacherId !== teacherId),
        schedule: prev.schedule.filter((e) => !removedAsgnIds.has(e.assignmentId)),
        sections: prev.sections.map((sec) =>
          sec.adviserId === teacherId ? { ...sec, adviserId: '' } : sec
        ),
      };
    });
  };

  const handleAddAssignment = (payload: Omit<TeachingAssignment, 'id'>) => {
    const id = `asgn-${Date.now()}`;
    setState((prev) => ({
      ...prev,
      assignments: [...prev.assignments, { ...payload, id }],
    }));
  };

  const handleRemoveAssignment = (assignmentId: string) => {
    setState((prev) => ({
      ...prev,
      assignments: prev.assignments.filter((a) => a.id !== assignmentId),
      schedule: prev.schedule.filter((e) => e.assignmentId !== assignmentId),
    }));
  };

  const handleRandomAssignSections = (options: {
    mode: 'unassigned-only' | 'reshuffle-all';
    respectSpecialization: boolean;
  }) => {
    let summary = { assignedCount: 0, createdCount: 0, electiveCount: 0 };
    setState((prev) => {
      const res = randomlyAssignSectionsToTeachers(prev, {
        semester: prev.activeSemester,
        mode: options.mode,
        respectSpecialization: options.respectSpecialization,
      });
      summary = {
        assignedCount: res.assignedCount,
        createdCount: res.createdCount,
        electiveCount: res.electiveCount,
      };

      const validIds = new Set(res.assignments.map((a) => a.id));
      const cleanedSchedule = prev.schedule.filter((e) => validIds.has(e.assignmentId));

      // Automatically schedule newly assigned Core + Elective loads onto the timetable
      const gen = generateComfortFirstSchedule(
        {
          ...prev,
          assignments: res.assignments,
          schedule: options.mode === 'reshuffle-all'
            ? cleanedSchedule.filter((e) => e.semester !== prev.activeSemester)
            : cleanedSchedule,
        },
        prev.activeSemester,
        { preserveExisting: options.mode === 'unassigned-only' }
      );

      return {
        ...prev,
        assignments: res.assignments,
        schedule: gen.schedule,
      };
    });
    return summary;
  };

  // Section CRUD
  const handleAddSection = (payload: Omit<Section, 'id'>) => {
    const id = `sec-${Date.now()}`;
    setState((prev) => ({
      ...prev,
      sections: [...prev.sections, { ...payload, id }],
    }));
  };

  const handleUpdateSection = (updated: Section) => {
    setState((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === updated.id ? updated : s)),
    }));
  };

  const handleDeleteSection = (sectionId: string) => {
    setState((prev) => {
      const removedAsgnIds = new Set(
        prev.assignments.filter((a) => a.sectionId === sectionId).map((a) => a.id)
      );
      return {
        ...prev,
        sections: prev.sections.filter((s) => s.id !== sectionId),
        assignments: prev.assignments.filter((a) => a.sectionId !== sectionId),
        schedule: prev.schedule.filter((e) => !removedAsgnIds.has(e.assignmentId)),
      };
    });
  };

  // Timetable Actions
  const handleAutoSchedule = (preserveExisting: boolean) => {
    let summary = {
      scheduledSessions: 0,
      unscheduledCount: 0,
      resolvedConflictCount: 0,
      remainingConflictCount: 0,
    };
    setState((prev) => {
      const res = generateComfortFirstSchedule(prev, prev.activeSemester, { preserveExisting });
      summary = {
        scheduledSessions: res.scheduledSessions,
        unscheduledCount: res.unscheduledAssignments.length,
        resolvedConflictCount: res.resolvedConflictCount,
        remainingConflictCount: res.remainingConflictCount,
      };
      return {
        ...prev,
        schedule: res.schedule,
      };
    });
    return summary;
  };

  const handleResolveConflicts = () => {
    let summary = {
      scheduledSessions: 0,
      unscheduledCount: 0,
      resolvedConflictCount: 0,
      remainingConflictCount: 0,
    };
    setState((prev) => {
      const res = resolveScheduleConflicts(prev, prev.activeSemester);
      summary = {
        scheduledSessions: res.scheduledSessions,
        unscheduledCount: res.unscheduledAssignments.length,
        resolvedConflictCount: res.resolvedConflictCount,
        remainingConflictCount: res.remainingConflictCount,
      };
      return {
        ...prev,
        schedule: res.schedule,
      };
    });
    return summary;
  };

  const handleOptimizeComfort = () => {
    let summary = { improvedMoves: 0, beforeAvgComfort: 100, afterAvgComfort: 100 };
    setState((prev) => {
      const res = optimizeScheduleForTeacherComfort(prev, prev.activeSemester);
      summary = {
        improvedMoves: res.improvedMoves,
        beforeAvgComfort: res.beforeAvgComfort,
        afterAvgComfort: res.afterAvgComfort,
      };
      return {
        ...prev,
        schedule: res.schedule,
      };
    });
    return summary;
  };

  const handleClearSemesterSchedule = () => {
    setState((prev) => ({
      ...prev,
      schedule: prev.schedule.filter((e) => e.semester !== prev.activeSemester),
    }));
  };

  const handleUpsertScheduleEntry = (entry: ScheduleEntry) => {
    setState((prev) => {
      const exists = prev.schedule.some((e) => e.id === entry.id);
      return {
        ...prev,
        schedule: exists
          ? prev.schedule.map((e) => (e.id === entry.id ? entry : e))
          : [...prev.schedule, entry],
      };
    });
  };

  const handleRemoveScheduleEntry = (entryId: string) => {
    setState((prev) => ({
      ...prev,
      schedule: prev.schedule.filter((e) => e.id !== entryId),
    }));
  };

  const handleUpdateDocumentMeta = (meta: {
    schoolYear: string;
    principalName: string;
    coordinatorName: string;
  }) => {
    setState((prev) => ({
      ...prev,
      schoolYear: meta.schoolYear,
      principalName: meta.principalName,
      coordinatorName: meta.coordinatorName,
    }));
  };

  const handleResetDemo = () => {
    const fresh = buildSeededInitialState();
    setState(fresh);
    setResetConfirmOpen(false);
  };

  const currentTabTitle = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Master Timetable';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col justify-between border-r border-slate-200 bg-white lg:flex">
        <div>
          <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-900 text-white">
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="truncate font-display text-sm font-bold text-slate-900">
                VPHS-SHS
              </div>
              <div className="truncate text-xs text-slate-500">
                Class &amp; Faculty Scheduler
              </div>
            </div>
          </div>

          <nav className="space-y-1 p-3" aria-label="Primary Workspace Navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex w-full items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-slate-200 p-4 space-y-3">
          <div className="text-xs text-slate-500">
            <div className="font-medium text-slate-700">Vinzons Pilot High School</div>
            <div>Senior High School · {state.schoolYear}</div>
          </div>
          <button
            type="button"
            onClick={() => setResetConfirmOpen(true)}
            className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset Demo Data
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation Menu">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileNavOpen(false)} />
          <div className="relative z-10 flex w-64 flex-col justify-between bg-white p-4 shadow-xl">
            <div>
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <span className="font-display text-sm font-bold text-slate-900">VPHS-SHS Scheduler</span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <nav className="mt-4 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                        isActive ? 'bg-blue-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                setResetConfirmOpen(true);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Demo Data
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar (3-zone contract: Breadcrumb/Title — Semester Switcher — Print CTA) */}
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden text-slate-500 sm:inline whitespace-nowrap">VPHS-SHS</span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">/</span>
              <h1 className="truncate font-display text-sm font-semibold text-slate-900 sm:text-base">
                {currentTabTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Active Semester">
              {SEMESTERS.map((sem) => (
                <button
                  key={sem}
                  type="button"
                  onClick={() => setActiveSemester(sem)}
                  aria-label={sem}
                  aria-pressed={state.activeSemester === sem}
                  className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    state.activeSemester === sem
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className="hidden sm:inline">{sem}</span>
                  <span className="sm:hidden">{sem.replace(' Semester', '')}</span>
                </button>
              ))}
            </div>

            {activeTab !== 'print' && (
              <button
                type="button"
                onClick={() => setActiveTab('print')}
                className="hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print Schedules
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 sm:p-6">
          {activeTab === 'timetable' && (
            <TimetableView
              state={state}
              onAutoSchedule={handleAutoSchedule}
              onResolveConflicts={handleResolveConflicts}
              onOptimizeComfort={handleOptimizeComfort}
              onClearSemesterSchedule={handleClearSemesterSchedule}
              onUpsertScheduleEntry={handleUpsertScheduleEntry}
              onRemoveScheduleEntry={handleRemoveScheduleEntry}
            />
          )}

          {activeTab === 'subjects' && (
            <SubjectsView
              subjects={state.subjects}
              activeSemester={state.activeSemester}
              onAddSubject={handleAddSubject}
              onUpdateSubject={handleUpdateSubject}
              onDeleteSubject={(id) => handleDeleteSubjects([id])}
              onDeleteSubjects={handleDeleteSubjects}
            />
          )}

          {activeTab === 'teachers' && (
            <TeachersView
              teachers={state.teachers}
              subjects={state.subjects}
              sections={state.sections}
              assignments={state.assignments}
              schedule={state.schedule}
              activeSemester={state.activeSemester}
              onAddTeacher={handleAddTeacher}
              onUpdateTeacher={handleUpdateTeacher}
              onDeleteTeacher={handleDeleteTeacher}
              onAddAssignment={handleAddAssignment}
              onRemoveAssignment={handleRemoveAssignment}
              onRandomAssignSections={handleRandomAssignSections}
            />
          )}

          {activeTab === 'sections' && (
            <SectionsView
              sections={state.sections}
              teachers={state.teachers}
              subjects={state.subjects}
              assignments={state.assignments}
              schedule={state.schedule}
              activeSemester={state.activeSemester}
              onAddSection={handleAddSection}
              onUpdateSection={handleUpdateSection}
              onDeleteSection={handleDeleteSection}
            />
          )}

          {activeTab === 'print' && (
            <PrintableView
              state={state}
              onUpdateDocumentMeta={handleUpdateDocumentMeta}
            />
          )}
        </main>
      </div>

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Reset to Default VPHS-SHS Data"
        description="Restore the default Vinzons Pilot High School Senior High School curriculum, faculty, sections, and conflict-free schedule? Any custom edits will be replaced."
        confirmLabel="Reset Data"
        destructive
        onConfirm={handleResetDemo}
        onCancel={() => setResetConfirmOpen(false)}
      />
    </div>
  );
}
