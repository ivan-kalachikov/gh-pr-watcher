/** Inner markup of each 16×16 icon. */
export const ICON_SHAPES = {
  pr:
    '<circle cx="4" cy="3.5" r="1.75"/><circle cx="4" cy="12.5" r="1.75"/><circle cx="12" cy="12.5" r="1.75"/>' +
    '<path d="M4 5.25v5.5M12 10.75V6.5A2 2 0 0 0 10 4.5H7.5M9 3 7.5 4.5 9 6"/>',
  check: '<path d="M3 8.5 6.5 12 13 4.5"/>',
  x: '<path d="M4 4l8 8M12 4l-8 8"/>',
  comment: '<path d="M2.5 3.5h11v7.25H8l-3 2.5v-2.5H2.5z"/>',
  eye: '<path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  dot: '<circle cx="8" cy="8" r="4"/>',
  ring: '<circle cx="8" cy="8" r="3.5"/>',
  refresh: '<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"/>',
  settings:
    '<path d="M2 4h7M12 4h2M2 12h2M7 12h7M2 8h3M8 8h6"/><circle cx="10.5" cy="4" r="1.5"/><circle cx="5.5" cy="12" r="1.5"/><circle cx="6.5" cy="8" r="1.5"/>',
  checkAll: '<path d="M1.5 8.5 5 12l6.5-7.5M8 11.5l.5.5L15 4.5"/>',
  chevron: '<path d="M4 6l4 4 4-4"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>',
  lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
  eyeOff:
    '<path d="M6.4 3.7A6 6 0 0 1 8 3.5c4 0 6.5 4.5 6.5 4.5a12 12 0 0 1-1.6 2.1M10.4 12A6 6 0 0 1 8 12.5C4 12.5 1.5 8 1.5 8a12 12 0 0 1 2.3-2.8"/>' +
    '<path d="M6.6 6.6a2 2 0 0 0 2.8 2.8M2 2l12 12"/>',
  claude: '<path d="M8 1.75v12.5M1.75 8h12.5M3.6 3.6l8.8 8.8M12.4 3.6l-8.8 8.8"/>',
  undo: '<path d="M5.5 3 2.5 6l3 3"/><path d="M2.5 6h7a3.75 3.75 0 0 1 0 7.5H7"/>',
  link:
    '<path d="M6.75 9.25a2.75 2.75 0 0 0 3.9 0l2.1-2.1a2.75 2.75 0 0 0-3.9-3.9l-.85.85"/>' +
    '<path d="M9.25 6.75a2.75 2.75 0 0 0-3.9 0l-2.1 2.1a2.75 2.75 0 0 0 3.9 3.9l.85-.85"/>',
  warn: '<path d="M8 2 14.5 13.5h-13z"/><path d="M8 6.5v3M8 11.5v.01"/>',
};

const STROKE = { fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round" };
const FILL = { fill: "currentColor" };
const FILLED = new Set(["dot"]);

/**
 * Paint attributes of an icon's <svg>: filled shapes or a 1.5px stroke.
 * @param {string} name
 * @returns {Record<string, string>}
 */
export const iconPaint = (name) => (FILLED.has(name) ? FILL : STROKE);

const svg = (name) => {
  const paint = Object.entries(iconPaint(name))
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ");
  return `<svg class="icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" ${paint}>${ICON_SHAPES[name]}</svg>`;
};

/** Each icon as an <svg> string. */
export const icons = Object.fromEntries(Object.keys(ICON_SHAPES).map((name) => [name, svg(name)]));
