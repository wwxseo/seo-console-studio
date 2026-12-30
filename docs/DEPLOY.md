# 自部署与运维

适用于一个组织或个人维护的一套工作台。每次正式安装独立生成管理员密码和密钥。首次使用建议先在本机完成登录、登记属性和一小段数据的采集，再配置远程访问。只想看看功能时，按 [README 演示步骤](../README.md#快速体验) 即可。

## 安装前

- 选择一台可以持久保存数据的主机。数据库使用本地磁盘上的 SQLite，单个 Web 进程访问它。不要用多副本或跨机器共享同一个数据库。临时容器文件系统不能用来长期保存历史。
- 安装 [Docker 与 Compose](https://docs.docker.com/compose/install/) 或 [Node.js 24](https://nodejs.org/en/download)。以下命令在项目根目录执行，使用 POSIX shell。两个部署方案任选其一。
- 生产环境用专属的低权限系统账号，限制数据目录、备份和配置文件的读取权限。出网只应开放完成所用功能需要的目的地。安装阶段需要访问 npm，容器构建还需要下载基础镜像。
- 克隆项目时可指定 [已发布版本](https://github.com/wwxseo/seo-console-studio/releases)。建议保留运行版本号和上一次可用的备份。

```bash
git clone https://github.com/wwxseo/seo-console-studio.git
cd seo-console-studio
git rev-parse HEAD
```

### Docker Compose

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -w /app node:24-bookworm-slim node scripts/setup.mjs
# 用本机编辑器查看并按需修改 .env
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
docker compose exec -T studio node scripts/healthcheck.mjs
```

最后一条命令成功时无输出，退出码为 0。配置文件保留在宿主机，业务文件放在项目专属的 `studio-data` 卷。容器服务名为 `studio`，以普通用户运行。默认映射 `127.0.0.1:3470`。在远程服务器上安装时，浏览器所在电脑的 `127.0.0.1` 和远程服务器是两台机器，可以先用 SSH 端口转发测试，或直接按下文配置 HTTPS。

```bash
# 在个人电脑上执行，把账号和主机替换成自己的
ssh -N -L 3470:127.0.0.1:3470 user@server.example
```

更改 `.env` 后执行 `docker compose up -d --force-recreate --wait` 使进程读入新配置。Compose 在容器中使用固定的 `HOST`、`PORT` 和 `DATA_DIR`。仅改宿主机端口时，同时调整端口映射的左侧和浏览器访问地址。注意固定 Compose 项目名或保持项目目录名不变，改名后可能指向新的空卷。

### Node.js

```bash
npm ci
npm run setup
# 用本机编辑器查看并按需修改 .env
npm run build
npm start
```

在另一个终端执行 `curl -fsS http://127.0.0.1:3470/healthz`。使用原始本机配置时应返回 `{"ok":true}`。修改 `PUBLIC_ORIGIN` 后请从新地址访问，或在项目根目录执行 `node --env-file=.env scripts/healthcheck.mjs`。

长期运行时用主机的进程管理器启动 `node --env-file=.env dist/server.cjs`，工作目录设为项目根目录。运行账号需要读取 `dist`、`drizzle`、`.env` 和依赖，且只需对专属数据目录有写权限。应用按文件名顺序执行尚未应用的 SQL 迁移。不要手工删除迁移记录。

## 首次登录与验收

1. 打开 [http://127.0.0.1:3470/app](http://127.0.0.1:3470/app)，输入 `.env` 中的管理员邮箱和随机密码。默认邮箱只是登录名，不会接收验证码。`npm run setup` 不会覆盖已存在的文件。
2. 新库初始站点数为零。打开「数据中心」，登记完整属性。网址前缀的协议、子域名和路径要与平台一致。`sc-domain:example.com` 和 `https://example.com/` 是两个独立属性。
3. 任选一种方式验证数据。可以使用「导入每日历史」导回本工具导出的每日 JSON，也可以按 [平台接入步骤](../README.md#连接自己的站点) 绑定官方凭据，选择已出数的日期采集。
4. 对照平台相同日期、搜索类型、属性的日总数。只有日统计时，总览可以显示点击和展示，关键词或页面报表需要另外采集对应维度。查看日期覆盖与截断标记后再分析差异。
5. 重新启动服务并再次登录，确认站点和历史仍存在。用隐私窗口验证未登录访问 `/api/session` 返回 401。`/healthz` 只用于探测服务存活。
6. 若要接入其他应用，按 [REST 与 MCP 文档](API.md) 创建独立、可撤销的只读密钥。

## 使用自己的域名

假设用于访问的地址是 `https://seo.example.com`。将 DNS 记录指向反向代理，代理和工作台运行在同一台宿主机。先将 `.env` 中的 `PUBLIC_ORIGIN` 改为 `https://seo.example.com`，重新启动 Node 进程或重建容器。示例按域名根路径部署。非标准端口也要写入 `PUBLIC_ORIGIN`。

**使用 Caddy**

下方配置放入已有 Caddyfile 中。申请证书前确认 DNS 和入站端口已就绪。参见 [Caddy 反向代理文档](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)。

```caddyfile
seo.example.com {
    reverse_proxy 127.0.0.1:3470
}
```

**使用 Nginx**

已有 HTTPS 站点时，可将下面片段放在匹配域名的 `server` 块中。证书由部署者管理。参见 [Nginx 代理模块](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)。

```nginx
location / {
    proxy_pass http://127.0.0.1:3470;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 8m;
    proxy_read_timeout 120s;
    proxy_cache off;
}
```

保留浏览器原始 Host 和 Origin。请勿给所有请求补一个固定的 Origin。不要代理演示端口 3471。反代如也部署在容器内，请使用容器间可达的内网地址，无需把工作台端口暴露给公网。

完成后检查 `https://seo.example.com/healthz`、登录、退出、只读报表和一条受保护的 API。避免给工作台启用公共缓存。代理日志建议去掉查询串、身份头和请求体。敏感场景可以增加 VPN 或额外的访问控制。

## 管理多个独立账号

同一套安装可以让一个管理员分开管理多个项目。主账号以外最多添加 12 个账号。独立账号和查看者的用途不同，前者供管理员整理数据，后者给团队成员单独登录。

1. 在头像菜单打开「添加账号」，输入唯一名称，点击「创建账号」。
2. 当前标签页会切到新的空账号。打开数据中心登记属性，再连接官方平台或导入历史。每个账号单独保管平台授权。
3. 通过头像菜单「切换账号」返回主账号或其他项目。不同标签页可分别工作。Web 端备份时先核对当前账号。
4. 停用独立账号会保留数据并暂停访问。该账号原有的团队权限、未过期分享链接和应用密钥在重新启用时恢复，若需永久取消访问请先撤销相关权限。停用的账号仍计入数量上限。
5. 在服务器执行一次采集时，用 `--account "项目名称"` 选择启用的独立账号。名称有误或已停用时命令会停止。`--dry-run` 仅预览日期范围，不会查询账号或授权。

### 本机代理与网络

普通服务器保留 `WEBMASTER_TUN_DNS=0`。若可信的本机 TUN 代理对官方域名返回 `198.18.0.0/15` 内的虚拟地址，先尝试给这些域名使用常规 DNS。确需经过代理时，可在私有配置中设置 `WEBMASTER_TUN_DNS=1` 并重启。

此选项只对固定的 Google 授权与搜索接口、Bing Webmaster 和 Yandex Webmaster HTTPS 请求生效。证书校验保留，其他地址及自定义站点地图请求仍遵循默认出站检查。停用代理时恢复默认值。不要为排错关闭 TLS 校验。

## 团队成员

管理员先在服务器创建登录账号，再到工作台为同一邮箱授权站点和角色。登录密码只在创建时显示一次，请通过安全方式交给本人。两个部署方式任选一种。

```bash
# Node.js
npm run reader -- add person@example.test
# Docker
docker compose exec studio npm run reader -- add person@example.test
```

进入「团队」创建团队并添加站点，邀请指定邮箱。将生成的链接单独交给对方，成员用对应账号登录后在有效期内接受。工作台不会自动发出邀请邮件。只读成员可查看授权范围内的数据，协作者还可按权限增加笔记。

停用时先在团队中移除成员并撤销相关分享，再移除查看者登录账号。移除后已有会话在下一次请求时失效。同一个邮箱日后如要重用，应重新核对授权。

```bash
npm run reader -- remove person@example.test
# Docker 等效命令
docker compose exec studio npm run reader -- remove person@example.test
```

## 整机备份与恢复

先停止采集、导入及其他写入，等正在执行的命令结束。以下命令假设 `/secure` 是只有当前运维人员能访问的受保护目录。每次使用新的备份文件名并检查命令退出状态。请在**独立的安全位置**额外备份原始 `.env`，特别是 `SITE_VAULT_KEY`。备份和丢失的密钥不能互相替代。

### Docker 数据卷

在当前项目目录执行。`-T` 关闭伪终端，防止二进制归档被终端处理。备份方案参见 [Docker 卷管理](https://docs.docker.com/engine/storage/volumes/) 与 [Compose run](https://docs.docker.com/reference/cli/docker/compose/run/)。

```bash
set -e
umask 077
archive=/secure/studio-data-$(date +%Y%m%d-%H%M%S).tar.gz
test ! -e "$archive"
docker compose stop studio
docker compose run --rm --no-deps -T studio tar -C /app/data -czf - . > "$archive"
tar -tzf "$archive" | grep -Fx './studio.sqlite'
docker compose up -d --wait
```

若中途报错，先核实备份，再显式启动原服务。重装时，在新主机的全新项目目录中检出相同版本，放入原始 `.env`。使用新的空卷，先恢复再启动。将下方路径换为上一步的实际文件。只从自己信任的备份恢复。

```bash
set -e
archive=/secure/studio-data-YYYYMMDD-HHMMSS.tar.gz
test -f .env
test -r "$archive"
docker compose build
docker compose run --rm --no-deps -T studio sh -ec 'test -z "$(ls -A /app/data)"; tar -C /app/data -xzf -' < "$archive"
docker compose up -d --wait
```

`docker compose down` 通常保留命名卷。**不要执行带 `-v` 或 `--volumes` 的删除操作来升级或排查问题**。卷中有工作台的持久数据。

### Node 数据目录

先正常停止服务。默认目录是项目根目录下的 `data`，自定义路径需要同步替换。备份整个目录，包含可能存在的数据库辅助文件。

```bash
set -e
umask 077
archive=/secure/studio-data-$(date +%Y%m%d-%H%M%S).tar.gz
test ! -e "$archive"
test -f data/studio.sqlite
tar -C data -czf "$archive" .
tar -tzf "$archive" | grep -Fx './studio.sqlite'
```

备份完成后可恢复原服务。还原时在新的安装目录放入原始 `.env`，确认 `DATA_DIR` 指向新目标，再执行以下命令。恢复目录必须为空。

```bash
set -e
umask 077
test -f .env
npm ci
npm run build
mkdir -m 700 data
tar -C data -xzf /secure/studio-data-YYYYMMDD-HHMMSS.tar.gz
test -f data/studio.sqlite
npm start
```

### 只迁移某些站点

这种场景建议用 [按站点 JSONL 迁移](../README.md#备份与迁移)。在原工作台为每个属性下载「备份此站全部搜索历史」。新安装使用自己的配置和密钥，在空数据库上一次导入全部需要的文件。单站点 Docker 示例采用标准输入，在容器临时目录处理。**先生成新配置并构建镜像，导入成功后再启动服务**。

```bash
set -e
docker compose build
docker compose run --rm --no-deps -T studio sh -ec 'umask 077; cat > /tmp/property.jsonl; node dist/restore.cjs /tmp/property.jsonl' < /secure/property.jsonl
docker compose up -d --wait
```

多站点可在专用目录放入所需文件，确认容器内的 `node` 用户能读取，使用只读挂载。请勿放宽整个备份目录的权限。

```bash
docker compose run --rm --no-deps -T -v /secure/transfer:/restore:ro studio node dist/restore.cjs /restore/a.jsonl /restore/b.jsonl
```

**验收清单**

- 对照站点数量、各数据集首尾日期和日记录数。
- 随机打开几个历史明细窗口，确认密钥正确并能看到行数据，核对一个完整周期的总数。
- 验证笔记、分组和追踪词。整机还原再核对查看者权限、平台连接和分享链接。JSONL 迁移需重新配置授权。
- 备份到隔离环境时，注意整机还原包含旧连接及应用令牌。演练时限制出网，避免重复写入或发送真实邮件。测试完成后妥善清理副本。

## 升级

**从 v1.0.0 升级时请先检查数据来源。** v1.1.0 移除了旧账号的联网读写与自动回退。若有只保存在原服务里的记录，请先用旧版本导出、核对并备份。原本保存在本地数据库的搜索历史和工作记录会保留。历史来源标签仅用于标明出处。

- 同一安装升级时保留工作数据库和原 `SITE_VAULT_KEY`。先核对官方直连授权，确认历史、笔记、分组、追踪词都能读取后，再清理不再使用的旧配置。不要撤销其他应用仍使用的授权。
- 迁移到新安装时，先用 JSONL 恢复，再逐个连接官方平台。新建的账号与新安装不会继承其他账号的平台凭据。
- 在「设置 → 数据中心」确认连接数量，执行 `npm run refresh -- --status`。然后运行 `npm run refresh`，检查当日完成数、失败数和提示。若出现授权错误，只重连相关平台。

1. 记录当前提交号，按上文完成备份并验证。保留原配置。
2. 阅读 [版本说明](https://github.com/wwxseo/seo-console-studio/releases)。拉取代码前保存自己的改动，检出目标版本。
3. 容器部署执行 `docker compose up -d --build --wait`。Node 部署停服后执行 `npm ci`、`npm run build`、`npm start`。
4. 检查健康状态、登录、日总数和明细，确认迁移成功。若需要回退，在空目录或空卷上用升级前的代码和同一时点的备份还原。

## 常见问题

| 现象 | 先检查 |
| --- | --- |
| 400 域名不一致，或 403 来源不匹配 | 协议、域名、端口和 `PUBLIC_ORIGIN` 逐项比较。`localhost` 与 `127.0.0.1` 不同。确认代理没有丢弃 Host 或改写 Origin |
| 浏览器能登录，重启后要再登录 | 会话仅在内存保存，重启会使会话失效。常规会话有效期 12 小时 |
| 忘记管理员密码 | 在安全的本机编辑器修改 `ADMIN_PASSWORD` 为新的长随机密码后重启。保持原有 `SITE_VAULT_KEY` |
| 登不进查看者账号 | 确认管理员已在同一数据库创建对应邮箱的账号，邀请仍有效。连续失败触发限流时等一分钟再试 |
| 有总量却没有关键词 | 逐日总量、关键词、页面及其组合分别存储。补采当前日期范围所需的明细，检查平台返回的上限 |
| 平台出现 401、403 或 429 | 分别核对凭据有效期、属性访问权和配额。不要循环重试。短期令牌失效后更新授权 |
| 导入时报 413 | 检查代理限制与接口限制。大批量历史优先通过服务器上的 JSONL 恢复命令迁移，避免把完整备份当每日 JSON 导入 |
| 站点列表意外为空 | 核对项目目录、Compose 卷名、`DATA_DIR` 和登录账号。先定位原数据，避免对空库重复采集 |
| 旧明细无法打开 | 确认数据快照与原加密密钥配套，还原到隔离环境验证。不要在原库反复替换密钥 |
| 登录后页面白屏 | 确认 `npm run build` 成功，工作目录正确，代理转发了根路径和静态资源。更新后重新加载浏览器 |

报告问题前请阅读 [安全与贡献约定](../SECURITY.md)。
