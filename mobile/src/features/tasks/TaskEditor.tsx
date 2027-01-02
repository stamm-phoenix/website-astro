import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, View } from 'nitro-ui-renderer';
import type { TaskAssignment, TaskProject } from 'api/lib/aufgaben-model';
import { request } from '../../connection/api';
import { Button, Copy } from '../../ui/controls';
import { useBack } from '../../ui/useBack';
import { Choice, EditorActions, Field, PeopleField, useTaskDirectory } from './TaskFields';
import { dateText, parseDate, peopleFor, taskPath, type Task, type TaskInput } from './model';

interface EditorProps {
  task: Task | null;
  projects: TaskProject[];
  error: string | null;
  saving: boolean;
  onClose: () => void;
  onSave: (input: TaskInput, newProjectTitle?: string) => void;
}

export function TaskEditor({ task, projects, error, saving, onClose, onSave }: EditorProps): ReactNode {
  const suggestion = task?.state === 'vorschlag';
  const initialDescription = task?.description || (suggestion ? task.quote : '') || '';
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(initialDescription);
  const [date, setDate] = useState(task?.dueDate ? dateText(task.dueDate) : '');
  const [projectId, setProjectId] = useState(task?.projectId ?? null);
  const [people, setPeople] = useState(() => task ? peopleFor(task) : []);
  const [query, setQuery] = useState('');
  const [validation, setValidation] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);
  const [newProject, setNewProject] = useState(false);
  const [proposedTitle, setProposedTitle] = useState(task?.suggestedProjectTitle ?? '');
  const [assignment, setAssignment] = useState<string | null>(null);
  const [findingPerson, setFindingPerson] = useState(false);
  const assignmentEdited = useRef(false);
  const directory = useTaskDirectory();

  useEffect(() => {
    if (task?.state !== 'vorschlag') return;
    if (task.assignmentResolution === 'declined') {
      setAssignment('Keine passende Person erkannt.');
      return;
    }
    if (!task.assignee || task.assignees?.some((person) => person.login)) return;
    const controller = new AbortController();
    setFindingPerson(true);
    void request<TaskAssignment>(`${taskPath}/${task.id}/zuordnung`, {
      method: 'POST', body: { etag: task.etag }, signal: controller.signal,
    }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.assignee) {
        const match = result.assignee;
        if (!assignmentEdited.current) setPeople([...peopleFor({ assignee: match }), ...peopleFor(task).slice(1)]);
        else setAssignment(`Vorgeschlagene Zuordnung: ${match}`);
      } else setAssignment(result.unavailable ? 'Personensuche nicht verfügbar.' : 'Keine passende Person erkannt.');
    }).catch(() => {
      if (!controller.signal.aborted) setAssignment('Personensuche nicht verfügbar.');
    }).finally(() => {
      if (!controller.signal.aborted) setFindingPerson(false);
    });
    return () => controller.abort();
  }, [task]);

  function save(): void {
    if (saving || findingPerson) return;
    try {
      if (!title.trim() || title.trim().length > 200) throw new Error('Bitte gib einen Titel mit 1 bis 200 Zeichen ein.');
      if (description.trim().length > 2000) throw new Error('Die Beschreibung darf höchstens 2.000 Zeichen enthalten.');
      if (query.trim()) throw new Error('Füge die eingegebene Person hinzu oder leere das Suchfeld.');
      if (newProject && (!proposedTitle.trim() || proposedTitle.trim().length > 200))
        throw new Error('Bitte gib einen Projektnamen mit 1 bis 200 Zeichen ein.');
      const dueDate = parseDate(date);
      setValidation(null);
      void Keyboard.dismiss().catch(() => {});
      onSave({
        title: title.trim(), description: description.trim(), dueDate, projectId: newProject ? null : projectId,
        assignee: people[0]?.login || people[0]?.name || '', assignees: people,
      }, newProject ? proposedTitle.trim() : undefined);
    } catch (e) {
      setValidation(e instanceof Error ? e.message : 'Bitte prüfe deine Eingaben.');
    }
  }

  useBack(true, cancel);
  function cancel(): void {
    if (saving) return;
    const dirty = title !== (task?.title ?? '') || description !== initialDescription || newProject
      || date !== (task?.dueDate ? dateText(task.dueDate) : '') || projectId !== (task?.projectId ?? null)
      || (assignmentEdited.current && JSON.stringify(people) !== JSON.stringify(task ? peopleFor(task) : []))
      || query.trim() !== '';
    if (dirty) setDiscard(true);
    else onClose();
  }

  return (
    <View layout={{ gap: 18 }}>
      <Copy kind="heading">{suggestion ? 'Aufgabenvorschlag prüfen' : task ? 'Aufgabe bearbeiten' : 'Aufgabe anlegen'}</Copy>
      {task?.protokollPunkt && <Copy kind="meta">{task.protokollPunkt}</Copy>}
      {task?.quote && <Copy kind="meta">{`Fundstelle: ${task.quote}`}</Copy>}
      <Field label="Titel" text={title} onChange={(value) => { setTitle(value); setValidation(null); }} />
      <Field label="Beschreibung" text={description} onChange={(value) => { setDescription(value); setValidation(null); }} multiline />
      {suggestion && task.suggestedAssigneeName && <Copy kind="meta">{`Zuordnungsvorschlag: ${task.suggestedAssigneeName}`}</Copy>}
      <PeopleField people={people} directory={directory} query={query}
        onQuery={(value) => { setQuery(value); setValidation(null); }}
        onChange={(value) => {
          if (!saving) {
            assignmentEdited.current = true;
            setPeople(value);
          }
        }} />
      {findingPerson && <Copy kind="meta">Passende Person wird gesucht …</Copy>}
      {assignment && <Copy kind="meta">{assignment}</Copy>}
      <Field label="Fällig am" placeholder="TT.MM.JJJJ" text={date} onChange={(value) => { setDate(value); setValidation(null); }} />
      <Copy kind="meta">Erinnerung per Mail am Vortag und am Fälligkeitstag, nur an Stammes-Adressen.</Copy>
      {!newProject && <Choice label="Projekt" value={projectId}
        options={[{ id: null, title: 'Ohne Projekt' }, ...projects]} onChange={setProjectId} />}
      {suggestion && task.suggestedProjectTitle && (
        <Button label={newProject ? 'Vorhandenes Projekt wählen' : `Neues Projekt „${task.suggestedProjectTitle}“ anlegen`}
          variant="tonal" onPress={() => setNewProject(!newProject)} />
      )}
      {newProject && <Field label="Name des neuen Projekts" text={proposedTitle} onChange={setProposedTitle} />}
      <EditorActions saving={saving} discard={discard} error={validation ?? error}
        saveLabel={suggestion ? 'Annehmen' : task ? 'Aufgabe speichern' : 'Aufgabe anlegen'}
        onSave={save} onCancel={cancel} onKeep={() => setDiscard(false)} onClose={onClose} />
    </View>
  );
}
