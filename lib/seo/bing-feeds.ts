import { Issue } from './provider';
import type { Item } from './store';

export function childFeeds(saved: Item | null | undefined, site: string, host: string, parent: Item) {
  if (
    !parent ||
    typeof parent.url !== 'string' ||
    !saved ||
    saved.version !== 1 ||
    saved.site !== site ||
    saved.bing_site !== host ||
    !Array.isArray(saved.groups)
  )
    throw new Issue(404, '尚无这张站点地图的子记录。可在本站连接 Bing Webmaster 读取。');
  const found = saved.groups.find((group: Item) => group?.parent?.url === parent.url);
  if (!found || !Array.isArray(found.children))
    throw new Issue(404, '尚无这张站点地图的子记录。可在本站连接 Bing Webmaster 读取。');
  const changed = ['submitted', 'url_count', 'last_crawled'].some((k) => found.parent[k] !== parent[k]);
  return { children: found.children, as_of: saved.asOf, changed };
}
