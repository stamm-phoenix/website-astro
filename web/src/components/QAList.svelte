<script lang="ts">
  import ActionButton from './ui/ActionButton.svelte';
  import StaffLink from './StaffLink.svelte';
  import { onMount } from 'svelte';
  import { sanitizeDescription } from '../lib/api';
  import { fetchQuestionsAndAnswers, QA_STORE } from '../lib/qaStore.svelte';
  import type { QuestionAndAnswer } from '../../../api/lib/qa-model';
  import { sameContent } from '../lib/sameContent';
  import { withBaked } from '../lib/storeView';
  import { createQuestionIndex, searchQuestions } from '../lib/qaSearch';

  interface Props {
    /** Baked at build time; refreshed from the API in the browser */
    initial?: QuestionAndAnswer[] | null;
  }
  let { initial = null }: Props = $props();

  let refreshed = $state(false);
  const updates = $derived(
    QA_STORE.data !== null && initial !== null && !sameContent(QA_STORE.data, initial)
  );
  const view = $derived(
    !refreshed && initial?.length
      ? { data: initial, loading: false, error: false }
      : withBaked(QA_STORE, initial)
  );

  let expandedId = $state<string | null>(null);

  let query = $state('');
  const questionIndex = $derived(createQuestionIndex(view.data ?? []));
  const matchingQuestions = $derived(searchQuestions(questionIndex, query));

  const groupedQuestions = $derived(
    Array.from(
      Map.groupBy(matchingQuestions, (item) => item.category),
      ([category, questions]) => ({ category, questions })
    )
  );

  onMount(() => {
    fetchQuestionsAndAnswers();
  });

  /** Builds a readable, collision-free DOM id for a category heading. */
  function categoryId(category: string): string {
    const slug = category
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const losslessKey = Array.from(category, (character) =>
      character.codePointAt(0)?.toString(16)
    ).join('-');

    return `kategorie-${slug || 'thema'}-${losslessKey}`;
  }

  /** Expands the selected answer or collapses it when selected again. */
  function toggleAnswer(id: string): void {
    expandedId = expandedId === id ? null : id;
  }
</script>

<div class="mb-6 flex min-h-11 flex-wrap gap-3">
  <StaffLink href="/leitendenbereich/fragen-und-antworten?neu" variant="primary">
    Neue Frage anlegen
  </StaffLink>
</div>

<div class="min-h-11" aria-live="polite">
  {#if updates && !refreshed}<button
      type="button"
      class="min-h-11 font-semibold text-link underline"
      onclick={() => (refreshed = true)}
    >
      Aktualisierte Fragen anzeigen
    </button>{/if}
</div>

{#if view.data?.length}
  <div class="mb-8 max-w-2xl">
    <label for="fragen-suche" class="mb-2 block font-semibold text-brand-900">
      Fragen und Antworten durchsuchen
    </label>
    <div class="flex flex-wrap items-center gap-3">
      <input
        id="fragen-suche"
        type="search"
        class="form-input min-w-0 flex-1"
        placeholder="Zum Beispiel Mitgliedsbeitrag"
        bind:value={query}
      />
      {#if query}
        <ActionButton
          type="button"
          onclick={() => {
            query = '';
            document.getElementById('fragen-suche')?.focus();
          }}
        >
          Suche löschen
        </ActionButton>
      {/if}
    </div>
    <p class="mt-2 text-sm text-neutral-700" role="status">
      {matchingQuestions.length}
      {matchingQuestions.length === 1 ? 'Frage gefunden' : 'Fragen gefunden'}
    </p>
  </div>
{/if}

{#if view.loading}
  <div role="status" aria-live="polite">
    <span class="sr-only">Fragen und Antworten werden geladen...</span>
    <div class="grid gap-6 lg:grid-cols-[13rem_1fr] lg:gap-8" aria-hidden="true">
      <div class="skeleton-card space-y-3 border-l-2 border-neutral-200 pl-4">
        <div class="skeleton-element h-4 w-24 rounded-sm"></div>
        <div class="skeleton-element h-5 w-full rounded-sm"></div>
        <div class="skeleton-element h-5 w-4/5 rounded-sm"></div>
      </div>
      <ul class="divide-y divide-neutral-200 border-y border-neutral-200">
        {#each [1, 2, 3] as item (item)}
          <li class="skeleton-card py-5">
            <div class="skeleton-element h-5 w-3/4 rounded-sm"></div>
          </li>
        {/each}
      </ul>
    </div>
  </div>
{:else if view.error}
  <div class="border-l-4 border-l-danger py-2 pl-5" role="alert">
    <h2 class="font-serif text-xl text-brand-900">Fragen konnten nicht geladen werden</h2>
    <p class="mt-2 text-neutral-700">
      Lade die Fragen erneut oder schreib uns deine Frage über die Kontaktseite.
    </p>
    <div class="mt-4 flex flex-wrap items-center gap-4">
      <ActionButton variant="primary" type="button" onclick={() => fetchQuestionsAndAnswers()}>
        Erneut laden
      </ActionButton>
      <a class="font-semibold text-link underline underline-offset-4" href="/kontakt">
        Zur Kontaktseite
      </a>
    </div>
  </div>
{:else if groupedQuestions.length > 0}
  <div class="grid items-start gap-8 lg:grid-cols-[13rem_1fr]">
    <!-- Table of contents: plain links with the number of questions, no boxes -->
    <nav class="lg:sticky lg:top-36" aria-label="Themen auf dieser Seite">
      <p class="text-sm font-semibold text-brand-900">Themen</p>
      <ul
        class="mt-2 flex flex-wrap gap-x-5 gap-y-1 lg:flex-col lg:border-l-2 lg:border-danger lg:pl-4"
      >
        {#each groupedQuestions as group (group.category)}
          <li>
            <a
              class="inline-flex min-h-11 items-center gap-1.5 py-1 text-sm font-semibold text-link underline decoration-transparent underline-offset-4 hover:decoration-current"
              href={`#${categoryId(group.category)}`}
            >
              <span class="min-w-0 [overflow-wrap:anywhere]">{group.category}</span>
              <span
                class="font-normal text-neutral-700 tabular-nums"
                aria-label={`${group.questions.length} ${group.questions.length === 1 ? 'Frage' : 'Fragen'}`}
              >
                ({group.questions.length})
              </span>
            </a>
          </li>
        {/each}
      </ul>
    </nav>

    <div class="min-w-0 space-y-12">
      {#each groupedQuestions as group (group.category)}
        <section
          class="scroll-mt-36"
          id={categoryId(group.category)}
          aria-labelledby={`${categoryId(group.category)}-heading`}
        >
          <div class="mb-1 flex items-baseline justify-between gap-4">
            <h2
              id={`${categoryId(group.category)}-heading`}
              class="min-w-0 font-serif text-2xl text-brand-900 [overflow-wrap:anywhere]"
            >
              {group.category}
            </h2>
            <span class="shrink-0 text-sm text-neutral-700">
              {group.questions.length}
              {group.questions.length === 1 ? 'Frage' : 'Fragen'}
            </span>
          </div>

          <!-- Questions as a ruled list; the open answer follows directly under its question -->
          <ul class="divide-y divide-neutral-200 border-y border-neutral-300">
            {#each group.questions as item (item.id)}
              {@const isExpanded = expandedId === item.id}
              <li>
                <h3>
                  <button
                    type="button"
                    class="flex w-full items-center justify-between gap-4 py-4 text-left font-semibold text-brand-900 hover:text-brand-700 focus-visible:outline-offset-2!"
                    aria-expanded={isExpanded}
                    aria-controls={isExpanded ? `antwort-${item.id}` : undefined}
                    onclick={() => toggleAnswer(item.id)}
                  >
                    <span class="min-w-0 [overflow-wrap:anywhere]">{item.question}</span>
                    <svg
                      class="answer-toggle disclosure-icon size-5 shrink-0 text-brand-800"
                      class:rotate-180={isExpanded}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2.5"
                        d="m6 9 6 6 6-6"
                      />
                    </svg>
                  </button>
                </h3>

                {#if isExpanded}
                  <div
                    id={`antwort-${item.id}`}
                    class="answer pb-5 leading-relaxed text-neutral-800 [overflow-wrap:anywhere]"
                  >
                    <!-- The rich text is allow-listed and stripped of attributes; links keep only a safe href. -->
                    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                    {@html sanitizeDescription(item.answer, 'public')}
                    <StaffLink
                      href={`/leitendenbereich/fragen-und-antworten?bearbeiten=${encodeURIComponent(item.id)}`}
                      class="mt-3"
                    >
                      Frage bearbeiten
                    </StaffLink>
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>
  </div>
{:else if view.data?.length}
  <div class="border-y border-neutral-200 py-6">
    <h2 class="font-serif text-xl text-brand-900">Keine passenden Fragen gefunden</h2>
    <a
      class="mt-4 inline-flex min-h-11 items-center font-semibold text-link underline underline-offset-4"
      href="/kontakt"
    >
      Frage stellen
    </a>
  </div>
{:else}
  <div class="border-y border-neutral-200 py-6">
    <h2 class="font-serif text-xl text-brand-900">Noch keine Fragen eingetragen</h2>
    <p class="mt-2 text-neutral-700">
      Du kannst uns deine Frage jederzeit über die Kontaktseite schicken.
    </p>
    <a
      class="mt-4 inline-flex font-semibold text-link underline underline-offset-4"
      href="/kontakt"
    >
      Frage stellen
    </a>
  </div>
{/if}

<style>
  /* „Suche löschen“ is the one way to clear the field */
  input[type='search']::-webkit-search-cancel-button {
    display: none;
  }
  .answer :global(p),
  .answer :global(ul),
  .answer :global(ol) {
    max-width: 70ch;
  }

  .answer :global(p) {
    margin-bottom: 0.75rem;
  }

  .answer :global(p:last-child),
  .answer :global(ul:last-child),
  .answer :global(ol:last-child) {
    margin-bottom: 0;
  }

  .answer :global(ul),
  .answer :global(ol) {
    margin: 0.5rem 0 0.75rem 1.25rem;
  }

  .answer :global(ul) {
    list-style: disc;
  }

  .answer :global(ol) {
    list-style: decimal;
  }

  .answer :global(a) {
    color: var(--color-brand-800);
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .answer :global(strong),
  .answer :global(b) {
    font-weight: 600;
    color: var(--color-neutral-800);
  }
</style>
