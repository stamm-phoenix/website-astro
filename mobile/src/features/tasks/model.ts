import type { Task as ApiTask, TaskProject, TaskTemplate, TemplateItem } from 'api/lib/aufgaben-model';

export const taskPath = '/api/intern/pflege/aufgaben';

export interface Person {
  name: string;
  login: string;
}

export interface TaskInput {
  title: string;
  description: string;
  assignee: string;
  assignees?: Person[];
  dueDate: string | null;
  projectId: number | null;
}

export interface Task extends TaskInput, Partial<Pick<ApiTask, 'sourceId' | 'quote' | 'suggestedProjectTitle' |
  'suggestedAssigneeName' | 'assignmentResolution' | 'protokollId' | 'protokollPunkt'>> {
  id: number;
  etag: string;
  state: 'offen' | 'erledigt' | 'vorschlag' | 'abgelehnt';
}

export interface Overview {
  tasks: Task[];
  projects: TaskProject[];
  templates: TaskTemplate[];
  login: string;
  extractionConfigured: boolean;
}

export type Status = 'alle' | 'offen' | 'erledigt';
export type ProjectFilter = 'alle' | number | null;

let berlinDate: Intl.DateTimeFormat | undefined;

export function taskToday(now = new Date()): string {
  berlinDate ??= new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
  return berlinDate.format(now);
}

export function dateText(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}.${month}.${year}`;
}

export function parseDate(value: string): string | null {
  if (!value.trim()) return null;
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value.trim());
  if (!match || match[3] === '0000') throw new Error('Bitte gib die Frist als TT.MM.JJJJ ein.');
  const iso = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  const parsed = new Date(`${iso}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso)
    throw new Error('Bitte gib eine gültige Frist ein.');
  return iso;
}

export function deadlineLabel(date: string, done: boolean, now = new Date()): string {
  if (done) return dateText(date);
  const today = taskToday(now);
  if (date === today) return 'Heute fällig';
  const difference = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  if (difference < 0) return difference === -1 ? '1 Tag überfällig' : `${-difference} Tage überfällig`;
  return difference === 1 ? 'Morgen fällig' : dateText(date);
}

export function dueSoon(task: Task, now = new Date()): boolean {
  return task.state === 'offen' && task.dueDate !== null &&
    Date.parse(task.dueDate) - Date.parse(taskToday(now)) <= 3 * 86_400_000;
}

function normalized(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ');
}

export function peopleFor(task: Pick<TaskInput, 'assignee' | 'assignees'>): Person[] {
  if (task.assignees) return task.assignees;
  const name = task.assignee.trim();
  if (!name) return [];
  if (!name.includes('@')) return [{ name, login: '' }];
  return [{
    login: name,
    name: name.split('@')[0].split(/[._]/).filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' '),
  }];
}

function matchesLogin(person: Person, login: string): boolean {
  if (!login) return false;
  if (person.login) return normalized(person.login) === login;
  const name = normalized(person.name).replace(/^@\s*/, '');
  if (name.includes('@')) return name === login;
  if (!/^[\p{L}][\p{L}-]+ [\p{L}][\p{L}-]+$/u.test(name)) return false;
  const stem = name.replace(' ', '.').replace(/ä/g, 'ae').replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '');
  return login === `${stem}@stamm-phoenix.de`;
}

export function selectTasks(
  overview: Pick<Overview, 'tasks' | 'login'>, status: Status, project: ProjectFilter, own: boolean, search = '',
): Task[] {
  const term = search.trim().toLocaleLowerCase('de');
  return overview.tasks
    .filter((task) => (task.state === 'offen' || task.state === 'erledigt')
      && (status === 'alle' || task.state === status)
      && matchesFilters(task, project, own, overview.login)
      && (!term || [task.title, task.description].some((text) => text.toLocaleLowerCase('de').includes(term))))
    .sort((a, b) => Number(a.state === 'erledigt') - Number(b.state === 'erledigt')
      || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
      || a.title.localeCompare(b.title, 'de'));
}

function matchesFilters(task: Task, project: ProjectFilter, own: boolean, login: string): boolean {
  return (project === 'alle' || task.projectId === project)
    && (!own || peopleFor(task).some((person) => matchesLogin(person, normalized(login))));
}

export function selectSuggestions(
  overview: Pick<Overview, 'tasks' | 'login'>, sourceId = '', project: ProjectFilter = 'alle', own = false, now = new Date(),
): Task[] {
  const today = taskToday(now);
  return overview.tasks.filter((task) => task.state === 'vorschlag'
    && (!task.dueDate || task.dueDate >= today) && (!sourceId || task.sourceId === sourceId)
    && matchesFilters(task, project, own, overview.login))
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.title.localeCompare(b.title, 'de'));
}

export interface TemplateDraft {
  key: number;
  title: string;
  description: string;
  people: Person[];
  days: string;
}

export function templateItems(drafts: TemplateDraft[]): TemplateItem[] {
  if (!drafts.length || drafts.length > 50) throw new Error('Bitte gib 1 bis 50 Aufgaben an.');
  return drafts.map(({ title, description, people, days }, index) => {
    const daysBefore = Number(days);
    if (!title.trim() || title.trim().length > 200) throw new Error(`Bitte prüfe den Titel von Aufgabe ${index + 1}.`);
    if (description.trim().length > 2000) throw new Error(`Die Beschreibung von Aufgabe ${index + 1} ist zu lang.`);
    if (!/^[+-]?\d+$/.test(days.trim()) || daysBefore < -366 || daysBefore > 366)
      throw new Error(`Der Abstand von Aufgabe ${index + 1} muss zwischen −366 und 366 Tagen liegen.`);
    return {
      title: title.trim(), description: description.trim(), daysBefore,
      assignee: people[0]?.login || people[0]?.name || '', assignees: people,
    };
  });
}

export function taskUpdate(input: TaskInput, task: Task, done: boolean): TaskInput & { etag: string; done: boolean } {
  const { title, description, assignee, assignees, dueDate, projectId } = input;
  return { title, description, assignee, assignees, dueDate, projectId, etag: task.etag, done };
}

export function matchingPeople(users: Person[], selected: Person[], query: string): Person[] {
  const term = normalized(query);
  if (!term) return [];
  return users.filter((person) =>
    (normalized(person.name).includes(term) || normalized(person.login).includes(term))
    && !selected.some((chosen) => samePerson(chosen, person)))
    .slice(0, 6);
}

export function samePerson(a: Person, b: Person): boolean {
  if (a.login && b.login) return normalized(a.login) === normalized(b.login);
  return normalized(a.name) === normalized(b.name);
}
