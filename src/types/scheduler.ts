export type Track = 'Academic' | 'Tech-Pro' | 'TVL';

export type Strand = 'All' | 'STEM' | 'ABM' | 'HUMSS' | 'GAS' | 'Tech-Pro' | 'TVL-ICT' | 'TVL-HE';

export type SubjectCategory = 'Core' | 'Applied' | 'Specialized' | 'Elective' | 'Field Experience';

export type CurriculumStandard = 'Strengthened SHS' | 'K-12 SHS';

export type GradeLevel = 11 | 12;

export type Semester = '1st Semester' | '2nd Semester' | '3rd Semester';

export type DayOfWeek = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday';

export type SessionShift = 'AM Session' | 'PM Session';

export interface TimeSlot {
  id: string;
  order: number; // 1 (7:00 AM) to 10 (4:00 PM)
  label: string;
  shortLabel: string;
  period: 'Morning' | 'Afternoon';
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  category: SubjectCategory;
  curriculumStandard?: CurriculumStandard;
  track: Track | 'All';
  strand: Strand;
  gradeLevel: GradeLevel;
  semester: Semester;
  hoursPerSemester: number;
  weeklyHours: number;
  requiresLab?: boolean;
  depedAligned: boolean;
}

export interface TeacherComfortProfile {
  maxConsecutiveHours: number; // Typically 2 or 3
  maxDailyHours: number; // DepEd RA 4670 / Memo 291 max 6 teaching hrs/day
  avoidSplitShiftGaps: boolean;
  blockedSlotKeys: string[]; // Format: "Monday|slot-1"
}

export interface Teacher {
  id: string;
  employeeId: string;
  name: string;
  position: string;
  department: string;
  sessionShift: SessionShift; // AM Session: 7:00 AM - 3:00 PM | PM Session: 9:00 AM - 5:00 PM
  lunchSlotId: string; // Adjustable lunch slot (e.g., slot-5 11-12, slot-6 12-1, slot-7 1-2)
  specializations: string[]; // Assigned DepEd Subject IDs (multi-select)
  maxWeeklyHours: number;
  comfort: TeacherComfortProfile;
}

export interface Section {
  id: string;
  name: string;
  gradeLevel: GradeLevel;
  track: Track;
  strand: Exclude<Strand, 'All'>;
  sessionShift: SessionShift; // AM Session: 7:00 AM - 12:00 PM | PM Session: 12:00 PM - 5:00 PM
  adviserId: string;
  homeRoom: string;
  studentCount: number;
}

export interface TeachingAssignment {
  id: string;
  semester: Semester;
  sectionId: string;
  subjectId: string;
  teacherId: string;
  room: string;
}

export interface ScheduleEntry {
  id: string;
  semester: Semester;
  assignmentId: string;
  day: DayOfWeek;
  slotId: string;
  room: string;
}

export interface ScheduleConflict {
  id: string;
  type:
    | 'teacher'
    | 'section'
    | 'room'
    | 'daily_overload'
    | 'consecutive_limit'
    | 'double_period'
    | 'incomplete_schedule'
    | 'adviser_first_period'
    | 'blocked_slot'
    | 'shift_mismatch'
    | 'lunch_conflict';
  severity: 'error' | 'warning';
  day: DayOfWeek | 'All Week';
  slotId: string;
  message: string;
  suggestion: string;
  entryIds: string[];
}

export interface TeacherComfortMetrics {
  teacherId: string;
  teacherName: string;
  score: number;
  weeklyHours: number;
  maxWeeklyHours: number;
  consecutiveStreakViolations: number;
  splitGapCount: number;
  shiftViolations: number;
  lunchViolations: number;
  blockedSlotViolations: number;
  dailyOverloadDays: number;
  issues: string[];
}

export interface SlotComfortEvaluation {
  day: DayOfWeek;
  slotId: string;
  valid: boolean;
  conflictReason?: string;
  comfortScore: number;
  comfortLabel: 'Optimal Comfort' | 'Good Fit' | 'Acceptable' | 'Fatigue Risk';
  reasons: string[];
}

export interface SchedulerState {
  schoolYear: string;
  activeSemester: Semester;
  subjects: Subject[];
  teachers: Teacher[];
  sections: Section[];
  assignments: TeachingAssignment[];
  schedule: ScheduleEntry[];
  principalName: string;
  coordinatorName: string;
}
