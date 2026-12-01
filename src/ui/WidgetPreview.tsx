import { useColorScheme, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import type { WidgetProps } from '../core/widgetData';
import { Icon, T } from './kit';

/** A close likeness of the small home screen widget, so choices can be seen as they are made. */
export function WidgetPreview({ props }: { props: WidgetProps }) {
  const dark = useColorScheme() === 'dark';
  const green = props.style !== 'auto';
  const text = green ? '#FFFFFF' : dark ? '#F5F5F7' : '#111114';
  const dim = green ? '#BCD6C8' : dark ? '#97A69D' : '#5F6B64';
  const accent = green ? '#D4AF37' : dark ? '#8CC4A6' : '#0B3D2E';
  const color = (tone: string) => (tone === 'good' ? (green ? '#9BE7B4' : dark ? '#4ADE80' : '#1E7F3C') : tone === 'bad' ? (green ? '#FFB3A7' : dark ? '#FF6B6B' : '#D32F2F') : text);
  const line = (label: string, value: string, tone: string) =>
    label ? (
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
        <T size={12} color={dim}>{label}</T>
        <T size={12} bold color={color(tone)}>{value}</T>
      </View>
    ) : null;
  return (
    <View accessibilityLabel={`Widget preview: ${props.label} ${props.value}`} style={{ alignSelf: 'center', width: 170, height: 170, borderRadius: 24, overflow: 'hidden', backgroundColor: green ? '#0B3D2E' : dark ? '#12211A' : '#FFFFFF', borderWidth: green ? 0 : 1, borderColor: dark ? '#263A2F' : '#DDEFE0' }}>
      {green ? (
        <Svg style={{ position: 'absolute' }} width={170} height={170}>
          <Defs>
            <LinearGradient id="fill" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#1C6E51" />
              <Stop offset="1" stopColor="#0B3D2E" />
            </LinearGradient>
          </Defs>
          <Rect width={170} height={170} fill="url(#fill)" />
        </Svg>
      ) : null}
      <View style={{ flex: 1, padding: 15, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Icon name="wallet" size={13} color={accent} />
          <T size={12} bold color={dim}>{props.title}</T>
        </View>
        <View style={{ flex: 1 }} />
        <T size={12} color={dim}>{props.label}</T>
        <T size={26} bold color={color(props.tone)}>{props.value}</T>
        {line(props.aLabel, props.aValue, props.aTone)}
        {line(props.bLabel, props.bValue, props.bTone)}
        {props.budget >= 0 ? (
          <View style={{ gap: 3, marginTop: 2 }}>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: green ? 'rgba(255,255,255,0.25)' : dark ? '#263A2F' : '#DDEFE0', overflow: 'hidden' }}>
              <View style={{ width: `${Math.min(props.budget, 1) * 100}%`, height: 4, backgroundColor: props.budget > 1 ? color('bad') : accent }} />
            </View>
            <T size={10} color={dim}>{props.budgetText}</T>
          </View>
        ) : null}
      </View>
    </View>
  );
}
