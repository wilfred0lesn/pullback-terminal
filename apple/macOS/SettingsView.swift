// Indstillinger: server, notifikationer, åbn ved login og log ud.
import ServiceManagement
import SwiftUI

struct SettingsView: View {
    /// Sand som ark i hovedvinduet, falsk i systemets eget vindue til indstillinger
    var embedded = false
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model
    @AppStorage(Shell.alertsKey) private var alerts = false
    @State private var server = ""
    @State private var serverNote: String?
    @State private var alertNote: String?
    @State private var loginItem = SMAppService.mainApp.status == .enabled
    @State private var loginNote: String?
    @FocusState private var typing: Bool

    var body: some View {
        Group {
            if embedded { LongSheet("Settings", sentence: "Server, notifications and startup") { ScrollView { rows.frame(maxWidth: 760, alignment: .leading).frame(maxWidth: .infinity, alignment: .leading) } } } else {
                rows.frame(width: 480).fixedSize(horizontal: false, vertical: true).background(QS.bg)
            }
        }
        .foregroundStyle(QS.bone)
        .onAppear {
            server = model.serverURL?.absoluteString ?? ""
            loginItem = SMAppService.mainApp.status == .enabled
        }
    }

    private var rows: some View {
        VStack(spacing: 0) {
            Area("Server") {
                TextField("Address", text: $server, prompt: Text("https://").foregroundStyle(QS.dim)).focused($typing).qsField(typing).disabled(shell.demo || model.phase == .loggedIn)
                if model.phase == .loggedIn { note(shell.demo ? "The demo does not use a server." : "Log out to change server.") } else {
                    Button("Save address") { serverNote = model.setServer(server) ? "Saved." : "The address must start with https://" }
                        .buttonStyle(EdgeStyle()).disabled(server.isEmpty).padding(.top, 10)
                }
                note(serverNote)
            }
            Area("Notifications") {
                toggle("Notify me about new signals, positions to close, missing stops and MT5", Binding(get: { alerts }, set: setAlerts))
                note(alertNote ?? "Works while the app is running, also with the window closed.")
            }
            Area("Startup") {
                toggle("Open when I log in to this Mac", Binding(get: { loginItem }, set: setLoginItem))
                note(loginNote)
            }
            Area("Account") {
                Button("Log out") { Task { await model.logout() } }.buttonStyle(EdgeStyle()).disabled(shell.demo || model.phase != .loggedIn)
                if shell.demo { note("The demo is not logged in.") }
            }
        }
    }

    private func toggle(_ title: String, _ on: Binding<Bool>) -> some View {
        Toggle(isOn: on) { Text(title).qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading) }
            .toggleStyle(.switch).controlSize(.small).tint(QS.dim).frame(minHeight: 28).disabled(shell.demo)
    }
    @ViewBuilder private func note(_ s: String?) -> some View { if let s { Text(s).qsLabel().foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true).padding(.top, 8) } }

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
