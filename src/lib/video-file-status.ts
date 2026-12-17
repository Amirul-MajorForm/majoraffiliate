import { getStore } from './storage';
import { MAX_FILE_ATTEMPTS } from './video-files';

/** What the player should say about the saved copy of a tracked video. */
export function fileStatus(v: { fileKey: string | null; fileAttempts: number; campaignId: string | null; state: string }): 'saved' | 'saving' | 'failed' | null {
  if (v.fileKey) return 'saved';
  if (!v.campaignId || v.state !== 'OK' || !getStore()) return null;
  return v.fileAttempts >= MAX_FILE_ATTEMPTS ? 'failed' : 'saving';
}
