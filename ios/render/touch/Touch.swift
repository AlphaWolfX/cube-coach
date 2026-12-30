import XCTest

/// Real fingers on the native cube, in the simulator: they must reach the page as if the cube weren't there.
final class Touch: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "io.github.alphawolfx.cubecoach")

    /// index.html opens the pages one after another, in the order of the tests' names.
    private func open() {
        continueAfterFailure = true
        app.launch()
        sleep(6)
    }

    private func keep(_ name: String) {
        guard let out = ProcessInfo.processInfo.environment["OUT"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(out)/touch-\(name).png"))
    }

    private func at(_ x: Double, _ y: Double) -> XCUICoordinate {
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y))
    }

    private func said(_ start: String) -> String {
        app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", start)).firstMatch.label
    }

    func test1Page() {
        open()
        keep("start")
        let cube = at(201, 290)
        cube.tap()
        sleep(1)
        print("cube-touch after a tap:", said("Touched"))
        XCTAssertEqual(said("Touched"), "Touched 1, scrolled 0")
        cube.press(forDuration: 0.05, thenDragTo: at(201, 150), withVelocity: .slow, thenHoldForDuration: 0.3)
        sleep(2)
        keep("scrolled")
        print("cube-touch after a swipe:", said("Touched"))
        XCTAssertFalse(said("Touched").hasSuffix("scrolled 0"), "A finger that starts on the cube has to scroll the page")
    }

    func test2Lab() {
        open()
        keep("lab")
        at(201, 220).press(forDuration: 0.05, thenDragTo: at(260, 180), withVelocity: .default, thenHoldForDuration: 0.3)
        sleep(1)
        keep("lab-dragged")
    }
}
