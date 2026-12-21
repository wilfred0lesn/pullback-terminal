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
        case .news: NewsScreen()
        }
    }
}
