// 测试套件复用 @yeow/test-client 的协议驱动层（版本/包名/字段/payload/能力的单一事实来源）。
// 测试专用语义（ACK、IN 列表等）仍留在 tests/ 中。
export {
  clientLibraryFor, CAPS_SCHEMA, DEFAULT_VERSION, protocolDataFor, protocolNumber, cmpVersion,
  protocolSupports, packetFields, supportsPacket, itemIdFor, PACKETS, payloads, packetsFor,
  emptyItemFor, fieldTypeOf, capabilitiesFor, resolveProtocol, assertPacketsSupported, payloadsFor,
  tickEndSupported,
} from '@yeow/test-client/protocol';
