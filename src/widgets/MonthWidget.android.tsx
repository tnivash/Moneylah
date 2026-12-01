import { Column, LinearProgressIndicator, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { WidgetProps } from '../core/widgetData';

// Runs outside the app: it can only use its arguments and the imports above.
const Month = (props: WidgetProps, environment: WidgetEnvironment) => {
  'widget';
  const ready = !!props.label;
  const green = props.style !== 'auto';
  const dark = environment.colorScheme === 'dark';
  const text = green ? '#FFFFFF' : dark ? '#F5F5F7' : '#111114';
  const dim = green ? '#BCD6C8' : dark ? '#97A69D' : '#5F6B64';
  const accent = green ? '#D4AF37' : dark ? '#8CC4A6' : '#0B3D2E';
  const good = green ? '#9BE7B4' : dark ? '#4ADE80' : '#1E7F3C';
  const bad = green ? '#FFB3A7' : dark ? '#FF6B6B' : '#D32F2F';
  const color = (tone: string) => (tone === 'good' ? good : tone === 'bad' ? bad : text);
  const line = (label: string, value: string, tone: string) => (
    <Row>
      <Text color={dim} maxLines={1} style={{ fontSize: 12 }}>{`${label}  `}</Text>
      <Text color={color(tone)} maxLines={1} style={{ fontSize: 12, fontWeight: 'bold' }}>{value}</Text>
    </Row>
  );
  return (
    <Column modifiers={[fillMaxSize(), background(green ? '#0F4A37' : dark ? '#12211A' : '#FFFFFF'), cornerRadius(22), paddingAll(14)]}>
      <Text color={dim} maxLines={1} style={{ fontSize: 12, fontWeight: 'bold' }}>{props.title || 'Moneylah!'}</Text>
      <Spacer modifiers={[height(8)]} />
      <Text color={dim} maxLines={1} style={{ fontSize: 12 }}>{ready ? props.label : 'Moneylah!'}</Text>
      <Text color={ready ? color(props.tone) : text} maxLines={1} style={{ fontSize: 24, fontWeight: 'bold' }}>{ready ? props.value : 'Open the app'}</Text>
      {ready && props.aLabel ? line(props.aLabel, props.aValue, props.aTone) : null}
      {ready && props.bLabel ? line(props.bLabel, props.bValue, props.bTone) : null}
      {ready && props.budget >= 0 ? <Spacer modifiers={[height(6)]} /> : null}
      {ready && props.budget >= 0 ? <LinearProgressIndicator progress={Math.min(props.budget, 1)} color={props.budget > 1 ? bad : accent} trackColor={green ? '#2E6A55' : dark ? '#263A2F' : '#DDEFE0'} modifiers={[fillMaxWidth()]} /> : null}
      {ready && props.budget >= 0 ? <Text color={dim} maxLines={1} style={{ fontSize: 11 }}>{props.budgetText}</Text> : null}
    </Column>
  );
};

export default createWidget<WidgetProps>('MonthWidget', Month, { title: '', label: '', value: '', tone: 'plain', aLabel: '', aValue: '', aTone: 'plain', bLabel: '', bValue: '', bTone: 'plain', budget: -1, budgetText: '', style: 'green' });
