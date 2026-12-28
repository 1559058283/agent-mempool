import SwiftUI

// Settings and the island edit the same bindings. A group never owns a second selection.
struct OptionGroup<Content: View>: View {
    let title: String
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment:.leading,spacing:Design.s) {
            if !title.isEmpty {
                Text(title).font(Design.caption).foregroundStyle(muted).padding(.leading,Design.xs)
            }
            VStack(spacing:0,content:content)
                .padding(Design.xs)
                .background(Design.raised,in:RoundedRectangle(cornerRadius:Design.lg,style:.continuous))
        }
    }
}

struct OptionLine: View {
    static let titleInset = Design.s + Design.appBadge + Design.m
    let title: String
    var icon: String? = nil
    var agent: String? = nil
    var detail = ""
    var selected: Bool? = nil

    var body: some View {
        HStack(spacing:Design.m) {
            if let agent {
                ProviderMark(id:agent,size:Design.icon,colorLogo:true).frame(width:Design.appBadge)
            } else if let icon {
                Image(systemName:icon).font(Design.symbol).foregroundStyle(mint).frame(width:Design.appBadge)
            }
            Text(title).font(Design.body).multilineTextAlignment(.leading).lineLimit(2)
            Spacer(minLength:0)
            if !detail.isEmpty {
                Text(detail).font(Design.caption).foregroundStyle(muted)
                    .multilineTextAlignment(.trailing).lineLimit(2)
            }
            if let selected {
                Image(systemName:selected ? "checkmark.circle.fill":"circle")
                    .font(Design.symbol).foregroundStyle(selected ? mint:muted)
                    .accessibilityHidden(true)
            }
        }
        .padding(.horizontal,Design.s).frame(maxWidth:.infinity,minHeight:40)
        .contentShape(Rectangle())
        .accessibilityElement(children:.combine)
        .accessibilityAddTraits(selected == true ? .isSelected:[])
    }
}
