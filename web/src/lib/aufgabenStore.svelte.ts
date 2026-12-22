import { ApiError, errorMessage } from './api';
import { createResource } from './resource.svelte';
import type { Task, TasksOverview } from '../../../api/lib/aufgaben-model';
import type { StaffProtokolleData } from './types/protokolle';
import type { TaskUser } from '../../../api/lib/aufgaben-model';
import { etagNewer } from '../../../api/lib/etag-version';

export const TASK_ENDPOINT = '/intern/pflege/aufgaben';
export const TASK_PRESENTATION_KEY = 'phoenix:task-presentation:v1';
const TASK_FALLBACK =
  'Die Aufgaben konnten nicht geladen oder gespeichert werden. Prüfe deine Internetverbindung und versuche es noch einmal.';

let mutation = 0;
/** The value of `mutation` when the running request started; later patches are newer than its answer. */
let startedAt = 0;
// Non-reactive request bookkeeping, never rendered.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const changedTasks = new Map<number, { revision: number; task: Task }>();

/** The answer of a load, with the tasks patched after the load started where they are newer. */
function withLocalChanges(data: TasksOverview): TasksOverview {
  for (const [id, change] of changedTasks) {
    if (change.revision <= startedAt) continue;
    const index = data.tasks.findIndex((task) => task.id === id);
    if (index >= 0 && etagNewer(change.task.etag, data.tasks[index].etag)) {
      data.tasks[index] = change.task;
    }
  }
  changedTasks.clear();
  return data;
}

const overview = createResource<TasksOverview>(TASK_ENDPOINT, {
  transform: withLocalChanges,
  onRequest: () => (startedAt = mutation),
  loadError: TASK_FALLBACK,
});

interface TaskUsersAnswer {
  users: TaskUser[];
  unavailable: boolean;
  configurationError?: boolean;
}

const people = createResource<TaskUsersAnswer>(`${TASK_ENDPOINT}/benutzer`, {
  loadError: TASK_FALLBACK,
});
const protocols = createResource<StaffProtokolleData>('/intern/pflege/protokolle', {
  idle: true,
  loadError: TASK_FALLBACK,
  describeError: (error) => taskProblem(error),
});

/** The tasks (loaded by `loadTasks`) with the people they can go to and the minutes they come from. */
export const aufgabenStore = {
  get data(): TasksOverview | null {
    return overview.state.data;
  },
  get loading(): boolean {
    return overview.state.loading;
  },
  get error(): string | null {
    return overview.state.error;
  },
  get users(): TaskUser[] {
    return usersFailed ? [] : (people.state.data?.users ?? []);
  },
  get usersLoading(): boolean {
    return people.state.loading && people.state.data === null;
  },
  get usersUnavailable(): boolean {
    return usersFailed || (people.state.data?.unavailable ?? false);
  },
  get usersConfigurationError(): boolean {
    return !usersFailed && (people.state.data?.configurationError ?? false);
  },
  get protocols(): StaffProtokolleData | null {
    return protocols.state.data;
  },
  get protocolError(): string | null {
    return protocols.state.error;
  },
};

export function taskProblem(error: unknown): string {
  return (error instanceof ApiError && error.fields?.form) || errorMessage(error, TASK_FALLBACK);
}

/**
 * Loads the tasks again; only the newest load sets the data, the error or the loading state.
 * Resolves to whether the data shown now is the answer of a load that succeeded.
 */
export async function loadTasks(): Promise<boolean> {
  await overview.load({ force: true });
  return tasksCurrent();
}

/** Loads the tasks for a page that opens; the ones of the last page stay shown meanwhile. */
export async function visitTasks(): Promise<boolean> {
  await overview.load({ visit: true });
  return tasksCurrent();
}

function tasksCurrent(): boolean {
  return overview.state.error === null && overview.state.data !== null;
}

/** Whether the last load of the people failed; until one succeeds, no earlier list is offered. */
let usersFailed = $state(false);
export async function loadTaskUsers(): Promise<void> {
  await people.load({ force: true });
  usersFailed = people.state.error !== null;
}
/** Loads the people for a page that opens, like `visitTasks`. */
export async function visitTaskUsers(): Promise<void> {
  await people.load({ visit: true });
  usersFailed = people.state.error !== null;
}
export function loadTaskProtocols(): Promise<void> {
  return protocols.load({ force: true });
}
/** Loads the minutes for a page that opens, like `visitTasks`. */
export function visitTaskProtocols(): Promise<void> {
  return protocols.load({ visit: true });
}

/** Loads the data of a page ahead, see `Resource.prefetch`. */
export const prefetchTasks = overview.prefetch;
export const prefetchTaskUsers = people.prefetch;
export const prefetchTaskProtocols = protocols.prefetch;

/** Patch only the task; an in-flight overview still supplies all unrelated changes. */
export function applyTask(task: Task): void {
  changedTasks.set(task.id, { revision: ++mutation, task });
  const data = overview.state.data;
  if (!data) return;
  data.tasks = data.tasks.map((item) => (item.id === task.id ? task : item));
}
