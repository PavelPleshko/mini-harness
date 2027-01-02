export type Files = Record<string, string>;

export type Result = {
  answer: string;
  files: Files;
  run: (script: string) => Promise<string>;
};

export type EvalTask = {
  name: string;
  prompt: string;
  files: Files;
  usesGit?: true;
  afterEdit?: string;
  check: (result: Result) => void | Promise<void>;
  solution: { answer?: string; files?: Files };
};
