import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS, shared with tailwind.config.js
import { inkColors, inkVariables } from '../../config/inkColors.js';

const light = inkVariables['html.theme-light'] as Record<string, string>;
const luminance = (rgb: string) => {
  const [r, g, b] = rgb.split(' ').map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const onWhite = (rgb: string, opacity = 1) => {
  const seen = rgb
    .split(' ')
    .map((v) => Number(v) * opacity + 255 * (1 - opacity))
    .join(' ');
  return 1.05 / (luminance(seen) + 0.05);
};

describe('text colours in light mode', () => {
  it('are all readable on white, even at their faintest', () => {
    const weak = Object.entries(light)
      .filter(([name]) => name.startsWith('--ink-') && !name.endsWith('floor'))
      .filter(([name, rgb]) => {
        const floor = name === '--ink-white' ? light['--ink-floor'] : light['--ink-tint-floor'];
        return onWhite(rgb, Number(floor)) < 4;
      })
      .map(([name]) => name);
    expect(weak).toEqual([]);
  });

  it('fall back to the dark theme colour when no theme sets them', () => {
    expect(inkColors.white({ opacityValue: '0.4' })).toBe(
      'rgb(var(--ink-white, 255 255 255) / max(0.4, var(--ink-floor, 0.5)))'
    );
  });

  it('are put back on solid buttons and the landing page', () => {
    const [selector, values] = Object.entries(inkVariables)[1] as [string, Record<string, string>];
    for (const part of ['.landing-page', '.bg-sky-700', '.bg-teal-600\\/80', '.bg-slate-700'])
      expect(selector).toContain(part);
    expect(Object.keys(values).sort()).toEqual(Object.keys(light).sort());
  });
});
