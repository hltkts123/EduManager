export const SUBJECT_COLOR_PALETTE = [
  '#2563EB',
  '#7C3AED',
  '#DB2777',
  '#DC2626',
  '#EA580C',
  '#CA8A04',
  '#16A34A',
  '#0891B2',
] as const;

export const getDefaultSubjectColor = (subjectId?: number) => {
  const index = Math.abs(subjectId || 0) % SUBJECT_COLOR_PALETTE.length;
  return SUBJECT_COLOR_PALETTE[index];
};

export const getSubjectColor = (subjectId: number | undefined, color?: string) => {
  return color || getDefaultSubjectColor(subjectId);
};
