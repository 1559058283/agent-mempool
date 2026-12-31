import SwiftUI

// Both editions edit a draft. Only the parent saves it against its original revision.
struct RouteSettings: View {
    @Binding var review:String
    @Binding var fixes:Int
    @Binding var onFailure:String
    @Binding var assignment:[String:String]?
    var watching:Bool? = nil
    var includePlan = false
    @Environment(\.accessibilityReduceMotion) private var reduced
    private var canRepair:Bool { fixes>0 }
    private var first:Bool { review=="claude" }
    private var lead:String { assignment?["develop"] ?? "codex" }
    private var reviewer:String { assignment?["review"] ?? (first ? "claude":"agy") }
    private var verifier:String { assignment?["verify"] ?? (first ? "agy":"claude") }
    static func name(_ id:String)->String {
        switch id {case "agy":return "AGY";case "claude":return "Claude Code";case "codex":return "Codex";default:return id}
    }
    private var afterTest:String {
        if !canRepair {return "增加返修次数后可开启"}
        if onFailure != "repair" {return "遇到问题先暂停，等你确认"}
        if watching==false {return "还需在测试阶段开启负责人自动分析"}
        return "只修复代码问题，环境异常时暂停"
    }
    private func stage(_ id:String,_ role:String)->some View {
        VStack(spacing:Design.s){
            ProviderMark(id:id=="agy" ? "antigravity":id,size:Design.appBadge,colorLogo:true)
                .frame(width:40,height:40).background(surface,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
                .overlay(RoundedRectangle(cornerRadius:Design.md,style:.continuous).strokeBorder(rule,lineWidth:Design.hair))
            Text(Self.name(id)).font(Design.emphasis).lineLimit(1)
            Text(role).font(Design.body).foregroundStyle(muted)
        }.frame(maxWidth:.infinity).accessibilityElement(children:.ignore)
         .accessibilityLabel(role+"，"+Self.name(id))
    }
    private var diagram:some View {
        let count:CGFloat = includePlan ? 4:3
        return VStack(spacing:Design.m) {
            HStack(alignment:.top,spacing:0) {
                if includePlan {stage(assignment?["design"] ?? "agy","方案")}
                stage(lead,"开发与测试")
                stage(reviewer,"审查")
                stage(verifier,"复核")
            }.background(alignment:.top){
                Canvas {ctx,size in
                    let step=size.width/count, mid=size.height/2
                    for index in 1..<Int(count) {
                        let x=step*CGFloat(index), half=step/2-Design.appBadge
                        var p=Path()
                        p.move(to:.init(x:x-half,y:mid))
                        p.addLine(to:.init(x:x+half,y:mid))
                        p.move(to:.init(x:x+half-Design.xs,y:mid-Design.xs))
                        p.addLine(to:.init(x:x+half,y:mid))
                        p.addLine(to:.init(x:x+half-Design.xs,y:mid+Design.xs))
                        ctx.stroke(p,with:.color(muted),style:.init(lineWidth:1,lineCap:.round,lineJoin:.round))
                    }
                }.frame(height:40).accessibilityHidden(true)
            }
            Label(canRepair ? "未通过时交回 "+Self.name(lead)+"，最多返修 \(fixes) 次":"未通过时暂停，等你确认",
                  systemImage:canRepair ? "arrow.uturn.backward":"pause.circle")
                .font(Design.body).foregroundStyle(canRepair ? mint:muted)
        }.padding(.vertical,Design.l).padding(.horizontal,Design.s)
         .background(Design.raised,in:RoundedRectangle(cornerRadius:Design.lg,style:.continuous))
    }
    private func limitButton(_ delta:Int)->some View {
        let enabled=(0...3).contains(fixes+delta)
        return Button {
            guard enabled else{return}
            fixes+=delta
            if fixes==0 {onFailure="pause"}
        } label:{
            Image(systemName:delta<0 ? "minus":"plus").frame(width:34,height:34)
                .foregroundStyle(enabled ? textColor:muted).contentShape(Rectangle())
        }.buttonStyle(InteractivePillButtonStyle()).disabled(!enabled)
         .accessibilityLabel(delta<0 ? "减少一次返修":"增加一次返修")
    }
    private func setting(_ title:String,_ detail:String)->some View {
        VStack(alignment:.leading,spacing:Design.xs){
            Text(title).font(Design.emphasis)
            Text(detail).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
        }.frame(maxWidth:.infinity,alignment:.leading)
    }
    var body:some View {
        VStack(alignment:.leading,spacing:Design.l){
            VStack(spacing:Design.s){
                HStack {
                    Text(includePlan ? "从方案到复核":"开发与评审").font(Design.emphasis)
                    Spacer()
                    if reviewer==verifier {
                        Text("同一位 AI 分两次检查").foregroundStyle(muted)
                    } else {
                        Button {
                            withAnimation(reduced ? nil:Design.hoverMotion){
                                if var route=assignment {
                                    let old=route["review"]
                                    route["review"]=route["verify"];route["verify"]=old
                                    assignment=route
                                } else {review=first ? "antigravity":"claude"}
                            }
                        } label:{
                            Label("交换审查与复核",systemImage:"arrow.left.arrow.right")
                                .padding(.horizontal,Design.s).frame(minHeight:28).foregroundStyle(mint)
                        }.buttonStyle(InteractivePillButtonStyle())
                         .accessibilityHint("只交换审查和复核的负责人")
                    }
                }
                diagram
            }
            HStack(spacing:Design.m){
                setting("自动返修上限",canRepair ? (watching==nil ? "审查与发测共用返修次数":"审查和发测的返修次数分开算"):"设为 0 次，自动返修已关闭")
                HStack(spacing:0){
                    limitButton(-1)
                    Text("\(fixes) 次").font(Design.emphasis).frame(width:44).accessibilityLabel("最多返修 \(fixes) 次")
                    limitButton(1)
                }.background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
            }
            HStack(spacing:Design.m){
                setting("发测后自动返修",afterTest)
                Toggle(isOn:Binding(get:{canRepair && onFailure=="repair"},set:{onFailure=$0 ? "repair":"pause"})){EmptyView()}
                    .toggleStyle(ShareSwitchStyle()).disabled(!canRepair)
                    .accessibilityLabel("发测后自动返修").accessibilityHint(afterTest)
            }
            Label("返修会修改本地代码并消耗额度。提交和发测仍需分别确认。",systemImage:"lock")
                .font(Design.body).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
        }.font(Design.body)
    }
}
