// Valgfri lås med Face ID, Touch ID eller enhedens kode. Slået fra som standard.
// Låsen skjuler skærmen. Selve sessionen ligger i Keychain uanset om låsen er slået til.
import LocalAuthentication
import SwiftUI

@MainActor final class AppLock: ObservableObject {
    private static let key = "låsMedFaceID"

    @Published private(set) var enabled: Bool
    @Published private(set) var locked: Bool
    @Published private(set) var problem: String?
    /// Hvad enheden selv kalder sin lås
    let method: String
    /// Uden kode på enheden kan intet låse op. Så er "Log out" den eneste vej videre.
    @Published private(set) var stuck = false
    private var asking = false
    /// Spørg kun af sig selv én gang pr. låsning. Face ID-vinduet gør appen inaktiv og aktiv igen, og det må ikke starte en ny runde.
    private var asked = false

    init(demo: Bool) {
        let on = !demo && UserDefaults.standard.bool(forKey: Self.key)
        enabled = on
        locked = on
        let context = LAContext()
        // biometryType er først sat efter dette kald
        _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        method = switch context.biometryType {
        case .faceID: "Face ID"
        case .touchID: "Touch ID"
        default: "passcode"
        }
    }

    func scene(_ phase: ScenePhase) {
        switch phase {
        case .background:
            if enabled { locked = true; asked = false; problem = nil }
        case .active:
            if locked, !asked { Task { await unlock() } }
        default: break
        }
    }

    func unlock() async {
        guard locked, !asking else { return }
        asked = true
        if await confirm("Unlock Pullback Terminal") { locked = false }
    }

    /// Slås først til, når enheden har vist, at den kan låse op igen
    func setEnabled(_ on: Bool) async {
        guard on != enabled, !asking else { return }
        if on { guard await confirm("Turn on the lock") else { return } }
        set(on)
    }

    /// Bruges ved log ud fra låseskærmen, så man aldrig kan låse sig selv helt ude
    func turnOff() { set(false); locked = false }

    private func set(_ on: Bool) {
        enabled = on
        problem = nil
        UserDefaults.standard.set(on, forKey: Self.key)
    }

    private func confirm(_ reason: String) async -> Bool {
        asking = true
        defer { asking = false }
        problem = nil
        let context = LAContext()
        do {
            // deviceOwnerAuthentication falder tilbage til enhedens kode
            return try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
        } catch {
            let code = (error as? LAError)?.code
            stuck = code == .passcodeNotSet
            problem = switch code {
            case .userCancel, .appCancel, .systemCancel: nil
            case .passcodeNotSet: "This device has no passcode. Set one in Settings first."
            default: "That did not work. Try again."
            }
            return false
        }
    }
}

/// Dækker alt indhold, når appen er låst, eller når iOS tager billedet til appskifteren: terrænet, navnet og højst én knap.
struct CoverView: View {
    @ObservedObject var lock: AppLock
    let logout: () async -> Void
    @State private var asking = false

    var body: some View {
        // Samme opstilling som login, så låsen ligner en dør til det samme sted
        GeometryReader { g in
            let wide = g.size.width >= 620
            VStack(alignment: .leading, spacing: 0) {
                Text(wide ? "Pullback Terminal" : "Pullback\nTerminal")
                    .font(.system(size: wide ? min(120, g.size.width * 0.085) : g.size.width * 0.145, weight: .black)).fontWidth(.expanded).tracking(-2).lineSpacing(-8)
                    .lineLimit(wide ? 1 : 2).minimumScaleFactor(0.5)
                    .padding(.leading, -3)
                    .accessibilityLabel("Pullback Terminal")
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 24)
                if lock.locked { door.frame(maxWidth: 400, alignment: .leading) }
                Color.clear.frame(height: ground(g.size) + (g.size.height < 500 ? 12 : 40))
            }
            .padding(.horizontal, wide ? 48 : 20)
            .padding(.top, wide ? 36 : 26)
            .background(alignment: .bottom) {
                // Fast landskab: her må intet røbe, hvilken konto der ligger bagved
                TerrainImage(seed: "Pullback Terminal").frame(height: ground(g.size)).ignoresSafeArea(edges: .horizontal)
            }
        }
        .foregroundStyle(QS.bone)
        .background(QS.bg.ignoresSafeArea())
        .contentShape(Rectangle())
    }

    private func ground(_ s: CGSize) -> CGFloat { s.width >= 620 ? min(300, s.height * 0.34) : 190 }

    private var door: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let p = lock.problem { Text(p).qsText(15, .medium).foregroundStyle(QS.orange).fixedSize(horizontal: false, vertical: true) }
            Button(lock.stuck ? "Log out" : "Unlock with \(lock.method)") {
                if lock.stuck { asking = true } else { Task { await lock.unlock() } }
            }
            .buttonStyle(GoStyle())
            .confirmationDialog("Log out?", isPresented: $asking, titleVisibility: .visible) {
                Button("Log out", role: .destructive) { Task { await logout() } }
                Button("Cancel", role: .cancel) {}
            } message: { Text("This logs you out on this device and turns the lock off.") }
        }
    }
}
