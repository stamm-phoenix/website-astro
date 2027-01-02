/** A module supplies only the information the signed-in person should see. */
export interface Section {
  reload?: Load;
  title?: string;
  description?: string;
  rows: Row[];
  actions?: Action[];
  empty?: string;
}

export interface Row {
  title: string;
  subtitle?: string;
  imageUrl?: string;
  imagePath?: string;
  detail?: string;
  /** Value relative to the largest monthly average (0 to 1). */
  bar?: number;
  /** A local detail page, optionally loading more data on entry. */
  open?: Load;
  actions?: Action[];
}

export type Load = () => Promise<Section>;

export interface Field {
  key: string;
  label: string;
  initial?: string;
  placeholder?: string;
  required?: boolean;
  multiline?: boolean;
  choices?: { label: string; value: string }[];
}

export interface Action {
  label: string;
  /** Only for actions that open a picker or preview without saving changes. */
  direct?: boolean;
  /** Show the decision before a write. */
  confirm?: string;
  fields?: Field[];
  /** A write returns a short message. Read-only actions can instead return a detail page. */
  run: (values: Record<string, string>) => Promise<string | Section>;
}

/** Keys are module slugs without the /leitendenbereich/ prefix. */
export type Modules = Record<string, Load>;
