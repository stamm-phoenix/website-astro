-- Reisetagebuch: Videos (docs/reisetagebuch.md). Ein Video ist eine Zeile in reise.foto mit dem
-- Typ der Videodatei; die Vorschaubilder klein/gross macht der Server aus einem Standbild, das der
-- Browser aus dem Video zieht. Das Video selbst wird gespeichert, wie es hochgeladen wurde.
ALTER TABLE reise.foto DROP CONSTRAINT ck_reise_foto_typ;
GO

ALTER TABLE reise.foto ADD CONSTRAINT ck_reise_foto_typ
  CHECK (original_typ IN ('jpg', 'png', 'webp', 'mp4', 'mov', 'webm'));
ALTER TABLE reise.foto ADD dauer_ms int NULL;
