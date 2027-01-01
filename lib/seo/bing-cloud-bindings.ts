// Only the two server-side collector settings belong in the dashboard API context.
export function bingCloudBindings(source: object) {
  const env = source as { BING_CLOUD_KEY?: string; BING_CLOUD_URL?: string };
  const url = env.BING_CLOUD_URL?.trim().replace(/\/$/, '');
  if (!env.BING_CLOUD_KEY || !url || !/^https:\/\/[a-z0-9.-]+\/v1$/.test(url)) return {};
  return { BING_CLOUD_KEY: env.BING_CLOUD_KEY, BING_CLOUD_URL: url };
}
