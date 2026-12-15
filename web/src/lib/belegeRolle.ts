import { fetchApi } from './api';

/** Whether the person belongs to the Kasse; without an answer they are treated as not. */
export async function ladeKassenRolle(): Promise<boolean> {
  try {
    const rolle = await fetchApi<{ reviewer: boolean }>('/intern/pflege/belege/rolle');
    return rolle.reviewer;
  } catch {
    return false;
  }
}
