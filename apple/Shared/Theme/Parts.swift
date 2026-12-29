// Fælles dele til skærmene: side, streger, valg, knapper og tilstande. Paneler og aflæsninger ligger i Console.swift.
import SwiftUI

// MARK: Side

enum Room { case narrow, mid, wide }

private struct RoomKey: EnvironmentKey { static let defaultValue = Room.narrow }
extension EnvironmentValues {
    /// Hvor meget plads skærmen har. Sættes af Page.
    var qsRoom: Room {
        get { self[RoomKey.self] }
        set { self[RoomKey.self] = newValue }
    }
}

/// Rullende side fra kant til kant. Figuren må bruge hele bredden; alt andet får luft med `qsInset()`.
struct Page<Content: View>: View {
    @ViewBuilder var content: (CGSize) -> Content
    /// Ligger der noget under linjerne foroven og forneden? I hvile skal der ikke være nogen flade.
    @State private var under = Under()
    private struct Under: Equatable { var top = false, bottom = false }

    var body: some View {
        GeometryReader { g in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) { content(g.size) }
                    .padding(.bottom, 32)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .overlayScroller()
            }
            // Dommens store ord må ikke skinne igennem kontoens navn, og tal må ikke skinne igennem linjerne nederst
            #if os(iOS)
            .scrollEdgeEffectStyle(under.top ? .hard : .soft, for: .top)
            .scrollEdgeEffectStyle(under.bottom ? .hard : .soft, for: .bottom)
            .onScrollGeometryChange(for: Under.self) { s in
                Under(top: s.contentOffset.y + s.contentInsets.top > 2,
                      bottom: s.contentSize.height - 32 > s.contentOffset.y + s.containerSize.height - s.contentInsets.bottom)
            } action: { _, new in under = new }
            #else
            .scrollEdgeEffectStyle(.soft, for: .top)
            #endif
            .environment(\.qsRoom, g.size.width >= 960 ? .wide : g.size.width >= 620 ? .mid : .narrow)
        }
    }
}

private struct Inset: ViewModifier {
    @Environment(\.sheet) private var sheet
    func body(content: Content) -> some View { content.padding(.horizontal, sheet.pad).frame(maxWidth: .infinity, alignment: .leading) }
}

#if os(macOS)
/// Rullebjælken ligger oven på arket. Med den gamle slags, som en mus giver, stopper linjerne 16 punkter før arkets kant.
private struct OverlayScroller: NSViewRepresentable {
    final class Probe: NSView {
        override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); fix(); NotificationCenter.default.addObserver(self, selector: #selector(again), name: NSScroller.preferredScrollerStyleDidChangeNotification, object: nil) }
        override func viewWillMove(toWindow w: NSWindow?) { super.viewWillMove(toWindow: w); if w == nil { NotificationCenter.default.removeObserver(self) } }
        // AppKit sætter selv stilen, når indstillingen skifter, så den rettes bagefter
        @objc private func again() { DispatchQueue.main.async { [weak self] in self?.fix() } }
        func fix() { if let s = enclosingScrollView, s.scrollerStyle != .overlay { s.scrollerStyle = .overlay } }
    }
    func makeNSView(context: Context) -> Probe { Probe() }
    func updateNSView(_ v: Probe, context: Context) { v.fix() }
}
#endif

extension View {
    /// Sættes på indholdet i en ScrollView, ikke på den selv
    @ViewBuilder func overlayScroller() -> some View {
        #if os(macOS)
        background(OverlayScroller().accessibilityHidden(true))
        #else
        self
        #endif
    }

    /// Melder højden, så noget andet kan få resten af skærmen
    func qsHeight(_ tell: @escaping (CGFloat) -> Void) -> some View {
        background(GeometryReader { g in Color.clear.onAppear { tell(g.size.height) }.onChange(of: g.size.height) { _, h in tell(h) } })
    }
    func qsInset() -> some View { modifier(Inset()) }
}

struct Hairline: View {
    var vertical = false
    var body: some View { Rectangle().fill(QS.rule).frame(width: vertical ? 1 : nil, height: vertical ? nil : 1).accessibilityHidden(true) }
}

// MARK: Tryk

/// Svarer hurtigt på et tryk
struct PressStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .opacity(!enabled ? 0.45 : configuration.isPressed ? 0.6 : 1)
            .animation(.qs(0.12), value: configuration.isPressed)
    }
}

#if os(iOS)
private let goHeight: CGFloat = 48, edgeHeight: CGFloat = 34
#else
private let goHeight: CGFloat = 38, edgeHeight: CGFloat = 28
#endif

/// Skærmens ene handling: hvid flade med sort tekst
struct GoStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View { Hovering { over in
        configuration.label.qsText(16, .semibold)
            .foregroundStyle(enabled ? QS.bg : QS.dim)
            .padding(.horizontal, 16)
            .frame(maxWidth: .infinity, minHeight: goHeight, alignment: .leading)
            .background(!enabled ? QS.raised : configuration.isPressed || over ? QS.text : QS.bone)
            .contentShape(Rectangle())
    } }
}

/// En knap ved siden af indholdet: kant og tekst
struct EdgeStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View { Hovering { over in
        configuration.label.qsText(13).foregroundStyle(enabled ? QS.bone : QS.dim)
            .padding(.horizontal, 12)
            .frame(minHeight: edgeHeight)
            .background(configuration.isPressed ? QS.raised : over && enabled ? QS.base : QS.bg)
            .overlay { Rectangle().strokeBorder(enabled ? QS.edge : QS.rule) }
            .touchTarget()
    } }
}

extension View {
    /// Fingeren skal have 44 punkter, også når det, man ser, er lavere
    @ViewBuilder func touchTarget() -> some View {
        #if os(iOS)
        frame(minHeight: 44).contentShape(Rectangle())
        #else
        contentShape(Rectangle())
        #endif
    }
}

/// Et valg mellem få ord. Rolig tekst; det valgte er blæk med en hvid streg under sig.
struct Choice<Value: Hashable>: View {
    let name: String
    let options: [(value: Value, title: String)]
    let chosen: Value?
    let pick: (Value) -> Void
    #if os(iOS)
    private let tall: CGFloat = 44
    #else
    private let tall: CGFloat = 28
    #endif

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.value) { o in
                Button { pick(o.value) } label: { Text(o.title).qsText(13).fixedSize().padding(.horizontal, 10).frame(minHeight: tall) }
                    .buttonStyle(ChoiceStyle(on: o.value == chosen))
                    .accessibilityAddTraits(o.value == chosen ? .isSelected : [])
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(name)
    }
}

struct ChoiceStyle: ButtonStyle {
    let on: Bool
    func makeBody(configuration: Configuration) -> some View { Hovering { over in
        configuration.label
            .foregroundStyle(on || over ? QS.bone : QS.dim)
            .background(configuration.isPressed ? QS.raised : over && !on ? QS.base : .clear)
            .overlay(alignment: .bottom) { (on ? QS.bone : QS.rule).frame(height: on ? 2 : 1) }
            .contentShape(.rect)
    } }
}

// MARK: Tilstande

/// En del, serveren ikke kunne levere: hvad det er, og serverens egen besked
struct Missing: View {
    let title: String
    let text: String
    init<T>(_ title: String, _ section: Section<T>) { self.title = title; text = section.text ?? "" }

    var body: some View {
        Text("\(Text("\(title).").foregroundStyle(QS.bone)) \(Text(text).foregroundStyle(QS.text))")
            .qsText(13)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// Serverens forbehold, alle sammen
struct Captions: View {
    let title: String
    let lines: [String]
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title).qsText(13, .semibold)
            ForEach(Array(lines.enumerated()), id: \.offset) { _, s in
                Text(ServerText.english(s)).qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

/// Når der slet ikke er hentet data endnu
struct NoData: View {
    let loading: Bool
    let notice: String?
    let width: CGFloat
    let retry: () -> Void

    var body: some View {
        if loading {
            HStack(spacing: 12) {
                ProgressView().controlSize(.small)
                Text("Loading numbers from the server").qsText(17, .medium)
            }
            .padding(.top, 24)
            .qsInset()
        } else {
            VerdictView(verdict: Verdict(word: "Check", sentence: notice ?? "No numbers have been loaded yet.", urgent: true), width: width)
            Button("Try again", action: retry).buttonStyle(GoStyle()).frame(maxWidth: 360).padding(.top, 20).qsInset()
        }
    }
}

/// Kort besked i stedet for en side: overskrift og en sætning, øverst til venstre som resten af appen
struct PageNote<Action: View>: View {
    let title: String
    let text: String
    @ViewBuilder var action: Action

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).qsText(22).foregroundStyle(QS.bone)
            Text(text).qsText(13).foregroundStyle(QS.text)
            action
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(QS.bg)
    }
}
