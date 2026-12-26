-- Das Modul „E-Mail“ speichert Zuständigkeit, Stand und Gelesen seit der Umstellung in Exchange
-- (docs/postfaecher.md). Die Tabellen aus 0080 bis 0082 werden nicht mehr gelesen oder geschrieben
-- und mit ihrem Inhalt gelöscht.

DROP TABLE postfach.zustaendigkeit;
DROP TABLE postfach.erledigung;
DROP TABLE postfach.gelesen;
DROP TABLE postfach.leser;
GO

DROP SCHEMA postfach;
