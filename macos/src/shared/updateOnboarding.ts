export function shouldReplayIntroAfterUpdate(previousVersion: string | null, currentVersion: string): boolean {
  return Boolean(previousVersion) && previousVersion !== currentVersion;
}
