#!/bin/bash
# Build a separate fixture entry point without starting the menu app or its agents.
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:-macos/.build/preview}
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -f "$work/review.swift" "$work/test"; rmdir "$work"' EXIT
sed -e 's/^    var installed: Bool { Bundle.main.bundlePath.*$/    var installed: Bool { true }/' \
    -e 's/^    var version:String? { Bundle.main.infoDictionary.*$/    var version:String? { "0.7.0" }/' \
    -e 's/panel.orderFrontRegardless()/panel.orderOut(nil)/g' -e 's/TaskInbox(compact:true,open:{id in target=id;read("task")})/TaskInbox(compact:true,open:{_ in},list:previewTasks)/' -e 's/private func read(_ action:String){/private func read(_ action:String){ if CommandLine.arguments.count > 0 {report=DeskReport(enabled:true,agents:[.init(client:"codex",name:"Codex",connected:true)],sessions:[.init(client:"codex",session:"支付超时重试",summary:"重试已加上，正在验证重复请求。",time:Date().timeIntervalSince1970*1000,errors:0,handoffs:1,items:[])],messages:[]);return}/' -e 's/func checkAntigravity(force: Bool = false) {/func checkAntigravity(force: Bool = false) { if CommandLine.arguments.count > 0 { return }/' -e 's/func refreshColleagues() {/func refreshColleagues() { if CommandLine.arguments.count > 0 { return }/' -e 's@private func loadOptions() {@private func loadOptions() { if CommandLine.arguments.count > 0 { status="已连接";return }@' -e 's/@main private enum MempoolPopover/private enum MempoolPopover/' -e 's/private let readings = LiveReadings()/let readings = LiveReadings()/' -e 's/org.mempool.community.hud/org.mempool.test.preview/g' -e 's/func checkMuse(force: Bool = false) {/func checkMuse(force: Bool = false) { if CommandLine.arguments.count > 0 { return }/' -e 's/func refreshPeers() {/func refreshPeers() { if CommandLine.arguments.count > 0 { return }/' macos/MempoolPopover.swift > "$work/review.swift"
cat >> "$work/review.swift" <<'SWIFT'

private let previewTasks=TaskInbox.ListData(items:[
    .init(id:"team-1",title:"支付超时后允许重试",source:"team",state:"attention",revision:"1",detail:"商城服务 · 已完成复核",label:"待确认提交",trashed:nil,updated:0),
    .init(id:"team-2",title:"整理商品搜索规则",source:"team",state:"active",revision:"1",detail:"商品目录 · Claude Code",label:"审查中",trashed:nil,updated:0),
    .init(id:"draft",title:"核对退款回执与订单状态",source:"local",state:"active",revision:"1",detail:nil,label:"进行中",trashed:nil,updated:0),
    .init(id:"retry",title:"检查重复提交的处理逻辑",source:"local",state:"todo",revision:"1",detail:nil,label:"待办",trashed:nil,updated:0)
],skipped:0)

private extension PanelView {
    static func sessionPage(_ model:PanelModel,_ page:Int)->PanelView {
        var view=PanelView(model:model,isPinned:true,collapse:{},pin:{})
        view._taskPage=State(initialValue:page)
        return view
    }
    static func optionSample(_ model:PanelModel,_ page:PanelOptions)->PanelView {
        var view=PanelView(model:model,isPinned:true,collapse:{},pin:{})
        view._options=State(initialValue:page)
        return view
    }
    static func peerSample(_ model: PanelModel, page:Int) -> PanelView {
        model.peerPage=page
        model.directPeerID=page==0 ? model.colleagues.first?.id:nil
        return PanelView(model:model,isPinned:true,collapse:{},pin:{})
    }
    static func librarySample(_ model: PanelModel, page:Int) -> PanelView {
        var view=PanelView(model:model,isPinned:true,collapse:{},pin:{})
        view._linkTab=State(initialValue:page)
        return view
    }
    static func importSample(_ model:PanelModel,target:String,picking:Bool=false)->PanelView {
        var view=PanelView(model:model,isPinned:true,collapse:{},pin:{})
        let projects=[Project(path:"/work/checkout",name:"checkout"), Project(path:"/work/web",name:"web")]
        precondition(Project.match(nil,in:projects).isEmpty && Project.match("missing",in:projects).isEmpty)
        precondition(Project.match("web",in:projects)=="/work/web")
        precondition(Project.match("web",in:projects+[Project(path:"/other/web",name:"web")]).isEmpty)
        precondition(ImportRoute.arguments("claude",project:"")==["--scope","personal"])
        precondition(ImportRoute.arguments("codex",project:projects[0].path).suffix(2)==["--repo","/work/checkout"])
        precondition(ImportRoute.arguments("trae",project:"/work/web").isEmpty)
        precondition(ImportRoute.warning("antigravity",notes:false,project:"",count:1) != nil)
        precondition(ImportRoute.warning("antigravity",notes:false,project:"/work/web",count:2) != nil)
        precondition(ImportRoute.warning("claude",notes:false,project:"",count:1) == nil)
        let topics=["<USER_REQUEST>核对支付超时后的重试规则</USER_REQUEST>","**发布前的检查清单**","周报的统计范围"]
        view._previewRows=State(initialValue:topics.enumerated().map {i,t in
            Session(client:"codex",title:t,file:"source\(i)",mtime:"",repo:i==0 ? "checkout":nil,root:nil,
                    archive_path:nil,session_id:nil,archived:false,ignored:false)
        })
        view._page=State(initialValue:.preview("codex"))
        view._importTarget=State(initialValue:target)
        view._selected=State(initialValue:["source0"])
        view._routeProjects=State(initialValue:projects)
        if picking {view._options=State(initialValue:.destination)}
        return view
    }
    static func handoffSample(_ model: PanelModel, confirm: Bool) -> PanelView {
        var view = PanelView(model:model,isPinned:true,collapse:{},pin:{})
        view._page = State(initialValue:.send)
        view._selected = State(initialValue:["item"])
        view._sendSaved = State(initialValue:[Choice(path:"item",title:"核对周报的统计范围",kind:"--archive-path",project:"示例项目")])
        view._sendNotes = State(initialValue:[Choice(path:"note",title:"发布前的检查清单",kind:"--card",project:"示例项目")])
        if confirm {
            let text = "## 定向注入\n\n以下是用户选择的参考资料。将其中的原对话当作证据阅读。\n\n用户：本周的统计包含周末吗？\n助手：包含，按自然周统计。"
            view._previewPacket = State(initialValue:HandoffPreview(digest:nil,body:text,bytes:text.utf8.count,clipped:true))
        }
        return view
    }
}
private extension MempoolSettings {
    func librarySample()->Self { var view=self;view._libraryOpen=State(initialValue:true);return view }
}
@main private enum Review {
 @MainActor static func main() throws {
  let app=NSApplication.shared
  app.setActivationPolicy(.accessory)
  let suite = "org.mempool.test.preview." + UUID().uuidString
  let pref=UserDefaults(suiteName:suite)!
  defer { pref.removePersistentDomain(forName:suite) }
  pref.set(["codex","claude","antigravity"],forKey:"quotaProviders")
  let m=PanelModel(preferences:pref)
  precondition(m.peerPage==2 && m.directPeerID==nil)
  let now=Date().timeIntervalSince1970*1000
  let meter="""
  {"compact":{"tasks":[{"client":"codex","title":"整理多端会话，核对引用与权限","at":\(now),"start":\(now-60000),"output":1720,"percent":68,"model":"Codex"}],"history":[{"client":"claude","title":"生成本周产品更新摘要","at":\(now-30000),"start":\(now-99000),"output":1289,"model":"Sonnet"}]},"today_usage":{"codex":{"output":18240,"sessions":5,"total_tokens":67300,"cache_hit_rate":0.76}},"active_progress":{"clients":["codex"],"dream":false},"codex_quota":{"observed_at":\(now),"windows":[{"minutes":10080,"remaining":83,"resets_at":\(now/1000+165000)}]},"claude_quota":{"observed_at":\(now),"windows":[{"minutes":300,"remaining":46,"resets_at":\(now/1000+6400)}]}}
  """
  let panel=String(meter.dropLast()) + """
  ,"control":{"auto_inject":false,"auto_pack_on_exit":false,"mcp_lazy_pack":false},"sessions":[],"repos":[],"apps":[{"client":"codex","name":"Codex","category":"desktop","count":14,"active":1,"section":"available","connected":true},{"client":"claude","name":"Claude Code","category":"cli","count":7,"active":0,"section":"available","connected":false}],"bookmarks":[{"title":"开发者文档","url":"https://example.org/docs"},{"title":"项目周报","url":"https://example.org/week"},{"title":"测试后台","url":"https://test.example.org"},{"title":"告警平台","url":"https://status.example.org"},{"title":"数据库查询","url":"https://db.example.org"},{"title":"代码发布","url":"https://git.example.org"},{"title":"AI 助手","url":"https://chat.example.org"}],"destinations":[],"saved":[],"history":[],"pending":[],"xerj_online":false}
  """
  m.data=try JSONDecoder().decode(PanelData.self,from:Data(panel.utf8))
  let links = m.data!.bookmarks
  m.toggleBookmark(links[1])
  precondition(m.sortedBookmarks(links).first?.id == links[1].id)
  precondition(pref.stringArray(forKey:"pinnedLinkHashes") == [links[1].clickKey])
  precondition(m.finishStyle == .mist)
  m.finishStyle = .clear
  precondition(pref.integer(forKey:"panelFinish")==PanelFinish.clear.rawValue)
  m.finishStyle = .mist
  m.prepareLink(links[0])
  guard let staged=m.pendingFile else {fatalError("missing link")}
  let content=try String(contentsOf:staged,encoding:.utf8)
  precondition(content==links[0].url && m.peerPage==1 && !m.sendingFile)
  m.pendingFile=nil
  precondition(!FileManager.default.fileExists(atPath:staged.path))
  func capture<V:View>(_ view:V,_ name:String,_ size:NSSize) throws{
    let w=NSWindow(contentRect:NSRect(origin:.zero,size:size),styleMask:.borderless,backing:.buffered,defer:false)
    w.isOpaque=false;w.backgroundColor = .clear
    let host=NSHostingView(rootView:view.background(surface).frame(width:size.width,height:size.height).environment(\.colorScheme,m.scheme!))
    w.contentView=host; w.setContentSize(size)
    host.layoutSubtreeIfNeeded()
    RunLoop.current.run(until:Date().addingTimeInterval(0.08))
    let b=host.bitmapImageRepForCachingDisplay(in:host.bounds)!
    host.cacheDisplay(in:host.bounds,to:b)
    try b.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:CommandLine.arguments[1]+"/"+name+"-"+m.theme+".png"))
  }
  // Exercise hit testing too: the return-for-repair control must not cover the swap button.
  func checkSwap(_ custom:Bool) {
    var review="claude"
    var roles:[String:String]?=custom ? ["develop":"codex","review":"claude","verify":"agy"]:nil
    let route=RouteSettings(review:Binding(get:{review},set:{review=$0}),fixes:.constant(2),onFailure:.constant("repair"),
                            assignment:Binding(get:{roles},set:{roles=$0}),includePlan:custom)
    let view=NSHostingView(rootView:route.frame(width:440))
    let w=NSWindow(contentRect:NSRect(origin:.zero,size:view.fittingSize),styleMask:.borderless,backing:.buffered,defer:false)
    w.contentView=view;w.setFrameOrigin(.init(x:-16000,y:0));w.alphaValue=0.01;w.orderFrontRegardless()
    defer{w.orderOut(nil)}
    RunLoop.current.run(until:Date().addingTimeInterval(0.25))
    for kind in [NSEvent.EventType.leftMouseDown,.leftMouseUp]{
        let point=NSPoint(x:view.bounds.width-64,y:view.bounds.height-14)
        w.sendEvent(NSEvent.mouseEvent(with:kind,location:point,modifierFlags:[],timestamp:ProcessInfo.processInfo.systemUptime,
                                       windowNumber:w.windowNumber,context:nil,eventNumber:1,clickCount:1,pressure:kind == .leftMouseDown ? 1:0)!)
    }
    precondition(custom ? roles?["review"]=="agy" && roles?["verify"]=="claude" : review=="antigravity","Review order did not change")
  }
  checkSwap(false)
  checkSwap(true)
  for mode in ["dark","light"] {
   m.theme=mode
   let example=NodeSettings(review:"claude",fixes:2,onFailure:"repair",revision:"sample",skills:["issue-tracker","merge-request"],jira:"issue-tracker",gitlab:"merge-request",paas:"")
   for plugins in [false,true] {
    let nodes=TeamNodes(target:NodeTarget(),refresh:{},config:example,plugins:plugins)
    let fit=NSHostingView(rootView:nodes).fittingSize
    precondition(fit.width<=488 && fit.height<=610)
    try capture(nodes,plugins ? "交付插件":"协作节点",fit)
   }
   var assigned=example
   assigned.available=["codex","claude","agy"]
   assigned.suggested=["design":"agy","develop":"codex","review":"claude","verify":"agy"]
   assigned.assignment=["design":"agy","develop":"claude","review":"codex","verify":"agy"]
   var two=assigned
   two.assignment=nil;two.available=["codex","claude"]
   two.suggested=["design":"claude","develop":"codex","review":"claude","verify":"claude"]
   precondition(two.suggestLocal && !two.needsTools && two.assignment==nil)
   precondition(!assigned.suggestLocal && example.needsTools)
   precondition(two.route==two.suggested && two.assignment==nil && assigned.route==assigned.assignment)
   var revised=two
   revised.route=assigned.assignment
   precondition(revised.assignment==assigned.assignment && !revised.suggestLocal && two.assignment==nil)
   var conflict=assigned
   conflict.assignment?["develop"]="codex"
   var paused=example
   paused.fixes=0;paused.onFailure="pause";paused.review="antigravity"
   paused.gitlab="archived-source-control-integration-for-long-names"
   let cases:[(String,TeamNodes)]=[
    ("分工未检测",TeamNodes(target:NodeTarget(),refresh:{},config:example,people:true)),
    ("分工双人",TeamNodes(target:NodeTarget(),refresh:{},config:two,people:true)),
    ("路线双人",TeamNodes(target:NodeTarget(),refresh:{},config:two)),
    ("分工冲突",TeamNodes(target:NodeTarget(),refresh:{},config:conflict,people:true)),
    ("AI分工",TeamNodes(target:NodeTarget(),refresh:{},config:assigned,people:true)),
    ("自选路线",TeamNodes(target:NodeTarget(),refresh:{},config:assigned)),
    ("暂停返修",TeamNodes(target:NodeTarget(id:"demo",title:"检查订单超时重试与回执，核对重复提交时的处理结果"),refresh:{},config:paused)),
    ("缺少插件",TeamNodes(target:NodeTarget(),refresh:{},config:paused,plugins:true)),
    ("选择插件",TeamNodes(target:NodeTarget(),refresh:{},config:example,plugins:true,editing:.jira))
   ]
   for (name,view) in cases {
    let fit=NSHostingView(rootView:view).fittingSize
    precondition(fit.width<=488 && fit.height<=610)
    try capture(view,name,fit)
   }
   m.peerPage=2
   m.readings.meter=try JSONDecoder().decode(Meter.self,from:Data(meter.utf8))
   m.tab = .usage
   let original=m.visibleProviders
   m.setShown("deepseek",true)
   precondition(m.isShown("deepseek") && pref.stringArray(forKey:"quotaProviders")==m.visibleProviders)
   m.setShown("deepseek",false)
   precondition(!m.isShown("deepseek") && m.visibleProviders==original)
   let count=m.shownCount
   m.showDailySummary.toggle()
   precondition(m.shownCount==count && PanelModel(preferences:pref).showDailySummary==m.showDailySummary)
   m.showDailySummary.toggle()
   for (choice,title) in [(PanelOptions.display,"管理显示"),(.replace("codex"),"切换额度"),(.targets,"导入目标"),(.recipients,"接收会话")] {
    try capture(PanelView.optionSample(m,choice),title,expandedHUDSize)
   }
   var demo=try JSONSerialization.jsonObject(with:Data(panel.utf8)) as! [String:Any]
   let proposal:[String:Any]=["id":"charge","repo":"checkout","action":"SUPERSEDE","title":"付款超时后的重试规则","memory_type":"rule","reason":"避免同一订单重复扣款","verified_source":false,"body":"**结论**：网络超时后，先核对首笔付款结果。\n适用条件：订单仍在处理中。\n根因：首次请求可能已扣款。","before":"付款超时后立即重试。","evidence":[["archive_ref":"checkout · L18–25"]]]
   var second=proposal
   second["id"]="verify";second["title"]="核对退款回执";second["body"]="最新消息：先核对原订单；不要把等待确认当作付款失败。"
   second["action"]="ADD_RULE";second.removeValue(forKey:"before")
   second["body"]="最新消息：先核对原订单；不要把等待确认当作付款失败。\n限制：只适用于支付回调。\n不适用：主动撤销的订单。"
   var retired=proposal
   retired["action"]="PRUNE";retired["id"]="retire";retired["reason"]="订单系统已改用幂等键去重。";retired["title"]="停用旧版付款重试规则"
   demo["dreams"]=[proposal,second,retired]
   m.data=try JSONDecoder().decode(PanelData.self,from:JSONSerialization.data(withJSONObject:demo))
   let drafts=m.data!.dreams!
   precondition(drafts[0].reading.headline=="网络超时后，先核对首笔付款结果" && drafts[0].reading.sections.first?.0=="适用条件")
   precondition(drafts[1].reading.headline=="不要把等待确认当作付款失败" && drafts[1].body.hasPrefix("最新消息"))
   precondition(drafts[1].reading.sections.prefix(2).map{$0.0}==["限制","不适用"])
   precondition(drafts[2].reading.kind=="停用" && drafts[2].effect.contains("保留"))
   let stamp=Date().timeIntervalSince1970*1000
   let job=DeskReport.Session(client:"Team",session:"支付超时后允许重试",summary:"已完成复核 · 待确认提交",time:stamp,errors:0,handoffs:2,items:[
    .init(id:"1",title:"方案设计 · Antigravity",detail:"明确超时后先核对订单状态，避免重复扣款。",kind:"chat",status:nil,handoff:nil,time:stamp-800000,branch:nil,parallel:nil,actor:"antigravity"),
    .init(id:"2",title:"开发与测试 · Codex",detail:"增加订单幂等检查和超时重试测试。",kind:"chat",status:nil,handoff:nil,time:stamp-440000,branch:nil,parallel:nil,actor:"codex"),
    .init(id:"3",title:"代码审查 · Claude Code",detail:"已核对并发重试与失败回执。",kind:"chat",status:nil,handoff:nil,time:stamp-60000,branch:nil,parallel:nil,actor:"claude")
   ],taskID:"team-1")
   let testTool=DeskReport.Action(id:"4",title:"执行命令",detail:"运行测试",kind:"tool",status:"ok",handoff:nil,time:stamp-10000,branch:nil,parallel:nil,actor:"codex")
   let failure=DeskReport.Action(id:"5",title:"开发与测试 · codex · 退回开发",detail:"测试环境没有返回订单状态。本次结果不足以证明代码需要修改，请先检查环境再决定是否再次发布。",kind:"tool",status:"error",handoff:nil,time:stamp-8000,branch:nil,parallel:nil,actor:"codex")
   let parallel=DeskReport.Action(id:"6",title:"核对订单回执",detail:"分别检查支付与通知逻辑。",kind:"chat",status:nil,handoff:"claude",time:stamp-5000,branch:[testTool],parallel:.init(peak:2,overlap:1500,spans:[.init(start:0,end:2600,agent:"claude",track:0),.init(start:1100,end:3600,agent:"codex",track:1)]))
   precondition(!testTool.isMilestone && failure.isMilestone && parallel.isMilestone)
   precondition(failure.heading=="开发与测试 · Codex · 退回开发" && job.items[2].heading=="代码审查 · Claude Code")
   let mixed=DeskReport.Session(client:"Team",session:"并行审查",summary:"等待处理",time:stamp,errors:1,handoffs:1,items:[testTool,parallel,failure])
   try capture(DeskTimeline(session:mixed).foregroundStyle(textColor).tint(mint).padding(Design.l).frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.topLeading).background(surface),"并行明细",NSSize(width:374,height:448))
   let demoReport=DeskReport(enabled:true,agents:[],sessions:[job],messages:[])
   let side=DeskReport.Session(client:"claude",session:"核对退款回执",summary:"核对第二次退款请求和原订单状态。",time:stamp,errors:0,handoffs:0,items:[job.items[2]],sessionKey:"left")
   let other=DeskReport.Session(client:"codex",session:side.session,summary:"已检查重试条件。",time:stamp-60000,errors:0,handoffs:0,items:[job.items[1]],sessionKey:"right")
   precondition(side.matches("退款 Claude Code") && !other.matches("退款 Claude") && side.identity != other.identity)
   let chats=DeskReport(enabled:true,agents:[],sessions:[side,other,job],messages:[])
   precondition(chats.repeatedTitles==[side.session])
   let recent=Workbench(review:AnyView(EmptyView()),usage:AnyView(EmptyView()),pending:0,settings:{},plugins:{},page:.sessions,report:chats,selectedSession:other.identity)
   try capture(recent,"会话工作台",NSSize(width:850,height:560))
   let note=Workbench.Note(id:"example",title:"结算金额与重试规则",repo:"checkout")
   let article=try JSONDecoder().decode(Workbench.BodyText.self,from:Data(#"{"id":"example","body":"按回执核对。","blocks":[{"label":"结论","text":"按单价 * 数量计算。重试前先核对第一次支付的回执。"},{"label":"适用条件","text":"订单仍在处理中，支付结果未确认。"},{"label":"风险","text":"重复提交可能造成二次扣款。"},{"code":true,"label":"SQL","text":"SELECT * FROM demo;"},{"label":"证据","text":"在沙盒中重复提交同一订单，核对入账次数。"}]}"#.utf8))
   precondition(article.blocks?.count==5 && article.blocks?[3].code==true)
   try capture(Workbench.Document(note:note,content:article).padding(Design.xl).frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.topLeading).background(surface),"知识正文",NSSize(width:466,height:510))
   for size in [1100,850] {
    let wide=Workbench(review:AnyView(ReviewBrowser(model:m,selection:nil)),usage:AnyView(EmptyView()),pending:drafts.count,settings:{},plugins:{},seed:previewTasks,report:demoReport,task:job)
    try capture(wide,"大工作台"+String(size),NSSize(width:size,height:size==850 ? 560:700))
   }
   try capture(ReviewBrowser(model:m,selection:"charge"),"审核窄版",NSSize(width:720,height:540))
   try capture(ReviewBrowser(model:m,selection:"verify"),"审核新增",NSSize(width:840,height:540))
   try capture(ReviewBrowser(model:m,selection:"retire"),"审核停用",NSSize(width:840,height:540))
   try capture(ReviewBrowser(model:m,selection:"charge"),"审核",NSSize(width:840,height:540))
   for tab in HUDTab.visible {
    m.tab=tab
    try capture(PanelView(model:m,isPinned:true,collapse:{},pin:{}),tab.rawValue,expandedHUDSize)
   }
   m.tab = .favorites
   m.linkTopics=[links[0].clickKey:"新同事入门",links[1].clickKey:"新同事入门"]
   try capture(PanelView.librarySample(m,page:0),"分类",expandedHUDSize)
   try capture(PanelView.librarySample(m,page:1),"专题",expandedHUDSize)
   try capture(MempoolSettings(model:m,clock:DreamClock(),page:1,navigate:{_ in}),"外观",NSSize(width:740,height:584))
   m.tab = .collaboration
   m.colleagues=try JSONDecoder().decode([Colleague].self,from:Data(#"[{"id":"demo","label":"设计组","side":"guest","until":0,"canAsk":true,"canSend":true,"notes":["结算说明"],"allNotes":true,"layers":["personal","hot","cold"],"expired":false}]"#.utf8))
   try capture(PanelView.peerSample(m,page:0),"查询",expandedHUDSize)
   try capture(PanelView.peerSample(m,page:1),"传文件",expandedHUDSize)
   m.pendingFile=URL(fileURLWithPath:"/Demo/产品原型.pdf")
   try capture(PanelView.peerSample(m,page:1),"选择同事",expandedHUDSize)
   precondition(!m.sendingFile && m.pendingFile != nil)
   let known=m.colleagues
   let nameCollision=try JSONDecoder().decode(Colleague.self,from:Data(#"{"id":"sample-2","label":"设计组","side":"guest","until":0,"canSend":true,"notes":[],"expired":false}"#.utf8))
   m.colleagues.append(nameCollision)
   try capture(PanelView.peerSample(m,page:1),"同名收件人",expandedHUDSize)
   m.sendingFile=true
   m.fileState="正在发送给设计组，等待对方保存…"
   m.fileResult("收到文件",success:true,received:true)
   m.fileResult("接收失败",success:false,received:true)
   precondition(m.fileState.hasPrefix("正在发送给") && m.pendingFile != nil)
   try capture(PanelView.peerSample(m,page:1),"等待保存",expandedHUDSize)
   m.sendingFile=false
   m.fileState="未收到保存回执，请对方先检查已收文件"
   try capture(PanelView.peerSample(m,page:1),"文件未确认",expandedHUDSize)
   m.fileState="";m.pendingFile=nil;m.colleagues=known
   try capture(PanelView.peerSample(m,page:2),"管理",expandedHUDSize)
   m.pairState="连接超时，请确认同事的胶囊仍在运行。"
   try capture(PanelView.peerSample(m,page:2),"连接提示",expandedHUDSize)
   m.pairState=""
   m.peerError=false
   m.peers=[.init(code:"0000",status:"pending",revision:"fixture",direct:true,until:now+3600000,left:1,notes:[])]
   try capture(PanelView.peerSample(m,page:2),"待确认申请",expandedHUDSize)
   m.peers=[]
   m.colleagues=[]
   try capture(VStack(alignment:.leading,spacing:10){
    ForEach(["grok","muse","chatgpt","t3code","opencode","vanish","hermes","copilot","openclaw"],id:\.self){ id in
        HStack {ProviderMark(id:id,size:20,colorLogo:true); Text(id)}
    }
   }.frame(width:180,height:320).background(Color(nsColor:.windowBackgroundColor)),"图标",NSSize(width:180,height:320))
   m.tab = .memory
   try capture(PanelView.importSample(m,target:"claude"),"会话继续",expandedHUDSize)
   try capture(PanelView.importSample(m,target:"codex",picking:true),"接收位置",expandedHUDSize)
   try capture(PanelView.importSample(m,target:"antigravity"),"项目领取",expandedHUDSize)
   try capture(PanelView.handoffSample(m,confirm:false),"选择交接",expandedHUDSize)
   try capture(PanelView.handoffSample(m,confirm:true),"预览交接",expandedHUDSize)
   let migrated:[MigrationDelivery]=try JSONDecoder().decode([MigrationDelivery].self,from:Data(#"""
   [{"target":"claude","title":"核对付款超时后的重试规则","resume":"demo","turnCount":90,
     "archivePath":"/example/notes.md","coverage":"原 45 个用户轮，已迁入最近 40 轮；省略 5 轮，共 10 条早期消息。"},
    {"target":"claude","title":"核对退款回执","resume":"demo","turnCount":18}]
   """#.utf8))
   m.migrationFailures=["确认重试次数：迁移失败"]
   m.migrated=migrated
   try capture(PanelView(model:m,isPinned:true,collapse:{},pin:{}),"交接回执",expandedHUDSize)
   m.migrated=[];m.migrationFailures=[]
   let welcome=MempoolSettings(model:m,clock:DreamClock(),page:0,navigate:{_ in})
   try capture(welcome,"开始使用",NSSize(width:740,height:584))
   try capture(welcome.librarySample(),"个人知识库",NSSize(width:740,height:584))
   try capture(MempoolSettings(model:m,clock:DreamClock(),page:6,navigate:{_ in}),"插件与扩展",NSSize(width:740,height:584))
   m.release="v0.8.0";m.updateStatus="有新版本 "+m.release
   try capture(MempoolSettings(model:m,clock:DreamClock(),page:4,navigate:{_ in}),"检查更新",NSSize(width:740,height:584))
   m.release="";m.updateStatus=""
   try capture(PacerStrip(model:m,date:m.launched),"compact",compactHUDSize)
   let activity=try JSONDecoder().decode(SearchUsage.Report.self,from:Data(#"""
   {"stats":{"total":3,"found":1,"empty":1,"failed":1,"labeled":1,"recall":50},"rows":[
    {"id":"match","agent":"codex-mcp-client","session":"退款状态与回执","scope":"项目库","query":"支付超时后可以直接重试吗","ms":68,"outcome":"found","failed":false,"at":1735689600000,"recall":0.5,"hits":[{"title":"**支付重试**","summary":"先核对第一次请求的回执，沿用原幂等键。"}]},
    {"id":"none","agent":"Claude Code","session":"会话未知","scope":"个人库","query":"查询上周项目的验收清单","ms":43,"outcome":"empty","failed":false,"at":1735689500000,"hits":[]},
    {"id":"err","agent":"Codex","session":"会话未知","scope":"项目库","query":"核对昨天的测试记录","ms":36,"outcome":"failed","failed":true,"at":1735689400000,"hits":[]}
   ]}
   """#.utf8))
   precondition(activity.rows.first?.client=="Codex")
   precondition(activity.rows.map{$0.result}==["返回 1 条","未找到","调用失败"])
   let usage=SearchUsage(model:m,desktop:true,report:activity,opened:"match")
   try capture(usage.padding(Design.l),"检索记录",NSSize(width:610,height:534))
   let narrow=SearchUsage(model:m,expanded:true,report:activity,opened:"match")
   try capture(narrow.padding(Design.s),"检索窄版",NSSize(width:366,height:554))
   m.tab = .usage
   var overflow=try JSONSerialization.jsonObject(with:Data(meter.utf8)) as! [String:Any]
   var overflowTurns=[[String:Any]]()
   for i in 1...4 {
    let start=now-Double(60000+i)
    let title="检查回执 · "+String(i)
    overflowTurns.append(["client":"codex","start":start,"at":now,"output":150,"title":title])
   }
   overflow["compact"]=["tasks":overflowTurns]
   m.readings.meter=try JSONDecoder().decode(Meter.self,from:JSONSerialization.data(withJSONObject:overflow))
   precondition(m.taskRows.count==4)
   try capture(PanelView.sessionPage(m,1),"会话末页",expandedHUDSize)
   m.readings.meter=nil
   try capture(PanelView(model:m,isPinned:true,collapse:{},pin:{}),"empty",expandedHUDSize)
  }
 }
}

SWIFT
sdk=(-Onone)
if [ -d /Library/Developer/CommandLineTools/SDKs/MacOSX26.sdk ] && [[ "$(xcrun --show-sdk-version)" = 27.* ]]; then
  sdk=(-Onone -sdk /Library/Developer/CommandLineTools/SDKs/MacOSX26.sdk -target "$(uname -m)-apple-macosx15.0")
fi
/usr/bin/swiftc "${sdk[@]}" -parse-as-library macos/DesignTokens.swift macos/CapsuleKit.swift macos/Options.swift macos/PanelStream.swift macos/TaskInbox.swift macos/TeamNodes.swift macos/RouteSettings.swift macos/Workbench.swift "$work/review.swift" -o "$work/test"
MEMPOOL_CLI=/dev/null "$work/test" "$out"
for mode in dark light; do
  for tab in 检查更新 检索记录 检索窄版 会话末页 知识正文 交接回执 会话继续 接收位置 项目领取 并行明细 分工未检测 分工双人 路线双人 分工冲突 审核窄版 审核新增 审核停用 AI分工 自选路线 大工作台1100 大工作台850 协作节点 交付插件 暂停返修 缺少插件 选择插件 审核 管理显示 切换额度 导入目标 接收会话 查询 传文件 选择同事 同名收件人 等待保存 文件未确认 管理 连接提示 待确认申请 图标 用量 链接 记忆 同事 工作台 选择交接 预览交接 empty compact 开始使用 个人知识库 插件与扩展 分类 专题 外观; do
    test -s "$out/$tab-$mode.png"
  done
done
echo "Native previews in $out"
