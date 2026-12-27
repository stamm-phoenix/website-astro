import type { TaskInput, TaskPerson, TaskUser } from './aufgaben-model';

/** Compare full names without guessing nicknames or constructing email addresses. */
function normalized(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('de');
}

/** Apply the tribe's first.last login convention to a complete two-part name; keep short names manual. */
export function taskAssigneeLogin(value: string): string {
  const name = normalized(value).replace(/^@\s*/, '');
  if (name.includes('@')) return name;
  const parts = /^([\p{L}][\p{L}-]+) ([\p{L}][\p{L}-]+)$/u.exec(name);
  if (!parts) return value.trim();
  const loginName = `${parts[1]}.${parts[2]}`
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
  if (!/^[a-z-]+\.[a-z-]+$/.test(loginName)) return value.trim();
  const login = `${loginName}@stamm-phoenix.de`;
  return login.length <= 254 ? login : value.trim();
}

/** Match stored names as well as logins, without assigning empty fields or first names to an account. */
export function taskAssignedToLogin(assignee: string, login: string | undefined): boolean {
  if (!login?.trim() || !assignee.trim()) return false;
  const resolved = taskAssigneeLogin(assignee);
  return resolved.includes('@') && resolved.toLowerCase() === login.trim().toLowerCase();
}

/**
 * Resolve an explicitly named assignee only when their @mention occurs in the quoted source.
 * Multiple distinct logins for the same name remain ambiguous; participants alone are not owners.
 */
export function taggedTaskAssignee(
  task: Pick<TaskInput, 'assignee'> & { quote: string },
  users: TaskUser[]
): string | undefined {
  const assignee = normalized(task.assignee).replace(/^@\s*/, '');
  if (!assignee) return undefined;
  const quote = normalized(task.quote).replace(/@\s+/g, '@');
  const matches = users.filter((user) => {
    const name = normalized(user.name);
    if (!name || (assignee !== name && assignee !== normalized(user.login))) return false;
    const mention = `@${name}`;
    let start = quote.indexOf(mention);
    while (start !== -1) {
      const before = quote[start - 1] ?? '';
      const after = quote[start + mention.length] ?? '';
      if (!/[\p{L}\p{N}@._-]/u.test(before) && !/[\p{L}\p{N}_-]/u.test(after)) return true;
      start = quote.indexOf(mention, start + 1);
    }
    return false;
  });
  const logins = [...new Set(matches.map((user) => user.login.toLowerCase()))];
  return logins.length === 1 ? logins[0] : undefined;
}

/** Prefer directory names, preserving manual names and readable fallbacks for legacy logins. */
export function taskAssigneeName(value: string, users: TaskUser[] = []): string {
  return resolveAssigneeName(value, directoryLookup(users));
}

type FindDirectoryName = (login: string) => string | undefined;
type TaskAssignees = Pick<TaskInput, 'assignee' | 'assignees'>;

function directoryLookup(users: TaskUser[]): FindDirectoryName | undefined {
  if (!users.length) return undefined;
  return (login) => users.find((user) => user.login.toLowerCase() === login)?.name;
}

function resolveAssigneeName(
  value: string,
  findName: FindDirectoryName | undefined,
  checkedLogin?: string
): string {
  const hasAt = value.includes('@');
  if (!findName && !hasAt) return value.trim().replace(/^@\s*/, '');
  const login = taskAssigneeLogin(value);
  const key = login.toLowerCase();
  const directoryName = key !== checkedLogin ? findName?.(key) : undefined;
  if (directoryName !== undefined) return directoryName;
  if (!hasAt) return value.trim().replace(/^@\s*/, '');
  return login
    .split('@')[0]
    .split(/[._]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toLocaleUpperCase('de') + part.slice(1))
    .join(' ');
}

/** Normalize and deduplicate people while retaining the original single-person API as a fallback. */
export function taskPeople(task: TaskAssignees, users: TaskUser[] = []): TaskPerson[] {
  return resolveTaskPeople(task, directoryLookup(users));
}

function resolveTaskPeople(task: TaskAssignees, findName?: FindDirectoryName): TaskPerson[] {
  const source = task.assignees ?? (task.assignee ? [{ name: task.assignee, login: '' }] : []);
  const people: TaskPerson[] = [];
  const seen = source.length > 1 ? new Set<string>() : undefined;
  for (const person of source) {
    const login =
      person.login.trim().toLowerCase() ||
      (person.name.includes('@') ? person.name.trim().toLowerCase() : '');
    const name =
      findName?.(login) ??
      (person.name && !person.name.includes('@')
        ? person.name
        : resolveAssigneeName(login || person.name, findName, login));
    if (!name && !login) continue;
    if (seen) {
      const key = normalized(login || name);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    people.push({ name, login });
  }
  return people;
}

/** Personal filters include an account whenever any of the selected people matches it. */
export function taskHasAssignee(
  task: Pick<TaskInput, 'assignee' | 'assignees'>,
  login: string | undefined
): boolean {
  return taskPeople(task).some((person) => taskAssignedToLogin(person.login || person.name, login));
}

/** Render names consistently in task lists, Kanban and the personal dashboard. */
export function taskAssigneeNames(task: TaskAssignees, users: TaskUser[] = []): string {
  return formatAssigneeNames(taskPeople(task, users));
}

/** Reuse a directory snapshot while rendering many tasks. Rebuild when users change. */
export function createTaskAssigneeNameFormatter(
  users: TaskUser[]
): (task: TaskAssignees) => string {
  const namesByLogin = new Map<string, string>();
  for (const user of users) {
    const login = user.login.toLowerCase();
    if (!namesByLogin.has(login)) namesByLogin.set(login, user.name);
  }
  const findName: FindDirectoryName | undefined = namesByLogin.size
    ? (login) => namesByLogin.get(login)
    : undefined;
  return (task) => formatAssigneeNames(resolveTaskPeople(task, findName));
}

function formatAssigneeNames(people: TaskPerson[]): string {
  return people.map((person) => person.name).join(', ') || 'Nicht zugewiesen';
}
