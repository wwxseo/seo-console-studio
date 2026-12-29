'use client';
import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Globe,
  ShoppingBag,
  Check,
  ArrowRight,
  RefreshCw,
  Shield,
  KeyRound,
  ExternalLink,
} from 'lucide-react';
import { request, useRead, useAsync, useWork, errorText, domain, clearReads, type Obj } from './data';
import { Btn, Wait, Busy, Problem, Seg, Modal, IconBtn, Select, Notice } from './ui';
import { useText } from './i18n';
import { Merchant, Crawler } from './commerce';

const service: Obj = {
  bing: 'Bing',
  yandex: 'Yandex',
  gmc: 'Google Merchant Center',
  cloudflare: 'Cloudflare',
};
export function useConnections(site: string) {
  const [stored, save] = useState<Obj | null>(null),
    [busy, wait] = useState(''),
    [error, fail] = useState('');
  const state = useAsync('connections:' + site, () => request('connect', { action: 'list', site }), !!site);
  const saved = stored && stored.updated >= (state.data?.updated || 0) ? stored : state.data;
  async function apply(name: string, action: string, input: Obj = {}) {
    if (!saved || busy) return false;
    wait(name);
    fail('');
    try {
      const data = await request('connect', {
        site,
        provider: name,
        action,
        ...input,
        updated: saved.updated,
        confirmed: true,
      });
      save(data);
      clearReads();
      return true;
    } catch (e: any) {
      fail(errorText(e));
      if (e.status === 409) {
        save(null);
        state.retry();
      }
      return false;
    } finally {
      wait('');
    }
  }
  return { state, saved, apply, busy, error, fail };
}
type Config = ReturnType<typeof useConnections>;
export function Setup({
  name,
  c,
  done,
  directOnly = false,
}: {
  name: string;
  c: Config;
  done: () => void;
  directOnly?: boolean;
}) {
  const tx = useText();
  const [token, enter] = useState(''),
    [id, edit] = useState(''),
    [method, pick] = useState('service'),
    [manual, show] = useState(false);
  const cf = name === 'cloudflare',
    gmc = name === 'gmc',
    gsc = name === 'gsc',
    google = gsc || gmc,
    builtin = !cf && !google && !directOnly && !c.saved?.strict;
  const access = async (direct: boolean) => {
    if (
      await c.apply(name, direct ? 'connect' : 'useProvider', {
        account: id.trim(),
        token: token.trim(),
        method,
      })
    ) {
      enter('');
      done();
    }
  };
  return (
    <div className="setup stack tight">
      {cf && (
        <>
          <p className="fine">{tx('token 加密存在服务器上，爬虫访问数据每次实时读取，不保存。')}</p>
          <ol className="connect-steps">
            <li>{tx('在 Cloudflare 的 API 令牌页面选择「创建令牌」（Create Token）。')}</li>
            <li>{tx('选「从头开始」（Custom / 创建自定义令牌）。')}</li>
            <li>{tx('区域范围选「包括」，也可以只选择你要读取的这个站点。')}</li>
            <li>
              {tx(
                '在「搜索权限组」里搜索 Zone，勾选 Zone Read（区域读取）。再搜索 Analytics，勾选 Analytics Read（分析读取）。只选这两个只读权限，保留所有带 Edit 的权限为未选中。',
              )}
            </li>
            <li>{tx('继续创建令牌，将只显示一次的 token 复制到下方。')}</li>
          </ol>
        </>
      )}
      {google && (
        <>
          {gmc && (
            <label className="field">
              <b>Merchant Center ID</b>
              <input
                className="textctl"
                autoComplete="off"
                placeholder={tx('数字账号 ID')}
                value={id}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
          )}
          <div>
            <Seg
              options={[
                ['service', '服务账号'],
                ['token', '访问令牌'],
              ]}
              value={method}
              onChange={(v) => {
                pick(v);
                enter('');
                c.fail('');
              }}
            />
          </div>
          <small>
            {gsc
              ? tx(
                  method === 'service'
                    ? '使用具备当前资源只读权限的 Google 服务账号。请先在该项目启用 Search Console API。'
                    : '使用具备 webmasters.readonly 权限的访问令牌。令牌过期后需要重新连接。',
                )
              : tx(
                  method === 'service'
                    ? '使用具备此商家报告读取权限的专用 Google 服务账号。请确保项目已启用 Merchant API 并完成开发者注册。'
                    : '使用带 content 权限的有效 Google OAuth 访问令牌。此方式在令牌过期后需要重新连接。',
                )}
          </small>
          {method === 'service' && (
            <label className="field">
              <span>{tx('服务账号 JSON 文件')}</span>
              <input
                type="file"
                accept="application/json,.json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  enter('');
                  c.fail('');
                  if (file.size > 16000) {
                    c.fail(tx('文件过大。'));
                    return;
                  }
                  enter(await file.text());
                }}
              />
            </label>
          )}
        </>
      )}
      {builtin && (
        <>
          <div className="row wrap">
            <Btn sm primary disabled={!!c.busy} onClick={() => access(false)}>
              {tx('使用已授权的连接')}
            </Btn>
            <button className="blue fine" onClick={() => show(!manual)}>
              {tx(manual ? '收起' : '使用其他凭据')}
            </button>
          </div>
          {manual && (
            <small>
              {tx(
                name === 'bing'
                  ? '输入已验证当前网址的 Bing Webmaster API Key。'
                  : '输入已验证当前网址的 Yandex Webmaster OAuth Token。',
              )}
            </small>
          )}
        </>
      )}
      {(!builtin || manual) && (
        <div className="row wrap">
          {(!google || method === 'token') && (
            <input
              type="password"
              aria-label="API token"
              className="textctl grow"
              placeholder={
                tx('粘贴 ') +
                (gsc ? 'Search Console' : service[name]) +
                (name === 'bing' ? ' API Key' : ' API token')
              }
              autoComplete="new-password"
              maxLength={6000}
              value={token}
              onChange={(e) => enter(e.target.value)}
            />
          )}
          <Btn
            primary
            disabled={!token.trim() || (gmc && !id.trim()) || !!c.busy}
            onClick={() => access(true)}
          >
            {c.busy ? tx('验证中…') : tx('连接') + ' ' + (gsc ? 'Search Console' : service[name])}
          </Btn>
        </div>
      )}
      {c.error && <Problem message={c.error} />}
    </div>
  );
}
export function Connections({ site }: { site: string }) {
  const w = useWork(),
    tx = useText(),
    c = useConnections(site);
  const [open, show] = useState(''),
    [revoke, ask] = useState(''),
    [revision, reload] = useState(0);
  const p = c.saved?.providers;
  const check = (provider: string, name: string, args: Obj) =>
    useAsync(
      'check-' + site + provider + revision,
      async () => (await request('data', { name, args: { site_url: site, ...args } })).data,
      !!p?.[provider]?.preset,
    );
  const bing = check('bing', 'get_bing_search', { days: 7, limit: 1 }),
    yandex = check('yandex', 'get_yandex_diagnostics', {});
  const status: Obj = { bing, yandex };
  const done = () => {
    show('');
    ask('');
    reload((n) => n + 1);
    w.notify('已连接');
  };
  const choose = (name: string) => {
    show(name === open ? '' : name);
    c.fail('');
  };
  return (
    <div className="stack connections">
      <div className="stack tight">
        <div className="between">
          <h2>{tx('数据连接')}</h2>
          <small>{tx('仅用于只读分析')}</small>
        </div>
        <p className="fine">{tx('连接外部站长平台或 Cloudflare 后，对应的数据面板会自动出现在导航栏。')}</p>
      </div>
      {site ? (
        <Wait state={c.state}>
          <div className="grid2 conns">
            {Object.entries({ gsc: 'Google Search Console', ...service }).map(([name, label]) => {
              const row = p?.[name] || {};
              const waiting = !p || (row.preset && status[name]?.loading);
              const connected = row.connected || (row.preset && !!status[name]?.data);
              const expanded = open === name,
                cf = name === 'cloudflare';
              return (
                <section
                  data-service={name}
                  className={'panel p12 ' + (cf || expanded ? 'fullspan' : '')}
                  key={name}
                >
                  <div className="row">
                    <div className="grow">
                      <div className="row">
                        <button
                          className="medium text-left"
                          onClick={() => w.nav({ site, tab: name === 'gsc' ? '' : name })}
                        >
                          {tx(label)}
                        </button>
                        {cf && <span className="pill">{tx('爬虫日志')}</span>}
                        {name === 'gsc' && <span className="pill">{tx('只读')}</span>}
                      </div>
                      {!waiting && (
                        <small>
                          {tx(
                            connected
                              ? row.preset
                                ? '通过 FuckSEO 读取'
                                : '已直连'
                              : row.disabled
                                ? '已断开'
                                : row.preset && status[name]?.error
                                  ? '无法读取，请检查连接'
                                  : '未连接',
                          )}
                          {cf &&
                            !connected &&
                            tx(' · 填入只读 API token 后实时读取搜索引擎爬虫访问记录，不保存数据')}
                        </small>
                      )}
                    </div>
                    {!waiting &&
                      (connected ? (
                        <Btn
                          sm
                          disabled={!!c.busy}
                          onClick={() => {
                            c.fail('');
                            ask(name);
                          }}
                        >
                          {tx('断开')}
                        </Btn>
                      ) : (
                        <Btn
                          primary={!expanded}
                          sm
                          disabled={!!c.busy}
                          aria-expanded={expanded}
                          onClick={() => choose(name)}
                        >
                          {tx(expanded ? '收起' : '连接')}
                        </Btn>
                      ))}
                  </div>
                  {expanded && <Setup name={name} c={c} done={done} />}
                </section>
              );
            })}
          </div>
        </Wait>
      ) : (
        <small>{tx('请选择站点')}</small>
      )}
      {revoke && (
        <Modal
          title={tx('断开') + ' ' + (revoke === 'gsc' ? 'Google Search Console' : service[revoke])}
          width={440}
          close={() => ask('')}
          footer={
            <>
              <Btn disabled={!!c.busy} onClick={() => ask('')}>
                {tx('取消')}
              </Btn>
              <Btn
                disabled={!!c.busy}
                className="danger"
                onClick={async () => {
                  if (await c.apply(revoke, 'disconnect')) {
                    ask('');
                    show('');
                    w.notify('已断开');
                  }
                }}
              >
                {tx('确认断开')}
              </Btn>
            </>
          }
        >
          <p>
            {domain(site)} ·{' '}
            {tx(
              p?.[revoke]?.connected
                ? '断开将移除本站保存的对应凭据，不会更改第三方平台的权限。'
                : '断开后，此工作台及其 MCP 不再从该连接读取这个站点的数据，已授权账号的其他应用不受影响。',
            )}
          </p>
          {c.error && <Problem message={c.error} />}
        </Modal>
      )}
    </div>
  );
}
export function PlatformPanel({ kind }: { kind: 'gmc' | 'cloudflare' }) {
  const w = useWork(),
    tx = useText(),
    c = useConnections(w.site);
  const [open, show] = useState(false);
  if (c.state.error) return <Problem message={c.state.error} retry={c.state.retry} />;
  if (!c.saved) return <Busy />;
  const merchant = kind === 'gmc';
  if (c.saved.providers[kind].connected)
    return merchant ? <Merchant key={w.site} /> : <Crawler key={w.site} />;
  if (w.user.reader)
    return (
      <section className="panel connect-block">
        <h2>{service[kind]}</h2>
        <small>{tx('此站点尚未连接，请联系团队管理员。')}</small>
      </section>
    );
  return (
    <section className={'panel connect-block ' + (merchant ? 'merchant' : '')}>
      {merchant && (
        <span className="panel centered shop-mark">
          <ShoppingBag size={20} />
        </span>
      )}
      <h2>{tx(merchant ? '连接 Google Merchant Center' : '连接 Cloudflare')}</h2>
      <p className="muted">
        {tx(
          merchant
            ? '授权后可查看免费商品列表与购物广告表现、商品拒登诊断、GSC × GMC 高优先待修商品页、价格竞争力与数据源状态。'
            : '站点用 Cloudflare 的话，在设置里填一个只读的 Cloudflare API token，这里就会显示 Googlebot、Bingbot 等搜索引擎爬虫每天访问了哪些网址、返回了什么状态码。',
        )}
      </p>
      {merchant && (
        <small>
          {tx(
            '说明：Google Merchant API 仅提供统一权限范围（content），但本工具严格只执行只读查询，绝不会修改你的任何商品、价格或账户配置。',
          )}
        </small>
      )}
      {open ? (
        <Setup name={kind} c={c} done={() => show(false)} />
      ) : (
        <div>
          <Btn
            primary
            sm={!merchant}
            onClick={() => {
              if (merchant) show(true);
              else w.nav({ tab: 'settings_general' });
            }}
          >
            {tx(merchant ? '连接 Merchant Center' : '去设置')}
          </Btn>
        </div>
      )}
    </section>
  );
}
export function BrandAccess({ c }: { c: Config }) {
  const tx = useText(),
    w = useWork();
  const [active, set] = useState(false);
  const ok = c.saved?.providers?.gsc?.connected;
  if (w.user.reader) return null;
  if (c.state.error) return <Problem message={c.state.error} retry={c.state.retry} />;
  if (!c.saved) return <Busy />;
  return (
    <div className="stack tight brand-access">
      <div className="between">
        <small>
          {ok ? tx('已连接 Search Console 只读权限') : tx('品牌分类需先连接 Search Console 只读权限。')}
        </small>
        <Btn sm onClick={() => set(!active)}>
          {tx(active ? '取消' : ok ? '断开' : '连接')}
        </Btn>
      </div>
      {active &&
        (ok ? (
          <>
            <p className="fine">{tx('仅断开本站用于品牌分类的只读连接。')}</p>
            <Btn
              sm
              disabled={!!c.busy}
              onClick={async () => {
                if (await c.apply('gsc', 'disconnect')) set(false);
              }}
            >
              {tx('确认断开')}
            </Btn>
            {c.error && <Problem message={c.error} />}
          </>
        ) : (
          <Setup name="gsc" c={c} done={() => set(false)} />
        ))}
    </div>
  );
}
