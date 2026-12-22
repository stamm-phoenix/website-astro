import { createResource } from './resource.svelte';

export const kassenRolle = createResource<{ reviewer: boolean }>('/intern/pflege/belege/rolle', {
  idle: true,
});

/** Whether the person belongs to the Kasse; without an answer they are treated as not. */
export async function ladeKassenRolle(): Promise<boolean> {
  // Asked again on every call; a failed load never keeps an earlier answer
  await kassenRolle.load({ visit: true });
  return !kassenRolle.state.error && (kassenRolle.state.data?.reviewer ?? false);
}
