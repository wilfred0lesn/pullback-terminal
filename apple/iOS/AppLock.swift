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
    let symbol: String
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
        (method, symbol) = switch context.biometryType {
        case .faceID: ("Face ID", "faceid")
        case .touchID: ("Touch ID", "touchid")
        default: ("passcode", "lock.open.fill")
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
            problem = switch code {
            case .userCancel, .appCancel, .systemCancel: nil
            case .passcodeNotSet: "This device has no passcode. Set one in Settings first."
            default: "That did not work. Try again."
            }
            return false
        }
    }
}

/// Dækker alt indhold, når appen er låst, eller når iOS tager billedet til appskifteren. Samme fliser som "Mere".
struct CoverView: View {
    @ObservedObject var lock: AppLock
    let logout: () async -> Void
    @State private var asking = false

    var body: some View {
        ZStack {
            QS.bg.ignoresSafeArea()
            VStack(spacing: TileShape.gap) {
                Mark().frame(maxWidth: .infinity, minHeight: 190).shellTile()
                if lock.locked {
                    if let p = lock.problem {
                        Text(p).font(.subheadline).foregroundStyle(QS.ochre).fixedSize(horizontal: false, vertical: true).shellTile()
                    }
                    Button { Task { await lock.unlock() } } label: {
                        HStack(spacing: 10) {
                            Image(systemName: lock.symbol).imageScale(.large).accessibilityHidden(true)
                            Text("Unlock with \(lock.method)")
                        }
                        .font(.body.weight(.semibold))
                        .foregroundStyle(.black)
                        .frame(maxWidth: .infinity, minHeight: 60)
                        .background(QS.ink, in: TileShape.shape)
                    }
                    .buttonStyle(TilePress())
                    Button { asking = true } label: {
                        Text("Log out").font(.body.weight(.medium)).foregroundStyle(QS.text).frame(maxWidth: .infinity).shellTile()
                    }
                    .buttonStyle(TilePress())
                    .confirmationDialog("Log out?", isPresented: $asking, titleVisibility: .visible) {
                        Button("Log out", role: .destructive) { Task { await logout() } }
                        Button("Cancel", role: .cancel) {}
                    } message: { Text("This logs you out on this device and turns the lock off.") }
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: 340)
            .padding(24)
        }
        .contentShape(Rectangle())
    }
}

/// Appens mærke tegnet som på ikonet
struct Mark: View {
    var body: some View {
        VStack(spacing: 10) {
            Text("QS").font(.system(size: 76, weight: .semibold)).foregroundStyle(QS.ink)
            HStack(spacing: 6) {
                ForEach(0..<7, id: \.self) { i in Rectangle().fill(i < 5 ? QS.up : QS.line2).frame(width: 12, height: 12) }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Pullback Terminal")
    }
}
