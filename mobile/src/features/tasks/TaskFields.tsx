import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'nitro-ui-renderer';
import { request } from '../../connection/api';
import { Button, Copy } from '../../ui/controls';
import { FormField } from '../FormField';
import { matchingPeople, samePerson, taskPath, type Person } from './model';

export function Field({ label, placeholder, text, multiline, onChange }: {
  label: string;
  placeholder?: string;
  text: string;
  multiline?: boolean;
  onChange: (value: string) => void;
}): ReactNode {
  return (
    <View layout={{ gap: 6 }}>
      <Copy kind="meta">{label}</Copy>
      <FormField value={text} placeholder={placeholder ?? label} multiline={multiline} onChange={onChange} />
    </View>
  );
}

export function Choice<Key extends string | number | null>({ label, value, options, onChange, empty = 'Bitte auswählen' }: {
  label: string;
  value: Key;
  options: { id: Key; title: string }[];
  onChange: (value: Key) => void;
  empty?: string;
}): ReactNode {
  const [expanded, setExpanded] = useState(false);
  return (
    <View layout={{ gap: 4 }}>
      <Copy kind="meta">{label}</Copy>
      <Button label={options.find((item) => item.id === value)?.title ?? empty}
        variant="tonal" onPress={() => setExpanded(!expanded)} />
      {expanded && options.map((item) => (
        <Button key={item.id ?? 'none'} label={item.title} variant={value === item.id ? 'filled' : 'text'}
          onPress={() => { onChange(item.id); setExpanded(false); }} />
      ))}
    </View>
  );
}

interface Directory {
  users: Person[];
  unavailable: boolean;
}

export function useTaskDirectory(): Directory {
  const [directory, setDirectory] = useState<Directory>({ users: [], unavailable: false });
  useEffect(() => {
    const controller = new AbortController();
    void request<Directory>(`${taskPath}/benutzer`, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setDirectory(result);
    }).catch(() => {
      if (!controller.signal.aborted) setDirectory({ users: [], unavailable: true });
    });
    return () => controller.abort();
  }, []);
  return directory;
}

export function PeopleField({ people, directory, query, onQuery, onChange }: {
  people: Person[];
  directory: Directory;
  query: string;
  onQuery: (value: string) => void;
  onChange: (people: Person[]) => void;
}): ReactNode {
  const [queryKey, setQueryKey] = useState(0);
  const suggestions = matchingPeople(directory.users, people, query);
  const manual = { name: query.trim(), login: '' };
  const manualAllowed = !!manual.name && manual.name.length <= 200 && !manual.name.includes('@')
    && !people.some((person) => samePerson(person, manual));

  function add(person: Person): void {
    if (people.length >= 20 || people.some((entry) => samePerson(entry, person))) return;
    onChange([...people, person]);
    onQuery('');
    setQueryKey((key) => key + 1);
  }

  return (
    <View layout={{ gap: 8 }}>
      <Copy kind="meta">Zuständig</Copy>
      {people.map((person, index) => (
        <View key={person.login || person.name}
          layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View layout={{ flex: 1 }}><Copy>{person.name}</Copy></View>
          <Button label="Entfernen" variant="text" onPress={() => onChange(people.filter((_, position) => position !== index))} />
        </View>
      ))}
      {people.length < 20 ? (
        <Field key={queryKey} label="Person hinzufügen" placeholder="Name suchen" text={query} onChange={onQuery} />
      ) : <Copy kind="meta">Höchstens 20 Personen</Copy>}
      {directory.unavailable && people.length < 20 && <Copy kind="meta">Personensuche nicht verfügbar. Du kannst einen Namen eingeben.</Copy>}
      {people.length < 20 && suggestions.map((person) => (
        <Button key={person.login} label={person.name} variant="text" onPress={() => add(person)} />
      ))}
      {people.length < 20 && manualAllowed && (
        <Button label={`„${manual.name}“ hinzufügen`} variant="text" onPress={() => add(manual)} />
      )}
    </View>
  );
}

export function EditorActions({ saving, discard, error, saveLabel = 'Speichern', onSave, onCancel, onKeep, onClose }: {
  saving: boolean;
  discard: boolean;
  error: string | null;
  saveLabel?: string;
  onSave: () => void;
  onCancel: () => void;
  onKeep: () => void;
  onClose: () => void;
}): ReactNode {
  return (
    <View layout={{ gap: 8 }}>
      {error && <Copy color="danger">{error}</Copy>}
      {saving ? <Copy kind="meta">Wird gespeichert …</Copy> : discard ? (
        <>
          <Copy kind="strong">Änderungen verwerfen?</Copy>
          <Button label="Weiter bearbeiten" onPress={onKeep} />
          <Button label="Änderungen verwerfen" variant="text" onPress={onClose} />
        </>
      ) : (
        <>
          <Button label={saveLabel} onPress={onSave} />
          <Button label="Abbrechen" variant="text" onPress={onCancel} />
        </>
      )}
    </View>
  );
}
