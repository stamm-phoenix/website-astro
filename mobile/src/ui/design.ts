import type { FontWeight } from 'nitro-ui-renderer';
import { useAppearance } from './appearance';
import type { DesignStyle } from './style';
import type { Theme } from './theme';

export type CopyKind = 'title' | 'heading' | 'section' | 'strong' | 'body' | 'meta';

interface CopyStyle {
  fontSize: number;
  fontWeight: FontWeight;
  color: keyof Theme;
}

/** Maße und Schrift einer Gestaltung. Die Farben stehen in theme.ts. */
export interface Design {
  style: DesignStyle;
  copy: Record<CopyKind, CopyStyle>;
  /** Abstand des Inhalts zum Bildschirmrand. */
  gutter: number;
  /** Freie Fläche über dem Seitentitel, damit Bedienelemente in Daumennähe rücken. */
  headerSpace: number;
  sectionGap: number;
  sectionLabelGap: number;
  cardRadius: number;
  /** Material trennt Einträge durch eine Lücke, iOS und One UI durch eine Linie. */
  rowSeparator: 'line' | 'gap';
  rowMinHeight: number;
  rowInset: number;
  fieldRadius: number;
  fieldMinHeight: number;
  /** Für kleinere Eingabefelder in Formularen. */
  inputRadius: number;
  heroRadius: number;
  heroMinHeight: number;
  buttonRadius: number;
  buttonFontSize: number;
  buttonFontWeight: FontWeight;
}

const designs: Record<DesignStyle, Design> = {
  ios: {
    style: 'ios',
    copy: {
      title: { fontSize: 34, fontWeight: 'bold', color: 'text' },
      heading: { fontSize: 20, fontWeight: 'semibold', color: 'text' },
      section: { fontSize: 20, fontWeight: 'semibold', color: 'text' },
      strong: { fontSize: 17, fontWeight: 'medium', color: 'text' },
      body: { fontSize: 17, fontWeight: 'regular', color: 'text' },
      meta: { fontSize: 15, fontWeight: 'regular', color: 'muted' },
    },
    gutter: 16,
    headerSpace: 0,
    sectionGap: 28,
    sectionLabelGap: 12,
    cardRadius: 26,
    rowSeparator: 'line',
    rowMinHeight: 64,
    rowInset: 20,
    fieldRadius: 24,
    fieldMinHeight: 48,
    inputRadius: 16,
    heroRadius: 36,
    heroMinHeight: 0,
    buttonRadius: 24,
    buttonFontSize: 17,
    buttonFontWeight: 'semibold',
  },
  material: {
    style: 'material',
    copy: {
      title: { fontSize: 32, fontWeight: 'regular', color: 'text' },
      heading: { fontSize: 22, fontWeight: 'regular', color: 'text' },
      section: { fontSize: 15, fontWeight: 'medium', color: 'tint' },
      strong: { fontSize: 16, fontWeight: 'medium', color: 'text' },
      body: { fontSize: 16, fontWeight: 'regular', color: 'text' },
      meta: { fontSize: 14, fontWeight: 'regular', color: 'muted' },
    },
    gutter: 16,
    headerSpace: 0,
    sectionGap: 24,
    sectionLabelGap: 8,
    cardRadius: 20,
    rowSeparator: 'gap',
    rowMinHeight: 72,
    rowInset: 16,
    fieldRadius: 28,
    fieldMinHeight: 56,
    inputRadius: 12,
    heroRadius: 28,
    heroMinHeight: 0,
    buttonRadius: 24,
    buttonFontSize: 15,
    buttonFontWeight: 'medium',
  },
  'one-ui': {
    style: 'one-ui',
    copy: {
      title: { fontSize: 36, fontWeight: 'regular', color: 'text' },
      heading: { fontSize: 20, fontWeight: 'semibold', color: 'text' },
      section: { fontSize: 15, fontWeight: 'semibold', color: 'muted' },
      strong: { fontSize: 18, fontWeight: 'regular', color: 'text' },
      body: { fontSize: 17, fontWeight: 'regular', color: 'text' },
      meta: { fontSize: 14, fontWeight: 'regular', color: 'muted' },
    },
    gutter: 10,
    headerSpace: 72,
    sectionGap: 20,
    sectionLabelGap: 8,
    cardRadius: 28,
    rowSeparator: 'line',
    rowMinHeight: 68,
    rowInset: 24,
    fieldRadius: 26,
    fieldMinHeight: 52,
    inputRadius: 20,
    heroRadius: 28,
    heroMinHeight: 280,
    buttonRadius: 26,
    buttonFontSize: 17,
    buttonFontWeight: 'semibold',
  },
};

export function useDesign(): Design {
  return designs[useAppearance().style];
}
