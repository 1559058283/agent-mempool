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
        var isMilestone:Bool {
            kind=="chat" || handoff != nil || branch?.isEmpty==false || parallel != nil || status=="error" || status=="running"
        }
        var heading:String {
            guard let actor else{return title}
            let name=RouteSettings.name(actor=="antigravity" ? "agy":actor)
            let parts=title.components(separatedBy:" · ")
            let aliases=actor=="antigravity" ? ["agy","antigravity"]:actor=="claude" ? ["claude","claude code"]:[actor.lowercased()]
            if parts.count>1,aliases.contains(parts[1].lowercased()) {
                return ([parts[0],name]+parts.dropFirst(2)).joined(separator:" · ")
            }
            return title+" · "+name
        }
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
        var sessionKey:String? = nil
        var identity:String {taskID ?? sessionKey ?? (items.first?.id ?? client+"/"+session)}
        var byline:String {taskID != nil ? "共享任务":client=="antigravity" ? "Antigravity":RouteSettings.name(client)}
        var timestamp:String {
            let date=Date(timeIntervalSince1970:time/1000)
            return date.formatted(date:Calendar.current.isDateInToday(date) ? .omitted:.numeric,time:.shortened)
        }
        func matches(_ query:String)->Bool {
            let text=session+" "+client+" "+byline+" "+summary
            return query.split(whereSeparator:{$0.isWhitespace}).allSatisfy{text.localizedCaseInsensitiveContains(String($0))}
        }
    }
    struct Message:Decodable {let from,to,text,state:String;let time:Double}
    let enabled:Bool
    let agents:[Agent]
    let sessions:[Session]
    var repeatedTitles:Set<String> {
        Set(Dictionary(grouping:sessions,by:\.session).filter{$0.value.count>1}.keys)
    }
    let messages:[Message]
}

struct DeskConnections:View {
    let data:DeskReport
    var body:some View {
        DisclosureGroup("本机 AI · \(data.agents.count)") {
            if data.agents.isEmpty {Text("暂未识别到本机 AI，安装后可重新扫描。").foregroundStyle(muted)}
            ForEach(data.agents,id:\.client){ a in
                HStack {ProviderMark(id:a.client,size:Design.icon);Text(a.name);Spacer();Text(a.connected ? "已配置 MCP":"已识别").foregroundStyle(muted)}
            }
        }
        DisclosureGroup("会话交接 · \(data.messages.count)") {
            if data.messages.isEmpty {Text("还没有会话交接记录。").foregroundStyle(muted)}
            Text("在两个已接入 MCP 的会话里分别说「登记当前会话」，再告诉 AI 要把什么交给谁。")
                .foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
                .help("登记使用 agent_sessions，接收使用 agent_inbox。")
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
        let highlights=session.items.filter(\.isMilestone)
        let hidden=highlights.isEmpty ? 0:session.items.count-highlights.count
        let rows=detail || highlights.isEmpty ? session.items:highlights
        VStack(alignment:.leading,spacing:Design.m){
            if rows.isEmpty {
                Label("还没有执行记录",systemImage:"tray").foregroundStyle(muted)
            } else {
                HStack(spacing:Design.s) {
                    Text(highlights.isEmpty ? "执行明细":"关键进展").font(Design.emphasis).foregroundStyle(muted)
                    if hidden>0 {
                        Spacer()
                        Button {detail.toggle()} label:{
                            Label(detail ? "收起明细":"展开 \(hidden) 条明细",systemImage:detail ? "chevron.up":"chevron.down")
                                .frame(minHeight:28).foregroundStyle(mint)
                        }.buttonStyle(InteractivePillButtonStyle())
                    }
                }
                LazyVStack(alignment:.leading,spacing:0) {
                    ForEach(rows.prefix(limit)){item in
                        event(item,last:item.id==rows.last?.id)
                    }
                    if rows.count>limit {
                        Button("查看更多 · 还剩 \(rows.count-limit) 条"){limit+=20}.foregroundStyle(mint)
                    }
                }
            }
        }.font(Design.body).frame(maxWidth:.infinity,alignment:.leading)
    }

    private func parallel(_ group:DeskReport.Action.Overlap)->some View {
        let rows=Array(group.spans.prefix(6))
        let start=rows.map(\.start).min() ?? 0
        let span=max(1,(rows.map(\.end).max() ?? 0)-start)
        return VStack(alignment:.leading,spacing:Design.s) {
            HStack {
                Text("\(group.peak) 路并行").font(Design.emphasis)
                Spacer()
                Text(String(format:"重叠 %.2f 秒",group.overlap/1000)).monospacedDigit().foregroundStyle(mint)
            }
            ForEach(rows.indices,id:\.self){i in
                let item=rows[i]
                HStack(spacing:Design.s){
                    ProviderMark(id:item.agent,size:Design.icon,colorLogo:true)
                    Text(RouteSettings.name(item.agent=="antigravity" ? "agy":item.agent)).frame(width:76,alignment:.leading)
                    GeometryReader {geo in
                        let unit=geo.size.width/span
                        Capsule().fill(mint).frame(width:max(1,min(geo.size.width,(item.end-item.start)*unit)))
                            .offset(x:max(0,min(geo.size.width-1,(item.start-start)*unit)))
                    }.frame(height:Design.sm).background(Design.raised,in:Capsule()).accessibilityHidden(true)
                    Text(String(format:"%.2f 秒",(item.end-item.start)/1000)).monospacedDigit().foregroundStyle(muted)
                }.font(Design.caption)
            }
            if group.spans.count>rows.count {Text("其余 \(group.spans.count-rows.count) 次调用见时间线").font(Design.caption).foregroundStyle(muted)}
        }.padding(Design.m).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
    }

    @ViewBuilder private func marker(_ item:DeskReport.Action)->some View {
        if let id=item.actor ?? item.handoff {
            ProviderMark(id:id=="agy" ? "antigravity":id,size:Design.icon,colorLogo:true)
        } else {
            Image(systemName:item.title=="你" ? "person":item.kind=="chat" ? "text.bubble":item.kind=="file" ? "doc":"terminal")
                .font(Design.body).foregroundStyle(muted)
        }
    }
    private func description(_ item:DeskReport.Action)->some View {
        let date=Date(timeIntervalSince1970:item.time/1000)
        return VStack(alignment:.leading,spacing:Design.xs) {
            HStack(alignment:.firstTextBaseline,spacing:Design.s) {
                Text(verbatim:item.heading).font(Design.emphasis).fixedSize(horizontal:false,vertical:true)
                Spacer(minLength:0)
                Text(date.formatted(date:Calendar.current.isDateInToday(date) ? .omitted:.numeric,time:.shortened))
                    .monospacedDigit().font(Design.caption).foregroundStyle(muted).fixedSize()
                    .help(date.formatted(date:.abbreviated,time:.standard))
            }
            if item.status=="error" || item.status=="running" {
                Label(item.status=="error" ? "执行失败":"执行中",systemImage:item.status=="error" ? "exclamationmark.circle":"clock")
                    .foregroundStyle(item.status=="error" ? amber:mint).font(Design.emphasis)
            }
            if !item.detail.isEmpty {
                FoldingText(text:item.detail,lines:2).foregroundStyle(muted).id(item.detail)
            }
        }.frame(maxWidth:.infinity,alignment:.leading)
    }
    private func event(_ item:DeskReport.Action,last:Bool)->some View {
        HStack(alignment:.top,spacing:Design.m) {
            VStack(spacing:0) {
                marker(item).frame(width:28,height:28)
                    .background(surface,in:Circle())
                    .overlay(Circle().strokeBorder(item.status=="error" ? amber:rule,lineWidth:Design.hair))
                if !last {Rectangle().fill(mint.opacity(Design.track)).frame(width:2)}
            }.accessibilityHidden(true)
            VStack(alignment:.leading,spacing:Design.s) {
                description(item)
                if let group=item.parallel {parallel(group)}
                if let children=item.branch,!children.isEmpty {
                    DisclosureGroup("子会话 · \(children.count) 条记录") {
                        VStack(alignment:.leading,spacing:Design.m) {
                            ForEach(children){child in description(child)}
                        }.padding(.leading,Design.m).padding(.vertical,Design.s)
                    }.tint(mint)
                }
            }.padding(.top,Design.xs).padding(.bottom,last ? Design.xs:Design.xl)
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
    struct BodyText:Decodable {
        struct Block:Decodable {let label,text:String;let code:Bool?}
        let id,body:String
        let blocks:[Block]?
    }
    struct Document:View {
        let note:Note
        let content:BodyText
        var body:some View {
            VStack(alignment:.leading,spacing:Design.l) {
                VStack(alignment:.leading,spacing:Design.s) {
                    Label(note.repo,systemImage:note.repo=="个人" ? "person":"folder").foregroundStyle(muted)
                    Text(verbatim:note.title).font(Design.title).accessibilityAddTraits(.isHeader)
                }
                if let blocks=content.blocks,!blocks.isEmpty {
                    ForEach(blocks.indices,id:\.self) {i in
                        let part=blocks[i]
                        let lead=["结论","核心结论"].contains(part.label) && part.code != true
                        let warn=["风险","限制","注意"].contains(part.label) && part.code != true
                        VStack(alignment:.leading,spacing:Design.s) {
                            if !part.label.isEmpty {
                                Text(verbatim:part.label).font(Design.emphasis).foregroundStyle(lead ? mint:warn ? amber:muted)
                                    .accessibilityAddTraits(.isHeader)
                            }
                            if !part.text.isEmpty {
                                Text(verbatim:part.text).font(part.code == true ? Design.body.monospaced():Design.body)
                                    .lineSpacing(Design.xs).fixedSize(horizontal:false,vertical:true)
                            }
                        }
                        .frame(maxWidth:.infinity,alignment:.leading)
                        .padding(lead || part.code == true ? Design.m:0)
                        .background(lead ? mint.opacity(Design.track):part.code == true ? Design.raised:Color.clear,
                                    in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
                    }
                } else {
                    Text(verbatim:content.body.isEmpty ? "这条笔记没有正文":content.body).lineSpacing(Design.xs)
                }
            }.font(Design.body).textSelection(.enabled)
        }
    }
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
    @State private var taskRequest=0
    @State private var query=""
    @State var selectedSession:String?
    @State private var notes:[Note]?
    @State private var selectedNote:String?
    @State private var noteText:BodyText?
    @State private var libraryIssue=""
    @State private var libraryRequest=0
    @State private var noteRequest=0
    @FocusState private var focused:Bool

    private func scan(_ action:String="scan"){
        guard !loading else{return}
        loading=true;problem=""
        Mem.load(["desk",action],as:DeskReport.self){result in
            loading=false
            guard case .success(let data)=result else {problem="未能刷新本机会话";return}
            report=data
            if !data.sessions.contains(where:{$0.identity==selectedSession}) {selectedSession=nil}
            if !data.enabled {closeTask()}
            if action=="on" {scan()}
        }
    }
    private func closeTask(){target=nil;task=nil;taskIssue=""}
    private func openTask(_ id:String){
        closeTask();target=id;taskRequest+=1
        let request=taskRequest
        Mem.load(["desk","task",id],as:DeskReport.self){result in
            guard target==id,request==taskRequest else{return}
            guard case .success(let data)=result,let row=data.sessions.first,row.taskID==id else {
                taskIssue="未能读取该任务，请刷新看板";return
            }
            task=row
        }
    }
    private func library(){
        libraryIssue="";libraryRequest+=1
        let request=libraryRequest
        Mem.load(["desk-library","notes"],as:[Note].self){result in
            guard page == .notes,request==libraryRequest else{return}
            guard case .success(let list)=result else {libraryIssue="未能刷新知识库";return}
            notes=list
            let rows=filteredNotes
            if let row=rows.first(where:{$0.id==selectedNote}) ?? rows.first {read(row)}
            else {selectedNote=nil;noteText=nil}
        }
    }
    private func read(_ note:Note){
        selectedNote=note.id;noteText=nil;libraryIssue="";noteRequest+=1
        let request=noteRequest
        Mem.load(["desk-library","detail",note.id],as:BodyText.self){result in
            guard page == .notes,note.id==selectedNote,request==noteRequest else{return}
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
                    TaskInbox(compact:geo.size.width<900,open:openTask,list:seed,selectedID:target ?? task?.taskID,deselect:closeTask,refreshed:{data in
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
            let repeated=report.repeatedTitles
            let recent=report.sessions.indices.filter{report.sessions[$0].taskID==nil}.prefix(5)
            if recent.isEmpty {
                Text(report.enabled ? "近 7 天没有可读取的会话":"在「会话」开启本机协作，就能查看多 AI 的执行记录。").foregroundStyle(muted)
            }
            ForEach(recent,id:\.self){i in
                cell(report.sessions[i],false,repeated){selectedSession=report.sessions[i].identity;page = .sessions}
            }
        } else {ProgressView()}
    }
    private func trace(_ row:DeskReport.Session)->some View {
        VStack(alignment:.leading,spacing:Design.l){
            VStack(alignment:.leading,spacing:Design.s){
                Text(verbatim:row.session).font(Design.title).textSelection(.enabled)
                if !row.summary.isEmpty && !row.items.contains(where:{$0.detail==row.summary}) {
                    Text(verbatim:row.summary).foregroundStyle(row.errors>0 ? amber:muted).lineSpacing(Design.xs)
                        .fixedSize(horizontal:false,vertical:true).textSelection(.enabled)
                }
            }
            DeskTimeline(session:row)
        }.frame(maxWidth:.infinity,alignment:.leading)
    }
    private func cell(_ row:DeskReport.Session,_ selected:Bool,_ repeated:Set<String>,action:@escaping ()->Void)->some View {
        Button(action:action){
            HStack(alignment:.top,spacing:Design.m){
                if row.taskID != nil {Image(systemName:"arrow.triangle.branch").foregroundStyle(mint)}
                else {ProviderMark(id:row.client,size:Design.appBadge,colorLogo:true)}
                VStack(alignment:.leading,spacing:Design.xs){
                    Text(verbatim:row.session).font(Design.emphasis).lineLimit(2)
                    if repeated.contains(row.session),!row.summary.isEmpty,row.summary != row.session {
                        Text(verbatim:row.summary).font(Design.caption).foregroundStyle(muted).lineLimit(1)
                    }
                    HStack(spacing:Design.s) {
                        Text(row.byline).lineLimit(1)
                        if row.errors>0 {Text("失败 \(row.errors)").foregroundStyle(amber)}
                        else if row.handoffs>0 {Text("交接 \(row.handoffs)").foregroundStyle(mint)}
                        Spacer()
                        Text(row.timestamp).monospacedDigit().lineLimit(1)
                    }.font(Design.caption).foregroundStyle(muted)
                }
            }.multilineTextAlignment(.leading).padding(Design.m).contentShape(Rectangle())
             .background(selected ? mint.opacity(Design.track):Color.clear,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
        }.buttonStyle(InteractivePillButtonStyle()).accessibilityAddTraits(selected ? .isSelected:[])
    }
    private var sessions:some View {
        let repeated=report?.repeatedTitles ?? []
        let matches=report?.sessions.filter{$0.matches(query)} ?? []
        let current=matches.first{$0.identity==selectedSession} ?? matches.first
        return HStack(spacing:0){
            VStack(alignment:.leading,spacing:Design.m){
                HStack {
                    Text("会话").font(Design.title)
                    Spacer()
                    if let report {
                        Toggle("本机协作",isOn:Binding(get:{report.enabled},set:{scan($0 ? "on":"off")})).toggleStyle(ShareSwitchStyle()).disabled(loading)
                    }
                    Button {scan()} label:{Image(systemName:"arrow.clockwise")}.disabled(loading).accessibilityLabel("重新扫描")
                }
                DeskSearchField(hint:"搜索会话、AI 或摘要",query:$query,focused:$focused)
                if !problem.isEmpty {Text(problem).foregroundStyle(amber)}
                ScrollView {
                    LazyVStack(alignment:.leading,spacing:Design.xs){
                        ForEach(matches,id:\.identity){row in
                            cell(row,current?.identity==row.identity,repeated){selectedSession=row.identity}
                        }
                    }
                }
            }.padding(Design.l).frame(width:300).background(Design.raised)
            Divider()
            ScrollView {
                VStack(alignment:.leading,spacing:Design.l){
                    if let report,report.enabled {
                        if let current {trace(current).id(current.identity)}
                        else {Text(query.isEmpty ? "近 7 天没有可读取的会话":"没有匹配的会话").foregroundStyle(muted)}
                        hairline
                        DeskConnections(data:report)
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
                                    Text(verbatim:row.title).font(Design.emphasis).lineLimit(2).help(row.title)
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
                        if let noteText,noteText.id==note.id {Document(note:note,content:noteText)}
                        else {ProgressView()}
                    } else if notes==nil {ProgressView()}
                    else {Text(query.isEmpty ? "还没有已审核的笔记":"没有匹配的笔记").foregroundStyle(muted)}
                }.frame(maxWidth:.infinity,alignment:.leading).padding(Design.xl)
            }.id(selectedNote)
        }.onChange(of:query){_,_ in
            let filtered=filteredNotes
            guard !filtered.contains(where:{$0.id==selectedNote}) else{return}
            if let first=filtered.first {read(first)}
            else if notes != nil {selectedNote=nil;noteText=nil;libraryIssue=""}
        }
    }
}
