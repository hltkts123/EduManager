import { Lesson } from '../../types';
import { getStorageItem, setStorageItem } from '../../utils/safeStorage';

export const TIMETABLE_SLOT_ORDER_STORAGE_KEY = 'edumanager_timetable_slot_order_v1';

export function getLessonOrderKey(lesson: Pick<Lesson, 'id' | 'class_id' | 'series_id'>): string {
  if (lesson.series_id) return `series:${lesson.series_id}`;
  if (lesson.class_id) return `class:${lesson.class_id}`;
  return `lesson:${lesson.id}`;
}

export function loadTimetableSlotOrder(): Record<string, number> {
  const raw = getStorageItem(TIMETABLE_SLOT_ORDER_STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const sanitized: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        sanitized[key] = value;
      }
    }
    return sanitized;
  } catch {
    return {};
  }
}

export function saveTimetableSlotOrder(order: Record<string, number>): void {
  setStorageItem(TIMETABLE_SLOT_ORDER_STORAGE_KEY, JSON.stringify(order));
}

export function compareLessonsBySlotOrder(
  a: Lesson,
  b: Lesson,
  slotOrder?: Record<string, number>,
): number {
  const rankA = slotOrder?.[getLessonOrderKey(a)] ?? Number.MAX_SAFE_INTEGER;
  const rankB = slotOrder?.[getLessonOrderKey(b)] ?? Number.MAX_SAFE_INTEGER;
  if (rankA !== rankB) return rankA - rankB;
  return a.id - b.id;
}

export function swapLessonSlotOrder(
  currentOrder: Record<string, number>,
  lessonA: Lesson,
  lessonB: Lesson,
  groupPeers: Lesson[],
): Record<string, number> {
  const keyA = getLessonOrderKey(lessonA);
  const keyB = getLessonOrderKey(lessonB);
  if (keyA === keyB) return currentOrder;

  const sortedPeers = [...groupPeers].sort((a, b) => compareLessonsBySlotOrder(a, b, currentOrder));
  const nextOrder: Record<string, number> = { ...currentOrder };

  // Ensure every peer in this overlapping group has a distinct integer rank before swapping
  let maxRank = Object.values(nextOrder).reduce((acc, v) => (v > acc ? v : acc), -1);
  for (const peer of sortedPeers) {
    const peerKey = getLessonOrderKey(peer);
    if (nextOrder[peerKey] === undefined) {
      maxRank += 1;
      nextOrder[peerKey] = maxRank;
    }
  }
  if (nextOrder[keyA] === undefined) {
    maxRank += 1;
    nextOrder[keyA] = maxRank;
  }
  if (nextOrder[keyB] === undefined) {
    maxRank += 1;
    nextOrder[keyB] = maxRank;
  }

  const tempRank = nextOrder[keyA];
  nextOrder[keyA] = nextOrder[keyB];
  nextOrder[keyB] = tempRank;

  saveTimetableSlotOrder(nextOrder);
  return nextOrder;
}
