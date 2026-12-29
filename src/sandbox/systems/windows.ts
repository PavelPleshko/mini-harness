import type { Sandbox } from '../types.ts';

export const windows: Sandbox = () => {
  throw new Error('Commands are turned off: there is no sandbox for Windows yet');
};
