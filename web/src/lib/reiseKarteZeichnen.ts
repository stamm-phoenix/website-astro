import type * as Leaflet from 'leaflet';
import { tagText, type KartenPunkt } from './reisetagebuch';
import {
  gleicheStrecke,
  grosskreis,
  reiseKategorie,
  reiseVerkehrsmittel,
  type ReiseStrecke,
  type ReiseStreckenVerlauf,
} from '../../../api/lib/reisetagebuch-karte';

/** Draws the pins and legs of a diary on a Leaflet map (`ReiseKarte.svelte`). */

const LINIE = '#003056';

/** The course of a leg: routed along roads, an arc for flights, else straight. */
export function streckenLinie(
  strecke: ReiseStrecke,
  verlaeufe: readonly ReiseStreckenVerlauf[]
): [number, number][] {
  const art = reiseVerkehrsmittel(strecke.verkehrsmittel)?.art;
  if (art === 'flug') return grosskreis(strecke.von, strecke.nach);
  const verlauf = verlaeufe.find((v) => v.beitragId === strecke.beitragId);
  if (verlauf && gleicheStrecke(verlauf, strecke)) return verlauf.punkte;
  return [
    [strecke.von.lat, strecke.von.lon],
    [strecke.nach.lat, strecke.nach.lon],
  ];
}

/** Text of a tooltip as an element, so titles of posts are never read as HTML. */
function tooltip(text: string): HTMLElement {
  const element = document.createElement('span');
  element.textContent = text;
  return element;
}

function symbol(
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
  strecken: readonly ReiseStrecke[],
  verlaeufe: readonly ReiseStreckenVerlauf[],
  onpunkt: (beitragId: number) => void
): Zeichnung {
  const ebene = L.layerGroup().addTo(map);
  const grenzen: Leaflet.LatLng[] = [];
  for (const strecke of strecken) {
    const info = reiseVerkehrsmittel(strecke.verkehrsmittel);
    if (!info) continue;
    const linie = streckenLinie(strecke, verlaeufe).map(([lat, lon]) => L.latLng(lat, lon));
    grenzen.push(...linie);
    L.polyline(linie, {
      color: LINIE,
      weight: 4,
      opacity: 0.75,
      ...(info.art === 'flug' ? { dashArray: '2 8', lineCap: 'round' as const } : {}),
    })
      .bindTooltip(tooltip(info.text), { sticky: true })
      .addTo(ebene);
    const mitte = linie[Math.floor(linie.length / 2)];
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
