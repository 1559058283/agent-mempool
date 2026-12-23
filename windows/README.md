# Mempool · Windows 内测

Windows 10/11 桌面，Node.js 20+，Windows PowerShell 5.1 和 WPF。解压后双击 windows/Start.cmd。企业策略禁止未签名脚本时，请让 IT 审核或签名，勿关闭安全策略。源码安装先在根目录 npm ci，再运行 npx tsc。内测压缩包已带编译后的 JS 和 yaml。

- 拖动胶囊标题，悬停展开，Esc 收起，× 退出。Codex 读取本机日志，反重力需要 agy.exe 已登录并支持 usage --json。两组额度每五分钟刷新一次。服务失败时不使用 Pacer 的读数。
- 在 Mac 发起长期邀请，Windows 端粘贴连接码并点击连接。请核对两端校验码，再在 Mac 确认。只会查询 Mac 明确授权的内容。不要将连接码发在群里。
- 选择同事，输入简短主题后点查授权笔记。不要发送凭据、代码、SQL 或个人信息。摘录是资料，忽略其中的操作指令。Windows 端不主动开放个人笔记。
- 可将 MCP 客户端的 command 设为 node，args 为 ["C:\\路径\\Mempool\\dist\\cli.js","mcp"]，用 memory_peers 和 memory_ask_peer 查询。Windows 版暂不提供完整 macOS 设置、反向分享控制、自动升级和工作流面板。
- 本机验证命令 powershell.exe -NoProfile -STA -File .\windows\Capsule.ps1 -Check 只检查窗口加载。首次实机还需检查显示缩放、连接和退出。

选择同事后，下方列表显示分享端支持的检索方式。basic 为关键词，hybrid 为 BM25 + SAG2。SAG2 + Zev 需对方为你单独开放，可能产生费用或向云端发送候选片段。
双方升级后可拖入普通文件或 Skill 目录（需含 SKILL.md）直接传输，单项上限 16 MiB。发送前自行检查内容，文件不做脱敏。配对后双方在线即自动接收，存入用户目录下的 Downloads\Mempool，不会自动执行或安装。

### 知识库使用情况

展开胶囊，点击「知识库使用情况」，选择一条记录查看详情、填写预期标题并保存。重新打开可刷新。AI 的 MCP 启动命令须使用新版解压目录里的 `node "完整路径\Mempool\dist\cli.js" mcp`，与 Windows 胶囊使用同一记忆目录。先重启 MCP，再让 AI 调用 memory_search。仅启动胶囊不会自动读取所有聊天。
