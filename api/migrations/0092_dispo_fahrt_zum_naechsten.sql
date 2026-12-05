-- Driving minutes from a visit to the next one of its route, as the Dispo planned them (none for
-- the last visit). The Fahrt view shows them without asking Azure Maps again.
-- Empty for Dispos saved before; the Fahrt view then estimates them.
ALTER TABLE nikolaus.dispo_visit
  ADD drive_to_next smallint NULL
    CONSTRAINT ck_dispo_visit_drive_to_next CHECK (drive_to_next >= 0 AND drive_to_next <= 600);
