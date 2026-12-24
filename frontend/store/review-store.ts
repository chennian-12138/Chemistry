import { create } from "zustand";
import type { ColumnFiltersState, SortingState } from "@tanstack/react-table";

// Preserve the user's view when returning from a detail page. The records and
// request state belong to the mounted table, so a new visit always revalidates.
interface ReviewState {
  columnFilters: ColumnFiltersState;
  sorting: SortingState;
  pageIndex: number;
  setColumnFilters: (filters: ColumnFiltersState) => void;
  setSorting: (sorting: SortingState) => void;
  setPageIndex: (index: number) => void;
}

export const useReviewStore = create<ReviewState>((set) => ({
  columnFilters: [],
  sorting: [{ id: "createdAt", desc: true }],
  pageIndex: 0,
  setColumnFilters: (columnFilters) => set({ columnFilters, pageIndex: 0 }),
  setSorting: (sorting) => set({ sorting, pageIndex: 0 }),
  setPageIndex: (pageIndex) => set({ pageIndex }),
}));
