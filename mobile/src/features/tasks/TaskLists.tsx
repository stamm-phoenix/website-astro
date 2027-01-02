import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'nitro-ui-renderer';
import type { StaffProtokoll } from 'api/lib/protokolle-model';
import { request } from '../../connection/api';
import { Button, Copy } from '../../ui/controls';
import { useDesign } from '../../ui/design';
import { GroupItem } from '../../ui/Group';
import { useTap } from '../../ui/useTap';
import { Choice, Field } from './TaskFields';
import { dateText, deadlineLabel, dueSoon, peopleFor, selectSuggestions, taskPath, type Overview, type ProjectFilter, type Task } from './model';

export function TaskList({ tasks, overview, busy, onEdit, onToggle, onRemove, onProtocol }: {
  tasks: Task[];
  overview: Overview;
  busy: boolean;
  onEdit: (task: Task) => void;
  onToggle?: (task: Task) => void;
  onRemove: (task: Task) => void;
  onProtocol?: (id: number) => void;
}): ReactNode {
  return (
    <View>
      {tasks.map((task, index) => (
        <GroupItem key={task.id} isFirst={index === 0} isLast={index === tasks.length - 1}>
          <TaskRow task={task} project={overview.projects.find((item) => item.id === task.projectId)?.title}
            busy={busy} onEdit={() => onEdit(task)} onToggle={onToggle && (() => onToggle(task))}
            onRemove={() => onRemove(task)} onProtocol={onProtocol} />
        </GroupItem>
      ))}
    </View>
  );
}

function TaskRow({ task, project, busy, onEdit, onToggle, onRemove, onProtocol }: {
  task: Task;
  project?: string;
  busy: boolean;
  onEdit: () => void;
  onToggle?: () => void;
  onRemove: () => void;
  onProtocol?: (id: number) => void;
}): ReactNode {
  const design = useDesign();
  const [actions, setActions] = useState(false);
  const completed = task.state === 'erledigt';
  const protocolId = task.protokollId;
  const suggestion = task.state === 'vorschlag';
  const due = task.dueDate ? deadlineLabel(task.dueDate, completed) : 'Ohne Frist';
  const people = peopleFor(task).map((person) => person.name).join(', ');
  const gestures = useTap(() => { if (!busy) onEdit(); });
  return (
    <View layout={{ gap: 6, paddingVertical: 8, paddingHorizontal: design.rowInset }}>
      <View gestureRecognizers={gestures} layout={{ gap: 4, paddingVertical: 8, minHeight: 48 }}>
        <Copy kind="strong" color={completed ? 'muted' : 'text'}>{task.title}</Copy>
        <Copy kind="meta">{`Projekt: ${project ?? 'Ohne Projekt'}`}</Copy>
        {people && <Copy kind="meta">{`Zuständig: ${people}`}</Copy>}
        <Copy kind="meta" color={dueSoon(task) ? 'danger' : 'muted'}>{due}</Copy>
        {suggestion && task.quote && <Copy kind="meta">{`Fundstelle: ${task.quote}`}</Copy>}
        {task.description && <Copy>{task.description}</Copy>}
        {task.protokollPunkt && <Copy kind="meta">{task.protokollPunkt}</Copy>}
      </View>
      {!busy && (
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          {protocolId && onProtocol && <Button label="Protokoll öffnen" variant="text" onPress={() => onProtocol(protocolId)} />}
          {onToggle && <Button label={completed ? 'Wieder öffnen' : 'Erledigen'} variant="text" onPress={onToggle} />}
          {suggestion ? (
            <>
              <Button label="Prüfen" variant="text" onPress={onEdit} />
              <Button label="Ablehnen" variant="text" onPress={onRemove} />
            </>
          ) : <Button label="Mehr" variant="text" onPress={() => setActions(!actions)} />}
        </View>
      )}
      {!busy && actions && (
        <View layout={{ gap: 4 }}>
          <Button label="Aufgabe bearbeiten" variant="text" onPress={onEdit} />
          <Button label="Aufgabe löschen" variant="text" onPress={onRemove} />
          <Button label="Schließen" variant="text" onPress={() => setActions(false)} />
        </View>
      )}
    </View>
  );
}

export function TaskFilters({ overview, own, project, onOwn, onProject }: {
  overview: Overview;
  own: boolean;
  project: ProjectFilter;
  onOwn: (value: boolean) => void;
  onProject: (value: ProjectFilter) => void;
}): ReactNode {
  const [expanded, setExpanded] = useState(false);
  const count = Number(own) + Number(project !== 'alle');
  return (
    <View layout={{ gap: 8 }}>
      <Button label={count ? `Filter (${count} aktiv)` : 'Filter'}
        variant={expanded ? 'tonal' : 'text'} onPress={() => setExpanded(!expanded)} />
      {expanded && (
        <>
          <Button label={`Nur mir zugewiesen · ${own ? 'An' : 'Aus'}`}
            variant={own ? 'filled' : 'tonal'} onPress={() => onOwn(!own)} />
          <Choice label="Projekt" value={project} options={[
            { id: 'alle', title: 'Alle Projekte' }, { id: null, title: 'Ohne Projekt' }, ...overview.projects,
          ]} onChange={onProject} />
        </>
      )}
    </View>
  );
}

interface RecognitionResult {
  count: number;
  assignmentUnavailable?: boolean;
}

export interface SuggestionFilters {
  sourceId: string;
  query: string;
  project: ProjectFilter;
  own: boolean;
}

export function Suggestions({ overview, filters, busy, onFilters, onReview, onReject, onRefresh }: {
  overview: Overview;
  filters: SuggestionFilters;
  onFilters: (filters: SuggestionFilters) => void;
  busy: boolean;
  onReview: (task: Task) => void;
  onReject: (task: Task) => void;
  onRefresh: () => void;
}): ReactNode {
  const [protocols, setProtocols] = useState<StaffProtokoll[]>([]);
  const { sourceId, query, project, own } = filters;
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [protocolError, setProtocolError] = useState<string | null>(null);
  const [recognition, setRecognition] = useState<{ text: string; error?: boolean } | null>(null);
  const [recognizing, setRecognizing] = useState(false);
  const recognitionController = useRef<AbortController | null>(null);
  const recognitionVersion = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setProtocolError(null);
    void request<{ items: StaffProtokoll[] }>('/api/intern/pflege/protokolle', { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      setProtocols(result.items.filter((item) =>
        ['Freigegeben', 'Verschickt', 'Archiv'].includes(item.status) && !item.changedSinceApproval
      ).sort((a, b) => b.date.localeCompare(a.date)));
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setProtocolError(error instanceof Error ? error.message : 'Protokolle konnten nicht geladen werden.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => () => recognitionController.current?.abort(), []);

  const source = protocols.find((item) => item.id === sourceId);
  const suggestions = selectSuggestions(overview, sourceId, project, own);
  const options = protocols.map((item) => ({
    id: item.id,
    title: `${item.date ? dateText(item.date) : 'Datum offen'} · ${item.title.replace(/^(?:\d{4}-\d{2}-\d{2}|YYYY-MM-DD)[_ -]+/, '').replace(/_/g, ' ')} · ${item.status}`,
    search: `${item.date} ${item.fileName}`,
  })).filter((item) => item.id === sourceId ||
    `${item.title} ${item.search}`.toLocaleLowerCase('de').includes(query.trim().toLocaleLowerCase('de')));

  function clearRecognition(): void {
    recognitionVersion.current++;
    setRecognition(null);
  }

  async function recognize(): Promise<void> {
    if (!source || recognitionController.current || busy) return;
    const controller = new AbortController();
    recognitionController.current = controller;
    setRecognizing(true);
    clearRecognition();
    const version = recognitionVersion.current;
    try {
      const result = await request<RecognitionResult>(`${taskPath}/protokolle/${encodeURIComponent(source.id)}/erkennen`, {
        method: 'POST', body: { etag: source.etag }, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      onRefresh();
      if (version !== recognitionVersion.current) return;
      const text = result.count === 0 ? 'Keine neuen Aufgabenvorschläge gefunden.' :
        result.count === 1 ? '1 neuer Vorschlag erkannt.' : `${result.count} neue Vorschläge erkannt.`;
      setRecognition({ text: text + (result.assignmentUnavailable ? ' Personen konnten nicht automatisch zugeordnet werden.' : '') });
    } catch (error) {
      if (!controller.signal.aborted && version === recognitionVersion.current) setRecognition({
        text: error instanceof Error ? error.message : 'Aufgabenerkennung fehlgeschlagen.', error: true,
      });
    } finally {
      recognitionController.current = null;
      if (!controller.signal.aborted) {
        setRecognizing(false);
        setAttempt((value) => value + 1);
      }
    }
  }

  return (
    <View layout={{ gap: 12 }}>
      <Copy kind="strong">Aufgaben aus Protokollen</Copy>
      {loading && <Copy kind="meta">Protokolle werden geladen …</Copy>}
      {protocolError && <>
        <Copy color="danger">{protocolError}</Copy>
        <Button label="Protokolle neu laden" variant="text" onPress={() => setAttempt((value) => value + 1)} />
      </>}
      <Field label="Protokoll suchen" placeholder="Datum oder Titel" text={query} onChange={(value) => onFilters({ ...filters, query: value })} />
      <Choice label="Protokoll" value={sourceId} options={[{ id: '', title: 'Alle Protokolle' }, ...options]}
        onChange={(id) => { clearRecognition(); onFilters({ ...filters, sourceId: id }); }} />
      {!overview.extractionConfigured
        ? <Copy kind="meta">Die automatische Erkennung ist nicht eingerichtet.</Copy>
        : recognizing ? <Copy kind="meta">Das Protokoll wird ausgewertet …</Copy>
          : source && !busy ? <Button label="Aufgaben erkennen" onPress={() => void recognize()} />
            : <Copy kind="meta">Wähle zuerst ein Protokoll.</Copy>}
      {recognition && <>
        <Copy color={recognition.error ? 'danger' : 'muted'}>{recognition.text}</Copy>
        <Button label="Ergebnis ausblenden" variant="text" onPress={clearRecognition} />
      </>}
      <TaskFilters overview={overview} own={own} project={project}
        onOwn={(value) => { clearRecognition(); onFilters({ ...filters, own: value }); }}
        onProject={(value) => { clearRecognition(); onFilters({ ...filters, project: value }); }} />
      <Copy kind="meta">{suggestions.length === 1 ? '1 Vorschlag' : `${suggestions.length} Vorschläge`}</Copy>
      <TaskList tasks={suggestions} overview={overview} busy={busy || recognizing}
        onEdit={(task) => { clearRecognition(); onReview(task); }}
        onRemove={(task) => { clearRecognition(); onReject(task); }} />
    </View>
  );
}
