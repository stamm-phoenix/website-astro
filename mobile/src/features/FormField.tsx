import type { ReactNode } from 'react';
import { TextInput, useColorScheme } from 'nitro-ui-renderer';
import { useDesign } from '../ui/design';
import { GlassSurface, hasGlass } from '../ui/GlassSurface';
import { useTheme } from '../ui/theme';

interface FormFieldProps {
  value: string;
  placeholder: string;
  multiline?: boolean;
  onChange: (value: string) => void;
}

export function FormField({ value, placeholder, multiline, onChange }: FormFieldProps): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const scheme = useColorScheme();
  return (
    <GlassSurface cornerRadius={design.inputRadius} fallback={theme.field}>
      <TextInput
        key={scheme}
        style={hasGlass ? undefined : { background: theme.field, cornerRadius: design.inputRadius }}
        defaultValue={value}
        placeholder={placeholder}
        multiline={multiline ?? false}
        onTextChanged={({ text }) => onChange(text)}
        layout={{ minHeight: multiline ? 112 : design.fieldMinHeight, paddingHorizontal: 14, paddingVertical: 10 }}
      />
    </GlassSurface>
  );
}
