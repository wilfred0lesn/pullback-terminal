// Login: arket med tomme plader, og felterne nederst til venstre. Adgangskoden gemmes ikke.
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
    @Environment(\.sheet) private var sheet

    private enum Field: Hashable { case server, username, passcode }
    private var askServer: Bool { model.phase == .needsServer || changeServer }
    private var ready: Bool {
        !busy && !passcode.isEmpty && (owner || !username.trimmingCharacters(in: .whitespaces).isEmpty) && (!askServer || !server.isEmpty)
    }

    var body: some View {
        GeometryReader { g in
            let wide = g.size.width >= 820
            ZStack(alignment: .topLeading) {
                Plates(plates: Plate.empty).ignoresSafeArea()
                VStack { WindowDrag().frame(height: 44); Spacer() }
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        Spacer(minLength: wide ? 40 : g.size.height * 0.34)
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Pullback Terminal").font(QSFont.font(wide ? sheet.hero : 30)).lineLimit(1).minimumScaleFactor(0.6).accessibilityAddTraits(.isHeader)
                            Text("Log in to load the market").qsText(16).foregroundStyle(QS.text)
                        }
                        // Pladernes streger må ikke gå gennem felterne
                        form.frame(maxWidth: 360).background(QS.bg.padding(-8))
                    }
                    .padding(.horizontal, wide ? 44 : 20)
                    .padding(.bottom, wide ? 40 : 20)
                    .frame(minHeight: g.size.height, alignment: .bottom)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .scrollBounceBehavior(.basedOnSize)
            }
        }
        .background(QS.bg.ignoresSafeArea())
        .foregroundStyle(QS.bone)
        .tint(QS.bone)
        .onAppear { focus = askServer ? .server : owner ? .passcode : .username }
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 12) {
            Choice(name: "Log in as", options: [(true, "Owner"), (false, "Invited user")], chosen: owner) { owner = $0 }
            if askServer { serverField }
            if !owner { usernameField }
            passcodeField
            if let text = error ?? model.notice { Text(text).qsText(13, .semibold).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true) }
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
                .qsText(13)
                .foregroundStyle(QS.text)
                .frame(minHeight: Self.tall)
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

    /// Fingre skal bruge mere plads end en mus
    #if os(iOS)
    private static let tall: CGFloat = 44
    #else
    private static let tall: CGFloat = 34
    #endif

    private func prompt(_ s: String) -> Text { Text(s).foregroundStyle(QS.dim) }

    private func labeled(_ title: String, _ id: Field, @ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title).qsLabel().foregroundStyle(QS.dim).accessibilityHidden(true)
            content().qsField(focus == id, height: Self.tall)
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
