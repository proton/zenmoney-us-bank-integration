const TRUE_VALUES = new Set(['1', 'true', 'yes', 'y', 'on']);

export function isDryRun(): boolean {
  const value = process.env.DRY_RUN?.trim().toLowerCase();
  return value ? TRUE_VALUES.has(value) : false;
}

export function dryRunPrefix(): string {
  return 'DRY_RUN:';
}
