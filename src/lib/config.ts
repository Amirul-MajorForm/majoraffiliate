function int(name: string, def: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : def;
}

export const config = {
  get apifyToken() {
    return process.env.APIFY_TOKEN?.trim() || '';
  },
  get anthropicKey() {
    return process.env.ANTHROPIC_API_KEY?.trim() || '';
  },
  get resultsPerProfile() {
    return Math.min(int('APIFY_RESULTS_PER_PROFILE', 15), 50);
  },
  get maxRunsPerHour() {
    return int('APIFY_MAX_RUNS_PER_HOUR', 40);
  },
  get monthlyRunCap() {
    return int('APIFY_MONTHLY_RUN_CAP', 800);
  },
  get refreshIntervalDays() {
    return int('REFRESH_INTERVAL_DAYS', 14);
  },
  get refreshBatchSize() {
    return Math.max(1, int('REFRESH_BATCH_SIZE', 5));
  },
  get manualCooldownMinutes() {
    return int('MANUAL_REFRESH_COOLDOWN_MINUTES', 30);
  },
  get schedulerEnabled() {
    return (process.env.ENABLE_SCHEDULER ?? 'true') !== 'false';
  },
};
