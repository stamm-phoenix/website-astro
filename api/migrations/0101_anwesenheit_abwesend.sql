-- Anwesenheit (#755): „Abwesend“ ist eine Antwort und kein fehlender Eintrag. Ein Kind, das
-- ausdrücklich auf „Abwesend“ gesetzt wurde, ist eine Zeile in `attendance` mit `absent = 1`.
-- So gilt ein Termin, bei dem alle Kinder fehlten, nach dem Neuladen als erfasst. Die Zeile
-- zählt weder als anwesend noch als entschuldigt; Gäste sind nie abwesend.

ALTER TABLE gruppenstunde.attendance
  ADD absent bit NOT NULL CONSTRAINT df_attendance_absent DEFAULT 0;
GO

ALTER TABLE gruppenstunde.attendance
  ADD CONSTRAINT ck_attendance_absent CHECK (absent = 0 OR (guest = 0 AND excused = 0));
