// Login: navnet, felterne og landet nedenunder. Adgangskoden gemmes ikke.
import SwiftUI

struct RootLoginView: View {
    @Environment(AppModel.self) private var model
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
            let wide = g.size.width >= 820, big = wide ? min(84, g.size.width * 0.066) : min(56, g.size.width * 0.12)
            let layout = wide ? AnyLayout(HStackLayout(alignment: .top, spacing: 0)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 26))
            ScrollView {
                VStack(spacing: 0) {
                    layout {
                        VStack(alignment: .leading, spacing: big * 0.24) {
                            VerdictWord(verdict: Verdict(word: "Pullback", sentence: ""), size: big)
                            VerdictWord(verdict: Verdict(word: "Terminal", sentence: ""), size: big)
                        }
                        .frame(width: wide ? g.size.width * 0.5 - 32 : nil, alignment: .leading)
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel("Pullback Terminal")
                        .accessibilityAddTraits(.isHeader)
                        form.frame(maxWidth: 400)
                    }
                    .padding(.horizontal, wide ? 32 : 20)
                    .padding(.top, wide ? 44 : 30)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Spacer(minLength: 28)
                    TerrainImage(seed: "Pullback Terminal").frame(height: wide ? max(180, g.size.height * 0.38) : 190)
                }
                .frame(minHeight: g.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollEdgeEffectStyle(.soft, for: .top)
        }
        .background(QS.bg.ignoresSafeArea())
        .foregroundStyle(QS.bone)
        .tint(QS.orange)
        .onAppear { focus = askServer ? .server : owner ? .passcode : .username }
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 16) {
            Choice(name: "Log in as", options: [(true, "Owner"), (false, "Invited user")], chosen: owner) { owner = $0 }
            if askServer { serverField }
            if !owner { usernameField }
            passcodeField
            if let text = error ?? model.notice { Text(text).qsText(15, .medium).foregroundStyle(QS.orange).fixedSize(horizontal: false, vertical: true) }
            Button(busy ? "Logging in" : "Log in", action: submit)
                .buttonStyle(GoStyle())
                .keyboardShortcut(.defaultAction)
                .disabled(!ready)
            if model.phase != .needsServer {
                Button(changeServer ? "Keep this server" : "Change server") {
                    changeServer.toggle()
                    error = nil
                    server = changeServer ? model.serverURL?.absoluteString ?? "" : ""
                    focus = changeServer ? .server : nil
                }
                .buttonStyle(PressStyle())
                .qsText(15, .medium)
                .foregroundStyle(QS.dim)
                .frame(minHeight: 44)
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

    private func prompt(_ s: String) -> Text { Text(s).foregroundStyle(QS.dim) }

    private func labeled(_ title: String, _ id: Field, @ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title).qsText(12, .medium).foregroundStyle(QS.dim).accessibilityHidden(true)
            content().textFieldStyle(.plain).qsText(17, .medium).padding(.horizontal, 11).frame(minHeight: 44)
                .background(QS.panel, in: .rect(cornerRadius: QS.corner))
                .overlay { RoundedRectangle(cornerRadius: QS.corner).strokeBorder(focus == id ? QS.orange : QS.rule).allowsHitTesting(false) }
        }
        .contentShape(Rectangle())
        .onTapGesture { focus = id }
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
