import type { Platform } from './types';
import { createServerPlatform } from './server';
import { createArtifactPlatform } from './artifact';

declare const __ATRV_TARGET__: 'web' | 'artifact';

let current: Platform | null = null;
export async function getPlatform(): Promise<Platform> {
  if (current) return current;
  const server = __ATRV_TARGET__ === 'web' ? await createServerPlatform() : null;
  current = server ?? (await createArtifactPlatform());
  await current.init();
  return current;
}
export const platform = () => current!;
