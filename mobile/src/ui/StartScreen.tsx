import { Activity, useDeferredValue, useState, type ReactNode } from 'react';
import { ScrollView, ScrollViewContent, useKeyboardInset, useSafeAreaInsets, View } from 'nitro-ui-renderer';
import { greeting } from '../dashboard/cards';
import { Overview } from '../dashboard/Overview';
import { useDashboard } from '../dashboard/useDashboard';
import { FormField } from '../features/FormField';
import { AreaGroups } from './AreaGroups';
import { useAccount } from './account';
import { Button, Column, Copy } from './controls';
import { useDesign } from './design';
import { SettingsSection } from './SettingsSection';
import { useTheme } from './theme';

export function StartScreen(): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const { user } = useAccount();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'personal' | 'areas'>('all');
  const [field, setField] = useState(0);
  // Das Feld nimmt jede Eingabe sofort an, die Trefferliste folgt unterbrechbar.
  const shown = useDeferredValue(query);
  const searching = shown.trim() !== '';
  // Die Übersicht erscheint zuerst, die lange Liste darunter gleich danach.
  const complete = useDeferredValue(true, false);
  // Hier statt in der Übersicht, damit Suche und Filter die geladenen Daten behalten.
  const dashboard = useDashboard();
  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: theme.page }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{
          paddingTop: 16 + design.headerSpace,
          paddingBottom: insets.bottom + 24 + keyboard,
          paddingLeft: insets.left + design.gutter,
          paddingRight: insets.right + design.gutter,
        }}>
          <Column>
            <Copy kind="title">{greeting(user.name)}</Copy>
            <View layout={{ marginTop: 14 }}>
              <FormField key={field} value={query} placeholder="Bereich suchen" onChange={setQuery} />
            </View>
            <View layout={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {searching ? (
                <Button label="Suche löschen" variant="text" onPress={() => { setQuery(''); setField(field + 1); }} />
              ) : (
                <>
                  <Button label="Für dich" variant={filter === 'personal' ? 'tonal' : 'text'}
                    onPress={() => setFilter(filter === 'personal' ? 'all' : 'personal')} />
                  <Button label="Alle Bereiche" variant={filter === 'areas' ? 'tonal' : 'text'}
                    onPress={() => setFilter(filter === 'areas' ? 'all' : 'areas')} />
                </>
              )}
            </View>
            <Activity mode={searching || filter === 'areas' ? 'hidden' : 'visible'}>
              <Overview {...dashboard} />
            </Activity>
            {complete && (
              <>
                <Activity mode={searching || filter !== 'personal' ? 'visible' : 'hidden'}>
                  {!searching && filter === 'all' && <Copy kind="heading" marginTop={28}>Alle Bereiche</Copy>}
                  <AreaGroups query={shown} />
                </Activity>
                <Activity mode={searching ? 'hidden' : 'visible'}>
                  <SettingsSection />
                </Activity>
              </>
            )}
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
