// src/common/types/paginated-result.ts

export interface PaginatedResult<T> {
    data: T[];
    meta: {
      total: number;
      totalPages: number;
      currentPage: number;
      perPage: number;
      prev: number | null;
      next: number | null;
    };
  }