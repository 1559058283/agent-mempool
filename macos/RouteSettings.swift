import SwiftUI

// Display only. Both editions bind these controls to their own draft and revision.
struct RouteSettings: View {
    @Binding var review:String
    @Binding var fixes:Int
    @Binding var onFailure:String
    @Binding var assignment:[String:String]?
    var watching:Bool? = nil
    @Environment(\.accessibilityReduceMotion) private var reduced
    private var canRepair:Bool {fixes>0}
    private var first:Bool {review=="claude"}
    private var afterTest:String {
        if !canRepair {return "先设置返修次数，才能启用"}
        if onFailure != "repair" {return "发现问题后暂停，等你核对"}
        if watching==false {return "还需在测试阶段开启负责人自动分析"}
        return "仅处理已确认的代码问题，环境异常会暂停"
    }
    private func agent(_ id:String,_ name:String,_ role:String)->some View {
        VStack(spacing:Design.xs){
            ProviderMark(id:id,size:Design.appBadge+Design.s,colorLogo:true)
                .frame(width:48,height:48)
                .background(surface,in:Circle())
                .overlay(Circle().strokeBorder(rule,lineWidth:Design.hair))
                .padding(.bottom,Design.xs)
            Text(name).font(Design.emphasis)
            Text(role).font(Design.body).foregroundStyle(muted)
        }.frame(maxWidth:.infinity)
         .accessibilityElement(children:.combine)
    }
    private func member(_ key:String,_ fallback:String,_ role:String)->some View {
        let id=assignment?[key] ?? fallback
        return agent(id=="agy" ? "antigravity":id,id=="claude" ? "Claude Code":id=="codex" ? "Codex":"AGY",role)
            .id(id).transition(.opacity)
    }
    private var diagram:some View {
        VStack(spacing:Design.s) {
            HStack(alignment:.top,spacing:0) {
                member("develop","codex","开发与测试")
                member("review",first ? "claude":"agy","独立审查")
                member("verify",first ? "agy":"claude","最终复核")
            }.background(alignment:.top){
                Canvas {ctx,size in
                    let step=size.width/3, mid=size.height/2
                    for index in 0...1 {
                        let x=step*(CGFloat(index)+0.5)
                        let tip=x+step-Design.xl-Design.s
                        var p=Path()
                        p.move(to:.init(x:x+Design.xl+Design.s,y:mid))
                        p.addLine(to:.init(x:tip,y:mid))
                        p.move(to:.init(x:tip-Design.xs,y:mid-Design.xs))
                        p.addLine(to:.init(x:tip,y:mid))
                        p.addLine(to:.init(x:tip-Design.xs,y:mid+Design.xs))
                        ctx.stroke(p,with:.color(muted),style:.init(lineWidth:1,lineCap:.round,lineJoin:.round))
                    }
                }.frame(height:48).accessibilityHidden(true)
            }
            Text(canRepair ? "未通过，返回开发":"未通过，暂停等你确认")
                .font(Design.caption).fontWeight(.medium).foregroundStyle(canRepair ? mint:muted)
                .padding(.horizontal,Design.m).frame(height:24)
                .background((canRepair ? mint:hudContrast).opacity(Design.hover),in:Capsule())
                .frame(maxWidth:.infinity)
                .background {
                    if canRepair {
                        Canvas {ctx,size in
                            let x=size.width/6, end=size.width-x, y=size.height/2
                            var line=Path()
                            line.move(to:.init(x:end,y:0))
                            line.addQuadCurve(to:.init(x:end-y,y:y),control:.init(x:end,y:y))
                            line.addLine(to:.init(x:size.width/2+64,y:y))
                            line.move(to:.init(x:size.width/2-64,y:y))
                            line.addLine(to:.init(x:x+y,y:y))
                            line.addQuadCurve(to:.init(x:x,y:0),control:.init(x:x,y:y))
                            ctx.stroke(line,with:.color(mint),style:.init(lineWidth:1,dash:[3,3]))
                            var arrow=Path()
                            arrow.move(to:.init(x:x-3,y:5))
                            arrow.addLine(to:.init(x:x,y:0))
                            arrow.addLine(to:.init(x:x+5,y:3))
                            ctx.stroke(arrow,with:.color(mint),style:.init(lineWidth:1,lineCap:.round,lineJoin:.round))
                        }.accessibilityHidden(true)
                    }
                }
        }.padding(.vertical,Design.l).padding(.horizontal,Design.s)
         .background(Design.raised,in:RoundedRectangle(cornerRadius:Design.lg,style:.continuous))
    }
    private func limitButton(_ delta:Int)->some View {
        Button {
            fixes+=delta
            if fixes==0 {onFailure="pause"}
        } label:{
            Image(systemName:delta<0 ? "minus":"plus").frame(width:34,height:32)
                .foregroundStyle((0...3).contains(fixes+delta) ? textColor:muted.opacity(Design.disabled))
        }.buttonStyle(InteractivePillButtonStyle())
         .disabled(!(0...3).contains(fixes+delta))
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
                    Text("执行顺序").font(Design.emphasis)
                    Spacer()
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
                     .disabled(assignment != nil && assignment?["review"]==assignment?["verify"]).accessibilityHint("交换审查与复核的分工")
                }
                diagram
            }
            HStack(spacing:Design.m){
                setting("自动返修上限",canRepair ? (watching==nil ? "审查与发测共用返修次数":"审查返修与发测补修分别计数"):"已关闭自动返修")
                HStack(spacing:0){
                    limitButton(-1)
                    Text("\(fixes) 次").font(Design.emphasis).monospacedDigit().frame(width:44).accessibilityLabel("最多返修 \(fixes) 次")
                    limitButton(1)
                }.background(Design.raised,in:RoundedRectangle(cornerRadius:Design.md,style:.continuous))
            }
            HStack(spacing:Design.m){
                setting("发测后自动返修",afterTest)
                Toggle("发测后自动返修",isOn:Binding(get:{canRepair && onFailure=="repair"},set:{onFailure=$0 ? "repair":"pause"}))
                    .labelsHidden().toggleStyle(.switch).tint(mint).disabled(!canRepair)
            }
            Label("返修会修改本地代码并消耗模型额度。提交和发测需分别确认。",systemImage:"lock")
                .font(Design.caption).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
        }.font(Design.body)
    }
}
