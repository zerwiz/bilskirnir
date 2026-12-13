/**
 * The phone app (android/) this hall serves to signed-in people. The APK is never in the repository or on a public
 * release: the operator copies it, with a `version` file, into the `android/` folder beside the hall's database
 * (or the folder BILSKIRNIR_ANDROID_DIR names).
 */
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../env.js';

export const APK_NAME = 'bilskirnir-android.apk';

export function androidApk(): { file: string; size: number; version: string } | null {
  const dir = process.env.BILSKIRNIR_ANDROID_DIR || path.join(path.dirname(env.dbPath), 'android');
  const file = path.join(dir, APK_NAME);
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return null;
    let version = '';
    try { version = fs.readFileSync(path.join(dir, 'version'), 'utf8').trim(); } catch { /* unnamed build */ }
    return { file, size: stat.size, version: version || 'unnamed' };
  } catch { return null; }
}
