const paths = {
  journal: '<rect x="4" y="3" width="15" height="18" rx="2"/><path d="M8 3v18m4-13h4m-4 4h4"/>',
  chart: '<path d="M3 4v16h18M7 15l4-5 4 2 5-7"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  moon: '<path d="M20.5 14.5A8.8 8.8 0 0 1 9.5 3.4a8.8 8.8 0 1 0 11 11.1Z"/>',
  drop: '<path d="M12 2c-2 4-7 8.3-7 13a7 7 0 1 0 14 0c0-4.7-5-9-7-13Z"/><path d="M8.5 15.5a3.5 3.5 0 0 0 3 3"/>',
  activity: '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  utensils: '<path d="M5 3v5a3 3 0 0 0 6 0V3M8 3v18m11 0V3c-3 2-4 6-4 11h4"/>',
  glass: '<path d="M7 3h10l1 6a6 6 0 1 1-12 0l1-6Zm5 13v5m-4 0h8M6.5 8h11"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  exit: '<path d="M10 4H5v16h5m5-12 4 4-4 4m-6-4h10"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
};
export const icon = name => '<svg class="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
