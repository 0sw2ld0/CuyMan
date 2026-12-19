import {html} from './html.js'
const shapes = {
  share:
    'M9 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0m12-7a3 3 0 1 1-6 0 3 3 0 0 1 6 0m0 14a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8.6 10.5l6.8-4m-6.8 7 6.8 4',
  undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12H9',
  redo: 'm16 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12h5',
  minus: 'M5 12h14',
  fit: 'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M7 8h10v8H7z',
  flow: 'M3 3h6v6H3zM15 3h6v6h-6zM15 15h6v6h-6zM9 6h6M6 9v7q0 2 2 2h7',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  down: 'm6 9 6 6 6-6',
  right: 'm9 6 6 6-6 6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  folder: 'M3 7V5q0-1 2-1h5l3 3h7q1 0 1 2v9q0 2-2 2H5q-2 0-2-2Zm0 3h18',
  folderOpen: 'M3 18V6q0-2 2-2h5l3 3h6q2 0 2 2M3 20l2-9h18l-2 9z',
  layers: 'm12 3 10 5-10 5L2 8zm-10 9 10 5 10-5M2 16l10 5 10-5',
  history: 'M3 4v6h6M3 10a9 9 0 1 1 1 7m8-10v5l3 2',
  send: 'M21 3 3 10l8 3 3 8zM11 13 21 3',
  save: 'M4 3h13l4 4v12q0 2-2 2H5q-2 0-2-2V3m4 0v6h8V3M8 21v-7h8v7',
  upload: 'M4 15v5h16v-5M12 15V3M7 8l5-5 5 5',
  download: 'M4 15v5h16v-5M12 3v12M7 10l5 5 5-5',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  expand: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  shrink: 'M9 3v6H3m18 0h-6V3M3 15h6v6m6 0v-6h6',
  sliders: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 4v6h4V4zm6 10v6h4v-6z',
  moon: 'M20.7 14a9 9 0 0 1-11-11A9.3 9.3 0 1 0 20.7 14Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  code: 'm6 7-5 5 5 5m12-10 5 5-5 5M15 3l-6 18',
  more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  panel: 'M3 4h18v16H3zm6 0v16',
  keyboard: 'M2 5h20v14H2zM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  size: 'm3 7 9-5 9 5v10l-9 5-9-5zm0 0 9 5 9-5M12 12v10',
  edit: 'm15 5 4 4M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1z',
  terminal: 'm4 6 6 6-6 6m9 0h7',
  check: 'm4 12 5 5L20 6',
  braces: 'M9 3Q5 3 6 8q0 4-3 4 3 0 3 4-1 5 3 5M15 3q4 0 3 5 0 4 3 4-3 0-3 4 1 5-3 5',
  wrap: 'M3 5h18M3 11h14a4 4 0 1 1 0 8h-6m3-3-3 3 3 3M3 19h3'
}
export function icon(name, size = 17) {
  return html`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'more' ? 4 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[name]}"/></svg>`
}
