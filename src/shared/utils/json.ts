// Returns undefined instead of throwing when the text is not valid JSON.
// `any` because this is outside data: TypeScript cannot check what a server sends.
export function parseJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
