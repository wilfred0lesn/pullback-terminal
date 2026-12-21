// Indstillinger på iPhone og iPad: beskeder, lås, server og log ud.
import SwiftUI
import UIKit

struct SettingsScreen: View {
    @EnvironmentObject private var shell: PhoneShell
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var lock: AppLock
    @Environment(\.openURL) private var openURL
    @State private var address = ""
    @State private var addressError: String?
    @State private var askServer = false
    @State private var askLogout = false
    @State private var busy = false
    @State private var backgroundOff = false

    var body: some View {
        Form {
            if shell.demo {
                SwiftUI.Section { Text("Demo with made-up numbers. Settings are turned off.").foregroundStyle(QS.mute) }
            }
            alerts.disabled(shell.demo)
            security.disabled(shell.demo)
            server.disabled(shell.demo)
            SwiftUI.Section {
                Button("Log out", role: .destructive) { askLogout = true }
                    .confirmationDialog("Log out?", isPresented: $askLogout, titleVisibility: .visible) {
                        Button("Log out", role: .destructive) { Task { await model.logout() } }
                        Button("Cancel", role: .cancel) {}
                    }
            } footer: { Text("Logs out this device only. Other devices stay logged in.") }
                .disabled(shell.demo)
            SwiftUI.Section {
                LabeledContent("Version", value: version)
            } footer: { Text("This app only shows numbers. It cannot trade or change your MT5 accounts.") }
        }
        .navigationTitle("Settings")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            address = model.serverURL?.absoluteString ?? ""
            backgroundOff = UIApplication.shared.backgroundRefreshStatus != .available
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.backgroundRefreshStatusDidChangeNotification)) { _ in
            backgroundOff = UIApplication.shared.backgroundRefreshStatus != .available
        }
    }

    // MARK: Beskeder

    private var alerts: some View {
        SwiftUI.Section {
            Toggle("Alerts", isOn: Binding { shell.alertsOn } set: { on in
                run { await shell.setAlerts(on) }
            })
            .disabled(busy)
            if shell.alertsBlocked {
                Text("Notifications are turned off in this device's Settings.").foregroundStyle(QS.ochre)
                Button("Open Settings") { if let u = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(u) } }
            }
            if shell.alertsOn, backgroundOff {
                Text("Background App Refresh is off, so alerts only arrive while the app is open.").foregroundStyle(QS.ochre)
            }
        } header: { Text("Alerts") } footer: {
            Text("New signals, positions to close, and MT5 not able to trade. When the app is closed, iOS decides when it may check for new numbers. That is at most every 30 minutes, and sometimes not at all. Alerts can be late, so do not rely on them alone.")
        }
    }

    // MARK: Lås

    private var security: some View {
        SwiftUI.Section {
            Toggle("Lock with \(lock.method)", isOn: Binding { lock.enabled } set: { on in
                run { await lock.setEnabled(on) }
            })
            .disabled(busy)
            if let p = lock.problem { Text(p).foregroundStyle(QS.ochre) }
        } header: { Text("Lock") } footer: {
            Text("The app locks when you leave it. Your device passcode also works. Alerts still show on the Lock Screen.")
        }
    }

    // MARK: Server

    private var server: some View {
        SwiftUI.Section {
            TextField("https://", text: $address)
                .keyboardType(.URL)
                .textContentType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            if let addressError { Text(addressError).foregroundStyle(QS.down) }
            Button("Change server") { askServer = true }
                .disabled(address.isEmpty || address == model.serverURL?.absoluteString)
                .confirmationDialog("Change server?", isPresented: $askServer, titleVisibility: .visible) {
                    Button("Change server", role: .destructive) {
                        addressError = model.setServer(address) ? nil : "That address is not valid. It must start with https://"
                    }
                    Button("Cancel", role: .cancel) {}
                } message: { Text("This logs you out on this device.") }
        } header: { Text("Server") }
    }

    private func run(_ job: @escaping @MainActor () async -> Void) {
        busy = true
        Task { await job(); busy = false }
    }

    private var version: String {
        let i = Bundle.main.infoDictionary
        return "\(i?["CFBundleShortVersionString"] as? String ?? "?") (\(i?["CFBundleVersion"] as? String ?? "?"))"
    }
}
