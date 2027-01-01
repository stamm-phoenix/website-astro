import server from '../modules/generated/server.json';
import type { ReactNode } from 'react';
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer';
import type { Session } from './account';
import { useAppearanceLabel } from './AppearanceScreen';
import { Button, Column, ErrorNotice } from './controls';
import { useDesign } from './design';
import { Hero } from './Hero';
import { useTheme } from './theme';

export interface LoginScreenProps extends Pick<Session, 'busy' | 'error' | 'signIn' | 'cancel'> {
  /** Öffnet die Wahl der Gestaltung. Fehlt auf iOS. */
  openAppearance?: () => void;
}

function AppearanceLink({ open }: { open: () => void }): ReactNode {
  const label = useAppearanceLabel();
  return (
    <View layout={{ marginTop: 8, alignItems: 'center' }}>
      <Button label={`Darstellung: ${label}`} variant="text" onPress={open} />
    </View>
  );
}

export function LoginScreen({ busy, error, signIn, cancel, openAppearance }: LoginScreenProps): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: theme.page }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          layout={{
            flexGrow: 1,
            paddingTop: 12,
            paddingBottom: insets.bottom + 16,
            paddingLeft: insets.left + design.gutter,
            paddingRight: insets.right + design.gutter,
          }}
        >
          <Column fill>
            <Hero fill>
              {busy ? (
                <View layout={{ gap: 8 }}>
                  <Text
                    fontSize={17}
                    fontWeight="medium"
                    textAlign="center"
                    color={theme.onHero}
                    iosRenderer="label"
                  >
                    Anmeldung läuft …
                  </Text>
                  <Button label="Abbrechen" variant="heroText" onPress={cancel} />
                </View>
              ) : (
                <View layout={{ gap: 14 }}>
                  {!!server.pr && (
                    <Text textAlign="center" fontSize={15} color={theme.onHeroMuted} iosRenderer="label">
                      {`Testversion · PR #${server.pr}`}
                    </Text>
                  )}
                  <Button label="Mit Microsoft anmelden" variant="hero" onPress={signIn} />
                </View>
              )}
            </Hero>
            {error !== null && <ErrorNotice message={error} />}
            {!busy && openAppearance !== undefined && <AppearanceLink open={openAppearance} />}
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
