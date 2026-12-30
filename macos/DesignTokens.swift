import SwiftUI
import AppKit

enum Design {
    static let caption = Font.system(size: 11).monospacedDigit()
    static let body = Font.system(size: 13).monospacedDigit()
    static let emphasis = Font.system(size: 13, weight: .semibold).monospacedDigit()
    static let title = Font.system(size: 15, weight: .semibold).monospacedDigit()
    static let numeric = Font.system(size: 22, weight: .semibold).monospacedDigit()
    static let symbol = Font.system(size: 15, weight: .medium)
    static let sm: CGFloat = 6, md: CGFloat = 10, lg: CGFloat = 16, compactRadius: CGFloat = 7.5
    static let xs: CGFloat = 4, s: CGFloat = 8, m: CGFloat = 12, l: CGFloat = 16, xl: CGFloat = 24
    static let icon: CGFloat = 18, badgeIcon: CGFloat = 12, miniIcon: CGFloat = 8.5, appMenu: CGFloat = 24, appBadge: CGFloat = 28, ring: CGFloat = 12, hair: CGFloat = 0.5
    static let card = 0.05, hover = 0.08, disabled = 0.5, visible = 1.0, hidden = 0.0
    static let track = 0.12, pillFill = 0.055, idleWash = 0.03, washDark = 0.13, washLight = 0.075
    static let badgeFill = 0.14, badgeStroke = 0.30, dotDim = 0.45, hoverBorder = 0.24
    static let press: CGFloat = 0.97
    static var hoverMotion: Animation? { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? nil : .easeOut(duration:0.12) }
    static var transition: Animation? { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? nil : .spring(response:0.32,dampingFraction:0.86) }
    static let film = surface.opacity(0.84)
    static let light = LinearGradient(colors:[.white.opacity(0.10),.clear],startPoint:.top,endPoint:.bottom)
    static let warningSurface = adaptive(0x30251a,0xffefd9)
    static let raised = hudContrast.opacity(card)
}

let surface = adaptive(0x101113,0xfafafa)
let hudContrast = adaptive(0xf6f7f9,0x15171a)
let mint = adaptive(0x74dfc9,0x006e60)
let islandBase = surface
let amber = adaptive(0xffb965,0x985400)
let ink = surface
let textColor = hudContrast
let muted = adaptive(0xa5a7b0,0x5c616a)
let rule = hudContrast.opacity(0.08)
var hairline: some View { Rectangle().fill(rule).frame(height:Design.hair) }

struct ShellGlass<S:InsettableShape>: ViewModifier {
    let shape:S
    @Environment(\.displayScale) var scale
    func body(content:Content)->some View {
        content.background { BlackGlass().overlay(Design.film).allowsHitTesting(false) }
            .clipShape(shape)
            .overlay {
                shape.strokeBorder(rule,lineWidth:Design.hair)
                    .overlay(alignment:.top) { Design.light.frame(height:1/scale).clipShape(shape) }
                    .clipShape(shape).allowsHitTesting(false)
            }
            .tint(mint)
    }
}
