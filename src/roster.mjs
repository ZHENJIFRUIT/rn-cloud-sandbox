// Fictional demo data only. Nothing here comes from any real product, person or service.
export const ROSTER = Object.freeze([
  { name: 'Pebble', role: 'gardener' },
  { name: 'Quill', role: 'librarian' },
  { name: 'Sprocket', role: 'mechanic' },
]);

export function byRole(role) {
  return ROSTER.filter((m) => m.role === role).map((m) => m.name);
}

export function countByRole() {
  const counts = {};
  for (const m of ROSTER) counts[m.role] = (counts[m.role] ?? 0) + 1;
  return counts;
}
