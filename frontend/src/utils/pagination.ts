export interface PaginationMeta {
  total?: number;
  page?: number;
  size?: number;
  pages?: number;
}

export interface PaginatedResponseShape<T> {
  data?: T[];
  pagination?: PaginationMeta;
}

export interface FetchAllPagesOptions {
  pageSize?: number;
  maxPages?: number;
}

/**
 * Fetches every page from a skip/limit paginated endpoint so client dropdowns
 * and filters never silently truncate records when totals exceed a single limit.
 */
export async function fetchAllPages<T>(
  fetchPage: (params: { skip: number; limit: number }) => Promise<PaginatedResponseShape<T>>,
  options: FetchAllPagesOptions = {},
): Promise<T[]> {
  const pageSize = Math.max(1, options.pageSize ?? 500);
  const maxPages = Math.max(1, options.maxPages ?? 100);
  const collected: T[] = [];

  for (let page = 0; page < maxPages; page += 1) {
    const skip = page * pageSize;
    const response = await fetchPage({ skip, limit: pageSize });
    const items = Array.isArray(response?.data) ? response.data : [];
    if (items.length === 0) break;

    collected.push(...items);

    const total = response?.pagination?.total;
    if (typeof total === 'number' && collected.length >= total) {
      break;
    }
    if (items.length < pageSize) {
      break;
    }
  }

  return collected;
}
