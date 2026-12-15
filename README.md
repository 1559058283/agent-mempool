# Agent Mempool · Community

**换一个 AI，接着做上次的事。** 在 Mac 上用原生悬浮胶囊查看任务和用量，按项目整理记忆，把选中的上下文交给另一个助手。

```text
  记忆                 交接                 继续工作
  预览本机会话    →    选项目和接收方    →   AI 领取一次
  检索项目笔记         核对内容后确认         回看来源
```

## 一条命令安装

适用 macOS 15+，需要 Git、Node.js 20+（推荐 24）、npm 和 Apple Command Line Tools。首次安装开发工具可执行 `xcode-select --install`。Node.js 可从 [官网下载](https://nodejs.org/)。

```bash
git clone -q --depth 1 --branch v0.1.0 https://github.com/1559058283/agent-mempool.git "$HOME/agent-mempool-community" && bash "$HOME/agent-mempool-community/install.sh"
```

安装器通过 npm 安装锁定依赖，在本机编译 Swift，首次运行可能要几分钟。无需 GitHub 账号、机器人账号或模型密钥。启动后看屏幕边缘的黑色胶囊，或点菜单栏的大脑图标。再次打开用 Finder → 个人主目录 → 应用程序 → **Mempool Community**。不会自动设置开机启动。

如果已下载源码，进入项目运行 `bash install.sh`。加 `--no-start` 可先安装再手动打开。安装器拒绝覆盖已有应用。

## 第一次使用

| 想做什么 | 在哪里操作 |
| --- | --- |
| 看当前进度 | 「用量」显示本机能读到的活动和额度。缺少对应客户端或本地快照时可能没有读数，费用为估算 |
| 把会话留在本机 | 「记忆」选择应用，先预览再导入。支持的客户端与本机文件格式有关 |
| 交给别的 AI | 选择会话和目标。部分客户端支持原生会话，其他目标使用上下文包。长会话可能只载入最近内容 |
| 收藏常用地址 | 「常用」手动从会话找链接，确认后收录。点击用默认浏览器打开 |
| 接收同事分享 | 打开「协作 → 胶囊直连」。也可用「从剪贴板接收」预览完整摘录 |

## 两台 Mac 直接分享笔记

1. 两边都安装胶囊。发送方在「协作 → 胶囊直连 → 选笔记分享」勾选项目笔记，预览每张的完整内容。一次 1–20 张，共计最多 14 KB。
2. 点「生成一次性连接码 → 复制连接码」，通过可信私密渠道交给同事。码内有临时密钥和内网地址，五分钟失效，勿发到群聊。拒绝陌生连接。
3. 同事复制码，在「协作 → 用剪贴板连接码接收」选择 AI 和本地 Git 项目。双方通过可信渠道核对 8 位校验码。发送方点击「校验码一致，发送」。不一致请断开。
4. 收到后，指定项目和客户端通过下方 MCP 唤醒或 CLI 领取一次。收件箱已有未读内容时不会覆盖。不会自动把内容发给外部模型，也不会自动执行笔记里的指令。

使用临时 TLS-PSK 连接。仅在发起分享后，在一张本地私网网卡的随机端口等待一次连接，超时或退出即关闭。需要双方网络互通并允许入站连接，遵守组织网络与数据共享政策。无公网中继、持续同步或私聊机器人依赖。已交付的副本无法远程撤回。校验码仅确认同一次连接，不能证明企业身份。笔记标题和正文可能包含敏感细节，请逐项审阅。

**只想问同事的助手？** 如果对方已经提供私聊入口，直接在那边申请权限、提问即可，不用安装此软件。聊天网关由对方管理。安装本项目不会登录任何聊天账号、启动机器人或自动读取同事的记忆。

### 在自己的 AI 中领取

无需配置 MCP 也可以取出文字。在选中的 Git 仓库打开终端，执行下方命令，再复制结果给 AI。领取后该份投放会标为已消费。

```bash
memc() { "$HOME/Applications/Mempool Community.app/Contents/MacOS/mempool" --cli "$@"; }
memc receive-injection --client codex
```

若希望 AI 直接领取，将本机命令作为 **stdio MCP** 加入信任的客户端。以下命令输出配置片段，手动合并到已有配置即可。不要覆盖原配置。

```bash
node -e 'console.log(JSON.stringify({mcpServers:{"agent-mempool":{command:process.env.HOME+"/Applications/Mempool Community.app/Contents/MacOS/mempool",args:["--cli","mcp"]}}},null,2))'
```

客户端如果使用 TOML，请将同一绝对路径填入 `command`，启动参数填入 `args = ["--cli", "mcp"]`。重新加载后，在对应项目说「调用 memory_wakeup，client 填 codex，cwd 填当前项目绝对路径，auto_pack 填 false，读刚导入的记忆」。其他接收方用 `claude` 或 `antigravity`。

项目和 client 用于路由。拥有本机文件访问权的程序仍可能读取本地文件。只连接可信的 AI，领取后的内容会进入该客户端上下文。外部资料需要人工核对，消息头不证明发件人身份。

## 插件按需开启

应用启动器读取 `~/.agent-mempool-community/plugins`，每行一个名称。只解析下表中的开关，不执行文件中的命令。编辑后退出再打开胶囊，并重启已连接的 MCP 客户端。

| 名称 | 初始 | 用途与边界 |
| --- | --- | --- |
| `collaboration` | 开 | 本机试问、直连和接收授权摘录。默认不开监听。删除该行可隐藏协作页并关闭该 CLI 入口 |
| `muse` | 关 | 允许调用已安装的 Muse CLI 查询用量 |
| `search` | 关 | 允许本地 BM25 以外的检索适配器。可按需选 FTS5、MiniSearch、Xerj 或 SAG2，外部组件需自备 |
| `xerj-sync` | 关 | 允许将索引增量同步到本机 Xerj。先确认本机服务可信和索引隔离 |
| `llm` | 关 | 允许整理记忆时调用自行配置的模型。会提交选中的内容，可能计费。与协作权限独立 |

只需基本功能时保留默认设置。可用 `open -e "$HOME/.agent-mempool-community/plugins"` 编辑。启动器控制安装版，直接运行源码 CLI 时请按环境变量配置。按需安装的 hooks 默认未安装。

### 试用本地检索

在 Git 项目下复用前面的 memc 函数。创建进度记录和恢复上下文不要求任务号。

```bash
memc checkpoint --done "已核对分页行为" --next "补空结果测试"
memc boot
memc search "分页"
```

开启 search 并使用支持 SQLite 的 Node 24，可运行 `memc search "分页" --engine fts5 --strict`。使用 `memc search-engines --check` 区分引擎注册、可达和样例查询通过。未安装的适配器无需配置。

自定义检索可在本机数据目录的 config.yaml 设置 search.plugins。每项为绝对可执行路径和参数组成的数组。程序从标准输入读取 JSON 对象（query、top、documents，每张含 title 和 text），向标准输出写 JSON 数组（每项含从零开始的 index 和 score）。插件能看到脱敏候选文本，只使用自己审核过的程序。

## 数据与发布边界

- 本机数据保存在 `~/.agent-mempool-community/`。默认使用本地检索。会话发现、书签和用量展示会读取本机应用目录及支持的会话记录。请在自己的 macOS 用户下运行。
- 安装不写入业务项目，不自动添加 AI 全局配置。主动绑定任务可在 Git 元数据目录写入独立指针。主动迁移、导入或安装钩子会写入所选目标。
- 规则脱敏不能识别所有敏感信息。发布前核对正文、文件路径和链接。不要把数据目录、模型配置、日志或个人会话提交到 Git。
- 公共版不含团队知识、内网地址、登录状态、发布流水线和私聊网关。开发者可通过 [协作适配器](src/a2a.ts) 接入自有消息通道，接入方须独立验证发送者、会话与所有者身份。
- 本项目包含 Codex Pacer 相关代码，保留[原许可声明](macos/Codex-Pacer-LICENSE.txt)。

## 开发、更新与卸载

```bash
npm ci --ignore-scripts
npm test
npm run menubar:build
```

测试使用临时目录。缺少可选组件时相关测试可能跳过。更新时先退出应用，将旧应用移至其他目录备份，再从新版本源码执行安装。卸载时退出应用，移除个人应用程序中的 Mempool Community 和自行下载的源码目录。记忆目录保留，如要清除请先备份。
