import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, ScrollViewContent, View, useKeyboardInset, useSafeAreaInsets } from 'nitro-ui-renderer';
import { request } from '../../connection/api';
import { Button, Column, Copy } from '../../ui/controls';
import { useDesign } from '../../ui/design';
import { GroupItem } from '../../ui/Group';
import { useTheme } from '../../ui/theme';
import { TaskEditor } from './TaskEditor';
import {
  deadlineLabel, peopleFor, selectTasks, taskPath, taskUpdate,
  type Overview, type ProjectFilter, type Status, type Task, type TaskInput,
} from './model';

const statuses: { key: Status; label: string }[] = [
  { key: 'offen', label: 'Offen' },
  { key: 'erledigt', label: 'Erledigt' },
  { key: 'alle', label: 'Alle' },
];

function problem(error: unknown): string {
  return error instanceof Error ? error.message : 'Die Anfrage ist fehlgeschlagen.';
}

function TaskRow({ task, project, busy, onEdit, onToggle }: {
  task: Task;
  project?: string;
  busy: boolean;
  onEdit: () => void;
  onToggle: () => void;
}): ReactNode {
  const design = useDesign();
  const due = task.dueDate ? deadlineLabel(task.dueDate, task.state === 'erledigt') : null;
  const detail = [project, peopleFor(task).map((person) => person.name).join(', ')].filter(Boolean).join(' · ');
  return (
    <View layout={{ gap: 6, paddingVertical: 14, paddingHorizontal: design.rowInset }}>
      <Copy kind="strong" color={task.state === 'erledigt' ? 'muted' : 'text'}>{task.title}</Copy>
      {detail !== '' && <Copy kind="meta">{detail}</Copy>}
      {due && <Copy kind="meta" color={due.endsWith('überfällig') ? 'danger' : 'muted'}>{due}</Copy>}
      {!busy && (
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          <Button label={task.state === 'offen' ? 'Erledigen' : 'Wieder öffnen'} variant="text" onPress={onToggle} />
          <Button label="Bearbeiten" variant="text" onPress={onEdit} />
        </View>
      )}
    </View>
  );
}

function Tasks({ userId }: { userId: string }): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [status, setStatus] = useState<Status>('offen');
  const [project, setProject] = useState<ProjectFilter>('alle');
  const [own, setOwn] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [editor, setEditor] = useState<Task | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const lock = useRef(false);
  const lifetime = useRef<AbortController | null>(null);

  async function load(signal: AbortSignal): Promise<void> {
    setLoading(true);
    try {
      const current = await request<Overview>(taskPath, { signal });
      if (signal.aborted) return;
      setOverview(current);
      setProject((selected) => typeof selected === 'number' && !current.projects.some((item) => item.id === selected)
        ? 'alle' : selected);
    } catch (e) {
      if (!signal.aborted) setError(problem(e));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void load(controller.signal);
    return () => controller.abort();
  }, [userId]);

  function apply(updated: Task): void {
    setOverview((current) => current && {
      ...current, tasks: current.tasks.map((task) => task.id === updated.id ? updated : task),
    });
  }

  async function mutate(action: (signal: AbortSignal) => Promise<void>): Promise<void> {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || lock.current || loading) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action(signal);
    } catch (e) {
      if (!signal.aborted) setError(problem(e));
    } finally {
      lock.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  function toggle(task: Task): void {
    void mutate(async (signal) => {
      const done = task.state === 'offen';
      const updated = await request<Task>(`${taskPath}/${task.id}`, {
        method: 'PUT', body: taskUpdate(task, task, done), signal,
      });
      if (signal.aborted) return;
      apply(updated);
      setNotice(done ? 'Aufgabe erledigt.' : 'Aufgabe wieder geöffnet.');
    });
  }

  function save(input: TaskInput): void {
    if (!editor) return;
    void mutate(async (signal) => {
      if (editor === 'new') {
        await request<void>(taskPath, { method: 'POST', body: input, signal });
        if (signal.aborted) return;
        setEditor(null);
        setNotice('Aufgabe angelegt.');
        await load(signal);
      } else {
        const updated = await request<Task>(`${taskPath}/${editor.id}`, {
          method: 'PUT', body: taskUpdate(input, editor, editor.state === 'erledigt'), signal,
        });
        if (signal.aborted) return;
        apply(updated);
        setEditor(null);
        setNotice('Aufgabe gespeichert.');
      }
    });
  }

  function openEditor(task: Task | 'new'): void {
    if (busy || loading || lock.current) return;
    setError(null);
    setNotice(null);
    setEditor(task);
  }

  function closeEditor(): void {
    if (busy) return;
    setError(null);
    setEditor(null);
  }

  function refresh(): void {
    const signal = lifetime.current?.signal;
    if (!signal || busy || loading || lock.current) return;
    setError(null);
    void load(signal);
  }

  const tasks = overview ? selectTasks(overview, status, project, own) : [];
  const filterCount = Number(own) + Number(project !== 'alle');

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.page }}>
      <ScrollView key={editor ? 'editor' : 'list'} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{
          paddingTop: 16 + (editor ? insets.top : 0),
          paddingBottom: 24 + insets.bottom + (editor ? keyboard : 0),
          paddingLeft: design.gutter + insets.left,
          paddingRight: design.gutter + insets.right,
        }}>
          <Column>
            {editor && overview ? (
              <TaskEditor
                task={editor === 'new' ? null : editor}
                projects={overview.projects}
                error={error}
                saving={busy}
                onClose={closeEditor}
                onSave={save}
              />
            ) : (
              <View layout={{ gap: 12 }}>
                {overview && (
                  <>
                    {!busy && !loading && <Button label="Aufgabe anlegen" onPress={() => openEditor('new')} />}
                    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {statuses.map(({ key, label }) => (
                        <Button key={key} label={label} variant={status === key ? 'filled' : 'text'}
                          onPress={() => setStatus(key)} />
                      ))}
                    </View>
                    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                      <Button label={filterCount ? `Filter (${filterCount})` : 'Filter'}
                        variant={showFilters ? 'filled' : 'text'} onPress={() => setShowFilters(!showFilters)} />
                      {!loading && !busy && <Button label="Neu laden" variant="text" onPress={refresh} />}
                    </View>
                    {showFilters && (
                      <View layout={{ gap: 4 }}>
                        <Button label="Nur mir zugewiesen" variant={own ? 'filled' : 'text'}
                          onPress={() => setOwn(!own)} />
                        <Copy kind="meta">Projekt</Copy>
                        {[{ id: 'alle' as const, title: 'Alle Projekte' }, { id: null, title: 'Ohne Projekt' }, ...overview.projects]
                          .map((item) => (
                            <Button key={item.id ?? 'none'} label={item.title}
                              variant={project === item.id ? 'filled' : 'text'} onPress={() => setProject(item.id)} />
                          ))}
                      </View>
                    )}
                  </>
                )}
                {notice && <Copy kind="meta">{notice}</Copy>}
                {error && <Copy color="danger">{error}</Copy>}
                {loading && <Copy kind="meta">Aufgaben werden geladen …</Copy>}
                {busy && !loading && <Copy kind="meta">Änderung wird gespeichert …</Copy>}
                {!overview && !loading && <Button label="Erneut versuchen" onPress={refresh} />}
                {overview && !loading && tasks.length === 0 && (
                  <Copy kind="meta">{status === 'offen' ? 'Keine offenen Aufgaben in dieser Auswahl.' :
                    status === 'erledigt' ? 'Keine erledigten Aufgaben in dieser Auswahl.' : 'Keine Aufgaben in dieser Auswahl.'}</Copy>
                )}
                {tasks.length > 0 && (
                  <View>
                    {tasks.map((task, index) => (
                      <GroupItem key={task.id} isFirst={index === 0} isLast={index === tasks.length - 1}>
                        <TaskRow task={task} project={overview?.projects.find((item) => item.id === task.projectId)?.title}
                          busy={busy || loading} onEdit={() => openEditor(task)} onToggle={() => toggle(task)} />
                      </GroupItem>
                    ))}
                  </View>
                )}
              </View>
            )}
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}

export function TasksScreen({ userId }: { userId: string }): ReactNode {
  return <Tasks key={userId} userId={userId} />;
}
