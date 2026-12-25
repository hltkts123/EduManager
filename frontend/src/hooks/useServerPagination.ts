import { useEffect, useRef, useState } from 'react';

export function computeServerPaginationMeta(page: number, pageSize: number, totalItems: number) {
  const safeTotal = Math.max(0, totalItems);
  const totalPages = Math.max(1, Math.ceil(safeTotal / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const skip = (safePage - 1) * pageSize;
  const startIndex = safeTotal === 0 ? 0 : skip + 1;
  const endIndex = Math.min(safeTotal, skip + pageSize);
  return { safePage, totalPages, skip, startIndex, endIndex };
}

export function useServerPagination(
  resetKey: string,
  initialPageSize = 25,
) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState<number>(initialPageSize);
  const [totalItems, setTotalItems] = useState(0);
  const prevResetKeyRef = useRef(resetKey);

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setPage(1);
    }
  }, [resetKey]);

  const { safePage, totalPages, skip, startIndex, endIndex } = computeServerPaginationMeta(
    page,
    pageSize,
    totalItems,
  );

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage);
    }
  }, [page, safePage]);

  const setPageSize = (nextSize: number) => {
    setPageSizeState(nextSize);
    setPage(1);
  };

  return {
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    totalItems,
    setTotalItems,
    totalPages,
    skip,
    startIndex,
    endIndex,
  };
}
