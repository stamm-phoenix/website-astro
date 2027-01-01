import { useState, type ReactNode } from 'react';
import { Image, Keyboard, ScrollView, ScrollViewContent, View } from 'nitro-ui-renderer';
import { ImageLoader } from 'nitro-ui-renderer/hybrids';
import { toByteArray } from 'base64-js';
import qrcode from 'qrcode-generator';
import { Button, Column, Copy, ErrorNotice } from '../ui/controls';
import { useDesign } from '../ui/design';
import { useTheme } from '../ui/theme';
import { Input } from './ActionForm';

export function QrScreen(): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const [value, setValue] = useState('');
  const [image, setImage] = useState<ImageLoader>();
  const [error, setError] = useState('');
  function generate(): void {
    void Keyboard.dismiss();
    setImage(undefined);
    try {
      const url = new URL(value.trim());
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error();
      const code = qrcode(0, 'M');
      code.addData(url.href);
      code.make();
      const pixels = toByteArray(code.createDataURL(6, 24).split(',')[1]);
      setImage(new ImageLoader(async () => new Uint8Array(pixels).buffer));
      setError('');
    } catch {
      setError('Gib einen gültigen Link mit https:// oder http:// ein. Kürze sehr lange Links.');
    }
  }
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.page }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingHorizontal: design.gutter, paddingVertical: 20 }}>
          <Column>
            <View layout={{ gap: 18 }}>
              <Input field={{ key: 'url', label: 'Link', placeholder: 'https://' }} value={value}
                change={(text) => { setValue(text); setImage(undefined); setError(''); }} />
              <Button label="QR-Code erstellen" onPress={generate} />
              {!!error && <ErrorNotice message={error} />}
              {image && (
                <View layout={{ gap: 8 }}>
                  <Image image={image} resizeMode="contain" layout={{ width: '100%', height: 300 }} />
                  <Copy kind="meta">{value}</Copy>
                </View>
              )}
            </View>
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
