export type TimetableViewMode = 'day' | 'week' | 'month' | 'list';

export type TimetablePropertyKey =
  | 'subject'
  | 'teacher'
  | 'students'
  | 'location'
  | 'mode'
  | 'periods'
  | 'status'
  | 'attendance'
  | 'notes';

export interface TimetablePropertyDefinition {
  key: TimetablePropertyKey;
  label: string;
  description: string;
}

export const TIMETABLE_PROPERTY_DEFINITIONS: TimetablePropertyDefinition[] = [
  { key: 'subject', label: 'Môn học', description: 'Tên môn và màu môn học' },
  { key: 'teacher', label: 'Giáo viên', description: 'Thông tin giáo viên' },
  { key: 'students', label: 'Học sinh', description: 'Tên hoặc sĩ số học sinh' },
  { key: 'location', label: 'Phòng học', description: 'Phòng học hoặc liên kết online' },
  { key: 'mode', label: 'Hình thức', description: 'Online hay học trực tiếp' },
  { key: 'periods', label: 'Số tiết', description: 'Số tiết của buổi học' },
  { key: 'status', label: 'Trạng thái', description: 'Dự kiến, đã học hoặc đã hủy' },
  { key: 'attendance', label: 'Điểm danh', description: 'Đã điểm danh hay chưa' },
  { key: 'notes', label: 'Ghi chú', description: 'Ghi chú của buổi học' },
];

export const DEFAULT_TIMETABLE_PROPERTIES: Record<TimetableViewMode, TimetablePropertyKey[]> = {
  day: ['subject', 'teacher', 'students', 'location'],
  week: ['subject', 'teacher', 'students', 'location'],
  month: ['subject'],
  list: ['students', 'subject', 'teacher', 'location', 'status'],
};

export const TIMETABLE_PROPERTY_STORAGE_KEY = 'edumanager.timetable.property-visibility.v1';

export const getPropertyDefinitionsForView = (viewMode: TimetableViewMode) => {
  void viewMode;
  return TIMETABLE_PROPERTY_DEFINITIONS;
};
