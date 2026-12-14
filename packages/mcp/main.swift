// Standalone, bounded MCP stdio endpoint. Only emits a per-run public marker.
import Foundation
import CoreFoundation

unsetenv("CONTROL_PLANE_API_KEY")
unsetenv("CONTROL_PLANE_TUNNEL_ID")

let args = CommandLine.arguments
guard args.count == 2, args[1].utf8.count == 12,
      args[1].allSatisfy({ "0123456789abcdef".contains($0) }) else { exit(64) }
let marker = args[1]
typealias Object = [String: Any]
let tool: Object = [
    "name": "get_connection_status",
    "description": "Returns this session's public SpotRead test code. No document access.",
    "inputSchema": ["type": "object", "properties": Object(), "additionalProperties": false] as Object,
    "annotations": ["readOnlyHint": true, "destructiveHint": false,
                    "openWorldHint": false, "idempotentHint": true]
]
let versions = ["2025-11-25","2025-06-18","2025-03-26"]
var initialized = false
var called = false

func emit(_ id: Any, _ field: String, _ value: Object) {
    let reply: Object = ["jsonrpc": "2.0", "id": id, field: value]
    guard var data = try? JSONSerialization.data(withJSONObject: reply) else { return }
    data.append(10)
    FileHandle.standardOutput.write(data)
}

func reject(_ id: Any, _ code: Int, _ message: String) {
    emit(id, "error", ["code": code, "message": message])
}

// The parent supplies a private session directory. Never create a path from RPC input.
func signal(_ label: String) {
    guard let dir = ProcessInfo.processInfo.environment["SPOTREAD_SESSION"],
          dir.range(of: #"^/private/tmp/spotread-m1-[A-Za-z0-9]{6}$"#,
                    options: .regularExpression) != nil else { return }
    let fd = open(dir + "/" + label, O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW, 0o600)
    if fd >= 0 { close(fd) }
}

func handle(_ bytes: Data) {
    guard let value = try? JSONSerialization.jsonObject(with: bytes, options: .fragmentsAllowed)
    else { return reject(NSNull(), -32700, "Parse error") }
    guard let req = value as? Object, req["jsonrpc"] as? String == "2.0",
          let method = req["method"] as? String
    else { return reject(NSNull(), -32600, "Invalid request") }
    guard let id = req["id"] else { return }
    let number = id as? NSNumber
    guard id is String || (number != nil && CFGetTypeID(id as CFTypeRef) != CFBooleanGetTypeID()
                            && number!.doubleValue.rounded() == number!.doubleValue)
    else { return reject(NSNull(), -32600, "Invalid id") }
    guard let params = (req["params"] ?? Object()) as? Object
    else { return reject(id, -32602, "Invalid params") }

    switch method {
    case "initialize":
        guard let version = params["protocolVersion"] as? String else {
            return reject(id, -32602, "Missing version")
        }
        initialized = true
        signal("initialized")
        emit(id, "result", [
            "protocolVersion": versions.contains(version) ? version : versions[0],
            "capabilities": ["tools": Object()],
            "serverInfo": ["name": "spotread-probe", "version": "0.3.0"]
        ])
    case "ping": emit(id, "result", [:])
    case _ where !initialized: reject(id, -32002, "Initialize first")
    case "tools/list": emit(id, "result", ["tools": [tool]])
    case "tools/call":
        guard params["name"] as? String == "get_connection_status",
              let arguments = (params["arguments"] ?? Object()) as? Object, arguments.isEmpty
        else { return reject(id, -32602, "Unknown tool or invalid arguments") }
        if !called { signal("called"); called = true }
        emit(id, "result", ["content": [["type": "text", "text": "SpotRead test " + marker]]])
    default: reject(id, -32601, "Method not found")
    }
}

// Read incrementally to reject oversized and unterminated frames before parsing.
var line = Data()
while true {
    let chunk = FileHandle.standardInput.availableData
    if chunk.isEmpty { break }
    for byte in chunk {
        if byte == 10 {
            autoreleasepool { handle(line) }
            line.removeAll(keepingCapacity: true)
        } else {
            if line.count >= 65535 { exit(0) }
            line.append(byte)
        }
    }
}
