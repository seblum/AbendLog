const paths = {
  journal: '<rect x="4" y="3" width="15" height="18" rx="2"/><path d="M8 3v18m4-13h4m-4 4h4"/>',
  chart: '<path d="M3 4v16h18M7 15l4-5 4 2 5-7"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 10v10"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  moon: '<path d="M20.5 14.5A8.8 8.8 0 0 1 9.5 3.4a8.8 8.8 0 1 0 11 11.1Z"/>',
  drop: '<path d="M12 2c-2 4-7 8.3-7 13a7 7 0 1 0 14 0c0-4.7-5-9-7-13Z"/><path d="M8.5 15.5a3.5 3.5 0 0 0 3 3"/>',
  activity: '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  utensils: '<path d="M5 3v5a3 3 0 0 0 6 0V3M8 3v18m11 0V3c-3 2-4 6-4 11h4"/>',
  candy: '<circle cx="12" cy="8.5" r="6.5"/><path d="M12 15v7M12 8.5a2 2 0 0 1 2-2 2.5 2.5 0 0 1 1 4.5 4 4 0 0 1-6.5-2"/>',
  glass: '<path d="M7 3h10l1 6a6 6 0 1 1-12 0l1-6Zm5 13v5m-4 0h8M6.5 8h11"/>',
  cup: '<path d="M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Zm13 1h1.5a2.75 2.75 0 0 1 0 5.5H17M8 3v2.5m4.5-2.5v2.5"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  exit: '<path d="M10 4H5v16h5m5-12 4 4-4 4m-6-4h10"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
};
export const icon = name => '<svg class="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
