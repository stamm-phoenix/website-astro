-- Reisetagebuch: Beiträge „Unterwegs“ (docs/reisetagebuch.md, „Karte“). Ein Beitrag ist entweder
-- an einem Ort (`art = 'ort'`) oder eine Strecke zwischen dem Ort davor und dem Ort danach
-- (`art = 'unterwegs'`, mit Verkehrsmittel und gezogenen Zwischenpunkten `wegpunkte`, JSON
-- `[[lat, lon], …]`). `reihenfolge` ordnet die Beiträge eines Tages.
ALTER TABLE reise.beitrag ADD
  art          varchar(20)    NOT NULL CONSTRAINT df_reise_beitrag_art DEFAULT 'ort'
    CONSTRAINT ck_reise_beitrag_art CHECK (art IN ('ort', 'unterwegs')),
  -- Was der alte Code während des Deploys schreibt, steht wie bisher am Ende seines Tages
  reihenfolge  int            NOT NULL CONSTRAINT df_reise_beitrag_reihenfolge DEFAULT 1000000000,
  wegpunkte    nvarchar(2000) NULL
    CONSTRAINT ck_reise_beitrag_wegpunkte CHECK (wegpunkte IS NULL OR ISJSON(wegpunkte) = 1);
GO

DROP INDEX ix_reise_beitrag_tagebuch ON reise.beitrag;
CREATE INDEX ix_reise_beitrag_tagebuch ON reise.beitrag (tagebuch_id, datum, reihenfolge);
GO

-- Bisherige Reihenfolge: je Tag in der Reihenfolge des Schreibens, mit Lücken zum Einfügen
UPDATE b SET reihenfolge = r.nummer * 1024
FROM reise.beitrag b
JOIN (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY tagebuch_id, datum ORDER BY id) AS nummer
  FROM reise.beitrag
) r ON r.id = b.id;
GO

-- Die Anreise eines Beitrags wird ein eigener Beitrag „Unterwegs“ direkt davor, mit denselben
-- Autor:innen und Leser:innen. Der erste Beitrag eines Tagebuchs zeigte seine Anreise nicht.
-- Auch Beiträge ohne Position behalten so ihre Anreise; ihre Linie teilen sie dann mit dem
-- nächsten Beitrag „Unterwegs“ (das Formular weist darauf hin).
DECLARE @neu TABLE (neu_id int NOT NULL, alt_id int NOT NULL);

MERGE reise.beitrag AS ziel
USING (
  SELECT b.id, b.tagebuch_id, b.autor, b.autor_name, b.datum, b.verkehrsmittel, b.reihenfolge,
         b.erstellt_am
  FROM reise.beitrag b
  WHERE b.art = 'ort'
    AND b.verkehrsmittel IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM reise.beitrag v
      WHERE v.tagebuch_id = b.tagebuch_id
        AND (v.datum < b.datum OR (v.datum = b.datum AND v.id < b.id))
    )
) AS quelle
ON 1 = 0
WHEN NOT MATCHED THEN
  INSERT (tagebuch_id, autor, autor_name, datum, art, verkehrsmittel, reihenfolge, erstellt_am)
  VALUES (quelle.tagebuch_id, quelle.autor, quelle.autor_name, quelle.datum, 'unterwegs',
          quelle.verkehrsmittel, quelle.reihenfolge - 512, quelle.erstellt_am)
OUTPUT inserted.id, quelle.id INTO @neu (neu_id, alt_id);

INSERT INTO reise.beitrag_autor (beitrag_id, login, name, seit)
SELECT n.neu_id, a.login, a.name, a.seit
FROM @neu n JOIN reise.beitrag_autor a ON a.beitrag_id = n.alt_id;

INSERT INTO reise.gesehen (beitrag_id, login, name, am)
SELECT n.neu_id, g.login, g.name, g.am
FROM @neu n JOIN reise.gesehen g ON g.beitrag_id = n.alt_id;

UPDATE reise.beitrag SET verkehrsmittel = NULL WHERE art = 'ort';
