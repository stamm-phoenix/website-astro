export interface FeatureTarget {
  title: string;
  /** Pfad aus dem Katalog, etwa /leitendenbereich/aufgaben. */
  path: string;
}

// Die Navigation erwartet Typen mit impliziter Indexsignatur.
export type TabRoutes = {
  StartTab: undefined;
  ModulesTab: undefined;
};

/** Jeder Tab hat seinen eigenen Stapel und behält beim Wechsel den geöffneten Bereich. */
export type StackRoutes = {
  Root: undefined;
  Feature: FeatureTarget;
};
