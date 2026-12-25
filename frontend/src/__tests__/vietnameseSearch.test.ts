import { describe, expect, it } from 'vitest';
import {
  formatVndPreview,
  matchesVietnameseSearch,
  normalizeVietnameseSearch,
} from '../utils/vietnameseSearch';

describe('vietnameseSearch helpers', () => {
  it('strips Vietnamese diacritics, converts đ/Đ to d, lowercases and trims', () => {
    expect(normalizeVietnameseSearch('  Nguyễn Tiến Đạt  ')).toBe('nguyen tien dat');
    expect(normalizeVietnameseSearch('Đặng Thùy Trâm')).toBe('dang thuy tram');
    expect(normalizeVietnameseSearch('Địa lý 10A')).toBe('dia ly 10a');
    expect(normalizeVietnameseSearch('')).toBe('');
    expect(normalizeVietnameseSearch(null)).toBe('');
    expect(normalizeVietnameseSearch(undefined)).toBe('');
  });

  it('matches accented Vietnamese names against unaccented or uppercase queries', () => {
    const q1 = normalizeVietnameseSearch('nguyen');
    const q2 = normalizeVietnameseSearch('dat');
    const q3 = normalizeVietnameseSearch('ĐẠT');
    const q4 = normalizeVietnameseSearch('tien dat');

    expect(matchesVietnameseSearch('Nguyễn Tiến Đạt', q1)).toBe(true);
    expect(matchesVietnameseSearch('Nguyễn Tiến Đạt', q2)).toBe(true);
    expect(matchesVietnameseSearch('Nguyễn Tiến Đạt', q3)).toBe(true);
    expect(matchesVietnameseSearch('Nguyễn Tiến Đạt', q4)).toBe(true);
    expect(matchesVietnameseSearch('Trần Minh Khôi', q2)).toBe(false);
    expect(matchesVietnameseSearch(null, q1)).toBe(false);
    expect(matchesVietnameseSearch(null, '')).toBe(true);
    expect(matchesVietnameseSearch('Nguyễn Thị Hồng Nhung', 'Hồng Nhung')).toBe(true);
  });

  it('formats positive numeric values as VND currency preview', () => {
    expect(formatVndPreview(250000)).toContain('250.000');
    expect(formatVndPreview('1500000')).toContain('1.500.000');
    expect(formatVndPreview(0)).toBeNull();
    expect(formatVndPreview(-5000)).toBeNull();
    expect(formatVndPreview('')).toBeNull();
    expect(formatVndPreview(null)).toBeNull();
  });
});
