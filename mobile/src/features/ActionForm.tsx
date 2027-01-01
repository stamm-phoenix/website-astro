import { useState, type ReactNode } from 'react';
import { TextInput, View } from 'nitro-ui-renderer';
import { Button, Copy, ErrorNotice } from '../ui/controls';
import { useBack } from '../ui/useBack';
import { useTheme } from '../ui/theme';
import type { Action, Field } from './model';

interface Props {
  title?: string;
  action: Action;
  cancel: () => void;
  submit: (values: Record<string, string>) => void;
  error?: string;
  saving: boolean;
}

interface InputProps {
  field: Field;
  value: string;
  change: (text: string) => void;
}

export function Input({ field, value, change }: InputProps): ReactNode {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState('');
  const [limit, setLimit] = useState(12);
  const options = field.choices;
  const visible = options?.filter((option) => option.label.toLowerCase().includes(filter.trim().toLowerCase()));
  const selected = options?.find((option) => option.value === value);
  return (
    <View layout={{ gap: 6 }}>
      <Copy kind="meta">{field.label + (field.required ? ' *' : '')}</Copy>
      {options && <View style={{ background: theme.field, cornerRadius: 16 }}>
        <Button label={selected?.label || field.placeholder || 'Auswählen'} variant="text"
          onPress={() => setExpanded(!expanded)} />
      </View>}
      {(!options || (expanded && options.length > 10)) && (
        <TextInput
          defaultValue={options ? filter : value}
          placeholder={options ? 'Auswahl durchsuchen' : field.placeholder ?? field.label}
          multiline={field.multiline ?? false}
          onTextChanged={({ text }) => options ? setFilter(text) : change(text)}
          layout={{ minHeight: field.multiline ? 112 : 50, paddingHorizontal: 14, paddingVertical: 10 }}
          style={{ background: theme.field, cornerRadius: 16 }}
        />
      )}
      {expanded && visible && (
        <View>
          {visible.slice(0, limit).map((option, i) => (
            <Button key={i} label={(value === option.value ? '✓ ' : '') + (option.label || 'Keine Auswahl')}
              variant="text" onPress={() => { change(option.value); setExpanded(false); setFilter(''); }} />
          ))}
          {!visible.length && <Copy kind="meta">Kein Treffer</Copy>}
          {visible.length > limit && <Button label="Weitere anzeigen" variant="text" onPress={() => setLimit(limit + 12)} />}
        </View>
      )}
    </View>
  );
}

export function ActionForm({ action, title, submit, cancel, saving, error }: Props): ReactNode {
  const fields = action.fields ?? [];
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((field) => [field.key, field.initial ?? ''])));
  const [missing, setMissing] = useState('');
  const [discard, setDiscard] = useState(false);
  function close(): void {
    if (saving) return;
    if (fields.some((field) => values[field.key] !== (field.initial ?? ''))) setDiscard(true);
    else cancel();
  }
  useBack(true, close);
  if (discard) return (
    <View layout={{ gap: 12 }}>
      <Copy kind="heading">Eingaben verwerfen?</Copy>
      <Button label="Weiter bearbeiten" onPress={() => setDiscard(false)} />
      <Button label="Verwerfen" variant="text" onPress={cancel} />
    </View>
  );
  function save(): void {
    const field = fields.find((f) => f.required && !values[f.key]?.trim());
    if (field) return setMissing('Bitte ausfüllen – ' + field.label);
    setMissing('');
    submit(values);
  }
  return (
    <View layout={{ gap: 18 }}>
      <View layout={{ alignItems: 'flex-start' }}>
        <Button label="‹ Zurück" variant="text" onPress={close} />
      </View>
      {!!title && <Copy kind="meta">{title}</Copy>}
      <Copy kind="heading">{action.label}</Copy>
      {fields.map((field) => <Input key={field.key} field={field} value={values[field.key] ?? ''}
        change={(text) => setValues((before) => ({ ...before, [field.key]: text }))} />)}
      {action.confirm && <Copy>{action.confirm}</Copy>}
      {(missing || error) && <ErrorNotice message={missing || error || ''} />}
      {saving ? <Copy>Wird verarbeitet …</Copy> : (
        <View layout={{ gap: 6 }}>
          <Button label={action.label} onPress={save} />
          <Button label="Abbrechen" variant="text" onPress={close} />
        </View>
      )}
    </View>
  );
}
