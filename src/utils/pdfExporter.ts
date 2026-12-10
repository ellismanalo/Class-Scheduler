import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DAYS_OF_WEEK, TIME_SLOTS } from '../data/depedCurriculum';
import { SchedulerState } from '../types/scheduler';
import {
  evaluateTeacherComfort,
  getSectionShiftWindowLabel,
  getTeacherShiftWindowLabel,
  isSlotInSectionShift,
  isSlotInTeacherShift,
  makeSlotKey,
} from './schedulerEngine';

export interface ExportPdfOptions {
  targetType: 'section' | 'faculty';
  selectedSectionId: string;
  selectedTeacherId: string;
}

export interface ExportPdfResult {
  filename: string;
  pageCount: number;
}

interface JsPdfWithAutoTable extends jsPDF {
  lastAutoTable?: {
    finalY: number;
  };
}

function sanitizeFilenamePart(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function drawOfficialHeader(
  doc: jsPDF,
  pageWidth: number,
  docTitle: string,
  schoolYear: string,
  semester: string
): number {
  const centerX = pageWidth / 2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'REPUBLIC OF THE PHILIPPINES  ·  DEPARTMENT OF EDUCATION  ·  REGION V (BICOL)',
    centerX,
    24,
    { align: 'center' }
  );

  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text('Schools Division Office of Camarines Norte  ·  Vinzons District', centerX, 34, {
    align: 'center',
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('VINZONS PILOT HIGH SCHOOL – SENIOR HIGH SCHOOL', centerX, 48, {
    align: 'center',
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 58, 138);
  doc.text(`${docTitle}  ·  ${schoolYear} (${semester})`, centerX, 60, {
    align: 'center',
  });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(1.2);
  doc.line(28, 66, pageWidth - 28, 66);

  return 78;
}

export interface PdfSheetTableData {
  visibleSlots: typeof TIME_SLOTS;
  bodyRows: string[][];
  summaryRows: string[][];
}

export function getVisibleSlotsForSectionPdf(
  sec: SchedulerState['sections'][number],
  slotMap: Map<string, SchedulerState['schedule'][number]>
): typeof TIME_SLOTS {
  return TIME_SLOTS.filter(
    (slot) =>
      isSlotInSectionShift(slot.id, sec.sessionShift) ||
      DAYS_OF_WEEK.some((day) => slotMap.has(makeSlotKey(day, slot.id)))
  );
}

export function getVisibleSlotsForTeacherPdf(
  teacher: SchedulerState['teachers'][number],
  slotMap: Map<string, SchedulerState['schedule'][number]>
): typeof TIME_SLOTS {
  return TIME_SLOTS.filter(
    (slot) =>
      isSlotInTeacherShift(slot.id, teacher.sessionShift) ||
      teacher.lunchSlotId === slot.id ||
      DAYS_OF_WEEK.some((day) => slotMap.has(makeSlotKey(day, slot.id)))
  );
}

export function buildSectionPdfSheetData(
  state: SchedulerState,
  sectionId: string
): PdfSheetTableData | null {
  const sec = state.sections.find((s) => s.id === sectionId);
  if (!sec) return null;

  const teacherMap = new Map(state.teachers.map((t) => [t.id, t]));
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));
  const assignmentMap = new Map(state.assignments.map((a) => [a.id, a]));

  const secAsgns = state.assignments.filter(
    (a) => a.semester === state.activeSemester && a.sectionId === sec.id
  );
  const asgnIdSet = new Set(secAsgns.map((a) => a.id));
  const secEntries = state.schedule.filter(
    (e) => e.semester === state.activeSemester && asgnIdSet.has(e.assignmentId)
  );
  const slotMap = new Map(secEntries.map((e) => [makeSlotKey(e.day, e.slotId), e]));
  const visibleSlots = getVisibleSlotsForSectionPdf(sec, slotMap);

  const bodyRows = visibleSlots.map((slot) => {
    const inShift = isSlotInSectionShift(slot.id, sec.sessionShift);
    const cells = DAYS_OF_WEEK.map((day) => {
      const entry = slotMap.get(makeSlotKey(day, slot.id));
      if (!entry) {
        return inShift ? '—' : 'Off-Shift';
      }
      const asgn = assignmentMap.get(entry.assignmentId);
      const subj = asgn ? subjectMap.get(asgn.subjectId) : undefined;
      const teacher = asgn ? teacherMap.get(asgn.teacherId) : undefined;
      return `${subj?.code ?? 'SUBJ'}\n${teacher?.name ?? 'TBA'} · ${entry.room}`;
    });
    return [slot.label, ...cells];
  });

  const summaryRows: string[][] = [];
  for (let i = 0; i < secAsgns.length; i += 2) {
    const left = secAsgns[i];
    const right = secAsgns[i + 1];
    const leftSubj = subjectMap.get(left.subjectId);
    const leftTeacher = teacherMap.get(left.teacherId);
    const leftText = `${leftSubj?.code ?? ''} (${leftSubj?.weeklyHours ?? 0}h/wk) — ${leftTeacher?.name ?? 'TBA'}`;

    let rightText = '';
    if (right) {
      const rightSubj = subjectMap.get(right.subjectId);
      const rightTeacher = teacherMap.get(right.teacherId);
      rightText = `${rightSubj?.code ?? ''} (${rightSubj?.weeklyHours ?? 0}h/wk) — ${rightTeacher?.name ?? 'TBA'}`;
    }
    summaryRows.push([leftText, rightText]);
  }

  return { visibleSlots, bodyRows, summaryRows };
}

export function buildFacultyPdfSheetData(
  state: SchedulerState,
  teacherId: string
): PdfSheetTableData | null {
  const teacher = state.teachers.find((t) => t.id === teacherId);
  if (!teacher) return null;

  const sectionMap = new Map(state.sections.map((s) => [s.id, s]));
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));
  const assignmentMap = new Map(state.assignments.map((a) => [a.id, a]));

  const tAsgns = state.assignments.filter(
    (a) => a.semester === state.activeSemester && a.teacherId === teacher.id
  );
  const asgnIdSet = new Set(tAsgns.map((a) => a.id));
  const tEntries = state.schedule.filter(
    (e) => e.semester === state.activeSemester && asgnIdSet.has(e.assignmentId)
  );
  const slotMap = new Map(tEntries.map((e) => [makeSlotKey(e.day, e.slotId), e]));
  const visibleSlots = getVisibleSlotsForTeacherPdf(teacher, slotMap);

  const bodyRows = visibleSlots.map((slot) => {
    const isLunch = teacher.lunchSlotId === slot.id;
    const inShift = isSlotInTeacherShift(slot.id, teacher.sessionShift);
    const cells = DAYS_OF_WEEK.map((day) => {
      const key = makeSlotKey(day, slot.id);
      const entry = slotMap.get(key);
      const isBlocked = teacher.comfort.blockedSlotKeys.includes(key);

      if (!entry) {
        if (isLunch) return 'LUNCH BREAK';
        if (!inShift) return 'Off-Shift';
        if (isBlocked) return 'Prep / Ancillary';
        return 'Vacant';
      }
      const asgn = assignmentMap.get(entry.assignmentId);
      const subj = asgn ? subjectMap.get(asgn.subjectId) : undefined;
      const sec = asgn ? sectionMap.get(asgn.sectionId) : undefined;
      return `${sec?.name ?? 'Section'}\n${subj?.code ?? ''}\n${entry.room}`;
    });
    return [slot.label, ...cells];
  });

  const summaryRows: string[][] = [];
  for (let i = 0; i < tAsgns.length; i += 2) {
    const left = tAsgns[i];
    const right = tAsgns[i + 1];
    const leftSubj = subjectMap.get(left.subjectId);
    const leftSec = sectionMap.get(left.sectionId);
    const leftText = `${leftSec?.name ?? ''} · ${leftSubj?.code ?? ''} (${leftSubj?.weeklyHours ?? 0} hrs/wk)`;

    let rightText = '';
    if (right) {
      const rightSubj = subjectMap.get(right.subjectId);
      const rightSec = sectionMap.get(right.sectionId);
      rightText = `${rightSec?.name ?? ''} · ${rightSubj?.code ?? ''} (${rightSubj?.weeklyHours ?? 0} hrs/wk)`;
    }
    summaryRows.push([leftText, rightText]);
  }

  return { visibleSlots, bodyRows, summaryRows };
}

export function buildSchedulePdfDocument(
  state: SchedulerState,
  options: ExportPdfOptions
): { doc: jsPDF; filename: string; pageCount: number } {
  const { activeSemester, sections, teachers, assignments, schedule, schoolYear } = state;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const sectionMap = new Map(sections.map((s) => [s.id, s]));
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));
  const slotMetaMap = new Map(TIME_SLOTS.map((s) => [s.id, s]));
  const semesterEntries = schedule.filter((e) => e.semester === activeSemester);

  let pageCount = 0;

  if (options.targetType === 'section') {
    const sectionsToExport =
      options.selectedSectionId === 'ALL'
        ? sections
        : sections.filter((s) => s.id === options.selectedSectionId);

    sectionsToExport.forEach((sec, index) => {
      if (index > 0) doc.addPage();
      pageCount += 1;

      const secAsgns = assignments.filter(
        (a) => a.semester === activeSemester && a.sectionId === sec.id
      );
      const adviser = teacherMap.get(sec.adviserId);
      const sheetData = buildSectionPdfSheetData(state, sec.id)!;

      let y = drawOfficialHeader(
        doc,
        pageWidth,
        'OFFICIAL CLASS PROGRAM (STUDENT SECTION)',
        schoolYear,
        activeSemester
      );

      // Metadata line
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      doc.text(`Section: ${sec.name}`, 28, y);
      doc.text(
        `Strand & Shift: ${sec.strand} · ${sec.sessionShift} (${getSectionShiftWindowLabel(sec.sessionShift)})`,
        220,
        y
      );
      doc.text(`Class Adviser: ${adviser?.name ?? 'TBA'}`, 495, y);
      doc.text(`Home Room: ${sec.homeRoom}`, pageWidth - 28, y, { align: 'right' });

      y += 8;

      autoTable(doc, {
        startY: y,
        margin: { left: 28, right: 28 },
        theme: 'grid',
        head: [['Time', ...DAYS_OF_WEEK]],
        body: sheetData.bodyRows,
        styles: {
          font: 'helvetica',
          fontSize: 7.5,
          cellPadding: { top: 4, right: 5, bottom: 4, left: 5 },
          textColor: [15, 23, 42],
          lineColor: [203, 213, 225],
          lineWidth: 0.5,
          valign: 'middle',
        },
        headStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 8,
        },
        columnStyles: {
          0: { cellWidth: 94, fontStyle: 'bold', fillColor: [248, 250, 252] },
          1: { cellWidth: 'auto' },
          2: { cellWidth: 'auto' },
          3: { cellWidth: 'auto' },
          4: { cellWidth: 'auto' },
          5: { cellWidth: 'auto' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index > 0) {
            const slot = sheetData.visibleSlots[data.row.index];
            const inShift = slot ? isSlotInSectionShift(slot.id, sec.sessionShift) : true;
            const rawText = String(data.cell.raw ?? '');
            if (!inShift || rawText === 'Off-Shift') {
              data.cell.styles.fillColor = [248, 250, 252];
              data.cell.styles.textColor = [148, 163, 184];
              data.cell.styles.halign = 'center';
            }
          }
        },
      });

      const afterGridY = (doc.lastAutoTable?.finalY ?? 420) + 14;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`Enrolled DepEd SHS Subjects (${secAsgns.length})`, 28, afterGridY);

      if (sheetData.summaryRows.length > 0) {
        autoTable(doc, {
          startY: afterGridY + 5,
          margin: { left: 28, right: 28 },
          theme: 'plain',
          body: sheetData.summaryRows,
          styles: {
            font: 'helvetica',
            fontSize: 7.5,
            cellPadding: { top: 2.5, right: 6, bottom: 2.5, left: 0 },
            textColor: [51, 65, 85],
          },
          columnStyles: {
            0: { cellWidth: (pageWidth - 56) / 2 },
            1: { cellWidth: (pageWidth - 56) / 2 },
          },
        });
      }
    });

    const targetLabel =
      options.selectedSectionId === 'ALL'
        ? 'All-Sections'
        : sanitizeFilenamePart(sectionMap.get(options.selectedSectionId)?.name ?? 'Section');

    return {
      doc,
      filename: `VPHS-SHS_${targetLabel}_${sanitizeFilenamePart(activeSemester)}.pdf`,
      pageCount,
    };
  }

  // Faculty Schedules PDF
  const teachersToExport =
    options.selectedTeacherId === 'ALL'
      ? teachers
      : teachers.filter((t) => t.id === options.selectedTeacherId);

  teachersToExport.forEach((teacher, index) => {
    if (index > 0) doc.addPage();
    pageCount += 1;

    const tAsgns = assignments.filter(
      (a) => a.semester === activeSemester && a.teacherId === teacher.id
    );
    const asgnIdSet = new Set(tAsgns.map((a) => a.id));
    const tEntries = semesterEntries.filter((e) => asgnIdSet.has(e.assignmentId));
    const comfort = evaluateTeacherComfort(teacher, assignments, schedule, activeSemester);
    const sheetData = buildFacultyPdfSheetData(state, teacher.id)!;

    let y = drawOfficialHeader(
      doc,
      pageWidth,
      "TEACHER'S INDIVIDUAL PROGRAM (FACULTY SCHEDULE)",
      schoolYear,
      activeSemester
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(`Faculty: ${teacher.name}`, 28, y);
    doc.text(
      `Shift: ${teacher.sessionShift} (${getTeacherShiftWindowLabel(teacher.sessionShift)})`,
      240,
      y
    );
    doc.text(
      `Lunch Break: ${slotMetaMap.get(teacher.lunchSlotId)?.shortLabel ?? '12:00–1:00'}`,
      495,
      y
    );
    doc.text(
      `Load: ${tEntries.length} hrs/wk (${comfort.score}% Comfort)`,
      pageWidth - 28,
      y,
      { align: 'right' }
    );

    y += 8;

    autoTable(doc, {
      startY: y,
      margin: { left: 28, right: 28 },
      theme: 'grid',
      head: [['Time', ...DAYS_OF_WEEK]],
      body: sheetData.bodyRows,
      styles: {
        font: 'helvetica',
        fontSize: 7.2,
        cellPadding: { top: 3, right: 4, bottom: 3, left: 4 },
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.5,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        fontSize: 7.8,
      },
      columnStyles: {
        0: { cellWidth: 94, fontStyle: 'bold', fillColor: [248, 250, 252] },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index > 0) {
          const rawText = String(data.cell.raw ?? '');
          if (rawText === 'LUNCH BREAK') {
            data.cell.styles.fillColor = [254, 243, 199];
            data.cell.styles.textColor = [146, 64, 14];
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.halign = 'center';
          } else if (rawText === 'Off-Shift' || rawText === 'Vacant' || rawText === 'Prep / Ancillary') {
            data.cell.styles.fillColor = [248, 250, 252];
            data.cell.styles.textColor = [148, 163, 184];
            data.cell.styles.halign = 'center';
          }
        }
      },
    });

    const afterGridY = (doc.lastAutoTable?.finalY ?? 420) + 14;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`Assigned Teaching Loads (${tAsgns.length})`, 28, afterGridY);

    if (sheetData.summaryRows.length > 0) {
      autoTable(doc, {
        startY: afterGridY + 5,
        margin: { left: 28, right: 28 },
        theme: 'plain',
        body: sheetData.summaryRows,
        styles: {
          font: 'helvetica',
          fontSize: 7.5,
          cellPadding: { top: 2.5, right: 6, bottom: 2.5, left: 0 },
          textColor: [51, 65, 85],
        },
        columnStyles: {
          0: { cellWidth: (pageWidth - 56) / 2 },
          1: { cellWidth: (pageWidth - 56) / 2 },
        },
      });
    }
  });

  const targetLabel =
    options.selectedTeacherId === 'ALL'
      ? 'All-Faculty'
      : sanitizeFilenamePart(teacherMap.get(options.selectedTeacherId)?.name ?? 'Faculty');

  return {
    doc,
    filename: `VPHS-SHS_Faculty_${targetLabel}_${sanitizeFilenamePart(activeSemester)}.pdf`,
    pageCount,
  };
}

export function exportScheduleToPdf(
  state: SchedulerState,
  options: ExportPdfOptions
): ExportPdfResult {
  const { doc, filename, pageCount } = buildSchedulePdfDocument(state, options);
  doc.save(filename);
  return { filename, pageCount };
}
