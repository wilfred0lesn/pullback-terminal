// Vælger den native skærm.
import SwiftUI

struct ScreenView: View {
    let screen: Screen
    var body: some View {
        switch screen {
        case .overview: OverviewScreen()
        case .signals: SignalsScreen()
        case .accounts: AccountsScreen()
        case .calculator: CalculatorScreen()
        case .stocks: StocksScreen()
        case .crypto: CryptoScreen()
        case .news: NewsScreen()
        case .edge: MyEdgeScreen()
        case .lab: LabScreen()
        case .simulators: SimulatorsScreen()
        case .tokens: TokenUsageScreen()
        case .settings:
            #if os(macOS)
            SettingsView(embedded: true).qsScreen(Screen.settings.title)
            #else
            SettingsScreen()
            #endif
        }
    }
}
