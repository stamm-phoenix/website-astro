-- Reisetagebuch: alle Autor:innen eines Beitrags (docs/reisetagebuch.md). Wer einen Beitrag
-- schreibt oder einen fremden Beitrag ändert, steht hier; reise.beitrag.autor bleibt die Person,
-- die ihn angelegt hat.
CREATE TABLE reise.beitrag_autor (
  -- CASCADE: code from before this table deletes posts without knowing it (deploy window)
  beitrag_id  int            NOT NULL CONSTRAINT fk_reise_beitrag_autor_beitrag REFERENCES reise.beitrag (id) ON DELETE CASCADE,
  login       nvarchar(254)  NOT NULL,
  name        nvarchar(200)  NOT NULL,
  seit        datetime2      NOT NULL CONSTRAINT df_reise_beitrag_autor_seit DEFAULT SYSUTCDATETIME(),
  CONSTRAINT pk_reise_beitrag_autor PRIMARY KEY (beitrag_id, login)
);
CREATE INDEX ix_reise_beitrag_autor_login ON reise.beitrag_autor (login);
GO

INSERT INTO reise.beitrag_autor (beitrag_id, login, name, seit)
SELECT id, autor, autor_name, erstellt_am FROM reise.beitrag;
