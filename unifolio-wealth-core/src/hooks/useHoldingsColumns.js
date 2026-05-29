import { useState, useEffect } from 'react';
import {
  COLUMN_DEFINITIONS,
  getSavedColumnOrder,
  saveColumnOrder,
  saveColumnOrderToSupabase,
  loadColumnOrderFromSupabase,
  getDefaultColumnOrder,
} from '@/lib/columnConfig';
import { supabase } from '@/lib/supabaseClient';

// Pure state-transformation helpers — exported for unit testing.

export function toggleColumnIds(visibleIds, colId) {
  const col = COLUMN_DEFINITIONS.find(c => c.id === colId);
  if (col?.required) return visibleIds;
  return visibleIds.includes(colId)
    ? visibleIds.filter(id => id !== colId)
    : [...visibleIds, colId];
}

export function resetColumnIds() {
  return getDefaultColumnOrder();
}

export function useHoldingsColumns() {
  const [visibleColumns, setVisibleColumns] = useState(getSavedColumnOrder);

  // Sync with Supabase whenever the user signs in
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!session?.user) return;
      const cols = await loadColumnOrderFromSupabase(session.user.id);
      if (cols) {
        setVisibleColumns(cols);
        saveColumnOrder(cols);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const setColumns = (newColumns) => {
    setVisibleColumns(newColumns);
    saveColumnOrder(newColumns);
    saveColumnOrderToSupabase(newColumns);
  };

  const toggleColumn = (colId) => setColumns(toggleColumnIds(visibleColumns, colId));
  const resetColumns = () => setColumns(resetColumnIds());

  return {
    columns: COLUMN_DEFINITIONS,
    visibleColumns,
    setColumns,
    toggleColumn,
    resetColumns,
  };
}
