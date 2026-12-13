-- Reisetagebuch: Kategorie des Ortes (Symbol des Pins), Verkehrsmittel der Strecke vom Ort davor
-- (ohne Verkehrsmittel keine Linie) und Land des Ortes als ISO-Code (docs/reisetagebuch.md, „Karte“).
ALTER TABLE reise.beitrag ADD
  kategorie       varchar(20) NULL
    CONSTRAINT ck_reise_beitrag_kategorie CHECK (kategorie IN (
      'zeltplatz', 'huette', 'sehenswert', 'unterkunft', 'essen', 'kaffee', 'natur', 'aktivitaet',
      'kultur', 'architektur', 'unterhaltung', 'nachtleben', 'einkaufen', 'transport', 'entspannen',
      'anderes')),
  verkehrsmittel  varchar(20) NULL
    CONSTRAINT ck_reise_beitrag_verkehrsmittel CHECK (verkehrsmittel IN (
      'flugzeug', 'zug', 'bus', 'auto', 'schiff', 'fahrrad', 'zu_fuss', 'anderes')),
  land            char(2)     NULL
    CONSTRAINT ck_reise_beitrag_land CHECK (land LIKE '[A-Z][A-Z]');
