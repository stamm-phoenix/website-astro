import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, View } from 'nitro-ui-renderer';
import type { TaskProject, TaskTemplate, TemplateItem } from 'api/lib/aufgaben-model';
import { request } from '../../connection/api';
import { Button, Copy } from '../../ui/controls';
import { useBack } from '../../ui/useBack';
import { Choice, EditorActions, Field, PeopleField, useTaskDirectory } from './TaskFields';
import { dateText, parseDate, peopleFor, taskToday, templateItems, type Overview, type TemplateDraft } from './model';

interface FormProps {
  error: string | null;
  saving: boolean;
  onClose: () => void;
}

type EventOption = { id: string; title: string; keineAktion?: boolean };

export function ProjectEditor({ target, error, saving, onClose, onSave }: FormProps & {
  target: TaskProject | null;
  onSave: (title: string, campflowId: string) => void;
}): ReactNode {
  const [title, setTitle] = useState(target?.title ?? '');
  const [titleKey, setTitleKey] = useState(0);
  const [campflowId, setCampflowId] = useState(target?.campflowId ?? '');
  const [events, setEvents] = useState<EventOption[]>([]);
  const [eventError, setEventError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [validation, setValidation] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void request<EventOption[]>('/api/intern/aktionen', { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) {
        setEvents(result.filter((event) => !event.keineAktion || event.id === target?.campflowId));
        setEventError(false);
      }
    }).catch(() => {
      if (!controller.signal.aborted) setEventError(true);
    });
    return () => controller.abort();
  }, [target?.campflowId, attempt]);

  function cancel(): void {
    if (saving) return;
    if (title !== (target?.title ?? '') || campflowId !== (target?.campflowId ?? '')) setDiscard(true);
    else onClose();
  }
  useBack(true, cancel);
  const options = [{ id: '', title: 'Ohne Aktion' }, ...events];
  if (campflowId && !options.some((event) => event.id === campflowId))
    options.push({ id: campflowId, title: 'Verknüpfte Aktion' });

  return (
    <View layout={{ gap: 16 }}>
      <Copy kind="heading">{target ? 'Projekt bearbeiten' : 'Projekt anlegen'}</Copy>
      <Field key={titleKey} label="Titel" text={title} onChange={(value) => { setTitle(value); setValidation(null); }} />
      <Choice label="Aktion" value={campflowId} options={options} onChange={(id) => {
        setCampflowId(id);
        const event = events.find((item) => item.id === id);
        if (!title.trim() && event) {
          setTitle(event.title);
          setTitleKey((key) => key + 1);
        }
      }} key={target?.id ?? 'new'} />
      {eventError && <Button label="Aktionen erneut laden" variant="text" onPress={() => setAttempt((value) => value + 1)} />}
      <EditorActions saving={saving} discard={discard} error={validation ?? error}
        onCancel={cancel} onKeep={() => setDiscard(false)} onClose={onClose} onSave={() => {
          if (!title.trim() || title.trim().length > 200) {
            setValidation('Bitte gib einen Titel mit 1 bis 200 Zeichen ein.');
            return;
          }
          void Keyboard.dismiss().catch(() => {});
          onSave(title.trim(), campflowId);
        }} />
    </View>
  );
}

interface TemplateRow extends TemplateDraft {
  query: string;
}

function draft(key: number, item?: TemplateItem): TemplateRow {
  return {
    key, title: item?.title ?? '', description: item?.description ?? '', people: item ? peopleFor(item) : [],
    days: String(item?.daysBefore ?? 0), query: '',
  };
}

export function TemplateEditor({ target, error, saving, onClose, onSave }: FormProps & {
  target: TaskTemplate | null;
  onSave: (title: string, items: TemplateItem[]) => void;
}): ReactNode {
  const [title, setTitle] = useState(target?.title ?? '');
  const [items, setItems] = useState<TemplateRow[]>(() => target?.items.map((item, index) => draft(index, item)) ?? [draft(0)]);
  const nextId = useRef(items.length);
  const [discard, setDiscard] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);
  const directory = useTaskDirectory();
  const initialDraft = useRef(JSON.stringify(items));

  function change(key: number, fields: Partial<TemplateRow>): void {
    setItems((current) => current.map((item) => item.key === key ? { ...item, ...fields } : item));
    setValidation(null);
  }

  function cancel(): void {
    if (saving) return;
    if (title !== (target?.title ?? '') || JSON.stringify(items) !== initialDraft.current) setDiscard(true);
    else onClose();
  }
  useBack(true, cancel);

  function save(): void {
    try {
      if (!title.trim() || title.trim().length > 200) throw new Error('Bitte gib einen Titel mit 1 bis 200 Zeichen ein.');
      if (items.some((item) => item.query.trim())) throw new Error('Füge eingegebene Personen hinzu oder leere das Suchfeld.');
      const validated = templateItems(items);
      setValidation(null);
      void Keyboard.dismiss().catch(() => {});
      onSave(title.trim(), validated);
    } catch (e) {
      setValidation(e instanceof Error ? e.message : 'Bitte prüfe deine Eingaben.');
    }
  }

  return (
    <View layout={{ gap: 18 }}>
      <Copy kind="heading">{target ? 'Vorlage bearbeiten' : 'Vorlage anlegen'}</Copy>
      <Field label="Titel der Vorlage" text={title} onChange={(value) => { setTitle(value); setValidation(null); }} />
      {items.map((item, index) => (
        <View key={item.key} layout={{ gap: 8 }}>
          <Copy kind="strong">{`Aufgabe ${index + 1}`}</Copy>
          <Field label="Titel" text={item.title} onChange={(value) => change(item.key, { title: value })} />
          <Field label="Beschreibung" text={item.description} onChange={(value) => change(item.key, { description: value })} multiline />
          <Field label="Tage vor der Aktion (negativ für danach)" text={item.days} onChange={(value) => change(item.key, { days: value })} />
          <PeopleField people={item.people} directory={directory} query={item.query}
            onQuery={(query) => change(item.key, { query })} onChange={(people) => change(item.key, { people })} />
          {items.length > 1 && <Button label="Aufgabe aus Vorlage entfernen" variant="text"
            onPress={() => setItems((current) => current.filter((entry) => entry.key !== item.key))} />}
        </View>
      ))}
      {items.length < 50 && <Button label="Aufgabe hinzufügen" variant="tonal" onPress={() => {
        const key = nextId.current++;
        setItems((current) => [...current, draft(key)]);
      }} />}
      <EditorActions saving={saving} discard={discard} error={validation ?? error}
        onCancel={cancel} onKeep={() => setDiscard(false)} onClose={onClose} onSave={save} />
    </View>
  );
}

export function ChecklistEditor({ overview, initialProject, error, saving, onClose, onSave }: FormProps & {
  overview: Overview;
  initialProject: number | null;
  onSave: (projectId: number, template: TaskTemplate, date: string) => void;
}): ReactNode {
  const dateDefault = useRef(dateText(taskToday())).current;
  const [date, setDate] = useState(dateDefault);
  const [projectId, setProjectId] = useState(initialProject);
  const initialTemplate = overview.templates[0]?.id ?? null;
  const [templateId, setTemplateId] = useState<number | null>(initialTemplate);
  const [discard, setDiscard] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);

  function cancel(): void {
    if (saving) return;
    if (projectId !== initialProject || templateId !== initialTemplate || date !== dateDefault) setDiscard(true);
    else onClose();
  }
  useBack(true, cancel);

  function save(): void {
    try {
      const template = overview.templates.find((item) => item.id === templateId);
      if (projectId === null || !overview.projects.some((item) => item.id === projectId)) throw new Error('Wähle ein Projekt.');
      if (!template) throw new Error('Wähle eine Vorlage.');
      const parsed = parseDate(date);
      if (!parsed) throw new Error('Gib das Datum der Aktion ein.');
      setValidation(null);
      void Keyboard.dismiss().catch(() => {});
      onSave(projectId, template, parsed);
    } catch (e) {
      setValidation(e instanceof Error ? e.message : 'Bitte prüfe deine Eingaben.');
    }
  }

  return (
    <View layout={{ gap: 16 }}>
      <Copy kind="heading">Checkliste aus Vorlage</Copy>
      <Choice label="Projekt" value={projectId} options={overview.projects} onChange={setProjectId} />
      <Choice label="Vorlage" value={templateId} options={overview.templates} onChange={setTemplateId} />
      {!overview.projects.length && <Copy kind="meta">Lege zuerst ein Projekt an.</Copy>}
      {!overview.templates.length && <Copy kind="meta">Lege zuerst eine Vorlage an.</Copy>}
      <Field label="Datum der Aktion" placeholder="TT.MM.JJJJ" text={date} onChange={setDate} />
      <EditorActions saving={saving} discard={discard} error={validation ?? error} saveLabel="Aufgaben anlegen"
        onCancel={cancel} onKeep={() => setDiscard(false)} onClose={onClose} onSave={save} />
    </View>
  );
}
