// Indstillinger på iPhone og iPad: beskeder, lås, server og log ud.
import SwiftUI
import UIKit

struct SettingsScreen: View {
    @Environment(PhoneShell.self) private var shell
    @Environment(AppModel.self) private var model
    @Environment(AppLock.self) private var lock
    @Environment(\.openURL) private var openURL
    @State private var address = ""
    @State private var addressError: String?
    @State private var askServer = false
    @State private var askLogout = false
    @State private var busy = false
    @State private var backgroundOff = false

    var body: some View {
        List {
            if shell.demo {
                Block { Text("Demo with made-up numbers. Settings are turned off.").foregroundStyle(QS.dim) }
            }
            alerts.disabled(shell.demo)
            security.disabled(shell.demo)
            server.disabled(shell.demo)
            Block(note: "Logs out this device only. Other devices stay logged in.") {
                Button("Log out") { askLogout = true }.fontWeight(.semibold)
                    .confirmationDialog("Log out?", isPresented: $askLogout, titleVisibility: .visible) {
                        Button("Log out", role: .destructive) { Task { await model.logout() } }
                        Button("Cancel", role: .cancel) {}
                    }
            }
                .disabled(shell.demo)
            Block(note: "This app only shows numbers. It cannot trade or change your MT5 accounts.") {
                LabeledContent("Version", value: version)
            }
        }
        .plainList()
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
        Block(note: "New signals, positions to close, missing stops, and MT5 not able to trade. When the app is closed, iOS decides when it may check for new numbers. That is at most every 30 minutes, and sometimes not at all. Alerts can be late, so do not rely on them alone.") {
            Toggle("Alerts", isOn: Binding { shell.alertsOn } set: { on in
                run { await shell.setAlerts(on) }
            })
            .disabled(busy)
            .tint(QS.dim)
            if shell.alertsBlocked {
                Text("Notifications are turned off in this device's Settings.").foregroundStyle(QS.amber)
                Button("Open Settings") { if let u = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(u) } }.fontWeight(.semibold)
            }
            if shell.alertsOn, backgroundOff {
                Text("Background App Refresh is off, so alerts only arrive while the app is open.").foregroundStyle(QS.amber)
            }
        }
    }

    // MARK: Lås

    private var security: some View {
        Block(note: "The app locks when you leave it. Your device passcode also works. Alerts, widgets and the Live Activity still show on the Lock Screen.") {
            Toggle("Lock with \(lock.method)", isOn: Binding { lock.enabled } set: { on in
                run { await lock.setEnabled(on) }
            })
            .disabled(busy)
            .tint(QS.dim)
            if let p = lock.problem { Text(p).foregroundStyle(QS.amber) }
        }
    }

    // MARK: Server

    private var server: some View {
        Block {
            TextField("https://", text: $address)
                .keyboardType(.URL)
                .textContentType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            if let addressError { Text(addressError).foregroundStyle(QS.amber) }
            Button("Change server") { askServer = true }.fontWeight(.semibold)
                .disabled(address.isEmpty || address == model.serverURL?.absoluteString)
                .confirmationDialog("Change server?", isPresented: $askServer, titleVisibility: .visible) {
                    Button("Change server", role: .destructive) {
                        addressError = model.setServer(address) ? nil : "That address is not valid. It must start with https://"
                    }
                    Button("Cancel", role: .cancel) {}
                } message: { Text("This logs you out on this device.") }
        }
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

/// Nogle rækker og højst én forklaring under dem. Ingen flade og ingen overskrift, for rækken siger selv, hvad den er.
private struct Block<Content: View>: View {
    var note: String?
    @ViewBuilder let content: Content

    var body: some View {
        Group {
            content.plainRow(last: note != nil)
            if let note {
                Text(note).qsText(14).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
                    .plainRow()
                    .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 20, trailing: 20))
                    .listRowSeparator(.hidden, edges: .top)
            }
        }
    }
}
