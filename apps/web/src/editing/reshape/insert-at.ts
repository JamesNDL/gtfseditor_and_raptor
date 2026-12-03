// Where a stop clicked on the map joins the line being changed.
export const INSERT_AT = [
  {
    id: 'best',
    label: 'Where it fits',
    title: 'A clicked stop joins the line where it adds the least distance',
  },
  { id: 'end', label: 'At the end', title: 'A clicked stop becomes the new last stop' },
  { id: 'start', label: 'At the start', title: 'A clicked stop becomes the new first stop' },
] as const;
