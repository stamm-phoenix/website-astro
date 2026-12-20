import type * as Leaflet from 'leaflet';
import type { CircleMarker, LayerGroup, Map as LeafletMap, Marker, Polyline } from 'leaflet';
import '../styles/dispoKarte.css';
import { legTooltip, markerElements, routePoints, stopTooltip } from './dispoKarteDom';
import { TILE_STYLE_CHANGE, createMap } from './leafletMap';
import type { TileStyle } from './leafletMap';
import type { NikolausAreaConfig } from './nikolausConfig';
import type { DispoMapLeg, DispoMapTeam } from './nikolausDispoMap';
import { spreadOffsets } from './nikolausMarkerSpread';

/** A drive pointed at on the map; its two ends stand out on the map and in the panel. */
export interface PointedLeg {
  team: string;
  fromId: string | null;
  toId: string | null;
}

/** What the person does on the map; the page keeps the state. */
export interface KarteCallbacks {
  /** A marker was tapped. */
  onselect: (id: string) => void;
  /** The map itself was tapped. */
  onclear: () => void;
  /** A drive was pointed at, or none any more. */
  onpointleg: (leg: PointedLeg | null) => void;
}

/**
 * The Leaflet map of the Dispo (`DispoMapView.svelte`): routes, numbered markers and the starting
 * point. It draws what the page hands over and reports what the person does; nothing in here is
 * reactive, so the page restyles it with `applyStyles` when its own state changes.
 */
export class DispoKarte {
  map: LeafletMap | null = null;
  /** Set once the person moves or zooms the map; late courses must not move it then. */
  moved = false;
  private layers: LayerGroup | null = null;
  /** Markers of the visits by booking ID; drawn anew with the map. */
  private markers: Record<string, { marker: Marker; element: HTMLElement; team: string }> = {};
  private lines: { team: string; line: Polyline; leg: DispoMapLeg }[] = [];
  private baseMarker: CircleMarker | null = null;
  /** Teams the map was last fitted to; the view only jumps when they change. */
  private fittedTo: string | null = null;
  /** Road courses the map was last fitted to; they arrive after the first drawing. */
  private fittedRoads: string | null = null;

  constructor(
    private readonly style: () => TileStyle | null,
    private readonly callbacks: KarteCallbacks
  ) {}

  /** Whether a marker for the visit is drawn. */
  has(id: string): boolean {
    return id in this.markers;
  }

  /** Tells the tiles to ask for their style again. */
  restyleTiles(): void {
    this.map?.fire(TILE_STYLE_CHANGE);
  }

  invalidateSize(): void {
    this.map?.invalidateSize();
  }

  destroy(): void {
    this.map?.remove();
    this.map = null;
    this.layers = null;
  }

  render(
    L: typeof Leaflet,
    element: HTMLDivElement,
    current: DispoMapTeam[],
    base: NikolausAreaConfig['base']
  ): void {
    if (!this.map) {
      this.map = createMap(L, element, { main: true, style: this.style });
      this.layers = L.layerGroup().addTo(this.map);
      this.map.on('dragstart', () => (this.moved = true));
      for (const type of ['wheel', 'dblclick'] as const) {
        element.addEventListener(type, () => (this.moved = true), { passive: true });
      }
      element.addEventListener('click', (event) => {
        if (event.target instanceof Element && event.target.closest('.leaflet-control-zoom')) {
          this.moved = true;
        }
      });
      this.map.on('click', () => this.callbacks.onclear());
    }
    const map = this.map;
    const group = this.layers ?? L.layerGroup().addTo(map);
    this.layers = group;
    group.clearLayers();
    this.markers = {};
    this.lines = [];

    const home = L.latLng(base.lat, base.lon);
    const bounds = L.latLngBounds([home]);

    // Visits at the same place are fanned out so each one stays tappable
    const spread = spreadOffsets(
      current.flatMap((team) =>
        team.stops.map((stop) => ({ id: stop.id, position: stop.position }))
      )
    );

    for (const team of current) {
      for (const leg of team.legs) {
        const visible = L.polyline(leg.points, {
          color: team.color,
          weight: 4,
          opacity: 0.85,
          interactive: false,
        }).addTo(group);
        this.lines.push({ team: team.name, line: visible, leg });
        // A wider invisible line makes the drive easy to point at
        const point = (): void => {
          this.callbacks.onpointleg({ team: team.name, fromId: leg.fromId, toId: leg.toId });
        };
        L.polyline(leg.points, { color: team.color, weight: 18, opacity: 0 })
          .bindTooltip(legTooltip(team, leg), { sticky: true })
          .on('mouseover', point)
          .on('mouseout', () => this.callbacks.onpointleg(null))
          .on('click', (event) => {
            // A tap on a phone: the drive stays pointed at until the next tap on the map
            L.DomEvent.stopPropagation(event);
            point();
          })
          .addTo(group);
      }
      for (const stop of team.stops) {
        // The number stays small; the area around it takes a tap of at least 44px
        const { target, icon } = markerElements(stop, team.color);
        const spot = spread.get(stop.id);
        const marker = L.marker(spot?.position ?? stop.position, {
          icon: L.divIcon({
            className: '',
            html: target,
            iconSize: [44, 44],
            iconAnchor: [22 - (spot?.offset[0] ?? 0), 22 - (spot?.offset[1] ?? 0)],
          }),
          title: `${stop.number}. Familie ${stop.booking.familyName}`,
          alt: `Team ${team.name}, ${stop.number}. Besuch, Familie ${stop.booking.familyName}`,
          riseOnHover: true,
        })
          .bindTooltip(stopTooltip(stop), { direction: 'top', offset: [0, -14] })
          .on('click', (event) => {
            L.DomEvent.stopPropagation(event);
            this.callbacks.onselect(stop.id);
          })
          .addTo(group);
        this.markers[stop.id] = { marker, element: icon, team: team.name };
      }
      for (const point of routePoints(team)) bounds.extend(point);
    }

    this.baseMarker = L.circleMarker(home, {
      radius: 9,
      color: '#ffffff',
      fillColor: '#003056',
      fillOpacity: 1,
      weight: 3,
    })
      .bindTooltip(base.name)
      .addTo(group);

    map.invalidateSize();
    const key = current.map((team) => team.name).join(',');
    const roads = current.map((team) => `${team.name}:${team.kmAlongRoads}`).join(',');
    if (key !== this.fittedTo || (roads !== this.fittedRoads && !this.moved)) {
      this.fittedTo = key;
      this.fittedRoads = roads;
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 15 });
    }
  }

  /** Fades, highlights and enlarges what the page has chosen or is pointing at. */
  applyStyles(
    highlight: string | null,
    selectedId: string | null,
    leg: PointedLeg | null
  ): void {
    const focusTeam = leg?.team ?? highlight;
    for (const { team, line, leg: drawn } of this.lines) {
      const pointed =
        leg !== null && team === leg.team && drawn.fromId === leg.fromId && drawn.toId === leg.toId;
      const faded = focusTeam !== null && team !== focusTeam;
      line.setStyle(
        pointed ? { weight: 8, opacity: 1 } : { weight: 4, opacity: faded ? 0.2 : 0.85 }
      );
    }
    const ends = leg ? [leg.fromId, leg.toId] : [];
    for (const [id, { marker, element, team }] of Object.entries(this.markers)) {
      const end = ends.includes(id);
      element.classList.toggle('is-faded', focusTeam !== null && team !== focusTeam);
      element.classList.toggle('is-selected', id === selectedId);
      element.classList.toggle('is-leg-end', end);
      marker.setZIndexOffset(id === selectedId || end ? 1000 : 0);
    }
    this.baseMarker?.setRadius(leg && (leg.fromId === null || leg.toId === null) ? 13 : 9);
  }

  /** Shows the tooltip of a visit and, with `move`, flies the map to it. */
  show(id: string, move: boolean): void {
    this.moved = true;
    const entry = this.markers[id];
    const map = this.map;
    if (!entry || !map) return;
    if (move) map.flyTo(entry.marker.getLatLng(), Math.max(map.getZoom(), 15), { duration: 0.5 });
    entry.marker.openTooltip();
  }

  /** Shows the visit pointed at in the panel on the map; the one chosen keeps its tooltip. */
  pointAt(id: string | null, selectedId: string | null): void {
    for (const [stopId, { marker, element }] of Object.entries(this.markers)) {
      element.classList.toggle('is-pointed', stopId === id);
      if (stopId === id) marker.openTooltip();
      else if (stopId !== selectedId) marker.closeTooltip();
    }
  }

  /** Flies to the routes of the teams. */
  fit(
    L: typeof Leaflet,
    teams: DispoMapTeam[],
    base: NikolausAreaConfig['base']
  ): void {
    if (!this.map) return;
    this.moved = true;
    const points = teams.flatMap((team) => routePoints(team));
    const bounds = L.latLngBounds([[base.lat, base.lon], ...points]);
    this.map.flyToBounds(bounds, { padding: [32, 32], maxZoom: 15, duration: 0.5 });
  }
}
