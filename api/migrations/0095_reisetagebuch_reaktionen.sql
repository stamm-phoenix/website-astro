-- Reisetagebuch: Reaktionen (Emojis) und Kommentare auf Beiträge und einzelne Fotos
-- (docs/reisetagebuch.md). `wer` ist das Login einer Leitung oder `gast:<id>` eines Gastes.
CREATE TABLE reise.reaktion (
  id          int IDENTITY(1, 1) NOT NULL CONSTRAINT pk_reise_reaktion PRIMARY KEY,
  beitrag_id  int                NOT NULL CONSTRAINT fk_reise_reaktion_beitrag REFERENCES reise.beitrag (id),
  -- NULL: die Reaktion gilt dem Beitrag, sonst diesem Foto des Beitrags
  foto_id     int                NULL CONSTRAINT fk_reise_reaktion_foto REFERENCES reise.foto (id),
  wer         nvarchar(254)      NOT NULL,
  name        nvarchar(200)      NOT NULL,
  -- Binäre Kollation: unter der Standardkollation gelten viele Emojis als gleich
  emoji       nvarchar(16)       COLLATE Latin1_General_100_BIN2 NOT NULL,
  am          datetime2          NOT NULL CONSTRAINT df_reise_reaktion_am DEFAULT SYSUTCDATETIME(),
  -- Jedes Emoji einmal je Person und Ziel; NULL zählt in UNIQUE als ein Wert
  CONSTRAINT uq_reise_reaktion UNIQUE (beitrag_id, foto_id, wer, emoji)
);

CREATE TABLE reise.kommentar (
  id          int IDENTITY(1, 1) NOT NULL CONSTRAINT pk_reise_kommentar PRIMARY KEY,
  beitrag_id  int                NOT NULL CONSTRAINT fk_reise_kommentar_beitrag REFERENCES reise.beitrag (id),
  foto_id     int                NULL CONSTRAINT fk_reise_kommentar_foto REFERENCES reise.foto (id),
  wer         nvarchar(254)      NOT NULL,
  name        nvarchar(200)      NOT NULL,
  text        nvarchar(2000)     NOT NULL CONSTRAINT ck_reise_kommentar_text CHECK (LEN(text) > 0),
  am          datetime2          NOT NULL CONSTRAINT df_reise_kommentar_am DEFAULT SYSUTCDATETIME()
);
CREATE INDEX ix_reise_kommentar_beitrag ON reise.kommentar (beitrag_id, am);
CREATE INDEX ix_reise_reaktion_wer ON reise.reaktion (wer);
CREATE INDEX ix_reise_kommentar_wer ON reise.kommentar (wer);
