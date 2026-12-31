import SwiftUI

struct DeskReport:Decodable {
    struct Agent:Decodable {let client,name:String;let connected:Bool}
    struct Action:Decodable,Identifiable {
        let id,title,detail,kind:String
        let status,handoff:String?
        let time:Double
        let branch:[Action]?
        let parallel:Overlap?
        var actor:String? = nil
        struct Overlap:Decodable {
            struct Span:Decodable { let start,end:Double; let agent:String; let track:Int }
            let peak:Int
            let overlap:Double
            let spans:[Span]
        }
    }
    struct Session:Decodable {
        let client,session,summary:String
        let time:Double
        let errors,handoffs:Int
        let items:[Action]
        var taskID:String? = nil
    }
    struct Message:Decodable {let from,to,text,state:String;let time:Double}
    let enabled:Bool
    let agents:[Agent]
    let sessions:[Session]
    let messages:[Message]
}

struct DeskConnections:View {
    let data:DeskReport
    var body:some View {
        DisclosureGroup("本机 AI · \(data.agents.count)") {
            ForEach(data.agents,id:\.client){ a in
                HStack {ProviderMark(id:a.client,size:Design.icon);Text(a.name);Spacer();Text(a.connected ? "已配置 MCP":"已识别").foregroundStyle(muted)}
            }
        }
        DisclosureGroup("会话交接 · \(data.messages.count)") {
            Text("在两个支持本机 MCP 的会话中分别说「用 agent_sessions 登记我」，再指定对方发送。接收方用 agent_inbox 查看。").foregroundStyle(muted)
            ForEach(data.messages.indices,id:\.self){ i in
                let m=data.messages[i]
                VStack(alignment:.leading,spacing:Design.xs){
                    Text(m.from+" → "+m.to+" · "+m.state).font(Design.emphasis)
                    Text(verbatim:m.text).lineLimit(3)
                }.frame(maxWidth:.infinity,alignment:.leading)
            }
        }
    }
}

struct DeskTimeline:View {
    let session:DeskReport.Session
    @State private var detail=false
    @State private var limit=20
    var body:some View {
        VStack(alignment:.leading,spacing:Design.m){
                Toggle("展开命令与文件明细",isOn:$detail).toggleStyle(.checkbox)
                let rows=session.items.filter{detail || $0.kind=="chat" || $0.handoff != nil || $0.branch != nil || $0.parallel != nil || $0.status=="error" || $0.status=="running"}
                if rows.isEmpty {Text("本段只有执行明细，可在上方展开。").foregroundStyle(muted)}
                ForEach(rows.prefix(limit)){ item in
                    if let group=item.parallel {parallel(group)}
                    event(item)
                    if let branch=item.branch {
                        ForEach(branch){child in event(child).padding(.leading,Design.xl)}
                    }
                }
                if rows.count>limit {Button("查看更多"){limit+=20}.foregroundStyle(mint)}
        }
    }
    private func parallel(_ group:DeskReport.Action.Overlap)->some View {
        let rows=Array(group.spans.prefix(6))
        return VStack(alignment:.leading,spacing:Design.s) {
            HStack {
                Label("\(group.peak) 路并行",systemImage:"arrow.triangle.branch").font(Design.emphasis)
                Spacer()
                Text(String(format:"重叠 %.2f 秒",group.overlap/1000)).font(Design.caption).foregroundStyle(mint)
            }
            HStack(spacing:Design.s) {
                Canvas { ctx,size in
                    for (i,span) in rows.enumerated() {
                        let x=Design.xs+CGFloat(1+min(span.track,2))*Design.s
                        let y=(CGFloat(i)+0.5)*Design.xl
                        let color=span.track==0 ? mint:span.track==1 ? Color.blue:muted
                        var rail=Path()
                        rail.move(to:CGPoint(x:Design.xs,y:0))
                        rail.addCurve(to:CGPoint(x:x,y:y),control1:CGPoint(x:Design.xs,y:Design.s),control2:CGPoint(x:x,y:y-Design.s))
                        rail.addCurve(to:CGPoint(x:Design.xs,y:size.height),control1:CGPoint(x:x,y:y+Design.s),control2:CGPoint(x:Design.xs,y:size.height-Design.s))
                        ctx.stroke(rail,with:.color(color),lineWidth:1)
                        ctx.fill(Path(ellipseIn:CGRect(x:x-3,y:y-3,width:6,height:6)),with:.color(color))
                    }
                }.frame(width:Design.xl+Design.s,height:Design.xl*CGFloat(rows.count)).accessibilityHidden(true)
                VStack(spacing:0) {
                    ForEach(rows.indices,id:\.self){i in
                        let span=rows[i]
                        HStack(spacing:Design.s) {
                            ProviderMark(id:span.agent,size:Design.l,colorLogo:true)
                            Text(span.agent=="antigravity" ? "Antigravity":span.agent=="claude" ? "Claude Code":"Codex")
                            Spacer()
                            Text(String(format:"%.2f 秒",(span.end-span.start)/1000)).foregroundStyle(muted)
                        }.font(Design.caption).frame(height:Design.xl)
                    }
                }
            }
            if group.spans.count>rows.count {Text("其余 \(group.spans.count-rows.count) 次调用见时间线").font(Design.caption).foregroundStyle(muted)}
        }.padding(Design.m).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
    }
    private func event(_ item:DeskReport.Action)->some View {
        HStack(alignment:.top,spacing:Design.s){
            VStack(spacing:Design.xs){
                if let id=item.actor ?? item.handoff {
                    ProviderMark(id:id,size:Design.icon,colorLogo:true).frame(width:20)
                } else {
                    Image(systemName:item.kind=="chat" ? "text.bubble":item.kind=="file" ? "doc":"terminal").frame(width:20)
                }
                Rectangle().fill(rule).frame(width:1)
            }.foregroundStyle(item.status=="error" ? amber:mint)
            VStack(alignment:.leading,spacing:Design.xs){
                HStack {
                    Text(verbatim:item.title).font(Design.emphasis)
                    if item.status=="error"{Text("失败").foregroundStyle(amber)}
                    Spacer()
                    Text(Date(timeIntervalSince1970:item.time/1000),style:.time).font(Design.caption)
                }
                Text(verbatim:item.detail).foregroundStyle(muted).textSelection(.enabled)
            }
        }.fixedSize(horizontal:false,vertical:true)
    }
}

struct Workbench:View {
    enum Page:String,CaseIterable {
        case tasks="任务",sessions="会话",notes="知识库",review="记忆建议",usage="使用记录"
        var icon:String {
            switch self {
            case .tasks:"checklist"
            case .sessions:"bubble.left.and.bubble.right"
            case .notes:"books.vertical"
            case .review:"moon.stars"
            case .usage:"chart.bar"
            }
        }
    }
    struct Note:Decodable,Identifiable {let id,title,repo:String}
    struct BodyText:Decodable {let id,body:String}
    let review,usage:AnyView
    let pending:Int
    let settings,plugins:()->Void
    var seed:TaskInbox.ListData? = nil
    @State var page:Page = .tasks
    @State var report:DeskReport?
    @State var task:DeskReport.Session?
    @State private var target:String?
    @State private var loading=false
    @State private var problem=""
    @State private var taskIssue=""
    @State private var query=""
    @State private var sessionIndex=0
    @State private var notes:[Note]?
    @State private var selectedNote:String?
    @State private var noteText:BodyText?
    @State private var libraryIssue=""
    @FocusState private var focused:Bool

    private func scan(_ action:String="scan"){
        guard !loading else{return}
        loading=true;problem=""
        Mem.load(["desk",action],as:DeskReport.self){result in
            loading=false
            guard case .success(let data)=result else {problem="未能刷新本机会话";return}
            report=data;sessionIndex=0
            if !data.enabled {closeTask()}
            if action=="on" {scan()}
        }
    }
    private func closeTask(){target=nil;task=nil;taskIssue=""}
    private func openTask(_ id:String){
        closeTask();target=id
        Mem.load(["desk","task",id],as:DeskReport.self){result in
            guard target==id else{return}
            guard case .success(let data)=result,let row=data.sessions.first,row.taskID==id else {
                taskIssue="未能读取该任务，请刷新看板";return
            }
            task=row
        }
    }
    private func library(){
        libraryIssue="";noteText=nil
        Mem.load(["desk-library","notes"],as:[Note].self){result in
            guard case .success(let list)=result else {libraryIssue="未能刷新知识库";return}
            notes=list
            if let row=filteredNotes.first {read(row)}
        }
    }
    private func read(_ note:Note){
        selectedNote=note.id;noteText=nil;libraryIssue=""
        Mem.load(["desk-library","detail",note.id],as:BodyText.self){result in
            guard note.id==selectedNote else{return}
            guard case .success(let text)=result,text.id==note.id else {libraryIssue="笔记可能已变化，请刷新知识库";return}
            noteText=text
        }
    }
    private var rail:some View {
        VStack(spacing:Design.xs){
            ForEach(Page.allCases,id:\.self){item in
                Button {page=item} label:{
                    VStack(spacing:Design.xs) {
                        Image(systemName:item.icon).font(Design.symbol).frame(height:Design.xl)
                        Text(item.rawValue).font(Design.caption)
                    }.frame(width:64,height:56).contentShape(Rectangle())
                     .foregroundStyle(page==item ? mint:muted)
                     .background(page==item ? mint.opacity(Design.track):Color.clear,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
                     .overlay(alignment:.topTrailing){
                         if item == .review && pending>0 {Circle().fill(amber).frame(width:Design.sm,height:Design.sm).padding(Design.s)}
                     }
                }.buttonStyle(InteractivePillButtonStyle()).accessibilityAddTraits(item==page ? [.isSelected]:[])
            }
            Spacer()
            Button(action:settings){Image(systemName:"gearshape").font(Design.symbol).frame(width:48,height:40)}.help("设置").accessibilityLabel("设置")
        }.padding(.vertical,Design.m).padding(.horizontal,Design.s).background(Design.raised)
    }
    var body:some View {
        HStack(spacing:0) {
            rail
            Divider()
            switch page {
            case .tasks: tasks
            case .sessions: sessions
            case .notes: libraryView
            case .review: review
            case .usage:
                ScrollView {
                    VStack(alignment:.leading,spacing:Design.l){
                        Text(page.rawValue).font(Design.title)
                        usage
                    }.padding(Design.xl)
                }
            }
        }.frame(minWidth:850,minHeight:560,alignment:.topLeading)
         .font(Design.body).buttonStyle(.plain).foregroundStyle(textColor).background(surface).tint(mint)
         .onAppear{if report==nil {scan()}}
         .onChange(of:page){_,new in
             query=""
             if new == .notes {library()}
             if new == .sessions && report==nil {scan()}
         }
    }
    private var tasks:some View {
        GeometryReader {geo in
            HStack(spacing:0) {
                ScrollView {
                    TaskInbox(compact:geo.size.width<900,open:openTask,list:seed,selectedID:target ?? task?.taskID,refreshed:{data in
                        if let id=target {
                            if data.items.contains(where:{$0.id==id && $0.trashed != true}) {openTask(id)}
                            else {closeTask()}
                        }
                    }).padding(Design.l)
                }.frame(maxWidth:.infinity)
                Divider()
                ScrollView {
                    VStack(alignment:.leading,spacing:Design.l) {
                        if target != nil || task != nil {
                            HStack {
                                Text("任务时间线").font(Design.title)
                                Spacer()
                                if let target {Button {openTask(target)} label:{Image(systemName:"arrow.clockwise")}.accessibilityLabel("刷新时间线")}
                                Button(action:closeTask){Image(systemName:"xmark")}.accessibilityLabel("关闭时间线")
                            }
                            if let task {trace(task).id(task.taskID)}
                            else if !taskIssue.isEmpty {Text(taskIssue).foregroundStyle(amber)}
                            else {ProgressView()}
                        } else {shortcuts}
                    }.frame(maxWidth:.infinity,alignment:.leading).padding(Design.l)
                }.frame(width:min(380,geo.size.width*0.38)).background(Design.raised)
            }
        }
    }
    private func link(_ title:String,_ icon:String,action:@escaping ()->Void)->some View {
        Button(action:action){HStack(spacing:Design.m){
            Image(systemName:icon).foregroundStyle(mint)
            Text(title).font(Design.emphasis)
            Spacer()
            Image(systemName:"chevron.right").font(Design.caption).foregroundStyle(muted)
        }.padding(Design.m).background(surface,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))}
        .buttonStyle(InteractivePillButtonStyle())
    }
    @ViewBuilder private var shortcuts:some View {
        Text("记忆与工具").font(Design.title)
        link(pending>0 ? "记忆审核 · \(pending) 条待审":"记忆审核","moon.stars"){page = .review}
        link("工具与账号","puzzlepiece.extension",action:plugins)
        HStack {
            Text("最近会话").font(Design.title)
            Spacer()
            Button("全部会话"){page = .sessions}.foregroundStyle(mint)
        }.padding(.top,Design.s)
        if !problem.isEmpty {Text(problem).foregroundStyle(amber)}
        else if let report {
            let recent=report.sessions.indices.filter{report.sessions[$0].taskID==nil}.prefix(5)
            if recent.isEmpty {
                Text(report.enabled ? "近 7 天没有可读取的会话":"在「会话」开启本机协作，就能查看多 AI 的执行记录。").foregroundStyle(muted)
            }
            ForEach(recent,id:\.self){i in
                cell(report.sessions[i],false){sessionIndex=i;page = .sessions}
            }
        } else {ProgressView()}
    }
    private func trace(_ row:DeskReport.Session)->some View {
        VStack(alignment:.leading,spacing:Design.l){
            VStack(alignment:.leading,spacing:Design.s){
                Text(verbatim:row.session).font(Design.title).textSelection(.enabled)
                Text(verbatim:row.summary).foregroundStyle(muted).lineLimit(4)
            }
            DeskTimeline(session:row)
        }.frame(maxWidth:.infinity,alignment:.leading)
    }
    private func cell(_ row:DeskReport.Session,_ selected:Bool,action:@escaping ()->Void)->some View {
        Button(action:action){
            HStack(alignment:.top,spacing:Design.m){
                if row.taskID != nil {Image(systemName:"arrow.triangle.branch").foregroundStyle(mint)}
                else {ProviderMark(id:row.client,size:Design.appBadge,colorLogo:true)}
                VStack(alignment:.leading,spacing:Design.xs){
                    Text(verbatim:row.session).font(Design.emphasis).lineLimit(2)
                    HStack {
                        Text(row.taskID==nil ? row.client.capitalized:"共享任务")
                        Spacer()
                        Text(Date(timeIntervalSince1970:row.time/1000),style:.relative)
                    }.font(Design.caption).foregroundStyle(muted)
                }
            }.multilineTextAlignment(.leading).padding(Design.m).contentShape(Rectangle())
             .background(selected ? mint.opacity(Design.track):Color.clear,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
        }.buttonStyle(InteractivePillButtonStyle())
    }
    private var sessions:some View {
        let rows=report?.sessions ?? []
        let matches=rows.indices.filter{query.isEmpty || (rows[$0].session+rows[$0].client+rows[$0].summary).localizedCaseInsensitiveContains(query)}
        let current=matches.contains(sessionIndex) ? sessionIndex:matches.first
        return HStack(spacing:0){
            VStack(alignment:.leading,spacing:Design.m){
                HStack {
                    Text("会话").font(Design.title)
                    Spacer()
                    if let report {
                        Toggle("本机协作",isOn:Binding(get:{report.enabled},set:{scan($0 ? "on":"off")})).toggleStyle(.switch).disabled(loading)
                    }
                    Button {scan()} label:{Image(systemName:"arrow.clockwise")}.disabled(loading).accessibilityLabel("重新扫描")
                }
                DeskSearchField(hint:"搜索会话或 AI",query:$query,focused:$focused)
                if !problem.isEmpty {Text(problem).foregroundStyle(amber)}
                ScrollView {
                    LazyVStack(alignment:.leading,spacing:Design.xs){
                        ForEach(matches,id:\.self){i in cell(rows[i],current==i){sessionIndex=i}}
                    }
                }
            }.padding(Design.l).frame(width:300).background(Design.raised)
            Divider()
            ScrollView {
                VStack(alignment:.leading,spacing:Design.l){
                    if let report,report.enabled {
                        DeskConnections(data:report)
                        hairline
                        if let current {trace(rows[current]).id(current)}
                        else {Text("没有匹配的近期会话").foregroundStyle(muted)}
                    } else if loading {ProgressView()}
                    else {Text("开启本机协作后，可查看最近 7 天的会话和交接。内容保留在本机。").foregroundStyle(muted)}
                }.frame(maxWidth:.infinity,alignment:.leading).padding(Design.xl)
            }
        }
    }
    private var filteredNotes:[Note] {
        (notes ?? []).filter{query.isEmpty || ($0.title+$0.repo).localizedCaseInsensitiveContains(query)}
    }
    private var libraryView:some View {
        let rows=filteredNotes
        return HStack(spacing:0){
            VStack(alignment:.leading,spacing:Design.m){
                HStack {
                    Text("知识库 · \(rows.count)").font(Design.title)
                    Spacer()
                    Button(action:library){Image(systemName:"arrow.clockwise")}.accessibilityLabel("刷新知识库")
                }
                DeskSearchField(hint:"搜索标题或项目",query:$query,focused:$focused)
                ScrollView {
                    LazyVStack(alignment:.leading,spacing:Design.xs){
                        ForEach(rows){row in
                            Button {read(row)} label:{
                                VStack(alignment:.leading,spacing:Design.xs) {
                                    Text(verbatim:row.title).font(Design.emphasis).lineLimit(2)
                                    Text(verbatim:row.repo).font(Design.caption).foregroundStyle(muted)
                                }.frame(maxWidth:.infinity,alignment:.leading).multilineTextAlignment(.leading).padding(Design.m)
                                 .background(selectedNote==row.id ? mint.opacity(Design.track):Color.clear,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
                            }.buttonStyle(InteractivePillButtonStyle())
                        }
                    }
                }
            }.padding(Design.l).frame(width:300).background(Design.raised)
            Divider()
            ScrollView {
                VStack(alignment:.leading,spacing:Design.l){
                    if !libraryIssue.isEmpty {Text(libraryIssue).foregroundStyle(amber)}
                    else if let note=rows.first(where:{$0.id==selectedNote}) {
                        Text(verbatim:note.title).font(Design.title)
                        if let noteText,noteText.id==note.id {Text(verbatim:noteText.body).textSelection(.enabled).lineSpacing(Design.xs)}
                        else {ProgressView()}
                    } else if notes==nil {ProgressView()}
                    else {Text(query.isEmpty ? "还没有已审核的笔记":"没有匹配的笔记").foregroundStyle(muted)}
                }.frame(maxWidth:.infinity,alignment:.leading).padding(Design.xl)
            }
        }.onChange(of:query){_,_ in if let first=filteredNotes.first {read(first)}}
    }
}
