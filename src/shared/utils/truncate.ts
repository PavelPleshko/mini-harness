export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  const half = Math.floor(maxLength / 2);
  const leftOut = text.length - half * 2;
  return `${text.slice(0, half)}\n[${leftOut} characters left out]\n${text.slice(-half)}`;
}
