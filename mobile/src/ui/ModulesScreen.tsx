import { useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Keyboard,
  List,
  ListDataSource,
  Text,
  TextInput,
  useColorScheme,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
  type ListRenderers,
  type TextInputRef,
} from 'nitro-ui-renderer';
import { searchModules, type StaffLink } from '../modules/catalog';
import { Button, Column, Copy, Screen } from './controls';
import { useTheme } from './theme';
import { useTap } from './useTap';
import { HandoffFailure, useWebHandoff, type WebTarget } from './webHandoff';

interface Rows {
  link: StaffLink;
}

function toRows(links: StaffLink[]): { type: 'link'; key: string; data: StaffLink }[] {
  return links.map((link) => ({ type: 'link', key: `${link.title} ${link.url}`, data: link }));
}

function createSource(): ListDataSource<Rows> {
  const source = new ListDataSource<Rows>({
    // Beim Tippen bleiben die Zellen der weiter passenden Bereiche unverändert.
    isContentEqualByType: {
      link: (before, after) =>
        before.data.title === after.data.title &&
        before.data.description === after.data.description &&
        before.data.url === after.data.url,
    },
  });
  source.replaceData(toRows(searchModules('')));
  return source;
}

function LinkRow({ link, onOpen }: { link: StaffLink; onOpen: (target: WebTarget) => void }): ReactNode {
  const theme = useTheme();
  const gestures = useTap(() => {
    void Keyboard.dismiss();
    onOpen(link);
  });
  return (
    <View gestureRecognizers={gestures}>
      <Column>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12 }}>
          <View layout={{ flex: 1 }}>
            <Copy kind="strong" color="link">{link.title}</Copy>
            <Copy kind="meta" marginTop={2}>{link.description}</Copy>
          </View>
          <Text fontSize={18} color={theme.muted} numberOfLines={1} iosRenderer="core-text">↗</Text>
        </View>
        <View layout={{ height: 1 }} style={{ background: theme.line }} />
      </Column>
    </View>
  );
}

// Eigene Komponenten, damit die Tastaturanimation nicht den ganzen Bildschirm neu rendert.
function ModuleList({ source, onOpen }: { source: ListDataSource<Rows>; onOpen: (target: WebTarget) => void }): ReactNode {
  const insets = useSafeAreaInsets();
  const keyboardInset = useKeyboardInset();
  const renderers = useMemo<ListRenderers<Rows>>(
    () => ({ link: ({ item }) => <LinkRow link={item.data} onOpen={onOpen} /> }),
    [onOpen],
  );
  return (
    <List
      dataSource={source}
      renderers={renderers}
      estimatedItemSize={72}
      contentPadding={{ bottom: insets.bottom + keyboardInset + 24 }}
    />
  );
}

function KeyboardDoneButton(): ReactNode {
  if (useKeyboardInset() === 0) return null;
  return <Button label="Fertig" variant="text" onPress={() => void Keyboard.dismiss()} />;
}

export function ModulesScreen(): ReactNode {
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const handoff = useWebHandoff();
  const input = useRef<TextInputRef>(null);
  const [source] = useState(createSource);
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(source.itemCount);

  function search(text: string): void {
    const results = searchModules(text);
    source.replaceData(toRows(results));
    setQuery(text);
    setCount(results.length);
  }

  function clear(): void {
    // setText löst onTextChanged nicht aus.
    input.current?.setText('');
    search('');
  }

  return (
    <Screen title="Bereiche">
      <Column>
        <Copy kind="meta" marginTop={12}>Die Bereiche öffnen sich im Browser.</Copy>
        <TextInput
          // Android übernimmt die Textfarbe beim Erzeugen, deshalb braucht ein Themenwechsel ein neues Feld.
          key={colorScheme}
          ref={input}
          defaultValue={query}
          placeholder="Bereich suchen"
          onTextChanged={(change) => search(change.text)}
          layout={{ marginTop: 12, minHeight: 48, height: 48, paddingHorizontal: 12, borderWidth: 1 }}
          style={{ background: theme.field, borderColor: theme.heading, cornerRadius: 2 }}
        />
        <View layout={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
          <View layout={{ flex: 1 }}>
            <Copy kind="meta">{count === 1 ? '1 Bereich' : `${count} Bereiche`}</Copy>
          </View>
          {query !== '' && <Button label="Suche leeren" variant="text" onPress={clear} />}
          <KeyboardDoneButton />
        </View>
        <HandoffFailure handoff={handoff} />
      </Column>
      {count === 0 ? (
        <Column>
          <Copy marginTop={12}>{`Kein Bereich gefunden.`}</Copy>
        </Column>
      ) : (
        <ModuleList source={source} onOpen={handoff.open} />
      )}
    </Screen>
  );
}
