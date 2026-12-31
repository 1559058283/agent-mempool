import SwiftUI

struct DeskSearchField: View {
    let hint:String
    @Binding var query:String
    @FocusState.Binding var focused:Bool

    var body:some View {
        HStack(spacing:Design.s) {
            Button { focused=true } label:{Image(systemName:"magnifyingglass").foregroundStyle(muted)}
                .keyboardShortcut("f").help(hint+"  ⌘F").accessibilityLabel(hint)
            TextField(hint,text:$query).textFieldStyle(.plain).focused($focused)
            if query.isEmpty { Text("⌘F").font(Design.caption).foregroundStyle(muted) }
            else {
                Button {query="";focused=true} label:{Image(systemName:"xmark.circle.fill").foregroundStyle(muted)}
                    .accessibilityLabel("清空搜索")
            }
        }.padding(.horizontal,Design.s).frame(minHeight:32)
         .background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
    }
}

// One offline list for both editions. Foreign rows open their own workflow.
struct TaskInbox:View {
    struct Row:Decodable,Identifiable {
        let id,title,source,state,revision:String
        let detail,label:String?
        let trashed:Bool?
        let updated:Double
        var local:Bool {source=="local"}
        var bucket:Int {trashed == true ? 2 : state=="done" ? 1 : 0}
    }
    struct ListData:Decodable {
        let items:[Row]
        let skipped:Int

        func buckets(matching query:String) -> [Int:[Row]] {
            let hits=query.isEmpty ? items:items.filter {
                ($0.title+" "+($0.detail ?? "")+" "+($0.label ?? "")).localizedCaseInsensitiveContains(query)
            }
            return Dictionary(grouping:hits,by:\.bucket)
        }
    }
    let compact:Bool
    let open:(String)->Void
    @State var list:ListData?
    var selectedID:String? = nil
    var deselect:(()->Void)? = nil
    var refreshed:((ListData)->Void)? = nil
    @State private var filter=0
    @State private var edit:Row?
    @State private var draft=""
    @State private var writing=false
    @State private var busy=false
    @State private var failure:String?
    @State private var removing:Row?
    @FocusState private var focused:Bool
    @State private var search=""
    @State private var nodeTarget:NodeTarget?
    @FocusState private var searching:Bool
    private var text:String {draft.trimmingCharacters(in:.whitespacesAndNewlines)}
    private func run(_ action:String="list",_ row:Row?=nil) {
        guard !busy else{return}
        let save=action=="add" || action=="rename"
        guard !save || (!text.isEmpty && text.utf16.count<=120) else{return}
        busy=true
        failure=nil
        Mem.run(["desk-tasks",action]+(row.map{[$0.id,$0.revision]} ?? []),input:save ? text:nil){result in
            busy=false
            guard let data=try? result.get(), let value=try? JSONDecoder().decode(ListData.self,from:data) else {
                failure=action=="list" ? (list==nil ? "暂时无法读取任务看板，请刷新重试。":"刷新失败，仍显示上次的任务。") : "未确认操作结果，请刷新核对后再试。"
                return
            }
            list=value; refreshed?(value)
            if save {writing=false;draft="";edit=nil;search=""}
            if action=="add" || action=="todo" {filter=0}
            if action=="restore" {filter=row?.state=="done" ? 1:0}
        }
    }
    private func startEdit(_ item:Row?=nil){
        edit=item;draft=item?.title ?? "";writing=true
        DispatchQueue.main.async{focused=true}
    }
    private var searchField:some View {
        DeskSearchField(hint:"搜索任务或项目",query:$search,focused:$searching)
    }
    private var composer:some View {
        VStack(alignment:.leading,spacing:Design.s){
            TextField("要做什么？",text:$draft).textFieldStyle(.plain).focused($focused)
                .padding(Design.s).background(surface,in:RoundedRectangle(cornerRadius:Design.sm,style:.continuous))
                .onSubmit{run(edit == nil ? "add":"rename",edit)}
            HStack {
                Text(text.utf16.count>120 ? "最多 120 个字符":"本机待办，不会自动执行").font(Design.caption).foregroundStyle(muted)
                Spacer()
                Button("取消"){writing=false;draft="";edit=nil}.foregroundStyle(muted)
                Button("保存"){run(edit == nil ? "add":"rename",edit)}.foregroundStyle(mint).font(Design.emphasis)
                    .disabled(text.isEmpty || text.utf16.count>120)
            }
        }.padding(Design.m).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
    }
    @ViewBuilder private func controls(_ r:Row)->some View {
        if r.source=="team" && r.trashed != true && r.state != "done" {
            Button {nodeTarget=NodeTarget(id:r.id,title:r.title)} label:{
                Image(systemName:"slider.horizontal.3").frame(width:Design.appBadge,height:Design.appBadge)
            }.help("调整本任务节点").accessibilityLabel("调整节点 "+r.title)
        }
        if r.trashed == true {
            Button("恢复"){run("restore",r)}.foregroundStyle(mint).accessibilityLabel("恢复 "+r.title)
        } else if r.local || r.state=="done" {
            Menu {
                if r.local {
                    if r.state=="todo" {Button("标为进行中"){run("active",r)}}
                    if r.state != "todo" {Button("移回待办"){run("todo",r)}}
                    if r.state != "done" {Button("标为完成"){run("done",r)}}
                    Button("重命名"){startEdit(r)}
                    Divider()
                }
                Button("移到回收站",role:.destructive){removing=r}
            } label:{Image(systemName:"ellipsis").frame(width:Design.appBadge,height:Design.appBadge)}
                .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().accessibilityLabel("管理 "+r.title)
        }
    }
    private func card(_ r:Row)->some View {
        let important=r.state=="attention"
        return HStack(alignment:.center,spacing:Design.s) {
            if r.local {
                if r.trashed != true {
                    Button {run(r.state=="done" ? "todo":"done",r)} label:{
                        Image(systemName:r.state=="done" ? "checkmark.circle.fill":r.state=="active" ? "circle.lefthalf.filled":"circle")
                            .frame(width:Design.appBadge,height:Design.appBadge).contentShape(Rectangle())
                    }.foregroundStyle(r.state=="todo" ? muted:mint).accessibilityLabel((r.state=="done" ? "重新打开 ":"标为完成 ")+r.title)
                }
                Text(verbatim:r.title).font(Design.body).fixedSize(horizontal:false,vertical:true)
                Spacer(minLength:0)
            } else {
                Button {open(r.id)} label:{
                    HStack(spacing:Design.m) {
                        Image(systemName:important ? "hand.raised.fill":r.state=="done" ? "checkmark":"point.3.connected.trianglepath.dotted")
                            .font(Design.symbol).frame(width:Design.appBadge+Design.s,height:Design.appBadge+Design.s)
                            .background((important ? amber:mint).opacity(Design.hover),in:Circle())
                            .foregroundStyle(important ? amber:mint)
                        VStack(alignment:.leading,spacing:Design.xs){
                            Text(verbatim:r.title).font(Design.emphasis).lineLimit(2).fixedSize(horizontal:false,vertical:true).help(r.title)
                            if let detail=r.detail,!detail.isEmpty {Text(verbatim:detail).font(Design.body).foregroundStyle(muted).lineLimit(2).help(detail)}
                            if compact && r.trashed != true {Text(r.label ?? "查看进度").font(Design.body).foregroundStyle(important ? amber:mint).lineLimit(2).help(r.label ?? "查看进度")}
                        }.frame(maxWidth:.infinity,alignment:.leading)
                        if !compact && r.trashed != true {Text(r.label ?? "查看进度").font(Design.emphasis).foregroundStyle(important ? amber:mint).lineLimit(2).help(r.label ?? "查看进度")}
                        Image(systemName:"chevron.right").font(Design.caption).foregroundStyle(muted)
                    }.padding(Design.m).contentShape(Rectangle())
                }.buttonStyle(InteractivePillButtonStyle()).multilineTextAlignment(.leading).disabled(r.trashed == true)
            }
            controls(r).padding(.trailing,r.local ? 0:Design.m)
        }.padding(.horizontal,r.local ? Design.m:0).padding(.vertical,r.local ? Design.s:0)
         .background(selectedID==r.id ? mint.opacity(Design.track):important ? Design.warningSurface:r.local ? Color.clear:Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
    }
    private func groupRows(_ rows:[Row])->some View {
        VStack(spacing:Design.s) { ForEach(rows){card($0)} }
    }
    @ViewBuilder private func rows(_ value:ListData)->some View {
        let query=search.trimmingCharacters(in:.whitespacesAndNewlines)
        let hits=value.buckets(matching:query)
        let filtered=hits[filter] ?? []
        HStack(spacing:Design.l) {
            ForEach(0..<3,id:\.self) { i in
                Button {filter=i} label:{
                    HStack(spacing:Design.xs) {
                        Text(["当前","已完成","回收站"][i]).font(Design.emphasis)
                        Text(String(hits[i]?.count ?? 0)).font(Design.caption)
                            .padding(.horizontal,Design.s).padding(.vertical,Design.xs)
                            .background(Design.raised,in:Capsule())
                    }.foregroundStyle(filter==i ? mint:muted).frame(minHeight:36)
                    .overlay(alignment:.bottom) {
                        if filter==i { Capsule().fill(mint).frame(height:2) }
                    }.contentShape(Rectangle())
                }.accessibilityAddTraits(filter==i ? .isSelected:[])
            }
            Spacer(minLength:0)
            if !writing {
                Button {nodeTarget=NodeTarget()} label:{
                        Label("协作节点",systemImage:"slider.horizontal.3").font(Design.emphasis).fixedSize().padding(.horizontal,Design.s).frame(minHeight:32).foregroundStyle(mint)
                }.buttonStyle(InteractivePillButtonStyle()).accessibilityLabel("默认协作节点与交付插件").help("协作节点与交付插件")
            }
        }.overlay(alignment:.bottom){hairline}
        .onChange(of:filtered.map(\.id)) { _,ids in
            if let selectedID,!ids.contains(selectedID) {deselect?()}
        }
        if value.skipped>0 {Text("有流程未能读取，请刷新或查看原会话。").font(Design.caption).foregroundStyle(amber)}
        if filtered.isEmpty {
            VStack(spacing:Design.s) {
                Image(systemName:filter==2 ? "trash":"tray").font(Design.symbol)
                Text(!query.isEmpty ? "本栏没有匹配的任务":["当前没有任务","还没有已完成的任务","回收站为空"][filter]).font(Design.emphasis)
                if filter==0 && query.isEmpty {Text("新建第一条待办，无需项目或账号。").font(Design.caption)}
            }.frame(maxWidth:.infinity).foregroundStyle(muted).padding(Design.xl)
        }
        if filter==0 {
            ForEach(["attention","active","todo"],id:\.self){key in
                let group=filtered.filter{$0.state==key}
                if !group.isEmpty {
                    Text(key=="attention" ? "需要你处理":key=="active" ? "进行中":"待办")
                        .font(Design.emphasis).foregroundStyle(key=="attention" ? amber:muted).padding(.top,Design.s).accessibilityAddTraits(.isHeader)
                    groupRows(group)
                }
            }
        }else{
            groupRows(filtered)
        }
    }
    var body:some View {
        VStack(alignment:.leading,spacing:Design.m) {
            HStack(spacing:Design.s) {
                if compact && !writing && list != nil {searchField}
                else {
                    Text("任务看板").fixedSize().font(Design.title).accessibilityAddTraits(.isHeader)
                    Spacer()
                    if !writing && list != nil {searchField.frame(maxWidth:248)}
                }
                if busy {ProgressView().controlSize(.small).frame(width:Design.appBadge,height:Design.appBadge)}
                else {
                    Button {run()} label:{Image(systemName:"arrow.clockwise").frame(width:Design.appBadge,height:Design.appBadge).contentShape(Rectangle())}
                        .accessibilityLabel("刷新看板").help("刷新看板").foregroundStyle(muted)
                }
                if !writing {
                    Button {startEdit()} label:{
                        Label("新建待办",systemImage:"plus").font(Design.emphasis).fixedSize()
                    }.buttonStyle(InteractivePillButtonStyle(prominent:true)).help("在本机新建待办").disabled(list==nil)
                }
            }
            if let failure {Label(failure,systemImage:"exclamationmark.triangle").foregroundStyle(amber).fixedSize(horizontal:false,vertical:true)}
            if writing {composer}
            if let list {rows(list).disabled(writing)}
        }.frame(maxWidth:.infinity,alignment:.topLeading).buttonStyle(.plain).tint(mint).disabled(busy)
         .sheet(item:$nodeTarget){target in TeamNodes(target:target,refresh:{run()},people:target.id=="default")}
         .onAppear{if list==nil{run()}}
         .onReceive(NotificationCenter.default.publisher(for:Notification.Name("MempoolDeskOpened"))){_ in if !writing {run()}}
         .alert("移到回收站？",isPresented:Binding(get:{removing != nil},set:{if !$0 {removing=nil}}),presenting:removing){row in
            Button("取消",role:.cancel){}
            Button("移到回收站",role:.destructive){run("trash",row)}
         }message:{row in Text("「"+row.title+"」可从回收站恢复，原会话、交付记录和文件保持不变。")}
    }
}

struct ToolAccessGuide:View {
    let community:Bool
    private func pair(_ name:String,_ detail:String)->some View {
        HStack(alignment:.top,spacing:Design.m){
            Text(name).font(Design.emphasis).frame(width:112,alignment:.leading)
            Text(detail).font(Design.body).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
        }
    }
    var body:some View {
        VStack(alignment:.leading,spacing:Design.s){
            Label("工具与个人权限",systemImage:"key").font(Design.emphasis)
            Text("个人任务可离线使用。请按需安装可信 Skill，使用自己的账号。").fixedSize(horizontal:false,vertical:true)
            DisclosureGroup("各项功能需要什么？"){
                VStack(alignment:.leading,spacing:Design.m){
                    pair("多 AI 协作","在本机安装并登录要用的 AI。连接 MCP 后新开会话，运行模型可能消耗额度。")
                    pair("工单与文档","网页工具使用自己的登录状态，接口工具按团队说明配置。")
                    pair("GitLab","个人 Token。拉取和推送还需要本机 Git 仓库权限。")
                    pair("PaaS / 流水线","共用个人 Token。查询容器日志还需要对应环境的访问权限。")
                    pair("查库与日志","Archery 按环境保存账号密码。独立日志平台沿用团队提供的个人鉴权方式。")
                    Text(community ? "社区版只展示已有的测试发布回执。企业建单、合并与发测工具需由团队另行提供。":"安装 Skill 或保存凭据不代表服务已连通。审批仍在原任务中完成。")
                        .font(Design.caption).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
                }.padding(.top,Design.m)
            }
        }
    }
}
