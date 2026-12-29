// Det gamle navn for tegningen af en handel. Nye skærme bruger `TradeDrawing` direkte og giver den kontiene med.
import SwiftUI

struct TradeChartView: View {
    let chart: TradeChart
    var compact = false
    var old = false
    var zIn: Double?
    @Binding var at: Int?
    var body: some View { TradeDrawing(chart, TradeFacts(pip: Pairs.find(chart.sym)?.pip ?? 0.0001), old: old, compact: compact, at: $at) }
}
