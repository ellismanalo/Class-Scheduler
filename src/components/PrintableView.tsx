import React, { useMemo, useState } from 'react';
import { FileDown, Printer } from 'lucide-react';
import { DAYS_OF_WEEK, TIME_SLOTS } from '../data/depedCurriculum';
import { SchedulerState } from '../types/scheduler';
import {
  exportScheduleToPdf,
  getVisibleSlotsForSectionPdf,
  getVisibleSlotsForTeacherPdf,
} from '../utils/pdfExporter';
import {
  evaluateTeacherComfort,
  getSectionShiftWindowLabel,
  getTeacherShiftWindowLabel,
  isSlotInSectionShift,
  isSlotInTeacherShift,
  makeSlotKey,
} from '../utils/schedulerEngine';

interface PrintableViewProps {
  state: SchedulerState;
  onUpdateDocumentMeta: (meta: {
    schoolYear: string;
    principalName: string;
    coordinatorName: string;
  }) => void;
}

type PrintTargetType = 'section' | 'faculty';

export const PrintableView: React.FC<PrintableViewProps> = ({
  state,
  onUpdateDocumentMeta,
}) => {
  const { activeSemester, sections, teachers, subjects, assignments, schedule } = state;

  const [targetType, setTargetType] = useState<PrintTargetType>('section');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('ALL');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('ALL');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const sectionMap = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const assignmentMap = useMemo(() => new Map(assignments.map((a) => [a.id, a])), [assignments]);
  const slotMetaMap = useMemo(() => new Map(TIME_SLOTS.map((s) => [s.id, s])), []);

  const semesterEntries = useMemo(
    () => schedule.filter((e) => e.semester === activeSemester),
    [schedule, activeSemester]
  );

  const sectionsToRender = useMemo(() => {
    if (selectedSectionId === 'ALL') return sections;
    return sections.filter((s) => s.id === selectedSectionId);
  }, [sections, selectedSectionId]);

  const teachersToRender = useMemo(() => {
    if (selectedTeacherId === 'ALL') return teachers;
    return teachers.filter((t) => t.id === selectedTeacherId);
  }, [teachers, selectedTeacherId]);

  const renderOfficialHeader = (docTitle: string) => (
    <div className="border-b-2 border-slate-900 pb-3 text-center">
      <div className="text-[11px] font-medium tracking-wide text-slate-600 uppercase">
        Republic of the Philippines · Department of Education · Region V (Bicol)
      </div>
      <div className="text-xs font-medium text-slate-700">
        Schools Division Office of Camarines Norte · Vinzons District
      </div>
      <h3 className="mt-1 text-lg font-bold tracking-tight text-slate-900">
        VINZONS PILOT HIGH SCHOOL – SENIOR HIGH SCHOOL
      </h3>
      <div className="mt-0.5 text-sm font-semibold text-slate-800">
        {docTitle} · {state.schoolYear} ({activeSemester})
      </div>
    </div>
  );

  const handleExportPdf = () => {
    const res = exportScheduleToPdf(state, {
      targetType,
      selectedSectionId,
      selectedTeacherId,
    });
    setExportNotice(
      `Exported ${res.filename} (${res.pageCount} page${res.pageCount === 1 ? '' : 's'}).`
    );
  };

  return (
    <div className="space-y-6">
      {/* Controls Bar (hidden when printing) */}
      <div className="no-print space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Printable Class &amp; Faculty Schedules</h2>
            <p className="mt-1 text-sm text-slate-600">
              Generate official DepEd-formatted timetables for individual or all student sections and faculty members.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
            >
              <FileDown className="h-4 w-4" aria-hidden="true" />
              Export PDF
            </button>
          </div>
        </div>

        {exportNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
          >
            <span>{exportNotice}</span>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              className="text-xs font-medium text-emerald-800 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-4 lg:grid-cols-12">
          <div className="lg:col-span-9 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Printable schedule type">
              <button
                type="button"
                role="tab"
                aria-selected={targetType === 'section'}
                onClick={() => setTargetType('section')}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  targetType === 'section'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Student Sections
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={targetType === 'faculty'}
                onClick={() => setTargetType('faculty')}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  targetType === 'faculty'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Faculty Schedules
              </button>
            </div>

            {targetType === 'section' ? (
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="print-sec-select" className="sr-only">
                  Select student section to print
                </label>
                <select
                  id="print-sec-select"
                  value={selectedSectionId}
                  onChange={(e) => setSelectedSectionId(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                >
                  <option value="ALL">All Student Sections ({sections.length})</option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.strand})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="print-faculty-select" className="sr-only">
                  Select faculty member to print
                </label>
                <select
                  id="print-faculty-select"
                  value={selectedTeacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                >
                  <option value="ALL">All Faculty Members ({teachers.length})</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.position})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="print-sy" className="block text-[11px] font-medium text-slate-600">
              School Year
            </label>
            <input
              id="print-sy"
              type="text"
              value={state.schoolYear}
              onChange={(e) =>
                onUpdateDocumentMeta({
                  schoolYear: e.target.value,
                  principalName: state.principalName,
                  coordinatorName: state.coordinatorName,
                })
              }
              className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Printable Sheets */}
      <div className="space-y-8">
        {targetType === 'section'
          ? sectionsToRender.map((sec) => {
              const secAsgns = assignments.filter(
                (a) => a.semester === activeSemester && a.sectionId === sec.id
              );
              const asgnIdSet = new Set(secAsgns.map((a) => a.id));
              const secEntries = semesterEntries.filter((e) => asgnIdSet.has(e.assignmentId));
              const slotMap = new Map(
                secEntries.map((e) => [makeSlotKey(e.day, e.slotId), e])
              );
              const adviser = teacherMap.get(sec.adviserId);
              const visibleSlots = getVisibleSlotsForSectionPdf(sec, slotMap);

              return (
                <section
                  key={sec.id}
                  className="print-sheet rounded-xl border border-slate-200 bg-white p-8"
                >
                  {renderOfficialHeader('OFFICIAL CLASS PROGRAM (STUDENT SECTION)')}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-xs text-slate-800">
                    <div>
                      <span className="text-slate-500">Section: </span>
                      <span className="font-semibold text-slate-900">{sec.name}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Strand &amp; Shift: </span>
                      <span className="font-semibold text-slate-900">
                        {sec.strand} · {sec.sessionShift} ({getSectionShiftWindowLabel(sec.sessionShift)})
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Class Adviser: </span>
                      <span className="font-semibold text-slate-900">
                        {adviser?.name ?? 'TBA'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Home Room: </span>
                      <span className="font-semibold text-slate-900">{sec.homeRoom}</span>
                    </div>
                  </div>

                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full border-collapse border border-slate-300 text-left text-[11px]">
                      <thead>
                        <tr className="bg-slate-100 text-slate-900">
                          <th className="whitespace-nowrap border border-slate-300 px-2.5 py-2 font-semibold">Time</th>
                          {DAYS_OF_WEEK.map((d) => (
                            <th key={d} className="w-1/5 border border-slate-300 px-2.5 py-2 font-semibold">
                              {d}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleSlots.map((slot) => {
                          const inShift = isSlotInSectionShift(slot.id, sec.sessionShift);
                          return (
                            <tr key={slot.id} className={!inShift ? 'bg-slate-50/70' : ''}>
                              <td className="whitespace-nowrap border border-slate-300 px-2.5 py-2 font-mono text-[10px] font-medium text-slate-700 tabular-nums">
                                {slot.label}
                              </td>
                              {DAYS_OF_WEEK.map((day) => {
                                const entry = slotMap.get(makeSlotKey(day, slot.id));
                                if (!entry) {
                                  return (
                                    <td key={day} className="border border-slate-300 px-2.5 py-2 text-center text-[10px] text-slate-400">
                                      {inShift ? '—' : 'Off-Shift'}
                                    </td>
                                  );
                                }
                                const asgn = assignmentMap.get(entry.assignmentId);
                                const subj = asgn ? subjectMap.get(asgn.subjectId) : undefined;
                                const teacher = asgn ? teacherMap.get(asgn.teacherId) : undefined;
                                return (
                                  <td key={day} className="border border-slate-300 px-2.5 py-2 align-top">
                                    <div className="font-mono font-semibold text-slate-900">
                                      {subj?.code ?? 'SUBJ'}
                                    </div>
                                    <div className="mt-0.5 text-[10px] text-slate-600">
                                      {teacher?.name ?? 'TBA'} · {entry.room}
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Subject Summary */}
                  <div className="mt-4">
                    <div className="text-[11px] font-semibold text-slate-800">
                      Enrolled DepEd SHS Subjects ({secAsgns.length})
                    </div>
                    <div className="mt-1 grid grid-cols-1 gap-x-6 gap-y-1 text-[11px] text-slate-700 sm:grid-cols-2">
                      {secAsgns.map((a) => {
                        const subj = subjectMap.get(a.subjectId);
                        const t = teacherMap.get(a.teacherId);
                        return (
                          <div key={a.id} className="flex justify-between border-b border-slate-100 py-0.5">
                            <span>
                              <span className="font-mono font-medium">{subj?.code}</span>{' '}
                              <span className="text-slate-500">({subj?.weeklyHours ?? 0}h/wk)</span>
                            </span>
                            <span className="ml-2 shrink-0 text-slate-500">{t?.name}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>
              );
            })
          : teachersToRender.map((teacher) => {
              const tAsgns = assignments.filter(
                (a) => a.semester === activeSemester && a.teacherId === teacher.id
              );
              const asgnIdSet = new Set(tAsgns.map((a) => a.id));
              const tEntries = semesterEntries.filter((e) => asgnIdSet.has(e.assignmentId));
              const slotMap = new Map(
                tEntries.map((e) => [makeSlotKey(e.day, e.slotId), e])
              );
              const comfort = evaluateTeacherComfort(
                teacher,
                assignments,
                schedule,
                activeSemester
              );
              const visibleSlots = getVisibleSlotsForTeacherPdf(teacher, slotMap);

              return (
                <section
                  key={teacher.id}
                  className="print-sheet rounded-xl border border-slate-200 bg-white p-8"
                >
                  {renderOfficialHeader("TEACHER'S INDIVIDUAL PROGRAM (FACULTY SCHEDULE)")}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-xs text-slate-800">
                    <div>
                      <span className="text-slate-500">Faculty Name: </span>
                      <span className="font-semibold text-slate-900">{teacher.name}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Shift: </span>
                      <span className="font-semibold text-slate-900">
                        {teacher.sessionShift} ({getTeacherShiftWindowLabel(teacher.sessionShift)})
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Lunch Break: </span>
                      <span className="font-semibold text-slate-900">
                        {slotMetaMap.get(teacher.lunchSlotId)?.shortLabel ?? '12:00–1:00'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Teaching Load: </span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {tEntries.length} hrs / week ({comfort.score}% Comfort)
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full border-collapse border border-slate-300 text-left text-[11px]">
                      <thead>
                        <tr className="bg-slate-100 text-slate-900">
                          <th className="whitespace-nowrap border border-slate-300 px-2.5 py-2 font-semibold">Time</th>
                          {DAYS_OF_WEEK.map((d) => (
                            <th key={d} className="w-1/5 border border-slate-300 px-2.5 py-2 font-semibold">
                              {d}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleSlots.map((slot) => {
                          const isLunch = teacher.lunchSlotId === slot.id;
                          const inShift = isSlotInTeacherShift(slot.id, teacher.sessionShift);
                          return (
                            <tr key={slot.id} className={isLunch ? 'bg-amber-50/50' : !inShift ? 'bg-slate-50/70' : ''}>
                              <td className="whitespace-nowrap border border-slate-300 px-2.5 py-2 font-mono text-[10px] font-medium text-slate-700 tabular-nums">
                                {slot.label}
                              </td>
                              {DAYS_OF_WEEK.map((day) => {
                                const key = makeSlotKey(day, slot.id);
                                const entry = slotMap.get(key);
                                const isBlocked = teacher.comfort.blockedSlotKeys.includes(key);

                                if (!entry) {
                                  return (
                                    <td key={day} className="border border-slate-300 px-2.5 py-2 text-center text-[10px] text-slate-500">
                                      {isLunch
                                        ? 'LUNCH BREAK'
                                        : !inShift
                                          ? 'Off-Shift'
                                          : isBlocked
                                            ? 'Prep / Ancillary'
                                            : 'Vacant'}
                                    </td>
                                  );
                                }
                                const asgn = assignmentMap.get(entry.assignmentId);
                                const subj = asgn ? subjectMap.get(asgn.subjectId) : undefined;
                                const sec = asgn ? sectionMap.get(asgn.sectionId) : undefined;
                                return (
                                  <td key={day} className="border border-slate-300 px-2.5 py-2 align-top">
                                    <div className="font-semibold text-slate-900">
                                      {sec?.name ?? 'Section'}
                                    </div>
                                    <div className="mt-0.5 font-mono text-[10px] font-medium text-slate-700">
                                      {subj?.code}
                                    </div>
                                    <div className="text-[10px] text-slate-500">{entry.room}</div>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-4">
                    <div className="text-[11px] font-semibold text-slate-800">
                      Assigned Teaching Loads ({tAsgns.length})
                    </div>
                    <div className="mt-1 grid grid-cols-1 gap-x-6 gap-y-1 text-[11px] text-slate-700 sm:grid-cols-2">
                      {tAsgns.map((a) => {
                        const subj = subjectMap.get(a.subjectId);
                        const sec = sectionMap.get(a.sectionId);
                        return (
                          <div key={a.id} className="flex justify-between border-b border-slate-100 py-0.5">
                            <span>
                              <span className="font-semibold">{sec?.name}</span> ·{' '}
                              <span className="font-mono">{subj?.code}</span>
                            </span>
                            <span className="ml-2 shrink-0 font-mono text-slate-500 tabular-nums">
                              {subj?.weeklyHours ?? 0} hrs/wk
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>
              );
            })}
      </div>
    </div>
  );
};
