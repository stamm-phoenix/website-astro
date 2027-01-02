import { Activity, useDeferredValue, useState, type ReactNode } from 'react';
import { ScrollView, ScrollViewContent, useKeyboardInset, useSafeAreaInsets, View } from 'nitro-ui-renderer';
import { FormField } from '../features/FormField';
import { HELP_CONTACTS } from '../modules/generated/web/src/lib/helpContacts';
import { AreaGroups } from './AreaGroups';
import { Button, Column, Copy } from './controls';
import { useDesign } from './design';
import { SectionHeading } from './Group';
import { AccountSection, SettingsSection } from './SettingsSection';
import { useTheme } from './theme';

export function ModulesScreen(): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const [query, setQuery] = useState('');
  const [field, setField] = useState(0);
  // Das Feld nimmt jede Eingabe sofort an, die Trefferliste folgt unterbrechbar.
  const shown = useDeferredValue(query);
  const complete = useDeferredValue(true, false);
  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: theme.page }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{
          paddingTop: 16 + design.headerSpace,
          paddingLeft: design.gutter + insets.left, paddingRight: design.gutter + insets.right,
          paddingBottom: keyboard + insets.bottom + 24,
        }}>
          <Column>
            <Copy kind="title">Alle Bereiche</Copy>
            <View layout={{ marginTop: 14 }}>
              <FormField key={field} value={query} placeholder="Bereich suchen" onChange={setQuery} />
              {!!shown && <Button label="Suche löschen" variant="text" onPress={() => { setQuery(''); setField(field + 1); }} />}
            </View>
            <AreaGroups query={shown} />
            {complete && (
              <Activity mode={shown ? 'hidden' : 'visible'}>
                <SectionHeading>Hilfe &amp; Kontakt</SectionHeading>
                <Copy>{'Technische Probleme · ' + HELP_CONTACTS.technik}</Copy>
                <Copy marginTop={8}>{'Alles andere · ' + HELP_CONTACTS.allgemein}</Copy>
                <SettingsSection />
                <AccountSection />
              </Activity>
            )}
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
