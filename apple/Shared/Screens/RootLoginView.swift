// Login: ejer eller inviteret bruger. Adgangskoden gemmes ikke.
import SwiftUI

struct RootLoginView: View {
    @EnvironmentObject private var model: AppModel
    @AppStorage("loginSomEjer") private var owner = true
    @State private var username = ""
    @State private var passcode = ""
    @State private var server = ""
    @State private var changeServer = false
    @State private var error: String?
    @State private var busy = false
    @FocusState private var focus: Field?

    private enum Field: Hashable { case server, username, passcode }
    private var askServer: Bool { model.phase == .needsServer || changeServer }
    private var ready: Bool {
        !busy && !passcode.isEmpty && (owner || !username.trimmingCharacters(in: .whitespaces).isEmpty) && (!askServer || !server.isEmpty)
    }

    var body: some View {
        GeometryReader { g in
            let wide = g.size.width >= 820
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if !wide { Fabric().frame(height: 130) }
                    form
                }
                .frame(maxWidth: 380)
                .padding(24)
                .padding(.leading, wide ? g.size.width * 0.06 : 0)
                .frame(maxWidth: .infinity, minHeight: g.size.height, alignment: wide ? .leading : .center)
            }
            .scrollBounceBehavior(.basedOnSize)
            .overlay(alignment: .trailing) {
                if wide { Fabric().frame(width: max(300, g.size.width * 0.94 - 500)).padding(24) }
            }
        }
        .background(QS.bg)
        .foregroundStyle(QS.text)
        .onAppear { focus = askServer ? .server : owner ? .passcode : .username }
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 24) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Pullback Terminal").qsText(36, .bold).foregroundStyle(QS.ink).minimumScaleFactor(0.7).accessibilityAddTraits(.isHeader)
                Text("Log in to see your signals, accounts and loss room.").qsText(17).fixedSize(horizontal: false, vertical: true)
            }
            Picker("Log in as", selection: $owner) {
                Text("Owner").tag(true)
                Text("Invited user").tag(false)
            }
            .pickerStyle(.segmented)
            .labelsHidden()

            VStack(alignment: .leading, spacing: 16) {
                if askServer { serverField }
                if !owner { usernameField }
                passcodeField
            }
            if let text = error ?? model.notice { Note(symbol: "exclamationmark.triangle.fill", text: text, color: QS.ochre) }
            Button(action: submit) {
                if busy { ProgressView().controlSize(.small) } else { Text("Log in") }
            }
            .buttonStyle(PrimaryButton(fill: true))
            .keyboardShortcut(.defaultAction)
            .disabled(!ready)
            .accessibilityLabel(busy ? "Logging in" : "Log in")

            if model.phase != .needsServer {
                Button(changeServer ? "Keep this server" : "Change server") {
                    changeServer.toggle()
                    error = nil
                    server = changeServer ? model.serverURL?.absoluteString ?? "" : ""
                    focus = changeServer ? .server : nil
                }
                .buttonStyle(PressStyle())
                .qsText(15)
                .foregroundStyle(QS.slate)
                .frame(minHeight: 32)
                .disabled(busy)
            }
        }
    }

    private var serverField: some View {
        labeled("Server address", .server) {
            TextField("Server address", text: $server, prompt: prompt("https://"))
                .focused($focus, equals: .server)
                .onSubmit { focus = owner ? .passcode : .username }
                .autocorrectionDisabled()
                #if os(iOS)
                .textInputAutocapitalization(.never)
                .keyboardType(.URL)
                #endif
        }
    }

    private var usernameField: some View {
        labeled("Username", .username) {
            TextField("Username", text: $username, prompt: prompt(""))
                .focused($focus, equals: .username)
                .textContentType(.username)
                .onSubmit { focus = .passcode }
                .autocorrectionDisabled()
                #if os(iOS)
                .textInputAutocapitalization(.never)
                #endif
        }
    }

    private var passcodeField: some View {
        labeled("Password", .passcode) {
            SecureField("Password", text: $passcode, prompt: prompt(""))
                .focused($focus, equals: .passcode)
                .textContentType(.password)
                .submitLabel(.go)
                .onSubmit { if ready { submit() } }
        }
    }

    private func prompt(_ s: String) -> Text { Text(s).foregroundStyle(QS.mute) }

    private func labeled(_ title: String, _ id: Field, @ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(title).qsText(14).foregroundStyle(QS.text).accessibilityHidden(true)
            content()
                .textFieldStyle(.plain)
                .qsText(17)
                .foregroundStyle(QS.ink)
                .padding(.horizontal, 12)
                .frame(minHeight: 46)
                .background(QS.surface2, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(focus == id ? QS.slate : QS.line2))
        }
    }

    private func submit() {
        // Knappen og retur-tasten kan ramme samtidig
        guard ready else { return }
        error = nil
        if askServer {
            guard model.setServer(server) else {
                error = "This address does not work. It must start with https://"
                focus = .server
                return
            }
            changeServer = false
        }
        busy = true
        Task {
            let failure = await model.login(username: owner ? nil : username, passcode: passcode)
            busy = false
            error = failure
            if failure == nil { passcode = "" } else { focus = .passcode }
        }
    }
}

/// Terminalens teksturer som ren pynt. Viser ingen tal.
private struct Fabric: View {
    var body: some View {
        VStack(spacing: TileShape.gap) {
            TileRow { piece(.grain, 0.72, QS.slate).tileWeight(1.7); piece(.liquid, 0.5, QS.calm) }
            TileRow { piece(.bands, 0.62, QS.haze); piece(.grain, 0.45, QS.long).tileWeight(1.3) }
        }
        .accessibilityHidden(true)
    }
    private func piece(_ t: FillTexture, _ fill: Double, _ color: Color) -> some View {
        TextureFill(texture: t, fill: fill, tint: color).frame(maxWidth: .infinity, maxHeight: .infinity).tileSurface()
    }
}
