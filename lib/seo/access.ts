import { scopedSources } from './source-router';
import { isBrandQuery, checkBranded } from './gsc';
import { webmasterRead, connections } from './connections';
import { getAccount } from './accounts';
import { Issue, runTool, check, writes } from './provider';
import { type Item, read, put, modify, siteArg, textArg, dateAt, needDB } from './store';
import { baseline } from './baseline';
import { withKeywords } from './tracking';
import { editedRead } from './workspace';

type User = { id: string; email: string };
const base = '@private-workspace-grants-v1';
const prefix = (id?: string) => base + (id ? '::' + id : '');
const idKey = 'records';
type Records = { owner: string; teams: Item[]; links: Item[] };
const fresh = (): Records => ({ owner: '', teams: [], links: [] });
export const emailAddress = (s: any) => {
  const addr = textArg(s, 254).toLowerCase();
  if (!/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(addr))
    throw new Issue(400, '请填写有效的邮箱地址。');
  return addr;
};
const live = (x: Item) => x.until > Date.now();
const missing = () => new Issue(404, '链接不存在、已撤销或已过期。');
const id = () => crypto.randomUUID();
const emailCompare = (s: string) => s.trim().toLowerCase();
async function authorizedSites(env: Cloudflare.Env, input: any) {
  if (!Array.isArray(input) || input.length > 250) throw new Issue(400, '请检查站点列表。');
  const requested = [...new Set<string>(input.map(siteArg))];
  if (!requested.length) return [];
  const data = await runTool(env, 'list_sites', {});
  const sites = new Set((data.sites || []).map((s: any) => s.site_url || s));
  if (requested.some((s) => !sites.has(s))) throw new Issue(403, '无法授权不属于当前账号的站点。');
  return requested;
}
async function snapshotClear(env: Cloudflare.Env, key: string) {
  const root = prefix(env.profileRef);
  await needDB(env)
    .prepare('DELETE FROM preferences WHERE user_id=? AND pref_key=?')
    .bind(root, 'cipher:' + key)
    .run();
}
async function purge(env: Cloudflare.Env, previous: Records, after: Records) {
  for (const l of previous.links)
    if (l.kind === 'snapshot' && !after.links.some((n) => l.id === n.id)) await snapshotClear(env, l.id);
}
export async function manageAccess(env: Cloudflare.Env, user: User, b: Item) {
  const root = prefix(env.profileRef);
  const current = await read<Records>(env, root, idKey, fresh());
  if (current.value.owner && current.value.owner !== user.id)
    throw new Issue(403, '仅原创建账号可管理授权。');
  let { teams, links } = current.value;
  links = links.filter(live);
  const info = () => ({ teams, links, updated: current.updated, account: env.profileRef || '' });
  if (b.action === 'list') return info();
  if (b.confirmed !== true || b.updated !== current.updated)
    throw new Issue(409, '请重新加载最新的权限列表再确认。');
  let created = '';
  if (b.action === 'team.create') {
    if (teams.length >= 30) throw new Issue(400, '最多可创建 30 个团队。');
    const name = textArg(b.name, 60);
    if (teams.some((t) => t.name === name)) throw new Issue(409, '团队名称已存在。');
    const team = { id: id(), name, sites: [], members: [] as Item[], created: Date.now() };
    teams = [...teams, team];
    created = team.id;
  } else if (b.action === 'link.create') {
    if (!['live', 'snapshot'].includes(b.kind) || ![1, 7, 30].includes(b.days))
      throw new Issue(400, '请选择链接类型与有效期。');
    const [site] = await authorizedSites(env, [b.site]);
    if (links.filter((l) => l.kind === b.kind).length >= 10)
      throw new Issue(409, '同类型最多保留 10 条有效链接。');
    const path = textArg(b.path, 8192);
    if (
      !path.startsWith('/app?') ||
      new URL(path, 'https://private.invalid').searchParams.get('site') !== site
    )
      throw new Issue(400, '无法读取分享范围。');
    created = id();
    const entry = {
      kind: b.kind,
      site,
      path: b.kind === 'live' ? path : '',
      remark: textArg(b.remark, 100, true),
      id: created,
      created: Date.now(),
      until: Date.now() + b.days * 86400000,
      asOf: dateAt(-2),
    };
    if (b.kind === 'snapshot') {
      if (
        typeof b.sealed !== 'string' ||
        b.sealed.length > 1080000 ||
        !/^v1\.[\w-]{16}\.[\w-]{24,}$/.test(b.sealed)
      )
        throw new Issue(400, '报告未加密或内容过大。请减少勾选的板块。');
      await put(env, root, 'cipher:' + created, b.sealed, 0);
    }
    links = [entry, ...links];
  } else if (b.action === 'link.revoke') {
    if (!links.some((a) => a.id === b.id)) throw missing();
    links = links.filter((a) => a.id !== b.id);
  } else {
    const team = teams.find((t) => t.id === b.team);
    if (!team) throw missing();
    if (b.action === 'team.delete') teams = teams.filter((x) => x.id !== team.id);
    else if (b.action === 'team.name') {
      const name = textArg(b.name, 60);
      if (teams.some((t) => t.id !== team.id && t.name === name)) throw new Issue(409, '团队名称已存在。');
      team.name = name;
    } else if (b.action === 'team.sites') {
      team.sites = await authorizedSites(env, b.sites);
      team.members = team.members.map((m: Item) => ({
        ...m,
        sites: m.sites.filter((s: string) => team.sites.includes(s)),
      }));
    } else if (b.action === 'member.add' || b.action === 'member.update') {
      const email = emailAddress(b.email);
      if (email === emailCompare(user.email)) throw new Issue(400, '你已经是这个团队的管理员。');
      const match = team.members.find((m: Item) => m.email === email);
      if (match && b.action === 'member.add') throw new Issue(409, '该邮箱已经存在。');
      if (!match && b.action === 'member.update') throw missing();
      if (!Array.isArray(b.sites) || !b.sites.length || b.sites.some((s: any) => !team.sites.includes(s)))
        throw new Issue(400, '请选择团队中的站点。');
      const role = b.role === 'contributor' ? 'contributor' : 'viewer';
      if (match) Object.assign(match, { role, sites: b.sites });
      else {
        if (team.members.length >= 100) throw new Issue(400, '团队成员上限为 100 人。');
        created = id();
        team.members.push({
          id: created,
          email,
          sites: b.sites,
          role,
          created: Date.now(),
          until: Date.now() + 7 * 86400000,
        });
      }
    } else if (b.action === 'member.remove') team.members = team.members.filter((m: Item) => m.id !== b.id);
    else if (b.action === 'member.renew') {
      const person = team.members.find((m: Item) => m.id === b.id && !m.joined);
      if (!person) throw missing();
      person.id = created = id();
      person.until = Date.now() + 7 * 86400000;
    } else throw new Issue(400, '无效操作。');
  }
  const next = { owner: user.id, teams, links };
  try {
    current.updated = await put(env, root, idKey, next, current.updated);
  } catch (e) {
    if (created && b.kind === 'snapshot') await snapshotClear(env, created);
    throw e;
  }
  try {
    await purge(env, current.value, next);
  } catch {}
  return { ...info(), created };
}
const allowed = new Set([
  'get_dashboard',
  'get_decay_map',
  'get_query_changes',
  'get_site_sparkline',
  'get_core_update_impact',
  'get_query_counting',
  'get_international_seo',
  'get_cannibalization',
  'get_page_detail',
  'get_query_detail',
  'get_striking_distance',
  'get_rank_tracking',
  'get_new_pages',
  'get_segment_trends',
  'get_topic_clusters',
  'query_gsc',
]);
const platformReads = [
  'get_bing_search',
  'get_bing_crawl',
  'get_yandex_links',
  'get_yandex_indexing',
  'get_yandex_diagnostics',
];
export async function reader(env: Cloudflare.Env, user: User, b: Item) {
  if (!/^[a-f0-9-]{36}$/.test(b.id) || (b.account && !/^[a-f0-9-]{36}$/.test(b.account))) throw missing();
  const root = prefix(b.account);
  const current = await read<Records>(env, root, idKey, fresh());
  const { owner, links, teams } = current.value;
  const link = links.find((l) => l.id === b.id && live(l));
  const team = teams.find((t) => t.members.some((m: Item) => m.id === b.id));
  const person = team?.members.find((m: Item) => m.id === b.id);
  if (!link && !person) throw missing();
  if (b.account) {
    if (!owner.endsWith('::' + b.account)) throw missing();
    const resolved = await getAccount(env, owner.slice(0, -38), b.account);
    env = resolved.env;
  }
  env = await scopedSources(env, owner);
  if (person) {
    if (person.email !== emailCompare(user.email) || (person.uid && person.uid !== user.id))
      throw new Issue(403, '仅受邀邮箱对应的账号可以使用此邀请。');
    if (!person.joined) {
      if (!live(person)) throw missing();
      if (b.action === 'open')
        return { invite: true, team: team!.name, sites: person.sites, role: person.role };
      if (b.action !== 'accept' || b.confirmed !== true) throw new Issue(403, '请先接受邀请。');
      person.joined = Date.now();
      person.uid = user.id;
      await put(env, root, idKey, current.value, current.updated);
    }
  }
  if (link?.kind === 'snapshot') {
    if (b.action !== 'open') throw new Issue(403, '快照不提供数据接口。');
    const x = await read(env, root, 'cipher:' + b.id, '');
    if (!x.value) throw missing();
    return { kind: 'snapshot', sealed: x.value, until: link.until };
  }
  const sites: string[] = link ? [link.site] : person.sites;
  const asOf = link?.asOf || dateAt(-2);
  if (b.action === 'open' || b.action === 'accept')
    return {
      kind: link ? 'live' : 'team',
      sites,
      team: team?.name,
      role: person?.role || 'viewer',
      asOf,
      path: link?.path || '',
      until: link?.until,
    };
  if (b.action === 'hints' && sites.includes(b.site)) {
    const known = await withKeywords(
      env,
      owner,
      b.site,
      await baseline(env, { kind: 'tracking', site: b.site }),
    );
    return { tracked: known.tracked || [], date: known.date, updated: known.updated };
  }
  if (b.action === 'shared' && team && sites.includes(b.site) && ['experiments', 'groups'].includes(b.key)) {
    const pref = await read<Item[]>(env, owner, b.key + ':' + b.site, []);
    return {
      value: (Array.isArray(pref.value) ? pref.value : []).filter(
        (x) => b.key === 'groups' || x.shared === true,
      ),
      updated: pref.updated,
    };
  }
  if (b.action === 'platform' && team && sites.includes(b.site)) {
    if (b.mode === 'list') {
      const { providers } = (await connections(env, owner, { action: 'list', site: b.site })) as Item;
      return {
        providers: Object.fromEntries(
          ['cloudflare', 'gmc'].map((name) => [name, { connected: !!providers[name]?.connected }]),
        ),
      };
    }
    if (b.mode === 'data' && ['cloudflare', 'gmc'].includes(b.provider)) {
      return connections(env, owner, {
        action: 'data',
        site: b.site,
        provider: b.provider,
        view: b.view,
        bot: b.bot,
        days: b.days,
      });
    }
    throw new Issue(403, '团队成员只能查看已关联站点的数据。');
  }
  if (b.action === 'team.notes' && team) {
    const site = siteArg(b.site);
    if (!sites.includes(site)) throw new Issue(403, '未授权站点。');
    const key = 'board:' + team.id + ':' + site;
    if (!b.note) return read<Item[]>(env, root, key, []);
    if (person.role !== 'contributor' || b.confirmed !== true) throw new Issue(403, '你没有编辑权限。');
    const memo = {
      id: id(),
      title: textArg(b.note.title),
      text: textArg(b.note.text, 1500, true),
      date: dateAt(),
      author: user.email,
    };
    return modify<Item[]>(env, root, key, [], (xs) => [memo, ...xs].slice(0, 200), b.updated);
  }
  if (b.action !== 'data') throw new Issue(403, '只读链接。');
  const name = b.name,
    args = { ...b.args };
  if (
    !sites.includes(args.site_url) ||
    writes.has(name) ||
    (!allowed.has(name) && !(person && [...platformReads, 'get_notes'].includes(name)))
  )
    throw new Issue(403, '报告未包含此数据。');
  if (name === 'query_gsc' && isBrandQuery(args)) checkBranded(args);
  else check(name, args);
  if (link && name === 'query_gsc') {
    if (!args.start_date && !args.end_date) {
      args.end_date = asOf;
      args.start_date = dateAt(1 - (args.days || 28), asOf);
    }
    if (!args.start_date || !args.end_date || args.end_date > asOf)
      throw new Issue(400, '日期超出本次分享的数据范围。');
    delete args.days;
    delete args.data_state;
  }
  const res =
    (await webmasterRead(env, owner, name, args)) ??
    (await editedRead(env, owner, name, args)) ??
    (await runTool(env, name, args));
  if (name === 'get_notes') {
    const notes = res.notes
      .filter((n: Item) => n.shared === true)
      .map((n: Item) => ({ title: n.title, date: n.date, description: n.description }));
    return { data: { notes } };
  }
  return { data: res };
}

export async function teamBoard(env: Cloudflare.Env, user: User, b: Item) {
  const root = prefix(env.profileRef);
  const grants = (await read<Records>(env, root, idKey, fresh())).value;
  const team = grants.teams.find((t) => t.id === b.team);
  if (grants.owner !== user.id || !team || !team.sites.includes(b.site)) throw missing();
  const key = 'board:' + team.id + ':' + siteArg(b.site);
  if (!b.note && !b.remove) return read<Item[]>(env, root, key, []);
  if (b.confirmed !== true) throw new Issue(403, '请确认后再操作。');
  if (b.remove)
    return modify<Item[]>(env, root, key, [], (xs) => xs.filter((n) => n.id !== b.remove), b.updated);
  const note = {
    id: id(),
    date: dateAt(),
    author: user.email,
    title: textArg(b.note.title),
    text: textArg(b.note.text, 1500, true),
  };
  return modify<Item[]>(env, root, key, [], (xs) => [note, ...xs].slice(0, 200), b.updated);
}
