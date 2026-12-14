-- Seating chart, pushed from the planning sheet by POST /api/admin/sync-seating
-- as a full replace. Kept apart from guests/households so a seating push can
-- never touch an RSVP response. table_no is the sheet's internal Table #;
-- name ("Table 7", "Sweetheart") is the only label guests see.
CREATE TABLE seating_tables (
  table_no INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  capacity INTEGER,
  shape TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  notes TEXT
);

-- household_id is the numeric part of the sheet's HH067, same as households.id.
CREATE TABLE seat_assignments (
  sheet_guest_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  household_id INTEGER NOT NULL,
  table_no INTEGER NOT NULL REFERENCES seating_tables(table_no)
);

CREATE INDEX idx_seat_assignments_table ON seat_assignments(table_no);
CREATE INDEX idx_seat_assignments_household ON seat_assignments(household_id);
