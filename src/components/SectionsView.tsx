import React, { useState } from 'react';
import { Building2, Edit2, Plus, Trash2, Users, X } from 'lucide-react';
import { VPHS_ROOMS } from '../data/depedCurriculum';
import {
  GradeLevel,
  ScheduleEntry,
  Section,
  Semester,
  Strand,
  Subject,
  Teacher,
  TeachingAssignment,
  Track,
} from '../types/scheduler';
import { getSectionShiftWindowLabel } from '../utils/schedulerEngine';
import { ConfirmDialog } from './ConfirmDialog';

interface SectionsViewProps {
  sections: Section[];
  teachers: Teacher[];
  subjects: Subject[];
  assignments: TeachingAssignment[];
  schedule: ScheduleEntry[];
  activeSemester: Semester;
  onAddSection: (section: Omit<Section, 'id'>) => void;
  onUpdateSection: (section: Section) => void;
  onDeleteSection: (sectionId: string) => void;
}

const VALID_STRANDS: Exclude<Strand, 'All'>[] = ['STEM', 'ABM', 'HUMSS', 'GAS', 'Tech-Pro', 'TVL-ICT', 'TVL-HE'];

export const SectionsView: React.FC<SectionsViewProps> = ({
  sections,
  teachers,
  subjects,
  assignments,
  schedule,
  activeSemester,
  onAddSection,
  onUpdateSection,
  onDeleteSection,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<Section | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Section | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>(11);
  const [track, setTrack] = useState<Track>('Academic');
  const [strand, setStrand] = useState<Exclude<Strand, 'All'>>('STEM');
  const [sessionShift, setSessionShift] = useState<'AM Session' | 'PM Session'>('AM Session');
  const [adviserId, setAdviserId] = useState(teachers[0]?.id ?? '');
  const [homeRoom, setHomeRoom] = useState(VPHS_ROOMS[0]);
  const [studentCount, setStudentCount] = useState(40);

  const teacherMap = new Map(teachers.map((t) => [t.id, t]));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const openAddModal = () => {
    setEditingSection(null);
    setName('');
    setGradeLevel(11);
    setTrack('Academic');
    setStrand('STEM');
    setSessionShift('AM Session');
    setAdviserId(teachers[0]?.id ?? '');
    setHomeRoom(VPHS_ROOMS[0]);
    setStudentCount(40);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (sec: Section) => {
    setEditingSection(sec);
    setName(sec.name);
    setGradeLevel(sec.gradeLevel);
    setTrack(sec.track);
    setStrand(sec.strand);
    setSessionShift(sec.sessionShift);
    setAdviserId(sec.adviserId);
    setHomeRoom(sec.homeRoom);
    setStudentCount(sec.studentCount);
    setFormError(null);
    setModalOpen(true);
  };

  const handleStrandSelect = (selectedStrand: Exclude<Strand, 'All'>) => {
    setStrand(selectedStrand);
    if (selectedStrand === 'Tech-Pro') {
      setTrack('Tech-Pro');
    } else if (selectedStrand.startsWith('TVL')) {
      setTrack('TVL');
    } else {
      setTrack('Academic');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Section name is required (e.g., 11 STEM - Galileo).');
      return;
    }
    if (!homeRoom.trim()) {
      setFormError('Home room assignment is required.');
      return;
    }
    if (studentCount < 10 || studentCount > 65) {
      setFormError('Student count should be between 10 and 65.');
      return;
    }

    const payload: Omit<Section, 'id'> = {
      name: trimmedName,
      gradeLevel,
      track,
      strand,
      sessionShift,
      adviserId,
      homeRoom: homeRoom.trim(),
      studentCount,
    };

    if (editingSection) {
      onUpdateSection({ ...payload, id: editingSection.id });
    } else {
      onAddSection(payload);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-xl">
          <h2 className="text-xl font-semibold text-slate-900">SHS Class Sections &amp; Rooms</h2>
          <p className="mt-1 text-sm text-slate-600">
            Manage Grade 11 and Grade 12 strands, Morning (7 AM–12 PM) / Afternoon (12 PM–5 PM) class shifts, advisers, and homerooms for {activeSemester}.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Section
        </button>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {sections.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <Users className="h-8 w-8 text-slate-400" aria-hidden="true" />
            <h3 className="mt-3 text-base font-semibold text-slate-900">No sections configured</h3>
            <p className="mt-1 text-sm text-slate-500">Add a Grade 11 or Grade 12 strand section to begin scheduling.</p>
            <button
              type="button"
              onClick={openAddModal}
              className="mt-4 whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
            >
              Add Section
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Section Name</th>
                  <th className="px-4 py-3">Track &amp; Strand</th>
                  <th className="px-4 py-3">Session Shift</th>
                  <th className="px-4 py-3">Class Adviser</th>
                  <th className="px-4 py-3">Home Room</th>
                  <th className="px-4 py-3 text-right">Learners</th>
                  <th className="px-4 py-3 text-right">Assigned Load</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {sections.map((sec) => {
                  const secAssignments = assignments.filter(
                    (a) => a.semester === activeSemester && a.sectionId === sec.id
                  );
                  const requiredHours = secAssignments.reduce(
                    (sum, a) => sum + (subjectMap.get(a.subjectId)?.weeklyHours ?? 0),
                    0
                  );
                  const asgnIds = new Set(secAssignments.map((a) => a.id));
                  const scheduledHours = schedule.filter(
                    (e) => e.semester === activeSemester && asgnIds.has(e.assignmentId)
                  ).length;

                  const adviser = teacherMap.get(sec.adviserId);

                  return (
                    <tr key={sec.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                        {sec.name}
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                        Grade {sec.gradeLevel}
                        <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                        <span>{sec.track}</span>
                        <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                        <span className="font-medium text-slate-900">{sec.strand}</span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{sec.sessionShift}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {getSectionShiftWindowLabel(sec.sessionShift)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                        {adviser ? adviser.name : 'Unassigned'}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          {sec.homeRoom}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {sec.studentCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <span className={scheduledHours === requiredHours && requiredHours > 0 ? 'text-emerald-700 font-medium' : 'text-slate-700'}>
                          {scheduledHours}/{requiredHours} hrs
                        </span>
                        <span className="ml-1.5 text-slate-400">({secAssignments.length} subj)</span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(sec)}
                            aria-label={`Edit ${sec.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Edit2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(sec)}
                            aria-label={`Delete ${sec.name}`}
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

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="section-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <h3 id="section-modal-title" className="text-lg font-semibold text-slate-900">
                {editingSection ? 'Edit Section' : 'Add SHS Section'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close section dialog"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {formError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {formError}
                </div>
              )}

              <div>
                <label htmlFor="sec-name" className="block text-xs font-medium text-slate-700">
                  Section Name
                </label>
                <input
                  id="sec-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., 11 STEM - Galileo"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="sec-grade" className="block text-xs font-medium text-slate-700">
                    Grade Level
                  </label>
                  <select
                    id="sec-grade"
                    value={gradeLevel}
                    onChange={(e) => setGradeLevel(Number(e.target.value) as GradeLevel)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value={11}>Grade 11</option>
                    <option value={12}>Grade 12</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="sec-strand" className="block text-xs font-medium text-slate-700">
                    DepEd Strand
                  </label>
                  <select
                    id="sec-strand"
                    value={strand}
                    onChange={(e) => handleStrandSelect(e.target.value as Exclude<Strand, 'All'>)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    {VALID_STRANDS.map((st) => (
                      <option key={st} value={st}>
                        {st} ({st === 'Tech-Pro' ? 'Tech-Pro' : st.startsWith('TVL') ? 'TVL' : 'Academic'})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="sec-shift" className="block text-xs font-medium text-slate-700">
                    Session Shift
                  </label>
                  <select
                    id="sec-shift"
                    value={sessionShift}
                    onChange={(e) => setSessionShift(e.target.value as 'AM Session' | 'PM Session')}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value="AM Session">AM Session (7:00 AM – 12:00 PM)</option>
                    <option value="PM Session">PM Session (12:00 PM – 5:00 PM)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="sec-adviser" className="block text-xs font-medium text-slate-700">
                    Class Adviser
                  </label>
                  <select
                    id="sec-adviser"
                    value={adviserId}
                    onChange={(e) => setAdviserId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value="">-- Select Adviser --</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="sec-students" className="block text-xs font-medium text-slate-700">
                    Student Count
                  </label>
                  <input
                    id="sec-students"
                    type="number"
                    min={10}
                    max={65}
                    value={studentCount}
                    onChange={(e) => setStudentCount(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-900 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="sec-room" className="block text-xs font-medium text-slate-700">
                  Home Room
                </label>
                <input
                  id="sec-room"
                  list="vphs-rooms-list"
                  value={homeRoom}
                  onChange={(e) => setHomeRoom(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                />
                <datalist id="vphs-rooms-list">
                  {VPHS_ROOMS.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
                >
                  {editingSection ? 'Save Changes' : 'Add Section'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Section"
        description={`Remove "${deleteTarget?.name}"? All teaching assignments and scheduled classes for this section will also be cleared.`}
        confirmLabel="Remove Section"
        destructive
        onConfirm={() => {
          if (deleteTarget) onDeleteSection(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
