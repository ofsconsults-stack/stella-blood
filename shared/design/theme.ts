/** The colors of Stella for all apps. Violet is thought and action, green is speech and success. theme.test.ts checks the contrast. */
export const light = {
  ground: '#f6f5fc', raised: '#ffffff', sunken: '#ebe8f7', line: '#d9d5ec', edge: '#827bab',
  ink: '#211d3d', soft: '#5a5580', violet: '#5546bd', violetShade: '#41349c', onViolet: '#ffffff', tint: '#e6e1fb',
  green: '#12715a', greenLit: '#23a081', greenTint: '#d6f2ea', problem: '#a92b3e', problemTint: '#fbe3e6', warning: '#865200', warningTint: '#fcecd0',
}
export type Theme = typeof light
export const dark: Theme = {
  ground: '#141226', raised: '#1e1b38', sunken: '#0f0d1e', line: '#37325f', edge: '#7770a8',
  ink: '#eceaf7', soft: '#b1acd3', violet: '#a79cf7', violetShade: '#6f60d8', onViolet: '#17152b', tint: '#322c5e',
  green: '#4bd0ac', greenLit: '#4bd0ac', greenTint: '#173b36', problem: '#ff9ca8', problemTint: '#46202f', warning: '#f0bf6c', warningTint: '#40301c',
}
export type Appearance = 'system' | 'light' | 'dark'
