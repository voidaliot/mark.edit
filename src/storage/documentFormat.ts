export function isRstDocument(filename: string) {
  return /\.rst$/i.test(filename);
}
