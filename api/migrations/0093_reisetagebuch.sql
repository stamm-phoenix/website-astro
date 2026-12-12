-- Reisetagebuch (Ersatz für Journi): private Tagebücher mit Beiträgen und Fotos. Wer ein
-- Tagebuch sieht, steht in reise.mitglied; ohne Eintrag gibt es keinen Zugang. Fotos liegen in
-- Blob Storage unter `reise/<tagebuch>/<datei>/` (Original und verkleinerte WebP-Fassungen).
-- Beschreibung: docs/reisetagebuch.md.
CREATE SCHEMA reise;
GO

CREATE TABLE reise.tagebuch (
  id            int IDENTITY(1, 1) NOT NULL CONSTRAINT pk_reise_tagebuch PRIMARY KEY,
  version       rowversion         NOT NULL,
  titel         nvarchar(200)      NOT NULL CONSTRAINT ck_reise_tagebuch_titel CHECK (LEN(titel) > 0),
  beschreibung  nvarchar(2000)     NOT NULL CONSTRAINT df_reise_tagebuch_beschreibung DEFAULT N'',
  erstellt_von  nvarchar(254)      NOT NULL,
  erstellt_am   datetime2          NOT NULL CONSTRAINT df_reise_tagebuch_erstellt DEFAULT SYSUTCDATETIME()
);

-- Leitende mit Zugang: Besitzer:innen verwalten alles, Co-Autor:innen schreiben Beiträge,
-- Besucher:innen lesen. Jedes Tagebuch behält mindestens eine Besitzerin (im Code geprüft).
CREATE TABLE reise.mitglied (
  id                int IDENTITY(1, 1) NOT NULL CONSTRAINT pk_reise_mitglied PRIMARY KEY,
  tagebuch_id       int                NOT NULL CONSTRAINT fk_reise_mitglied_tagebuch REFERENCES reise.tagebuch (id),
  login             nvarchar(254)      NOT NULL,
  name              nvarchar(200)      NOT NULL,
  rolle             varchar(20)        NOT NULL
    CONSTRAINT ck_reise_mitglied_rolle CHECK (rolle IN ('besitzer', 'autor', 'besucher')),
  hinzugefuegt_von  nvarchar(254)      NOT NULL,
  hinzugefuegt_am   datetime2          NOT NULL CONSTRAINT df_reise_mitglied_am DEFAULT SYSUTCDATETIME(),
  CONSTRAINT uq_reise_mitglied UNIQUE (tagebuch_id, login)
);
CREATE INDEX ix_reise_mitglied_login ON reise.mitglied (login);

CREATE TABLE reise.beitrag (
  id            int IDENTITY(1, 1) NOT NULL CONSTRAINT pk_reise_beitrag PRIMARY KEY,
  version       rowversion         NOT NULL,
  tagebuch_id   int                NOT NULL CONSTRAINT fk_reise_beitrag_tagebuch REFERENCES reise.tagebuch (id),
  autor         nvarchar(254)      NOT NULL,
  autor_name    nvarchar(200)      NOT NULL,
  datum         char(10)           NOT NULL
    CONSTRAINT ck_reise_beitrag_datum CHECK (datum LIKE '[12][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  titel         nvarchar(200)      NOT NULL CONSTRAINT df_reise_beitrag_titel DEFAULT N'',
  text          nvarchar(max)      NOT NULL CONSTRAINT df_reise_beitrag_text DEFAULT N'',
  ort           nvarchar(200)      NOT NULL CONSTRAINT df_reise_beitrag_ort DEFAULT N'',
  lat           decimal(9, 6)      NULL CONSTRAINT ck_reise_beitrag_lat CHECK (lat BETWEEN -90 AND 90),
  lon           decimal(9, 6)      NULL CONSTRAINT ck_reise_beitrag_lon CHECK (lon BETWEEN -180 AND 180),
  erstellt_am   datetime2          NOT NULL CONSTRAINT df_reise_beitrag_erstellt DEFAULT SYSUTCDATETIME(),
  geaendert_am  datetime2          NOT NULL CONSTRAINT df_reise_beitrag_geaendert DEFAULT SYSUTCDATETIME(),
  CONSTRAINT ck_reise_beitrag_position CHECK ((lat IS NULL AND lon IS NULL) OR (lat IS NOT NULL AND lon IS NOT NULL))
);
CREATE INDEX ix_reise_beitrag_tagebuch ON reise.beitrag (tagebuch_id, datum);

-- Ein Foto ohne Beitrag ist hochgeladen, aber noch nicht veröffentlicht; nur wer es hochgeladen
-- hat, kann es einem Beitrag geben. Solche Fotos werden nach einem Tag gelöscht.
CREATE TABLE reise.foto (
  id               int IDENTITY(1, 1) NOT NULL CONSTRAINT pk_reise_foto PRIMARY KEY,
  tagebuch_id      int                NOT NULL CONSTRAINT fk_reise_foto_tagebuch REFERENCES reise.tagebuch (id),
  beitrag_id       int                NULL CONSTRAINT fk_reise_foto_beitrag REFERENCES reise.beitrag (id),
  -- Ordner der Dateien in Blob Storage, `reise/<tagebuch>/<datei>/`
  datei            varchar(40)        NOT NULL CONSTRAINT uq_reise_foto_datei UNIQUE,
  original_typ     varchar(10)        NOT NULL
    CONSTRAINT ck_reise_foto_typ CHECK (original_typ IN ('jpg', 'png', 'webp')),
  original_name    nvarchar(260)      NOT NULL CONSTRAINT df_reise_foto_name DEFAULT N'',
  bytes            int                NOT NULL,
  breite           int                NOT NULL,
  hoehe            int                NOT NULL,
  -- Aufnahmezeit aus der Kamera, Ortszeit ohne Zeitzone (`YYYY-MM-DDTHH:mm:ss`)
  aufgenommen_am   varchar(19)        NULL,
  lat              decimal(9, 6)      NULL CONSTRAINT ck_reise_foto_lat CHECK (lat BETWEEN -90 AND 90),
  lon              decimal(9, 6)      NULL CONSTRAINT ck_reise_foto_lon CHECK (lon BETWEEN -180 AND 180),
  position         int                NOT NULL CONSTRAINT df_reise_foto_position DEFAULT 0,
  hochgeladen_von  nvarchar(254)      NOT NULL,
  hochgeladen_am   datetime2          NOT NULL CONSTRAINT df_reise_foto_am DEFAULT SYSUTCDATETIME(),
  CONSTRAINT ck_reise_foto_position CHECK ((lat IS NULL AND lon IS NULL) OR (lat IS NOT NULL AND lon IS NOT NULL))
);
CREATE INDEX ix_reise_foto_beitrag ON reise.foto (beitrag_id, position);
CREATE INDEX ix_reise_foto_tagebuch ON reise.foto (tagebuch_id);

-- Wer einen Beitrag gesehen hat; nur Besitzer:innen und Co-Autor:innen sehen die Liste.
CREATE TABLE reise.gesehen (
  beitrag_id  int            NOT NULL CONSTRAINT fk_reise_gesehen_beitrag REFERENCES reise.beitrag (id),
  login       nvarchar(254)  NOT NULL,
  name        nvarchar(200)  NOT NULL,
  am          datetime2      NOT NULL CONSTRAINT df_reise_gesehen_am DEFAULT SYSUTCDATETIME(),
  CONSTRAINT pk_reise_gesehen PRIMARY KEY (beitrag_id, login)
);
