import type { Content } from 'pdfmake/interfaces';
import { BRAND, GREY, RED } from './protokoll-editor-pdf-punkte';

/**
 * Page frame of the PDF of minutes written in the editor (`protokoll-editor-pdf.ts`): sizes,
 * the footer of the first page, the reduced footer and header of the following pages.
 */

export const TEXT = '#1e1e1e';

const MM = 72 / 25.4;
export const mm = (value: number): number => value * MM;
export const MARGIN = mm(18);
const PAGE_WIDTH = mm(210);
export const PAGE_HEIGHT = mm(297);
/** Room for the full footer of the first page and the reduced one of the following pages. */
export const FULL_BOTTOM = mm(40);
export const REDUCED_BOTTOM = mm(18);

const FOOTER_TEXT =
  'Die Deutsche Pfadfinderschaft Sankt Georg (DPSG) ist als anerkannter Träger freier Jugendhilfe Mitglied im Bayerischen Jugendring (BJR) und als Verband katholischer Pfadfinderinnen und Pfadfinder Mitglied im Bund der Deutschen Katholischen Jugend (BDKJ) und der Internationalen Katholischen Konferenz des Pfadfindertums (IKKP). Die DPSG ist Mitglied im Ring deutscher Pfadfinderverbände (RdP) und von der World Organisation of the Scout Movement (WOSM) als Mitgliedsverband der Weltpfadfinderbewegung offiziell anerkannt.';

export function line(width: number): Content {
  return {
    canvas: [
      {
        type: 'line',
        x1: 0,
        y1: 0,
        x2: PAGE_WIDTH - 2 * MARGIN,
        y2: 0,
        lineWidth: width,
        lineColor: RED,
      },
    ],
  };
}

/** Footer of the first page: the DPSG's line, the Stammesnummer, the legal text and logo. */
export function fullFooter(currentPage: number, pageCount: number): Content {
  return {
    margin: [MARGIN, mm(2), MARGIN, 0],
    stack: [
      line(1.2),
      {
        columns: [
          {
            width: '*',
            stack: [
              { text: 'Deutsche Pfadfinderschaft Sankt Georg', bold: true, fontSize: 7.5 },
              { text: '13/19/12 Stamm Phoenix Feldkirchen-Westerham', fontSize: 7.5 },
              {
                text: FOOTER_TEXT,
                fontSize: 5.8,
                lineHeight: 1.1,
                color: GREY,
                margin: [0, 3, 0, 0],
              },
            ],
          },
          { image: 'dpsg', width: mm(34), margin: [mm(6), 0, 0, 0] },
        ],
        margin: [0, mm(2.5), 0, 0],
      },
      {
        text: `Seite ${currentPage} von ${pageCount}`,
        fontSize: 7.5,
        color: GREY,
        alignment: 'right',
        margin: [0, mm(1.5), 0, 0],
      },
    ],
  };
}

/** Footer of the following pages: one line with the Stamm and the page number. */
export function reducedFooter(currentPage: number, pageCount: number): Content {
  return {
    margin: [MARGIN, mm(4), MARGIN, 0],
    stack: [
      line(0.6),
      {
        columns: [
          {
            width: '*',
            text: 'DPSG · 13/19/12 Stamm Phoenix Feldkirchen-Westerham',
          },
          { width: 'auto', text: `Seite ${currentPage} von ${pageCount}` },
        ],
        fontSize: 7.5,
        color: GREY,
        margin: [0, mm(1.5), 0, 0],
      },
    ],
  };
}

/** Header of the following pages: small logo, Stamm and which minutes these are. */
export function reducedHeader(heading: string): Content {
  return {
    columns: [
      { image: 'logo', width: mm(7), height: mm(9) },
      {
        width: '*',
        text: [
          { text: 'DPSG Stamm Phoenix', bold: true, color: BRAND },
          { text: ` · Protokoll ${heading}`, color: GREY },
        ],
        margin: [mm(2), mm(2.5), 0, 0],
      },
    ],
    fontSize: 8.5,
    margin: [MARGIN, mm(8), MARGIN, 0],
  };
}
