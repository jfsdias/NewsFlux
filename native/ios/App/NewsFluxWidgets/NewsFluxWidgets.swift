import SwiftUI
import WidgetKit

@main
struct NewsFluxWidgets: WidgetBundle {
    var body: some Widget {
        StoriesWidget()
        SourceWidget()
        CatchUpControl()
        ListenControl()
        SearchControl()
        SourceControl()
    }
}
