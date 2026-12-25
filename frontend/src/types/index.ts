export interface User {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: 'admin' | 'teacher' | 'accountant' | 'staff' | 'parent';
  teacher_id?: number | null;
  student_id?: number | null;
  is_active: boolean;
  last_login?: string;
  permissions?: string[] | null;
  failed_login_attempts?: number;
  locked_until?: string | null;
  password_changed_at?: string | null;
  two_factor_enabled?: boolean;
  created_at: string;
}

export interface Teacher {
  id: number;
  code: string;
  full_name: string;
  phone?: string;
  email?: string;
  birthday?: string;
  gender?: 'male' | 'female' | 'other';
  teaching_mode?: 'online' | 'offline' | 'both';
  status: 'active' | 'paused' | 'inactive';
  calendar_color?: string;
  hourly_rate?: number | null;
  notes?: string;
  subject_ids?: number[];
  grades?: number[];
  subjects?: Subject[];
  created_at: string;
  deleted_at?: string | null;
}

export interface Subject {
  id: number;
  name: string;
  status: 'active' | 'inactive';
  calendar_color?: string;
  notes?: string;
  grades?: number[];
  teacher_ids?: number[];
  teachers?: Teacher[];
  created_at: string;
  deleted_at?: string | null;
}

export interface ClassItem {
  id: number;
  code: string;
  name: string;
  mode?: 'online' | 'offline' | 'hybrid';
  status: 'active' | 'paused' | 'ended' | 'archived';
  default_fee?: number;
  fee_type?: 'monthly' | 'per_session' | 'per_period';
  expected_sessions_month?: number;
  max_students?: number | null;
  start_date?: string;
  end_date?: string;
  location?: string;
  online_link?: string;
  notes?: string;
  grades?: number[];
  subject_ids?: number[];
  teacher_ids?: number[];
  student_ids?: number[];
  student_count?: number;
  teachers?: Teacher[];
  subjects?: Subject[];
  students?: Student[];
  created_at: string;
  deleted_at?: string | null;
}

export interface Student {
  id: number;
  code: string;
  full_name: string;
  birthday?: string;
  gender?: 'male' | 'female' | 'other';
  grade?: number;
  status: 'active' | 'inactive' | 'suspended';
  father_name?: string;
  mother_name?: string;
  student_phone?: string;
  parent_phone?: string;
  parent_name?: string;
  parent_zalo_uid?: string;
  parent_consent_status?: 'unknown' | 'granted' | 'revoked';
  parent_preferred_channel?: 'zalo' | 'sms' | 'email' | 'none';
  email?: string;
  address?: string;
  enrollment_date?: string;
  withdrawal_date?: string;
  notes?: string;
  class_ids?: number[];
  classes?: ClassItem[];
  created_at: string;
  deleted_at?: string | null;
}

export interface Lesson {
  id: number;
  class_id: number;
  subject_id?: number;
  teacher_id?: number;
  date: string;
  start_time: string;
  end_time: string;
  periods?: number;
  mode?: 'online' | 'offline';
  location?: string;
  online_link?: string;
  status: 'scheduled' | 'completed' | 'cancelled' | 'rescheduled';
  series_id?: string;
  recurrence_rule?: string | null;
  recurrence_type?: 'daily' | 'weekly' | 'monthly' | null;
  repeat_interval?: number | null;
  recurrence_end_type?: 'never' | 'until_date' | 'after_count' | 'count' | 'date' | null;
  recurrence_end_count?: number | null;
  recurrence_end_date?: string | null;
  makeup_for_lesson_id?: number | null;
  is_makeup?: boolean;
  notes?: string;
  class_name?: string;
  class_code?: string;
  subject_name?: string;
  teacher_name?: string;
  attendance_count?: number;
  attendance_recorded?: boolean;
  homework_assigned?: boolean;
  homework_notes?: string;
  reminder_status?: 'pending_attendance' | 'pending_homework' | 'completed';
  student_ids?: number[];
  student_count?: number;
  created_at: string;
  deleted_at?: string | null;
  // Outlook sync fields
  outlook_event_id?: string | null;
  outlook_sync_status?: 'synced' | 'failed' | 'pending' | 'syncing' | 'skipped' | 'deleted' | 'cancelled' | null;
  outlook_sync_error?: string | null;
  outlook_last_sync?: string | null;
}


export interface AttendanceRecord {
  id: number;
  lesson_id: number;
  student_id: number;
  student_name?: string;
  status: 'present' | 'absent' | 'excused' | 'late' | 'makeup';
  notes?: string;
}

export type StudentSortField =
  | 'code'
  | 'full_name'
  | 'grade'
  | 'parent_phone'
  | 'student_phone'
  | 'address'
  | 'status';

export interface PaginationMeta {
  total: number;
  page: number;
  size: number;
  pages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: PaginationMeta;
}

export interface MutationResponse {
  ok?: boolean;
  success?: boolean;
  count?: number;
  message?: string;
  deleted_count?: number;
  rejected_count?: number;
  rejected_items?: Array<{ id?: number; name?: string; reason?: string; [key: string]: any }>;
  deleted_details?: any[];
}

export interface TrashMutationResponse extends MutationResponse {
  deleted_count: number;
}

export interface TuitionChargeDetail {
  lesson_id: number;
  date: string;
  time: string;
  attendance_status: string;
  periods: number;
  amount: number;
  is_chargeable: boolean;
  category?: 'actual' | 'projected' | 'deduction';
  note?: string;
}

export interface TuitionInvoice {
  id: number;
  student_id: number;
  class_id: number;
  student_name?: string;
  class_name?: string;
  student_code?: string;
  class_code?: string;
  parent_phone?: string;
  period: string;
  base_amount: number;
  discount: number;
  surcharge: number;
  total_due: number;
  total_paid: number;
  remaining: number;
  due_date?: string | null;
  status: 'unpaid' | 'partial' | 'paid' | 'overdue' | 'exempt' | string;
  notes?: string | null;
  fee_type?: 'monthly' | 'per_session' | 'per_period' | string;
  unit_price?: number;
  billing_note?: string;
  billing_mode?: 'standard' | 'cutoff_20' | string;
  cutoff_day?: number | null;
  actual_count?: number | null;
  projected_count?: number | null;
  deducted_count?: number | null;
  deduction_amount?: number | null;
  charge_details?: TuitionChargeDetail[];
  created_at?: string;
  updated_at?: string;
}

export interface TuitionPayment {
  id: number;
  invoice_id: number;
  student_id: number;
  student_name?: string | null;
  student_code?: string | null;
  class_id?: number | null;
  class_name?: string | null;
  invoice_period?: string | null;
  amount: number;
  payment_date: string;
  method: 'cash' | 'transfer' | 'momo' | 'online' | 'other';
  content?: string;
  notes?: string;
  recorded_by?: number;
  created_at: string;
  receipt_number?: string | null;
  external_reference?: string | null;
  provider?: string | null;
  reconciliation_status?: 'manual' | 'pending' | 'reconciled' | 'failed' | string;
  reconciled_at?: string | null;
}

export interface SavedViewConfig {
  id?: number;
  module: string;
  name: string;
  config: Record<string, any>;
  is_default?: boolean;
  view_type?: 'table' | 'list' | 'board' | 'gallery';
  sort_field?: string;
  sort_order?: 'asc' | 'desc';
  filter_status?: string;
  search_query?: string;
}

export interface StudentProgressSession {
  lesson_id: number;
  date: string;
  time: string;
  class_name: string;
  teacher_name?: string | null;
  subject_name?: string | null;
  attendance_status?: 'present' | 'late' | 'excused' | 'absent' | null;
  lesson_status?: 'scheduled' | 'completed' | 'cancelled' | 'rescheduled' | string;
  is_makeup?: boolean;
  lesson_notes?: string | null;
  homework_assigned?: boolean | null;
  homework_notes?: string | null;
}

export interface StudentProgressAttendanceSummary {
  total_sessions: number;
  recorded_sessions: number;
  unrecorded_sessions: number;
  present: number;
  late: number;
  excused: number;
  absent: number;
  attendance_rate?: number | null;
}

export interface StudentProgressReportResponse {
  student_id: number;
  student_name: string;
  student_code: string;
  grade?: number | null;
  parent_phone?: string | null;
  student_phone?: string | null;
  start_date: string;
  end_date: string;
  classes: string[];
  attendance_summary: StudentProgressAttendanceSummary;
  sessions: StudentProgressSession[];
}

export interface OrganizationSettings {
  center_name: string;
  hotline?: string | null;
  address?: string | null;
  email?: string | null;
  default_currency: 'VND' | 'USD' | string;
  bank_name?: string | null;
  bank_account_number?: string | null;
  bank_account_holder?: string | null;
  transfer_syntax?: string | null;
  updated_at?: string | null;
}

export interface LinkedAccountSummary {
  id: number;
  username: string;
  email?: string | null;
  full_name: string;
  role: string;
  is_active: boolean;
  last_login?: string | null;
}

export interface StudentSummary {
  total: number;
  active: number;
  suspended: number;
  inactive: number;
  new_this_month: number;
  unassigned_class: number;
}

export interface ClassSummary {
  total: number;
  active: number;
  paused: number;
  ended: number;
  archived: number;
  full_classes: number;
  total_active_enrollments: number;
}

export interface TeacherSummary {
  total: number;
  active: number;
  paused: number;
  inactive: number;
  online_capable: number;
  offline_capable: number;
}

export interface SubjectSummary {
  total: number;
  active: number;
  inactive: number;
  unassigned_teachers: number;
}

export interface StudentClassHistoryItem {
  class_id: number;
  class_code: string;
  class_name: string;
  class_status: string;
  membership_status: string;
  joined_at?: string | null;
  left_at?: string | null;
}

export interface StudentAttendanceHistoryItem {
  lesson_id: number;
  date: string;
  start_time?: string | null;
  end_time?: string | null;
  class_id: number;
  class_name: string;
  status: string;
  notes?: string | null;
}

export interface StudentFinancialSummary {
  total_invoices: number;
  unpaid_count: number;
  total_due: number;
  total_paid: number;
  total_debt: number;
}

export interface AttendanceStatsSummary {
  total_sessions: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  attendance_rate: number;
}

export interface StudentProfile {
  student: Student;
  class_history: StudentClassHistoryItem[];
  attendance_stats: AttendanceStatsSummary;
  recent_attendance: StudentAttendanceHistoryItem[];
  financial_summary?: StudentFinancialSummary | null;
  linked_account?: LinkedAccountSummary | null;
}

export interface StudentTransferResult {
  ok: boolean;
  student_id: number;
  from_class_id: number;
  to_class_id: number;
  billing_warning?: string | null;
  current_month_invoices: number;
  over_capacity_warning?: string | null;
}

export interface StudentBulkEnrollResult {
  ok: boolean;
  class_id: number;
  enrolled_count: number;
  already_enrolled_count: number;
  over_capacity_warning?: string | null;
}

export interface StudentBulkPromoteResult {
  ok: boolean;
  promoted_count: number;
  grade12_kept_count: number;
  grade12_graduated_count: number;
  skipped_no_grade_count: number;
}

export interface TeacherClassBrief {
  id: number;
  code: string;
  name: string;
  status: string;
  mode?: string | null;
  location?: string | null;
  student_count: number;
  max_students?: number | null;
}

export interface TeacherUpcomingLessonItem {
  id: number;
  date: string;
  start_time?: string | null;
  end_time?: string | null;
  class_id: number;
  class_name: string;
  status: string;
  mode?: string | null;
  location?: string | null;
}

export interface TeacherMonthlyTeachingStats {
  month: string;
  lesson_count: number;
  completed_count: number;
  total_minutes: number;
  estimated_pay?: number | null;
}

export interface TeacherProfile {
  teacher: Teacher;
  classes: TeacherClassBrief[];
  upcoming_lessons: TeacherUpcomingLessonItem[];
  monthly_teaching_stats: TeacherMonthlyTeachingStats;
  linked_account?: LinkedAccountSummary | null;
}
