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
    @Environment(\.qsRoom) private var room
    func body(content: Content) -> some View { content.padding(.horizontal, room == .narrow ? 16 : 24).frame(maxWidth: .infinity, alignment: .leading) }
}

extension View {
    /// Melder højden, så noget andet kan få resten af skærmen
    func qsHeight(_ tell: @escaping (CGFloat) -> Void) -> some View {
        background(GeometryReader { g in Color.clear.onAppear { tell(g.size.height) }.onChange(of: g.size.height) { _, h in tell(h) } })
    }
    func qsInset() -> some View { modifier(Inset()) }
}

struct Hairline: View {
    var body: some View { Rectangle().fill(QS.rule).frame(height: 1).accessibilityHidden(true) }
}

// MARK: Tryk

/// Svarer hurtigt på et tryk
struct PressStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .opacity(!enabled ? 0.45 : configuration.isPressed ? 0.6 : 1)
            .animation(.easeOut(duration: 0.1), value: configuration.isPressed)
    }
}

/// Skærmens ene handling: lys flade med sort tekst, ordet og flyet
struct GoStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        let ink = enabled ? QS.bg : QS.dim
        HStack(spacing: 16) {
            configuration.label.qsText(16, .bold)
            Spacer(minLength: 0)
            AircraftMark().fill(ink).frame(width: 28, height: 16).offset(x: configuration.isPressed ? 4 : 0).accessibilityHidden(true)
        }
        .foregroundStyle(ink)
        .padding(.horizontal, 16)
        .frame(minHeight: 48)
        .background(enabled ? QS.bone : QS.raised, in: .rect(cornerRadius: QS.corner))
        .contentShape(Rectangle())
        .opacity(configuration.isPressed ? 0.8 : 1)
        .animation(.easeOut(duration: 0.1), value: configuration.isPressed)
    }
}

/// En knap ved siden af indholdet: kant og tekst
struct EdgeStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.qsText(13, .semibold).foregroundStyle(enabled ? QS.bone : QS.dim)
            .padding(.horizontal, 12)
            .frame(minHeight: 32)
            .background(configuration.isPressed ? QS.raised : QS.base, in: .rect(cornerRadius: QS.corner))
            .overlay { RoundedRectangle(cornerRadius: QS.corner).strokeBorder(QS.edge) }
            .touchTarget()
    }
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

/// Et valg mellem få ord, i én ramme. Det valgte er løftet og har en lys streg under sig.
struct Choice<Value: Hashable>: View {
    let name: String
    let options: [(value: Value, title: String)]
    let chosen: Value?
    let pick: (Value) -> Void
    #if os(iOS)
    private let tall: CGFloat = 44, air: CGFloat = 5
    #else
    private let tall: CGFloat = 28, air: CGFloat = 0
    #endif

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.value) { o in
                let on = o.value == chosen
                Button { pick(o.value) } label: {
                    Text(o.title).qsText(13, .semibold)
                        .foregroundStyle(on ? QS.bone : QS.dim)
                        .fixedSize()
                        .padding(.horizontal, 12)
                        .frame(minHeight: tall)
                        .background { if on { QS.raised.overlay(alignment: .bottom) { QS.bone.frame(height: 2) }.padding(.vertical, air) } }
                }
                .buttonStyle(PressStyle())
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .background { QS.base.padding(.vertical, air) }
        .overlay { RoundedRectangle(cornerRadius: QS.corner).strokeBorder(QS.rule).padding(.vertical, air).allowsHitTesting(false) }
        .clipShape(.rect(cornerRadius: QS.corner))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(name)
    }
}

// MARK: Tilstande

/// En del, serveren ikke kunne levere: hvad det er, og serverens egen besked
struct Missing: View {
    let title: String
    let text: String
    var isError = false
    init<T>(_ title: String, _ section: Section<T>) { self.title = title; text = section.text ?? ""; isError = section.isError }

    var body: some View {
        Text("\(Text("\(title).").foregroundStyle(isError ? QS.amber : QS.bone)) \(Text(text).foregroundStyle(QS.dim))")
            .qsText(15, .medium)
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
            .padding(.top, 40)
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
            Text(title).qsText(20, .semibold).foregroundStyle(QS.bone)
            Text(text).qsText(16).foregroundStyle(QS.dim)
            action
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(QS.bg)
    }
}
