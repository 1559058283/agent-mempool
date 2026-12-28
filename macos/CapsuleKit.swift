import SwiftUI

enum LinkGroup:String,CaseIterable {
    case console="业务后台", logs="日志与监控", docs="需求与文档", code="代码与发布", data="数据查询", ai="AI 工具", other="其他"
    var symbol:String {
        switch self {
        case .console:return "square.grid.2x2"
        case .logs:return "waveform.path.ecg"
        case .docs:return "doc.text"
        case .code:return "arrow.triangle.branch"
        case .data:return "cylinder"
        case .ai:return "sparkles"
        case .other:return "link"
        }
    }
    static func classify(_ title:String,_ host:String)->Self {
        let words=(title+" "+host).lowercased()
        let tokens=Set(words.split{!$0.isLetter && !$0.isNumber}.map(String.init))
        func has(_ terms:String...)->Bool {
            terms.contains{term in term.first?.isASCII == true ? tokens.contains(term):words.contains(term)}
        }
        if has("grafana","elk","sentry","kibana","日志","监控","告警","大盘"){return .logs}
        if has("git","github","gitlab","jenkins","流水线","部署","发布","代码","paas"){return .code}
        if has("jira","cf","wiki","confluence","docs","notion","需求","文档","工单","说明","知识库","周报"){return .docs}
        if has("archery","sql","mongo","数据库","查库","数据查询","报表","数仓"){return .data}
        if has("管理","运营","后台","配置","控制台","官网","admin","console"){return .console}
        if has("ai","claude","openai","gemini","chatgpt","模型","智能体","助手"){return .ai}
        return .other
    }
    static func environment(_ title:String,_ host:String)->String {
        let parts=Set(host.lowercased().split{!$0.isLetter && !$0.isNumber}.map(String.init))
        if title.contains("测试") || !parts.isDisjoint(with:["test","testm","qa","sandbox"]){return "测试"}
        if title.contains("预发") || parts.contains("staging"){return "预发"}
        if title.contains("临时") || parts.contains("tmp"){return "临时"}
        if title.contains("正式") || title.contains("生产") || parts.contains("prod"){return "生产"}
        return ""
    }
    static func canShare(_ url:URL)->Bool {
        guard ["http","https"].contains(url.scheme?.lowercased()),url.host?.isEmpty == false,
              url.user==nil,url.password==nil else{return false}
        guard let parts=URLComponents(url:url,resolvingAgainstBaseURL:false),url.absoluteString.utf8.count<=2048,
              (parts.queryItems ?? []).allSatisfy({["id","pageId","projectId","applicationId","tenantId","filter"].contains($0.name)}),
              parts.fragment?.contains(where:{"?=&".contains($0)}) != true,
              let decoded=url.absoluteString.removingPercentEncoding else {return false}
        let text=decoded.lowercased()
        return !["oauth","invite/","reset/","api-key","redacted","token","password","secret","signature","api_key","apikey","authorization","sessionid","access_key","auth=","code="].contains(where:text.contains)
    }
}

enum PanelFinish:Int,CaseIterable {
    case solid,mist,clear
    var title:String { switch self {case .solid:return "实色";case .mist:return "柔雾";case .clear:return "轻透"} }
    func density(dark:Bool)->Double {
        switch self {case .solid:return 1;case .mist:return dark ? 0.48:0.454;case .clear:return dark ? 0.328:0.294}
    }
}
struct GlassOptions:View {
    @Binding var finish:PanelFinish
    @Environment(\.accessibilityReduceTransparency) var reduce
    @Environment(\.colorSchemeContrast) var contrast
    var body:some View {
        let opaque=reduce || contrast == .increased
        VStack(alignment:.leading,spacing:Design.s){
            Text("面板材质").font(Design.emphasis)
            StripChoices(labels:PanelFinish.allCases.map(\.title),selection:Binding(get:{finish.rawValue},set:{finish=PanelFinish(rawValue:$0) ?? .mist}))
            Text(opaque ? "系统辅助功能已开启，当前使用实色。":"仅调整展开页背景，用量与收起态保持原样。").foregroundStyle(muted).font(Design.caption)
        }
    }
}
struct PanelGlass:View {
    let finish:PanelFinish
    @Environment(\.accessibilityReduceTransparency) var reduce
    @Environment(\.colorSchemeContrast) var contrast
    @Environment(\.colorScheme) var scheme
    var body:some View {
        if finish == .solid || reduce || contrast == .increased {surface}
        else {
            BlackGlass(material:.underWindowBackground)
                .overlay(surface.opacity(finish.density(dark:scheme == .dark)))
                .overlay(LinearGradient(colors:[.white.opacity(Design.hover),.clear],startPoint:.topLeading,endPoint:.center))
        }
    }
}
struct StripChoices:View {
    let labels:[String]
    @Binding var selection:Int
    var body:some View {
        HStack(spacing:Design.xs){
            ForEach(labels.indices,id:\.self){i in
                Button{selection=i}label:{
                    Text(labels[i]).font(selection==i ? Design.emphasis:Design.body)
                        .foregroundStyle(selection==i ? mint:textColor)
                        .frame(maxWidth:.infinity,minHeight:28)
                        .background(selection==i ? mint.opacity(Design.badgeFill):Color.clear,in:RoundedRectangle(cornerRadius:Design.sm,style:.continuous))
                        .contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityAddTraits(selection==i ? .isSelected:[])
            }
        }.padding(Design.xs).background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
    }
}
private struct SheetStyle:EnvironmentKey { static let defaultValue=false }
extension EnvironmentValues {
    var sheetCards:Bool {
        get{self[SheetStyle.self]}
        set{self[SheetStyle.self]=newValue}
    }
}
struct SheetCard:ViewModifier {
    @Environment(\.sheetCards) var styled
    @Environment(\.colorScheme) var scheme
    @Environment(\.accessibilityReduceTransparency) var reduce
    @Environment(\.colorSchemeContrast) var contrast
    func body(content:Content)->some View {
        let shape=RoundedRectangle(cornerRadius:Design.lg,style:.continuous)
        let alpha:Double=scheme == .dark ? 0.083:0.70
        let fill=reduce || contrast == .increased ? adaptive(0x242526,0xffffff):Color.white.opacity(alpha)
        if styled {content.background(fill,in:shape).clipShape(shape)}
        else {content.background(ink,in:shape).clipShape(shape).overlay {shape.strokeBorder(rule,lineWidth:Design.hair).allowsHitTesting(false)}}
    }
}
