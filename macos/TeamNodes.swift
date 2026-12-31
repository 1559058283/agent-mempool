import SwiftUI

struct NodeTarget: Identifiable {
    var id="default",title="本机默认 · 仅用于新协作任务"
}
struct NodeSettings: Codable {
    var review:String,fixes:Int,onFailure:String,revision:String
    var skills:[String],jira:String?,gitlab:String?,paas:String?
}

struct TeamNodes:View {
    let target:NodeTarget
    let refresh:()->Void
    @State var config:NodeSettings?
    @State var plugins=false
    @State private var busy=false
    @State private var warning=""
    @State private var copied=false
    @Environment(\.dismiss) private var dismiss
    private var global:Bool {target.id=="default"}
    private func sync(_ save:Bool){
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
            if save {refresh();dismiss()} else {config=value}
        }
    }
    private func actor(_ id:String,_ label:String)->some View {
        VStack(spacing:Design.s){
            ProviderMark(id:id,size:Design.appBadge,colorLogo:true)
            Text(id=="codex" ? "Codex":id=="claude" ? "Claude":"AGY").font(Design.emphasis)
            Text(label).foregroundStyle(muted)
        }.frame(maxWidth:.infinity)
    }
    private func change(_ delta:Int){
        guard var value=config else{return}
        value.fixes+=delta
        if value.fixes==0 {value.onFailure="pause"}
        config=value
    }
    @ViewBuilder private func route(_ value:NodeSettings)->some View {
        VStack(spacing:Design.l){
            HStack(spacing:Design.s){
                actor("codex","开发与测试")
                Image(systemName:"arrow.right").foregroundStyle(muted)
                actor(value.review,"独立审查")
                Button {withAnimation(Design.transition){config?.review=value.review=="claude" ? "antigravity":"claude"}} label:{
                    Image(systemName:"arrow.left.arrow.right").foregroundStyle(mint).frame(width:32,height:32)
                        .background(mint.opacity(Design.hover),in:Circle())
                }.help("交换审查与复核顺序").accessibilityLabel("交换审查与复核顺序")
                actor(value.review=="claude" ? "antigravity":"claude","最终复核")
            }
            Label(value.fixes==0 ? "遇到问题暂停，等待你确认":"退回 Codex 修复后，重新测试并走完两次审查",systemImage:"arrow.uturn.backward")
                .font(Design.caption).foregroundStyle(mint)
        }.padding(Design.l).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.lg,style:.continuous))
        HStack {
            Text("最多自动返修").font(Design.emphasis)
            Spacer()
            HStack(spacing:Design.s){
                Button {change(-1)} label:{Image(systemName:"minus").frame(width:28,height:28)}.disabled(value.fixes==0).accessibilityLabel("减少一次")
                Text("\(value.fixes) 次").font(Design.emphasis).frame(minWidth:36)
                Button {change(1)} label:{Image(systemName:"plus").frame(width:28,height:28)}.disabled(value.fixes==3).accessibilityLabel("增加一次")
            }.background(Design.raised,in:Capsule())
        }
        HStack {
            Text("发测后确认代码有误时自动返修").font(Design.emphasis)
            Spacer()
            Toggle("发测后自动返修",isOn:Binding(get:{value.onFailure=="repair"},set:{config?.onFailure=$0 ? "repair":"pause"}))
                .labelsHidden().toggleStyle(.switch).disabled(value.fixes==0)
        }
        Text("返修消耗额度并修改本地代码。环境异常暂停，提交与发测分别确认。")
            .foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
    }
    private func service(_ name:String,_ action:String,_ icon:String,_ key:WritableKeyPath<NodeSettings,String?>)->some View {
        HStack(spacing:Design.m){
            Image(systemName:icon).font(Design.symbol).frame(width:32,height:32)
                .foregroundStyle(mint).background(mint.opacity(Design.hover),in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
            VStack(alignment:.leading,spacing:Design.xs){Text(name).font(Design.emphasis);Text(action).foregroundStyle(muted)}
            Spacer()
            Menu {
                Button("不启用"){config?[keyPath:key]=""}
                ForEach(config?.skills ?? [],id:\.self){id in Button(id){config?[keyPath:key]=id}}
            } label:{
                let id=config?[keyPath:key] ?? ""
                Text(id.isEmpty ? "不启用":id).lineLimit(1).truncationMode(.middle)
            }.menuStyle(.borderlessButton).padding(Design.s).frame(width:174).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous)).accessibilityLabel(name+" 本机 Skill")
        }
    }
    private func templates(_ value:NodeSettings)->some View{
        Menu {
            Button("复制模板"){
                let item:[String:Any]=["review":value.review,"fixes":value.fixes,"onFailure":value.onFailure]
                if let data=try? JSONSerialization.data(withJSONObject:item){
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(String(decoding:data,as:UTF8.self),forType:.string)
                    copied=true
                }
            }
            Button("粘贴模板"){
                guard let raw=NSPasteboard.general.string(forType:.string),raw.utf8.count<1024,
                    let obj=try? JSONSerialization.jsonObject(with:Data(raw.utf8)) as? [String:Any],
                    let order=obj["review"] as? String,["claude","antigravity"].contains(order),
                    let fixes=obj["fixes"] as? Int,(0...3).contains(fixes),
                    let mode=obj["onFailure"] as? String,mode=="pause" || (mode=="repair" && fixes>0) else{warning="无法识别此节点模板";return}
                config?.review=order;config?.fixes=fixes;config?.onFailure=mode;warning="";copied=false
            }
        } label:{Label(copied ? "已复制":"模板",systemImage:"doc.on.doc")}.menuStyle(.borderlessButton).fixedSize()
    }
    var body:some View {
        VStack(alignment:.leading,spacing:Design.l){
            HStack {
                VStack(alignment:.leading,spacing:Design.xs){
                    Text("协作节点").font(Design.numeric)
                    Text(verbatim:target.title).lineLimit(1).foregroundStyle(muted).help(target.title)
                }
                Spacer()
                if let config,!plugins {templates(config)}
            }
            if global {
                Picker("配置内容",selection:$plugins){
                    Text("执行路线").tag(false)
                    Text("交付插件").tag(true)
                }.labelsHidden().pickerStyle(.segmented)
            }
            if let config {
                if plugins {
                    service("Jira","方案确认后建单","ticket",\.jira)
                    service("GitLab","复核后提交与合并","arrow.triangle.branch",\.gitlab)
                    service("PaaS","合并后发测","shippingbox",\.paas)
                    Label("仅本机生效",systemImage:"lock").font(Design.emphasis).foregroundStyle(mint)
                    Text("按需绑定已安装的 Skill，登录和凭据由它在本机管理。模板只包含执行路线。").foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
                } else {route(config)}
            } else if busy {ProgressView()}
            if !warning.isEmpty {
                HStack {Text(warning).foregroundStyle(amber);Button("重新载入"){sync(false)}.foregroundStyle(mint)}
            }
            Spacer(minLength:0)
            HStack {
                Button("取消"){dismiss()}.keyboardShortcut(.cancelAction)
                Spacer()
                Button(global ? "保存默认配置":"应用到此任务"){sync(true)}
                    .buttonStyle(InteractivePillButtonStyle(prominent:true)).disabled(config==nil)
            }
        }.buttonStyle(.plain).font(Design.body).tint(mint).foregroundStyle(hudContrast)
         .padding(Design.xl).frame(width:486).frame(minHeight:global ? 464:410).background(surface)
         .disabled(busy).interactiveDismissDisabled(busy).onAppear{if config==nil{sync(false)}}
    }
}
