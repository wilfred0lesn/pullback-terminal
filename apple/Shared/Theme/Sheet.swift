// Arket: tegningsark, lange ark og de små dele, de sættes sammen af. Tegningshovedet og kommandolinjen kommer fra Mac-vinduet, og her holdes der plads til dem.
import SwiftUI

// MARK: Det, vinduet fortæller arket

/// Delene af det ark, man er på. Et langt ark viser dem i sin øverste række.
struct SheetParts: Equatable {
    struct Part: Equatable, Identifiable { let id, title: String; var count = 0 }
    var all: [Part] = []
    var chosen = ""
    var pick: @MainActor @Sendable (String) -> Void = { _ in }
    static func == (a: SheetParts, b: SheetParts) -> Bool { a.all == b.all && a.chosen == b.chosen }
}

/// Hvilket slags ark skærmen er. Vinduet lægger tegningshovedet højt eller fladt efter det.
enum SheetKind: Equatable, Sendable { case drawing, long }
struct SheetKindKey: PreferenceKey {
    static let defaultValue: SheetKind? = nil
    static func reduce(value: inout SheetKind?, nextValue: () -> SheetKind?) { value = value ?? nextValue() }
}

extension EnvironmentValues {
    /// Sand i Mac-vinduet: der ligger et tegningshoved nederst til højre og en kommandolinje til venstre for det
    @Entry var framed = false
    /// Sand inde i et ark, så `qsScreen` ikke lægger et ark i arket
    @Entry var inSheet = false
    /// Hvor gamle skærmens tal er. Står under titlen på et langt ark, der ikke har sin egen sætning.
    @Entry var sheetAge = ""
    @Entry var sheetParts = SheetParts()
    /// Sand på det nederste ark i stakken. Det har ingen tilbageknap.
    @Entry var sheetRoot = false
}

extension ContainerValues {
    /// Går selv til kanten. Andre dele i en `Deck` får luft om sig.
    @Entry var flush = false
}

// MARK: Ark

/// Et tegningsark: dagens skridt øverst, tegningen til venstre, listen i højre spalte. Fylder vinduet uden at rulle.
/// På en smal skærm uden tegningshoved ligger delene under hinanden og ruller.
struct DrawingSheet<Steps: View, Drawing: View, Column: View>: View {
    /// Rækker af skridt øverst. Mere end én, når der er flere advarsler, end der er plads til i én.
    var rows = 1
    @ViewBuilder let steps: Steps
    @ViewBuilder let drawing: Drawing
    @ViewBuilder let column: Column
    @Environment(\.sheet) private var sheet
    @Environment(\.framed) private var framed

    var body: some View {
        Group {
            if framed {
                HStack(spacing: 0) {
                    VStack(spacing: 0) {
                        HStack(spacing: 0) { steps }
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                            .padding(.leading, sheet.lights)
                            .frame(height: sheet.top * CGFloat(max(1, rows)))
                            .background { WindowDrag() }
                        Edge()
                        drawing.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).clipped()
                        Edge()
                        Color.clear.frame(height: sheet.command)
                    }
                    Edge(vertical: true)
                    VStack(spacing: 0) {
                        column.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).clipped()
                        Edge()
                        Color.clear.frame(height: sheet.title)
                    }
                    .frame(width: sheet.column)
                }
            } else {
                ScrollView { VStack(alignment: .leading, spacing: 0) { steps; Edge(); drawing; Edge(); column } }
            }
        }
        .background(QS.bg)
        .environment(\.inSheet, true)
        .preference(key: SheetKindKey.self, value: .drawing)
    }
}

/// Et langt ark: titel, én sætning og sidens valg i øverste række, og indholdet derunder. Tegningshovedet er en flad strimmel nederst.
struct LongSheet<Controls: View, Content: View>: View {
    let title: String
    var sentence: String?
    @ViewBuilder let controls: Controls
    @ViewBuilder let content: Content
    @Environment(\.sheet) private var sheet
    @Environment(\.framed) private var framed
    @Environment(\.sheetAge) private var age
    @Environment(\.sheetParts) private var parts
    @Environment(\.sheetRoot) private var root
    private var pushed: Bool { framed && !root }
    @Environment(\.dismiss) private var dismiss

    init(_ title: String, sentence: String? = nil, @ViewBuilder controls: () -> Controls, @ViewBuilder content: () -> Content) {
        self.title = title; self.sentence = sentence; self.controls = controls(); self.content = content()
    }

    var body: some View {
        VStack(spacing: 0) {
            if framed {
                head.background { WindowDrag() }
                Edge()
            } else if Controls.self != EmptyView.self {
                controls.padding(.horizontal, 16).padding(.vertical, 8)
            }
            content.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).environment(\.inSheet, true)
            if framed {
                Edge()
                Color.clear.frame(height: sheet.strip)
            }
        }
        .background(QS.bg)
        .preference(key: SheetKindKey.self, value: .long)
        #if os(macOS)
        .toolbar(removing: .title)
        .navigationBarBackButtonHidden()
        #else
        .modifier(PlainScreen(title: title))
        #endif
    }

    private var head: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 24) { name.fixedSize(); Spacer(minLength: 0); tabs.fixedSize(); controls.fixedSize() }.frame(height: sheet.top)
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 24) { name; Spacer(minLength: 0); tabs.fixedSize() }.frame(height: sheet.top)
                if Controls.self != EmptyView.self { ScrollView(.horizontal, showsIndicators: false) { controls }.frame(height: 40) }
            }
        }
        .padding(.leading, max(sheet.pad, sheet.lights))
        .padding(.trailing, sheet.pad)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var name: some View {
        HStack(spacing: 14) {
            if pushed {
                Button { dismiss() } label: { Triangle(up: true).rotation(.degrees(-90)).frame(width: 10, height: 8) }
                    .buttonStyle(QuietStyle(border: true)).help("Back").accessibilityLabel("Back").keyboardShortcut("[", modifiers: .command)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(title).qsText(22).foregroundStyle(QS.bone).lineLimit(1).accessibilityAddTraits(.isHeader)
                if let s = sentence ?? (age.isEmpty ? nil : age) { Text(s).qsLabel().foregroundStyle(QS.dim).lineLimit(1) }
            }
        }
    }

    @ViewBuilder private var tabs: some View {
        if !pushed, parts.all.count > 1 {
            Choice(name: "Parts of this sheet", options: parts.all.map { ($0.id, $0.count > 0 ? "\($0.title) \($0.count)" : $0.title) }, chosen: parts.chosen) { parts.pick($0) }
        }
    }
}
extension LongSheet where Controls == EmptyView {
    init(_ title: String, sentence: String? = nil, @ViewBuilder content: () -> Content) { self.init(title, sentence: sentence, controls: { EmptyView() }, content: content) }
}

struct PlainScreen: ViewModifier {
    let title: String
    func body(content: Content) -> some View { content.background(QS.bg.ignoresSafeArea()).foregroundStyle(QS.bone).tint(QS.bone).navigationTitle(title) }
}

private struct ScreenSheet: ViewModifier {
    let title: String
    @Environment(\.inSheet) private var inSheet
    @Environment(\.framed) private var framed
    func body(content: Content) -> some View {
        if framed, !inSheet { LongSheet(title) { content.foregroundStyle(QS.bone).tint(QS.bone) } } else { content.modifier(PlainScreen(title: title)) }
    }
}

extension View {
    /// Skærmens bund og navn. I Mac-vinduet bliver skærmen et langt ark. Bruger skærmen selv `LongSheet` eller `DrawingSheet`, skal den ikke have denne.
    func qsScreen(_ title: String) -> some View { modifier(ScreenSheet(title: title)) }
}

/// Et tomt sted i øverste række flytter vinduet. Det ligger bag knapperne, så de altid kommer først.
struct WindowDrag: View {
    var body: some View {
        #if os(macOS)
        Color.clear.contentShape(.rect).gesture(WindowDragGesture()).allowsWindowActivationEvents(true)
        #else
        Color.clear
        #endif
    }
}

/// Stregen, der holder arket sammen
struct Edge: View {
    var vertical = false
    var body: some View { Rectangle().fill(QS.edge).frame(width: vertical ? 1 : nil, height: vertical ? nil : 1).accessibilityHidden(true) }
}

// MARK: Områder og lister

/// Et område på arket: navn, evt. en bemærkning og valg i samme linje, og indholdet lige under. Ingen kasse.
struct Area<Accessory: View, Content: View>: View {
    let title: String
    var note: String?
    var padded: Bool
    @ViewBuilder let accessory: Accessory
    @ViewBuilder let content: Content
    @Environment(\.sheet) private var sheet

    init(_ title: String, note: String? = nil, padded: Bool = true, @ViewBuilder accessory: () -> Accessory, @ViewBuilder content: () -> Content) {
        self.title = title; self.note = note; self.padded = padded; self.accessory = accessory(); self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                Text(title).qsText(13).foregroundStyle(QS.bone).lineLimit(1).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                if let note { Text(note).qsLabel().foregroundStyle(QS.dim).lineLimit(1) }
                accessory
            }
            .padding(.horizontal, sheet.pad)
            .frame(minHeight: 34)
            if !padded { Hairline() }
            VStack(alignment: .leading, spacing: 0) { content }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, padded ? sheet.pad : 0)
                .padding(.bottom, padded ? sheet.pad : 0)
        }
        .surface()
    }
}
extension Area where Accessory == EmptyView {
    init(_ title: String, note: String? = nil, padded: Bool = true, @ViewBuilder content: () -> Content) { self.init(title, note: note, padded: padded, accessory: { EmptyView() }, content: content) }
}

/// En spalte i en stykliste
struct PartsColumn {
    let title: String
    /// nil = spalten får resten af pladsen
    var width: CGFloat?
    var right = true
    init(_ title: String, _ width: CGFloat? = nil, right: Bool = true) { self.title = title; self.width = width; self.right = right }
}

/// En stykliste: overskrifter, rækker med hårstreger, den valgte række løftet med en hvid streg til venstre
struct PartsTable<Row: Identifiable, Cell: View>: View {
    let columns: [PartsColumn]
    let rows: [Row]
    var chosen: Row.ID?
    /// Rækkens højde. nil = arkets egen
    var height: CGFloat?
    var spoken: ((Row) -> String)?
    var pick: ((Row) -> Void)?
    @ViewBuilder let cell: (Row, Int) -> Cell
    @Environment(\.sheet) private var sheet

    var body: some View {
        VStack(spacing: 0) {
            line { i in Text(columns[i].title).qsLabel().foregroundStyle(QS.dim).fixedSize() }.frame(height: 26).accessibilityHidden(true)
            Hairline()
            ForEach(rows) { r in
                PartsRow(chosen: r.id == chosen, pick: pick.map { p in { p(r) } }) { line { i in cell(r, i) }.frame(height: (height ?? sheet.row) - 1) }
                    .modifier(Spoken(text: spoken?(r)))
                Hairline()
            }
        }
    }

    private func line(@ViewBuilder _ one: @escaping (Int) -> some View) -> some View {
        HStack(spacing: 8) {
            ForEach(columns.indices, id: \.self) { i in
                one(i).qsText(13).lineLimit(1).minimumScaleFactor(0.9)
                    .frame(width: columns[i].width, alignment: columns[i].right ? .trailing : .leading)
                    .frame(maxWidth: columns[i].width == nil ? .infinity : nil, alignment: columns[i].right ? .trailing : .leading)
            }
        }
        .padding(.horizontal, sheet.pad)
    }

    private struct Spoken: ViewModifier {
        let text: String?
        func body(content: Content) -> some View {
            if let text { content.accessibilityElement(children: .ignore).accessibilityLabel(text) } else { content.accessibilityElement(children: .combine) }
        }
    }
}

/// Én række, der kan vælges: tone under markøren, løftet når den er valgt
struct PartsRow<Label: View>: View {
    var chosen = false
    var pick: (() -> Void)?
    @ViewBuilder let label: Label

    var body: some View {
        if let pick {
            Button(action: pick) { label }.buttonStyle(PartsRowStyle(chosen: chosen)).accessibilityAddTraits(chosen ? .isSelected : [])
        } else { label.background(chosen ? QS.raised : .clear) }
    }
}

struct PartsRowStyle: ButtonStyle {
    var chosen = false
    func makeBody(configuration: Configuration) -> some View { Hovering { over in
        configuration.label
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(chosen || configuration.isPressed ? QS.raised : over ? QS.base : .clear)
            .overlay(alignment: .leading) { if chosen { QS.bone.frame(width: 2) } }
            .contentShape(.rect)
    } }
}

// MARK: Små dele

/// Fortæller indholdet, om markøren er over det
struct Hovering<Content: View>: View {
    @ViewBuilder let content: (Bool) -> Content
    @State private var over = false
    @Environment(\.accessibilityReduceMotion) private var still
    init(@ViewBuilder _ content: @escaping (Bool) -> Content) { self.content = content }
    var body: some View { content(over).onHover { over = $0 }.animation(still ? nil : .qs(0.12), value: over) }
}

/// En knap, der kun er tekst. `border`: med en kant om
struct QuietStyle: ButtonStyle {
    var border = false
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View { Hovering { over in
        configuration.label.qsText(12)
            .foregroundStyle(!enabled ? QS.edge : over || configuration.isPressed ? QS.bone : QS.text)
            .padding(.horizontal, 8)
            .frame(minWidth: 28, minHeight: 28)
            .background(over && enabled ? (configuration.isPressed ? QS.raised : QS.base) : .clear)
            .overlay { if border { Rectangle().strokeBorder(QS.edge) } }
            .contentShape(.rect)
    } }
}

/// Et trins nummer i en ring. Det første, der venter på dig, er fyldt.
struct StepCircle: View {
    let number: Int
    var filled = false
    var size: CGFloat = 28
    var body: some View {
        Text("\(number)").qsText(size >= 34 ? 18 : 13, filled ? .semibold : .regular).foregroundStyle(filled ? QS.bg : QS.text)
            .frame(width: size, height: size)
            .background { Circle().fill(filled ? QS.bone : .clear) }
            .overlay { Circle().strokeBorder(filled ? QS.bone : QS.dim) }
            .accessibilityLabel("Step \(number)")
    }
}

/// Dagens skridt i øverste række. Det valgte har en hvid streg under sig.
struct StepTab: View {
    let number: Int
    let title: String
    var detail = ""
    /// Det første, der venter: større og med fyldt ring
    var first = false
    var chosen = false
    var alarm = false
    /// Mindre skrift, når et langt skridt ellers ville blive klippet
    var tight = false
    /// Hele skridtets bredde
    var width: CGFloat?
    let pick: () -> Void
    @Environment(\.sheet) private var sheet

    var body: some View {
        Button(action: pick) {
            HStack(spacing: 11) {
                StepCircle(number: number, filled: first, size: first ? min(36, sheet.top - 22) : 28)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).qsText(first && !tight ? 22 : 16).foregroundStyle(alarm ? QS.alarm : QS.bone).lineLimit(1)
                    if !detail.isEmpty { Text(detail).qsLabel().foregroundStyle(QS.text).lineLimit(2).multilineTextAlignment(.leading) }
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, sheet.pad)
            .frame(width: width, alignment: .leading)
            .frame(maxHeight: .infinity)
        }
        .buttonStyle(StepStyle(chosen: chosen))
        .overlay(alignment: .trailing) { Hairline(vertical: true) }
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }

    private struct StepStyle: ButtonStyle {
        let chosen: Bool
        func makeBody(configuration: Configuration) -> some View { Hovering { over in
            configuration.label
                .background(over && !chosen ? QS.base : .clear)
                .overlay(alignment: .bottom) { if chosen { QS.bone.frame(height: 2) } }
                .contentShape(.rect)
        } }
    }
}

/// Et omvendt mærke: gør noget ved det her. Bruges til én ting ad gangen.
struct Act: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).qsText(12, .semibold).foregroundStyle(QS.bg).padding(.horizontal, 6).frame(height: 18).background(QS.bone).fixedSize() }
}

/// En tast, der står ved det, den gør
struct KeyCap: View {
    let key: String
    init(_ key: String) { self.key = key }
    var body: some View { Text(key).qsLabel().foregroundStyle(QS.text).padding(.horizontal, 5).frame(minWidth: 18, minHeight: 18).overlay { Rectangle().strokeBorder(QS.edge) }.fixedSize() }
}

/// Er der mere længere nede, står det på en linje under listen med antallet. En rullebjælke, der først ses, når man ruller, er ikke nok.
private struct MoreBelow: ViewModifier {
    let row, head: CGFloat
    let what: String
    /// Hele indholdets højde, og hvor meget af det der er rullet forbi
    @State private var full: CGFloat = 0
    @State private var passed: CGFloat = 0
    @Environment(\.sheet) private var sheet
    func body(content: Content) -> some View {
        GeometryReader { g in
            let over = full > g.size.height + 1, room = g.size.height - 21
            // Kun hele rækker: en halv række ligner en fejl
            let whole = over ? max(min(row, room), head + ((room - head) / row).rounded(.down) * row) : g.size.height, seen = passed + whole, left = Int(((full - seen) / row - 0.1).rounded(.up))
            VStack(spacing: 0) {
                content.onScrollGeometryChange(for: [CGFloat].self) { [$0.contentSize.height, $0.contentOffset.y] } action: { _, n in full = n[0]; passed = n[1] }
                    .frame(height: whole)
                if over {
                    Spacer(minLength: 0)
                    Hairline()
                    Text(left > 0 ? "\(left) more \(left == 1 ? String(what.dropLast()) : what) below" : "End of the list").qsLabel().foregroundStyle(left > 0 ? QS.text : QS.dim)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, sheet.pad).frame(height: 20)
                }
            }
        }
    }
}

extension View {
    /// `row`: rækkens højde, så det, der mangler, kan tælles
    func moreBelow(row: CGFloat, head: CGFloat = 0, _ what: String) -> some View { modifier(MoreBelow(row: row, head: head, what: what)) }

    /// Et felt at skrive i: en kant, som bliver hvid, når feltet er valgt
    func qsField(_ focused: Bool, height: CGFloat = 32) -> some View {
        textFieldStyle(.plain).qsText(13).foregroundStyle(QS.bone).padding(.horizontal, 10).frame(minHeight: height)
            .overlay { Rectangle().strokeBorder(focused ? QS.bone : QS.edge).allowsHitTesting(false) }
    }
}
