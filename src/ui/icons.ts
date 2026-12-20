// Hand-tuned 20px line icons (1.5px stroke), drawn for this app.
const P: Record<string, string> = {
  inbox: '<path d="M3 11.5 5.2 4.6A1.5 1.5 0 0 1 6.6 3.5h6.8a1.5 1.5 0 0 1 1.4 1.1L17 11.5"/><path d="M3 11.5v3A2 2 0 0 0 5 16.5h10a2 2 0 0 0 2-2v-3h-4l-1 2H8l-1-2H3Z"/>',
  star: '<path d="m10 2.8 2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8.1l5-.7L10 2.8Z"/>',
  clock: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.6 1.6"/>',
  send: '<path d="M17 3 8.5 11.5"/><path d="M17 3 11.5 17l-3-5.5L3 8.5 17 3Z"/>',
  file: '<path d="M11.5 2.5H6A1.5 1.5 0 0 0 4.5 4v12A1.5 1.5 0 0 0 6 17.5h8a1.5 1.5 0 0 0 1.5-1.5V6.5l-4-4Z"/><path d="M11.5 2.5v4h4"/>',
  archive: '<rect x="2.5" y="3.5" width="15" height="4" rx="1"/><path d="M4 7.5v8a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-8"/><path d="M8 10.5h4"/>',
  alert: '<path d="M10 2.8 18 16.5H2L10 2.8Z"/><path d="M10 8v3.5"/><path d="M10 14h.01"/>',
  trash: '<path d="M3.5 5.5h13"/><path d="M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5"/><path d="m5 5.5.8 10.6a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4L15 5.5"/>',
  tag: '<path d="M2.5 10.2V3.5a1 1 0 0 1 1-1h6.7l7.3 7.3a1 1 0 0 1 0 1.4l-5.9 5.9a1 1 0 0 1-1.4 0L2.5 10.2Z"/><circle cx="6.5" cy="6.5" r="1.2"/>',
  at: '<circle cx="10" cy="10" r="3"/><path d="M13 7v4a2 2 0 0 0 4 0v-1a7 7 0 1 0-2.8 5.6"/>',
  compose: '<path d="M14.2 2.8a1.9 1.9 0 0 1 2.7 2.7L8.5 14l-3.5.9.9-3.5 8.3-8.6Z"/><path d="M3 17.5h14"/>',
  search: '<circle cx="8.8" cy="8.8" r="5.3"/><path d="m16.5 16.5-3.9-3.9"/>',
  sun: '<circle cx="10" cy="10" r="3.4"/><path d="M10 2v1.6M10 16.4V18M2 10h1.6M16.4 10H18M4.3 4.3l1.2 1.2M14.5 14.5l1.2 1.2M4.3 15.7l1.2-1.2M14.5 5.5l1.2-1.2"/>',
  moon: '<path d="M16.5 11.6A6.8 6.8 0 0 1 8.4 3.5a6.8 6.8 0 1 0 8.1 8.1Z"/>',
  gear: '<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2M10 15.5v2M17.5 10h-2M4.5 10h-2M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4M15.3 15.3l-1.4-1.4M6.1 6.1 4.7 4.7"/>',
  reply: '<path d="M8 5 3.5 9.5 8 14"/><path d="M3.5 9.5H12a4.5 4.5 0 0 1 4.5 4.5v1.5"/>',
  forward: '<path d="m12 5 4.5 4.5L12 14"/><path d="M16.5 9.5H8A4.5 4.5 0 0 0 3.5 14v1.5"/>',
  refresh: '<path d="M16.5 4.5v4h-4"/><path d="M3.5 15.5v-4h4"/><path d="M15.4 8.5A6 6 0 0 0 4.8 6.6M4.6 11.5a6 6 0 0 0 10.6 1.9"/>',
  mail: '<rect x="2.5" y="4" width="15" height="12" rx="2"/><path d="m3 5.5 7 5.5 7-5.5"/>',
  dot: '<circle cx="10" cy="10" r="3.2" fill="currentColor" stroke="none"/>',
  paperclip: '<path d="m16 9.5-6.4 6.4a3.8 3.8 0 0 1-5.4-5.4l6.7-6.7a2.5 2.5 0 0 1 3.6 3.6l-6.6 6.6a1.3 1.3 0 0 1-1.8-1.8l6-6"/>',
  x: '<path d="m5 5 10 10M15 5 5 15"/>',
  command: '<path d="M7 7V5.5A1.5 1.5 0 1 0 5.5 7H7Zm0 0h6m-6 0v6m6-6V5.5A1.5 1.5 0 1 1 14.5 7H13Zm0 0v6m0 0v1.5a1.5 1.5 0 1 0 1.5-1.5H13Zm0 0H7m0 0v1.5A1.5 1.5 0 1 1 5.5 13H7Z"/>',
  unread: '<rect x="2.5" y="4" width="15" height="12" rx="2"/><path d="m3 5.5 7 5.5 7-5.5"/><circle cx="16" cy="4.5" r="2.5" fill="currentColor"/>',
  logout: '<path d="M8 3.5H5A1.5 1.5 0 0 0 3.5 5v10A1.5 1.5 0 0 0 5 16.5h3"/><path d="m12.5 13.5 3.5-3.5-3.5-3.5"/><path d="M16 10H7.5"/>',
  bell: '<path d="M5 8a5 5 0 0 1 10 0c0 4.5 2 6 2 6H3s2-1.5 2-6Z"/><path d="M8.3 17a1.9 1.9 0 0 0 3.4 0"/>',
  sparkle: '<path d="M10 2.5 11.6 8.4 17.5 10l-5.9 1.6L10 17.5l-1.6-5.9L2.5 10l5.9-1.6L10 2.5Z"/>',
};

export function icon(name: keyof typeof P | string, cls = ""): string {
  return `<svg class="i ${cls}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ?? ""}</svg>`;
}
