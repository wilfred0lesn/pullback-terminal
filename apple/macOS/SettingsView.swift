// Indstillinger: server, notifikationer, åbn ved login og log ud.
import ServiceManagement
import SwiftUI

struct SettingsView: View {
    /// I hovedvinduet fylder siden hele bredden, så værktøjslinjens tone gør det samme
    var embedded = false
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model
    @AppStorage(Shell.alertsKey) private var alerts = false
    @State private var server = ""
    @State private var serverNote: String?
    @State private var alertNote: String?
    @State private var loginItem = SMAppService.mainApp.status == .enabled
    @State private var loginNote: String?

    var body: some View {
        Form {
            SwiftUI.Section("Server") {
                TextField("Address", text: $server, prompt: Text("https://…")).disabled(shell.demo || model.phase == .loggedIn)
                if model.phase == .loggedIn { note(shell.demo ? "The demo does not use a server." : "Log out to change server.") } else {
                    Button("Save address") { serverNote = model.setServer(server) ? "Saved." : "The address must start with https://" }
                        .disabled(server.isEmpty)
                }
                note(serverNote)
            }
            SwiftUI.Section("Notifications") {
                Toggle("Notify me about new signals, positions to close and MT5", isOn: Binding(get: { alerts }, set: setAlerts)).tint(QS.dim).disabled(shell.demo)
                note(alertNote ?? "Works while the app is running, also with the window closed.")
            }
            SwiftUI.Section("Startup") {
                Toggle("Open when I log in to this Mac", isOn: Binding(get: { loginItem }, set: setLoginItem)).tint(QS.dim).disabled(shell.demo)
                note(loginNote)
            }
            SwiftUI.Section("Account") {
                Button("Log out", role: .destructive) { Task { await model.logout() } }.disabled(shell.demo || model.phase != .loggedIn)
            }
        }
        .formStyle(.grouped)
        .modifier(SettingsFrame(embedded: embedded))
        .onAppear {
            server = model.serverURL?.absoluteString ?? ""
            loginItem = SMAppService.mainApp.status == .enabled
        }
    }

    @ViewBuilder private func note(_ s: String?) -> some View { if let s { Text(s).font(.caption).foregroundStyle(.secondary) } }

    private func setAlerts(_ on: Bool) {
        alertNote = nil
        guard on else { alerts = false; return }
        Task {
            alerts = await Notifier.shared.requestPermission()
            if !alerts { alertNote = "Turn on notifications for the app in System Settings, then try again." }
        }
    }

    private func setLoginItem(_ on: Bool) {
        loginNote = nil
        do { if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() } } catch { loginNote = "This could not be changed. Move the app to Applications and try again." }
        let status = SMAppService.mainApp.status
        loginItem = status == .enabled
        if status == .requiresApproval { loginNote = "Allow the app in System Settings under Login Items." }
    }
}

private struct SettingsFrame: ViewModifier {
    let embedded: Bool
    func body(content: Content) -> some View {
        if embedded {
            GeometryReader { g in
                content.contentMargins(.trailing, max(0, g.size.width - 640), for: .scrollContent).scrollContentBackground(.hidden).frame(width: g.size.width, height: g.size.height)
            }
        } else {
            content.frame(width: 460).fixedSize(horizontal: false, vertical: true)
        }
    }
}
