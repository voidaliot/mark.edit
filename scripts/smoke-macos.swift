import ApplicationServices
import Foundation

// Inspect only the test process on the hosted runner, using existing authorization.
guard AXIsProcessTrusted() else {
    print("Native UI inspection unavailable on this runner.")
    exit(77)
}
let app = AXUIElementCreateApplication(Int32(CommandLine.arguments[1])!)
let heading = CommandLine.arguments[2]
let needsTable = CommandLine.arguments.dropFirst(3).contains("--table")

func attribute(_ element: AXUIElement, _ name: CFString) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name, &value) == .success else { return nil }
    return value
}

func inspect(_ element: AXUIElement, depth: Int, foundHeading: inout Bool, foundTable: inout Bool) {
    if depth > 32 || (foundHeading && (!needsTable || foundTable)) { return }
    let role = attribute(element, kAXRoleAttribute as CFString) as? String
    let children = attribute(element, kAXChildrenAttribute as CFString) as? [AXUIElement] ?? []
    if role == "AXHeading" {
        let labels = [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute].compactMap {
            attribute(element, $0 as CFString) as? String
        }
        if labels.contains(heading) || children.contains(where: {
            attribute($0, kAXValueAttribute as CFString) as? String == heading
        }) { foundHeading = true }
    }
    if role == "AXTable" { foundTable = true }
    for child in children {
        inspect(child, depth: depth + 1, foundHeading: &foundHeading, foundTable: &foundTable)
    }
}

for _ in 0..<40 {
    var foundHeading = false
    var foundTable = false
    inspect(app, depth: 0, foundHeading: &foundHeading, foundTable: &foundTable)
    if foundHeading && (!needsTable || foundTable) {
        print("Verified native preview for \(heading), table required = \(needsTable)")
        exit(0)
    }
    Thread.sleep(forTimeInterval: 0.5)
}
print("Expected native preview for \(heading), table required = \(needsTable)")
exit(1)
