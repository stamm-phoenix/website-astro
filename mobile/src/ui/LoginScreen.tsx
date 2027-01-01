import server from '../modules/generated/server.json';
import type { ReactNode } from 'react';
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer';
import type { Session } from './account';
import { Button, Column, ErrorNotice } from './controls';
import { Hero } from './Hero';
import { useTheme } from './theme';

type LoginScreenProps = Pick<Session, 'busy' | 'error' | 'signIn' | 'cancel'>;

export function LoginScreen({ busy, error, signIn, cancel }: LoginScreenProps): ReactNode {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: theme.page }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          layout={{
            flexGrow: 1,
            paddingTop: 12,
            paddingBottom: insets.bottom + 16,
            paddingLeft: insets.left + 16,
            paddingRight: insets.right + 16,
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
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
