<script lang="ts">
  import { formatShortDate } from '../../lib/nikolausAdmin';
  import { KITCHEN } from '../../lib/nikolausEinteilung';
  import type { AbgemeldeterPosten } from '../../lib/nikolausEinteilungAbgemeldet';

  interface Props {
    /** Team posts of the draft and saved kitchen posts whose person took away the tick. */
    posts: AbgemeldeterPosten[];
    name: (personId: string) => string;
  }
  let { posts, name }: Props = $props();

  const sorted = $derived(
    posts.toSorted(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.team.localeCompare(b.team) ||
        name(a.personId).localeCompare(name(b.personId), 'de')
    )
  );

  function text(post: AbgemeldeterPosten): string {
    const where =
      post.team === KITCHEN ? 'war in der Küche' : `ist ${post.role} in Team ${post.team}`;
    const why = post.wholeDay
      ? 'kann an dem Tag aber nicht mehr'
      : `hat den Haken für ${post.role === KITCHEN ? 'die Küche' : post.role} aber entfernt`;
    const pin = post.fixed ? ' Zum Tauschen erst das Festhalten lösen.' : '';
    return `${where}, ${why}.${pin}`;
  }
</script>

{#if sorted.length > 0}
  <section
    aria-labelledby="einteilung-abgemeldet"
    class="border-l-4 border-danger py-1 pl-4 text-sm text-neutral-900"
  >
    <h2 id="einteilung-abgemeldet" class="font-semibold text-danger">
      <span aria-hidden="true">⚠</span> Eingeteilt, aber Haken entfernt
    </h2>
    <ul class="mt-2 space-y-1">
      {#each sorted as post (`${post.date}|${post.team}|${post.personId}`)}
        <li>
          {formatShortDate(post.date)}
          <strong>{name(post.personId)}</strong>
          {text(post)}
        </li>
      {/each}
    </ul>
  </section>
{/if}
