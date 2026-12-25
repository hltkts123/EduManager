import { EntityPropertyDefinition } from '../components/EntityPropertyVisibilityPanel';
import { getStorageItem } from './safeStorage';

export type ClassPropertyKey = 'code' | 'name' | 'grade' | 'mode' | 'fee' | 'students' | 'status';
export type StudentPropertyKey = 'code' | 'name' | 'grade' | 'classes' | 'parent_phone' | 'student_phone' | 'address' | 'status';
export type TeacherPropertyKey = 'code' | 'name' | 'phone' | 'email' | 'subjects' | 'grades' | 'mode' | 'status';
export type SubjectPropertyKey = 'code' | 'name' | 'status' | 'teachers' | 'notes';

export const CLASS_PROPERTY_DEFINITIONS: EntityPropertyDefinition<ClassPropertyKey>[] = [
  { key: 'code', label: 'Mã lớp', description: 'Mã định danh của lớp học' },
  { key: 'name', label: 'Tên lớp học', description: 'Tên lớp học' },
  { key: 'grade', label: 'Khối', description: 'Khối lớp phụ trách' },
  { key: 'mode', label: 'Hình thức', description: 'Online, Offline hoặc kết hợp' },
  { key: 'fee', label: 'Học phí', description: 'Mức học phí mặc định' },
  { key: 'students', label: 'Học sinh', description: 'Sĩ số và danh sách học sinh' },
  { key: 'status', label: 'Trạng thái', description: 'Trạng thái hoạt động của lớp' },
];

export const STUDENT_PROPERTY_DEFINITIONS: EntityPropertyDefinition<StudentPropertyKey>[] = [
  { key: 'code', label: 'Mã học sinh', description: 'Mã định danh học sinh' },
  { key: 'name', label: 'Họ và tên', description: 'Tên học sinh' },
  { key: 'grade', label: 'Khối', description: 'Khối lớp của học sinh' },
  { key: 'classes', label: 'Lớp học', description: 'Các lớp học đang tham gia' },
  { key: 'parent_phone', label: 'SĐT phụ huynh', description: 'Số điện thoại liên hệ phụ huynh' },
  { key: 'student_phone', label: 'SĐT học sinh', description: 'Số điện thoại của học sinh' },
  { key: 'address', label: 'Địa chỉ', description: 'Địa chỉ học sinh' },
  { key: 'status', label: 'Trạng thái', description: 'Trạng thái học tập' },
];

export const TEACHER_PROPERTY_DEFINITIONS: EntityPropertyDefinition<TeacherPropertyKey>[] = [
  { key: 'code', label: 'Mã giáo viên', description: 'Mã định danh giáo viên' },
  { key: 'name', label: 'Họ và tên', description: 'Tên giáo viên' },
  { key: 'phone', label: 'Số điện thoại', description: 'Số điện thoại liên hệ' },
  { key: 'email', label: 'Email', description: 'Địa chỉ email' },
  { key: 'subjects', label: 'Môn học', description: 'Các môn có thể giảng dạy' },
  { key: 'grades', label: 'Khối lớp', description: 'Các khối lớp phụ trách' },
  { key: 'mode', label: 'Hình thức', description: 'Online, Offline hoặc kết hợp' },
  { key: 'status', label: 'Trạng thái', description: 'Trạng thái làm việc' },
];

export const SUBJECT_PROPERTY_DEFINITIONS: EntityPropertyDefinition<SubjectPropertyKey>[] = [
  { key: 'code', label: 'Mã môn', description: 'Mã định danh môn học' },
  { key: 'name', label: 'Tên môn học', description: 'Tên và màu hiển thị của môn học' },
  { key: 'status', label: 'Trạng thái', description: 'Trạng thái sử dụng của môn học' },
  { key: 'teachers', label: 'Giáo viên', description: 'Danh sách giáo viên được phân công' },
  { key: 'notes', label: 'Ghi chú', description: 'Ghi chú của môn học' },
];

export function loadEntityProperties<TKey extends string>(storageKey: string, validKeys: TKey[], defaults: TKey[]): TKey[] {
  try {
    const stored = JSON.parse(getStorageItem(storageKey) || 'null');
    if (Array.isArray(stored)) {
      const valid = stored.filter((key): key is TKey => validKeys.includes(key));
      return valid;
    }
  } catch {
    // Use defaults when localStorage is unavailable or malformed.
  }
  return defaults;
}

export const ENTITY_PROPERTY_STORAGE_KEYS = {
  classes: 'edumanager.classes.property-visibility.v1',
  students: 'edumanager.students.property-visibility.v1',
  teachers: 'edumanager.teachers.property-visibility.v1',
  subjects: 'edumanager.subjects.property-visibility.v1',
};

export const ENTITY_COLUMN_ORDER_STORAGE_KEYS = {
  classes: 'edumanager.classes.column-order.v1',
  students: 'edumanager.students.column-order.v1',
  teachers: 'edumanager.teachers.column-order.v1',
  subjects: 'edumanager.subjects.column-order.v1',
};
