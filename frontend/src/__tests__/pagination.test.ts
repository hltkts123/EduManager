import { describe, expect, it, vi } from 'vitest';
import { fetchAllPages } from '../utils/pagination';

describe('fetchAllPages', () => {
  it('collects all pages until total or partial page is reached', async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce({
        data: [{ id: 1 }, { id: 2 }],
        pagination: { total: 5, page: 1, size: 2, pages: 3 },
      })
      .mockResolvedValueOnce({
        data: [{ id: 3 }, { id: 4 }],
        pagination: { total: 5, page: 2, size: 2, pages: 3 },
      })
      .mockResolvedValueOnce({
        data: [{ id: 5 }],
        pagination: { total: 5, page: 3, size: 2, pages: 3 },
      });

    const items = await fetchAllPages(fetchPage, { pageSize: 2 });
    expect(items).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(fetchPage).toHaveBeenNthCalledWith(1, { skip: 0, limit: 2 });
    expect(fetchPage).toHaveBeenNthCalledWith(2, { skip: 2, limit: 2 });
    expect(fetchPage).toHaveBeenNthCalledWith(3, { skip: 4, limit: 2 });
  });

  it('stops cleanly on empty responses and honors maxPages', async () => {
    const emptyFetch = vi.fn().mockResolvedValueOnce({ data: [], pagination: { total: 0 } });
    expect(await fetchAllPages(emptyFetch, { pageSize: 10 })).toEqual([]);
    expect(emptyFetch).toHaveBeenCalledTimes(1);

    const cappedFetch = vi.fn().mockResolvedValue({
      data: [{ id: 1 }, { id: 2 }],
      pagination: { total: 100 },
    });
    const capped = await fetchAllPages(cappedFetch, { pageSize: 2, maxPages: 2 });
    expect(capped).toHaveLength(4);
    expect(cappedFetch).toHaveBeenCalledTimes(2);
  });
});
