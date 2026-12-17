import colors from 'tailwindcss/colors';

/**
 * Text colours that follow the theme. Components were written for the dark theme, with
 * pale text such as text-amber-200 or text-white/60. In light mode those same classes
 * turn into a dark shade of the same colour here, whatever the opacity or state
 * (hover:, placeholder:, prose-), so no component needs a light version of its own.
 * Navy backgrounds, the dark theme's panels, become pale ones the same way.
 */
const HUES = [
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'emerald',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'rose',
];

const rgb = (hex) =>
  hex
    .slice(1)
    .match(/../g)
    .map((h) => parseInt(h, 16))
    .join(' ');

const light = {};
/** `dark` is also the fallback, so the dark theme needs no variables at all. */
const ink = (name, dark, onLight) => {
  light[`--ink-${name}`] = rgb(onLight);
  // Faint text stays readable in light mode, however low its opacity is set.
  const floor = name === 'white' ? '--ink-floor' : '--ink-tint-floor';
  return ({ opacityValue = '1' }) =>
    `rgb(var(--ink-${name}, ${rgb(dark)}) / max(${opacityValue}, var(${floor}, 0)))`;
};

export const inkColors = { white: ink('white', '#ffffff', '#0f172a') };
for (const hue of HUES) {
  inkColors[hue] = {};
  for (const step of [50, 100, 200, 300, 400, 500]) {
    inkColors[hue][step] = ink(
      `${hue}-${step}`,
      colors[hue][step],
      colors[hue][step < 300 ? 800 : 700]
    );
  }
}
for (const gray of ['slate', 'gray', 'zinc', 'stone']) {
  inkColors[gray] = {};
  for (const step of [300, 400])
    inkColors[gray][step] = ink(`${gray}-${step}`, colors[gray][step], colors[gray][600]);
}
inkColors.sky.DEFAULT = ink('sky', '#0ea5e9', colors.sky[700]);
inkColors.sky.light = ink('sky-light', '#38bdf8', colors.sky[700]);
inkColors.sky.lighter = ink('sky-lighter', '#7dd3fc', colors.sky[800]);
inkColors['accent-gold'] = ink('accent-gold', '#deb83f', colors.yellow[800]);

/** Panels: navy in the dark theme, near white in the light one. */
export const panelColors = { navy: {} };
for (const [step, dark, onLight] of [
  [900, '#0a1628', '#f8fafc'],
  [800, '#0f2744', '#f1f5f9'],
  [700, '#1a3a5c', '#e2e8f0'],
  [600, '#2d5178', '#cbd5e1'],
]) {
  light[`--panel-navy-${step}`] = rgb(onLight);
  panelColors.navy[step] = ({ opacityValue = '1' }) =>
    `rgb(var(--panel-navy-${step}, ${rgb(dark)}) / ${opacityValue})`;
}

/**
 * Pale text stays pale on anything that is dark in both themes: the landing page, the
 * camera, and solid buttons and badges such as bg-sky-700.
 */
const SOLID = [...HUES, 'slate', 'gray', 'zinc', 'stone'].flatMap((hue) =>
  [600, 700, 800]
    // White on these is harder to read than dark text.
    .filter((step) => step > 600 || !['amber', 'yellow', 'lime'].includes(hue))
    .map((step) => `.bg-${hue}-${step}`)
    .concat([
      `.bg-${hue}-500\\/80`,
      `.bg-${hue}-600\\/80`,
      `.bg-${hue}-700\\/80`,
      `.bg-${hue}-800\\/80`,
    ])
);
const ALWAYS_DARK = `:is(.landing-page, .bg-black, .bg-\\[\\#071018\\], ${SOLID.join(', ')})`;

export const inkVariables = {
  'html.theme-light': { ...light, '--ink-floor': '0.66', '--ink-tint-floor': '0.9' },
  [`html.theme-light ${ALWAYS_DARK}`]: Object.fromEntries(
    [...Object.keys(light), '--ink-floor', '--ink-tint-floor'].map((name) => [name, 'initial'])
  ),
};
