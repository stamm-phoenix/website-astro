<script lang="ts" module>
  import type { TileStyle } from '../../lib/leafletMap';

  /** Tiles chosen for the large map; kept while switching between list and map. */
  let chosenStyle = $state<TileStyle | null>(null);
</script>

<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import DispoMapSteuerung from './DispoMapSteuerung.svelte';
  import DispoMapTeamAuswahl from './DispoMapTeamAuswahl.svelte';
  import DispoMapAuswahl from './DispoMapAuswahl.svelte';
  import DispoMapTeamListe from './DispoMapTeamListe.svelte';
  import { DispoKarte } from '../../lib/dispoKarte';
  import type { PointedLeg } from '../../lib/dispoKarte';
  import { loadLeaflet, themeStyle } from '../../lib/leafletMap';
  import type { DispoMapTeam } from '../../lib/nikolausDispoMap';
  import type { NikolausAreaConfig } from '../../lib/nikolausConfig';

  interface Props {
    teams: DispoMapTeam[];
    /** All teams of the day, for moving a visit, with their names. */
    options: { name: string; color: string; label?: string }[];
    base: NikolausAreaConfig['base'];
    /** Visit to show first, e.g. when coming from the list. */
    focus?: string | null;
    onteam: (id: string, team: string) => void;
    onpin: (id: string, team: string) => void;
    /** The day is locked: no team choice or pin. */
    locked?: boolean;
    /** Teams a family must not go to because of the tags. */
    blocked?: (id: string) => string[];
    /** Switches to the list and shows the visit there. */
    onlist: (id: string) => void;
  }
  let {
    teams,
    options,
    base,
    focus = null,
    onteam,
    onpin,
    locked = false,
    blocked,
    onlist,
  }: Props = $props();

  /** Teams shown on the map; all of them at the start. */
  let hidden = $state<string[]>([]);
  let selectedId = $state<string | null>(null);
  /** Team pointed at in the legend or the list; the other routes fade. */
  let highlight = $state<string | null>(null);
  /** Drive pointed at on the map; its two ends stand out on the map and in the panel. */
  let pointedLeg = $state<PointedLeg | null>(null);
  const legEnds = $derived(
    pointedLeg ? [pointedLeg.fromId, pointedLeg.toId].filter((id) => id !== null) : []
  );
  let large = $state(false);

  const shown = $derived(teams.filter((team) => !hidden.includes(team.name)));
  const allStops = $derived(teams.flatMap((team) => team.stops));
  const selected = $derived(allStops.find((stop) => stop.id === selectedId) ?? null);
  const late = $derived(
    shown.flatMap((team) => team.stops).filter((stop) => stop.lateAfterSlot > 0)
  );
  const unlocated = $derived(
    shown.flatMap((team) => team.unlocated.map((booking) => ({ booking, team: team.name })))
  );

  let container = $state<HTMLDivElement | null>(null);
  let leaflet = $state.raw<typeof import('leaflet') | null>(null);
  // Not reactive: the map is drawn and restyled by the effects below
  const karte = new DispoKarte(() => chosenStyle, {
    onselect: (id) => select(id, false),
    onclear: () => {
      selectedId = null;
      pointedLeg = null;
    },
    onpointleg: (leg) => (pointedLeg = leg),
  });

  /** Tiles of the website's theme, shown while nothing was chosen. */
  let siteStyle = $state<TileStyle>(themeStyle());
  const mapStyle = $derived(chosenStyle ?? siteStyle);

  function chooseStyle(style: TileStyle): void {
    chosenStyle = style;
    karte.restyleTiles();
  }

  onMount(() => {
    const follow = (): void => {
      siteStyle = themeStyle();
    };
    const observer = new MutationObserver(follow);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    const preference = matchMedia('(prefers-color-scheme: dark)');
    preference.addEventListener('change', follow);
    return () => {
      observer.disconnect();
      preference.removeEventListener('change', follow);
    };
  });

  onMount(() => {
    let active = true;
    void loadLeaflet().then((module) => {
      if (active) leaflet = module;
    });
    return () => {
      active = false;
    };
  });

  const applyStyles = (): void => karte.applyStyles(highlight, selectedId, pointedLeg);

  $effect(() => {
    const current = $state.snapshot(shown) as DispoMapTeam[];
    if (container && leaflet) {
      karte.render(leaflet, container, current, base);
      // Choosing or pointing at a visit only restyles the drawn markers
      untrack(applyStyles);
    }
  });

  $effect(() => {
    void highlight;
    void selectedId;
    void pointedLeg;
    applyStyles();
  });

  // Coming from the list: show that visit once the map is drawn
  let focused: string | null = null;
  $effect(() => {
    if (focus && focus !== focused && leaflet && container && karte.has(focus)) {
      focused = focus;
      select(focus);
    }
  });

  /** Selects a visit and moves the map to it. */
  function select(id: string, move = true): void {
    selectedId = id;
    void tick().then(() => revealItem(id, move));
    karte.show(id, move);
  }

  let panel = $state<HTMLElement | null>(null);
  let mapArea = $state<HTMLElement | null>(null);

  /**
   * Shows the chosen visit in the panel when it scrolls on its own (next to the map). Below the
   * map on a phone the page would scroll away from the map, so it brings the map into view.
   */
  function revealItem(id: string, fromPanel: boolean): void {
    const item = document.getElementById(`dispo-map-item-${id}`);
    if (!panel || !item) return;
    if (panel.scrollHeight > panel.clientHeight + 1) {
      const top = item.offsetTop - panel.offsetTop;
      if (top < panel.scrollTop || top + item.offsetHeight > panel.scrollTop + panel.clientHeight) {
        panel.scrollTo({ top: top - panel.clientHeight / 3, behavior: 'smooth' });
      }
    } else if (fromPanel) {
      bringMapIntoView();
    }
  }

  /** On a phone the panel sits below the map; an action there scrolls back up to the map. */
  function bringMapIntoView(): void {
    if (!mapArea || large) return;
    const { top } = mapArea.getBoundingClientRect();
    if (top < 0 || top > window.innerHeight / 2) {
      mapArea.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function fitTeams(names: string[]): void {
    if (!karte.map || !leaflet) return;
    karte.fit(
      leaflet,
      teams.filter((team) => names.includes(team.name)),
      base
    );
    bringMapIntoView();
  }

  function toggleTeam(name: string): void {
    hidden = hidden.includes(name) ? hidden.filter((n) => n !== name) : [...hidden, name];
    if (selected && hidden.includes(selected.team)) selectedId = null;
  }

  function onlyTeam(name: string): void {
    hidden = teams.map((team) => team.name).filter((n) => n !== name);
    if (selected && selected.team !== name) selectedId = null;
  }

  /** Fades the other routes while the mouse is on a team; a tap would leave them faded. */
  function pointTeam(event: PointerEvent, name: string): void {
    if (event.pointerType === 'mouse') highlight = name;
  }

  let view = $state<HTMLElement | null>(null);
  let largeButton = $state<HTMLButtonElement | null>(null);
  /** Page parts hidden behind the Großansicht, which keyboard and screen reader must skip. */
  let covered: HTMLElement[] = [];

  async function toggleLarge(): Promise<void> {
    large = !large;
    // The page content is a layer below the site header; lift it while the map fills the screen
    document.body.classList.toggle('dispo-map-large', large);
    for (const element of covered) element.inert = false;
    covered = [];
    if (large && view) {
      for (let node: HTMLElement = view; node.parentElement; node = node.parentElement) {
        for (const sibling of node.parentElement.children) {
          if (sibling !== node && sibling instanceof HTMLElement && !sibling.inert) {
            sibling.inert = true;
            covered.push(sibling);
          }
        }
      }
    }
    await tick();
    karte.invalidateSize();
    largeButton?.focus();
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    if (large) void toggleLarge();
    else selectedId = null;
  }

  onDestroy(() => {
    document.body.classList.remove('dispo-map-large');
    for (const element of covered) element.inert = false;
    karte.destroy();
  });
</script>

<svelte:window {onkeydown} />

<div bind:this={view} class="map-view {large ? 'is-large' : ''}">
  <div class="map-area scroll-mt-28" bind:this={mapArea}>
    <div
      bind:this={container}
      class="dispo-map dispo-map-main overflow-hidden rounded-md border border-[var(--color-brand-200)]"
      role="region"
      aria-label="Karte mit den Routen der Teams"
    ></div>
    <DispoMapSteuerung
      {large}
      bind:largeButton
      {mapStyle}
      onfitall={() => fitTeams(shown.map((team) => team.name))}
      ontogglelarge={toggleLarge}
      onchoosestyle={chooseStyle}
    />
  </div>

  <aside class="map-panel" aria-label="Teams und Termine" bind:this={panel}>
    <DispoMapTeamAuswahl
      {teams}
      {options}
      {hidden}
      ontoggle={toggleTeam}
      onshowall={() => (hidden = [])}
      onpointteam={pointTeam}
      onleaveteam={() => (highlight = null)}
      onfocusteam={(name) => (highlight = name)}
    />

    {#if selected}
      <DispoMapAuswahl
        {selected}
        color={teams.find((team) => team.name === selected.team)?.color}
        {options}
        {locked}
        {blocked}
        {onteam}
        {onpin}
        {onlist}
        onclose={() => (selectedId = null)}
      />
    {/if}

    {#if late.length > 0}
      <section aria-labelledby="dispo-map-late" class="mt-4 text-sm">
        <h2 id="dispo-map-late" class="font-semibold text-danger">
          {late.length} nach Ende des gebuchten Termins
        </h2>
        <ul class="mt-1">
          {#each late as stop (stop.id)}
            <li>
              <button
                type="button"
                class="inline-flex min-h-11 items-center text-left text-link underline"
                onclick={() => select(stop.id)}
              >
                Team {stop.team}: Familie {stop.booking.familyName}, {Math.round(
                  stop.lateAfterSlot
                )} Min zu spät
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <DispoMapTeamListe
      teams={shown}
      {options}
      {legEnds}
      {selectedId}
      onfit={fitTeams}
      ononly={onlyTeam}
      onselect={select}
      onpointstop={(id) => karte.pointAt(id, selectedId)}
      onpointteam={pointTeam}
      onleaveteam={() => (highlight = null)}
    />

    {#if unlocated.length > 0}
      <section aria-labelledby="dispo-map-unlocated" class="mt-4 text-sm">
        <h2 id="dispo-map-unlocated" class="font-semibold text-warning">Nicht auf der Karte</h2>
        <ul class="mt-1">
          {#each unlocated as entry (entry.booking.id)}
            <li>
              <button
                type="button"
                class="inline-flex min-h-11 items-center text-left text-link underline"
                onclick={() => onlist(entry.booking.id)}
              >
                Team {entry.team}: Familie {entry.booking.familyName} – in der Liste zeigen
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </aside>
</div>

<style>
  .map-view {
    display: grid;
    gap: 1rem;
  }
  .map-area {
    position: relative;
  }
  .dispo-map-main {
    background: var(--color-neutral-100);
    height: 65vh;
    min-height: 360px;
    /* Keep Leaflet's panes below the sticky site header */
    position: relative;
    z-index: 0;
  }
  @media (min-width: 1024px) {
    .map-view {
      grid-template-columns: minmax(0, 1fr) 22rem;
      align-items: start;
    }
    .dispo-map-main {
      height: calc(100vh - 12rem);
      min-height: 520px;
    }
    .map-panel {
      max-height: calc(100vh - 12rem);
      min-height: 520px;
      overflow-y: auto;
      padding-right: 0.25rem;
    }
  }

  .map-view.is-large {
    position: fixed;
    inset: 0;
    z-index: 60;
    gap: 0;
    background: var(--color-surface);
    grid-template-rows: minmax(0, 1fr) auto;
  }
  .is-large .dispo-map-main {
    height: 100%;
    min-height: 0;
    border-radius: 0;
    border: 0;
  }
  .is-large .map-area {
    height: 100%;
    min-height: 0;
  }
  .is-large .map-panel {
    max-height: 40vh;
    overflow-y: auto;
    padding: 0.75rem 1rem;
  }
  @media (min-width: 1024px) {
    .map-view.is-large {
      grid-template-rows: none;
      grid-template-columns: minmax(0, 1fr) 24rem;
    }
    .is-large .map-panel {
      max-height: 100vh;
      height: 100vh;
      min-height: 0;
    }
  }
</style>
