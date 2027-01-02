import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, ScrollViewContent, View, useKeyboardInset, useSafeAreaInsets } from 'nitro-ui-renderer';
import type { TaskProject, TaskTemplate, TemplateItem } from 'api/lib/aufgaben-model';
import { request } from '../../connection/api';
import { Button, Column, Copy } from '../../ui/controls';
import { useDesign } from '../../ui/design';
import { useTheme } from '../../ui/theme';
import { useBack } from '../../ui/useBack';
import { Workspace } from '../Workspace';
import { eventDetail } from '../events/aktionen';
import { protocolDetail } from '../office/protocols';
import { pdfAction } from '../pdf';
import type { Load } from '../model';
import { ChecklistEditor, ProjectEditor, TemplateEditor } from './PlanningEditor';
import { TaskEditor } from './TaskEditor';
import { Field } from './TaskFields';
import { Projects, Templates } from './PlanningLists';
import { Suggestions, TaskFilters, TaskList, type SuggestionFilters } from './TaskLists';
import { taskReport, templateReport } from './reports';
import {
  selectSuggestions, selectTasks, taskPath, taskUpdate,
  type Overview, type ProjectFilter, type Status, type Task, type TaskInput,
} from './model';

type Area = 'list' | 'projects' | 'templates' | 'suggestions';
type Editor = { kind: 'task'; target: Task | null } | { kind: 'project'; target: TaskProject | null }
  | { kind: 'template'; target: TaskTemplate | null } | { kind: 'checklist' };
type Confirmation = { kind: 'task' | 'suggestion'; target: Task } | { kind: 'project'; target: TaskProject };

const areas = { list: 'Aufgaben', projects: 'Projekte', templates: 'Vorlagen', suggestions: 'Aufgabenvorschläge' };
const statuses: { key: Status; label: string }[] = [
  { key: 'alle', label: 'Alle' }, { key: 'offen', label: 'Offen' }, { key: 'erledigt', label: 'Erledigt' },
];
let preferredPresentation: 'list' | 'kanban' = 'list';

function problem(error: unknown): string {
  return error instanceof Error ? error.message : 'Die Anfrage ist fehlgeschlagen.';
}

function projectExists(overview: Overview, selected: ProjectFilter): boolean {
  return typeof selected !== 'number' || overview.projects.some((item) => item.id === selected);
}

function Tasks({ userId }: { userId: string }): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [area, setArea] = useState<Area>('list');
  const [presentation, setPresentation] = useState(preferredPresentation);
  const [status, setStatus] = useState<Status>('offen');
  const [project, setProject] = useState<ProjectFilter>('alle');
  const [own, setOwn] = useState(false);
  const [search, setSearch] = useState('');
  const [suggestionFilters, setSuggestionFilters] = useState<SuggestionFilters>({
    sourceId: '', query: '', project: 'alle', own: false,
  });
  const [searchKey, setSearchKey] = useState(0);
  const [detail, setDetail] = useState<{ load: Load } | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [editorRevision, setEditorRevision] = useState(0);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [undo, setUndo] = useState<Task | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const lock = useRef(false);
  const lifetime = useRef<AbortController | null>(null);

  async function load(signal: AbortSignal): Promise<Overview | null> {
    setLoading(true);
    try {
      const current = await request<Overview>(taskPath, { signal });
      if (signal.aborted) return null;
      setOverview(current);
      setProject((selected) => projectExists(current, selected) ? selected : 'alle');
      setSuggestionFilters((filters) => projectExists(current, filters.project) ? filters : { ...filters, project: 'alle' });
      return current;
    } catch (e) {
      if (!signal.aborted) setError(problem(e));
      return null;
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

  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => {
      setNotice(null);
      setUndo(null);
    }, 10_000);
    return () => clearTimeout(timeout);
  }, [notice, undo]);

  function apply(updated: Task): void {
    setOverview((current) => current && {
      ...current, tasks: current.tasks.map((task) => task.id === updated.id ? updated : task),
    });
  }

  function mutate(action: (signal: AbortSignal) => Promise<void>): void {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || lock.current || loading) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    setUndo(null);
    void action(signal).catch((e: unknown) => {
      if (!signal.aborted) setError(problem(e));
    }).finally(() => {
      lock.current = false;
      if (!signal.aborted) setBusy(false);
    });
  }

  function toggle(task: Task, restoring = false): void {
    mutate(async (signal) => {
      const done = task.state === 'offen';
      const updated = await request<Task>(`${taskPath}/${task.id}`, {
        method: 'PUT', body: taskUpdate(task, task, done), signal,
      });
      if (signal.aborted) return;
      apply(updated);
      setUndo(restoring ? null : updated);
      setNotice(restoring ? 'Änderung rückgängig gemacht.' : done ? 'Aufgabe erledigt.' : 'Aufgabe wieder geöffnet.');
    });
  }

  async function saved(message: string, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    setEditor(null);
    setConfirm(null);
    setNotice(message);
    const fresh = await load(signal);
    if (!signal.aborted && !fresh) setError('Änderung gespeichert. Die Liste konnte nicht neu geladen werden.');
  }

  function saveTask(input: TaskInput, newProjectTitle?: string): void {
    if (editor?.kind !== 'task') return;
    const task = editor.target;
    mutate(async (signal) => {
      if (!task || task.state === 'vorschlag') {
        await request<void>(task ? `${taskPath}/${task.id}/entscheidung` : taskPath, {
          method: 'POST', body: task ? { ...input, action: 'annehmen', etag: task.etag, newProjectTitle } : input, signal,
        });
        await saved(task ? 'Aufgabe angenommen.' : 'Aufgabe angelegt.', signal);
      } else {
        const updated = await request<Task>(`${taskPath}/${task.id}`, {
          method: 'PUT', body: taskUpdate(input, task, task.state === 'erledigt'), signal,
        });
        if (signal.aborted) return;
        apply(updated);
        setEditor(null);
        setNotice('Aufgabe gespeichert.');
      }
    });
  }

  function saveProject(title: string, campflowId: string): void {
    if (editor?.kind !== 'project') return;
    const item = editor.target;
    mutate(async (signal) => {
      await request(item ? `${taskPath}/projekte/${item.id}` : `${taskPath}/projekte`, {
        method: item ? 'PUT' : 'POST', body: { title, campflowId, etag: item?.etag }, signal,
      });
      await saved('Projekt gespeichert.', signal);
    });
  }

  function saveTemplate(title: string, items: TemplateItem[]): void {
    if (editor?.kind !== 'template') return;
    const item = editor.target;
    mutate(async (signal) => {
      await request(item ? `${taskPath}/vorlagen/${item.id}` : `${taskPath}/vorlagen`, {
        method: item ? 'PUT' : 'POST', body: { title, items, etag: item?.etag }, signal,
      });
      await saved('Vorlage gespeichert.', signal);
    });
  }

  function saveChecklist(projectId: number, template: TaskTemplate, date: string): void {
    mutate(async (signal) => {
      const { count } = await request<{ count: number }>(`${taskPath}/checkliste`, {
        method: 'POST', body: { projectId, templateId: template.id, date, etag: template.etag }, signal,
      });
      await saved(count ? `${count} ${count === 1 ? 'Aufgabe' : 'Aufgaben'} aus der Vorlage angelegt.`
        : 'Diese Vorlage wurde für das Projekt bereits angewendet.', signal);
    });
  }

  function remove(): void {
    if (!confirm) return;
    const { kind, target } = confirm;
    mutate(async (signal) => {
      if (kind === 'suggestion') {
        await request(`${taskPath}/${target.id}/entscheidung`, {
          method: 'POST', body: { action: 'ablehnen', etag: target.etag }, signal,
        });
      } else await request(`${taskPath}/${kind === 'project' ? 'projekte/' : ''}${target.id}`, {
        method: 'DELETE', etag: target.etag, signal,
      });
      await saved(kind === 'project' ? 'Projekt gelöscht.' : kind === 'task' ? 'Aufgabe gelöscht.' : 'Vorschlag abgelehnt.', signal);
    });
  }

  function openEditor(next: Editor): void {
    if (busy || loading || lock.current) return;
    setError(null);
    setNotice(null);
    setUndo(null);
    setEditor(next);
  }

  function closeEditor(): void {
    if (busy) return;
    setError(null);
    setEditor(null);
  }

  function openConfirm(next: Confirmation): void {
    if (busy || loading || lock.current) return;
    setError(null);
    setNotice(null);
    setUndo(null);
    setConfirm(next);
  }

  function leave(): void {
    if (busy) return;
    setError(null);
    setNotice(null);
    setUndo(null);
    if (confirm) setConfirm(null);
    else {
      setSuggestionFilters({ sourceId: '', query: '', project: 'alle', own: false });
      setArea('list');
    }
  }
  useBack(!editor && !detail && (area !== 'list' || confirm !== null), leave);

  function refresh(): void {
    const signal = lifetime.current?.signal;
    if (!signal || busy || loading || lock.current) return;
    setError(null);
    void load(signal);
  }

  async function reloadTarget(): Promise<void> {
    const signal = lifetime.current?.signal;
    if (!signal || busy || loading || lock.current) return;
    setError(null);
    const fresh = await load(signal);
    if (!fresh) return;
    if (editor?.kind === 'task' && editor.target) {
      const current = editor.target;
      const target = fresh.tasks.find((item) => item.id === current.id);
      setEditor(target && (current.state === 'vorschlag' ? target.state === 'vorschlag' :
        target.state === 'offen' || target.state === 'erledigt') ? { kind: 'task', target } : null);
      setEditorRevision((value) => value + 1);
    } else if (editor?.kind === 'project' && editor.target) {
      const target = fresh.projects.find((item) => item.id === editor.target?.id);
      setEditor(target ? { kind: 'project', target } : null);
      setEditorRevision((value) => value + 1);
    } else if (editor?.kind === 'template' && editor.target) {
      const target = fresh.templates.find((item) => item.id === editor.target?.id);
      setEditor(target ? { kind: 'template', target } : null);
      setEditorRevision((value) => value + 1);
    }
    if (confirm?.kind === 'project') {
      const target = fresh.projects.find((item) => item.id === confirm.target.id);
      setConfirm(target ? { kind: 'project', target } : null);
    } else if (confirm) {
      const target = fresh.tasks.find((item) => item.id === confirm.target.id);
      setConfirm(target && target.state === confirm.target.state ? { kind: confirm.kind, target } : null);
    }
  }

  function openArea(next: Area): void {
    setArea(next);
    setError(null);
    setNotice(null);
    setUndo(null);
  }

  const unavailable = busy || loading;
  const filtered = overview ? selectTasks(overview, 'alle', project, own, search) : [];
  const count = { alle: filtered.length, offen: filtered.filter((task) => task.state === 'offen').length,
    erledigt: filtered.filter((task) => task.state === 'erledigt').length };
  const visible = status === 'alle' ? filtered : filtered.filter((task) => task.state === status);
  const suggestions = overview ? selectSuggestions(overview).length : 0;
  const editorProps = { error, saving: unavailable, onClose: closeEditor };

  function exportReport(report: ReturnType<typeof taskReport>): void {
    mutate(async (signal) => {
      const result = await pdfAction('PDF speichern', report.title, report.filename, report.lines).run({});
      if (!signal.aborted && typeof result === 'string') setNotice(result);
    });
  }

  function renderTasks(tasks: Task[]): ReactNode {
    if (!overview || !tasks.length) return null;
    return <TaskList tasks={tasks} overview={overview} busy={unavailable} onToggle={toggle}
      onEdit={(target) => openEditor({ kind: 'task', target })}
      onRemove={(target) => openConfirm({ kind: 'task', target })}
      onProtocol={(id) => setDetail({ load: () => protocolDetail(id, overview.login) })} />;
  }

  if (detail) return <Workspace load={detail.load} onBack={() => setDetail(null)} />;

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.page }}>
      <ScrollView key={editor ? `${editor.kind}-${editorRevision}` : confirm ? 'confirm' : area} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{
          paddingTop: 16 + (editor || area !== 'list' || confirm ? insets.top : 0),
          paddingBottom: 24 + insets.bottom + (editor || area === 'suggestions' || area === 'list' ? keyboard : 0),
          paddingLeft: design.gutter + insets.left,
          paddingRight: design.gutter + insets.right,
        }}>
          <Column>
            <View layout={{ gap: 12 }}>
              {editor?.kind === 'task' && overview && <TaskEditor {...editorProps} task={editor.target}
                projects={overview.projects} onSave={saveTask} />}
              {editor?.kind === 'project' && <ProjectEditor {...editorProps} target={editor.target} onSave={saveProject} />}
              {editor?.kind === 'template' && <TemplateEditor {...editorProps} target={editor.target} onSave={saveTemplate} />}
              {editor?.kind === 'checklist' && overview && <ChecklistEditor {...editorProps} overview={overview}
                initialProject={typeof project === 'number' ? project : null} onSave={saveChecklist} />}
              {editor && error?.includes('wurde geändert') && !unavailable &&
                <Button label="Aktuelle Fassung laden" variant="text" onPress={() => void reloadTarget()} />}
              {confirm && (
                <>
                  <Copy kind="heading">{`${confirm.kind === 'project' ? 'Projekt' : confirm.kind === 'suggestion' ? 'Vorschlag' : 'Aufgabe'} „${confirm.target.title}“ ${confirm.kind === 'suggestion' ? 'ablehnen' : 'löschen'}?`}</Copy>
                  {confirm.kind === 'project' && <Copy>Die Aufgaben bleiben ohne Projekt erhalten.</Copy>}
                  {confirm.kind === 'suggestion' && <Copy>Der Vorschlag wird nicht als Aufgabe übernommen.</Copy>}
                  {error && <Copy color="danger">{error}</Copy>}
                  {unavailable ? <Copy kind="meta">Wird gespeichert …</Copy> : (
                    <>
                      <Button label={confirm.kind === 'suggestion' ? 'Ablehnen' : 'Löschen'} onPress={remove} />
                      {error && <Button label="Aktuelle Fassung laden" variant="text" onPress={() => void reloadTarget()} />}
                      <Button label="Abbrechen" variant="text" onPress={leave} />
                    </>
                  )}
                </>
              )}
              {!editor && !confirm && (
                <>
                  {area !== 'list' && <>
                    <Button label="Zur Aufgabenliste" variant="text" onPress={leave} />
                    <Copy kind="heading">{areas[area]}</Copy>
                  </>}
                  {error && <Copy color="danger">{error}</Copy>}
                  {loading && <Copy kind="meta">Aufgaben werden geladen …</Copy>}
                  {busy && !loading && <Copy kind="meta">Änderung wird gespeichert …</Copy>}
                  {!unavailable && <Button label={overview ? 'Neu laden' : 'Erneut versuchen'} variant="text" onPress={refresh} />}
                  {overview && area === 'list' && (
                    <>
                      <Button label="Aufgabe anlegen" onPress={() => openEditor({ kind: 'task', target: null })} />
                      {overview.projects.length > 0 && overview.templates.length > 0 &&
                        <Button label="Checkliste aus Vorlage" variant="tonal" onPress={() => openEditor({ kind: 'checklist' })} />}
                      <Button label="PDF speichern" variant="tonal"
                        onPress={() => exportReport(taskReport(visible, overview.projects, status, project, own, search))} />
                      {suggestions > 0 && <Button label={suggestions === 1 ? '1 offener Vorschlag' : `${suggestions} offene Vorschläge`}
                        variant="text" onPress={() => openArea('suggestions')} />}
                      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                        {(['list', 'kanban'] as const).map((value) => (
                          <Button key={value} label={value === 'list' ? 'Liste' : 'Kanban'}
                            variant={presentation === value ? 'filled' : 'text'}
                            onPress={() => { preferredPresentation = value; setPresentation(value); }} />
                        ))}
                      </View>
                      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                        {statuses.map(({ key, label }) => (
                          <Button key={key} label={`${label} (${count[key]})`} variant={status === key ? 'filled' : 'text'}
                            onPress={() => setStatus(key)} />
                        ))}
                      </View>
                      <TaskFilters overview={overview} own={own} project={project} onOwn={setOwn} onProject={setProject} />
                      <Field key={searchKey} label="Aufgaben suchen" placeholder="Titel oder Beschreibung" text={search} onChange={setSearch} />
                      {(search.trim() || project !== 'alle' || own || status !== 'offen') && (
                        <Button label={`Filter zurücksetzen · ${visible.length} Treffer`} variant="text" onPress={() => {
                          setSearch('');
                          setSearchKey((key) => key + 1);
                          setProject('alle');
                          setOwn(false);
                          setStatus('offen');
                        }} />
                      )}
                      {presentation === 'list' && renderTasks(visible)}
                      {presentation === 'kanban' && statuses.filter(({ key }) =>
                        key !== 'alle' && (status === 'alle' || key === status)).map(({ key, label }) => (
                        <View key={key} layout={{ gap: 8 }}>
                          <Copy kind="strong">{`${label} (${count[key]})`}</Copy>
                          {renderTasks(visible.filter((task) => task.state === key))}
                        </View>
                      ))}
                      {!loading && !visible.length && <Copy kind="meta">Keine Aufgaben in dieser Auswahl.</Copy>}
                      <Copy kind="strong">Planung und Verwaltung</Copy>
                      {(['projects', 'templates', 'suggestions'] as const).map((next) => (
                        <Button key={next} label={areas[next]} variant="tonal" onPress={() => openArea(next)} />
                      ))}
                    </>
                  )}
                  {overview && area === 'projects' && <Projects overview={overview} busy={unavailable}
                    onAdd={() => openEditor({ kind: 'project', target: null })}
                    onEdit={(target) => openEditor({ kind: 'project', target })}
                    onRemove={(target) => openConfirm({ kind: 'project', target })}
                    onEvent={(id) => setDetail({ load: () => eventDetail(id) })} />}
                  {overview && area === 'templates' && <Templates overview={overview} busy={unavailable}
                    onAdd={() => openEditor({ kind: 'template', target: null })}
                    onEdit={(target) => openEditor({ kind: 'template', target })}
                    onExport={(target) => exportReport(templateReport(target))} />}
                  {overview && area === 'suggestions' && <Suggestions overview={overview} busy={unavailable} onRefresh={refresh}
                    filters={suggestionFilters} onFilters={setSuggestionFilters}
                    onReview={(target) => openEditor({ kind: 'task', target })}
                    onReject={(target) => openConfirm({ kind: 'suggestion', target })} />}
                </>
              )}
            </View>
          </Column>
        </ScrollViewContent>
      </ScrollView>
      {!editor && !confirm && notice && (
        <Column>
          <View layout={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: design.gutter,
            paddingTop: 8, paddingBottom: 8 + insets.bottom, gap: 8 }}
            style={{ background: theme.card }}>
            <View layout={{ flex: 1 }}><Copy kind="meta">{notice}</Copy></View>
            {undo && !unavailable && <Button label="Rückgängig" variant="text" onPress={() => toggle(undo, true)} />}
          </View>
        </Column>
      )}
    </View>
  );
}

export function TasksScreen({ userId }: { userId: string }): ReactNode {
  return <Tasks key={userId} userId={userId} />;
}
