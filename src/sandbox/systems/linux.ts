import type { Sandbox } from '../types.ts';

export const linux: Sandbox = () => {
  throw new Error('Commands are turned off: there is no sandbox for Linux yet');
};
