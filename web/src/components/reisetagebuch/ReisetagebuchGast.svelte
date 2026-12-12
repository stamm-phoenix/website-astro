<script lang="ts">
  import { onMount } from 'svelte';
  import GastAnfrage from './GastAnfrage.svelte';
  import GastAnsicht from './GastAnsicht.svelte';
  import { leseGastLink, type GastLink } from '../../lib/reisetagebuchGast';

  /**
   * The Reisetagebuch for guests without account: the invitation link asks for name and
   * address, the personal link from the mail shows the diary. The secrets stay in the fragment
   * of the URL and are only sent in the body of the requests.
   */
  let gastLink = $state<GastLink | null>(null);
  let bereit = $state(false);

  function oeffne(): void {
    // A fragment that is no link (e.g. the skip link) keeps the open one
    const neu = leseGastLink(window.location.hash);
    if (neu || !gastLink) gastLink = neu;
    bereit = true;
  }

  onMount(() => {
    oeffne();
    window.addEventListener('hashchange', oeffne);
    return () => window.removeEventListener('hashchange', oeffne);
  });
</script>

{#if bereit}
  {#if gastLink?.art === 'einladung'}
    {#key gastLink.link}
      <GastAnfrage link={gastLink.link} />
    {/key}
  {:else if gastLink?.art === 'persoenlich'}
    {#key gastLink.token}
      <GastAnsicht token={gastLink.token} />
    {/key}
  {:else}
    <p class="text-neutral-800">
      Diese Seite öffnest du über einen Link aus einer Einladung oder einer E-Mail. Frag die Person,
      die dich eingeladen hat, nach dem Link.
    </p>
  {/if}
{/if}
