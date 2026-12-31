import SwiftUI

struct NodeTarget: Identifiable {
    var id="default",title="新任务默认设置"
}
struct NodeSettings: Codable {
    var available:[String]? = nil
    var assignment:[String:String]? = nil
    var suggested:[String:String]? = nil
    var review:String,fixes:Int,onFailure:String,revision:String
    var skills:[String],jira:String?,gitlab:String?,paas:String?
    var suggestLocal:Bool {assignment==nil && suggested != nil && (available?.count ?? 0)<3}
    var route:[String:String]? {
        get {suggestLocal ? suggested:assignment}
        set {assignment=newValue}
    }
    var needsTools:Bool {assignment==nil && suggested==nil && (available?.count ?? 0)<2}
}

struct DeskTabs:View {
    let titles:[String]
    let selected:Int
    let select:(Int)->Void
    var body:some View {
        HStack(spacing:Design.xs) {
            ForEach(titles.indices,id:\.self) { index in
                let active=selected==index
                Button {if !active {select(index)}} label:{
                    Text(titles[index]).font(Design.emphasis).foregroundStyle(active ? mint:muted)
                        .frame(maxWidth:.infinity,minHeight:32)
                        .background(active ? surface:Color.clear,in:RoundedRectangle(cornerRadius:Design.sm,style:.continuous))
                        .contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityAddTraits(active ? .isSelected:[])
            }
        }.padding(Design.xs).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
    }
}

struct TeamNodes:View {
    let target:NodeTarget
    let refresh:()->Void
    @State var config:NodeSettings?
    @State var plugins=false
    @State var people=false
    @State var editing:Service?
    @State private var choosing:String?
    @State private var query=""
    @FocusState private var focusSearch:Bool
    @State private var busy=false
    @State private var warning=""
    @State private var templateMessage=""
    @Environment(\.dismiss) private var dismiss
    private var global:Bool {target.id=="default"}
    private var routeHint:String {
        guard global,!people,templateMessage.isEmpty,let config else{return templateMessage}
        if config.suggestLocal {return "按本机可用 AI 推荐"}
        return config.needsTools ? "预设分工 · 还需配置 AI":""
    }
    private func sync(_ save:Bool,rescan:Bool=false){
        guard !busy else{return}
        busy=true;warning="";templateMessage=""
        var input:String?
        if save,var value=config {
            if global && !plugins {value.assignment=value.route}
            value.skills=[]
            input=(try? JSONEncoder().encode(value)).flatMap{String(data:$0,encoding:.utf8)}
        }
        Mem.run(["team-nodes",save ? "save":"get",target.id],input:input){result in
            busy=false
            guard let data=try? result.get(),let value=try? JSONDecoder().decode(NodeSettings.self,from:data) else {
                warning=global ? "本机配置已变化，重新载入后再试。":"请检查自定义分工、任务进度或复核锁定状态。"
                return
            }
            if save {refresh();dismiss()}
            else if rescan,config != nil {
                config?.available=value.available;config?.suggested=value.suggested;config?.skills=value.skills
                templateMessage="已重新扫描"
            } else {config=value}
        }
    }
    enum Service:String,CaseIterable {
        case jira="Jira",gitlab="GitLab",paas="PaaS"
        var key:WritableKeyPath<NodeSettings,String?> {
            switch self {case .jira:return \.jira;case .gitlab:return \.gitlab;case .paas:return \.paas}
        }
        var icon:String {
            switch self {case .jira:return "ticket";case .gitlab:return "arrow.triangle.branch";case .paas:return "shippingbox"}
        }
        var purpose:String {
            switch self {case .jira:return "方案确认后建单";case .gitlab:return "复核后提交与合并";case .paas:return "合并后发测"}
        }
    }
    private func binding<T>(_ value:NodeSettings,_ key:WritableKeyPath<NodeSettings,T>)->Binding<T>{
        Binding(get:{config?[keyPath:key] ?? value[keyPath:key]},set:{config?[keyPath:key]=$0;templateMessage=""})
    }
    private func services(_ value:NodeSettings)->some View {
        VStack(alignment:.leading,spacing:Design.s){
            Text("按需连接本机 Skill").font(Design.emphasis)
            ForEach(Service.allCases,id:\.self){service in
                let name=value[keyPath:service.key] ?? ""
                let missing = !name.isEmpty && !value.skills.contains(name)
                Button {query="";editing=service} label:{
                    HStack(spacing:Design.m){
                        Image(systemName:service.icon).font(Design.symbol)
                            .foregroundStyle(mint).frame(width:36,height:36)
                            .background(mint.opacity(Design.hover),in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
                        VStack(alignment:.leading,spacing:Design.xs){
                            Text(service.rawValue).font(Design.emphasis)
                            Text(service.purpose).foregroundStyle(muted)
                        }.fixedSize()
                        Spacer(minLength:0)
                        VStack(alignment:.trailing,spacing:Design.xs){
                            Text(name.isEmpty ? "未绑定":name).lineLimit(1).truncationMode(.middle)
                                .foregroundStyle(name.isEmpty ? muted:mint)
                            if missing {Text("本机未找到").font(Design.caption).foregroundStyle(amber)}
                        }
                        Image(systemName:"chevron.right").font(Design.caption).foregroundStyle(muted)
                    }.padding(Design.m).contentShape(Rectangle())
                }.buttonStyle(InteractivePillButtonStyle()).help(name.isEmpty ? "选择 Skill":name)
                 .background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
            }
            Label("凭据由各个 Skill 管理。复制模板时会排除插件绑定。",systemImage:"lock")
                .foregroundStyle(muted).font(Design.body).padding(.top,Design.s).fixedSize(horizontal:false,vertical:true)
        }
    }
    private func skillPicker(_ service:Service,_ value:NodeSettings)->some View {
        let needle=query.trimmingCharacters(in:.whitespacesAndNewlines)
        let matches=value.skills.filter{needle.isEmpty || $0.localizedCaseInsensitiveContains(needle)}
        let current=value[keyPath:service.key] ?? ""
        return VStack(alignment:.leading,spacing:Design.m){
            Button {editing=nil} label:{Label("交付插件",systemImage:"chevron.left").foregroundStyle(mint)}
                .keyboardShortcut(.cancelAction)
            Text("为 "+service.rawValue+" 选择 Skill").font(Design.title)
            DeskSearchField(hint:"搜索本机 Skill",query:$query,focused:$focusSearch)
            ScrollView {
                LazyVStack(alignment:.leading,spacing:Design.xs){
                    ForEach([""]+matches,id:\.self){name in
                        Button {
                            config?[keyPath:service.key]=name;templateMessage=""
                            editing=nil
                        } label:{
                            HStack(spacing:Design.s){
                                Image(systemName:name.isEmpty ? "minus.circle":"puzzlepiece.extension").foregroundStyle(muted)
                                Text(verbatim:name.isEmpty ? "不启用":name).multilineTextAlignment(.leading)
                                    .fixedSize(horizontal:false,vertical:true)
                                Spacer()
                                if name==current {Image(systemName:"checkmark").foregroundStyle(mint)}
                            }.padding(Design.s).contentShape(Rectangle())
                        }.buttonStyle(InteractivePillButtonStyle()).accessibilityAddTraits(name==current ? .isSelected:[])
                    }
                    if matches.isEmpty {
                        Text(value.skills.isEmpty ? "未检测到 Skill。安装后重新打开此页。":"找不到匹配项，请换个关键词。")
                            .foregroundStyle(muted).padding(Design.s)
                    }
                }
            }
        }.onAppear{focusSearch=true}
    }
    private func templates(_ value:NodeSettings)->some View{
        Menu {
            Button("复制模板"){
                let item:[String:Any]=["review":value.review,"fixes":value.fixes,"onFailure":value.onFailure]
                if let data=try? JSONSerialization.data(withJSONObject:item){
                    NSPasteboard.general.clearContents()
                    templateMessage=NSPasteboard.general.setString(String(decoding:data,as:UTF8.self),forType:.string) ? "已复制模板":"复制失败"
                }
            }
            Button("粘贴模板"){
                guard let raw=NSPasteboard.general.string(forType:.string),raw.utf8.count<1024,
                    let obj=try? JSONSerialization.jsonObject(with:Data(raw.utf8)) as? [String:Any],
                    let order=obj["review"] as? String,["claude","antigravity"].contains(order),
                    let fixes=obj["fixes"] as? Int,(0...3).contains(fixes),
                    let mode=obj["onFailure"] as? String,mode=="pause" || (mode=="repair" && fixes>0) else{templateMessage="无法识别模板";return}
                config?.review=order;config?.fixes=fixes;config?.onFailure=mode;templateMessage="已粘贴，保存后生效"
            }
        } label:{Label("模板",systemImage:"doc.on.doc")}.menuStyle(.borderlessButton).fixedSize()
    }
    private func issue(_ cfg:NodeSettings)->String? {
        guard global else{return nil}
        if let missing=Service.allCases.first(where:{let key=cfg[keyPath:$0.key] ?? ""; return !key.isEmpty && !cfg.skills.contains(key)}) {
            return "请在交付插件中重新选择 "+missing.rawValue
        }
        guard let team=cfg.assignment else{return nil}
        if team.values.contains(where:{!(cfg.available ?? []).contains($0)}) {return "有 AI 未找到，请重新分配"}
        if team["develop"]=="agy" {return "AGY 只支持只读步骤"}
        if team["develop"]==team["review"] || team["develop"]==team["verify"] {return "请让其他 AI 审查和复核"}
        return nil
    }
    private enum Role:String,CaseIterable {
        case design, develop, review, verify
        var title:String {
            switch self {case .design:return "方案设计";case .develop:return "开发与测试";case .review:return "代码审查";case .verify:return "最终复核"}
        }
        var icon:String {
            switch self {case .design:return "doc.text";case .develop:return "chevron.left.forwardslash.chevron.right";case .review:return "text.magnifyingglass";case .verify:return "checkmark.seal"}
        }
        func problem(_ id:String,_ team:[String:String],_ available:[String])->String? {
            if self == .develop && id == "agy" {return "仅支持只读"}
            if !available.contains(id) {return "未检测到"}
            if (self == .review || self == .verify) && team["develop"] == id {return "正在负责开发"}
            return nil
        }
    }
    private func chooser(_ role:Role,_ team:[String:String],_ available:[String])->some View {
        VStack(alignment:.leading,spacing:Design.xs){
            Text(role.title).font(Design.emphasis).foregroundStyle(muted).padding(Design.s)
            ForEach(["codex","claude","agy"],id:\.self){id in
                let reason=role.problem(id,team,available)
                let current=team[role.rawValue]==id
                Button {
                    var draft=team
                    draft[role.rawValue]=id
                    config?.assignment=draft
                    choosing=nil;templateMessage=""
                } label:{
                    HStack(spacing:Design.s) {
                        ProviderMark(id:id=="agy" ? "antigravity":id,size:Design.icon,colorLogo:true)
                        Text(RouteSettings.name(id)).font(current ? Design.emphasis:Design.body)
                        Spacer()
                        if let reason {Text(reason).font(Design.caption).foregroundStyle(amber)}
                        else if current {Image(systemName:"checkmark").foregroundStyle(mint)}
                    }.frame(minHeight:36).padding(.horizontal,Design.s)
                     .background(current ? mint.opacity(Design.hover):Color.clear,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
                     .contentShape(Rectangle())
                }.buttonStyle(InteractivePillButtonStyle()).disabled(reason != nil)
                 .accessibilityAddTraits(current ? .isSelected:[])
            }
        }.padding(Design.s).frame(width:260).foregroundStyle(textColor).background(surface)
    }
    private func step(_ role:Role,_ team:[String:String],_ available:[String])->some View {
        let id=team[role.rawValue] ?? ""
        let problem=role.problem(id,team,available)
        return Button {choosing=role.rawValue} label:{
            HStack(spacing:Design.m){
                Image(systemName:role.icon).font(Design.symbol).foregroundStyle(muted).frame(width:Design.appMenu)
                Text(role.title).font(Design.emphasis).fixedSize()
                Spacer(minLength:0)
                if let problem {Text(problem).foregroundStyle(amber).font(Design.body)}
                HStack(spacing:Design.s){
                    ProviderMark(id:id=="agy" ? "antigravity":id,size:Design.icon,colorLogo:true)
                    Text(RouteSettings.name(id)).lineLimit(1)
                    Spacer(minLength:0)
                    Image(systemName:"chevron.up.chevron.down").font(Design.caption).foregroundStyle(muted)
                }.padding(.horizontal,Design.m).frame(width:166,height:34)
                 .background(surface,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
            }.padding(.horizontal,Design.m).frame(minHeight:50).contentShape(Rectangle())
        }.buttonStyle(InteractivePillButtonStyle())
         .accessibilityLabel(role.title+"，"+RouteSettings.name(id)+(problem.map{"，"+$0} ?? ""))
         .accessibilityHint("选择此步骤的负责人")
         .popover(isPresented:Binding(get:{choosing==role.rawValue},set:{if !$0 {choosing=nil}}),arrowEdge:.trailing) {chooser(role,team,available)}
    }
    private func assignmentPage(_ cfg:NodeSettings)->some View {
        let available=cfg.available ?? []
        let team=cfg.route ?? ["design":"agy","develop":"codex","review":cfg.review=="claude" ? "claude":"agy","verify":cfg.review=="claude" ? "agy":"claude"]
        let recommended=cfg.suggested != nil && team==cfg.suggested
        return VStack(alignment:.leading,spacing:Design.m){
            HStack {
                Text(available.isEmpty ? "未找到可用的命令行工具":"已找到 \(available.count) 个命令行工具").font(Design.emphasis)
                Spacer()
                Button {sync(false,rescan:true)} label:{Label("重新扫描",systemImage:"arrow.clockwise").padding(.horizontal,Design.s).frame(minHeight:28).foregroundStyle(mint)}.buttonStyle(InteractivePillButtonStyle())
            }
            if cfg.needsTools {
                VStack(alignment:.leading,spacing:Design.m){
                    Label("协作需要两位 AI",systemImage:"person.2").font(Design.title)
                    Text("安装并登录至少两个命令行工具，再点重新扫描。未配置前，仍可使用本机记忆和待办。").foregroundStyle(muted).lineSpacing(Design.xs)
                    ForEach(["codex","claude","agy"],id:\.self){id in
                        HStack(spacing:Design.m) {
                            ProviderMark(id:id=="agy" ? "antigravity":id,size:Design.icon,colorLogo:true)
                            Text(RouteSettings.name(id)).font(Design.emphasis)
                            Spacer()
                            Text(available.contains(id) ? "已检测到":"未检测到").foregroundStyle(available.contains(id) ? mint:muted)
                        }.frame(minHeight:32)
                    }
                }.padding(Design.l).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.lg,style:.continuous))
            } else {
                VStack(spacing:0){
                    ForEach(Role.allCases,id:\.rawValue){role in
                        step(role,team,available)
                        if role != .verify {hairline.padding(.leading,Design.xl+Design.xl).padding(.trailing,Design.m)}
                    }
                }.padding(Design.xs).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.lg,style:.continuous))
                HStack {
                    if let suggestion=cfg.suggested,!cfg.suggestLocal {
                        Button {config?.assignment=suggestion;templateMessage="已选推荐分工，保存后生效"} label:{
                            Label(recommended && cfg.assignment != nil ? "已选推荐分工":"使用推荐分工",systemImage:recommended && cfg.assignment != nil ? "checkmark.circle.fill":"wand.and.stars")
                                .foregroundStyle(mint).frame(minHeight:28)
                        }
                    }
                    if cfg.suggestLocal {
                        Label("本机推荐 · 保存后生效",systemImage:"wand.and.stars").foregroundStyle(mint).frame(minHeight:28)
                    }
                    Spacer()
                    if cfg.assignment != nil || cfg.review != "claude" {
                    Button("恢复默认"){config?.assignment=nil;config?.review="claude";templateMessage="已还原，保存后生效"}.foregroundStyle(muted)
                    }
                }
                Text(cfg.suggestLocal ? "审查和复核由同一位 AI 分两次完成，开发者不自审。":"仅检测命令行，需自行登录。新会话可临时指定分工。")
                    .foregroundStyle(muted).fixedSize(horizontal:false,vertical:true).lineSpacing(Design.xs)
            }
        }
    }
    var body:some View {
        VStack(alignment:.leading,spacing:Design.l){
            if let editing,let config {
                skillPicker(editing,config)
            } else {
                HStack(spacing:Design.m){
                    Text("协作节点").font(Design.title).fixedSize()
                    Text(verbatim:target.title).lineLimit(global ? 1:2).foregroundStyle(muted).help(target.title)
                    Spacer(minLength:0)
                    if let config,!plugins,!people,config.route==nil {templates(config)}
                }
                if global {
                    DeskTabs(titles:["AI 分工","执行路线","交付插件"],selected:people ? 0:plugins ? 2:1) {
                        people=$0==0;plugins=$0==2;templateMessage=""
                    }
                }
                if let config {
                    if people {assignmentPage(config)}
                    else if plugins {services(config)}
                    else {RouteSettings(review:binding(config,\.review),fixes:binding(config,\.fixes),onFailure:binding(config,\.onFailure),assignment:binding(config,\.route),includePlan:global)}
                } else if busy {ProgressView("读取中…").controlSize(.small)}
                if !warning.isEmpty {
                    HStack {Text(warning).foregroundStyle(amber);Button("重新载入"){sync(false)}.foregroundStyle(mint)}
                }
                Spacer(minLength:0)
                hairline
                HStack(spacing:Design.m) {
                    if busy {ProgressView().controlSize(.small)}
                    Text(config.flatMap(issue) ?? (plugins ? "仅在本机生效":routeHint)).foregroundStyle(config.flatMap(issue)==nil ? muted:amber)
                    Spacer()
                    Button {dismiss()} label:{Text("取消").padding(.horizontal,Design.m).frame(minHeight:32)}.keyboardShortcut(.cancelAction).buttonStyle(InteractivePillButtonStyle())
                    Button(!global ? "应用到此任务":!plugins && config?.suggestLocal==true ? "采用推荐并保存":!plugins && config?.needsTools==true ? "仅保存偏好":"保存设置"){sync(true)}
                        .buttonStyle(InteractivePillButtonStyle(prominent:true)).disabled(config==nil || config.flatMap(issue) != nil).keyboardShortcut("s",modifiers:.command)
                }
            }
        }.buttonStyle(.plain).font(Design.body).tint(mint).foregroundStyle(hudContrast)
         .padding(Design.xl).frame(width:488).frame(minHeight:global ? 520:460).background(surface)
         .disabled(busy).interactiveDismissDisabled(busy).onAppear{if config==nil{sync(false)}}
    }
}
