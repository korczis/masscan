// The icons of the site, as the paths of a 24 by 24 outline in the manner of Flowbite Icons.
const paths = {
  contract: 'M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm7 0v5h5M9 13h6M9 17h4',
  http: 'm8 8-4 4 4 4m8-8 4 4-4 4M13.5 6l-3 12',
  agent: 'M12 3v3M7 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm2.5 5v1.5m5-1.5v1.5M9 21h6M2.5 11v3m19-3v3',
  browser: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm-1 4h18M6 7h.01M9 7h.01',
  graph: 'M12 3.5 19.5 8v8L12 20.5 4.5 16V8L12 3.5Zm0 0L4.5 16h15L12 3.5Z',
  shield: 'M12 3 5 6v5c0 4.5 2.9 8.3 7 10 4.1-1.7 7-5.5 7-10V6l-7-3Zm-3 9 2 2 4-4',
  plan: 'M9 4h6v3H9V4Zm0 1.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6.500a1 1 0 0 0-1-1h-3M8.500 13l2 2 4-4',
  job: 'M4 12a8 8 0 0 1 14-5.300M20 4v4h-4m4 4a8 8 0 0 1-14 5.300M4 20v-4h4m4-7v3l2 2',
  records: 'M4 6h16M4 12h16M4 18h16M9 4v16',
  service: 'M4 5h16v6H4V5Zm0 8h16v6H4v-6Zm3.5-5h.01M7.5 16h.01M11 8h6m-6 8h6',
  split: 'M4 5h6v14H4V5Zm10 0h6v14h-6V5Zm-4 7h4',
  fault: 'M12 9v4m0 3h.01M10.300 4.300 2.800 17.500A2 2 0 0 0 4.500 20.500h15a2 2 0 0 0 1.700-3L13.700 4.300a2 2 0 0 0-3.400 0Z',
  proof: 'M4 20V10m5 10V4m5 16v-7m5 7V8',
  play: 'M8 5v14l11-7L8 5Z',
  search: 'm20 20-4.500-4.500M17 10.500a6.500 6.500 0 1 1-13 0 6.500 6.500 0 0 1 13 0Z',
  down: 'm6 9 6 6 6-6',
  right: 'M5 12h14m-5-5 5 5-5 5',
  sort: 'm8 9 4-4 4 4M8 15l4 4 4-4',
  filter: 'M4 5h16l-6 7.500V19l-4-2v-4.500L4 5Z',
  columns: 'M4 5h16v14H4V5Zm5.300 0v14m5.400-14v14',
  edit: 'M4 16v4h4L19 9l-4-4L4 16Zm9-9 4 4',
  save: 'M12 4v11m-4-4 4 4 4-4M5 19h14',
  check: 'm5 12.500 4.500 4.500L19 7.500',
  cross: 'm6 6 12 12M18 6 6 18',
  copy: 'M9 8V4h11v12h-4M4 8h12v12H4V8Z',
  less: 'M5 12h14',
  more: 'M12 5v14m-7-7h14',
  info: 'M12 11v5m0-8h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  terminal: 'M4 5h16v14H4V5Zm3.500 4 3 3-3 3M13 15h4',
  book: 'M12 6.500C10 5 7 4.500 4 5v13c3-.500 6 0 8 1.500 2-1.500 5-2 8-1.500V5c-3-.500-6 0-8 1.500Zm0 0v13',
};
export const names = Object.keys(paths);

/** An icon that says nothing by itself: the words are beside it. */
export function icon(name, size = 'size-5', attributes = '') {
  if (!paths[name]) throw new Error(`no icon ${name}`);
  return `<svg class="${size} shrink-0" aria-hidden="true"${attributes && ` ${attributes}`} fill="none" viewBox="0 0 24 24"><path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${paths[name]}"/></svg>`;
}
