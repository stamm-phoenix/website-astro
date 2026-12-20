import { createResource } from './resource.svelte';

const rolle = createResource<{ reviewer: boolean }>('/intern/pflege/belege/rolle', { idle: true });

/** Whether the person belongs to the Kasse; without an answer they are treated as not. */
export async function ladeKassenRolle(): Promise<boolean> {
  // Asked again on every call; a failed load never keeps an earlier answer
  await rolle.load({ maxAge: 0 });
  return !rolle.state.error && (rolle.state.data?.reviewer ?? false);
}
