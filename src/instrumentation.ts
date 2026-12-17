export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if ((process.env.ENABLE_SCHEDULER ?? 'true') === 'false') return;
  const { tick } = await import('./lib/jobs');
  const g = globalThis as unknown as { __mfScheduler?: NodeJS.Timeout };
  if (g.__mfScheduler) return;
  g.__mfScheduler = setInterval(() => void tick(), 60_000);
  setTimeout(() => void tick(), 15_000);
}
