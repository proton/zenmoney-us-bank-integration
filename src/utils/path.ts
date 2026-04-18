export function normalizePath(filePath: string): string {
  if (filePath.startsWith("'") || filePath.startsWith('"')) {
    filePath = filePath.slice(1, -1);
  }

  if (filePath.endsWith("'") || filePath.endsWith('"')) {
    filePath = filePath.slice(0, -1);
  }

  filePath = filePath.trim();

  return filePath;
}
