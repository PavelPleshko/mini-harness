import { basename, sep } from 'node:path';

export const SECRET_FOLDERS = ['.ssh', '.aws', '.gnupg'];
export const SECRET_NAMES = [
  '.env',
  '.envrc',
  '.npmrc',
  '.netrc',
  '.pypirc',
  'credentials.json',
  'secrets.json',
  'service-account.json',
  'id_rsa',
  'id_ed25519',
  'id_ecdsa',
];
export const SECRET_BEGINNINGS = ['.env.'];
export const SECRET_ENDINGS = ['.pem', '.key', '.p12', '.pfx'];
export const EXAMPLES = ['.env.example', '.env.sample', '.env.template'];

export function isSecret(pathInProject: string): boolean {
  const path = pathInProject.toLowerCase();
  const name = basename(path);
  if (path.split(sep).some((folder) => SECRET_FOLDERS.includes(folder))) return true;
  if (EXAMPLES.includes(name)) return false;
  return (
    SECRET_NAMES.includes(name) ||
    SECRET_BEGINNINGS.some((beginning) => name.startsWith(beginning)) ||
    SECRET_ENDINGS.some((ending) => name.endsWith(ending))
  );
}
