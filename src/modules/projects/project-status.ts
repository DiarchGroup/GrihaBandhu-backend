export const PROJECT_STATUSES = [
  'On Track',
  'In Progress',
  'Delayed',
  'Completed',
  'On Hold',
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
