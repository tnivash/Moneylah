import { HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, frame, lineLimit, minimumScaleFactor, privacySensitive, tint } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { WidgetProps } from '../core/widgetData';

// Runs inside the widget extension: it can only use its arguments and the imports above.
const Month = (props: WidgetProps, environment: WidgetEnvironment) => {
  'widget';
  const family = environment.widgetFamily;
  const ready = !!props.label;
  // Lock Screen widgets are tinted by the system, so they keep its colours.
  if (family === 'accessoryInline') {
    return <Text modifiers={[privacySensitive(), containerBackground('#00000000', 'widget')]}>{ready ? `${props.label} ${props.value}` : 'Moneylah!'}</Text>;
  }
  if (family === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'leading' }), containerBackground('#00000000', 'widget')]}>
        <HStack spacing={4}>
          <Image systemName="wallet.pass.fill" size={12} />
          <Text modifiers={[font({ size: 13, weight: 'semibold' }), lineLimit(1)]}>{ready ? props.label : 'Moneylah!'}</Text>
        </HStack>
        <Text modifiers={[font({ size: 22, weight: 'bold', design: 'rounded' }), lineLimit(1), minimumScaleFactor(0.5), privacySensitive()]}>{ready ? props.value : 'Open the app'}</Text>
        {ready && props.budget >= 0 ? <ProgressView value={Math.min(props.budget, 1)} /> : null}
      </VStack>
    );
  }

  const green = props.style !== 'auto';
  const dark = environment.colorScheme === 'dark';
  const text = green ? '#FFFFFF' : dark ? '#F5F5F7' : '#111114';
  const dim = green ? '#BCD6C8' : dark ? '#97A69D' : '#5F6B64';
  const accent = green ? '#D4AF37' : dark ? '#8CC4A6' : '#0B3D2E';
  const good = green ? '#9BE7B4' : dark ? '#4ADE80' : '#1E7F3C';
  const bad = green ? '#FFB3A7' : dark ? '#FF6B6B' : '#D32F2F';
  const color = (tone: string) => (tone === 'good' ? good : tone === 'bad' ? bad : text);
  const fill = green ? { type: 'linearGradient' as const, colors: ['#1C6E51', '#0B3D2E'], startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } } : dark ? '#12211A' : '#FFFFFF';
  const full = frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' });

  const header = (
    <HStack spacing={5}>
      <Image systemName="wallet.pass.fill" size={13} color={accent} />
      <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(dim), lineLimit(1), minimumScaleFactor(0.8)]}>{props.title || 'Moneylah!'}</Text>
    </HStack>
  );
  const main = (size: number) => (
    <VStack alignment="leading" spacing={0}>
      <Text modifiers={[font({ size: 12, weight: 'medium' }), foregroundStyle(dim), lineLimit(1)]}>{ready ? props.label : 'Moneylah!'}</Text>
      <Text modifiers={[font({ size, weight: 'bold', design: 'rounded' }), foregroundStyle(ready ? color(props.tone) : text), lineLimit(1), minimumScaleFactor(0.4), privacySensitive()]}>{ready ? props.value : 'Open the app'}</Text>
    </VStack>
  );
  const line = (label: string, value: string, tone: string) => (
    <HStack spacing={6}>
      <Text modifiers={[font({ size: 12 }), foregroundStyle(dim), lineLimit(1)]}>{label}</Text>
      <Spacer minLength={4} />
      <Text modifiers={[font({ size: 12, weight: 'semibold', design: 'rounded' }), foregroundStyle(color(tone)), lineLimit(1), minimumScaleFactor(0.6), privacySensitive()]}>{value}</Text>
    </HStack>
  );
  const first = ready && props.aLabel ? line(props.aLabel, props.aValue, props.aTone) : null;
  const second = ready && props.bLabel ? line(props.bLabel, props.bValue, props.bTone) : null;
  const bar = ready && props.budget >= 0 ? (
    <VStack alignment="leading" spacing={3}>
      <ProgressView value={Math.min(props.budget, 1)} modifiers={[tint(props.budget > 1 ? bad : accent)]} />
      <Text modifiers={[font({ size: 10 }), foregroundStyle(dim), lineLimit(1), minimumScaleFactor(0.7)]}>{props.budgetText}</Text>
    </VStack>
  ) : null;

  if (family === 'systemMedium' && (first || bar)) {
    return (
      <HStack alignment="top" spacing={18} modifiers={[full, containerBackground(fill, 'widget')]}>
        <VStack alignment="leading" spacing={6} modifiers={[full]}>
          {header}
          <Spacer />
          {main(32)}
        </VStack>
        <VStack alignment="leading" spacing={8} modifiers={[full]}>
          {first}
          {second}
          <Spacer />
          {bar}
        </VStack>
      </HStack>
    );
  }
  return (
    <VStack alignment="leading" spacing={4} modifiers={[full, containerBackground(fill, 'widget')]}>
      {header}
      <Spacer minLength={2} />
      {main(family === 'systemMedium' ? 34 : 26)}
      {first}
      {second}
      {bar}
    </VStack>
  );
};

export default createWidget<WidgetProps>('MonthWidget', Month);
