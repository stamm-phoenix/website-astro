<script lang="ts">
  import LeaderAvatar from '../LeaderAvatar.svelte';
  import ActionButton from '../ui/ActionButton.svelte';

  interface Props {
    id: string;
    name: string;
    hasImage: boolean;
    /** Changes after an upload so the browser loads the new image. */
    version: number | null;
    photoBusy: boolean;
    busy: boolean;
    /** Result of the last photo action, shown right under its buttons. */
    notice: string | null;
    input?: HTMLInputElement | null;
    onupload: (event: Event) => void;
    onremove: () => void;
  }
  let {
    id,
    name,
    hasImage,
    version,
    photoBusy,
    busy,
    notice,
    input = $bindable(null),
    onupload,
    onremove,
  }: Props = $props();
</script>

<section aria-labelledby="ld-photo-label" class="flex items-start gap-4">
  <LeaderAvatar {id} {name} {hasImage} {version} size="xl" decorative />
  <div class="min-w-0 flex-1 space-y-2">
    <p id="ld-photo-label" class="form-label">Foto</p>
    <div class="grid max-w-sm grid-cols-2 gap-2">
      <label class="btn-secondary cursor-pointer" class:opacity-60={photoBusy}>
        {photoBusy ? 'Wird verarbeitet …' : hasImage ? 'Foto ersetzen' : 'Foto hochladen'}
        <input
          bind:this={input}
          type="file"
          accept="image/*"
          class="sr-only"
          disabled={photoBusy}
          onchange={onupload}
        />
      </label>
      {#if hasImage}
        <ActionButton
          variant="danger"
          type="button"
          disabled={busy || photoBusy}
          onclick={onremove}
        >
          Foto entfernen
        </ActionButton>
      {/if}
    </div>
    <p role="status" class="min-h-5 text-sm text-neutral-900">{notice ?? ''}</p>
    <p class="text-xs text-neutral-700">Wird sofort gespeichert.</p>
  </div>
</section>
