<script lang="ts">
  import ActionButton from '../ui/ActionButton.svelte';
  import Listensuche from '../ui/Listensuche.svelte';
  import { listenFilter } from '../../lib/listenFilter';
  import InfoHint from '../ui/InfoHint.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import { PERSON_GRUPPE_LABELS } from '../../lib/protokollEditor';
  import { mitgliedName } from '../../lib/personen';
  import type {
    CampflowMitglied,
    LeitendenKonto,
    Person,
  } from '../../../../api/lib/personen-model';

  interface Props {
    personen: Person[];
    konten: LeitendenKonto[] | null;
    mitglieder: CampflowMitglied[] | null;
    byLogin: Map<string, Person>;
    vorschlaege: Map<string, CampflowMitglied>;
    busy: boolean;
    applying: boolean;
    onopen: (person?: Person, konto?: LeitendenKonto) => void;
    onapply: () => void;
  }

  let {
    personen,
    konten,
    mitglieder,
    byLogin,
    vorschlaege,
    busy,
    applying,
    onopen,
    onapply,
  }: Props = $props();
  let suche = $state('');
  const matches = $derived(listenFilter(suche));
  const suchbegriff = $derived(suche.trim().toLocaleLowerCase('de'));
  const byId = $derived(new Map((mitglieder ?? []).map((m) => [m.id, m])));
  const kontoLogins = $derived(new Set((konten ?? []).map((k) => k.login)));

  const verknuepft = $derived(
    (konten ?? []).filter((k) => byLogin.get(k.login)?.campflowPersonId).length
  );
  /** Rows of leaders whose account is no longer in the Entra group. */
  const ehemalige = $derived(
    konten
      ? personen.filter((p) => p.gruppe === 'leitende' && !kontoLogins.has(p.login))
      : // Without the Entra group nobody can be said to have left it
        []
  );
  /** Someone in the Entra group is listed as a leader, whatever group their row has. */
  const gruppen = $derived(
    (['altleitende', 'weitere'] as const).map((gruppe) => ({
      gruppe,
      personen: personen.filter((p) => p.gruppe === gruppe && !kontoLogins.has(p.login)),
    }))
  );

  function passt(person: Pick<Person, 'name' | 'login'>): boolean {
    return matches(`${person.name} ${person.login}`);
  }

  const sichtbareKonten = $derived((konten ?? []).filter(passt));
  const sichtbareEhemalige = $derived(ehemalige.filter(passt));
  const sichtbareGruppen = $derived(
    gruppen
      .map(({ gruppe, personen }) => ({
        gruppe,
        personen: personen.filter(passt),
      }))
      .filter((gruppe) => !suchbegriff || gruppe.personen.length > 0)
  );
  const treffer = $derived(
    sichtbareKonten.length +
      sichtbareEhemalige.length +
      sichtbareGruppen.reduce((summe, gruppe) => summe + gruppe.personen.length, 0)
  );

  /** How a CampFlow link is shown in the lists. */
  function campflowText(id: string): { text: string; tone: 'success' | 'warning' | 'neutral' } {
    if (!id) return { text: 'Keine Person in CampFlow zugeordnet', tone: 'neutral' };
    if (!mitglieder) return { text: 'Mit CampFlow verknüpft', tone: 'success' };
    const mitglied = byId.get(id);
    if (!mitglied) return { text: 'CampFlow-Person nicht mehr gefunden', tone: 'warning' };
    if (mitglied.ausgetreten)
      return { text: `CampFlow: ${mitgliedName(mitglied)}, ausgetreten`, tone: 'warning' };
    return { text: `CampFlow: ${mitgliedName(mitglied)}`, tone: 'success' };
  }
</script>

<form
  role="search"
  aria-label="Personen suchen"
  class="max-w-xl space-y-3"
  onsubmit={(event) => event.preventDefault()}
>
  <Listensuche
    label="Person suchen"
    placeholder="Name oder E-Mail-Adresse"
    bind:suche
    count={treffer}
  />
</form>

{#if konten === null || !suchbegriff || sichtbareKonten.length > 0}
  <section class="pt-2" aria-labelledby="personen-leitende">
    <h2
      id="personen-leitende"
      class="border-b border-neutral-300 pb-2 font-serif text-xl font-semibold text-brand-900"
    >
      {PERSON_GRUPPE_LABELS.leitende}
    </h2>
    {#if konten === null}
      <p class="py-4 text-sm text-neutral-700">
        Die Gruppe der Leitenden ließ sich nicht laden. Bitte später „Neu laden“.
      </p>
    {:else}
      <p class="pt-3 text-sm text-neutral-700">
        {verknuepft} von {konten.length} Leitenden verknüpft.
      </p>
      {#if !suchbegriff && vorschlaege.size > 0}
        <div
          class="mt-3 flex flex-col items-start gap-3 border-l-4 border-l-warning py-1 pl-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <p class="text-sm text-neutral-800">
            Für {vorschlaege.size}
            {vorschlaege.size === 1 ? 'Leiter*in' : 'Leitende'} gibt es in CampFlow genau eine Person
            mit demselben Namen.
          </p>
          <ActionButton variant="secondary" class="shrink-0" disabled={busy} onclick={onapply}>
            {applying ? 'Wird übernommen …' : 'Alle Vorschläge übernehmen'}
          </ActionButton>
        </div>
      {/if}
      <ul class="mt-2 divide-y divide-neutral-200 border-b border-neutral-200">
        {#each sichtbareKonten as konto (konto.login)}
          {@const row = byLogin.get(konto.login)}
          {@const link = campflowText(row?.campflowPersonId ?? '')}
          {@const vorschlag = vorschlaege.get(konto.login)}
          <li
            class="flex flex-col items-start gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="min-w-0">
              <p class="font-semibold text-brand-900 [overflow-wrap:anywhere]">{konto.name}</p>
              <p class="flex flex-wrap gap-x-3 text-sm text-neutral-700">
                <span class="[overflow-wrap:anywhere]">{konto.login}</span>
                {#if vorschlag}
                  <StatusLabel
                    label="Vorschlag: {mitgliedName(vorschlag)} ({vorschlag.groups.join(', ') ||
                      'ohne Gruppe'})"
                    tone="warning"
                  />
                {:else}
                  <StatusLabel label={link.text} tone={link.tone} />
                {/if}
              </p>
            </div>
            <ActionButton
              variant="secondary"
              class="shrink-0"
              aria-label="{row?.campflowPersonId ? 'Bearbeiten' : 'Verknüpfen'}: {konto.name}"
              disabled={busy}
              onclick={() => onopen(row, konto)}
            >
              {row?.campflowPersonId ? 'Bearbeiten' : 'Verknüpfen'}
            </ActionButton>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if sichtbareEhemalige.length > 0}
  <section class="pt-2" aria-labelledby="personen-ehemalige">
    <div class="flex items-center gap-1 border-b border-neutral-300 pb-2">
      <h2 id="personen-ehemalige" class="font-serif text-xl font-semibold text-brand-900">
        Nicht mehr in der Gruppe der Leitenden
      </h2>
      <InfoHint
        label="Nicht mehr in der Gruppe der Leitenden"
        text="Über „Bearbeiten“ als Altleitende weiterführen oder löschen."
      />
    </div>
    <ul class="mt-2 divide-y divide-neutral-200 border-b border-neutral-200">
      {#each sichtbareEhemalige as person (person.id)}
        {@const link = campflowText(person.campflowPersonId)}
        <li
          class="flex flex-col items-start gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="min-w-0">
            <p class="font-semibold text-brand-900 [overflow-wrap:anywhere]">{person.name}</p>
            <p class="flex flex-wrap gap-x-3 text-sm text-neutral-700">
              <span class="[overflow-wrap:anywhere]">{person.login}</span>
              <StatusLabel label={link.text} tone={link.tone} />
            </p>
          </div>
          <ActionButton
            variant="secondary"
            class="shrink-0"
            aria-label="Bearbeiten: {person.name}"
            disabled={busy}
            onclick={() => onopen(person)}
          >
            Bearbeiten
          </ActionButton>
        </li>
      {/each}
    </ul>
  </section>
{/if}

{#each sichtbareGruppen as { gruppe, personen: liste } (gruppe)}
  <section class="pt-2" aria-labelledby="personen-{gruppe}">
    <h2
      id="personen-{gruppe}"
      class="border-b border-neutral-300 pb-2 font-serif text-xl font-semibold text-brand-900"
    >
      {PERSON_GRUPPE_LABELS[gruppe]}
    </h2>
    {#if liste.length === 0}
      <p class="py-4 text-sm text-neutral-700">Niemand eingetragen.</p>
    {:else}
      <ul class="divide-y divide-neutral-200 border-b border-neutral-200">
        {#each liste as person (person.id)}
          {@const link = campflowText(person.campflowPersonId)}
          <li
            class="flex flex-col items-start gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="min-w-0">
              <p class="font-semibold text-brand-900 [overflow-wrap:anywhere]">
                {person.name}
              </p>
              <p class="flex flex-wrap gap-x-3 text-sm text-neutral-700">
                {#if person.login}<span class="[overflow-wrap:anywhere]">
                    {person.login}
                  </span>{/if}
                <StatusLabel
                  label={person.aktiv ? 'Im Protokoll wählbar' : 'Im Protokoll nicht wählbar'}
                  tone={person.aktiv ? 'success' : 'neutral'}
                />
                {#if person.campflowPersonId}
                  <StatusLabel label={link.text} tone={link.tone} />
                {/if}
              </p>
            </div>
            <ActionButton
              variant="secondary"
              class="shrink-0"
              aria-label="Bearbeiten: {person.name}"
              disabled={busy}
              onclick={() => onopen(person)}
            >
              Bearbeiten
            </ActionButton>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/each}
