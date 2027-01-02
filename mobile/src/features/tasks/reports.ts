import type { TaskProject, TaskTemplate } from 'api/lib/aufgaben-model';
import { dateText, peopleFor, taskToday, type ProjectFilter, type Status, type Task } from './model';

interface Report {
  title: string;
  filename: string;
  lines: string[];
}

function taskCount(count: number): string {
  return count === 1 ? '1 Aufgabe' : `${count} Aufgaben`;
}

export function taskReport(tasks: Task[], projects: TaskProject[], status: Status,
  project: ProjectFilter, own: boolean, search: string, today = taskToday()): Report {
  const projectName = project === null ? 'Ohne Projekt' : projects.find((item) => item.id === project)?.title;
  const statusLabel = { alle: 'Offen und erledigt', offen: 'Offen', erledigt: 'Erledigt' }[status];
  const selection = [`Status: ${statusLabel}`, projectName && `Projekt: ${projectName}`,
    own && 'Nur mir zugewiesen', search.trim() && `Suche: ${search.trim()}`].filter(Boolean).join(' · ');
  const groups = [
    ...projects.map((item) => ({ title: item.title, tasks: tasks.filter((task) => item.id === task.projectId) })),
    { title: 'Ohne Projekt', tasks: tasks.filter((task) => !projects.some((item) => item.id === task.projectId)) },
  ].filter((group) => group.tasks.length);
  const rows = groups.flatMap((group) => [
    '', group.title,
    ...group.tasks.flatMap((task) => {
      const people = peopleFor(task).map((person) => person.name).join(', ');
      return [
        task.title,
        [task.state === 'erledigt' ? 'Erledigt' : 'Offen', people,
          task.dueDate && `Fällig: ${dateText(task.dueDate)}`,
          task.state === 'offen' && task.dueDate && task.dueDate < today && 'überfällig',
        ].filter(Boolean).join(' · '),
        ...(task.description ? [task.description] : []),
      ];
    }),
  ]);

  return {
    title: projectName ? `Aufgaben · ${projectName}` : 'Aufgaben',
    filename: ['Aufgaben', projectName, today].filter(Boolean).join('-'),
    lines: [taskCount(tasks.length), selection, ...(rows.length ? rows : ['Keine Aufgaben für diese Auswahl.'])],
  };
}

export function templateReport(template: TaskTemplate): Report {
  const items = [...template.items].sort((a, b) => b.daysBefore - a.daysBefore);
  return {
    title: template.title,
    filename: `Checkliste-${template.title}`,
    lines: [`Checkliste · ${taskCount(items.length)}`, '', ...items.flatMap((item) => {
      const days = Math.abs(item.daysBefore);
      const when = days === 0 ? 'Am Tag der Aktion' :
        `${days} ${days === 1 ? 'Tag' : 'Tage'} ${item.daysBefore > 0 ? 'vorher' : 'danach'}`;
      const people = peopleFor(item).map((person) => person.name).join(', ');
      return [`[ ] ${item.title}`, [when, people].filter(Boolean).join(' · '),
        ...(item.description ? [item.description] : []), ''];
    })],
  };
}
