// Fælles dele til skærmene: side, streger, valg, knapper, datablad og tilstande. Ingen kasser.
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
    func body(content: Content) -> some View { content.padding(.horizontal, room == .narrow ? 20 : 32).frame(maxWidth: .infinity, alignment: .leading) }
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

/// Skærmens ene handling: ordet, flyet og stregen under
struct GoStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 16) {
            configuration.label.qsText(20, .bold)
            Spacer(minLength: 0)
            AircraftMark().fill(enabled ? QS.bone : QS.dim).frame(width: 34, height: 20).offset(x: configuration.isPressed ? 4 : 0).accessibilityHidden(true)
        }
        .foregroundStyle(enabled ? QS.bone : QS.dim)
        .frame(minHeight: 50)
        .overlay(alignment: .bottom) { Rectangle().fill(enabled ? QS.bone : QS.rule).frame(height: 1.5) }
        .contentShape(Rectangle())
        .opacity(configuration.isPressed ? 0.7 : 1)
        .animation(.easeOut(duration: 0.1), value: configuration.isPressed)
    }
}

/// Et valg mellem få ord. Det valgte er lyst og understreget.
struct Choice<Value: Hashable>: View {
    let name: String
    let options: [(value: Value, title: String)]
    let chosen: Value?
    var spacing: CGFloat = 20
    let pick: (Value) -> Void

    var body: some View {
        HStack(spacing: spacing) {
            ForEach(options, id: \.value) { o in
                let on = o.value == chosen
                Button { pick(o.value) } label: {
                    Text(o.title).qsText(17, .semibold)
                        .foregroundStyle(on ? QS.bone : QS.dim)
                        .padding(.vertical, 5)
                        .overlay(alignment: .bottom) { Rectangle().fill(on ? QS.bone : .clear).frame(height: 1.5) }
                        .fixedSize()
                        .frame(minHeight: 44)
                }
                .buttonStyle(PressStyle())
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(name)
    }
}

// MARK: Datablad

/// Et tal med sit navn under
struct Spec: Identifiable {
    let id: String
    let value: String
    init(_ name: String, _ value: String) { id = name; self.value = value }
}

/// Som databladet på en bilplakat: faste spalter og en tynd streg mellem rækkerne
struct SpecSheet: View {
    let items: [Spec]
    @Environment(\.qsRoom) private var room
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        let columns = type.isAccessibilitySize ? (room == .narrow ? 1 : 2) : room == .narrow ? 3 : room == .mid ? 4 : 6
        VStack(spacing: 0) {
            ForEach(Array(stride(from: 0, to: items.count, by: columns)), id: \.self) { start in
                Hairline()
                HStack(alignment: .top, spacing: 12) {
                    ForEach(0..<columns, id: \.self) { k in
                        if start + k < items.count { cell(items[start + k]) } else { Color.clear.frame(maxWidth: .infinity, maxHeight: 1) }
                    }
                }
                .padding(.top, 11)
                .padding(.bottom, 15)
            }
        }
    }

    private func cell(_ s: Spec) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(s.value).qsText(room == .narrow ? 17 : 20, .semibold).lineLimit(1).minimumScaleFactor(0.7)
            Text(s.id).qsText(room == .narrow ? 11 : 13, .medium).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(s.id): \(s.value)")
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
        Text("\(Text("\(title).").foregroundStyle(isError ? QS.orange : QS.bone)) \(Text(text).foregroundStyle(QS.dim))")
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
        .padding(20)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(QS.bg)
    }
}
