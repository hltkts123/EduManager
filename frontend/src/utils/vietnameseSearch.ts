/**
 * Normalize Vietnamese text to lowercase ASCII without diacritics (including đ/Đ -> d)
 * so user searches like "nguyen" or "dat" match "Nguyễn" and "Đạt".
 */
export const normalizeVietnameseSearch = (value?: string | null): string => {
  if (!value) return '';
  return String(value)
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
};

export const matchesVietnameseSearch = (
  haystack: string | number | null | undefined,
  query: string,
): boolean => {
  const normalizedQuery = normalizeVietnameseSearch(query);
  if (!normalizedQuery) return true;
  if (haystack === null || haystack === undefined) return false;
  return normalizeVietnameseSearch(String(haystack)).includes(normalizedQuery);
};

export const formatVndPreview = (rawValue: number | string | null | undefined): string | null => {
  if (rawValue === '' || rawValue === null || rawValue === undefined) return null;
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num <= 0) return null;
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(num);
};
