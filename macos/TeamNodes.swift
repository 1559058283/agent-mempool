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
}

struct TeamNodes:View {
    let target:NodeTarget
    let refresh:()->Void
    @State var config:NodeSettings?
    @State var plugins=false
    @State var people=false
    @State var editing:Service?
    @State private var query=""
    @FocusState private var focusSearch:Bool
    @State private var busy=false
    @State private var warning=""
    @State private var templateMessage=""
    @Environment(\.dismiss) private var dismiss
    private var global:Bool {target.id=="default"}
    private func sync(_ save:Bool,rescan:Bool=false){
        guard !busy else{return}
        busy=true;warning=""
        var input:String?
        if save,var value=config {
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
                config?.available=value.available;config?.suggested=value.suggested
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
    private func tab(_ title:String,_ value:Bool)->some View {
        let selected = !people && plugins==value
        return Button {people=false;plugins=value} label:{
            Text(title).font(Design.emphasis).foregroundStyle(selected ? mint:muted).frame(height:32)
                .overlay(alignment:.bottom){if selected {Capsule().fill(mint).frame(height:2)}}
                .contentShape(Rectangle())
        }.accessibilityAddTraits(selected ? .isSelected:[])
    }
    private func binding<T>(_ value:NodeSettings,_ key:WritableKeyPath<NodeSettings,T>)->Binding<T>{
        Binding(get:{config?[keyPath:key] ?? value[keyPath:key]},set:{config?[keyPath:key]=$0;templateMessage=""})
    }
    private func services(_ value:NodeSettings)->some View {
        VStack(alignment:.leading,spacing:Design.s){
            Text("为每个环节选择本机 Skill").font(Design.emphasis)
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
            Label("插件可选，凭据由各自的 Skill 管理。复制模板不会带上绑定。",systemImage:"lock")
                .foregroundStyle(muted).font(Design.caption).padding(.top,Design.s).fixedSize(horizontal:false,vertical:true)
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
                            config?[keyPath:service.key]=name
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
        guard let team=cfg.assignment,global else{return nil}
        if team.values.contains(where:{!(cfg.available ?? []).contains($0)}) {return "有 AI 未找到，请重新分配"}
        if team["develop"]==team["review"] || team["develop"]==team["verify"] {return "开发与审查、复核需分开"}
        return nil
    }
    private func assignmentPage(_ cfg:NodeSettings)->some View {
        let available=cfg.available ?? []
        let team=cfg.assignment ?? ["design":"agy","develop":"codex","review":cfg.review=="claude" ? "claude":"agy","verify":cfg.review=="claude" ? "agy":"claude"]
        return VStack(alignment:.leading,spacing:Design.m){
            HStack {
                Text("找到 \(available.count) 个命令行工具").font(Design.emphasis)
                Spacer()
                Button {sync(false,rescan:true)} label:{Label("重新扫描",systemImage:"arrow.clockwise")}.foregroundStyle(mint)
            }
            VStack(spacing:Design.s){
                ForEach(["design","develop","review","verify"],id:\.self){role in
                    HStack(spacing:Design.xs){
                        Text(["design":"方案","develop":"开发","review":"审查","verify":"复核"][role] ?? "").font(Design.emphasis).frame(width:44,alignment:.leading)
                        ForEach(["codex","claude","agy"],id:\.self){key in
                            let supported=key != "agy" || role != "develop"
                            let enabled=available.contains(key) && supported
                            let active=team[role]==key
                            Button {
                                var route=team
                                route[role]=key
                                config?.assignment=route
                            } label:{
                                HStack(spacing:Design.xs){
                                    ProviderMark(id:key=="agy" ? "antigravity":key,size:Design.l,colorLogo:true)
                                    Text(key=="codex" ? "Codex":key=="claude" ? "Claude":"AGY").font(active ? Design.emphasis:Design.body)
                                    if active {Image(systemName:enabled ? "checkmark":"exclamationmark.circle").font(Design.caption)}
                                }.frame(maxWidth:.infinity,minHeight:40).contentShape(Rectangle())
                                 .foregroundStyle(!enabled && active ? amber:active ? mint:enabled ? textColor:muted)
                                 .background(active ? mint.opacity(Design.track):Color.clear,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
                            }.buttonStyle(InteractivePillButtonStyle()).disabled(!enabled)
                             .accessibilityAddTraits(active ? .isSelected:[])
                             .help(!supported ? "AGY 接口仅用于方案与只读审查":enabled ? "分配给此 AI":"找不到对应命令行工具")
                        }
                    }
                }
            }.padding(Design.m).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.lg,style:.continuous))
            HStack {
                if let suggestion=cfg.suggested {
                    Button("使用推荐分工"){config?.assignment=suggestion}.foregroundStyle(mint)
                }
                Spacer()
                Button("恢复默认"){config?.assignment=nil;config?.review="claude"}.foregroundStyle(muted)
            }
            Text(cfg.suggested==nil ? "自动协作至少需要两个可执行工具。安装并登录后重新扫描。":"仅检查命令行入口，首次使用前请各自登录。只影响新会话，聊天中指定的分工优先。")
                .foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
        }
    }
    var body:some View {
        VStack(alignment:.leading,spacing:Design.l){
            if let editing,let config {
                skillPicker(editing,config)
            } else {
                HStack(spacing:Design.m){
                    Text("协作节点").font(Design.numeric).fixedSize()
                    Text(verbatim:target.title).lineLimit(1).foregroundStyle(muted).help(target.title)
                    Spacer(minLength:0)
                    if let config,!plugins,!people,config.assignment==nil {templates(config)}
                }
                if global {
                    HStack(spacing:Design.xl) {
                        tab("执行路线",false)
                        Button {people=true;plugins=false} label:{
                            Text("AI 分工").font(Design.emphasis).foregroundStyle(people ? mint:muted).frame(height:32)
                                .overlay(alignment:.bottom){if people{Capsule().fill(mint).frame(height:2)}}
                        }.accessibilityAddTraits(people ? .isSelected:[])
                        tab("交付插件",true)
                    }.frame(maxWidth:.infinity,alignment:.leading).overlay(alignment:.bottom){hairline}
                }
                if let config {
                    if people {assignmentPage(config)}
                    else if plugins {services(config)}
                    else {RouteSettings(review:binding(config,\.review),fixes:binding(config,\.fixes),onFailure:binding(config,\.onFailure),assignment:binding(config,\.assignment))}
                } else if busy {ProgressView("读取中…").controlSize(.small)}
                if !warning.isEmpty {
                    HStack {Text(warning).foregroundStyle(amber);Button("重新载入"){sync(false)}.foregroundStyle(mint)}
                }
                Spacer(minLength:0)
                hairline
                HStack(spacing:Design.m) {
                    if busy {ProgressView().controlSize(.small)}
                    Text(config.flatMap(issue) ?? (plugins ? "仅在本机生效":templateMessage)).foregroundStyle(config.flatMap(issue)==nil ? muted:amber)
                    Spacer()
                    Button("取消"){dismiss()}.keyboardShortcut(.cancelAction)
                        .padding(.horizontal,Design.m).frame(minHeight:32)
                    Button(global ? "保存设置":"应用到此任务"){sync(true)}
                        .buttonStyle(InteractivePillButtonStyle(prominent:true)).disabled(config==nil || config.flatMap(issue) != nil)
                }
            }
        }.buttonStyle(.plain).font(Design.body).tint(mint).foregroundStyle(hudContrast)
         .padding(Design.xl).frame(width:488).frame(minHeight:global ? 520:460).background(surface)
         .disabled(busy).interactiveDismissDisabled(busy).onAppear{if config==nil{sync(false)}}
    }
}
