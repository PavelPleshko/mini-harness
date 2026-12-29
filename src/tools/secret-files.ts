import { basename, sep } from 'node:path';

const SECRET_FOLDERS = ['.ssh', '.aws', '.gnupg'];
const SECRET_NAMES = ['.env', '.npmrc', '.netrc', '.pypirc', 'credentials.json', 'id_rsa', 'id_ed25519', 'id_ecdsa'];
const SECRET_ENDINGS = ['.pem', '.key', '.p12', '.pfx'];
const EXAMPLES = ['.env.example', '.env.sample', '.env.template'];

export function isSecret(pathInProject: string): boolean {
  const path = pathInProject.toLowerCase();
  const name = basename(path);
  if (EXAMPLES.includes(name)) return false;
  return (
    SECRET_NAMES.includes(name) ||
    name.startsWith('.env.') ||
    SECRET_ENDINGS.some((ending) => name.endsWith(ending)) ||
    path.split(sep).some((folder) => SECRET_FOLDERS.includes(folder))
  );
}
