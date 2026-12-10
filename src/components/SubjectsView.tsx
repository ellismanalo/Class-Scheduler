import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, Edit2, Plus, Search, Trash2, X } from 'lucide-react';
import { DEPED_SHS_CATALOG, SEMESTERS } from '../data/depedCurriculum';
import {
  CurriculumStandard,
  GradeLevel,
  Semester,
  Strand,
  Subject,
  SubjectCategory,
  Track,
} from '../types/scheduler';
import { ConfirmDialog } from './ConfirmDialog';

interface SubjectsViewProps {
  subjects: Subject[];
  activeSemester: Semester;
  onAddSubject: (subject: Omit<Subject, 'id'>) => void;
  onUpdateSubject: (subject: Subject) => void;
  onDeleteSubject: (subjectId: string) => void;
  onDeleteSubjects: (subjectIds: string[]) => void;
}

const STRAND_OPTIONS: Strand[] = ['All', 'STEM', 'ABM', 'HUMSS', 'GAS', 'Tech-Pro', 'TVL-ICT', 'TVL-HE'];

export const SubjectsView: React.FC<SubjectsViewProps> = ({
  subjects,
  activeSemester,
  onAddSubject,
  onUpdateSubject,
  onDeleteSubject,
  onDeleteSubjects,
}) => {
  const [search, setSearch] = useState('');
  const [semesterFilter, setSemesterFilter] = useState<'All' | Semester>(activeSemester);
  const [curriculumFilter, setCurriculumFilter] = useState<'All' | CurriculumStandard>('All');
  const [categoryFilter, setCategoryFilter] = useState<'All' | SubjectCategory>('All');
  const [gradeFilter, setGradeFilter] = useState<'All' | GradeLevel>('All');
  const [strandFilter, setStrandFilter] = useState<'All' | Strand>('All');

  useEffect(() => {
    setSemesterFilter(activeSemester);
  }, [activeSemester]);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteMode, setBulkDeleteMode] = useState<'selected' | 'all' | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Subject | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Form state
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [curriculumStandard, setCurriculumStandard] = useState<CurriculumStandard>('Strengthened SHS');
  const [category, setCategory] = useState<SubjectCategory>('Core');
  const [track, setTrack] = useState<Track | 'All'>('All');
  const [strand, setStrand] = useState<Strand>('All');
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>(11);
  const [semester, setSemester] = useState<Semester>(activeSemester);
  const [hoursPerSemester, setHoursPerSemester] = useState<number>(80);
  const [weeklyHours, setWeeklyHours] = useState<number>(5);
  const [requiresLab, setRequiresLab] = useState<boolean>(false);
  const [depedAligned, setDepedAligned] = useState<boolean>(true);

  const filteredSubjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subjects.filter((s) => {
      const std: CurriculumStandard = s.curriculumStandard ?? 'K-12 SHS';
      if (semesterFilter !== 'All' && s.semester !== semesterFilter) return false;
      if (curriculumFilter !== 'All' && std !== curriculumFilter) return false;
      if (categoryFilter !== 'All' && s.category !== categoryFilter) return false;
      if (gradeFilter !== 'All' && s.gradeLevel !== gradeFilter) return false;
      if (strandFilter !== 'All' && s.strand !== strandFilter) return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.code.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [subjects, search, semesterFilter, curriculumFilter, categoryFilter, gradeFilter, strandFilter]);

  const counts = useMemo(() => {
    const semSubjects = subjects.filter((s) =>
      semesterFilter === 'All' ? true : s.semester === semesterFilter
    );
    return {
      total: semSubjects.length,
      strengthened: semSubjects.filter((s) => s.curriculumStandard === 'Strengthened SHS').length,
      core: semSubjects.filter((s) => s.category === 'Core').length,
      specializedOrElective: semSubjects.filter(
        (s) => s.category === 'Specialized' || s.category === 'Elective' || s.category === 'Field Experience'
      ).length,
    };
  }, [subjects, semesterFilter]);

  const validSelectedIds = useMemo(() => {
    const existingSet = new Set(subjects.map((s) => s.id));
    return selectedIds.filter((id) => existingSet.has(id));
  }, [subjects, selectedIds]);

  const selectedSet = useMemo(() => new Set(validSelectedIds), [validSelectedIds]);

  const visibleSelectedCount = useMemo(
    () => filteredSubjects.filter((s) => selectedSet.has(s.id)).length,
    [filteredSubjects, selectedSet]
  );

  const allVisibleSelected =
    filteredSubjects.length > 0 && visibleSelectedCount === filteredSubjects.length;
  const someVisibleSelected =
    visibleSelectedCount > 0 && visibleSelectedCount < filteredSubjects.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const toggleSelectSubject = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredSubjects.map((s) => s.id);
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const openAddModal = () => {
    setEditingSubject(null);
    setCode('');
    setName('');
    setCurriculumStandard('Strengthened SHS');
    setCategory('Core');
    setTrack('All');
    setStrand('All');
    setGradeLevel(11);
    setSemester(activeSemester);
    setHoursPerSemester(80);
    setWeeklyHours(4);
    setRequiresLab(false);
    setDepedAligned(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (subj: Subject) => {
    setEditingSubject(subj);
    setCode(subj.code);
    setName(subj.name);
    setCurriculumStandard(subj.curriculumStandard ?? 'K-12 SHS');
    setCategory(subj.category);
    setTrack(subj.track);
    setStrand(subj.strand);
    setGradeLevel(subj.gradeLevel);
    setSemester(subj.semester);
    setHoursPerSemester(subj.hoursPerSemester);
    setWeeklyHours(subj.weeklyHours);
    setRequiresLab(Boolean(subj.requiresLab));
    setDepedAligned(subj.depedAligned);
    setFormError(null);
    setModalOpen(true);
  };

  const applyDepedPreset = (presetCode: string) => {
    const preset = DEPED_SHS_CATALOG.find((p) => p.code === presetCode);
    if (!preset) return;
    setCode(preset.code);
    setName(preset.name);
    setCurriculumStandard(preset.curriculumStandard ?? 'K-12 SHS');
    setCategory(preset.category);
    setTrack(preset.track);
    setStrand(preset.strand);
    setGradeLevel(preset.gradeLevel);
    setSemester(preset.semester);
    setHoursPerSemester(preset.hoursPerSemester);
    setWeeklyHours(preset.weeklyHours);
    setRequiresLab(Boolean(preset.requiresLab));
    setDepedAligned(true);
    setFormError(null);
  };

  const handleHoursPerSemesterChange = (val: number) => {
    setHoursPerSemester(val);
    if (val > 0) {
      // DepEd SHS standard: 80 hrs/sem = 4 hrs/week; 60 hrs/sem = 3 hrs/week (20 weeks)
      const derivedWeekly = Math.max(1, Math.min(5, Math.round(val / 20)));
      setWeeklyHours(derivedWeekly);
    }
  };

  const handleStrandChange = (newStrand: Strand) => {
    setStrand(newStrand);
    if (newStrand === 'All') {
      setTrack('All');
    } else if (newStrand === 'Tech-Pro') {
      setTrack('Tech-Pro');
    } else if (newStrand === 'TVL-ICT' || newStrand === 'TVL-HE') {
      setTrack('TVL');
    } else {
      setTrack('Academic');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedCode = code.trim().toUpperCase();
    const trimmedName = name.trim();

    if (!trimmedCode || !trimmedName) {
      setFormError('Subject code and DepEd official subject title are required.');
      return;
    }

    if (weeklyHours < 1 || weeklyHours > 5) {
      setFormError('Weekly sessions must be between 1 and 5 per week (1 session per day Mon–Fri, no double periods).');
      return;
    }

    if (hoursPerSemester < 20 || hoursPerSemester > 320) {
      setFormError('DepEd SHS hours per semester must be between 20 and 320 hours.');
      return;
    }

    if (!depedAligned) {
      setFormError('Subjects must be verified as aligned with DepEd Senior High School curriculum standards.');
      return;
    }

    const duplicate = subjects.find(
      (s) =>
        s.code.toLowerCase() === trimmedCode.toLowerCase() &&
        s.semester === semester &&
        s.id !== editingSubject?.id
    );
    if (duplicate) {
      setFormError(`Subject code ${trimmedCode} already exists for ${semester}.`);
      return;
    }

    const payload: Omit<Subject, 'id'> = {
      code: trimmedCode,
      name: trimmedName,
      category,
      curriculumStandard,
      track,
      strand,
      gradeLevel,
      semester,
      hoursPerSemester,
      weeklyHours,
      requiresLab,
      depedAligned,
    };

    if (editingSubject) {
      onUpdateSubject({ ...payload, id: editingSubject.id });
    } else {
      onAddSubject(payload);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">DepEd SHS Curriculum &amp; Subjects</h2>
          <p className="mt-1 text-sm text-slate-600">
            Manage Strengthened Senior High School Curriculum and K–12 Core, Applied, Elective, Specialized, and Field Experience subjects across 3 semesters.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {validSelectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setBulkDeleteMode('selected')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete Selected ({validSelectedIds.length})
            </button>
          )}
          {subjects.length > 0 && (
            <button
              type="button"
              onClick={() => setBulkDeleteMode('all')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-red-600 hover:border-red-200 hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete All Subjects
            </button>
          )}
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-900"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Subject
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Catalog Subjects</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{counts.total}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Strengthened SHS</div>
          <div className="mt-1 text-2xl font-semibold text-blue-900 tabular-nums">{counts.strengthened}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Core Curriculum</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{counts.core}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Elective &amp; Specialized</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{counts.specializedOrElective}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" aria-hidden="true" />
          <label htmlFor="subject-search" className="sr-only">
            Search subjects
          </label>
          <input
            id="subject-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by code or subject title..."
            className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:bg-white focus:outline-none"
          />
        </div>

        <label htmlFor="filter-semester" className="sr-only">
          Filter by semester
        </label>
        <select
          id="filter-semester"
          value={semesterFilter}
          onChange={(e) => setSemesterFilter(e.target.value as 'All' | Semester)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-blue-900 focus:outline-none"
        >
          <option value="All">All Semesters</option>
          {SEMESTERS.map((sem) => (
            <option key={sem} value={sem}>
              {sem}
            </option>
          ))}
        </select>

        <label htmlFor="filter-curriculum" className="sr-only">
          Filter by curriculum standard
        </label>
        <select
          id="filter-curriculum"
          value={curriculumFilter}
          onChange={(e) => setCurriculumFilter(e.target.value as 'All' | CurriculumStandard)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-blue-900 focus:outline-none"
        >
          <option value="All">All Curricula</option>
          <option value="Strengthened SHS">Strengthened SHS</option>
          <option value="K-12 SHS">K-12 SHS</option>
        </select>

        <label htmlFor="filter-grade" className="sr-only">
          Filter by grade level
        </label>
        <select
          id="filter-grade"
          value={gradeFilter}
          onChange={(e) =>
            setGradeFilter(e.target.value === 'All' ? 'All' : (Number(e.target.value) as GradeLevel))
          }
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-blue-900 focus:outline-none"
        >
          <option value="All">All Grades</option>
          <option value="11">Grade 11</option>
          <option value="12">Grade 12</option>
        </select>

        <label htmlFor="filter-category" className="sr-only">
          Filter by category
        </label>
        <select
          id="filter-category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'All' | SubjectCategory)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-blue-900 focus:outline-none"
        >
          <option value="All">All Categories</option>
          <option value="Core">Core</option>
          <option value="Applied">Applied</option>
          <option value="Specialized">Specialized</option>
          <option value="Elective">Elective</option>
          <option value="Field Experience">Field Experience</option>
        </select>

        <label htmlFor="filter-strand" className="sr-only">
          Filter by strand
        </label>
        <select
          id="filter-strand"
          value={strandFilter}
          onChange={(e) => setStrandFilter(e.target.value as 'All' | Strand)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-blue-900 focus:outline-none"
        >
          <option value="All">All Strands</option>
          {STRAND_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st === 'All' ? 'Common (All Strands)' : st}
            </option>
          ))}
        </select>
      </div>

      {/* Subjects Data Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {filteredSubjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <BookOpen className="h-8 w-8 text-slate-400" aria-hidden="true" />
            <h3 className="mt-3 text-base font-semibold text-slate-900">No matching subjects</h3>
            <p className="mt-1 max-w-md text-sm text-slate-500">
              Try clearing your filters or add a new DepEd Senior High School subject to the catalog.
            </p>
            <button
              type="button"
              onClick={openAddModal}
              className="mt-4 whitespace-nowrap shrink-0 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-950"
            >
              Add Subject
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="w-10 px-4 py-3">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all visible subjects"
                      className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-900"
                    />
                  </th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">DepEd Subject Title</th>
                  <th className="px-4 py-3">Classification</th>
                  <th className="px-4 py-3">Grade &amp; Term</th>
                  <th className="px-4 py-3 text-right">Hrs / Sem</th>
                  <th className="px-4 py-3 text-right">Hrs / Week</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredSubjects.map((subj) => {
                  const isChecked = selectedSet.has(subj.id);
                  return (
                    <tr
                      key={subj.id}
                      className={isChecked ? 'bg-blue-50/40 hover:bg-blue-50/60' : 'hover:bg-slate-50/70'}
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectSubject(subj.id)}
                          aria-label={`Select ${subj.code} ${subj.name}`}
                          className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-900"
                        />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-800 whitespace-nowrap">
                        {subj.code}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{subj.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          <span className={subj.curriculumStandard === 'Strengthened SHS' ? 'font-medium text-blue-900' : ''}>
                            {subj.curriculumStandard ?? 'K-12 SHS'}
                          </span>
                          {subj.requiresLab && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Requires Laboratory</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                        <span>{subj.category}</span>
                        <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                        <span className="text-slate-500">
                          {subj.strand === 'All' ? 'All Strands' : subj.strand}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap tabular-nums">
                        Grade {subj.gradeLevel}
                        <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                        <span className="text-slate-500">{subj.semester}</span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {subj.hoursPerSemester} hrs
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-medium text-slate-900 tabular-nums">
                        {subj.weeklyHours} hrs/wk
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(subj)}
                            aria-label={`Edit ${subj.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Edit2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(subj)}
                            aria-label={`Delete ${subj.name}`}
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

      {/* Add / Edit Subject Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="subject-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 id="subject-modal-title" className="text-lg font-semibold text-slate-900">
                  {editingSubject ? 'Edit DepEd SHS Subject' : 'Add DepEd SHS Subject'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  All subjects must conform to DepEd Strengthened SHS or K–12 Senior High School curriculum time allocations.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close subject dialog"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {!editingSubject && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <label htmlFor="deped-preset" className="block text-xs font-medium text-slate-700">
                    Load from Official DepEd SHS Curriculum Preset (Optional)
                  </label>
                  <select
                    id="deped-preset"
                    defaultValue=""
                    onChange={(e) => applyDepedPreset(e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-900 focus:outline-none"
                  >
                    <option value="">-- Select a standard DepEd SHS subject to pre-fill --</option>
                    {DEPED_SHS_CATALOG.map((p) => (
                      <option key={p.code} value={p.code}>
                        [{p.curriculumStandard ?? 'K-12 SHS'}] {p.code} — {p.name} (G{p.gradeLevel} · {p.semester})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {formError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="subj-code" className="block text-xs font-medium text-slate-700">
                    Subject Code
                  </label>
                  <input
                    id="subj-code"
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g., STEM-BIO1"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="subj-name" className="block text-xs font-medium text-slate-700">
                    Official DepEd Subject Title
                  </label>
                  <input
                    id="subj-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., General Biology 1"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="subj-curriculum" className="block text-xs font-medium text-slate-700">
                    Curriculum Standard
                  </label>
                  <select
                    id="subj-curriculum"
                    value={curriculumStandard}
                    onChange={(e) => setCurriculumStandard(e.target.value as CurriculumStandard)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value="Strengthened SHS">Strengthened SHS</option>
                    <option value="K-12 SHS">K-12 SHS</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="subj-category" className="block text-xs font-medium text-slate-700">
                    Curriculum Category
                  </label>
                  <select
                    id="subj-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as SubjectCategory)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value="Core">Core Subject</option>
                    <option value="Applied">Applied Track Subject</option>
                    <option value="Specialized">Specialized Subject</option>
                    <option value="Elective">Elective (Strengthened SHS)</option>
                    <option value="Field Experience">Field Experience / Immersion</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="subj-strand" className="block text-xs font-medium text-slate-700">
                    Strand Alignment
                  </label>
                  <select
                    id="subj-strand"
                    value={strand}
                    onChange={(e) => handleStrandChange(e.target.value as Strand)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    {STRAND_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st === 'All' ? 'All Strands (Common)' : st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="subj-grade" className="block text-xs font-medium text-slate-700">
                    Grade Level
                  </label>
                  <select
                    id="subj-grade"
                    value={gradeLevel}
                    onChange={(e) => setGradeLevel(Number(e.target.value) as GradeLevel)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value={11}>Grade 11</option>
                    <option value={12}>Grade 12</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="subj-semester" className="block text-xs font-medium text-slate-700">
                    Semester
                  </label>
                  <select
                    id="subj-semester"
                    value={semester}
                    onChange={(e) => setSemester(e.target.value as Semester)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    {SEMESTERS.map((sem) => (
                      <option key={sem} value={sem}>
                        {sem}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="subj-hours-sem" className="block text-xs font-medium text-slate-700">
                    Hours / Semester (DepEd Std: 80)
                  </label>
                  <input
                    id="subj-hours-sem"
                    type="number"
                    min={20}
                    max={320}
                    step={20}
                    value={hoursPerSemester}
                    onChange={(e) => handleHoursPerSemesterChange(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="subj-weekly-hours" className="block text-xs font-medium text-slate-700">
                    Weekly Sessions (1/day, max 5)
                  </label>
                  <input
                    id="subj-weekly-hours"
                    type="number"
                    min={1}
                    max={5}
                    value={weeklyHours}
                    onChange={(e) => setWeeklyHours(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-900 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2.5 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={requiresLab}
                    onChange={(e) => setRequiresLab(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-900"
                  />
                  <span>Requires Specialized Laboratory (Science / ICT / HE Lab)</span>
                </label>

                <label className="flex items-center gap-2.5 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={depedAligned}
                    onChange={(e) => setDepedAligned(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-900"
                  />
                  <span>Verified aligned with DepEd Senior High School Curriculum Guide</span>
                </label>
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
                  {editingSubject ? 'Save Changes' : 'Add Subject'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Subject"
        description={`Remove "${deleteTarget?.name}" (${deleteTarget?.code}) from the curriculum? Existing teaching assignments and scheduled slots using this subject will also be cleared.`}
        confirmLabel="Remove Subject"
        destructive
        onConfirm={() => {
          if (deleteTarget) onDeleteSubject(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={bulkDeleteMode !== null}
        title={
          bulkDeleteMode === 'all'
            ? 'Delete All DepEd Subjects'
            : `Delete ${validSelectedIds.length} Selected Subject(s)`
        }
        description={
          bulkDeleteMode === 'all'
            ? `Delete all ${subjects.length} subjects across all semesters? All associated teaching assignments, scheduled slots, and teacher specializations will also be cleared.`
            : `Delete the ${validSelectedIds.length} selected subject(s)? Associated teaching assignments, scheduled slots, and teacher specializations will also be cleared.`
        }
        confirmLabel={bulkDeleteMode === 'all' ? 'Delete All Subjects' : 'Delete Selected'}
        destructive
        onConfirm={() => {
          if (bulkDeleteMode === 'all') {
            onDeleteSubjects(subjects.map((s) => s.id));
            setSelectedIds([]);
          } else if (bulkDeleteMode === 'selected') {
            onDeleteSubjects(validSelectedIds);
            setSelectedIds([]);
          }
          setBulkDeleteMode(null);
        }}
        onCancel={() => setBulkDeleteMode(null)}
      />
    </div>
  );
};
