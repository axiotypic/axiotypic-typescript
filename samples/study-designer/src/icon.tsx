const paths = {
  plus: 'M12 5v14M5 12h14',
  link: 'M4 20 20 4M7 4h13v13',
  open: 'M3 18V5h7l2 3h8v3M3 19l3-8h16l-3 8Z',
  file: 'M14 3H5v18h14V8ZM14 3v5h5M9 14h6m-3-3v6',
  save: 'M12 3v12M7 10l5 5 5-5M4 16v4h16v-4',
  undo: 'M10 5 4 11l6 6M5 11h9q6 0 6 7',
  redo: 'M14 5l6 6-6 6m5-6h-9q-6 0-6 7',
  arrange: 'M9 3h6v5H9ZM2 16h6v5H2Zm14 0h6v5h-6ZM12 8v4M5 16v-4h14v4',
  reverse: 'M3 8h17l-4-4M21 16H4l4 4',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  chart: 'M3 3v18h18 M6 15l5-6 4 3 6-8',
  graph:
    'M5 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM19 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM6.5 15.3l4-7.6m3 0 4 7.6M8 18h8',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14m0 3h.01',
  inputs: 'M3 6h4m4 0h10M3 18h10m4 0h4M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM17 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  reset: 'M3 11a9 9 0 1 1 2.4 7M3 4v7h7',
  people:
    'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM16 4a3.5 3.5 0 0 1 0 7m2 3a5 5 0 0 1 4 5v2',
  table: 'M3 5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM3 9h18M3 14h18M10 9v11',
}

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}
