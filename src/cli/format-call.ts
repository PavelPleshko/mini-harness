import type { ToolUseBlock } from '../model/types.ts';

export function formatCall({ name, input }: ToolUseBlock): string {
  const lines = Object.entries(input ?? {}).map(([key, value]) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return `    ${key}: ${showHidden(text).replaceAll('\n', '\n      ')}`;
  });
  return [`→ ${showHidden(name)}`, ...lines].join('\n');
}

function showHidden(text: string): string {
  return text.replace(
    /[^\P{C}\n\t]/gu,
    (character) => `\\x${character.codePointAt(0)?.toString(16).padStart(2, '0')}`,
  );
}
