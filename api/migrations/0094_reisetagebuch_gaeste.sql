-- Reisetagebuch: Gäste ohne Konto (docs/reisetagebuch.md). Wer den geheimen Link eines
-- Tagebuchs hat, fragt mit Name und E-Mail an; nach der Freigabe (oder sofort, wenn das Tagebuch
-- Anfragen automatisch freigibt) kommt ein persönlicher Link per Mail.
ALTER TABLE reise.tagebuch ADD
  -- Geheimer Teil des Einladungslinks (32 Zufallsbytes, base64url); NULL: kein Link
  gast_link           varchar(43) COLLATE Latin1_General_100_BIN2 NULL,
  gast_auto_freigabe  bit NOT NULL CONSTRAINT df_reise_tagebuch_auto_freigabe DEFAULT 0;
GO

CREATE UNIQUE INDEX uq_reise_tagebuch_gast_link ON reise.tagebuch (gast_link)
  WHERE gast_link IS NOT NULL;

-- Eine Anfrage oder ein freigegebener Gast. Ablehnen und Entfernen löschen die Zeile.
CREATE TABLE reise.gast (
  id               int IDENTITY(1, 1) NOT NULL CONSTRAINT pk_reise_gast PRIMARY KEY,
  tagebuch_id      int                NOT NULL CONSTRAINT fk_reise_gast_tagebuch REFERENCES reise.tagebuch (id),
  name             nvarchar(200)      NOT NULL,
  email            nvarchar(254)      NOT NULL,
  -- Persönlicher Link (`/reisetagebuch#t=<token>`), nur im Fragment der URL
  token            varchar(43)        COLLATE Latin1_General_100_BIN2 NOT NULL
    CONSTRAINT uq_reise_gast_token UNIQUE,
  -- Schlüssel in den Adressen der Fotos und Kartenkacheln; erlaubt nur das Ansehen
  bild_token       varchar(43)        COLLATE Latin1_General_100_BIN2 NOT NULL
    CONSTRAINT uq_reise_gast_bild_token UNIQUE,
  status           varchar(20)        NOT NULL
    CONSTRAINT ck_reise_gast_status CHECK (status IN ('angefragt', 'freigegeben')),
  angefragt_am     datetime2          NOT NULL CONSTRAINT df_reise_gast_angefragt DEFAULT SYSUTCDATETIME(),
  freigegeben_von  nvarchar(254)      NULL,
  freigegeben_am   datetime2          NULL,
  zuletzt_da       datetime2          NULL,
  -- Letzter Versand des persönlichen Links auf eine erneute Anfrage; begrenzt Wiederholungen
  link_gesendet_am datetime2          NULL,
  CONSTRAINT uq_reise_gast_email UNIQUE (tagebuch_id, email)
);
