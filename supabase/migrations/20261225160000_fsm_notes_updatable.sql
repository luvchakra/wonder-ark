-- F-7: changing a Service note no longer fails.
--
-- 20260908010000_fsm_schema put the shared "set updated_at" trigger on fsm.notes, which has
-- no updated_at column, so every update of a note was refused with "record "new" has no field
-- "updated_at"". Nothing reads a note's change time, so the trigger goes; no row is touched.
drop trigger notes_set_updated_at on fsm.notes;
