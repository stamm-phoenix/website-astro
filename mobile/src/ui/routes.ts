export interface FeatureTarget {
  title: string;
  /** Pfad aus dem Katalog, etwa /leitendenbereich/aufgaben. */
  path: string;
}

// Die Navigation erwartet Typen mit impliziter Indexsignatur.
export type QuickTab = `Quick:${string}`;

export type TabRoutes = Record<QuickTab, undefined> & {
  StartTab: undefined;
  ModulesTab: undefined;
};

/** Vor der Anmeldung, nur auf Android. */
export type LoginRoutes = Pick<StackRoutes, 'Root' | 'Appearance'>;

/** Jeder Tab hat seinen eigenen Stapel und behält beim Wechsel den geöffneten Bereich. */
export type StackRoutes = {
  Root: undefined;
  Feature: FeatureTarget;
  Favorites: undefined;
  /** Gestaltung, nur auf Android erreichbar. */
  Appearance: undefined;
};
