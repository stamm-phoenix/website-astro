import type * as Leaflet from 'leaflet';
import { tagText, type KartenPunkt } from './reisetagebuch';
import {
  gleicheStrecke,
  grosskreis,
  reiseKategorie,
  reiseVerkehrsmittel,
  streckenEckpunkte,
  type ReiseStrecke,
  type ReiseStreckenVerlauf,
} from '../../../api/lib/reisetagebuch-karte';

/** Draws the pins and legs of a diary on a Leaflet map (`ReiseKarte.svelte`). */

const LINIE = '#003056';

/**
 * The course of a leg through the points it was pulled to: routed along roads, arcs for flights,
 * else straight from point to point.
 */
export function streckenLinie(
  strecke: ReiseStrecke,
  verlaeufe: readonly ReiseStreckenVerlauf[]
): [number, number][] {
  const art = reiseVerkehrsmittel(strecke.verkehrsmittel)?.art;
  const eckpunkte = streckenEckpunkte(strecke);
  if (art === 'flug') {
    return eckpunkte.slice(1).flatMap((p, i) => grosskreis(eckpunkte[i], p).slice(i === 0 ? 0 : 1));
  }
  const verlauf = verlaeufe.find((v) => v.beitragId === strecke.beitragId);
  if (verlauf && gleicheStrecke(verlauf, strecke)) return verlauf.punkte;
  return eckpunkte.map((p) => [p.lat, p.lon]);
}

const RAD = Math.PI / 180;
/** Latitude to the y of Web Mercator, in which Leaflet draws a straight segment. */
const mercatorY = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / RAD;
const breiteAusY = (y: number): number => (2 * Math.atan(Math.exp(y * RAD)) - Math.PI / 2) / RAD;

/**
 * The point halfway along a line as the map draws it, for the symbol of a leg. A straight leg has
 * only its two ends, so the middle is interpolated instead of taking a point of the line; this
 * happens in Web Mercator, so the symbol sits on the drawn line also on long legs.
 */
export function linienMitte(punkte: readonly [number, number][]): [number, number] {
  const projiziert = punkte.map(([lat, lon]) => [mercatorY(lat), lon] as const);
  const teile = projiziert
    .slice(1)
    .map((p, i) => Math.hypot(p[0] - projiziert[i][0], p[1] - projiziert[i][1]));
  let rest = teile.reduce((summe, t) => summe + t, 0) / 2;
  for (const [i, teil] of teile.entries()) {
    if (rest <= teil && teil > 0) {
      const f = rest / teil;
      const [a, b] = [projiziert[i], projiziert[i + 1]];
      return [breiteAusY(a[0] + (b[0] - a[0]) * f), a[1] + (b[1] - a[1]) * f];
    }
    rest -= teil;
  }
  return punkte[0];
}

/** Text of a tooltip as an element, so titles of posts are never read as HTML. */
function tooltip(text: string): HTMLElement {
  const element = document.createElement('span');
  element.textContent = text;
  return element;
}

export function symbol(
  L: typeof Leaflet,
  klasse: string,
  icon: string,
  groesse: [number, number],
  anker: [number, number]
) {
  const html = document.createElement('span');
  html.className = klasse;
  const inhalt = document.createElement('span');
  inhalt.textContent = icon;
  html.append(inhalt);
  return L.divIcon({ html, className: '', iconSize: groesse, iconAnchor: anker });
}

export interface Zeichnung {
  ebene: Leaflet.LayerGroup;
  /** All points of pins and lines, to fit the view. */
  grenzen: Leaflet.LatLng[];
}

export function zeichneReise(
  L: typeof Leaflet,
  map: Leaflet.Map,
  punkte: readonly KartenPunkt[],
  strecken: readonly (ReiseStrecke & { titel?: string })[],
  verlaeufe: readonly ReiseStreckenVerlauf[],
  onpunkt: (beitragId: number) => void
): Zeichnung {
  // Tapping a pin or a line leads to its post
  const ebene = L.layerGroup().addTo(map);
  const grenzen: Leaflet.LatLng[] = [];
  for (const strecke of strecken) {
    const info = reiseVerkehrsmittel(strecke.verkehrsmittel);
    if (!info) continue;
    const verlauf = streckenLinie(strecke, verlaeufe);
    const linie = verlauf.map(([lat, lon]) => L.latLng(lat, lon));
    grenzen.push(...linie);
    L.polyline(linie, {
      color: LINIE,
      weight: 4,
      opacity: 0.75,
      ...(info.art === 'flug' ? { dashArray: '2 8', lineCap: 'round' as const } : {}),
    })
      .bindTooltip(tooltip(strecke.titel ? `${info.text} · ${strecke.titel}` : info.text), {
        sticky: true,
      })
      .on('click', () => onpunkt(strecke.beitragId))
      .addTo(ebene);
    const mitte = linienMitte(verlauf);
    L.marker(mitte, {
      icon: symbol(L, 'reise-strecke', info.icon, [28, 28], [14, 14]),
      keyboard: false,
      interactive: false,
    }).addTo(ebene);
  }
  for (const punkt of punkte) {
    const kategorie = reiseKategorie(punkt.kategorie);
    const text = [kategorie?.name, punkt.titel, tagText(punkt.datum)].filter(Boolean).join(' · ');
    grenzen.push(L.latLng(punkt.lat, punkt.lon));
    L.marker([punkt.lat, punkt.lon], {
      icon: symbol(L, 'reise-pin', kategorie?.icon ?? '', [36, 44], [18, 42]),
      title: text,
      alt: text,
      riseOnHover: true,
    })
      .bindTooltip(tooltip(text), { offset: [0, -36], direction: 'top' })
      .on('click', () => onpunkt(punkt.beitragId))
      .addTo(ebene);
  }
  return { ebene, grenzen };
}
