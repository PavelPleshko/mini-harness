export type Folders = { project: string; temp: string };
export type CommandLine = [program: string, ...args: string[]];
export type Sandbox = (command: string, folders: Folders) => CommandLine;
