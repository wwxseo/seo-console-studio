import releases from '../../components/console/releases.json';
// Keep both distribution variants in sync with the release shown in the console.
export const version = /v(\d+\.\d+\.\d+)/.exec(String(releases[0][0]))![1];
