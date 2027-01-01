import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, TextInput, View, useColorScheme } from 'nitro-ui-renderer';
import { request } from '../../connection/api';
import { Button, Copy } from '../../ui/controls';
import { useBack } from '../../ui/useBack';
import { useTheme } from '../../ui/theme';
import {
  dateText, matchingPeople, parseDate, peopleFor, samePerson, taskPath,
  type Person, type Project, type Task, type TaskInput,
} from './model';

interface EditorProps {
  task: Task | null;
  projects: Project[];
  error: string | null;
  saving: boolean;
  onClose: () => void;
  onSave: (input: TaskInput) => void;
}

function Field({ label, placeholder, text, multiline, onChange }: {
  label: string;
  placeholder?: string;
  text: string;
  multiline?: boolean;
  onChange: (value: string) => void;
}): ReactNode {
  const theme = useTheme();
  const scheme = useColorScheme();
  return (
    <View layout={{ gap: 6 }}>
      <Copy kind="meta">{label}</Copy>
      <TextInput
        key={scheme}
        defaultValue={text}
        placeholder={placeholder ?? label}
        multiline={multiline}
        onTextChanged={(event) => onChange(event.text)}
        layout={{ minHeight: 48, paddingHorizontal: 12 }}
        style={{ background: theme.field, cornerRadius: 12 }}
      />
    </View>
  );
}

export function TaskEditor({ task, projects, error, saving, onClose, onSave }: EditorProps): ReactNode {
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [date, setDate] = useState(task?.dueDate ? dateText(task.dueDate) : '');
  const [projectId, setProjectId] = useState(task?.projectId ?? null);
  const [people, setPeople] = useState(() => task ? peopleFor(task) : []);
  const [users, setUsers] = useState<Person[]>([]);
  const [directoryUnavailable, setDirectoryUnavailable] = useState(false);
  const [query, setQuery] = useState('');
  const [queryKey, setQueryKey] = useState(0);
  const [choosingProject, setChoosingProject] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void request<{ users: Person[]; unavailable: boolean }>(`${taskPath}/benutzer`, { signal: controller.signal })
      .then((directory) => {
        if (controller.signal.aborted) return;
        setUsers(directory.users);
        setDirectoryUnavailable(directory.unavailable);
      }).catch(() => {
        if (!controller.signal.aborted) setDirectoryUnavailable(true);
      });
    return () => controller.abort();
  }, []);

  function addPerson(person: Person): void {
    if (saving || people.length >= 20 || people.some((entry) => samePerson(entry, person))) return;
    setPeople([...people, person]);
    setQuery('');
    setQueryKey((key) => key + 1);
    setValidation(null);
  }

  function save(): void {
    try {
      if (!title.trim() || title.trim().length > 200) throw new Error('Bitte gib einen Titel mit 1 bis 200 Zeichen ein.');
      if (description.trim().length > 2000) throw new Error('Die Beschreibung darf höchstens 2.000 Zeichen enthalten.');
      if (query.trim()) throw new Error('Füge die eingegebene Person hinzu oder leere das Suchfeld.');
      const dueDate = parseDate(date);
      setValidation(null);
      void Keyboard.dismiss().catch(() => {});
      onSave({
        title: title.trim(), description: description.trim(), dueDate, projectId,
        assignee: people[0]?.login || people[0]?.name || '', assignees: people,
      });
    } catch (e) {
      setValidation(e instanceof Error ? e.message : 'Bitte prüfe deine Eingaben.');
    }
  }

  useBack(true, cancel);
  function cancel(): void {
    if (saving) return;
    const dirty = title !== (task?.title ?? '') || description !== (task?.description ?? '')
      || date !== (task?.dueDate ? dateText(task.dueDate) : '') || projectId !== (task?.projectId ?? null)
      || JSON.stringify(people) !== JSON.stringify(task ? peopleFor(task) : []) || query.trim() !== '';
    if (dirty) setDiscard(true);
    else onClose();
  }

  const project = projects.find((item) => item.id === projectId);
  const suggestions = matchingPeople(users, people, query);
  const manual = { name: query.trim(), login: '' };
  const manualAllowed = !!manual.name && manual.name.length <= 200 && !manual.name.includes('@')
    && !people.some((person) => samePerson(person, manual));
  const notice = validation ?? error;

  return (
    <View layout={{ gap: 18 }}>
      <Copy kind="heading">{task ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'}</Copy>
      <Field label="Titel" text={title} onChange={(value) => { setTitle(value); setValidation(null); }} />
      <Field label="Beschreibung" text={description} onChange={(value) => { setDescription(value); setValidation(null); }} multiline />
      <Field label="Fällig am" placeholder="TT.MM.JJJJ" text={date} onChange={(value) => { setDate(value); setValidation(null); }} />
      <View layout={{ gap: 4 }}>
        <Copy kind="meta">Projekt</Copy>
        <Button label={project?.title ?? 'Ohne Projekt'} variant="text" onPress={() => setChoosingProject(!choosingProject)} />
        {choosingProject && (
          <View layout={{ gap: 4 }}>
            {[{ id: null, title: 'Ohne Projekt' }, ...projects].map((item) => (
              <Button key={item.id ?? 'none'} label={item.title}
                variant={item.id === projectId ? 'filled' : 'text'}
                onPress={() => { setProjectId(item.id); setChoosingProject(false); }} />
            ))}
          </View>
        )}
      </View>
      <View layout={{ gap: 8 }}>
        <Copy kind="meta">Zuständig</Copy>
        {people.map((person, index) => (
          <View key={person.login || person.name}
            layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <View layout={{ flex: 1 }}><Copy>{person.name}</Copy></View>
            <Button label="Entfernen" variant="text"
              onPress={() => { if (!saving) setPeople(people.filter((_, position) => position !== index)); }} />
          </View>
        ))}
        {people.length < 20 ? (
          <Field key={queryKey} label="Person hinzufügen" placeholder="Name suchen" text={query}
            onChange={(value) => { setQuery(value); setValidation(null); }} />
        ) : <Copy kind="meta">Höchstens 20 Personen</Copy>}
        {directoryUnavailable && people.length < 20 && <Copy kind="meta">Personensuche nicht verfügbar. Du kannst einen Namen eingeben.</Copy>}
        {people.length < 20 && suggestions.map((person) => (
          <Button key={person.login} label={person.name} variant="text" onPress={() => addPerson(person)} />
        ))}
        {people.length < 20 && manualAllowed && (
          <Button label={`„${manual.name}“ hinzufügen`} variant="text" onPress={() => addPerson(manual)} />
        )}
      </View>
      {notice && <Copy color="danger">{notice}</Copy>}
      {discard ? (
        <View layout={{ gap: 8 }}>
          <Copy kind="strong">Änderungen verwerfen?</Copy>
          <Button label="Weiter bearbeiten" onPress={() => setDiscard(false)} />
          <Button label="Änderungen verwerfen" variant="text" onPress={onClose} />
        </View>
      ) : saving ? <Copy kind="meta">Aufgabe wird gespeichert …</Copy> : (
        <View layout={{ gap: 8 }}>
          <Button label="Speichern" onPress={save} />
          <Button label="Abbrechen" variant="text" onPress={cancel} />
        </View>
      )}
    </View>
  );
}
