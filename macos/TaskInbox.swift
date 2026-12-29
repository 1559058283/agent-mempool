import SwiftUI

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
    struct ListData:Decodable {let items:[Row];let skipped:Int}
    let compact:Bool
    let open:(String)->Void
    @State var list:ListData?
    @State private var filter=0
    @State private var edit:Row?
    @State private var draft=""
    @State private var writing=false
    @State private var busy=false
    @State private var failure=false
    @State private var removing:Row?
    @FocusState private var focused:Bool
    @State private var search=""
    private var text:String {draft.trimmingCharacters(in:.whitespacesAndNewlines)}
    private func run(_ action:String="list",_ row:Row?=nil) {
        guard !busy else{return}
        let save=action=="add" || action=="rename"
        guard !save || (!text.isEmpty && text.utf16.count<=120) else{return}
        busy=true
        failure=false
        Mem.run(["desk-tasks",action]+(row.map{[$0.id,$0.revision]} ?? []),input:save ? text:nil){result in
            busy=false
            guard let data=try? result.get(), let value=try? JSONDecoder().decode(ListData.self,from:data) else {
                failure=true
                return
            }
            list=value
            if save {writing=false;draft="";edit=nil;search=""}
            if action=="add" || action=="todo" {filter=0}
            if action=="restore" {filter=row?.state=="done" ? 1:0}
        }
    }
    private func startEdit(_ item:Row?=nil){
        edit=item;draft=item?.title ?? "";writing=true
        DispatchQueue.main.async{focused=true}
    }
    private var composer:some View {
        VStack(alignment:.leading,spacing:Design.s){
            TextField("要做什么？",text:$draft).textFieldStyle(.roundedBorder).focused($focused)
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
                            .frame(width:Design.appMenu,height:Design.appMenu)
                    }.foregroundStyle(r.state=="todo" ? muted:mint).accessibilityLabel((r.state=="done" ? "重新打开 ":"标为完成 ")+r.title)
                }
                Text(verbatim:r.title).font(Design.emphasis).fixedSize(horizontal:false,vertical:true)
                Spacer(minLength:0)
            } else {
                Button {open(r.id)} label:{
                    HStack(spacing:Design.m) {
                        Image(systemName:important ? "exclamationmark.circle":r.state=="done" ? "checkmark.circle":"point.3.connected.trianglepath.dotted")
                            .font(Design.symbol).frame(width:Design.appBadge,height:Design.appBadge)
                            .background((important ? amber:mint).opacity(Design.hover),in:Circle())
                            .foregroundStyle(important ? amber:mint)
                        VStack(alignment:.leading,spacing:Design.xs){
                            Text(verbatim:r.title).font(Design.emphasis).fixedSize(horizontal:false,vertical:true)
                            if let detail=r.detail,!detail.isEmpty {Text(verbatim:detail).font(Design.caption).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)}
                            if compact {Text(r.label ?? "查看进度").font(Design.caption).foregroundStyle(important ? amber:mint)}
                        }.frame(maxWidth:.infinity,alignment:.leading)
                        if !compact {Text(r.label ?? "查看进度").font(Design.emphasis).foregroundStyle(important ? amber:mint)}
                        Image(systemName:"chevron.right").font(Design.caption).foregroundStyle(muted)
                    }.contentShape(Rectangle())
                }.buttonStyle(.plain).multilineTextAlignment(.leading).disabled(r.trashed == true)
            }
            controls(r)
        }.padding(Design.m).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
    }
    @ViewBuilder private func rows(_ value:ListData)->some View {
        let all=value.items
        let filtered=all.filter{$0.bucket==filter && (search.isEmpty || ($0.title+" "+($0.detail ?? "")).localizedCaseInsensitiveContains(search))}
        Picker("显示任务",selection:$filter){
            Text("当前 \(all.filter{$0.bucket==0}.count)").tag(0)
            Text("已完成 \(all.filter{$0.bucket==1}.count)").tag(1)
            Text("回收站 \(all.filter{$0.bucket==2}.count)").tag(2)
        }.pickerStyle(.segmented).labelsHidden()
        if all.count>6 || !search.isEmpty {TextField("搜索任务或项目",text:$search).textFieldStyle(.roundedBorder)}
        if value.skipped>0 {Text("有流程未能读取，请刷新或查看原会话。").font(Design.caption).foregroundStyle(amber)}
        if filtered.isEmpty {
            VStack(spacing:Design.s) {
                Image(systemName:filter==2 ? "trash":"tray").font(Design.symbol)
                Text(!search.isEmpty ? "没有匹配的任务":["当前没有任务","还没有已完成的任务","回收站为空"][filter]).font(Design.emphasis)
                if filter==0 && search.isEmpty {Text("新建第一条待办，无需项目或账号。").font(Design.caption)}
            }.frame(maxWidth:.infinity).foregroundStyle(muted).padding(Design.xl)
        }
        if filter==0 {
            ForEach(["attention","active","todo"],id:\.self){key in
                let group=filtered.filter{$0.state==key}
                if !group.isEmpty {
                    Text((key=="attention" ? "需要你处理":key=="active" ? "进行中":"待办")+" · "+String(group.count))
                        .font(Design.emphasis).foregroundStyle(key=="attention" ? amber:muted).padding(.top,Design.s)
                    ForEach(group){card($0)}
                }
            }
        }else{
            ForEach(filtered){card($0)}
        }
    }
    var body:some View {
        VStack(alignment:.leading,spacing:Design.m) {
            HStack {
                Text("任务看板").font(compact ? Design.title:Design.numeric).accessibilityAddTraits(.isHeader)
                Spacer()
                if busy {ProgressView().controlSize(.small)}
                Button {run()} label:{Image(systemName:"arrow.clockwise").frame(width:Design.appBadge,height:Design.appBadge)}
                    .accessibilityLabel("刷新看板").foregroundStyle(muted)
                if !writing {
                    Button {startEdit()} label:{
                        Label("新建任务",systemImage:"plus").font(Design.emphasis).padding(.horizontal,Design.m)
                            .padding(.vertical,Design.s).foregroundStyle(surface).background(mint,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
                    }.disabled(list==nil)
                }
            }
            if failure {Text("未确认操作结果，请刷新核对后再试。").foregroundStyle(amber)}
            if writing {composer}
            if let list {rows(list).disabled(writing)}
        }.frame(maxWidth:.infinity,alignment:.topLeading).buttonStyle(.plain).tint(mint).disabled(busy)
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
